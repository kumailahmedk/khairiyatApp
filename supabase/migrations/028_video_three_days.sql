-- Video messages are now kept for only three days (they were a month). The cleanup on each new upload is
-- shortened, and a daily job removes old clips even when no new one is sent.
drop function video_add(uuid, text, text);
create function video_add(p_id uuid, p_data text, p_thumb text default null) returns void
language plpgsql security definer set search_path = public as $$ begin
  perform need(exists(select 1 from sos where id = p_id and user_id = auth.uid() and created_at > now() - interval '1 hour'), 'invalid alert');
  delete from sos_videos where at < now() - interval '3 days';
  insert into sos_videos(sos_id, data, thumb) values (p_id, p_data, p_thumb) on conflict (sos_id) do nothing;
  update sos set video_at = now() where id = p_id; end $$;
revoke all on function video_add(uuid, text, text) from public, anon, authenticated;
grant execute on function video_add(uuid, text, text) to authenticated;

-- Removes clips older than three days, and clears the "has a video" mark on an alert once its clip is gone, so
-- the parent is not offered a video that no longer exists.
create or replace function clear_old_videos() returns void language plpgsql security definer set search_path = public as $$ begin
  delete from sos_videos where at < now() - interval '3 days';
  update sos set video_at = null
    where video_at is not null and not exists (select 1 from sos_videos v where v.sos_id = sos.id);
end $$;
select cron.schedule('khairiyat-videos', '17 3 * * *', 'select public.clear_old_videos()');
