/**
 * LINKFLOW · YouTube Shorts publishing
 *
 * A vertical video of up to three minutes uploaded with videos.insert is a
 * Short. There is no separate Shorts API.
 *
 * Docs: https://developers.google.com/youtube/v3/docs/videos/insert
 *       https://developers.google.com/youtube/v3/guides/using_resumable_upload_protocol
 */
const UPLOAD_URL = "https://www.googleapis.com/upload/youtube/v3/videos";
const API_URL = "https://www.googleapis.com/youtube/v3";
export const YOUTUBE_TOKEN_URL = "https://oauth2.googleapis.com/token";

export type YouTubeErrorCode =
  | "invalid_token"
  | "expired_token"
  | "missing_permissions"
  | "rate_limited"
  | "network_error"
  | "invalid_content"
  | "youtube_server_error"
  | "unknown_error";

export class YouTubePublishError extends Error {
  code: YouTubeErrorCode;
  httpStatus: number | null;
  retryable: boolean;
  details: string | null;

  constructor(
    code: YouTubeErrorCode,
    message: string,
    options: { httpStatus?: number | null; retryable?: boolean; details?: string | null } = {},
  ) {
    super(message);
    this.name = "YouTubePublishError";
    this.code = code;
    this.httpStatus = options.httpStatus ?? null;
    this.retryable = options.retryable ?? false;
    this.details = options.details ?? null;
  }
}

function errorFor(status: number, body: string, context: string) {
  const options = { httpStatus: status, details: `${context}: ${body.slice(0, 800)}` };
  if (status === 401) {
    return new YouTubePublishError(
      "invalid_token",
      "YouTube rejected the access token. Reconnect your channel.",
      options,
    );
  }
  if (status === 429 || /quotaExceeded|rateLimitExceeded|uploadLimitExceeded/.test(body)) {
    return new YouTubePublishError(
      "rate_limited",
      "YouTube's upload limit was reached. LINKFLOW will retry automatically.",
      { ...options, retryable: true },
    );
  }
  if (status === 403) {
    return new YouTubePublishError(
      "missing_permissions",
      "YouTube denied the upload. Reconnect your channel and allow uploading.",
      options,
    );
  }
  if (status >= 500) {
    return new YouTubePublishError(
      "youtube_server_error",
      "YouTube is temporarily unavailable. LINKFLOW will retry automatically.",
      { ...options, retryable: true },
    );
  }
  return new YouTubePublishError("invalid_content", "YouTube rejected the video.", options);
}

/** The first line becomes the title; YouTube forbids angle brackets. */
export function youtubeMetadata(content: string) {
  const clean = content.replace(/[<>]/g, "").trim();
  const firstLine = clean.split("\n")[0]?.trim() ?? "";
  return { title: firstLine.slice(0, 100) || "Short", description: clean.slice(0, 5000) };
}

export async function publishYouTubeShort(input: {
  accessToken: string;
  content: string;
  bytes: Uint8Array;
  mimeType: string;
  fetchImpl?: typeof fetch;
}): Promise<{
  providerPostId: string;
  providerPostUrl: string;
  httpStatus: number;
  isMock: false;
  imageUrn: null;
  keptPrivate: boolean;
}> {
  const fetchImpl = input.fetchImpl ?? fetch;
  const size = input.bytes.byteLength;
  const auth = { Authorization: `Bearer ${input.accessToken}` };

  const request = async (url: string, init: RequestInit, ms: number) => {
    try {
      return await fetchImpl(url, { ...init, signal: AbortSignal.timeout(ms) });
    } catch (error) {
      throw new YouTubePublishError(
        "network_error",
        "Could not reach YouTube. LINKFLOW will retry automatically.",
        { retryable: true, details: error instanceof Error ? error.message : String(error) },
      );
    }
  };

  const session = await request(
    `${UPLOAD_URL}?uploadType=resumable&part=snippet,status`,
    {
      method: "POST",
      headers: {
        ...auth,
        "Content-Type": "application/json; charset=UTF-8",
        "X-Upload-Content-Length": String(size),
        "X-Upload-Content-Type": input.mimeType,
      },
      body: JSON.stringify({
        snippet: { ...youtubeMetadata(input.content), categoryId: "22" },
        status: { privacyStatus: "public", selfDeclaredMadeForKids: false },
      }),
    },
    30_000,
  );
  if (!session.ok) throw errorFor(session.status, await session.text(), "start upload");
  const location = session.headers.get("location") ?? "";
  // The token is sent to this URL, so only ever trust Google's host.
  if (!location.startsWith("https://www.googleapis.com/")) {
    throw new YouTubePublishError(
      "youtube_server_error",
      "YouTube did not open an upload session. LINKFLOW will retry automatically.",
      { retryable: true },
    );
  }

  let response: Response | null = null;
  try {
    response = await request(
      location,
      {
        method: "PUT",
        headers: { ...auth, "Content-Type": input.mimeType },
        body: input.bytes as unknown as BodyInit,
      },
      90_000,
    );
  } catch {
    response = null;
  }

  if (!response?.ok) {
    if (response && response.status < 500) {
      throw errorFor(response.status, await response.text(), "upload video");
    }
    // The connection broke: ask the session what arrived before doing anything.
    response = await request(
      location,
      { method: "PUT", headers: { ...auth, "Content-Range": `bytes */${size}` } },
      30_000,
    ).catch(() => null);
    if (response?.status === 308) {
      throw new YouTubePublishError(
        "network_error",
        "The upload to YouTube was interrupted. LINKFLOW will retry automatically.",
        { retryable: true },
      );
    }
    if (!response?.ok) {
      throw new YouTubePublishError(
        "unknown_error",
        "YouTube did not confirm the upload. Check your channel before retrying, so it is not posted twice.",
      );
    }
  }

  const video = (await response.json().catch(() => ({}))) as {
    id?: string;
    status?: { privacyStatus?: string };
  };
  if (!video.id) {
    throw new YouTubePublishError(
      "unknown_error",
      "YouTube returned no video id. Check your channel before retrying.",
    );
  }
  return {
    providerPostId: video.id,
    providerPostUrl: `https://www.youtube.com/shorts/${encodeURIComponent(video.id)}`,
    httpStatus: 200,
    isMock: false,
    imageUrn: null,
    keptPrivate: video.status?.privacyStatus === "private",
  };
}

