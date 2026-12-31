// Runs the real migration in an in-memory Postgres and attacks it as a child would.
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { test, before } from 'node:test';
import assert from 'node:assert/strict';

const db = new PGlite();
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const MOM = id(1),
  KID = id(2),
  SIS = id(3),
  STRANGER = id(4),
  DAD = id(5);
const kidYear = new Date().getFullYear() - 13;
async function as(uid: string, sql: string, args: unknown[] = [], anon = false) {
  return db.transaction(async (tx) => {
    await tx.query(`select set_config('t.uid',$1,true), set_config('t.jwt',$2,true)`, [
      uid,
      JSON.stringify({ is_anonymous: anon }),
    ]);
    await tx.exec('set local role authenticated');
    return (await tx.query<any>(sql, args)).rows;
  });
}
const one = async (sql: string, a: unknown[] = []) => (await db.query<any>(sql, a)).rows[0];
const denied = (p: Promise<unknown>) =>
  assert.rejects(
    p,
    /parents only|permission denied|under 18|invalid|not in your family|children only|parent account|check constraint/,
  );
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
  for (const f of [
    '001_init',
    '003_sms',
    '005_background',
    '006_languages',
    '007_phone_can_detect',
    '008_location_any_time',
    '009_back_by',
    '011_watchers',
    '012_ask_when_back',
    '013_whatsapp',
    '014_reconnect',
    '015_calls_voice',
    '016_private_chat',
    '017_clear_group',
    '018_secret_word',
    '019_ring_when_closed',
    '020_iphone_without_push',
    '021_alert_health',
    '022_dead_token',
    '023_live_video',
    '025_video_message',
    '026_video_history',
    '027_video_thumb',
  ])
    await db.exec(readFileSync(`supabase/migrations/${f}.sql`, 'utf8'));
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
  const loc = (n: number) =>
    JSON.stringify([
      { id: id(n), lat: 24.8, lng: 67, accuracy: 10, reason: 'trip', at: new Date().toISOString() },
    ]);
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

test('a brother who joins later sees nothing from before, and nothing private', async () => {
  const [DAD2, KID2, BRO] = [id(21), id(22), id(23)];
  for (const u of [DAD2, KID2, BRO]) await db.query('insert into auth.users values ($1)', [u]);
  const f = id(800),
    old = (n: number) => `now() - interval '${n} hours'`;
  await db.exec(`insert into families(id, name) values ('${f}', 'F');
    insert into profiles(id, family_id, name, role, birth_year, created_at) values ('${DAD2}','${f}','Abu','parent',null,${old(9)}), ('${KID2}','${f}','Ali','child',2014,${old(8)});
    insert into messages(id, family_id, from_id, to_id, body, at) values ('${id(801)}','${f}','${DAD2}',null,'purana',${old(5)});`);
  await as(DAD2, `select send_message($1,null,'do log')`, [id(802)]); // the older app, two people
  assert.equal((await one('select to_id t from messages where id=$1', [id(802)])).t, KID2);
  await db.exec(
    `insert into profiles(id, family_id, name, role, birth_year, created_at) values ('${BRO}','${f}','Omar','child',2016,now())`,
  );
  const seen = async (u: string) => (await as(u, 'select id from messages')).length;
  assert.deepEqual([await seen(DAD2), await seen(KID2), await seen(BRO)], [2, 2, 0]);
  // the repair of what was stored before this change
  await db.exec(
    readFileSync('supabase/migrations/016_private_chat.sql', 'utf8').split('-- And nobody sees')[0],
  );
  assert.equal((await one('select to_id t from messages where id=$1', [id(801)])).t, KID2);
  await as(DAD2, `select send_message($1,null,'sab ko')`, [id(803)]);
  assert.deepEqual([await seen(KID2), await seen(BRO)], [3, 1]);
  await denied(as(KID2, 'select delete_message($1)', [id(803)]));
  await as(DAD2, 'select delete_message($1)', [id(803)]);
  assert.equal(await seen(BRO), 0);
  await as(BRO, `select send_message($1,null,'hi')`, [id(804)]);
  await denied(as(BRO, 'select clear_group()'));
  const others = (await one('select count(*)::int n from messages where family_id<>$1', [f])).n;
  await denied(as(BRO, 'select delete_message($1)', [id(804)]));
  assert.equal((await as(DAD2, 'select clear_group() n'))[0].n, 1);
  assert.deepEqual([await seen(DAD2), await seen(KID2), await seen(BRO)], [2, 2, 0]); // private ones stay
  assert.equal((await one('select count(*)::int n from messages where family_id<>$1', [f])).n, others);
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
  await checks();
  await checks();
  assert.equal((await one(`select count(*)::int n from events where kind='late'`)).n, 1);
  await as(KID, 'select end_trip()');
  await as(KID, 'select end_trip()');
  assert.equal((await one(`select count(*)::int n from events where kind='arrived'`)).n, 1);
});

