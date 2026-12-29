import { describe, expect, it, vi } from "vitest";
import { publishToFacebookPage } from "../../supabase/functions/_shared/facebook";
import { fetchFacebookEngagement } from "../../supabase/functions/_shared/engagement";
import { reelProblem } from "@/lib/media";

const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

type Call = { url: string; init?: RequestInit };

/** A fake Graph API. Each test overrides only the steps it cares about. */
function graph(
  overrides: {
    start?: () => Response;
    upload?: () => Response;
    finish?: () => Response;
    status?: () => Response;
  } = {},
) {
  const calls: Call[] = [];
  const fetchImpl = vi.fn(async (url: string, init?: RequestInit) => {
    calls.push({ url, init });
    if (url.includes("/me/accounts")) {
      return reply({ data: [{ id: "page1", access_token: "page-token" }] });
    }
    if (url.startsWith("https://rupload.facebook.com/")) {
      return overrides.upload?.() ?? reply({ success: true });
    }
    if (url.includes("/video_reels")) {
      const phase = (init?.body as URLSearchParams).get("upload_phase");
      if (phase === "start") {
        return (
          overrides.start?.() ??
          reply({ video_id: "900", upload_url: "https://rupload.facebook.com/video-upload/900" })
        );
      }
      return overrides.finish?.() ?? reply({ success: true });
    }
    return (
      overrides.status?.() ??
      reply({ status: { publishing_phase: { status: "complete", publish_status: "published" } } })
    );
  }) as unknown as typeof fetch;
  return { calls, fetchImpl };
}

const publish = (fetchImpl: typeof fetch) =>
  publishToFacebookPage({
    postId: "p",
    pageId: "page1",
    message: "Caption",
    accessToken: "member-token",
    graphVersion: "v23.0",
    video: { bytes: new Uint8Array([1, 2, 3]) },
    fetchImpl,
    sleep: async () => {},
  });

describe("Facebook Reels publishing", () => {
  it("uploads the bytes and publishes with the post text as caption", async () => {
    const { calls, fetchImpl } = graph();
    await expect(publish(fetchImpl)).resolves.toMatchObject({
      providerPostId: "900",
      providerPostUrl: "https://www.facebook.com/reel/900",
    });

    const upload = calls.find((call) => call.url.startsWith("https://rupload"))!;
    expect(upload.init?.headers).toMatchObject({
      Authorization: "OAuth page-token",
      offset: "0",
      file_size: "3",
    });
    const finish = calls
      .map((call) => call.init?.body)
      .find((body) => body instanceof URLSearchParams && body.get("upload_phase") === "finish");
    expect((finish as URLSearchParams).get("video_state")).toBe("PUBLISHED");
    expect((finish as URLSearchParams).get("description")).toBe("Caption");
    expect(calls.some((call) => call.url.includes("/feed"))).toBe(false);
  });

  it("never sends the Page token to a host that is not Meta's upload host", async () => {
    const { calls, fetchImpl } = graph({
      start: () => reply({ video_id: "900", upload_url: "https://example.com/up" }),
    });
    await expect(publish(fetchImpl)).rejects.toMatchObject({ retryable: true });
    expect(calls.some((call) => call.url.startsWith("https://example.com"))).toBe(false);
  });

  it("fails permanently when Facebook cannot process the video", async () => {
    const { fetchImpl } = graph({
      status: () =>
        reply({
          status: { processing_phase: { status: "error", error: { message: "Resolution too low." } } },
        }),
    });
    await expect(publish(fetchImpl)).rejects.toMatchObject({
      code: "invalid_content",
      retryable: false,
      message: expect.stringContaining("Resolution too low."),
    });
  });

  it("reports still processing instead of risking a second upload", async () => {
    const { fetchImpl } = graph({ status: () => reply({}, 500) });
    await expect(publish(fetchImpl)).resolves.toMatchObject({ stillProcessing: true });
  });

  it("accepts a lost publish response when the status shows the Reel went through", async () => {
    const { fetchImpl } = graph({ finish: () => reply({}, 500) });
    await expect(publish(fetchImpl)).resolves.toMatchObject({ providerPostId: "900" });
  });

  it("does not retry when the publish outcome is unknown", async () => {
    const { fetchImpl } = graph({
      finish: () => reply({}, 500),
      status: () => reply({ status: { publishing_phase: { status: "not_started" } } }),
    });
    await expect(publish(fetchImpl)).rejects.toMatchObject({ retryable: false });
  });

  it("retries when the upload itself fails", async () => {
    const { fetchImpl } = graph({ upload: () => reply({}, 500) });
    await expect(publish(fetchImpl)).rejects.toMatchObject({ retryable: true });
  });
});

describe("Reel engagement", () => {
  it("asks a video object for likes, not for feed-only fields", async () => {
    const urls: string[] = [];
    const fetchImpl = vi.fn(async (url: string) => {
      urls.push(url);
      if (url.includes("/me/accounts")) {
        return reply({ data: [{ id: "page1", access_token: "page-token" }] });
      }
      return reply({ likes: { summary: { total_count: 4 } } });
    }) as unknown as typeof fetch;

    await expect(
      fetchFacebookEngagement({
        accessToken: "member-token",
        pageId: "page1",
        graphVersion: "v23.0",
        providerPostId: "900",
        fetchImpl,
      }),
    ).resolves.toEqual({ likes: 4, comments: 0, shares: 0 });
    expect(decodeURIComponent(urls[1])).not.toContain("shares");
  });
});

describe("reelProblem", () => {
  it("accepts a vertical clip of valid length and rejects others", () => {
    expect(reelProblem({ duration: 30, width: 1080, height: 1920 })).toBeNull();
    expect(reelProblem({ duration: 120, width: 1080, height: 1920 })).toMatch(/90 seconds/);
    expect(reelProblem({ duration: 30, width: 1920, height: 1080 })).toMatch(/vertical/);
    expect(reelProblem({ duration: 30, width: 360, height: 640 })).toMatch(/540/);
  });
});
