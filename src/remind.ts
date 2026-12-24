// Timers kept inside the phone, so they ring without internet and without push.
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';
import { tr } from './i18n';

const set = new Map<string, string>();
async function at(id: string, when: number | null, title: string, body: string) {
  const key = when && when > Date.now() ? `${when}${title}` : '';
  if (set.get(id) === key) return;
  set.set(id, key);
  await Notifications.cancelScheduledNotificationAsync(id).catch(() => {});
  if (!key) return;
  await Notifications.scheduleNotificationAsync({
    identifier: id, content: { title, body, sound: true },
    trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: new Date(when!), ...(Platform.OS === 'android' && { channelId: 'urgent' }) },
  }).catch((e) => { set.delete(id); console.warn('timer', e); });
}

/** On the child's phone: 10 minutes before, at the time to be back, and at the time to arrive. */
export async function childTimers(outing?: { back_at: string }, trip?: { eta: string; destination: string }) {
  const back = outing ? Date.parse(outing.back_at) : null;
  await at('back-soon', back && back - 10 * 60_000, tr('10 minutes left', '10 منٹ باقی', '10 minute baqi'), tr('Start going home.', 'گھر کے لیے نکلو۔', 'Ghar ke liye niklo.'));
  await at('back-now', back, tr('Time to be home', 'گھر پہنچنے کا وقت ہو گیا', 'Ghar pohanchne ka waqt ho gaya'), tr('Need more time? Tell your parents in the app.', 'زیادہ وقت چاہیے؟ ایپ میں امی ابو کو بتاؤ۔', 'Zyada waqt chahiye? App mein Ammi Abbu ko batao.'));
  await at('trip-now', trip ? Date.parse(trip.eta) : null, tr('Have you arrived?', 'پہنچ گئے؟', 'Pohanch gaye?'), trip?.destination ?? '');
}

/** On the parent's phone, only while push is not set up. It cannot know the latest state, so it asks them to look. */
export async function parentTimer(childId: string, name: string, due: string | null) {
  await at('kid-' + childId, due ? Date.parse(due) + 5 * 60_000 : null, tr(`Is ${name} back?`, `کیا ${name} آ گیا؟`, `Kya ${name} aa gaya?`), tr('The time is up. Open Khairiyat to check.', 'وقت ہو گیا ہے۔ خیریت کھول کر دیکھیں۔', 'Waqt ho gaya hai. Khairiyat khol kar dekhein.'));
}
