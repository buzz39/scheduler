import type { Metadata } from "next";
import { PageHeader } from "@/components/shared/page-header";
import { GroupManager } from "@/components/groups/group-manager";
import { getAccountsOverview } from "@/lib/data/accounts";
import { getGroups } from "@/lib/data/groups";

export const metadata: Metadata = { title: "Groups" };
export const dynamic = "force-dynamic";

export default async function GroupsPage() {
  const overview = await getAccountsOverview();
  const groups = await getGroups(overview.targets);

  return (
    <div>
      <PageHeader
        eyebrow="Brands"
        title="Account groups"
        description="Keep each brand's LinkedIn, Facebook, Instagram and YouTube accounts together, and publish to them in one go."
      />
      <GroupManager groups={groups} targets={overview.targets} demo={overview.demo} />
    </div>
  );
}
