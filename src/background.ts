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
import { getLang, languageReady, type Lang, translate } from './i18n';
import { flush, send } from './outbox';
import { gpsPlan, type GpsPlan } from './policy';
import { childTimers } from './remind';
import { rows, rpc, supabase } from './supabase';
import type { Contact, Controls, Message, Outing, Place, Profile, SosAlert, Trip } from './types';

const LOCATION_TASK = 'trip-location';
const GEOFENCE_TASK = 'places';
const HEARTBEAT_TASK = 'heartbeat';
const PUSH_TASK = 'push';
type Cache = {
  controls: Controls;
  trip: boolean;
  sos: boolean;
  lastAsk?: string;
  lastLocate?: string;
  contacts?: string[];
  name?: string;
  smsLang?: Lang;
};
const getCache = async (): Promise<Cache | null> => {
  try {
    return JSON.parse((await AsyncStorage.getItem('state')) ?? 'null');
  } catch {
    return null;
  }
};
const setCache = (cache: Cache) => AsyncStorage.setItem('state', JSON.stringify(cache));

const toLocationRow = (position: Location.LocationObject, reason: string) => ({
  id: randomUUID(),
  lat: position.coords.latitude,
  lng: position.coords.longitude,
  accuracy: position.coords.accuracy,
  reason,
  at: new Date(position.timestamp).toISOString(),
});
const accuracy = {
  low: Location.Accuracy.Low,
  balanced: Location.Accuracy.Balanced,
  high: Location.Accuracy.High,
};

TaskManager.defineTask<{ locations: Location.LocationObject[] }>(LOCATION_TASK, async ({ data, error }) => {
  if (error || !data?.locations?.length) return;
  const cache = await getCache();
  await send('add_locations', {
    p_list: data.locations.map((position) =>
      toLocationRow(position, cache?.sos ? 'sos' : cache?.trip === false ? 'always' : 'trip'),
    ),
  });
  await AsyncStorage.setItem('sent', String(Date.now()));
  if (cache?.sos) await sendWaitingSms(); // works even if the push does not arrive
  // Between trips, use the same wake-up to pick up questions and settings. This works without push.
  if (cache && !cache.sos && !cache.trip) await sync().catch((error) => console.warn('sync', error));
  else {
    await applyPlan();
    await sendBattery(await permissionsOk()).catch((error) => console.warn('battery', error));
  } // the battery may have crossed a limit
});
TaskManager.defineTask<{ eventType: Location.GeofencingEventType; region: Location.LocationRegion }>(
  GEOFENCE_TASK,
  async ({ data, error }) => {
    if (error || !data?.region.identifier) return;
    await send('place_event', {
      p_place: data.region.identifier,
      p_enter: data.eventType === Location.GeofencingEventType.Enter,
    });
  },
);
TaskManager.defineTask(HEARTBEAT_TASK, async () => {
  try {
    await sync();
    return BackgroundTask.BackgroundTaskResult.Success;
  } catch {
    return BackgroundTask.BackgroundTaskResult.Failed;
  }
});
// ---------- ringing while the app is closed (Android, see IncomingAlert.kt) ----------
const canRing =
  Platform.OS === 'android' && Number(Platform.Version) >= 26 && typeof crash?.stopRinging === 'function';
const sirenListeners = new Set<() => void>();
export const sirenStore = {
  get: () => (canRing ? crash!.sirenIsOn() : false),
  sub: (listener: () => void) => {
    sirenListeners.add(listener);
    return () => {
      sirenListeners.delete(listener);
    };
  },
};
/** Someone touched the phone, so the siren has done its work. */
export function stopSiren() {
  if (!sirenStore.get()) return;
  crash?.stopRinging('alarm');
  sirenListeners.forEach((listener) => listener());
}
/** The phone already rings, at its own ringtone volume. The app must not start a second sound. */
export const callIsRinging = () => canRing && crash!.callIsRinging();
/** While the app is open it shows a call itself, so the phone does not ring twice. */
export const setAppIsOpen = (open: boolean) => {
  if (canRing) crash?.setAppIsOpen(open, getLang());
};
export const leaveLockScreen = () => {
  if (canRing) crash?.leaveLockScreen();
};
export const phoneSettings = {
  canFillScreen: () => !canRing || crash!.canFillScreen(),
  openFillScreen: () => crash?.openFillScreen(),
  hasAutostart: () => canRing && crash!.hasAutostart(),
  openAutostart: () => crash?.openAutostart(),
};

