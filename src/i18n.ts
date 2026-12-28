import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSyncExternalStore } from 'react';

export type Lang = 'en' | 'ur' | 'ro';
export const LANGS: [Lang, string][] = [
  ['en', 'English'],
  ['ur', 'اردو'],
  ['ro', 'Roman'],
];
let currentLanguage: Lang = 'en';
let isLanguageChosen = false;
const listeners = new Set<() => void>();
const notifyListeners = () => listeners.forEach((listener) => listener());
export const languageReady = AsyncStorage.getItem('lang')
  .then((storedValue) => {
    if (storedValue === 'en' || storedValue === 'ur' || storedValue === 'ro') {
      currentLanguage = storedValue;
      isLanguageChosen = true;
      notifyListeners();
    }
  })
  .catch(() => {});
export function setLang(language: Lang) {
  currentLanguage = language;
  isLanguageChosen = true;
  AsyncStorage.setItem('lang', language).catch(() => {});
  notifyListeners();
}
const listen = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};
export const useLang = () => useSyncExternalStore(listen, () => currentLanguage);
export const useUrdu = () => useLang() === 'ur';
export const getLang = () => currentLanguage;
export const langChosen = () => isLanguageChosen;
// Order of the arguments: English, Urdu, Roman Urdu.
export const translate = (en: string, ur: string, ro: string) =>
  currentLanguage === 'ur' ? ur : currentLanguage === 'ro' ? ro : en;

export function eventText(kind: string, name: string, detail: string | null): string {
  const detailText = detail ?? '';
  switch (kind) {
    case 'trip_start':
      return translate(
        `${name} left for ${detailText}`,
        `${name} نکلا: ${detailText}`,
        `${name} nikla: ${detailText}`,
      );
    case 'arrived':
    case 'place_in':
      return translate(
        `${name} reached ${detailText}`,
        `${name} پہنچ گیا: ${detailText}`,
        `${name} pohanch gaya: ${detailText}`,
      );
    case 'place_out':
      return translate(
        `${name} left ${detailText}`,
        `${name} نکل گیا: ${detailText}`,
        `${name} nikal gaya: ${detailText}`,
      );
    case 'more_time':
      return translate(
        `${name} needs ${detailText} more minutes`,
        `${name} کو ${detailText} منٹ اور چاہییں`,
        `${name} ko ${detailText} minute aur chahiyein`,
      );
    case 'back':
      return translate(`${name} is back home`, `${name} گھر واپس آ گیا`, `${name} ghar wapas aa gaya`);
    case 'not_back':
      return translate(
        `${name} is not back from ${detailText}`,
        `${name} ابھی واپس نہیں آیا: ${detailText}`,
        `${name} abhi wapas nahi aaya: ${detailText}`,
      );
    case 'late':
      return translate(
        `${name} is late for ${detailText}`,
        `${name} کو دیر: ${detailText}`,
        `${name} ko der: ${detailText}`,
      );
    case 'sos_manual':
      return translate(`${name} asked for help`, `${name} نے SOS بھیجا`, `${name} ne SOS bheja`);
    case 'sos_silent':
      return translate(
        `${name} wrote the secret word`,
        `${name} نے خفیہ لفظ لکھا`,
        `${name} ne khufia lafz likha`,
      );
    case 'sos_crash':
      return translate(
        `${name}: hard hit of ${detailText}g`,
        `${name}: حادثے جیسا جھٹکا ${detailText}g`,
        `${name}: accident jaisa jhatka ${detailText}g`,
      );
    case 'safe':
      return translate(`${name} said: I am OK`, `${name} نے کہا: ٹھیک ہوں`, `${name} ne kaha: theek hoon`);
    case 'battery':
      return translate(
        `${name}'s battery is ${detailText}%`,
        `${name} کی بیٹری ${detailText}%`,
        `${name} ki battery ${detailText}%`,
      );
    case 'permission_off':
      return translate(
        `Location was turned off on ${name}'s phone`,
        `${name} کے فون پر اجازت بند ہوئی`,
        `${name} ke phone par ijazat band hui`,
      );
    case 'offline':
      return translate(
        `No contact with ${name}'s phone`,
        `${name} کے فون سے رابطہ نہیں`,
        `${name} ke phone se rabta nahi`,
      );
    case 'online':
      return translate(
        `${name}'s phone is back online`,
        `${name} کا فون واپس آن لائن`,
        `${name} ka phone wapas online`,
      );
    case 'joined':
      return translate(`${name} joined the family`, `${name} فیملی میں شامل`, `${name} family mein shamil`);
    default:
      return `${name}: ${kind}`;
  }
}
