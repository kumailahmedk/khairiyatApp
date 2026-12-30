-- A short video the child sends with an alert, like the voice message in 015 but with a picture too. It is
-- recorded, uploaded and watched a moment later, not live, so it needs no direct connection between the phones
-- and works on any network. The phone keeps the clip small, it is stored here, and it is removed after a month.
alter table sos add column video_at timestamptz;
create table sos_videos (
  sos_id uuid primary key references sos(id) on delete cascade,
  data text not null check (length(data) between 1 and 6000000), -- base64 of a small clip, about 4 MB at most
  at timestamptz not null default now()
);
alter table sos_videos enable row level security;
revoke all on sos_videos from anon, authenticated;

create function video_add(p_id uuid, p_data text) returns void language plpgsql security definer set search_path = public as $$ begin
  perform need(exists(select 1 from sos where id = p_id and user_id = auth.uid() and created_at > now() - interval '1 hour'), 'invalid alert');
  delete from sos_videos where at < now() - interval '30 days';
  insert into sos_videos(sos_id, data) values (p_id, p_data) on conflict (sos_id) do nothing;
  update sos set video_at = now() where id = p_id; end $$;
create function video_get(p_id uuid) returns text language sql stable security definer set search_path = public as $$
  select v.data from sos_videos v join sos s on s.id = v.sos_id where s.id = p_id and (s.user_id = auth.uid() or can_watch(s.user_id)) $$;

revoke all on function video_add(uuid, text), video_get(uuid) from public, anon, authenticated;
grant execute on function video_add(uuid, text), video_get(uuid) to authenticated;