/** Takes away the "is calling" notice, and with it its ringing. */
export async function dismissCalls() {
  if (canRing) crash?.stopRinging('call');
  try {
    for (const notification of await Notifications.getPresentedNotificationsAsync())
      if (notification.request.content.data?.kind === 'call')
        await Notifications.dismissNotificationAsync(notification.request.identifier);
  } catch (error) {
    console.warn('dismiss', error);
  }
}
TaskManager.defineTask(PUSH_TASK, async ({ data }) => {
  if (JSON.stringify(data ?? '').includes('call_end')) return dismissCalls();
  try {
    await sync();
  } catch (error) {
    console.warn('push sync', error);
  }
});

let isSendingSms = false;
/** The server decides who is next; this phone only sends. */
async function sendWaitingSms() {
  if (isSendingSms || !simSms?.ready()) return;
  isSendingSms = true;
  try {
    for (const job of await rpc<{ id: string; phone: string; body: string }[]>('claim_sms')) {
      const sent = await simSms.send(job.phone, job.body).catch(() => false);
      await send('sms_done', { p_id: job.id, p_ok: sent });
    }
  } catch (error) {
    console.warn('sms', error);
  } finally {
    isSendingSms = false;
  }
}
export const smsReady = () => simSms?.ready() ?? false;
/** No question about SMS on an iPhone or a phone without a SIM. */
export const smsPossible = () => simSms?.hasSim() ?? false;

export async function permissionsOk(): Promise<boolean> {
  const [foreground, background] = await Promise.all([
    Location.getForegroundPermissionsAsync(),
    Location.getBackgroundPermissionsAsync(),
  ]);
  return foreground.granted && background.granted && (await Location.hasServicesEnabledAsync());
}

const gpsKey = (plan: GpsPlan | null) => (plan ? JSON.stringify(plan) : '');
let planning: Promise<void> = Promise.resolve();
/** Turns GPS on only as much as needed now, and hands the parent's settings to the accident service. */
export function applyPlan(): Promise<void> {
  planning = planning.then(doPlan, doPlan).catch((error) => console.warn('plan', error));
  return planning;
}
async function doPlan() {
  const cache = await getCache();
  const [level, state] = await Promise.all([Battery.getBatteryLevelAsync(), Battery.getBatteryStateAsync()]);
  await languageReady;
  // The service keeps these on the phone and works without this code from here on.
  crash?.configure(
    cache?.controls.crash_level ?? 0,
    !!cache?.controls.crash_always,
    !!cache?.trip,
    cache?.name ?? '',
    cache?.contacts ?? [],
    getLang(),
    cache?.smsLang ?? 'en',
  );
  const plan = gpsPlan({
    trip: !!cache?.trip,
    sos: !!cache?.sos,
    locationOn: !!cache?.controls.location_on,
    always: cache?.controls.location_always !== false,
    battery: level < 0 ? 100 : Math.round(level * 100),
    charging: state === Battery.BatteryState.CHARGING || state === Battery.BatteryState.FULL,
  });
  const gps = (await permissionsOk()) ? plan : null;
  const running = await Location.hasStartedLocationUpdatesAsync(LOCATION_TASK);
  if (!gps && running) await Location.stopLocationUpdatesAsync(LOCATION_TASK);
  if (gps && (!running || (await AsyncStorage.getItem('gps')) !== gpsKey(gps))) {
    await Location.startLocationUpdatesAsync(LOCATION_TASK, {
      accuracy: accuracy[gps.accuracy],
      timeInterval: gps.everySec * 1000,
      distanceInterval: gps.meters,
      deferredUpdatesInterval: gps.batchSec * 1000,
      pausesUpdatesAutomatically: false,
      showsBackgroundLocationIndicator: true,
      // Always visible to the child while location is being shared.
      foregroundService: {
        notificationTitle: translate('Khairiyat is on', 'خیریت چل رہا ہے', 'Khairiyat chal raha hai'),
        notificationBody: translate(
          'Your family can see your location',
          'آپ کی لوکیشن گھر والوں کو دکھ رہی ہے',
          'Aap ki location ghar walon ko dikh rahi hai',
        ),
        notificationColor: '#0E7A5A',
        killServiceOnDestroy: false,
      },
    });
  }
  await AsyncStorage.setItem('gps', gpsKey(gps));
}

