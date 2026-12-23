import * as Notifications from 'expo-notifications';
import Constants from 'expo-constants';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { registerBackground, sync } from './src/background';
import { tr, useUrdu } from './src/i18n';
import { ChildAlarm, ParentAlarm } from './src/screens/Alarm';
import { Auth } from './src/screens/Auth';
import { Chat } from './src/screens/Chat';
import { Child } from './src/screens/Child';
import { Parent } from './src/screens/Parent';
import { Settings } from './src/screens/Settings';
import { configured, rows, rpc, supabase } from './src/supabase';
import type { Profile } from './src/types';
import { Btn, C, Card, T } from './src/ui';
import { useFamily } from './src/useFamily';

async function savePushToken() {
  const p = await Notifications.requestPermissionsAsync();
  const projectId = Constants.expoConfig?.extra?.eas?.projectId;
  if (!p.granted || !projectId) return;
  await rpc('set_push_token', { p_token: (await Notifications.getExpoPushTokenAsync({ projectId })).data });
}

export default function App() {
  useUrdu();
  const [uid, setUid] = useState<string | null | undefined>(undefined);
  const [me, setMe] = useState<Profile | null | undefined>(undefined);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setUid(data.session?.user.id ?? null));
    const { data } = supabase.auth.onAuthStateChange((_e, s) => setUid(s?.user.id ?? null));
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
      <SafeAreaView style={{ flex: 1, backgroundColor: C.teal }}>
        <StatusBar style="light" />
        {!configured ? <Message text={tr('.env file mein Supabase URL aur key daalein. README dekhein.', '.env فائل میں Supabase URL اور key ڈالیں۔ README دیکھیں۔')} />
          : failed && !me ? <Message text={tr('Internet nahi mila', 'انٹرنیٹ نہیں ملا')} retry={loadMe} />
          : uid === undefined || (uid && me === undefined) ? <ActivityIndicator style={{ flex: 1 }} color={C.white} size="large" />
          : uid && me?.family_id ? <Home key={me.id} me={me} />
          : <Auth key={uid ?? 'out'} signedIn={!!uid} onDone={loadMe} />}
      </SafeAreaView>
    </SafeAreaProvider>
  );
}
const Message = ({ text, retry }: { text: string; retry?: () => Promise<void> }) => <View style={{ flex: 1, justifyContent: 'center', padding: 16 }}><Card><T>{text}</T>{retry && <Btn kind="main" label={tr('Dobara', 'دوبارہ')} onPress={retry} />}</Card></View>;

type Tab = 'home' | 'chat' | 'settings';
function Home({ me }: { me: Profile }) {
  const { data, error, reload } = useFamily(me.family_id!);
  const [tab, setTab] = useState<Tab>('home');
  const [childId, setChildId] = useState<string>();
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 15_000); return () => clearInterval(t); }, []);
  useEffect(() => { registerBackground(me.role).then(savePushToken).catch((e) => console.warn('setup', e)); }, [me.role]);
  // When a parent changes a setting while the child has the app open, follow it at once.
  const mine = data.controls.find((c) => c.child_id === me.id);
  const signature = mine && `${mine.location_on}${mine.crash_level}`;
  const mySos = data.sos.find((s) => s.user_id === me.id);
  useEffect(() => { if (me.role === 'child' && signature) sync().catch((e) => console.warn('sync', e)); }, [me.role, signature, mySos?.id]);

  const alert = me.role === 'parent' ? data.sos.find((s) => s.status === 'active') : undefined;
  const tabs: [Tab, string][] = [['home', tr('Ghar', 'گھر')], ['chat', tr('Chat', 'چیٹ')], ['settings', tr('Settings', 'سیٹنگز')]];
  return (
    <View style={{ flex: 1 }}>
      {error && <T style={{ backgroundColor: C.sun, textAlign: 'center' }}>{tr('Internet nahi, purani maloomat dikh rahi hai', 'انٹرنیٹ نہیں، پرانی معلومات دکھ رہی ہے')}</T>}
      <View style={{ flex: 1 }}>
        {tab === 'chat' ? <Chat me={me} data={data} reload={reload} />
          : tab === 'settings' ? <Settings me={me} data={data} reload={reload} childId={childId} setChildId={setChildId} />
          : me.role === 'child' ? <Child me={me} data={data} now={now} reload={reload} />
          : <Parent data={data} now={now} reload={reload} childId={childId} setChildId={setChildId} />}
      </View>
      <View style={{ flexDirection: 'row', backgroundColor: C.deep, padding: 6, gap: 6 }} accessibilityRole="tablist">
        {tabs.map(([k, label]) => <Pressable key={k} accessibilityRole="tab" accessibilityState={{ selected: tab === k }} onPress={() => setTab(k)} style={{ flex: 1, minHeight: 50, borderRadius: 14, justifyContent: 'center', backgroundColor: tab === k ? C.sun : undefined }}><T bold style={{ textAlign: 'center', color: tab === k ? C.ink : C.white }}>{label}</T></Pressable>)}
      </View>
      {me.role === 'child' && <ChildAlarm me={me} contacts={data.contacts} active={mySos} people={data.people} reload={reload} />}
      {alert && <ParentAlarm sos={alert} child={data.people.find((p) => p.id === alert.user_id)} reload={reload} />}
    </View>
  );
}
