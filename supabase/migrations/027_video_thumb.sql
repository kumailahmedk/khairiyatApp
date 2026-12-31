-- A small picture (the first frame) and the clip's size, so the video history can show a thumbnail, the date and
-- time, and how big each clip is — without downloading the whole clip. The thumbnail is made on the child's phone
-- when the clip is recorded and stored here next to it.
alter table sos_videos add column if not exists thumb text; -- small jpeg (base64), may be null for older clips

-- video_add now also stores the thumbnail. The flag has a default, so an older client still sending two values works.
drop function video_add(uuid, text);
create function video_add(p_id uuid, p_data text, p_thumb text default null) returns void
language plpgsql security definer set search_path = public as $$ begin
  perform need(exists(select 1 from sos where id = p_id and user_id = auth.uid() and created_at > now() - interval '1 hour'), 'invalid alert');
  delete from sos_videos where at < now() - interval '30 days';
  insert into sos_videos(sos_id, data, thumb) values (p_id, p_data, p_thumb) on conflict (sos_id) do nothing;
  update sos set video_at = now() where id = p_id; end $$;
revoke all on function video_add(uuid, text, text) from public, anon, authenticated;
grant execute on function video_add(uuid, text, text) to authenticated;

-- The history list now returns the thumbnail and the size (worked out from the base64 length), newest first.
drop function child_videos(uuid);
create function child_videos(p_child uuid) returns table(sos_id uuid, at timestamptz, thumb text, bytes int)
language sql stable security definer set search_path = public as $$
  select v.sos_id, v.at, v.thumb, (length(v.data) * 3 / 4)::int
  from sos_videos v join sos s on s.id = v.sos_id
  where s.user_id = p_child and (p_child = auth.uid() or can_watch(p_child))
  order by v.at desc limit 30 $$;
revoke all on function child_videos(uuid) from public, anon, authenticated;
grant execute on function child_videos(uuid) to authenticated;
