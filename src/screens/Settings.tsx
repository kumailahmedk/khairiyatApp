import * as Location from 'expo-location';
import { useEffect, useState } from 'react';
import { Alert, BackHandler, ScrollView, Share, View } from 'react-native';
import { crashStatus } from '../background';
import { tr, useLang } from '../i18n';
import { simSms } from '../../modules/crash-detector';
import { normalizePhone } from '../policy';
import { rpc, supabase } from '../supabase';
import { PhoneField } from './Call';
import { Permissions } from './Setup';
import type { Contact, Controls, Profile } from '../types';
import { Btn, C, Chips, Field, Head, Item, LangPick, ltr, page, Pick, Row, T, Toggle } from '../ui';
import { type Family, kidsOf } from '../useFamily';

export type SettingsPage = 'menu' | 'safety' | 'contacts' | 'places' | 'invite' | 'watchers' | 'reconnect' | 'phone' | 'permissions';
type P = { start: SettingsPage; me: Profile; data: Family; reload: () => Promise<void>; childId?: string; setChildId: (id: string) => void };
export function Settings({ start, me, data, reload, childId, setChildId }: P) {
  useLang();
  const [at, setAt] = useState<SettingsPage>(start);
  useEffect(() => {
    if (at === 'menu') return;
    const s = BackHandler.addEventListener('hardwareBackPress', () => { setAt('menu'); return true; });
    return () => s.remove();
  }, [at]);
  const kids = data.people.filter((p) => p.role === 'child');
  const name = (id: string) => data.people.find((p) => p.id === id)?.name ?? '';
  const kid = kids.find((k) => k.id === childId) ?? kids[0];
  const lang = <View style={{ padding: 22 }}><LangPick /></View>;
  const controls = data.controls.find((c) => c.child_id === (me.role === 'child' ? me.id : kid?.id));
  const contacts = data.contacts.filter((c) => c.child_id === (me.role === 'child' ? me.id : kid?.id));
  const onOff = (v?: boolean) => (v ? tr('On', 'آن', 'On') : tr('Off', 'بند', 'Band'));

  const crashOn = me.role === 'child' && (controls?.crash_level ?? 0) > 0;
  if (at === 'permissions') return <Permissions child={me.role === 'child'} crashOn={crashOn} back={() => setAt('menu')} />;
  const permissions = <Item title={tr('Permissions', 'اجازتیں', 'Ijazatein')} sub={tr('Notifications, microphone and more', 'اطلاعات، مائیک وغیرہ', 'Notifications, mic waghera')} onPress={() => setAt('permissions')} />;

  if (me.role === 'helper') return (
    <ScrollView>
      <Head title={tr('Settings', 'سیٹنگز', 'Settings')} />
      {lang}
      {permissions}
      <Item title={tr('Looking out for', 'جن کا خیال رکھنا ہے', 'Jin ka khayal rakhna hai')} sub={kidsOf(me, data).map((k) => k.name).join(', ') || tr('Ask a parent to choose', 'امی ابو سے چننے کو کہیں', 'Ammi Abbu se chunne ko kahein')} />
      <Item title={tr('Log out', 'لاگ آؤٹ', 'Logout')} onPress={() => { supabase.auth.signOut(); }} />
    </ScrollView>
  );
  if (me.role === 'child') return (
    <ScrollView>
      <Head title={tr('Settings', 'سیٹنگز', 'Settings')} />
      {lang}
      {permissions}
      {controls && <>
        <Item title={tr('Location', 'لوکیشن', 'Location')} sub={controls.location_always !== false ? tr('Your parents can see it at any time', 'امی ابو کسی بھی وقت دیکھ سکتے ہیں', 'Ammi Abbu kisi bhi waqt dekh sakte hain') : tr('On trips and when your parents ask', 'سفر میں اور پوچھنے پر', 'Safar mein aur poochne par')} right={<T bold>{onOff(controls.location_on)}</T>} />
        <Item title={tr('Accident detection', 'حادثے کی پہچان', 'Accident detection')} sub={!crashStatus() ? tr('Not available on this phone', 'اس فون پر یہ سہولت نہیں', 'Is phone par yeh sahulat nahi') : controls.crash_always ? tr('All the time', 'ہر وقت', 'Har waqt') : tr('While riding', 'سواری میں', 'Sawari mein')} right={<T bold>{onOff(controls.crash_level > 0 && !!crashStatus())}</T>} />
        <Item title={tr('Emergency contacts', 'ایمرجنسی رابطے', 'Emergency contacts')} sub={contacts.map((c) => c.name).join(', ') || tr('None yet', 'ابھی کوئی نہیں', 'Abhi koi nahi')} />
      </>}
      <Item title={tr('Who can see where you are', 'کون دیکھ سکتا ہے کہ آپ کہاں ہیں', 'Kaun dekh sakta hai ke aap kahan hain')} sub={[...data.people.filter((p) => p.role === 'parent').map((p) => p.name), ...data.watchers.filter((w) => w.child_id === me.id).map((w) => name(w.watcher_id))].join(', ')} />
      <View style={page}><T mute>{tr('Only your parents can change these.', 'یہ صرف امی ابو بدل سکتے ہیں۔', 'Yeh sirf Ammi Abbu badal sakte hain.')}</T></View>
    </ScrollView>
  );

  const back = () => setAt('menu');
  if (at === 'invite') return <Sub title={tr('Connect a phone', 'فون جوڑیں', 'Phone jorein')} back={back}><View style={page}>
    <T>{tr('Open the app on the other phone and enter this code.', 'دوسرے فون پر ایپ کھولیں اور یہ کوڈ لکھیں۔', 'Doosre phone par app kholein aur yeh code likhein.')}</T>
    <Code role="child" label={tr('Code for a child', 'بچے کے لیے کوڈ', 'Bachay ke liye code')} /><Code role="parent" label={tr('Code for a parent', 'امی یا ابو کے لیے کوڈ', 'Ammi ya Abbu ke liye code')} />
    <Code role="helper" label={tr('Code for a grown-up sibling or relative', 'بڑے بھائی بہن یا رشتہ دار کے لیے کوڈ', 'Baray bhai behan ya rishtedar ke liye code')} />
  </View></Sub>;
  if (at === 'phone') return <Sub title={tr('My number', 'میرا نمبر', 'Mera number')} back={back}><View style={page}><T>{tr('Your children call you on this number, by SIM or WhatsApp.', 'بچے سم یا WhatsApp سے اسی نمبر پر کال کریں گے۔', 'Bachay SIM ya WhatsApp se isi number par call karenge.')}</T><PhoneField user={data.people.find((p) => p.id === me.id) ?? me} reload={async () => { await reload(); back(); }} /></View></Sub>;
  if (kid && at === 'reconnect') return <Sub title={tr(`Connect ${kid.name} again`, `${kid.name} کو دوبارہ جوڑیں`, `${kid.name} ko dobara jorein`)} back={back}><View style={page}>
    <T>{tr(`Use this if the app was removed from ${kid.name}'s phone, or the phone is new. Settings, contacts and history stay.`, `${kid.name} کے فون سے ایپ ہٹ گئی ہو یا فون نیا ہو تو یہ کریں۔ سیٹنگز، رابطے اور پرانی باتیں رہیں گی۔`, `${kid.name} ke phone se app hat gayi ho ya phone naya ho to yeh karein. Settings, contacts aur purani batein rahengi.`)}</T>
    <T>{tr('On that phone, open the app, choose “Son or daughter” and enter this code.', 'اس فون پر ایپ کھولیں، “بیٹا یا بیٹی” چنیں اور یہ کوڈ لکھیں۔', 'Us phone par app kholein, “Beta ya beti” chunein aur yeh code likhein.')}</T>
    <Code now key={kid.id} role="child" child={kid.id} label={tr(`Code for ${kid.name}`, `${kid.name} کا کوڈ`, `${kid.name} ka code`)} />
  </View></Sub>;
  if (kid && at === 'watchers') return <Sub title={tr(`Who looks out for ${kid.name}`, `${kid.name} کا خیال کون رکھے`, `${kid.name} ka khayal kaun rakhe`)} back={back}><Watchers key={kid.id} kid={kid} data={data} reload={reload} toInvite={() => setAt('invite')} /></Sub>;
  if (at === 'places') return <Sub title={tr('Home and school', 'گھر اور اسکول', 'Ghar aur school')} back={back}><Places data={data} reload={reload} /></Sub>;
  if (kid && at === 'safety') return <Sub title={tr(`Keep ${kid.name} safe`, `${kid.name} کی حفاظت`, `${kid.name} ki hifazat`)} back={back}><Safety key={kid.id} kid={kid} c={controls} reload={reload} /></Sub>;
  if (kid && at === 'contacts') return <Sub title={tr('Emergency contacts', 'ایمرجنسی رابطے', 'Emergency contacts')} back={back}><Contacts toInvite={() => setAt('invite')} key={kid.id} kid={kid} list={contacts} others={kids.filter((k) => k.id !== kid.id).map((k) => ({ name: k.name, list: data.contacts.filter((c) => c.child_id === k.id) })).filter((o) => o.list.length)} reload={reload} /></Sub>;

  const remove = () => Alert.alert(tr(`Remove ${kid.name}?`, `${kid.name} کو ہٹائیں؟`, `${kid.name} ko hatayein?`), tr('Tracking will stop and saved locations will be deleted.', 'ٹریکنگ رک جائے گی اور پرانی لوکیشنز مٹ جائیں گی۔', 'Tracking ruk jayegi aur purani locations mit jayengi.'), [
    { text: tr('No', 'نہیں', 'Nahi'), style: 'cancel' },
    { text: tr('Remove', 'ہٹائیں', 'Hatayein'), style: 'destructive', onPress: () => { rpc('remove_child', { p_child: kid.id }).then(reload).catch((e) => Alert.alert(String(e.message ?? e))); } }]);
  return (
    <ScrollView>
      <Head title={tr('Settings', 'سیٹنگز', 'Settings')} />
      {kids.length > 1 && <View style={{ paddingHorizontal: 22, paddingBottom: 12 }}><Chips value={kid.id} onChange={setChildId} options={kids.map((k) => [k.id, k.name])} /></View>}
      {kid && <Item title={tr(`Keep ${kid.name} safe`, `${kid.name} کی حفاظت`, `${kid.name} ki hifazat`)} sub={tr(`Location ${onOff(controls?.location_on)}, accident detection ${onOff((controls?.crash_level ?? 0) > 0)}`, `لوکیشن ${onOff(controls?.location_on)}، حادثے کی پہچان ${onOff((controls?.crash_level ?? 0) > 0)}`, `Location ${onOff(controls?.location_on)}, accident detection ${onOff((controls?.crash_level ?? 0) > 0)}`)} onPress={() => setAt('safety')} />}
      {kid && <Item title={tr('Emergency contacts', 'ایمرجنسی رابطے', 'Emergency contacts')} sub={contacts.map((c) => c.name).join(', ') || tr('None yet. Please add one.', 'ابھی کوئی نہیں، ضرور ڈالیں', 'Abhi koi nahi, zaroor daalein')} onPress={() => setAt('contacts')} />}
      {kid && <Item title={tr(`Who looks out for ${kid.name}`, `${kid.name} کا خیال کون رکھے`, `${kid.name} ka khayal kaun rakhe`)} sub={data.watchers.filter((w) => w.child_id === kid.id).map((w) => name(w.watcher_id)).join(', ') || tr('A brother or sister can help you', 'بڑا بھائی یا بہن مدد کر سکتا ہے', 'Bara bhai ya behan madad kar sakta hai')} onPress={() => setAt('watchers')} />}
      <Item title={tr('Home and school', 'گھر اور اسکول', 'Ghar aur school')} sub={data.places.map((p) => p.name).join(', ') || tr('Know when they arrive and leave', 'پہنچنے اور نکلنے کی خبر', 'Pohanchne aur nikalne ki khabar')} onPress={() => setAt('places')} />
      <Item title={tr('Connect a phone', 'فون جوڑیں', 'Phone jorein')} sub={tr('Another child or parent', 'ایک اور بچہ، یا امی ابو', 'Aik aur bacha, ya Ammi Abbu')} onPress={() => setAt('invite')} />
      {kid && <Item title={tr(`Connect ${kid.name} again`, `${kid.name} کو دوبارہ جوڑیں`, `${kid.name} ko dobara jorein`)} sub={tr('App removed or new phone', 'ایپ ہٹ گئی یا فون نیا ہے', 'App hat gayi ya phone naya hai')} onPress={() => setAt('reconnect')} />}
      <Item title={tr('My number', 'میرا نمبر', 'Mera number')} sub={(() => { const n = data.people.find((p) => p.id === me.id)?.phone; return n ? ltr(n) : tr('So your children can call you', 'تاکہ بچے آپ کو کال کر سکیں', 'Taake bachay aap ko call kar sakein'); })()} onPress={() => setAt('phone')} />
      {permissions}
      {lang}
      {kid && <Item title={tr(`Remove ${kid.name}`, `${kid.name} کو ہٹائیں`, `${kid.name} ko hatayein`)} onPress={remove} />}
      <Item title={tr('Log out', 'لاگ آؤٹ', 'Logout')} onPress={() => { supabase.auth.signOut(); }} />
    </ScrollView>
  );
}
const Sub = ({ title, back, children }: { title: string; back: () => void; children: React.ReactNode }) => <ScrollView keyboardShouldPersistTaps="handled"><Head title={title} back={back} />{children}</ScrollView>;

