import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { createAdminClient } from "@/lib/backend/server";
import { isBackendConfigured } from "@/lib/backend/config";
import { authenticateApiKey } from "@/lib/mcp/keys";
import { createMcpServer } from "@/lib/mcp/server";

export const dynamic = "force-dynamic";

/** The MCP endpoint (Streamable HTTP, no sessions): one request, one response. */
export async function POST(request: Request) {
  const db = isBackendConfigured() ? createAdminClient() : null;
  const ctx = db && (await authenticateApiKey(db, request.headers.get("authorization")));
  if (!db || !ctx) {
    return Response.json(
      { error: "Send a LINKFLOW key as `Authorization: Bearer lf_…`. Create one in Settings." },
      { status: 401, headers: { "www-authenticate": "Bearer" } },
    );
  }
  if (ctx.readOnly) {
    return Response.json({ error: "This key is read-only. It only works with /api/feed." }, { status: 403 });
  }
  const server = createMcpServer(db, ctx);
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  });
  await server.connect(transport);
  return transport.handleRequest(request);
}

const notAllowed = () => new Response(null, { status: 405, headers: { allow: "POST" } });
export { notAllowed as GET, notAllowed as DELETE };
