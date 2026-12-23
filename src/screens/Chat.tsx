import { randomUUID } from 'expo-crypto';
import { useMemo, useState } from 'react';
import { FlatList, KeyboardAvoidingView, Pressable, ScrollView, TextInput, View } from 'react-native';
import { tr } from '../i18n';
import { rpc } from '../supabase';
import type { Msg, Profile } from '../types';
import { Btn, C, T, time } from '../ui';
import type { Family } from '../useFamily';

type Local = Msg & { state?: 'sending' | 'failed' };
export function Chat({ me, data, reload }: { me: Profile; data: Family; reload: () => Promise<void> }) {
  const [to, setTo] = useState<string | null>(null); // null = the whole family
  const [text, setText] = useState('');
  const [mine, setMine] = useState<Local[]>([]);
  const list = useMemo(() => {
    const known = new Set(data.messages.map((m) => m.id));
    const all: Local[] = [...mine.filter((m) => !known.has(m.id)), ...data.messages];
    return all.filter((m) => (to ? (m.from_id === me.id && m.to_id === to) || (m.from_id === to && m.to_id === me.id) : !m.to_id)).sort((a, b) => b.at.localeCompare(a.at));
  }, [data.messages, mine, to, me.id]);
  const name = (id: string) => data.people.find((p) => p.id === id)?.name ?? '';

  // The id stays the same on a retry, so the server never stores a message twice.
  const push = async (m: Local) => {
    setMine((x) => [...x.filter((y) => y.id !== m.id), { ...m, state: 'sending' }]);
    try { await rpc('send_message', { p_id: m.id, p_to: m.to_id, p_body: m.body }); setMine((x) => x.map((y) => (y.id === m.id ? { ...y, state: undefined } : y))); await reload(); }
    catch (e) { console.warn('chat', e); setMine((x) => x.map((y) => (y.id === m.id ? { ...y, state: 'failed' } : y))); }
  };
  const submit = () => { const body = text.trim(); if (!body) return; setText(''); push({ id: randomUUID(), from_id: me.id, to_id: to, kind: 'text', body, at: new Date().toISOString() }); };
  const tab = (id: string | null, label: string) => <Pressable key={id ?? 'all'} accessibilityRole="tab" accessibilityState={{ selected: to === id }} onPress={() => setTo(id)} style={{ minHeight: 44, justifyContent: 'center', paddingHorizontal: 16, borderRadius: 22, backgroundColor: to === id ? C.sun : C.white }}><T bold>{label}</T></Pressable>;
  return (
    <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0 }} contentContainerStyle={{ gap: 8, padding: 10 }}>
        {tab(null, tr('Sab ghar wale', 'سب گھر والے'))}{data.people.filter((p) => p.id !== me.id).map((p) => tab(p.id, p.name))}
      </ScrollView>
      <FlatList inverted data={list} keyExtractor={(m) => m.id} style={{ flex: 1, backgroundColor: C.soft }} contentContainerStyle={{ padding: 12, gap: 8 }} keyboardShouldPersistTaps="handled"
        renderItem={({ item: m }) => {
          const own = m.from_id === me.id;
          return (
            <Pressable disabled={m.state !== 'failed'} onPress={() => push(m)} style={{ alignSelf: own ? 'flex-end' : 'flex-start', maxWidth: '82%', borderRadius: 18, paddingHorizontal: 14, paddingVertical: 8, backgroundColor: m.kind === 'ask' ? C.sun : own ? C.teal : C.white }}>
              {!own && !to && <T bold style={{ fontSize: 14, color: C.teal }}>{name(m.from_id)}</T>}
              <T style={{ color: own && m.kind !== 'ask' ? C.white : C.ink }}>{m.kind === 'ask' ? tr('Beta, kahan ho?', 'بیٹا، کہاں ہو؟') : m.body}</T>
              <T style={{ fontSize: 13, lineHeight: 18, color: own && m.kind !== 'ask' ? '#D5EEEE' : C.mute }}>{m.state === 'sending' ? tr('Ja raha hai', 'جا رہا ہے') : m.state === 'failed' ? tr('Nahi gaya, dobara ke liye dabayein', 'نہیں گیا، دوبارہ کے لیے دبائیں') : time(m.at)}</T>
            </Pressable>
          );
        }} />
      <View style={{ flexDirection: 'row', gap: 8, padding: 10, backgroundColor: C.white, alignItems: 'flex-end' }}>
        <TextInput value={text} onChangeText={setText} multiline maxLength={1000} accessibilityLabel={tr('Paigham', 'پیغام')} placeholder={tr('Paigham likhein', 'پیغام لکھیں')} placeholderTextColor={C.mute} style={{ flex: 1, minHeight: 50, maxHeight: 120, borderRadius: 16, backgroundColor: C.soft, paddingHorizontal: 14, paddingVertical: 12, fontSize: 17, color: C.ink }} />
        <Btn kind="main" label={tr('Bhejo', 'بھیجو')} disabled={!text.trim()} onPress={submit} />
      </View>
    </KeyboardAvoidingView>
  );
}