function Safety({ kid, c, reload }: { kid: Profile; c?: Controls; reload: () => Promise<void> }) {
  const [more, setMore] = useState(false);
  if (!c) return <View style={page}><T>{tr(`${kid.name} is now 18, so tracking has ended.`, `${kid.name} 18 سال کا ہو گیا ہے، اس لیے ٹریکنگ ختم ہے۔`, `${kid.name} 18 saal ka ho gaya hai, is liye tracking khatam hai.`)}</T></View>;
  const run = async (work: Promise<unknown>) => {
    try { await work; } catch (e) { Alert.alert(tr('Setting not saved', 'سیٹنگ محفوظ نہیں ہوئی', 'Setting save nahi hui'), (e as Error).message); }
    await reload();
  };
  const save = (x: Partial<Controls>) => { const n = { ...c, ...x }; return run(rpc('set_controls', { p_child: kid.id, p_location: n.location_on, p_crash: n.crash_level, p_late: n.late_alerts })); };
  return (
    <View>
      <Toggle title={tr('Location', 'لوکیشن', 'Location')} sub={tr(`See where ${kid.name} is`, `دیکھیں ${kid.name} کہاں ہے`, `Dekhein ${kid.name} kahan hai`)} value={c.location_on} onChange={(v) => save({ location_on: v })} />
      {c.location_on && <Toggle title={tr('At any time', 'کسی بھی وقت', 'Kisi bhi waqt')} sub={tr('Every 5 minutes. Off: only on trips and when you ask, which saves battery.', 'ہر 5 منٹ بعد۔ بند ہو تو صرف سفر میں اور پوچھنے پر، بیٹری بچتی ہے۔', 'Har 5 minute baad. Band ho to sirf safar mein aur poochne par, battery bachti hai.')} value={c.location_always !== false} onChange={(v) => run(rpc('set_location_always', { p_child: kid.id, p_on: v }))} />}
      <Toggle title={tr('Accident detection', 'حادثے کی پہچان', 'Accident detection')} sub={tr('Calls for help after a hard hit if there is no answer', 'زور کا جھٹکا لگے اور جواب نہ آئے تو مدد بلاتا ہے', 'Zor ka jhatka lage aur jawab na aaye to madad bulata hai')} value={c.crash_level > 0} onChange={(v) => save({ crash_level: v ? 2 : 0 })} />
      <Toggle title={tr('Tell me when late', 'دیر ہونے پر خبر', 'Der hone par khabar')} sub={tr('If they do not arrive on time', 'وقت پر نہ پہنچے تو آپ کو بتاتا ہے', 'Waqt par na pohanche to aap ko batata hai')} value={c.late_alerts} onChange={(v) => save({ late_alerts: v })} />
      <View style={page}>
        <T size="small" mute>{tr(`Only parents can change this. ${kid.name} is told about every change.`, `یہ صرف آپ بدل سکتے ہیں۔ ${kid.name} کو ہر تبدیلی کی خبر جاتی ہے۔`, `Yeh sirf aap badal sakte hain. ${kid.name} ko har tabdeeli ki khabar jati hai.`)}</T>
        {c.crash_level > 0 && kid.crash_ok === false && <T bold color={C.red}>{tr(`Accident detection is not working on ${kid.name}'s phone. A permission is missing, or it is an iPhone, where this is not available.`, `${kid.name} کے فون پر حادثے کی پہچان نہیں چل رہی۔ کوئی اجازت باقی ہے، یا فون iPhone ہے، جس پر یہ سہولت نہیں۔`, `${kid.name} ke phone par accident detection nahi chal rahi. Koi ijazat baqi hai, ya phone iPhone hai, jis par yeh sahulat nahi.`)}</T>}
        {c.crash_level > 0 && !more && <Btn kind="plain" label={tr('More accident settings', 'حادثے کی پہچان کی مزید سیٹنگز', 'Accident detection ki mazeed settings')} onPress={() => setMore(true)} />}
        {c.crash_level > 0 && more && <>
          <T bold>{tr('How hard a hit counts?', 'کتنا جھٹکا حادثہ سمجھیں؟', 'Kitna jhatka accident samjhein?')}</T>
          <Pick value={c.crash_level} onChange={(v) => save({ crash_level: v })} options={[[3, tr('Light', 'ہلکا', 'Halka')], [2, tr('Normal', 'نارمل', 'Normal')], [1, tr('Only severe', 'صرف بڑا', 'Sirf bara')]]} />
          <T bold>{tr('When should it run?', 'کب چلے؟', 'Kab chalay?')}</T>
          <Pick value={!!c.crash_always} onChange={(v) => run(rpc('set_crash_always', { p_child: kid.id, p_on: v }))} options={[[false, tr('While riding', 'سواری میں', 'Sawari mein')], [true, tr('All the time', 'ہر وقت', 'Har waqt')]]} />
          <T size="small" mute>{tr('“All the time” uses more battery.', '“ہر وقت” میں بیٹری زیادہ لگتی ہے۔', '“Har waqt” mein battery zyada lagti hai.')}</T>
        </>}
      </View>
    </View>
  );
}

