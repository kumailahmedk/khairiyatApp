import { useEffect, useState } from 'react';
import { useAddress } from '../address';
import { Alert, AppState, BackHandler, Pressable, ScrollView, View } from 'react-native';
import { translate, useUrdu } from '../i18n';
import { minutesLeft, outdated, tripProgress, waitingFor } from '../policy';
import { rpc } from '../supabase';
import { Timeline } from '../Timeline';
import type { Message, Profile } from '../types';
import { Button, colors, PageHeader, Hero, Icon, page, AppText } from '../ui';
import { type Family, childrenOf } from '../useFamily';
import { span } from './Child';
import { type SettingsPage } from './Settings';
import { InviteCode } from './settings/InviteCode';
import { timeAgo, openInMaps, backBy, whereText } from './parent/locationText';
import { NewMessageCard } from './parent/NewMessageCard';
import { KidCard } from './parent/KidCard';
import { childStatus } from './parent/childStatus';
import { VideoHistory } from './parent/VideoHistory';

/** For parents, and for a sibling or helper a parent has chosen (they get no settings here). */
export function Parent({
  me,
  data,
  now,
  reload,
  childId,
  setChildId,
  open,
  news,
  read: markAsRead,
  onReply: openChat,
  call,
}: {
  call: (person: Profile) => void;
  news: Message[];
  read: (message: Message) => void;
  onReply: (id: string) => void;
  me: Profile;
  open: (page: SettingsPage) => void;
  data: Family;
  now: number;
  reload: () => Promise<void>;
  childId?: string;
  setChildId: (id: string) => void;
}) {
  const isUrdu = useUrdu();
  const [found, setFound] = useState<Record<string, number>>({});
  const [videosFor, setVideosFor] = useState<{ id: string; name: string } | null>(null);
  const [isAddingChild, setAddingChild] = useState(false);
  const kids = childrenOf(me, data);
  const isParent = me.role === 'parent';
  const [isChildOpen, setChildOpen] = useState(false);
  const hasManyChildren = kids.length > 1;
  const isListOpen = hasManyChildren && !isChildOpen;
  useEffect(() => {
    if (!hasManyChildren || !isChildOpen) return;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      setChildOpen(false);
      return true;
    });
    return () => subscription.remove();
  }, [hasManyChildren, isChildOpen]);
  const kid = kids.find((child) => child.id === childId) ?? kids[0];
  // While a question is open, look for the answer often, in case the live connection dropped.
  const isWaitingForAnswer = kids.some(
    (child) =>
      waitingFor(data.messages, me.id, child.id, false, now) ||
      waitingFor(data.messages, me.id, child.id, true, now),
  );
  useEffect(() => {
    if (!isWaitingForAnswer) return;
    const timer = setInterval(reload, 8_000);
    return () => clearInterval(timer);
  }, [isWaitingForAnswer, reload]);
  // While a parent is looking, ask the phones for a new place every 2 minutes. With nobody looking, the phones rest.
  const outdatedChildIds = outdated(
    kids.map((child) => child.id),
    data.controls,
    data.locations,
    now,
  ).join();
  const twoMinuteSlot = Math.floor(now / 120_000);
  useEffect(() => {
    if (!outdatedChildIds || AppState.currentState !== 'active') return;
    for (const id of outdatedChildIds.split(','))
      rpc('locate', { p_child: id }).catch((error) => console.warn('locate', error));
    const timer = setTimeout(reload, 20_000); // in case the live connection dropped
    return () => clearTimeout(timer);
  }, [outdatedChildIds, twoMinuteSlot, reload]);
  // The newest unread message of each child.
  const newMessageCards = kids
    .flatMap((child) => news.find((message) => message.from_id === child.id) ?? [])
    .map((message) => (
      <NewMessageCard
        key={message.id}
        message={message}
        name={kids.find((child) => child.id === message.from_id)!.name}
        onRead={() => markAsRead(message)}
        onReply={() => openChat(message.from_id)}
      />
    ));
  useEffect(() => setAddingChild(false), [kids.length]); // the new child is here
  const addChildSection =
    isParent &&
    (isAddingChild ? (
      <View style={{ gap: 10 }}>
        <AppText>
          {translate(
            'On the new phone, choose “Son or daughter” and enter this code.',
            'نئے فون پر “بیٹا یا بیٹی” چنیں اور یہ کوڈ لکھیں۔',
            'Naye phone par “Beta ya beti” chunein aur yeh code likhein.',
          )}
        </AppText>
        <InviteCode
          now
          role="child"
          label={translate('Code for another child', 'دوسرے بچے کا کوڈ', 'Doosray bachay ka code')}
        />
      </View>
    ) : (
      <Button
        label={translate('Add another child', 'ایک اور بچہ شامل کریں', 'Aik aur bacha shamil karein')}
        onPress={() => setAddingChild(true)}
      />
    ));
  const locationOf = (id?: string) => data.locations.find((location) => location.user_id === id);
  const outingOf = (id: string) => data.outings.find((outing) => outing.user_id === id);
  const address = useAddress(isListOpen ? undefined : locationOf(kid?.id));
  const summaryOf = (child: Profile) =>
    childStatus(
      child,
      data.trips.find((trip) => trip.user_id === child.id),
      data.events.find(
        (event) => event.user_id === child.id && ['arrived', 'place_in', 'place_out'].includes(event.kind),
      ),
      now,
      locationOf(child.id),
      data.places,
      outingOf(child.id),
    );
  // Whoever needs a look comes first.
  const childrenByUrgency = kids
    .map((child) => ({ k: child, status: summaryOf(child) }))
    .sort((first, second) => Number(second.status.tone === 'look') - Number(first.status.tone === 'look'));
  const childrenNeedingAttention = childrenByUrgency.filter((entry) => entry.status.tone === 'look').length;
  if (isListOpen)
    return (
      <ScrollView>
        <PageHeader
          title={
            isParent
              ? translate('My children', 'میرے بچے', 'Mere bachay')
              : translate('Looking out for', 'جن کا خیال رکھنا ہے', 'Jin ka khayal rakhna hai')
          }
        />
        <View style={{ paddingHorizontal: 16, paddingBottom: 24, gap: 12 }}>
          <AppText mute>
            {childrenNeedingAttention
              ? translate(
                  `${kids.length - childrenNeedingAttention} fine, ${childrenNeedingAttention} to look at`,
                  `${kids.length - childrenNeedingAttention} ٹھیک ہیں، ${childrenNeedingAttention} پر دھیان دیں`,
                  `${kids.length - childrenNeedingAttention} theek hain, ${childrenNeedingAttention} par dhyan dein`,
                )
              : translate('All is well', 'سب ٹھیک ہیں', 'Sab theek hain')}
          </AppText>
          {newMessageCards}
          {childrenByUrgency.map(({ k: child, status: summary }) => (
            <KidCard
              key={child.id}
              places={data.places}
              kid={child}
              status={summary}
              outing={outingOf(child.id)}
              location={locationOf(child.id)}
              now={now}
              onPress={() => {
                setChildId(child.id);
                setChildOpen(true);
              }}
            />
          ))}
          {addChildSection}
        </View>
      </ScrollView>
    );
  if (!kid && !isParent)
    return (
      <ScrollView>
        <Hero
          tone="safe"
          title={translate('Ask a parent', 'امی ابو سے کہیں', 'Ammi Abbu se kahein')}
          subtitle={translate(
            'They choose who you can look out for. It is in their Settings.',
            'وہ چنتے ہیں کہ آپ کس کا خیال رکھیں۔ یہ ان کی سیٹنگز میں ہے۔',
            'Woh chunte hain ke aap kis ka khayal rakhein. Yeh un ki Settings mein hai.',
          )}
        />
      </ScrollView>
    );
  if (!kid)
    return (
      <ScrollView>
        <Hero
          tone="safe"
          title={translate("Connect your child's phone", 'بچے کا فون جوڑیں', 'Bachay ka phone jorein')}
        />
        <View style={page}>
          <AppText>
            {translate(
              "Install this app on your child's phone, choose “Son or daughter”, and enter this code.",
              'بچے کے فون پر یہ ایپ کھولیں، “بیٹا یا بیٹی” چنیں، اور یہ کوڈ لکھیں۔',
              'Bachay ke phone par yeh app kholein, “Beta ya beti” chunein, aur yeh code likhein.',
            )}
          </AppText>
          <InviteCode role="child" label={translate('Get the code', 'کوڈ دکھائیں', 'Code dikhayein')} />
        </View>
      </ScrollView>
    );
  const trip = data.trips.find((trip) => trip.user_id === kid.id);
  const location = locationOf(kid.id);
  const events = data.events.filter((event) => event.user_id === kid.id);
  const summary = summaryOf(kid);
  const outing = outingOf(kid.id);
  const on = data.controls.find((settings) => settings.child_id === kid.id)?.location_on;
  const looking =
    now - (found[kid.id] ?? 0) < 60_000 && !(location && Date.parse(location.at) > (found[kid.id] ?? 0));
  // The one thing still worth setting up, if any.
  const todo: { page: SettingsPage; title: string; why: string } | null = !isParent
    ? null
    : !data.contacts.some((contact) => contact.child_id === kid.id)
      ? {
          page: 'contacts',
          title: translate(
            'Add an emergency contact',
            'ایمرجنسی رابطہ شامل کریں',
            'Emergency contact shamil karein',
          ),
          why: translate(
            'Who should get an SMS if you do not answer?',
            'آپ جواب نہ دیں تو SMS کس کو جائے؟',
            'Aap jawab na dein to SMS kis ko jaye?',
          ),
        }
      : !data.places.length
        ? {
            page: 'places',
            title: translate('Add your home', 'اپنا گھر شامل کریں', 'Apna ghar shamil karein'),
            why: translate(
              `Know when ${kid.name} gets home`,
              `${kid.name} کے گھر پہنچنے کی خبر ملے گی`,
              `${kid.name} ke ghar pohanchne ki khabar milegi`,
            ),
          }
        : null;
  const silentAlert = data.sos.find((alert) => alert.user_id === kid.id && alert.silent);
  const isMinor = me.role === 'child' && new Date().getFullYear() - (me.birth_year ?? 0) < 18;
  const waitingForPlace = waitingFor(data.messages, me.id, kid.id, false, now);
  const waitingForReturnTime = waitingFor(data.messages, me.id, kid.id, true, now);
  return (
    <ScrollView>
      <Hero
        tone={summary.tone}
        back={hasManyChildren ? () => setChildOpen(false) : undefined}
        top={kid.name}
        title={summary.title}
        subtitle={summary.subtitle}
        progress={trip ? tripProgress(trip.started_at, trip.eta, now) : undefined}
      />
      {videosFor && (
        <VideoHistory childId={videosFor.id} childName={videosFor.name} onClose={() => setVideosFor(null)} />
      )}
      <View style={page}>
        {newMessageCards}
        {silentAlert && (
          <View style={{ backgroundColor: colors.red, borderRadius: 22, padding: 18, gap: 12 }}>
            <AppText bold color={colors.white}>
              {translate(
                `Secret word. Do not call ${kid.name}.`,
                `خفیہ لفظ۔ ${kid.name} کو کال نہ کریں۔`,
                `Khufia lafz. ${kid.name} ko call na karein.`,
              )}
            </AppText>
            {!isMinor && (
              <Button
                kind="white"
                label={translate(
                  `${kid.name} is safe now`,
                  `${kid.name} اب محفوظ ہے`,
                  `${kid.name} ab mehfooz hai`,
                )}
                onPress={async () => {
                  await rpc('sos_close', { p_id: silentAlert.id });
                  await reload();
                }}
              />
            )}
          </View>
        )}
        {outing && Date.parse(outing.back_at) > now && (
          <View
            style={{
              flexDirection: isUrdu ? 'row-reverse' : 'row',
              alignItems: 'center',
              gap: 12,
              backgroundColor: colors.soft,
              borderRadius: 18,
              padding: 16,
            }}
          >
            <Icon name="clock" color={colors.brand} />
            <View style={{ flex: 1 }}>
              <AppText bold>{backBy(outing)}</AppText>
              <AppText size="small" mute>
                {outing.place}, {span(minutesLeft(outing.back_at, now))}
              </AppText>
            </View>
          </View>
        )}
        <Button
          kind="main"
          icon="ask"
          label={
            waitingForPlace
              ? translate(
                  'Asked. Waiting for a reply.',
                  'پوچھ لیا، جواب کا انتظار',
                  'Pooch liya, jawab ka intezar',
                )
              : translate('Where are you?', 'بیٹا، کہاں ہو؟', 'Beta, kahan ho?')
          }
          disabled={waitingForPlace}
          onPress={async () => {
            const sent = await rpc<boolean>('ask', { p_child: kid.id });
            if (!sent)
              Alert.alert(
                translate('You asked a moment ago', 'ابھی ابھی پوچھا گیا ہے', 'Abhi abhi poocha gaya hai'),
              );
            await reload();
          }}
        />
        <Button
          icon="phone"
          label={translate(`Call ${kid.name}`, `${kid.name} کو کال کریں`, `${kid.name} ko call karein`)}
          onPress={() => call(kid)}
        />
        <Button
          kind="plain"
          icon="video"
          label={translate(
            `${kid.name}'s past videos`,
            `${kid.name} کی پرانی ویڈیوز`,
            `${kid.name} ki purani videos`,
          )}
          onPress={() => setVideosFor({ id: kid.id, name: kid.name })}
        />
        {!outing && (
          <Button
            icon="clock"
            label={
              waitingForReturnTime
                ? translate(
                    'Asked. Waiting for a reply.',
                    'پوچھ لیا، جواب کا انتظار',
                    'Pooch liya, jawab ka intezar',
                  )
                : translate('When will you be back?', 'کب واپس آؤ گے؟', 'Kab wapas aaoge?')
            }
            disabled={waitingForReturnTime}
            onPress={async () => {
              await rpc('ask_back', { p_child: kid.id });
              await reload();
            }}
          />
        )}
        {location && (
          <View style={{ backgroundColor: colors.soft, borderRadius: 18, padding: 16, gap: 10 }}>
            <View style={{ flexDirection: isUrdu ? 'row-reverse' : 'row', gap: 12 }}>
              <Icon name="pin" color={colors.brand} />
              <View style={{ flex: 1, gap: 2 }}>
                <AppText bold selectable>
                  {whereText(address, location, data.places)}
                </AppText>
                <AppText size="small" mute>
                  {timeAgo(location.at, now)}
                </AppText>
              </View>
            </View>
            <Button
              kind="white"
              icon="pin"
              label={translate('Open Google Maps', 'گوگل میپ کھولیں', 'Google Maps kholein')}
              onPress={() => openInMaps(location)}
            />
          </View>
        )}
        {on && (
          <Button
            kind="plain"
            label={
              looking
                ? translate('Getting location', 'لوکیشن آ رہی ہے', 'Location aa rahi hai')
                : translate('Get location now', 'ابھی کی لوکیشن لیں', 'Abhi ki location lein')
            }
            disabled={looking}
            onPress={async () => {
              const at = Date.now();
              const sent = await rpc<boolean>('locate', { p_child: kid.id });
              if (sent) setFound({ ...found, [kid.id]: at });
              else Alert.alert(translate('Please wait a minute', 'ایک منٹ رکیں', 'Aik minute rukein'));
            }}
          />
        )}
        {!location && (
          <AppText mute>
            {on
              ? translate('No location yet', 'ابھی کوئی لوکیشن نہیں آئی', 'Abhi koi location nahi aayi')
              : translate(
                  'Location is off in Settings',
                  'لوکیشن سیٹنگز میں بند ہے',
                  'Location Settings mein band hai',
                )}
          </AppText>
        )}
        {todo && (
          <Pressable
            accessibilityRole="button"
            onPress={() => open(todo.page)}
            style={{
              flexDirection: isUrdu ? 'row-reverse' : 'row',
              alignItems: 'center',
              gap: 14,
              backgroundColor: colors.note,
              borderRadius: 18,
              padding: 16,
            }}
          >
            <Icon name={todo.page === 'contacts' ? 'phone' : 'home'} color={colors.ink} />
            <View style={{ flex: 1 }}>
              <AppText bold>{todo.title}</AppText>
              <AppText size="small">{todo.why}</AppText>
            </View>
          </Pressable>
        )}
        <Timeline
          key={kid.id}
          name={kid.name}
          now={now}
          events={events}
          messages={data.messages.filter((message) => message.kind === 'text' && message.from_id === kid.id)}
        />
        {isParent && (
          <Button
            icon="phone"
            label={translate(
              `${kid.name}'s code, to log in again`,
              `${kid.name} کا کوڈ، دوبارہ لاگ اِن کے لیے`,
              `${kid.name} ka code, dobara login ke liye`,
            )}
            onPress={() => open('reconnect')}
          />
        )}
        {!hasManyChildren && addChildSection}
      </View>
    </ScrollView>
  );
}
