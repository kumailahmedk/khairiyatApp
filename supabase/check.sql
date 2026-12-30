-- "npm run check": why do alerts not arrive? Only counts and states: no names, numbers, tokens or secrets.
select 'secrets in the database (must be 2)' as what, count(*)::text as result from vault.decrypted_secrets where name in ('push_url', 'push_secret')
union all select 'jobs', coalesce(string_agg(jobname || case when active then '' else ' OFF' end, ', '), 'NONE') from cron.job where jobname like 'khairiyat%'
union all select 'last answers of the push function (must be 200)', coalesce((select string_agg(coalesce(status_code::text, error_msg, 'timeout'), ', ') from (select status_code, left(error_msg, 60) error_msg from net._http_response order by id desc limit 5) r), 'NONE')
union all select 'phones connected for push', count(*)::text || ' (newer Android app: ' || count(*) filter (where rings)::text || ') of ' || (select count(*) from public.profiles) || ' people' from public.push_tokens
union all select 'notices in the last day', count(*)::text || ', not sent: ' || count(*) filter (where sent_at is null)::text || ', refused: ' || count(*) filter (where problem is not null)::text from public.notifications where created_at > now() - interval '1 day'
union all select 'last reasons', coalesce((select string_agg(problem, ' | ') from (select distinct problem from public.notifications where problem is not null and created_at > now() - interval '1 day' limit 3) p), 'none')
union all select 'video clips stored (all time)', count(*)::text from public.sos_videos
union all select 'alerts marked with video (last day)', count(*) filter (where video_at is not null)::text || ' of ' || count(*)::text || ' alerts' from public.sos where created_at > now() - interval '1 day'
union all (select 'phone ' || row_number() over (order by p.role desc, p.created_at) || ', ' || p.role,
  case when t.user_id is null then 'NOT CONNECTED' when t.dead then 'DEAD ADDRESS: open the app on this phone' else 'connected' || case when t.rings then ', newer Android app' else '' end end
  || ', address saved ' || coalesce(to_char(t.saved_at at time zone 'Asia/Karachi', 'DD Mon HH24:MI'), 'never')
  || ', last refusal: ' || coalesce((select left(n.problem, 60) from public.notifications n where n.user_id = p.id and n.problem is not null order by n.id desc limit 1), 'none')
  from public.profiles p left join public.push_tokens t on t.user_id = p.id)
