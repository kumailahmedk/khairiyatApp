-- Khairiyat: tables, access rules and safety logic.
-- Rule of the whole file: a phone can never change what it is not allowed to change,
-- because clients only have SELECT (filtered by RLS) plus the functions granted at the end.

create table families (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(name) between 1 and 60),
  created_at timestamptz not null default now()
);

create table profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  family_id uuid references families(id) on delete set null,
  name text not null check (length(name) between 1 and 40),
  role text not null check (role in ('parent','child')),
  birth_year int check (birth_year between 1920 and 2100),
  battery int check (battery between 0 and 100),
  permissions_ok boolean not null default true,
  last_seen timestamptz not null default now(),
  offline_notified boolean not null default false,
  created_at timestamptz not null default now(),
  check (role = 'parent' or birth_year is not null)
);
create index on profiles(family_id);

-- Kept apart from profiles so that family members cannot read each other's push tokens.
create table push_tokens (
  user_id uuid primary key references profiles(id) on delete cascade,
  token text not null
);

create table invites (
  code text primary key,
  family_id uuid not null references families(id) on delete cascade,
  role text not null check (role in ('parent','child')),
  expires_at timestamptz not null default now() + interval '30 minutes',
  used_by uuid
);

create table controls (
  child_id uuid primary key references profiles(id) on delete cascade,
  location_on boolean not null default true,
  crash_level int not null default 2 check (crash_level between 0 and 3),
  late_alerts boolean not null default true,
  updated_by uuid references profiles(id) on delete set null,
  updated_at timestamptz not null default now()
);

create table contacts (
  id uuid primary key default gen_random_uuid(),
  child_id uuid not null references profiles(id) on delete cascade,
  name text not null check (length(name) between 1 and 40),
  phone text not null check (phone ~ '^\+[1-9][0-9]{7,14}$'),
  sort int not null
);
create index on contacts(child_id, sort);

create table places (
  id uuid primary key default gen_random_uuid(),
  family_id uuid not null references families(id) on delete cascade,
  name text not null check (length(name) between 1 and 40),
  lat double precision not null check (lat between -90 and 90),
  lng double precision not null check (lng between -180 and 180),
  radius int not null default 150 check (radius between 100 and 2000)
);

create table locations (
  id uuid primary key,
  user_id uuid not null references profiles(id) on delete cascade,
  lat double precision not null check (lat between -90 and 90),
  lng double precision not null check (lng between -180 and 180),
  accuracy real,
  reason text not null check (reason in ('trip','ask','sos')),
  at timestamptz not null
);
create index on locations(user_id, at desc);

create table trips (
  id uuid primary key,
  user_id uuid not null references profiles(id) on delete cascade,
  destination text not null check (length(destination) between 1 and 40),
  started_at timestamptz not null default now(),
  eta timestamptz not null,
  status text not null default 'active' check (status in ('active','arrived','expired')),
  late_notified boolean not null default false
);
create unique index one_active_trip on trips(user_id) where status = 'active';

create table events (
  id bigint generated always as identity primary key,
  family_id uuid not null references families(id) on delete cascade,
  user_id uuid not null references profiles(id) on delete cascade,
  kind text not null,
  detail text,
  at timestamptz not null default now()
);
create index on events(family_id, at desc);

create table messages (
  id uuid primary key,
  family_id uuid not null references families(id) on delete cascade,
  from_id uuid not null references profiles(id) on delete cascade,
  to_id uuid references profiles(id) on delete cascade, -- null = whole family
  kind text not null default 'text' check (kind in ('text','ask')),
  body text not null check (length(body) between 1 and 1000),
  at timestamptz not null default now()
);
create index on messages(family_id, at desc);

create table sos (
  id uuid primary key,
  user_id uuid not null references profiles(id) on delete cascade,
  kind text not null check (kind in ('manual','crash')),
  status text not null default 'pending' check (status in ('pending','active','acked','closed')),
  peak_g real,
  lat double precision, lng double precision,
  fire_at timestamptz not null,
  level int not null default 0,
  next_at timestamptz,
  acked_by uuid references profiles(id) on delete set null,
  created_at timestamptz not null default now()
);
create index on sos(user_id, created_at desc);

