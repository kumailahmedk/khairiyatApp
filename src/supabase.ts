import AsyncStorage from '@react-native-async-storage/async-storage';
import { createClient } from '@supabase/supabase-js';

const url = process.env.EXPO_PUBLIC_SUPABASE_URL ?? '';
const key = process.env.EXPO_PUBLIC_SUPABASE_KEY ?? '';
export const configured = Boolean(url && key);
// On a weak signal a request can hang for minutes. An SOS must give up quickly and use SMS instead.
const quickFetch: typeof fetch = (input, init) => {
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), 12_000);
  init?.signal?.addEventListener('abort', () => stop.abort());
  return fetch(input, { ...init, signal: stop.signal }).finally(() => clearTimeout(timer));
};
export const supabase = createClient(url || 'https://missing.invalid', key || 'missing', {
  global: { fetch: quickFetch },
  auth: { storage: AsyncStorage, persistSession: true, autoRefreshToken: true, detectSessionInUrl: false },
});

/** Calls a server function and throws on failure. */
export async function rpc<Result = unknown>(
  functionName: string,
  args: Record<string, unknown> = {},
): Promise<Result> {
  const { data, error } = await supabase.rpc(functionName, args);
  if (error) throw error;
  return data as Result;
}
export async function rows<Result>(query: PromiseLike<{ data: unknown; error: unknown }>): Promise<Result[]> {
  const { data, error } = await query;
  if (error) throw error;
  return (data ?? []) as Result[];
}
