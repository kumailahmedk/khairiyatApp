import {
  type Profile,
  type Trip,
  type FamilyEvent,
  type SavedLocation,
  type Place,
  type Outing,
} from '../../types';
import { type Tone, time } from '../../ui';
import { translate } from '../../i18n';
import { minutesLeft, placeAt } from '../../policy';
import { timeAgo } from './locationText';

/** One sentence and one colour. It says only what the phone has really reported. */
export function childStatus(
  kid: Profile,
  trip: Trip | undefined,
  last: FamilyEvent | undefined,
  now: number,
  location?: SavedLocation,
  places: Place[] = [],
  outing?: Outing,
): { tone: Tone; title: string; subtitle: string } {
  const seen = translate(
    `Battery ${kid.battery ?? '?'}%, last contact ${time(kid.last_seen)}`,
    `بیٹری ${kid.battery ?? '?'}%، ${time(kid.last_seen)} پر رابطہ ہوا`,
    `Battery ${kid.battery ?? '?'}%, ${time(kid.last_seen)} par rabta hua`,
  );
  if (now - Date.parse(kid.last_seen) > 90 * 60_000)
    return {
      tone: 'look',
      title: translate('No contact with phone', 'فون سے رابطہ نہیں', 'Phone se rabta nahi'),
      subtitle: seen,
    };
  if (!kid.permissions_ok)
    return {
      tone: 'look',
      title: translate('Location is turned off', 'لوکیشن کی اجازت بند ہے', 'Location ki ijazat band hai'),
      subtitle: seen,
    };
  if (trip) {
    const left = minutesLeft(trip.eta, now);
    return left > 0
      ? {
          tone: 'way',
          title: translate('On the way', 'راستے میں', 'Raste mein'),
          subtitle: translate(
            `${trip.destination} in ${left} minutes`,
            `${trip.destination}، ${left} منٹ میں`,
            `${trip.destination}, ${left} minute mein`,
          ),
        }
      : {
          tone: 'look',
          title: translate('Running late', 'دیر ہو رہی ہے', 'Der ho rahi hai'),
          subtitle: translate(
            `${trip.destination}, ${-left} minutes late`,
            `${trip.destination}، ${-left} منٹ اوپر`,
            `${trip.destination}, ${-left} minute oopar`,
          ),
        };
  }
  if (outing && minutesLeft(outing.back_at, now) <= 0)
    return {
      tone: 'look',
      title: translate('Not back yet', 'ابھی واپس نہیں آیا', 'Abhi wapas nahi aaya'),
      subtitle: translate(
        `${outing.place}, was due ${time(outing.back_at)}`,
        `${outing.place}، ${time(outing.back_at)} تک آنا تھا`,
        `${outing.place}, ${time(outing.back_at)} tak aana tha`,
      ),
    };
  // A location from the last 20 minutes says more than an older arrival.
  if (location && now - Date.parse(location.at) < 20 * 60_000) {
    const at = placeAt(location, places);
    const sub = translate(
      `${timeAgo(location.at, now)}, battery ${kid.battery ?? '?'}%`,
      `${timeAgo(location.at, now)}، بیٹری ${kid.battery ?? '?'}%`,
      `${timeAgo(location.at, now)}, battery ${kid.battery ?? '?'}%`,
    );
    if (at)
      return {
        tone: 'safe',
        title: translate(`At ${at.name}`, `${at.name} پر ہے`, `${at.name} par hai`),
        subtitle: sub,
      };
    if (places.length) return { tone: 'way', title: translate('Out', 'باہر ہے', 'Bahar hai'), subtitle: sub };
  }
  if (last && (last.kind === 'arrived' || last.kind === 'place_in'))
    return {
      tone: 'safe',
      title: translate(`Reached ${last.detail}`, `${last.detail} پہنچ گیا`, `${last.detail} pohanch gaya`),
      subtitle: translate(
        `${time(last.at)}, battery ${kid.battery ?? '?'}%`,
        `${time(last.at)}، بیٹری ${kid.battery ?? '?'}%`,
        `${time(last.at)}, battery ${kid.battery ?? '?'}%`,
      ),
    };
  if (last?.kind === 'place_out')
    return {
      tone: 'way',
      title: translate(`Left ${last.detail}`, `${last.detail} سے نکلا`, `${last.detail} se nikla`),
      subtitle: translate(
        `${time(last.at)}, battery ${kid.battery ?? '?'}%`,
        `${time(last.at)}، بیٹری ${kid.battery ?? '?'}%`,
        `${time(last.at)}, battery ${kid.battery ?? '?'}%`,
      ),
    };
  return {
    tone: 'safe',
    title: translate('Phone is connected', 'فون جڑا ہوا ہے', 'Phone jura hua hai'),
    subtitle: seen,
  };
}
