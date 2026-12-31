import { beforeEach, describe, expect, it, vi } from "vitest";
import { generateApiKey } from "@/lib/mcp/keys";
import { parseWhen } from "@/lib/mcp/posts";
import { GET as feed } from "@/app/api/feed/route";
import { POST as mcp } from "@/app/api/mcp/route";

type Row = Record<string, unknown>;
let tables: Record<string, Row[]> = {};

/** Just enough of the query builder: filters are applied when it is awaited. */
function fakeDb() {
  return {
    from(name: string) {
      const rows = (tables[name] ??= []);
      const filters: ((row: Row) => boolean)[] = [];
      let action = () => rows.filter((row) => filters.every((test) => test(row)));
      let single = false;
      const builder = {
        select: () => builder,
        order: () => builder,
        limit: () => builder,
        eq: (key: string, value: unknown) => (filters.push((row) => row[key] === value), builder),
        in: (key: string, values: unknown[]) => (filters.push((row) => values.includes(row[key])), builder),
        maybeSingle: () => ((single = true), builder),
        single: () => ((single = true), builder),
        insert: (value: Row) => {
          const row = { id: `00000000-0000-4000-8000-${String(rows.length + 1).padStart(12, "0")}`, ...value };
          action = () => (rows.push(row), [row]);
          return builder;
        },
        update: (value: Row) => {
          const find = action;
          action = () => find().map((row) => Object.assign(row, value));
          return builder;
        },
        delete: () => {
          const find = action;
          action = () => find().map((row) => (rows.splice(rows.indexOf(row), 1), row));
          return builder;
        },
        then: (resolve: (value: unknown) => void) => {
          const result = action();
          resolve({ data: single ? (result[0] ?? null) : result, error: null });
        },
      };
      return builder;
    },
  };
}

vi.mock("@/lib/backend/server", () => ({ createAdminClient: () => fakeDb(), createClient: vi.fn() }));
vi.mock("@/lib/backend/config", () => ({ isBackendConfigured: () => true }));

vi.mock("@/lib/storage", () => ({
  isStorageConfigured: () => true,
  presignUpload: async (path: string, type: string) => ({
    url: "https://bucket.test/",
    fields: { key: path, "Content-Type": type, Policy: "p'q" },
  }),
  storedFile: async (path: string) =>
    path.endsWith(".mp4")
      ? { type: "video/mp4", size: 1000 }
      : path.endsWith(".jpg")
        ? { type: "image/jpeg", size: 1000 }
        : null,
}));

const { POST } = await import("@/app/api/mcp/route");
const { key, hash } = generateApiKey();
const OTHER_POST = "11111111-1111-4111-8111-111111111111";

beforeEach(() => {
  tables = {
    api_keys: [{ id: "k1", user_id: "u1", workspace_id: "w1", key_hash: hash }],
    workspace_members: [{ workspace_id: "w1", user_id: "u1", role: "editor" }],
    profiles: [{ id: "u1", timezone: "Asia/Kolkata" }],
    social_accounts: [
      { id: "a1", workspace_id: "w1", provider: "linkedin", provider_account_id: "me", display_name: "Me", status: "connected", scopes: ["w_member_social"] },
      { id: "a2", workspace_id: "w1", provider: "youtube", provider_account_id: "yt", display_name: "Channel", status: "connected", scopes: [] },
      { id: "a9", workspace_id: "w2", provider: "linkedin", provider_account_id: "x", display_name: "Stranger", status: "connected", scopes: ["w_member_social"] },
    ],
    account_groups: [{ id: "g1", workspace_id: "w1", name: "Roovoo" }],
    account_group_members: [
      { group_id: "g1", workspace_id: "w1", social_account_id: "a1", social_page_id: null },
      { group_id: "g1", workspace_id: "w1", social_account_id: "a2", social_page_id: null },
    ],
    posts: [{ id: OTHER_POST, workspace_id: "w2", status: "draft", content: "theirs", social_account_id: "a9" }],
  };
});

