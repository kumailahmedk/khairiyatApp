-- The parent must know when accident detection cannot work on the child's phone:
-- an iPhone, or a missing permission. Null = the phone has not reported yet.
alter table profiles add column if not exists crash_ok boolean;
create or replace function set_crash_ok(p_ok boolean) returns void language sql security definer set search_path = public as
$$ update profiles set crash_ok = p_ok where id = auth.uid() and crash_ok is distinct from p_ok $$;
revoke all on function set_crash_ok(boolean) from public, anon, authenticated;
grant execute on function set_crash_ok(boolean) to authenticated;
