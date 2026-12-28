import { getRecordingPermissionsAsync, useAudioRecorder } from 'expo-audio';
import * as SMS from 'expo-sms';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { Linking, ScrollView, View } from 'react-native';
import {
  alarmStore,
  cancelAlarm,
  fireAlarm,
  firedStore,
  leaveLockScreen,
  sirenStore,
  sync,
} from '../background';
import { useAddress } from '../address';
import { translate } from '../i18n';
import { send } from '../outbox';
import { rpc } from '../supabase';
import type { Contact, Profile, SosAlert } from '../types';
import { StatusBar } from 'expo-status-bar';
import { Button, colors, AppText } from '../ui';
import { announce, playVoice, sendVoice, SMALL, startRecording, stopRecording, stopSound } from '../voice';

const white = { color: colors.white, textAlign: 'center' as const };
const FullScreen = ({ children }: { children: React.ReactNode }) => (
  <View
    style={{
      position: 'absolute',
      top: 0,
      bottom: 0,
      left: 0,
      right: 0,
      backgroundColor: colors.red,
      zIndex: 10,
    }}
  >
    <StatusBar style="light" />
    <ScrollView contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', gap: 14, padding: 24 }}>
      {children}
    </ScrollView>
  </View>
);
/** Opens WhatsApp with the message written. Without a number, the person picks the chats. Pressing Send is up to them. */
const whatsApp = (text: string, phone = '') =>
  Linking.openURL(`https://wa.me/${phone.replace(/\D/g, '')}?text=${encodeURIComponent(text)}`);
const needsHelp = (name: string, at?: { lat: number | null; lng: number | null }) => {
  const link = at && at.lat !== null ? ` https://maps.google.com/?q=${at.lat},${at.lng}` : '';
  return translate(
    `${name} needs help!${link}`,
    `${name} کو مدد چاہیے!${link}`,
    `${name} ko madad chahiye!${link}`,
  );
};
const call = (phoneNumber: string) => Linking.openURL('tel:' + phoneNumber);
const Numbers = () => (
  <>
    <Button
      kind="white"
      icon="phone"
      label={translate('Call Police 15', 'پولیس 15 کو کال', 'Police 15 ko call')}
      onPress={() => call('15')}
    />
    <Button
      kind="white"
      icon="phone"
      label={translate('Call Rescue 1122', 'ریسکیو 1122 کو کال', 'Rescue 1122 ko call')}
      onPress={() => call('1122')}
    />
  </>
);