test('crash: cancel is silent; no answer fires from the server, then contacts one by one until a parent answers', async () => {
  await as(MOM, `select set_contacts($1,$2)`, [
    KID,
    JSON.stringify([
      { name: 'Chacha', phone: '+920000000001' },
      { name: 'Khala', phone: '+920000000002' },
    ]),
  ]);
  const sms = async () =>
    (await one(`select count(*)::int n from notifications where phone is not null and kind<>'whatsapp'`)).n;
  await as(KID, `select sos_start($1,'crash',15,24.8,67,5.1)`, [id(400)]);
  await as(KID, 'select sos_cancel($1)', [id(400)]);
  await checks();
  assert.equal(await one(`select 1 from events where kind='sos_crash'`), undefined);

  await as(KID, `select sos_start($1,'crash',15,24.8,67,5.1)`, [id(401)]);
  await as(KID, `select sos_start($1,'crash',15,24.8,67,5.1)`, [id(401)]);
  await checks();
  assert.equal(await sms(), 0);
  await db.query(`update sos set fire_at=now() where id=$1`, [id(401)]);
  await checks();
  assert.equal(await sms(), 1);
  assert.equal(
    (
      await one(
        `select count(*)::int n from notifications where kind in ('sos','alarm') and user_id is not null`,
      )
    ).n,
    2,
  );
  await db.query(`update sos set next_at=now() where status='active'`);
  await checks();
  assert.equal(await sms(), 2);
  await denied(as(KID, 'select sos_ack($1)', [id(401)]));
  await as(MOM, 'select sos_ack($1)', [id(401)]);
  assert.equal((await one('select status s from sos where id=$1', [id(401)])).s, 'acked');
});

test('SMS: SIM first, Twilio only when the phone does not send', async () => {
  const twilio = async () =>
    (await one(`select count(*)::int n from notifications where phone is not null and kind<>'whatsapp'`)).n;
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
  await checks();
  await checks();
  assert.equal(await twilio(), start + 1); // phone was silent
  await denied(as(KID, 'select sms_by_server($1)', [job.id]));
  await as(KID, 'select sos_cancel($1)', [id(500)]);
});

test('SMS: contacts already texted without internet are not texted again', async () => {
  const jobs = async (s: string) =>
    (await one(`select count(*)::int n from sms_jobs where sos_id=$1 and status<>'sent'`, [s])).n;
  await as(KID, `select sos_start($1,'manual',0)`, [id(501)]);
  await as(KID, `select sos_sms_sent($1,$2)`, [id(501), ['+920000000001', '+920000000002', '+929999999999']]);
  await checks();
  assert.equal(await jobs(id(501)), 0);
  await as(KID, 'select sos_cancel($1)', [id(501)]);
});

