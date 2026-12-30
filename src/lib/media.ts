/** Upload rules shared by the composer and the server actions. */

export const IMAGE_MIME_TYPES = ["image/jpeg", "image/png", "image/webp"];
/** Video is published as a Reel, so it is only accepted for Facebook Pages. */
export const VIDEO_MIME_TYPES = ["video/mp4", "video/quicktime"];

export const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
/** Keep in step with the post-media upload limit. */
export const MAX_VIDEO_BYTES = 200 * 1024 * 1024;
/** Video covers are JPEG: the one format every platform takes. */
export const MAX_COVER_BYTES = 2 * 1024 * 1024;

export function isVideoMime(mime: string | null | undefined) {
  return Boolean(mime && VIDEO_MIME_TYPES.includes(mime));
}

export function isAllowedMime(mime: string) {
  return IMAGE_MIME_TYPES.includes(mime) || VIDEO_MIME_TYPES.includes(mime);
}

export function extForMime(mime: string) {
  if (mime === "image/png") return "png";
  if (mime === "image/webp") return "webp";
  if (mime === "video/mp4") return "mp4";
  if (mime === "video/quicktime") return "mov";
  return "jpg";
}

/** Facebook's published Reel limits. Returns a message when a clip breaks one. */
export function reelProblem(video: { duration: number; width: number; height: number }) {
  if (video.duration < 3 || video.duration > 90) return "Reels must be between 3 and 90 seconds long.";
  if (video.height <= video.width) return "Reels must be vertical (9:16).";
  if (video.width < 540 || video.height < 960) return "Reels need a resolution of at least 540 × 960.";
  return null;
}

export const INSTAGRAM_CAPTION_LIMIT = 2200;
export const INSTAGRAM_HASHTAG_LIMIT = 30;

/** Why a post cannot be an Instagram Reel, or null when it can. */
export function instagramReelProblem(post: {
  content: string;
  mediaMimeType?: string | null;
  firstComment?: string | null;
}) {
  if (!isVideoMime(post.mediaMimeType)) return "Instagram posts are published as Reels. Attach a video.";
  if (post.content.length > INSTAGRAM_CAPTION_LIMIT) {
    return `Instagram captions can be at most ${INSTAGRAM_CAPTION_LIMIT.toLocaleString("en-US")} characters.`;
  }
  if ((post.content.match(/#[\p{L}\p{N}_]+/gu)?.length ?? 0) > INSTAGRAM_HASHTAG_LIMIT) {
    return `Instagram allows at most ${INSTAGRAM_HASHTAG_LIMIT} hashtags.`;
  }
  if (post.firstComment?.trim()) return "A first comment is not supported on Instagram. Remove it.";
  return null;
}

/** Why a post cannot be a YouTube Short, or null when it can. */
export function youtubeShortProblem(post: {
  content: string;
  mediaMimeType?: string | null;
  firstComment?: string | null;
}) {
  if (!isVideoMime(post.mediaMimeType)) return "YouTube posts are published as Shorts. Attach a video.";
  if (post.content.length > 5000) return "YouTube descriptions can be at most 5,000 characters.";
  if (post.firstComment?.trim()) return "A first comment is not supported on YouTube. Remove it.";
  return null;
}

/** The rules a platform adds on top of the shared upload limits. */
export function platformProblem(
  platform: string,
  post: { content: string; mediaMimeType?: string | null; firstComment?: string | null },
) {
  if (platform === "instagram") return instagramReelProblem(post);
  if (platform === "youtube") return youtubeShortProblem(post);
  if (platform === "linkedin" && isVideoMime(post.mediaMimeType) && post.mediaMimeType !== "video/mp4") {
    return "LinkedIn only accepts MP4 video.";
  }
  return null;
}

/** Targets that publish nothing but video, so only the composer can use them. */
export const isVideoOnlyPlatform = (platform: string) =>
  platform === "instagram" || platform === "youtube";
