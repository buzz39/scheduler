import { createClient } from "@/lib/backend/server";
import { requireSession } from "@/lib/session";
import type { PublishTargetOption } from "@/lib/types";

export type AccountGroup = { id: string; name: string; targets: string[] };

export type GroupMember = { social_account_id: string; social_page_id: string | null };

/**
 * Pages are matched by page alone: reconnecting through another login moves a
 * Page to that account.
 */
export function memberTargets(members: GroupMember[], targets: PublishTargetOption[]) {
  return targets
    .filter((target) =>
      members.some((member) =>
        member.social_page_id
          ? target.pageId === member.social_page_id
          : !target.pageId && target.accountId === member.social_account_id,
      ),
    )
    .map((target) => target.value);
}

export async function getGroups(targets: PublishTargetOption[]): Promise<AccountGroup[]> {
  const session = await requireSession();
  if (session.demo) return [];

  const backend = await createClient();
  const [groups, members] = await Promise.all([
    backend
      .from("account_groups")
      .select("id, name")
      .eq("workspace_id", session.workspace.id)
      .order("name", { ascending: true }),
    backend
      .from("account_group_members")
      .select("group_id, social_account_id, social_page_id")
      .eq("workspace_id", session.workspace.id),
  ]);
  if (groups.error) console.error("Could not load account groups", groups.error.message);

  const rows = (members.data ?? []) as (GroupMember & { group_id: string })[];
  return ((groups.data ?? []) as { id: string; name: string }[]).map((group) => ({
    ...group,
    targets: memberTargets(
      rows.filter((row) => row.group_id === group.id),
      targets,
    ),
  }));
}
