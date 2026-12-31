import { StatusBar } from 'expo-status-bar';
import { type ReactNode, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  type TextInputProps,
  type TextProps,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';
import { LANGS, setLang, translate, useLang, useUrdu } from './i18n';

export const colors = {
  ink: '#14271F',
  mute: '#566860',
  soft: '#EDF3F0',
  line: '#DFE8E3',
  white: '#FFFFFF',
  black: '#000000', // behind a live video, so the picture is not framed by another colour
  brand: '#0E7A5A',
  red: '#C2303A',
  mine: '#D6EFE2',
  note: '#FFE9C7',
};
// Colour carries the message. The everyday tones are soft, so that solid red means only one thing.
export const TONES = {
  brand: { background: '#0E7A5A', foreground: '#FFFFFF' },
  safe: { background: '#D6EFE2', foreground: '#0B4735' },
  way: { background: '#DDE8FA', foreground: '#1B4077' },
  look: { background: '#FFE3B3', foreground: '#663C00' },
};
export type Tone = keyof typeof TONES;

const ICONS = {
  home: 'M4 11l8-7 8 7v9h-5v-6h-6v6H4z',
  school: 'M2 9l10-5 10 5-10 5zM6 11v6c3 2 9 2 12 0v-6',
  pin: 'M12 21s7-7 7-12a7 7 0 10-14 0c0 5 7 12 7 12zM12 12a3 3 0 100-6 3 3 0 000 6z',
  chat: 'M4 5h16v11H10l-5 4v-4H4z',
  settings: 'M4 7h9M17 7h3M15 5v4M4 17h3M11 17h9M9 15v4',
  check: 'M4 12l6 6L20 7',
  clock: 'M12 3a9 9 0 100 18 9 9 0 000-18zM12 7v6l4 2',
  road: 'M8 3L4 21M16 3l4 18M12 4v3M12 11v3M12 18v2',
  help: 'M12 3L2 20h20zM12 10v4M12 17h.01',
  ask: 'M12 3a9 9 0 100 18 9 9 0 000-18zM9 10a3 3 0 116 0c0 2-3 2-3 4M12 17h.01',
  phone: 'M5 3h4l2 5-3 2a12 12 0 006 6l2-3 5 2v4a2 2 0 01-2 2A16 16 0 013 5a2 2 0 012-2z',
  people: 'M9 11a4 4 0 100-8 4 4 0 000 8zM2 21c0-9 14-9 14 0M16 4a4 4 0 010 7M18 14c3 1 4 4 4 7',
  mic: 'M12 3a3 3 0 00-3 3v6a3 3 0 006 0V6a3 3 0 00-3-3zM5 11a7 7 0 0014 0M12 18v3',
  video: 'M4 7h11v10H4zM15 11l5-3v8l-5-3z',
  play: 'M8 5l12 7-12 7z',
  share: 'M12 15V3M7 8l5-5 5 5M5 13v7h14v-7',
  book: 'M5 3h14v18H5zM12 11a2 2 0 100-4 2 2 0 000 4zM8 16c1-3 7-3 8 0',
};
export type IconName = keyof typeof ICONS;
export const Icon = ({ name, color, size = 24 }: { name: IconName; color: string; size?: number }) => (
  <Svg width={size} height={size} viewBox="0 0 24 24">
    <Path
      d={ICONS[name]}
      stroke={color}
      strokeWidth={2.2}
      fill="none"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </Svg>
);
export const placeIcon = (placeName: string): IconName =>
  /home|ghar|گھر/i.test(placeName)
    ? 'home'
    : /school|academy|college|اسکول|اکیڈمی/i.test(placeName)
      ? 'school'
      : 'pin';

type Size = 'huge' | 'big' | 'body' | 'small';
const SIZES: Record<Size, [number, number, number]> = {
  huge: [40, 46, 62],
  big: [26, 32, 44],
  body: [18, 25, 32],
  small: [15, 21, 27],
};
export function AppText({
  size = 'body',
  bold,
  mute,
  color,
  center,
  style,
  ...textProps
}: TextProps & { size?: Size; bold?: boolean; mute?: boolean; color?: string; center?: boolean }) {
  const isUrdu = useUrdu();
  const [fontSize, latin, urdu] = SIZES[size];
  return (
    <Text
      {...textProps}
      style={[
        {
          fontSize,
          lineHeight: isUrdu ? urdu : latin,
          color: color ?? (mute ? colors.mute : colors.ink),
          fontWeight: size === 'huge' ? '800' : bold || size === 'big' ? '700' : '400',
          writingDirection: isUrdu ? 'rtl' : 'ltr',
          textAlign: center ? 'center' : isUrdu ? 'right' : 'left',
        },
        style,
      ]}
    />
  );
}

type BtnProps = {
  label: string;
  onPress: () => unknown;
  kind?: 'main' | 'soft' | 'white' | 'danger' | 'plain';
  disabled?: boolean;
  flex?: boolean;
  icon?: IconName;
};
/** Shows a spinner while its work runs and a message if it fails. */
export function Button({ label, onPress, kind = 'soft', disabled, flex, icon }: BtnProps) {
  const isUrdu = useUrdu();
  const [busy, setBusy] = useState(false);
  const press = async () => {
    setBusy(true);
    try {
      await onPress();
    } catch (error) {
      console.warn(label, error);
      Alert.alert(
        translate('That did not work', 'کام نہیں ہوا', 'Kaam nahi hua'),
        translate(
          'Check your internet and try again.',
          'انٹرنیٹ چیک کر کے دوبارہ کوشش کریں۔',
          'Internet check kar ke dobara koshish karein.',
        ) +
          '\n' +
          ((error as Error)?.message ?? ''),
      );
    } finally {
      setBusy(false);
    }
  };
  const background = {
    main: colors.brand,
    soft: colors.soft,
    white: colors.white,
    danger: colors.red,
    plain: 'transparent',
  }[kind];
  const foreground =
    kind === 'main' || kind === 'danger' ? colors.white : kind === 'plain' ? colors.brand : colors.ink;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: disabled || busy, busy }}
      disabled={disabled || busy}
      onPress={press}
      style={({ pressed }) => [
        styles.btn,
        { backgroundColor: background, opacity: disabled ? 0.4 : pressed ? 0.75 : 1 },
        flex && { flex: 1 },
      ]}
    >
      {busy ? (
        <ActivityIndicator color={foreground} />
      ) : (
        <View
          style={{
            flexDirection: isUrdu ? 'row-reverse' : 'row',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 10,
          }}
        >
          {icon && <Icon name={icon} color={foreground} />}
          <AppText bold center color={foreground} style={{ flexShrink: 1 }}>
            {label}
          </AppText>
        </View>
      )}
    </Pressable>
  );
}

