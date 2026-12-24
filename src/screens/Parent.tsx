import { useEffect, useState } from 'react';
import { useAddress } from '../address';
import { Alert, AppState, BackHandler, Linking, Pressable, ScrollView, View } from 'react-native';
import { tr, useUrdu } from '../i18n';
import { minutesLeft, nearest, outdated, placeAt, tripProgress, waitingFor } from '../policy';
import { rpc } from '../supabase';
import { Timeline } from '../Timeline';
import type { Ev, Loc, Msg, Outing, Place, Profile, Trip } from '../types';
import { Btn, C, Head, Hero, Icon, page, Row, T, time, TONES, type Tone } from '../ui';
import { type Family, kidsOf } from '../useFamily';
import { span } from './Child';
import { Code, type SettingsPage } from './Settings';

function ago(iso: string, now: number): string {
  const m = Math.max(0, Math.round((now - Date.parse(iso)) / 60_000));
  if (m < 1) return tr('Just now', 'ابھی', 'Abhi');
  if (m < 60) return tr(`${m} min ago`, `${m} منٹ پہلے`, `${m} minute pehle`);
  return m < 1440 ? time(iso) : tr(`${Math.floor(m / 1440)} days ago`, `${Math.floor(m / 1440)} دن پہلے`, `${Math.floor(m / 1440)} din pehle`);
}
const map = (l: Loc) => Linking.openURL(`https://www.google.com/maps/search/?api=1&query=${l.lat},${l.lng}`);

const backBy = (o: Outing) => tr(`Back home by ${time(o.back_at)}`, `گھر واپسی ${time(o.back_at)} تک`, `Ghar wapsi ${time(o.back_at)} tak`);

/** Where the child is, in words. Never empty, so nobody has to open a map to know. */
function whereText(address: string | null | undefined, loc: Loc, places: Place[]): string {
  if (address) return address;
  if (address === undefined) return tr('Finding the address', 'پتا معلوم ہو رہا ہے', 'Address maloom ho raha hai');
  const n = nearest(loc, places);
  if (!n) return tr('Address not found. The map has the place.', 'پتا نہیں ملا۔ جگہ نقشے پر ہے۔', 'Address nahi mila. Jagah naqshe par hai.');
  const far = n.meters < 1000 ? tr(`${Math.round(n.meters / 50) * 50} m`, `${Math.round(n.meters / 50) * 50} میٹر`, `${Math.round(n.meters / 50) * 50} meter`) : tr(`${(n.meters / 1000).toFixed(1)} km`, `${(n.meters / 1000).toFixed(1)} کلومیٹر`, `${(n.meters / 1000).toFixed(1)} km`);
  return tr(`${far} from ${n.name}`, `${n.name} سے ${far} دور`, `${n.name} se ${far} door`);
}

/** A child's new message, in the strongest colour on the screen until it is read. */
function News({ m, name, ok, chat }: { m: Msg; name: string; ok: () => void; chat: () => void }) {
  return (
    <View accessibilityLiveRegion="polite" style={{ backgroundColor: C.brand, borderRadius: 22, padding: 18, gap: 12 }}>
      <View style={{ gap: 2 }}>
        <T bold color={C.white}>{tr(`New from ${name}, ${time(m.at)}`, `${name} کا جواب، ${time(m.at)}`, `${name} ka jawab, ${time(m.at)}`)}</T>
        <T size="big" color={C.white}>{m.body}</T>
      </View>
      <Row><Btn flex kind="white" label={tr('OK', 'ٹھیک ہے', 'Theek hai')} onPress={ok} /><Btn flex kind="white" label={tr('Reply', 'جواب دیں', 'Jawab dein')} onPress={chat} /></Row>
    </View>
  );
}

