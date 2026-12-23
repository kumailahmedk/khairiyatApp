// Runs the real migration in an in-memory Postgres and attacks it as a child would.
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { test, before } from 'node:test';
import assert from 'node:assert/strict';

const db = new PGlite();
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const MOM = id(1), KID = id(2), SIS = id(3), STRANGER = id(4), DAD = id(5);
const kidYear = new Date().getFullYear() - 13;
async function as(uid: string, sql: string, args: unknown[] = [], anon = false) {
  return db.transaction(async (tx) => {
    await tx.query(`select set_config('t.uid',$1,true), set_config('t.jwt',$2,true)`, [uid, JSON.stringify({ is_anonymous: anon })]);
    await tx.exec('set local role authenticated');
    return (await tx.query<any>(sql, args)).rows;
  });
}
const one = async (sql: string, a: unknown[] = []) => (await db.query<any>(sql, a)).rows[0];
const denied = (p: Promise<unknown>) => assert.rejects(p, /parents only|permission denied|under 18|invalid|not in your family|children only|parent account/);
const checks = () => db.query('select run_checks()');
const invite = async (role: string) => (await as(MOM, `select create_invite($1) c`, [role]))[0].c;

before(async () => {
  await db.exec(`create role anon; create role authenticated; create role service_role; create schema auth;
    create table auth.users(id uuid primary key);
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('t.uid',true),'')::uuid $$;
    create function auth.jwt() returns jsonb language sql stable as $$ select nullif(current_setting('t.jwt',true),'')::jsonb $$;
    grant usage on schema auth, public to anon, authenticated, service_role;
    alter default privileges in schema public grant all on tables to anon, authenticated;
    alter default privileges in schema public grant execute on functions to anon, authenticated;`);
  for (const f of ['001_init', '003_sms']) await db.exec(readFileSync(`supabase/migrations/${f}.sql`, 'utf8'));
  for (const u of [MOM, KID, SIS, STRANGER, DAD]) await db.query('insert into auth.users values ($1)', [u]);
  await as(MOM, `select create_family('Ghar','Ammi')`);
  await as(STRANGER, `select create_family('X','Stranger')`);
  await as(KID, `select join_family($1,'Ali',$2)`, [await invite('child'), kidYear], true);
  await as(SIS, `select join_family($1,'Sana',$2)`, [await invite('child'), kidYear], true);
});

test('invite works once, and an adult cannot be added as a child', async () => {
  const c = await invite('child');
  assert.match(c, /^[A-Z2-9]{8}$/);
  await denied(as(DAD, `select join_family($1,'Biwi',1990)`, [c]));
  await denied(as(DAD, `select join_family('AAAAAAAA','x',2015)`));
  await denied(as(DAD, `select join_family($1,'Abbu')`, [await invite('parent')], true));
  await as(DAD, `select join_family($1,'Abbu')`, [await invite('parent')]);
});

test('child cannot switch anything off, by function or by direct write', async () => {
  await denied(as(KID, `select set_controls($1,false,0,false)`, [KID]));
  await denied(as(KID, `select set_contacts($1,'[]')`, [KID]));
  await denied(as(KID, `select create_invite('parent')`));
  await denied(as(KID, `select remove_child($1)`, [KID]));
  await denied(as(KID, `update controls set location_on=false`));
  await denied(as(KID, `delete from controls`));
  await denied(as(KID, `update profiles set role='parent'`));
  await denied(as(KID, `update profiles set birth_year=1990`));
  await denied(as(KID, `select run_checks()`));
  await denied(as(KID, `select notify_parents($1,'a','b','c')`, [KID]));
  await denied(as(STRANGER, `select set_controls($1,false,0,false)`, [KID]));
  assert.equal((await one('select location_on o from controls where child_id=$1', [KID])).o, true);
});

test('parent can change settings, and the child is told', async () => {
  await as(MOM, `select set_controls($1,true,3,true)`, [KID]);
  assert.equal((await as(KID, 'select crash_level l from controls'))[0].l, 3);
  assert.ok(await one(`select 1 from notifications where user_id=$1 and kind='controls'`, [KID]));
});

test('location: parents see it, sibling and stranger do not, off means off', async () => {
  const loc = (n: number) => JSON.stringify([{ id: id(n), lat: 24.8, lng: 67, accuracy: 10, reason: 'trip', at: new Date().toISOString() }]);
  await as(KID, 'select add_locations($1)', [loc(100)]);
  await as(KID, 'select add_locations($1)', [loc(100)]);
  const n = async (u: string) => (await as(u, 'select * from locations')).length;
  assert.deepEqual([await n(MOM), await n(DAD), await n(SIS), await n(STRANGER)], [1, 1, 0, 0]);
  await as(MOM, `select set_controls($1,false,3,true)`, [KID]);
  await as(KID, 'select add_locations($1)', [loc(101)]);
  assert.equal(await n(MOM), 1);
  await as(MOM, `select set_controls($1,true,3,true)`, [KID]);
});

test('chat: family and private', async () => {
  await as(KID, `select send_message($1,null,'salam')`, [id(200)]);
  await as(KID, `select send_message($1,$2,'sirf ammi')`, [id(201), MOM]);
  await denied(as(KID, `select send_message($1,$2,'hi')`, [id(202), STRANGER]));
  const n = async (u: string) => (await as(u, 'select * from messages')).length;
  assert.deepEqual([await n(MOM), await n(SIS), await n(STRANGER)], [2, 1, 0]);
});