function Contacts({ kid, list, others, reload, toInvite }: { toInvite: () => void; others: { name: string; list: Contact[] }[]; kid: Profile; list: Contact[]; reload: () => Promise<void> }) {
  const [name, setName] = useState(''), [phone, setPhone] = useState('');
  const save = async (l: { name: string; phone: string }[]) => { await rpc('set_contacts', { p_child: kid.id, p_list: l.map((c) => ({ name: c.name, phone: c.phone })) }); await reload(); };
  const p = normalizePhone(phone);
  const fromPhonebook = async () => { const c = await simSms?.pickContact(); if (c) { setName(c.name.slice(0, 40)); setPhone(c.phone); } };
  const options = (c: Contact, i: number) => Alert.alert(c.name, c.phone, [
    ...(i > 0 ? [{ text: tr('Move to top', 'سب سے پہلے رکھیں', 'Sab se pehle rakhein'), onPress: () => { save([c, ...list.filter((x) => x.id !== c.id)]).catch((e) => Alert.alert(String(e.message ?? e))); } }] : []),
    { text: tr('Remove', 'ہٹائیں', 'Hatayein'), style: 'destructive' as const, onPress: () => { save(list.filter((x) => x.id !== c.id)).catch((e) => Alert.alert(String(e.message ?? e))); } },
    { text: tr('Back', 'واپس', 'Wapas'), style: 'cancel' as const }]);
  return (
    <View>
      {list.map((c, i) => <Item key={c.id} title={`${i + 1}. ${c.name}`} sub={ltr(c.phone)} onPress={() => options(c, i)} />)}
      <View style={page}>
        <T mute>{tr('In an emergency, if no parent answers, these people get an SMS and a WhatsApp message, one by one. Add your own number too.', 'ایمرجنسی میں کوئی جواب نہ دے تو ان کو باری باری SMS اور WhatsApp جاتا ہے۔ اپنا نمبر بھی ڈالیں۔', 'Emergency mein koi parent jawab na de to in ko bari bari SMS aur WhatsApp jata hai. Apna number bhi daalein.')}</T>
        {!kid.sms_ok && <T bold color={C.red}>{tr(`SMS permission is still missing on ${kid.name}'s phone.`, `${kid.name} کے فون پر SMS کی اجازت باقی ہے۔`, `${kid.name} ke phone par SMS ki ijazat baqi hai.`)}</T>}
        {!list.length && others.map((o) => <Btn key={o.name} kind="main" label={tr(`Use the same contacts as ${o.name}`, `${o.name} والے رابطے ہی رکھیں`, `${o.name} wale contacts hi rakhein`)} onPress={() => save(o.list)} />)}
        {list.length < 5 && <>
          {simSms && <Btn icon="book" label={tr('Choose from phone contacts', 'فون کے رابطوں سے چنیں', 'Phone ke contacts se chunein')} onPress={fromPhonebook} />}
          <Field label={tr('Name', 'نام', 'Naam')} value={name} onChangeText={setName} maxLength={40} />
          <Field label={tr('Mobile number', 'موبائل نمبر', 'Mobile number')} value={phone} onChangeText={setPhone} keyboardType="phone-pad" maxLength={20} />
          <Btn kind="main" label={tr('Add', 'شامل کریں', 'Shamil karein')} disabled={!name.trim() || !p} onPress={async () => { await save([...list, { name: name.trim(), phone: p! }]); setName(''); setPhone(''); }} />
        </>}
        <View style={{ backgroundColor: C.note, borderRadius: 18, padding: 16, gap: 10 }}>
          <T bold>{tr('No SIM in their phone?', 'ان کے فون میں سم نہیں چلتی؟', 'Un ke phone mein SIM nahi chalti?')}</T>
          <T size="small">{tr('Give them the app. Alerts then reach them over the internet, free.', 'ان کو یہ ایپ دے دیں۔ پھر الرٹ انٹرنیٹ پر مفت پہنچے گا۔', 'Un ko yeh app de dein. Phir alert internet par muft pohanchega.')}</T>
          <Btn kind="white" icon="people" label={tr('Add them to the app', 'ایپ میں شامل کریں', 'App mein shamil karein')} onPress={toInvite} />
        </View>
      </View>
    </View>
  );
}

