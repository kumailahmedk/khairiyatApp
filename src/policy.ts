import type { Message, Place } from './types';
// Battery rules and small pure helpers. No React Native here, so it is easy to test.
export type PlanInput = {
  trip: boolean;
  sos: boolean;
  locationOn: boolean;
  always: boolean;
  battery: number;
  charging: boolean;
};
export type GpsPlan = {
  accuracy: 'low' | 'balanced' | 'high';
  everySec: number;
  meters: number;
  batchSec: number;
};

/** When GPS runs. Accident detection is separate: the Android service in modules/crash-detector decides that. */
export function gpsPlan(input: PlanInput): GpsPlan | null {
  // In an emergency battery no longer matters.
  if (input.sos) return { accuracy: 'high', everySec: 10, meters: 0, batchSec: 0 };
  if (!input.locationOn) return null;
  const weak = !input.charging && input.battery <= 20;
  // On ordinary days the GPS is not kept running at all — that is what drained the battery. The position is sent
  // every half hour by the background heartbeat, and at once whenever a parent asks for it. Continuous tracking
  // runs only during an active trip or an emergency.
  if (!input.trip) return null;
  return weak
    ? { accuracy: 'low', everySec: 180, meters: 200, batchSec: 360 }
    : { accuracy: 'balanced', everySec: 45, meters: 75, batchSec: 120 };
}

/** 0300 1234567 → +923001234567. Returns null when it is not a phone number. */
export function normalizePhone(typedNumber: string): string | null {
  let phone = typedNumber.replace(/[\s()-]/g, '');
  if (phone.startsWith('00')) phone = '+' + phone.slice(2);
  else if (phone.startsWith('0')) phone = '+92' + phone.slice(1);
  else if (phone.startsWith('92')) phone = '+' + phone;
  return /^\+[1-9]\d{7,14}$/.test(phone) ? phone : null;
}

export function minutesLeft(arrivalTime: string, now = Date.now()): number {
  return Math.ceil((new Date(arrivalTime).getTime() - now) / 60000);
}

export const isHome = (placeName: string) => /(^|\s)(home|ghar)(\s|$)|گھر/i.test(placeName);

/** 0 at the start, stops at 0.95 until the arrival is confirmed. */
export function tripProgress(start: string, arrivalTime: string, now = Date.now()): number {
  const startTime = new Date(start).getTime();
  const endTime = new Date(arrivalTime).getTime();
  return Math.min(0.95, Math.max(0, (now - startTime) / Math.max(1, endTime - startTime)));
}

/** Metres between two points. */
export function distance(
  from: { lat: number; lng: number },
  destination: { lat: number; lng: number },
): number {
  const radians = Math.PI / 180;
  const count =
    (destination.lng - from.lng) * radians * Math.cos(((from.lat + destination.lat) / 2) * radians);
  const northSouth = (destination.lat - from.lat) * radians;
  return Math.sqrt(count * count + northSouth * northSouth) * 6371000;
}
/** The saved place someone is at, if any. A very rough position does not count. */
export function placeAt<SavedPlace extends { lat: number; lng: number; radius: number }>(
  location: { lat: number; lng: number; accuracy?: number | null },
  places: SavedPlace[],
): SavedPlace | undefined {
  if ((location.accuracy ?? 0) > 500) return undefined;
  return places
    .map((place) => ({ p: place, d: distance(location, place) }))
    .filter(({ p: place, d: meters }) => meters <= place.radius + Math.min(location.accuracy ?? 0, 100))
    .sort((nearer, farther) => nearer.d - farther.d)[0]?.p;
}

/** Which conversation a message belongs to: the other person's id, or "all" for the whole family. */
export const conversationOf = (message: Message, me: string) =>
  !message.to_id ? 'all' : message.from_id === me ? message.to_id : message.from_id;
/** Messages from others that this person has not read yet, newest first. After a day they are no longer news. */
export const unread = (list: Message[], me: string, seen: Record<string, string>, now: number) =>
  list
    .filter(
      (message) =>
        message.kind === 'text' &&
        message.from_id !== me &&
        now - Date.parse(message.at) < 86_400_000 &&
        Date.parse(message.at) > Date.parse(seen[conversationOf(message, me)] ?? '1970-01-01T00:00:00Z'),
    )
    .sort((first, second) => Date.parse(second.at) - Date.parse(first.at));
