import { useEffect, useState } from 'react';
import { Alert, BackHandler, ScrollView, View } from 'react-native';
import { crashStatus } from '../background';
import { translate, useLang } from '../i18n';
import { rpc, supabase } from '../supabase';
import { PhoneField } from './Call';
import { Permissions } from './Setup';
import type { Profile } from '../types';
import { ChoiceChips, PageHeader, ListItem, LanguagePicker, leftToRight, page, AppText } from '../ui';
import { type Family, childrenOf } from '../useFamily';
import { ChildSafety } from './settings/ChildSafety';
import { EmergencyContacts } from './settings/EmergencyContacts';
import { Watchers } from './settings/Watchers';
import { Places } from './settings/Places';
import { InviteCode } from './settings/InviteCode';
import { SecretWord } from './settings/SecretWord';

export type SettingsPage =
  | 'menu'
  | 'safety'
  | 'contacts'
  | 'places'
  | 'invite'
  | 'watchers'
  | 'reconnect'
  | 'phone'
  | 'permissions'
  | 'word';
type SettingsProps = {
  start: SettingsPage;
  me: Profile;
  data: Family;
  reload: () => Promise<void>;
  childId?: string;
  setChildId: (id: string) => void;
};
export function Settings({ start, me, data, reload, childId, setChildId }: SettingsProps) {
  useLang();
  const [at, setAt] = useState<SettingsPage>(start);
  useEffect(() => {
    if (at === 'menu') return;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      setAt('menu');
      return true;
    });
    return () => subscription.remove();
  }, [at]);
  const kids = data.people.filter((person) => person.role === 'child');
  const name = (id: string) => data.people.find((person) => person.id === id)?.name ?? '';
  const kid = kids.find((child) => child.id === childId) ?? kids[0];
  const lang = (
    <View style={{ padding: 22 }}>
      <LanguagePicker />
    </View>
  );
  const controls = data.controls.find((entry) => entry.child_id === (me.role === 'child' ? me.id : kid?.id));
  const contacts = data.contacts.filter(
    (contact) => contact.child_id === (me.role === 'child' ? me.id : kid?.id),
  );
  const onOff = (enabled?: boolean) =>
    enabled ? translate('On', 'آن', 'On') : translate('Off', 'بند', 'Band');

  const crashOn = me.role === 'child' && (controls?.crash_level ?? 0) > 0;
  if (at === 'permissions')
    return <Permissions child={me.role === 'child'} crashOn={crashOn} back={() => setAt('menu')} />;
  const permissions = (
    <ListItem
      title={translate('Permissions', 'اجازتیں', 'Ijazatein')}
      subtitle={translate(
        'Notifications, microphone and more',
        'اطلاعات، مائیک وغیرہ',
        'Notifications, mic waghera',
      )}
      onPress={() => setAt('permissions')}
    />
  );

  if (me.role === 'helper')
    return (
      <ScrollView>
        <PageHeader title={translate('Settings', 'سیٹنگز', 'Settings')} />
        {lang}
        {permissions}
        <ListItem
          title={translate('Looking out for', 'جن کا خیال رکھنا ہے', 'Jin ka khayal rakhna hai')}
          subtitle={
            childrenOf(me, data)
              .map((child) => child.name)
              .join(', ') ||
            translate('Ask a parent to choose', 'امی ابو سے چننے کو کہیں', 'Ammi Abbu se chunne ko kahein')
          }
        />
        <ListItem
          title={translate('Log out', 'لاگ آؤٹ', 'Logout')}
          onPress={() => {
            supabase.auth.signOut();
          }}
        />
      </ScrollView>
    );
  if (me.role === 'child')
    return (
      <ScrollView>
        <PageHeader title={translate('Settings', 'سیٹنگز', 'Settings')} />
        {lang}
        {permissions}
        {controls && (
          <>
            <ListItem
              title={translate('Location', 'لوکیشن', 'Location')}
              subtitle={
                controls.location_always !== false
                  ? translate(
                      'Your parents can see it at any time',
                      'امی ابو کسی بھی وقت دیکھ سکتے ہیں',
                      'Ammi Abbu kisi bhi waqt dekh sakte hain',
                    )
                  : translate(
                      'On trips and when your parents ask',
                      'سفر میں اور پوچھنے پر',
                      'Safar mein aur poochne par',
                    )
              }
              right={<AppText bold>{onOff(controls.location_on)}</AppText>}
            />
            <ListItem
              title={translate('Accident detection', 'حادثے کی پہچان', 'Accident detection')}
              subtitle={
                !crashStatus()
                  ? translate(
                      'Not available on this phone',
                      'اس فون پر یہ سہولت نہیں',
                      'Is phone par yeh sahulat nahi',
                    )
                  : controls.crash_always
                    ? translate('All the time', 'ہر وقت', 'Har waqt')
                    : translate('While riding', 'سواری میں', 'Sawari mein')
              }
              right={<AppText bold>{onOff(controls.crash_level > 0 && !!crashStatus())}</AppText>}
            />
            <ListItem
              title={translate('Emergency contacts', 'ایمرجنسی رابطے', 'Emergency contacts')}
              subtitle={
                contacts.map((contact) => contact.name).join(', ') ||
                translate('None yet', 'ابھی کوئی نہیں', 'Abhi koi nahi')
              }
            />
          </>
        )}
        <ListItem
          title={translate(
            'Who can see where you are',
            'کون دیکھ سکتا ہے کہ آپ کہاں ہیں',
            'Kaun dekh sakta hai ke aap kahan hain',
          )}
          subtitle={[
            ...data.people.filter((person) => person.role === 'parent').map((person) => person.name),
            ...data.watchers
              .filter((watcher) => watcher.child_id === me.id)
              .map((watcher) => name(watcher.watcher_id)),
          ].join(', ')}
        />
        <View style={page}>
          <AppText mute>
            {translate(
              'Only your parents can change these.',
              'یہ صرف امی ابو بدل سکتے ہیں۔',
              'Yeh sirf Ammi Abbu badal sakte hain.',
            )}
          </AppText>
        </View>
      </ScrollView>
    );

  const back = () => setAt('menu');
  if (at === 'invite')
    return (
      <SubPage title={translate('Connect a phone', 'فون جوڑیں', 'Phone jorein')} back={back}>
        <View style={page}>
          <AppText>
            {translate(
              'Open the app on the other phone and enter this code.',
              'دوسرے فون پر ایپ کھولیں اور یہ کوڈ لکھیں۔',
              'Doosre phone par app kholein aur yeh code likhein.',
            )}
          </AppText>
          <InviteCode
            role="child"
            label={translate('Code for a child', 'بچے کے لیے کوڈ', 'Bachay ke liye code')}
          />
          <InviteCode
            role="parent"
            label={translate('Code for a parent', 'امی یا ابو کے لیے کوڈ', 'Ammi ya Abbu ke liye code')}
          />
          <InviteCode
            role="helper"
            label={translate(
              'Code for a grown-up sibling or relative',
              'بڑے بھائی بہن یا رشتہ دار کے لیے کوڈ',
              'Baray bhai behan ya rishtedar ke liye code',
            )}
          />
        </View>
      </SubPage>
    );
  if (at === 'phone')
    return (
      <SubPage title={translate('My number', 'میرا نمبر', 'Mera number')} back={back}>
        <View style={page}>
          <AppText>
            {translate(
              'Your children call you on this number, by SIM or WhatsApp.',
              'بچے سم یا WhatsApp سے اسی نمبر پر کال کریں گے۔',
              'Bachay SIM ya WhatsApp se isi number par call karenge.',
            )}
          </AppText>
          <PhoneField
            user={data.people.find((person) => person.id === me.id) ?? me}
            reload={async () => {
              await reload();
              back();
            }}
          />
        </View>
      </SubPage>
    );
  if (kid && at === 'word')
    return (
      <SubPage title={translate('Secret word', 'خفیہ لفظ', 'Khufia lafz')} back={back}>
        <SecretWord key={kid.id} kid={kid} />
      </SubPage>
    );
  if (kid && at === 'reconnect')
    return (
      <SubPage
        title={translate(
          `Connect ${kid.name} again`,
          `${kid.name} کو دوبارہ جوڑیں`,
          `${kid.name} ko dobara jorein`,
        )}
        back={back}
      >
        <View style={page}>
          <AppText>
            {translate(
              `Use this if the app was removed from ${kid.name}'s phone, or the phone is new. Settings, contacts and history stay.`,
              `${kid.name} کے فون سے ایپ ہٹ گئی ہو یا فون نیا ہو تو یہ کریں۔ سیٹنگز، رابطے اور پرانی باتیں رہیں گی۔`,
              `${kid.name} ke phone se app hat gayi ho ya phone naya ho to yeh karein. Settings, contacts aur purani batein rahengi.`,
            )}
          </AppText>
          <AppText>
            {translate(
              'On that phone, open the app, choose “Son or daughter” and enter this code.',
              'اس فون پر ایپ کھولیں، “بیٹا یا بیٹی” چنیں اور یہ کوڈ لکھیں۔',
              'Us phone par app kholein, “Beta ya beti” chunein aur yeh code likhein.',
            )}
          </AppText>
          <InviteCode
            now
            key={kid.id}
            role="child"
            child={kid.id}
            label={translate(`Code for ${kid.name}`, `${kid.name} کا کوڈ`, `${kid.name} ka code`)}
          />
        </View>
      </SubPage>
    );
  if (kid && at === 'watchers')
    return (
      <SubPage
        title={translate(
          `Who looks out for ${kid.name}`,
          `${kid.name} کا خیال کون رکھے`,
          `${kid.name} ka khayal kaun rakhe`,
        )}
        back={back}
      >
        <Watchers key={kid.id} kid={kid} data={data} reload={reload} toInvite={() => setAt('invite')} />
      </SubPage>
    );
  if (at === 'places')
    return (
      <SubPage title={translate('Home and school', 'گھر اور اسکول', 'Ghar aur school')} back={back}>
        <Places data={data} reload={reload} />
      </SubPage>
    );
  if (kid && at === 'safety')
    return (
      <SubPage
        title={translate(`Keep ${kid.name} safe`, `${kid.name} کی حفاظت`, `${kid.name} ki hifazat`)}
        back={back}
      >
        <ChildSafety key={kid.id} kid={kid} controls={controls} reload={reload} />
      </SubPage>
    );
  if (kid && at === 'contacts')
    return (
      <SubPage title={translate('Emergency contacts', 'ایمرجنسی رابطے', 'Emergency contacts')} back={back}>
        <EmergencyContacts
          toInvite={() => setAt('invite')}
          key={kid.id}
          kid={kid}
          list={contacts}
          others={kids
            .filter((child) => child.id !== kid.id)
            .map((child) => ({
              name: child.name,
              list: data.contacts.filter((contact) => contact.child_id === child.id),
            }))
            .filter((sibling) => sibling.list.length)}
          reload={reload}
        />
      </SubPage>
    );

  const remove = () =>
    Alert.alert(
      translate(`Remove ${kid.name}?`, `${kid.name} کو ہٹائیں؟`, `${kid.name} ko hatayein?`),
      translate(
        'Tracking will stop and saved locations will be deleted.',
        'ٹریکنگ رک جائے گی اور پرانی لوکیشنز مٹ جائیں گی۔',
        'Tracking ruk jayegi aur purani locations mit jayengi.',
      ),
      [
        { text: translate('No', 'نہیں', 'Nahi'), style: 'cancel' },
        {
          text: translate('Remove', 'ہٹائیں', 'Hatayein'),
          style: 'destructive',
          onPress: () => {
            rpc('remove_child', { p_child: kid.id })
              .then(reload)
              .catch((error) => Alert.alert(String(error.message ?? error)));
          },
        },
      ],
    );
  return (
    <ScrollView>
      <PageHeader title={translate('Settings', 'سیٹنگز', 'Settings')} />
      {kids.length > 1 && (
        <View style={{ paddingHorizontal: 22, paddingBottom: 12 }}>
          <ChoiceChips
            value={kid.id}
            onChange={setChildId}
            options={kids.map((child) => [child.id, child.name])}
          />
        </View>
      )}
      {kid && (
        <ListItem
          title={translate(`Keep ${kid.name} safe`, `${kid.name} کی حفاظت`, `${kid.name} ki hifazat`)}
          subtitle={translate(
            `Location ${onOff(controls?.location_on)}, accident detection ${onOff((controls?.crash_level ?? 0) > 0)}`,
            `لوکیشن ${onOff(controls?.location_on)}، حادثے کی پہچان ${onOff((controls?.crash_level ?? 0) > 0)}`,
            `Location ${onOff(controls?.location_on)}, accident detection ${onOff((controls?.crash_level ?? 0) > 0)}`,
          )}
          onPress={() => setAt('safety')}
        />
      )}
      {kid && (
        <ListItem
          title={translate('Emergency contacts', 'ایمرجنسی رابطے', 'Emergency contacts')}
          subtitle={
            contacts.map((contact) => contact.name).join(', ') ||
            translate(
              'None yet. Please add one.',
              'ابھی کوئی نہیں، ضرور ڈالیں',
              'Abhi koi nahi, zaroor daalein',
            )
          }
          onPress={() => setAt('contacts')}
        />
      )}
      {kid && (
        <ListItem
          title={translate(
            `Who looks out for ${kid.name}`,
            `${kid.name} کا خیال کون رکھے`,
            `${kid.name} ka khayal kaun rakhe`,
          )}
          subtitle={
            data.watchers
              .filter((watcher) => watcher.child_id === kid.id)
              .map((watcher) => name(watcher.watcher_id))
              .join(', ') ||
            translate(
              'A brother or sister can help you',
              'بڑا بھائی یا بہن مدد کر سکتا ہے',
              'Bara bhai ya behan madad kar sakta hai',
            )
          }
          onPress={() => setAt('watchers')}
        />
      )}
      <ListItem
        title={translate('Home and school', 'گھر اور اسکول', 'Ghar aur school')}
        subtitle={
          data.places.map((place) => place.name).join(', ') ||
          translate(
            'Know when they arrive and leave',
            'پہنچنے اور نکلنے کی خبر',
            'Pohanchne aur nikalne ki khabar',
          )
        }
        onPress={() => setAt('places')}
      />
      <ListItem
        title={translate('Connect a phone', 'فون جوڑیں', 'Phone jorein')}
        subtitle={translate(
          'Another child or parent',
          'ایک اور بچہ، یا امی ابو',
          'Aik aur bacha, ya Ammi Abbu',
        )}
        onPress={() => setAt('invite')}
      />
      {kid && (
        <ListItem
          title={translate(
            `Connect ${kid.name} again`,
            `${kid.name} کو دوبارہ جوڑیں`,
            `${kid.name} ko dobara jorein`,
          )}
          subtitle={translate(
            'App removed or new phone',
            'ایپ ہٹ گئی یا فون نیا ہے',
            'App hat gayi ya phone naya hai',
          )}
          onPress={() => setAt('reconnect')}
        />
      )}
      <ListItem
        title={translate('My number', 'میرا نمبر', 'Mera number')}
        subtitle={(() => {
          const phoneNumber = data.people.find((person) => person.id === me.id)?.phone;
          return phoneNumber
            ? leftToRight(phoneNumber)
            : translate(
                'So your children can call you',
                'تاکہ بچے آپ کو کال کر سکیں',
                'Taake bachay aap ko call kar sakein',
              );
        })()}
        onPress={() => setAt('phone')}
      />
      {kid && (
        <ListItem
          title={translate('Secret word', 'خفیہ لفظ', 'Khufia lafz')}
          subtitle={translate(
            `${kid.name} writes it in the chat, you get a silent alert`,
            `${kid.name} چیٹ میں لکھے تو آپ کو خاموش الرٹ`,
            `${kid.name} chat mein likhe to aap ko khamosh alert`,
          )}
          onPress={() => setAt('word')}
        />
      )}
      {permissions}
      {lang}
      {kid && (
        <ListItem
          title={translate(`Remove ${kid.name}`, `${kid.name} کو ہٹائیں`, `${kid.name} ko hatayein`)}
          onPress={remove}
        />
      )}
      <ListItem
        title={translate('Log out', 'لاگ آؤٹ', 'Logout')}
        onPress={() => {
          supabase.auth.signOut();
        }}
      />
    </ScrollView>
  );
}
const SubPage = ({
  title,
  back,
  children,
}: {
  title: string;
  back: () => void;
  children: React.ReactNode;
}) => (
  <ScrollView keyboardShouldPersistTaps="handled">
    <PageHeader title={title} back={back} />
    {children}
  </ScrollView>
);
