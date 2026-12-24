import { randomUUID } from 'expo-crypto';
import { useEffect, useMemo, useState } from 'react';
import { FlatList, KeyboardAvoidingView, Pressable, ScrollView, TextInput, View } from 'react-native';
import { tr } from '../i18n';
import { talkOf } from '../policy';
import { rpc } from '../supabase';
import type { Msg, Profile } from '../types';
import { Btn, C, Head, T, time } from '../ui';
import type { Family } from '../useFamily';

type Local = Msg & { state?: 'sending' | 'failed' };
export function Chat({ me, data, reload, start, news, read }: { start?: string; news: Msg[]; read: (m: Msg) => void; me: Profile; data: Family; reload: () => Promise<void> }) {
  const [to, setTo] = useState<string | null>(start && start !== 'all' ? start : null); // null = the whole family
  const two = data.people.length <= 2; // no tabs then, so everything is in one list
  const [text, setText] = useState('');
  const [mine, setMine] = useState<Local[]>([]);
  const list = useMemo(() => {
    const known = new Set(data.messages.map((m) => m.id));
    const all: Local[] = [...mine.filter((m) => !known.has(m.id)), ...data.messages];
    return all.filter((m) => (two ? true : to ? (m.from_id === me.id && m.to_id === to) || (m.from_id === to && m.to_id === me.id) : !m.to_id)).sort((a, b) => b.at.localeCompare(a.at));
  }, [data.messages, mine, to, two, me.id]);
  // What is on screen counts as read.
  useEffect(() => { for (const m of news) if (two || talkOf(m, me.id) === (to ?? 'all')) read(m); }, [news, to, two]); // eslint-disable-line react-hooks/exhaustive-deps
  const dot = (id: string | null) => news.some((m) => talkOf(m, me.id) === (id ?? 'all'));
  const name = (id: string) => data.people.find((p) => p.id === id)?.name ?? '';

  // The id stays the same on a retry, so the server never stores a message twice.
  const push = async (m: Local) => {
    setMine((x) => [...x.filter((y) => y.id !== m.id), { ...m, state: 'sending' }]);
    try { await rpc('send_message', { p_id: m.id, p_to: m.to_id, p_body: m.body }); setMine((x) => x.map((y) => (y.id === m.id ? { ...y, state: undefined } : y))); await reload(); }
    catch (e) { console.warn('chat', e); setMine((x) => x.map((y) => (y.id === m.id ? { ...y, state: 'failed' } : y))); }
  };
  const submit = () => { const body = text.trim(); if (!body) return; setText(''); push({ id: randomUUID(), from_id: me.id, to_id: to, kind: 'text', body, at: new Date().toISOString() }); };
  const tab = (id: string | null, label: string) => <Pressable key={id ?? 'all'} accessibilityRole="tab" accessibilityState={{ selected: to === id }} onPress={() => setTo(id)} style={{ minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 16, borderRadius: 22, backgroundColor: to === id ? C.brand : C.soft }}><T bold color={to === id ? C.white : C.ink}>{label}</T>{dot(id) && <View accessibilityLabel={tr('New message', 'نیا پیغام', 'Naya paigham')} style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: to === id ? C.white : C.brand }} />}</Pressable>;
  return (
    <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
      <Head title={tr('Chat', 'بات چیت', 'Baat cheet')} />
      {data.people.length > 2 && <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0 }} contentContainerStyle={{ gap: 8, paddingHorizontal: 22, paddingBottom: 12 }}>
        {tab(null, tr('Everyone', 'سب گھر والے', 'Sab ghar wale'))}{data.people.filter((p) => p.id !== me.id).map((p) => tab(p.id, p.name))}
      </ScrollView>}
      <FlatList inverted data={list} keyExtractor={(m) => m.id} style={{ flex: 1, backgroundColor: C.soft }} contentContainerStyle={{ padding: 12, gap: 8 }} keyboardShouldPersistTaps="handled"
        renderItem={({ item: m }) => {
          const own = m.from_id === me.id;
          return (
            <Pressable disabled={m.state !== 'failed'} onPress={() => push(m)} style={{ alignSelf: own ? 'flex-end' : 'flex-start', maxWidth: '82%', borderRadius: 18, paddingHorizontal: 14, paddingVertical: 8, backgroundColor: m.kind === 'ask' ? C.note : own ? C.mine : C.white }}>
              {!own && !to && <T bold size="small" color={C.brand}>{name(m.from_id)}</T>}
              <T>{m.kind === 'ask' && m.body === 'back' ? tr('When will you be back?', 'کب واپس آؤ گے؟', 'Kab wapas aaoge?') : m.kind === 'ask' ? tr('Where are you?', 'بیٹا، کہاں ہو؟', 'Beta, kahan ho?') : m.body}</T>
              <T size="small" color={m.kind === 'ask' ? C.ink : C.mute}>{m.state === 'sending' ? tr('Sending', 'جا رہا ہے', 'Ja raha hai') : m.state === 'failed' ? tr('Not sent. Tap to try again.', 'نہیں گیا، دوبارہ کے لیے دبائیں', 'Nahi gaya, dobara ke liye dabayein') : time(m.at)}</T>
            </Pressable>
          );
        }} />
      <View style={{ flexDirection: 'row', gap: 8, padding: 10, backgroundColor: C.white, alignItems: 'flex-end' }}>
        <TextInput value={text} onChangeText={setText} multiline maxLength={1000} accessibilityLabel={tr('Message', 'پیغام', 'Paigham')} placeholder={tr('Type a message', 'پیغام لکھیں', 'Paigham likhein')} placeholderTextColor={C.mute} style={{ flex: 1, minHeight: 50, maxHeight: 120, borderRadius: 16, backgroundColor: C.soft, paddingHorizontal: 14, paddingVertical: 12, fontSize: 18, color: C.ink }} />
        <Btn kind="main" label={tr('Send', 'بھیجو', 'Bhejo')} disabled={!text.trim()} onPress={submit} />
      </View>
    </KeyboardAvoidingView>
  );
}
