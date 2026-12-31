/**
 * What the MCP tools do. The data client here has full access, so row-level
 * security does not apply: every query must be limited to `ctx.workspaceId`.
 */
import { formatInTimeZone, fromZonedTime } from "date-fns-tz";
import type { BackendClient } from "@/lib/backend/server";
import type { KeyContext } from "@/lib/mcp/keys";
import { buildTargets } from "@/lib/data/accounts";
import { memberTargets, type GroupMember } from "@/lib/data/groups";
import {
  MAX_COVER_BYTES,
  MAX_IMAGE_BYTES,
  MAX_VIDEO_BYTES,
  extForMime,
  isAllowedMime,
  isVideoMime,
  isVideoOnlyPlatform,
  platformProblem,
} from "@/lib/media";
import { wakePublisher } from "@/lib/publisher";
import { isStorageConfigured, presignUpload, storedFile } from "@/lib/storage";
import { decodeTarget, postContentSchema, MAX_FIRST_COMMENT_LENGTH } from "@/lib/validation";
import type { PostStatus, PublishTargetOption, SocialAccount, SocialPage } from "@/lib/types";

/** A message meant for the person, safe to show as a tool error. */
export class ToolError extends Error {}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const LOCAL_TIME = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2})?$/;
const ZONED_TIME = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})$/i;

function assertId(id: string) {
  if (!UUID.test(id)) throw new ToolError("That is not a post id. Use list_posts to find it.");
}

/** "draft", "now", or a time; a time without an offset is in the person's timezone. */
export function parseWhen(when: string, timezone: string, now = new Date()) {
  const value = when.trim();
  if (value === "draft") return { status: "draft" as const, scheduledFor: null };
  if (value === "now") return { status: "scheduled" as const, scheduledFor: now.toISOString() };
  const date = ZONED_TIME.test(value)
    ? new Date(value)
    : LOCAL_TIME.test(value)
      ? fromZonedTime(value, timezone)
      : null;
  if (!date || Number.isNaN(date.getTime())) {
    throw new ToolError('Set `when` to "draft", "now" or a time such as 2027-01-15T10:00.');
  }
  if (date.getTime() < now.getTime() - 30_000) {
    throw new ToolError("That time is in the past.");
  }
  return { status: "scheduled" as const, scheduledFor: date.toISOString() };
}

export async function loadTargets(db: BackendClient, ctx: KeyContext) {
  const [accounts, pages] = await Promise.all([
    db
      .from("social_accounts")
      .select("id, provider, provider_account_id, display_name, avatar_url, scopes, status")
      .eq("workspace_id", ctx.workspaceId),
    db
      .from("social_pages")
      .select("id, social_account_id, provider, name, logo_url, role, can_publish")
      .eq("workspace_id", ctx.workspaceId),
  ]);
  if (accounts.error || pages.error) throw new ToolError("Could not load the connected accounts.");
  return buildTargets((accounts.data ?? []) as SocialAccount[], (pages.data ?? []) as SocialPage[]);
}

async function loadGroups(db: BackendClient, ctx: KeyContext, targets: PublishTargetOption[]) {
  const [groups, members] = await Promise.all([
    db.from("account_groups").select("id, name").eq("workspace_id", ctx.workspaceId),
    db
      .from("account_group_members")
      .select("group_id, social_account_id, social_page_id")
      .eq("workspace_id", ctx.workspaceId),
  ]);
  const rows = (members.data ?? []) as (GroupMember & { group_id: string })[];
  return ((groups.data ?? []) as { id: string; name: string }[]).map((group) => ({
    name: group.name,
    targets: memberTargets(
      rows.filter((row) => row.group_id === group.id),
      targets,
    ),
  }));
}

