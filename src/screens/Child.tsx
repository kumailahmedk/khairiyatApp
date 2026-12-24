import { randomUUID } from 'expo-crypto';
import { useState } from 'react';
import { ScrollView, View } from 'react-native';
import { applyPlan, startAlarm, sync } from '../background';
import { tr } from '../i18n';
import { isHome, minutesLeft, tripProgress } from '../policy';
import { rpc } from '../supabase';
import type { Profile } from '../types';
import { Btn, Field, Hero, Item, page, placeIcon, Row, T, time } from '../ui';
import type { Family } from '../useFamily';
import { Setup, useNeeds } from './Setup';

/** 95 → "1 h 35 min left" */
export function span(m: number): string {
  const h = Math.floor(m / 60), r = m % 60;
  return h ? tr(`${h} h ${r} min left`, `${h} گھنٹے ${r} منٹ باقی`, `${h} ghante ${r} minute baqi`) : tr(`${r} minutes left`, `${r} منٹ باقی`, `${r} minute baqi`);
}

/** Shows one thing at a time: a question from home, or the trip, or "where are you going?". */
export function Child({ me, data, now, reload, call }: { call: () => void; me: Profile; data: Family; now: number; reload: () => Promise<void> }) {
  const [other, setOther] = useState<string | null>(null);
  const [going, setGoing] = useState<string | null>(null); // chosen place, waiting for "when will you be back?"
  const [again2, setAgain2] = useState(false);
  const controls = data.controls.find((c) => c.child_id === me.id);
  const { needs, next, check, skip, again } = useNeeds((controls?.crash_level ?? 0) > 0);
  const trip = data.trips.find((t) => t.user_id === me.id);
  const ask = data.messages.find((m) => m.kind === 'ask' && m.to_id === me.id);
  const answered = !ask || data.messages.some((m) => m.from_id === me.id && (m.to_id === ask.from_id || !m.to_id) && m.at > ask.at) || now - Date.parse(ask.at) > 30 * 60_000;
  const refresh = async () => { await sync(); await reload(); };
  const reply = async (text: string, then?: () => Promise<unknown>) => {
    await rpc('send_message', { p_id: randomUUID(), p_to: ask!.from_id, p_body: text });
    await then?.(); await refresh();
  };
  const outing = data.outings.find((o) => o.user_id === me.id);
  // The way there starts with 30 minutes. "+10" is easier than choosing a time first.
  const done = async () => { setOther(null); setGoing(null); setAgain2(false); await refresh(); await applyPlan(); };
  const go = async (to: string) => { await rpc('start_trip', { p_id: randomUUID(), p_destination: to, p_minutes: 30 }); await done(); };
  const goOut = async (to: string, back: number) => { await rpc('go_out', { p_id: randomUUID(), p_destination: to, p_minutes: Math.min(30, back), p_back: back }); await done(); };
  const h = (n: number) => tr(n === 1 ? '1 hour' : `${n} hours`, n === 1 ? '1 گھنٹہ' : `${n} گھنٹے`, n === 1 ? '1 ghanta' : `${n} ghante`);
  const TIMES: [number, string][] = [[30, tr('30 minutes', '30 منٹ', '30 minute')], [60, h(1)], [120, h(2)], [180, h(3)], [300, h(5)], [480, h(8)]];
  const times = (pick: (m: number, label: string) => Promise<unknown>) => [0, 2, 4].map((i) => <Row key={i}>{TIMES.slice(i, i + 2).map(([m, label]) => <Btn key={m} flex kind="main" label={label} onPress={() => pick(m, label)} />)}</Row>);
  // Going home needs no return time.
  const choose = (to: string) => (isHome(to) ? go(to) : setGoing(to));
  const arrived = tr('I have arrived', 'پہنچ گیا', 'Pohanch gaya'), later = tr('10 more minutes', '10 منٹ اور', '10 minute aur');

  const sos = <View style={{ paddingHorizontal: 22, paddingVertical: 12, gap: 10 }}>
    <Btn icon="phone" label={tr('Call home', 'گھر کال کرو', 'Ghar call karo')} onPress={call} />
    <Row><Btn flex kind="danger" icon="help" label={tr('Help', 'مدد', 'Madad')} onPress={() => { startAlarm('manual', 5); }} /><Btn flex kind="danger" icon="mic" label={tr('Send voice', 'آواز بھیجو', 'Awaz bhejo')} onPress={() => { startAlarm('manual', 10, undefined, true); }} /></Row>
  </View>;
  if (answered && next) return <View style={{ flex: 1 }}><View style={{ flex: 1 }}><Setup key={next} need={next} left={needs.length} check={check} skip={skip} /></View>{sos}</View>;

  let body;
  if (!answered && ask!.body === 'back') {
    const place = outing?.place ?? trip?.destination ?? tr('Out', 'باہر', 'Bahar');
    body = <>
      <Hero tone="look" top={tr(`${data.people.find((p) => p.id === ask!.from_id)?.name ?? ''} is asking`, `${data.people.find((p) => p.id === ask!.from_id)?.name ?? ''} کا سوال`, `${data.people.find((p) => p.id === ask!.from_id)?.name ?? ''} ka sawal`)} title={tr('When will you be back?', 'کب واپس آؤ گے؟', 'Kab wapas aaoge?')} />
      <View style={page}>
        {times(async (m, label) => { await rpc('set_back', { p_id: randomUUID(), p_place: place, p_back: m, p_to: ask!.from_id, p_text: label }); await done(); })}
        <Btn icon="home" label={tr('I am back home', 'گھر آ گیا', 'Ghar aa gaya')} onPress={() => reply(tr('I am back home', 'گھر آ گیا', 'Ghar aa gaya'), () => rpc('outing_back'))} />
      </View>
    </>;
  } else if (!answered) {
    body = <>
      <Hero tone="look" top={tr(`${data.people.find((p) => p.id === ask!.from_id)?.name ?? ''} is asking`, `${data.people.find((p) => p.id === ask!.from_id)?.name ?? ''} کا سوال`, `${data.people.find((p) => p.id === ask!.from_id)?.name ?? ''} ka sawal`)} title={tr('Where are you?', 'بیٹا، کہاں ہو؟', 'Beta, kahan ho?')} />
      <View style={page}>
        <Btn kind="main" icon="road" label={tr('On my way', 'راستے میں ہوں', 'Raste mein hoon')} onPress={() => reply(tr('On my way', 'راستے میں ہوں', 'Raste mein hoon'))} />
        <Btn kind="main" icon="check" label={arrived} onPress={() => reply(arrived, () => rpc('end_trip'))} />
        <Btn kind="main" icon="clock" label={later} onPress={() => reply(later, () => rpc('extend_trip', { p_minutes: 10 }))} />
      </View>
    </>;
  } else if (trip) {
    const left = minutesLeft(trip.eta, now);
    body = <>
      <Hero tone={left > 0 ? 'way' : 'look'} top={trip.destination} title={left > 0 ? tr(`${left} minutes left`, `${left} منٹ باقی`, `${left} minute baqi`) : tr('Have you arrived?', 'پہنچ گئے؟', 'Pohanch gaye?')} progress={tripProgress(trip.started_at, trip.eta, now)} />
      <View style={page}>
        <Btn kind="main" icon="check" label={arrived} onPress={async () => { await rpc('end_trip'); await refresh(); }} />
        <Btn icon="clock" label={later} onPress={async () => { await rpc('extend_trip', { p_minutes: 10 }); await refresh(); }} />
        {outing && <T center mute>{tr(`Back home by ${time(outing.back_at)}`, `گھر واپسی ${time(outing.back_at)} تک`, `Ghar wapsi ${time(outing.back_at)} tak`)}</T>}
      </View>
    </>;
  } else if (going !== null) {
    body = <>
      <Hero tone="way" top={going} title={tr('When will you be back?', 'کب واپس آؤ گے؟', 'Kab wapas aaoge?')} sub={tr('Your parents will know when to expect you', 'امی ابو کو پتا ہوگا کہ کب تک انتظار کرنا ہے', 'Ammi Abbu ko pata hoga ke kab tak intezar karna hai')} />
      <View style={page}>
        {times((m) => goOut(going, m))}
        <Btn label={tr('I am not sure', 'ابھی پتا نہیں', 'Abhi pata nahi')} onPress={() => go(going)} />
        <Btn kind="plain" label={tr('Back', 'واپس', 'Wapas')} onPress={() => setGoing(null)} />
      </View>
    </>;
  } else if (outing && !again2) {
    const left = minutesLeft(outing.back_at, now);
    body = <>
      <Hero tone={left > 0 ? 'way' : 'look'} top={outing.place} title={left > 0 ? tr(`Home by ${time(outing.back_at)}`, `${time(outing.back_at)} تک گھر`, `${time(outing.back_at)} tak ghar`) : tr('Time to go home', 'گھر جانے کا وقت', 'Ghar jane ka waqt')}
        sub={left > 0 ? span(left) : tr('Need more time? Tell your parents.', 'زیادہ وقت چاہیے؟ امی ابو کو بتاؤ۔', 'Zyada waqt chahiye? Ammi Abbu ko batao.')} />
      <View style={page}>
        <Btn kind="main" icon="home" label={tr('I am going home', 'گھر جا رہا ہوں', 'Ghar ja raha hoon')} onPress={() => go(data.places.find((p) => isHome(p.name))?.name ?? tr('Home', 'گھر', 'Ghar'))} />
        <Btn icon="check" label={tr('I am back home', 'گھر آ گیا', 'Ghar aa gaya')} onPress={async () => { await rpc('outing_back'); await refresh(); }} />
        <Btn icon="clock" label={tr('30 more minutes', '30 منٹ اور', '30 minute aur')} onPress={async () => { await rpc('outing_more', { p_minutes: 30 }); await refresh(); }} />
        <Btn kind="plain" label={tr('I am going somewhere else', 'کہیں اور جا رہا ہوں', 'Kahin aur ja raha hoon')} onPress={() => setAgain2(true)} />
      </View>
    </>;
  } else {
    const places = data.places.length ? data.places.map((p) => p.name) : [tr('Home', 'گھر', 'Ghar'), tr('School', 'اسکول', 'School')];
    body = <>
      <Hero tone="safe" top={tr(`Hi ${me.name}`, `سلام ${me.name}`, `Salam ${me.name}`)} title={tr('Where are you going?', 'کہاں جا رہے ہو؟', 'Kahan ja rahe ho?')} />
      <View style={page}>
        {other === null ? <>
          {places.map((p) => <Btn key={p} kind="main" icon={placeIcon(p)} label={p} onPress={() => choose(p)} />)}
          <Btn icon="pin" label={tr('Somewhere else', 'کہیں اور', 'Kahin aur')} onPress={() => setOther('')} />
        </> : <>
          <Field label={tr('Name of the place', 'جگہ کا نام', 'Jagah ka naam')} value={other} onChangeText={setOther} maxLength={40} autoFocus />
          <Row><Btn flex label={tr('Back', 'واپس', 'Wapas')} onPress={() => setOther(null)} /><Btn flex kind="main" label={tr('Go', 'چلیں', 'Chalein')} disabled={!other.trim()} onPress={() => choose(other.trim())} /></Row>
        </>}
      </View>
      {needs.length > 0 && <Item title={tr('Some permissions are missing', 'کچھ اجازتیں باقی ہیں', 'Kuch ijazatein baqi hain')} sub={tr('Some alerts will not work without them', 'ان کے بغیر کچھ الرٹس کام نہیں کریں گے', 'In ke baghair kuch alerts kaam nahi karenge')} onPress={again} />}
    </>;
  }
  return <View style={{ flex: 1 }}><ScrollView keyboardShouldPersistTaps="handled">{body}</ScrollView>{sos}</View>;
}
