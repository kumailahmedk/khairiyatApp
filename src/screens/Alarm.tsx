import { getRecordingPermissionsAsync, useAudioRecorder } from 'expo-audio';
import * as SMS from 'expo-sms';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { Linking, ScrollView, View } from 'react-native';
import { alarmStore, cancelAlarm, fireAlarm, firedStore, sync } from '../background';
import { useAddress } from '../address';
import { tr } from '../i18n';
import { send } from '../outbox';
import { rpc } from '../supabase';
import type { Contact, Profile, Sos } from '../types';
import { StatusBar } from 'expo-status-bar';
import { Btn, C, T } from '../ui';
import { announce, playVoice, sendVoice, SMALL, startRecording, stopRecording, stopSound } from '../voice';

const white = { color: C.white, textAlign: 'center' as const };
const Full = ({ children }: { children: React.ReactNode }) => <View style={{ position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, backgroundColor: C.red, zIndex: 10 }}><StatusBar style="light" /><ScrollView contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', gap: 14, padding: 24 }}>{children}</ScrollView></View>;
/** Opens WhatsApp with the message written. Without a number, the person picks the chats. Pressing Send is up to them. */
const whatsApp = (text: string, phone = '') => Linking.openURL(`https://wa.me/${phone.replace(/\D/g, '')}?text=${encodeURIComponent(text)}`);
const needsHelp = (name: string, at?: { lat: number | null; lng: number | null }) => {
  const link = at && at.lat !== null ? ` https://maps.google.com/?q=${at.lat},${at.lng}` : '';
  return tr(`${name} needs help!${link}`, `${name} کو مدد چاہیے!${link}`, `${name} ko madad chahiye!${link}`);
};
const call = (n: string) => Linking.openURL('tel:' + n);
const Numbers = () => <><Btn kind="white" icon="phone" label={tr('Call Police 15', 'پولیس 15 کو کال', 'Police 15 ko call')} onPress={() => call('15')} /><Btn kind="white" icon="phone" label={tr('Call Rescue 1122', 'ریسکیو 1122 کو کال', 'Rescue 1122 ko call')} onPress={() => call('1122')} /></>;

/** Child's side: the countdown, then who is coming. */
export function ChildAlarm({ me, contacts, active, people, reload }: { me: Profile; contacts: Contact[]; active?: Sos; people: Profile[]; reload: () => Promise<void> }) {
  const alarm = useSyncExternalStore(alarmStore.sub, alarmStore.get);
  const [left, setLeft] = useState(0);
  const result = useSyncExternalStore(firedStore.sub, firedStore.get);
  const offline = result && !result.online;
  const recorder = useAudioRecorder(SMALL);
  const [recording, setRecording] = useState(false);
  const fire = async () => {
    const a = alarmStore.get();
    const voice = a?.voice ? await stopRecording(recorder) : null;
    setRecording(false);
    await fireAlarm();
    if (a && voice) sendVoice(a.id, voice).then(reload);
    await reload();
  };
  // "Speak": the recording starts by itself. Without the microphone it is an ordinary alert.
  useEffect(() => {
    if (!alarm?.voice) return;
    let on = true;
    (async () => {
      if (!(await getRecordingPermissionsAsync()).granted || !on) return;
      await startRecording(recorder);
      if (on) setRecording(true); else await stopRecording(recorder);
    })().catch((e) => console.warn('record', e));
    return () => { on = false; };
  }, [alarm]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!alarm) return;
    const tick = () => { const n = Math.ceil((alarm.until - Date.now()) / 1000); setLeft(Math.max(0, n)); if (n <= 0) { clearInterval(t); fire(); } };
    const t = setInterval(tick, 250); tick();
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [alarm]);
  if (alarm) return (
    <Full>
      <T size="huge" style={white}>{alarm.kind === 'crash' ? tr('Are you OK?', 'کیا تم ٹھیک ہو؟', 'Kya tum theek ho?') : recording ? tr('Speak now', 'اب بولو', 'Ab bolo') : tr('Calling for help', 'الرٹ جا رہا ہے', 'Alert ja raha hai')}</T>
      {recording && <T style={white}>{tr('Say what happened and where you are. Your parents will hear it.', 'بتاؤ کیا ہوا اور کہاں ہو۔ امی ابو یہ آواز سنیں گے۔', 'Batao kya hua aur kahan ho. Ammi Abbu yeh awaz sunenge.')}</T>}
      <T size="huge" accessibilityLiveRegion="assertive" style={[white, { fontSize: 110, lineHeight: 124 }]}>{left}</T>
      <Btn kind="white" label={alarm.kind === 'crash' ? tr('I am OK', 'میں ٹھیک ہوں', 'Main theek hoon') : tr('Cancel', 'کینسل کرو', 'Cancel karo')} onPress={async () => { if (alarm.voice) stopRecording(recorder); setRecording(false); await cancelAlarm(); }} />
      <Btn kind="white" label={tr('Send help now', 'ابھی مدد بھیجو', 'Abhi madad bhejo')} onPress={fire} />
    </Full>
  );
  if (offline && !active) return (
    <Full>
      <T size="huge" style={white}>{result.texted ? tr(`SMS sent to ${result.texted} contacts`, `سم سے ${result.texted} رابطوں کو SMS چلا گیا`, `SIM se ${result.texted} contacts ko SMS chala gaya`) : tr('No internet. Alert not sent yet.', 'انٹرنیٹ نہیں ہے، الرٹ ابھی نہیں گیا', 'Internet nahi hai, alert abhi nahi gaya')}</T>
      <T style={white}>{tr('The app will alert your parents when the internet is back. Call for help now.', 'امی ابو کی ایپ میں الرٹ انٹرنیٹ آتے ہی جائے گا۔ ابھی کال کریں۔', 'Ammi Abbu ki app mein alert internet aate hi jayega. Abhi call karein.')}</T>
      <Numbers />
      {contacts.length > 0 && !result.texted && <Btn kind="white" label={tr('SMS my contacts', 'رابطوں کو SMS', 'Contacts ko SMS')} onPress={() => SMS.sendSMSAsync(contacts.map((c) => c.phone), tr(`${me.name} needs help`, `${me.name} کو مدد چاہیے`, `${me.name} ko madad chahiye`))} />}
      <Btn kind="white" label={tr('Back', 'واپس', 'Wapas')} onPress={() => firedStore.clear()} />
    </Full>
  );
  if (!active) return null;
  const by = people.find((p) => p.id === active.acked_by)?.name;
  return (
    <Full>
      <T size="huge" style={white}>{by ? tr(`${by} got the alert. Help is coming.`, `${by} کو الرٹ مل گیا، مدد آ رہی ہے`, `${by} ko alert mil gaya, madad aa rahi hai`) : tr('Alert sent', 'الرٹ چلا گیا', 'Alert chala gaya')}</T>
      <Numbers />
      {contacts.slice(0, 2).map((c) => <Btn key={c.id} kind="white" icon="chat" label={tr(`WhatsApp ${c.name}`, `${c.name} کو WhatsApp`, `${c.name} ko WhatsApp`)} onPress={() => whatsApp(needsHelp(me.name, active), c.phone)} />)}
      <Btn kind="white" label={tr('I am OK now', 'اب میں ٹھیک ہوں', 'Ab main theek hoon')} onPress={async () => { await send('sos_cancel', { p_id: active.id }); await sync(); await reload(); }} />
    </Full>
  );
}

