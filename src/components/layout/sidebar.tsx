"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Menu, PenSquare, X } from "lucide-react";
import { NAV_ITEMS, isActive } from "@/components/layout/nav-config";
import { Logo } from "@/components/brand/logo";
import { WorkspaceSwitcher } from "@/components/layout/workspace-switcher";
import { cn } from "@/lib/utils";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { initials } from "@/lib/utils";
import type { Profile, Workspace } from "@/lib/types";

type Props = {
  profile: Pick<Profile, "full_name" | "avatar_url">;
  email: string | null;
  demo: boolean;
  workspace: Workspace;
  workspaces: Workspace[];
};

function NavLinks({ onNavigate }: { onNavigate?: () => void }) {
  const pathname = usePathname();
  const row = "flex items-center gap-2.5 rounded-md px-2.5 py-1.5 text-[14px] transition-colors";
  return (
    <nav className="flex flex-1 flex-col gap-0.5">
      <Link
        href="/composer"
        onClick={onNavigate}
        className="bg-primary text-primary-foreground hover:bg-primary/90 mb-3 flex items-center justify-center gap-2 rounded-md px-3 py-2 text-[14px] font-medium"
      >
        <PenSquare className="size-4" /> New post
      </Link>
      {NAV_ITEMS.map((item) => {
        const active = isActive(item, pathname);
        return (
          <Link
            key={item.href}
            href={item.href}
            onClick={onNavigate}
            aria-current={active ? "page" : undefined}
            className={cn(
              row,
              active ? "bg-accent font-medium" : "text-muted-foreground hover:bg-accent",
            )}
          >
            <item.icon className="size-4 shrink-0" />
            {item.label}
          </Link>
        );
      })}
    </nav>
  );
}

function UserBlock({ profile, email, demo }: Pick<Props, "profile" | "email" | "demo">) {
  return (
    <div className="flex items-center gap-3 rounded-xl px-1 py-2">
      <Avatar className="size-9 ring-2 ring-background">
        {profile.avatar_url ? <AvatarImage src={profile.avatar_url} alt="" /> : null}
        <AvatarFallback className="bg-accent text-[11px] font-semibold">
          {initials(profile.full_name)}
        </AvatarFallback>
      </Avatar>
      <div className="min-w-0 flex-1">
        <p className="truncate text-[12.5px] font-semibold">
          {profile.full_name ?? "Your workspace"}
        </p>
        <p className="text-muted-foreground truncate text-[11px]">
          {demo ? "Demo workspace" : email}
        </p>
      </div>
    </div>
  );
}

export function DesktopSidebar({
  profile,
  email,
  demo,
  workspace,
  workspaces,
}: Props) {
  return (
    <aside className="fixed inset-y-0 left-0 z-40 hidden w-60 flex-col border-r border-sidebar-border bg-sidebar px-3 py-4 lg:flex">
      <div className="mb-4 flex items-center px-2">
        <Link href="/dashboard" aria-label="LINKFLOW dashboard">
          <Logo />
        </Link>
      </div>
      <WorkspaceSwitcher
        workspaces={workspaces}
        activeId={workspace.id}
        demo={demo}
      />
      <NavLinks />
      <div className="border-t border-sidebar-border pt-3">
        <UserBlock profile={profile} email={email} demo={demo} />
      </div>
    </aside>
  );
}

export function MobileSidebar({ profile, email, demo, workspace, workspaces }: Props) {
  const [open, setOpen] = useState(false);
  const pathname = usePathname();

  useEffect(() => {
    setOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!open) return;
    const original = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = original;
    };
  }, [open]);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="text-muted-foreground hover:bg-accent grid size-9 place-items-center rounded-md lg:hidden"
        aria-label="Open navigation"
      >
        <Menu className="size-4" />
      </button>

      <div
        className={cn(
          "fixed inset-0 z-50 lg:hidden",
          open ? "pointer-events-auto" : "pointer-events-none",
        )}
        aria-hidden={!open}
      >
        <div
          onClick={() => setOpen(false)}
          className={cn(
            "absolute inset-0 bg-[#050812]/50 backdrop-blur-sm transition-opacity duration-300",
            open ? "opacity-100" : "opacity-0",
          )}
        />
        <aside
          className={cn(
            "absolute inset-y-0 left-0 flex w-[288px] flex-col border-r border-sidebar-border bg-sidebar px-4 py-5 shadow-2xl transition-transform duration-300 ease-out",
            open ? "translate-x-0" : "-translate-x-full",
          )}
        >
          <div className="mb-4 flex items-center justify-between px-1">
            <Logo />
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="grid size-8 place-items-center rounded-lg text-muted-foreground hover:bg-muted"
              aria-label="Close navigation"
            >
              <X className="size-4" />
            </button>
          </div>
          <WorkspaceSwitcher
            workspaces={workspaces}
            activeId={workspace.id}
            demo={demo}
          />
          <NavLinks onNavigate={() => setOpen(false)} />
          <div className="border-t border-sidebar-border pt-3">
            <UserBlock profile={profile} email={email} demo={demo} />
          </div>
        </aside>
      </div>
    </>
  );
}
