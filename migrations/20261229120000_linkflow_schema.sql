-- ============================================================================
-- LINKFLOW schema for the AWS Amplify backend (PostgreSQL 17)
-- ============================================================================
-- User ids are text: they come from Amplify auth ("user".id) and auth.uid().
-- Nothing is readable or writable until a grant below says so.
-- ============================================================================
create or replace function public.set_updated_at()
returns trigger
language plpgsql
security invoker
set search_path = public
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create table public.workspaces (
  id uuid primary key default gen_random_uuid(),
  owner_id text not null references auth."user" (id) on delete cascade,
  name text not null default 'My workspace',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint workspaces_name_len check (char_length(btrim(name)) between 1 and 80)
);
create trigger workspaces_set_updated_at
  before update on public.workspaces
  for each row execute function public.set_updated_at();
create table public.profiles (
  id text primary key references auth."user" (id) on delete cascade,
  full_name text,
  email text,
  active_workspace_id uuid references public.workspaces (id) on delete set null,
  headline text,
  avatar_url text,
  timezone text not null default 'Asia/Kolkata',
  default_posting_time time not null default '10:00',
  default_posting_days smallint[] not null default '{1,2,3,4,5,6,7}',
  theme text not null default 'system' check (theme in ('light', 'dark', 'system')),
  onboarded boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint profiles_timezone_len check (char_length(timezone) between 1 and 64),
  constraint profiles_posting_days_valid check (
    default_posting_days <@ array[1,2,3,4,5,6,7]::smallint[]
  )
);

-- Invites add people by profiles.email, so a user may not claim another address.
create or replace function public.pin_profile_email()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if (select auth.role()) = 'authenticated' then
    new.email := (select auth.email());
  end if;
  return new;
end;
$$;

create trigger profiles_pin_email
  before insert or update on public.profiles
  for each row execute function public.pin_profile_email();

create trigger profiles_set_updated_at
  before update on public.profiles
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- social_accounts — tokens live in Vault, never in this table
-- ---------------------------------------------------------------------------
create table public.social_accounts (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  user_id text not null references auth."user" (id) on delete cascade,
  provider text not null default 'linkedin' check (provider in ('linkedin', 'facebook')),
  provider_account_id text not null,
  display_name text not null default 'LinkedIn member',
  avatar_url text,
  email text,
  scopes text[] not null default '{}',
  status text not null default 'connected'
    check (status in ('connected', 'needs_reconnect', 'disconnected')),
  token_expires_at timestamptz,
  refresh_token_expires_at timestamptz,
  last_refreshed_at timestamptz,
  last_error text,
  connected_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint social_accounts_unique_member unique (workspace_id, provider, provider_account_id)
);

create index social_accounts_user_idx on public.social_accounts (user_id);

create trigger social_accounts_set_updated_at
  before update on public.social_accounts
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- social_pages — authorized LinkedIn company pages
-- ---------------------------------------------------------------------------
create table public.social_pages (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  user_id text not null references auth."user" (id) on delete cascade,
  social_account_id uuid not null references public.social_accounts (id) on delete cascade,
  provider text not null default 'linkedin' check (provider in ('linkedin', 'facebook')),
  provider_page_id text not null,
  name text not null,
  vanity_name text,
  logo_url text,
  page_type text not null default 'organization',
  role text,
  can_publish boolean not null default false,
  status text not null default 'active',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint social_pages_unique_page unique (workspace_id, provider, provider_page_id)
);

create index social_pages_account_idx on public.social_pages (social_account_id);
create index social_pages_user_idx on public.social_pages (user_id);

