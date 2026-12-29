-- Run after the stubs and every migration. Any failed assertion aborts.
\set ON_ERROR_STOP on
insert into auth."user" values ('alice','alice@x.io','Alice'), ('bob','bob@x.io','Bob');

set role authenticated;
select set_config('request.jwt.claims', '{"sub":"alice","email":"alice@x.io","role":"authenticated","email_verified":true}', false);
select public.ensure_personal_workspace() as alice_ws \gset
do $$ begin assert public.ensure_personal_workspace() is not null; assert (select count(*) from public.workspaces) = 1, 'one workspace'; end $$;
update public.profiles set email = 'victim@x.io' where id = 'alice';
do $$ begin
  assert (select email = 'alice@x.io' from public.profiles where id = 'alice'), 'profile email cannot be spoofed';
end $$;
insert into public.posts (workspace_id, user_id, content, status, scheduled_for, attempt_count, provider_post_id)
  values (:'alice_ws', 'alice', 'hello', 'scheduled', now() - interval '1 minute', 3, 'forged');
do $$ begin
  assert (select attempt_count = 0 and provider_post_id is null from public.posts), 'engine columns are protected';
end $$;
insert into public.workspace_invites (workspace_id, email, invited_by) values (:'alice_ws', 'bob@x.io', 'alice');

-- Bob cannot see Alice's rows, and cannot accept an invite with an unproven address.
select set_config('request.jwt.claims', '{"sub":"bob","email":"bob@x.io","role":"authenticated","email_verified":false}', false);
select public.ensure_personal_workspace();
select public.accept_workspace_invites();
do $$ begin
  assert (select count(*) from public.posts) = 0, 'isolation';
  assert (select count(*) from public.workspaces) = 1, 'unverified invite must not be accepted';
end $$;
do $$ begin
  perform count(*) from public.social_tokens;
  raise exception 'social_tokens readable by a user';
exception when insufficient_privilege then null;
end $$;
do $$ begin
  perform public.claim_due_posts('x', 1);
  raise exception 'claim_due_posts callable by a user';
exception when insufficient_privilege then null;
end $$;
select set_config('request.jwt.claims', '{"sub":"bob","email":"bob@x.io","role":"authenticated","email_verified":true}', false);
select public.accept_workspace_invites();
do $$ begin
  assert (select count(*) from public.posts) = 1, 'member sees shared posts';
  assert public.can_access_media_path('alice'), 'teammate media';
  assert not public.can_access_media_path('mallory'), 'stranger media';
end $$;

-- The engine.
reset role;
set role service_role;
select set_config('request.jwt.claims', '{"role":"service_role"}', false);
insert into public.social_accounts (id, workspace_id, user_id, provider, provider_account_id)
  values ('00000000-0000-0000-0000-000000000001', :'alice_ws', 'alice', 'facebook', 'p1');
select public.store_social_tokens('00000000-0000-0000-0000-000000000001', 'cipher-a', 'cipher-r', now(), null, '{a}');
select public.store_social_tokens('00000000-0000-0000-0000-000000000001', 'cipher-a2', null, now(), null, null);
do $$ declare t record; begin
  select * into t from public.get_social_tokens('00000000-0000-0000-0000-000000000001');
  assert t.access_token = 'cipher-a2' and t.refresh_token = 'cipher-r', 'token upsert keeps refresh token';
  assert public.next_due_at() <= now(), 'a due post is reported';
end $$;
do $$ declare p public.posts; begin
  select * into p from public.claim_due_posts('w', 5);
  assert p.status = 'processing', 'claimed';
  assert public.next_due_at() > now() + interval '14 minutes', 'claim recovery time';
  assert public.mark_post_failed(p.id, 'e', 'm', 500, true) = 'scheduled', 'retry';
  assert public.next_due_at() > now(), 'retry time reported';
  update public.posts set next_retry_at = null where id = p.id;
  select * into p from public.claim_due_posts('w', 5);
  assert public.mark_post_published(p.id, 'fb1'), 'published';
  assert public.next_due_at() is null, 'nothing waiting';
end $$;
reset role;
set role authenticated;
select set_config('request.jwt.claims', '{"sub":"alice","email":"alice@x.io","role":"authenticated","email_verified":true}', false);
insert into public.account_groups (id, workspace_id, name)
  values ('00000000-0000-0000-0000-000000000002', :'alice_ws', 'Roovoo');
insert into public.account_group_members (group_id, workspace_id, social_account_id)
  values ('00000000-0000-0000-0000-000000000002', :'alice_ws', '00000000-0000-0000-0000-000000000001');
do $$ begin
  insert into public.account_group_members (group_id, workspace_id, social_account_id)
    select '00000000-0000-0000-0000-000000000002', g.workspace_id, gen_random_uuid() from public.account_groups g;
  raise exception 'a foreign account joined a group';
exception when insufficient_privilege then null;
end $$;
select set_config('request.jwt.claims', '{"sub":"mallory","email":"m@x.io","role":"authenticated","email_verified":true}', false);
do $$ begin
  assert (select count(*) from public.account_groups) = 0, 'groups are isolated';
  assert (select count(*) from public.account_group_members) = 0, 'members are isolated';
end $$;
reset role;
set role service_role;
select set_config('request.jwt.claims', '{"role":"service_role"}', false);
delete from public.social_accounts;
do $$ begin assert (select count(*) from public.account_group_members) = 0, 'members cascade'; end $$;
do $$ begin assert (select count(*) from public.social_tokens) = 0, 'tokens cascade'; end $$;
reset role;
select 'RLS and engine checks passed' as result;
