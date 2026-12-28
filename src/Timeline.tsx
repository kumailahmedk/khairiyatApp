import { useState } from 'react';
import { View } from 'react-native';
import { eventText, getLang, translate, useUrdu } from './i18n';
import type { FamilyEvent, Message } from './types';
import { Button, colors, Icon, type IconName, placeIcon, AppText, time, TONES } from './ui';

type Line = {
  key: string;
  at: string;
  icon: IconName;
  background: string;
  foreground: string;
  text: string;
  bold?: boolean;
};
const EMERGENCY_TONE = { background: colors.red, foreground: colors.white };
function look(event: FamilyEvent): { icon: IconName; background: string; foreground: string } {
  switch (event.kind) {
    case 'arrived':
    case 'place_in':
      return { icon: placeIcon(event.detail ?? ''), ...TONES.safe };
    case 'back':
      return { icon: 'home', ...TONES.safe };
    case 'safe':
    case 'online':
    case 'joined':
      return { icon: 'check', ...TONES.safe };
    case 'late':
    case 'not_back':
    case 'more_time':
      return { icon: 'clock', ...TONES.look };
    case 'battery':
    case 'offline':
      return { icon: 'phone', ...TONES.look };
    case 'permission_off':
      return { icon: 'pin', ...TONES.look };
    case 'sos_manual':
    case 'sos_silent':
    case 'sos_crash':
      return { icon: 'help', ...EMERGENCY_TONE };
    default:
      return { icon: 'road', ...TONES.way };
  }
}
const day = (at: string | number) => new Date(at).toDateString();
function dayName(at: string, now: number): string {
  if (day(at) === day(now)) return translate('Today', 'آج', 'Aaj');
  if (day(at) === day(now - 86_400_000)) return translate('Yesterday', 'کل', 'Kal');
  return new Date(at).toLocaleDateString(getLang() === 'ur' ? 'ur-PK' : 'en-GB', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  });
}

/** What happened, newest first, by day. The child's own messages to this person are part of it. */
export function Timeline({
  name,
  events,
  messages,
  now,
}: {
  name: string;
  events: FamilyEvent[];
  messages: Message[];
  now: number;
}) {
  const isUrdu = useUrdu();
  const row = isUrdu ? ('row-reverse' as const) : ('row' as const);
  const [count, setCount] = useState(5);
  const lines: Line[] = [
    ...events.map((event) => ({
      key: 'e' + event.id,
      at: event.at,
      ...look(event),
      text: eventText(event.kind, name, event.detail),
      bold: event.kind.startsWith('sos'),
    })),
    ...messages.map((message) => ({
      key: message.id,
      at: message.at,
      icon: 'chat' as const,
      ...TONES.way,
      text: `${name}: ${message.body}`,
    })),
  ].sort((first, second) => Date.parse(second.at) - Date.parse(first.at));
  if (!lines.length) return null;
  const shown = lines.slice(0, count);
  return (
    <View style={{ marginTop: 10 }}>
      <AppText size="big">{translate('What happened', 'کیا کیا ہوا', 'Kya kya hua')}</AppText>
      {shown.map((line, index) => {
        const first = index === 0 || day(shown[index - 1].at) !== day(line.at);
        const last = index === shown.length - 1 || day(shown[index + 1].at) !== day(line.at);
        return (
          <View key={line.key}>
            {first && (
              <AppText size="small" bold mute style={{ marginTop: 14, marginBottom: 8 }}>
                {dayName(line.at, now)}
              </AppText>
            )}
            <View style={{ flexDirection: row, gap: 12 }}>
              <View style={{ width: 40, alignItems: 'center' }}>
                <View
                  style={{
                    width: 40,
                    height: 40,
                    borderRadius: 20,
                    backgroundColor: line.background,
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <Icon name={line.icon} color={line.foreground} size={20} />
                </View>
                {!last && <View style={{ flex: 1, width: 2, minHeight: 12, backgroundColor: colors.line }} />}
              </View>
              <View style={{ flex: 1, paddingBottom: last ? 4 : 16 }}>
                <AppText bold={line.bold} color={line.bold ? colors.red : undefined} numberOfLines={4}>
                  {line.text}
                </AppText>
                <AppText size="small" mute>
                  {time(line.at)}
                </AppText>
              </View>
            </View>
          </View>
        );
      })}
      {lines.length > count && (
        <Button
          kind="plain"
          label={translate('Show older', 'پرانی خبریں', 'Purani khabrein')}
          onPress={() => setCount(count + 20)}
        />
      )}
    </View>
  );
}
