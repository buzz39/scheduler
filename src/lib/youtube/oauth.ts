/**
 * Google OAuth for uploading to a YouTube channel.
 *
 * Docs: https://developers.google.com/identity/protocols/oauth2/web-server
 */
import { getAppUrl } from "@/lib/env";
import { YOUTUBE_TOKEN_URL } from "../../../functions/publisher/shared/youtube";

export const YOUTUBE_CALLBACK_PATH = "/api/youtube/callback";
export const YOUTUBE_SCOPES = [
  "https://www.googleapis.com/auth/youtube.upload",
  "https://www.googleapis.com/auth/youtube.readonly",
];

export function getYouTubeRedirectUri(origin?: string) {
  return `${(origin ?? getAppUrl()).replace(/\/+$/, "")}${YOUTUBE_CALLBACK_PATH}`;
}

export function buildYouTubeAuthorizationUrl(state: string, redirectUri: string) {
  return `https://accounts.google.com/o/oauth2/v2/auth?${new URLSearchParams({
    client_id: process.env.YOUTUBE_CLIENT_ID!.trim(),
    redirect_uri: redirectUri,
    response_type: "code",
    scope: YOUTUBE_SCOPES.join(" "),
    // Both are needed for Google to return a refresh token on every connect.
    access_type: "offline",
    // The chooser lets a second channel be connected.
    prompt: "consent select_account",
    state,
  })}`;
}

export async function exchangeYouTubeCode(code: string, redirectUri: string) {
  const response = await fetch(YOUTUBE_TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      code,
      redirect_uri: redirectUri,
      client_id: process.env.YOUTUBE_CLIENT_ID!.trim(),
      client_secret: process.env.YOUTUBE_CLIENT_SECRET!.trim(),
    }),
    cache: "no-store",
  });
  const json = (await response.json().catch(() => ({}))) as {
    access_token?: string;
    refresh_token?: string;
    expires_in?: number;
    scope?: string;
  };
  if (!response.ok || !json.access_token) {
    throw new Error("Google did not accept the sign-in. Check the client ID, secret and redirect URI.");
  }
  return {
    accessToken: json.access_token,
    refreshToken: json.refresh_token ?? null,
    expiresIn: json.expires_in ?? null,
    scopes: (json.scope ?? "").split(" ").filter(Boolean),
  };
}

export async function fetchYouTubeChannel(accessToken: string) {
  const response = await fetch(
    "https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true",
    { headers: { Authorization: `Bearer ${accessToken}` }, cache: "no-store" },
  );
  if (!response.ok) {
    throw new Error(
      `Could not read your YouTube channel (HTTP ${response.status}). Check that YouTube Data API v3 is enabled.`,
    );
  }
  const json = (await response.json()) as {
    items?: Array<{
      id?: string;
      snippet?: { title?: string; thumbnails?: { default?: { url?: string } } };
    }>;
  };
  const channel = json.items?.[0];
  if (!channel?.id) throw new Error("That Google account has no YouTube channel.");
  return {
    id: channel.id,
    title: channel.snippet?.title ?? "YouTube channel",
    picture: channel.snippet?.thumbnails?.default?.url ?? null,
  };
}
