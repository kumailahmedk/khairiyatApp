import AsyncStorage from '@react-native-async-storage/async-storage';
import { useCallback, useEffect, useState } from 'react';
import type { Message } from './types';
import { conversationOf } from './policy';

export type Seen = Record<string, string>;
/** Up to when this person has read each conversation. Kept on this phone only. null until it is loaded. */
export function useSeen(me: string) {
  const [seen, setSeen] = useState<Seen | null>(null);
  useEffect(() => {
    AsyncStorage.getItem('seen:' + me)
      .then((storedValue) => setSeen(JSON.parse(storedValue ?? '{}')))
      .catch(() => setSeen({}));
  }, [me]);
  const mark = useCallback(
    (message: Message) =>
      setSeen((previous) => {
        const conversation = conversationOf(message, me);
        if (
          !previous ||
          (previous[conversation] && Date.parse(previous[conversation]) >= Date.parse(message.at))
        )
          return previous;
        const next = { ...previous, [conversation]: message.at };
        AsyncStorage.setItem('seen:' + me, JSON.stringify(next)).catch(() => {});
        return next;
      }),
    [me],
  );
  return { seen, mark };
}
