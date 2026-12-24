import { useState } from 'react';
import { View } from 'react-native';
import { eventText, getLang, tr, useUrdu } from './i18n';
import type { Ev, Msg } from './types';
import { Btn, C, Icon, type IconName, placeIcon, T, time, TONES } from './ui';

type Line = { key: string; at: string; icon: IconName; bg: string; fg: string; text: string; bold?: boolean };
const RED = { bg: C.red, fg: C.white };
function look(e: Ev): { icon: IconName; bg: string; fg: string } {
  switch (e.kind) {
    case 'arrived': case 'place_in': return { icon: placeIcon(e.detail ?? ''), ...TONES.safe };
    case 'back': return { icon: 'home', ...TONES.safe };
    case 'safe': case 'online': case 'joined': return { icon: 'check', ...TONES.safe };
    case 'late': case 'not_back': case 'more_time': return { icon: 'clock', ...TONES.look };
    case 'battery': case 'offline': return { icon: 'phone', ...TONES.look };
    case 'permission_off': return { icon: 'pin', ...TONES.look };
    case 'sos_manual': case 'sos_crash': return { icon: 'help', ...RED };
    default: return { icon: 'road', ...TONES.way };
  }
}
const day = (at: string | number) => new Date(at).toDateString();
function dayName(at: string, now: number): string {
  if (day(at) === day(now)) return tr('Today', 'آج', 'Aaj');
  if (day(at) === day(now - 86_400_000)) return tr('Yesterday', 'کل', 'Kal');
  return new Date(at).toLocaleDateString(getLang() === 'ur' ? 'ur-PK' : 'en-GB', { weekday: 'long', day: 'numeric', month: 'long' });
}

/** What happened, newest first, by day. The child's own messages to this person are part of it. */
export function Timeline({ name, events, messages, now }: { name: string; events: Ev[]; messages: Msg[]; now: number }) {
  const ur = useUrdu(), row = ur ? 'row-reverse' as const : 'row' as const;
  const [count, setCount] = useState(5);
  const lines: Line[] = [
    ...events.map((e) => ({ key: 'e' + e.id, at: e.at, ...look(e), text: eventText(e.kind, name, e.detail), bold: e.kind.startsWith('sos') })),
    ...messages.map((m) => ({ key: m.id, at: m.at, icon: 'chat' as const, ...TONES.way, text: `${name}: ${m.body}` })),
  ].sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
  if (!lines.length) return null;
  const shown = lines.slice(0, count);
  return (
    <View style={{ marginTop: 10 }}>
      <T size="big">{tr('What happened', 'کیا کیا ہوا', 'Kya kya hua')}</T>
      {shown.map((l, i) => {
        const first = i === 0 || day(shown[i - 1].at) !== day(l.at), last = i === shown.length - 1 || day(shown[i + 1].at) !== day(l.at);
        return (
          <View key={l.key}>
            {first && <T size="small" bold mute style={{ marginTop: 14, marginBottom: 8 }}>{dayName(l.at, now)}</T>}
            <View style={{ flexDirection: row, gap: 12 }}>
              <View style={{ width: 40, alignItems: 'center' }}>
                <View style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: l.bg, alignItems: 'center', justifyContent: 'center' }}><Icon name={l.icon} color={l.fg} size={20} /></View>
                {!last && <View style={{ flex: 1, width: 2, minHeight: 12, backgroundColor: C.line }} />}
              </View>
              <View style={{ flex: 1, paddingBottom: last ? 4 : 16 }}>
                <T bold={l.bold} color={l.bold ? C.red : undefined} numberOfLines={4}>{l.text}</T>
                <T size="small" mute>{time(l.at)}</T>
              </View>
            </View>
          </View>
        );
      })}
      {lines.length > count && <Btn kind="plain" label={tr('Show older', 'پرانی خبریں', 'Purani khabrein')} onPress={() => setCount(count + 20)} />}
    </View>
  );
}
