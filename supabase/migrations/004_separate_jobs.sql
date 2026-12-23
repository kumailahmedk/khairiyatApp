-- 002 ran the safety checks and the sender as one job. If the sender failed (for example, its secrets
-- were not set yet), Postgres also undid the safety checks: no late alert and no SOS follow-up.
-- They are now two jobs, and the sender does nothing until its secrets exist.
create or replace function public.kick_push() returns void language plpgsql security definer set search_path = '' as $$
declare u text; s text; begin
  select decrypted_secret into u from vault.decrypted_secrets where name = 'push_url';
  select decrypted_secret into s from vault.decrypted_secrets where name = 'push_secret';
  if u is null or s is null then raise warning 'push_url or push_secret missing: nothing is sent'; return; end if;
  perform net.http_post(url := u, headers := jsonb_build_object('Content-Type', 'application/json', 'x-push-secret', s), body := '{}'::jsonb);
end $$;
revoke all on function public.kick_push() from public, anon, authenticated;

select cron.schedule('khairiyat-checks', '* * * * *', 'select public.run_checks()');
select cron.schedule('khairiyat-push', '* * * * *', 'select public.kick_push()');
