import { afterEach, describe, expect, it, vi } from "vitest";
import { publishInstagramReel } from "../../functions/publisher/shared/instagram";
import { instagramPageRows } from "@/lib/facebook/oauth";
import { getFacebookScopeList } from "@/lib/env";
import { instagramReelProblem } from "@/lib/media";

const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const pages = reply.bind(null, {
  data: [{ access_token: "page-token", instagram_business_account: { id: "ig1" } }],
});

function run(handlers: Array<() => Response>) {
  const calls: Array<{ url: string; body: string }> = [];
  const fetchImpl = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), body: String(init?.body ?? "") });
    const next = handlers.shift();
    if (!next) throw new Error("unexpected request");
    return next();
  }) as unknown as typeof fetch;
  const result = publishInstagramReel({
    accessToken: "member-token",
    instagramId: "ig1",
    graphVersion: "v23.0",
    caption: "Hello",
    videoUrl: "https://bucket.example/reel.mp4",
    fetchImpl,
    sleep: async () => {},
  });
  return { result, calls };
}

describe("publishInstagramReel", () => {
  it("creates a container, waits, publishes and returns the permalink", async () => {
    const { result, calls } = run([
      () => pages(),
      () => reply({ id: "c1" }),
      () => reply({ status_code: "IN_PROGRESS" }),
      () => reply({ status_code: "FINISHED" }),
      () => reply({ id: "m1" }),
      () => reply({ permalink: "https://www.instagram.com/reel/abc/" }),
    ]);
    await expect(result).resolves.toMatchObject({
      providerPostId: "m1",
      providerPostUrl: "https://www.instagram.com/reel/abc/",
    });
    expect(calls[1].body).toContain("media_type=REELS");
    expect(calls[1].body).toContain("access_token=page-token");
    expect(calls[4].body).toContain("creation_id=c1");
  });

  it("fails for good when Instagram cannot process the video", async () => {
    const { result } = run([
      () => pages(),
      () => reply({ id: "c1" }),
      () => reply({ status_code: "ERROR", status: "Bad codec" }),
    ]);
    await expect(result).rejects.toMatchObject({ code: "invalid_content", retryable: false });
  });

  it("retries later while the video is still processing", async () => {
    const { result } = run([
      () => pages(),
      () => reply({ id: "c1" }),
      ...Array.from({ length: 30 }, () => () => reply({ status_code: "IN_PROGRESS" })),
    ]);
    await expect(result).rejects.toMatchObject({ retryable: true });
  });

  it("does not retry an unconfirmed publish, so it cannot post twice", async () => {
    const { result } = run([
      () => pages(),
      () => reply({ id: "c1" }),
      () => reply({ status_code: "FINISHED" }),
      () => reply({}, 500),
      () => reply({ status_code: "FINISHED" }),
    ]);
    await expect(result).rejects.toMatchObject({ code: "unknown_error", retryable: false });
  });

  it("counts an unconfirmed publish as done when the container says so", async () => {
    const { result } = run([
      () => pages(),
      () => reply({ id: "c1" }),
      () => reply({ status_code: "FINISHED" }),
      () => reply({}, 500),
      () => reply({ status_code: "PUBLISHED" }),
    ]);
    await expect(result).resolves.toMatchObject({ providerPostId: "container:c1" });
  });
});

describe("Instagram rules", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("only asks for Instagram permissions when enabled", () => {
    vi.stubEnv("INSTAGRAM_ENABLED", "");
    expect(getFacebookScopeList()).not.toContain("instagram_content_publish");
    vi.stubEnv("INSTAGRAM_ENABLED", "true");
    expect(getFacebookScopeList()).toContain("instagram_content_publish");
  });

  it("needs a video, a short caption and no first comment", () => {
    const ok = { content: "Hi #one", mediaMimeType: "video/mp4" };
    expect(instagramReelProblem(ok)).toBeNull();
    expect(instagramReelProblem({ ...ok, mediaMimeType: "image/png" })).toMatch("video");
    expect(instagramReelProblem({ ...ok, content: "a".repeat(2201) })).toMatch("2,200");
    expect(instagramReelProblem({ ...ok, content: "#tag ".repeat(31) })).toMatch("30 hashtags");
    expect(instagramReelProblem({ ...ok, firstComment: "more" })).toMatch("first comment");
  });

  it("builds a target only publishable with the permission", () => {
    const page = {
      id: "p1", name: "Page", username: null, link: null, category: null, picture: null,
      tasks: ["CREATE_CONTENT"], canPublish: true,
      instagram: { id: "ig1", username: "shop", picture: null },
    };
    const owner = { workspaceId: "w", userId: "u", accountId: "a" };
    expect(instagramPageRows([page], { ...owner, scopes: [] })[0]).toMatchObject({
      provider: "instagram", name: "@shop", can_publish: false,
    });
    expect(
      instagramPageRows([page], { ...owner, scopes: ["instagram_content_publish"] })[0].can_publish,
    ).toBe(true);
    expect(instagramPageRows([{ ...page, instagram: null }], { ...owner, scopes: [] })).toEqual([]);
  });
});