/** Child's side: the countdown, then who is coming. */
export function ChildAlarm({
  me,
  contacts,
  active,
  people,
  reload,
}: {
  me: Profile;
  contacts: Contact[];
  active?: SosAlert;
  people: Profile[];
  reload: () => Promise<void>;
}) {
  const alarm = useSyncExternalStore(alarmStore.sub, alarmStore.get);
  const [left, setLeft] = useState(0);
  const result = useSyncExternalStore(firedStore.sub, firedStore.get);
  const offline = result && !result.online;
  const recorder = useAudioRecorder(SMALL);
  const [recording, setRecording] = useState(false);
  const fire = async () => {
    const currentAlarm = alarmStore.get();
    const voice = currentAlarm?.voice ? await stopRecording(recorder) : null;
    setRecording(false);
    await fireAlarm();
    if (currentAlarm && voice) sendVoice(currentAlarm.id, voice).then(reload);
    await reload();
  };
  // "Speak": the recording starts by itself. Without the microphone it is an ordinary alert.
  useEffect(() => {
    if (!alarm?.voice) return;
    let isActive = true;
    (async () => {
      if (!(await getRecordingPermissionsAsync()).granted || !isActive) return;
      await startRecording(recorder);
      if (isActive) setRecording(true);
      else await stopRecording(recorder);
    })().catch((error) => console.warn('record', error));
    return () => {
      isActive = false;
    };
  }, [alarm]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!alarm) return;
    const tick = () => {
      const secondsLeft = Math.ceil((alarm.until - Date.now()) / 1000);
      setLeft(Math.max(0, secondsLeft));
      if (secondsLeft <= 0) {
        clearInterval(timer);
        fire();
      }
    };
    const timer = setInterval(tick, 250);
    tick();
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [alarm]);
  if (alarm)
    return (
      <FullScreen>
        <AppText size="huge" style={white}>
          {alarm.kind === 'crash'
            ? translate('Are you OK?', 'کیا تم ٹھیک ہو؟', 'Kya tum theek ho?')
            : recording
              ? translate('Speak now', 'اب بولو', 'Ab bolo')
              : translate('Calling for help', 'الرٹ جا رہا ہے', 'Alert ja raha hai')}
        </AppText>
        {recording && (
          <AppText style={white}>
            {translate(
              'Say what happened and where you are. Your parents will hear it.',
              'بتاؤ کیا ہوا اور کہاں ہو۔ امی ابو یہ آواز سنیں گے۔',
              'Batao kya hua aur kahan ho. Ammi Abbu yeh awaz sunenge.',
            )}
          </AppText>
        )}
        <AppText
          size="huge"
          accessibilityLiveRegion="assertive"
          style={[white, { fontSize: 110, lineHeight: 124 }]}
        >
          {left}
        </AppText>
        <Button
          kind="white"
          label={
            alarm.kind === 'crash'
              ? translate('I am OK', 'میں ٹھیک ہوں', 'Main theek hoon')
              : translate('Cancel', 'کینسل کرو', 'Cancel karo')
          }
          onPress={async () => {
            if (alarm.voice) stopRecording(recorder);
            setRecording(false);
            await cancelAlarm();
          }}
        />
        <Button
          kind="white"
          label={translate('Send help now', 'ابھی مدد بھیجو', 'Abhi madad bhejo')}
          onPress={fire}
        />
      </FullScreen>
    );
  if (offline && !active)
    return (
      <FullScreen>
        <AppText size="huge" style={white}>
          {result.texted
            ? translate(
                `SMS sent to ${result.texted} contacts`,
                `سم سے ${result.texted} رابطوں کو SMS چلا گیا`,
                `SIM se ${result.texted} contacts ko SMS chala gaya`,
              )
            : translate(
                'No internet. Alert not sent yet.',
                'انٹرنیٹ نہیں ہے، الرٹ ابھی نہیں گیا',
                'Internet nahi hai, alert abhi nahi gaya',
              )}
        </AppText>
        <AppText style={white}>
          {translate(
            'The app will alert your parents when the internet is back. Call for help now.',
            'امی ابو کی ایپ میں الرٹ انٹرنیٹ آتے ہی جائے گا۔ ابھی کال کریں۔',
            'Ammi Abbu ki app mein alert internet aate hi jayega. Abhi call karein.',
          )}
        </AppText>
        <Numbers />
        {contacts.length > 0 && !result.texted && (
          <Button
            kind="white"
            label={translate('SMS my contacts', 'رابطوں کو SMS', 'Contacts ko SMS')}
            onPress={() =>
              SMS.sendSMSAsync(
                contacts.map((contact) => contact.phone),
                translate(`${me.name} needs help`, `${me.name} کو مدد چاہیے`, `${me.name} ko madad chahiye`),
              )
            }
          />
        )}
        <Button kind="white" label={translate('Back', 'واپس', 'Wapas')} onPress={() => firedStore.clear()} />
      </FullScreen>
    );
  if (!active) return null;
  const by = people.find((person) => person.id === active.acked_by)?.name;
  return (
    <FullScreen>
      <AppText size="huge" style={white}>
        {by
          ? translate(
              `${by} got the alert. Help is coming.`,
              `${by} کو الرٹ مل گیا، مدد آ رہی ہے`,
              `${by} ko alert mil gaya, madad aa rahi hai`,
            )
          : translate('Alert sent', 'الرٹ چلا گیا', 'Alert chala gaya')}
      </AppText>
      <Numbers />
      {contacts.slice(0, 2).map((contact) => (
        <Button
          key={contact.id}
          kind="white"
          icon="chat"
          label={translate(
            `WhatsApp ${contact.name}`,
            `${contact.name} کو WhatsApp`,
            `${contact.name} ko WhatsApp`,
          )}
          onPress={() => whatsApp(needsHelp(me.name, active), contact.phone)}
        />
      ))}
      <Button
        kind="white"
        label={translate('I am OK now', 'اب میں ٹھیک ہوں', 'Ab main theek hoon')}
        onPress={async () => {
          await send('sos_cancel', { p_id: active.id });
          await sync();
          await reload();
        }}
      />
    </FullScreen>
  );
}