async function rpc(method: string, params: unknown, bearer: string | null = key) {
  const response = await POST(
    new Request("https://x.test/api/mcp", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
        ...(bearer ? { authorization: `Bearer ${bearer}` } : {}),
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    }),
  );
  return { status: response.status, body: await response.json() };
}

async function call(name: string, args: Row = {}) {
  const { body } = await rpc("tools/call", { name, arguments: args });
  return { error: Boolean(body.result.isError), text: body.result.content[0].text as string };
}

const mine = () => tables.posts.filter((post) => post.workspace_id === "w1");

describe("MCP connector", () => {
  it("answers the handshake and lists its tools", async () => {
    const start = await rpc("initialize", {
      protocolVersion: "2025-06-18",
      capabilities: {},
      clientInfo: { name: "t", version: "1" },
    });
    expect(start.body.result.serverInfo.name).toBe("linkflow");
    const list = await rpc("tools/list", {});
    expect(list.body.result.tools.map((tool: Row) => tool.name)).toEqual([
      "list_accounts", "list_posts", "upload_media", "create_post", "schedule_post", "cancel_post",
    ]);
  });

  it("refuses a missing or wrong key, and a key whose owner can no longer edit", async () => {
    expect((await rpc("tools/list", {}, null)).status).toBe(401);
    expect((await rpc("tools/list", {}, "lf_wrong")).status).toBe(401);
    tables.workspace_members[0].role = "viewer";
    expect((await rpc("tools/list", {})).status).toBe(401);
  });

  it("never shows or changes another workspace", async () => {
    expect((await call("list_accounts")).text).not.toContain("Stranger");
    expect((await call("list_posts")).text).not.toContain("theirs");
    expect((await call("create_post", { content: "hi", account_ids: ["a9"], when: "now" })).error).toBe(true);
    expect((await call("schedule_post", { post_id: OTHER_POST, when: "now" })).error).toBe(true);
    expect((await call("cancel_post", { post_id: OTHER_POST })).error).toBe(true);
    expect((await call("create_post", { media_from_post_id: OTHER_POST, account_ids: ["a1"], when: "now" })).error).toBe(true);
    expect(tables.posts).toHaveLength(1);
    expect(tables.posts[0].status).toBe("draft");
  });

  it("reports no problem for a Page that can publish", async () => {
    tables.social_accounts.push({ id: "a3", workspace_id: "w1", provider: "facebook", provider_account_id: "f", display_name: "Login", status: "connected", scopes: [] });
    tables.social_pages = [
      { id: "p1", workspace_id: "w1", social_account_id: "a3", provider: "facebook", name: "Shop", can_publish: true },
      { id: "p2", workspace_id: "w1", social_account_id: "a3", provider: "instagram", name: "@shop", can_publish: true },
      { id: "p3", workspace_id: "w1", social_account_id: "a3", provider: "instagram", name: "@locked", can_publish: false },
    ];
    const { accounts } = JSON.parse((await call("list_accounts")).text);
    const problems = Object.fromEntries(accounts.map((item: Row) => [item.name, item.problem ?? null]));
    expect(problems).toMatchObject({ Shop: null, "@shop": null });
    expect(problems["@locked"]).toContain("Instagram");
  });

  it("publishes to a group and reports the account that cannot take it", async () => {
    const result = JSON.parse((await call("create_post", { content: "Launch", group: "roovoo", when: "now" })).text);
    expect(result.created.map((item: Row) => item.account)).toEqual(["Me"]);
    expect(result.failed.map((item: Row) => item.account)).toEqual(["Channel"]);
    expect(mine()).toMatchObject([{ status: "scheduled", user_id: "u1", social_account_id: "a1" }]);
  });

  it("uploads a file and attaches it, only for the key's owner", async () => {
    const link = JSON.parse((await call("upload_media", { mime_type: "video/mp4", size_bytes: 1000 })).text);
    expect(link.upload_id).toMatch(/^u1\/[0-9a-f-]{36}\.mp4$/);
    expect(link.command).toContain("-F 'file=@FILE_PATH' 'https://bucket.test/'");
    expect(link.command).toContain(`'Policy=p'\\''q'`);
    expect((await call("upload_media", { mime_type: "image/png", size_bytes: 9e6 })).error).toBe(true);

    const args = { content: "Reel", account_ids: ["a2"], when: "draft" };
    expect((await call("create_post", { ...args, upload_id: link.upload_id.replace("u1", "u2") })).error).toBe(true);
    expect((await call("create_post", { ...args, upload_id: link.upload_id })).error).toBe(false);
    expect(tables.post_media.at(-1)).toMatchObject({ storage_path: link.upload_id, mime_type: "video/mp4" });

    const cover = JSON.parse((await call("upload_media", { mime_type: "image/jpeg", size_bytes: 1000 })).text).upload_id;
    expect((await call("create_post", { ...args, upload_id: link.upload_id, cover_upload_id: cover })).error).toBe(false);
    expect(tables.post_media.at(-1)).toMatchObject({ cover_path: cover });
    expect((await call("create_post", { ...args, upload_id: link.upload_id, cover_upload_id: link.upload_id })).error).toBe(true);
    expect((await call("create_post", { ...args, cover_upload_id: cover })).error).toBe(true);
  });

  it("reuses a draft's video", async () => {
    tables.posts.push({ id: "22222222-2222-4222-8222-222222222222", workspace_id: "w1", content: "Short", status: "draft" });
    tables.post_media = [{ post_id: "22222222-2222-4222-8222-222222222222", workspace_id: "w1", storage_path: "u1/v.mp4", mime_type: "video/mp4" }];
    const result = await call("create_post", { media_from_post_id: "22222222-2222-4222-8222-222222222222", account_ids: ["a2"], when: "draft" });
    expect(result.error).toBe(false);
    expect(tables.post_media.at(-1)).toMatchObject({ storage_path: "u1/v.mp4", workspace_id: "w1" });
  });
});

