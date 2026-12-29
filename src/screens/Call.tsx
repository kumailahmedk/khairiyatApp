import { randomUUID } from 'expo-crypto';
import { getRecordingPermissionsAsync, requestRecordingPermissionsAsync } from 'expo-audio';
import type { RealtimeChannel } from '@supabase/supabase-js';
import { useKeepAwake } from 'expo-keep-awake';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, BackHandler, Linking, ScrollView, Vibration, View } from 'react-native';
import { WebView } from 'react-native-webview';
import { callIsRinging, dismissCalls, leaveLockScreen } from '../background';
import { callPage } from '../callPage';
import { translate } from '../i18n';
import { normalizePhone } from '../policy';
import { rows, rpc, supabase } from '../supabase';
import type { Call, Profile } from '../types';
import { Button, colors, Field, PageHeader, leftToRight, page, ButtonRow, AppText } from '../ui';
import { ring, stopSound } from '../voice';

const callBySim = (phoneNumber: string) => Linking.openURL('tel:' + phoneNumber);
const whatsApp = (phoneNumber: string) => Linking.openURL('https://wa.me/' + phoneNumber.replace(/\D/g, ''));

export function PhoneField({ user, reload }: { user: Profile; reload: () => Promise<void> }) {
  const [text, setText] = useState(user.phone ?? '');
  const good = normalizePhone(text);
  return (
    <View style={{ gap: 10 }}>
      <Field
        label={translate(`${user.name}'s number`, `${user.name} کا نمبر`, `${user.name} ka number`)}
        value={text}
        onChangeText={setText}
        keyboardType="phone-pad"
        placeholder="0300 1234567"
        maxLength={20}
        style={{ writingDirection: 'ltr' }}
      />
      <Button
        label={translate('Save number', 'نمبر محفوظ کریں', 'Number save karein')}
        disabled={!good || good === user.phone}
        onPress={async () => {
          await rpc('set_phone', { p_user: user.id, p_phone: good });
          await reload();
        }}
      />
    </View>
  );
}

/** Who to call, and how. */
export function CallMenu({
  me,
  people,
  back,
  start,
  reload,
}: {
  me: Profile;
  people: Profile[];
  back: () => void;
  start: (to: Profile) => void;
  reload: () => Promise<void>;
}) {
  const [edit, setEdit] = useState<string>();
  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      back();
      return true;
    });
    return () => subscription.remove();
  }, [back]);
  return (
    <View
      style={{
        position: 'absolute',
        top: 0,
        bottom: 0,
        left: 0,
        right: 0,
        backgroundColor: colors.white,
        zIndex: 5,
      }}
    >
      <ScrollView keyboardShouldPersistTaps="handled">
        <PageHeader title={translate('Call', 'کال کریں', 'Call karein')} back={back} />
        <View style={page}>
          {people.map((person) => (
            <View
              key={person.id}
              style={{ backgroundColor: colors.soft, borderRadius: 22, padding: 16, gap: 10 }}
            >
              <AppText size="big">{person.name}</AppText>
              <Button
                kind="main"
                icon="phone"
                label={translate('Free call in this app', 'ایپ سے فری کال', 'App se free call')}
                onPress={() => start(person)}
              />
              {person.phone && edit !== person.id ? (
                <>
                  <ButtonRow>
                    <Button
                      flex
                      kind="white"
                      label={translate('SIM call', 'سم سے کال', 'SIM se call')}
                      onPress={() => callBySim(person.phone!)}
                    />
                    <Button flex kind="white" label="WhatsApp" onPress={() => whatsApp(person.phone!)} />
                  </ButtonRow>
                  {me.role === 'parent' && (
                    <Button
                      kind="plain"
                      label={`${leftToRight(person.phone)}  ${translate('Change', 'بدلیں', 'Badlein')}`}
                      onPress={() => setEdit(person.id)}
                    />
                  )}
                </>
              ) : me.role === 'parent' ? (
                <PhoneField
                  key={person.phone ?? ''}
                  user={person}
                  reload={async () => {
                    await reload();
                    setEdit(undefined);
                  }}
                />
              ) : (
                <AppText size="small" mute>
                  {translate(
                    'For SIM and WhatsApp, a parent adds the number in Settings.',
                    'سم اور WhatsApp کے لیے امی ابو سیٹنگز میں نمبر ڈالیں۔',
                    'SIM aur WhatsApp ke liye Ammi Abbu Settings mein number daalein.',
                  )}
                </AppText>
              )}
            </View>
          ))}
          <AppText size="small" mute>
            {translate(
              'The free call needs internet on both phones, and also works without a SIM. WhatsApp opens the chat: press the call button there.',
              'فری کال کے لیے دونوں فون پر انٹرنیٹ چاہیے، سم نہ ہو تب بھی چلتی ہے۔ WhatsApp میں چیٹ کھلے گی، وہاں کال کا بٹن دبائیں۔',
              'Free call ke liye dono phones par internet chahiye, SIM na ho tab bhi chalti hai. WhatsApp mein chat khulegi, wahan call ka button dabayein.',
            )}
          </AppText>
        </View>
      </ScrollView>
    </View>
  );
}

