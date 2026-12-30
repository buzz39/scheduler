import { requireSession } from "@/lib/session";
import { DesktopSidebar } from "@/components/layout/sidebar";
import { SectionTabs } from "@/components/layout/section-tabs";
import { Topbar } from "@/components/layout/topbar";
import { DemoBanner } from "@/components/layout/banners";
import { isLinkedInMockMode } from "@/lib/env";
import { MockModeBanner } from "@/components/layout/banners";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const session = await requireSession();
  const profile = {
    full_name: session.profile.full_name,
    avatar_url: session.profile.avatar_url,
    timezone: session.profile.timezone,
  };

  return (
    <div className="min-h-dvh">
      <DesktopSidebar
        profile={profile}
        email={session.user.email}
        demo={session.demo}
        workspace={session.workspace}
        workspaces={session.workspaces}
      />
      <div className="flex min-h-dvh flex-col lg:pl-60">
        <Topbar
          profile={profile}
          email={session.user.email}
          demo={session.demo}
          workspace={session.workspace}
          workspaces={session.workspaces}
        />
        {session.demo && <DemoBanner />}
        {!session.demo && isLinkedInMockMode() && <MockModeBanner />}
        <main className="mx-auto w-full max-w-5xl flex-1 px-4 pt-4 pb-16 sm:px-8">
          <SectionTabs />
          {children}
        </main>
      </div>
    </div>
  );
}
