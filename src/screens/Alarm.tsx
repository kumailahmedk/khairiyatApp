import { getRecordingPermissionsAsync, useAudioRecorder } from 'expo-audio';
import { CameraView, useCameraPermissions, useMicrophonePermissions } from 'expo-camera';
import { useVideoPlayer, VideoView } from 'expo-video';
import * as VideoThumbnails from 'expo-video-thumbnails';
import * as Sharing from 'expo-sharing';
import * as SMS from 'expo-sms';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { ActivityIndicator, Alert, Linking, Modal, Pressable, ScrollView, View } from 'react-native';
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
import { getVideoFile, readClip, sendVideoMessage } from '../videoClip';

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
  // For a video alert: the camera and its recording, which runs during the countdown and is sent when it ends.
  const camera = useRef<CameraView>(null);
  const clipRecording = useRef<Promise<{ uri: string } | undefined> | null>(null);
  const [cameraReady, setCameraReady] = useState(false);
  const [cameraAllowed, askCamera] = useCameraPermissions();
  const [micAllowed, askMicrophone] = useMicrophonePermissions();
  const clipCancelled = useRef(false); // set when the child cancels, so a finished recording is not sent
  const [uploadingVideo, setUploadingVideo] = useState(false); // shows "sending…" while the clip uploads

  const fire = async () => {
    const currentAlarm = alarmStore.get();
    const voice = currentAlarm?.voice ? await stopRecording(recorder) : null;
    // Stopping the camera makes the recording finish; it is read and sent on its own in the effect below.
    if (currentAlarm?.video)
      try {
        camera.current?.stopRecording();
      } catch {
        /* nothing was recording */
      }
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
  // A video alert needs the camera and the microphone. Ask as soon as the countdown starts, and begin fresh.
  useEffect(() => {
    if (alarm?.video) {
      clipRecording.current = null;
      clipCancelled.current = false;
      setCameraReady(false);
      askCamera();
      askMicrophone();
    }
  }, [alarm?.video]); // eslint-disable-line react-hooks/exhaustive-deps
  // Record as soon as the camera is ready. When the recording finishes (on "Send now", the countdown, or the
  // length cap), it is read and sent here on its own — it does not wait on anything else. The child is told
  // plainly whether it went, so a problem is never silent.
  useEffect(() => {
    if (!(alarm?.video && cameraReady && camera.current) || clipRecording.current) return;
    const sosId = alarm.id;
    const promise = camera.current.recordAsync({ maxDuration: 11, maxFileSize: 4_000_000 }).catch((error) => {
      console.warn('record video', error);
      return undefined;
    });
    clipRecording.current = promise;
    setRecording(true);
    (async () => {
      const recorded = await promise;
      if (clipCancelled.current) return;
      const clip = recorded?.uri ? await readClip(recorded.uri) : null;
      if (!clip) {
        Alert.alert(
          'Khairiyat',
          translate(
            'The video could not be recorded. Please allow the camera and microphone, then try again.',
            'ویڈیو ریکارڈ نہیں ہوئی۔ کیمرا اور مائیک کی اجازت دیں، پھر دوبارہ کریں۔',
            'Video record nahi hui. Camera aur mic ki ijazat dein, phir dobara karein.',
          ),
        );
        return;
      }
      // A small picture of the first moment, so the parent's video list can show a thumbnail. If it fails, the
      // clip is still sent without one.
      setUploadingVideo(true);
      let thumb: string | null = null;
      try {
        const shot = await VideoThumbnails.getThumbnailAsync(recorded!.uri, { time: 500, quality: 0.4 });
        thumb = await readClip(shot.uri);
      } catch (error) {
        console.warn('thumbnail', error);
      }
      const result = await sendVideoMessage(sosId, clip, thumb);
      setUploadingVideo(false);
      Alert.alert(
        'Khairiyat',
        result === 'ok'
          ? translate(
              'Video sent to your family.',
              'ویڈیو گھر والوں کو بھیج دی۔',
              'Video ghar walon ko bhej di.',
            )
          : translate('Video did not send: ', 'ویڈیو نہیں گئی: ', 'Video nahi gayi: ') + result,
      );
      reload();
    })();
  }, [alarm?.video, cameraReady]); // eslint-disable-line react-hooks/exhaustive-deps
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
  // While the clip uploads (after the countdown), show a clear "sending" screen instead of a black blank.
  if (uploadingVideo)
    return (
      <View
        style={{
          position: 'absolute',
          top: 0,
          bottom: 0,
          left: 0,
          right: 0,
          backgroundColor: colors.brand,
          zIndex: 10,
          alignItems: 'center',
          justifyContent: 'center',
          gap: 18,
          padding: 30,
        }}
      >
        <StatusBar style="light" />
        <ActivityIndicator size="large" color={colors.white} />
        <AppText size="big" center color={colors.white}>
          {translate(
            'Sending your video…',
            'آپ کی ویڈیو بھیجی جا رہی ہے…',
            'Aap ki video bheji ja rahi hai…',
          )}
        </AppText>
        <AppText size="small" center color={colors.white} style={{ opacity: 0.85 }}>
          {translate(
            'Please keep the app open until it is sent.',
            'بھیجنے تک ایپ کھلی رکھیں۔',
            'Bhejne tak app khuli rakhein.',
          )}
        </AppText>
      </View>
    );
  if (alarm && alarm.video)
    return (
      <View
        style={{
          position: 'absolute',
          top: 0,
          bottom: 0,
          left: 0,
          right: 0,
          backgroundColor: colors.black,
          zIndex: 10,
        }}
      >
        <StatusBar style="light" />
        {cameraAllowed?.granted && micAllowed?.granted ? (
          <CameraView
            ref={camera}
            style={{ position: 'absolute', top: 0, bottom: 0, left: 0, right: 0 }}
            facing="back"
            mode="video"
            videoQuality="480p"
            onCameraReady={() => setCameraReady(true)}
          />
        ) : (
          <View
            style={{
              position: 'absolute',
              top: 0,
              bottom: 0,
              left: 0,
              right: 0,
              justifyContent: 'center',
              padding: 30,
            }}
          >
            <AppText size="big" center color={colors.white}>
              {translate(
                'Allow the camera and microphone to send a video.',
                'ویڈیو بھیجنے کے لیے کیمرا اور مائیک کی اجازت دیں۔',
                'Video bhejne ke liye camera aur mic ki ijazat dein.',
              )}
            </AppText>
          </View>
        )}
        <ScrollView contentContainerStyle={{ flexGrow: 1, justifyContent: 'space-between', padding: 24 }}>
          <View style={{ alignItems: 'center', marginTop: 36 }}>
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
                {translate(
                  'Recording — your family will see this',
                  'ویڈیو بن رہی ہے — گھر والوں کو جائے گی',
                  'Video ban rahi hai — ghar walon ko jayegi',
                )}
              </AppText>
            </View>
          </View>
          <View style={{ gap: 12 }}>
            <AppText size="huge" style={[white, { fontSize: 88, lineHeight: 100 }]}>
              {left}
            </AppText>
            <Button kind="white" label={translate('Send now', 'ابھی بھیجو', 'Abhi bhejo')} onPress={fire} />
            <Button
              kind="white"
              label={translate('Cancel', 'کینسل کرو', 'Cancel karo')}
              onPress={async () => {
                clipCancelled.current = true;
                try {
                  camera.current?.stopRecording();
                } catch {
                  /* nothing was recording */
                }
                clipRecording.current = null;
                setRecording(false);
                await cancelAlarm();
              }}
            />
          </View>
        </ScrollView>
      </View>
    );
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
  // The child's video clip, downloaded on demand and shown in a full-screen player.
  const [videoFile, setVideoFile] = useState<string | null>(null);
  const [loadingVideo, setLoadingVideo] = useState(false);
  const player = useVideoPlayer(null, (created) => {
    created.loop = false;
  });
  // expo-video needs the file loaded explicitly (on iOS the source does not update on its own). Load, then play.
  useEffect(() => {
    if (!videoFile) return;
    let active = true;
    player
      .replaceAsync(videoFile)
      .then(() => {
        if (active) player.play();
      })
      .catch((error) => console.warn('play video', error));
    return () => {
      active = false;
    };
  }, [videoFile]); // eslint-disable-line react-hooks/exhaustive-deps
  // If the player cannot play the clip (broken file, codec), say so instead of leaving a black screen.
  useEffect(() => {
    const listener = player.addListener(
      'statusChange',
      (event: { status: string; error?: { message: string } }) => {
        if (event.status === 'error') {
          Alert.alert(
            'Khairiyat',
            translate('The video could not be played: ', 'ویڈیو چل نہیں سکی: ', 'Video chal nahi saki: ') +
              (event.error?.message ?? ''),
          );
          setVideoFile(null);
        }
      },
    );
    return () => listener.remove();
  }, [player]); // eslint-disable-line react-hooks/exhaustive-deps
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
      {!!sos.video_at && (
        <Button
          kind="white"
          icon="video"
          label={
            loadingVideo
              ? translate('Opening video…', 'ویڈیو کھل رہی ہے…', 'Video khul rahi hai…')
              : translate(`Watch ${name}'s video`, `${name} کی ویڈیو دیکھیں`, `${name} ki video dekhein`)
          }
          onPress={async () => {
            setLoadingVideo(true);
            try {
              const file = await getVideoFile(sos.id);
              if (file) setVideoFile(file);
              // video_at is set but the clip is not here yet: the child's upload is still on the way.
              else
                Alert.alert(
                  'Khairiyat',
                  translate(
                    'The video is not ready yet. Please try again in a moment.',
                    'ویڈیو ابھی تیار نہیں۔ تھوڑی دیر میں دوبارہ کریں۔',
                    'Video abhi tayyar nahi. Thodi der mein dobara karein.',
                  ),
                );
            } catch (error) {
              Alert.alert(
                'Khairiyat',
                translate('Could not load the video: ', 'ویڈیو لوڈ نہیں ہوئی: ', 'Video load nahi hui: ') +
                  String((error as { message?: string })?.message ?? error).slice(0, 80),
              );
            } finally {
              setLoadingVideo(false);
            }
          }}
        />
      )}
      <Modal visible={!!videoFile} animationType="fade" onRequestClose={() => setVideoFile(null)}>
        <View style={{ flex: 1, backgroundColor: colors.black }}>
          <VideoView style={{ flex: 1 }} player={player} contentFit="contain" nativeControls />
          <View style={{ flexDirection: 'row', backgroundColor: colors.black }}>
            <Pressable
              onPress={async () => {
                if (videoFile && (await Sharing.isAvailableAsync())) await Sharing.shareAsync(videoFile);
              }}
              style={{ flex: 1, padding: 18, alignItems: 'center' }}
            >
              <AppText size="big" color={colors.white}>
                {translate('Save to phone', 'فون میں محفوظ کریں', 'Phone mein save karein')}
              </AppText>
            </Pressable>
            <Pressable
              onPress={() => {
                player.pause();
                setVideoFile(null);
              }}
              style={{ flex: 1, padding: 18, alignItems: 'center' }}
            >
              <AppText size="big" color={colors.white}>
                {translate('Close', 'بند کریں', 'Band karein')}
              </AppText>
            </Pressable>
          </View>
        </View>
      </Modal>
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
