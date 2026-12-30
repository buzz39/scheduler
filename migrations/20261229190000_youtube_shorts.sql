-- A YouTube channel is its own connected account.
alter table public.social_accounts drop constraint social_accounts_provider_check;
alter table public.social_accounts add constraint social_accounts_provider_check
  check (provider in ('linkedin', 'facebook', 'youtube'));

alter table public.oauth_states drop constraint oauth_states_provider_check;
alter table public.oauth_states add constraint oauth_states_provider_check
  check (provider in ('linkedin', 'facebook', 'youtube'));

alter table public.publishing_logs drop constraint publishing_logs_provider_check;
alter table public.publishing_logs add constraint publishing_logs_provider_check
  check (provider in ('linkedin', 'facebook', 'instagram', 'youtube', 'mock'));
