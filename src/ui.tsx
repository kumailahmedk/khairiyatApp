import { type ReactNode, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, StyleSheet, Text, TextInput, type TextInputProps, type TextProps, View } from 'react-native';
import { tr, useUrdu } from './i18n';

export const C = { teal: '#00707A', deep: '#071C20', ink: '#0B2B30', mute: '#46666A', soft: '#E3F4F3', line: '#C9E2E1', pink: '#D3175C', sun: '#FFC629', red: '#B30F3F', white: '#FFFFFF' };

export function T({ big, bold, mute, style, ...p }: TextProps & { big?: boolean; bold?: boolean; mute?: boolean }) {
  const ur = useUrdu();
  return <Text {...p} style={[{ fontSize: big ? 26 : 17, lineHeight: ur ? (big ? 42 : 30) : big ? 31 : 24, color: mute ? C.mute : C.ink, fontWeight: big ? '800' : bold ? '700' : '500', writingDirection: ur ? 'rtl' : 'ltr' }, style]} />;
}
export const Card = ({ children, sun }: { children: ReactNode; sun?: boolean }) => <View style={[s.card, sun && { backgroundColor: C.sun }]}>{children}</View>;

type BtnProps = { label: string; onPress: () => unknown; kind?: 'main' | 'soft' | 'outline' | 'white' | 'dark'; disabled?: boolean; flex?: boolean };
/** Shows a spinner while its work runs and an error message if it fails. */
export function Btn({ label, onPress, kind = 'soft', disabled, flex }: BtnProps) {
  const [busy, setBusy] = useState(false);
  const press = async () => {
    setBusy(true);
    try { await onPress(); } catch (e) {
      console.warn(label, e);
      Alert.alert(tr('Kaam nahi hua', 'کام نہیں ہوا'), tr('Internet check kar ke dobara koshish karein.', 'انٹرنیٹ چیک کر کے دوبارہ کوشش کریں۔') + '\n' + ((e as Error)?.message ?? ''));
    } finally { setBusy(false); }
  };
  const bg = { main: C.pink, soft: C.soft, outline: C.white, white: C.white, dark: C.ink }[kind];
  const fg = kind === 'main' || kind === 'dark' ? C.white : kind === 'outline' ? C.red : C.ink;
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ disabled: disabled || busy, busy }} disabled={disabled || busy} onPress={press}
      style={({ pressed }) => [s.btn, { backgroundColor: bg, opacity: disabled ? 0.5 : pressed ? 0.8 : 1 }, kind === 'outline' && { borderWidth: 2, borderColor: C.pink }, flex && { flex: 1 }]}>
      {busy ? <ActivityIndicator color={fg} /> : <T bold style={{ color: fg, textAlign: 'center', fontSize: kind === 'main' ? 19 : 17 }}>{label}</T>}
    </Pressable>
  );
}
export function Pick<V extends string | number | boolean>({ options, value, onChange, disabled }: { options: [V, string][]; value: V; onChange: (v: V) => unknown; disabled?: boolean }) {
  return (
    <View style={s.pick}>
      {options.map(([v, label]) => (
        <Pressable key={String(v)} accessibilityRole="radio" accessibilityState={{ checked: v === value, disabled }} disabled={disabled} onPress={() => onChange(v)} style={[s.opt, v === value && { backgroundColor: C.sun }]}>
          <T bold={v === value} style={{ fontSize: 15, textAlign: 'center' }}>{label}</T>
        </Pressable>
      ))}
    </View>
  );
}
export const Field = (p: TextInputProps & { label: string }) => <View style={{ gap: 4 }}><T mute style={{ fontSize: 15 }}>{p.label}</T><TextInput accessibilityLabel={p.label} placeholderTextColor={C.mute} {...p} style={[s.input, p.style]} /></View>;
export const Row = ({ children }: { children: ReactNode }) => <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>{children}</View>;
export const time = (iso: string) => new Date(iso).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });

const s = StyleSheet.create({
  card: { backgroundColor: C.white, borderRadius: 20, padding: 16, gap: 10 },
  btn: { minHeight: 52, borderRadius: 16, paddingHorizontal: 14, paddingVertical: 8, justifyContent: 'center' },
  pick: { flexDirection: 'row', backgroundColor: C.soft, borderRadius: 16, padding: 4, gap: 4 },
  opt: { flex: 1, minHeight: 44, borderRadius: 12, justifyContent: 'center', paddingHorizontal: 4 },
  input: { minHeight: 52, borderRadius: 14, borderWidth: 1, borderColor: C.line, backgroundColor: C.white, paddingHorizontal: 14, fontSize: 17, color: C.ink },
});
