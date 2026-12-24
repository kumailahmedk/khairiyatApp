import { StatusBar } from 'expo-status-bar';
import { type ReactNode, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, StyleSheet, Switch, Text, TextInput, type TextInputProps, type TextProps, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';
import { LANGS, setLang, tr, useLang, useUrdu } from './i18n';

export const C = { ink: '#14271F', mute: '#566860', soft: '#EDF3F0', line: '#DFE8E3', white: '#FFFFFF', brand: '#0E7A5A', red: '#C2303A', mine: '#D6EFE2', note: '#FFE9C7' };
// Colour carries the message. The everyday tones are soft, so that solid red means only one thing.
export const TONES = {
  brand: { bg: '#0E7A5A', fg: '#FFFFFF' },
  safe: { bg: '#D6EFE2', fg: '#0B4735' },
  way: { bg: '#DDE8FA', fg: '#1B4077' },
  look: { bg: '#FFE3B3', fg: '#663C00' },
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
  share: 'M12 15V3M7 8l5-5 5 5M5 13v7h14v-7',
  book: 'M5 3h14v18H5zM12 11a2 2 0 100-4 2 2 0 000 4zM8 16c1-3 7-3 8 0',
};
export type IconName = keyof typeof ICONS;
export const Icon = ({ name, color, size = 24 }: { name: IconName; color: string; size?: number }) => <Svg width={size} height={size} viewBox="0 0 24 24"><Path d={ICONS[name]} stroke={color} strokeWidth={2.2} fill="none" strokeLinecap="round" strokeLinejoin="round" /></Svg>;
export const placeIcon = (n: string): IconName => (/home|ghar|گھر/i.test(n) ? 'home' : /school|academy|college|اسکول|اکیڈمی/i.test(n) ? 'school' : 'pin');

type Size = 'huge' | 'big' | 'body' | 'small';
const SIZES: Record<Size, [number, number, number]> = { huge: [40, 46, 62], big: [26, 32, 44], body: [18, 25, 32], small: [15, 21, 27] };
export function T({ size = 'body', bold, mute, color, center, style, ...p }: TextProps & { size?: Size; bold?: boolean; mute?: boolean; color?: string; center?: boolean }) {
  const ur = useUrdu();
  const [fontSize, latin, urdu] = SIZES[size];
  return <Text {...p} style={[{ fontSize, lineHeight: ur ? urdu : latin, color: color ?? (mute ? C.mute : C.ink), fontWeight: size === 'huge' ? '800' : bold || size === 'big' ? '700' : '400', writingDirection: ur ? 'rtl' : 'ltr', textAlign: center ? 'center' : ur ? 'right' : 'left' }, style]} />;
}

type BtnProps = { label: string; onPress: () => unknown; kind?: 'main' | 'soft' | 'white' | 'danger' | 'plain'; disabled?: boolean; flex?: boolean; icon?: IconName };
/** Shows a spinner while its work runs and a message if it fails. */
export function Btn({ label, onPress, kind = 'soft', disabled, flex, icon }: BtnProps) {
  const ur = useUrdu();
  const [busy, setBusy] = useState(false);
  const press = async () => {
    setBusy(true);
    try { await onPress(); } catch (e) {
      console.warn(label, e);
      Alert.alert(tr('That did not work', 'کام نہیں ہوا', 'Kaam nahi hua'), tr('Check your internet and try again.', 'انٹرنیٹ چیک کر کے دوبارہ کوشش کریں۔', 'Internet check kar ke dobara koshish karein.') + '\n' + ((e as Error)?.message ?? ''));
    } finally { setBusy(false); }
  };
  const bg = { main: C.brand, soft: C.soft, white: C.white, danger: C.red, plain: 'transparent' }[kind];
  const fg = kind === 'main' || kind === 'danger' ? C.white : kind === 'plain' ? C.brand : C.ink;
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ disabled: disabled || busy, busy }} disabled={disabled || busy} onPress={press}
      style={({ pressed }) => [s.btn, { backgroundColor: bg, opacity: disabled ? 0.4 : pressed ? 0.75 : 1 }, flex && { flex: 1 }]}>
      {busy ? <ActivityIndicator color={fg} /> : <View style={{ flexDirection: ur ? 'row-reverse' : 'row', alignItems: 'center', justifyContent: 'center', gap: 10 }}>{icon && <Icon name={icon} color={fg} />}<T bold center color={fg} style={{ flexShrink: 1 }}>{label}</T></View>}
    </Pressable>
  );
}