function Watchers({ kid, data, reload, toInvite }: { kid: Profile; data: Family; reload: () => Promise<void>; toInvite: () => void }) {
  const now = data.watchers.filter((w) => w.child_id === kid.id).map((w) => w.watcher_id);
  const people = data.people.filter((p) => p.id !== kid.id && p.role !== 'parent');
  const set = async (id: string, on: boolean) => {
    try { await rpc('set_watchers', { p_child: kid.id, p_watchers: on ? [...now, id] : now.filter((x) => x !== id) }); }
    catch (e) { Alert.alert(tr('Setting not saved', 'سیٹنگ محفوظ نہیں ہوئی', 'Setting save nahi hui'), (e as Error).message); }
    await reload();
  };
  const remove = (p: Profile) => Alert.alert(tr(`Remove ${p.name}?`, `${p.name} کو ہٹائیں؟`, `${p.name} ko hatayein?`), undefined, [
    { text: tr('No', 'نہیں', 'Nahi'), style: 'cancel' },
    { text: tr('Remove', 'ہٹائیں', 'Hatayein'), style: 'destructive', onPress: () => { rpc('remove_helper', { p_id: p.id }).then(reload).catch((e) => Alert.alert(String(e.message ?? e))); } }]);
  return (
    <View>
      {people.map((p) => <Toggle key={p.id} title={p.name} sub={tr(`Can see where ${kid.name} is and gets the alerts`, `${kid.name} کی لوکیشن دیکھے اور الرٹ پائے`, `${kid.name} ki location dekhe aur alert paye`)} value={now.includes(p.id)} onChange={(v) => set(p.id, v)} />)}
      <View style={page}>
        <T mute>{tr(`They cannot change any setting. ${kid.name} is told who can see them.`, `وہ کوئی سیٹنگ نہیں بدل سکتے۔ ${kid.name} کو بتایا جاتا ہے کہ کون دیکھ سکتا ہے۔`, `Woh koi setting nahi badal sakte. ${kid.name} ko bataya jata hai ke kaun dekh sakta hai.`)}</T>
        <Btn icon="people" label={tr('Add someone else', 'کسی اور کو شامل کریں', 'Kisi aur ko shamil karein')} onPress={toInvite} />
        {people.filter((p) => p.role === 'helper').map((p) => <Btn key={p.id} kind="plain" label={tr(`Remove ${p.name} from the family`, `${p.name} کو فیملی سے ہٹائیں`, `${p.name} ko family se hatayein`)} onPress={() => remove(p)} />)}
      </View>
    </View>
  );
}

