// Everything the child's phone does when the screen is off. Imported first in index.ts,
// because Android starts these tasks without opening the app.
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as BackgroundTask from 'expo-background-task';
import * as Battery from 'expo-battery';
import { randomUUID } from 'expo-crypto';
import * as Location from 'expo-location';
import * as Notifications from 'expo-notifications';
import * as TaskManager from 'expo-task-manager';
import { Platform } from 'react-native';
import crash, { simSms } from '../modules/crash-detector';
import { languageReady, tr } from './i18n';
import { flush, send } from './outbox';
import { trackingPlan, type Gps } from './policy';
import { rows, rpc, supabase } from './supabase';
import type { Contact, Controls, Msg, Place, Profile, Sos, Trip } from './types';

const TRIP = 'trip-location', FENCE = 'places', BEAT = 'heartbeat', PUSH = 'push';
type Cache = { controls: Controls; trip: boolean; sos: boolean; lastAsk?: string; contacts?: string[]; name?: string };
const getCache = async (): Promise<Cache | null> => { try { return JSON.parse((await AsyncStorage.getItem('state')) ?? 'null'); } catch { return null; } };
const setCache = (c: Cache) => AsyncStorage.setItem('state', JSON.stringify(c));

const point = (l: Location.LocationObject, reason: string) => ({ id: randomUUID(), lat: l.coords.latitude, lng: l.coords.longitude, accuracy: l.coords.accuracy, reason, at: new Date(l.timestamp).toISOString() });
const accuracy = { low: Location.Accuracy.Low, balanced: Location.Accuracy.Balanced, high: Location.Accuracy.High };

TaskManager.defineTask<{ locations: Location.LocationObject[] }>(TRIP, async ({ data, error }) => {
  if (error || !data?.locations?.length) return;
  const c = await getCache();
  await send('add_locations', { p_list: data.locations.map((l) => point(l, c?.sos ? 'sos' : 'trip')) });
  if (c?.sos) await sendWaitingSms(); // works even if the push does not arrive
  await applyPlan(); // the battery may have crossed a limit; also restarts crash detection after a restart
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
export const smsPossible = simSms !== null;

export async function permissionsOk(): Promise<boolean> {
  const [f, b] = await Promise.all([Location.getForegroundPermissionsAsync(), Location.getBackgroundPermissionsAsync()]);
  return f.granted && b.granted && (await Location.hasServicesEnabledAsync());
}

const gpsKey = (g: Gps | null) => (g ? JSON.stringify(g) : '');
let crashLevel = 0;
let planning: Promise<void> = Promise.resolve();
/** Turns GPS and the motion sensor on only when a trip or SOS needs them. */
export function applyPlan(): Promise<void> {
  planning = planning.then(doPlan, doPlan).catch((e) => console.warn('plan', e));
  return planning;
}
async function doPlan() {
  const c = await getCache();
  const [level, state] = await Promise.all([Battery.getBatteryLevelAsync(), Battery.getBatteryStateAsync()]);
  const plan = trackingPlan({
    trip: !!c?.trip, sos: !!c?.sos, locationOn: !!c?.controls.location_on, crashLevel: c?.controls.crash_level ?? 0,
    battery: level < 0 ? 100 : Math.round(level * 100), charging: state === Battery.BatteryState.CHARGING || state === Battery.BatteryState.FULL,
  });
  const allowed = await permissionsOk();
  const gps = allowed ? plan.gps : null, wantCrash = allowed ? plan.crash : 0;
  const running = await Location.hasStartedLocationUpdatesAsync(TRIP);
  if (!gps && running) await Location.stopLocationUpdatesAsync(TRIP);
  if (gps && (!running || (await AsyncStorage.getItem('gps')) !== gpsKey(gps))) {
    await languageReady;
    await Location.startLocationUpdatesAsync(TRIP, {
      accuracy: accuracy[gps.accuracy], timeInterval: gps.everySec * 1000, distanceInterval: gps.meters,
      deferredUpdatesInterval: gps.batchSec * 1000, pausesUpdatesAutomatically: false, showsBackgroundLocationIndicator: true,
      // Always visible to the child while location is being shared.
      foregroundService: { notificationTitle: tr('Khairiyat chal raha hai', 'خیریت چل رہا ہے'), notificationBody: tr('Aap ki location ghar walon ko dikh rahi hai', 'آپ کی لوکیشن گھر والوں کو دکھ رہی ہے'), notificationColor: '#00707A', killServiceOnDestroy: false },
    });
  }
  await AsyncStorage.setItem('gps', gpsKey(gps));
  if (wantCrash !== crashLevel) {
    if (wantCrash) crash?.start(wantCrash); else crash?.stop();
    crashLevel = wantCrash;
  }
}

async function setFences(places: Place[], on: boolean) {
  const regions = on ? places.map((p) => ({ identifier: p.id, latitude: p.lat, longitude: p.lng, radius: p.radius, notifyOnEnter: true, notifyOnExit: true })) : [];
  const key = JSON.stringify(regions), started = await Location.hasStartedGeofencingAsync(FENCE);
  if (!regions.length) { if (started) await Location.stopGeofencingAsync(FENCE); }
  else if (!started || (await AsyncStorage.getItem('fences')) !== key) await Location.startGeofencingAsync(FENCE, regions);
  await AsyncStorage.setItem('fences', key);
}

/** One location for "kahan ho?". A fix under a minute old is reused instead of starting GPS. */
async function answerAsk() {
  const l = (await Location.getLastKnownPositionAsync({ maxAge: 60_000, requiredAccuracy: 150 })) ?? (await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }));
  await send('add_locations', { p_list: [point(l, 'ask')] });
  await languageReady;
  await Notifications.scheduleNotificationAsync({ content: { title: 'Khairiyat', body: tr('Aap ki location ghar walon ko bhej di gayi', 'آپ کی لوکیشن گھر والوں کو بھیج دی گئی') }, trigger: null });
}

