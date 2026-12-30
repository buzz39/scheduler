-- Secret keys that let an assistant such as Claude act in one workspace as the
-- person who made them. Only a hash is stored, and only server code signing with
-- AWS credentials (service_role) can reach the table.
create table public.api_keys (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  user_id text not null references auth."user" (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 60),
  key_hash text not null unique,
  last_four text not null,
  created_at timestamptz not null default now(),
  last_used_at timestamptz
);
create index api_keys_owner_idx on public.api_keys (workspace_id, user_id);

alter table public.api_keys enable row level security;
revoke all on public.api_keys from anon, authenticated;
grant all on public.api_keys to service_role;