-- Outgoing push and SMS. Written here, sent by the "push" edge function.
create table notifications (
  id bigint generated always as identity primary key,
  user_id uuid references profiles(id) on delete cascade,
  phone text,
  title text not null,
  body text not null,
  kind text not null,
  urgent boolean not null default false,
  created_at timestamptz not null default now(),
  sent_at timestamptz,
  attempts int not null default 0
);
create index on notifications(created_at) where sent_at is null;

-- ---------- who am I ----------
create function my_family() returns uuid language sql stable security definer set search_path = public as
$$ select family_id from profiles where id = auth.uid() $$;

create function is_minor(p uuid) returns boolean language sql stable security definer set search_path = public as
$$ select coalesce((select role = 'child' and extract(year from now()) - birth_year < 18 from profiles where id = p), false) $$;

create function is_parent() returns boolean language sql stable security definer set search_path = public as
$$ select coalesce((select role = 'parent' and family_id is not null from profiles where id = auth.uid()), false) $$;

-- The parent lock. Only a parent, only in the same family, only for someone under 18.
create function can_control(p uuid) returns boolean language sql stable security definer set search_path = public as
$$ select is_parent() and is_minor(p) and exists(select 1 from profiles where id = p and family_id = my_family()) $$;

create function need(ok boolean, msg text) returns void language plpgsql immutable as
$$ begin if ok is not true then raise exception '%', msg using errcode = '42501'; end if; end $$;

create function notify_parents(p_child uuid, p_title text, p_body text, p_kind text, p_urgent boolean default false)
returns void language sql security definer set search_path = public as $$
  insert into notifications(user_id, title, body, kind, urgent)
  select p.id, p_title, p_body, p_kind, p_urgent from profiles p join profiles c on c.id = p_child
  where p.family_id = c.family_id and p.role = 'parent' and p.id <> p_child $$;

create function log_event(p_user uuid, p_kind text, p_detail text) returns void
language sql security definer set search_path = public as $$
  insert into events(family_id, user_id, kind, detail)
  select family_id, id, p_kind, p_detail from profiles where id = p_user and family_id is not null $$;

-- ---------- family ----------
create function create_family(p_family text, p_name text) returns uuid
language plpgsql security definer set search_path = public as $$
declare f uuid; begin
  perform need(auth.uid() is not null and not coalesce((auth.jwt()->>'is_anonymous')::boolean, false), 'parent account needed');
  perform need(my_family() is null, 'already in a family');
  insert into families(name) values (trim(p_family)) returning id into f;
  insert into profiles(id, family_id, name, role) values (auth.uid(), f, trim(p_name), 'parent')
    on conflict (id) do update set family_id = f, name = excluded.name, role = 'parent';
  return f; end $$;

create function create_invite(p_role text) returns text
language plpgsql security definer set search_path = public as $$
declare c text := ''; b bytea := uuid_send(gen_random_uuid()) || uuid_send(gen_random_uuid());
  a constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; begin
  perform need(is_parent(), 'parents only');
  -- These bytes of a v4 uuid are fully random: 8 letters give 40 bits.
  for i in 0..3 loop
    c := c || substr(a, get_byte(b, i) % 32 + 1, 1) || substr(a, get_byte(b, i + 16) % 32 + 1, 1);
  end loop;
  delete from invites where expires_at < now();
  insert into invites(code, family_id, role) values (c, my_family(), p_role);
  return c; end $$;

create function join_family(p_code text, p_name text, p_birth_year int default null) returns text
language plpgsql security definer set search_path = public as $$
declare i invites; begin
  perform need(auth.uid() is not null, 'sign in first');
  perform need(my_family() is null, 'already in a family');
  update invites set used_by = auth.uid()
    where code = upper(trim(p_code)) and used_by is null and expires_at > now() returning * into i;
  perform need(i.code is not null, 'code invalid or expired');
  if i.role = 'parent' then
    perform need(not coalesce((auth.jwt()->>'is_anonymous')::boolean, false), 'parent account needed');
  else
    -- Monitoring is for children only. An adult cannot be added as a child.
    perform need(p_birth_year is not null and extract(year from now()) - p_birth_year between 3 and 17, 'under 18 only');
  end if;
  insert into profiles(id, family_id, name, role, birth_year) values (auth.uid(), i.family_id, trim(p_name), i.role, p_birth_year)
    on conflict (id) do update set family_id = i.family_id, name = excluded.name, role = i.role, birth_year = excluded.birth_year;
  if i.role = 'child' then insert into controls(child_id) values (auth.uid()) on conflict (child_id) do nothing; end if;
  perform log_event(auth.uid(), 'joined', null);
  return i.role; end $$;

