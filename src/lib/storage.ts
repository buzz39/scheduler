/**
 * Post images and videos in S3. Server only: the Amplify S3 integration grants
 * the app's role access and sets BUCKET_NAME and BUCKET_REGION.
 *
 * S3 has no row-level security, so callers must check access first: keys are
 * `<uploader id>/<uuid>.<ext>`.
 */
import {
  CopyObjectCommand,
  DeleteObjectsCommand,
  GetObjectCommand,
  HeadObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { createPresignedPost } from "@aws-sdk/s3-presigned-post";

export function isStorageConfigured() {
  return Boolean(process.env.BUCKET_NAME?.trim());
}

const bucket = () => process.env.BUCKET_NAME!.trim();

let client: S3Client | undefined;
const s3 = () => (client ??= new S3Client({ region: process.env.BUCKET_REGION }));

/** A one-time browser upload that S3 rejects above `maxBytes` or with another type. */
export function presignUpload(path: string, mimeType: string, maxBytes: number) {
  return createPresignedPost(s3(), {
    Bucket: bucket(),
    Key: path,
    Expires: 300,
    Fields: { "Content-Type": mimeType },
    Conditions: [
      ["content-length-range", 1, maxBytes],
      ["eq", "$Content-Type", mimeType],
    ],
  });
}

/** The type and size of a stored file, or null when there is none at `path`. */
export async function storedFile(path: string): Promise<{ type: string; size: number } | null> {
  try {
    const head = await s3().send(new HeadObjectCommand({ Bucket: bucket(), Key: path }));
    return { type: head.ContentType ?? "", size: head.ContentLength ?? 0 };
  } catch {
    return null;
  }
}

export async function signedUrls(paths: string[]): Promise<Record<string, string>> {
  if (!isStorageConfigured()) return {};
  const entries = await Promise.all(
    paths.map(async (path) => {
      const command = new GetObjectCommand({ Bucket: bucket(), Key: path });
      return [path, await getSignedUrl(s3(), command, { expiresIn: 3600 })] as const;
    }),
  );
  return Object.fromEntries(entries);
}

export async function removeObjects(paths: string[]) {
  if (!paths.length || !isStorageConfigured()) return;
  await s3().send(
    new DeleteObjectsCommand({
      Bucket: bucket(),
      Delete: { Objects: paths.map((Key) => ({ Key })) },
    }),
  );
}

export async function copyObject(from: string, to: string) {
  await s3().send(
    new CopyObjectCommand({
      Bucket: bucket(),
      CopySource: `${bucket()}/${from.split("/").map(encodeURIComponent).join("/")}`,
      Key: to,
    }),
  );
}
