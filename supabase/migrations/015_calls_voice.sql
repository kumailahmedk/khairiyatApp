-- Calls between two phones of one family, a child's recorded voice with an alert, and phone numbers for SIM and WhatsApp.
alter table profiles add column phone text check (phone ~ '^\+[1-9][0-9]{7,14}$');

create function set_phone(p_user uuid, p_phone text) returns void language plpgsql security definer set search_path = public as $$ begin
  perform need(p_user = auth.uid() or (is_parent() and exists(select 1 from profiles where id = p_user and family_id = my_family())), 'parents only');
  update profiles set phone = nullif(p_phone, '') where id = p_user; end $$;

-- ---------- calls ----------
-- The sound goes directly from phone to phone, encrypted. The server only passes on how to connect.
create table calls (
  id uuid primary key,
  family_id uuid not null references families(id) on delete cascade,
  from_id uuid not null references profiles(id) on delete cascade,
  to_id uuid not null references profiles(id) on delete cascade,
  status text not null default 'ringing' check (status in ('ringing','active','declined','missed','ended')),
  offer text not null check (length(offer) < 30000),
  answer text check (length(answer) < 30000),
  at timestamptz not null default now()
);
create index on calls(to_id, at desc);
alter table calls enable row level security;
revoke all on calls from anon, authenticated;
grant select on calls to authenticated;
create policy r on calls for select using (auth.uid() in (from_id, to_id));

create function call_start(p_id uuid, p_to uuid, p_offer text) returns void language plpgsql security definer set search_path = public as $$
declare n text; begin
  perform need(my_family() is not null and p_to <> auth.uid() and exists(select 1 from profiles where id = p_to and family_id = my_family()), 'not in your family');
  delete from calls where at < now() - interval '1 day';
  insert into calls(id, family_id, from_id, to_id, offer) values (p_id, my_family(), auth.uid(), p_to, p_offer) on conflict (id) do nothing;
  if not found then return; end if;
  select name into n from profiles where id = auth.uid();
  perform tell(p_to, array[n || ' is calling', n || ' کی کال', n || ' ki call'], array['Tap to answer.', 'جواب دینے کے لیے دبائیں۔', 'Jawab dene ke liye dabayein.'], 'call', true); end $$;

create function call_answer(p_id uuid, p_answer text) returns boolean language plpgsql security definer set search_path = public as $$ begin
  update calls set status = 'active', answer = p_answer where id = p_id and to_id = auth.uid() and status = 'ringing';
  return found; end $$;

create function call_end(p_id uuid) returns void language plpgsql security definer set search_path = public as $$
declare c calls; n text; begin
  select * into c from calls where id = p_id and auth.uid() in (from_id, to_id) for update;
  if c.id is null or c.status not in ('ringing', 'active') then return; end if;
  update calls set status = case when c.status = 'active' then 'ended' when auth.uid() = c.to_id then 'declined' else 'missed' end where id = p_id;
  if c.status = 'ringing' and auth.uid() = c.from_id then
    select name into n from profiles where id = c.from_id;
    perform tell(c.to_id, array['Missed call from ' || n, n || ' کی مسڈ کال', n || ' ki missed call'], array['Open the app to call back.', 'واپس کال کے لیے ایپ کھولیں۔', 'Wapas call ke liye app kholein.'], 'chat');
  end if; end $$;

-- Calls that are ringing right now for this person, by the server's clock.
create function my_calls() returns setof calls language sql stable security invoker set search_path = public as $$
  select * from calls where to_id = auth.uid() and status = 'ringing' and at > now() - interval '50 seconds' order by at desc $$;

-- ---------- the child's voice with an alert ----------
alter table sos add column voice_at timestamptz;
create table voices (sos_id uuid primary key references sos(id) on delete cascade, data text not null check (length(data) between 1 and 400000), at timestamptz not null default now());
alter table voices enable row level security;
revoke all on voices from anon, authenticated;

create function voice_add(p_id uuid, p_data text) returns void language plpgsql security definer set search_path = public as $$ begin
  perform need(exists(select 1 from sos where id = p_id and user_id = auth.uid() and created_at > now() - interval '1 hour'), 'invalid alert');
  delete from voices where at < now() - interval '30 days';
  insert into voices(sos_id, data) values (p_id, p_data) on conflict (sos_id) do nothing;
  update sos set voice_at = now() where id = p_id; end $$;
