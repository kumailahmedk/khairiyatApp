-- "When will you be back?" The child picks a time, and that sets the timer.
create function ask_back(p_child uuid) returns boolean language plpgsql security definer set search_path = public as $$ begin
  perform need(can_watch(p_child), 'parents only');
  perform pg_advisory_xact_lock(hashtext(p_child::text));
  if exists(select 1 from messages where to_id = p_child and kind = 'ask' and body = 'back' and at > now() - interval '2 minutes') then return false; end if;
  insert into messages(id, family_id, from_id, to_id, kind, body) values (gen_random_uuid(), my_family(), auth.uid(), p_child, 'ask', 'back');
  perform tell(p_child, array[name || ' is asking', name || ' کا سوال', name || ' ka sawal'],
    array['When will you be back?', 'کب واپس آؤ گے؟', 'Kab wapas aaoge?'], 'ask', true) from profiles where id = auth.uid();
  return true; end $$;

-- Sets or changes the time to be back. p_text is the child's answer, shown in the chat with the person who asked.
create function set_back(p_id uuid, p_place text, p_back int, p_to uuid default null, p_text text default null) returns void
language plpgsql security definer set search_path = public as $$
declare h text[] := how_long(p_back); n text; begin
  perform need(my_family() is not null, 'no family');
  perform need(p_back between 10 and 1440, 'bad duration');
  if exists(select 1 from messages where id = p_id) then return; end if;
  update outings set back_at = now() + make_interval(mins => p_back), late_notified = false where user_id = auth.uid() and status = 'out';
  if not found then insert into outings(id, user_id, place, back_at) values (p_id, auth.uid(), trim(p_place), now() + make_interval(mins => p_back)); end if;
  if p_to is not null and exists(select 1 from profiles where id = p_to and family_id = my_family()) then
    insert into messages(id, family_id, from_id, to_id, body) values (p_id, my_family(), auth.uid(), p_to, left(coalesce(p_text, h[1]), 200));
  end if;
  select name into n from profiles where id = auth.uid();
  perform tell_parents(auth.uid(), array[n || ' will be back in ' || h[1], n || ' واپس آئے گا: ' || h[2] || ' میں', n || ' wapas aayega: ' || h[3] || ' mein'],
    array['You will be told if not back in time.', 'وقت پر نہ آئے تو آپ کو خبر ملے گی۔', 'Waqt par na aaye to aap ko khabar milegi.'], 'trip'); end $$;

revoke all on function ask_back(uuid), set_back(uuid, text, int, uuid, text) from public, anon, authenticated;
grant execute on function ask_back(uuid), set_back(uuid, text, int, uuid, text) to authenticated;