export async function listAccounts(db: BackendClient, ctx: KeyContext) {
  const targets = await loadTargets(db, ctx);
  return {
    timezone: ctx.timezone,
    accounts: targets.map((target) => ({
      id: target.value,
      name: target.label,
      platform: target.platform,
      kind: target.subtitle,
      can_publish: target.canPublish,
      ...(target.disabledReason ? { problem: target.disabledReason } : {}),
    })),
    groups: (await loadGroups(db, ctx, targets)).map((group) => ({
      name: group.name,
      account_ids: group.targets,
    })),
  };
}

export async function listPosts(
  db: BackendClient,
  ctx: KeyContext,
  { status, limit = 20 }: { status?: PostStatus; limit?: number },
) {
  let query = db
    .from("posts")
    .select(
      "id, content, status, social_account_id, social_page_id, scheduled_for, published_at, provider_post_url, last_error",
    )
    .eq("workspace_id", ctx.workspaceId);
  if (status) query = query.eq("status", status);
  const { data, error } = await query.order("created_at", { ascending: false }).limit(limit);
  if (error) throw new ToolError("Could not load posts.");
  const posts = (data ?? []) as Array<{
    id: string;
    content: string;
    status: PostStatus;
    social_account_id: string | null;
    social_page_id: string | null;
    scheduled_for: string | null;
    published_at: string | null;
    provider_post_url: string | null;
    last_error: string | null;
  }>;

  const [targets, media] = await Promise.all([
    loadTargets(db, ctx),
    db
      .from("post_media")
      .select("post_id, mime_type")
      .eq("workspace_id", ctx.workspaceId)
      .in("post_id", posts.map((post) => post.id)),
  ]);
  const local = (value: string | null) =>
    value ? formatInTimeZone(value, ctx.timezone, "yyyy-MM-dd HH:mm zzz") : null;

  return {
    posts: posts.map((post) => ({
      id: post.id,
      status: post.status,
      content: post.content,
      account:
        targets.find((target) =>
          post.social_page_id
            ? target.pageId === post.social_page_id
            : !target.pageId && target.accountId === post.social_account_id,
        )?.label ?? null,
      media: (media.data ?? []).find((item) => item.post_id === post.id)?.mime_type ?? null,
      scheduled_for: local(post.scheduled_for),
      published_at: local(post.published_at),
      url: post.provider_post_url,
      error: post.last_error,
    })),
  };
}

