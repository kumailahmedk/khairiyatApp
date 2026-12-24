// Server calls that must not be lost when the internet drops. Sent in order, retried later.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { rpc } from './supabase';

type Call = { fn: string; args: Record<string, unknown> };
const KEY = 'outbox';
let lock: Promise<unknown> = Promise.resolve();
// Every read and write goes through this queue, so two tasks cannot overwrite each other.
function serial<T>(work: () => Promise<T>): Promise<T> {
  const next = lock.then(work, work);
  lock = next.catch(() => {});
  return next;
}
const read = async (): Promise<Call[]> => { try { return JSON.parse((await AsyncStorage.getItem(KEY)) ?? '[]'); } catch { return []; } };
const write = (q: Call[]) => AsyncStorage.setItem(KEY, JSON.stringify(q));

/** An error with a code came from the server: retrying the same call will not help. */
const isRefusal = (e: unknown) => { const c = (e as { code?: string })?.code; return typeof c === 'string' && /^(42|22|23|P0)/.test(c); };

/** Returns true only when the server accepted everything in the queue. */
export function flush(): Promise<boolean> {
  return serial(async () => {
    let q = await read(), accepted = true;
    while (q.length) {
      try { await rpc(q[0].fn, q[0].args); } catch (e) { if (!isRefusal(e)) return false; accepted = false; console.warn('refused', q[0].fn, e); }
      q = q.slice(1);
      await write(q);
    }
    return accepted;
  });
}
export async function send(fn: string, args: Record<string, unknown> = {}): Promise<boolean> {
  await serial(async () => {
    let q = await read();
    q.push({ fn, args });
    if (q.length > 300) { const old = q.findIndex((c) => c.fn === 'add_locations'); q = old >= 0 ? q.filter((_, i) => i !== old) : q; }
    // SOS goes to the front, in its own order, ahead of old locations.
    const urgent = (c: Call) => c.fn.startsWith('sos_');
    await write([...q.filter(urgent), ...q.filter((c) => !urgent(c))]);
  });
  return flush();
}
export const clearOutbox = () => serial(() => write([]));
