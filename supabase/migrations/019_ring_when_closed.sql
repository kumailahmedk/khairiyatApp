-- Calls and emergencies must ring while the app is closed. A phone with the newer app does that by itself
-- (IncomingAlert.kt) and says so with p_rings. Older apps and iPhones still get an ordinary notification.
alter table push_tokens add column rings boolean not null default false;
drop function set_push_token(text);
create function set_push_token(p_token text, p_rings boolean default false) returns void language plpgsql security definer set search_path = public as $$ begin
  delete from push_tokens where token = p_token and user_id <> auth.uid();
  insert into push_tokens(user_id, token, rings) values (auth.uid(), p_token, p_rings) on conflict (user_id) do update set token = excluded.token, rings = excluded.rings; end $$;

alter table notifications add column send_after timestamptz not null default now();
drop function claim_notifications();
create function claim_notifications() returns table(id bigint, token text, phone text, title text, body text, kind text, urgent boolean, rings boolean)
language sql security definer set search_path = public as $$
  with c as (update notifications n set sent_at = now(), attempts = attempts + 1
    where n.id in (select x.id from notifications x where x.sent_at is null and x.attempts < 5 and x.send_after <= now() order by x.urgent desc, x.id limit 100 for update skip locked)
    returning n.*)
  select c.id, t.token, c.phone, c.title, c.body, c.kind, c.urgent, coalesce(t.rings, false) from c left join push_tokens t on t.user_id = c.user_id $$;

-- Starting a closed app takes a few seconds, so a call rings a little longer.
create or replace function my_calls() returns setof calls language sql stable security invoker set search_path = public as $$
  select * from calls where to_id = auth.uid() and status = 'ringing' and at > now() - interval '65 seconds' order by at desc $$;

-- "Test the siren": it comes within about a minute, so there is time to close the app first.
-- Returns false when the server does not know this phone, which means no alert could reach it.
create function test_siren() returns boolean language plpgsql security definer set search_path = public as $$
declare me profiles; begin
  select * into me from profiles where id = auth.uid();
  perform need(me.family_id is not null, 'not in your family');
  if not exists(select 1 from push_tokens where user_id = me.id) then return false; end if;
  delete from notifications where user_id = me.id and sent_at is null and send_after > created_at;
  insert into notifications(user_id, title, body, kind, urgent, send_after) values (me.id,
    in_lang(me.lang, array['Test: the siren works', 'ٹیسٹ: سائرن کام کر رہا ہے', 'Test: siren kaam kar raha hai']),
    in_lang(me.lang, array['This is only a test. Tap to stop it.', 'یہ صرف ٹیسٹ ہے۔ بند کرنے کے لیے دبائیں۔', 'Yeh sirf test hai. Band karne ke liye dabayein.']),
    'alarm', true, now() + interval '10 seconds');
  return true; end $$;

revoke all on function set_push_token(text, boolean), claim_notifications(), my_calls(), test_siren() from public, anon, authenticated;
grant execute on function set_push_token(text, boolean), my_calls(), test_siren() to authenticated;
grant execute on function claim_notifications() to service_role;
