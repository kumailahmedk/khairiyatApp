import { type Profile } from '../../types';
import { useState, useEffect } from 'react';
import { rpc } from '../../supabase';
import { View } from 'react-native';
import { page, AppText, Field, Button } from '../../ui';
import { translate } from '../../i18n';

export function SecretWord({ kid }: { kid: Profile }) {
  const [saved, setSaved] = useState<string | null>();
  const [text, setText] = useState('');
  const load = () =>
    rpc<string | null>('get_secret_word', { p_child: kid.id }).then((savedWord) => {
      setSaved(savedWord);
      setText(savedWord ?? '');
    });
  useEffect(() => {
    load().catch((error) => console.warn('word', error));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const save = async (newWord: string) => {
    await rpc('set_secret_word', { p_child: kid.id, p_word: newWord });
    await load();
  };
  return (
    <View style={page}>
      <AppText>
        {translate(
          `When ${kid.name} writes this word in any chat of this app, you and the sibling you chose get an emergency alert. ${kid.name}'s phone shows nothing.`,
          `${kid.name} اس ایپ کی کسی بھی چیٹ میں یہ لفظ لکھے تو آپ کو اور آپ کے چنے ہوئے بڑے بہن بھائی کو ایمرجنسی الرٹ جائے گا۔ ${kid.name} کے فون پر کچھ نظر نہیں آئے گا۔`,
          `${kid.name} is app ki kisi bhi chat mein yeh lafz likhe to aap ko aur aap ke chunay hue baray behan bhai ko emergency alert jayega. ${kid.name} ke phone par kuch nazar nahi aayega.`,
        )}
      </AppText>
      <Field
        label={translate('Secret word or number', 'خفیہ لفظ یا نمبر', 'Khufia lafz ya number')}
        value={text}
        onChangeText={setText}
        maxLength={40}
        autoCapitalize="none"
        autoCorrect={false}
      />
      <AppText size="small" mute>
        {translate(
          'At least 3 letters. Choose something that never comes up in normal talk, for example “neeli patang 7”.',
          'کم از کم 3 حروف۔ ایسا لفظ چنیں جو عام بات میں نہ آئے، مثلاً “نیلی پتنگ 7”۔',
          'Kam se kam 3 huroof. Aisa lafz chunein jo aam baat mein na aaye, maslan “neeli patang 7”.',
        )}
      </AppText>
      <Button
        kind="main"
        label={translate('Save', 'محفوظ کریں', 'Save karein')}
        disabled={text.trim().length < 3 || text.trim().toLowerCase() === saved}
        onPress={() => save(text)}
      />
      {!!saved && (
        <Button
          kind="plain"
          label={translate('Turn off', 'بند کریں', 'Band karein')}
          onPress={() => save('')}
        />
      )}
      <AppText bold>
        {translate(
          `Tell ${kid.name} the word yourself, face to face. Do not write it in the chat.`,
          `${kid.name} کو یہ لفظ خود سامنے بتائیں، چیٹ میں نہ لکھیں۔`,
          `${kid.name} ko yeh lafz khud samne batayein, chat mein na likhein.`,
        )}
      </AppText>
    </View>
  );
}
