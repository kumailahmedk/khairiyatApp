import { test } from 'node:test';
import assert from 'node:assert/strict';
import { trackingPlan, normalizePhone, tripProgress } from '../src/policy';

const base = { trip: false, sos: false, locationOn: true, crashLevel: 2, battery: 80, charging: false };
test('no trip means no GPS and no motion sensor', () => assert.deepEqual(trackingPlan(base), { gps: null, crash: 0 }));
test('low battery makes a trip cheaper but keeps crash detection', () => {
  const full = trackingPlan({ ...base, trip: true }), low = trackingPlan({ ...base, trip: true, battery: 15 });
  assert.ok(low.gps!.everySec > full.gps!.everySec);
  assert.equal(low.crash, 2);
});
test('SOS always uses full accuracy, even with location off', () =>
  assert.equal(trackingPlan({ ...base, sos: true, locationOn: false, battery: 3 }).gps?.accuracy, 'high'));
test('location off stops trip tracking', () => assert.equal(trackingPlan({ ...base, trip: true, locationOn: false }).gps, null));
test('Pakistani numbers', () => {
  assert.equal(normalizePhone('0300-1234567'), '+923001234567');
  assert.equal(normalizePhone('0092 300 1234567'), '+923001234567');
  assert.equal(normalizePhone('123'), null);
});
test('progress never reaches the end by itself', () => assert.equal(tripProgress('2026-01-01T00:00:00Z', '2026-01-01T00:10:00Z', Date.parse('2026-01-01T09:00:00Z')), 0.95));
