import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Static guards for the shared-workspace schema. The SQL itself is exercised by
 * tests/db/rls.sql against a real Postgres; these pin the app and publisher
 * side of the contract that keeps collaborators seeing the same data.
 */

const root = process.cwd();

function read(path: string) {
  return readFileSync(join(root, path), "utf8");
}

const migration = read("migrations/20261229120000_linkflow_schema.sql");
const queueActions = read("src/lib/actions/queue.ts");
const postActions = read("src/lib/actions/posts.ts");
const settingsData = read("src/lib/data/settings.ts");
const edgeFunction = read("functions/publisher/index.ts");
const session = read("src/lib/session.ts");

describe("schema", () => {
  it("pauses and claims the queue per workspace, not per user", () => {
    expect(migration).toContain("qs.workspace_id = p.workspace_id");
    expect(migration).not.toContain("where qs.user_id = p.user_id");
  });

  it("only lets a media row point at a file its writer can reach", () => {
    expect(migration).toContain("public.can_access_media_path(split_part(storage_path, '/', 1))");
  });

  it("keeps stored tokens away from signed-in users", () => {
    expect(migration).toContain("alter table public.social_tokens enable row level security;");
    expect(migration).not.toMatch(/grant [^;]*on public\.social_tokens to [^;]*authenticated/);
  });
});

describe("application workspace scoping", () => {
  it("loads the active workspace and memberships for every session", () => {
    expect(session).toContain("workspace: Workspace");
    expect(session).toContain("workspaces: Workspace[]");
    expect(session).toContain('from("workspace_members")');
    expect(session).toContain('rpc("ensure_personal_workspace")');
    expect(session).toContain('rpc("accept_workspace_invites")');
  });

  it("scopes queue settings by workspace and upserts on the new primary key", () => {
    expect(queueActions).toContain('onConflict: "workspace_id"');
    expect(settingsData).toContain('.eq("workspace_id", session.workspace.id)');
    expect(settingsData).toContain("workspace_id: session.workspace.id");
  });

  it("writes workspace_id on posts, schedules and media", () => {
    for (const table of ["posts", "publishing_schedules", "post_media"]) {
      expect(postActions).toContain(`from("${table}")`);
    }
    expect(postActions).toContain("workspace_id: workspaceId");
    expect(postActions).toContain("resolveTarget(session.workspace.id");
  });
});

describe("publishing worker collaborator safety", () => {
  it("spends the account owner's token, not the post author's", () => {
    expect(edgeFunction).toContain("tokens.user_id !== accountRow.user_id");
    expect(edgeFunction).toContain("accountRow.workspace_id !== post.workspace_id");
  });

  it("verifies pages within the post's workspace", () => {
    expect(edgeFunction).toContain('.eq("workspace_id", post.workspace_id)');
    expect(edgeFunction).not.toContain('.eq("user_id", post.user_id)');
  });

  it("records the workspace on every publishing log", () => {
    expect(edgeFunction).toContain("workspace_id: entry.post.workspace_id");
  });
});
