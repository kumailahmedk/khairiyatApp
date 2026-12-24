// Everything the child's phone does when the screen is off. Imported first in index.ts,
// because Android starts these tasks without opening the app.
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as BackgroundTask from 'expo-background-task';
import * as Battery from 'expo-battery';
import { randomUUID } from 'expo-crypto';
import * as Location from 'expo-location';
import * as Notifications from 'expo-notifications';
import * as TaskManager from 'expo-task-manager';
import Constants from 'expo-constants';
import { AppRegistry, AppState, Platform } from 'react-native';
import crash, { type NativeAlarm, simSms } from '../modules/crash-detector';
import { getLang, languageReady, type Lang, tr } from './i18n';
import { flush, send } from './outbox';
import { gpsPlan, type Gps } from './policy';
import { childTimers } from './remind';
import { rows, rpc, supabase } from './supabase';
import type { Contact, Controls, Msg, Outing, Place, Profile, Sos, Trip } from './types';

const TRIP = 'trip-location', FENCE = 'places', BEAT = 'heartbeat', PUSH = 'push';
type Cache = { controls: Controls; trip: boolean; sos: boolean; lastAsk?: string; lastLocate?: string; contacts?: string[]; name?: string; smsLang?: Lang };
const getCache = async (): Promise<Cache | null> => { try { return JSON.parse((await AsyncStorage.getItem('state')) ?? 'null'); } catch { return null; } };
const setCache = (c: Cache) => AsyncStorage.setItem('state', JSON.stringify(c));

const point = (l: Location.LocationObject, reason: string) => ({ id: randomUUID(), lat: l.coords.latitude, lng: l.coords.longitude, accuracy: l.coords.accuracy, reason, at: new Date(l.timestamp).toISOString() });
const accuracy = { low: Location.Accuracy.Low, balanced: Location.Accuracy.Balanced, high: Location.Accuracy.High };

TaskManager.defineTask<{ locations: Location.LocationObject[] }>(TRIP, async ({ data, error }) => {
  if (error || !data?.locations?.length) return;
  const c = await getCache();
  await send('add_locations', { p_list: data.locations.map((l) => point(l, c?.sos ? 'sos' : c?.trip === false ? 'always' : 'trip')) });
  await AsyncStorage.setItem('sent', String(Date.now()));
  if (c?.sos) await sendWaitingSms(); // works even if the push does not arrive
  // Between trips, use the same wake-up to pick up questions and settings. This works without push.
  if (c && !c.sos && !c.trip) await sync().catch((e) => console.warn('sync', e));
  else { await applyPlan(); await sendBattery(await permissionsOk()).catch((e) => console.warn('battery', e)); } // the battery may have crossed a limit
});
TaskManager.defineTask<{ eventType: Location.GeofencingEventType; region: Location.LocationRegion }>(FENCE, async ({ data, error }) => {
  if (error || !data?.region.identifier) return;
  await send('place_event', { p_place: data.region.identifier, p_enter: data.eventType === Location.GeofencingEventType.Enter });
});
TaskManager.defineTask(BEAT, async () => {
  try { await sync(); return BackgroundTask.BackgroundTaskResult.Success; } catch { return BackgroundTask.BackgroundTaskResult.Failed; }
});
TaskManager.defineTask(PUSH, async () => { try { await sync(); } catch (e) { console.warn('push sync', e); } });

let texting = false;
/** The server decides who is next; this phone only sends. */
async function sendWaitingSms() {
  if (texting || !simSms?.ready()) return;
  texting = true;
  try {
    for (const j of await rpc<{ id: string; phone: string; body: string }[]>('claim_sms')) {
      const ok = await simSms.send(j.phone, j.body).catch(() => false);
      await send('sms_done', { p_id: j.id, p_ok: ok });
    }
  } catch (e) { console.warn('sms', e); } finally { texting = false; }
}
export const smsReady = () => simSms?.ready() ?? false;
/** No question about SMS on an iPhone or a phone without a SIM. */
export const smsPossible = () => simSms?.hasSim() ?? false;