async function setFences(places: Place[], on: boolean) {
  const regions = on
    ? places.map((place) => ({
        identifier: place.id,
        latitude: place.lat,
        longitude: place.lng,
        radius: place.radius,
        notifyOnEnter: true,
        notifyOnExit: true,
      }))
    : [];
  const key = JSON.stringify(regions);
  const started = await Location.hasStartedGeofencingAsync(GEOFENCE_TASK);
  if (!regions.length) {
    if (started) await Location.stopGeofencingAsync(GEOFENCE_TASK);
  } else if (!started || (await AsyncStorage.getItem('fences')) !== key)
    await Location.startGeofencingAsync(GEOFENCE_TASK, regions);
  await AsyncStorage.setItem('fences', key);
}

async function sendBattery(permitted: boolean) {
  const level = await Battery.getBatteryLevelAsync();
  await supabase.rpc('heartbeat', {
    p_battery: level < 0 ? null : Math.round(level * 100),
    p_permissions_ok: permitted,
  });
}

/** Battery and place travel together, so the parent never sees a new battery next to an old address. */
async function sendPlace() {
  if (Date.now() - Number((await AsyncStorage.getItem('sent')) ?? 0) < 90_000) return;
  const position =
    (await Location.getLastKnownPositionAsync({ maxAge: 90_000, requiredAccuracy: 150 })) ??
    (await Promise.race([
      Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }),
      new Promise<null>((done) => setTimeout(() => done(null), 20_000)),
    ]));
  if (!position) return;
  await send('add_locations', { p_list: [toLocationRow(position, 'always')] });
  await AsyncStorage.setItem('sent', String(Date.now()));
}

/** One location for "kahan ho?". A fix under a minute old is reused instead of starting GPS. */
async function answerAsk(tell: boolean) {
  const position =
    (await Location.getLastKnownPositionAsync({ maxAge: 60_000, requiredAccuracy: 150 })) ??
    (await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }));
  await send('add_locations', { p_list: [toLocationRow(position, 'ask')] });
  await AsyncStorage.setItem('sent', String(Date.now()));
  // While location is always on, the lasting "Khairiyat is on" notice already says so.
  if (!tell) return;
  await languageReady;
  await Notifications.scheduleNotificationAsync({
    content: {
      title: 'Khairiyat',
      body: translate(
        'Your location was sent to your family',
        'آپ کی لوکیشن گھر والوں کو بھیج دی گئی',
        'Aap ki location ghar walon ko bhej di gayi',
      ),
    },
    trigger: null,
  });
}

