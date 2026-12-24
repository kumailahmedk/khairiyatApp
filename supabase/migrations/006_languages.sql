-- Alerts and SMS in English, Urdu or Roman Urdu: each person gets their own language.
alter table profiles add column if not exists lang text not null default 'en' check (lang in ('en','ur','ro'));

create or replace function set_lang(p_lang text) returns void language sql security definer set search_path = public as
$$ update profiles set lang = p_lang where id = auth.uid() and lang <> p_lang $$;

-- Texts are arrays in this order: English, Urdu, Roman Urdu.
create or replace function in_lang(p_lang text, p_text text[]) returns text language sql immutable set search_path = public as
$$ select p_text[case p_lang when 'ur' then 2 when 'ro' then 3 else 1 end] $$;

create or replace function tell(p_user uuid, p_title text[], p_body text[], p_kind text, p_urgent boolean default false)
returns void language sql security definer set search_path = public as $$
  insert into notifications(user_id, title, body, kind, urgent)
  select id, in_lang(lang, p_title), in_lang(lang, p_body), p_kind, p_urgent from profiles where id = p_user $$;

create or replace function tell_parents(p_child uuid, p_title text[], p_body text[], p_kind text, p_urgent boolean default false)
returns void language sql security definer set search_path = public as $$
  select tell(p.id, p_title, p_body, p_kind, p_urgent) from profiles p join profiles c on c.id = p_child
  where p.family_id = c.family_id and p.role = 'parent' and p.id <> p_child $$;


create or replace function set_controls(p_child uuid, p_location boolean, p_crash int, p_late boolean) returns void
language plpgsql security definer set search_path = public as $$ begin
  perform need(can_control(p_child), 'parents only');
  update controls set location_on = p_location, crash_level = p_crash, late_alerts = p_late,
    updated_by = auth.uid(), updated_at = now() where child_id = p_child;
  -- The child is always told what changed.
  perform tell(p_child, array['Settings changed', 'سیٹنگز بدل گئیں', 'Settings badal gayin'],
    array[name || ' changed your safety settings. See them in the app.', name || ' نے آپ کی حفاظت کی سیٹنگز بدلی ہیں۔ ایپ میں دیکھیں۔', name || ' ne aap ki hifazat ki settings badli hain. App mein dekhein.'], 'controls')
  from profiles where id = auth.uid(); end $$;

create or replace function set_crash_always(p_child uuid, p_on boolean) returns void
language plpgsql security definer set search_path = public as $$ begin
  perform need(can_control(p_child), 'parents only');
  update controls set crash_always = p_on, updated_by = auth.uid(), updated_at = now() where child_id = p_child;
  perform tell(p_child, array['Settings changed', 'سیٹنگز بدل گئیں', 'Settings badal gayin'],
    array[name || ' changed your safety settings. See them in the app.', name || ' نے آپ کی حفاظت کی سیٹنگز بدلی ہیں۔ ایپ میں دیکھیں۔', name || ' ne aap ki hifazat ki settings badli hain. App mein dekhein.'], 'controls')
  from profiles where id = auth.uid(); end $$;

create or replace function ask(p_child uuid) returns boolean
language plpgsql security definer set search_path = public as $$ begin
  perform need(can_control(p_child), 'parents only');
  perform pg_advisory_xact_lock(hashtext(p_child::text));
  if exists(select 1 from messages where to_id = p_child and kind = 'ask' and at > now() - interval '2 minutes') then return false; end if;
  insert into messages(id, family_id, from_id, to_id, kind, body) values (gen_random_uuid(), my_family(), auth.uid(), p_child, 'ask', 'Beta, kahan ho?');
  perform tell(p_child, array[name || ' is asking', name || ' کا سوال', name || ' ka sawal'], array['Where are you?', 'بیٹا، کہاں ہو؟', 'Beta, kahan ho?'], 'ask', true) from profiles where id = auth.uid();
  return true; end $$;

