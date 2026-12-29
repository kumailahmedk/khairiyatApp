import * as Notifications from 'expo-notifications';
import Constants from 'expo-constants';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, AppState, Pressable, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { registerBackground, savePushToken, setAppIsOpen, stopSiren, sync } from './src/background';
import { getLang, languageReady, translate, useLang } from './src/i18n';
import { childTimers, parentTimer } from './src/remind';
import { ChildAlarm, ParentAlarm } from './src/screens/Alarm';
import { Auth } from './src/screens/Auth';
import { Chat } from './src/screens/Chat';
import { type Active, CallMenu, CallScreen, newCall, newVideoCall } from './src/screens/Call';
import { Child } from './src/screens/Child';
import { Parent } from './src/screens/Parent';
import { keepAwake } from './src/iphoneWatch';
import { Setup, useNeeds } from './src/screens/Setup';
import { Settings, type SettingsPage } from './src/screens/Settings';
import { configured, rows, rpc, supabase } from './src/supabase';
import type { Profile } from './src/types';
import { Button, colors, PageHeader, Icon, type IconName, page, AppText } from './src/ui';
import { unread } from './src/policy';
import { childrenOf, useFamily } from './src/useFamily';
import { useSeen } from './src/useSeen';

export default function App() {
  useLang();
  const [userId, setUid] = useState<string | null | undefined>(undefined);
  const [me, setMe] = useState<Profile | null | undefined>(undefined);
  const [failed, setFailed] = useState(false);
  const [isAnonymous, setIsAnonymous] = useState(false); // a child's session has no email
  useEffect(() => {
    languageReady
      .then(() => supabase.auth.getSession())
      .then(({ data }) => {
        setIsAnonymous(!!data.session?.user.is_anonymous);
        setUid(data.session?.user.id ?? null);
      });
    const { data } = supabase.auth.onAuthStateChange((authEvent, session) => {
      if (authEvent === 'INITIAL_SESSION') return;
      setIsAnonymous(!!session?.user.is_anonymous);
      setUid(session?.user.id ?? null);
    });
    return () => data.subscription.unsubscribe();
  }, []);
  const loadMe = useCallback(async () => {
    const { data } = await supabase.auth.getSession();
    const id = data.session?.user.id;
    if (!id) {
      setMe(null);
      return;
    }
    try {
      setMe((await rows<Profile>(supabase.from('profiles').select('*').eq('id', id)))[0] ?? null);
      setFailed(false);
    } catch (error) {
      console.warn('me', error);
      setFailed(true);
    }
  }, []);
  useEffect(() => {
    if (userId !== undefined) loadMe();
  }, [userId, loadMe]);

  return (
    <SafeAreaProvider>
      <SafeAreaView edges={['bottom', 'left', 'right']} style={{ flex: 1, backgroundColor: colors.white }}>
        {!configured ? (
          <Message
            text={translate(
              'Add your Supabase URL and key to the .env file. See README.',
              '.env فائل میں Supabase URL اور key ڈالیں۔ README دیکھیں۔',
              '.env file mein Supabase URL aur key daalein. README dekhein.',
            )}
          />
        ) : failed && !me ? (
          <Message text={translate('No internet', 'انٹرنیٹ نہیں ملا', 'Internet nahi mila')} retry={loadMe} />
        ) : userId === undefined || (userId && !isAnonymous && me === undefined) ? (
          <ActivityIndicator style={{ flex: 1 }} color={colors.brand} size="large" />
        ) : userId && me?.family_id ? (
          <Home key={me.id} me={me} />
        ) : (
          <Auth
            signedIn={!!userId && !isAnonymous}
            key={userId && !isAnonymous ? userId : 'out'}
            onDone={loadMe}
          />
        )}
      </SafeAreaView>
    </SafeAreaProvider>
  );
}
const Message = ({ text, retry }: { text: string; retry?: () => Promise<void> }) => (
  <View>
    <PageHeader title={text} />
    {retry && (
      <View style={page}>
        <Button kind="main" label={translate('Try again', 'دوبارہ', 'Dobara')} onPress={retry} />
      </View>
    )}
  </View>
);

