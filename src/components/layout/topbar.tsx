"use client";

import Link from "next/link";
import {
  ChevronDown,
  CircleHelp,
  ExternalLink,
  LogOut,
  Settings,
  UserRoundCog,
} from "lucide-react";
import { MobileSidebar } from "@/components/layout/sidebar";
import { ThemeToggle } from "@/components/layout/theme-toggle";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { initials } from "@/lib/utils";
import { signOutAction } from "@/lib/auth/actions";
import type { Profile, Workspace } from "@/lib/types";

type Props = {
  profile: Pick<Profile, "full_name" | "avatar_url" | "timezone">;
  email: string | null;
  demo: boolean;
  workspace: Workspace;
  workspaces: Workspace[];
};

export function Topbar({ profile, email, demo, workspace, workspaces }: Props) {
  return (
    <header className="bg-background sticky top-0 z-30">
      <div className="flex h-12 items-center gap-2 px-3 sm:px-4">
        <MobileSidebar
          profile={profile}
          email={email}
          demo={demo}
          workspace={workspace}
          workspaces={workspaces}
        />

        <div className="flex-1" />

        <ThemeToggle />

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              className="flex items-center gap-2 rounded-xl p-0.5 pr-1 transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none"
              aria-label="Open account menu"
            >
              <Avatar className="size-8">
                {profile.avatar_url ? <AvatarImage src={profile.avatar_url} alt="" /> : null}
                <AvatarFallback className="bg-accent text-[10px] font-semibold">
                  {initials(profile.full_name)}
                </AvatarFallback>
              </Avatar>
              <ChevronDown className="size-3.5 text-muted-foreground" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-60">
            <DropdownMenuLabel className="normal-case tracking-normal">
              <span className="block text-[12.5px] font-semibold text-foreground">
                {profile.full_name ?? "Your workspace"}
              </span>
              <span className="block truncate text-[11px] font-normal text-muted-foreground">
                {demo ? "Read-only demo workspace" : email}
              </span>
            </DropdownMenuLabel>
            <DropdownMenuSeparator />
            <DropdownMenuItem asChild>
              <Link href="/settings">
                <Settings /> Workspace settings
              </Link>
            </DropdownMenuItem>
            <DropdownMenuItem asChild>
              <Link href="/accounts">
                <UserRoundCog /> Social accounts
              </Link>
            </DropdownMenuItem>
            <DropdownMenuItem asChild>
              <Link href="/setup">
                <CircleHelp /> Setup guide
              </Link>
            </DropdownMenuItem>
            <DropdownMenuItem asChild>
              <a href="https://learn.microsoft.com/en-us/linkedin/marketing/" target="_blank" rel="noreferrer">
                <ExternalLink /> LinkedIn API docs
              </a>
            </DropdownMenuItem>
            <DropdownMenuItem asChild>
              <a href="https://developers.facebook.com/docs/pages-api/posts" target="_blank" rel="noreferrer">
                <ExternalLink /> Facebook Pages API docs
              </a>
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem variant="destructive" asChild>
              <form action={signOutAction} className="w-full">
                <button type="submit" className="flex w-full items-center gap-2 text-left">
                  <LogOut /> Sign out
                </button>
              </form>
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </header>
  );
}
