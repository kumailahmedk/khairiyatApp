import AsyncStorage from '@react-native-async-storage/async-storage';
import { getRecordingPermissionsAsync, requestRecordingPermissionsAsync } from 'expo-audio';
import * as Location from 'expo-location';
import * as Notifications from 'expo-notifications';
import { useCallback, useEffect, useState } from 'react';
import { AppState, Linking, PermissionsAndroid, Platform, ScrollView, View } from 'react-native';
import {
  askBattery,
  crashStatus,
  permissionsOk,
  savePushToken,
  phoneSettings,
  showNativeAlarm,
  smsPossible,
  smsReady,
  sync,
} from '../background';
import { translate } from '../i18n';
import { type AlertHealth, brokenLink } from '../policy';
import { keepAwake, lastWatch, watchesByItself } from '../iphoneWatch';
import { rpc } from '../supabase';
import { Button, colors, PageHeader, Hero, Icon, ListItem, page, AppText, time } from '../ui';

export type Need =
  'notify' | 'location' | 'sms' | 'mic' | 'rides' | 'battery' | 'fillscreen' | 'autostart' | 'awake';
/** Which permissions are still missing on this phone. Location, SMS and riding are only for a child. Checked again whenever the app opens. */
const canNotify = async () => {
  const permission = await Notifications.getPermissionsAsync();
  return permission.granted || permission.ios?.status === Notifications.IosAuthorizationStatus.PROVISIONAL;
};
export function useNeeds(crashOn: boolean, child = true) {
  const [needs, setNeeds] = useState<Need[] | null>(null);
  const [later, setLater] = useState<Need[]>([]);
  useEffect(() => {
    AsyncStorage.getItem('later2')
      .then((storedValue) => storedValue && setLater(JSON.parse(storedValue)))
      .catch(() => {});
  }, []);
  const check = useCallback(async () => {
    const missing: Need[] = [];
    const crashService = crashStatus();
    if (child) showNativeAlarm();
    if (!(await canNotify().catch(() => true))) missing.push('notify');
    if (child && !(await permissionsOk().catch(() => false))) missing.push('location');
    if (
      !(await getRecordingPermissionsAsync().then(
        (permission) => permission.granted,
        () => true,
      ))
    )
      missing.push('mic');
    if (!child && watchesByItself() && !(await Location.getForegroundPermissionsAsync()).granted)
      missing.push('awake');
    if (crashOn && crashService && !crashService.rides) missing.push('rides');
    // A closed app must be able to ring for a call or an emergency, on every Android phone.
    if (!phoneSettings.canFillScreen()) missing.push('fillscreen');
    if (crashService && !crashService.battery) missing.push('battery');
    // The phone does not tell whether Autostart is on, so it is asked for once.
    if (phoneSettings.hasAutostart() && !(await AsyncStorage.getItem('autostartSeen')))
      missing.push('autostart');
    if (child && smsPossible() && !smsReady()) missing.push('sms'); // last: the alert works without it
    setNeeds(missing);
  }, [crashOn, child]);
  useEffect(() => {
    check();
    const subscription = AppState.addEventListener('change', (appState) => {
      if (appState === 'active') check();
    });
    return () => subscription.remove();
  }, [check]);
  const skip = (need: Need) => {
    const skippedNow = [...later, need];
    setLater(skippedNow);
    AsyncStorage.setItem('later2', JSON.stringify(skippedNow)).catch(() => {});
  };
  const again = () => {
    setLater([]);
    AsyncStorage.removeItem('later2').catch(() => {});
  };
  return {
    ready: needs !== null,
    needs: needs ?? [],
    next: needs?.find((need) => !later.includes(need)),
    check,
    skip,
    again,
  };
}

