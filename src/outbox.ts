// Server calls that must not be lost when the internet drops. Sent in order, retried later.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { rpc } from './supabase';

type Call = { fn: string; args: Record<string, unknown> };
const STORAGE_KEY = 'outbox';
let lock: Promise<unknown> = Promise.resolve();
// Every read and write goes through this queue, so two tasks cannot overwrite each other.
function serial<Result>(work: () => Promise<Result>): Promise<Result> {
  const next = lock.then(work, work);
  lock = next.catch(() => {});
  return next;
}
const read = async (): Promise<Call[]> => {
  try {
    return JSON.parse((await AsyncStorage.getItem(STORAGE_KEY)) ?? '[]');
  } catch {
    return [];
  }
};
const write = (queue: Call[]) => AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(queue));

/** An error with a code came from the server: retrying the same call will not help. */
const isRefusal = (error: unknown) => {
  const code = (error as { code?: string })?.code;
  return typeof code === 'string' && /^(42|22|23|P0)/.test(code);
};

/** Returns true only when the server accepted everything in the queue. */
export function flush(): Promise<boolean> {
  return serial(async () => {
    let queue = await read();
    let accepted = true;
    while (queue.length) {
      try {
        await rpc(queue[0].fn, queue[0].args);
      } catch (error) {
        if (!isRefusal(error)) return false;
        accepted = false;
        console.warn('refused', queue[0].fn, error);
      }
      queue = queue.slice(1);
      await write(queue);
    }
    return accepted;
  });
}
export async function send(functionName: string, args: Record<string, unknown> = {}): Promise<boolean> {
  await serial(async () => {
    let queue = await read();
    queue.push({ fn: functionName, args });
    if (queue.length > 300) {
      const old = queue.findIndex((queuedCall) => queuedCall.fn === 'add_locations');
      queue = old >= 0 ? queue.filter((_, index) => index !== old) : queue;
    }
    // SOS goes to the front, in its own order, ahead of old locations.
    const urgent = (queuedCall: Call) => queuedCall.fn.startsWith('sos_');
    await write([...queue.filter(urgent), ...queue.filter((queuedCall) => !urgent(queuedCall))]);
  });
  return flush();
}
export const clearOutbox = () => serial(() => write([]));
