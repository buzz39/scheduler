import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { BackendClient } from "@/lib/backend/server";
import type { KeyContext } from "@/lib/mcp/keys";
import {
  ToolError,
  cancelPost,
  createPost,
  createUploadLink,
  listAccounts,
  listPosts,
  schedulePost,
} from "@/lib/mcp/posts";

const WHEN = z
  .string()
  .describe(
    '"draft" to save without publishing, "now" to publish immediately, or a time such as 2027-01-15T10:00 (the person\'s timezone unless it has an offset).',
  );

async function respond(work: Promise<unknown>) {
  try {
    return { content: [{ type: "text" as const, text: JSON.stringify(await work) }] };
  } catch (error) {
    if (!(error instanceof ToolError)) console.error("MCP tool failed", error);
    const text = error instanceof ToolError ? error.message : "Something went wrong in LINKFLOW.";
    return { content: [{ type: "text" as const, text }], isError: true };
  }
}

export function createMcpServer(db: BackendClient, ctx: KeyContext) {
  const server = new McpServer(
    { name: "linkflow", version: "1.0.0" },
    {
      instructions:
        "LINKFLOW publishes to the person's connected social accounts. Publishing is public and cannot be undone here: before using \"now\" or a time, show the exact text and the accounts and get a yes. To post an image or video file you can read and can run commands on, call upload_media, run the command it returns, then pass upload_id to create_post. If you cannot, or the upload is blocked, the person saves a draft with the file in the LINKFLOW app and you pass its id as media_from_post_id. Instagram and YouTube need a video. For a video cover, upload a JPEG (at most 2 MB) the same way and pass it as cover_upload_id.",
    },
  );

  server.registerTool(
    "list_accounts",
    {
      title: "List accounts and groups",
      description: "The accounts and Pages that can be posted to, the named groups, and the person's timezone.",
      annotations: { readOnlyHint: true },
    },
    () => respond(listAccounts(db, ctx)),
  );
  server.registerTool(
    "list_posts",
    {
      title: "List posts",
      description: "Recent posts, newest first, with status, time, link and any publishing error.",
      inputSchema: {
        status: z.enum(["draft", "scheduled", "processing", "published", "failed", "cancelled"]).optional(),
        limit: z.number().int().min(1).max(50).optional(),
      },
      annotations: { readOnlyHint: true },
    },
    (args) => respond(listPosts(db, ctx, args)),
  );
  server.registerTool(
    "upload_media",
    {
      title: "Upload an image or video",
      description:
        "Returns a command that uploads one file, to attach with create_post. Images up to 8 MB, videos up to 200 MB.",
      inputSchema: {
        mime_type: z.enum(["image/jpeg", "image/png", "image/webp", "video/mp4", "video/quicktime"]),
        size_bytes: z.number().int().positive(),
      },
    },
    (args) => respond(createUploadLink(ctx, args)),
  );
  server.registerTool(
    "create_post",
    {
      title: "Draft, schedule or publish a post",
      description:
        "Creates one post for each chosen account. Get ids and group names from list_accounts.",
      inputSchema: {
        content: z.string().optional().describe("The post text. May be left out to reuse the draft's text."),
        account_ids: z.array(z.string()).optional(),
        group: z.string().optional().describe("Name of an account group."),
        when: WHEN,
        first_comment: z.string().optional(),
        media_from_post_id: z.string().optional().describe("Reuse the image or video of this post."),
        upload_id: z.string().optional().describe("A file sent with upload_media."),
        cover_upload_id: z.string().optional().describe("A JPEG sent with upload_media, used as the video's cover."),
      },
      annotations: { destructiveHint: true, openWorldHint: true },
    },
    (args) => respond(createPost(db, ctx, args)),
  );
  server.registerTool(
    "schedule_post",
    {
      title: "Publish or re-time a post",
      description: "Publishes, schedules or unschedules an existing draft or scheduled post.",
      inputSchema: { post_id: z.string(), when: WHEN },
      annotations: { destructiveHint: true, openWorldHint: true },
    },
    (args) => respond(schedulePost(db, ctx, args)),
  );
  server.registerTool(
    "cancel_post",
    {
      title: "Cancel a post",
      description: "Cancels a draft, scheduled or failed post. It does not remove anything already published.",
      inputSchema: { post_id: z.string() },
      annotations: { destructiveHint: true },
    },
    (args) => respond(cancelPost(db, ctx, args)),
  );
  return server;
}
