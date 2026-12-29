-- ============================================================================
-- LINKFLOW · video attachments for Facebook Reels
-- ============================================================================

alter table public.post_media
  drop constraint if exists post_media_mime_type_check;

alter table public.post_media
  add constraint post_media_mime_type_check
  check (mime_type in ('image/jpeg', 'image/png', 'image/webp', 'video/mp4', 'video/quicktime'));

-- 50 MB is the Supabase Free plan's per-file maximum. The 8 MB image limit is
-- enforced in the app, because a bucket has only one size limit.
update storage.buckets
set file_size_limit = 52428800,
    allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp', 'video/mp4', 'video/quicktime']
where id = 'post-media';