test('background setting is parent-only, and an SOS follows the phone', async () => {
  await denied(as(KID, 'select set_crash_always($1,true)', [KID]));
  await as(MOM, 'select set_crash_always($1,true)', [KID]);
  assert.equal((await as(KID, 'select crash_always c from controls'))[0].c, true);
  await as(KID, `select sos_start($1,'manual',0,1,1)`, [id(600)]);
  await as(KID, 'select add_locations($1)', [
    JSON.stringify([
      { id: id(601), lat: 24.9, lng: 67.1, accuracy: 5, reason: 'sos', at: new Date().toISOString() },
    ]),
  ]);
  assert.equal((await one('select lat from sos where id=$1', [id(600)])).lat, 24.9);
  await as(KID, 'select sos_cancel($1)', [id(600)]);
});

test('each person gets alerts in their own language', async () => {
  await as(MOM, `select set_lang('ur')`);
  await as(DAD, `select set_lang('ro')`);
  await as(SIS, `select set_lang('en')`);
  await denied(as(KID, `select set_lang('xx')`));
  await denied(as(KID, `select tell($1,array['a','b','c'],array['a','b','c'],'chat')`, [MOM]));
  await db.query('delete from notifications');
  await as(KID, `select start_trip($1,'School',20)`, [id(700)]);
  await as(KID, 'select end_trip()');
  await as(KID, `select sos_start($1,'manual',0,24.8,67)`, [id(701)]);
  await as(KID, 'select set_sms_ok(false)');
  await checks();
  const of = async (u: string) =>
    (await db.query<any>('select title from notifications where user_id=$1 order by id', [u])).rows.map(
      (r) => r.title,
    );
  assert.deepEqual(await of(MOM), ['Ali راستے میں ہے', 'Ali پہنچ گیا', 'Ali کو مدد چاہیے!']);
  assert.deepEqual(await of(DAD), ['Ali raste mein hai', 'Ali pohanch gaya', 'Ali ko madad chahiye!']);
  assert.match(
    (await one(`select body from notifications where phone is not null and kind<>'whatsapp'`)).body,
    /^Ali کو مدد چاہیے! https:\/\/maps\.google\.com\/\?q=24\.8,67 15, 1122$/,
  );
  await as(KID, 'select sos_cancel($1)', [id(701)]);
  assert.equal(
    (await one(`select count(*)::int n from notifications where title is null or body is null`)).n,
    0,
  );
});

test('several children: each has a latest location, and locate is parent-only', async () => {
  await db.query('delete from locations');
  const at = (m: number) => new Date(Date.now() - m * 60000).toISOString();
  const loc = (n: number, lat: number, m: number) => ({
    id: id(n),
    lat,
    lng: 67,
    accuracy: 30,
    reason: 'always',
    at: at(m),
  });
  await as(KID, 'select add_locations($1)', [
    JSON.stringify([loc(800, 24.1, 10), loc(801, 24.2, 1), loc(802, 24.3, 5)]),
  ]);
  await as(SIS, 'select add_locations($1)', [JSON.stringify([loc(803, 25, 20)])]);
  const seen = async (u: string) =>
    (await as(u, 'select lat from latest_locations() order by lat')).map((r) => r.lat);
  assert.deepEqual([await seen(MOM), await seen(KID), await seen(STRANGER)], [[24.2, 25], [24.2], []]);
  assert.ok((await as(MOM, 'select distinct user_id from latest_events()')).length >= 2);
  assert.equal((await as(STRANGER, 'select * from latest_events() where user_id=$1', [KID])).length, 0);
  assert.equal((await as(MOM, 'select locate($1) x', [KID]))[0].x, true);
  assert.equal((await as(DAD, 'select locate($1) x', [KID]))[0].x, false);
  await denied(as(SIS, 'select locate($1)', [KID]));
  await denied(as(KID, 'select set_location_always($1,false)', [KID]));
  await as(MOM, 'select set_location_always($1,false)', [KID]);
  assert.equal((await as(KID, 'select location_always x from controls'))[0].x, false);
});

