/**
 * Central environment configuration.
 *
 * All values are read lazily so that `next build` works without secrets.
 * Never import this module into a Client Component unless the variable is
 * explicitly public (NEXT_PUBLIC_*).
 */

export { isBackendConfigured } from "@/lib/backend/config";

export function isLinkedInConfigured() {
  return Boolean(
    process.env.LINKEDIN_CLIENT_ID?.trim() &&
      process.env.LINKEDIN_CLIENT_SECRET?.trim(),
  );
}

export function isLinkedInPagesConfigured() {
  return Boolean(
    process.env.LINKEDIN_PAGES_CLIENT_ID?.trim() &&
      process.env.LINKEDIN_PAGES_CLIENT_SECRET?.trim(),
  );
}

export function isFacebookConfigured() {
  return Boolean(
    process.env.FACEBOOK_APP_ID?.trim() &&
      process.env.FACEBOOK_APP_SECRET?.trim(),
  );
}

/**
 * Scopes requested from Facebook. Posting to a Page requires pages_manage_posts;
 * the other two are needed to list the member's Pages and read engagement.
 */
export function getFacebookScopes() {
  const scopes =
    process.env.FACEBOOK_SCOPES?.trim() ||
    "public_profile pages_show_list pages_read_engagement pages_manage_posts";
  // Only asked for when enabled: Meta rejects the whole login if the app does
  // not have the Instagram use case.
  return isInstagramEnabled() ? `${scopes} instagram_basic instagram_content_publish` : scopes;
}

export function isYouTubeConfigured() {
  return Boolean(
    process.env.YOUTUBE_CLIENT_ID?.trim() && process.env.YOUTUBE_CLIENT_SECRET?.trim(),
  );
}

export function isInstagramEnabled() {
  return process.env.INSTAGRAM_ENABLED === "true";
}

export function getFacebookScopeList() {
  return getFacebookScopes()
    .split(/[\s,]+/)
    .map((scope) => scope.trim())
    .filter(Boolean);
}

export function getFacebookGraphVersion() {
  return process.env.FACEBOOK_GRAPH_VERSION?.trim() || "v23.0";
}

/**
 * "Facebook Login for Business" replaces the scope parameter with a
 * configuration id. Meta's new app-creation flow only offers that product, so
 * when a config id is present we send it instead of the legacy scope list.
 * Apps that still have classic Facebook Login keep working with FACEBOOK_SCOPES.
 */
export function getFacebookLoginConfigId() {
  return process.env.FACEBOOK_LOGIN_CONFIG_ID?.trim() || null;
}

/** Mock publishing is always opt-in and can never be enabled in production builds. */
export function isLinkedInMockMode() {
  return (
    process.env.LINKEDIN_MOCK_MODE === "true" &&
    process.env.NEXT_PUBLIC_VERCEL_ENV !== "production" &&
    process.env.NODE_ENV !== "production"
  );
}

export function isFacebookMockMode() {
  return (
    process.env.FACEBOOK_MOCK_MODE === "true" &&
    process.env.NEXT_PUBLIC_VERCEL_ENV !== "production" &&
    process.env.NODE_ENV !== "production"
  );
}

/** Development-only UI fixture mode. Hard-disabled in production. */
export function isDemoMode() {
  return (
    process.env.LINKFLOW_DEMO_MODE === "1" && process.env.NODE_ENV !== "production"
  );
}

export function getAppUrl() {
  // `??` would keep an empty NEXT_PUBLIC_APP_URL, producing relative OAuth
  // redirects like "/api/linkedin/callback". Fall through to the deployment URL
  // (or localhost) whenever the configured value is blank.
  const configured = process.env.NEXT_PUBLIC_APP_URL?.trim().replace(/\/$/, "");
  if (configured) return configured;
  // Prefer the stable production domain: VERCEL_URL is unique per deployment,
  // so using it as the OAuth fallback makes every redeploy require a new
  // LinkedIn redirect URL.
  const vercelUrl =
    process.env.VERCEL_PROJECT_PRODUCTION_URL?.trim() ??
    process.env.VERCEL_URL?.trim();
  if (vercelUrl) return `https://${vercelUrl.replace(/\/$/, "")}`;
  return "http://localhost:3000";
}

/**
 * Scopes requested from LinkedIn. The default is the self-serve set that any
 * approved app can request without Community Management API review, so personal
 * publishing works on a fresh install.
 *
 * Adding `w_organization_social r_organization_admin` before LinkedIn approves
 * the Community Management API makes LinkedIn reject the *entire*
 * authorization with `invalid_scope`, including personal access. Only add them
 * after approval — see docs/LINKEDIN_APPROVAL.md.
 */
export function getLinkedInScopes() {
  return (
    process.env.LINKEDIN_SCOPES?.trim() ||
    "openid profile email w_member_social"
  );
}

/** Parsed scope list, tolerant of commas, spaces and newlines. */
export function getLinkedInScopeList() {
  return getLinkedInScopes()
    .split(/[\s,]+/)
    .map((scope) => scope.trim())
    .filter(Boolean);
}

export function getLinkedInApiVersion() {
  // LinkedIn supports the current version plus the previous eleven monthly
  // versions. Bump this when LinkedIn announces a retirement.
  return process.env.LINKEDIN_API_VERSION?.trim() || "202610";
}

export const APP_NAME = "LINKFLOW";
