import type { Msg, Place } from './types';
// Battery rules and small pure helpers. No React Native here, so it is easy to test.
export type PlanInput = { trip: boolean; sos: boolean; locationOn: boolean; always: boolean; battery: number; charging: boolean };
export type Gps = { accuracy: 'low' | 'balanced' | 'high'; everySec: number; meters: number; batchSec: number };

/** When GPS runs. Accident detection is separate: the Android service in modules/crash-detector decides that. */
export function gpsPlan(i: PlanInput): Gps | null {
  // In an emergency battery no longer matters.
  if (i.sos) return { accuracy: 'high', everySec: 10, meters: 0, batchSec: 0 };
  if (!i.locationOn) return null;
  const weak = !i.charging && i.battery <= 20;
  // Between trips a rough position (Wi-Fi and mobile network) every few minutes is enough and costs little.
  if (!i.trip) return i.always ? { accuracy: 'balanced', everySec: weak ? 900 : 300, meters: 0, batchSec: 0 } : null;
  return weak
    ? { accuracy: 'low', everySec: 180, meters: 200, batchSec: 360 }
    : { accuracy: 'balanced', everySec: 45, meters: 75, batchSec: 120 };
}

/** 0300 1234567 → +923001234567. Returns null when it is not a phone number. */
export function normalizePhone(raw: string): string | null {
  let p = raw.replace(/[\s()-]/g, '');
  if (p.startsWith('00')) p = '+' + p.slice(2);
  else if (p.startsWith('0')) p = '+92' + p.slice(1);
  else if (p.startsWith('92')) p = '+' + p;
  return /^\+[1-9]\d{7,14}$/.test(p) ? p : null;
}

export function minutesLeft(eta: string, now = Date.now()): number {
  return Math.ceil((new Date(eta).getTime() - now) / 60000);
}

export const isHome = (n: string) => /(^|\s)(home|ghar)(\s|$)|گھر/i.test(n);

/** 0 at the start, stops at 0.95 until the arrival is confirmed. */
export function tripProgress(start: string, eta: string, now = Date.now()): number {
  const a = new Date(start).getTime(), b = new Date(eta).getTime();
  return Math.min(0.95, Math.max(0, (now - a) / Math.max(1, b - a)));
}

/** Metres between two points. */
export function distance(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const r = Math.PI / 180, x = (b.lng - a.lng) * r * Math.cos(((a.lat + b.lat) / 2) * r), y = (b.lat - a.lat) * r;
  return Math.sqrt(x * x + y * y) * 6371000;
}
/** The saved place someone is at, if any. A very rough position does not count. */
export function placeAt<P extends { lat: number; lng: number; radius: number }>(loc: { lat: number; lng: number; accuracy?: number | null }, places: P[]): P | undefined {
  if ((loc.accuracy ?? 0) > 500) return undefined;
  return places.map((p) => ({ p, d: distance(loc, p) })).filter(({ p, d }) => d <= p.radius + Math.min(loc.accuracy ?? 0, 100)).sort((x, y) => x.d - y.d)[0]?.p;
}

/** Which conversation a message belongs to: the other person's id, or "all" for the whole family. */
export const talkOf = (m: Msg, me: string) => (!m.to_id ? 'all' : m.from_id === me ? m.to_id : m.from_id);
/** Messages from others that this person has not read yet, newest first. After a day they are no longer news. */
export const unread = (list: Msg[], me: string, seen: Record<string, string>, now: number) =>
  list.filter((m) => m.kind === 'text' && m.from_id !== me && now - Date.parse(m.at) < 86_400_000 && Date.parse(m.at) > Date.parse(seen[talkOf(m, me)] ?? '1970-01-01T00:00:00Z'))
    .sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
/** True for 2 minutes after a question, or until the child has answered it. */
export const waitingFor = (list: Msg[], me: string, child: string, back: boolean, now: number) => {
  const q = list.filter((m) => m.kind === 'ask' && m.from_id === me && m.to_id === child && (m.body === 'back') === back).sort((a, b) => Date.parse(b.at) - Date.parse(a.at))[0];
  return !!q && now - Date.parse(q.at) < 120_000 && !list.some((m) => m.from_id === child && (m.to_id === me || !m.to_id) && Date.parse(m.at) > Date.parse(q.at));
};
/** The closest saved place, for when there is no address. */
export function nearest(at: { lat: number; lng: number }, places: Place[]): { name: string; meters: number } | undefined {
  return places.map((p) => ({ name: p.name, meters: distance(at, p) })).sort((a, b) => a.meters - b.meters)[0];
}
/** Children whose place a parent is looking at, but which is more than 2 minutes old. */
export const outdated = (kids: string[], controls: { child_id: string; location_on: boolean; location_always?: boolean }[], locations: { user_id: string; at: string }[], now: number) =>
  kids.filter((id) => { const c = controls.find((x) => x.child_id === id), l = locations.find((x) => x.user_id === id);
    return !!c?.location_on && c.location_always !== false && (!l || now - Date.parse(l.at) > 120_000); });
