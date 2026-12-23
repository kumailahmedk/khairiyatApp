import * as Location from 'expo-location';
import { useState } from 'react';
import { Alert, ScrollView } from 'react-native';
import { setUrdu, tr, useUrdu } from '../i18n';
import { normalizePhone } from '../policy';
import { rpc, supabase } from '../supabase';
import type { Contact, Controls, Profile } from '../types';
import { Btn, Card, Field, Pick, Row, T } from '../ui';
import type { Family } from '../useFamily';

export function Settings({ me, data, reload, childId, setChildId }: { me: Profile; data: Family; reload: () => Promise<void>; childId?: string; setChildId: (id: string) => void }) {
  const ur = useUrdu();
  const kids = data.people.filter((p) => p.role === 'child');
  const kid = kids.find((k) => k.id === childId) ?? kids[0];
  const lang = <Card><Pick value={ur} onChange={setUrdu} options={[[false, 'Roman'], [true, 'اردو']]} /></Card>;
  if (me.role === 'child') return <ScrollView contentContainerStyle={{ padding: 14, gap: 12 }}>{lang}<Card><T>{tr('Safety settings sirf Ammi Abbu badal sakte hain. Kuch badalna ho to unse chat mein baat karein.', 'سیفٹی سیٹنگز صرف امی ابو بدل سکتے ہیں۔ کچھ بدلنا ہو تو ان سے چیٹ میں بات کریں۔')}</T></Card></ScrollView>;
  return (
    <ScrollView contentContainerStyle={{ padding: 14, gap: 12 }} keyboardShouldPersistTaps="handled">
      {lang}
      <Invite />
      {kids.length > 1 && <Card><Pick value={kid.id} onChange={setChildId} options={kids.map((k) => [k.id, k.name])} /></Card>}
      {kid && <Lock key={'l' + kid.id} kid={kid} c={data.controls.find((c) => c.child_id === kid.id)} reload={reload} />}
      {kid && <Contacts key={'c' + kid.id} kid={kid} list={data.contacts.filter((c) => c.child_id === kid.id)} reload={reload} />}
      <Places data={data} reload={reload} />
      {kid && <Card><Btn kind="outline" label={tr(`${kid.name} ko family se hatayein`, `${kid.name} کو فیملی سے ہٹائیں`)} onPress={() => Alert.alert(tr(`${kid.name} ko hatayein?`, `${kid.name} کو ہٹائیں؟`), tr('Tracking ruk jayegi aur location history mit jayegi.', 'ٹریکنگ رک جائے گی اور لوکیشن ہسٹری مٹ جائے گی۔'), [{ text: tr('Nahi', 'نہیں'), style: 'cancel' }, { text: tr('Hatayein', 'ہٹائیں'), style: 'destructive', onPress: () => { rpc('remove_child', { p_child: kid.id }).then(reload).catch((e) => Alert.alert(String(e.message ?? e))); } }])} /></Card>}
      <Card><Btn label={tr('Logout', 'لاگ آؤٹ')} onPress={() => supabase.auth.signOut()} /></Card>
    </ScrollView>
  );
}

function Lock({ kid, c, reload }: { kid: Profile; c?: Controls; reload: () => Promise<void> }) {
  if (!c) return <Card><T>{tr(`${kid.name} 18 saal ka ho gaya hai, is liye parent lock aur tracking khatam hai.`, `${kid.name} 18 سال کا ہو گیا ہے، اس لیے پیرنٹ لاک اور ٹریکنگ ختم ہے۔`)}</T></Card>;
  const save = async (x: Partial<Controls>) => {
    const n = { ...c, ...x };
    try { await rpc('set_controls', { p_child: kid.id, p_location: n.location_on, p_crash: n.crash_level, p_late: n.late_alerts }); }
    catch (e) { Alert.alert(tr('Setting save nahi hui', 'سیٹنگ محفوظ نہیں ہوئی'), (e as Error).message); }
    await reload();
  };
  const onOff: [boolean, string][] = [[true, 'On'], [false, tr('Band', 'بند')]];
  return (
    <Card>
      <T bold>{tr(`${kid.name} ki safety settings`, `${kid.name} کی سیفٹی سیٹنگز`)}</T>
      <T mute>{tr('Yeh sirf parents badal sakte hain. Har tabdeeli ka bachay ko notification jata hai.', 'یہ صرف والدین بدل سکتے ہیں۔ ہر تبدیلی کا بچے کو نوٹیفکیشن جاتا ہے۔')}</T>
      <T>{tr('Location', 'لوکیشن')}</T><Pick value={c.location_on} onChange={(v) => save({ location_on: v })} options={onOff} />
      <T>{tr('Accident detection', 'حادثے کی پہچان')}</T>
      <Pick value={c.crash_level} onChange={(v) => save({ crash_level: v })} options={[[0, tr('Band', 'بند')], [1, tr('Kam', 'کم')], [2, 'Normal'], [3, tr('Zyada', 'زیادہ')]]} />
      {!c.location_on && c.crash_level > 0 && <T bold>{tr('Location band hai, is liye accident detection bhi nahi chalegi.', 'لوکیشن بند ہے، اس لیے حادثے کی پہچان بھی نہیں چلے گی۔')}</T>}
      <T>{tr('Der hone ka alert', 'دیر ہونے کا الرٹ')}</T><Pick value={c.late_alerts} onChange={(v) => save({ late_alerts: v })} options={onOff} />
    </Card>
  );
}