describe("parseWhen", () => {
  const now = new Date("2027-01-01T00:00:00Z");
  it("reads a bare time in the person's timezone", () => {
    expect(parseWhen("2027-01-15T10:00", "Asia/Kolkata", now).scheduledFor).toBe("2027-01-15T04:30:00.000Z");
    expect(parseWhen("2027-01-15T10:00Z", "Asia/Kolkata", now).scheduledFor).toBe("2027-01-15T10:00:00.000Z");
  });
  it("rejects the past and vague times", () => {
    expect(() => parseWhen("2026-01-01T10:00", "UTC", now)).toThrow("past");
    expect(() => parseWhen("tomorrow", "UTC", now)).toThrow("when");
  });
});

describe("feed for other dashboards", () => {
  it("needs a key and only reads that workspace", async () => {
    const { key, hash } = generateApiKey();
    const at = new Date().toISOString();
    const post = { content: "Hello", status: "published", published_at: at, updated_at: at, like_count: 3 };
    tables = {
      api_keys: [{ id: "k", user_id: "u", workspace_id: "w", key_hash: hash }],
      workspace_members: [{ workspace_id: "w", user_id: "u", role: "owner" }],
      posts: [
        { ...post, workspace_id: "w" },
        { ...post, workspace_id: "other", content: "Not yours" },
      ],
    };
    const get = (authorization: string) =>
      feed(new Request("https://x.test/api/feed", { headers: { authorization } }));

    expect((await get("Bearer lf_wrong")).status).toBe(401);
    // A read-only key reads the feed and is refused by the tools that post.
    tables.api_keys[0].read_only = true;
    const tools = await mcp(
      new Request("https://x.test/api/mcp", { method: "POST", headers: { authorization: `Bearer ${key}` } }),
    );
    expect(tools.status).toBe(403);

    const body = await (await get(`Bearer ${key}`)).json();
    expect(body.published).toEqual([expect.objectContaining({ text: "Hello", likes: 3 })]);
  });
});
