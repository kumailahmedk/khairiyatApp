// All four migrations in order, with stand-ins for Supabase's cron, net and vault.
import { PGlite } from '@electric-sql/pglite';
import { readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';

test('checks and sender are separate, and the sender waits for its secrets', async () => {
  const db = new PGlite();
  await db.exec(`create role anon; create role authenticated; create role service_role; create schema auth; create schema cron; create schema net; create schema vault;
    create table auth.users(id uuid primary key);
    create function auth.uid() returns uuid language sql stable as $$ select null::uuid $$;
    create function auth.jwt() returns jsonb language sql stable as $$ select null::jsonb $$;
    create table vault.decrypted_secrets(name text, decrypted_secret text);
    create table net.calls(url text, headers jsonb);
    create function net.http_post(url text, headers jsonb, body jsonb, timeout_milliseconds int default 5000) returns bigint language sql as $$ insert into net.calls values (url, headers); select 1::bigint $$;
    create table cron.job(jobname text primary key, command text);
    create function cron.schedule(n text, s text, c text) returns bigint language sql as $$ insert into cron.job values (n, c) on conflict (jobname) do update set command = c; select 1::bigint $$;`);
  const ran = async () =>
    (await db.query<any>(readFileSync('supabase/already_run.sql', 'utf8'))).rows[0].result;
  const seen = [await ran()];
  for (const f of readdirSync('supabase/migrations').sort()) {
    await db.exec(readFileSync(`supabase/migrations/${f}`, 'utf8').replace(/create extension[^;]*;/g, ''));
    seen.push(await ran());
  }
  assert.deepEqual(seen, [
    'RAN::END',
    'RAN:001:END',
    'RAN:001 002:END',
    'RAN:001 002 003:END',
    'RAN:001 002 003:END',
    'RAN:001 002 003:END',
    'RAN:001 002 003:END',
    'RAN:001 002 003:END',
    'RAN:001 002 003:END',
    'RAN:001 002 003:END',
    'RAN:001 002 003:END',
    'RAN:001 002 003:END',
    'RAN:001 002 003:END',
    'RAN:001 002 003:END',
    'RAN:001 002 003:END',
    'RAN:001 002 003:END',
    'RAN:001 002 003:END',
    'RAN:001 002 003:END',
    'RAN:001 002 003:END',
    'RAN:001 002 003:END',
    'RAN:001 002 003:END',
    'RAN:001 002 003:END',
    'RAN:001 002 003:END',
    'RAN:001 002 003:END',
    'RAN:001 002 003:END',
    'RAN:001 002 003:END',
    'RAN:001 002 003:END',
    'RAN:001 002 003:END',
  ]);
  await db.exec('grant update on controls to authenticated'); // an unfinished or changed 001 must stop the setup
  assert.match(await ran(), /999/);
  const jobs = (await db.query<any>('select * from cron.job order by jobname')).rows;
  assert.deepEqual(
    jobs.map((j) => j.command),
    [
      'select public.run_checks()',
      'select public.check_outings()',
      'select public.kick_push()',
      'select public.clear_old_videos()',
    ],
  );

  const calls = async () => (await db.query<any>('select * from net.calls')).rows;
  const note = () =>
    db.query(`insert into notifications(phone, title, body, kind) values ('+920000000001','a','b','sos')`);
  await note();
  for (const j of jobs) await db.exec(j.command);
  assert.equal((await calls()).length, 0);
  await db.exec(
    `insert into vault.decrypted_secrets values ('push_url','https://x/push'),('push_secret','s')`,
  );
  await note();
  const c = await calls();
  assert.equal(c.length, 1);
  assert.equal(c[0].headers['x-push-secret'], 's');

  // "npm run check" must work on the finished database.
  await db.exec(
    `create table if not exists net._http_response(id int, status_code int, error_msg text); alter table cron.job add column if not exists active boolean default true`,
  );
  const report = (await db.query<any>(readFileSync('supabase/check.sql', 'utf8'))).rows;
  assert.ok(report.some((row) => row.what.startsWith('jobs') && row.result.includes('khairiyat-push')));
});
