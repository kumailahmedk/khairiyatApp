import AsyncStorage from '@react-native-async-storage/async-storage';
import { getRecordingPermissionsAsync, requestRecordingPermissionsAsync } from 'expo-audio';
import * as Location from 'expo-location';
import * as Notifications from 'expo-notifications';
import { useCallback, useEffect, useState } from 'react';
import { AppState, Linking, PermissionsAndroid, Platform, ScrollView, View } from 'react-native';
import { askBattery, crashStatus, permissionsOk, savePushToken, showNativeAlarm, smsPossible, smsReady, sync } from '../background';
import { tr } from '../i18n';
import { Btn, C, Head, Hero, Icon, Item, page, T } from '../ui';

export type Need = 'notify' | 'location' | 'sms' | 'mic' | 'rides' | 'battery';
/** Which permissions are still missing on this phone. A parent needs only the first and the microphone. Checked again whenever the app opens. */
const canNotify = async () => { const p = await Notifications.getPermissionsAsync(); return p.granted || p.ios?.status === Notifications.IosAuthorizationStatus.PROVISIONAL; };
export function useNeeds(crashOn: boolean, child = true) {
  const [needs, setNeeds] = useState<Need[] | null>(null);
  const [later, setLater] = useState<Need[]>([]);
  useEffect(() => { AsyncStorage.getItem('later2').then((v) => v && setLater(JSON.parse(v))).catch(() => {}); }, []);
  const check = useCallback(async () => {
    const n: Need[] = [], bg = child ? crashStatus() : null;
    if (child) showNativeAlarm();
    if (!(await canNotify().catch(() => true))) n.push('notify');
    if (child && !(await permissionsOk().catch(() => false))) n.push('location');
    if (!(await getRecordingPermissionsAsync().then((p) => p.granted, () => true))) n.push('mic');
    if (crashOn && bg && !bg.rides) n.push('rides');
    if (crashOn && bg && !bg.battery) n.push('battery');
    if (child && smsPossible() && !smsReady()) n.push('sms'); // last: the alert works without it
    setNeeds(n);
  }, [crashOn, child]);
  useEffect(() => { check(); const s = AppState.addEventListener('change', (st) => { if (st === 'active') check(); }); return () => s.remove(); }, [check]);
  const skip = (n: Need) => { const l = [...later, n]; setLater(l); AsyncStorage.setItem('later2', JSON.stringify(l)).catch(() => {}); };
  const again = () => { setLater([]); AsyncStorage.removeItem('later2').catch(() => {}); };
  return { ready: needs !== null, needs: needs ?? [], next: needs?.find((n) => !later.includes(n)), check, skip, again };
}

async function ask(permission: string) {
  const r = await PermissionsAndroid.request(permission as Parameters<typeof PermissionsAndroid.request>[0]);
  if (r === PermissionsAndroid.RESULTS.NEVER_ASK_AGAIN) await Linking.openSettings();
}
const allow: Record<Need, () => Promise<unknown>> = {
  notify: async () => {
    const p = await Notifications.requestPermissionsAsync({ ios: { allowAlert: true, allowSound: true, allowBadge: true } });
    if (p.granted) savePushToken().catch((e) => console.warn('push', e)); else if (!p.canAskAgain) await Linking.openSettings();
  },
  location: async () => {
    const f = await Location.requestForegroundPermissionsAsync();
    // An iPhone does not always answer the second question, so do not wait for it for ever.
    const b = !f.granted ? f : await Promise.race([Location.requestBackgroundPermissionsAsync(), new Promise<void>((d) => setTimeout(d, 10_000)).then(() => Location.getBackgroundPermissionsAsync())]);
    if (!b.granted && !b.canAskAgain) await Linking.openSettings();
  },
  sms: () => PermissionsAndroid.request('android.permission.SEND_SMS'), // a refusal shows the steps below
  mic: async () => { const p = await requestRecordingPermissionsAsync(); if (!p.granted && !p.canAskAgain) await Linking.openSettings(); },
  rides: () => ask('android.permission.ACTIVITY_RECOGNITION'),
  battery: async () => askBattery(),
};

const LABEL: Record<Need, string> = { notify: 'Notifications', location: 'Location', sms: 'SMS', mic: 'Microphone', rides: 'Physical activity', battery: 'Battery' };

