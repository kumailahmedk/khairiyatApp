import { test } from 'node:test';
import assert from 'node:assert/strict';
import { distance, gpsPlan, placeAt, normalizePhone, tripProgress } from '../src/policy';

const base = { trip: false, sos: false, locationOn: true, always: false, battery: 80, charging: false };
test('no trip means no GPS', () => assert.equal(gpsPlan(base), null));
test('always on: cheap between trips, cheaper when the battery is low', () => {
  const p = gpsPlan({ ...base, always: true })!, w = gpsPlan({ ...base, always: true, battery: 10 })!;
  assert.deepEqual([p.accuracy, p.everySec, w.everySec], ['balanced', 300, 900]);
  assert.equal(gpsPlan({ ...base, always: true, locationOn: false }), null);
});
test('knows the saved place', () => {
  const home = { name: 'Home', lat: 24.86, lng: 67.01, radius: 150 }, school = { name: 'School', lat: 24.87, lng: 67.01, radius: 150 };
  assert.ok(Math.abs(distance(home, school) - 1112) < 5);
  assert.equal(placeAt({ lat: 24.8605, lng: 67.01, accuracy: 20 }, [school, home])?.name, 'Home');
  assert.equal(placeAt({ lat: 24.865, lng: 67.01, accuracy: 20 }, [school, home]), undefined);
  assert.equal(placeAt({ lat: 24.86, lng: 67.01, accuracy: 2000 }, [home]), undefined);
});
test('low battery makes a trip cheaper', () =>
  assert.ok(gpsPlan({ ...base, trip: true, battery: 15 })!.everySec > gpsPlan({ ...base, trip: true })!.everySec));
test('SOS always uses full accuracy, even with location off', () =>
  assert.equal(gpsPlan({ ...base, sos: true, locationOn: false, battery: 3 })?.accuracy, 'high'));
test('location off stops trip tracking', () => assert.equal(gpsPlan({ ...base, trip: true, locationOn: false }), null));
test('Pakistani numbers', () => {
  assert.equal(normalizePhone('0300-1234567'), '+923001234567');
  assert.equal(normalizePhone('0092 300 1234567'), '+923001234567');
  assert.equal(normalizePhone('123'), null);
});
test('progress never reaches the end by itself', () => assert.equal(tripProgress('2026-01-01T00:00:00Z', '2026-01-01T00:10:00Z', Date.parse('2026-01-01T09:00:00Z')), 0.95));
