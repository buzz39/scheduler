import { createUpload, previewUpload } from "@/lib/actions/media";

/** Browser side of an upload: sends the file straight to S3. */
export async function uploadMedia(file: File) {
  const ticket = await createUpload(file.type, file.size);
  if (!ticket.ok || !ticket.data) throw new Error(ticket.ok ? "Upload failed." : ticket.error);
  const { path, url, fields } = ticket.data;

  const form = new FormData();
  for (const [name, value] of Object.entries(fields)) form.append(name, value);
  form.append("file", file); // S3 ignores fields that come after the file.
  const response = await fetch(url, { method: "POST", body: form });
  if (!response.ok) throw new Error(`Storage refused the file (${response.status}).`);

  return { path, url: await previewUpload(path) };
}