export async function permissionsOk(): Promise<boolean> {
  const [f, b] = await Promise.all([Location.getForegroundPermissionsAsync(), Location.getBackgroundPermissionsAsync()]);
  return f.granted && b.granted && (await Location.hasServicesEnabledAsync());
}

const gpsKey = (g: Gps | null) => (g ? JSON.stringify(g) : '');
let planning: Promise<void> = Promise.resolve();
/** Turns GPS on only as much as needed now, and hands the parent's settings to the accident service. */
export function applyPlan(): Promise<void> {
  planning = planning.then(doPlan, doPlan).catch((e) => console.warn('plan', e));
  return planning;
}
async function doPlan() {
  const c = await getCache();
  const [level, state] = await Promise.all([Battery.getBatteryLevelAsync(), Battery.getBatteryStateAsync()]);
  await languageReady;
  // The service keeps these on the phone and works without this code from here on.
  crash?.configure(c?.controls.crash_level ?? 0, !!c?.controls.crash_always, !!c?.trip, c?.name ?? '', c?.contacts ?? [], getLang(), c?.smsLang ?? 'en');
  const plan = gpsPlan({
    trip: !!c?.trip, sos: !!c?.sos, locationOn: !!c?.controls.location_on, always: c?.controls.location_always !== false,
    battery: level < 0 ? 100 : Math.round(level * 100), charging: state === Battery.BatteryState.CHARGING || state === Battery.BatteryState.FULL,
  });
  const gps = (await permissionsOk()) ? plan : null;
  const running = await Location.hasStartedLocationUpdatesAsync(TRIP);
  if (!gps && running) await Location.stopLocationUpdatesAsync(TRIP);
  if (gps && (!running || (await AsyncStorage.getItem('gps')) !== gpsKey(gps))) {
    await Location.startLocationUpdatesAsync(TRIP, {
      accuracy: accuracy[gps.accuracy], timeInterval: gps.everySec * 1000, distanceInterval: gps.meters,
      deferredUpdatesInterval: gps.batchSec * 1000, pausesUpdatesAutomatically: false, showsBackgroundLocationIndicator: true,
      // Always visible to the child while location is being shared.
      foregroundService: { notificationTitle: tr('Khairiyat is on', 'خیریت چل رہا ہے', 'Khairiyat chal raha hai'), notificationBody: tr('Your family can see your location', 'آپ کی لوکیشن گھر والوں کو دکھ رہی ہے', 'Aap ki location ghar walon ko dikh rahi hai'), notificationColor: '#0E7A5A', killServiceOnDestroy: false },
    });
  }
  await AsyncStorage.setItem('gps', gpsKey(gps));
}

async function setFences(places: Place[], on: boolean) {
  const regions = on ? places.map((p) => ({ identifier: p.id, latitude: p.lat, longitude: p.lng, radius: p.radius, notifyOnEnter: true, notifyOnExit: true })) : [];
  const key = JSON.stringify(regions), started = await Location.hasStartedGeofencingAsync(FENCE);
  if (!regions.length) { if (started) await Location.stopGeofencingAsync(FENCE); }
  else if (!started || (await AsyncStorage.getItem('fences')) !== key) await Location.startGeofencingAsync(FENCE, regions);
  await AsyncStorage.setItem('fences', key);
}

async function sendBattery(ok: boolean) {
  const level = await Battery.getBatteryLevelAsync();
  await supabase.rpc('heartbeat', { p_battery: level < 0 ? null : Math.round(level * 100), p_permissions_ok: ok });
}

/** Battery and place travel together, so the parent never sees a new battery next to an old address. */
async function sendPlace() {
  if (Date.now() - Number((await AsyncStorage.getItem('sent')) ?? 0) < 90_000) return;
  const l = (await Location.getLastKnownPositionAsync({ maxAge: 90_000, requiredAccuracy: 150 }))
    ?? (await Promise.race([Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }), new Promise<null>((done) => setTimeout(() => done(null), 20_000))]));
  if (!l) return;
  await send('add_locations', { p_list: [point(l, 'always')] });
  await AsyncStorage.setItem('sent', String(Date.now()));
}

