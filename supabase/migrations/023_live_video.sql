-- A call can also carry the child's camera, one way, alongside the sound. The child turns this on by hand on
-- their own phone, and the phone shows plainly that the camera is on. There is no way to turn the camera on
-- from the other side: a parent can watch only after the child has started it.
alter table calls add column video boolean not null default false;

-- The same as call_start in 015, with the camera flag saved and a clearer line in the alert for a live video.
-- The flag has a default, so the plain voice call keeps calling it with three values and nothing else changes.
drop function call_start(uuid, uuid, text);
create function call_start(p_id uuid, p_to uuid, p_offer text, p_video boolean default false)
returns void language plpgsql security definer set search_path = public as $$
declare n text; begin
  perform need(my_family() is not null and p_to <> auth.uid() and exists(select 1 from profiles where id = p_to and family_id = my_family()), 'not in your family');
  delete from calls where at < now() - interval '1 day';
  insert into calls(id, family_id, from_id, to_id, offer, video) values (p_id, my_family(), auth.uid(), p_to, p_offer, p_video) on conflict (id) do nothing;
  if not found then return; end if;
  select name into n from profiles where id = auth.uid();
  if p_video then
    perform tell(p_to,
      array[n || ' is showing you live video', n || ' لائیو ویڈیو دکھا رہے ہیں', n || ' live video dikha rahe hain'],
      array['Tap to watch.', 'دیکھنے کے لیے دبائیں۔', 'Dekhne ke liye dabayein.'], 'call', true);
  else
    perform tell(p_to,
      array[n || ' is calling', n || ' کی کال', n || ' ki call'],
      array['Tap to answer.', 'جواب دینے کے لیے دبائیں۔', 'Jawab dene ke liye dabayein.'], 'call', true);
  end if; end $$;

revoke all on function call_start(uuid, uuid, text, boolean) from public, anon, authenticated;
grant execute on function call_start(uuid, uuid, text, boolean) to authenticated;
