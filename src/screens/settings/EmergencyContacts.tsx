import { type Contact, type Profile } from '../../types';
import { useState } from 'react';
import { rpc } from '../../supabase';
import { normalizePhone } from '../../policy';
import { simSms } from '../../../modules/crash-detector';
import { Alert, View } from 'react-native';
import { translate } from '../../i18n';
import { ListItem, leftToRight, page, AppText, colors, Button, Field } from '../../ui';

export function EmergencyContacts({
  kid,
  list,
  others,
  reload,
  toInvite,
}: {
  toInvite: () => void;
  others: { name: string; list: Contact[] }[];
  kid: Profile;
  list: Contact[];
  reload: () => Promise<void>;
}) {
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const save = async (contact: { name: string; phone: string }[]) => {
    await rpc('set_contacts', {
      p_child: kid.id,
      p_list: contact.map((contact) => ({ name: contact.name, phone: contact.phone })),
    });
    await reload();
  };
  const fullNumber = normalizePhone(phone);
  const fromPhonebook = async () => {
    const contact = await simSms?.pickContact();
    if (contact) {
      setName(contact.name.slice(0, 40));
      setPhone(contact.phone);
    }
  };
  const options = (contact: Contact, index: number) =>
    Alert.alert(contact.name, contact.phone, [
      ...(index > 0
        ? [
            {
              text: translate('Move to top', 'سب سے پہلے رکھیں', 'Sab se pehle rakhein'),
              onPress: () => {
                save([contact, ...list.filter((other) => other.id !== contact.id)]).catch((error) =>
                  Alert.alert(String(error.message ?? error)),
                );
              },
            },
          ]
        : []),
      {
        text: translate('Remove', 'ہٹائیں', 'Hatayein'),
        style: 'destructive' as const,
        onPress: () => {
          save(list.filter((other) => other.id !== contact.id)).catch((error) =>
            Alert.alert(String(error.message ?? error)),
          );
        },
      },
      { text: translate('Back', 'واپس', 'Wapas'), style: 'cancel' as const },
    ]);
  return (
    <View>
      {list.map((contact, index) => (
        <ListItem
          key={contact.id}
          title={`${index + 1}. ${contact.name}`}
          subtitle={leftToRight(contact.phone)}
          onPress={() => options(contact, index)}
        />
      ))}
      <View style={page}>
        <AppText mute>
          {translate(
            'In an emergency, if no parent answers, these people get an SMS and a WhatsApp message, one by one. Add your own number too.',
            'ایمرجنسی میں کوئی جواب نہ دے تو ان کو باری باری SMS اور WhatsApp جاتا ہے۔ اپنا نمبر بھی ڈالیں۔',
            'Emergency mein koi parent jawab na de to in ko bari bari SMS aur WhatsApp jata hai. Apna number bhi daalein.',
          )}
        </AppText>
        {!kid.sms_ok && (
          <AppText bold color={colors.red}>
            {translate(
              `SMS permission is still missing on ${kid.name}'s phone.`,
              `${kid.name} کے فون پر SMS کی اجازت باقی ہے۔`,
              `${kid.name} ke phone par SMS ki ijazat baqi hai.`,
            )}
          </AppText>
        )}
        {!list.length &&
          others.map((sibling) => (
            <Button
              key={sibling.name}
              kind="main"
              label={translate(
                `Use the same contacts as ${sibling.name}`,
                `${sibling.name} والے رابطے ہی رکھیں`,
                `${sibling.name} wale contacts hi rakhein`,
              )}
              onPress={() => save(sibling.list)}
            />
          ))}
        {list.length < 5 && (
          <>
            {simSms && (
              <Button
                icon="book"
                label={translate(
                  'Choose from phone contacts',
                  'فون کے رابطوں سے چنیں',
                  'Phone ke contacts se chunein',
                )}
                onPress={fromPhonebook}
              />
            )}
            <Field
              label={translate('Name', 'نام', 'Naam')}
              value={name}
              onChangeText={setName}
              maxLength={40}
            />
            <Field
              label={translate('Mobile number', 'موبائل نمبر', 'Mobile number')}
              value={phone}
              onChangeText={setPhone}
              keyboardType="phone-pad"
              maxLength={20}
            />
            <Button
              kind="main"
              label={translate('Add', 'شامل کریں', 'Shamil karein')}
              disabled={!name.trim() || !fullNumber}
              onPress={async () => {
                await save([...list, { name: name.trim(), phone: fullNumber! }]);
                setName('');
                setPhone('');
              }}
            />
          </>
        )}
        <View style={{ backgroundColor: colors.note, borderRadius: 18, padding: 16, gap: 10 }}>
          <AppText bold>
            {translate(
              'No SIM in their phone?',
              'ان کے فون میں سم نہیں چلتی؟',
              'Un ke phone mein SIM nahi chalti?',
            )}
          </AppText>
          <AppText size="small">
            {translate(
              'Give them the app. Alerts then reach them over the internet, free.',
              'ان کو یہ ایپ دے دیں۔ پھر الرٹ انٹرنیٹ پر مفت پہنچے گا۔',
              'Un ko yeh app de dein. Phir alert internet par muft pohanchega.',
            )}
          </AppText>
          <Button
            kind="white"
            icon="people"
            label={translate('Add them to the app', 'ایپ میں شامل کریں', 'App mein shamil karein')}
            onPress={toInvite}
          />
        </View>
      </View>
    </View>
  );
}
