/**
 * Server-side auth against the Amplify backend (managed Better Auth).
 *
 * The browser never talks to the backend directly. Server actions sign the user
 * in and keep the backend's session cookie on this app's own host, and every
 * later request exchanges it for a short-lived JWT. Edge-safe (fetch only).
 */
import { getBackendUrl, getPublishableKey } from "@/lib/backend/config";

/** Deployed backends prefix the cookie with __Host- or __Secure-. */
const SESSION_COOKIE = /^(__Host-|__Secure-)?amplifygen3\.session_token$/;

export type AuthUser = {
  id: string;
  email: string | null;
  name: string | null;
  image: string | null;
  emailVerified: boolean;
};

export type SessionCookie = { name: string; value: string; maxAge?: number };

export function isSessionCookieName(name: string) {
  return SESSION_COOKIE.test(name);
}

/** The `Cookie` header for the backend, holding only its own session cookie. */
export function sessionCookieHeader(cookies: Array<{ name: string; value: string }>) {
  return cookies
    .filter((cookie) => isSessionCookieName(cookie.name) && cookie.value)
    .map((cookie) => `${cookie.name}=${encodeURIComponent(cookie.value)}`)
    .join("; ");
}

/** The session cookie a backend response sets. Cleared copies are ignored. */
export function readSessionCookie(response: Response): SessionCookie | null {
  for (const header of response.headers.getSetCookie()) {
    const [pair, ...attributes] = header.split(";");
    const at = pair.indexOf("=");
    const name = pair.slice(0, at).trim();
    const value = pair.slice(at + 1).trim();
    if (at < 0 || !isSessionCookieName(name) || !value) continue;
    const maxAge = attributes
      .map((attribute) => attribute.trim().split("="))
      .find(([key]) => key.toLowerCase() === "max-age")?.[1];
    return {
      name,
      value: decodeURIComponent(value),
      maxAge: maxAge ? Number(maxAge) : undefined,
    };
  }
  return null;
}

export function sessionCookieOptions(cookie: SessionCookie) {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    path: "/",
    secure: cookie.name.startsWith("__"),
    maxAge: cookie.maxAge,
  };
}

export async function authRequest(
  path: string,
  init: { method?: "GET" | "POST"; body?: unknown; cookie?: string; origin?: string } = {},
) {
  const headers: Record<string, string> = { apikey: getPublishableKey() };
  if (init.body !== undefined) headers["content-type"] = "application/json";
  if (init.cookie) headers.cookie = init.cookie;
  // The backend refuses state-changing calls without a trusted Origin.
  if (init.origin) headers.origin = init.origin;

  return fetch(`${getBackendUrl()}/auth${path}`, {
    method: init.method ?? (init.body === undefined ? "GET" : "POST"),
    headers,
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
    cache: "no-store",
  });
}

export async function fetchSessionUser(cookie: string) {
  if (!cookie) return { user: null, cookie: null };
  const response = await authRequest("/get-session", { cookie });
  if (!response.ok) return { user: null, cookie: null };
  const body = (await response.json().catch(() => null)) as { user?: Partial<AuthUser> } | null;
  const user = body?.user?.id
    ? {
        id: body.user.id,
        email: body.user.email ?? null,
        name: body.user.name ?? null,
        image: body.user.image ?? null,
        emailVerified: Boolean(body.user.emailVerified),
      }
    : null;
  return { user, cookie: readSessionCookie(response) };
}

/** A 15-minute JWT for the data API, or null when signed out. */
export async function fetchAccessToken(cookie: string) {
  if (!cookie) return null;
  const response = await authRequest("/token", { cookie });
  if (!response.ok) return null;
  const body = (await response.json().catch(() => null)) as { token?: string } | null;
  return body?.token ?? null;
}
