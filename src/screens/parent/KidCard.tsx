import { childStatus } from './childStatus';
import { type Place, type Profile, type Outing, type SavedLocation } from '../../types';
import { TONES, AppText, Icon } from '../../ui';
import { useAddress } from '../../address';
import { useUrdu, translate } from '../../i18n';
import { Pressable, View } from 'react-native';
import { backBy, whereText, timeAgo, openInMaps } from './locationText';

/** One child in the list of several. */
export function KidCard({
  kid,
  status: summary,
  outing,
  location,
  places,
  now,
  onPress,
}: {
  places: Place[];
  kid: Profile;
  status: ReturnType<typeof childStatus>;
  outing?: Outing;
  location?: SavedLocation;
  now: number;
  onPress: () => void;
}) {
  const { background, foreground } = TONES[summary.tone];
  const where = useAddress(location);
  const isUrdu = useUrdu();
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => ({
        backgroundColor: background,
        borderRadius: 22,
        padding: 18,
        gap: 2,
        opacity: pressed ? 0.8 : 1,
      })}
    >
      <AppText bold color={foreground}>
        {kid.name}
      </AppText>
      <AppText size="big" color={foreground}>
        {summary.title}
      </AppText>
      <AppText size="small" color={foreground}>
        {summary.subtitle}
      </AppText>
      {outing && Date.parse(outing.back_at) > now && (
        <AppText size="small" bold color={foreground}>
          {backBy(outing)}
        </AppText>
      )}
      {location && (
        <View style={{ flexDirection: isUrdu ? 'row-reverse' : 'row', gap: 8, marginTop: 6 }}>
          <Icon name="pin" color={foreground} size={20} />
          <AppText bold color={foreground} style={{ flex: 1 }}>
            {whereText(where, location, places)}
            {now - Date.parse(location.at) > 20 * 60_000 ? ` · ${timeAgo(location.at, now)}` : ''}
          </AppText>
        </View>
      )}
      {location && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={translate(
            `${kid.name} on Google Maps`,
            `${kid.name} گوگل میپ پر`,
            `${kid.name} Google Maps par`,
          )}
          onPress={() => openInMaps(location)}
          style={{ minHeight: 44, justifyContent: 'center' }}
        >
          <AppText size="small" bold color={foreground} style={{ textDecorationLine: 'underline' }}>
            {translate('Open Google Maps', 'گوگل میپ کھولیں', 'Google Maps kholein')}
          </AppText>
        </Pressable>
      )}
    </Pressable>
  );
}