/** The coloured top of a home screen: one sentence, readable from across the room. */
export function Hero({ tone, back, top, title, sub, progress, children }: { tone: Tone; back?: () => void; top?: string; title: string; sub?: string; progress?: number; children?: ReactNode }) {
  const { top: inset } = useSafeAreaInsets();
  const { bg, fg } = TONES[tone];
  return (
    <View style={{ backgroundColor: bg, paddingTop: inset + 20, paddingBottom: 28, paddingHorizontal: 22, gap: 8, borderBottomLeftRadius: 28, borderBottomRightRadius: 28 }}>
      <StatusBar style={tone === 'brand' ? 'light' : 'dark'} />
      {back && <Pressable accessibilityRole="button" onPress={back} style={{ minHeight: 44, justifyContent: 'center' }}><T bold color={fg}>{tr('All children', 'سب بچے', 'Sab bachay')}</T></Pressable>}
      {!!top && <T bold color={fg}>{top}</T>}
      <T size="huge" color={fg} accessibilityLiveRegion="polite">{title}</T>
      {!!sub && <T color={fg}>{sub}</T>}
      {progress !== undefined && <View style={{ height: 8, borderRadius: 4, backgroundColor: fg + '26', marginTop: 10, overflow: 'hidden' }}><View style={{ height: 8, borderRadius: 4, backgroundColor: fg, width: `${Math.round(progress * 100)}%` }} /></View>}
      {children}
    </View>
  );
}
export function Head({ title, back }: { title: string; back?: () => void }) {
  const { top } = useSafeAreaInsets();
  return (
    <View style={{ paddingTop: top + 12, paddingHorizontal: 22, paddingBottom: 12 }}>
      <StatusBar style="dark" />
      {back && <Pressable accessibilityRole="button" onPress={back} style={{ minHeight: 44, justifyContent: 'center' }}><T bold color={C.brand}>{tr('Back', 'واپس', 'Wapas')}</T></Pressable>}
      <T size="big">{title}</T>
    </View>
  );
}
/** One row of a menu or list. */
export function Item({ title, sub, onPress, right }: { title: string; sub?: string; onPress?: () => void; right?: ReactNode }) {
  const ur = useUrdu();
  return (
    <Pressable accessibilityRole={onPress ? 'button' : undefined} disabled={!onPress} onPress={onPress} style={({ pressed }) => [s.item, ur && { flexDirection: 'row-reverse' }, pressed && { backgroundColor: C.soft }]}>
      <View style={{ flex: 1 }}><T bold>{title}</T>{!!sub && <T size="small" mute>{sub}</T>}</View>
      {right ?? (onPress && <Svg width={20} height={20} viewBox="0 0 24 24"><Path d={ur ? 'M15 5l-7 7 7 7' : 'M9 5l7 7-7 7'} stroke={C.mute} strokeWidth={2.5} fill="none" strokeLinecap="round" /></Svg>)}
    </Pressable>
  );
}
export function Toggle({ title, sub, value, onChange }: { title: string; sub: string; value: boolean; onChange: (v: boolean) => void }) {
  return <Item title={title} sub={sub} right={<Switch accessibilityLabel={title} value={value} onValueChange={onChange} trackColor={{ true: C.brand, false: '#C5CEC9' }} thumbColor={C.white} />} />;
}
export function Pick<V extends string | number | boolean>({ options, value, onChange }: { options: [V, string][]; value: V; onChange: (v: V) => unknown }) {
  return (
    <View style={s.pick}>
      {options.map(([v, label]) => (
        <Pressable key={String(v)} accessibilityRole="radio" accessibilityState={{ checked: v === value }} onPress={() => onChange(v)} style={[s.opt, v === value && { backgroundColor: C.brand }]}>
          <T bold center color={v === value ? C.white : C.ink} style={{ fontSize: 16 }}>{label}</T>
        </Pressable>
      ))}
    </View>
  );
}
/** Like Pick, for any number of names. */
export function Chips({ options, value, onChange }: { options: [string, string][]; value: string; onChange: (v: string) => void }) {
  return (
    <View style={{ flexDirection: useUrdu() ? 'row-reverse' : 'row', flexWrap: 'wrap', gap: 8 }}>
      {options.map(([v, label]) => <Pressable key={v} accessibilityRole="radio" accessibilityState={{ checked: v === value }} onPress={() => onChange(v)} style={{ minHeight: 46, justifyContent: 'center', paddingHorizontal: 18, borderRadius: 23, backgroundColor: v === value ? C.brand : C.soft }}><T bold color={v === value ? C.white : C.ink}>{label}</T></Pressable>)}
    </View>
  );
}
export const LangPick = () => <Pick value={useLang()} onChange={setLang} options={LANGS} />;
export const Field = ({ label, ...p }: TextInputProps & { label: string }) => <View style={{ gap: 6 }}><T bold>{label}</T><TextInput accessibilityLabel={label} placeholderTextColor={C.mute} {...p} style={[s.input, p.style]} /></View>;
export const Row = ({ children }: { children: ReactNode }) => <View style={{ flexDirection: 'row', gap: 10, alignItems: 'center' }}>{children}</View>;
/** Keeps a phone number left to right inside Urdu text. */
export const ltr = (x: string) => `\u2066${x}\u2069`;
export const time = (iso: string) => new Date(iso).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
export const page = { padding: 22, gap: 14 } as const;

const s = StyleSheet.create({
  btn: { minHeight: 58, borderRadius: 18, paddingHorizontal: 18, paddingVertical: 10, justifyContent: 'center' },
  item: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 68, paddingVertical: 12, paddingHorizontal: 22, borderBottomWidth: 1, borderBottomColor: C.line },
  pick: { flexDirection: 'row', backgroundColor: C.soft, borderRadius: 16, padding: 4, gap: 4 },
  opt: { flex: 1, minHeight: 46, borderRadius: 12, justifyContent: 'center', paddingHorizontal: 4 },
  input: { minHeight: 58, borderRadius: 16, backgroundColor: C.soft, paddingHorizontal: 16, fontSize: 20, color: C.ink },
});