create or replace function heartbeat(p_battery int, p_permissions_ok boolean) returns void
language plpgsql security definer set search_path = public as $$
declare old profiles; begin
  select * into old from profiles where id = auth.uid() for update;
  if old.id is null then return; end if;
  update profiles set battery = coalesce(p_battery, battery), permissions_ok = p_permissions_ok,
    last_seen = now(), offline_notified = false where id = auth.uid();
  if not is_minor(auth.uid()) or old.family_id is null then return; end if;
  if old.permissions_ok and not p_permissions_ok then
    perform log_event(auth.uid(), 'permission_off', null);
    perform tell_parents(auth.uid(), array['Permission turned off on ' || old.name || '''s phone', old.name || ' کے فون پر اجازت بند ہوئی', old.name || ' ke phone par ijazat band hui'],
      array['Location is off, so tracking has stopped.', 'لوکیشن بند ہے، اس لیے ٹریکنگ رک گئی۔', 'Location band hai, is liye tracking ruk gayi.'], 'tamper', true);
  end if;
  if old.offline_notified then perform log_event(auth.uid(), 'online', null); end if;
  if coalesce(old.battery, 100) > 15 and p_battery <= 15 then
    perform log_event(auth.uid(), 'battery', p_battery::text);
    perform tell_parents(auth.uid(), array[old.name || '''s battery is low', old.name || ' کی بیٹری کم ہے', old.name || ' ki battery kam hai'],
      array[p_battery || '% left', p_battery || '% باقی ہے', p_battery || '% baqi hai'], 'battery');
  end if; end $$;

create or replace function start_trip(p_id uuid, p_destination text, p_minutes int) returns void
language plpgsql security definer set search_path = public as $$ begin
  perform need(my_family() is not null, 'no family');
  perform need(p_minutes between 5 and 300, 'bad duration');
  if exists(select 1 from trips where id = p_id) then return; end if;
  update trips set status = 'expired' where user_id = auth.uid() and status = 'active';
  insert into trips(id, user_id, destination, eta) values (p_id, auth.uid(), trim(p_destination), now() + make_interval(mins => p_minutes));
  perform log_event(auth.uid(), 'trip_start', trim(p_destination));
  perform tell_parents(auth.uid(), array[name || ' is on the way', name || ' راستے میں ہے', name || ' raste mein hai'],
    array[trim(p_destination) || ', about ' || p_minutes || ' minutes', trim(p_destination) || '، تقریباً ' || p_minutes || ' منٹ', trim(p_destination) || ', takreeban ' || p_minutes || ' minute'], 'trip') from profiles where id = auth.uid();
end $$;

create or replace function end_trip() returns void
language plpgsql security definer set search_path = public as $$
declare d text; begin
  update trips set status = 'arrived' where user_id = auth.uid() and status = 'active' returning destination into d;
  if d is null then return; end if;
  perform log_event(auth.uid(), 'arrived', d);
  perform tell_parents(auth.uid(), array[name || ' has arrived', name || ' پہنچ گیا', name || ' pohanch gaya'], array[d, d, d], 'trip') from profiles where id = auth.uid(); end $$;

create or replace function place_event(p_place uuid, p_enter boolean) returns void
language plpgsql security definer set search_path = public as $$
declare n text; begin
  select name into n from places where id = p_place and family_id = my_family();
  if n is null or not is_minor(auth.uid()) or not (select location_on from controls where child_id = auth.uid()) then return; end if;
  -- Phones report the same crossing more than once.
  if exists(select 1 from events where user_id = auth.uid() and detail = n and at > now() - interval '5 minutes'
    and kind = case when p_enter then 'place_in' else 'place_out' end) then return; end if;
  perform log_event(auth.uid(), case when p_enter then 'place_in' else 'place_out' end, n);
  perform tell_parents(auth.uid(), case when p_enter then array[name || ' has arrived', name || ' پہنچ گیا', name || ' pohanch gaya']
    else array[name || ' has left', name || ' نکل گیا', name || ' nikal gaya'] end, array[n, n, n], 'place') from profiles where id = auth.uid();
end $$;

create or replace function sos_activate(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare s sos; n text; begin
  update sos set status = 'active', next_at = now() where id = p_id and status = 'pending' returning * into s;
  if s.id is null then return; end if;
  select name into n from profiles where id = s.user_id;
  perform log_event(s.user_id, 'sos_' || s.kind, round(s.peak_g::numeric, 1)::text);
  perform tell_parents(s.user_id, case s.kind when 'crash' then array[n || ' may have had an accident!', 'شاید ' || n || ' کا حادثہ ہوا ہے!', 'Shayad ' || n || ' ka accident hua hai!']
    else array[n || ' needs help!', n || ' کو مدد چاہیے!', n || ' ko madad chahiye!'] end,
    array['Call now. Police 15, Rescue 1122.', 'فوراً کال کریں۔ پولیس 15، ریسکیو 1122۔', 'Foran call karein. Police 15, Rescue 1122.'], 'sos', true); end $$;

create or replace function sos_cancel(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare was text; begin
  select status into was from sos where id = p_id and user_id = auth.uid() for update;
  if was is null or was = 'closed' then return; end if;
  update sos set status = 'closed' where id = p_id;
  if was <> 'pending' then
    perform log_event(auth.uid(), 'safe', null);
    perform tell_parents(auth.uid(), array[name || ' said: I am OK', name || ' نے کہا: میں ٹھیک ہوں', name || ' ne kaha: main theek hoon'],
      array['Please still call to make sure.', 'پھر بھی کال کر کے تصدیق کر لیں۔', 'Phir bhi call kar ke tasdeeq kar lein.'], 'sos', true) from profiles where id = auth.uid();
  end if; end $$;

create or replace function sos_ack(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare c uuid; begin
  perform need(is_parent(), 'parents only');
  update sos set status = 'acked', acked_by = auth.uid() where id = p_id and status = 'active'
    and user_id in (select id from profiles where family_id = my_family()) returning user_id into c;
  if c is null then return; end if;
  perform tell(p.id, array[me.name || ' got the alert', me.name || ' کو الرٹ مل گیا', me.name || ' ko alert mil gaya'], array['Help is coming.', 'مدد آ رہی ہے۔', 'Madad aa rahi hai.'], 'sos', true)
  from profiles p join profiles me on me.id = auth.uid() where p.family_id = me.family_id and p.id <> me.id; end $$;

create or replace function run_checks() returns void
language plpgsql security definer set search_path = public as $$
declare r record; c contacts; j_id uuid; begin
  -- The phone may have broken during the 15 second countdown, so the server finishes it.
  for r in select id from sos where status = 'pending' and fire_at <= now() loop perform sos_activate(r.id); end loop;

  -- The child's phone did not send within 40 seconds (broken, off, no balance): hand over to Twilio.
  for r in select j.* from sms_jobs j join sos s on s.id = j.sos_id
    where j.status in ('queued','claimed') and j.created_at < now() - interval '40 seconds' and s.status = 'active' for update of j loop
    perform sms_by_server(r.id);
  end loop;

  -- No parent has answered: alert the next emergency contact, one a minute.
  for r in select s.*, p.name, p.sms_ok from sos s join profiles p on p.id = s.user_id where s.status = 'active' and s.next_at <= now() for update of s loop
    select * into c from contacts k where k.child_id = r.user_id
      and not exists(select 1 from sms_jobs j where j.sos_id = r.id and j.phone = k.phone) order by k.sort limit 1;
    if c.id is null then update sos set next_at = null where id = r.id;
    else
      insert into sms_jobs(sos_id, user_id, phone, body) values (r.id, r.user_id, c.phone,
-- The contacts are the parents' people, so the SMS uses the first parent's language.
        in_lang((select x.lang from profiles x join profiles k on k.id = r.user_id where x.family_id = k.family_id and x.role = 'parent' order by x.created_at limit 1),
          case r.kind when 'crash' then array[r.name || ' may have had an accident!', 'شاید ' || r.name || ' کا حادثہ ہوا ہے!', 'Shayad ' || r.name || ' ka accident hua hai!']
          else array[r.name || ' needs help!', r.name || ' کو مدد چاہیے!', r.name || ' ko madad chahiye!'] end)
        || coalesce(' https://maps.google.com/?q=' || r.lat || ',' || r.lng, '') || ' 15, 1122') returning id into j_id;
      if r.sms_ok then
        insert into notifications(user_id, title, body, kind, urgent) values (r.user_id, 'Khairiyat', 'SMS', 'sms', true);
      else perform sms_by_server(j_id); end if;
      update sos set level = level + 1, next_at = now() + interval '55 seconds' where id = r.id;
    end if;
  end loop;

  for r in select t.id, t.user_id, t.destination, p.name from trips t join profiles p on p.id = t.user_id
    left join controls k on k.child_id = t.user_id
    where t.status = 'active' and not t.late_notified and t.eta + interval '5 minutes' < now() and coalesce(k.late_alerts, false) loop
    update trips set late_notified = true where id = r.id;
    perform log_event(r.user_id, 'late', r.destination);
    perform tell_parents(r.user_id, array[r.name || ' is late', r.name || ' کو دیر ہو رہی ہے', r.name || ' ko der ho rahi hai'],
      array['Has not reached ' || r.destination || ' yet.', r.destination || ' ابھی تک نہیں پہنچا۔', r.destination || ' abhi tak nahi pohancha.'], 'trip', true);
  end loop;
  update trips set status = 'expired' where status = 'active' and eta < now() - interval '6 hours';

  -- App removed, stopped or phone off: the phone goes quiet and parents are told.
  for r in select p.id, p.name from profiles p join controls k on k.child_id = p.id
    where p.family_id is not null and not p.offline_notified and p.last_seen < now() - interval '90 minutes'
    and is_minor(p.id) and (k.location_on or k.crash_level > 0) loop
    update profiles set offline_notified = true where id = r.id;
    perform log_event(r.id, 'offline', null);
    perform tell_parents(r.id, array['No contact with ' || r.name || '''s phone', r.name || ' کے فون سے رابطہ نہیں', r.name || ' ke phone se rabta nahi'],
      array['The phone may be off, without internet, or the app was removed.', 'فون بند، انٹرنیٹ بند، یا ایپ ہٹائی گئی ہو سکتی ہے۔', 'Phone band, internet band, ya app hatayi gayi ho sakti hai.'], 'tamper', true);
  end loop;

  delete from locations where at < now() - interval '7 days';
  delete from notifications where created_at < now() - interval '2 days'; end $$;

revoke all on function set_lang(text), in_lang(text, text[]), tell(uuid, text[], text[], text, boolean), tell_parents(uuid, text[], text[], text, boolean) from public, anon, authenticated;
grant execute on function set_lang(text) to authenticated;
