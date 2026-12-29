import type { createAdminClient } from "@/lib/backend/server";
import { encryptToken } from "@/lib/tokens/crypto";

export type SocialTokens = {
  p_account_id: string;
  p_access_token: string;
  p_refresh_token: string | null;
  p_access_expires_at: string | null;
  p_refresh_expires_at: string | null;
  p_scopes: string[] | null;
};

/** Encrypts a connected account's tokens, then stores them. */
export async function storeSocialTokens(
  admin: ReturnType<typeof createAdminClient>,
  tokens: SocialTokens,
) {
  return admin.rpc("store_social_tokens", {
    ...tokens,
    p_access_token: await encryptToken(tokens.p_access_token, tokens.p_account_id, "access"),
    p_refresh_token: tokens.p_refresh_token
      ? await encryptToken(tokens.p_refresh_token, tokens.p_account_id, "refresh")
      : null,
  });
}