function Places({ data, reload }: { data: Family; reload: () => Promise<void> }) {
  const [name, setName] = useState('');
  const add = async () => {
    if (!(await Location.requestForegroundPermissionsAsync()).granted) throw new Error(tr('Location permission is needed', 'لوکیشن کی اجازت چاہیے', 'Location ki ijazat chahiye'));
    const l = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
    await rpc('save_place', { p_name: name.trim(), p_lat: l.coords.latitude, p_lng: l.coords.longitude, p_radius: 150 });
    setName(''); await reload();
  };
  return (
    <View>
      {data.places.map((p) => <Item key={p.id} title={p.name} right={<Btn label={tr('Remove', 'ہٹائیں', 'Hatayein')} onPress={async () => { await rpc('delete_place', { p_id: p.id }); await reload(); }} />} />)}
      <View style={page}>
        <T mute>{tr('Stand at the place you want to add, then give it a name.', 'جس جگہ کو شامل کرنا ہے، وہاں کھڑے ہو کر نام لکھیں۔', 'Jis jagah ko shamil karna hai, wahan khare ho kar naam likhein.')}</T>
        <Field label={tr('Name of this place', 'اس جگہ کا نام', 'Is jagah ka naam')} value={name} onChangeText={setName} maxLength={40} />
        <Row><Btn flex icon="home" label={tr('Home', 'گھر', 'Ghar')} onPress={() => setName(tr('Home', 'گھر', 'Ghar'))} /><Btn flex icon="school" label={tr('School', 'اسکول', 'School')} onPress={() => setName(tr('School', 'اسکول', 'School'))} /></Row>
        <Btn kind="main" label={tr('Add', 'شامل کریں', 'Shamil karein')} disabled={!name.trim()} onPress={add} />
      </View>
    </View>
  );
}

