-- A parent can see where a child is at any time, for any number of children.
alter table controls add column if not exists location_always boolean not null default true;
alter table controls add column if not exists locate_at timestamptz;
alter table locations drop constraint if exists locations_reason_check;
alter table locations add constraint locations_reason_check check (reason in ('trip','ask','sos','always'));

create or replace function set_location_always(p_child uuid, p_on boolean) returns void
language plpgsql security definer set search_path = public as $$ begin
  perform need(can_control(p_child), 'parents only');
  update controls set location_always = p_on, updated_by = auth.uid(), updated_at = now() where child_id = p_child;
  perform tell(p_child, array['Settings changed', 'سیٹنگز بدل گئیں', 'Settings badal gayin'],
    case when p_on then array['Your parents can now see your location at any time.', 'اب امی ابو آپ کی لوکیشن کسی بھی وقت دیکھ سکتے ہیں۔', 'Ab Ammi Abbu aap ki location kisi bhi waqt dekh sakte hain.']
    else array['Your parents now see your location only on trips and when they ask.', 'اب امی ابو آپ کی لوکیشن صرف سفر میں اور پوچھنے پر دیکھیں گے۔', 'Ab Ammi Abbu aap ki location sirf safar mein aur poochne par dekhenge.'] end, 'controls'); end $$;

-- "Where is the child right now?" without a question the child must answer. At most once a minute.
create or replace function locate(p_child uuid) returns boolean
language plpgsql security definer set search_path = public as $$ begin
  perform need(can_control(p_child), 'parents only');
  update controls set locate_at = now() where child_id = p_child and location_on and (locate_at is null or locate_at < now() - interval '1 minute');
  if not found then return false; end if;
  -- Data only: it wakes the phone. The phone itself then tells the child.
  insert into notifications(user_id, title, body, kind, urgent) values (p_child, 'Khairiyat', 'locate', 'locate', true);
  return true; end $$;

-- The newest location of every child this parent may see. RLS on locations applies.
create or replace function latest_locations() returns setof locations language sql stable security invoker set search_path = public as $$
  select distinct on (user_id) * from locations order by user_id, at desc $$;
-- The newest events of every child, so that one busy child does not push out another.
create or replace function latest_events() returns setof events language sql stable security invoker set search_path = public as $$
  select e.id, e.family_id, e.user_id, e.kind, e.detail, e.at
  from (select *, row_number() over (partition by user_id order by at desc, id desc) as n from events) e where e.n <= 25 order by e.at desc, e.id desc $$;

revoke all on function set_location_always(uuid, boolean), locate(uuid), latest_locations(), latest_events() from public, anon, authenticated;
grant execute on function set_location_always(uuid, boolean), locate(uuid), latest_locations(), latest_events() to authenticated;

-- Children who are already connected are told about the new default.
select tell(c.child_id, array['Location at any time', 'لوکیشن ہر وقت', 'Location har waqt'],
  array['Your parents can now see your location at any time.', 'اب امی ابو آپ کی لوکیشن کسی بھی وقت دیکھ سکتے ہیں۔', 'Ab Ammi Abbu aap ki location kisi bhi waqt dekh sakte hain.'], 'controls')
from controls c where c.location_on;
