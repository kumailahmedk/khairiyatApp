-- A secret word. When the child writes it in any chat, the parents and the chosen sibling get an alert, and the
-- child's own phone shows nothing at all: whoever is standing next to the child must not notice.
create table secret_words (child_id uuid primary key references profiles(id) on delete cascade, word text not null check (length(word) between 3 and 40));
alter table secret_words enable row level security;
revoke all on secret_words from anon, authenticated;

create function plain_words(t text) returns text language sql immutable set search_path = public as
$$ select trim(regexp_replace(lower(coalesce(t, '')), '[[:punct:][:space:]۔،؟؛]+', ' ', 'g')) $$;

create function set_secret_word(p_child uuid, p_word text) returns void language plpgsql security definer set search_path = public as $$
declare w text := plain_words(p_word); begin
  perform need(can_control(p_child), 'parents only');
  if w = '' then delete from secret_words where child_id = p_child; return; end if;
  insert into secret_words(child_id, word) values (p_child, w) on conflict (child_id) do update set word = excluded.word; end $$;
create function get_secret_word(p_child uuid) returns text language plpgsql stable security definer set search_path = public as $$ begin
  perform need(can_control(p_child), 'parents only');
  return (select word from secret_words where child_id = p_child); end $$;

alter table sos add column silent boolean not null default false;
-- Hidden from the child's phone by the server, so an older app cannot show it either.
alter policy r on sos using ((user_id = auth.uid() and not silent) or can_watch(user_id));
alter policy r on events using ((user_id = auth.uid() and kind <> 'sos_silent') or (family_id = my_family() and is_parent()) or can_watch(user_id));

create function sos_quiet(p_child uuid) returns void language plpgsql security definer set search_path = public as $$
declare n text; l locations; begin
  if exists(select 1 from sos where user_id = p_child and silent and status <> 'closed' and created_at > now() - interval '5 minutes') then return; end if;
  select * into l from locations where user_id = p_child and at > now() - interval '30 minutes' order by at desc limit 1;
  insert into sos(id, user_id, kind, silent, status, lat, lng, fire_at, next_at) values (gen_random_uuid(), p_child, 'manual', true, 'active', l.lat, l.lng, now(), now() + interval '1 minute');
  select name into n from profiles where id = p_child;
  perform log_event(p_child, 'sos_silent', null);
  perform tell_parents(p_child, array[n || ' wrote the secret word!', n || ' نے خفیہ لفظ لکھا ہے!', n || ' ne khufia lafz likha hai!'],
    array['Do not call: the phone would ring. Open the app.', 'کال نہ کریں، فون بجے گا۔ ایپ کھولیں۔', 'Call na karein, phone bajega. App kholein.'], 'alarm', true);
  -- A push without any text: the phone starts to send its location often.
  insert into notifications(user_id, title, body, kind, urgent) values (p_child, '-', '-', 'locate', true); end $$;

create function my_silent() returns boolean language sql stable security definer set search_path = public as $$
  select exists(select 1 from sos where user_id = auth.uid() and silent and status <> 'closed' and created_at > now() - interval '3 hours') $$;

create or replace function send_message(p_id uuid, p_to uuid, p_body text) returns void
language plpgsql security definer set search_path = public as $$
declare v_to uuid := p_to; begin
  perform need(my_family() is not null, 'no family');
  perform need(p_to is null or exists(select 1 from profiles where id = p_to and family_id = my_family()), 'not in your family');
  -- A phone with the older app still says "family" when there are only two people.
  if p_to is null and 2 = (select count(*) from profiles where family_id = my_family()) then
    select id into v_to from profiles where family_id = my_family() and id <> auth.uid();
  end if;
  insert into messages(id, family_id, from_id, to_id, body) values (p_id, my_family(), auth.uid(), v_to, trim(p_body)) on conflict (id) do nothing;
  if not found then return; end if;
  insert into notifications(user_id, title, body, kind)
  select p.id, me.name, left(trim(p_body), 120), 'chat' from profiles p join profiles me on me.id = auth.uid()
  where p.family_id = me.family_id and p.id <> me.id and (v_to is null or p.id = v_to);
  if exists(select 1 from secret_words w where w.child_id = auth.uid() and position(' ' || w.word || ' ' in ' ' || plain_words(p_body) || ' ') > 0) then
    perform sos_quiet(auth.uid());
  end if; end $$;

-- Only the people who were alerted hear that someone is on it. The child's phone stays quiet.
create or replace function sos_ack(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare s sos; begin
  perform need(is_parent() or not is_minor(auth.uid()), 'parents only');
  update sos set status = 'acked', acked_by = auth.uid() where id = p_id and status = 'active' and can_watch(user_id) returning * into s;
  if s.id is null then return; end if;
  perform tell(p.id, array[me.name || ' got the alert', me.name || ' کو الرٹ مل گیا', me.name || ' ko alert mil gaya'], array['Help is coming.', 'مدد آ رہی ہے۔', 'Madad aa rahi hai.'], 'sos', true)
  from profiles p join profiles me on me.id = auth.uid() where p.family_id = me.family_id and p.id <> me.id
    and (not s.silent or p.role = 'parent' or (p.id <> s.user_id and exists(select 1 from watchers w where w.child_id = s.user_id and w.watcher_id = p.id))); end $$;

-- The child cannot end a silent alert (its phone does not show one), so a grown-up does.
create function sos_close(p_id uuid) returns void language plpgsql security definer set search_path = public as $$
declare c uuid; begin
  perform need(is_parent() or not is_minor(auth.uid()), 'parents only');
  update sos set status = 'closed' where id = p_id and silent and status <> 'closed' and can_watch(user_id) returning user_id into c;
  if c is not null then insert into notifications(user_id, title, body, kind, urgent) values (c, '-', '-', 'locate', true); end if; end $$;

-- An SMS from the child's own SIM would be visible in its messages. The server sends these instead.
create or replace function claim_sms() returns table(id uuid, phone text, body text) language sql security definer set search_path = public as $$
  update sms_jobs j set status = 'claimed' from sos s
  where s.id = j.sos_id and s.status = 'active' and not s.silent and j.user_id = auth.uid() and j.status = 'queued'
  returning j.id, j.phone, j.body $$;

revoke all on function plain_words(text), sos_quiet(uuid), set_secret_word(uuid, text), get_secret_word(uuid), my_silent(), sos_close(uuid) from public, anon, authenticated;
grant execute on function set_secret_word(uuid, text), get_secret_word(uuid), my_silent(), sos_close(uuid) to authenticated;

-- As in 015, and the secret word stays with the child too.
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
  update secret_words set child_id = me where child_id = old.id;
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
