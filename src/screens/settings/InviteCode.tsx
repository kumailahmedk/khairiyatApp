import { useState, useEffect } from 'react';
import { rpc } from '../../supabase';
import { Button, colors, AppText } from '../../ui';
import { Share, View } from 'react-native';
import { translate } from '../../i18n';

/** `now` shows the code at once. If that fails, the button is there to try again. */
export function InviteCode({
  role,
  label,
  child,
  now,
}: {
  child?: string;
  now?: boolean;
  role: 'child' | 'parent' | 'helper';
  label: string;
}) {
  const [code, setCode] = useState('');
  const get = async () =>
    setCode(
      child
        ? await rpc<string>('create_reconnect', { p_child: child })
        : await rpc<string>('create_invite', { p_role: role }),
    );
  useEffect(() => {
    if (now) get().catch((error) => console.warn('code', error));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  if (!code) return <Button kind="main" label={label} onPress={get} />;
  const share = () =>
    Share.share({
      message:
        role === 'child'
          ? translate(
              `Open the Khairiyat app, choose “Son or daughter” and enter this code: ${code}`,
              `خیریت ایپ کھولو، “بیٹا یا بیٹی” چنو اور یہ کوڈ لکھو: ${code}`,
              `Khairiyat app kholo, “Beta ya beti” chuno aur yeh code likho: ${code}`,
            )
          : translate(
              `Open the Khairiyat app, choose “Parent or other grown-up”, create an account, tap “Someone at home already uses the app” and enter this code: ${code}`,
              `خیریت ایپ کھولیں، “امی، ابو یا کوئی اور بڑا” چنیں، اکاؤنٹ بنائیں، “گھر میں کوئی پہلے سے ایپ چلا رہا ہے” دبائیں اور یہ کوڈ لکھیں: ${code}`,
              `Khairiyat app kholein, “Ammi, Abbu ya koi aur bara” chunein, account banayein, “Ghar mein koi pehle se app chala raha hai” dabayein aur yeh code likhein: ${code}`,
            ),
    });
  return (
    <View style={{ gap: 10 }}>
      <View style={{ backgroundColor: colors.soft, borderRadius: 18, padding: 18, gap: 4 }}>
        <AppText size="small" center mute>
          {label}
        </AppText>
        <AppText
          size="huge"
          center
          selectable
          style={{ fontSize: 34, letterSpacing: 5, writingDirection: 'ltr' }}
        >
          {code}
        </AppText>
        <AppText size="small" center mute>
          {translate(
            'Valid for 30 minutes, for one phone',
            '30 منٹ تک، ایک فون کے لیے',
            '30 minute tak, aik phone ke liye',
          )}
        </AppText>
      </View>
      <Button
        icon="share"
        label={translate(
          'Send on WhatsApp or SMS',
          'WhatsApp یا SMS پر بھیجیں',
          'WhatsApp ya SMS par bhejein',
        )}
        onPress={share}
      />
    </View>
  );
}