test('ask is limited to once in 2 minutes', async () => {
  assert.equal((await as(MOM, 'select ask($1) a', [KID]))[0].a, true);
  assert.equal((await as(DAD, 'select ask($1) a', [KID]))[0].a, false);
  await denied(as(SIS, 'select ask($1)', [KID]));
});

test('late trip and arrival', async () => {
  await as(KID, `select start_trip($1,'Academy',15)`, [id(300)]);
  await checks();
  assert.equal(await one(`select 1 from events where kind='late'`), undefined);
  await db.query(`update trips set eta=now()-interval '6 minutes'`);
  await checks(); await checks();
  assert.equal((await one(`select count(*)::int n from events where kind='late'`)).n, 1);
  await as(KID, 'select end_trip()'); await as(KID, 'select end_trip()');
  assert.equal((await one(`select count(*)::int n from events where kind='arrived'`)).n, 1);
});

test('crash: cancel is silent; no answer fires from the server, then contacts one by one until a parent answers', async () => {
  await as(MOM, `select set_contacts($1,$2)`, [KID, JSON.stringify([{ name: 'Chacha', phone: '+920000000001' }, { name: 'Khala', phone: '+920000000002' }])]);
  const sms = async () => (await one(`select count(*)::int n from notifications where phone is not null`)).n;
  await as(KID, `select sos_start($1,'crash',15,24.8,67,5.1)`, [id(400)]);
  await as(KID, 'select sos_cancel($1)', [id(400)]);
  await checks();
  assert.equal(await one(`select 1 from events where kind='sos_crash'`), undefined);

  await as(KID, `select sos_start($1,'crash',15,24.8,67,5.1)`, [id(401)]);
  await as(KID, `select sos_start($1,'crash',15,24.8,67,5.1)`, [id(401)]);
  await checks(); assert.equal(await sms(), 0);
  await db.query(`update sos set fire_at=now() where id=$1`, [id(401)]);
  await checks(); assert.equal(await sms(), 1);
  assert.equal((await one(`select count(*)::int n from notifications where kind='sos' and user_id is not null`)).n, 2);
  await db.query(`update sos set next_at=now() where status='active'`);
  await checks(); assert.equal(await sms(), 2);
  await denied(as(KID, 'select sos_ack($1)', [id(401)]));
  await as(MOM, 'select sos_ack($1)', [id(401)]);
  assert.equal((await one('select status s from sos where id=$1', [id(401)])).s, 'acked');
});

test('SMS: SIM first, Twilio only when the phone does not send', async () => {
  const twilio = async () => (await one(`select count(*)::int n from notifications where phone is not null`)).n;
  const start = await twilio();
  await as(KID, 'select set_sms_ok(true)');
  await as(KID, `select sos_start($1,'manual',0,24.8,67)`, [id(500)]);
  await checks();
  assert.equal(await twilio(), start);
  assert.equal((await as(SIS, 'select * from claim_sms()')).length, 0);
  const [job] = await as(KID, 'select * from claim_sms()');
  assert.equal(job.phone, '+920000000001');
  assert.equal((await as(KID, 'select * from claim_sms()')).length, 0);
  await as(KID, 'select sms_done($1,true)', [job.id]);
  await db.query(`update sms_jobs set created_at=now()-interval '1 minute'; `);
  await db.query(`update sos set next_at=now() where status='active'`);
  await checks();
  assert.equal(await twilio(), start); // second contact is waiting for the SIM
  await db.query(`update sms_jobs set created_at=now()-interval '1 minute'`);
  await checks(); await checks();
  assert.equal(await twilio(), start + 1); // phone was silent
  await denied(as(KID, 'select sms_by_server($1)', [job.id]));
  await as(KID, 'select sos_cancel($1)', [id(500)]);
});

test('SMS: contacts already texted without internet are not texted again', async () => {
  const jobs = async (s: string) => (await one(`select count(*)::int n from sms_jobs where sos_id=$1 and status<>'sent'`, [s])).n;
  await as(KID, `select sos_start($1,'manual',0)`, [id(501)]);
  await as(KID, `select sos_sms_sent($1,$2)`, [id(501), ['+920000000001', '+920000000002', '+929999999999']]);
  await checks();
  assert.equal(await jobs(id(501)), 0);
  await as(KID, 'select sos_cancel($1)', [id(501)]);
});

test('removed app or revoked permission is reported once', async () => {
  await as(KID, 'select heartbeat(50,false)'); await as(KID, 'select heartbeat(50,false)');
  assert.equal((await one(`select count(*)::int n from events where kind='permission_off'`)).n, 1);
  await db.query(`update profiles set last_seen=now()-interval '2 hours' where id=$1`, [KID]);
  await checks(); await checks();
  assert.equal((await one(`select count(*)::int n from events where kind='offline'`)).n, 1);
});

test('at 18 the parent lock and location end', async () => {
  await db.query(`update profiles set birth_year=extract(year from now())::int-18 where id=$1`, [SIS]);
  await denied(as(MOM, `select set_controls($1,true,2,true)`, [SIS]));
  await denied(as(SIS, `select add_locations('[]')`));
});
