-- Instagram professional accounts are publishing targets under a Facebook
-- connection: a social_pages row whose social_account_id is the Facebook member.
alter table public.social_pages drop constraint social_pages_provider_check;
alter table public.social_pages add constraint social_pages_provider_check
  check (provider in ('linkedin', 'facebook', 'instagram'));

alter table public.publishing_logs drop constraint publishing_logs_provider_check;
alter table public.publishing_logs add constraint publishing_logs_provider_check
  check (provider in ('linkedin', 'facebook', 'instagram', 'mock'));