const THUMBNAIL_URL = "https://www.googleapis.com/upload/youtube/v3/thumbnails/set";
const PROCESSING_POLL_MS = 5_000;

/**
 * Sets a Short's cover. YouTube only takes one once the video has been
 * processed, so this waits until `deadline` for that. Custom covers also need a
 * phone-verified channel.
 */
export async function setYouTubeThumbnail(input: {
  accessToken: string;
  videoId: string;
  cover: Uint8Array;
  deadline: number;
  fetchImpl?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
}): Promise<void> {
  const fetchImpl = input.fetchImpl ?? fetch;
  const sleep = input.sleep ?? ((ms: number) => new Promise<void>((done) => setTimeout(done, ms)));
  const auth = { Authorization: `Bearer ${input.accessToken}` };

  while (Date.now() < input.deadline) {
    const response = await fetchImpl(
      `${API_URL}/videos?${new URLSearchParams({ part: "processingDetails", id: input.videoId })}`,
      { headers: auth, signal: AbortSignal.timeout(10_000) },
    );
    const json = (await response.json().catch(() => ({}))) as {
      items?: Array<{ processingDetails?: { processingStatus?: string } }>;
    };
    const status = json.items?.[0]?.processingDetails?.processingStatus;
    if (!response.ok || status !== "processing") break;
    await sleep(PROCESSING_POLL_MS);
  }

  const response = await fetchImpl(
    `${THUMBNAIL_URL}?${new URLSearchParams({ videoId: input.videoId, uploadType: "media" })}`,
    {
      method: "POST",
      headers: { ...auth, "Content-Type": "image/jpeg" },
      body: input.cover as unknown as BodyInit,
      signal: AbortSignal.timeout(30_000),
    },
  );
  if (!response.ok) {
    throw new YouTubePublishError(
      "invalid_content",
      response.status === 403
        ? "Custom covers need a phone-verified channel (youtube.com/verify)."
        : "YouTube did not accept the cover. It may still have been processing the video.",
      { httpStatus: response.status, details: (await response.text()).slice(0, 500) },
    );
  }
}

export async function refreshYouTubeToken(input: {
  refreshToken: string;
  clientId: string;
  clientSecret: string;
  fetchImpl?: typeof fetch;
}): Promise<{ accessToken: string; accessExpiresAt: string | null }> {
  const response = await (input.fetchImpl ?? fetch)(YOUTUBE_TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "refresh_token",
      refresh_token: input.refreshToken,
      client_id: input.clientId,
      client_secret: input.clientSecret,
    }),
  });
  const json = (await response.json().catch(() => ({}))) as {
    access_token?: string;
    expires_in?: number;
  };
  if (!response.ok || !json.access_token) {
    throw new YouTubePublishError(
      "expired_token",
      "The YouTube sign-in expired. Reconnect your channel.",
      { httpStatus: response.status },
    );
  }
  return {
    accessToken: json.access_token,
    accessExpiresAt: json.expires_in
      ? new Date(Date.now() + json.expires_in * 1000).toISOString()
      : null,
  };
}

export async function fetchYouTubeEngagement(input: {
  accessToken: string;
  providerPostId: string;
  fetchImpl?: typeof fetch;
}): Promise<{ likes: number; comments: number; shares: number }> {
  const response = await (input.fetchImpl ?? fetch)(
    `${API_URL}/videos?${new URLSearchParams({ part: "statistics", id: input.providerPostId })}`,
    {
      headers: { Authorization: `Bearer ${input.accessToken}` },
      signal: AbortSignal.timeout(10_000),
    },
  );
  if (!response.ok) throw errorFor(response.status, await response.text(), "read stats");
  const json = (await response.json()) as {
    items?: Array<{ statistics?: { likeCount?: string; commentCount?: string } }>;
  };
  const statistics = json.items?.[0]?.statistics;
  return {
    likes: Number(statistics?.likeCount) || 0,
    comments: Number(statistics?.commentCount) || 0,
    shares: 0,
  };
}
