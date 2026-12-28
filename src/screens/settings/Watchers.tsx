import { type Profile } from '../../types';
import { type Family } from '../../useFamily';
import { rpc } from '../../supabase';
import { Alert, View } from 'react-native';
import { translate } from '../../i18n';
import { Toggle, page, AppText, Button } from '../../ui';

export function Watchers({
  kid,
  data,
  reload,
  toInvite,
}: {
  kid: Profile;
  data: Family;
  reload: () => Promise<void>;
  toInvite: () => void;
}) {
  const now = data.watchers
    .filter((watcher) => watcher.child_id === kid.id)
    .map((watcher) => watcher.watcher_id);
  const people = data.people.filter((person) => person.id !== kid.id && person.role !== 'parent');
  const set = async (id: string, on: boolean) => {
    try {
      await rpc('set_watchers', {
        p_child: kid.id,
        p_watchers: on ? [...now, id] : now.filter((otherId) => otherId !== id),
      });
    } catch (error) {
      Alert.alert(
        translate('Setting not saved', 'سیٹنگ محفوظ نہیں ہوئی', 'Setting save nahi hui'),
        (error as Error).message,
      );
    }
    await reload();
  };
  const remove = (person: Profile) =>
    Alert.alert(
      translate(`Remove ${person.name}?`, `${person.name} کو ہٹائیں؟`, `${person.name} ko hatayein?`),
      undefined,
      [
        { text: translate('No', 'نہیں', 'Nahi'), style: 'cancel' },
        {
          text: translate('Remove', 'ہٹائیں', 'Hatayein'),
          style: 'destructive',
          onPress: () => {
            rpc('remove_helper', { p_id: person.id })
              .then(reload)
              .catch((error) => Alert.alert(String(error.message ?? error)));
          },
        },
      ],
    );
  return (
    <View>
      {people.map((person) => (
        <Toggle
          key={person.id}
          title={person.name}
          subtitle={translate(
            `Can see where ${kid.name} is and gets the alerts`,
            `${kid.name} کی لوکیشن دیکھے اور الرٹ پائے`,
            `${kid.name} ki location dekhe aur alert paye`,
          )}
          value={now.includes(person.id)}
          onChange={(enabled) => set(person.id, enabled)}
        />
      ))}
      <View style={page}>
        <AppText mute>
          {translate(
            `They cannot change any setting. ${kid.name} is told who can see them.`,
            `وہ کوئی سیٹنگ نہیں بدل سکتے۔ ${kid.name} کو بتایا جاتا ہے کہ کون دیکھ سکتا ہے۔`,
            `Woh koi setting nahi badal sakte. ${kid.name} ko bataya jata hai ke kaun dekh sakta hai.`,
          )}
        </AppText>
        <Button
          icon="people"
          label={translate('Add someone else', 'کسی اور کو شامل کریں', 'Kisi aur ko shamil karein')}
          onPress={toInvite}
        />
        {people
          .filter((person) => person.role === 'helper')
          .map((person) => (
            <Button
              key={person.id}
              kind="plain"
              label={translate(
                `Remove ${person.name} from the family`,
                `${person.name} کو فیملی سے ہٹائیں`,
                `${person.name} ko family se hatayein`,
              )}
              onPress={() => remove(person)}
            />
          ))}
      </View>
    </View>
  );
}
