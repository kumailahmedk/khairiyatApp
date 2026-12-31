// A short video clip sent with an alert: recorded on the phone, uploaded here, and watched a moment later by the
// family. Like the voice message, it is sent apart from the alert itself, so a slow upload never holds the alert
// back. It is not live, so it needs no direct connection between the phones and works on any network.
import * as FileSystem from 'expo-file-system/legacy';
import { rpc } from './supabase';

/** Reads a recorded clip as base64. Returns null if the file cannot be read. */
export async function readClip(uri: string): Promise<string | null> {
  return FileSystem.readAsStringAsync(uri, { encoding: 'base64' }).catch((error) => {
    console.warn('read clip', error);
    return null;
  });
}

/** A size in bytes shown as KB or MB, e.g. "1.4 MB". Empty string when the size is missing, so nothing bad shows. */
export function fileSize(bytes: number | null | undefined): string {
  if (!Number.isFinite(bytes as number) || (bytes as number) <= 0) return '';
  if ((bytes as number) >= 1024 * 1024) return ((bytes as number) / (1024 * 1024)).toFixed(1) + ' MB';
  return Math.max(1, Math.round((bytes as number) / 1024)) + ' KB';
}

/** Sends the clip (and its small thumbnail), with several tries. Returns 'ok', or a short reason. */
export async function sendVideoMessage(
  sosId: string,
  base64: string,
  thumb?: string | null,
): Promise<string> {
  let reason = 'unknown';
  for (let index = 0; index < 8; index++) {
    try {
      await rpc('video_add', { p_id: sosId, p_data: base64, p_thumb: thumb ?? null });
      return 'ok';
    } catch (error) {
      reason = String((error as { message?: string })?.message ?? error).slice(0, 80);
      console.warn('video', error);
    }
    await new Promise((resolve) => setTimeout(resolve, 3000 + index * 4000));
  }
  return reason;
}

/** Downloads the clip and writes it as an mp4 file the player can open. Returns the file path, or null. */
export async function getVideoFile(sosId: string): Promise<string | null> {
  const data = await rpc<string | null>('video_get', { p_id: sosId });
  if (!data) return null;
  const file = `${FileSystem.cacheDirectory}video-${sosId}.mp4`;
  await FileSystem.writeAsStringAsync(file, data, { encoding: 'base64' });
  return file;
}
