-- An iPhone without a paid Apple account gets no push. While the app is in the background it asks here instead,
-- every few seconds, and shows the notices itself (src/iphoneWatch.ts).
create function my_pending() returns table(id bigint, title text, body text, kind text, age_seconds int)
language sql stable security definer set search_path = public as $$
  select n.id, n.title, n.body, n.kind, extract(epoch from now() - greatest(n.send_after, n.created_at))::int from notifications n
  where n.user_id = auth.uid() and n.created_at > now() - interval '10 minutes' and n.send_after between now() - interval '2 minutes' and now()
  order by n.id limit 30 $$;

-- p_polls: this phone asks by itself, so it needs no push token for the test.
drop function test_siren();
create function test_siren(p_polls boolean default false) returns boolean language plpgsql security definer set search_path = public as $$
declare me profiles; begin
  select * into me from profiles where id = auth.uid();
  perform need(me.family_id is not null, 'not in your family');
  if not p_polls and not exists(select 1 from push_tokens where user_id = me.id) then return false; end if;
  delete from notifications where user_id = me.id and sent_at is null and send_after > created_at;
  insert into notifications(user_id, title, body, kind, urgent, send_after) values (me.id,
    in_lang(me.lang, array['Test: the siren works', 'ٹیسٹ: سائرن کام کر رہا ہے', 'Test: siren kaam kar raha hai']),
    in_lang(me.lang, array['This is only a test. Tap to stop it.', 'یہ صرف ٹیسٹ ہے۔ بند کرنے کے لیے دبائیں۔', 'Yeh sirf test hai. Band karne ke liye dabayein.']),
    'alarm', true, now() + interval '10 seconds');
  return true; end $$;

revoke all on function my_pending(), test_siren(boolean) from public, anon, authenticated;
grant execute on function my_pending(), test_siren(boolean) to authenticated;
