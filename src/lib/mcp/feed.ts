/**
 * A read-only summary of the workspace for other dashboards. Like the MCP tools
 * it uses the full-access client, so every query is limited to the workspace.
 */
import type { BackendClient } from "@/lib/backend/server";
import type { KeyContext } from "@/lib/mcp/keys";
import { loadTargets } from "@/lib/mcp/posts";
import { summarizeTargets, targetValue } from "@/lib/targets";
import type { PostStatus } from "@/lib/types";

const FAILED_DAYS = 14;
const SHOWN = 10;
/** Enough history for another dashboard to compare what did well. */
const HISTORY = 50;

type Row = {
  content: string;
  status: PostStatus;
  social_account_id: string | null;
  social_page_id: string | null;
  scheduled_for: string | null;
  published_at: string | null;
  updated_at: string;
  provider_post_url: string | null;
  last_error: string | null;
  like_count: number | null;
  comment_count: number | null;
  share_count: number | null;
};

export async function buildFeed(db: BackendClient, ctx: KeyContext, now = new Date()) {
  const [targets, posts] = await Promise.all([
    loadTargets(db, ctx),
    db
      .from("posts")
      .select(
        "content, status, social_account_id, social_page_id, scheduled_for, published_at, updated_at, provider_post_url, last_error, like_count, comment_count, share_count",
      )
      .eq("workspace_id", ctx.workspaceId),
  ]);
  if (posts.error) throw new Error(`Could not load posts: ${posts.error.message}`);
  const rows = (posts.data ?? []) as Row[];

  const byValue = new Map(targets.map((target) => [target.value, target]));
  const describe = (row: Row) => {
    const target = byValue.get(targetValue(row.social_account_id ?? "", row.social_page_id));
    return {
      profile: target?.label ?? "Removed account",
      platform: target?.platform ?? null,
      text: row.content.slice(0, 200),
    };
  };
  const pick = (
    status: PostStatus,
    at: (row: Row) => string | null,
    order: 1 | -1,
    since = "",
    limit = SHOWN,
  ) =>
    rows
      .filter((row) => row.status === status && (at(row) ?? "") >= since)
      .sort((a, b) => order * (Date.parse(at(a) ?? "") - Date.parse(at(b) ?? "")))
      .slice(0, limit);

  return {
    timezone: ctx.timezone,
    failed: pick(
      "failed",
      (row) => row.updated_at,
      -1,
      new Date(now.getTime() - FAILED_DAYS * 86_400_000).toISOString(),
    ).map((row) => ({ ...describe(row), at: row.updated_at, error: row.last_error })),
    upcoming: pick("scheduled", (row) => row.scheduled_for, 1).map((row) => ({
      ...describe(row),
      at: row.scheduled_for,
    })),
    published: pick("published", (row) => row.published_at, -1, "", HISTORY).map((row) => ({
      ...describe(row),
      at: row.published_at,
      url: row.provider_post_url,
      likes: row.like_count ?? 0,
      comments: row.comment_count ?? 0,
      shares: row.share_count ?? 0,
    })),
    profiles: summarizeTargets(targets, rows).map((target) => ({
      name: target.label,
      platform: target.provider,
      published: target.counts.published,
      ...target.engagement,
    })),
  };
}