async function ask(permission: string) {
  const rides = await PermissionsAndroid.request(
    permission as Parameters<typeof PermissionsAndroid.request>[0],
  );
  if (rides === PermissionsAndroid.RESULTS.NEVER_ASK_AGAIN) await Linking.openSettings();
}
const allow: Record<Need, () => Promise<unknown>> = {
  notify: async () => {
    const permission = await Notifications.requestPermissionsAsync({
      ios: { allowAlert: true, allowSound: true, allowBadge: true },
    });
    if (permission.granted) savePushToken().catch((error) => console.warn('push', error));
    else if (!permission.canAskAgain) await Linking.openSettings();
  },
  location: async () => {
    const foreground = await Location.requestForegroundPermissionsAsync();
    // An iPhone does not always answer the second question, so do not wait for it for ever.
    const background = !foreground.granted
      ? foreground
      : await Promise.race([
          Location.requestBackgroundPermissionsAsync(),
          new Promise<void>((resolve) => setTimeout(resolve, 10_000)).then(() =>
            Location.getBackgroundPermissionsAsync(),
          ),
        ]);
    if (!background.granted && !background.canAskAgain) await Linking.openSettings();
  },
  awake: async () => {
    await allow.location();
    await keepAwake();
  },
  sms: () => PermissionsAndroid.request('android.permission.SEND_SMS'), // a refusal shows the steps below
  mic: async () => {
    const permission = await requestRecordingPermissionsAsync();
    if (!permission.granted && !permission.canAskAgain) await Linking.openSettings();
  },
  rides: () => ask('android.permission.ACTIVITY_RECOGNITION'),
  battery: async () => askBattery(),
  fillscreen: async () => phoneSettings.openFillScreen(),
  autostart: async () => {
    await AsyncStorage.setItem('autostartSeen', 'yes');
    phoneSettings.openAutostart();
  },
};

const LABEL: Record<Need, string> = {
  notify: 'Notifications',
  location: 'Location',
  sms: 'SMS',
  mic: 'Microphone',
  rides: 'Physical activity',
  battery: 'Battery',
  fillscreen: 'Full screen notifications',
  autostart: 'Autostart',
  awake: 'Location',
};

