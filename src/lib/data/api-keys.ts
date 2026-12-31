import { createAdminClient } from "@/lib/backend/server";
import { requireSession } from "@/lib/session";
import type { ApiKeyRow } from "@/components/settings/claude-card";

/** The signed-in person's keys for the active workspace, without their hashes. */
export async function getApiKeys(): Promise<ApiKeyRow[]> {
  const session = await requireSession();
  if (session.demo) return [];
  const { data, error } = await createAdminClient()
    .from("api_keys")
    .select("id, last_four, read_only, created_at, last_used_at")
    .eq("workspace_id", session.workspace.id)
    .eq("user_id", session.user.id)
    .order("created_at", { ascending: false });
  if (error) console.error("Could not load keys", error.message);
  return (data ?? []) as ApiKeyRow[];
}