/** Fetches the parent's settings and makes this phone follow them. */
export async function sync(): Promise<void> {
  const { data } = await supabase.auth.getSession();
  const userId = data.session?.user.id;
  if (!userId) return;
  await flush();
  const [me] = await rows<Profile>(supabase.from('profiles').select('*').eq('id', userId));
  // No profile any more: another phone took over as this child.
  if (!me) return stopAll();
  if (me.role !== 'child') return;
  if (!me.family_id) return stopAll();
  await sendWaitingSms();
  const [controls, trips, sos, places, asks, contacts, parents, outings] = await Promise.all([
    rows<Controls>(supabase.from('controls').select('*').eq('child_id', userId)),
    rows<Trip>(supabase.from('trips').select('*').eq('user_id', userId).eq('status', 'active')),
    rows<SosAlert>(supabase.from('sos').select('*').eq('user_id', userId).in('status', ['active', 'acked'])),
    rows<Place>(supabase.from('places').select('*')),
    rows<Message>(
      supabase
        .from('messages')
        .select('*')
        .eq('to_id', userId)
        .eq('kind', 'ask')
        .gt('at', new Date(Date.now() - 600_000).toISOString())
        .order('at', { ascending: false })
        .limit(1),
    ),
    rows<Contact>(supabase.from('contacts').select('*').eq('child_id', userId).order('sort')),
    rows<Profile>(supabase.from('profiles').select('*').eq('role', 'parent').order('created_at').limit(1)),
    rows<Outing>(supabase.from('outings').select('*').eq('user_id', userId).eq('status', 'out')),
  ]);
  await languageReady;
  await childTimers(outings[0], trips[0]);
  if (!controls[0]) return;
  const old = await getCache();
  const ask = asks[0]?.id;
  const wasAsked = !!ask && ask !== old?.lastAsk;
  const locateRequest = controls[0].locate_at ?? undefined;
  const fresh =
    (wasAsked && asks[0].body !== 'back') ||
    (!!locateRequest &&
      locateRequest !== old?.lastLocate &&
      Date.now() - Date.parse(locateRequest) < 600_000);
  // After the secret word this phone sends its place often, and shows nothing about it.
  const isSilentAlert = await rpc<boolean>('my_silent').catch(() => false);
  await setCache({
    controls: controls[0],
    trip: trips.length > 0,
    sos: sos.length > 0 || isSilentAlert,
    lastAsk: ask ?? old?.lastAsk,
    lastLocate: locateRequest ?? old?.lastLocate,
    contacts: contacts.map((contact) => contact.phone),
    name: me.name,
    smsLang: parents[0]?.lang,
  });
  const permitted = await permissionsOk();
  // Told to the parent first, so a later problem on this phone cannot hide it.
  await supabase.rpc('set_sms_ok', { p_ok: smsReady() });
  const service = crashStatus();
  await supabase.rpc('set_crash_ok', {
    p_ok: !!service && permitted && (service.rides || !!controls[0].crash_always),
  });
  await applyPlan();
  if (permitted) {
    await setFences(places, controls[0].location_on).catch((error) => console.warn('places', error));
    if (fresh && controls[0].location_on)
      await answerAsk(!isSilentAlert && (wasAsked || controls[0].location_always === false)).catch((error) =>
        console.warn('ask', error),
      );
  }
  // Without push set up, the question itself would not reach a closed app.
  if (wasAsked && !Constants.expoConfig?.extra?.eas?.projectId && AppState.currentState !== 'active')
    await Notifications.scheduleNotificationAsync({
      content: {
        title: 'Khairiyat',
        body:
          asks[0]?.body === 'back'
            ? translate('When will you be back?', 'کب واپس آؤ گے؟', 'Kab wapas aaoge?')
            : translate('Where are you?', 'بیٹا، کہاں ہو؟', 'Beta, kahan ho?'),
        sound: true,
      },
      trigger: Platform.OS === 'android' ? { channelId: 'urgent' } : null,
    });
  await sendBattery(permitted);
  // The half-hour heartbeat sends one position whenever location is on. This is the periodic sharing that takes
  // the place of always-on tracking, so it no longer depends on the old "all the time" setting.
  if (permitted && controls[0].location_on) await sendPlace().catch((error) => console.warn('place', error));
}

async function stopAll() {
  await childTimers();
  await AsyncStorage.multiRemove(['state', 'fences', 'gps', 'sent']);
  await applyPlan();
  if (await Location.hasStartedGeofencingAsync(GEOFENCE_TASK))
    await Location.stopGeofencingAsync(GEOFENCE_TASK);
}

// Without this, Android hides notifications while the app is open. The data-only wake-up messages stay silent.
Notifications.setNotificationHandler({
  handleNotification: async (notification) => {
    // A call that comes while the app is open already fills the screen and rings.
    const show =
      Boolean(notification.request.content.title) &&
      !(notification.request.content.data?.kind === 'call' && AppState.currentState === 'active');
    return { shouldShowBanner: show, shouldShowList: show, shouldPlaySound: show, shouldSetBadge: false };
  },
});

