import { useState } from 'react';
import { Alert, Linking, ScrollView, View } from 'react-native';
import { eventText, tr } from '../i18n';
import { minutesLeft, tripProgress } from '../policy';
import { Scene } from '../Scene';
import { rpc } from '../supabase';
import { Btn, Card, Pick, T, time } from '../ui';
import type { Family } from '../useFamily';

export function Parent({ data, now, reload, childId, setChildId }: { data: Family; now: number; reload: () => Promise<void>; childId?: string; setChildId: (id: string) => void }) {
  const [asked, setAsked] = useState<Record<string, number>>({});
  const kids = data.people.filter((p) => p.role === 'child');
  const kid = kids.find((k) => k.id === childId) ?? kids[0];
  if (!kid) return <View style={{ padding: 14 }}><Card><T big>{tr('Pehle bachay ko shamil karein', 'پہلے بچے کو شامل کریں')}</T><T>{tr('Settings mein code banayein, phir bachay ke phone par wohi code daalein.', 'سیٹنگز میں کوڈ بنائیں، پھر بچے کے فون پر وہی کوڈ ڈالیں۔')}</T></Card></View>;
  const trip = data.trips.find((t) => t.user_id === kid.id), loc = data.locations.find((l) => l.user_id === kid.id);
  const on = data.controls.find((c) => c.child_id === kid.id)?.location_on;
  const left = trip ? minutesLeft(trip.eta, now) : 0;
  const waiting = now - (asked[kid.id] ?? 0) < 120_000;
  return (
    <ScrollView contentContainerStyle={{ padding: 14, gap: 12 }}>
      {kids.length > 1 && <Card><Pick value={kid.id} onChange={setChildId} options={kids.map((k) => [k.id, k.name])} /></Card>}
      <Card>
        <Scene progress={trip ? tripProgress(trip.started_at, trip.eta, now) : null} to={trip?.destination ?? kid.name} />
        <T big>{trip ? tr(`${kid.name} raste mein hai`, `${kid.name} راستے میں ہے`) : tr(`${kid.name} safar par nahi`, `${kid.name} سفر پر نہیں`)}</T>
        {trip && <T bold>{left > 0 ? tr(`${trip.destination}: ${left} minute mein`, `${trip.destination}: ${left} منٹ میں`) : tr(`${-left} minute oopar ho gaye`, `${-left} منٹ اوپر ہو گئے`)}</T>}
        <T mute>{tr('Battery', 'بیٹری')} {kid.battery ?? '?'}%, {tr('aakhri rabta', 'آخری رابطہ')} {time(kid.last_seen)}</T>
        {!kid.permissions_ok && <T bold style={{ color: '#B30F3F' }}>{tr('Phone par location ki ijazat band hai', 'فون پر لوکیشن کی اجازت بند ہے')}</T>}
        <Btn kind="main" label={waiting ? tr('Pooch liya, jawab ka intezar', 'پوچھ لیا، جواب کا انتظار') : tr('Beta, kahan ho?', 'بیٹا، کہاں ہو؟')} disabled={waiting}
          onPress={async () => { const sent = await rpc<boolean>('ask', { p_child: kid.id }); setAsked({ ...asked, [kid.id]: Date.now() }); if (!sent) Alert.alert(tr('Abhi abhi poocha gaya hai', 'ابھی ابھی پوچھا گیا ہے')); await reload(); }} />
        {loc ? <Btn label={tr(`Map par dekhein (${time(loc.at)})`, `نقشے پر دیکھیں (${time(loc.at)})`)} onPress={() => Linking.openURL(`https://www.google.com/maps/search/?api=1&query=${loc.lat},${loc.lng}`)} />
          : <T mute>{on ? tr('Abhi koi location nahi aayi', 'ابھی کوئی لوکیشن نہیں آئی') : tr('Location aap ne band rakhi hai', 'لوکیشن آپ نے بند رکھی ہے')}</T>}
      </Card>
      <Card>
        <T bold>{tr('Aaj ka haal', 'آج کا حال')}</T>
        {data.events.filter((e) => e.user_id === kid.id).slice(0, 15).map((e) => <T key={e.id} style={{ fontSize: 16 }}>{time(e.at)}  {eventText(e.kind, kid.name, e.detail)}</T>)}
      </Card>
    </ScrollView>
  );
}