/** One location for "kahan ho?". A fix under a minute old is reused instead of starting GPS. */
async function answerAsk(tell: boolean) {
  const l = (await Location.getLastKnownPositionAsync({ maxAge: 60_000, requiredAccuracy: 150 })) ?? (await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }));
  await send('add_locations', { p_list: [point(l, 'ask')] });
  await AsyncStorage.setItem('sent', String(Date.now()));
  // While location is always on, the lasting "Khairiyat is on" notice already says so.
  if (!tell) return;
  await languageReady;
  await Notifications.scheduleNotificationAsync({ content: { title: 'Khairiyat', body: tr('Your location was sent to your family', 'آپ کی لوکیشن گھر والوں کو بھیج دی گئی', 'Aap ki location ghar walon ko bhej di gayi') }, trigger: null });
}

/** Fetches the parent's settings and makes this phone follow them. */
export async function sync(): Promise<void> {
  const { data } = await supabase.auth.getSession();
  const uid = data.session?.user.id;
  if (!uid) return;
  await flush();
  const [me] = await rows<Profile>(supabase.from('profiles').select('*').eq('id', uid));
  // No profile any more: another phone took over as this child.
  if (!me) return stopAll();
  if (me.role !== 'child') return;
  if (!me.family_id) return stopAll();
  await sendWaitingSms();
  const [controls, trips, sos, places, asks, contacts, parents, outings] = await Promise.all([
    rows<Controls>(supabase.from('controls').select('*').eq('child_id', uid)),
    rows<Trip>(supabase.from('trips').select('*').eq('user_id', uid).eq('status', 'active')),
    rows<Sos>(supabase.from('sos').select('*').eq('user_id', uid).in('status', ['active', 'acked'])),
    rows<Place>(supabase.from('places').select('*')),
    rows<Msg>(supabase.from('messages').select('*').eq('to_id', uid).eq('kind', 'ask').gt('at', new Date(Date.now() - 600_000).toISOString()).order('at', { ascending: false }).limit(1)),
    rows<Contact>(supabase.from('contacts').select('*').eq('child_id', uid).order('sort')),
    rows<Profile>(supabase.from('profiles').select('*').eq('role', 'parent').order('created_at').limit(1)),
    rows<Outing>(supabase.from('outings').select('*').eq('user_id', uid).eq('status', 'out')),
  ]);
  await languageReady;
  await childTimers(outings[0], trips[0]);
  if (!controls[0]) return;
  const old = await getCache();
  const ask = asks[0]?.id, asked = !!ask && ask !== old?.lastAsk;
  const locate = controls[0].locate_at ?? undefined;
  const fresh = (asked && asks[0].body !== 'back') || (!!locate && locate !== old?.lastLocate && Date.now() - Date.parse(locate) < 600_000);
  await setCache({ controls: controls[0], trip: trips.length > 0, sos: sos.length > 0, lastAsk: ask ?? old?.lastAsk, lastLocate: locate ?? old?.lastLocate, contacts: contacts.map((c) => c.phone), name: me.name, smsLang: parents[0]?.lang });
  const ok = await permissionsOk();
  // Told to the parent first, so a later problem on this phone cannot hide it.
  await supabase.rpc('set_sms_ok', { p_ok: smsReady() });
  const st = crashStatus();
  await supabase.rpc('set_crash_ok', { p_ok: !!st && ok && (st.rides || !!controls[0].crash_always) });
  await applyPlan();
  if (ok) {
    await setFences(places, controls[0].location_on).catch((e) => console.warn('places', e));
    if (fresh && controls[0].location_on) await answerAsk(asked || controls[0].location_always === false).catch((e) => console.warn('ask', e));
  }
  // Without push set up, the question itself would not reach a closed app.
  if (asked && !Constants.expoConfig?.extra?.eas?.projectId && AppState.currentState !== 'active')
    await Notifications.scheduleNotificationAsync({ content: { title: 'Khairiyat', body: asks[0]?.body === 'back' ? tr('When will you be back?', 'کب واپس آؤ گے؟', 'Kab wapas aaoge?') : tr('Where are you?', 'بیٹا، کہاں ہو؟', 'Beta, kahan ho?'), sound: true }, trigger: Platform.OS === 'android' ? { channelId: 'urgent' } : null });
  await sendBattery(ok);
  if (ok && controls[0].location_on && controls[0].location_always !== false) await sendPlace().catch((e) => console.warn('place', e));
}