function Contacts({ kid, list, reload }: { kid: Profile; list: Contact[]; reload: () => Promise<void> }) {
  const [name, setName] = useState(''), [phone, setPhone] = useState('');
  const save = async (l: { name: string; phone: string }[]) => { await rpc('set_contacts', { p_child: kid.id, p_list: l.map((c) => ({ name: c.name, phone: c.phone })) }); await reload(); };
  const p = normalizePhone(phone);
  return (
    <Card>
      <T bold>{tr('Emergency contacts', 'ایمرجنسی رابطے')}</T>
      <T mute>{tr('Parents ko alert foran jata hai. Koi parent jawab na de to in ko bari bari SMS jata hai.', 'والدین کو الرٹ فوراً جاتا ہے۔ کوئی جواب نہ دے تو ان کو باری باری SMS جاتا ہے۔')}</T>
      <T bold>{kid.sms_ok ? tr(`${kid.name} ki SIM se SMS: ijazat hai`, `${kid.name} کی سم سے SMS: اجازت ہے`) : tr(`${kid.name} ke phone par SMS ki ijazat nahi hai`, `${kid.name} کے فون پر SMS کی اجازت نہیں ہے`)}</T>
      <T mute>{tr('Apna number bhi yahan daalein, taake internet na ho to aap ko bhi SMS mile.', 'اپنا نمبر بھی یہاں ڈالیں، تاکہ انٹرنیٹ نہ ہو تو آپ کو بھی SMS ملے۔')}</T>
      {list.map((c, i) => (
        <Row key={c.id}><T style={{ flex: 1 }}>{i + 1}. {c.name}{'\n'}{c.phone}</T>
          {i > 0 && <Btn label="↑" onPress={() => { const l = [...list]; [l[i - 1], l[i]] = [l[i], l[i - 1]]; return save(l); }} />}
          <Btn label={tr('Hatao', 'ہٹاؤ')} onPress={() => save(list.filter((x) => x.id !== c.id))} /></Row>
      ))}
      {list.length < 5 && <>
        <Field label={tr('Naam', 'نام')} value={name} onChangeText={setName} maxLength={40} />
        <Field label={tr('Mobile number', 'موبائل نمبر')} value={phone} onChangeText={setPhone} keyboardType="phone-pad" maxLength={20} />
        <Btn label={tr('Contact daalein', 'رابطہ شامل کریں')} disabled={!name.trim() || !p} onPress={async () => { await save([...list, { name: name.trim(), phone: p! }]); setName(''); setPhone(''); }} />
      </>}
    </Card>
  );
}

function Places({ data, reload }: { data: Family; reload: () => Promise<void> }) {
  const [name, setName] = useState('');
  const add = async () => {
    if (!(await Location.requestForegroundPermissionsAsync()).granted) throw new Error(tr('Location ki ijazat chahiye', 'لوکیشن کی اجازت چاہیے'));
    const l = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
    await rpc('save_place', { p_name: name.trim(), p_lat: l.coords.latitude, p_lng: l.coords.longitude, p_radius: 150 });
    setName(''); await reload();
  };
  return (
    <Card>
      <T bold>{tr('Jagahein: pohanchne aur nikalne ka alert', 'جگہیں: پہنچنے اور نکلنے کا الرٹ')}</T>
      {data.places.map((p) => <Row key={p.id}><T style={{ flex: 1 }}>{p.name}</T><Btn label={tr('Hatao', 'ہٹاؤ')} onPress={async () => { await rpc('delete_place', { p_id: p.id }); await reload(); }} /></Row>)}
      <Field label={tr('Aap abhi jahan hain us ka naam (Ghar, School)', 'آپ ابھی جہاں ہیں اس کا نام (گھر، اسکول)')} value={name} onChangeText={setName} maxLength={40} />
      <Btn label={tr('Yeh jagah save karein', 'یہ جگہ محفوظ کریں')} disabled={!name.trim()} onPress={add} />
    </Card>
  );
}

function Invite() {
  const [code, setCode] = useState('');
  const make = async (role: string) => setCode(await rpc<string>('create_invite', { p_role: role }));
  return (
    <Card>
      <T bold>{tr('Ghar wale shamil karein', 'گھر والے شامل کریں')}</T>
      <Row><Btn flex label={tr('Bachay ka code', 'بچے کا کوڈ')} onPress={() => make('child')} /><Btn flex label={tr('Parent ka code', 'والد/والدہ کا کوڈ')} onPress={() => make('parent')} /></Row>
      {!!code && <><T big selectable style={{ textAlign: 'center', letterSpacing: 4 }}>{code}</T><T mute>{tr('30 minute tak, sirf ek dafa chalega.', '30 منٹ تک، صرف ایک دفعہ چلے گا۔')}</T></>}
    </Card>
  );
}