type Phase = 'incoming' | 'opening' | 'ringing' | 'joining' | 'on' | 'over';
// With an offer, it is a call coming in to this phone. With video, the phone that starts it sends its camera.
export type Active = { id: string; other: Profile; offer?: string; video?: boolean };
export const newCall = (other: Profile): Active => ({ id: randomUUID(), other });
export const newVideoCall = (other: Profile): Active => ({ id: randomUUID(), other, video: true });

/** One call from start to end. The server row says what the other phone did; the page carries the sound. */
export function CallScreen({ call, close }: { call: Active; close: () => void }) {
  useKeepAwake();
  useEffect(() => leaveLockScreen, []); // after the call a locked phone is locked again
  const [phase, setPhase] = useState<Phase>(call.offer ? 'incoming' : 'opening');
  const [reason, setWhy] = useState('');
  const [mute, setMute] = useState(false);
  const [secs, setSecs] = useState(0);
  const webView = useRef<WebView<object>>(null);
  // The child who starts a live video sends their camera; the parent who answers only watches and talks back.
  const sendingCamera = !!call.video && !call.offer;
  const placed = useRef(!!call.offer);
  const phaseNow = useRef(phase);
  phaseNow.current = phase;
  const channel = useRef<RealtimeChannel | null>(null);
  const alive = useRef(0);
  const direct = useRef(false);
  const [code, setCode] = useState(''); // a short technical reason, shown small when a call fails
  const [diag, setDiag] = useState(''); // live notes during a video call, so a problem can be seen and reported
  const seen = useRef<string[]>([]);
  const noteSeen = useCallback(
    (text: string) => {
      seen.current.push(text);
      if (call.video) setDiag(seen.current.slice(-6).join(' '));
    },
    [call.video],
  );
  const host = useCallback(
    (command: object) =>
      webView.current?.injectJavaScript(
        `host(${JSON.stringify(command).replace(/\u2028|\u2029/g, '')});true;`,
      ),
    [],
  );
  const over = useCallback(
    (text: string, tell = true) => {
      if (phaseNow.current === 'over') return;
      phaseNow.current = 'over';
      setCode(seen.current.slice(-5).join(' '));
      host({ stop: true });
      stopSound();
      Vibration.cancel();
      setWhy(text);
      setPhase('over');
      if (tell && placed.current)
        rpc('call_end', { p_id: call.id }).catch((error) => console.warn('call_end', error));
    },
    [call.id, host],
  );
  const failed = translate(
    'The call could not connect. Try SIM or WhatsApp.',
    'کال نہیں جڑ سکی۔ سم یا WhatsApp سے کریں۔',
    'Call nahi jur saki. SIM ya WhatsApp se karein.',
  );
  const ended = translate('Call ended', 'کال ختم', 'Call khatam');

  // The microphone is asked for before the page opens it.
  const allowed = useCallback(async () => {
    const permission = await getRecordingPermissionsAsync();
    if (permission.granted || (await requestRecordingPermissionsAsync()).granted) return true;
    over(
      translate(
        'Allow the microphone for calls.',
        'کال کے لیے مائیک کی اجازت دیں۔',
        'Call ke liye mic ki ijazat dein.',
      ),
    );
    return false;
  }, [over]);
  const [micAllowed, setMic] = useState(false);
  useEffect(() => {
    if (!call.offer) allowed().then(setMic);
  }, [allowed, call.offer]);
  useEffect(() => {
    if (phase !== 'incoming') return;
    // Both end by themselves. While the call is still coming in, they start again.
    const startRinging = () => {
      ring(require('../../assets/ring.wav')).catch((error) => console.warn('ring', error));
      Vibration.vibrate(Array(24).fill(900));
    };
    const quiet = () => {
      stopSound();
      Vibration.cancel();
    };
    if (callIsRinging())
      return () => {
        dismissCalls();
      };
    dismissCalls();
    startRinging();
    const timer = setInterval(startRinging, 21_500);
    const subscription = AppState.addEventListener('change', (appState) => {
      if (appState === 'background') quiet();
    });
    return () => {
      clearInterval(timer);
      subscription.remove();
      quiet();
      dismissCalls();
    };
  }, [phase]);

  // What the other phone did. Asked for often, so it works even when the live connection is down.
  useEffect(() => {
    if (phase === 'over' || phase === 'opening') return;
    let isActive = true;
    let busy = false;
    const look = async () => {
      if (busy) return;
      busy = true;
      try {
        const [callRow] = await rows<Call>(supabase.from('calls').select('*').eq('id', call.id));
        if (!isActive) return;
        if (!callRow || callRow.status === 'ended' || callRow.status === 'missed') over(ended, false);
        else if (callRow.status === 'declined')
          over(
            translate(
              `${call.other.name} cannot talk now`,
              `${call.other.name} ابھی بات نہیں کر سکتے`,
              `${call.other.name} abhi baat nahi kar sakte`,
            ),
            false,
          );
        else if (callRow.answer && !call.offer && phaseNow.current === 'ringing') {
          host({ answer: callRow.answer });
          setPhase('joining');
        }
      } catch (error) {
        console.warn('call', error);
      } finally {
        busy = false;
      }
    };
    const timer = setInterval(look, phase === 'on' ? 4000 : 1200);
    return () => {
      isActive = false;
      clearInterval(timer);
    };
  }, [phase, call, over, host, ended]);
  // The other way for the sound: small pieces through the server, only while the phones are not connected directly.
  const joined = phase === 'joining' || phase === 'on';
  useEffect(() => {
    if (!joined) return;
    const soundChannel = supabase.channel('call-' + call.id, { config: { broadcast: { self: false } } });
    soundChannel
      .on('broadcast', { event: 's' }, ({ payload }) => {
        alive.current = Date.now();
        host({ sound: (payload as { d: string }).d });
      })
      .subscribe((channelStatus) => {
        seen.current.push('r:' + channelStatus.slice(0, 4).toLowerCase());
        if (channelStatus === 'SUBSCRIBED') {
          channel.current = soundChannel;
          host({ relay: true });
        }
      });
    return () => {
      channel.current = null;
      supabase.removeChannel(soundChannel);
    };
  }, [joined, call.id, host]);
  // Both ways are silent: the other phone is gone.
  useEffect(() => {
    if (phase !== 'on') return;
    const timer = setInterval(() => {
      if (!direct.current && Date.now() - alive.current > 15_000)
        over(translate('The connection was lost', 'رابطہ ٹوٹ گیا', 'Rabta toot gaya'));
    }, 3000);
    return () => clearInterval(timer);
  }, [phase, over]);
  // Nothing may hang: each step has an end.
  useEffect(() => {
    const [milliseconds, text] =
      phase === 'opening'
        ? [micAllowed ? 20_000 : 60_000, failed]
        : phase === 'ringing'
          ? [60_000, translate('No answer', 'جواب نہیں ملا', 'Jawab nahi mila')]
          : phase === 'incoming'
            ? [60_000, ended]
            : phase === 'joining'
              ? [30_000, failed]
              : [0, ''];
    if (!milliseconds) return;
    const timer = setTimeout(() => over(text as string, phase !== 'incoming'), milliseconds as number);
    return () => clearTimeout(timer);
  }, [phase, micAllowed]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (phase !== 'on') return;
    const from = Date.now();
    const timer = setInterval(() => setSecs(Math.floor((Date.now() - from) / 1000)), 1000);
    return () => clearInterval(timer);
  }, [phase]);
  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => true);
    return () => subscription.remove();
  }, []); // hang up with the button only

  const onMessage = async (rawMessage: string) => {
    const pageMessage = JSON.parse(rawMessage) as {
      ready?: boolean;
      offer?: string;
      answer?: string;
      state?: string;
      error?: string;
      sound?: string;
      heard?: boolean;
      note?: string;
    };
    if (pageMessage.sound) {
      channel.current
        ?.send({ type: 'broadcast', event: 's', payload: { d: pageMessage.sound } })
        .catch(() => {});
      return;
    }
    if (pageMessage.note) noteSeen(pageMessage.note);
    if (pageMessage.state || pageMessage.error || pageMessage.heard)
      noteSeen(pageMessage.state ?? pageMessage.error ?? 'heard');
    try {
      if (pageMessage.ready) host(call.offer ? { offer: call.offer } : { start: true, video: !!call.video });
      if (pageMessage.offer) {
        placed.current = true;
        await rpc('call_start', {
          p_id: call.id,
          p_to: call.other.id,
          p_offer: pageMessage.offer,
          p_video: !!call.video,
        });
        if (phaseNow.current === 'opening') setPhase('ringing');
        else await rpc('call_end', { p_id: call.id });
      }
      if (
        pageMessage.answer &&
        !(await rpc<boolean>('call_answer', { p_id: call.id, p_answer: pageMessage.answer }))
      )
        over(ended, false);
      if (pageMessage.answer && channel.current) host({ relay: true });
      if (pageMessage.state) direct.current = pageMessage.state === 'connected';
      if (pageMessage.state && pageMessage.state !== 'connected') alive.current = Date.now(); // the server way gets time to take over
      if (pageMessage.state === 'connected' || pageMessage.heard)
        setPhase((current) => (current === 'over' ? current : 'on'));
      if (pageMessage.error) {
        console.warn('call page', pageMessage.error);
        if (phaseNow.current !== 'on')
          over(
            pageMessage.error === 'NotAllowedError'
              ? call.video
                ? translate(
                    'Allow the camera and microphone.',
                    'کیمرا اور مائیک کی اجازت دیں۔',
                    'Camera aur mic ki ijazat dein.',
                  )
                : translate(
                    'Allow the microphone for calls.',
                    'کال کے لیے مائیک کی اجازت دیں۔',
                    'Call ke liye mic ki ijazat dein.',
                  )
              : failed,
          );
      }
    } catch (error) {
      console.warn('call', error);
      seen.current.push(
        String((error as { code?: string }).code ?? (error as Error).message ?? error).slice(0, 40),
      );
      over(
        translate(
          'Check your internet and try again.',
          'انٹرنیٹ چیک کر کے دوبارہ کوشش کریں۔',
          'Internet check kar ke dobara koshish karein.',
        ),
      );
    }
  };
  const phoneNumber = call.other.phone;
  const statusText = {
    incoming: translate('is calling you', 'کی کال آ رہی ہے', 'ki call aa rahi hai'),
    opening: translate('Connecting', 'کال لگ رہی ہے', 'Call lag rahi hai'),
    ringing: translate('Ringing', 'گھنٹی جا رہی ہے', 'Ghanti ja rahi hai'),
    joining: translate('Connecting', 'کال جڑ رہی ہے', 'Call jur rahi hai'),
    on: `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`,
    over: reason,
  }[phase];
  return (
    <View
      style={{
        position: 'absolute',
        top: 0,
        bottom: 0,
        left: 0,
        right: 0,
        backgroundColor: call.video ? colors.black : colors.brand,
        zIndex: 8,
        padding: 24,
        paddingBottom: 32,
      }}
    >
      <StatusBar style="light" />
      {call.video ? (
        // The live video fills the screen. A clear red banner keeps it honest: the child always sees the camera
        // is on and who is watching. The empty space below pushes the buttons to the bottom, over the picture.
        <>
          <View
            style={{
              position: 'absolute',
              top: 0,
              left: 0,
              right: 0,
              alignItems: 'center',
              paddingTop: 48,
              zIndex: 3,
            }}
            pointerEvents="none"
            accessibilityLiveRegion="polite"
          >
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 8,
                backgroundColor: 'rgba(0,0,0,0.55)',
                paddingHorizontal: 14,
                paddingVertical: 8,
                borderRadius: 20,
              }}
            >
              <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: colors.red }} />
              <AppText size="small" bold color={colors.white}>
                {sendingCamera
                  ? translate(
                      `Camera on — ${call.other.name} can see`,
                      `کیمرا آن ہے — ${call.other.name} دیکھ رہے ہیں`,
                      `Camera on hai — ${call.other.name} dekh rahe hain`,
                    )
                  : `${call.other.name} — ${translate('live', 'لائیو', 'live')}`}
              </AppText>
            </View>
            <AppText size="small" center color={colors.white} style={{ marginTop: 8, opacity: 0.9 }}>
              {statusText}
            </AppText>
            {!!diag && (
              <AppText
                size="small"
                center
                color={colors.white}
                style={{ marginTop: 4, opacity: 0.6 }}
                selectable
              >
                {diag}
              </AppText>
            )}
          </View>
          <View style={{ flex: 1 }} pointerEvents="box-none" />
        </>
      ) : (
        <View style={{ flex: 1, justifyContent: 'center', gap: 12 }} accessibilityLiveRegion="polite">
          <AppText size="huge" center color={colors.white}>
            {call.other.name}
          </AppText>
          <AppText size="big" center color={colors.white}>
            {statusText}
          </AppText>
        </View>
      )}
      {(call.offer ? phase === 'joining' || phase === 'on' : micAllowed && phase !== 'over') && (
        <View
          pointerEvents="none"
          style={
            call.video
              ? { position: 'absolute', top: 0, bottom: 0, left: 0, right: 0 }
              : { width: 1, height: 1, opacity: 0.01 }
          }
        >
          <WebView<object>
            ref={webView}
            originWhitelist={['*']}
            source={{ html: callPage, baseUrl: 'https://localhost/' }}
            javaScriptEnabled
            mediaPlaybackRequiresUserAction={false}
            allowsInlineMediaPlayback
            mediaCapturePermissionGrantType="grant"
            style={{ backgroundColor: colors.black }}
            onMessage={(messageEvent) => {
              onMessage(messageEvent.nativeEvent.data);
            }}
          />
        </View>
      )}
      <View style={{ gap: 12 }}>
        {phase === 'incoming' ? (
          <>
            <Button
              kind="white"
              icon="phone"
              label={
                call.video
                  ? translate('Watch', 'دیکھیں', 'Dekhein')
                  : translate('Answer', 'بات کریں', 'Baat karein')
              }
              onPress={async () => {
                stopSound();
                Vibration.cancel();
                if (await allowed()) setPhase('joining');
              }}
            />
            <Button
              kind="danger"
              label={translate('Not now', 'ابھی نہیں', 'Abhi nahi')}
              onPress={() => {
                over(ended);
                close();
              }}
            />
          </>
        ) : phase === 'over' ? (
          <>
            {!!phoneNumber && reason !== ended && (
              <ButtonRow>
                <Button
                  flex
                  kind="white"
                  label={translate('SIM call', 'سم سے کال', 'SIM se call')}
                  onPress={() => callBySim(phoneNumber)}
                />
                <Button flex kind="white" label="WhatsApp" onPress={() => whatsApp(phoneNumber)} />
              </ButtonRow>
            )}
            <Button kind="white" label={translate('Close', 'بند کریں', 'Band karein')} onPress={close} />
            {!!code && reason !== ended && (
              <AppText size="small" center color={colors.white} selectable>
                {leftToRight(code)}
              </AppText>
            )}
          </>
        ) : (
          <>
            {sendingCamera && (phase === 'on' || phase === 'ringing') && (
              <Button
                kind="white"
                label={translate('Flip camera', 'کیمرا بدلیں', 'Camera badlein')}
                onPress={() => host({ flip: true })}
              />
            )}
            {phase === 'on' && (
              <Button
                kind="white"
                label={
                  mute
                    ? translate('Turn my sound on', 'میری آواز کھولیں', 'Meri awaz kholein')
                    : translate('Turn my sound off', 'میری آواز بند کریں', 'Meri awaz band karein')
                }
                onPress={() => {
                  host({ mute: !mute });
                  setMute(!mute);
                }}
              />
            )}
            <Button
              kind="danger"
              label={
                call.video
                  ? translate('Stop', 'بند کریں', 'Band karein')
                  : translate('Hang up', 'کال کاٹیں', 'Call kaatein')
              }
              onPress={() => {
                over(ended);
                close();
              }}
            />
          </>
        )}
      </View>
    </View>
  );
}