test('time to be back: told once when late, ends by itself at home', async () => {
  const n = async (k: string) =>
    (await one(`select count(*)::int n from events where kind=$1 and user_id=$2`, [k, KID])).n;
  const st = async (i: number) => (await one('select status s from outings where id=$1', [id(i)])).s;
  await db.query('delete from notifications');
  await as(KID, `select go_out($1,'Dost',20,150)`, [id(900)]);
  await as(KID, `select go_out($1,'Dost',20,150)`, [id(900)]);
  const got = (await db.query<any>(`select user_id, title, body from notifications order by id`)).rows;
  assert.equal(got.length, 2);
  assert.equal(got.find((r) => r.user_id === DAD).body, 'Wapsi 2 ghante 30 minute mein');
  assert.equal((await as(MOM, 'select * from outings')).length, 1);
  assert.equal((await as(SIS, 'select * from outings')).length, 0);
  await denied(as(KID, `update outings set back_at=now()+interval '9 hours'`));
  await denied(as(KID, 'select check_outings()'));
  await db.query('select check_outings()');
  assert.equal(await n('not_back'), 0);
  await db.query(`update outings set back_at=now()-interval '6 minutes'`);
  await db.query('select check_outings()');
  await db.query('select check_outings()');
  assert.equal(await n('not_back'), 1);
  await as(KID, 'select outing_more(30)');
  await db.query('select check_outings()');
  assert.equal(await n('not_back'), 1);
  // arriving at the friend's does not end it, arriving home does
  await as(KID, 'select end_trip()');
  assert.equal(await st(900), 'out');
  await as(KID, `select start_trip($1,'Ghar',30)`, [id(901)]);
  await as(KID, 'select end_trip()');
  assert.equal(await st(900), 'back');
  await as(KID, `select go_out($1,'Homework club',20,60)`, [id(902)]);
  await as(KID, 'select end_trip()');
  assert.equal(await st(902), 'out');
  await as(KID, 'select outing_back()');
  assert.equal(await st(902), 'back');
});

test('a parent can let a sibling watch, and only watch', async () => {
  const locs = async (u: string) => (await as(u, 'select * from locations where user_id=$1', [KID])).length;
  assert.equal(await locs(SIS), 0);
  await denied(as(SIS, 'select set_watchers($1,$2)', [KID, [SIS]]));
  await denied(as(KID, 'select set_watchers($1,$2)', [SIS, [KID]]));
  await denied(as(MOM, 'select set_watchers($1,$2)', [KID, [STRANGER]]));
  await as(MOM, 'select set_watchers($1,$2)', [KID, [SIS]]);
  assert.ok((await locs(SIS)) > 0);
  assert.equal((await as(KID, 'select * from locations where user_id=$1', [SIS])).length, 0); // one way only
  assert.equal((await as(SIS, 'select * from contacts')).length, 0);
  await denied(as(SIS, 'select set_controls($1,false,0,false)', [KID]));
  await denied(as(SIS, 'select set_crash_always($1,true)', [KID]));
  await db.query(`update controls set locate_at=null`);
  assert.equal((await as(SIS, 'select locate($1) x', [KID]))[0].x, true);

  await db.query('delete from notifications');
  await as(KID, `select sos_start($1,'manual',0)`, [id(950)]);
  assert.ok(await one('select 1 from notifications where user_id=$1 and urgent', [SIS]));
  await denied(as(SIS, 'select sos_ack($1)', [id(950)])); // would stop the SMS
  // a grown-up relative joins as helper, sees nothing until chosen, and may answer
  const AUNT = id(9);
  await db.query('insert into auth.users values ($1)', [AUNT]);
  await as(AUNT, `select join_family($1,'Khala')`, [await invite('helper')]);
  assert.equal(await locs(AUNT), 0);
  await denied(as(AUNT, `select create_invite('child')`));
  await as(AUNT, 'select sos_ack($1)', [id(950)]);
  assert.equal((await one('select status s from sos where id=$1', [id(950)])).s, 'active');
  await as(MOM, 'select set_watchers($1,$2)', [KID, [AUNT]]);
  assert.equal(await locs(SIS), 0);
  await as(AUNT, 'select sos_ack($1)', [id(950)]);
  assert.equal((await one('select status s from sos where id=$1', [id(950)])).s, 'acked');
  await as(KID, 'select sos_cancel($1)', [id(950)]);
  await as(MOM, 'select remove_helper($1)', [AUNT]);
  assert.equal(await locs(AUNT), 0);
});

