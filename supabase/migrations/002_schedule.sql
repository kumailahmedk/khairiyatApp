-- Runs the safety checks and the sender every minute.
-- Before this file: store the two secrets once in the SQL editor (values in README):
--   select vault.create_secret('https://YOUR-PROJECT.supabase.co/functions/v1/push', 'push_url');
--   select vault.create_secret('A-LONG-RANDOM-SECRET', 'push_secret');
create extension if not exists pg_cron;
create extension if not exists pg_net;

create function public.kick_push() returns void language sql security definer set search_path = '' as $$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'push_url'),
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-push-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'push_secret')),
    body := '{}'::jsonb) $$;
create function public.on_notification() returns trigger language plpgsql security definer set search_path = '' as
$$ begin perform public.kick_push(); return null; exception when others then return null; end $$;
revoke all on function public.kick_push(), public.on_notification() from public, anon, authenticated;

create trigger send_now after insert on public.notifications for each statement execute function public.on_notification();
select cron.schedule('khairiyat-checks', '* * * * *', 'select public.run_checks(); select public.kick_push();');