create function remove_child(p_child uuid) returns void
language plpgsql security definer set search_path = public as $$ begin
  perform need(is_parent() and exists(select 1 from profiles where id = p_child and role = 'child' and family_id = my_family()), 'parents only');
  delete from locations where user_id = p_child;
  update trips set status = 'expired' where user_id = p_child and status = 'active';
  update sos set status = 'closed' where user_id = p_child and status <> 'closed';
  update profiles set family_id = null where id = p_child; end $$;

-- ---------- parent-only settings ----------
create function set_controls(p_child uuid, p_location boolean, p_crash int, p_late boolean) returns void
language plpgsql security definer set search_path = public as $$ begin
  perform need(can_control(p_child), 'parents only');
  update controls set location_on = p_location, crash_level = p_crash, late_alerts = p_late,
    updated_by = auth.uid(), updated_at = now() where child_id = p_child;
  -- The child is always told what changed.
  insert into notifications(user_id, title, body, kind)
  select p_child, 'Settings badal gayin', name || ' ne aap ki safety settings badli hain. App mein dekhein.', 'controls'
  from profiles where id = auth.uid(); end $$;

create function set_contacts(p_child uuid, p_list jsonb) returns void
language plpgsql security definer set search_path = public as $$ begin
  perform need(can_control(p_child), 'parents only');
  perform need(jsonb_typeof(p_list) = 'array' and jsonb_array_length(p_list) <= 5, 'at most 5 contacts');
  delete from contacts where child_id = p_child;
  insert into contacts(child_id, name, phone, sort)
  select p_child, x->>'name', x->>'phone', n from jsonb_array_elements(p_list) with ordinality as t(x, n);
end $$;

create function save_place(p_name text, p_lat double precision, p_lng double precision, p_radius int) returns void
language plpgsql security definer set search_path = public as $$ begin
  perform need(is_parent(), 'parents only');
  perform need((select count(*) from places where family_id = my_family()) < 10, 'at most 10 places');
  insert into places(family_id, name, lat, lng, radius) values (my_family(), p_name, p_lat, p_lng, p_radius); end $$;

