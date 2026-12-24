import AsyncStorage from '@react-native-async-storage/async-storage';
import { useCallback, useEffect, useState } from 'react';
import type { Msg } from './types';
import { talkOf } from './policy';

export type Seen = Record<string, string>;
/** Up to when this person has read each conversation. Kept on this phone only. null until it is loaded. */
export function useSeen(me: string) {
  const [seen, setSeen] = useState<Seen | null>(null);
  useEffect(() => { AsyncStorage.getItem('seen:' + me).then((v) => setSeen(JSON.parse(v ?? '{}'))).catch(() => setSeen({})); }, [me]);
  const mark = useCallback((m: Msg) => setSeen((s) => {
    const k = talkOf(m, me);
    if (!s || (s[k] && Date.parse(s[k]) >= Date.parse(m.at))) return s;
    const next = { ...s, [k]: m.at };
    AsyncStorage.setItem('seen:' + me, JSON.stringify(next)).catch(() => {});
    return next;
  }), [me]);
  return { seen, mark };
}
