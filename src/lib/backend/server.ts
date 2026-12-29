import { cache } from "react";
import { cookies } from "next/headers";
import { createClient as createBackendClient } from "@aws-amplifygen3/backend-client-js";
import { fromNodeProviderChain } from "@aws-sdk/credential-providers";
import { getBackendUrl, getPublishableKey, isBackendConfigured } from "@/lib/backend/config";
import { fetchAccessToken, fetchSessionUser, sessionCookieHeader } from "@/lib/backend/auth";

const cookieHeader = async () => sessionCookieHeader((await cookies()).getAll());

const accessToken = cache(async () => fetchAccessToken(await cookieHeader()));

/**
 * Request-scoped data client running as the signed-in user.
 * RLS is always enforced for this client.
 */
export async function createClient() {
  if (!isBackendConfigured()) {
    throw new Error(
      "The backend is not configured. AMPLIFY_BACKEND_URL and AMPLIFY_BACKEND_PUBLISHABLE_KEY are set by Amplify on deployment.",
    );
  }
  const token = await accessToken();
  return createBackendClient(
    getBackendUrl(),
    getPublishableKey(),
    token ? { webTokenProvider: () => token } : {},
  );
}

/**
 * Full-access client (`service_role`): requests are signed with the server's AWS
 * credentials. NEVER import this into client code, and check who is asking first.
 * Reserved for OAuth token storage, admin operations and the manual publisher.
 */
export function createAdminClient() {
  return createBackendClient(getBackendUrl(), {
    awsCredentialsProvider: fromNodeProviderChain(),
  });
}

export type BackendClient = Awaited<ReturnType<typeof createClient>>;

export const getCurrentUser = cache(async () => {
  if (!isBackendConfigured()) return null;
  const { user } = await fetchSessionUser(await cookieHeader());
  return user;
});

export async function requireUser() {
  const user = await getCurrentUser();
  if (!user) {
    const { redirect } = await import("next/navigation");
    redirect("/login?reason=session");
  }
  return { backend: await createClient(), user: user! };
}
