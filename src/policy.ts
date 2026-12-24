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
