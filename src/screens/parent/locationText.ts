import { translate } from '../../i18n';
import { time } from '../../ui';
import { type SavedLocation, type Outing, type Place } from '../../types';
import { Linking } from 'react-native';
import { nearest } from '../../policy';

export function timeAgo(isoTime: string, now: number): string {
  const minutes = Math.max(0, Math.round((now - Date.parse(isoTime)) / 60_000));
  if (minutes < 1) return translate('Just now', 'ابھی', 'Abhi');
  if (minutes < 60) return translate(`${minutes} min ago`, `${minutes} منٹ پہلے`, `${minutes} minute pehle`);
  return minutes < 1440
    ? time(isoTime)
    : translate(
        `${Math.floor(minutes / 1440)} days ago`,
        `${Math.floor(minutes / 1440)} دن پہلے`,
        `${Math.floor(minutes / 1440)} din pehle`,
      );
}

export const openInMaps = (location: SavedLocation) =>
  Linking.openURL(`https://www.google.com/maps/search/?api=1&query=${location.lat},${location.lng}`);

export const backBy = (outing: Outing) =>
  translate(
    `Back home by ${time(outing.back_at)}`,
    `گھر واپسی ${time(outing.back_at)} تک`,
    `Ghar wapsi ${time(outing.back_at)} tak`,
  );

/** Where the child is, in words. Never empty, so nobody has to open a map to know. */
export function whereText(
  address: string | null | undefined,
  location: SavedLocation,
  places: Place[],
): string {
  if (address) return address;
  if (address === undefined)
    return translate('Finding the address', 'پتا معلوم ہو رہا ہے', 'Address maloom ho raha hai');
  const closest = nearest(location, places);
  if (!closest)
    return translate(
      'Address not found. The map has the place.',
      'پتا نہیں ملا۔ جگہ نقشے پر ہے۔',
      'Address nahi mila. Jagah naqshe par hai.',
    );
  const distanceText =
    closest.meters < 1000
      ? translate(
          `${Math.round(closest.meters / 50) * 50} m`,
          `${Math.round(closest.meters / 50) * 50} میٹر`,
          `${Math.round(closest.meters / 50) * 50} meter`,
        )
      : translate(
          `${(closest.meters / 1000).toFixed(1)} km`,
          `${(closest.meters / 1000).toFixed(1)} کلومیٹر`,
          `${(closest.meters / 1000).toFixed(1)} km`,
        );
  return translate(
    `${distanceText} from ${closest.name}`,
    `${closest.name} سے ${distanceText} دور`,
    `${closest.name} se ${distanceText} door`,
  );
}