/** Whether Apple's or Google's push reaches this phone. Never true on an iPhone without a paid Apple account. */
export const pushStatus = { connected: false };
/** Tells the server where to send this phone's alerts. The question itself is asked on its own screen (Setup). */
export async function savePushToken() {
  const projectId = Constants.expoConfig?.extra?.eas?.projectId;
  if (!projectId || !(await Notifications.getPermissionsAsync()).granted) return;
  // Google threw this phone's address away. Asking again would return the same dead one, so it is given up first.
  if (await rpc<boolean>('my_token_is_dead').catch(() => false))
    await Notifications.unregisterForNotificationsAsync().catch((error) => console.warn('old token', error));
  const token = (await Notifications.getExpoPushTokenAsync({ projectId })).data;
  await rpc('set_push_token', { p_token: token, p_rings: canRing }).catch((error) => {
    // The server does not know p_rings yet (migration 019). Without this the phone would get nothing at all.
    if (error?.code !== 'PGRST202') throw error;
    return rpc('set_push_token', { p_token: token });
  });
  pushStatus.connected = true;
}

export async function registerBackground(role: Profile['role']) {
  await Notifications.registerTaskAsync(PUSH_TASK).catch((error) => console.warn('push task', error)); // for everyone: a call that stops ringing
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync('normal', {
      name: 'Khairiyat',
      importance: Notifications.AndroidImportance.DEFAULT,
    });
    await Notifications.setNotificationChannelAsync('urgent', {
      name: 'Emergency',
      importance: Notifications.AndroidImportance.MAX,
      vibrationPattern: [0, 500, 250, 500],
      bypassDnd: true,
    });
    // The alarm volume is used, so these are heard on a phone that is set to silent.
    const loud = {
      usage: Notifications.AndroidAudioUsage.ALARM,
      contentType: Notifications.AndroidAudioContentType.SONIFICATION,
    };
    await Notifications.setNotificationChannelAsync('alarm', {
      name: 'Emergency siren',
      importance: Notifications.AndroidImportance.MAX,
      sound: 'siren.wav',
      audioAttributes: loud,
      vibrationPattern: [0, 800, 300, 800, 300, 800],
      bypassDnd: true,
      lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
    });
    await Notifications.setNotificationChannelAsync('call', {
      name: 'Calls',
      importance: Notifications.AndroidImportance.MAX,
      sound: 'ring.wav',
      audioAttributes: { ...loud, usage: Notifications.AndroidAudioUsage.NOTIFICATION_RINGTONE },
      vibrationPattern: [0, 900, 900, 900, 900, 900],
      lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
    });
  }
  if (role === 'child') {
    // Not available on an iPhone without push. The rest must still start.
    await BackgroundTask.registerTaskAsync(HEARTBEAT_TASK, { minimumInterval: 30 }).catch((error) =>
      console.warn('heartbeat', error),
    );
    await sync();
  }
}

// ---------- SOS ----------
export type Alarm = {
  id: string;
  kind: 'manual' | 'crash';
  until: number;
  peak?: number;
  voice?: boolean;
  video?: boolean; // the phone records a short video clip during the countdown and sends it with the alert
};
let currentAlarmState: Alarm | null = null;
const alarmListeners = new Set<() => void>();
const setAlarm = (currentAlarm: Alarm | null) => {
  currentAlarmState = currentAlarm;
  alarmListeners.forEach((listener) => listener());
};
export const alarmStore = {
  get: () => currentAlarmState,
  sub: (listener: () => void) => {
    alarmListeners.add(listener);
    return () => {
      alarmListeners.delete(listener);
    };
  },
};