/** The coloured top of a home screen: one sentence, readable from across the room. */
export function Hero({
  tone,
  back,
  top,
  title,
  subtitle: sub,
  progress,
  children,
}: {
  tone: Tone;
  back?: () => void;
  top?: string;
  title: string;
  subtitle?: string;
  progress?: number;
  children?: ReactNode;
}) {
  const { top: inset } = useSafeAreaInsets();
  const { background, foreground } = TONES[tone];
  return (
    <View
      style={{
        backgroundColor: background,
        paddingTop: inset + 20,
        paddingBottom: 28,
        paddingHorizontal: 22,
        gap: 8,
        borderBottomLeftRadius: 28,
        borderBottomRightRadius: 28,
      }}
    >
      <StatusBar style={tone === 'brand' ? 'light' : 'dark'} />
      {back && (
        <Pressable
          accessibilityRole="button"
          onPress={back}
          style={{ minHeight: 44, justifyContent: 'center' }}
        >
          <AppText bold color={foreground}>
            {translate('All children', 'سب بچے', 'Sab bachay')}
          </AppText>
        </Pressable>
      )}
      {!!top && (
        <AppText bold color={foreground}>
          {top}
        </AppText>
      )}
      <AppText size="huge" color={foreground} accessibilityLiveRegion="polite">
        {title}
      </AppText>
      {!!sub && <AppText color={foreground}>{sub}</AppText>}
      {progress !== undefined && (
        <View
          style={{
            height: 8,
            borderRadius: 4,
            backgroundColor: foreground + '26',
            marginTop: 10,
            overflow: 'hidden',
          }}
        >
          <View
            style={{
              height: 8,
              borderRadius: 4,
              backgroundColor: foreground,
              width: `${Math.round(progress * 100)}%`,
            }}
          />
        </View>
      )}
      {children}
    </View>
  );
}
export function PageHeader({ title, back }: { title: string; back?: () => void }) {
  const { top } = useSafeAreaInsets();
  return (
    <View style={{ paddingTop: top + 12, paddingHorizontal: 22, paddingBottom: 12 }}>
      <StatusBar style="dark" />
      {back && (
        <Pressable
          accessibilityRole="button"
          onPress={back}
          style={{ minHeight: 44, justifyContent: 'center' }}
        >
          <AppText bold color={colors.brand}>
            {translate('Back', 'واپس', 'Wapas')}
          </AppText>
        </Pressable>
      )}
      <AppText size="big">{title}</AppText>
    </View>
  );
}
/** One row of a menu or list. */
export function ListItem({
  title,
  subtitle: sub,
  onPress,
  right,
}: {
  title: string;
  subtitle?: string;
  onPress?: () => void;
  right?: ReactNode;
}) {
  const isUrdu = useUrdu();
  return (
    <Pressable
      accessibilityRole={onPress ? 'button' : undefined}
      disabled={!onPress}
      onPress={onPress}
      style={({ pressed }) => [
        styles.item,
        isUrdu && { flexDirection: 'row-reverse' },
        pressed && { backgroundColor: colors.soft },
      ]}
    >
      <View style={{ flex: 1 }}>
        <AppText bold>{title}</AppText>
        {!!sub && (
          <AppText size="small" mute>
            {sub}
          </AppText>
        )}
      </View>
      {right ??
        (onPress && (
          <Svg width={20} height={20} viewBox="0 0 24 24">
            <Path
              d={isUrdu ? 'M15 5l-7 7 7 7' : 'M9 5l7 7-7 7'}
              stroke={colors.mute}
              strokeWidth={2.5}
              fill="none"
              strokeLinecap="round"
            />
          </Svg>
        ))}
    </Pressable>
  );
}
export function Toggle({
  title,
  subtitle: sub,
  value,
  onChange,
}: {
  title: string;
  subtitle: string;
  value: boolean;
  onChange: (enabled: boolean) => void;
}) {
  return (
    <ListItem
      title={title}
      subtitle={sub}
      right={
        <Switch
          accessibilityLabel={title}
          value={value}
          onValueChange={onChange}
          trackColor={{ true: colors.brand, false: '#C5CEC9' }}
          thumbColor={colors.white}
        />
      }
    />
  );
}
export function ChoiceButtons<Value extends string | number | boolean>({
  options,
  value,
  onChange,
}: {
  options: [Value, string][];
  value: Value;
  onChange: (choice: Value) => unknown;
}) {
  return (
    <View style={styles.pick}>
      {options.map(([choice, label]) => (
        <Pressable
          key={String(choice)}
          accessibilityRole="radio"
          accessibilityState={{ checked: choice === value }}
          onPress={() => onChange(choice)}
          style={[styles.opt, choice === value && { backgroundColor: colors.brand }]}
        >
          <AppText bold center color={choice === value ? colors.white : colors.ink} style={{ fontSize: 16 }}>
            {label}
          </AppText>
        </Pressable>
      ))}
    </View>
  );
}
/** Like Pick, for any number of names. */
export function ChoiceChips({
  options,
  value,
  onChange,
}: {
  options: [string, string][];
  value: string;
  onChange: (choice: string) => void;
}) {
  return (
    <View style={{ flexDirection: useUrdu() ? 'row-reverse' : 'row', flexWrap: 'wrap', gap: 8 }}>
      {options.map(([choice, label]) => (
        <Pressable
          key={choice}
          accessibilityRole="radio"
          accessibilityState={{ checked: choice === value }}
          onPress={() => onChange(choice)}
          style={{
            minHeight: 46,
            justifyContent: 'center',
            paddingHorizontal: 18,
            borderRadius: 23,
            backgroundColor: choice === value ? colors.brand : colors.soft,
          }}
        >
          <AppText bold color={choice === value ? colors.white : colors.ink}>
            {label}
          </AppText>
        </Pressable>
      ))}
    </View>
  );
}
export const LanguagePicker = () => <ChoiceButtons value={useLang()} onChange={setLang} options={LANGS} />;
export const Field = ({ label, ...inputProps }: TextInputProps & { label: string }) => (
  <View style={{ gap: 6 }}>
    <AppText bold>{label}</AppText>
    <TextInput
      accessibilityLabel={label}
      placeholderTextColor={colors.mute}
      {...inputProps}
      style={[styles.input, inputProps.style]}
    />
  </View>
);
export const ButtonRow = ({ children }: { children: ReactNode }) => (
  <View style={{ flexDirection: 'row', gap: 10, alignItems: 'center' }}>{children}</View>
);
/** Keeps a phone number left to right inside Urdu text. */
export const leftToRight = (text: string) => `\u2066${text}\u2069`;
export const time = (isoTime: string) =>
  new Date(isoTime).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
export const page = { padding: 22, gap: 14 } as const;

const styles = StyleSheet.create({
  btn: {
    minHeight: 58,
    borderRadius: 18,
    paddingHorizontal: 18,
    paddingVertical: 10,
    justifyContent: 'center',
  },
  item: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 68,
    paddingVertical: 12,
    paddingHorizontal: 22,
    borderBottomWidth: 1,
    borderBottomColor: colors.line,
  },
  pick: { flexDirection: 'row', backgroundColor: colors.soft, borderRadius: 16, padding: 4, gap: 4 },
  opt: { flex: 1, minHeight: 46, borderRadius: 12, justifyContent: 'center', paddingHorizontal: 4 },
  input: {
    minHeight: 58,
    borderRadius: 16,
    backgroundColor: colors.soft,
    paddingHorizontal: 16,
    fontSize: 20,
    color: colors.ink,
  },
});
