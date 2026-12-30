import { describe, expect, it, vi } from "vitest";
import { setFacebookReelCover } from "../../functions/publisher/shared/facebook";
import { setYouTubeThumbnail } from "../../functions/publisher/shared/youtube";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const cover = new Uint8Array([1, 2, 3]);

describe("video covers", () => {
  it("waits for YouTube to process the video before sending the cover", async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(json({ items: [{ processingDetails: { processingStatus: "processing" } }] }))
      .mockResolvedValueOnce(json({ items: [{ processingDetails: { processingStatus: "succeeded" } }] }))
      .mockResolvedValueOnce(json({}));
    await setYouTubeThumbnail({
      accessToken: "t",
      videoId: "v1",
      cover,
      deadline: Date.now() + 10_000,
      fetchImpl,
      sleep: async () => {},
    });
    expect(String(fetchImpl.mock.calls[2][0])).toContain("thumbnails/set?videoId=v1");
  });

  it("explains a channel that may not set covers", async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValueOnce(json({}, 403));
    await expect(
      setYouTubeThumbnail({ accessToken: "t", videoId: "v1", cover, deadline: 0, fetchImpl }),
    ).rejects.toThrow("phone-verified");
  });

  it("marks the Facebook cover as preferred", async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(json({ access_token: "page", data: [{ id: "p1", access_token: "page" }] }))
      .mockResolvedValueOnce(json({ success: true }));
    await setFacebookReelCover({ pageId: "p1", videoId: "v9", accessToken: "t", graphVersion: "v23.0", cover, fetchImpl });
    const [url, init] = fetchImpl.mock.calls[1];
    expect(String(url)).toContain("/v9/thumbnails");
    expect((init!.body as FormData).get("is_preferred")).toBe("true");
  });
});