async function stopAll() {
  await childTimers();
  await AsyncStorage.multiRemove(['state', 'fences', 'gps', 'sent']);
  await applyPlan();
  if (await Location.hasStartedGeofencingAsync(FENCE)) await Location.stopGeofencingAsync(FENCE);
}

// Without this, Android hides notifications while the app is open. The data-only wake-up messages stay silent.
Notifications.setNotificationHandler({
  handleNotification: async (n) => {
    // A call that comes while the app is open already fills the screen and rings.
    const show = Boolean(n.request.content.title) && !(n.request.content.data?.kind === 'call' && AppState.currentState === 'active');
    return { shouldShowBanner: show, shouldShowList: show, shouldPlaySound: show, shouldSetBadge: false };
  },
});

/** Tells the server where to send this phone's alerts. The question itself is asked on its own screen (Setup). */
export async function savePushToken() {
  const projectId = Constants.expoConfig?.extra?.eas?.projectId;
  if (!projectId || !(await Notifications.getPermissionsAsync()).granted) return;
  await rpc('set_push_token', { p_token: (await Notifications.getExpoPushTokenAsync({ projectId })).data });
}

export async function registerBackground(role: Profile['role']) {
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync('normal', { name: 'Khairiyat', importance: Notifications.AndroidImportance.DEFAULT });
    await Notifications.setNotificationChannelAsync('urgent', { name: 'Emergency', importance: Notifications.AndroidImportance.MAX, vibrationPattern: [0, 500, 250, 500], bypassDnd: true });
    // The alarm volume is used, so these are heard on a phone that is set to silent.
    const loud = { usage: Notifications.AndroidAudioUsage.ALARM, contentType: Notifications.AndroidAudioContentType.SONIFICATION };
    await Notifications.setNotificationChannelAsync('alarm', { name: 'Emergency siren', importance: Notifications.AndroidImportance.MAX, sound: 'siren.wav', audioAttributes: loud, vibrationPattern: [0, 800, 300, 800, 300, 800], bypassDnd: true, lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC });
    await Notifications.setNotificationChannelAsync('call', { name: 'Calls', importance: Notifications.AndroidImportance.MAX, sound: 'ring.wav', audioAttributes: { ...loud, usage: Notifications.AndroidAudioUsage.NOTIFICATION_RINGTONE }, vibrationPattern: [0, 900, 900, 900, 900, 900], lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC });
  }
  if (role === 'child') {
    // Not available on an iPhone without push. The rest must still start.
    await Notifications.registerTaskAsync(PUSH).catch((e) => console.warn('push task', e));
    await BackgroundTask.registerTaskAsync(BEAT, { minimumInterval: 30 }).catch((e) => console.warn('heartbeat', e));
    await sync();
  }
}

// ---------- SOS ----------
export type Alarm = { id: string; kind: 'manual' | 'crash'; until: number; peak?: number; voice?: boolean };
let alarm: Alarm | null = null;
const alarmSubs = new Set<() => void>();
const setAlarm = (a: Alarm | null) => { alarm = a; alarmSubs.forEach((f) => f()); };
export const alarmStore = { get: () => alarm, sub: (f: () => void) => { alarmSubs.add(f); return () => { alarmSubs.delete(f); }; } };

