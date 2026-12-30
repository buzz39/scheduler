import { NextResponse, type NextRequest } from "next/server";
import { createAdminClient, getCurrentUser } from "@/lib/backend/server";
import { isBackendConfigured, isLinkedInPagesConfigured } from "@/lib/env";
import { resolveRequestOrigin } from "@/lib/http/origin";
import {
  buildAuthorizationUrl,
  generateState,
  getLinkedInRedirectUri,
  probeAuthorizationRequest,
} from "@/lib/linkedin/oauth";
import { LINKEDIN_PAGES_SCOPES } from "@/lib/linkedin/scopes";
import { getSessionContext } from "@/lib/session";
import { isTokenKeyConfigured } from "@/lib/tokens/crypto";

export const dynamic = "force-dynamic";

/** Starts consent on the Pages app. It returns through the usual callback. */
export async function GET(request: NextRequest) {
  const origin = resolveRequestOrigin(request);
  const back = (message: string) =>
    NextResponse.redirect(new URL(`/accounts?error=${encodeURIComponent(message)}`, origin));

  if (!isBackendConfigured()) return NextResponse.redirect(new URL("/setup", origin));

  const user = await getCurrentUser();
  if (!user) return NextResponse.redirect(new URL("/login?next=/accounts", origin));
  const workspaceId = (await getSessionContext())?.workspace.id;
  if (!workspaceId) return back("No active workspace was found.");
  if (!isTokenKeyConfigured() || !isLinkedInPagesConfigured()) {
    return back("The LinkedIn Pages app is not configured on the server.");
  }

  const redirectUri = getLinkedInRedirectUri(origin);
  const probe = await probeAuthorizationRequest({
    redirectUri,
    scopes: LINKEDIN_PAGES_SCOPES,
    app: "pages",
  });
  if (!probe.ok && probe.blocking) {
    return back(
      probe.code === "invalid_scope"
        ? "LinkedIn has not approved the Community Management API for your Pages app yet."
        : probe.code === "redirect_uri_mismatch"
          ? `Add ${redirectUri} to the Pages app under Auth, Authorized redirect URLs, then try again.`
          : "LinkedIn refused the Pages app. Check its Client ID.",
    );
  }

  const state = generateState();
  const { error } = await createAdminClient().from("oauth_states").insert({
    user_id: user.id,
    workspace_id: workspaceId,
    state,
    code_verifier: null,
    scopes: LINKEDIN_PAGES_SCOPES,
    provider: "linkedin",
    return_to: "/accounts",
  });
  if (error) return back("Could not start LinkedIn authorization. Try again.");

  return NextResponse.redirect(
    buildAuthorizationUrl(state, redirectUri, LINKEDIN_PAGES_SCOPES, "pages"),
  );
}
