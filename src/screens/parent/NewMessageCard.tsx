import { type Message } from '../../types';
import { View } from 'react-native';
import { colors, AppText, time, ButtonRow, Button } from '../../ui';
import { translate } from '../../i18n';

/** A child's new message, in the strongest colour on the screen until it is read. */
export function NewMessageCard({
  message,
  name,
  onRead,
  onReply: chat,
}: {
  message: Message;
  name: string;
  onRead: () => void;
  onReply: () => void;
}) {
  return (
    <View
      accessibilityLiveRegion="polite"
      style={{ backgroundColor: colors.brand, borderRadius: 22, padding: 18, gap: 12 }}
    >
      <View style={{ gap: 2 }}>
        <AppText bold color={colors.white}>
          {translate(
            `New from ${name}, ${time(message.at)}`,
            `${name} کا جواب، ${time(message.at)}`,
            `${name} ka jawab, ${time(message.at)}`,
          )}
        </AppText>
        <AppText size="big" color={colors.white}>
          {message.body}
        </AppText>
      </View>
      <ButtonRow>
        <Button flex kind="white" label={translate('OK', 'ٹھیک ہے', 'Theek hai')} onPress={onRead} />
        <Button flex kind="white" label={translate('Reply', 'جواب دیں', 'Jawab dein')} onPress={chat} />
      </ButtonRow>
    </View>
  );
}
