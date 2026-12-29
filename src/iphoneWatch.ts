// Calls and alerts on an iPhone without push. Apple gives push only to paid developer accounts.
// iOS lets an app run in the background while it uses location. So the app keeps location on
// (100 m accuracy), asks the server every few seconds, and shows the notices itself.
// This position is never read, stored or sent. It stops when the person swipes the app away.
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Location from 'expo-location';
import * as Notifications from 'expo-notifications';
import * as TaskManager from 'expo-task-manager';
import { AppState, Platform } from 'react-native';
import { dismissCalls, pushStatus, sync } from './background';
import { dueNotices, type PendingNotice, repeatPlan } from './policy';
import { rpc } from './supabase';

const KEEP_AWAKE_TASK = 'keep-awake';
const LOOK_EVERY_MS = 6_000;
const WATCH_LOG = 'iphoneWatchLog';
/** How long the app stayed awake the last time it was in the background. Shown in Settings, to see whether iOS stopped it. */
export const lastWatch = async (): Promise<{ from: number; last: number } | null> =>
  JSON.parse((await AsyncStorage.getItem(WATCH_LOG)) ?? 'null');

/** True on an iPhone that Apple's push does not reach. */
export const watchesByItself = () => Platform.OS === 'ios' && !pushStatus.connected;

const shownIds = new Set<number>();
let inBackgroundSince = 0;
let isLooking = false;
let lastLookAt = 0;
/** The call or siren that still sounds. iOS plays a sound once, so it is shown again until someone reacts. */
let repeating: { notice: PendingNotice; timesLeft: number; nextAt: number } | null = null;

async function show(notice: PendingNotice) {
  const sound = notice.kind === 'alarm' ? 'siren.wav' : notice.kind === 'call' ? 'ring.wav' : 'default';
  await Notifications.scheduleNotificationAsync({
    identifier: `khairiyat-${notice.id}`,
    content: { title: notice.title, body: notice.body, sound, data: { kind: notice.kind } },
    trigger: null,
  });
}

async function look() {
  if (isLooking || !watchesByItself() || AppState.currentState !== 'background') return;
  // Called by the timer and by every location update, because iOS can hold back either of them.
  if (Date.now() - lastLookAt < LOOK_EVERY_MS - 1000) return;
  lastLookAt = Date.now();
  isLooking = true;
  try {
    const pending = await rpc<PendingNotice[]>('my_pending');
    await AsyncStorage.setItem(WATCH_LOG, JSON.stringify({ from: inBackgroundSince, last: Date.now() }));
    const secondsInBackground = (Date.now() - inBackgroundSince) / 1000;
    const { toShow, callEnded, needsSync } = dueNotices(pending, shownIds, secondsInBackground);
    pending.forEach((notice) => shownIds.add(notice.id));
    if (callEnded && repeating?.notice.kind === 'call') {
      repeating = null;
      await dismissCalls();
    }
    for (const notice of toShow) {
      await show(notice);
      const plan = repeatPlan(notice);
      if (plan) repeating = { notice, timesLeft: plan.times, nextAt: Date.now() + plan.everyMs };
    }
    if (needsSync) await sync().catch((error) => console.warn('sync', error));
  } catch (error) {
    console.warn('look', error);
  } finally {
    isLooking = false;
  }
  await ringAgain();
}
async function ringAgain() {
  const current = repeating;
  if (!current || Date.now() < current.nextAt) return;
  const plan = repeatPlan(current.notice);
  if (!plan || current.timesLeft <= 0) {
    repeating = null;
    return;
  }
  repeating = { ...current, timesLeft: current.timesLeft - 1, nextAt: Date.now() + plan.everyMs };
  await show(current.notice).catch((error) => console.warn('ring again', error));
}

if (Platform.OS === 'ios') {
  TaskManager.defineTask(KEEP_AWAKE_TASK, look);
  setInterval(look, LOOK_EVERY_MS);
  AppState.addEventListener('change', (appState) => {
    if (appState === 'background') inBackgroundSince = Date.now();
    if (appState === 'active') repeating = null; // the person is here
  });
}

/** Must be called while the app is open: iOS does not let it start later. */
export async function keepAwake() {
  if (Platform.OS !== 'ios') return;
  const started = await Location.hasStartedLocationUpdatesAsync(KEEP_AWAKE_TASK);
  if (!watchesByItself()) {
    if (started) await Location.stopLocationUpdatesAsync(KEEP_AWAKE_TASK);
    return;
  }
  if (!(await Location.getForegroundPermissionsAsync()).granted) return;
  await Location.startLocationUpdatesAsync(KEEP_AWAKE_TASK, {
    // Since iOS 16.4 an app is stopped in the background when it asks for less than 100 m accuracy or sets a
    // distance. Do not "save battery" here: with a cheaper setting nothing rings.
    accuracy: Location.Accuracy.Balanced,
    pausesUpdatesAutomatically: false,
    showsBackgroundLocationIndicator: true,
  });
}
