import type { Metadata } from "next";
import { PageHeader } from "@/components/shared/page-header";
import { SettingsForm } from "@/components/settings/settings-form";
import { MembersCard } from "@/components/settings/members-card";
import { ClaudeCard } from "@/components/settings/claude-card";
import { getApiKeys } from "@/lib/data/api-keys";
import { getSettingsData } from "@/lib/data/settings";
import { requireSession } from "@/lib/session";

export const metadata: Metadata = { title: "Settings" };
export const dynamic = "force-dynamic";

export default async function SettingsPage() {
  const [data, session, apiKeys] = await Promise.all([
    getSettingsData(),
    requireSession(),
    getApiKeys(),
  ]);

  return (
    <div>
      <PageHeader
        title="Settings"
      />
      <div className="space-y-4">
        <SettingsForm
          profile={data.profile}
          email={session.user.email}
          queuePaused={data.queue.is_paused}
          role={data.workspace.role}
          demo={data.demo}
        />
        <MembersCard
          workspace={data.workspace}
          members={data.members}
          invites={data.invites}
          currentUserId={session.user.id}
          demo={data.demo}
        />
        {data.workspace.role !== "viewer" && <ClaudeCard keys={apiKeys} timeZone={data.profile.timezone} demo={data.demo} />}
      </div>
    </div>
  );
}