create function delete_place(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$ begin
  perform need(is_parent(), 'parents only');
  delete from places where id = p_id and family_id = my_family(); end $$;

-- ---------- chat ----------
create function send_message(p_id uuid, p_to uuid, p_body text) returns void
language plpgsql security definer set search_path = public as $$ begin
  perform need(my_family() is not null, 'no family');
  perform need(p_to is null or exists(select 1 from profiles where id = p_to and family_id = my_family()), 'not in your family');
  insert into messages(id, family_id, from_id, to_id, body) values (p_id, my_family(), auth.uid(), p_to, trim(p_body))
    on conflict (id) do nothing;
  if not found then return; end if;
  insert into notifications(user_id, title, body, kind)
  select p.id, me.name, left(trim(p_body), 120), 'chat' from profiles p join profiles me on me.id = auth.uid()
  where p.family_id = me.family_id and p.id <> me.id and (p_to is null or p.id = p_to); end $$;

-- "Beta, kahan ho?" At most once every 2 minutes, which also protects the child's battery.
create function ask(p_child uuid) returns boolean
language plpgsql security definer set search_path = public as $$ begin
  perform need(can_control(p_child), 'parents only');
  perform pg_advisory_xact_lock(hashtext(p_child::text));
  if exists(select 1 from messages where to_id = p_child and kind = 'ask' and at > now() - interval '2 minutes') then return false; end if;
  insert into messages(id, family_id, from_id, to_id, kind, body) values (gen_random_uuid(), my_family(), auth.uid(), p_child, 'ask', 'Beta, kahan ho?');
  insert into notifications(user_id, title, body, kind, urgent)
  select p_child, name || ' ka sawal', 'Beta, kahan ho?', 'ask', true from profiles where id = auth.uid();
  return true; end $$;

-- ---------- child phone reports ----------
create function heartbeat(p_battery int, p_permissions_ok boolean) returns void
language plpgsql security definer set search_path = public as $$
declare old profiles; begin
  select * into old from profiles where id = auth.uid() for update;
  if old.id is null then return; end if;
  update profiles set battery = coalesce(p_battery, battery), permissions_ok = p_permissions_ok,
    last_seen = now(), offline_notified = false where id = auth.uid();
  if not is_minor(auth.uid()) or old.family_id is null then return; end if;
  if old.permissions_ok and not p_permissions_ok then
    perform log_event(auth.uid(), 'permission_off', null);
    perform notify_parents(auth.uid(), old.name || ' ke phone par ijazat band hui', 'Location ki ijazat band hai, is liye tracking ruk gayi.', 'tamper', true);
  end if;
  if old.offline_notified then perform log_event(auth.uid(), 'online', null); end if;
  if coalesce(old.battery, 100) > 15 and p_battery <= 15 then
    perform log_event(auth.uid(), 'battery', p_battery::text);
    perform notify_parents(auth.uid(), old.name || ' ki battery kam hai', p_battery || '% baqi hai.', 'battery');
  end if; end $$;

create function set_push_token(p_token text) returns void
language plpgsql security definer set search_path = public as $$ begin
  delete from push_tokens where token = p_token and user_id <> auth.uid();
  insert into push_tokens values (auth.uid(), p_token) on conflict (user_id) do update set token = p_token; end $$;

create function add_locations(p_list jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare ok boolean; sos_on boolean; begin
  perform need(is_minor(auth.uid()) and my_family() is not null, 'children only');
  select location_on into ok from controls where child_id = auth.uid();
  select exists(select 1 from sos where user_id = auth.uid() and status in ('active','acked')) into sos_on;
  if not ok and not sos_on then return; end if;
  insert into locations(id, user_id, lat, lng, accuracy, reason, at)
  select (x->>'id')::uuid, auth.uid(), (x->>'lat')::float8, (x->>'lng')::float8, (x->>'accuracy')::real, x->>'reason',
    least((x->>'at')::timestamptz, now())
  from jsonb_array_elements(p_list) x on conflict (id) do nothing;
  update profiles set last_seen = now(), offline_notified = false where id = auth.uid(); end $$;

create function start_trip(p_id uuid, p_destination text, p_minutes int) returns void
language plpgsql security definer set search_path = public as $$ begin
  perform need(my_family() is not null, 'no family');
  perform need(p_minutes between 5 and 300, 'bad duration');
  if exists(select 1 from trips where id = p_id) then return; end if;
  update trips set status = 'expired' where user_id = auth.uid() and status = 'active';
  insert into trips(id, user_id, destination, eta) values (p_id, auth.uid(), trim(p_destination), now() + make_interval(mins => p_minutes));
  perform log_event(auth.uid(), 'trip_start', trim(p_destination));
  perform notify_parents(auth.uid(), name || ' safar par nikla', trim(p_destination) || ', takreeban ' || p_minutes || ' minute.', 'trip') from profiles where id = auth.uid();
end $$;

create function extend_trip(p_minutes int) returns void
language sql security definer set search_path = public as $$
  update trips set eta = greatest(eta, now()) + make_interval(mins => least(greatest(p_minutes, 5), 60)), late_notified = false
  where user_id = auth.uid() and status = 'active' $$;

create function end_trip() returns void
language plpgsql security definer set search_path = public as $$
declare d text; begin
  update trips set status = 'arrived' where user_id = auth.uid() and status = 'active' returning destination into d;
  if d is null then return; end if;
  perform log_event(auth.uid(), 'arrived', d);
  perform notify_parents(auth.uid(), name || ' pohanch gaya', d, 'trip') from profiles where id = auth.uid(); end $$;

create function place_event(p_place uuid, p_enter boolean) returns void
language plpgsql security definer set search_path = public as $$
declare n text; begin
  select name into n from places where id = p_place and family_id = my_family();
  if n is null or not is_minor(auth.uid()) or not (select location_on from controls where child_id = auth.uid()) then return; end if;
  -- Phones report the same crossing more than once.
  if exists(select 1 from events where user_id = auth.uid() and detail = n and at > now() - interval '5 minutes'
    and kind = case when p_enter then 'place_in' else 'place_out' end) then return; end if;
  perform log_event(auth.uid(), case when p_enter then 'place_in' else 'place_out' end, n);
  perform notify_parents(auth.uid(), name || case when p_enter then ' pohanch gaya' else ' nikal gaya' end, n, 'place') from profiles where id = auth.uid();
end $$;

-- ---------- SOS ----------
create function sos_activate(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare s sos; n text; begin
  update sos set status = 'active', next_at = now() where id = p_id and status = 'pending' returning * into s;
  if s.id is null then return; end if;
  select name into n from profiles where id = s.user_id;
  perform log_event(s.user_id, 'sos_' || s.kind, round(s.peak_g::numeric, 1)::text);
  perform notify_parents(s.user_id,
    case s.kind when 'crash' then 'Shayad ' || n || ' ka accident hua hai!' else n || ' ko madad chahiye!' end,
    'Foran call karein. Police 15, Rescue 1122.', 'sos', true); end $$;

-- p_id comes from the phone, so a retry after a lost connection cannot create two alerts.
create function sos_start(p_id uuid, p_kind text, p_delay int, p_lat double precision default null, p_lng double precision default null, p_peak real default null) returns void
language plpgsql security definer set search_path = public as $$ begin
  perform need(my_family() is not null, 'no family');
  if p_kind = 'crash' and coalesce((select crash_level from controls where child_id = auth.uid()), 0) = 0 then return; end if;
  insert into sos(id, user_id, kind, lat, lng, peak_g, fire_at)
    values (p_id, auth.uid(), p_kind, p_lat, p_lng, p_peak, now() + make_interval(secs => least(greatest(p_delay, 0), 60)))
    on conflict (id) do nothing;
  if p_delay <= 0 then perform sos_fire(p_id); end if; end $$;

create function sos_fire(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$ begin
  if exists(select 1 from sos where id = p_id and user_id = auth.uid()) then perform sos_activate(p_id); end if; end $$;

-- "Main theek hoon". Before the alert it is silent; after it, parents are told.
create function sos_cancel(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare was text; begin
  select status into was from sos where id = p_id and user_id = auth.uid() for update;
  if was is null or was = 'closed' then return; end if;
  update sos set status = 'closed' where id = p_id;
  if was <> 'pending' then
    perform log_event(auth.uid(), 'safe', null);
    perform notify_parents(auth.uid(), name || ' ne kaha: main theek hoon', 'Phir bhi call kar ke tasdeeq kar lein.', 'sos', true) from profiles where id = auth.uid();
  end if; end $$;

create function sos_ack(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare c uuid; begin
  perform need(is_parent(), 'parents only');
  update sos set status = 'acked', acked_by = auth.uid() where id = p_id and status = 'active'
    and user_id in (select id from profiles where family_id = my_family()) returning user_id into c;
  if c is null then return; end if;
  insert into notifications(user_id, title, body, kind, urgent)
  select p.id, me.name || ' ko alert mil gaya', 'Madad aa rahi hai.', 'sos', true
  from profiles p join profiles me on me.id = auth.uid() where p.family_id = me.family_id and p.id <> me.id; end $$;

-- ---------- runs every minute ----------
create function run_checks() returns void
language plpgsql security definer set search_path = public as $$
declare r record; c contacts; begin
  -- The phone may have broken during the 15 second countdown, so the server finishes it.
  for r in select id from sos where status = 'pending' and fire_at <= now() loop perform sos_activate(r.id); end loop;

  -- No parent has answered: SMS the next emergency contact, one a minute.
  for r in select s.*, p.name from sos s join profiles p on p.id = s.user_id where s.status = 'active' and s.next_at <= now() for update of s loop
    select * into c from contacts where child_id = r.user_id order by sort offset r.level limit 1;
    if c.id is null then update sos set next_at = null where id = r.id;
    else
      insert into notifications(phone, title, body, kind, urgent) values (c.phone, 'Khairiyat',
        case r.kind when 'crash' then 'Shayad ' || r.name || ' ka accident hua hai.' else r.name || ' ko madad chahiye.' end
        || coalesce(' https://maps.google.com/?q=' || r.lat || ',' || r.lng, '') || ' Police 15, Rescue 1122', 'sos', true);
      update sos set level = level + 1, next_at = now() + interval '55 seconds' where id = r.id;
    end if;
  end loop;

  for r in select t.id, t.user_id, t.destination, p.name from trips t join profiles p on p.id = t.user_id
    left join controls k on k.child_id = t.user_id
    where t.status = 'active' and not t.late_notified and t.eta + interval '5 minutes' < now() and coalesce(k.late_alerts, false) loop
    update trips set late_notified = true where id = r.id;
    perform log_event(r.user_id, 'late', r.destination);
    perform notify_parents(r.user_id, r.name || ' ko der ho rahi hai', r.destination || ' abhi tak nahi pohancha.', 'trip', true);
  end loop;
  update trips set status = 'expired' where status = 'active' and eta < now() - interval '6 hours';

  -- App removed, stopped or phone off: the phone goes quiet and parents are told.
  for r in select p.id, p.name from profiles p join controls k on k.child_id = p.id
    where p.family_id is not null and not p.offline_notified and p.last_seen < now() - interval '90 minutes'
    and is_minor(p.id) and (k.location_on or k.crash_level > 0) loop
    update profiles set offline_notified = true where id = r.id;
    perform log_event(r.id, 'offline', null);
    perform notify_parents(r.id, r.name || ' ke phone se rabta nahi', 'Phone band, internet band, ya app hatayi gayi ho sakti hai.', 'tamper', true);
  end loop;

  delete from locations where at < now() - interval '7 days';
  delete from notifications where created_at < now() - interval '2 days'; end $$;

create function claim_notifications() returns table(id bigint, token text, phone text, title text, body text, kind text, urgent boolean)
language sql security definer set search_path = public as $$
  with c as (update notifications n set sent_at = now(), attempts = attempts + 1
    where n.id in (select x.id from notifications x where x.sent_at is null and x.attempts < 5 order by x.urgent desc, x.id limit 100 for update skip locked)
    returning n.*)
  select c.id, t.token, c.phone, c.title, c.body, c.kind, c.urgent from c left join push_tokens t on t.user_id = c.user_id $$;

create function retry_notifications(p_ids bigint[]) returns void language sql security definer set search_path = public as
$$ update notifications set sent_at = null where id = any(p_ids) $$;

-- ---------- reading (RLS) ----------
do $$ declare t text; begin
  foreach t in array array['families','profiles','push_tokens','invites','controls','contacts','places','locations','trips','events','messages','sos','notifications'] loop
    execute format('alter table %I enable row level security', t);
    execute format('revoke all on %I from anon, authenticated', t);
  end loop;
  foreach t in array array['families','profiles','controls','contacts','places','locations','trips','events','messages','sos'] loop
    execute format('grant select on %I to authenticated', t);
  end loop; end $$;

create policy r on families for select using (id = my_family());
create policy r on profiles for select using (id = auth.uid() or family_id = my_family());
create policy r on places for select using (family_id = my_family());
create policy r on controls for select using (child_id = auth.uid() or can_control(child_id));
create policy r on contacts for select using (child_id = auth.uid() or can_control(child_id));
create policy r on locations for select using (user_id = auth.uid() or can_control(user_id));
create policy r on trips for select using (user_id = auth.uid() or can_control(user_id));
create policy r on sos for select using (user_id = auth.uid() or can_control(user_id));
create policy r on events for select using (user_id = auth.uid() or (family_id = my_family() and is_parent()));
create policy r on messages for select using (family_id = my_family() and (to_id is null or auth.uid() in (from_id, to_id)));

-- ---------- which functions a phone may call ----------
do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig, p.proname from pg_proc p where p.pronamespace = 'public'::regnamespace
    and p.proname in ('my_family','is_minor','is_parent','can_control','need','notify_parents','log_event','create_family','create_invite','join_family','remove_child',
      'set_controls','set_contacts','save_place','delete_place','send_message','ask','heartbeat','set_push_token','add_locations','start_trip','extend_trip','end_trip',
      'place_event','sos_activate','sos_start','sos_fire','sos_cancel','sos_ack','run_checks','claim_notifications','retry_notifications') loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    if f.proname in ('need','notify_parents','log_event','sos_activate') then null;
    elsif f.proname in ('run_checks','claim_notifications','retry_notifications') then execute format('grant execute on function %s to service_role', f.sig);
    else execute format('grant execute on function %s to authenticated', f.sig); end if;
  end loop; end $$;

-- Live updates while the app is open.
do $$ begin
  if exists(select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table messages, events, trips, sos, controls, locations, profiles;
  end if; end $$;