create trigger social_pages_set_updated_at
  before update on public.social_pages
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- publishing_schedules — a named weekly or 30-day plan
-- ---------------------------------------------------------------------------
create table public.publishing_schedules (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  user_id text not null references auth."user" (id) on delete cascade,
  name text not null default 'Weekly LinkedIn plan',
  timezone text not null default 'Asia/Kolkata',
  start_date date not null default current_date,
  end_date date,
  target_type text not null default 'member' check (target_type in ('member', 'organization')),
  social_account_id uuid references public.social_accounts (id) on delete set null,
  social_page_id uuid references public.social_pages (id) on delete set null,
  status text not null default 'active' check (status in ('active', 'paused', 'completed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index publishing_schedules_user_idx
  on public.publishing_schedules (user_id, start_date desc);

create trigger publishing_schedules_set_updated_at
  before update on public.publishing_schedules
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- posts
-- ---------------------------------------------------------------------------
create table public.posts (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  user_id text not null references auth."user" (id) on delete cascade,
  social_account_id uuid references public.social_accounts (id) on delete set null,
  social_page_id uuid references public.social_pages (id) on delete set null,
  schedule_id uuid references public.publishing_schedules (id) on delete set null,
  target_type text not null default 'member' check (target_type in ('member', 'organization')),
  content text not null,
  status text not null default 'draft'
    check (status in ('draft', 'scheduled', 'processing', 'published', 'failed', 'cancelled')),
  scheduled_for timestamptz,
  published_at timestamptz,
  provider_post_id text,
  provider_post_url text,
  is_mock boolean not null default false,
  attempt_count smallint not null default 0 check (attempt_count >= 0),
  max_attempts smallint not null default 5 check (max_attempts between 1 and 20),
  next_retry_at timestamptz,
  last_error text,
  last_error_code text,
  last_http_status integer,
  locked_at timestamptz,
  locked_by text,
  queue_position integer,
  first_comment text
    constraint posts_first_comment_length check (char_length(btrim(first_comment)) between 1 and 1250),
  like_count integer not null default 0,
  comment_count integer not null default 0,
  share_count integer not null default 0,
  engagement_synced_at timestamptz,
  engagement_error text,
  idempotency_key uuid not null default gen_random_uuid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint posts_content_length check (char_length(btrim(content)) between 1 and 3000),
  constraint posts_target_consistency check (
    (target_type = 'member' and social_page_id is null)
    or (target_type = 'organization' and social_page_id is not null)
  ),
  constraint posts_scheduled_requires_time check (
    status not in ('scheduled', 'processing') or scheduled_for is not null
  ),
  constraint posts_idempotency_unique unique (idempotency_key)
);

-- The hard database guard against publishing the same LinkedIn post twice.
create unique index posts_provider_post_unique
  on public.posts (social_account_id, provider_post_id)
  where provider_post_id is not null;

create index posts_user_status_idx on public.posts (user_id, status);
create index posts_due_idx on public.posts (status, scheduled_for)
  where status = 'scheduled';
create index posts_user_scheduled_idx on public.posts (user_id, scheduled_for);
create index posts_user_created_idx on public.posts (user_id, created_at desc);
create index posts_schedule_idx on public.posts (schedule_id) where schedule_id is not null;

create trigger posts_set_updated_at
  before update on public.posts
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- post_media
-- ---------------------------------------------------------------------------
create table public.post_media (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  post_id uuid not null references public.posts (id) on delete cascade,
  user_id text not null references auth."user" (id) on delete cascade,
  storage_path text not null,
  mime_type text not null check (mime_type in ('image/jpeg', 'image/png', 'image/webp', 'video/mp4', 'video/quicktime')),
  alt_text text,
  size_bytes integer,
  created_at timestamptz not null default now(),
  constraint post_media_one_per_post unique (post_id)
);

create index post_media_user_idx on public.post_media (user_id);

-- ---------------------------------------------------------------------------
-- publishing_logs
-- ---------------------------------------------------------------------------
create table public.publishing_logs (
  id bigint generated always as identity primary key,
  workspace_id uuid references public.workspaces (id) on delete set null,
  post_id uuid references public.posts (id) on delete set null,
  user_id text references auth."user" (id) on delete set null,
  attempt smallint,
  status text not null check (status in ('started', 'success', 'failure', 'retry_scheduled', 'skipped')),
  provider text not null default 'linkedin' check (provider in ('linkedin', 'facebook', 'mock')),
  http_status integer,
  provider_post_id text,
  error_code text,
  message text,
  is_mock boolean not null default false,
  metadata jsonb,
  created_at timestamptz not null default now()
);

create index publishing_logs_user_idx
  on public.publishing_logs (user_id, created_at desc);
create index publishing_logs_post_idx
  on public.publishing_logs (post_id, created_at desc);

-- ---------------------------------------------------------------------------
-- queue_settings
-- ---------------------------------------------------------------------------
create table public.queue_settings (
  workspace_id uuid primary key references public.workspaces (id) on delete cascade,
  user_id text not null references auth."user" (id) on delete cascade,
  timezone text not null default 'Asia/Kolkata',
  posting_days smallint[] not null default '{1,2,3,4,5,6,7}',
  posting_times time[] not null default '{10:00}',
  is_paused boolean not null default false,
  last_assigned_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint queue_days_valid check (posting_days <@ array[1,2,3,4,5,6,7]::smallint[]),
  constraint queue_days_not_empty check (cardinality(posting_days) > 0),
  constraint queue_times_not_empty check (cardinality(posting_times) > 0)
);

create trigger queue_settings_set_updated_at
  before update on public.queue_settings
  for each row execute function public.set_updated_at();

create table public.oauth_states (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid references public.workspaces (id) on delete cascade,
  user_id text not null references auth."user" (id) on delete cascade,
  state text not null unique,
  code_verifier text,
  provider text not null default 'linkedin' check (provider in ('linkedin', 'facebook')),
  scopes text,
  return_to text,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '15 minutes'
);

create index oauth_states_expires_idx on public.oauth_states (expires_at);
create table public.workspace_members (
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  user_id text not null references auth."user" (id) on delete cascade,
  role text not null default 'editor'
    check (role in ('owner', 'editor', 'viewer')),
  created_at timestamptz not null default now(),
  primary key (workspace_id, user_id)
);

create index workspace_members_user_idx
  on public.workspace_members (user_id, created_at);

create table public.workspace_invites (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  email text not null,
  role text not null default 'editor'
    check (role in ('editor', 'viewer')),
  invited_by text not null references auth."user" (id) on delete cascade,
  accepted_at timestamptz,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '30 days'
);

create unique index workspace_invites_pending_unique
  on public.workspace_invites (workspace_id, lower(email))
  where accepted_at is null;

create index workspace_invites_email_idx
  on public.workspace_invites (lower(email))
  where accepted_at is null;
-- ---------------------------------------------------------------------------
-- Encrypted provider tokens. The app encrypts before it writes, and only
-- server code signing with AWS credentials (service_role) can reach the table.
-- ---------------------------------------------------------------------------
create table public.social_tokens (
  account_id uuid primary key references public.social_accounts (id) on delete cascade,
  access_token text not null,
  refresh_token text,
  updated_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Indexes
-- ---------------------------------------------------------------------------
create index social_accounts_workspace_idx on public.social_accounts (workspace_id);
create index social_pages_workspace_idx on public.social_pages (workspace_id);
create index publishing_schedules_workspace_idx on public.publishing_schedules (workspace_id, start_date desc);
create index posts_workspace_status_idx on public.posts (workspace_id, status);
create index posts_workspace_scheduled_idx on public.posts (workspace_id, scheduled_for);
create index posts_workspace_created_idx on public.posts (workspace_id, created_at desc);
create index post_media_workspace_idx on public.post_media (workspace_id);
create index publishing_logs_workspace_idx on public.publishing_logs (workspace_id, created_at desc);
create index posts_engagement_sync_idx on public.posts (engagement_synced_at asc nulls first)
  where status = 'published' and is_mock = false;

-- ---------------------------------------------------------------------------
-- Engine-owned post columns
-- ---------------------------------------------------------------------------
create or replace function public.protect_post_publishing_fields()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    if tg_op = 'INSERT' then
      new.provider_post_id := null;
      new.provider_post_url := null;
      new.published_at := null;
      new.is_mock := false;
      new.attempt_count := 0;
      new.next_retry_at := null;
      new.locked_at := null;
      new.locked_by := null;
      new.last_error := null;
      new.last_error_code := null;
      new.last_http_status := null;
      new.like_count := 0;
      new.comment_count := 0;
      new.share_count := 0;
      new.engagement_synced_at := null;
      new.engagement_error := null;
      if new.status in ('processing', 'published') then
        raise exception 'Posts cannot be created with status %', new.status
          using errcode = '42501';
      end if;
    else
      if (old.status in ('processing', 'published') and new.status is distinct from old.status) then
        raise exception 'Only the publishing engine can change a post that is %', old.status
          using errcode = '42501';
      end if;
      if new.status is distinct from old.status
         and new.status in ('processing', 'published') then
        raise exception 'Only the publishing engine can transition a post to %', new.status
          using errcode = '42501';
      end if;

      -- Result fields always belong to the engine.
      new.provider_post_id := old.provider_post_id;
      new.provider_post_url := old.provider_post_url;
      new.published_at := old.published_at;
      new.is_mock := old.is_mock;
      new.idempotency_key := old.idempotency_key;
      new.like_count := old.like_count;
      new.comment_count := old.comment_count;
      new.share_count := old.share_count;
      new.engagement_synced_at := old.engagement_synced_at;
      new.engagement_error := old.engagement_error;

      if old.status in ('failed', 'cancelled') and new.status in ('draft', 'scheduled') then
        -- Re-queueing or re-saving a finished attempt starts a clean slate.
        -- Without this a post that exhausted max_attempts could never publish.
        new.attempt_count := 0;
        new.next_retry_at := null;
        new.locked_at := null;
        new.locked_by := null;
        new.last_error := null;
        new.last_error_code := null;
        new.last_http_status := null;
      else
        new.attempt_count := old.attempt_count;
        new.next_retry_at := old.next_retry_at;
        new.locked_at := old.locked_at;
        new.locked_by := old.locked_by;
        new.last_error := old.last_error;
        new.last_error_code := old.last_error_code;
        new.last_http_status := old.last_http_status;
      end if;
    end if;
  end if;
  return new;
end;
$$;

create trigger posts_protect_publishing
  before insert or update on public.posts
  for each row execute function public.protect_post_publishing_fields();

-- ---------------------------------------------------------------------------
-- Access helpers
-- ---------------------------------------------------------------------------
create or replace function public.is_workspace_member(target_workspace uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.workspace_members
    where workspace_id = target_workspace
      and user_id = (select auth.uid())
  );
$$;
create or replace function public.can_edit_workspace(target_workspace uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.workspace_members
    where workspace_id = target_workspace
      and user_id = (select auth.uid())
      and role in ('owner', 'editor')
  );
$$;
create or replace function public.is_workspace_owner(target_workspace uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.workspace_members
    where workspace_id = target_workspace
      and user_id = (select auth.uid())
      and role = 'owner'
  );
$$;
create or replace function public.shares_workspace_with(target_user text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.workspace_members me
    join public.workspace_members them on them.workspace_id = me.workspace_id
    where me.user_id = (select auth.uid())
      and them.user_id = target_user
  );
$$;
create or replace function public.owns_post_target(
  p_workspace_id uuid,
  p_account_id uuid,
  p_page_id uuid
)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select
    (p_account_id is null or exists (
      select 1 from public.social_accounts a
      where a.id = p_account_id
        and a.workspace_id = p_workspace_id
    ))
    and (p_page_id is null or exists (
      select 1 from public.social_pages pg
      where pg.id = p_page_id
        and pg.workspace_id = p_workspace_id
        and (p_account_id is null or pg.social_account_id = p_account_id)
    ));
$$;
-- Media keys are `<uploader id>/<uuid>`: a teammate may use an upload from
-- anyone who shares a workspace with them.
create or replace function public.can_access_media_path(folder text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select folder = (select auth.uid()) or public.shares_workspace_with(folder);
$$;

-- ---------------------------------------------------------------------------
-- First sign-in: profile, personal workspace and queue settings. Called by the
-- app on each signed-in page load, so it returns early once set up.
-- ---------------------------------------------------------------------------
create or replace function public.ensure_personal_workspace()
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  caller text := (select auth.uid());
  caller_email text := (select auth.email());
  caller_name text := nullif(btrim(coalesce((select auth.jwt()) ->> 'name', '')), '');
  local_part text;
  workspace uuid;
begin
  if caller is null then
    raise exception 'Not authenticated' using errcode = '28000';
  end if;

  local_part := nullif(split_part(coalesce(caller_email, ''), '@', 1), '');

  insert into public.profiles (id, full_name, email, avatar_url)
  values (caller, coalesce(caller_name, local_part), caller_email,
          nullif((select auth.jwt()) ->> 'image', ''))
  on conflict (id) do update set email = excluded.email
    where public.profiles.email is distinct from excluded.email;

  -- Two first requests can race; serialise them per user.
  perform pg_advisory_xact_lock(hashtextextended(caller, 0));

  select workspace_id into workspace
  from public.workspace_members
  where user_id = caller
  order by (role = 'owner') desc, created_at asc
  limit 1;

  if exists (select 1 from public.workspace_members where user_id = caller and role = 'owner') then
    return workspace;
  end if;

  insert into public.workspaces (owner_id, name)
  values (caller, coalesce(local_part, 'My') || '''s workspace')
  returning id into workspace;

  insert into public.workspace_members (workspace_id, user_id, role)
  values (workspace, caller, 'owner');

  insert into public.queue_settings (workspace_id, user_id)
  values (workspace, caller);

  update public.profiles
  set active_workspace_id = workspace
  where id = caller and active_workspace_id is null;

  return workspace;
end;
$$;
create or replace function public.accept_workspace_invites()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  caller text := (select auth.uid());
  caller_email text;
begin
  if caller is null then
    return;
  end if;

  -- Invites are matched by address, so the address has to be proven.
  if not coalesce(((select auth.jwt()) ->> 'email_verified')::boolean, false) then
    return;
  end if;
  caller_email := (select auth.email());
  if caller_email is null or btrim(caller_email) = '' then
    return;
  end if;

  -- Called on every authenticated page load, so bail out before writing when
  -- there is nothing waiting for this address.
  if not exists (
    select 1 from public.workspace_invites
    where lower(email) = lower(caller_email)
      and accepted_at is null
      and expires_at > now()
  ) then
    return;
  end if;

  insert into public.workspace_members (workspace_id, user_id, role)
  select workspace_id, caller, role
  from public.workspace_invites
  where lower(email) = lower(caller_email)
    and accepted_at is null
    and expires_at > now()
  on conflict (workspace_id, user_id) do nothing;

  update public.profiles
  set active_workspace_id = (
    select workspace_id from public.workspace_invites
    where lower(email) = lower(caller_email)
      and accepted_at is null
      and expires_at > now()
    order by created_at asc
    limit 1
  )
  where id = caller;

  update public.workspace_invites
  set accepted_at = now()
  where lower(email) = lower(caller_email)
    and accepted_at is null
    and expires_at > now();
end;
$$;

-- ---------------------------------------------------------------------------
-- Token storage (values arrive already encrypted)
-- ---------------------------------------------------------------------------
create or replace function public.store_social_tokens(
  p_account_id uuid,
  p_access_token text,
  p_refresh_token text,
  p_access_expires_at timestamptz,
  p_refresh_expires_at timestamptz,
  p_scopes text[]
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not exists (select 1 from public.social_accounts where id = p_account_id) then
    raise exception 'Social account % not found', p_account_id using errcode = 'P0002';
  end if;
  if p_access_token is null or p_access_token = '' then
    raise exception 'Access token is missing' using errcode = '22023';
  end if;

  insert into public.social_tokens (account_id, access_token, refresh_token)
  values (p_account_id, p_access_token, p_refresh_token)
  on conflict (account_id) do update
  set access_token = excluded.access_token,
      refresh_token = coalesce(excluded.refresh_token, public.social_tokens.refresh_token),
      updated_at = now();

  update public.social_accounts
  set token_expires_at = p_access_expires_at,
      refresh_token_expires_at = p_refresh_expires_at,
      scopes = coalesce(p_scopes, scopes),
      status = 'connected',
      last_refreshed_at = now(),
      last_error = null
  where id = p_account_id;
end;
$$;

create or replace function public.get_social_tokens(p_account_id uuid)
returns table (
  user_id text,
  provider text,
  provider_account_id text,
  access_token text,
  refresh_token text,
  access_token_expires_at timestamptz,
  refresh_token_expires_at timestamptz,
  status text,
  scopes text[]
)
language sql
stable
security definer
set search_path = public
as $$
  select a.user_id, a.provider, a.provider_account_id, t.access_token, t.refresh_token,
         a.token_expires_at, a.refresh_token_expires_at, a.status, a.scopes
  from public.social_accounts a
  left join public.social_tokens t on t.account_id = a.id
  where a.id = p_account_id;
$$;
create or replace function public.touch_social_token_refresh(
  p_account_id uuid,
  p_access_expires_at timestamptz,
  p_refresh_expires_at timestamptz
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.social_accounts
  set token_expires_at = p_access_expires_at,
      refresh_token_expires_at = coalesce(p_refresh_expires_at, refresh_token_expires_at),
      last_refreshed_at = now(),
      status = 'connected',
      last_error = null
  where id = p_account_id;
end;
$$;
create or replace function public.delete_social_tokens(p_account_id uuid)
returns void
language sql
security definer
set search_path = public
as $$
  delete from public.social_tokens where account_id = p_account_id;
$$;

-- ---------------------------------------------------------------------------
-- Publishing engine
-- ---------------------------------------------------------------------------
create or replace function public.claim_due_posts(
  p_worker text,
  p_limit integer default 20
)
returns setof public.posts
language plpgsql
security definer
set search_path = public
as $$
begin
  -- Requeue abandoned claims that still have attempts left.
  update public.posts p
  set status = 'scheduled',
      locked_at = null,
      locked_by = null,
      last_error = coalesce(p.last_error, 'The publishing worker stopped before finishing this post.'),
      last_error_code = coalesce(p.last_error_code, 'worker_timeout')
  where p.status = 'processing'
    and p.provider_post_id is null
    and p.locked_at < now() - interval '15 minutes'
    and p.attempt_count < p.max_attempts;

  -- Abandoned claims with no attempts left become terminal failures.
  update public.posts p
  set status = 'failed',
      locked_at = null,
      locked_by = null,
      last_error = coalesce(p.last_error, 'Publishing did not complete after the maximum number of attempts.'),
      last_error_code = coalesce(p.last_error_code, 'worker_timeout')
  where p.status = 'processing'
    and p.locked_at < now() - interval '15 minutes'
    and p.attempt_count >= p.max_attempts;

  return query
  with due as (
    select p.id
    from public.posts p
    where p.status = 'scheduled'
      and p.scheduled_for is not null
      and p.scheduled_for <= now()
      and p.provider_post_id is null
      and (p.next_retry_at is null or p.next_retry_at <= now())
      and p.attempt_count < p.max_attempts
      -- A paused queue holds every due post until it is resumed.
      and not exists (
        select 1 from public.queue_settings qs
        where qs.workspace_id = p.workspace_id and qs.is_paused = true
      )
    order by p.scheduled_for asc
    limit greatest(1, least(coalesce(p_limit, 20), 100))
    for update of p skip locked
  )
  update public.posts p
  set status = 'processing',
      locked_at = now(),
      locked_by = p_worker,
      attempt_count = p.attempt_count + 1,
      next_retry_at = null
  from due
  where p.id = due.id
  returning p.*;
end;
$$;
create or replace function public.mark_post_published(
  p_post_id uuid,
  p_provider_post_id text,
  p_provider_post_url text default null,
  p_is_mock boolean default false,
  p_http_status integer default null
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_updated integer;
begin
  update public.posts
  set status = 'published',
      published_at = now(),
      provider_post_id = p_provider_post_id,
      provider_post_url = p_provider_post_url,
      is_mock = coalesce(p_is_mock, false),
      last_http_status = p_http_status,
      locked_at = null,
      locked_by = null,
      next_retry_at = null,
      last_error = null,
      last_error_code = null
  where id = p_post_id
    and status = 'processing';

  get diagnostics v_updated = row_count;
  return v_updated = 1;
end;
$$;
create or replace function public.mark_post_failed(
  p_post_id uuid,
  p_error_code text,
  p_error_message text,
  p_http_status integer default null,
  p_retryable boolean default false
)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_post public.posts;
  v_retry boolean;
  v_delay_seconds integer;
begin
  select * into v_post from public.posts where id = p_post_id for update;
  if v_post.id is null then
    return 'missing';
  end if;
  if v_post.status <> 'processing' then
    return v_post.status;
  end if;

  v_retry := coalesce(p_retryable, false) and v_post.attempt_count < v_post.max_attempts;

  if v_retry then
    v_delay_seconds := least(
      (power(2, greatest(v_post.attempt_count - 1, 0)) * 60)::integer,
      3600
    );

    update public.posts
    set status = 'scheduled',
        next_retry_at = now() + make_interval(secs => v_delay_seconds),
        last_error = p_error_message,
        last_error_code = p_error_code,
        last_http_status = p_http_status,
        locked_at = null,
        locked_by = null
    where id = p_post_id;

    return 'scheduled';
  end if;

  update public.posts
  set status = 'failed',
      next_retry_at = null,
      last_error = p_error_message,
      last_error_code = p_error_code,
      last_http_status = p_http_status,
      locked_at = null,
      locked_by = null
  where id = p_post_id;

  return 'failed';
end;
$$;
-- When the publisher next has something to do, so that it can sleep (and let
-- the database sleep) until then. Null means nothing is waiting.
create or replace function public.next_due_at()
returns timestamptz
language sql
stable
security definer
set search_path = public
as $$
  select min(due_at) from (
    select greatest(p.scheduled_for, coalesce(p.next_retry_at, p.scheduled_for)) as due_at
    from public.posts p
    where p.status = 'scheduled'
      and p.provider_post_id is null
      and p.attempt_count < p.max_attempts
      and not exists (
        select 1 from public.queue_settings qs
        where qs.workspace_id = p.workspace_id and qs.is_paused
      )
    union all
    -- an abandoned claim becomes recoverable after 15 minutes
    select p.locked_at + interval '15 minutes'
    from public.posts p
    where p.status = 'processing' and p.locked_at is not null
      and (p.provider_post_id is null or p.attempt_count >= p.max_attempts)
  ) waiting;
$$;

-- ---------------------------------------------------------------------------
-- Row level security
-- ---------------------------------------------------------------------------
alter table public.profiles enable row level security;
alter table public.social_accounts enable row level security;
alter table public.social_pages enable row level security;
alter table public.publishing_schedules enable row level security;
alter table public.posts enable row level security;
alter table public.post_media enable row level security;
alter table public.publishing_logs enable row level security;
alter table public.queue_settings enable row level security;
alter table public.oauth_states enable row level security;
alter table public.workspaces enable row level security;
alter table public.workspace_members enable row level security;
alter table public.workspace_invites enable row level security;
alter table public.social_tokens enable row level security;

create policy "profiles_insert_own" on public.profiles
  for insert to authenticated with check ((select auth.uid()) = id);
create policy "profiles_update_own" on public.profiles
  for update to authenticated using ((select auth.uid()) = id)
  with check ((select auth.uid()) = id);
create policy "workspaces_select_member" on public.workspaces
  for select to authenticated using (public.is_workspace_member(id));

create policy "workspaces_insert_own" on public.workspaces
  for insert to authenticated with check ((select auth.uid()) = owner_id);

create policy "workspaces_update_owner" on public.workspaces
  for update to authenticated using (public.is_workspace_owner(id))
  with check (public.is_workspace_owner(id));

create policy "workspaces_delete_owner" on public.workspaces
  for delete to authenticated using (public.is_workspace_owner(id));

create policy "workspace_members_select_member" on public.workspace_members
  for select to authenticated using (public.is_workspace_member(workspace_id));

create policy "workspace_members_insert_owner" on public.workspace_members
  for insert to authenticated with check (public.is_workspace_owner(workspace_id));

create policy "workspace_members_update_owner" on public.workspace_members
  for update to authenticated using (public.is_workspace_owner(workspace_id))
  with check (public.is_workspace_owner(workspace_id));

create policy "workspace_members_delete_owner" on public.workspace_members
  for delete to authenticated using (public.is_workspace_owner(workspace_id));

create policy "workspace_invites_all_owner" on public.workspace_invites
  for all to authenticated
  using (public.is_workspace_owner(workspace_id))
  with check (public.is_workspace_owner(workspace_id));

-- Profiles: keep self-service, but let teammates see each other's name/avatar.
create policy "profiles_select_shared" on public.profiles
  for select to authenticated
  using ((select auth.uid()) = id or public.shares_workspace_with(id));

-- social accounts/pages
create policy "social_accounts_select_workspace" on public.social_accounts
  for select to authenticated using (public.is_workspace_member(workspace_id));

create policy "social_accounts_delete_workspace" on public.social_accounts
  for delete to authenticated using (public.can_edit_workspace(workspace_id));

create policy "social_pages_select_workspace" on public.social_pages
  for select to authenticated using (public.is_workspace_member(workspace_id));

create policy "social_pages_delete_workspace" on public.social_pages
  for delete to authenticated using (public.can_edit_workspace(workspace_id));

-- publishing schedules
create policy "publishing_schedules_select_workspace" on public.publishing_schedules
  for select to authenticated using (public.is_workspace_member(workspace_id));

create policy "publishing_schedules_insert_workspace" on public.publishing_schedules
  for insert to authenticated with check (
    public.can_edit_workspace(workspace_id)
    and public.owns_post_target(workspace_id, social_account_id, social_page_id)
  );

create policy "publishing_schedules_update_workspace" on public.publishing_schedules
  for update to authenticated
  using (public.can_edit_workspace(workspace_id))
  with check (
    public.can_edit_workspace(workspace_id)
    and public.owns_post_target(workspace_id, social_account_id, social_page_id)
  );

create policy "publishing_schedules_delete_workspace" on public.publishing_schedules
  for delete to authenticated using (public.can_edit_workspace(workspace_id));

-- posts
create policy "posts_select_workspace" on public.posts
  for select to authenticated using (public.is_workspace_member(workspace_id));

create policy "posts_insert_workspace" on public.posts
  for insert to authenticated with check (
    public.can_edit_workspace(workspace_id)
    and (select auth.uid()) = user_id
    and public.owns_post_target(workspace_id, social_account_id, social_page_id)
  );

create policy "posts_update_workspace" on public.posts
  for update to authenticated
  using (public.can_edit_workspace(workspace_id))
  with check (
    public.can_edit_workspace(workspace_id)
    and public.owns_post_target(workspace_id, social_account_id, social_page_id)
  );

create policy "posts_delete_workspace" on public.posts
  for delete to authenticated using (public.can_edit_workspace(workspace_id));

-- post media
create policy "post_media_select_workspace" on public.post_media
  for select to authenticated using (public.is_workspace_member(workspace_id));

create policy "post_media_insert_workspace" on public.post_media
  for insert to authenticated with check (
    public.can_edit_workspace(workspace_id)
    and (select auth.uid()) = user_id
    and public.can_access_media_path(split_part(storage_path, '/', 1))
  );

create policy "post_media_update_workspace" on public.post_media
  for update to authenticated
  using (public.can_edit_workspace(workspace_id))
  with check (
    public.can_edit_workspace(workspace_id)
    and public.can_access_media_path(split_part(storage_path, '/', 1))
  );

create policy "post_media_delete_workspace" on public.post_media
  for delete to authenticated using (public.can_edit_workspace(workspace_id));

-- publishing logs are read-only for workspace members
create policy "publishing_logs_select_workspace" on public.publishing_logs
  for select to authenticated
  using (workspace_id is not null and public.is_workspace_member(workspace_id));

-- queue settings
create policy "queue_settings_select_workspace" on public.queue_settings
  for select to authenticated using (public.is_workspace_member(workspace_id));

create policy "queue_settings_insert_workspace" on public.queue_settings
  for insert to authenticated with check (
    public.can_edit_workspace(workspace_id)
    and (select auth.uid()) = user_id
  );

create policy "queue_settings_update_workspace" on public.queue_settings
  for update to authenticated
  using (public.can_edit_workspace(workspace_id))
  with check (public.can_edit_workspace(workspace_id));

create policy "queue_settings_delete_workspace" on public.queue_settings
  for delete to authenticated using (public.is_workspace_owner(workspace_id));
-- ---------------------------------------------------------------------------
-- Grants. RLS above still restricts the rows.
-- ---------------------------------------------------------------------------
grant select, insert, update, delete on
  public.profiles, public.posts, public.post_media, public.publishing_schedules,
  public.queue_settings, public.workspaces, public.workspace_members, public.workspace_invites
  to authenticated;
grant select on public.publishing_logs to authenticated;
grant select (id, workspace_id, user_id, provider, provider_account_id, display_name, avatar_url,
              email, scopes, status, token_expires_at, refresh_token_expires_at, last_refreshed_at,
              last_error, connected_at, created_at, updated_at)
  on public.social_accounts to authenticated;
grant delete on public.social_accounts to authenticated;
grant select, delete on public.social_pages to authenticated;
revoke all on function public.is_workspace_member(uuid) from public, anon, authenticated;
grant execute on function public.is_workspace_member(uuid) to authenticated, service_role;
revoke all on function public.can_edit_workspace(uuid) from public, anon, authenticated;
grant execute on function public.can_edit_workspace(uuid) to authenticated, service_role;
revoke all on function public.is_workspace_owner(uuid) from public, anon, authenticated;
grant execute on function public.is_workspace_owner(uuid) to authenticated, service_role;
revoke all on function public.shares_workspace_with(text) from public, anon, authenticated;
grant execute on function public.shares_workspace_with(text) to authenticated, service_role;
revoke all on function public.owns_post_target(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.owns_post_target(uuid, uuid, uuid) to authenticated, service_role;
revoke all on function public.can_access_media_path(text) from public, anon, authenticated;
grant execute on function public.can_access_media_path(text) to authenticated, service_role;
revoke all on function public.ensure_personal_workspace() from public, anon, authenticated;
grant execute on function public.ensure_personal_workspace() to authenticated, service_role;
revoke all on function public.accept_workspace_invites() from public, anon, authenticated;
grant execute on function public.accept_workspace_invites() to authenticated, service_role;
revoke all on function public.store_social_tokens(uuid, text, text, timestamptz, timestamptz, text[]) from public, anon, authenticated;
grant execute on function public.store_social_tokens(uuid, text, text, timestamptz, timestamptz, text[]) to service_role;
revoke all on function public.get_social_tokens(uuid) from public, anon, authenticated;
grant execute on function public.get_social_tokens(uuid) to service_role;
revoke all on function public.touch_social_token_refresh(uuid, timestamptz, timestamptz) from public, anon, authenticated;
grant execute on function public.touch_social_token_refresh(uuid, timestamptz, timestamptz) to service_role;
revoke all on function public.delete_social_tokens(uuid) from public, anon, authenticated;
grant execute on function public.delete_social_tokens(uuid) to service_role;
revoke all on function public.claim_due_posts(text, integer) from public, anon, authenticated;
grant execute on function public.claim_due_posts(text, integer) to service_role;
revoke all on function public.mark_post_published(uuid, text, text, boolean, integer) from public, anon, authenticated;
grant execute on function public.mark_post_published(uuid, text, text, boolean, integer) to service_role;
revoke all on function public.mark_post_failed(uuid, text, text, integer, boolean) from public, anon, authenticated;
grant execute on function public.mark_post_failed(uuid, text, text, integer, boolean) to service_role;
revoke all on function public.next_due_at() from public, anon, authenticated;
grant execute on function public.next_due_at() to service_role;