export async function startAlarm(
  kind: 'manual' | 'crash',
  seconds: number,
  peak?: number,
  voice = false,
  video = false,
) {
  if (currentAlarmState) return;
  const currentAlarm: Alarm = {
    id: randomUUID(),
    kind,
    until: Date.now() + seconds * 1000,
    peak,
    voice,
    video,
  };
  setAlarm(currentAlarm);
  const position = await Location.getLastKnownPositionAsync().catch(() => null);
  // Sent at once, so the server can finish the countdown if this phone cannot.
  await send('sos_start', {
    p_id: currentAlarm.id,
    p_kind: kind,
    p_delay: seconds,
    p_lat: position?.coords.latitude ?? null,
    p_lng: position?.coords.longitude ?? null,
    p_peak: peak ?? null,
  });
}
/** No internet: text every contact at once from the SIM. Returns how many were sent. */
async function textEveryone(currentAlarm: Alarm): Promise<number> {
  const cache = await getCache();
  if (!simSms?.ready() || !cache?.contacts?.length) return 0;
  const position = await Location.getLastKnownPositionAsync().catch(() => null);
  const link = position
    ? ` https://maps.google.com/?q=${position.coords.latitude.toFixed(5)},${position.coords.longitude.toFixed(5)}`
    : '';
  // The contacts are the parents' people, so the SMS uses the parent's language.
  const body = {
    en: `${cache.name} needs help.${link}`,
    ur: `${cache.name} کو مدد چاہیے۔${link}`,
    ro: `${cache.name} ko madad chahiye.${link}`,
  }[cache.smsLang ?? 'en'];
  const done: string[] = [];
  for (const phone of cache.contacts) if (await simSms.send(phone, body).catch(() => false)) done.push(phone);
  if (done.length) await send('sos_sms_sent', { p_id: currentAlarm.id, p_phones: done });
  return done.length;
}
export type Fired = { online: boolean; texted: number };
let firedAlarm: Fired | null = null;
const setFiredAlarm = (outcome: Fired | null) => {
  firedAlarm = outcome;
  alarmListeners.forEach((listener) => listener());
};
export const firedStore = { get: () => firedAlarm, sub: alarmStore.sub, clear: () => setFiredAlarm(null) };

async function sosMode() {
  const cache = await getCache();
  if (cache) {
    await setCache({ ...cache, sos: true });
    await applyPlan();
  }
}
export async function fireAlarm(): Promise<void> {
  const currentAlarm = currentAlarmState;
  if (!currentAlarm) return;
  if (currentAlarm.kind === 'crash') {
    crash?.fireNow();
    return;
  } // the service counts, and texts if the server is not reached
  setAlarm(null);
  const online = await send('sos_fire', { p_id: currentAlarm.id });
  setFiredAlarm({ online, texted: online ? 0 : await textEveryone(currentAlarm) });
  await sosMode();
}
export async function cancelAlarm() {
  const currentAlarm = currentAlarmState;
  if (!currentAlarm) return;
  if (currentAlarm.kind === 'crash') {
    crash?.answer();
    setAlarm(null);
    return;
  }
  setAlarm(null);
  await send('sos_cancel', { p_id: currentAlarm.id });
}
/** The app was opened during the question: show it. */
export function showNativeAlarm() {
  const currentAlarm: NativeAlarm | null | undefined = crash?.current();
  if (currentAlarm && !currentAlarmState)
    setAlarm({ id: currentAlarm.id, kind: 'crash', until: currentAlarm.until, peak: currentAlarm.peak });
}
export const crashStatus = () => crash?.status() ?? null;
export const askBattery = () => crash?.askBattery();

// Called by SafetyService, also when no screen is open.
AppRegistry.registerHeadlessTask(
  'KhairiyatSafety',
  () =>
    async (alarmEvent: NativeAlarm & { type: 'hit' | 'fire' | 'answered' | 'texted'; phones: string }) => {
      if (alarmEvent.type === 'hit') {
        setAlarm({ id: alarmEvent.id, kind: 'crash', until: alarmEvent.until, peak: alarmEvent.peak });
        const position = await Location.getLastKnownPositionAsync({ maxAge: 15 * 60_000 }).catch(() => null);
        // Sent at once, so the server can finish the countdown if this phone breaks.
        await send('sos_start', {
          p_id: alarmEvent.id,
          p_kind: 'crash',
          p_delay: Math.max(0, Math.round((alarmEvent.until - Date.now()) / 1000)),
          p_lat: position?.coords.latitude ?? null,
          p_lng: position?.coords.longitude ?? null,
          p_peak: alarmEvent.peak,
        });
      } else if (alarmEvent.type === 'answered') {
        setAlarm(null);
        await send('sos_cancel', { p_id: alarmEvent.id });
      } else if (alarmEvent.type === 'fire') {
        setAlarm(null);
        const online = await send('sos_fire', { p_id: alarmEvent.id });
        if (online) crash?.serverKnows(alarmEvent.id);
        setFiredAlarm({ online, texted: 0 });
        await sosMode();
      } else {
        const phones = alarmEvent.phones ? alarmEvent.phones.split(',') : [];
        setFiredAlarm({ online: false, texted: phones.length });
        if (phones.length) await send('sos_sms_sent', { p_id: alarmEvent.id, p_phones: phones });
      }
    },
);
