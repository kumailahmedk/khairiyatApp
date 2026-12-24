-- A child has no password. When the app was removed, its data cleared, or the phone changed, a parent makes a
-- code for that same child. The new phone then takes over the profile with its settings, contacts and history.
alter table invites add column child_id uuid references profiles(id) on delete cascade;

create function create_reconnect(p_child uuid) returns text language plpgsql security definer set search_path = public as $$
declare c text; begin
  perform need(is_parent() and exists(select 1 from profiles where id = p_child and role = 'child' and family_id = my_family()), 'parents only');
  delete from invites where child_id = p_child;
  c := create_invite('child');
  update invites set child_id = p_child where code = c;
  return c; end $$;

-- True when the code was for an existing child and this phone now is that child. False for any other code.
create function reconnect(p_code text) returns boolean language plpgsql security definer set search_path = public as $$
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

revoke all on function create_reconnect(uuid), reconnect(text) from public, anon, authenticated;
grant execute on function create_reconnect(uuid), reconnect(text) to authenticated;
