import { MAX_COVER_BYTES } from "@/lib/media";

const MAX_SIDE = 1920;

/** Turns any picture the browser can read into a JPEG small enough for every platform. */
export async function toCoverJpeg(file: File): Promise<File> {
  const image = await createImageBitmap(file);
  const scale = Math.min(1, MAX_SIDE / Math.max(image.width, image.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(image.width * scale);
  canvas.height = Math.round(image.height * scale);
  const context = canvas.getContext("2d")!;
  // JPEG has no transparency.
  context.fillStyle = "#fff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  image.close();

  for (const quality of [0.92, 0.8, 0.65, 0.5]) {
    const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/jpeg", quality));
    if (blob && blob.size <= MAX_COVER_BYTES) return new File([blob], "cover.jpg", { type: "image/jpeg" });
  }
  throw new Error("That picture is too detailed to use as a cover. Try a smaller one.");
}
