-- A parent may let a brother, sister or another trusted relative keep an eye on a child.
-- They see and ask, and get the alerts. They can never change a setting.
alter table profiles drop constraint if exists profiles_role_check, drop constraint if exists profiles_check;
alter table profiles add constraint profiles_role_check check (role in ('parent','child','helper'));
alter table profiles add constraint profiles_birth_check check (role <> 'child' or birth_year is not null);
alter table invites drop constraint if exists invites_role_check;
alter table invites add constraint invites_role_check check (role in ('parent','child','helper'));

create table watchers (
  child_id uuid not null references profiles(id) on delete cascade,
  watcher_id uuid not null references profiles(id) on delete cascade,
  primary key (child_id, watcher_id),
  check (child_id <> watcher_id)
);
create index on watchers(watcher_id);
alter table watchers enable row level security;
revoke all on watchers from anon, authenticated;
grant select on watchers to authenticated;

-- A parent, or someone a parent has chosen for this child. Same family, child under 18.
create function can_watch(p uuid) returns boolean language sql stable security definer set search_path = public as $$
  select can_control(p) or (is_minor(p) and exists(
    select 1 from watchers w join profiles c on c.id = w.child_id join profiles me on me.id = w.watcher_id
    where w.child_id = p and w.watcher_id = auth.uid() and c.family_id = me.family_id)) $$;

create policy r on watchers for select using (child_id = auth.uid() or watcher_id = auth.uid() or can_control(child_id));
alter policy r on controls using (child_id = auth.uid() or can_watch(child_id));
alter policy r on locations using (user_id = auth.uid() or can_watch(user_id));
alter policy r on trips using (user_id = auth.uid() or can_watch(user_id));
alter policy r on sos using (user_id = auth.uid() or can_watch(user_id));
alter policy r on outings using (user_id = auth.uid() or can_watch(user_id));
alter policy r on events using (user_id = auth.uid() or (family_id = my_family() and is_parent()) or can_watch(user_id));

create function set_watchers(p_child uuid, p_watchers uuid[]) returns void
language plpgsql security definer set search_path = public as $$
declare r record; c text; begin
  perform need(can_control(p_child), 'parents only');
  perform need(not exists(select 1 from unnest(p_watchers) x where x = p_child
    or not exists(select 1 from profiles where id = x and family_id = my_family() and role in ('child','helper'))), 'not in your family');
  select name into c from profiles where id = p_child;
  delete from watchers where child_id = p_child and not watcher_id = any(p_watchers);
  for r in insert into watchers select p_child, x from (select distinct unnest(p_watchers) x) u on conflict do nothing returning watcher_id loop
    perform tell(p_child, array[name || ' can see where you are', name || ' دیکھ سکتا ہے کہ آپ کہاں ہیں', name || ' dekh sakta hai ke aap kahan hain'],
      array['Your parents allowed this.', 'امی ابو نے اجازت دی ہے۔', 'Ammi Abbu ne ijazat di hai.'], 'controls') from profiles where id = r.watcher_id;
    perform tell(r.watcher_id, array['Look out for ' || c, c || ' کا خیال رکھیں', c || ' ka khayal rakhein'],
      array['You can now see where ' || c || ' is.', 'اب آپ دیکھ سکتے ہیں کہ ' || c || ' کہاں ہے۔', 'Ab aap dekh sakte hain ke ' || c || ' kahan hai.'], 'controls');
  end loop; end $$;

create function remove_helper(p_id uuid) returns void language plpgsql security definer set search_path = public as $$ begin
  perform need(is_parent() and exists(select 1 from profiles where id = p_id and role = 'helper' and family_id = my_family()), 'parents only');
  delete from watchers where watcher_id = p_id;
  update profiles set family_id = null where id = p_id; end $$;

-- Alerts about a child also go to the people chosen for that child.
create or replace function tell_parents(p_child uuid, p_title text[], p_body text[], p_kind text, p_urgent boolean default false)
returns void language sql security definer set search_path = public as $$
  select tell(p.id, p_title, p_body, p_kind, p_urgent) from profiles p join profiles c on c.id = p_child
  where p.family_id = c.family_id and p.id <> p_child
    and (p.role = 'parent' or (is_minor(p_child) and exists(select 1 from watchers w where w.child_id = p_child and w.watcher_id = p.id))) $$;

create or replace function ask(p_child uuid) returns boolean
language plpgsql security definer set search_path = public as $$ begin
  perform need(can_watch(p_child), 'parents only');
  perform pg_advisory_xact_lock(hashtext(p_child::text));
  if exists(select 1 from messages where to_id = p_child and kind = 'ask' and at > now() - interval '2 minutes') then return false; end if;
  insert into messages(id, family_id, from_id, to_id, kind, body) values (gen_random_uuid(), my_family(), auth.uid(), p_child, 'ask', 'Beta, kahan ho?');
  perform tell(p_child, array[name || ' is asking', name || ' کا سوال', name || ' ka sawal'], array['Where are you?', 'بیٹا، کہاں ہو؟', 'Beta, kahan ho?'], 'ask', true) from profiles where id = auth.uid();
  return true; end $$;

create or replace function locate(p_child uuid) returns boolean
language plpgsql security definer set search_path = public as $$ begin
  perform need(can_watch(p_child), 'parents only');
  update controls set locate_at = now() where child_id = p_child and location_on and (locate_at is null or locate_at < now() - interval '1 minute');
  if not found then return false; end if;
  -- Data only: it wakes the phone. The phone itself then tells the child.
  insert into notifications(user_id, title, body, kind, urgent) values (p_child, 'Khairiyat', 'locate', 'locate', true);
  return true; end $$;

-- Answering an SOS stops the SMS to the emergency contacts, so a child under 18 cannot do it.
create or replace function sos_ack(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare c uuid; begin
  perform need(is_parent() or not is_minor(auth.uid()), 'parents only');
  update sos set status = 'acked', acked_by = auth.uid() where id = p_id and status = 'active'
    and can_watch(user_id) returning user_id into c;
  if c is null then return; end if;
  perform tell(p.id, array[me.name || ' got the alert', me.name || ' کو الرٹ مل گیا', me.name || ' ko alert mil gaya'], array['Help is coming.', 'مدد آ رہی ہے۔', 'Madad aa rahi hai.'], 'sos', true)
  from profiles p join profiles me on me.id = auth.uid() where p.family_id = me.family_id and p.id <> me.id; end $$;

create or replace function join_family(p_code text, p_name text, p_birth_year int default null) returns text
language plpgsql security definer set search_path = public as $$
declare i invites; begin
  perform need(auth.uid() is not null, 'sign in first');
  perform need(my_family() is null, 'already in a family');
  update invites set used_by = auth.uid()
    where code = upper(trim(p_code)) and used_by is null and expires_at > now() returning * into i;
  perform need(i.code is not null, 'code invalid or expired');
  if i.role in ('parent','helper') then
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

revoke all on function can_watch(uuid), set_watchers(uuid, uuid[]), remove_helper(uuid) from public, anon, authenticated;
grant execute on function can_watch(uuid), set_watchers(uuid, uuid[]), remove_helper(uuid) to authenticated;
do $$ begin
  if exists(select 1 from pg_publication where pubname = 'supabase_realtime') then alter publication supabase_realtime add table watchers; end if; end $$;