/** `now` shows the code at once. If that fails, the button is there to try again. */
export function Code({ role, label, child, now }: { child?: string; now?: boolean; role: 'child' | 'parent' | 'helper'; label: string }) {
  const [code, setCode] = useState('');
  const get = async () => setCode(child ? await rpc<string>('create_reconnect', { p_child: child }) : await rpc<string>('create_invite', { p_role: role }));
  useEffect(() => { if (now) get().catch((e) => console.warn('code', e)); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  if (!code) return <Btn kind="main" label={label} onPress={get} />;
  const share = () => Share.share({ message: role === 'child'
    ? tr(`Open the Khairiyat app, choose “Son or daughter” and enter this code: ${code}`, `خیریت ایپ کھولو، “بیٹا یا بیٹی” چنو اور یہ کوڈ لکھو: ${code}`, `Khairiyat app kholo, “Beta ya beti” chuno aur yeh code likho: ${code}`)
    : tr(`Open the Khairiyat app, choose “Parent or other grown-up”, create an account, tap “Someone at home already uses the app” and enter this code: ${code}`, `خیریت ایپ کھولیں، “امی، ابو یا کوئی اور بڑا” چنیں، اکاؤنٹ بنائیں، “گھر میں کوئی پہلے سے ایپ چلا رہا ہے” دبائیں اور یہ کوڈ لکھیں: ${code}`, `Khairiyat app kholein, “Ammi, Abbu ya koi aur bara” chunein, account banayein, “Ghar mein koi pehle se app chala raha hai” dabayein aur yeh code likhein: ${code}`) });
  return <View style={{ gap: 10 }}><View style={{ backgroundColor: C.soft, borderRadius: 18, padding: 18, gap: 4 }}><T size="small" center mute>{label}</T><T size="huge" center selectable style={{ fontSize: 34, letterSpacing: 5, writingDirection: 'ltr' }}>{code}</T><T size="small" center mute>{tr('Valid for 30 minutes, for one phone', '30 منٹ تک، ایک فون کے لیے', '30 minute tak, aik phone ke liye')}</T></View><Btn icon="share" label={tr('Send on WhatsApp or SMS', 'WhatsApp یا SMS پر بھیجیں', 'WhatsApp ya SMS par bhejein')} onPress={share} /></View>;
}