test('parent asks when; the answer sets the timer', async () => {
  await db.query(`update outings set status='ended'`);
  await db.query('delete from notifications');
  assert.equal((await as(MOM, 'select ask_back($1) a', [KID]))[0].a, true);
  assert.equal((await as(DAD, 'select ask_back($1) a', [KID]))[0].a, false);
  await denied(as(SIS, 'select ask_back($1)', [KID]));
  for (let i = 0; i < 2; i++) await as(KID, `select set_back($1,'Bahar',60,$2,'1 ghanta')`, [id(970), MOM]);
  assert.equal((await as(MOM, `select * from messages where body='1 ghanta'`)).length, 1);
  await as(KID, `select set_back($1,'Bahar',120)`, [id(971)]);
  const o = (
    await db.query<any>(
      `select *, back_at > now() + interval '119 minutes' as two from outings where user_id=$1 and status='out'`,
      [KID],
    )
  ).rows;
  assert.equal(o.length, 1);
  assert.equal(o[0].two, true);
  await db.query(`update outings set back_at=now()-interval '6 minutes' where status='out'`);
  await db.query('delete from notifications');
  await db.query('select check_outings()');
  const who = (await db.query<any>('select user_id from notifications')).rows.map((x) => x.user_id).sort();
  assert.deepEqual(who, [MOM, KID, DAD]); // both sides
  await as(KID, 'select outing_back()');
});

test('each emergency contact gets WhatsApp too, also when the SIM works', async () => {
  await db.query('delete from notifications');
  await as(KID, 'select set_sms_ok(true)');
  await as(KID, `select sos_start($1,'manual',0,24.8,67)`, [id(980)]);
  await checks();
  const w = (await db.query<any>(`select phone, body from notifications where kind='whatsapp'`)).rows;
  assert.equal(w.length, 1);
  assert.equal(w[0].phone, '+920000000001');
  assert.match(w[0].body, /maps\.google/);
  await as(KID, 'select sos_cancel($1)', [id(980)]);
});

test('removed app or revoked permission is reported once', async () => {
  await as(KID, 'select heartbeat(50,false)');
  await as(KID, 'select heartbeat(50,false)');
  assert.equal((await one(`select count(*)::int n from events where kind='permission_off'`)).n, 1);
  await db.query(`update profiles set last_seen=now()-interval '2 hours' where id=$1`, [KID]);
  await checks();
  await checks();
  assert.equal((await one(`select count(*)::int n from events where kind='offline'`)).n, 1);
});

test('at 18 the parent lock and location end', async () => {
  await db.query(`update profiles set birth_year=extract(year from now())::int-18 where id=$1`, [SIS]);
  await denied(as(MOM, `select set_controls($1,true,2,true)`, [SIS]));
  await denied(as(SIS, `select add_locations('[]')`));
});

