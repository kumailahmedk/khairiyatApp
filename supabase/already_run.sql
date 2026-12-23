-- Which migrations were already run by hand in the SQL editor? Read only. Used by setup.sh.
-- 001 counts only if it finished to the end, access rules included. 999 = started but not finished.
select 'RAN:' || concat_ws(' ',
  case when to_regclass('public.families') is null then null
    when to_regprocedure('public.retry_notifications(bigint[])') is not null
      and (select count(*) from pg_policies where schemaname = 'public' and policyname = 'r') >= 10
      and has_function_privilege('authenticated', to_regprocedure('public.send_message(uuid,uuid,text)')::oid, 'execute')
      and not has_table_privilege('authenticated', to_regclass('public.controls')::oid, 'update')
      and not has_function_privilege('authenticated', to_regprocedure('public.run_checks()')::oid, 'execute')
    then '001' else '999' end,
  case when exists(select 1 from pg_trigger where tgname = 'send_now') then '002' end,
  case when to_regclass('public.sms_jobs') is not null
    then case when has_function_privilege('authenticated', to_regprocedure('public.sos_sms_sent(uuid,text[])')::oid, 'execute') then '003' else '999' end end
) || ':END' as result;
