-- An optional JPEG shown as a video's cover.
alter table public.post_media add column cover_path text;

-- A cover obeys the same access rule as the media it belongs to.
drop policy "post_media_insert_workspace" on public.post_media;
create policy "post_media_insert_workspace" on public.post_media
  for insert to authenticated with check (
    public.can_edit_workspace(workspace_id)
    and (select auth.uid()) = user_id
    and public.can_access_media_path(split_part(storage_path, '/', 1))
    and (cover_path is null or public.can_access_media_path(split_part(cover_path, '/', 1)))
  );

drop policy "post_media_update_workspace" on public.post_media;
create policy "post_media_update_workspace" on public.post_media
  for update to authenticated
  using (public.can_edit_workspace(workspace_id))
  with check (
    public.can_edit_workspace(workspace_id)
    and public.can_access_media_path(split_part(storage_path, '/', 1))
    and (cover_path is null or public.can_access_media_path(split_part(cover_path, '/', 1)))
  );
