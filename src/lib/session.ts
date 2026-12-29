import { cache } from "react";
import { redirect } from "next/navigation";
import { isDemoMode, isBackendConfigured } from "@/lib/env";
import { createClient, getCurrentUser } from "@/lib/backend/server";
import { demoProfile } from "@/lib/demo/fixtures";
import type { Profile, Workspace, WorkspaceRole } from "@/lib/types";

export const DEMO_WORKSPACE_ID = "d0000000-0000-4000-8000-000000000101";

export type SessionContext = {
  user: { id: string; email: string | null };
  profile: Profile;
  workspace: Workspace;
  workspaces: Workspace[];
  demo: boolean;
};

const PROFILE_COLUMNS =
  "id, email, full_name, headline, avatar_url, timezone, default_posting_time, default_posting_days, theme, onboarded, active_workspace_id, created_at, updated_at";

type MembershipRow = {
  role: WorkspaceRole;
  workspace:
    | {
        id: string;
        name: string;
        owner_id: string;
        created_at: string;
      }
    | null;
};

async function loadWorkspaces(
  backend: Awaited<ReturnType<typeof createClient>>,
  userId: string,
): Promise<Workspace[]> {
  const { data } = await backend
    .from("workspace_members")
    .select("role, workspace:workspaces!inner(id, name, owner_id, created_at)")
    .eq("user_id", userId);

  return ((data ?? []) as unknown as MembershipRow[])
    .filter((row): row is MembershipRow & { workspace: NonNullable<MembershipRow["workspace"]> } =>
      Boolean(row.workspace),
    )
    .map((row) => ({
      id: row.workspace.id,
      name: row.workspace.name,
      owner_id: row.workspace.owner_id,
      role: row.role,
      created_at: row.workspace.created_at,
    }))
    .sort((a, b) => {
      if (a.role !== b.role) return a.role === "owner" ? -1 : b.role === "owner" ? 1 : 0;
      return a.name.localeCompare(b.name);
    });
}

export const getSessionContext = cache(async (): Promise<SessionContext | null> => {
  if (isDemoMode()) {
    const user = { id: "d0000000-0000-4000-8000-000000000001", email: "demo@linkflow.local" };
    const workspace: Workspace = {
      id: DEMO_WORKSPACE_ID,
      name: "Demo workspace",
      owner_id: user.id,
      role: "owner",
    };
    return {
      user,
      profile: demoProfile(),
      workspace,
      workspaces: [workspace],
      demo: true,
    };
  }
  if (!isBackendConfigured()) return null;

  const user = await getCurrentUser();
  if (!user) return null;

  const backend = await createClient();
  const readProfile = () =>
    backend.from("profiles").select(PROFILE_COLUMNS).eq("id", user.id).maybeSingle();

  let profile = (await readProfile()).data as Profile | null;

  if (!profile) {
    // First visit: the backend has no sign-up trigger, so this creates the
    // profile and the personal workspace.
    await backend.rpc("ensure_personal_workspace");
    profile = (await readProfile()).data as Profile | null;
  }

  if (!profile) return null;

  // Users who were invited by email are added the next time they load the app.
  if (user.email) {
    await backend.rpc("accept_workspace_invites");
    // Accepting an invite switches the active workspace.
    profile = ((await readProfile()).data as Profile | null) ?? profile;
  }

  let workspaces = await loadWorkspaces(backend, user.id);

  if (workspaces.length === 0) {
    // A member who was removed from their last workspace gets a new one.
    await backend.rpc("ensure_personal_workspace");
    workspaces = await loadWorkspaces(backend, user.id);
  }

  if (workspaces.length === 0) {
    return null;
  }

  const activeWorkspaceId = profile.active_workspace_id;
  const active =
    workspaces.find((workspace) => workspace.id === activeWorkspaceId) ??
    workspaces.find((workspace) => workspace.role === "owner") ??
    workspaces[0];

  if (activeWorkspaceId !== active.id) {
    await backend
      .from("profiles")
      .update({ active_workspace_id: active.id })
      .eq("id", user.id);
    profile = { ...profile, active_workspace_id: active.id };
  }

  return {
    user: { id: user.id, email: user.email ?? null },
    profile,
    workspace: active,
    workspaces,
    demo: false,
  };
});

export async function requireSession(): Promise<SessionContext> {
  const session = await getSessionContext();
  if (!session) redirect("/login?reason=session");
  return session;
}
