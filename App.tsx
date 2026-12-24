import * as Notifications from 'expo-notifications';
import Constants from 'expo-constants';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, AppState, Pressable, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { registerBackground, savePushToken, sync } from './src/background';
import { getLang, languageReady, tr, useLang } from './src/i18n';
import { childTimers, parentTimer } from './src/remind';
import { ChildAlarm, ParentAlarm } from './src/screens/Alarm';
import { Auth } from './src/screens/Auth';
import { Chat } from './src/screens/Chat';
import { type Active, CallMenu, CallScreen, newCall } from './src/screens/Call';
import { Child } from './src/screens/Child';
import { Parent } from './src/screens/Parent';
import { Setup, useNeeds } from './src/screens/Setup';
import { Settings, type SettingsPage } from './src/screens/Settings';
import { configured, rows, rpc, supabase } from './src/supabase';
import type { Profile } from './src/types';
import { Btn, C, Head, Icon, type IconName, page, T } from './src/ui';
import { unread } from './src/policy';
import { kidsOf, useFamily } from './src/useFamily';
import { useSeen } from './src/useSeen';

export default function App() {
  useLang();
  const [uid, setUid] = useState<string | null | undefined>(undefined);
  const [me, setMe] = useState<Profile | null | undefined>(undefined);
  const [failed, setFailed] = useState(false);
  const [anon, setAnon] = useState(false); // a child's session has no email
  useEffect(() => {
    languageReady.then(() => supabase.auth.getSession()).then(({ data }) => { setAnon(!!data.session?.user.is_anonymous); setUid(data.session?.user.id ?? null); });
    const { data } = supabase.auth.onAuthStateChange((e, s) => { if (e === 'INITIAL_SESSION') return; setAnon(!!s?.user.is_anonymous); setUid(s?.user.id ?? null); });
    return () => data.subscription.unsubscribe();
  }, []);
  const loadMe = useCallback(async () => {
    const { data } = await supabase.auth.getSession();
    const id = data.session?.user.id;
    if (!id) { setMe(null); return; }
    try { setMe((await rows<Profile>(supabase.from('profiles').select('*').eq('id', id)))[0] ?? null); setFailed(false); }
    catch (e) { console.warn('me', e); setFailed(true); }
  }, []);
  useEffect(() => { if (uid !== undefined) loadMe(); }, [uid, loadMe]);

  return (
    <SafeAreaProvider>
      <SafeAreaView edges={['bottom', 'left', 'right']} style={{ flex: 1, backgroundColor: C.white }}>
        {!configured ? <Message text={tr('Add your Supabase URL and key to the .env file. See README.', '.env فائل میں Supabase URL اور key ڈالیں۔ README دیکھیں۔', '.env file mein Supabase URL aur key daalein. README dekhein.')} />
          : failed && !me ? <Message text={tr('No internet', 'انٹرنیٹ نہیں ملا', 'Internet nahi mila')} retry={loadMe} />
          : uid === undefined || (uid && !anon && me === undefined) ? <ActivityIndicator style={{ flex: 1 }} color={C.brand} size="large" />
          : uid && me?.family_id ? <Home key={me.id} me={me} />
          : <Auth signedIn={!!uid && !anon} key={uid && !anon ? uid : 'out'} onDone={loadMe} />}
      </SafeAreaView>
    </SafeAreaProvider>
  );
}
const Message = ({ text, retry }: { text: string; retry?: () => Promise<void> }) => <View><Head title={text} />{retry && <View style={page}><Btn kind="main" label={tr('Try again', 'دوبارہ', 'Dobara')} onPress={retry} /></View>}</View>;

