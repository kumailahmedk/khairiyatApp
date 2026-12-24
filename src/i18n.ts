import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSyncExternalStore } from 'react';

export type Lang = 'en' | 'ur' | 'ro';
export const LANGS: [Lang, string][] = [['en', 'English'], ['ur', 'اردو'], ['ro', 'Roman']];
let lang: Lang = 'en', chosen = false;
const subs = new Set<() => void>();
const tell = () => subs.forEach((f) => f());
export const languageReady = AsyncStorage.getItem('lang').then((v) => { if (v === 'en' || v === 'ur' || v === 'ro') { lang = v; chosen = true; tell(); } }).catch(() => {});
export function setLang(v: Lang) { lang = v; chosen = true; AsyncStorage.setItem('lang', v).catch(() => {}); tell(); }
const listen = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };
export const useLang = () => useSyncExternalStore(listen, () => lang);
export const useUrdu = () => useLang() === 'ur';
export const getLang = () => lang;
export const langChosen = () => chosen;
// Order of the arguments: English, Urdu, Roman Urdu.
export const tr = (en: string, ur: string, ro: string) => (lang === 'ur' ? ur : lang === 'ro' ? ro : en);

export function eventText(kind: string, name: string, d: string | null): string {
  const x = d ?? '';
  switch (kind) {
    case 'trip_start': return tr(`${name} left for ${x}`, `${name} نکلا: ${x}`, `${name} nikla: ${x}`);
    case 'arrived': case 'place_in': return tr(`${name} reached ${x}`, `${name} پہنچ گیا: ${x}`, `${name} pohanch gaya: ${x}`);
    case 'place_out': return tr(`${name} left ${x}`, `${name} نکل گیا: ${x}`, `${name} nikal gaya: ${x}`);
    case 'more_time': return tr(`${name} needs ${x} more minutes`, `${name} کو ${x} منٹ اور چاہییں`, `${name} ko ${x} minute aur chahiyein`);
    case 'back': return tr(`${name} is back home`, `${name} گھر واپس آ گیا`, `${name} ghar wapas aa gaya`);
    case 'not_back': return tr(`${name} is not back from ${x}`, `${name} ابھی واپس نہیں آیا: ${x}`, `${name} abhi wapas nahi aaya: ${x}`);
    case 'late': return tr(`${name} is late for ${x}`, `${name} کو دیر: ${x}`, `${name} ko der: ${x}`);
    case 'sos_manual': return tr(`${name} asked for help`, `${name} نے SOS بھیجا`, `${name} ne SOS bheja`);
    case 'sos_crash': return tr(`${name}: hard hit of ${x}g`, `${name}: حادثے جیسا جھٹکا ${x}g`, `${name}: accident jaisa jhatka ${x}g`);
    case 'safe': return tr(`${name} said: I am OK`, `${name} نے کہا: ٹھیک ہوں`, `${name} ne kaha: theek hoon`);
    case 'battery': return tr(`${name}'s battery is ${x}%`, `${name} کی بیٹری ${x}%`, `${name} ki battery ${x}%`);
    case 'permission_off': return tr(`Location was turned off on ${name}'s phone`, `${name} کے فون پر اجازت بند ہوئی`, `${name} ke phone par ijazat band hui`);
    case 'offline': return tr(`No contact with ${name}'s phone`, `${name} کے فون سے رابطہ نہیں`, `${name} ke phone se rabta nahi`);
    case 'online': return tr(`${name}'s phone is back online`, `${name} کا فون واپس آن لائن`, `${name} ka phone wapas online`);
    case 'joined': return tr(`${name} joined the family`, `${name} فیملی میں شامل`, `${name} family mein shamil`);
    default: return `${name}: ${kind}`;
  }
}
