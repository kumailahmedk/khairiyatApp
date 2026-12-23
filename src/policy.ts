// Battery rules and small pure helpers. No React Native here, so it is easy to test.
export type PlanInput = { trip: boolean; sos: boolean; locationOn: boolean; crashLevel: number; battery: number; charging: boolean };
export type Gps = { accuracy: 'low' | 'balanced' | 'high'; everySec: number; meters: number; batchSec: number };
export type Plan = { gps: Gps | null; crash: number };

export function trackingPlan(i: PlanInput): Plan {
  // At home or school: GPS is off. Only place alerts (geofences) stay on; the system watches those cheaply.
  if (!i.trip && !i.sos) return { gps: null, crash: 0 };
  // In an emergency battery no longer matters.
  if (i.sos) return { gps: { accuracy: 'high', everySec: 10, meters: 0, batchSec: 0 }, crash: 0 };
  // Crash detection needs the app kept alive by the location service, so it follows location_on.
  if (!i.locationOn) return { gps: null, crash: 0 };
  const weak = !i.charging && i.battery <= 20;
  return {
    gps: weak ? { accuracy: 'low', everySec: 180, meters: 200, batchSec: 360 } : { accuracy: 'balanced', everySec: 45, meters: 75, batchSec: 120 },
    // Kept until 5%: a low battery is no reason to miss an accident.
    crash: !i.charging && i.battery <= 5 ? 0 : i.crashLevel,
  };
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

/** 0 at the start, stops at 0.95 until the arrival is confirmed. */
export function tripProgress(start: string, eta: string, now = Date.now()): number {
  const a = new Date(start).getTime(), b = new Date(eta).getTime();
  return Math.min(0.95, Math.max(0, (now - a) / Math.max(1, b - a)));
}
