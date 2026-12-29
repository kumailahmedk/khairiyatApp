-- A free way to reach a parent's iPhone when the Khairiyat app is swiped away. A closed iOS app cannot be woken
-- without a paid Apple account, but a small web page added to the Home Screen can: the parent allows notifications
-- on it once, and iOS then delivers push to it through Apple's own service even when the app is gone. The alert's
-- text is encrypted for that one device and travels only through Apple, the same as any other iPhone notification.
-- Each parent keeps one such subscription here.
create table web_push_subs (
  user_id uuid primary key references profiles(id) on delete cascade,
  endpoint text not null,
  p256dh text not null, -- the device's public key, so the server can encrypt the alert for it
  auth text not null,   -- a shared secret the device gave, part of the same encryption
  at timestamptz not null default now()
);
alter table web_push_subs enable row level security;
revoke all on web_push_subs from anon, authenticated;

-- The Home Screen page calls this after the parent allows notifications on it.
create function web_push_subscribe(p_endpoint text, p_p256dh text, p_auth text) returns void
language plpgsql security definer set search_path = public as $$ begin
  perform need(auth.uid() is not null and my_family() is not null, 'sign in first');
  insert into web_push_subs(user_id, endpoint, p256dh, auth) values (auth.uid(), p_endpoint, p_p256dh, p_auth)
    on conflict (user_id) do update set endpoint = excluded.endpoint, p256dh = excluded.p256dh, auth = excluded.auth, at = now();
end $$;
create function web_push_forget() returns void language sql security definer set search_path = public as
$$ delete from web_push_subs where user_id = auth.uid() $$;

revoke all on function web_push_subscribe(text, text, text), web_push_forget() from public, anon, authenticated;
grant execute on function web_push_subscribe(text, text, text), web_push_forget() to authenticated;

-- The sender now also learns each notification's person and their Home Screen subscription, so a closed iPhone can
-- be reached. The same as claim_notifications in 019, with user_id and the web subscription joined on.
drop function claim_notifications();
create function claim_notifications()
returns table(id bigint, user_id uuid, token text, phone text, title text, body text, kind text, urgent boolean, rings boolean, web_endpoint text, web_p256dh text, web_auth text)
language sql security definer set search_path = public as $$
  with c as (update notifications n set sent_at = now(), attempts = attempts + 1
    where n.id in (select x.id from notifications x where x.sent_at is null and x.attempts < 5 and x.send_after <= now() order by x.urgent desc, x.id limit 100 for update skip locked)
    returning n.*)
  select c.id, c.user_id, t.token, c.phone, c.title, c.body, c.kind, c.urgent, coalesce(t.rings, false),
         w.endpoint, w.p256dh, w.auth
  from c left join push_tokens t on t.user_id = c.user_id
         left join web_push_subs w on w.user_id = c.user_id $$;
-- Only the push function (the service role) claims notifications, as in 019.
revoke all on function claim_notifications() from public, anon, authenticated;
grant execute on function claim_notifications() to service_role;

-- When Apple says a subscription is gone, the push function drops it so it is not tried again. Only that function
-- (the service role) runs this; parents never call it.
create function web_push_dead(p_endpoint text) returns void language sql security definer set search_path = public as
$$ delete from web_push_subs where endpoint = p_endpoint $$;
revoke all on function web_push_dead(text) from public, anon, authenticated;
grant execute on function web_push_dead(text) to service_role;