export async function startAlarm(kind: 'manual' | 'crash', seconds: number, peak?: number, voice = false) {
  if (alarm) return;
  const a: Alarm = { id: randomUUID(), kind, until: Date.now() + seconds * 1000, peak, voice };
  setAlarm(a);
  const l = await Location.getLastKnownPositionAsync().catch(() => null);
  // Sent at once, so the server can finish the countdown if this phone cannot.
  await send('sos_start', { p_id: a.id, p_kind: kind, p_delay: seconds, p_lat: l?.coords.latitude ?? null, p_lng: l?.coords.longitude ?? null, p_peak: peak ?? null });
}
/** No internet: text every contact at once from the SIM. Returns how many were sent. */
async function textEveryone(a: Alarm): Promise<number> {
  const c = await getCache();
  if (!simSms?.ready() || !c?.contacts?.length) return 0;
  const l = await Location.getLastKnownPositionAsync().catch(() => null);
  const link = l ? ` https://maps.google.com/?q=${l.coords.latitude.toFixed(5)},${l.coords.longitude.toFixed(5)}` : '';
  // The contacts are the parents' people, so the SMS uses the parent's language.
  const body = { en: `${c.name} needs help.${link} Police 15, Rescue 1122`, ur: `${c.name} کو مدد چاہیے۔${link} پولیس 15، ریسکیو 1122`, ro: `${c.name} ko madad chahiye.${link} Police 15, Rescue 1122` }[c.smsLang ?? 'en'];
  const done: string[] = [];
  for (const phone of c.contacts) if (await simSms.send(phone, body).catch(() => false)) done.push(phone);
  if (done.length) await send('sos_sms_sent', { p_id: a.id, p_phones: done });
  return done.length;
}
export type Fired = { online: boolean; texted: number };
let fired: Fired | null = null;
const setFired = (f: Fired | null) => { fired = f; alarmSubs.forEach((x) => x()); };
export const firedStore = { get: () => fired, sub: alarmStore.sub, clear: () => setFired(null) };

async function sosMode() {
  const c = await getCache();
  if (c) { await setCache({ ...c, sos: true }); await applyPlan(); }
}
export async function fireAlarm(): Promise<void> {
  const a = alarm;
  if (!a) return;
  if (a.kind === 'crash') { crash?.fireNow(); return; } // the service counts, and texts if the server is not reached
  setAlarm(null);
  const online = await send('sos_fire', { p_id: a.id });
  setFired({ online, texted: online ? 0 : await textEveryone(a) });
  await sosMode();
}
export async function cancelAlarm() {
  const a = alarm;
  if (!a) return;
  if (a.kind === 'crash') { crash?.answer(); setAlarm(null); return; }
  setAlarm(null);
  await send('sos_cancel', { p_id: a.id });
}
/** The app was opened during the question: show it. */
export function showNativeAlarm() {
  const a: NativeAlarm | null | undefined = crash?.current();
  if (a && !alarm) setAlarm({ id: a.id, kind: 'crash', until: a.until, peak: a.peak });
}
export const crashStatus = () => crash?.status() ?? null;
export const askBattery = () => crash?.askBattery();

// Called by SafetyService, also when no screen is open.
AppRegistry.registerHeadlessTask('KhairiyatSafety', () => async (e: NativeAlarm & { type: 'hit' | 'fire' | 'answered' | 'texted'; phones: string }) => {
  if (e.type === 'hit') {
    setAlarm({ id: e.id, kind: 'crash', until: e.until, peak: e.peak });
    const l = await Location.getLastKnownPositionAsync({ maxAge: 15 * 60_000 }).catch(() => null);
    // Sent at once, so the server can finish the countdown if this phone breaks.
    await send('sos_start', { p_id: e.id, p_kind: 'crash', p_delay: Math.max(0, Math.round((e.until - Date.now()) / 1000)), p_lat: l?.coords.latitude ?? null, p_lng: l?.coords.longitude ?? null, p_peak: e.peak });
  } else if (e.type === 'answered') {
    setAlarm(null);
    await send('sos_cancel', { p_id: e.id });
  } else if (e.type === 'fire') {
    setAlarm(null);
    const online = await send('sos_fire', { p_id: e.id });
    if (online) crash?.serverKnows(e.id);
    setFired({ online, texted: 0 });
    await sosMode();
  } else {
    const phones = e.phones ? e.phones.split(',') : [];
    setFired({ online: false, texted: phones.length });
    if (phones.length) await send('sos_sms_sent', { p_id: e.id, p_phones: phones });
  }
});