const shellQuote = (value: string) => `'${value.replaceAll("'", `'\\''`)}'`;

/** A one-time link for sending a file from the assistant's computer to storage. */
export async function createUploadLink(
  ctx: KeyContext,
  { mime_type, size_bytes }: { mime_type: string; size_bytes: number },
) {
  if (!isStorageConfigured()) throw new ToolError("File storage is not configured.");
  if (!isAllowedMime(mime_type)) {
    throw new ToolError("Use a JPEG, PNG or WebP image, or an MP4 or MOV video.");
  }
  const maxBytes = isVideoMime(mime_type) ? MAX_VIDEO_BYTES : MAX_IMAGE_BYTES;
  if (size_bytes <= 0 || size_bytes > maxBytes) {
    throw new ToolError(`That file must be at most ${maxBytes / 1024 / 1024} MB.`);
  }
  const path = `${ctx.userId}/${crypto.randomUUID()}.${extForMime(mime_type)}`;
  const { url, fields } = await presignUpload(path, mime_type, maxBytes);
  const form = Object.entries(fields)
    .map(([name, value]) => `--form-string ${shellQuote(`${name}=${value}`)}`)
    .join(" ");
  return {
    upload_id: path,
    command: `curl -sS --fail-with-body ${form} -F 'file=@FILE_PATH' ${shellQuote(url)}`,
    next: "Replace FILE_PATH with the file's path and run the command within 5 minutes. No output means it worked. Then call create_post with this upload_id.",
  };
}

/** Only the key's owner can use what they uploaded. */
async function uploadedMedia(ctx: KeyContext, uploadId: string) {
  const [owner, name, ...rest] = uploadId.split("/");
  const valid = owner === ctx.userId && !rest.length && /^[0-9a-f-]{36}\.[a-z0-9]+$/i.test(name ?? "");
  const file = valid ? await storedFile(uploadId) : null;
  if (!file || !isAllowedMime(file.type)) {
    throw new ToolError("That upload was not found. Call upload_media, then run its command first.");
  }
  return {
    storage_path: uploadId,
    cover_path: null as string | null,
    mime_type: file.type,
    alt_text: null,
    size: file.size,
  };
}

export type CreatePostInput = {
  content?: string;
  account_ids?: string[];
  group?: string;
  when: string;
  first_comment?: string;
  media_from_post_id?: string;
  upload_id?: string;
  cover_upload_id?: string;
};

/** One post per account, so each has its own status, retry and link. */
export async function createPost(db: BackendClient, ctx: KeyContext, input: CreatePostInput) {
  const { status, scheduledFor } = parseWhen(input.when, ctx.timezone);
  const targets = await loadTargets(db, ctx);

  const wanted = new Set(input.account_ids ?? []);
  if (input.group) {
    const groups = await loadGroups(db, ctx, targets);
    const name = input.group.trim().toLowerCase();
    const group = groups.find((item) => item.name.toLowerCase() === name);
    if (!group) {
      throw new ToolError(
        `No group called "${input.group}". Groups: ${groups.map((item) => item.name).join(", ") || "none"}.`,
      );
    }
    group.targets.forEach((target) => wanted.add(target));
  }
  if (wanted.size === 0) throw new ToolError("Choose at least one account or a group.");
  if (wanted.size > 30) throw new ToolError("Choose up to 30 accounts.");

  let source: { content: string } | null = null;
  let media: {
    storage_path: string;
    cover_path: string | null;
    mime_type: string;
    alt_text: string | null;
  } | null = null;
  if (input.upload_id && input.media_from_post_id) {
    throw new ToolError("Give either upload_id or media_from_post_id, not both.");
  }
  if (input.upload_id) media = await uploadedMedia(ctx, input.upload_id);
  if (input.media_from_post_id) {
    assertId(input.media_from_post_id);
    const [post, file] = await Promise.all([
      db
        .from("posts")
        .select("content")
        .eq("id", input.media_from_post_id)
        .eq("workspace_id", ctx.workspaceId)
        .maybeSingle(),
      db
        .from("post_media")
        .select("storage_path, cover_path, mime_type, alt_text")
        .eq("post_id", input.media_from_post_id)
        .eq("workspace_id", ctx.workspaceId)
        .maybeSingle(),
    ]);
    if (!post.data || !file.data) throw new ToolError("That post has no image or video to reuse.");
    source = post.data;
    media = file.data;
  }

  if (input.cover_upload_id) {
    if (!media || !isVideoMime(media.mime_type)) throw new ToolError("A cover needs a video.");
    const cover = await uploadedMedia(ctx, input.cover_upload_id);
    if (cover.mime_type !== "image/jpeg" || cover.size > MAX_COVER_BYTES) {
      throw new ToolError("The cover must be a JPEG of at most 2 MB.");
    }
    media = { ...media, cover_path: cover.storage_path };
  }

  const content = postContentSchema.safeParse(input.content ?? source?.content ?? "");
  if (!content.success) throw new ToolError(content.error.issues[0].message);
  const firstComment = input.first_comment?.trim() || null;
  if (firstComment && firstComment.length > MAX_FIRST_COMMENT_LENGTH) {
    throw new ToolError(`First comments can be at most ${MAX_FIRST_COMMENT_LENGTH} characters.`);
  }

  const created: { id: string; account: string }[] = [];
  const failed: { account: string; reason: string }[] = [];
  for (const value of wanted) {
    const target = targets.find((item) => item.value === value);
    if (!target) {
      failed.push({ account: value, reason: "Unknown account id. Use list_accounts." });
      continue;
    }
    if (!target.canPublish) {
      failed.push({ account: target.label, reason: target.disabledReason ?? "Cannot publish." });
      continue;
    }
    // Instagram and YouTube have no first comment; the others still get it.
    const comment = isVideoOnlyPlatform(target.platform) ? null : firstComment;
    const problem = platformProblem(target.platform, {
      content: content.data,
      mediaMimeType: media?.mime_type ?? null,
      firstComment: comment,
    });
    if (problem) {
      failed.push({ account: target.label, reason: problem });
      continue;
    }

    const { accountId, pageId } = decodeTarget(value);
    const { data: post, error } = await db
      .from("posts")
      .insert({
        workspace_id: ctx.workspaceId,
        user_id: ctx.userId,
        content: content.data,
        first_comment: comment,
        target_type: target.targetType,
        social_account_id: accountId,
        social_page_id: pageId,
        // A post with media waits as a draft until its file is attached.
        scheduled_for: media ? null : scheduledFor,
        status: media ? "draft" : status,
      })
      .select("id")
      .single();
    if (error || !post) {
      failed.push({ account: target.label, reason: "Could not be saved." });
      continue;
    }

    if (media) {
      const attached = await db.from("post_media").insert({
        workspace_id: ctx.workspaceId,
        post_id: post.id,
        user_id: ctx.userId,
        storage_path: media.storage_path,
        cover_path: media.cover_path,
        mime_type: media.mime_type,
        alt_text: media.alt_text,
      });
      const queued = attached.error
        ? attached
        : await db
            .from("posts")
            .update({ status, scheduled_for: scheduledFor })
            .eq("id", post.id)
            .eq("workspace_id", ctx.workspaceId);
      if (queued.error) {
        await db.from("posts").delete().eq("id", post.id).eq("workspace_id", ctx.workspaceId);
        failed.push({ account: target.label, reason: "The media could not be attached." });
        continue;
      }
    }
    created.push({ id: post.id, account: target.label });
  }

  if (!created.length) {
    throw new ToolError(failed.map((item) => `${item.account}: ${item.reason}`).join(" "));
  }
  if (status === "scheduled") await wakePublisher();
  return { status, scheduled_for: scheduledFor, created, failed };
}

/** Publishes or re-times a draft or scheduled post. */
export async function schedulePost(
  db: BackendClient,
  ctx: KeyContext,
  { post_id, when }: { post_id: string; when: string },
) {
  assertId(post_id);
  const { status, scheduledFor } = parseWhen(when, ctx.timezone);
  const { data: post } = await db
    .from("posts")
    .select("id, status, social_account_id")
    .eq("id", post_id)
    .eq("workspace_id", ctx.workspaceId)
    .maybeSingle();
  if (!post) throw new ToolError("That post could not be found.");
  if (post.status !== "draft" && post.status !== "scheduled") {
    throw new ToolError(`Only drafts and scheduled posts can be changed; this one is ${post.status}.`);
  }
  if (!post.social_account_id) throw new ToolError("Reconnect the account for this post first.");

  const { data: updated, error } = await db
    .from("posts")
    .update({ status, scheduled_for: scheduledFor })
    .eq("id", post_id)
    .eq("workspace_id", ctx.workspaceId)
    .eq("status", post.status)
    .select("id");
  if (error || !updated?.length) throw new ToolError("The post changed just now. Try again.");
  if (status === "scheduled") await wakePublisher();
  return { id: post_id, status, scheduled_for: scheduledFor };
}

export async function cancelPost(db: BackendClient, ctx: KeyContext, { post_id }: { post_id: string }) {
  assertId(post_id);
  const { data, error } = await db
    .from("posts")
    .update({ status: "cancelled" })
    .eq("id", post_id)
    .eq("workspace_id", ctx.workspaceId)
    .in("status", ["draft", "scheduled", "failed"])
    .select("id");
  if (error || !data?.length) {
    throw new ToolError("No draft or scheduled post with that id. Published posts can't be cancelled.");
  }
  return { id: post_id, status: "cancelled" as const };
}