create function voice_get(p_id uuid) returns text language sql stable security definer set search_path = public as $$
  select v.data from voices v join sos s on s.id = v.sos_id where s.id = p_id and (s.user_id = auth.uid() or can_watch(s.user_id)) $$;

-- "alarm" makes the parent's phone sound the siren. "I am OK" and "got the alert" stay ordinary.
create or replace function sos_activate(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare s sos; n text; begin
  update sos set status = 'active', next_at = now() where id = p_id and status = 'pending' returning * into s;
  if s.id is null then return; end if;
  select name into n from profiles where id = s.user_id;
  perform log_event(s.user_id, 'sos_' || s.kind, round(s.peak_g::numeric, 1)::text);
  perform tell_parents(s.user_id, case s.kind when 'crash' then array[n || ' may have had an accident!', 'شاید ' || n || ' کا حادثہ ہوا ہے!', 'Shayad ' || n || ' ka accident hua hai!']
    else array[n || ' needs help!', n || ' کو مدد چاہیے!', n || ' ko madad chahiye!'] end,
    array['Call now. Police 15, Rescue 1122.', 'فوراً کال کریں۔ پولیس 15، ریسکیو 1122۔', 'Foran call karein. Police 15, Rescue 1122.'], 'alarm', true); end $$;

-- As in 014, and the number stays with the child too.
create or replace function reconnect(p_code text) returns boolean language plpgsql security definer set search_path = public as $$
declare i invites; old profiles; me uuid := auth.uid(); begin
  perform need(me is not null, 'sign in first');
  select * into i from invites where code = upper(trim(p_code)) and child_id is not null and used_by is null and expires_at > now() for update;
  if i.code is null then return false; end if;
  perform need(my_family() is null, 'already in a family');
  select * into old from profiles where id = i.child_id and family_id = i.family_id for update;
  if old.id is null then return false; end if;
  update invites set used_by = me, child_id = null where code = i.code;

  insert into profiles(id, family_id, name, role, birth_year, lang, created_at) values (me, old.family_id, old.name, 'child', old.birth_year, old.lang, old.created_at)
    on conflict (id) do update set family_id = excluded.family_id, name = excluded.name, role = 'child', birth_year = excluded.birth_year, last_seen = now(), offline_notified = false;
  delete from controls where child_id = me; delete from contacts where child_id = me; delete from watchers where me in (child_id, watcher_id);
  update trips set status = 'expired' where user_id in (me, old.id) and status = 'active';
  update outings set status = 'ended' where user_id = me and status = 'out';

  update profiles set phone = old.phone where id = me;
  update controls set child_id = me where child_id = old.id;
  update contacts set child_id = me where child_id = old.id;
  update watchers set child_id = me where child_id = old.id;
  update watchers set watcher_id = me where watcher_id = old.id;
  update locations set user_id = me where user_id = old.id;
  update trips set user_id = me where user_id = old.id;
  update outings set user_id = me where user_id = old.id;
  update events set user_id = me where user_id = old.id;
  update messages set from_id = me where from_id = old.id;
  update messages set to_id = me where to_id = old.id;
  update sos set user_id = me where user_id = old.id;
  update sms_jobs set user_id = me where user_id = old.id;
  delete from profiles where id = old.id; -- the old phone, if it still runs, no longer belongs to the family

  perform log_event(me, 'online', null);
  perform tell_parents(me, array[old.name || '''s phone is connected again', old.name || ' کا فون دوبارہ جڑ گیا', old.name || ' ka phone dobara jur gaya'],
    array['Settings and contacts were kept.', 'سیٹنگز اور رابطے وہی ہیں۔', 'Settings aur contacts wohi hain.'], 'controls');
  return true; end $$;

revoke all on function set_phone(uuid, text), call_start(uuid, uuid, text), call_answer(uuid, text), call_end(uuid), my_calls(), voice_add(uuid, text), voice_get(uuid) from public, anon, authenticated;
grant execute on function set_phone(uuid, text), call_start(uuid, uuid, text), call_answer(uuid, text), call_end(uuid), my_calls(), voice_add(uuid, text), voice_get(uuid) to authenticated;
do $$ begin
  if exists(select 1 from pg_publication where pubname = 'supabase_realtime') then alter publication supabase_realtime add table calls; end if; end $$;
