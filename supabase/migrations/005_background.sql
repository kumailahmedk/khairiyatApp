-- Accident detection in the background: only while riding (saves battery), or all the time.
alter table controls add column if not exists crash_always boolean not null default false;

create or replace function public.set_crash_always(p_child uuid, p_on boolean) returns void
language plpgsql security definer set search_path = public as $$ begin
  perform need(can_control(p_child), 'parents only');
  update controls set crash_always = p_on, updated_by = auth.uid(), updated_at = now() where child_id = p_child;
  insert into notifications(user_id, title, body, kind)
  select p_child, 'Settings badal gayin', name || ' ne aap ki safety settings badli hain. App mein dekhein.', 'controls'
  from profiles where id = auth.uid(); end $$;
revoke all on function public.set_crash_always(uuid, boolean) from public, anon, authenticated;
grant execute on function public.set_crash_always(uuid, boolean) to authenticated;

-- The alert starts with the last known place. As soon as the phone finds a fresh one, use it.
create or replace function public.sos_follow() returns trigger
language plpgsql security definer set search_path = public as $$ begin
  update sos set lat = new.lat, lng = new.lng where user_id = new.user_id and status in ('active','acked');
  return null; end $$;
revoke all on function public.sos_follow() from public, anon, authenticated;
drop trigger if exists sos_follow on public.locations;
create trigger sos_follow after insert on public.locations for each row when (new.reason = 'sos') execute function public.sos_follow();