/** One permission per screen, each with its reason. */
export function Setup({ need, left, check, skip }: { need: Need; left: number; check: () => Promise<void>; skip: (n: Need) => void }) {
  const [tried, setTried] = useState(false);
  const blocked = tried, sms = need === 'sms', ios = Platform.OS === 'ios';
  const always = ios ? 'Allow While Using App' : 'Allow all the time';
  const [title, why] = {
    notify: [tr('Notifications', 'اطلاعات', 'Notifications'), tr('So you hear at once when someone needs help, writes or calls.', 'تاکہ کوئی مدد مانگے، پیغام بھیجے یا کال کرے تو فوراً پتا چلے۔', 'Taake koi madad mange, message bheje ya call kare to foran pata chale.')],
    location: [tr('Location', 'لوکیشن', 'Location'), tr(`Khairiyat sends your location to your family every few minutes, on trips and in an emergency, even when the app is closed.\n\nOn the next screen, choose “${always}”.`, `خیریت ہر چند منٹ بعد، سفر میں اور ایمرجنسی میں آپ کی لوکیشن گھر والوں کو بھیجتا ہے، ایپ بند ہو تب بھی۔\n\nاگلی اسکرین پر “${always}” چنیں۔`, `Khairiyat har chand minute baad, safar mein aur emergency mein aap ki location ghar walon ko bhejta hai, app band ho tab bhi.\n\nAgli screen par “${always}” chunein.`)],
    sms: [tr('Emergency SMS', 'ایمرجنسی SMS', 'Emergency SMS'), tr('Only in an emergency, your phone will SMS your family. It works without internet.\n\nIf your phone does not allow it, press “Later”. The alert still goes through the internet.', 'صرف ایمرجنسی میں آپ کی سم سے گھر والوں کو SMS جائے گا، انٹرنیٹ نہ ہو تب بھی۔\n\nفون اجازت نہ دے تو “بعد میں” دبائیں۔ الرٹ انٹرنیٹ سے پھر بھی جائے گا۔', 'Sirf emergency mein aap ki SIM se ghar walon ko SMS jayega, internet na ho tab bhi.\n\nPhone ijazat na de to “Baad mein” dabayein. Alert internet se phir bhi jayega.')],
    mic: [tr('Microphone', 'مائیک', 'Microphone'), tr('For calls with your family, and to send your voice when you need help. It records only when you press the button.', 'گھر والوں سے کال کے لیے، اور مدد مانگتے وقت آپ کی آواز بھیجنے کے لیے۔ صرف بٹن دبانے پر ریکارڈ ہوتا ہے۔', 'Ghar walon se call ke liye, aur madad mangte waqt aap ki awaz bhejne ke liye. Sirf button dabane par record hota hai.')],
    rides: [tr('Notice when I ride', 'سواری پہچاننا', 'Sawari pehchanna'), tr('So accident detection turns on by itself when you get in a car or on a bike.', 'تاکہ گاڑی یا بائیک پر بیٹھتے ہی حادثے کی پہچان خود آن ہو جائے۔', 'Taake gaari ya bike par baithte hi accident detection khud on ho jaye.')],
    battery: [tr('Keep running', 'بیک گراؤنڈ میں چلنا', 'Background mein chalna'), tr("So your phone does not close Khairiyat.\n\nOn Xiaomi, Oppo, Vivo, Infinix or Tecno, also turn on “Autostart” for Khairiyat in the phone's settings.", 'تاکہ فون خیریت کو بند نہ کرے۔\n\nXiaomi، Oppo، Vivo، Infinix یا Tecno ہو تو فون کی سیٹنگز میں خیریت کا “Autostart” بھی آن کریں۔', 'Taake phone Khairiyat ko band na kare.\n\nXiaomi, Oppo, Vivo, Infinix ya Tecno ho to phone ki Settings mein Khairiyat ka “Autostart” bhi on karein.')],
  }[need];
  return (
    <View style={{ flex: 1 }}>
      <Hero tone="way" top={left > 1 ? tr(`${left} permissions left`, `${left} اجازتیں باقی`, `${left} ijazatein baqi`) : tr('Permission', 'اجازت', 'Ijazat')} title={title} />
      <ScrollView contentContainerStyle={page}>
        {blocked ? <>
          <T bold>{tr('This is still off. Turn it on like this:', 'یہ ابھی بند ہے۔ اسے یوں کھولیں:', 'Yeh abhi band hai. Isay yun kholein:')}</T>
          {[
            tr('Tap “Open settings” below', 'نیچے “سیٹنگز کھولیں” دبائیں', 'Neeche “Settings kholein” dabayein'),
            ...(ios ? [need === 'location' ? tr('Tap Location, then “Always”. Also turn on Precise Location.', 'Location دبائیں، پھر “Always”۔ Precise Location بھی آن کریں۔', 'Location dabayein, phir “Always”. Precise Location bhi on karein.') : need === 'mic' ? tr('Turn on Microphone', 'Microphone آن کریں', 'Microphone on karein') : tr('Tap Notifications, then turn on “Allow Notifications”', 'Notifications دبائیں، پھر “Allow Notifications” آن کریں', 'Notifications dabayein, phir “Allow Notifications” on karein')]
              : [...(sms && Number(Platform.Version) >= 33 ? [tr('Tap the 3 dots ⋮ at the top, then “Allow restricted settings”. On some phones it is at the bottom of the page.', 'اوپر 3 نقطے ⋮ دبائیں، پھر “Allow restricted settings”۔ کچھ فونز میں یہ صفحے کے بالکل نیچے ہوتا ہے۔', 'Upar 3 nuqte ⋮ dabayein, phir “Allow restricted settings”. Kuch phones mein yeh page ke bilkul neeche hota hai.')] : []),
                need === 'battery' ? tr('Open Battery, then “Unrestricted” or “No restrictions”', 'Battery کھولیں، پھر “Unrestricted” یا “No restrictions”', 'Battery kholein, phir “Unrestricted” ya “No restrictions”')
                  : need === 'notify' ? tr('Open Notifications and turn them on', 'Notifications کھول کر آن کریں', 'Notifications khol kar on karein')
                  : tr(`Open Permissions, then ${LABEL[need]}, then ${need === 'location' ? '“Allow all the time”' : 'Allow'}`, `Permissions کھولیں، پھر ${LABEL[need]}، پھر ${need === 'location' ? '“Allow all the time”' : 'Allow'}`, `Permissions kholein, phir ${LABEL[need]}, phir ${need === 'location' ? '“Allow all the time”' : 'Allow'}`)]),
            ...(need === 'location' ? [tr("The phone's own Location must be on too", 'فون کی اپنی Location بھی آن ہو', 'Phone ki apni Location bhi on ho')] : []),
            tr('Come back to Khairiyat', 'واپس خیریت میں آئیں', 'Wapas Khairiyat mein aayein'),
          ].map((step, i) => <T key={i}>{i + 1}. {step}</T>)}
          <Btn kind="main" icon="settings" label={tr('Open settings', 'سیٹنگز کھولیں', 'Settings kholein')} onPress={() => Linking.openSettings()} />
        </> : <T>{why}</T>}
        <Btn kind={blocked ? 'soft' : 'main'} label={blocked ? tr('Try again', 'دوبارہ کوشش کریں', 'Dobara koshish karein') : tr('Allow', 'اجازت دیں', 'Ijazat dein')} onPress={async () => { await allow[need](); setTried(true); await check(); sync().catch((e) => console.warn('sync', e)); }} />
        <Btn kind="plain" label={tr('Later', 'بعد میں', 'Baad mein')} onPress={() => skip(need)} />
      </ScrollView>
    </View>
  );
}

