"use server";

import { z } from "zod";
import { createClient } from "@/lib/backend/server";
import { requireSession } from "@/lib/session";
import {
  MAX_IMAGE_BYTES,
  MAX_VIDEO_BYTES,
  extForMime,
  isAllowedMime,
  isVideoMime,
} from "@/lib/media";
import { isStorageConfigured, presignUpload, removeObjects, signedUrls } from "@/lib/storage";
import type { ActionResult } from "@/lib/types";

export type UploadTicket = { path: string; url: string; fields: Record<string, string> };

/** Permission to upload one file, under the caller's own folder. */
export async function createUpload(
  mimeType: string,
  size: number,
): Promise<ActionResult<UploadTicket>> {
  const session = await requireSession();
  if (session.demo) return { ok: false, error: "Demo mode cannot upload files." };
  if (!isStorageConfigured()) return { ok: false, error: "File storage is not configured." };
  if (!isAllowedMime(mimeType)) return { ok: false, error: "That file type is not supported." };
  const maxBytes = isVideoMime(mimeType) ? MAX_VIDEO_BYTES : MAX_IMAGE_BYTES;
  if (!Number.isInteger(size) || size <= 0 || size > maxBytes) {
    return { ok: false, error: "That file is too large." };
  }

  const path = `${session.user.id}/${crypto.randomUUID()}.${extForMime(mimeType)}`;
  const { url, fields } = await presignUpload(path, mimeType, maxBytes);
  return { ok: true, data: { path, url, fields } };
}

const ownPath = (userId: string, path: string) =>
  z.string().max(300).safeParse(path).success && path.startsWith(`${userId}/`) && !path.includes("..");

export async function previewUpload(path: string): Promise<string | null> {
  const session = await requireSession();
  if (session.demo || !ownPath(session.user.id, path)) return null;
  return (await signedUrls([path]))[path] ?? null;
}

/** Discards an upload of the caller's that no post uses. */
export async function discardUpload(path: string): Promise<void> {
  const session = await requireSession();
  if (session.demo || !ownPath(session.user.id, path)) return;
  const backend = await createClient();
  for (const column of ["storage_path", "cover_path"]) {
    const { count, error } = await backend
      .from("post_media")
      .select("id", { count: "exact", head: true })
      .eq(column, path);
    if (error || count) return;
  }
  await removeObjects([path]);
}
