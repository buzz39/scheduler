import { NextResponse, type NextRequest } from "next/server";
import { createAdminClient, getCurrentUser } from "@/lib/backend/server";
import { isBackendConfigured } from "@/lib/env";
import { resolveRequestOrigin } from "@/lib/http/origin";
import { storeSocialTokens } from "@/lib/tokens/store";
import {
  exchangeYouTubeCode,
  fetchYouTubeChannel,
  getYouTubeRedirectUri,
} from "@/lib/youtube/oauth";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const origin = resolveRequestOrigin(request);
  const back = (params: Record<string, string>) =>
    NextResponse.redirect(
      new URL(`/accounts?${new URLSearchParams({ provider: "youtube", ...params })}`, origin),
    );
  const failure = (message: string) => back({ error: message });

  if (!isBackendConfigured()) return NextResponse.redirect(new URL("/setup", origin));
  const code = request.nextUrl.searchParams.get("code");
  const state = request.nextUrl.searchParams.get("state");
  if (request.nextUrl.searchParams.get("error")) {
    return failure("YouTube access was not granted. Nothing was connected.");
  }
  if (!code || !state) return failure("Google returned an incomplete response.");

  const user = await getCurrentUser();
  if (!user) return NextResponse.redirect(new URL("/login?next=/accounts&reason=session", origin));

  const admin = createAdminClient();
  // Single use, and only valid for the person who started it.
  const { data: stateRow } = await admin
    .from("oauth_states")
    .delete()
    .eq("state", state)
    .eq("user_id", user.id)
    .eq("provider", "youtube")
    .select("expires_at, workspace_id")
    .maybeSingle();
  if (!stateRow?.workspace_id || new Date(stateRow.expires_at).getTime() < Date.now()) {
    return failure("This YouTube connection request is invalid or expired. Start again.");
  }

  try {
    const tokens = await exchangeYouTubeCode(code, getYouTubeRedirectUri(origin));
    // Google lets people untick individual permissions.
    if (!tokens.scopes.some((scope) => scope.endsWith("/youtube.upload"))) {
      return failure("Allow LINKFLOW to upload videos, then connect again.");
    }
    if (!tokens.refreshToken) {
      return failure("Google did not return offline access. Remove the app from your Google account and retry.");
    }
    const channel = await fetchYouTubeChannel(tokens.accessToken);
    const expiresAt = tokens.expiresIn
      ? new Date(Date.now() + tokens.expiresIn * 1000).toISOString()
      : null;

    const { data: account, error } = await admin
      .from("social_accounts")
      .upsert(
        {
          workspace_id: stateRow.workspace_id,
          user_id: user.id,
          provider: "youtube",
          provider_account_id: channel.id,
          display_name: channel.title,
          avatar_url: channel.picture,
          scopes: tokens.scopes,
          status: "connected",
          token_expires_at: expiresAt,
          refresh_token_expires_at: null,
          last_refreshed_at: new Date().toISOString(),
          last_error: null,
        },
        { onConflict: "workspace_id,provider,provider_account_id" },
      )
      .select("id")
      .single();
    if (error || !account) return failure("The channel could not be saved. Try again.");

    const { error: tokenError } = await storeSocialTokens(admin, {
      p_account_id: account.id,
      p_access_token: tokens.accessToken,
      p_refresh_token: tokens.refreshToken,
      p_access_expires_at: expiresAt,
      p_refresh_expires_at: null,
      p_scopes: tokens.scopes,
    });
    if (tokenError) {
      await admin.from("social_accounts").delete().eq("id", account.id);
      return failure("YouTube credentials could not be stored securely. Try again.");
    }
    return back({ connected: "1" });
  } catch (error) {
    console.error("YouTube callback failed", error instanceof Error ? error.message : error);
    return failure(error instanceof Error ? error.message : "YouTube could not be connected.");
  }
}
