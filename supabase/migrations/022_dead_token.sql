-- Google or Apple can throw away a phone's address (token): "DeviceNotRegistered". Every later alert is then lost.
-- It is remembered here, so the phone asks for a new address the next time the app opens.
alter table push_tokens add column dead boolean not null default false, add column saved_at timestamptz not null default now();

create or replace function set_push_token(p_token text, p_rings boolean default false) returns void language plpgsql security definer set search_path = public as $$ begin
  delete from push_tokens where token = p_token and user_id <> auth.uid();
  insert into push_tokens(user_id, token, rings) values (auth.uid(), p_token, p_rings)
    on conflict (user_id) do update set token = excluded.token, rings = excluded.rings, dead = false, saved_at = now(); end $$;

create or replace function note_problem(p_id bigint, p_problem text) returns void language plpgsql security definer set search_path = public as $$ begin
  update notifications set problem = left(p_problem, 200) where id = p_id;
  -- An answer about a notice from before the phone got its new address says nothing about the new one.
  if p_problem like 'DeviceNotRegistered%' then
    update push_tokens t set dead = true from notifications n where n.id = p_id and t.user_id = n.user_id and n.sent_at > t.saved_at;
  end if; end $$;

create function my_token_is_dead() returns boolean language sql stable security definer set search_path = public as
$$ select coalesce((select dead from push_tokens where user_id = auth.uid()), false) $$;

create or replace function alert_health() returns jsonb language plpgsql stable security definer set search_path = public as $$
declare secrets boolean := false; answer int; trouble text; begin
  perform need(my_family() is not null, 'not in your family');
  begin select count(*) = 2 into secrets from vault.decrypted_secrets where name in ('push_url', 'push_secret'); exception when others then null; end;
  begin select r.status_code, left(r.error_msg, 100) into answer, trouble from net._http_response r order by r.id desc limit 1; exception when others then null; end;
  return jsonb_build_object('secrets', secrets, 'server_answer', answer, 'server_error', trouble,
    'token', exists(select 1 from push_tokens where user_id = auth.uid() and not dead),
    'waiting', (select count(*) from notifications where user_id = auth.uid() and sent_at is null and send_after < now() - interval '2 minutes' and created_at > now() - interval '1 day'),
    -- Only problems since this phone last gave its address.
    'problem', (select n.problem from notifications n left join push_tokens t on t.user_id = n.user_id where n.user_id = auth.uid() and n.sent_at > greatest(now() - interval '1 hour', t.saved_at) order by n.id desc limit 1)); end $$;

revoke all on function set_push_token(text, boolean), note_problem(bigint, text), my_token_is_dead(), alert_health() from public, anon, authenticated;
grant execute on function set_push_token(text, boolean), my_token_is_dead(), alert_health() to authenticated;
grant execute on function note_problem(bigint, text) to service_role;
