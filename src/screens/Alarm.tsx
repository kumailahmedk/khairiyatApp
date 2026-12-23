import * as SMS from 'expo-sms';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { Linking, ScrollView, View } from 'react-native';
import { alarmStore, cancelAlarm, fireAlarm, type Fired, sync } from '../background';
import { tr } from '../i18n';
import { send } from '../outbox';
import { rpc } from '../supabase';
import type { Contact, Profile, Sos } from '../types';
import { Btn, C, T } from '../ui';

const white = { color: C.white, textAlign: 'center' as const };
const Full = ({ children }: { children: React.ReactNode }) => <View style={{ position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, backgroundColor: C.red, zIndex: 10 }}><ScrollView contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', gap: 14, padding: 24 }}>{children}</ScrollView></View>;
const call = (n: string) => Linking.openURL('tel:' + n);
const Numbers = () => <><Btn kind="white" label={tr('Police 15 ko call', 'پولیس 15 کو کال')} onPress={() => call('15')} /><Btn kind="white" label={tr('Rescue 1122 ko call', 'ریسکیو 1122 کو کال')} onPress={() => call('1122')} /></>;

/** Child's side: the countdown, then who is coming. */
export function ChildAlarm({ me, contacts, active, people, reload }: { me: Profile; contacts: Contact[]; active?: Sos; people: Profile[]; reload: () => Promise<void> }) {
  const alarm = useSyncExternalStore(alarmStore.sub, alarmStore.get);
  const [left, setLeft] = useState(0);
  const [result, setResult] = useState<Fired | null>(null);
  const offline = result && !result.online;
  const fire = async () => { const r = await fireAlarm(); if (r) setResult(r); await reload(); };
  useEffect(() => {
    if (!alarm) return;
    const tick = () => { const n = Math.ceil((alarm.until - Date.now()) / 1000); setLeft(Math.max(0, n)); if (n <= 0) { clearInterval(t); fire(); } };
    const t = setInterval(tick, 250); tick();
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [alarm]);
  if (alarm) return (
    <Full>
      <T big style={white}>{alarm.kind === 'crash' ? tr('Kya tum theek ho?', 'کیا تم ٹھیک ہو؟') : tr('Alert ja raha hai', 'الرٹ جا رہا ہے')}</T>
      <T accessibilityLiveRegion="assertive" style={[white, { fontSize: 88, lineHeight: 100, fontWeight: '800' }]}>{left}</T>
      <Btn kind="white" label={alarm.kind === 'crash' ? tr('Main theek hoon', 'میں ٹھیک ہوں') : tr('Cancel karo', 'کینسل کرو')} onPress={async () => { await cancelAlarm(); }} />
      <Btn kind="white" label={tr('Abhi madad bhejo', 'ابھی مدد بھیجو')} onPress={fire} />
    </Full>
  );
  if (offline && !active) return (
    <Full>
      <T big style={white}>{result.texted ? tr(`SIM se ${result.texted} contacts ko SMS chala gaya`, `سم سے ${result.texted} رابطوں کو SMS چلا گیا`) : tr('Internet nahi hai, alert abhi nahi gaya', 'انٹرنیٹ نہیں ہے، الرٹ ابھی نہیں گیا')}</T>
      <T style={white}>{tr('Ammi Abbu ki app mein alert internet aate hi jayega. Abhi call karein.', 'امی ابو کی ایپ میں الرٹ انٹرنیٹ آتے ہی جائے گا۔ ابھی کال کریں۔')}</T>
      <Numbers />
      {contacts.length > 0 && !result.texted && <Btn kind="white" label={tr('Contacts ko SMS', 'رابطوں کو SMS')} onPress={() => SMS.sendSMSAsync(contacts.map((c) => c.phone), tr(`${me.name} ko madad chahiye`, `${me.name} کو مدد چاہیے`))} />}
      <Btn kind="white" label={tr('Wapas', 'واپس')} onPress={() => setResult(null)} />
    </Full>
  );
  if (!active) return null;
  const by = people.find((p) => p.id === active.acked_by)?.name;
  return (
    <Full>
      <T big style={white}>{by ? tr(`${by} ko alert mil gaya, madad aa rahi hai`, `${by} کو الرٹ مل گیا، مدد آ رہی ہے`) : tr('Alert chala gaya', 'الرٹ چلا گیا')}</T>
      <Numbers />
      <Btn kind="white" label={tr('Ab main theek hoon', 'اب میں ٹھیک ہوں')} onPress={async () => { await send('sos_cancel', { p_id: active.id }); await sync(); await reload(); }} />
    </Full>
  );
}

/** Parent's side: covers the whole app until someone answers. */
export function ParentAlarm({ sos, child, reload }: { sos: Sos; child?: Profile; reload: () => Promise<void> }) {
  const name = child?.name ?? '';
  return (
    <Full>
      <T big style={white}>{sos.kind === 'crash' ? tr(`Shayad ${name} ka accident hua hai!`, `شاید ${name} کا حادثہ ہوا ہے!`) : tr(`${name} ko madad chahiye!`, `${name} کو مدد چاہیے!`)}</T>
      {sos.lat !== null && <Btn kind="white" label={tr('Map par dekhein', 'نقشے پر دیکھیں')} onPress={() => Linking.openURL(`https://www.google.com/maps/search/?api=1&query=${sos.lat},${sos.lng}`)} />}
      <Numbers />
      <Btn kind="white" label={tr('Main sambhal raha/rahi hoon', 'میں سنبھال رہا/رہی ہوں')} onPress={async () => { await rpc('sos_ack', { p_id: sos.id }); await reload(); }} />
      <T style={white}>{tr('Jawab na dein to har minute agle emergency contact ko SMS jayega.', 'جواب نہ دیں تو ہر منٹ اگلے ایمرجنسی رابطے کو SMS جائے گا۔')}</T>
    </Full>
  );
}