/** Every permission this phone can use, and whether it is on. In Settings, for everyone. */
export function Permissions({ child, crashOn, back }: { child: boolean; crashOn: boolean; back: () => void }) {
  const { needs, check, ready } = useNeeds(crashOn, child);
  const [open, setOpen] = useState<Need>();
  useEffect(() => { if (open && ready && !needs.includes(open)) setOpen(undefined); }, [open, needs, ready]);
  if (open) return <Setup key={open} need={open} left={1} check={check} skip={() => setOpen(undefined)} />;
  const all: Need[] = child ? ['notify', 'location', 'mic', ...(smsPossible() ? ['sms' as const] : []), ...(crashOn && crashStatus() ? ['rides' as const, 'battery' as const] : [])] : ['notify', 'mic'];
  const names: Record<Need, string> = { notify: tr('Notifications', 'اطلاعات', 'Notifications'), location: tr('Location', 'لوکیشن', 'Location'), mic: tr('Microphone', 'مائیک', 'Microphone'), sms: tr('Emergency SMS', 'ایمرجنسی SMS', 'Emergency SMS'), rides: tr('Notice when I ride', 'سواری پہچاننا', 'Sawari pehchanna'), battery: tr('Keep running', 'بیک گراؤنڈ میں چلنا', 'Background mein chalna') };
  return (
    <ScrollView>
      <Head title={tr('Permissions', 'اجازتیں', 'Ijazatein')} back={back} />
      {ready && all.map((n) => { const off = needs.includes(n); return <Item key={n} title={names[n]} sub={off ? tr('Off. Tap to turn it on.', 'بند ہے۔ آن کرنے کے لیے دبائیں۔', 'Band hai. On karne ke liye dabayein.') : tr('On', 'آن', 'On')} onPress={off ? () => setOpen(n) : undefined} right={off ? undefined : <Icon name="check" color={C.brand} />} />; })}
    </ScrollView>
  );
}