/** Parent's side: covers the whole app until someone answers. */
export function ParentAlarm({ sos, child, reload, hide }: { hide?: () => void; sos: Sos; child?: Profile; reload: () => Promise<void> }) {
  const name = child?.name ?? '';
  const address = useAddress(sos.lat !== null && sos.lng !== null ? { lat: sos.lat, lng: sos.lng } : null);
  // The phone says it out loud, then the child's own voice follows as soon as it is here.
  useEffect(() => {
    announce(sos.kind === 'crash' ? `توجہ! شاید ${name} کا حادثہ ہوا ہے!` : `توجہ! ${name} کو مدد چاہیے!`, sos.kind === 'crash' ? `Emergency! ${name} may have had an accident!` : `Emergency! ${name} needs help!`).catch((e) => console.warn('speak', e));
    return stopSound;
  }, [sos.id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!sos.voice_at) return;
    const t = setTimeout(() => { playVoice(sos.id).catch((e) => console.warn('voice', e)); }, 6000);
    return () => clearTimeout(t);
  }, [sos.id, sos.voice_at]);
  return (
    <Full>
      <T size="huge" style={white}>{sos.kind === 'crash' ? tr(`${name} may have had an accident!`, `شاید ${name} کا حادثہ ہوا ہے!`, `Shayad ${name} ka accident hua hai!`) : tr(`${name} needs help!`, `${name} کو مدد چاہیے!`, `${name} ko madad chahiye!`)}</T>
      {!!sos.voice_at && <Btn kind="white" icon="mic" label={tr(`Hear ${name}'s voice`, `${name} کی آواز سنیں`, `${name} ki awaz sunein`)} onPress={() => playVoice(sos.id)} />}
      {!!child?.phone && <Btn kind="white" icon="phone" label={tr(`Call ${name}`, `${name} کو کال`, `${name} ko call`)} onPress={() => call(child.phone!)} />}
      {!!address && <T size="big" selectable style={white}>{address}</T>}
      {sos.lat !== null && <Btn kind="white" icon="pin" label={tr('Open Google Maps', 'گوگل میپ کھولیں', 'Google Maps kholein')} onPress={() => Linking.openURL(`https://www.google.com/maps/search/?api=1&query=${sos.lat},${sos.lng}`)} />}
      <Numbers />
      <Btn kind="white" icon="chat" label={tr('Tell others on WhatsApp', 'WhatsApp پر سب کو بتائیں', 'WhatsApp par sab ko batayein')} onPress={() => whatsApp(needsHelp(name, sos))} />
      {hide ? <>
        <T style={white}>{tr('Tell a grown-up now.', 'ابھی کسی بڑے کو بتاؤ۔', 'Abhi kisi baray ko batao.')}</T>
        <Btn kind="white" label={tr('I told them', 'بتا دیا', 'Bata diya')} onPress={hide} />
      </> : <>
        <Btn kind="white" icon="check" label={tr('I am handling this', 'میں سنبھال رہا/رہی ہوں', 'Main sambhal raha/rahi hoon')} onPress={async () => { await rpc('sos_ack', { p_id: sos.id }); await reload(); }} />
        <T style={white}>{tr('If no one answers, the next emergency contact gets an SMS every minute.', 'جواب نہ دیں تو ہر منٹ اگلے ایمرجنسی رابطے کو SMS جائے گا۔', 'Jawab na dein to har minute agle emergency contact ko SMS jayega.')}</T>
      </>}
    </Full>
  );
}