test('calls: only the two people, only in one family', async () => {
  const C1 = id(901),
    C2 = id(902);
  await denied(as(STRANGER, `select call_start($1,$2,'o')`, [C1, KID]));
  await as(MOM, `select call_start($1,$2,'offer')`, [C1, KID]);
  assert.equal((await as(KID, 'select * from my_calls()'))[0].offer, 'offer');
  assert.equal((await as(SIS, 'select * from calls')).length, 0);
  assert.equal(
    (await one(`select kind k from notifications where user_id=$1 order by id desc limit 1`, [KID])).k,
    'call',
  );
  assert.equal((await as(SIS, `select call_answer($1,'x') a`, [C1]))[0].a, false);
  assert.equal((await as(KID, `select call_answer($1,'ans') a`, [C1]))[0].a, true);
  assert.deepEqual((await as(MOM, 'select status, answer from calls where id=$1', [C1]))[0], {
    status: 'active',
    answer: 'ans',
  });
  await as(SIS, 'select call_end($1)', [C1]);
  assert.equal((await one('select status s from calls where id=$1', [C1])).s, 'active');
  await as(KID, 'select call_end($1)', [C1]);
  assert.equal((await one('select status s from calls where id=$1', [C1])).s, 'ended');
  await as(KID, `select call_start($1,$2,'o')`, [C2, MOM]);
  await as(KID, 'select call_end($1)', [C2]);
  assert.match(
    (await one(`select title t from notifications where user_id=$1 order by id desc limit 1`, [MOM])).t,
    /issed|مسڈ/,
  );
  await denied(as(KID, `update calls set status='active'`));
});

test('a voice reaches the parents and nobody else', async () => {
  const S = id(910);
  await as(KID, `select sos_start($1,'manual',10,null,null,null)`, [S]);
  await denied(as(SIS, `select voice_add($1,'AAAA')`, [S]));
  await as(KID, 'select sos_fire($1)', [S]);
  assert.equal(
    (await one(`select kind k from notifications where user_id=$1 order by id desc limit 1`, [MOM])).k,
    'alarm',
  );
  await as(KID, `select voice_add($1,'AAAA')`, [S]);
  assert.equal((await as(MOM, 'select voice_get($1) v', [S]))[0].v, 'AAAA');
  assert.ok((await as(MOM, 'select voice_at v from sos where id=$1', [S]))[0].v);
  assert.equal((await as(STRANGER, 'select voice_get($1) v', [S]))[0].v, null);
  await denied(as(MOM, 'select * from voices'));
  await as(KID, 'select sos_cancel($1)', [S]);
});

test('phone numbers: own, or set by a parent', async () => {
  await as(MOM, `select set_phone($1,'+923001234567')`, [KID]);
  assert.equal((await as(KID, 'select phone p from profiles where id=$1', [KID]))[0].p, '+923001234567');
  await denied(as(KID, `select set_phone($1,'+923001234567')`, [MOM]));
  await denied(as(STRANGER, `select set_phone($1,'')`, [KID]));
  await denied(as(MOM, `select set_phone($1,'0300')`, [KID]));
});