/** One permission per screen, each with its reason. */
export function Setup({
  need,
  left,
  check,
  skip,
}: {
  need: Need;
  left: number;
  check: () => Promise<void>;
  skip: (need: Need) => void;
}) {
  const [tried, setTried] = useState(false);
  const blocked = tried;
  const sms = need === 'sms';
  const ios = Platform.OS === 'ios';
  const always = ios ? 'Allow While Using App' : 'Allow all the time';
  const [title, explanation] = {
    notify: [
      translate('Notifications', 'اطلاعات', 'Notifications'),
      translate(
        'So you hear at once when someone needs help, writes or calls.',
        'تاکہ کوئی مدد مانگے، پیغام بھیجے یا کال کرے تو فوراً پتا چلے۔',
        'Taake koi madad mange, message bheje ya call kare to foran pata chale.',
      ),
    ],
    location: [
      translate('Location', 'لوکیشن', 'Location'),
      translate(
        `Khairiyat sends your location to your family every few minutes, on trips and in an emergency, even when the app is closed.\n\nOn the next screen, choose “${always}”.`,
        `خیریت ہر چند منٹ بعد، سفر میں اور ایمرجنسی میں آپ کی لوکیشن گھر والوں کو بھیجتا ہے، ایپ بند ہو تب بھی۔\n\nاگلی اسکرین پر “${always}” چنیں۔`,
        `Khairiyat har chand minute baad, safar mein aur emergency mein aap ki location ghar walon ko bhejta hai, app band ho tab bhi.\n\nAgli screen par “${always}” chunein.`,
      ),
    ],
    awake: [
      translate('Ring in the background', 'بیک گراؤنڈ میں بجنا', 'Background mein bajna'),
      translate(
        'An iPhone stops this app in the background unless it uses location. With this permission calls and alerts can still ring.\n\nYour location is not saved and not sent to anyone.\n\nDo not swipe the app away: just go to the Home screen or lock the phone.',
        'آئی فون بیک گراؤنڈ میں ایپ کو روک دیتا ہے، جب تک وہ لوکیشن استعمال نہ کرے۔ اس اجازت سے کال اور الرٹ بج سکتے ہیں۔\n\nآپ کی لوکیشن نہ محفوظ ہوتی ہے نہ کسی کو جاتی ہے۔\n\nایپ کو سوائپ کر کے بند نہ کریں، بس ہوم اسکرین پر جائیں یا فون لاک کریں۔',
        'iPhone background mein app ko rok deta hai, jab tak woh location istemal na kare. Is ijazat se call aur alert baj sakte hain.\n\nAap ki location na save hoti hai, na kisi ko jati hai.\n\nApp ko swipe kar ke band na karein, bas Home screen par jayein ya phone lock karein.',
      ),
    ],
    sms: [
      translate('Emergency SMS', 'ایمرجنسی SMS', 'Emergency SMS'),
      translate(
        'Only in an emergency, your phone will SMS your family. It works without internet.\n\nIf your phone does not allow it, press “Later”. The alert still goes through the internet.',
        'صرف ایمرجنسی میں آپ کی سم سے گھر والوں کو SMS جائے گا، انٹرنیٹ نہ ہو تب بھی۔\n\nفون اجازت نہ دے تو “بعد میں” دبائیں۔ الرٹ انٹرنیٹ سے پھر بھی جائے گا۔',
        'Sirf emergency mein aap ki SIM se ghar walon ko SMS jayega, internet na ho tab bhi.\n\nPhone ijazat na de to “Baad mein” dabayein. Alert internet se phir bhi jayega.',
      ),
    ],
    mic: [
      translate('Microphone', 'مائیک', 'Microphone'),
      translate(
        'For calls with your family, and to send your voice when you need help. It records only when you press the button.',
        'گھر والوں سے کال کے لیے، اور مدد مانگتے وقت آپ کی آواز بھیجنے کے لیے۔ صرف بٹن دبانے پر ریکارڈ ہوتا ہے۔',
        'Ghar walon se call ke liye, aur madad mangte waqt aap ki awaz bhejne ke liye. Sirf button dabane par record hota hai.',
      ),
    ],
    rides: [
      translate('Notice when I ride', 'سواری پہچاننا', 'Sawari pehchanna'),
      translate(
        'So accident detection turns on by itself when you get in a car or on a bike.',
        'تاکہ گاڑی یا بائیک پر بیٹھتے ہی حادثے کی پہچان خود آن ہو جائے۔',
        'Taake gaari ya bike par baithte hi accident detection khud on ho jaye.',
      ),
    ],
    battery: [
      translate('Keep running', 'بیک گراؤنڈ میں چلنا', 'Background mein chalna'),
      translate(
        "So your phone does not close Khairiyat.\n\nOn Xiaomi, Oppo, Vivo, Infinix or Tecno, also turn on “Autostart” for Khairiyat in the phone's settings.",
        'تاکہ فون خیریت کو بند نہ کرے۔\n\nXiaomi، Oppo، Vivo، Infinix یا Tecno ہو تو فون کی سیٹنگز میں خیریت کا “Autostart” بھی آن کریں۔',
        'Taake phone Khairiyat ko band na kare.\n\nXiaomi, Oppo, Vivo, Infinix ya Tecno ho to phone ki Settings mein Khairiyat ka “Autostart” bhi on karein.',
      ),
    ],
    fillscreen: [
      translate('Show calls on the full screen', 'کال پوری اسکرین پر', 'Call poori screen par'),
      translate(
        'So a call or an emergency covers the screen, also when the phone is locked. Turn it on for Khairiyat on the next page.',
        'تاکہ کال یا ایمرجنسی پوری اسکرین پر آئے، فون لاک ہو تب بھی۔ اگلے صفحے پر خیریت کے لیے آن کریں۔',
        'Taake call ya emergency poori screen par aaye, phone lock ho tab bhi. Agle page par Khairiyat ke liye on karein.',
      ),
    ],
    autostart: [
      'Autostart',
      translate(
        'Without this, your phone stops Khairiyat when you close it, and no call or alert arrives.\n\nOn the next page, turn on “Autostart” for Khairiyat. If you see a page about the app instead, look for “Autostart” or “Background” there.',
        'اس کے بغیر ایپ بند کرتے ہی فون خیریت کو روک دیتا ہے، پھر نہ کال آتی ہے نہ الرٹ۔\n\nاگلے صفحے پر خیریت کے سامنے “Autostart” آن کریں۔ ایپ کا صفحہ کھلے تو وہاں “Autostart” یا “Background” تلاش کریں۔',
        'Is ke baghair app band karte hi phone Khairiyat ko rok deta hai, phir na call aati hai na alert.\n\nAgle page par Khairiyat ke samne “Autostart” on karein. App ka page khule to wahan “Autostart” ya “Background” dhoondein.',
      ),
    ],
  }[need];
  return (
    <View style={{ flex: 1 }}>
      <Hero
        tone="way"
        top={
          left > 1
            ? translate(`${left} permissions left`, `${left} اجازتیں باقی`, `${left} ijazatein baqi`)
            : translate('Permission', 'اجازت', 'Ijazat')
        }
        title={title}
      />
      <ScrollView contentContainerStyle={page}>
        {blocked ? (
          <>
            <AppText bold>
              {translate(
                'This is still off. Turn it on like this:',
                'یہ ابھی بند ہے۔ اسے یوں کھولیں:',
                'Yeh abhi band hai. Isay yun kholein:',
              )}
            </AppText>
            {[
              translate(
                'Tap “Open settings” below',
                'نیچے “سیٹنگز کھولیں” دبائیں',
                'Neeche “Settings kholein” dabayein',
              ),
              ...(ios
                ? [
                    need === 'location' || need === 'awake'
                      ? translate(
                          'Tap Location, then “Always”. Also turn on Precise Location.',
                          'Location دبائیں، پھر “Always”۔ Precise Location بھی آن کریں۔',
                          'Location dabayein, phir “Always”. Precise Location bhi on karein.',
                        )
                      : need === 'mic'
                        ? translate('Turn on Microphone', 'Microphone آن کریں', 'Microphone on karein')
                        : translate(
                            'Tap Notifications, then turn on “Allow Notifications”',
                            'Notifications دبائیں، پھر “Allow Notifications” آن کریں',
                            'Notifications dabayein, phir “Allow Notifications” on karein',
                          ),
                  ]
                : [
                    ...(sms && Number(Platform.Version) >= 33
                      ? [
                          translate(
                            'Tap the 3 dots ⋮ at the top, then “Allow restricted settings”. On some phones it is at the bottom of the page.',
                            'اوپر 3 نقطے ⋮ دبائیں، پھر “Allow restricted settings”۔ کچھ فونز میں یہ صفحے کے بالکل نیچے ہوتا ہے۔',
                            'Upar 3 nuqte ⋮ dabayein, phir “Allow restricted settings”. Kuch phones mein yeh page ke bilkul neeche hota hai.',
                          ),
                        ]
                      : []),
                    need === 'battery'
                      ? translate(
                          'Open Battery, then “Unrestricted” or “No restrictions”',
                          'Battery کھولیں، پھر “Unrestricted” یا “No restrictions”',
                          'Battery kholein, phir “Unrestricted” ya “No restrictions”',
                        )
                      : need === 'notify'
                        ? translate(
                            'Open Notifications and turn them on',
                            'Notifications کھول کر آن کریں',
                            'Notifications khol kar on karein',
                          )
                        : translate(
                            `Open Permissions, then ${LABEL[need]}, then ${need === 'location' ? '“Allow all the time”' : 'Allow'}`,
                            `Permissions کھولیں، پھر ${LABEL[need]}، پھر ${need === 'location' ? '“Allow all the time”' : 'Allow'}`,
                            `Permissions kholein, phir ${LABEL[need]}, phir ${need === 'location' ? '“Allow all the time”' : 'Allow'}`,
                          ),
                  ]),
              ...(need === 'location'
                ? [
                    translate(
                      "The phone's own Location must be on too",
                      'فون کی اپنی Location بھی آن ہو',
                      'Phone ki apni Location bhi on ho',
                    ),
                  ]
                : []),
              translate('Come back to Khairiyat', 'واپس خیریت میں آئیں', 'Wapas Khairiyat mein aayein'),
            ].map((step, index) => (
              <AppText key={index}>
                {index + 1}. {step}
              </AppText>
            ))}
            <Button
              kind="main"
              icon="settings"
              label={translate('Open settings', 'سیٹنگز کھولیں', 'Settings kholein')}
              onPress={() => Linking.openSettings()}
            />
          </>
        ) : (
          <AppText>{explanation}</AppText>
        )}
        <Button
          kind={blocked ? 'soft' : 'main'}
          label={
            blocked
              ? translate('Try again', 'دوبارہ کوشش کریں', 'Dobara koshish karein')
              : translate('Allow', 'اجازت دیں', 'Ijazat dein')
          }
          onPress={async () => {
            await allow[need]();
            setTried(true);
            await check();
            sync().catch((error) => console.warn('sync', error));
          }}
        />
        <Button kind="plain" label={translate('Later', 'بعد میں', 'Baad mein')} onPress={() => skip(need)} />
      </ScrollView>
    </View>
  );
}

