// LINKFLOW · publisher (AWS Lambda)
//
// Sleeps until something is due. After each run it books its own next wake-up
// with EventBridge Scheduler, so an idle app leaves the database asleep. A
// six-hourly schedule (template.yaml) catches anything missed and refreshes
// engagement counts.
//
// Security:
//   * The function URL only reschedules, and requires the x-cron-secret header.
//   * Publishing runs only on direct (IAM-authorised) invocations.
//   * The backend is called with the function's role (service_role); tokens are
//     decrypted here and never leave.
//   * Mock mode is opt-in and explicitly recorded as is_mock = true.
//
// Providers: linkedin (member or company page), facebook (Page only),
// instagram (Reels, through the Facebook connection) and youtube (Shorts).

import { createClient } from "@aws-amplifygen3/backend-client-js";
import { GetObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import {
  CreateScheduleCommand,
  ResourceNotFoundException,
  SchedulerClient,
  UpdateScheduleCommand,
} from "@aws-sdk/client-scheduler";
import { fromNodeProviderChain } from "@aws-sdk/credential-providers";
import { decryptToken, encryptToken } from "../../src/lib/tokens/crypto";
import {
  LinkedInPublishError,
  commentOnLinkedInPost,
  extractDuplicateUrn,
  isRetryableError,
  publishToLinkedIn,
  refreshLinkedInToken,
  tokenNeedsRefresh,
  type PublishResult,
} from "./shared/linkedin.ts";
import { isLinkedInPagesAccount } from "../../src/lib/linkedin/scopes";
import {
  FacebookPublishError,
  commentOnFacebookPost,
  isRetryableFacebookError,
  publishToFacebookPage,
  refreshFacebookToken,
  setFacebookReelCover,
} from "./shared/facebook.ts";
import {
  EngagementUnavailableError,
  fetchFacebookEngagement,
  fetchLinkedInEngagement,
} from "./shared/engagement.ts";
import { fetchInstagramEngagement, publishInstagramReel } from "./shared/instagram.ts";
import {
  YouTubePublishError,
  fetchYouTubeEngagement,
  publishYouTubeShort,
  setYouTubeThumbnail,
  refreshYouTubeToken,
} from "./shared/youtube.ts";
import { isMockProviderAccountId } from "./shared/mock.ts";

type Provider = "linkedin" | "facebook" | "instagram" | "youtube";

type PostRow = {
  id: string;
  workspace_id: string;
  user_id: string;
  social_account_id: string | null;
  social_page_id: string | null;
  target_type: "member" | "organization";
  content: string;
  first_comment: string | null;
  attempt_count: number;
  idempotency_key: string;
};

type AccountRow = {
  provider: Provider;
  provider_account_id: string | null;
  user_id: string;
  workspace_id: string;
};

type TokenRow = {
  user_id: string;
  provider: Provider;
  provider_account_id: string;
  access_token: string | null;
  refresh_token: string | null;
  access_token_expires_at: string | null;
  refresh_token_expires_at: string | null;
  status: string;
  scopes: string[] | null;
};

type PageRow = {
  id: string;
  provider_page_id: string;
  name: string;
  can_publish: boolean;
  role: string | null;
};

type PublishFailure = {
  code: string;
  message: string;
  httpStatus: number | null;
  retryable: boolean;
  details: string | null;
};

const s3 = new S3Client({});
const scheduler = new SchedulerClient({});
const workerId = `lambda-${crypto.randomUUID()}`;
const JSON_HEADERS = { "Content-Type": "application/json" };
const FACEBOOK_REFRESH_WINDOW_SECONDS = 3 * 24 * 60 * 60;
const START_BUDGET_MS = 180_000;
/** A run is cut off at 300s, so waiting for a cover ends well before that. */
const COVER_WAIT_MS = 60_000;
const COVER_DEADLINE_MS = 220_000;

function env(name: string): string {
  return (process.env[name] ?? "").trim();
}

function json(body: unknown, statusCode = 200) {
  return { statusCode, headers: JSON_HEADERS, body: JSON.stringify(body) };
}

function createBackend() {
  return createClient(env("AMPLIFY_BACKEND_URL"), {
    awsCredentialsProvider: fromNodeProviderChain(),
  });
}

type Backend = ReturnType<typeof createBackend>;

/** The stored row, with both tokens decrypted. */
async function readTokens(
  backend: Backend,
  accountId: string,
): Promise<{ tokens: TokenRow | null; error: string | null }> {
  const { data, error } = await backend.rpc("get_social_tokens", { p_account_id: accountId });
  if (error) return { tokens: null, error: error.message };
  const row = ((data as TokenRow[] | null)?.[0] ?? null) as TokenRow | null;
  if (!row) return { tokens: null, error: null };
  try {
    return {
      error: null,
      tokens: {
        ...row,
        access_token: row.access_token
          ? await decryptToken(row.access_token, accountId, "access")
          : null,
        refresh_token: row.refresh_token
          ? await decryptToken(row.refresh_token, accountId, "refresh")
          : null,
      },
    };
  } catch {
    return { tokens: null, error: "Stored credentials could not be decrypted." };
  }
}

function timingSafeEqual(a: string, b: string) {
  // Never treat two empty/blank values as a match. An unset service-role key
  // must fail closed, not authenticate an empty bearer token.
  if (!a || !b || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function platformName(provider: Provider) {
  return { linkedin: "LinkedIn", facebook: "Facebook", instagram: "Instagram", youtube: "YouTube" }[
    provider
  ];
}

function buildMockResult(post: PostRow, provider: Provider): PublishResult {
  return {
    providerPostId: `urn:${provider}:mock_${post.id.replace(/-/g, "").slice(0, 20)}_${Date.now()}`,
    providerPostUrl: null,
    httpStatus: null,
    isMock: true,
    imageUrn: null,
  };
}

async function logAttempt(
  backend: Backend,
  entry: {
    post: PostRow;
    status: "started" | "success" | "failure" | "retry_scheduled" | "skipped";
    message: string;
    provider?: Provider;
    httpStatus?: number | null;
    providerPostId?: string | null;
    errorCode?: string | null;
    isMock: boolean;
    metadata?: Record<string, unknown>;
  },
) {
  const { error } = await backend.from("publishing_logs").insert({
    workspace_id: entry.post.workspace_id,
    post_id: entry.post.id,
    user_id: entry.post.user_id,
    attempt: entry.post.attempt_count,
    status: entry.status,
    provider: entry.isMock ? "mock" : entry.provider ?? "linkedin",
    http_status: entry.httpStatus ?? null,
    provider_post_id: entry.providerPostId ?? null,
    error_code: entry.errorCode ?? null,
    message: entry.message,
    is_mock: entry.isMock,
    metadata: entry.metadata ?? null,
  });
  if (error) console.error("Failed to write publishing log", error.message);
}

async function loadMedia(
  backend: Backend,
  postId: string,
): Promise<{ bytes: Uint8Array; mimeType: string; altText: string | null } | null> {
  const { data: media, error } = await backend
    .from("post_media")
    .select("storage_path, mime_type, alt_text")
    .eq("post_id", postId)
    .maybeSingle();

  if (error) throw new Error(`Could not load post media: ${error.message}`);
  if (!media) return null;

  let bytes: Uint8Array;
  try {
    const object = await s3.send(
      new GetObjectCommand({ Bucket: env("BUCKET_NAME"), Key: media.storage_path }),
    );
    bytes = await object.Body!.transformToByteArray();
  } catch (downloadError) {
    throw new LinkedInPublishError(
      "image_upload_failed",
      "The post media could not be loaded from storage.",
      { retryable: true, details: downloadError instanceof Error ? downloadError.message : null },
    );
  }

  return { bytes, mimeType: media.mime_type, altText: media.alt_text };
}

/** Instagram accounts hang off a Facebook connection, so the page row decides. */
async function targetProvider(
  backend: Backend,
  accountProvider: string | undefined,
  pageRowId: string | null,
): Promise<Provider> {
  if (accountProvider === "youtube") return "youtube";
  if (accountProvider !== "facebook") return "linkedin";
  if (!pageRowId) return "facebook";
  const { data } = await backend
    .from("social_pages")
    .select("provider")
    .eq("id", pageRowId)
    .maybeSingle<{ provider: string }>();
  return data?.provider === "instagram" ? "instagram" : "facebook";
}

async function coverPath(backend: Backend, postId: string): Promise<string | null> {
  const { data } = await backend
    .from("post_media")
    .select("cover_path")
    .eq("post_id", postId)
    .maybeSingle<{ cover_path: string | null }>();
  return data?.cover_path ?? null;
}

/** A missing cover must not hold back the video. */
async function loadCover(path: string): Promise<Uint8Array | null> {
  try {
    const object = await s3.send(new GetObjectCommand({ Bucket: env("BUCKET_NAME"), Key: path }));
    return await object.Body!.transformToByteArray();
  } catch (error) {
    console.error("Could not load cover", error instanceof Error ? error.message : error);
    return null;
  }
}

/** Instagram downloads the video itself, so it gets a temporary link. */
async function reelUrl(backend: Backend, postId: string): Promise<string> {
  const { data: media, error } = await backend
    .from("post_media")
    .select("storage_path, mime_type")
    .eq("post_id", postId)
    .maybeSingle();
  if (error) throw new Error(`Could not load post media: ${error.message}`);
  if (!media?.mime_type.startsWith("video/")) {
    throw new FacebookPublishError("invalid_content", "Instagram Reels need a video.");
  }
  return getSignedUrl(
    s3,
    new GetObjectCommand({ Bucket: env("BUCKET_NAME"), Key: media.storage_path }),
    { expiresIn: 3600 },
  );
}

async function publishOne(
  backend: Backend,
  post: PostRow,
  mockModes: { linkedin: boolean; facebook: boolean },
  /** Nothing optional may still be waiting after this. */
  deadline: number,
): Promise<{ outcome: "published" | "retry" | "failed" | "skipped"; message: string }> {
  if (!post.social_account_id) {
    const message = "No social account is connected to this post.";
    await logAttempt(backend, {
      post,
      status: "failure",
      message,
      errorCode: "account_missing",
      isMock: false,
    });
    await backend.rpc("mark_post_failed", {
      p_post_id: post.id,
      p_error_code: "account_missing",
      p_error_message: `${message} Reconnect the account and reschedule it.`,
      p_http_status: null,
      p_retryable: false,
    });
    return { outcome: "failed", message: "account_missing" };
  }

  const { data: accountRow } = await backend
    .from("social_accounts")
    .select("provider, provider_account_id, user_id, workspace_id")
    .eq("id", post.social_account_id)
    .maybeSingle<AccountRow>();
  const provider = await targetProvider(backend, accountRow?.provider, post.social_page_id);
  // Instagram uses the Facebook member's token, mock switch and refresh flow.
  const usesFacebook = provider === "facebook" || provider === "instagram";
  const platform = platformName(provider);
  // Mock mode is per provider: a workspace can simulate Facebook while
  // LinkedIn publishing is live (or the other way round). Accounts created by
  // a mock connect route are always simulated, whatever this worker's env says:
  // their token can never resolve against the real API, and a real failure
  // would only hide the fact that nothing was ever connected.
  const mock = mockModes[usesFacebook ? "facebook" : "linkedin"] || isMockProviderAccountId(accountRow?.provider_account_id);

  const { tokens, error: tokenError } = await readTokens(backend, post.social_account_id);

  // Belt-and-braces ownership check: the worker uses the service role, so it
  // must never spend one workspace's token on another workspace's post. A
  // collaborator can publish through an account the workspace owner connected,
  // so compare against the account's owner and workspace, not the post author.
  if (
    !accountRow ||
    accountRow.workspace_id !== post.workspace_id ||
    (tokens && tokens.user_id !== accountRow.user_id)
  ) {
    const message = "This post's target does not belong to its workspace.";
    await logAttempt(backend, {
      post,
      status: "failure",
      message,
      provider,
      errorCode: "target_mismatch",
      isMock: false,
    });
    await backend.rpc("mark_post_failed", {
      p_post_id: post.id,
      p_error_code: "target_mismatch",
      p_error_message: message,
      p_http_status: null,
      p_retryable: false,
    });
    return { outcome: "failed", message: "target_mismatch" };
  }

  if (tokenError || !tokens || !tokens.access_token) {
    const message = tokenError
      ? `Could not read stored ${platform} credentials: ${tokenError}`
      : `${platform} credentials are missing. Reconnect the account.`;
    await backend
      .from("social_accounts")
      .update({ status: "needs_reconnect", last_error: message })
      .eq("id", post.social_account_id);
    await logAttempt(backend, {
      post,
      status: "failure",
      message,
      provider,
      errorCode: "account_disconnected",
      isMock: false,
    });
    await backend.rpc("mark_post_failed", {
      p_post_id: post.id,
      p_error_code: "account_disconnected",
      p_error_message: message,
      p_http_status: null,
      p_retryable: false,
    });
    return { outcome: "failed", message: "account_disconnected" };
  }

  if (tokens.status !== "connected") {
    const message = `The ${platform} account needs to be reconnected before publishing.`;
    await logAttempt(backend, {
      post,
      status: "failure",
      message,
      provider,
      errorCode: "account_reconnect_required",
      isMock: false,
    });
    await backend.rpc("mark_post_failed", {
      p_post_id: post.id,
      p_error_code: "account_reconnect_required",
      p_error_message: message,
      p_http_status: null,
      p_retryable: false,
    });
    return { outcome: "failed", message: "account_reconnect_required" };
  }

  // -------------------------------------------------------------------------
  // Provider-specific target verification
  // -------------------------------------------------------------------------
  let organizationId: string | null = null;
  let facebookPageId: string | null = null;

  if (usesFacebook) {
    if (!post.social_page_id) {
      const message = `This post targets ${platform} but no page is attached.`;
      await logAttempt(backend, {
        post,
        status: "failure",
        message,
        provider,
        errorCode: "page_missing",
        isMock: false,
      });
      await backend.rpc("mark_post_failed", {
        p_post_id: post.id,
        p_error_code: "page_missing",
        p_error_message: message,
        p_http_status: null,
        p_retryable: false,
      });
      return { outcome: "failed", message: "page_missing" };
    }

    const { data: page } = await backend
      .from("social_pages")
      .select("id, provider_page_id, name, can_publish, role")
      .eq("id", post.social_page_id)
      .eq("workspace_id", post.workspace_id)
      .eq("social_account_id", post.social_account_id)
      .eq("provider", provider)
      .maybeSingle<PageRow>();

    if (!page || !page.can_publish) {
      const message = !page
        ? `The selected ${platform} account is no longer available.`
        : "Your Facebook user no longer has a Page role that can create content. Ask a Page admin for an Editor or Admin role, then reconnect.";
      await logAttempt(backend, {
        post,
        status: "failure",
        message,
        provider,
        errorCode: "missing_permissions",
        isMock: false,
      });
      await backend.rpc("mark_post_failed", {
        p_post_id: post.id,
        p_error_code: "missing_permissions",
        p_error_message: message,
        p_http_status: 403,
        p_retryable: false,
      });
      return { outcome: "failed", message: "missing_permissions" };
    }
    facebookPageId = page.provider_page_id;
  } else if (post.target_type === "organization") {
    // Verify organization publishing rights against the stored LinkedIn state.
    if (!post.social_page_id) {
      const message = "This post targets a company page but no page is attached.";
      await logAttempt(backend, { post, status: "failure", message, provider, errorCode: "page_missing", isMock: false });
      await backend.rpc("mark_post_failed", {
        p_post_id: post.id,
        p_error_code: "page_missing",
        p_error_message: message,
        p_http_status: null,
        p_retryable: false,
      });
      return { outcome: "failed", message: "page_missing" };
    }

    const { data: page } = await backend
      .from("social_pages")
      .select("id, provider_page_id, name, can_publish, role")
      .eq("id", post.social_page_id)
      .eq("workspace_id", post.workspace_id)
      .eq("social_account_id", post.social_account_id)
      .eq("provider", "linkedin")
      .maybeSingle<PageRow>();

    const hasOrgScope = (tokens.scopes ?? []).includes("w_organization_social");
    if (!page || !page.can_publish || !hasOrgScope) {
      const message = !page
        ? "The selected company page is no longer available."
        : !hasOrgScope
          ? "The connected LinkedIn account is missing the w_organization_social permission. Reconnect with company page access."
          : "Your LinkedIn member no longer has an admin role on this company page.";
      await logAttempt(backend, {
        post,
        status: "failure",
        message,
        provider,
        errorCode: "missing_permissions",
        isMock: false,
      });
      await backend.rpc("mark_post_failed", {
        p_post_id: post.id,
        p_error_code: "missing_permissions",
        p_error_message: message,
        p_http_status: 403,
        p_retryable: false,
      });
      return { outcome: "failed", message: "missing_permissions" };
    }
    organizationId = page.provider_page_id;
  } else if (
    provider === "linkedin" &&
    tokens.scopes &&
    !tokens.scopes.includes("w_member_social")
  ) {
    const message =
      "The connected LinkedIn account is missing the w_member_social permission. Reconnect it to publish.";
    await logAttempt(backend, {
      post,
      status: "failure",
      message,
      provider,
      errorCode: "missing_permissions",
      isMock: false,
    });
    await backend.rpc("mark_post_failed", {
      p_post_id: post.id,
      p_error_code: "missing_permissions",
      p_error_message: message,
      p_http_status: 403,
      p_retryable: false,
    });
    return { outcome: "failed", message: "missing_permissions" };
  }

  await logAttempt(backend, {
    post,
    status: "started",
    message: mock
      ? `Mock publishing started (simulated — nothing is sent to ${platform}).`
      : `Publishing to ${platform}.`,
    provider,
    isMock: mock,
  });

  let accessToken = tokens.access_token;
  let refreshToken = tokens.refresh_token;
  let accessExpiresAt = tokens.access_token_expires_at;
  let refreshExpiresAt = tokens.refresh_token_expires_at;

  // -------------------------------------------------------------------------
  // Token refresh (provider-specific)
  // -------------------------------------------------------------------------
  const needsRefresh =
    usesFacebook
      ? tokenNeedsRefresh(accessExpiresAt, FACEBOOK_REFRESH_WINDOW_SECONDS)
      : tokenNeedsRefresh(accessExpiresAt);

  // Refreshed tokens are stored the same way the app stores them: encrypted.
  const accountId = post.social_account_id;

  if (!mock && needsRefresh) {
    try {
      if (usesFacebook) {
        const appId = env("FACEBOOK_APP_ID");
        const appSecret = env("FACEBOOK_APP_SECRET");
        const graphVersion = env("FACEBOOK_GRAPH_VERSION") || "v23.0";
        if (!appId || !appSecret) {
          throw new Error(
            "The Facebook access token is expiring and FACEBOOK_APP_ID / FACEBOOK_APP_SECRET are not configured on the worker. Reconnect the account.",
          );
        }

        const refreshed = await refreshFacebookToken({
          accessToken,
          appId,
          appSecret,
          graphVersion,
        });
        accessToken = refreshed.accessToken;
        accessExpiresAt = refreshed.expiresIn
          ? new Date(Date.now() + refreshed.expiresIn * 1000).toISOString()
          : null;

        await backend.rpc("store_social_tokens", {
          p_account_id: post.social_account_id,
          p_access_token: await encryptToken(accessToken, accountId, "access"),
          p_refresh_token: null,
          p_access_expires_at: accessExpiresAt,
          p_refresh_expires_at: null,
          p_scopes: tokens.scopes,
        });
      } else if (provider === "youtube") {
        const clientId = env("YOUTUBE_CLIENT_ID");
        const clientSecret = env("YOUTUBE_CLIENT_SECRET");
        if (!refreshToken || !clientId || !clientSecret) {
          throw new Error("The YouTube sign-in expired. Reconnect your channel.");
        }
        const refreshed = await refreshYouTubeToken({ refreshToken, clientId, clientSecret });
        accessToken = refreshed.accessToken;
        accessExpiresAt = refreshed.accessExpiresAt;

        // Google keeps the same refresh token.
        await backend.rpc("store_social_tokens", {
          p_account_id: post.social_account_id,
          p_access_token: await encryptToken(accessToken, accountId, "access"),
          p_refresh_token: await encryptToken(refreshToken, accountId, "refresh"),
          p_access_expires_at: accessExpiresAt,
          p_refresh_expires_at: refreshExpiresAt,
          p_scopes: tokens.scopes,
        });
      } else {
        // A refresh token only works with the app that issued it.
        const linkedInApp = isLinkedInPagesAccount(accountRow.provider_account_id)
          ? "LINKEDIN_PAGES"
          : "LINKEDIN";
        const clientId = env(`${linkedInApp}_CLIENT_ID`);
        const clientSecret = env(`${linkedInApp}_CLIENT_SECRET`);
        if (!refreshToken || !clientId || !clientSecret) {
          throw new Error(
            "The LinkedIn access token expired and cannot be refreshed. Reconnect your LinkedIn account.",
          );
        }

        const refreshed = await refreshLinkedInToken({
          refreshToken,
          clientId,
          clientSecret,
        });
        accessToken = refreshed.accessToken;
        refreshToken = refreshed.refreshToken ?? refreshToken;
        accessExpiresAt = refreshed.accessExpiresAt;
        refreshExpiresAt = refreshed.refreshExpiresAt ?? refreshExpiresAt;

        await backend.rpc("store_social_tokens", {
          p_account_id: post.social_account_id,
          p_access_token: await encryptToken(accessToken, accountId, "access"),
          p_refresh_token: await encryptToken(refreshToken, accountId, "refresh"),
          p_access_expires_at: accessExpiresAt,
          p_refresh_expires_at: refreshExpiresAt,
          p_scopes: tokens.scopes,
        });
      }
    } catch (error) {
      const message =
        error instanceof Error ? error.message : `${platform} token refresh failed.`;
      await backend
        .from("social_accounts")
        .update({ status: "needs_reconnect", last_error: message })
        .eq("id", post.social_account_id);
      await logAttempt(backend, {
        post,
        status: "failure",
        message,
        provider,
        errorCode: "token_refresh_failed",
        isMock: false,
      });
      await backend.rpc("mark_post_failed", {
        p_post_id: post.id,
        p_error_code: "token_refresh_failed",
        p_error_message: message,
        p_http_status: null,
        p_retryable: false,
      });
      return { outcome: "failed", message: "token_refresh_failed" };
    }
  }

  // -------------------------------------------------------------------------
  // Publish
  // -------------------------------------------------------------------------
  let result: PublishResult;
  let stillProcessing = false;
  let keptPrivate = false;
  let cover: Uint8Array | null = null;
  let coverError: string | null = null;
  try {
    const coverKey = mock ? null : await coverPath(backend, post.id);
    if (coverKey && provider !== "instagram") {
      cover = await loadCover(coverKey);
      if (!cover) coverError = "it could not be loaded from storage.";
    }
    if (mock) {
      result = buildMockResult(post, provider);
    } else if (provider === "youtube") {
      const media = await loadMedia(backend, post.id);
      if (!media?.mimeType.startsWith("video/")) {
        throw new YouTubePublishError("invalid_content", "YouTube Shorts need a video.");
      }
      const published = await publishYouTubeShort({
        accessToken,
        content: post.content,
        bytes: media.bytes,
        mimeType: media.mimeType,
      });
      keptPrivate = published.keptPrivate;
      result = published;
    } else if (provider === "instagram") {
      result = await publishInstagramReel({
        instagramId: facebookPageId!,
        caption: post.content,
        videoUrl: await reelUrl(backend, post.id),
        coverUrl: coverKey
          ? await getSignedUrl(s3, new GetObjectCommand({ Bucket: env("BUCKET_NAME"), Key: coverKey }), {
              expiresIn: 3600,
            })
          : null,
        accessToken,
        graphVersion: env("FACEBOOK_GRAPH_VERSION") || "v23.0",
      });
    } else if (provider === "facebook") {
      const media = await loadMedia(backend, post.id);
      const isVideo = Boolean(media?.mimeType.startsWith("video/"));
      const published = await publishToFacebookPage({
        postId: post.id,
        pageId: facebookPageId!,
        message: post.content,
        accessToken,
        graphVersion: env("FACEBOOK_GRAPH_VERSION") || "v23.0",
        image: isVideo ? null : media,
        video: isVideo ? media : null,
      });
      stillProcessing = Boolean(published.stillProcessing);
      result = published;
    } else {
      const media = await loadMedia(backend, post.id);
      const isVideo = Boolean(media?.mimeType.startsWith("video/"));
      result = await publishToLinkedIn({
        postId: post.id,
        memberId: tokens.provider_account_id,
        organizationId,
        commentary: post.content,
        idempotencyKey: post.idempotency_key,
        accessToken,
        apiVersion: env("LINKEDIN_API_VERSION") || "202610",
        image: isVideo ? null : media,
        video: isVideo ? media : null,
        cover,
        onCoverError: (reason) => {
          coverError = reason;
        },
      });
    }
  } catch (error) {
    const publishError: PublishFailure =
      error instanceof LinkedInPublishError ||
      error instanceof FacebookPublishError ||
      error instanceof YouTubePublishError
        ? {
            code: error.code,
            message: error.message,
            httpStatus: error.httpStatus,
            retryable: error.retryable,
            details: error.details,
          }
        : {
            code: "unknown_error",
            message: error instanceof Error ? error.message : "Publishing failed.",
            httpStatus: null,
            retryable: isRetryableError(error) || isRetryableFacebookError(error),
            details: null,
          };

    if (
      publishError.code === "invalid_token" ||
      publishError.code === "expired_token" ||
      publishError.code === "app_access_blocked"
    ) {
      await backend
        .from("social_accounts")
        .update({ status: "needs_reconnect", last_error: publishError.message })
        .eq("id", post.social_account_id);
    }

    // LinkedIn rejects identical commentary with 400/409 and tells us which
    // share already exists. That share is live, so link it instead of leaving
    // the post failed forever (and never retry a guaranteed duplicate).
    const duplicateUrn =
      provider === "linkedin" && /duplicate/i.test(publishError.message)
        ? extractDuplicateUrn(publishError.message)
        : null;
    if (duplicateUrn) {
      const providerPostUrl = `https://www.linkedin.com/feed/update/${encodeURIComponent(duplicateUrn)}`;
      const { data: linked, error: linkError } = await backend.rpc("mark_post_published", {
        p_post_id: post.id,
        p_provider_post_id: duplicateUrn,
        p_provider_post_url: providerPostUrl,
        p_is_mock: false,
        p_http_status: publishError.httpStatus,
      });
      if (!linkError && linked === true) {
        await logAttempt(backend, {
          post,
          status: "success",
          message:
            "LinkedIn already had this exact post. LINKFLOW linked the existing share instead of publishing a duplicate.",
          provider,
          providerPostId: duplicateUrn,
          httpStatus: publishError.httpStatus,
          isMock: false,
          metadata: { duplicate: true, existingUrn: duplicateUrn },
        });
        return { outcome: "published", message: duplicateUrn };
      }
      if (linkError) {
        console.error("Could not link duplicate LinkedIn post", linkError.message);
      }
    }

    const { data: nextStatus, error: failError } = await backend.rpc("mark_post_failed", {
      p_post_id: post.id,
      p_error_code: publishError.code,
      p_error_message: publishError.message,
      p_http_status: publishError.httpStatus,
      p_retryable: publishError.retryable,
    });
    if (failError) console.error("mark_post_failed failed", failError.message);

    const willRetry = nextStatus === "scheduled";
    await logAttempt(backend, {
      post,
      status: willRetry ? "retry_scheduled" : "failure",
      message: publishError.message,
      provider,
      errorCode: publishError.code,
      httpStatus: publishError.httpStatus,
      isMock: mock,
      metadata: publishError.details ? { details: publishError.details } : undefined,
    });

    return {
      outcome: willRetry ? "retry" : "failed",
      message: publishError.code,
    };
  }

  const { data: marked, error: markError } = await backend.rpc("mark_post_published", {
    p_post_id: post.id,
    p_provider_post_id: result.providerPostId,
    p_provider_post_url: result.providerPostUrl,
    p_is_mock: result.isMock,
    p_http_status: result.httpStatus,
  });

  if (markError || marked !== true) {
    // The provider accepted the post but the local state was already changed.
    // This is the rare "at-least-once" window documented in the README.
    await logAttempt(backend, {
      post,
      status: "skipped",
      message: `${platform} accepted the post but LINKFLOW could not transition it (it may already be published). Manual review required.`,
      provider,
      errorCode: "state_transition_conflict",
      providerPostId: result.providerPostId,
      isMock: result.isMock,
      metadata: { markError: markError?.message ?? null },
    });
    return { outcome: "skipped", message: "state_transition_conflict" };
  }

  await logAttempt(backend, {
    post,
    status: "success",
    message: result.isMock
      ? `Mock publish completed. No content was sent to ${platform}.`
      : keptPrivate
        ? "Uploaded to YouTube as private. YouTube does this until your Google API project passes its audit."
      : stillProcessing
        ? "Facebook accepted the Reel and is still processing it. Check the Page to confirm it appears."
        : `Published to ${platform}.`,
    provider,
    providerPostId: result.providerPostId,
    httpStatus: result.httpStatus,
    isMock: result.isMock,
    metadata: { providerPostUrl: result.providerPostUrl, imageUrn: result.imageUrn },
  });

  // Facebook and YouTube take a cover only once the video exists. Like the
  // comment below, a failure is noted and the published post stays published.
  if (cover && !result.isMock && (provider === "youtube" || provider === "facebook")) {
    try {
      if (provider === "youtube") {
        await setYouTubeThumbnail({
          accessToken,
          videoId: result.providerPostId,
          cover,
          deadline: Math.min(Date.now() + COVER_WAIT_MS, deadline),
        });
      } else {
        await setFacebookReelCover({
          pageId: facebookPageId!,
          videoId: result.providerPostId,
          accessToken,
          graphVersion: env("FACEBOOK_GRAPH_VERSION") || "v23.0",
          cover,
        });
      }
    } catch (error) {
      coverError = error instanceof Error ? error.message : "unknown error";
    }
  }
  if (coverError) {
    await logAttempt(backend, {
      post,
      status: "skipped",
      message: `Post published, but the cover image could not be set: ${coverError}`,
      provider,
      providerPostId: result.providerPostId,
      errorCode: "cover_failed",
      isMock: false,
    });
  }

  // The optional first comment is best-effort: the post is already live, so a
  // comment failure must never flip the post to failed or trigger a re-publish.
  if (
    !result.isMock &&
    (provider === "linkedin" || provider === "facebook") &&
    post.first_comment?.trim()
  ) {
    try {
      if (provider === "facebook") {
        await commentOnFacebookPost({
          pageId: facebookPageId!,
          postId: result.providerPostId,
          message: post.first_comment.trim(),
          accessToken,
          graphVersion: env("FACEBOOK_GRAPH_VERSION") || "v23.0",
        });
      } else {
        await commentOnLinkedInPost({
          providerPostId: result.providerPostId,
          memberId: tokens.provider_account_id,
          organizationId,
          message: post.first_comment.trim(),
          accessToken,
          apiVersion: env("LINKEDIN_API_VERSION") || "202610",
        });
      }
      await logAttempt(backend, {
        post,
        status: "success",
        message: "First comment posted.",
        provider,
        providerPostId: result.providerPostId,
        httpStatus: 200,
        isMock: false,
        metadata: { firstComment: true },
      });
    } catch (error) {
      await logAttempt(backend, {
        post,
        status: "skipped",
        message: `Post published, but the first comment could not be added: ${
          error instanceof Error ? error.message : "unknown error"
        }`,
        provider,
        providerPostId: result.providerPostId,
        errorCode: "first_comment_failed",
        isMock: false,
      });
    }
  }

  return { outcome: "published", message: result.providerPostId };
}

type EngagementSummary = {
  engagementSynced: number;
  engagementFailed: number;
  errors: string[];
};

type EngagementRow = {
  id: string;
  user_id: string;
  social_account_id: string | null;
  social_page_id: string | null;
  provider_post_id: string | null;
};

/**
 * Refresh like/comment counts for recently published posts. Runs at the end of
 * every worker tick; each post is refreshed about once every 15 minutes so the
 * provider APIs are never hammered. Only the last 30 days are refreshed: older
 * posts are unlikely to change and would otherwise consume the whole provider
 * rate-limit budget forever. Failures are recorded on the post and never block
 * publishing.
 */
async function syncEngagement(
  backend: Backend,
  summary: EngagementSummary,
) {
  const cutoff = new Date(Date.now() - 15 * 60 * 1000).toISOString();
  const publishedCutoff = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();
  const { data, error } = await backend
    .from("posts")
    .select("id, user_id, social_account_id, social_page_id, provider_post_id")
    // Set only when Instagram published without returning a media id.
    .not("provider_post_id", "like", "container:%")
    .eq("status", "published")
    .eq("is_mock", false)
    .not("provider_post_id", "is", null)
    .gte("published_at", publishedCutoff)
    .or(`engagement_synced_at.is.null,engagement_synced_at.lt.${cutoff}`)
    .order("engagement_synced_at", { ascending: true, nullsFirst: true })
    .limit(10);

  if (error) {
    console.error("Engagement query failed", error.message);
    summary.errors.push(`engagement query: ${error.message}`);
    return;
  }

  for (const row of (data ?? []) as EngagementRow[]) {
    try {
      if (!row.social_account_id) continue;

      const { tokens } = await readTokens(backend, row.social_account_id);
      if (!tokens?.access_token) continue;

      const { data: account } = await backend
        .from("social_accounts")
        .select("provider")
        .eq("id", row.social_account_id)
        .maybeSingle<{ provider: Provider }>();
      const provider = await targetProvider(backend, account?.provider, row.social_page_id);

      let counts;
      if (provider === "youtube") {
        // Google tokens last an hour, so an older post needs a fresh one.
        let accessToken = tokens.access_token;
        if (tokens.refresh_token && tokenNeedsRefresh(tokens.access_token_expires_at)) {
          accessToken = (
            await refreshYouTubeToken({
              refreshToken: tokens.refresh_token,
              clientId: env("YOUTUBE_CLIENT_ID"),
              clientSecret: env("YOUTUBE_CLIENT_SECRET"),
            })
          ).accessToken;
        }
        counts = await fetchYouTubeEngagement({
          accessToken,
          providerPostId: row.provider_post_id!,
        });
      } else if (provider !== "linkedin") {
        if (!row.social_page_id) continue;
        const { data: page } = await backend
          .from("social_pages")
          .select("provider_page_id")
          .eq("id", row.social_page_id)
          .maybeSingle<{ provider_page_id: string }>();
        if (!page?.provider_page_id) continue;

        counts = provider === "instagram"
          ? await fetchInstagramEngagement({
              accessToken: tokens.access_token,
              instagramId: page.provider_page_id,
              graphVersion: env("FACEBOOK_GRAPH_VERSION") || "v23.0",
              providerPostId: row.provider_post_id!,
            })
          : await fetchFacebookEngagement({
          accessToken: tokens.access_token,
          pageId: page.provider_page_id,
          graphVersion: env("FACEBOOK_GRAPH_VERSION") || "v23.0",
          providerPostId: row.provider_post_id,
        });
      } else {
        counts = await fetchLinkedInEngagement({
          accessToken: tokens.access_token,
          apiVersion: env("LINKEDIN_API_VERSION") || "202610",
          providerPostId: row.provider_post_id,
        });
      }

      await backend
        .from("posts")
        .update({
          like_count: counts.likes,
          comment_count: counts.comments,
          share_count: counts.shares,
          engagement_synced_at: new Date().toISOString(),
          engagement_error: null,
        })
        .eq("id", row.id);

      summary.engagementSynced += 1;
    } catch (error) {
      const message = error instanceof Error ? error.message : "Engagement sync failed.";
      const unavailable = error instanceof EngagementUnavailableError;

      // "Unavailable" means the provider has no stats for this post type. Move
      // the timestamp forward so we do not ask again every minute, but keep the
      // UI clean instead of showing a permanent error.
      await backend
        .from("posts")
        .update({
          engagement_synced_at: new Date().toISOString(),
          engagement_error: unavailable ? null : message.slice(0, 300),
        })
        .eq("id", row.id);

      summary.engagementFailed += 1;
      if (!unavailable) summary.errors.push(`engagement ${row.id}: ${message}`);
    }
  }
}

const SWEEP_DELAY_MS = 60_000;

/**
 * Book the next wake-up for the earliest thing that will be due. There is one
 * schedule, re-booked each time. It is not deleted after firing, which could
 * race with the run that is booking the next one.
 */
async function scheduleNextRun(backend: Backend, functionArn: string) {
  const { data, error } = await backend.rpc("next_due_at");
  if (error) throw new Error(`next_due_at failed: ${error.message}`);
  if (!data) return null;

  // Scheduler wants a future time, to the second, without a zone suffix.
  const at = new Date(Math.max(new Date(data as string).getTime(), Date.now() + SWEEP_DELAY_MS))
    .toISOString()
    .slice(0, 19);
  const schedule = {
    Name: env("SCHEDULE_NAME"),
    ScheduleExpression: `at(${at})`,
    FlexibleTimeWindow: { Mode: "OFF" as const },
    Target: { Arn: functionArn, RoleArn: env("SCHEDULE_ROLE_ARN") },
  };
  try {
    await scheduler.send(new UpdateScheduleCommand(schedule));
  } catch (error) {
    if (!(error instanceof ResourceNotFoundException)) throw error;
    await scheduler.send(new CreateScheduleCommand(schedule));
  }
  return at;
}

async function publishDuePosts(backend: Backend) {
  const mockModes = {
    linkedin: env("LINKEDIN_MOCK_MODE") === "true",
    facebook: env("FACEBOOK_MOCK_MODE") === "true",
  };
  if ((mockModes.linkedin || mockModes.facebook) && env("LINKFLOW_ENV") === "production") {
    throw new Error(
      "Mock publishing is enabled in a production environment. Refusing to run so mock results are never mistaken for real publishing.",
    );
  }

  const startedAt = Date.now();
  const summary = {
    worker: workerId,
    mock: mockModes,
    claimed: 0,
    published: 0,
    retry: 0,
    failed: 0,
    skipped: 0,
    engagementSynced: 0,
    engagementFailed: 0,
    errors: [] as string[],
  };

  const { data: claimed, error: claimError } = await backend.rpc("claim_due_posts", {
    p_worker: workerId,
    p_limit: 20,
  });

  if (claimError) {
    console.error("claim_due_posts failed", claimError.message);
    throw new Error(claimError.message);
  }

  const posts = (claimed ?? []) as PostRow[];
  summary.claimed = posts.length;

  for (const post of posts) {
    // A Reel can take a minute to upload and process. Being killed mid-publish
    // risks a duplicate, so hand unstarted posts to the next tick instead.
    if (Date.now() - startedAt > START_BUDGET_MS) {
      const { error } = await backend
        .from("posts")
        .update({
          status: "scheduled",
          attempt_count: post.attempt_count - 1,
          locked_at: null,
          locked_by: null,
        })
        .eq("id", post.id)
        .eq("status", "processing");
      if (error) summary.errors.push(`${post.id}: ${error.message}`);
      continue;
    }

    try {
      const result = await publishOne(backend, post, mockModes, startedAt + COVER_DEADLINE_MS);
      if (result.outcome === "published") summary.published++;
      else if (result.outcome === "retry") summary.retry++;
      else if (result.outcome === "skipped") summary.skipped++;
      else summary.failed++;
    } catch (error) {
      // Last-resort safety: never leave a claimed post stuck in processing.
      const message = error instanceof Error ? error.message : "Unexpected worker error";
      summary.failed++;
      summary.errors.push(`${post.id}: ${message}`);
      console.error("Unexpected publish error", post.id, message);
      await backend.rpc("mark_post_failed", {
        p_post_id: post.id,
        p_error_code: "worker_error",
        p_error_message: "An unexpected publishing error occurred. LINKFLOW will retry automatically.",
        p_http_status: null,
        p_retryable: true,
      }).then(({ error: rpcError }) => {
        if (rpcError) console.error("cleanup mark_post_failed failed", rpcError.message);
      });
    }
  }

  await syncEngagement(backend, summary);

  return { ...summary, durationMs: Date.now() - startedAt };
}

type LambdaEvent = {
  requestContext?: { http?: { method?: string } };
  headers?: Record<string, string>;
};

export async function handler(event: LambdaEvent, context: { invokedFunctionArn: string }) {
  if (!env("AMPLIFY_BACKEND_URL")) throw new Error("AMPLIFY_BACKEND_URL is not set.");
  const backend = createBackend();

  // Function URL: the app saying that what is due has changed.
  if (event.requestContext?.http) {
    const secret = env("CRON_SECRET");
    if (
      event.requestContext.http.method !== "POST" ||
      !secret ||
      !timingSafeEqual(event.headers?.["x-cron-secret"] ?? "", secret)
    ) {
      return json({ error: "Unauthorized" }, 401);
    }
    return json({ nextRunAt: await scheduleNextRun(backend, context.invokedFunctionArn) }, 202);
  }

  try {
    const summary = await publishDuePosts(backend);
    console.log(JSON.stringify(summary));
    return summary;
  } finally {
    await scheduleNextRun(backend, context.invokedFunctionArn);
  }
}
