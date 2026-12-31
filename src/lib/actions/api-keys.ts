"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createAdminClient } from "@/lib/backend/server";
import { generateApiKey } from "@/lib/mcp/keys";
import { requireSession } from "@/lib/session";
import type { ActionResult } from "@/lib/types";

const MAX_KEYS = 5;

/** The key itself is returned once and never stored. */
export async function createApiKey(readOnly = false): Promise<ActionResult<{ key: string }>> {
  const session = await requireSession();
  if (session.demo) return { ok: false, error: "Sign in to create a key." };
  if (session.workspace.role === "viewer") {
    return { ok: false, error: "Viewers can't create keys." };
  }
  const db = createAdminClient();
  const { count } = await db
    .from("api_keys")
    .select("id", { count: "exact", head: true })
    .eq("workspace_id", session.workspace.id)
    .eq("user_id", session.user.id);
  if ((count ?? 0) >= MAX_KEYS) return { ok: false, error: "Remove a key you no longer use first." };

  const { key, hash, lastFour } = generateApiKey();
  const { error } = await db.from("api_keys").insert({
    workspace_id: session.workspace.id,
    user_id: session.user.id,
    name: readOnly ? "Dashboard" : "Claude",
    read_only: readOnly === true,
    key_hash: hash,
    last_four: lastFour,
  });
  if (error) return { ok: false, error: "The key could not be created." };
  revalidatePath("/settings");
  return { ok: true, data: { key } };
}

export async function deleteApiKey(id: string): Promise<ActionResult> {
  const session = await requireSession();
  if (session.demo) return { ok: false, error: "Sign in to remove keys." };
  if (!z.string().uuid().safeParse(id).success) return { ok: false, error: "Invalid key." };
  const { error } = await createAdminClient()
    .from("api_keys")
    .delete()
    .eq("id", id)
    .eq("workspace_id", session.workspace.id)
    .eq("user_id", session.user.id);
  if (error) return { ok: false, error: "The key could not be removed." };
  revalidatePath("/settings");
  return { ok: true, message: "Key removed" };
}
