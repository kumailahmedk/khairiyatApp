-- The parent (or a chosen watcher) can look back at a child's past video messages, not only the one on a live
-- alert. This lists the recent clips, newest first. The clips themselves are read one at a time with video_get.
create function child_videos(p_child uuid) returns table(sos_id uuid, at timestamptz)
language sql stable security definer set search_path = public as $$
  select v.sos_id, v.at from sos_videos v join sos s on s.id = v.sos_id
  where s.user_id = p_child and (p_child = auth.uid() or can_watch(p_child))
  order by v.at desc limit 50 $$;

revoke all on function child_videos(uuid) from public, anon, authenticated;
grant execute on function child_videos(uuid) to authenticated;