/** One child in the list of several. */
function KidCard({ kid, st, outing, loc, places, now, onPress }: { places: Place[]; kid: Profile; st: ReturnType<typeof status>; outing?: Outing; loc?: Loc; now: number; onPress: () => void }) {
  const { bg, fg } = TONES[st.tone], where = useAddress(loc), ur = useUrdu();
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => ({ backgroundColor: bg, borderRadius: 22, padding: 18, gap: 2, opacity: pressed ? 0.8 : 1 })}>
      <T bold color={fg}>{kid.name}</T>
      <T size="big" color={fg}>{st.title}</T>
      <T size="small" color={fg}>{st.sub}</T>
      {outing && Date.parse(outing.back_at) > now && <T size="small" bold color={fg}>{backBy(outing)}</T>}
      {loc && <View style={{ flexDirection: ur ? 'row-reverse' : 'row', gap: 8, marginTop: 6 }}>
        <Icon name="pin" color={fg} size={20} /><T bold color={fg} style={{ flex: 1 }}>{whereText(where, loc, places)}{now - Date.parse(loc.at) > 20 * 60_000 ? ` · ${ago(loc.at, now)}` : ''}</T>
      </View>}
      {loc && <Pressable accessibilityRole="button" accessibilityLabel={tr(`${kid.name} on Google Maps`, `${kid.name} گوگل میپ پر`, `${kid.name} Google Maps par`)} onPress={() => map(loc)} style={{ minHeight: 44, justifyContent: 'center' }}><T size="small" bold color={fg} style={{ textDecorationLine: 'underline' }}>{tr('Open Google Maps', 'گوگل میپ کھولیں', 'Google Maps kholein')}</T></Pressable>}
    </Pressable>
  );
}

/** One sentence and one colour. It says only what the phone has really reported. */
function status(kid: Profile, trip: Trip | undefined, last: Ev | undefined, now: number, loc?: Loc, places: Place[] = [], outing?: Outing): { tone: Tone; title: string; sub: string } {
  const seen = tr(`Battery ${kid.battery ?? '?'}%, last contact ${time(kid.last_seen)}`, `بیٹری ${kid.battery ?? '?'}%، ${time(kid.last_seen)} پر رابطہ ہوا`, `Battery ${kid.battery ?? '?'}%, ${time(kid.last_seen)} par rabta hua`);
  if (now - Date.parse(kid.last_seen) > 90 * 60_000) return { tone: 'look', title: tr('No contact with phone', 'فون سے رابطہ نہیں', 'Phone se rabta nahi'), sub: seen };
  if (!kid.permissions_ok) return { tone: 'look', title: tr('Location is turned off', 'لوکیشن کی اجازت بند ہے', 'Location ki ijazat band hai'), sub: seen };
  if (trip) {
    const left = minutesLeft(trip.eta, now);
    return left > 0 ? { tone: 'way', title: tr('On the way', 'راستے میں', 'Raste mein'), sub: tr(`${trip.destination} in ${left} minutes`, `${trip.destination}، ${left} منٹ میں`, `${trip.destination}, ${left} minute mein`) }
      : { tone: 'look', title: tr('Running late', 'دیر ہو رہی ہے', 'Der ho rahi hai'), sub: tr(`${trip.destination}, ${-left} minutes late`, `${trip.destination}، ${-left} منٹ اوپر`, `${trip.destination}, ${-left} minute oopar`) };
  }
  if (outing && minutesLeft(outing.back_at, now) <= 0) return { tone: 'look', title: tr('Not back yet', 'ابھی واپس نہیں آیا', 'Abhi wapas nahi aaya'), sub: tr(`${outing.place}, was due ${time(outing.back_at)}`, `${outing.place}، ${time(outing.back_at)} تک آنا تھا`, `${outing.place}, ${time(outing.back_at)} tak aana tha`) };
  // A location from the last 20 minutes says more than an older arrival.
  if (loc && now - Date.parse(loc.at) < 20 * 60_000) {
    const at = placeAt(loc, places);
    const sub = tr(`${ago(loc.at, now)}, battery ${kid.battery ?? '?'}%`, `${ago(loc.at, now)}، بیٹری ${kid.battery ?? '?'}%`, `${ago(loc.at, now)}, battery ${kid.battery ?? '?'}%`);
    if (at) return { tone: 'safe', title: tr(`At ${at.name}`, `${at.name} پر ہے`, `${at.name} par hai`), sub };
    if (places.length) return { tone: 'way', title: tr('Out', 'باہر ہے', 'Bahar hai'), sub };
  }
  if (last && (last.kind === 'arrived' || last.kind === 'place_in')) return { tone: 'safe', title: tr(`Reached ${last.detail}`, `${last.detail} پہنچ گیا`, `${last.detail} pohanch gaya`), sub: tr(`${time(last.at)}, battery ${kid.battery ?? '?'}%`, `${time(last.at)}، بیٹری ${kid.battery ?? '?'}%`, `${time(last.at)}, battery ${kid.battery ?? '?'}%`) };
  if (last?.kind === 'place_out') return { tone: 'way', title: tr(`Left ${last.detail}`, `${last.detail} سے نکلا`, `${last.detail} se nikla`), sub: tr(`${time(last.at)}, battery ${kid.battery ?? '?'}%`, `${time(last.at)}، بیٹری ${kid.battery ?? '?'}%`, `${time(last.at)}, battery ${kid.battery ?? '?'}%`) };
  return { tone: 'safe', title: tr('Phone is connected', 'فون جڑا ہوا ہے', 'Phone jura hua hai'), sub: seen };
}

