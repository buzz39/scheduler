import { createAdminClient } from "@/lib/backend/server";
import { isBackendConfigured } from "@/lib/backend/config";
import { buildFeed } from "@/lib/mcp/feed";
import { authenticateApiKey } from "@/lib/mcp/keys";

export const dynamic = "force-dynamic";

/** Posts and engagement for another dashboard, read with a LINKFLOW key. */
export async function GET(request: Request) {
  const db = isBackendConfigured() ? createAdminClient() : null;
  const ctx = db && (await authenticateApiKey(db, request.headers.get("authorization")));
  if (!db || !ctx) {
    return Response.json(
      { error: "Send a LINKFLOW key as `Authorization: Bearer lf_…`." },
      { status: 401, headers: { "www-authenticate": "Bearer" } },
    );
  }
  return Response.json(await buildFeed(db, ctx), { headers: { "cache-control": "no-store" } });
}
