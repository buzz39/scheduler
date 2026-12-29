/**
 * Where the Amplify backend is. Amplify sets both variables on every
 * deployment, and `aws amplifygen3 local run` writes them for local work.
 * Edge-safe: the middleware imports this.
 */
export function getBackendUrl() {
  return process.env.AMPLIFY_BACKEND_URL?.trim().replace(/\/$/, "") ?? "";
}

export function getPublishableKey() {
  return process.env.AMPLIFY_BACKEND_PUBLISHABLE_KEY?.trim() ?? "";
}

export function isBackendConfigured() {
  return Boolean(getBackendUrl() && getPublishableKey());
}