/** For parents, and for a sibling or helper a parent has chosen (they get no settings here). */
export function Parent({ me, data, now, reload, childId, setChildId, open, news, read, chat, call }: { call: (p: Profile) => void; news: Msg[]; read: (m: Msg) => void; chat: (id: string) => void; me: Profile; open: (p: SettingsPage) => void; data: Family; now: number; reload: () => Promise<void>; childId?: string; setChildId: (id: string) => void }) {
  const ur = useUrdu();
  const [found, setFound] = useState<Record<string, number>>({});
  const [adding, setAdding] = useState(false);
  const kids = kidsOf(me, data), parent = me.role === 'parent';
  const [inside, setInside] = useState(false);
  const many = kids.length > 1, listing = many && !inside;
  useEffect(() => {
    if (!many || !inside) return;
    const s = BackHandler.addEventListener('hardwareBackPress', () => { setInside(false); return true; });
    return () => s.remove();
  }, [many, inside]);
  const kid = kids.find((k) => k.id === childId) ?? kids[0];
  // While a question is open, look for the answer often, in case the live connection dropped.
  const asking = kids.some((k) => waitingFor(data.messages, me.id, k.id, false, now) || waitingFor(data.messages, me.id, k.id, true, now));
  useEffect(() => { if (!asking) return; const t = setInterval(reload, 8_000); return () => clearInterval(t); }, [asking, reload]);
  // While a parent is looking, ask the phones for a new place every 2 minutes. With nobody looking, the phones rest.
  const old = outdated(kids.map((k) => k.id), data.controls, data.locations, now).join(), slot = Math.floor(now / 120_000);
  useEffect(() => {
    if (!old || AppState.currentState !== 'active') return;
    for (const id of old.split(',')) rpc('locate', { p_child: id }).catch((e) => console.warn('locate', e));
    const t = setTimeout(reload, 20_000); // in case the live connection dropped
    return () => clearTimeout(t);
  }, [old, slot, reload]);
  // The newest unread message of each child.
  const fresh = kids.flatMap((k) => news.find((m) => m.from_id === k.id) ?? []).map((m) => <News key={m.id} m={m} name={kids.find((k) => k.id === m.from_id)!.name} ok={() => read(m)} chat={() => chat(m.to_id ? m.from_id : 'all')} />);
  useEffect(() => setAdding(false), [kids.length]); // the new child is here
  const add = parent && (adding
    ? <View style={{ gap: 10 }}><T>{tr('On the new phone, choose “Son or daughter” and enter this code.', 'نئے فون پر “بیٹا یا بیٹی” چنیں اور یہ کوڈ لکھیں۔', 'Naye phone par “Beta ya beti” chunein aur yeh code likhein.')}</T><Code now role="child" label={tr('Code for another child', 'دوسرے بچے کا کوڈ', 'Doosray bachay ka code')} /></View>
    : <Btn label={tr('Add another child', 'ایک اور بچہ شامل کریں', 'Aik aur bacha shamil karein')} onPress={() => setAdding(true)} />);
  const locOf = (id?: string) => data.locations.find((l) => l.user_id === id);
  const outingOf = (id: string) => data.outings.find((o) => o.user_id === id);
  const address = useAddress(listing ? undefined : locOf(kid?.id));
  const see = (k: Profile) => status(k, data.trips.find((t) => t.user_id === k.id), data.events.find((e) => e.user_id === k.id && ['arrived', 'place_in', 'place_out'].includes(e.kind)), now, locOf(k.id), data.places, outingOf(k.id));
  // Whoever needs a look comes first.
  const sorted = kids.map((k) => ({ k, st: see(k) })).sort((a, b) => Number(b.st.tone === 'look') - Number(a.st.tone === 'look')), troubled = sorted.filter((x) => x.st.tone === 'look').length;
  if (listing) return (
    <ScrollView>
      <Head title={parent ? tr('My children', 'میرے بچے', 'Mere bachay') : tr('Looking out for', 'جن کا خیال رکھنا ہے', 'Jin ka khayal rakhna hai')} />
      <View style={{ paddingHorizontal: 16, paddingBottom: 24, gap: 12 }}>
        <T mute>{troubled ? tr(`${kids.length - troubled} fine, ${troubled} to look at`, `${kids.length - troubled} ٹھیک ہیں، ${troubled} پر دھیان دیں`, `${kids.length - troubled} theek hain, ${troubled} par dhyan dein`) : tr('All is well', 'سب ٹھیک ہیں', 'Sab theek hain')}</T>
        {fresh}
        {sorted.map(({ k, st }) => <KidCard key={k.id} places={data.places} kid={k} st={st} outing={outingOf(k.id)} loc={locOf(k.id)} now={now} onPress={() => { setChildId(k.id); setInside(true); }} />)}
        {add}
      </View>
    </ScrollView>
  );
  if (!kid && !parent) return (
    <ScrollView>
      <Hero tone="safe" title={tr('Ask a parent', 'امی ابو سے کہیں', 'Ammi Abbu se kahein')} sub={tr('They choose who you can look out for. It is in their Settings.', 'وہ چنتے ہیں کہ آپ کس کا خیال رکھیں۔ یہ ان کی سیٹنگز میں ہے۔', 'Woh chunte hain ke aap kis ka khayal rakhein. Yeh un ki Settings mein hai.')} />
    </ScrollView>
  );
  if (!kid) return (
    <ScrollView>
      <Hero tone="safe" title={tr("Connect your child's phone", 'بچے کا فون جوڑیں', 'Bachay ka phone jorein')} />
      <View style={page}>
        <T>{tr("Install this app on your child's phone, choose “Son or daughter”, and enter this code.", 'بچے کے فون پر یہ ایپ کھولیں، “بیٹا یا بیٹی” چنیں، اور یہ کوڈ لکھیں۔', 'Bachay ke phone par yeh app kholein, “Beta ya beti” chunein, aur yeh code likhein.')}</T>
        <Code role="child" label={tr('Get the code', 'کوڈ دکھائیں', 'Code dikhayein')} />
      </View>
    </ScrollView>
  );
  const trip = data.trips.find((t) => t.user_id === kid.id), loc = locOf(kid.id);
  const events = data.events.filter((e) => e.user_id === kid.id);
  const st = see(kid), out = outingOf(kid.id);
  const on = data.controls.find((c) => c.child_id === kid.id)?.location_on;
  const looking = now - (found[kid.id] ?? 0) < 60_000 && !(loc && Date.parse(loc.at) > (found[kid.id] ?? 0));
  // The one thing still worth setting up, if any.
  const todo: { page: SettingsPage; title: string; why: string } | null = !parent ? null : !data.contacts.some((c) => c.child_id === kid.id)
    ? { page: 'contacts', title: tr('Add an emergency contact', 'ایمرجنسی رابطہ شامل کریں', 'Emergency contact shamil karein'), why: tr('Who should get an SMS if you do not answer?', 'آپ جواب نہ دیں تو SMS کس کو جائے؟', 'Aap jawab na dein to SMS kis ko jaye?') }
    : !data.places.length ? { page: 'places', title: tr('Add your home', 'اپنا گھر شامل کریں', 'Apna ghar shamil karein'), why: tr(`Know when ${kid.name} gets home`, `${kid.name} کے گھر پہنچنے کی خبر ملے گی`, `${kid.name} ke ghar pohanchne ki khabar milegi`) } : null;
  const waiting = waitingFor(data.messages, me.id, kid.id, false, now), waitingBack = waitingFor(data.messages, me.id, kid.id, true, now);
  return (
    <ScrollView>
      <Hero tone={st.tone} back={many ? () => setInside(false) : undefined} top={kid.name} title={st.title} sub={st.sub} progress={trip ? tripProgress(trip.started_at, trip.eta, now) : undefined} />
      <View style={page}>
        {fresh}
        {out && Date.parse(out.back_at) > now && <View style={{ flexDirection: ur ? 'row-reverse' : 'row', alignItems: 'center', gap: 12, backgroundColor: C.soft, borderRadius: 18, padding: 16 }}>
          <Icon name="clock" color={C.brand} /><View style={{ flex: 1 }}><T bold>{backBy(out)}</T><T size="small" mute>{out.place}, {span(minutesLeft(out.back_at, now))}</T></View>
        </View>}
        <Btn kind="main" icon="ask" label={waiting ? tr('Asked. Waiting for a reply.', 'پوچھ لیا، جواب کا انتظار', 'Pooch liya, jawab ka intezar') : tr('Where are you?', 'بیٹا، کہاں ہو؟', 'Beta, kahan ho?')} disabled={waiting}
          onPress={async () => { const sent = await rpc<boolean>('ask', { p_child: kid.id }); if (!sent) Alert.alert(tr('You asked a moment ago', 'ابھی ابھی پوچھا گیا ہے', 'Abhi abhi poocha gaya hai')); await reload(); }} />
        <Btn icon="phone" label={tr(`Call ${kid.name}`, `${kid.name} کو کال کریں`, `${kid.name} ko call karein`)} onPress={() => call(kid)} />
        {!out && <Btn icon="clock" label={waitingBack ? tr('Asked. Waiting for a reply.', 'پوچھ لیا، جواب کا انتظار', 'Pooch liya, jawab ka intezar') : tr('When will you be back?', 'کب واپس آؤ گے؟', 'Kab wapas aaoge?')} disabled={waitingBack}
          onPress={async () => { await rpc('ask_back', { p_child: kid.id }); await reload(); }} />}
        {loc && <View style={{ backgroundColor: C.soft, borderRadius: 18, padding: 16, gap: 10 }}>
          <View style={{ flexDirection: ur ? 'row-reverse' : 'row', gap: 12 }}><Icon name="pin" color={C.brand} /><View style={{ flex: 1, gap: 2 }}><T bold selectable>{whereText(address, loc, data.places)}</T><T size="small" mute>{ago(loc.at, now)}</T></View></View>
          <Btn kind="white" icon="pin" label={tr('Open Google Maps', 'گوگل میپ کھولیں', 'Google Maps kholein')} onPress={() => map(loc)} />
        </View>}
        {on && <Btn kind="plain" label={looking ? tr('Getting location', 'لوکیشن آ رہی ہے', 'Location aa rahi hai') : tr('Get location now', 'ابھی کی لوکیشن لیں', 'Abhi ki location lein')} disabled={looking}
          onPress={async () => { const at = Date.now(); const sent = await rpc<boolean>('locate', { p_child: kid.id }); if (sent) setFound({ ...found, [kid.id]: at }); else Alert.alert(tr('Please wait a minute', 'ایک منٹ رکیں', 'Aik minute rukein')); }} />}
        {!loc && <T mute>{on ? tr('No location yet', 'ابھی کوئی لوکیشن نہیں آئی', 'Abhi koi location nahi aayi') : tr('Location is off in Settings', 'لوکیشن سیٹنگز میں بند ہے', 'Location Settings mein band hai')}</T>}
        {todo && (
          <Pressable accessibilityRole="button" onPress={() => open(todo.page)} style={{ flexDirection: ur ? 'row-reverse' : 'row', alignItems: 'center', gap: 14, backgroundColor: C.note, borderRadius: 18, padding: 16 }}>
            <Icon name={todo.page === 'contacts' ? 'phone' : 'home'} color={C.ink} /><View style={{ flex: 1 }}><T bold>{todo.title}</T><T size="small">{todo.why}</T></View>
          </Pressable>
        )}
        <Timeline key={kid.id} name={kid.name} now={now} events={events} messages={data.messages.filter((m) => m.kind === 'text' && m.from_id === kid.id)} />
        {parent && <Btn icon="phone" label={tr(`${kid.name}'s code, to log in again`, `${kid.name} کا کوڈ، دوبارہ لاگ اِن کے لیے`, `${kid.name} ka code, dobara login ke liye`)} onPress={() => open('reconnect')} />}
        {!many && add}
      </View>
    </ScrollView>
  );
}