test('the secret word alerts parents, and the child sees nothing', async () => {
  await denied(as(KID, `select set_secret_word($1,'patang')`, [KID]));
  await denied(as(KID, 'select get_secret_word($1)', [KID]));
  await as(MOM, `select set_secret_word($1,' Neeli Patang-7 ')`, [KID]);
  assert.equal((await as(MOM, 'select get_secret_word($1) w', [KID]))[0].w, 'neeli patang 7');
  await denied(as(KID, 'select * from secret_words'));
  const list = async () => (await db.query<any>('select * from sos where silent order by created_at')).rows;
  let last = (await one('select coalesce(max(id),0)::int m from notifications')).m;
  const told = async (u: string) =>
    (await db.query<any>('select kind, title from notifications where user_id=$1 and id>$2', [u, last])).rows;
  await as(KID, `select send_message($1,$2,'neeli patang 77')`, [id(950), MOM]);
  assert.equal((await list()).length, 0);
  await as(MOM, `select send_message($1,$2,'neeli patang 7')`, [id(951), KID]);
  assert.equal((await list()).length, 0); // only the child can
  last = (await one('select max(id)::int m from notifications')).m;
  await as(KID, `select send_message($1,$2,'Ammi, NEELI patang 7!')`, [id(952), DAD]);
  await as(KID, `select send_message($1,$2,'neeli patang 7')`, [id(953), DAD]); // twice is still one alert
  const [s] = await list();
  assert.equal((await list()).length, 1);
  assert.equal(s.status, 'active');
  assert.ok((await told(MOM)).some((n) => n.kind === 'alarm'));
  assert.ok((await told(DAD)).some((n) => n.kind === 'alarm'));
  assert.deepEqual(
    (await told(KID)).map((n) => n.kind),
    ['locate'],
  );
  assert.equal((await as(KID, 'select * from sos where id=$1', [s.id])).length, 0);
  assert.equal((await as(KID, `select * from events where kind='sos_silent'`)).length, 0);
  assert.equal((await as(MOM, 'select * from sos where id=$1', [s.id])).length, 1);
  assert.equal((await as(KID, 'select my_silent() q'))[0].q, true);
  await db.query(`update sos set next_at = now() where id=$1`, [s.id]);
  await checks();
  assert.ok((await one('select count(*)::int n from sms_jobs where sos_id=$1', [s.id])).n > 0);
  assert.equal((await as(KID, 'select * from claim_sms()')).length, 0); // nothing from the child's own SIM
  await as(MOM, 'select sos_ack($1)', [s.id]);
  assert.ok((await told(DAD)).some((n) => n.kind === 'sos'));
  assert.ok(!(await told(KID)).some((n) => !['locate', 'sms'].includes(n.kind)));
  await denied(as(KID, 'select sos_close($1)', [s.id]));
  await as(MOM, 'select sos_close($1)', [s.id]);
  assert.equal((await as(KID, 'select my_silent() q'))[0].q, false);
});

test('the siren test comes later, and the sender knows which phones ring', async () => {
  assert.equal((await as(MOM, 'select test_siren() known'))[0].known, false); // no push token yet
  await as(MOM, `select set_push_token('ExponentPushToken[new]', true)`);
  await as(DAD, `select set_push_token('ExponentPushToken[old]')`); // an older app
  await db.exec('update notifications set sent_at = now() where sent_at is null');
  assert.equal((await as(MOM, 'select test_siren() known'))[0].known, true);
  assert.equal((await db.query('select * from claim_notifications()')).rows.length, 0); // not yet
  await db.query(`update notifications set send_after = now() where user_id = $1 and sent_at is null`, [MOM]);
  await db.query(`insert into notifications(user_id, title, body, kind) values ($1, 'a', 'b', 'alarm')`, [
    DAD,
  ]);
  const claimed = (await db.query<any>('select token, kind, rings from claim_notifications() order by token'))
    .rows;
  assert.deepEqual(
    claimed.map((row) => [row.token, row.kind, row.rings]),
    [
      ['ExponentPushToken[new]', 'alarm', true],
      ['ExponentPushToken[old]', 'alarm', false],
    ],
  );
  await denied(as(MOM, 'select * from claim_notifications()'));
});

test('an iPhone without push reads only its own notices', async () => {
  await db.query('delete from push_tokens where user_id = $1', [MOM]);
  await db.query('delete from notifications where user_id = $1', [MOM]);
  assert.equal((await as(MOM, 'select test_siren(true) known'))[0].known, true);
  const pending = async (user: string) => as(user, 'select * from my_pending()');
  assert.ok(
    !(await pending(MOM)).some((row) => row.title.startsWith('Test') || row.title.startsWith('ٹیسٹ')),
  );
  await db.query(`update notifications set send_after = now() where user_id = $1 and sent_at is null`, [MOM]);
  const [last] = (await pending(MOM)).slice(-1);
  assert.equal(last.kind, 'alarm');
  assert.ok(!(await pending(KID)).some((row) => row.id === last.id));
  await db.query(`update notifications set send_after = now() - interval '3 minutes' where id = $1`, [
    last.id,
  ]);
  assert.ok(!(await pending(MOM)).some((row) => row.id === last.id));
});