/** Every permission this phone can use, and whether it is on. In Settings, for everyone. */
export function Permissions({
  child,
  crashOn,
  back,
}: {
  child: boolean;
  crashOn: boolean;
  back: () => void;
}) {
  const { needs, check, ready } = useNeeds(crashOn, child);
  const [open, setOpen] = useState<Need>();
  const [health, setHealth] = useState<AlertHealth>();
  useEffect(() => {
    const load = () =>
      rpc<AlertHealth>('alert_health')
        .then(setHealth)
        .catch((error) => console.warn('health', error));
    savePushToken()
      .catch((error) => console.warn('push', error))
      .then(load);
    const timer = setInterval(load, 10_000);
    return () => clearInterval(timer);
  }, []);
  const broken = health && brokenLink(health, watchesByItself());
  const [watch, setWatch] = useState<{ from: number; last: number } | null>(null);
  useEffect(() => {
    if (!watchesByItself()) return;
    const load = () => {
      lastWatch()
        .then(setWatch)
        .catch(() => {});
    };
    load();
    const subscription = AppState.addEventListener('change', load);
    return () => subscription.remove();
  }, []);
  const [testResult, setTestResult] = useState<'coming' | 'unknown'>();
  useEffect(() => {
    if (open && ready && !needs.includes(open)) setOpen(undefined);
  }, [open, needs, ready]);
  if (open) return <Setup key={open} need={open} left={1} check={check} skip={() => setOpen(undefined)} />;
  const ringing: Need[] = crashStatus()
    ? ['battery', 'fillscreen', ...(phoneSettings.hasAutostart() ? ['autostart' as const] : [])]
    : [];
  const allNeeds: Need[] = child
    ? [
        'notify',
        'location',
        'mic',
        ...(smsPossible() ? ['sms' as const] : []),
        ...(crashOn && crashStatus() ? ['rides' as const] : []),
        ...ringing,
      ]
    : ['notify', 'mic', ...(watchesByItself() ? ['awake' as const] : []), ...ringing];
  const names: Record<Need, string> = {
    notify: translate('Notifications', 'اطلاعات', 'Notifications'),
    location: translate('Location', 'لوکیشن', 'Location'),
    mic: translate('Microphone', 'مائیک', 'Microphone'),
    sms: translate('Emergency SMS', 'ایمرجنسی SMS', 'Emergency SMS'),
    rides: translate('Notice when I ride', 'سواری پہچاننا', 'Sawari pehchanna'),
    battery: translate('Keep running', 'بیک گراؤنڈ میں چلنا', 'Background mein chalna'),
    fillscreen: translate('Calls on the full screen', 'کال پوری اسکرین پر', 'Call poori screen par'),
    autostart: 'Autostart',
    awake: translate('Ring in the background', 'بیک گراؤنڈ میں بجنا', 'Background mein bajna'),
  };
  const testSiren = async () => {
    await savePushToken().catch((error) => console.warn('push', error));
    const known = await rpc<boolean>('test_siren', watchesByItself() ? { p_polls: true } : {});
    setTestResult(known ? 'coming' : 'unknown');
  };
  return (
    <ScrollView>
      <PageHeader title={translate('Permissions', 'اجازتیں', 'Ijazatein')} back={back} />
      {ready &&
        allNeeds.map((need) => {
          const off = needs.includes(need);
          return (
            <ListItem
              key={need}
              title={names[need]}
              subtitle={
                off
                  ? translate(
                      'Off. Tap to turn it on.',
                      'بند ہے۔ آن کرنے کے لیے دبائیں۔',
                      'Band hai. On karne ke liye dabayein.',
                    )
                  : need === 'autostart'
                    ? translate('Tap to check it', 'چیک کرنے کے لیے دبائیں', 'Check karne ke liye dabayein')
                    : translate('On', 'آن', 'On')
              }
              onPress={
                off ? () => setOpen(need) : need === 'autostart' ? phoneSettings.openAutostart : undefined
              }
              right={off ? undefined : <Icon name="check" color={colors.brand} />}
            />
          );
        })}
      <View style={page}>
        <AppText bold>
          {translate('Does this phone ring?', 'کیا یہ فون بجتا ہے؟', 'Kya yeh phone bajta hai?')}
        </AppText>
        <AppText>
          {watchesByItself() &&
            translate(
              'On this iPhone, do not swipe the app away. Only lock the phone. ',
              'اس آئی فون پر ایپ کو سوائپ کر کے بند نہ کریں، صرف فون لاک کریں۔ ',
              'Is iPhone par app ko swipe kar ke band na karein, sirf phone lock karein. ',
            )}
          {translate(
            'Press the button, then close the app and lock the phone. The siren must sound within about a minute.',
            'بٹن دبائیں، پھر ایپ بند کر کے فون لاک کر دیں۔ تقریباً ایک منٹ میں سائرن بجنا چاہیے۔',
            'Button dabayein, phir app band kar ke phone lock kar dein. Takreeban 1 minute mein siren bajna chahiye.',
          )}
        </AppText>
        {health && (
          <AppText bold color={broken ? colors.red : colors.brand}>
            {!broken
              ? translate(
                  'The server can reach this phone',
                  'سرور اس فون تک پہنچ رہا ہے',
                  'Server is phone tak pohanch raha hai',
                )
              : broken.where === 'phone'
                ? translate(
                    'This phone is not connected for alerts. Turn on notifications and open the app again.',
                    'یہ فون الرٹ کے لیے جڑا نہیں ہے۔ Notifications آن کر کے ایپ دوبارہ کھولیں۔',
                    'Yeh phone alert ke liye jura hua nahi hai. Notifications on kar ke app dobara kholein.',
                  )
                : translate(
                    'The server cannot send alerts now',
                    'سرور ابھی الرٹ نہیں بھیج پا رہا',
                    'Server abhi alert nahi bhej pa raha',
                  )}
          </AppText>
        )}
        {watch && (
          <AppText size="small" mute>
            {translate(
              `Last time in the background: from ${time(new Date(watch.from).toISOString())}, still awake at ${time(new Date(watch.last).toISOString())}`,
              `پچھلی بار بیک گراؤنڈ میں: ${time(new Date(watch.from).toISOString())} سے، ${time(new Date(watch.last).toISOString())} تک جاگتی رہی`,
              `Pichli dafa background mein: ${time(new Date(watch.from).toISOString())} se, ${time(new Date(watch.last).toISOString())} tak jaagti rahi`,
            )}
          </AppText>
        )}
        {broken && (
          <AppText size="small" mute selectable>
            {`Code: ${broken.code}`}
          </AppText>
        )}
        <Button
          kind="main"
          label={translate('Test the siren', 'سائرن کا ٹیسٹ', 'Siren ka test')}
          onPress={testSiren}
        />
        {testResult && (
          <AppText bold color={testResult === 'unknown' ? colors.red : colors.brand}>
            {testResult === 'coming'
              ? translate(
                  'Now close the app and lock the phone.',
                  'اب ایپ بند کریں اور فون لاک کریں۔',
                  'Ab app band karein aur phone lock karein.',
                )
              : translate(
                  'This phone is not connected for alerts. Turn on notifications and check the internet, then try again.',
                  'یہ فون الرٹ کے لیے جڑا نہیں ہے۔ Notifications آن کریں، انٹرنیٹ چیک کریں، پھر دوبارہ کوشش کریں۔',
                  'Yeh phone alert ke liye jura hua nahi hai. Notifications on karein, internet check karein, phir dobara koshish karein.',
                )}
          </AppText>
        )}
      </View>
    </ScrollView>
  );
}