/** True for 2 minutes after a question, or until the child has answered it. */
export const waitingFor = (list: Message[], me: string, child: string, back: boolean, now: number) => {
  const question = list
    .filter(
      (message) =>
        message.kind === 'ask' &&
        message.from_id === me &&
        message.to_id === child &&
        (message.body === 'back') === back,
    )
    .sort((first, second) => Date.parse(second.at) - Date.parse(first.at))[0];
  return (
    !!question &&
    now - Date.parse(question.at) < 120_000 &&
    !list.some(
      (message) =>
        message.from_id === child &&
        (message.to_id === me || !message.to_id) &&
        Date.parse(message.at) > Date.parse(question.at),
    )
  );
};
/** The closest saved place, for when there is no address. */
export function nearest(
  at: { lat: number; lng: number },
  places: Place[],
): { name: string; meters: number } | undefined {
  return places
    .map((place) => ({ name: place.name, meters: distance(at, place) }))
    .sort((first, second) => first.meters - second.meters)[0];
}
/** Children whose place a parent is looking at, but which is more than 2 minutes old. */
export const outdated = (
  kids: string[],
  controls: { child_id: string; location_on: boolean; location_always?: boolean }[],
  locations: { user_id: string; at: string }[],
  now: number,
) =>
  kids.filter((id) => {
    const setting = controls.find((setting) => setting.child_id === id);
    const location = locations.find((location) => location.user_id === id);
    return (
      !!setting?.location_on &&
      setting.location_always !== false &&
      (!location || now - Date.parse(location.at) > 120_000)
    );
  });

// ---------- notices on an iPhone without push (src/iphoneWatch.ts) ----------
export type PendingNotice = { id: number; title: string; body: string; kind: string; age_seconds: number };
const SILENT_KINDS = ['locate', 'sms', 'call_end'];
/** What to show now. Whatever came while the app was still open has been seen already. */
export function dueNotices(pending: PendingNotice[], shownIds: Set<number>, secondsInBackground: number) {
  const fresh = pending.filter(
    (notice) => !shownIds.has(notice.id) && notice.age_seconds <= secondsInBackground,
  );
  const lastCallEnd = Math.max(
    0,
    ...fresh.filter((notice) => notice.kind === 'call_end').map((notice) => notice.id),
  );
  return {
    toShow: fresh.filter(
      (notice) =>
        !SILENT_KINDS.includes(notice.kind) &&
        !(notice.kind === 'call' && (notice.id < lastCallEnd || notice.age_seconds > 55)),
    ),
    callEnded: lastCallEnd > 0,
    needsSync: fresh.some((notice) => ['locate', 'sms', 'ask', 'controls'].includes(notice.kind)),
  };
}
/** ring.wav lasts 21 seconds and siren.wav 9. */
export const repeatPlan = (notice: PendingNotice) =>
  notice.kind === 'call'
    ? { times: 1, everyMs: 22_000 }
    : notice.kind === 'alarm'
      ? { times: 7, everyMs: 11_000 }
      : null;

// ---------- can alerts reach this phone? ----------
export type AlertHealth = {
  secrets: boolean;
  server_answer: number | null;
  server_error: string | null;
  token: boolean;
  waiting: number;
  problem: string | null;
};
/** The first broken link between the server and this phone, with a code to look it up. null when all is well. */
export function brokenLink(
  health: AlertHealth,
  polls: boolean,
): { where: 'server' | 'phone'; code: string } | null {
  if (polls) return null; // an iPhone without push asks by itself
  if (!health.secrets) return { where: 'server', code: 'A' };
  if (health.server_answer !== 200)
    return { where: 'server', code: `B ${health.server_answer ?? health.server_error ?? 'no answer'}` };
  if (!health.token) return { where: 'phone', code: 'C' };
  if (health.problem) return { where: 'server', code: `D ${health.problem}` };
  return health.waiting > 0 ? { where: 'server', code: `E ${health.waiting}` } : null;
}
