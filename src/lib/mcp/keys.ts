import { createHash, randomBytes } from "node:crypto";
import type { BackendClient } from "@/lib/backend/server";

export const API_KEY_PREFIX = "lf_";

export const hashApiKey = (key: string) => createHash("sha256").update(key).digest("hex");

export function generateApiKey() {
  const key = `${API_KEY_PREFIX}${randomBytes(32).toString("base64url")}`;
  return { key, hash: hashApiKey(key), lastFour: key.slice(-4) };
}

export type KeyContext = { userId: string; workspaceId: string; timezone: string; readOnly: boolean };

/**
 * Who an `Authorization: Bearer lf_…` header speaks for. Membership is read on
 * every call, so removing someone from a workspace also switches off their key.
 */
export async function authenticateApiKey(
  db: BackendClient,
  header: string | null,
): Promise<KeyContext | null> {
  const key = header?.match(/^Bearer\s+(\S+)$/i)?.[1];
  if (!key?.startsWith(API_KEY_PREFIX)) return null;

  const { data: row } = await db
    .from("api_keys")
    .select("id, user_id, workspace_id, read_only")
    .eq("key_hash", hashApiKey(key))
    .maybeSingle();
  if (!row) return null;

  const { data: member } = await db
    .from("workspace_members")
    .select("role")
    .eq("workspace_id", row.workspace_id)
    .eq("user_id", row.user_id)
    .maybeSingle();
  if (member?.role !== "owner" && member?.role !== "editor") return null;

  const { data: profile } = await db
    .from("profiles")
    .select("timezone")
    .eq("id", row.user_id)
    .maybeSingle();

  await db.from("api_keys").update({ last_used_at: new Date().toISOString() }).eq("id", row.id);
  return {
    userId: row.user_id,
    workspaceId: row.workspace_id,
    timezone: profile?.timezone || "UTC",
    readOnly: Boolean(row.read_only),
  };
}
