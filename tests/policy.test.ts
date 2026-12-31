import { brokenLink } from '../src/policy';
import { dueNotices, repeatPlan } from '../src/policy';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  nearest,
  outdated,
  unread,
  waitingFor,
  distance,
  gpsPlan,
  placeAt,
  normalizePhone,
  tripProgress,
} from '../src/policy';

const base = { trip: false, sos: false, locationOn: true, always: false, battery: 80, charging: false };
test('no trip means no GPS', () => assert.equal(gpsPlan(base), null));
test('no continuous GPS between trips (periodic heartbeat and on-demand take over)', () => {
  // The old "always on" every-few-minutes tracking is gone, so the battery lasts; the half-hour heartbeat and
  // the parent's on-demand request handle location between trips instead.
  assert.equal(gpsPlan({ ...base, always: true }), null);
  assert.equal(gpsPlan({ ...base, always: true, battery: 10 }), null);
  assert.equal(gpsPlan({ ...base, always: true, locationOn: false }), null);
});
test('knows the saved place', () => {
  const home = { name: 'Home', lat: 24.86, lng: 67.01, radius: 150 },
    school = { name: 'School', lat: 24.87, lng: 67.01, radius: 150 };
  assert.ok(Math.abs(distance(home, school) - 1112) < 5);
  assert.equal(placeAt({ lat: 24.8605, lng: 67.01, accuracy: 20 }, [school, home])?.name, 'Home');
  assert.equal(placeAt({ lat: 24.865, lng: 67.01, accuracy: 20 }, [school, home]), undefined);
  assert.equal(placeAt({ lat: 24.86, lng: 67.01, accuracy: 2000 }, [home]), undefined);
});
test('low battery makes a trip cheaper', () =>
  assert.ok(
    gpsPlan({ ...base, trip: true, battery: 15 })!.everySec > gpsPlan({ ...base, trip: true })!.everySec,
  ));
test('SOS always uses full accuracy, even with location off', () =>
  assert.equal(gpsPlan({ ...base, sos: true, locationOn: false, battery: 3 })?.accuracy, 'high'));
test('location off stops trip tracking', () =>
  assert.equal(gpsPlan({ ...base, trip: true, locationOn: false }), null));
test('Pakistani numbers', () => {
  assert.equal(normalizePhone('0300-1234567'), '+923001234567');
  assert.equal(normalizePhone('0092 300 1234567'), '+923001234567');
  assert.equal(normalizePhone('123'), null);
});
test('progress never reaches the end by itself', () =>
  assert.equal(
    tripProgress('2026-01-01T00:00:00Z', '2026-01-01T00:10:00Z', Date.parse('2026-01-01T09:00:00Z')),
    0.95,
  ));
test('a reply is news until it is read, and ends the waiting', () => {
  const at = (min: number) => new Date(Date.parse('2026-12-24T10:00:00Z') + min * 60_000).toISOString(),
    now = Date.parse(at(1.5));
  const m = (
    id: string,
    from_id: string,
    to_id: string | null,
    kind: 'text' | 'ask',
    body: string,
    min: number,
  ) => ({ id, from_id, to_id, kind, body, at: at(min) });
  const ask = m('1', 'mom', 'ali', 'ask', 'Beta, kahan ho?', 0),
    reply = m('2', 'ali', 'mom', 'text', 'Raste mein hoon', 1),
    all = m('3', 'ali', null, 'text', 'Salam', 0.5);
  assert.equal(waitingFor([ask], 'mom', 'ali', false, now), true);
  assert.equal(waitingFor([ask], 'mom', 'ali', true, now), false);
  assert.equal(waitingFor([reply, ask], 'mom', 'ali', false, now), false);
  assert.equal(waitingFor([ask], 'mom', 'ali', false, Date.parse(at(3))), false);
  assert.deepEqual(
    unread([ask, all, reply], 'mom', {}, now).map((x) => x.id),
    ['2', '3'],
  );
  assert.deepEqual(
    unread([ask, all, reply], 'mom', { ali: at(1) }, now).map((x) => x.id),
    ['3'],
  );
  assert.deepEqual(unread([ask, all, reply], 'mom', {}, now + 90_000_000), []);
  const p = (name: string, lat: number) => ({ id: name, name, lat, lng: 67, radius: 150 });
  assert.equal(nearest({ lat: 24.861, lng: 67 }, [p('School', 24.9), p('Ghar', 24.86)])?.name, 'Ghar');
});
test('asks only for places that are old and may be seen', () => {
  const now = Date.parse('2026-12-24T10:00:00Z'),
    c = (child_id: string, location_on = true, location_always = true) => ({
      child_id,
      location_on,
      location_always,
    });
  const l = (user_id: string, min: number) => ({ user_id, at: new Date(now - min * 60_000).toISOString() });
  assert.deepEqual(
    outdated(
      ['a', 'b', 'c', 'd', 'e'],
      [c('a'), c('b'), c('c', false), c('d', true, false), c('e')],
      [l('a', 1), l('b', 5), l('c', 9), l('d', 9)],
      now,
    ),
    ['b', 'e'],
  );
});

test('an iPhone without push shows each notice once, and no call that is over', () => {
  const notice = (id: number, kind: string, age_seconds: number) => ({
    id,
    kind,
    age_seconds,
    title: 't',
    body: 'b',
  });
  const shown = (pending: ReturnType<typeof notice>[], seen: number[] = [], background = 100) =>
    dueNotices(pending, new Set(seen), background).toShow.map((item) => item.id);
  assert.deepEqual(shown([notice(1, 'chat', 5), notice(2, 'alarm', 3)], [1]), [2]);
  assert.deepEqual(shown([notice(1, 'chat', 50)], [], 10), []); // it came while the app was open
  assert.deepEqual(shown([notice(1, 'call', 5), notice(2, 'call_end', 1), notice(3, 'chat', 1)]), [3]);
  assert.deepEqual(shown([notice(1, 'call_end', 9), notice(2, 'call', 1)]), [2]); // called again
  assert.deepEqual(shown([notice(1, 'call', 70), notice(2, 'locate', 1)]), []);
  assert.equal(dueNotices([notice(2, 'locate', 1)], new Set(), 9).needsSync, true);
  assert.equal(repeatPlan(notice(1, 'chat', 0)), null);
});

test('names the first broken link for alerts', () => {
  const fine = {
    secrets: true,
    server_answer: 200,
    server_error: null,
    token: true,
    waiting: 0,
    problem: null,
  };
  assert.equal(brokenLink(fine, false), null);
  assert.equal(brokenLink({ ...fine, secrets: false }, false)?.code, 'A');
  assert.equal(brokenLink({ ...fine, server_answer: 401 }, false)?.code, 'B 401');
  assert.equal(brokenLink({ ...fine, token: false }, false)?.where, 'phone');
  assert.equal(brokenLink({ ...fine, problem: 'InvalidCredentials' }, false)?.code, 'D InvalidCredentials');
  assert.equal(brokenLink({ ...fine, token: false }, true), null);
});
