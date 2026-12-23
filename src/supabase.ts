import AsyncStorage from '@react-native-async-storage/async-storage';
import { createClient } from '@supabase/supabase-js';

const url = process.env.EXPO_PUBLIC_SUPABASE_URL ?? '';
const key = process.env.EXPO_PUBLIC_SUPABASE_KEY ?? '';
export const configured = Boolean(url && key);
// On a weak signal a request can hang for minutes. An SOS must give up quickly and use SMS instead.
const quickFetch: typeof fetch = (input, init) => {
  const stop = new AbortController(), timer = setTimeout(() => stop.abort(), 12_000);
  init?.signal?.addEventListener('abort', () => stop.abort());
  return fetch(input, { ...init, signal: stop.signal }).finally(() => clearTimeout(timer));
};
export const supabase = createClient(url || 'https://missing.invalid', key || 'missing', {
  global: { fetch: quickFetch },
  auth: { storage: AsyncStorage, persistSession: true, autoRefreshToken: true, detectSessionInUrl: false },
});

/** Calls a server function and throws on failure. */
export async function rpc<T = unknown>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await supabase.rpc(fn, args);
  if (error) throw error;
  return data as T;
}
export async function rows<T>(q: PromiseLike<{ data: unknown; error: unknown }>): Promise<T[]> {
  const { data, error } = await q;
  if (error) throw error;
  return (data ?? []) as T[];
}
