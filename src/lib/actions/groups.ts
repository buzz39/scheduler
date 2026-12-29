"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/backend/server";
import { requireSession } from "@/lib/session";
import { decodeTarget, groupTargetsSchema } from "@/lib/validation";
import type { ActionResult } from "@/lib/types";

const DEMO_ERROR = "This is a read-only demo workspace. Sign in to manage groups.";

const schema = z.object({
  id: z.string().uuid().nullable(),
  name: z.string().trim().min(1, "Name the group.").max(60, "Keep the name under 60 characters."),
  targets: groupTargetsSchema,
});

export async function saveGroup(input: z.input<typeof schema>): Promise<ActionResult> {
  const session = await requireSession();
  if (session.demo) return { ok: false, error: DEMO_ERROR };
  const parsed = schema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: "Give the group a name and choose at least one account." };
  }
  const { id, name, targets } = parsed.data;
  const backend = await createClient();
  const workspaceId = session.workspace.id;

  const saved = id
    ? await backend
        .from("account_groups")
        .update({ name })
        .eq("id", id)
        .eq("workspace_id", workspaceId)
        .select("id")
        .single()
    : await backend
        .from("account_groups")
        .insert({ workspace_id: workspaceId, name })
        .select("id")
        .single();
  if (saved.error || !saved.data) {
    return {
      ok: false,
      error: /duplicate|unique/i.test(saved.error?.message ?? "")
        ? "A group with that name already exists."
        : "The group could not be saved.",
    };
  }
  const groupId = (saved.data as { id: string }).id;

  // Add the new members before removing the old ones, so a failure loses nothing.
  const { data: old } = await backend
    .from("account_group_members")
    .select("id")
    .eq("group_id", groupId)
    .eq("workspace_id", workspaceId);
  const { error } = await backend.from("account_group_members").insert(
    [...new Set(targets)].map((target) => {
      const { accountId, pageId } = decodeTarget(target);
      return {
        group_id: groupId,
        workspace_id: workspaceId,
        social_account_id: accountId,
        social_page_id: pageId,
      };
    }),
  );
  if (error) {
    if (!id) await backend.from("account_groups").delete().eq("id", groupId);
    return { ok: false, error: "Those accounts could not be added to the group." };
  }
  const oldIds = ((old ?? []) as { id: string }[]).map((row) => row.id);
  if (oldIds.length) {
    await backend
      .from("account_group_members")
      .delete()
      .in("id", oldIds)
      .eq("workspace_id", workspaceId);
  }

  revalidatePath("/groups");
  revalidatePath("/composer");
  return { ok: true, message: "Group saved" };
}

export async function deleteGroup(id: string): Promise<ActionResult> {
  const session = await requireSession();
  if (session.demo) return { ok: false, error: DEMO_ERROR };
  if (!z.string().uuid().safeParse(id).success) return { ok: false, error: "Invalid group." };
  const backend = await createClient();
  const { error } = await backend
    .from("account_groups")
    .delete()
    .eq("id", id)
    .eq("workspace_id", session.workspace.id);
  if (error) return { ok: false, error: "The group could not be deleted." };
  revalidatePath("/groups");
  revalidatePath("/composer");
  return { ok: true, message: "Group deleted" };
}
