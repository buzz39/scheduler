import { describe, expect, it, vi } from "vitest";
import { publishYouTubeShort, youtubeMetadata } from "../../functions/publisher/shared/youtube";
import { publishToLinkedIn } from "../../functions/publisher/shared/linkedin";
import { platformProblem } from "@/lib/media";

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers });
const session = () => json({}, 200, { location: "https://www.googleapis.com/upload/session1" });

function fake(handlers: Array<() => Response | Promise<Response>>) {
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  const fetchImpl = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), init });
    const next = handlers.shift();
    if (!next) throw new Error("unexpected request");
    return next();
  }) as unknown as typeof fetch;
  return { fetchImpl, calls };
}

const short = (fetchImpl: typeof fetch) =>
  publishYouTubeShort({
    accessToken: "t",
    content: "Title line\nMore",
    bytes: new Uint8Array([1, 2, 3]),
    mimeType: "video/mp4",
    fetchImpl,
  });
const broken = () => Promise.reject(new TypeError("socket closed"));

describe("publishYouTubeShort", () => {
  it("opens a resumable session and uploads the bytes", async () => {
    const { fetchImpl, calls } = fake([
      session,
      () => json({ id: "v1", status: { privacyStatus: "public" } }),
    ]);
    await expect(short(fetchImpl)).resolves.toMatchObject({
      providerPostId: "v1",
      providerPostUrl: "https://www.youtube.com/shorts/v1",
      keptPrivate: false,
    });
    expect(String(calls[0].init?.body)).toContain('"title":"Title line"');
    expect(calls[1].url).toBe("https://www.googleapis.com/upload/session1");
  });

  it("retries when YouTube says the upload is incomplete", async () => {
    const { fetchImpl } = fake([session, broken, () => new Response(null, { status: 308 })]);
    await expect(short(fetchImpl)).rejects.toMatchObject({ retryable: true });
  });

  it("does not retry when the outcome is unknown", async () => {
    const { fetchImpl } = fake([session, broken, broken]);
    await expect(short(fetchImpl)).rejects.toMatchObject({ code: "unknown_error", retryable: false });
  });

  it("builds a title without angle brackets and within 100 characters", () => {
    expect(youtubeMetadata(`<b>${"x".repeat(200)}`).title).toBe(`b${"x".repeat(99)}`);
  });
});

describe("LinkedIn video", () => {
  const publish = (fetchImpl: typeof fetch) =>
    publishToLinkedIn({
      postId: "p",
      memberId: "m",
      commentary: "Hi",
      idempotencyKey: "k",
      accessToken: "t",
      apiVersion: "202610",
      video: { bytes: new Uint8Array(10), mimeType: "video/mp4" },
      sleep: async () => {},
      fetchImpl,
    });

  it("uploads in parts, waits for processing, then creates the post", async () => {
    const { fetchImpl, calls } = fake([
      () =>
        json({
          value: {
            video: "urn:li:video:1",
            uploadToken: "",
            uploadInstructions: [
              { uploadUrl: "https://www.linkedin.com/dms-uploads/a", firstByte: 0, lastByte: 5 },
              { uploadUrl: "https://www.linkedin.com/dms-uploads/b", firstByte: 6, lastByte: 9 },
            ],
          },
        }),
      () => new Response(null, { headers: { etag: "e1" } }),
      () => new Response(null, { headers: { etag: "e2" } }),
      () => json({}),
      () => json({ status: "PROCESSING" }),
      () => json({ status: "AVAILABLE" }),
      () => new Response(null, { status: 201, headers: { "x-restli-id": "urn:li:share:9" } }),
    ]);
    await expect(publish(fetchImpl)).resolves.toMatchObject({ providerPostId: "urn:li:share:9" });
    expect(String(calls[3].init?.body)).toContain('"uploadedPartIds":["e1","e2"]');
    expect(String(calls[6].init?.body)).toContain('"id":"urn:li:video:1"');
  });

  it("takes MP4 only", () => {
    expect(platformProblem("linkedin", { content: "a", mediaMimeType: "video/quicktime" })).toMatch("MP4");
    expect(platformProblem("linkedin", { content: "a", mediaMimeType: "video/mp4" })).toBeNull();
    expect(platformProblem("youtube", { content: "a", mediaMimeType: "image/png" })).toMatch("video");
  });
});
