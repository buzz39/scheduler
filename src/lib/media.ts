/** Upload rules shared by the composer and the server actions. */

export const IMAGE_MIME_TYPES = ["image/jpeg", "image/png", "image/webp"];
/** Video is published as a Reel, so it is only accepted for Facebook Pages. */
export const VIDEO_MIME_TYPES = ["video/mp4", "video/quicktime"];

export const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
/** Keep in step with the post-media bucket limit (Supabase Free plan maximum). */
export const MAX_VIDEO_BYTES = 50 * 1024 * 1024;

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