test('alert health tells the reason, only about the own phone', async () => {
  await as(MOM, `select set_push_token('ExponentPushToken[m]', true)`);
  const health = async (user: string) => (await as(user, 'select alert_health() h'))[0].h;
  assert.deepEqual([(await health(MOM)).token, (await health(MOM)).secrets], [true, false]);
  const { id: noticeId } = await one(
    `insert into notifications(user_id, title, body, kind, sent_at) values ($1, 'a', 'b', 'chat', now()) returning id`,
    [MOM],
  );
  await db.query(`select note_problem($1, 'InvalidCredentials: x')`, [noticeId]);
  assert.equal((await health(MOM)).problem, 'InvalidCredentials: x');
  assert.equal((await health(KID)).problem, null);
  await denied(as(MOM, `select note_problem(1, 'x')`));
});

test('a dead address is remembered until the phone brings a new one', async () => {
  await as(MOM, `select set_push_token('ExponentPushToken[m]', true)`);
  const isDead = async () => (await as(MOM, 'select my_token_is_dead() d'))[0].d;
  const sent = async (when: string) =>
    (
      await one(
        `insert into notifications(user_id, title, body, kind, sent_at) values ($1,'a','b','chat',${when}) returning id`,
        [MOM],
      )
    ).id;
  const refuse = (noticeId: number) =>
    db.query(`select note_problem($1, 'DeviceNotRegistered: gone')`, [noticeId]);
  await refuse(await sent(`now() - interval '1 hour'`)); // about the old address
  assert.equal(await isDead(), false);
  await refuse(await sent(`now() + interval '1 second'`));
  assert.equal(await isDead(), true);
  assert.equal((await as(MOM, 'select alert_health() h'))[0].h.token, false);
  await as(MOM, `select set_push_token('ExponentPushToken[m]', true)`); // Expo keeps its own name for the phone
  assert.equal(await isDead(), false);
});

// Last, because the child's id changes.
test('a child who lost the app comes back as the same child', async () => {
  const NEW = id(12),
    OTHER = id(13);
  for (const u of [NEW, OTHER]) await db.query('insert into auth.users values ($1)', [u]);
  await denied(as(KID, 'select create_reconnect($1)', [KID]));
  await denied(as(STRANGER, 'select create_reconnect($1)', [KID]));
  await as(MOM, 'select set_controls($1,true,3,true)', [KID]);
  const count = async (u: string) => ({
    c: (await one('select count(*)::int n from contacts where child_id=$1', [u])).n,
    m: (await one('select count(*)::int n from messages where $1 in (from_id,to_id)', [u])).n,
    e: (await one('select count(*)::int n from events where user_id=$1', [u])).n,
  });
  const before = await count(KID);
  assert.ok(before.c > 0 && before.m > 0 && before.e > 0);
  const code = (await as(MOM, 'select create_reconnect($1) c', [KID]))[0].c;
  assert.equal((await as(NEW, 'select reconnect($1) x', [await invite('child')], true))[0].x, false); // an ordinary code
  assert.equal((await as(NEW, 'select reconnect($1) x', [code], true))[0].x, true);
  assert.equal((await as(OTHER, 'select reconnect($1) x', [code], true))[0].x, false); // once only
  const after = await count(NEW);
  assert.deepEqual({ ...after, e: after.e - 1 }, before);
  assert.equal((await as(NEW, 'select crash_level l from controls'))[0].l, 3);
  assert.equal((await as(MOM, `select * from profiles where name='Ali'`)).length, 1);
  assert.equal((await as(KID, 'select * from profiles')).length, 0); // the old phone sees nothing
  await denied(as(NEW, 'select set_controls($1,false,0,false)', [NEW]));
  assert.equal((await one('select phone p from profiles where id=$1', [NEW])).p, '+923001234567');
  assert.equal((await one('select word w from secret_words where child_id=$1', [NEW])).w, 'neeli patang 7');
});
