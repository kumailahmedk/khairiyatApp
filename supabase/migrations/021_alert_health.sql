-- When alerts do not arrive, the reason must be visible: in the app (Settings, Permissions) and with "npm run check".
alter table notifications add column problem text;

-- The sender needs a few seconds. With the short default time limit its answer was not recorded.
create or replace function public.kick_push() returns void language plpgsql security definer set search_path = '' as $$
declare u text; s text; begin
  select decrypted_secret into u from vault.decrypted_secrets where name = 'push_url';
  select decrypted_secret into s from vault.decrypted_secrets where name = 'push_secret';
  if u is null or s is null then raise warning 'push_url or push_secret missing: nothing is sent'; return; end if;
  perform net.http_post(url := u, headers := jsonb_build_object('Content-Type', 'application/json', 'x-push-secret', s), body := '{}'::jsonb, timeout_milliseconds := 20000);
end $$;
revoke all on function public.kick_push() from public, anon, authenticated;

create function note_problem(p_id bigint, p_problem text) returns void language sql security definer set search_path = public as
$$ update notifications set problem = left(p_problem, 200) where id = p_id $$;

-- Whether alerts can reach the phone that asks. Never returns a secret or a token.
create function alert_health() returns jsonb language plpgsql stable security definer set search_path = public as $$
declare secrets boolean := false; answer int; trouble text; begin
  perform need(my_family() is not null, 'not in your family');
  begin select count(*) = 2 into secrets from vault.decrypted_secrets where name in ('push_url', 'push_secret'); exception when others then null; end;
  begin select r.status_code, left(r.error_msg, 100) into answer, trouble from net._http_response r order by r.id desc limit 1; exception when others then null; end;
  return jsonb_build_object('secrets', secrets, 'server_answer', answer, 'server_error', trouble,
    'token', exists(select 1 from push_tokens where user_id = auth.uid()),
    'waiting', (select count(*) from notifications where user_id = auth.uid() and sent_at is null and send_after < now() - interval '2 minutes' and created_at > now() - interval '1 day'),
    'problem', (select n.problem from notifications n where n.user_id = auth.uid() and n.sent_at > now() - interval '1 hour' order by n.id desc limit 1)); end $$;

revoke all on function note_problem(bigint, text), alert_health() from public, anon, authenticated;
grant execute on function note_problem(bigint, text) to service_role;
grant execute on function alert_health() to authenticated;
