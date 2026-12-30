-- Named sets of publishing targets ("Roovoo"), for publishing to all at once.
create table public.account_groups (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 60),
  created_at timestamptz not null default now()
);
create unique index account_groups_name_idx on public.account_groups (workspace_id, lower(name));

-- A member is one target: a profile or channel (no page), or a Page.
create table public.account_group_members (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.account_groups (id) on delete cascade,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  social_account_id uuid not null references public.social_accounts (id) on delete cascade,
  social_page_id uuid references public.social_pages (id) on delete cascade
);
create index account_group_members_group_idx on public.account_group_members (group_id);
create index account_group_members_workspace_idx on public.account_group_members (workspace_id);

alter table public.account_groups enable row level security;
alter table public.account_group_members enable row level security;

create policy "account_groups_select_workspace" on public.account_groups
  for select to authenticated using (public.is_workspace_member(workspace_id));
create policy "account_groups_insert_workspace" on public.account_groups
  for insert to authenticated with check (public.can_edit_workspace(workspace_id));
create policy "account_groups_update_workspace" on public.account_groups
  for update to authenticated
  using (public.can_edit_workspace(workspace_id))
  with check (public.can_edit_workspace(workspace_id));
create policy "account_groups_delete_workspace" on public.account_groups
  for delete to authenticated using (public.can_edit_workspace(workspace_id));

create policy "account_group_members_select_workspace" on public.account_group_members
  for select to authenticated using (public.is_workspace_member(workspace_id));
create policy "account_group_members_insert_workspace" on public.account_group_members
  for insert to authenticated with check (
    public.can_edit_workspace(workspace_id)
    and public.owns_post_target(workspace_id, social_account_id, social_page_id)
    and exists (
      select 1 from public.account_groups g
      where g.id = group_id and g.workspace_id = account_group_members.workspace_id
    )
  );
create policy "account_group_members_delete_workspace" on public.account_group_members
  for delete to authenticated using (public.can_edit_workspace(workspace_id));

grant select, insert, update, delete on public.account_groups to authenticated;
grant select, insert, delete on public.account_group_members to authenticated;
grant all on public.account_groups, public.account_group_members to service_role;
