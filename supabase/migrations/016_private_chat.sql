-- With only two people in the family, a message was stored as "for the whole family". When a brother or sister
-- joined later, they could read it. Such messages now belong to the one other person who was there.
update messages m set to_id = (select p.id from profiles p where p.family_id = m.family_id and p.id <> m.from_id and p.created_at <= m.at)
  where m.to_id is null and 1 = (select count(*) from profiles p where p.family_id = m.family_id and p.id <> m.from_id and p.created_at <= m.at);

-- And nobody sees family messages from before they joined.
drop policy r on messages;
create policy r on messages for select using (family_id = my_family() and (auth.uid() in (from_id, to_id)
  or (to_id is null and at >= (select p.created_at from profiles p where p.id = auth.uid()))));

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
  where p.family_id = me.family_id and p.id <> me.id and (v_to is null or p.id = v_to); end $$;

-- A grown-up can take back an own message, for example one that went to everyone by mistake. A child cannot, so nothing is hidden from the parents.
create function delete_message(p_id uuid) returns void language plpgsql security definer set search_path = public as $$ begin
  perform need(exists(select 1 from messages m join profiles p on p.id = m.from_id where m.id = p_id and m.from_id = auth.uid() and p.role <> 'child'), 'grown-ups only: not in your family');
  delete from messages where id = p_id; end $$;
revoke all on function delete_message(uuid) from public, anon, authenticated;
grant execute on function delete_message(uuid) to authenticated;

-- When the caller hangs up, the other phone must stop ringing too: "call_end" is a silent push.
create or replace function call_end(p_id uuid) returns void language plpgsql security definer set search_path = public as $$
declare c calls; n text; begin
  select * into c from calls where id = p_id and auth.uid() in (from_id, to_id) for update;
  if c.id is null or c.status not in ('ringing', 'active') then return; end if;
  update calls set status = case when c.status = 'active' then 'ended' when auth.uid() = c.to_id then 'declined' else 'missed' end where id = p_id;
  if c.status = 'ringing' and auth.uid() = c.from_id then
    select name into n from profiles where id = c.from_id;
    perform tell(c.to_id, array['-', '-', '-'], array['-', '-', '-'], 'call_end', true);
    perform tell(c.to_id, array['Missed call from ' || n, n || ' کی مسڈ کال', n || ' ki missed call'], array['Open the app to call back.', 'واپس کال کے لیے ایپ کھولیں۔', 'Wapas call ke liye app kholein.'], 'chat');
  end if; end $$;