type Tab = 'home' | 'watch' | 'chat' | 'settings';
function Home({ me }: { me: Profile }) {
  const { data, error, loaded, reload } = useFamily(me.family_id!);
  const lang = useLang();
  const [activeTab, setActiveTab] = useState<Tab>('home');
  const [settingsStartPage, setSettingsStartPage] = useState<SettingsPage>('menu');
  const [childId, setChildId] = useState<string>();
  const { seen: readUntil, mark: markAsRead } = useSeen(me.id);
  const [openConversation, setOpenConversation] = useState<string>();
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 15_000);
    return () => clearInterval(timer);
  }, []);
  useEffect(() => {
    registerBackground(me.role)
      .catch((error) => console.warn('setup', error))
      .then(savePushToken)
      .catch((error) => console.warn('push', error))
      .then(keepAwake)
      .catch((error) => console.warn('keep awake', error));
  }, [me.role]);
  useEffect(() => {
    const update = () => {
      setAppIsOpen(AppState.currentState === 'active');
      if (AppState.currentState === 'active') keepAwake().catch((error) => console.warn('keep awake', error));
    };
    update();
    const subscription = AppState.addEventListener('change', update);
    return () => subscription.remove();
  }, [lang]);
  // The phone got a new address from Google or Apple while the app was open.
  useEffect(() => {
    let lastAddress = '';
    const subscription = Notifications.addPushTokenListener((address) => {
      // Saving asks the phone for its address, which can call this again with the same one.
      if (address.data === lastAddress) return;
      lastAddress = address.data;
      savePushToken().catch((error) => console.warn('push', error));
    });
    return () => subscription.remove();
  }, []);
  const adultNeeds = useNeeds(false, false); // a child's screen asks for its own
  const [callMenuPeople, setCallMenuPeople] = useState<string[]>();
  const [activeCall, setActiveCall] = useState<Active>();
  const [finishedCallIds, setFinishedCallIds] = useState<string[]>([]);
  // The live connection can drop without a sign. A call must not be missed for that, so look now and then.
  useEffect(() => {
    const timer = setInterval(() => {
      if (AppState.currentState === 'active')
        rows<{ id: string }>(supabase.rpc('my_calls'))
          .then((ringing) => {
            if (ringing.length) reload();
          })
          .catch(() => {});
    }, 8_000);
    return () => clearInterval(timer);
  }, [reload]);
  // A call to this phone opens by itself, unless another call is on.
  const incoming = data.calls.find(
    (callRow) => callRow.to_id === me.id && !finishedCallIds.includes(callRow.id),
  );
  const caller = data.people.find((person) => person.id === incoming?.from_id);
  useEffect(() => {
    if (!activeCall && incoming && caller) {
      setCallMenuPeople(undefined);
      setActiveCall({ id: incoming.id, other: caller, offer: incoming.offer, video: incoming.video });
    }
  }, [activeCall, incoming, caller]);
  const unreadMessages = useMemo(
    () => (readUntil ? unread(data.messages, me.id, readUntil, now) : []),
    [data.messages, me.id, readUntil, now],
  );
  // A push that arrives while the app is open means something changed: show it at once.
  useEffect(() => {
    const subscription = Notifications.addNotificationReceivedListener(() => {
      reload();
    });
    return () => subscription.remove();
  }, [reload]);
  // Alerts from the server come in this person's language.
  useEffect(() => {
    rpc('set_lang', { p_lang: getLang() }).catch((error) => console.warn('lang', error));
  }, [lang]);
  // When a parent changes a setting while the child has the app open, follow it at once.
  const mySettings = data.controls.find((settings) => settings.child_id === me.id);
  const settingsSignature =
    mySettings &&
    `${mySettings.location_on}${mySettings.crash_level}${mySettings.crash_always}${mySettings.location_always}${mySettings.locate_at}`;
  const mySos = data.sos.find((activeAlert) => activeAlert.user_id === me.id);
  useEffect(() => {
    if (me.role === 'child' && settingsSignature) sync().catch((error) => console.warn('sync', error));
  }, [me.role, settingsSignature, mySos?.id]);

  const kids = childrenOf(me, data);
  // Timers in the phone. A parent gets one only while push is not set up; otherwise the server tells them.
  const myOuting = data.outings.find((outing) => outing.user_id === me.id);
  const myTrip = data.trips.find((trip) => trip.user_id === me.id);
  const returnTimes = loaded
    ? kids
        .map(
          (child) =>
            `${child.id}|${child.name}|${data.outings.find((outing) => outing.user_id === child.id)?.back_at ?? ''}`,
        )
        .join('\n')
    : '';
  useEffect(() => {
    if (loaded && me.role === 'child')
      childTimers(myOuting, myTrip).catch((error) => console.warn('timer', error));
  }, [loaded, me.role, myOuting?.back_at, myTrip?.eta, lang]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!returnTimes || Constants.expoConfig?.extra?.eas?.projectId) return;
    for (const line of returnTimes.split('\n')) {
      const [id, name, at] = line.split('|');
      parentTimer(id, name, at || null).catch((error) => console.warn('timer', error));
    }
  }, [returnTimes, lang]);
  const [dismissedAlertIds, setDismissedAlertIds] = useState<string[]>([]);
  const activeAlert = data.sos.find(
    (activeAlert) =>
      activeAlert.status === 'active' &&
      !dismissedAlertIds.includes(activeAlert.id) &&
      kids.some((child) => child.id === activeAlert.user_id),
  );
  // Someone under 18 cannot mark an alarm as handled: that would stop the SMS to the emergency contacts.
  const isMinor = me.role === 'child' && new Date().getFullYear() - (me.birth_year ?? 0) < 18;
  const tabs: [Tab, string, IconName][] = [
    ['home', translate('Home', 'خبر', 'Khabar'), 'home'],
    ...(me.role === 'child' && kids.length
      ? [['watch', translate('Siblings', 'بھائی بہن', 'Bhai behan'), 'people'] as [Tab, string, IconName]]
      : []),
    ['chat', translate('Chat', 'چیٹ', 'Chat'), 'chat'],
    ['settings', translate('Settings', 'سیٹنگز', 'Settings'), 'settings'],
  ];
  return (
    <View style={{ flex: 1 }} onTouchStart={stopSiren}>
      {error && (
        <AppText
          size="small"
          bold
          center
          style={{ backgroundColor: colors.note, paddingTop: 40, paddingBottom: 6 }}
        >
          {translate(
            'No internet. Showing older information.',
            'انٹرنیٹ نہیں، پرانی معلومات دکھ رہی ہے',
            'Internet nahi, purani maloomat dikh rahi hai',
          )}
        </AppText>
      )}
      <View style={{ flex: 1 }}>
        {activeTab === 'chat' ? (
          <Chat
            call={(person) => setActiveCall(newCall(person))}
            start={openConversation}
            news={unreadMessages}
            read={markAsRead}
            me={me}
            data={data}
            reload={reload}
          />
        ) : activeTab === 'settings' ? (
          <Settings
            start={settingsStartPage}
            me={me}
            data={data}
            reload={reload}
            childId={childId}
            setChildId={setChildId}
          />
        ) : activeTab === 'home' && me.role === 'child' ? (
          <Child
            call={() =>
              setCallMenuPeople(
                data.people.filter((person) => person.role !== 'child').map((person) => person.id),
              )
            }
            liveVideo={() => {
              const parent = data.people.find((person) => person.role !== 'child');
              if (parent) setActiveCall(newVideoCall(parent));
            }}
            me={me}
            data={data}
            now={now}
            reload={reload}
          />
        ) : me.role !== 'child' && adultNeeds.next ? (
          <Setup
            key={adultNeeds.next}
            need={adultNeeds.next}
            left={adultNeeds.needs.length}
            check={adultNeeds.check}
            skip={adultNeeds.skip}
          />
        ) : (
          <Parent
            call={(person) => setCallMenuPeople([person.id])}
            news={unreadMessages}
            read={markAsRead}
            onReply={(id) => {
              setOpenConversation(id);
              setActiveTab('chat');
            }}
            me={me}
            open={(page) => {
              setSettingsStartPage(page);
              setActiveTab('settings');
            }}
            data={data}
            now={now}
            reload={reload}
            childId={childId}
            setChildId={setChildId}
          />
        )}
      </View>
      <View
        style={{ flexDirection: 'row', borderTopWidth: 1, borderTopColor: colors.line }}
        accessibilityRole="tablist"
      >
        {tabs.map(([tabName, label, icon]) => {
          const color = activeTab === tabName ? colors.brand : colors.mute;
          return (
            <Pressable
              key={tabName}
              accessibilityRole="tab"
              accessibilityLabel={label}
              accessibilityState={{ selected: activeTab === tabName }}
              onPress={() => {
                setSettingsStartPage('menu');
                setOpenConversation(undefined);
                setActiveTab(tabName);
              }}
              style={{ flex: 1, minHeight: 62, alignItems: 'center', justifyContent: 'center', gap: 2 }}
            >
              <View>
                <Icon name={icon} color={color} />
                {tabName === 'chat' && unreadMessages.length > 0 && (
                  <View
                    accessibilityLabel={translate('New message', 'نیا پیغام', 'Naya paigham')}
                    style={{
                      position: 'absolute',
                      top: -3,
                      right: -6,
                      width: 12,
                      height: 12,
                      borderRadius: 6,
                      backgroundColor: colors.brand,
                      borderWidth: 2,
                      borderColor: colors.white,
                    }}
                  />
                )}
              </View>
              <AppText size="small" bold color={color}>
                {label}
              </AppText>
            </Pressable>
          );
        })}
      </View>
      {callMenuPeople && (
        <CallMenu
          me={me}
          people={data.people.filter((person) => callMenuPeople.includes(person.id))}
          back={() => setCallMenuPeople(undefined)}
          start={(person) => {
            setCallMenuPeople(undefined);
            setActiveCall(newCall(person));
          }}
          reload={reload}
        />
      )}
      {activeCall && (
        <CallScreen
          key={activeCall.id}
          call={activeCall}
          close={() => {
            setFinishedCallIds((previous) => [...previous, activeCall.id]);
            setActiveCall(undefined);
          }}
        />
      )}
      {me.role === 'child' && (
        <ChildAlarm me={me} contacts={data.contacts} active={mySos} people={data.people} reload={reload} />
      )}
      {activeAlert && (
        <ParentAlarm
          sos={activeAlert}
          child={data.people.find((person) => person.id === activeAlert.user_id)}
          reload={reload}
          hide={isMinor ? () => setDismissedAlertIds([...dismissedAlertIds, activeAlert.id]) : undefined}
        />
      )}
    </View>
  );
}
