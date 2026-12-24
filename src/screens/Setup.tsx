import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Location from 'expo-location';
import * as Notifications from 'expo-notifications';
import { useCallback, useEffect, useState } from 'react';
import { AppState, Linking, PermissionsAndroid, Platform, ScrollView, View } from 'react-native';
import { askBattery, crashStatus, permissionsOk, showNativeAlarm, smsPossible, smsReady, sync } from '../background';
import { tr } from '../i18n';
import { Btn, Hero, page, T } from '../ui';

export type Need = 'location' | 'sms' | 'rides' | 'battery';
/** Which permissions are still missing on the child's phone. Checked again whenever the app opens. */
export function useNeeds(crashOn: boolean) {
  const [needs, setNeeds] = useState<Need[] | null>(null);
  const [later, setLater] = useState<Need[]>([]);
  useEffect(() => { AsyncStorage.getItem('later').then((v) => v && setLater(JSON.parse(v))).catch(() => {}); }, []);
  const check = useCallback(async () => {
    showNativeAlarm();
    const n: Need[] = [], bg = crashStatus();
    if (!(await permissionsOk().catch(() => false))) n.push('location');
    if (smsPossible && !smsReady()) n.push('sms');
    if (crashOn && bg && !bg.rides) n.push('rides');
    if (crashOn && bg && !bg.battery) n.push('battery');
    setNeeds(n);
  }, [crashOn]);
  useEffect(() => { check(); const s = AppState.addEventListener('change', (st) => { if (st === 'active') check(); }); return () => s.remove(); }, [check]);
  const skip = (n: Need) => { const l = [...later, n]; setLater(l); AsyncStorage.setItem('later', JSON.stringify(l)).catch(() => {}); };
  const again = () => { setLater([]); AsyncStorage.removeItem('later').catch(() => {}); };
  return { needs: needs ?? [], next: needs?.find((n) => !later.includes(n)), check, skip, again };
}

async function ask(permission: string) {
  const r = await PermissionsAndroid.request(permission as Parameters<typeof PermissionsAndroid.request>[0]);
  if (r === PermissionsAndroid.RESULTS.NEVER_ASK_AGAIN) await Linking.openSettings();
}
const allow: Record<Need, () => Promise<unknown>> = {
  location: async () => {
    await Notifications.requestPermissionsAsync();
    const f = await Location.requestForegroundPermissionsAsync();
    const b = f.granted ? await Location.requestBackgroundPermissionsAsync() : f;
    if (!b.granted && !b.canAskAgain) await Linking.openSettings();
  },
  sms: () => PermissionsAndroid.request('android.permission.SEND_SMS'), // a refusal shows the steps below
  rides: () => ask('android.permission.ACTIVITY_RECOGNITION'),
  battery: async () => askBattery(),
};

/** One permission per screen, each with its reason. */
export function Setup({ need, left, check, skip }: { need: Need; left: number; check: () => Promise<void>; skip: (n: Need) => void }) {
  const [tried, setTried] = useState(false);
  const blocked = need === 'sms' && tried;
  const [title, why] = {
    location: [tr('Location', 'لوکیشن', 'Location'), tr('Khairiyat sends your location to your family every few minutes, on trips and in an emergency, even when the app is closed.\n\nOn the next screen, choose “Allow all the time”.', 'خیریت ہر چند منٹ بعد، سفر میں اور ایمرجنسی میں آپ کی لوکیشن گھر والوں کو بھیجتا ہے، ایپ بند ہو تب بھی۔\n\nاگلی اسکرین پر “Allow all the time” چنیں۔', 'Khairiyat har chand minute baad, safar mein aur emergency mein aap ki location ghar walon ko bhejta hai, app band ho tab bhi.\n\nAgli screen par “Allow all the time” chunein.')],
    sms: [tr('Emergency SMS', 'ایمرجنسی SMS', 'Emergency SMS'), tr('Only in an emergency, your phone will SMS your family. It works without internet.', 'صرف ایمرجنسی میں آپ کی سم سے گھر والوں کو SMS جائے گا، انٹرنیٹ نہ ہو تب بھی۔', 'Sirf emergency mein aap ki SIM se ghar walon ko SMS jayega, internet na ho tab bhi.')],
    rides: [tr('Notice when I ride', 'سواری پہچاننا', 'Sawari pehchanna'), tr('So accident detection turns on by itself when you get in a car or on a bike.', 'تاکہ گاڑی یا بائیک پر بیٹھتے ہی حادثے کی پہچان خود آن ہو جائے۔', 'Taake gaari ya bike par baithte hi accident detection khud on ho jaye.')],
    battery: [tr('Keep running', 'بیک گراؤنڈ میں چلنا', 'Background mein chalna'), tr("So your phone does not close Khairiyat.\n\nOn Xiaomi, Oppo, Vivo, Infinix or Tecno, also turn on “Autostart” for Khairiyat in the phone's settings.", 'تاکہ فون خیریت کو بند نہ کرے۔\n\nXiaomi، Oppo، Vivo، Infinix یا Tecno ہو تو فون کی سیٹنگز میں خیریت کا “Autostart” بھی آن کریں۔', 'Taake phone Khairiyat ko band na kare.\n\nXiaomi, Oppo, Vivo, Infinix ya Tecno ho to phone ki Settings mein Khairiyat ka “Autostart” bhi on karein.')],
  }[need];
  return (
    <View style={{ flex: 1 }}>
      <Hero tone="way" top={left > 1 ? tr(`${left} permissions left`, `${left} اجازتیں باقی`, `${left} ijazatein baqi`) : tr('Last permission', 'آخری اجازت', 'Aakhri ijazat')} title={title} />
      <ScrollView contentContainerStyle={page}>
        {blocked ? <>
          <T bold>{tr('Your phone blocked this. Open it like this:', 'آپ کے فون نے یہ روک دیا ہے۔ اسے یوں کھولیں:', 'Aap ke phone ne yeh rok diya hai. Isay yun kholein:')}</T>
          {[
            ...(Number(Platform.Version) >= 33 ? [tr('Tap “Open settings” below', 'نیچے “سیٹنگز کھولیں” دبائیں', 'Neeche “Settings kholein” dabayein'),
              tr('Tap the 3 dots ⋮ at the top, then “Allow restricted settings”', 'اوپر 3 نقطے ⋮ دبائیں، پھر “Allow restricted settings”', 'Upar 3 nuqte ⋮ dabayein, phir “Allow restricted settings”')] : [tr('Tap “Open settings” below', 'نیچے “سیٹنگز کھولیں” دبائیں', 'Neeche “Settings kholein” dabayein')]),
            tr('Open Permissions, then SMS, then Allow', 'Permissions کھولیں، پھر SMS، پھر Allow', 'Permissions kholein, phir SMS, phir Allow'),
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
