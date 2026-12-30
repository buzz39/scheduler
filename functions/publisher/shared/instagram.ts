/**
 * LINKFLOW · Instagram Reels publishing
 *
 * Uses the Facebook Login connection: the Page linked to the Instagram
 * professional account supplies the token. Publishing is three steps: create a
 * container (Instagram downloads the video from `videoUrl`), wait until it is
 * processed, then publish it. Nothing is public before the last step.
 *
 * Docs: https://developers.facebook.com/documentation/instagram-platform/content-publishing
 */
import { FacebookPublishError, classifyFacebookStatus, graphBaseUrl } from "./facebook.ts";

const REQUEST_TIMEOUT_MS = 30_000;
const POLL_MS = 5_000;
const PROCESSING_WINDOW_MS = 100_000;

type Common = {
  accessToken: string;
  instagramId: string;
  graphVersion: string;
  fetchImpl?: typeof fetch;
};

async function graph(
  input: Common,
  path: string,
  params: Record<string, string>,
  method: "GET" | "POST",
  context: string,
): Promise<Record<string, unknown>> {
  const fetchImpl = input.fetchImpl ?? fetch;
  const query = new URLSearchParams(params);
  const url = `${graphBaseUrl(input.graphVersion)}/${path}`;
  let response: Response;
  let text: string;
  try {
    response = await fetchImpl(method === "GET" ? `${url}?${query}` : url, {
      method,
      body: method === "POST" ? query : undefined,
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    text = await response.text();
  } catch (error) {
    throw new FacebookPublishError(
      "network_error",
      "Could not reach Instagram. LINKFLOW will retry automatically.",
      { retryable: true, details: error instanceof Error ? error.message : String(error) },
    );
  }
  if (!response.ok) {
    const classified = classifyFacebookStatus(response.status, text);
    throw new FacebookPublishError(
      classified.code,
      classified.message.replaceAll("Facebook", "Instagram"),
      {
        httpStatus: response.status,
        retryable: classified.retryable,
        details: `${context}: ${text.slice(0, 800)}`,
      },
    );
  }
  try {
    return JSON.parse(text) as Record<string, unknown>;
  } catch {
    return {};
  }
}

/** The Page token of whichever Page is linked to this Instagram account. */
export async function fetchInstagramToken(input: Common): Promise<string> {
  let after = "";
  for (let request = 0; request < 10; request += 1) {
    const json = await graph(
      input,
      "me/accounts",
      {
        fields: "access_token,instagram_business_account",
        limit: "100",
        access_token: input.accessToken,
        ...(after ? { after } : {}),
      },
      "GET",
      "list pages",
    );
    const pages = (json.data ?? []) as Array<{
      access_token?: string;
      instagram_business_account?: { id?: string };
    }>;
    const match = pages.find((page) => page.instagram_business_account?.id === input.instagramId);
    if (match?.access_token) return match.access_token;
    const paging = json.paging as { next?: string; cursors?: { after?: string } } | undefined;
    after = paging?.next ? (paging.cursors?.after ?? "") : "";
    if (!after) break;
  }
  throw new FacebookPublishError(
    "missing_permissions",
    "This Instagram account is no longer linked to a Page you manage. Reconnect Facebook.",
  );
}

export async function publishInstagramReel(
  input: Common & {
    caption: string;
    videoUrl: string;
    coverUrl?: string | null;
    sleep?: (ms: number) => Promise<void>;
  },
): Promise<{
  providerPostId: string;
  providerPostUrl: string | null;
  httpStatus: number;
  isMock: false;
  imageUrn: null;
}> {
  const sleep = input.sleep ?? ((ms: number) => new Promise<void>((done) => setTimeout(done, ms)));
  const token = await fetchInstagramToken(input);
  const account = encodeURIComponent(input.instagramId);

  const container = await graph(
    input,
    `${account}/media`,
    {
      media_type: "REELS",
      video_url: input.videoUrl,
      caption: input.caption,
      share_to_feed: "true",
      ...(input.coverUrl ? { cover_url: input.coverUrl } : {}),
      access_token: token,
    },
    "POST",
    "create reel container",
  );
  const containerId = typeof container.id === "string" ? container.id : "";
  if (!containerId) {
    throw new FacebookPublishError(
      "facebook_server_error",
      "Instagram did not accept the video. LINKFLOW will retry automatically.",
      { retryable: true },
    );
  }

  const readStatus = async () =>
    graph(
      input,
      encodeURIComponent(containerId),
      { fields: "status_code,status", access_token: token },
      "GET",
      "read reel status",
    );

  let ready = false;
  for (let waited = 0; waited <= PROCESSING_WINDOW_MS; waited += POLL_MS) {
    const status = await readStatus();
    if (status.status_code === "FINISHED") {
      ready = true;
      break;
    }
    if (status.status_code === "ERROR" || status.status_code === "EXPIRED") {
      throw new FacebookPublishError(
        "invalid_content",
        `Instagram could not process this Reel: ${String(status.status ?? "check the video format and length.")}`,
      );
    }
    await sleep(POLL_MS);
  }
  if (!ready) {
    // Nothing is public yet, so a fresh attempt cannot post twice.
    throw new FacebookPublishError(
      "facebook_server_error",
      "Instagram is still processing the video. LINKFLOW will retry automatically.",
      { retryable: true },
    );
  }

  let mediaId = "";
  try {
    const published = await graph(
      input,
      `${account}/media_publish`,
      { creation_id: containerId, access_token: token },
      "POST",
      "publish reel",
    );
    mediaId = typeof published.id === "string" ? published.id : "";
  } catch (error) {
    const definite =
      error instanceof FacebookPublishError &&
      !["network_error", "facebook_server_error", "unknown_error"].includes(error.code);
    if (definite) throw error;
  }

  if (!mediaId) {
    // Unclear whether it went out. Retrying blindly could post it twice.
    const status = await readStatus().catch(() => null);
    if (status?.status_code !== "PUBLISHED") {
      throw new FacebookPublishError(
        "unknown_error",
        "Instagram did not confirm the Reel. Check your profile before retrying, so it is not posted twice.",
        { retryable: false },
      );
    }
    return {
      providerPostId: `container:${containerId}`,
      providerPostUrl: null,
      httpStatus: 200,
      isMock: false,
      imageUrn: null,
    };
  }

  const media = await graph(
    input,
    encodeURIComponent(mediaId),
    { fields: "permalink", access_token: token },
    "GET",
    "read permalink",
  ).catch(() => null);

  return {
    providerPostId: mediaId,
    providerPostUrl: typeof media?.permalink === "string" ? media.permalink : null,
    httpStatus: 200,
    isMock: false,
    imageUrn: null,
  };
}

export async function fetchInstagramEngagement(
  input: Common & { providerPostId: string },
): Promise<{ likes: number; comments: number; shares: number }> {
  const token = await fetchInstagramToken(input);
  const json = await graph(
    input,
    encodeURIComponent(input.providerPostId),
    { fields: "like_count,comments_count", access_token: token },
    "GET",
    "read reel stats",
  );
  return {
    likes: Number(json.like_count) || 0,
    comments: Number(json.comments_count) || 0,
    shares: 0,
  };
}