/** Fetches the parent's settings and makes this phone follow them. */
export async function sync(): Promise<void> {
  const { data } = await supabase.auth.getSession();
  const uid = data.session?.user.id;
  if (!uid) return;
  await flush();
  const [me] = await rows<Profile>(supabase.from('profiles').select('*').eq('id', uid));
  if (!me || me.role !== 'child') return;
  if (!me.family_id) return stopAll();
  await sendWaitingSms();
  const [controls, trips, sos, places, asks, contacts] = await Promise.all([
    rows<Controls>(supabase.from('controls').select('*').eq('child_id', uid)),
    rows<Trip>(supabase.from('trips').select('*').eq('user_id', uid).eq('status', 'active')),
    rows<Sos>(supabase.from('sos').select('*').eq('user_id', uid).in('status', ['active', 'acked'])),
    rows<Place>(supabase.from('places').select('*')),
    rows<Msg>(supabase.from('messages').select('*').eq('to_id', uid).eq('kind', 'ask').gt('at', new Date(Date.now() - 600_000).toISOString()).order('at', { ascending: false }).limit(1)),
    rows<Contact>(supabase.from('contacts').select('*').eq('child_id', uid).order('sort')),
  ]);
  if (!controls[0]) return;
  const old = await getCache();
  const ask = asks[0]?.id, fresh = !!ask && ask !== old?.lastAsk;
  await setCache({ controls: controls[0], trip: trips.length > 0, sos: sos.length > 0, lastAsk: ask ?? old?.lastAsk, contacts: contacts.map((c) => c.phone), name: me.name });
  const ok = await permissionsOk();
  await applyPlan();
  if (ok) {
    await setFences(places, controls[0].location_on);
    if (fresh && controls[0].location_on) await answerAsk().catch((e) => console.warn('ask', e));
  }
  await supabase.rpc('set_sms_ok', { p_ok: smsReady() });
  const level = await Battery.getBatteryLevelAsync();
  await supabase.rpc('heartbeat', { p_battery: level < 0 ? null : Math.round(level * 100), p_permissions_ok: ok });
}

async function stopAll() {
  await AsyncStorage.multiRemove(['state', 'fences', 'gps']);
  await applyPlan();
  if (await Location.hasStartedGeofencingAsync(FENCE)) await Location.stopGeofencingAsync(FENCE);
}

export async function registerBackground(role: 'parent' | 'child') {
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync('normal', { name: 'Khairiyat', importance: Notifications.AndroidImportance.DEFAULT });
    await Notifications.setNotificationChannelAsync('urgent', { name: 'Emergency', importance: Notifications.AndroidImportance.MAX, vibrationPattern: [0, 500, 250, 500], bypassDnd: true });
  }
  if (role === 'child') {
    await Notifications.registerTaskAsync(PUSH);
    await BackgroundTask.registerTaskAsync(BEAT, { minimumInterval: 30 });
    await sync();
  }
}

// ---------- SOS ----------
export type Alarm = { id: string; kind: 'manual' | 'crash'; until: number; peak?: number };
let alarm: Alarm | null = null;
const alarmSubs = new Set<() => void>();
const setAlarm = (a: Alarm | null) => { alarm = a; alarmSubs.forEach((f) => f()); };
export const alarmStore = { get: () => alarm, sub: (f: () => void) => { alarmSubs.add(f); return () => { alarmSubs.delete(f); }; } };

export async function startAlarm(kind: 'manual' | 'crash', seconds: number, peak?: number) {
  if (alarm) return;
  const a: Alarm = { id: randomUUID(), kind, until: Date.now() + seconds * 1000, peak };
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
  const body = (a.kind === 'crash' ? `Shayad ${c.name} ka accident hua hai.` : `${c.name} ko madad chahiye.`)
    + (l ? ` https://maps.google.com/?q=${l.coords.latitude.toFixed(5)},${l.coords.longitude.toFixed(5)}` : '') + ' Police 15, Rescue 1122';
  const done: string[] = [];
  for (const phone of c.contacts) if (await simSms.send(phone, body).catch(() => false)) done.push(phone);
  if (done.length) await send('sos_sms_sent', { p_id: a.id, p_phones: done });
  return done.length;
}
export type Fired = { online: boolean; texted: number };
export async function fireAlarm(): Promise<Fired | null> {
  const a = alarm;
  if (!a) return null;
  crash?.answered();
  setAlarm(null);
  const online = await send('sos_fire', { p_id: a.id });
  const texted = online ? 0 : await textEveryone(a);
  const c = await getCache();
  if (c) { await setCache({ ...c, sos: true }); await applyPlan(); }
  return { online, texted };
}
export async function cancelAlarm() {
  const a = alarm;
  if (!a) return;
  crash?.answered();
  setAlarm(null);
  await Notifications.dismissAllNotificationsAsync();
  await send('sos_cancel', { p_id: a.id });
}

crash?.addListener('onImpact', async ({ peak }) => {
  await languageReady;
  await Notifications.scheduleNotificationAsync({
    content: { title: tr('Kya tum theek ho?', 'کیا تم ٹھیک ہو؟'), body: tr('15 second mein app khol kar batao, warna madad bulayi jayegi', '15 سیکنڈ میں ایپ کھول کر بتاؤ، ورنہ مدد بلائی جائے گی'), sound: true, priority: 'max' },
    trigger: Platform.OS === 'android' ? { channelId: 'urgent' } : null,
  });
  await startAlarm('crash', 15, peak);
});
crash?.addListener('onNoAnswer', () => { fireAlarm(); });
