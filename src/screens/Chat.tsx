import { randomUUID } from 'expo-crypto';
import { useEffect, useMemo, useState } from 'react';
import { BackHandler, FlatList, KeyboardAvoidingView, Pressable, ScrollView, TextInput, View } from 'react-native';
import { tr, useUrdu } from '../i18n';
import { talkOf } from '../policy';
import { rpc } from '../supabase';
import type { Msg, Profile } from '../types';
import { Btn, C, Head, Icon, T, time, TONES } from '../ui';
import type { Family } from '../useFamily';

type Local = Msg & { state?: 'sending' | 'failed' };
const when = (at: string) => (new Date(at).toDateString() === new Date().toDateString() ? time(at) : new Date(at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }));
const words = (m: Msg) => (m.kind === 'ask' && m.body === 'back' ? tr('When will you be back?', 'کب واپس آؤ گے؟', 'Kab wapas aaoge?') : m.kind === 'ask' ? tr('Where are you?', 'بیٹا، کہاں ہو؟', 'Beta, kahan ho?') : m.body);

/** Two people have one conversation. A bigger family first sees a list: everyone together, then each person. */
export function Chat({ me, data, reload, start, news, read, call }: { call: (p: Profile) => void; start?: string; news: Msg[]; read: (m: Msg) => void; me: Profile; data: Family; reload: () => Promise<void> }) {
  const [to, setTo] = useState<string | null>(start && start !== 'all' ? start : null); // null = the whole family
  const [inside, setInside] = useState(!!start);
  const two = data.people.length <= 2; // no tabs then, so everything is in one list
  const listing = !two && !inside;
  useEffect(() => {
    if (two || !inside) return;
    const s = BackHandler.addEventListener('hardwareBackPress', () => { setInside(false); return true; });
    return () => s.remove();
  }, [two, inside]);
  const ur = useUrdu();
  const [text, setText] = useState('');
  const [mine, setMine] = useState<Local[]>([]);
  const list = useMemo(() => {
    const known = new Set(data.messages.map((m) => m.id));
    const all: Local[] = [...mine.filter((m) => !known.has(m.id)), ...data.messages];
    return all.filter((m) => (two ? true : to ? (m.from_id === me.id && m.to_id === to) || (m.from_id === to && m.to_id === me.id) : !m.to_id)).sort((a, b) => b.at.localeCompare(a.at));
  }, [data.messages, mine, to, two, me.id]);
  // What is on screen counts as read.
  useEffect(() => { if (!listing) for (const m of news) if (two || talkOf(m, me.id) === (to ?? 'all')) read(m); }, [news, to, two, listing]); // eslint-disable-line react-hooks/exhaustive-deps
  const count = (id: string | null) => news.filter((m) => talkOf(m, me.id) === (id ?? 'all')).length;
  const lastOf = (id: string | null) => data.messages.filter((m) => talkOf(m, me.id) === (id ?? 'all')).sort((a, b) => Date.parse(b.at) - Date.parse(a.at))[0];
  const name = (id: string) => data.people.find((p) => p.id === id)?.name ?? '';

  // The id stays the same on a retry, so the server never stores a message twice.
  const push = async (m: Local) => {
    setMine((x) => [...x.filter((y) => y.id !== m.id), { ...m, state: 'sending' }]);
    try { await rpc('send_message', { p_id: m.id, p_to: m.to_id, p_body: m.body }); setMine((x) => x.map((y) => (y.id === m.id ? { ...y, state: undefined } : y))); await reload(); }
    catch (e) { console.warn('chat', e); setMine((x) => x.map((y) => (y.id === m.id ? { ...y, state: 'failed' } : y))); }
  };
  const submit = () => { const body = text.trim(); if (!body) return; setText(''); push({ id: randomUUID(), from_id: me.id, to_id: to, kind: 'text', body, at: new Date().toISOString() }); };
  const other = two ? data.people.find((p) => p.id !== me.id) : data.people.find((p) => p.id === to);
  if (listing) {
    const talks = [{ id: null as string | null, name: tr('Everyone', 'سب گھر والے', 'Sab ghar wale') }, ...data.people.filter((p) => p.id !== me.id)]
      .map((x) => ({ ...x, last: lastOf(x.id), fresh: count(x.id) })).sort((a, b) => Date.parse(b.last?.at ?? '1970-01-01') - Date.parse(a.last?.at ?? '1970-01-01'));
    return (
      <ScrollView>
        <Head title={tr('Chat', 'بات چیت', 'Baat cheet')} />
        {talks.map((x) => (
          <Pressable key={x.id ?? 'all'} accessibilityRole="button" onPress={() => { setTo(x.id); setInside(true); }} style={({ pressed }) => ({ flexDirection: ur ? 'row-reverse' : 'row', alignItems: 'center', gap: 14, paddingHorizontal: 22, paddingVertical: 14, backgroundColor: pressed ? C.soft : C.white })}>
            <View style={{ width: 52, height: 52, borderRadius: 26, alignItems: 'center', justifyContent: 'center', backgroundColor: x.id ? TONES.way.bg : TONES.safe.bg }}>
              {x.id ? <T size="big" color={TONES.way.fg}>{x.name.trim().slice(0, 1).toUpperCase()}</T> : <Icon name="people" color={TONES.safe.fg} />}
            </View>
            <View style={{ flex: 1 }}>
              <T bold>{x.name}</T>
              <T size="small" mute={!x.fresh} bold={x.fresh > 0} numberOfLines={1}>{!x.last ? tr('No messages yet', 'ابھی کوئی پیغام نہیں', 'Abhi koi paigham nahi') : (x.last.from_id === me.id ? tr('You: ', 'آپ: ', 'Aap: ') : x.id ? '' : name(x.last.from_id) + ': ') + words(x.last)}</T>
            </View>
            <View style={{ alignItems: 'center', gap: 4 }}>
              {x.last && <T size="small" color={x.fresh ? C.brand : C.mute}>{when(x.last.at)}</T>}
              {x.fresh > 0 && <View accessibilityLabel={tr(`${x.fresh} new`, `${x.fresh} نئے`, `${x.fresh} naye`)} style={{ minWidth: 26, height: 26, borderRadius: 13, paddingHorizontal: 7, backgroundColor: C.brand, alignItems: 'center', justifyContent: 'center' }}><T size="small" bold color={C.white}>{x.fresh}</T></View>}
            </View>
          </Pressable>
        ))}
      </ScrollView>
    );
  }
  return (
    <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
      <Head title={other?.name ?? (two ? tr('Chat', 'بات چیت', 'Baat cheet') : tr('Everyone', 'سب گھر والے', 'Sab ghar wale'))} back={two ? undefined : () => setInside(false)} />
      {other && <View style={{ paddingHorizontal: 22, paddingBottom: 12 }}><Btn icon="phone" label={tr(`Call ${other.name}`, `${other.name} کو کال کریں`, `${other.name} ko call karein`)} onPress={() => call(other)} /></View>}
      <FlatList inverted data={list} keyExtractor={(m) => m.id} style={{ flex: 1, backgroundColor: C.soft }} contentContainerStyle={{ padding: 12, gap: 8 }} keyboardShouldPersistTaps="handled"
        renderItem={({ item: m }) => {
          const own = m.from_id === me.id;
          return (
            <Pressable disabled={m.state !== 'failed'} onPress={() => push(m)} style={{ alignSelf: own ? 'flex-end' : 'flex-start', maxWidth: '82%', borderRadius: 18, paddingHorizontal: 14, paddingVertical: 8, backgroundColor: m.kind === 'ask' ? C.note : own ? C.mine : C.white }}>
              {!own && !to && !two && <T bold size="small" color={C.brand}>{name(m.from_id)}</T>}
              <T>{words(m)}</T>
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
