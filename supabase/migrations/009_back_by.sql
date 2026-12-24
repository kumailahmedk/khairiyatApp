-- The child says how long they will be out. Parents see it, and are told if the child is not back in time.
create table outings (
  id uuid primary key,
  user_id uuid not null references profiles(id) on delete cascade,
  place text not null check (length(place) between 1 and 40),
  started_at timestamptz not null default now(),
  back_at timestamptz not null,
  status text not null default 'out' check (status in ('out','back','ended')),
  late_notified boolean not null default false
);
create unique index one_active_outing on outings(user_id) where status = 'out';
alter table outings enable row level security;
revoke all on outings from anon, authenticated;
grant select on outings to authenticated;
create policy r on outings for select using (user_id = auth.uid() or can_control(user_id));

create function is_home(p text) returns boolean language sql immutable set search_path = public as
$$ select p ~* '(^|\s)(home|ghar)(\s|$)' or p like '%گھر%' $$;

-- "2 h 30 min" in three languages
create function how_long(m int) returns text[] language sql immutable set search_path = public as $$
  select array[
    concat_ws(' ', case when m >= 60 then m / 60 || ' h' end, case when m % 60 > 0 or m < 60 then m % 60 || ' min' end),
    concat_ws(' ', case when m >= 60 then m / 60 || ' گھنٹے' end, case when m % 60 > 0 or m < 60 then m % 60 || ' منٹ' end),
    concat_ws(' ', case when m >= 60 then m / 60 || ' ghante' end, case when m % 60 > 0 or m < 60 then m % 60 || ' minute' end)] $$;

-- Starts the trip there and the time out together, with one message to the parents.
-- p_minutes: the way there. p_back: until back home, from now.
create function go_out(p_id uuid, p_destination text, p_minutes int, p_back int) returns void
language plpgsql security definer set search_path = public as $$
declare d text := trim(p_destination); h text[] := how_long(p_back); n text; begin
  perform need(my_family() is not null, 'no family');
  perform need(p_minutes between 5 and 300 and p_back between 10 and 1440, 'bad duration');
  if exists(select 1 from outings where id = p_id) then return; end if;
  update trips set status = 'expired' where user_id = auth.uid() and status = 'active';
  insert into trips(id, user_id, destination, eta) values (p_id, auth.uid(), d, now() + make_interval(mins => p_minutes));
  update outings set status = 'ended' where user_id = auth.uid() and status = 'out';
  insert into outings(id, user_id, place, back_at) values (p_id, auth.uid(), d, now() + make_interval(mins => p_back));
  perform log_event(auth.uid(), 'trip_start', d);
  select name into n from profiles where id = auth.uid();
  perform tell_parents(auth.uid(), array[n || ' is going to ' || d, n || ' جا رہا ہے: ' || d, n || ' ja raha hai: ' || d],
    array['Back in ' || h[1], 'واپسی ' || h[2] || ' میں', 'Wapsi ' || h[3] || ' mein'], 'trip'); end $$;

create function outing_more(p_minutes int) returns void language plpgsql security definer set search_path = public as $$
declare n text; m int := least(greatest(p_minutes, 10), 720); h text[] := how_long(least(greatest(p_minutes, 10), 720)); begin
  update outings set back_at = greatest(back_at, now()) + make_interval(mins => m), late_notified = false where user_id = auth.uid() and status = 'out';
  if not found then return; end if;
  select name into n from profiles where id = auth.uid();
  perform log_event(auth.uid(), 'more_time', m::text);
  perform tell_parents(auth.uid(), array[n || ' needs more time', n || ' کو مزید وقت چاہیے', n || ' ko mazeed waqt chahiye'], h, 'trip'); end $$;

create function outing_back() returns void language plpgsql security definer set search_path = public as $$ begin
  update outings set status = 'back' where user_id = auth.uid() and status = 'out';
  if not found then return; end if;
  update trips set status = 'expired' where user_id = auth.uid() and status = 'active';
  perform log_event(auth.uid(), 'back', null);
  perform tell_parents(auth.uid(), array[name || ' is back home', name || ' گھر واپس آ گیا', name || ' ghar wapas aa gaya'],
    array['Said so in the app.', 'ایپ میں بتایا۔', 'App mein bataya.'], 'trip') from profiles where id = auth.uid(); end $$;

-- Arriving home ends it by itself: from the place alert or from the trip.
create function outing_auto_back() returns trigger language plpgsql security definer set search_path = public as $$ begin
  update outings set status = 'back' where user_id = new.user_id and status = 'out'; return null; end $$;
create trigger outing_auto_back after insert on events for each row
  when (new.kind in ('place_in','arrived') and is_home(new.detail)) execute function outing_auto_back();

create function check_outings() returns void language plpgsql security definer set search_path = public as $$
declare r record; begin
  for r in select o.id, o.user_id, o.place, p.name from outings o join profiles p on p.id = o.user_id
    left join controls k on k.child_id = o.user_id
    where o.status = 'out' and not o.late_notified and o.back_at + interval '5 minutes' < now() and coalesce(k.late_alerts, false) for update of o loop
    update outings set late_notified = true where id = r.id;
    perform log_event(r.user_id, 'not_back', r.place);
    perform tell_parents(r.user_id, array[r.name || ' is not back yet', r.name || ' ابھی تک واپس نہیں آیا', r.name || ' abhi tak wapas nahi aaya'],
      array['Went to ' || r.place, r.place || ' گیا تھا', r.place || ' gaya tha'], 'trip', true);
    perform tell(r.user_id, array['Time to go home', 'گھر جانے کا وقت ہو گیا', 'Ghar jane ka waqt ho gaya'],
      array['Tell your parents if you need more time.', 'زیادہ وقت چاہیے تو امی ابو کو بتا دو۔', 'Zyada waqt chahiye to Ammi Abbu ko bata do.'], 'trip', true);
  end loop;
  update outings set status = 'ended' where status = 'out' and back_at < now() - interval '12 hours'; end $$;

revoke all on function is_home(text), how_long(int), go_out(uuid, text, int, int), outing_more(int), outing_back(), outing_auto_back(), check_outings() from public, anon, authenticated;
grant execute on function go_out(uuid, text, int, int), outing_more(int), outing_back() to authenticated;
do $$ begin
  if exists(select 1 from pg_publication where pubname = 'supabase_realtime') then alter publication supabase_realtime add table outings; end if; end $$;
