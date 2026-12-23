import * as Location from 'expo-location';
import * as Notifications from 'expo-notifications';
import { randomUUID } from 'expo-crypto';
import { useCallback, useEffect, useState } from 'react';
import { AppState, Linking, PermissionsAndroid, ScrollView, View } from 'react-native';
import { applyPlan, permissionsOk, smsPossible, smsReady, startAlarm, sync } from '../background';
import { tr } from '../i18n';
import { minutesLeft, tripProgress } from '../policy';
import { Scene } from '../Scene';
import { rpc } from '../supabase';
import type { Profile } from '../types';
import { Btn, C, Card, Field, Pick, Row, T } from '../ui';
import type { Family } from '../useFamily';

export function Child({ me, data, now, reload }: { me: Profile; data: Family; now: number; reload: () => Promise<void> }) {
  const [ok, setOk] = useState(true);
  const [sms, setSms] = useState(true);
  const [dest, setDest] = useState(''), [mins, setMins] = useState(30);
  const check = useCallback(() => { setSms(!smsPossible || smsReady()); permissionsOk().then(setOk).catch(() => setOk(false)); }, []);
  useEffect(() => { check(); const s = AppState.addEventListener('change', (st) => st === 'active' && check()); return () => s.remove(); }, [check]);

  const controls = data.controls.find((c) => c.child_id === me.id);
  const trip = data.trips.find((t) => t.user_id === me.id);
  const ask = data.messages.find((m) => m.kind === 'ask' && m.to_id === me.id);
  const answered = !ask || data.messages.some((m) => m.from_id === me.id && (m.to_id === ask.from_id || !m.to_id) && m.at > ask.at) || now - Date.parse(ask.at) > 30 * 60_000;
  const asker = data.people.find((p) => p.id === ask?.from_id)?.name ?? '';
  const refresh = async () => { await sync(); await reload(); };

  const allow = async () => {
    await Notifications.requestPermissionsAsync();
    const f = await Location.requestForegroundPermissionsAsync();
    const b = f.granted ? await Location.requestBackgroundPermissionsAsync() : f;
    if (!b.granted && !b.canAskAgain) await Linking.openSettings();
    check(); await sync();
  };
  const allowSms = async () => {
    const r = await PermissionsAndroid.request('android.permission.SEND_SMS');
    if (r === PermissionsAndroid.RESULTS.NEVER_ASK_AGAIN) await Linking.openSettings();
    check(); await sync();
  };
  const reply = async (text: string, then?: () => Promise<unknown>) => {
    await rpc('send_message', { p_id: randomUUID(), p_to: ask!.from_id, p_body: text });
    await then?.(); await refresh();
  };
  const left = trip ? minutesLeft(trip.eta, now) : 0;
  return (
    <View style={{ flex: 1 }}>
      <ScrollView contentContainerStyle={{ padding: 14, gap: 12 }} keyboardShouldPersistTaps="handled">
        {!ok && (
          <Card sun>
            <T bold>{tr('Location ki ijazat chahiye', 'لوکیشن کی اجازت چاہیے')}</T>
            <T>{tr('Khairiyat safar ke dauran, “kahan ho” poochne par aur SOS mein aap ki location ghar walon ko bhejta hai, chahe app band ho. Agli screen par “Allow all the time” chunein.', 'خیریت سفر کے دوران، “کہاں ہو” پوچھنے پر اور SOS میں آپ کی لوکیشن گھر والوں کو بھیجتا ہے، چاہے ایپ بند ہو۔ اگلی اسکرین پر “Allow all the time” چنیں۔')}</T>
            <Btn kind="dark" label={tr('Ijazat dein', 'اجازت دیں')} onPress={allow} />
          </Card>
        )}
        {ok && !sms && (
          <Card sun>
            <T bold>{tr('Emergency SMS ki ijazat', 'ایمرجنسی SMS کی اجازت')}</T>
            <T>{tr('Sirf SOS ya accident mein aap ki SIM se emergency contacts ko SMS jayega, internet na ho tab bhi. SIM ka aam SMS rate lagega.', 'صرف SOS یا حادثے میں آپ کی سم سے ایمرجنسی رابطوں کو SMS جائے گا، انٹرنیٹ نہ ہو تب بھی۔ سم کا عام SMS ریٹ لگے گا۔')}</T>
            <Btn kind="dark" label={tr('Ijazat dein', 'اجازت دیں')} onPress={allowSms} />
          </Card>
        )}
        {!answered && (
          <Card sun>
            <T>{tr(`${asker} ka sawal`, `${asker} کا سوال`)}</T><T big>{tr('Beta, kahan ho?', 'بیٹا، کہاں ہو؟')}</T>
            <Row><Btn flex kind="dark" label={tr('Raste mein hoon', 'راستے میں ہوں')} onPress={() => reply(tr('Raste mein hoon', 'راستے میں ہوں'))} />
              <Btn flex kind="dark" label={tr('10 minute aur', '10 منٹ اور')} onPress={() => reply(tr('10 minute aur', '10 منٹ اور'), () => rpc('extend_trip', { p_minutes: 10 }))} /></Row>
            <Row><Btn flex kind="dark" label={tr('Pohanch gaya', 'پہنچ گیا')} onPress={() => reply(tr('Pohanch gaya', 'پہنچ گیا'), () => rpc('end_trip'))} />
              <Btn flex kind="dark" label={tr('Thori der mein call', 'تھوڑی دیر میں کال')} onPress={() => reply(tr('Thori der mein call karta hoon', 'تھوڑی دیر میں کال کرتا ہوں'))} /></Row>
          </Card>
        )}
        {trip ? (
          <Card>
            <Scene progress={tripProgress(trip.started_at, trip.eta, now)} to={trip.destination} />
            <T big>{left > 0 ? tr(`${left} minute baqi`, `${left} منٹ باقی`) : tr('Waqt ho gaya', 'وقت ہو گیا')}</T>
            <Btn kind="main" label={tr('Pohanch gaya', 'پہنچ گیا')} onPress={async () => { await rpc('end_trip'); await refresh(); }} />
            <Btn label={tr('10 minute aur', '10 منٹ اور')} onPress={async () => { await rpc('extend_trip', { p_minutes: 10 }); await refresh(); }} />
          </Card>
        ) : (
          <Card>
            <T big>{tr('Kahan ja rahe ho?', 'کہاں جا رہے ہو؟')}</T>
            {data.places.length > 0 && <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>{data.places.map((p) => <Btn key={p.id} label={p.name} onPress={() => setDest(p.name)} />)}</View>}
            <Field label={tr('Jagah', 'جگہ')} value={dest} onChangeText={setDest} maxLength={40} />
            <Pick value={mins} onChange={setMins} options={[[15, '15 min'], [30, '30 min'], [45, '45 min'], [60, '60 min']]} />
            <Btn kind="main" label={tr('Safar shuru karo', 'سفر شروع کرو')} disabled={!dest.trim()} onPress={async () => { await rpc('start_trip', { p_id: randomUUID(), p_destination: dest.trim(), p_minutes: mins }); await refresh(); await applyPlan(); setDest(''); }} />
          </Card>
        )}
        {controls && (
          <Card>
            <T bold>{tr('Safety settings (sirf Ammi Abbu badal sakte hain)', 'سیفٹی سیٹنگز (صرف امی ابو بدل سکتے ہیں)')}</T>
            <T>{tr('Location', 'لوکیشن')}: {controls.location_on ? tr('On, safar mein aur poochne par', 'آن، سفر میں اور پوچھنے پر') : tr('Band', 'بند')}</T>
            <T>{tr('Accident detection', 'حادثے کی پہچان')}: {controls.crash_level && controls.location_on ? tr('On, safar mein', 'آن، سفر میں') : tr('Band', 'بند')}</T>
            <T>{tr('Der ka alert', 'دیر کا الرٹ')}: {controls.late_alerts ? 'On' : tr('Band', 'بند')}</T>
            <T mute>{tr('Emergency contacts', 'ایمرجنسی رابطے')}: {data.contacts.map((c) => c.name).join(', ') || tr('abhi koi nahi', 'ابھی کوئی نہیں')}</T>
          </Card>
        )}
      </ScrollView>
      <View style={{ padding: 12, backgroundColor: C.white }}><Btn kind="outline" label={tr('Madad chahiye (SOS)', 'مدد چاہیے (SOS)')} onPress={() => { startAlarm('manual', 5); }} /></View>
    </View>
  );
}
