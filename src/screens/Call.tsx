import { randomUUID } from 'expo-crypto';
import { getRecordingPermissionsAsync, requestRecordingPermissionsAsync } from 'expo-audio';
import type { RealtimeChannel } from '@supabase/supabase-js';
import { useKeepAwake } from 'expo-keep-awake';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useRef, useState } from 'react';
import { BackHandler, Linking, ScrollView, Vibration, View } from 'react-native';
import { WebView } from 'react-native-webview';
import { callPage } from '../callPage';
import { tr } from '../i18n';
import { normalizePhone } from '../policy';
import { rows, rpc, supabase } from '../supabase';
import type { Call, Profile } from '../types';
import { Btn, C, Field, Head, ltr, page, Row, T } from '../ui';
import { ring, stopSound } from '../voice';

const sim = (p: string) => Linking.openURL('tel:' + p);
const whatsApp = (p: string) => Linking.openURL('https://wa.me/' + p.replace(/\D/g, ''));

export function PhoneField({ user, reload }: { user: Profile; reload: () => Promise<void> }) {
  const [text, setText] = useState(user.phone ?? '');
  const good = normalizePhone(text);
  return <View style={{ gap: 10 }}>
    <Field label={tr(`${user.name}'s number`, `${user.name} کا نمبر`, `${user.name} ka number`)} value={text} onChangeText={setText} keyboardType="phone-pad" placeholder="0300 1234567" maxLength={20} style={{ writingDirection: 'ltr' }} />
    <Btn label={tr('Save number', 'نمبر محفوظ کریں', 'Number save karein')} disabled={!good || good === user.phone} onPress={async () => { await rpc('set_phone', { p_user: user.id, p_phone: good }); await reload(); }} />
  </View>;
}

/** Who to call, and how. */
export function CallMenu({ me, people, back, start, reload }: { me: Profile; people: Profile[]; back: () => void; start: (to: Profile) => void; reload: () => Promise<void> }) {
  const [edit, setEdit] = useState<string>();
  useEffect(() => { const s = BackHandler.addEventListener('hardwareBackPress', () => { back(); return true; }); return () => s.remove(); }, [back]);
  return (
    <View style={{ position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, backgroundColor: C.white, zIndex: 5 }}>
      <ScrollView keyboardShouldPersistTaps="handled">
        <Head title={tr('Call', 'کال کریں', 'Call karein')} back={back} />
        <View style={page}>
          {people.map((p) => <View key={p.id} style={{ backgroundColor: C.soft, borderRadius: 22, padding: 16, gap: 10 }}>
            <T size="big">{p.name}</T>
            <Btn kind="main" icon="phone" label={tr('Free call in this app', 'ایپ سے فری کال', 'App se free call')} onPress={() => start(p)} />
            {p.phone && edit !== p.id ? <>
              <Row><Btn flex kind="white" label={tr('SIM call', 'سم سے کال', 'SIM se call')} onPress={() => sim(p.phone!)} /><Btn flex kind="white" label="WhatsApp" onPress={() => whatsApp(p.phone!)} /></Row>
              {me.role === 'parent' && <Btn kind="plain" label={`${ltr(p.phone)}  ${tr('Change', 'بدلیں', 'Badlein')}`} onPress={() => setEdit(p.id)} />}
            </> : me.role === 'parent' ? <PhoneField key={p.phone ?? ''} user={p} reload={async () => { await reload(); setEdit(undefined); }} />
              : <T size="small" mute>{tr('For SIM and WhatsApp, a parent adds the number in Settings.', 'سم اور WhatsApp کے لیے امی ابو سیٹنگز میں نمبر ڈالیں۔', 'SIM aur WhatsApp ke liye Ammi Abbu Settings mein number daalein.')}</T>}
          </View>)}
          <T size="small" mute>{tr('The free call needs internet on both phones, and also works without a SIM. WhatsApp opens the chat: press the call button there.', 'فری کال کے لیے دونوں فون پر انٹرنیٹ چاہیے، سم نہ ہو تب بھی چلتی ہے۔ WhatsApp میں چیٹ کھلے گی، وہاں کال کا بٹن دبائیں۔', 'Free call ke liye dono phones par internet chahiye, SIM na ho tab bhi chalti hai. WhatsApp mein chat khulegi, wahan call ka button dabayein.')}</T>
        </View>
      </ScrollView>
    </View>
  );
}

type Phase = 'incoming' | 'opening' | 'ringing' | 'joining' | 'on' | 'over';
export type Active = { id: string; other: Profile; offer?: string }; // with an offer, it is a call to this phone
export const newCall = (other: Profile): Active => ({ id: randomUUID(), other });

