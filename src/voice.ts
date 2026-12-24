// A short voice recording that goes with an alert, and the loud side of it on the parent's phone.
import { type AudioPlayer, type AudioRecorder, createAudioPlayer, IOSOutputFormat, AudioQuality, type RecordingOptions, setAudioModeAsync } from 'expo-audio';
import * as FileSystem from 'expo-file-system/legacy';
import * as Speech from 'expo-speech';
import { getLang } from './i18n';
import { rpc } from './supabase';

/** Small enough for a weak network: 10 seconds are about 40 KB. */
export const SMALL: RecordingOptions = {
  extension: '.m4a', sampleRate: 16000, numberOfChannels: 1, bitRate: 24000,
  android: { outputFormat: 'mpeg4', audioEncoder: 'aac' },
  ios: { outputFormat: IOSOutputFormat.MPEG4AAC, audioQuality: AudioQuality.MEDIUM, linearPCMBitDepth: 16, linearPCMIsBigEndian: false, linearPCMIsFloat: false },
  web: {},
};
export async function startRecording(r: AudioRecorder) {
  await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
  await r.prepareToRecordAsync();
  r.record();
}
/** Returns the recording as text, or null. Never takes long: the alert waits for this. */
export async function stopRecording(r: AudioRecorder): Promise<string | null> {
  const work = async () => {
    if (!r.isRecording) return null;
    await r.stop();
    return r.uri ? await FileSystem.readAsStringAsync(r.uri, { encoding: 'base64' }) : null;
  };
  const out = await Promise.race([work().catch((e) => { console.warn('record', e); return null; }), new Promise<null>((d) => setTimeout(() => d(null), 2000))]);
  setAudioModeAsync({ allowsRecording: false }).catch(() => {});
  return out;
}
/** Sent apart from the other calls, so that a slow upload never holds up the alert or the location. */
export async function sendVoice(sos: string, data: string) {
  for (let i = 0; i < 8; i++) {
    try { await rpc('voice_add', { p_id: sos, p_data: data }); return; } catch (e) { console.warn('voice', e); }
    await new Promise((d) => setTimeout(d, 3000 + i * 4000));
  }
}

let player: AudioPlayer | null = null;
export function stopSound() { Speech.stop().catch(() => {}); try { player?.remove(); } catch { /* already gone */ } player = null; }
export async function playVoice(sos: string) {
  const data = await rpc<string | null>('voice_get', { p_id: sos });
  if (!data) return;
  const file = `${FileSystem.cacheDirectory}voice-${sos}.m4a`;
  await FileSystem.writeAsStringAsync(file, data, { encoding: 'base64' });
  stopSound();
  await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true });
  player = createAudioPlayer({ uri: file });
  player.volume = 1; player.play();
}
export async function ring(source: number) {
  stopSound();
  await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true });
  player = createAudioPlayer(source);
  player.loop = true; player.play();
}
/** Says it twice. A phone without an Urdu voice says it in English. */
export async function announce(ur: string, en: string) {
  const voices = await Speech.getAvailableVoicesAsync().catch(() => []);
  const urdu = getLang() !== 'en' && voices.some((v) => v.language.toLowerCase().startsWith('ur'));
  for (let i = 0; i < 2; i++) Speech.speak(urdu ? ur : en, { language: urdu ? 'ur-PK' : 'en-US', rate: 0.9, volume: 1 });
}