type Tab = 'home' | 'watch' | 'chat' | 'settings';
function Home({ me }: { me: Profile }) {
  const { data, error, loaded, reload } = useFamily(me.family_id!);
  const lang = useLang();
  const [tab, setTab] = useState<Tab>('home'), [start, setStart] = useState<SettingsPage>('menu');
  const [childId, setChildId] = useState<string>();
  const { seen, mark } = useSeen(me.id);
  const [talk, setTalk] = useState<string>();
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 15_000); return () => clearInterval(t); }, []);
  useEffect(() => { registerBackground(me.role).catch((e) => console.warn('setup', e)).then(savePushToken).catch((e) => console.warn('push', e)); }, [me.role]);
  const grown = useNeeds(false, false); // a child's screen asks for its own
  const [menu, setMenu] = useState<string[]>(), [call, setCall] = useState<Active>();
  const [doneCalls, setDoneCalls] = useState<string[]>([]);
  // The live connection can drop without a sign. A call must not be missed for that, so look now and then.
  useEffect(() => {
    const t = setInterval(() => { if (AppState.currentState === 'active') rows<{ id: string }>(supabase.rpc('my_calls')).then((x) => { if (x.length) reload(); }).catch(() => {}); }, 8_000);
    return () => clearInterval(t);
  }, [reload]);
  // A call to this phone opens by itself, unless another call is on.
  const incoming = data.calls.find((c) => c.to_id === me.id && !doneCalls.includes(c.id)), caller = data.people.find((p) => p.id === incoming?.from_id);
  useEffect(() => { if (!call && incoming && caller) { setMenu(undefined); setCall({ id: incoming.id, other: caller, offer: incoming.offer }); } }, [call, incoming, caller]);
  const news = useMemo(() => (seen ? unread(data.messages, me.id, seen, now) : []), [data.messages, me.id, seen, now]);
  // A push that arrives while the app is open means something changed: show it at once.
  useEffect(() => { const s = Notifications.addNotificationReceivedListener(() => { reload(); }); return () => s.remove(); }, [reload]);
  // Alerts from the server come in this person's language.
  useEffect(() => { rpc('set_lang', { p_lang: getLang() }).catch((e) => console.warn('lang', e)); }, [lang]);
  // When a parent changes a setting while the child has the app open, follow it at once.
  const mine = data.controls.find((c) => c.child_id === me.id);
  const signature = mine && `${mine.location_on}${mine.crash_level}${mine.crash_always}${mine.location_always}${mine.locate_at}`;
  const mySos = data.sos.find((s) => s.user_id === me.id);
  useEffect(() => { if (me.role === 'child' && signature) sync().catch((e) => console.warn('sync', e)); }, [me.role, signature, mySos?.id]);

  const kids = kidsOf(me, data);
  // Timers in the phone. A parent gets one only while push is not set up; otherwise the server tells them.
  const myOuting = data.outings.find((o) => o.user_id === me.id), myTrip = data.trips.find((t) => t.user_id === me.id);
  const due = loaded ? kids.map((k) => `${k.id}|${k.name}|${data.outings.find((o) => o.user_id === k.id)?.back_at ?? ''}`).join('\n') : '';
  useEffect(() => { if (loaded && me.role === 'child') childTimers(myOuting, myTrip).catch((e) => console.warn('timer', e)); }, [loaded, me.role, myOuting?.back_at, myTrip?.eta, lang]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!due || Constants.expoConfig?.extra?.eas?.projectId) return;
    for (const line of due.split('\n')) { const [id, name, at] = line.split('|'); parentTimer(id, name, at || null).catch((e) => console.warn('timer', e)); }
  }, [due, lang]);
  const [told, setTold] = useState<string[]>([]);
  const alert = data.sos.find((s) => s.status === 'active' && !told.includes(s.id) && kids.some((k) => k.id === s.user_id));
  // Someone under 18 cannot mark an alarm as handled: that would stop the SMS to the emergency contacts.
  const young = me.role === 'child' && new Date().getFullYear() - (me.birth_year ?? 0) < 18;
  const tabs: [Tab, string, IconName][] = [
    ['home', tr('Home', 'خبر', 'Khabar'), 'home'],
    ...(me.role === 'child' && kids.length ? [['watch', tr('Siblings', 'بھائی بہن', 'Bhai behan'), 'people'] as [Tab, string, IconName]] : []),
    ['chat', tr('Chat', 'چیٹ', 'Chat'), 'chat'],
    ['settings', tr('Settings', 'سیٹنگز', 'Settings'), 'settings'],
  ];
  return (
    <View style={{ flex: 1 }}>
      {error && <T size="small" bold center style={{ backgroundColor: C.note, paddingTop: 40, paddingBottom: 6 }}>{tr('No internet. Showing older information.', 'انٹرنیٹ نہیں، پرانی معلومات دکھ رہی ہے', 'Internet nahi, purani maloomat dikh rahi hai')}</T>}
      <View style={{ flex: 1 }}>
        {tab === 'chat' ? <Chat call={(p) => setCall(newCall(p))} start={talk} news={news} read={mark} me={me} data={data} reload={reload} />
          : tab === 'settings' ? <Settings start={start} me={me} data={data} reload={reload} childId={childId} setChildId={setChildId} />
          : tab === 'home' && me.role === 'child' ? <Child call={() => setMenu(data.people.filter((p) => p.role !== 'child').map((p) => p.id))} me={me} data={data} now={now} reload={reload} />
          : me.role !== 'child' && grown.next ? <Setup key={grown.next} need={grown.next} left={grown.needs.length} check={grown.check} skip={grown.skip} />
          : <Parent call={(p) => setMenu([p.id])} news={news} read={mark} chat={(id) => { setTalk(id); setTab('chat'); }} me={me} open={(p) => { setStart(p); setTab('settings'); }} data={data} now={now} reload={reload} childId={childId} setChildId={setChildId} />}
      </View>
      <View style={{ flexDirection: 'row', borderTopWidth: 1, borderTopColor: C.line }} accessibilityRole="tablist">
        {tabs.map(([k, label, icon]) => {
          const color = tab === k ? C.brand : C.mute;
          return (
            <Pressable key={k} accessibilityRole="tab" accessibilityLabel={label} accessibilityState={{ selected: tab === k }} onPress={() => { setStart('menu'); setTalk(undefined); setTab(k); }} style={{ flex: 1, minHeight: 62, alignItems: 'center', justifyContent: 'center', gap: 2 }}>
              <View><Icon name={icon} color={color} />{k === 'chat' && news.length > 0 && <View accessibilityLabel={tr('New message', 'نیا پیغام', 'Naya paigham')} style={{ position: 'absolute', top: -3, right: -6, width: 12, height: 12, borderRadius: 6, backgroundColor: C.brand, borderWidth: 2, borderColor: C.white }} />}</View>
              <T size="small" bold color={color}>{label}</T>
            </Pressable>
          );
        })}
      </View>
      {menu && <CallMenu me={me} people={data.people.filter((p) => menu.includes(p.id))} back={() => setMenu(undefined)} start={(p) => { setMenu(undefined); setCall(newCall(p)); }} reload={reload} />}
      {call && <CallScreen key={call.id} call={call} close={() => { setDoneCalls((x) => [...x, call.id]); setCall(undefined); }} />}
      {me.role === 'child' && <ChildAlarm me={me} contacts={data.contacts} active={mySos} people={data.people} reload={reload} />}
      {alert && <ParentAlarm sos={alert} child={data.people.find((p) => p.id === alert.user_id)} reload={reload} hide={young ? () => setTold([...told, alert.id]) : undefined} />}
    </View>
  );
}