/** One call from start to end. The server row says what the other phone did; the page carries the sound. */
export function CallScreen({ call, close }: { call: Active; close: () => void }) {
  useKeepAwake();
  const [phase, setPhase] = useState<Phase>(call.offer ? 'incoming' : 'opening');
  const [why, setWhy] = useState('');
  const [mute, setMute] = useState(false), [secs, setSecs] = useState(0);
  const web = useRef<WebView<object>>(null), placed = useRef(!!call.offer), phaseNow = useRef(phase);
  phaseNow.current = phase;
  const channel = useRef<RealtimeChannel | null>(null), alive = useRef(0), direct = useRef(false);
  const [code, setCode] = useState(''); // a short technical reason, shown small when a call fails
  const seen = useRef<string[]>([]);
  const host = useCallback((m: object) => web.current?.injectJavaScript(`host(${JSON.stringify(m).replace(/\u2028|\u2029/g, '')});true;`), []);
  const over = useCallback((text: string, tell = true) => {
    if (phaseNow.current === 'over') return;
    phaseNow.current = 'over';
    setCode(seen.current.slice(-5).join(' '));
    host({ stop: true }); stopSound(); Vibration.cancel(); setWhy(text); setPhase('over');
    if (tell && placed.current) rpc('call_end', { p_id: call.id }).catch((e) => console.warn('call_end', e));
  }, [call.id, host]);
  const failed = tr('The call could not connect. Try SIM or WhatsApp.', 'کال نہیں جڑ سکی۔ سم یا WhatsApp سے کریں۔', 'Call nahi jur saki. SIM ya WhatsApp se karein.');
  const ended = tr('Call ended', 'کال ختم', 'Call khatam');

  // The microphone is asked for before the page opens it.
  const allowed = useCallback(async () => {
    const p = await getRecordingPermissionsAsync();
    if (p.granted || (await requestRecordingPermissionsAsync()).granted) return true;
    over(tr('Allow the microphone for calls.', 'کال کے لیے مائیک کی اجازت دیں۔', 'Call ke liye mic ki ijazat dein.'));
    return false;
  }, [over]);
  const [mic, setMic] = useState(false);
  useEffect(() => { if (!call.offer) allowed().then(setMic); }, [allowed, call.offer]);
  useEffect(() => {
    if (phase !== 'incoming') return;
    ring(require('../../assets/ring.wav')).catch((e) => console.warn('ring', e));
    Vibration.vibrate([0, 900, 900], true);
    return () => { stopSound(); Vibration.cancel(); };
  }, [phase]);

  // What the other phone did. Asked for often, so it works even when the live connection is down.
  useEffect(() => {
    if (phase === 'over' || phase === 'opening') return;
    let on = true, busy = false;
    const look = async () => {
      if (busy) return;
      busy = true;
      try {
        const [c] = await rows<Call>(supabase.from('calls').select('*').eq('id', call.id));
        if (!on) return;
        if (!c || c.status === 'ended' || c.status === 'missed') over(ended, false);
        else if (c.status === 'declined') over(tr(`${call.other.name} cannot talk now`, `${call.other.name} ابھی بات نہیں کر سکتے`, `${call.other.name} abhi baat nahi kar sakte`), false);
        else if (c.answer && !call.offer && phaseNow.current === 'ringing') { host({ answer: c.answer }); setPhase('joining'); }
      } catch (e) { console.warn('call', e); } finally { busy = false; }
    };
    const t = setInterval(look, phase === 'on' ? 4000 : 1200);
    return () => { on = false; clearInterval(t); };
  }, [phase, call, over, host, ended]);
  // The other way for the sound: small pieces through the server, only while the phones are not connected directly.
  const joined = phase === 'joining' || phase === 'on';
  useEffect(() => {
    if (!joined) return;
    const c = supabase.channel('call-' + call.id, { config: { broadcast: { self: false } } });
    c.on('broadcast', { event: 's' }, ({ payload }) => { alive.current = Date.now(); host({ sound: (payload as { d: string }).d }); })
      .subscribe((st) => { seen.current.push('r:' + st.slice(0, 4).toLowerCase()); if (st === 'SUBSCRIBED') { channel.current = c; host({ relay: true }); } });
    return () => { channel.current = null; supabase.removeChannel(c); };
  }, [joined, call.id, host]);
  // Both ways are silent: the other phone is gone.
  useEffect(() => {
    if (phase !== 'on') return;
    const t = setInterval(() => { if (!direct.current && Date.now() - alive.current > 15_000) over(tr('The connection was lost', 'رابطہ ٹوٹ گیا', 'Rabta toot gaya')); }, 3000);
    return () => clearInterval(t);
  }, [phase, over]);
  // Nothing may hang: each step has an end.
  useEffect(() => {
    const [ms, text] = phase === 'opening' ? [mic ? 20_000 : 60_000, failed] : phase === 'ringing' ? [45_000, tr('No answer', 'جواب نہیں ملا', 'Jawab nahi mila')] : phase === 'incoming' ? [50_000, ended] : phase === 'joining' ? [30_000, failed] : [0, ''];
    if (!ms) return;
    const t = setTimeout(() => over(text as string, phase !== 'incoming'), ms as number);
    return () => clearTimeout(t);
  }, [phase, mic]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (phase !== 'on') return; const from = Date.now(); const t = setInterval(() => setSecs(Math.floor((Date.now() - from) / 1000)), 1000); return () => clearInterval(t); }, [phase]);
  useEffect(() => { const s = BackHandler.addEventListener('hardwareBackPress', () => true); return () => s.remove(); }, []); // hang up with the button only

  const onMessage = async (raw: string) => {
    const m = JSON.parse(raw) as { ready?: boolean; offer?: string; answer?: string; state?: string; error?: string; sound?: string; heard?: boolean };
    if (m.sound) { channel.current?.send({ type: 'broadcast', event: 's', payload: { d: m.sound } }).catch(() => {}); return; }
    if (m.state || m.error || m.heard) seen.current.push(m.state ?? m.error ?? 'heard');
    try {
      if (m.ready) host(call.offer ? { offer: call.offer } : { start: true });
      if (m.offer) { placed.current = true; await rpc('call_start', { p_id: call.id, p_to: call.other.id, p_offer: m.offer }); if (phaseNow.current === 'opening') setPhase('ringing'); else await rpc('call_end', { p_id: call.id }); }
      if (m.answer && !(await rpc<boolean>('call_answer', { p_id: call.id, p_answer: m.answer }))) over(ended, false);
      if (m.answer && channel.current) host({ relay: true });
      if (m.state) direct.current = m.state === 'connected';
      if (m.state && m.state !== 'connected') alive.current = Date.now(); // the server way gets time to take over
      if (m.state === 'connected' || m.heard) setPhase((p) => (p === 'over' ? p : 'on'));
      if (m.error) { console.warn('call page', m.error); if (phaseNow.current !== 'on') over(m.error === 'NotAllowedError' ? tr('Allow the microphone for calls.', 'کال کے لیے مائیک کی اجازت دیں۔', 'Call ke liye mic ki ijazat dein.') : failed); }
    } catch (e) { console.warn('call', e); seen.current.push(String((e as { code?: string }).code ?? (e as Error).message ?? e).slice(0, 40)); over(tr('Check your internet and try again.', 'انٹرنیٹ چیک کر کے دوبارہ کوشش کریں۔', 'Internet check kar ke dobara koshish karein.')); }
  };
  const p = call.other.phone;
  const say = { incoming: tr('is calling you', 'کی کال آ رہی ہے', 'ki call aa rahi hai'), opening: tr('Connecting', 'کال لگ رہی ہے', 'Call lag rahi hai'), ringing: tr('Ringing', 'گھنٹی جا رہی ہے', 'Ghanti ja rahi hai'), joining: tr('Connecting', 'کال جڑ رہی ہے', 'Call jur rahi hai'), on: `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`, over: why }[phase];
  return (
    <View style={{ position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, backgroundColor: C.brand, zIndex: 8, padding: 24, paddingBottom: 32 }}>
      <StatusBar style="light" />
      <View style={{ flex: 1, justifyContent: 'center', gap: 12 }} accessibilityLiveRegion="polite">
        <T size="huge" center color={C.white}>{call.other.name}</T><T size="big" center color={C.white}>{say}</T>
      </View>
      {(call.offer ? phase === 'joining' || phase === 'on' : mic && phase !== 'over') && <View style={{ width: 1, height: 1, opacity: 0.01 }}>
        <WebView<object> ref={web} originWhitelist={['*']} source={{ html: callPage, baseUrl: 'https://localhost/' }} javaScriptEnabled mediaPlaybackRequiresUserAction={false} allowsInlineMediaPlayback mediaCapturePermissionGrantType="grant" onMessage={(e) => { onMessage(e.nativeEvent.data); }} />
      </View>}
      <View style={{ gap: 12 }}>
        {phase === 'incoming' ? <>
          <Btn kind="white" icon="phone" label={tr('Answer', 'بات کریں', 'Baat karein')} onPress={async () => { stopSound(); Vibration.cancel(); if (await allowed()) setPhase('joining'); }} />
          <Btn kind="danger" label={tr('Not now', 'ابھی نہیں', 'Abhi nahi')} onPress={() => { over(ended); close(); }} />
        </> : phase === 'over' ? <>
          {!!p && why !== ended && <Row><Btn flex kind="white" label={tr('SIM call', 'سم سے کال', 'SIM se call')} onPress={() => sim(p)} /><Btn flex kind="white" label="WhatsApp" onPress={() => whatsApp(p)} /></Row>}
          <Btn kind="white" label={tr('Close', 'بند کریں', 'Band karein')} onPress={close} />
          {!!code && why !== ended && <T size="small" center color={C.white} selectable>{ltr(code)}</T>}
        </> : <>
          {phase === 'on' && <Btn kind="white" label={mute ? tr('Turn my sound on', 'میری آواز کھولیں', 'Meri awaz kholein') : tr('Turn my sound off', 'میری آواز بند کریں', 'Meri awaz band karein')} onPress={() => { host({ mute: !mute }); setMute(!mute); }} />}
          <Btn kind="danger" label={tr('Hang up', 'کال کاٹیں', 'Call kaatein')} onPress={() => { over(ended); close(); }} />
        </>}
      </View>
    </View>
  );
}