/** Parent's side: covers the whole app until someone answers. */
export function ParentAlarm({
  sos,
  child,
  reload,
  hide,
}: {
  hide?: () => void;
  sos: SosAlert;
  child?: Profile;
  reload: () => Promise<void>;
}) {
  const name = child?.name ?? '';
  const address = useAddress(sos.lat !== null && sos.lng !== null ? { lat: sos.lat, lng: sos.lng } : null);
  // The siren goes on until someone touches the phone. Only then the spoken words can be heard.
  const sirenIsOn = useSyncExternalStore(sirenStore.sub, sirenStore.get);
  useEffect(() => leaveLockScreen, []);
  // The phone says it out loud, then the child's own voice follows as soon as it is here.
  useEffect(() => {
    if (sirenIsOn) return;
    if (sos.silent)
      announce(
        `توجہ! ${name} نے خفیہ لفظ لکھا ہے! کال نہ کریں!`,
        `Emergency! ${name} wrote the secret word! Do not call!`,
      ).catch((error) => console.warn('speak', error));
    else
      announce(
        sos.kind === 'crash' ? `توجہ! شاید ${name} کا حادثہ ہوا ہے!` : `توجہ! ${name} کو مدد چاہیے!`,
        sos.kind === 'crash'
          ? `Emergency! ${name} may have had an accident!`
          : `Emergency! ${name} needs help!`,
      ).catch((error) => console.warn('speak', error));
    return stopSound;
  }, [sos.id, sirenIsOn]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!sos.voice_at || sirenIsOn) return;
    const timer = setTimeout(() => {
      playVoice(sos.id).catch((error) => console.warn('voice', error));
    }, 6000);
    return () => clearTimeout(timer);
  }, [sos.id, sos.voice_at, sirenIsOn]);
  return (
    <FullScreen>
      <AppText size="huge" style={white}>
        {sos.silent
          ? translate(
              `${name} wrote the secret word!`,
              `${name} نے خفیہ لفظ لکھا ہے!`,
              `${name} ne khufia lafz likha hai!`,
            )
          : sos.kind === 'crash'
            ? translate(
                `${name} may have had an accident!`,
                `شاید ${name} کا حادثہ ہوا ہے!`,
                `Shayad ${name} ka accident hua hai!`,
              )
            : translate(`${name} needs help!`, `${name} کو مدد چاہیے!`, `${name} ko madad chahiye!`)}
      </AppText>
      {sos.silent && (
        <AppText style={white}>
          {translate(
            `${name}'s phone shows nothing. Do not call or write to ${name}: the phone would ring, and someone may be watching.`,
            `${name} کے فون پر کچھ نظر نہیں آ رہا۔ ${name} کو کال یا پیغام نہ کریں، فون بجے گا اور کوئی دیکھ سکتا ہے۔`,
            `${name} ke phone par kuch nazar nahi aa raha. ${name} ko call ya message na karein, phone bajega aur koi dekh sakta hai.`,
          )}
        </AppText>
      )}
      {!!sos.voice_at && (
        <Button
          kind="white"
          icon="mic"
          label={translate(`Hear ${name}'s voice`, `${name} کی آواز سنیں`, `${name} ki awaz sunein`)}
          onPress={() => playVoice(sos.id)}
        />
      )}
      {!!child?.phone && !sos.silent && (
        <Button
          kind="white"
          icon="phone"
          label={translate(`Call ${name}`, `${name} کو کال`, `${name} ko call`)}
          onPress={() => call(child.phone!)}
        />
      )}
      {!!address && (
        <AppText size="big" selectable style={white}>
          {address}
        </AppText>
      )}
      {sos.lat !== null && (
        <Button
          kind="white"
          icon="pin"
          label={translate('Open Google Maps', 'گوگل میپ کھولیں', 'Google Maps kholein')}
          onPress={() =>
            Linking.openURL(`https://www.google.com/maps/search/?api=1&query=${sos.lat},${sos.lng}`)
          }
        />
      )}
      <Numbers />
      <Button
        kind="white"
        icon="chat"
        label={translate(
          'Tell others on WhatsApp',
          'WhatsApp پر سب کو بتائیں',
          'WhatsApp par sab ko batayein',
        )}
        onPress={() => whatsApp(needsHelp(name, sos))}
      />
      {hide ? (
        <>
          <AppText style={white}>
            {translate('Tell a grown-up now.', 'ابھی کسی بڑے کو بتاؤ۔', 'Abhi kisi baray ko batao.')}
          </AppText>
          <Button kind="white" label={translate('I told them', 'بتا دیا', 'Bata diya')} onPress={hide} />
        </>
      ) : (
        <>
          <Button
            kind="white"
            icon="check"
            label={translate('I am handling this', 'میں سنبھال رہا/رہی ہوں', 'Main sambhal raha/rahi hoon')}
            onPress={async () => {
              await rpc('sos_ack', { p_id: sos.id });
              await reload();
            }}
          />
          <AppText style={white}>
            {translate(
              'If no one answers, the next emergency contact gets an SMS every minute.',
              'جواب نہ دیں تو ہر منٹ اگلے ایمرجنسی رابطے کو SMS جائے گا۔',
              'Jawab na dein to har minute agle emergency contact ko SMS jayega.',
            )}
          </AppText>
        </>
      )}
    </FullScreen>
  );
}
