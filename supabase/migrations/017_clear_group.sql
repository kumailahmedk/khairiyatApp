-- Older versions opened the chat on "everyone", so private words ended up in the group. The app cannot know which
-- child they were for, so a parent decides: one button empties the group for the whole family. Private chats stay.
create function clear_group() returns int language plpgsql security definer set search_path = public as $$
declare n int; begin
  perform need(is_parent(), 'parents only');
  delete from messages where family_id = my_family() and to_id is null;
  get diagnostics n = row_count;
  return n; end $$;
revoke all on function clear_group() from public, anon, authenticated;
grant execute on function clear_group() to authenticated;
