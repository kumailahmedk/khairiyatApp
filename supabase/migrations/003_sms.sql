-- Emergency SMS, two ways: first the child's own SIM (free), then Twilio if the phone could not send.
alter table profiles add column sms_ok boolean not null default false;

create table sms_jobs (
  id uuid primary key default gen_random_uuid(),
  sos_id uuid not null references sos(id) on delete cascade,
  user_id uuid not null references profiles(id) on delete cascade,
  phone text not null,
  body text not null,
  status text not null default 'queued' check (status in ('queued','claimed','sent','server')),
  created_at timestamptz not null default now(),
  unique (sos_id, phone)
);
alter table sms_jobs enable row level security;
revoke all on sms_jobs from anon, authenticated;

create function set_sms_ok(p_ok boolean) returns void language sql security definer set search_path = public as
$$ update profiles set sms_ok = p_ok where id = auth.uid() and sms_ok is distinct from p_ok $$;

create function sms_by_server(p_job uuid) returns void language plpgsql security definer set search_path = public as $$
declare j sms_jobs; begin
  update sms_jobs set status = 'server' where id = p_job and status in ('queued','claimed') returning * into j;
  if j.id is null then return; end if;
  insert into notifications(phone, title, body, kind, urgent) values (j.phone, 'Khairiyat', j.body, 'sos', true); end $$;

-- The child's phone takes its jobs. Nothing is handed out once a parent has answered.
create function claim_sms() returns table(id uuid, phone text, body text) language sql security definer set search_path = public as $$
  update sms_jobs j set status = 'claimed' from sos s
  where s.id = j.sos_id and s.status = 'active' and j.user_id = auth.uid() and j.status = 'queued'
  returning j.id, j.phone, j.body $$;

create function sms_done(p_id uuid, p_ok boolean) returns void language plpgsql security definer set search_path = public as $$ begin
  if not exists(select 1 from sms_jobs where id = p_id and user_id = auth.uid()) then return; end if;
  if p_ok then update sms_jobs set status = 'sent' where id = p_id;
  else perform sms_by_server(p_id); end if; end $$;

-- The phone had no internet and already texted these people. They must not be texted twice.
create function sos_sms_sent(p_id uuid, p_phones text[]) returns void language plpgsql security definer set search_path = public as $$ begin
  if not exists(select 1 from sos where id = p_id and user_id = auth.uid()) then return; end if;
  insert into sms_jobs(sos_id, user_id, phone, body, status)
  select p_id, auth.uid(), k.phone, 'offline', 'sent' from contacts k where k.child_id = auth.uid() and k.phone = any(p_phones)
  on conflict (sos_id, phone) do update set status = 'sent'; end $$;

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
        case r.kind when 'crash' then 'Shayad ' || r.name || ' ka accident hua hai.' else r.name || ' ko madad chahiye.' end
        || coalesce(' https://maps.google.com/?q=' || r.lat || ',' || r.lng, '') || ' Police 15, Rescue 1122') returning id into j_id;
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


revoke all on function set_sms_ok(boolean), sms_by_server(uuid), claim_sms(), sms_done(uuid, boolean), sos_sms_sent(uuid, text[]) from public, anon, authenticated;
grant execute on function set_sms_ok(boolean), claim_sms(), sms_done(uuid, boolean), sos_sms_sent(uuid, text[]) to authenticated;
