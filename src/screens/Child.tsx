import { randomUUID } from 'expo-crypto';
import { useState } from 'react';
import { ScrollView, View } from 'react-native';
import { applyPlan, startAlarm, sync } from '../background';
import { translate } from '../i18n';
import { isHome, minutesLeft, tripProgress } from '../policy';
import { rpc } from '../supabase';
import type { Profile } from '../types';
import { Button, Field, Hero, ListItem, page, placeIcon, ButtonRow, AppText, time } from '../ui';
import type { Family } from '../useFamily';
import { Setup, useNeeds } from './Setup';

/** 95 → "1 h 35 min left" */
export function span(minutes: number): string {
  const hours = Math.floor(minutes / 60);
  const restMinutes = minutes % 60;
  return hours
    ? translate(
        `${hours} h ${restMinutes} min left`,
        `${hours} گھنٹے ${restMinutes} منٹ باقی`,
        `${hours} ghante ${restMinutes} minute baqi`,
      )
    : translate(`${restMinutes} minutes left`, `${restMinutes} منٹ باقی`, `${restMinutes} minute baqi`);
}

/** Shows one thing at a time: a question from home, or the trip, or "where are you going?". */
export function Child({
  me,
  data,
  now,
  reload,
  call,
  liveVideo,
}: {
  call: () => void;
  liveVideo: () => void; // start a live video that the parents can watch, with the camera shown openly
  me: Profile;
  data: Family;
  now: number;
  reload: () => Promise<void>;
}) {
  const [typedPlace, setTypedPlace] = useState<string | null>(null);
  const [chosenPlace, setChosenPlace] = useState<string | null>(null); // chosen place, waiting for "when will you be back?"
  const [askedAgain, setAgain2] = useState(false);
  const controls = data.controls.find((settings) => settings.child_id === me.id);
  const { needs, next, check, skip, again } = useNeeds((controls?.crash_level ?? 0) > 0);
  const trip = data.trips.find((trip) => trip.user_id === me.id);
  const question = data.messages.find((message) => message.kind === 'ask' && message.to_id === me.id);
  const isAnswered =
    !question ||
    data.messages.some(
      (message) =>
        message.from_id === me.id &&
        (message.to_id === question.from_id || !message.to_id) &&
        message.at > question.at,
    ) ||
    now - Date.parse(question.at) > 30 * 60_000;
  const refresh = async () => {
    await sync();
    await reload();
  };
  const reply = async (text: string, then?: () => Promise<unknown>) => {
    await rpc('send_message', { p_id: randomUUID(), p_to: question!.from_id, p_body: text });
    await then?.();
    await refresh();
  };
  const outing = data.outings.find((outing) => outing.user_id === me.id);
  // The way there starts with 30 minutes. "+10" is easier than choosing a time first.
  const finishTrip = async () => {
    setTypedPlace(null);
    setChosenPlace(null);
    setAgain2(false);
    await refresh();
    await applyPlan();
  };
  const startTripTo = async (to: string) => {
    await rpc('start_trip', { p_id: randomUUID(), p_destination: to, p_minutes: 30 });
    await finishTrip();
  };
  const startOutingTo = async (to: string, back: number) => {
    await rpc('go_out', {
      p_id: randomUUID(),
      p_destination: to,
      p_minutes: Math.min(30, back),
      p_back: back,
    });
    await finishTrip();
  };
  const hoursLabel = (hours: number) =>
    translate(
      hours === 1 ? '1 hour' : `${hours} hours`,
      hours === 1 ? '1 گھنٹہ' : `${hours} گھنٹے`,
      hours === 1 ? '1 ghanta' : `${hours} ghante`,
    );
  const RETURN_TIMES: [number, string][] = [
    [30, translate('30 minutes', '30 منٹ', '30 minute')],
    [60, hoursLabel(1)],
    [120, hoursLabel(2)],
    [180, hoursLabel(3)],
    [300, hoursLabel(5)],
    [480, hoursLabel(8)],
  ];
  const returnTimeButtons = (pick: (minutes: number, label: string) => Promise<unknown>) =>
    [0, 2, 4].map((index) => (
      <ButtonRow key={index}>
        {RETURN_TIMES.slice(index, index + 2).map(([minutes, label]) => (
          <Button key={minutes} flex kind="main" label={label} onPress={() => pick(minutes, label)} />
        ))}
      </ButtonRow>
    ));
  // Going home needs no return time.
  const choose = (to: string) => (isHome(to) ? startTripTo(to) : setChosenPlace(to));
  const arrivedLabel = translate('I have arrived', 'پہنچ گیا', 'Pohanch gaya');
  const laterLabel = translate('10 more minutes', '10 منٹ اور', '10 minute aur');

  const emergencyButtons = (
    <View style={{ paddingHorizontal: 22, paddingVertical: 12, gap: 10 }}>
      <Button icon="phone" label={translate('Call home', 'گھر کال کرو', 'Ghar call karo')} onPress={call} />
      <ButtonRow>
        <Button
          flex
          kind="danger"
          icon="help"
          label={translate('Help', 'مدد', 'Madad')}
          onPress={() => {
            startAlarm('manual', 5);
          }}
        />
        <Button
          flex
          kind="danger"
          icon="mic"
          label={translate('Send voice', 'آواز بھیجو', 'Awaz bhejo')}
          onPress={() => {
            startAlarm('manual', 10, undefined, true);
          }}
        />
      </ButtonRow>
      <Button
        kind="danger"
        icon="video"
        label={translate('Send a video', 'ویڈیو بھیجو', 'Video bhejo')}
        onPress={() => {
          startAlarm('manual', 10, undefined, false, true);
        }}
      />
      {/*
        LIVE VIDEO — kal ke liye rakha hai. Free mein video seedha phone-to-phone nahi jati (TURN server chahiye),
        is liye abhi band hai. Jab koi TURN mil jaye, yeh button wapas on kar dein:
        <Button
          kind="danger"
          icon="video"
          label={translate('Show live video', 'لائیو ویڈیو دکھاؤ', 'Live video dikhao')}
          onPress={liveVideo}
        />
      */}
    </View>
  );
  if (isAnswered && next)
    return (
      <View style={{ flex: 1 }}>
        <View style={{ flex: 1 }}>
          <Setup key={next} need={next} left={needs.length} check={check} skip={skip} />
        </View>
        {emergencyButtons}
      </View>
    );

  let body;
  if (!isAnswered && question!.body === 'back') {
    const place = outing?.place ?? trip?.destination ?? translate('Out', 'باہر', 'Bahar');
    body = (
      <>
        <Hero
          tone="look"
          top={translate(
            `${data.people.find((person) => person.id === question!.from_id)?.name ?? ''} is asking`,
            `${data.people.find((person) => person.id === question!.from_id)?.name ?? ''} کا سوال`,
            `${data.people.find((person) => person.id === question!.from_id)?.name ?? ''} ka sawal`,
          )}
          title={translate('When will you be back?', 'کب واپس آؤ گے؟', 'Kab wapas aaoge?')}
        />
        <View style={page}>
          {returnTimeButtons(async (minutes, label) => {
            await rpc('set_back', {
              p_id: randomUUID(),
              p_place: place,
              p_back: minutes,
              p_to: question!.from_id,
              p_text: label,
            });
            await finishTrip();
          })}
          <Button
            icon="home"
            label={translate('I am back home', 'گھر آ گیا', 'Ghar aa gaya')}
            onPress={() =>
              reply(translate('I am back home', 'گھر آ گیا', 'Ghar aa gaya'), () => rpc('outing_back'))
            }
          />
        </View>
      </>
    );
  } else if (!isAnswered) {
    body = (
      <>
        <Hero
          tone="look"
          top={translate(
            `${data.people.find((person) => person.id === question!.from_id)?.name ?? ''} is asking`,
            `${data.people.find((person) => person.id === question!.from_id)?.name ?? ''} کا سوال`,
            `${data.people.find((person) => person.id === question!.from_id)?.name ?? ''} ka sawal`,
          )}
          title={translate('Where are you?', 'بیٹا، کہاں ہو؟', 'Beta, kahan ho?')}
        />
        <View style={page}>
          <Button
            kind="main"
            icon="road"
            label={translate('On my way', 'راستے میں ہوں', 'Raste mein hoon')}
            onPress={() => reply(translate('On my way', 'راستے میں ہوں', 'Raste mein hoon'))}
          />
          <Button
            kind="main"
            icon="check"
            label={arrivedLabel}
            onPress={() => reply(arrivedLabel, () => rpc('end_trip'))}
          />
          <Button
            kind="main"
            icon="clock"
            label={laterLabel}
            onPress={() => reply(laterLabel, () => rpc('extend_trip', { p_minutes: 10 }))}
          />
        </View>
      </>
    );
  } else if (trip) {
    const left = minutesLeft(trip.eta, now);
    body = (
      <>
        <Hero
          tone={left > 0 ? 'way' : 'look'}
          top={trip.destination}
          title={
            left > 0
              ? translate(`${left} minutes left`, `${left} منٹ باقی`, `${left} minute baqi`)
              : translate('Have you arrived?', 'پہنچ گئے؟', 'Pohanch gaye?')
          }
          progress={tripProgress(trip.started_at, trip.eta, now)}
        />
        <View style={page}>
          <Button
            kind="main"
            icon="check"
            label={arrivedLabel}
            onPress={async () => {
              await rpc('end_trip');
              await refresh();
            }}
          />
          <Button
            icon="clock"
            label={laterLabel}
            onPress={async () => {
              await rpc('extend_trip', { p_minutes: 10 });
              await refresh();
            }}
          />
          {outing && (
            <AppText center mute>
              {translate(
                `Back home by ${time(outing.back_at)}`,
                `گھر واپسی ${time(outing.back_at)} تک`,
                `Ghar wapsi ${time(outing.back_at)} tak`,
              )}
            </AppText>
          )}
        </View>
      </>
    );
  } else if (chosenPlace !== null) {
    body = (
      <>
        <Hero
          tone="way"
          top={chosenPlace}
          title={translate('When will you be back?', 'کب واپس آؤ گے؟', 'Kab wapas aaoge?')}
          subtitle={translate(
            'Your parents will know when to expect you',
            'امی ابو کو پتا ہوگا کہ کب تک انتظار کرنا ہے',
            'Ammi Abbu ko pata hoga ke kab tak intezar karna hai',
          )}
        />
        <View style={page}>
          {returnTimeButtons((minutes) => startOutingTo(chosenPlace, minutes))}
          <Button
            label={translate('I am not sure', 'ابھی پتا نہیں', 'Abhi pata nahi')}
            onPress={() => startTripTo(chosenPlace)}
          />
          <Button
            kind="plain"
            label={translate('Back', 'واپس', 'Wapas')}
            onPress={() => setChosenPlace(null)}
          />
        </View>
      </>
    );
  } else if (outing && !askedAgain) {
    const left = minutesLeft(outing.back_at, now);
    body = (
      <>
        <Hero
          tone={left > 0 ? 'way' : 'look'}
          top={outing.place}
          title={
            left > 0
              ? translate(
                  `Home by ${time(outing.back_at)}`,
                  `${time(outing.back_at)} تک گھر`,
                  `${time(outing.back_at)} tak ghar`,
                )
              : translate('Time to go home', 'گھر جانے کا وقت', 'Ghar jane ka waqt')
          }
          subtitle={
            left > 0
              ? span(left)
              : translate(
                  'Need more time? Tell your parents.',
                  'زیادہ وقت چاہیے؟ امی ابو کو بتاؤ۔',
                  'Zyada waqt chahiye? Ammi Abbu ko batao.',
                )
          }
        />
        <View style={page}>
          <Button
            kind="main"
            icon="home"
            label={translate('I am going home', 'گھر جا رہا ہوں', 'Ghar ja raha hoon')}
            onPress={() =>
              startTripTo(
                data.places.find((place) => isHome(place.name))?.name ?? translate('Home', 'گھر', 'Ghar'),
              )
            }
          />
          <Button
            icon="check"
            label={translate('I am back home', 'گھر آ گیا', 'Ghar aa gaya')}
            onPress={async () => {
              await rpc('outing_back');
              await refresh();
            }}
          />
          <Button
            icon="clock"
            label={translate('30 more minutes', '30 منٹ اور', '30 minute aur')}
            onPress={async () => {
              await rpc('outing_more', { p_minutes: 30 });
              await refresh();
            }}
          />
          <Button
            kind="plain"
            label={translate('I am going somewhere else', 'کہیں اور جا رہا ہوں', 'Kahin aur ja raha hoon')}
            onPress={() => setAgain2(true)}
          />
        </View>
      </>
    );
  } else {
    const places = data.places.length
      ? data.places.map((place) => place.name)
      : [translate('Home', 'گھر', 'Ghar'), translate('School', 'اسکول', 'School')];
    body = (
      <>
        <Hero
          tone="safe"
          top={translate(`Hi ${me.name}`, `سلام ${me.name}`, `Salam ${me.name}`)}
          title={translate('Where are you going?', 'کہاں جا رہے ہو؟', 'Kahan ja rahe ho?')}
        />
        <View style={page}>
          {typedPlace === null ? (
            <>
              {places.map((destination) => (
                <Button
                  key={destination}
                  kind="main"
                  icon={placeIcon(destination)}
                  label={destination}
                  onPress={() => choose(destination)}
                />
              ))}
              <Button
                icon="pin"
                label={translate('Somewhere else', 'کہیں اور', 'Kahin aur')}
                onPress={() => setTypedPlace('')}
              />
            </>
          ) : (
            <>
              <Field
                label={translate('Name of the place', 'جگہ کا نام', 'Jagah ka naam')}
                value={typedPlace}
                onChangeText={setTypedPlace}
                maxLength={40}
                autoFocus
              />
              <ButtonRow>
                <Button flex label={translate('Back', 'واپس', 'Wapas')} onPress={() => setTypedPlace(null)} />
                <Button
                  flex
                  kind="main"
                  label={translate('Go', 'چلیں', 'Chalein')}
                  disabled={!typedPlace.trim()}
                  onPress={() => choose(typedPlace.trim())}
                />
              </ButtonRow>
            </>
          )}
        </View>
        {needs.length > 0 && (
          <ListItem
            title={translate(
              'Some permissions are missing',
              'کچھ اجازتیں باقی ہیں',
              'Kuch ijazatein baqi hain',
            )}
            subtitle={translate(
              'Some alerts will not work without them',
              'ان کے بغیر کچھ الرٹس کام نہیں کریں گے',
              'In ke baghair kuch alerts kaam nahi karenge',
            )}
            onPress={again}
          />
        )}
      </>
    );
  }
  return (
    <View style={{ flex: 1 }}>
      <ScrollView keyboardShouldPersistTaps="handled">{body}</ScrollView>
      {emergencyButtons}
    </View>
  );
}
