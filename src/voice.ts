// A short voice recording that goes with an alert, and the loud side of it on the parent's phone.
import {
  type AudioPlayer,
  type AudioRecorder,
  createAudioPlayer,
  IOSOutputFormat,
  AudioQuality,
  type RecordingOptions,
  setAudioModeAsync,
} from 'expo-audio';
import * as FileSystem from 'expo-file-system/legacy';
import * as Speech from 'expo-speech';
import { getLang } from './i18n';
import { rpc } from './supabase';

/** Small enough for a weak network: 10 seconds are about 40 KB. */
export const SMALL: RecordingOptions = {
  extension: '.m4a',
  sampleRate: 16000,
  numberOfChannels: 1,
  bitRate: 24000,
  android: { outputFormat: 'mpeg4', audioEncoder: 'aac' },
  ios: {
    outputFormat: IOSOutputFormat.MPEG4AAC,
    audioQuality: AudioQuality.MEDIUM,
    linearPCMBitDepth: 16,
    linearPCMIsBigEndian: false,
    linearPCMIsFloat: false,
  },
  web: {},
};
export async function startRecording(recorder: AudioRecorder) {
  await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
  await recorder.prepareToRecordAsync();
  recorder.record();
}
/** Returns the recording as text, or null. Never takes long: the alert waits for this. */
export async function stopRecording(recorder: AudioRecorder): Promise<string | null> {
  const work = async () => {
    if (!recorder.isRecording) return null;
    await recorder.stop();
    return recorder.uri ? await FileSystem.readAsStringAsync(recorder.uri, { encoding: 'base64' }) : null;
  };
  const out = await Promise.race([
    work().catch((error) => {
      console.warn('record', error);
      return null;
    }),
    new Promise<null>((resolve) => setTimeout(() => resolve(null), 2000)),
  ]);
  setAudioModeAsync({ allowsRecording: false }).catch(() => {});
  return out;
}
/** Sent apart from the other calls, so that a slow upload never holds up the alert or the location. */
export async function sendVoice(sos: string, data: string) {
  for (let index = 0; index < 8; index++) {
    try {
      await rpc('voice_add', { p_id: sos, p_data: data });
      return;
    } catch (error) {
      console.warn('voice', error);
    }
    await new Promise((resolve) => setTimeout(resolve, 3000 + index * 4000));
  }
}

let player: AudioPlayer | null = null;
// Every start and stop gets a new number. A sound that was still being prepared when it was stopped never begins.
let soundTurn = 0;
export function stopSound() {
  soundTurn++;
  Speech.stop().catch(() => {});
  const finished = player;
  player = null;
  if (!finished) return;
  try {
    finished.loop = false;
    finished.pause();
  } catch {
    /* already gone */
  }
  try {
    finished.remove();
  } catch {
    /* already gone */
  }
}
async function start(source: number | { uri: string }) {
  stopSound();
  const myTurn = soundTurn;
  await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true });
  if (myTurn !== soundTurn) return;
  player = createAudioPlayer(source);
  player.volume = 1;
  player.play();
}
export async function playVoice(sos: string) {
  const myTurn = soundTurn;
  const data = await rpc<string | null>('voice_get', { p_id: sos });
  if (!data) return;
  const file = `${FileSystem.cacheDirectory}voice-${sos}.m4a`;
  await FileSystem.writeAsStringAsync(file, data, { encoding: 'base64' });
  if (myTurn === soundTurn) await start({ uri: file });
}
/** Plays once, 21 seconds, and never loops: whatever happens to the app, the ringing ends by itself. */
export const ring = (source: number) => start(source);
/** Says it twice. A phone without an Urdu voice says it in English. */
export async function announce(ur: string, en: string) {
  const myTurn = soundTurn;
  const voices = await Speech.getAvailableVoicesAsync().catch(() => []);
  const urdu = getLang() !== 'en' && voices.some((voice) => voice.language.toLowerCase().startsWith('ur'));
  if (myTurn !== soundTurn) return;
  for (let index = 0; index < 2; index++)
    Speech.speak(urdu ? ur : en, { language: urdu ? 'ur-PK' : 'en-US', rate: 0.9, volume: 1 });
}
