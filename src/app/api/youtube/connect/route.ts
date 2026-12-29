import { NextResponse, type NextRequest } from "next/server";
import { createAdminClient, getCurrentUser } from "@/lib/backend/server";
import { isBackendConfigured, isYouTubeConfigured } from "@/lib/env";
import { resolveRequestOrigin } from "@/lib/http/origin";
import { generateState } from "@/lib/linkedin/oauth";
import { getSessionContext } from "@/lib/session";
import { isTokenKeyConfigured } from "@/lib/tokens/crypto";
import {
  YOUTUBE_SCOPES,
  buildYouTubeAuthorizationUrl,
  getYouTubeRedirectUri,
} from "@/lib/youtube/oauth";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const origin = resolveRequestOrigin(request);
  const failure = (message: string) =>
    NextResponse.redirect(
      new URL(`/accounts?provider=youtube&error=${encodeURIComponent(message)}`, origin),
    );

  if (!isBackendConfigured()) return NextResponse.redirect(new URL("/setup", origin));
  const user = await getCurrentUser();
  if (!user) return NextResponse.redirect(new URL("/login?next=/accounts", origin));
  const workspaceId = (await getSessionContext())?.workspace.id;
  if (!workspaceId) return failure("No active workspace was found.");
  if (!isTokenKeyConfigured()) return failure("TOKEN_ENCRYPTION_KEY is not configured.");
  if (!isYouTubeConfigured()) {
    return failure("Add YOUTUBE_CLIENT_ID and YOUTUBE_CLIENT_SECRET to connect YouTube.");
  }

  const state = generateState();
  const { error } = await createAdminClient().from("oauth_states").insert({
    user_id: user.id,
    workspace_id: workspaceId,
    state,
    code_verifier: null,
    scopes: YOUTUBE_SCOPES.join(" "),
    provider: "youtube",
    return_to: "/accounts",
  });
  if (error) return failure("Could not start the YouTube connection. Try again.");

  return NextResponse.redirect(buildYouTubeAuthorizationUrl(state, getYouTubeRedirectUri(origin)));
}
