import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSyncExternalStore } from 'react';

let urdu = false;
const subs = new Set<() => void>();
const load = AsyncStorage.getItem('lang').then((v) => { if (v === 'ur') { urdu = true; subs.forEach((f) => f()); } }).catch(() => {});
export const languageReady = load;
export function setUrdu(v: boolean) { urdu = v; AsyncStorage.setItem('lang', v ? 'ur' : 'ro').catch(() => {}); subs.forEach((f) => f()); }
export function useUrdu() { return useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f); }; }, () => urdu); }
/** tr('Roman', 'اردو') */
export const tr = (roman: string, ur: string) => (urdu ? ur : roman);

export function eventText(kind: string, name: string, d: string | null): string {
  const x = d ?? '';
  switch (kind) {
    case 'trip_start': return tr(`${name} nikla: ${x}`, `${name} نکلا: ${x}`);
    case 'arrived': case 'place_in': return tr(`${name} pohanch gaya: ${x}`, `${name} پہنچ گیا: ${x}`);
    case 'place_out': return tr(`${name} nikal gaya: ${x}`, `${name} نکل گیا: ${x}`);
    case 'late': return tr(`${name} ko der: ${x}`, `${name} کو دیر: ${x}`);
    case 'sos_manual': return tr(`${name} ne SOS bheja`, `${name} نے SOS بھیجا`);
    case 'sos_crash': return tr(`${name}: accident jaisa jhatka ${x}g`, `${name}: حادثے جیسا جھٹکا ${x}g`);
    case 'safe': return tr(`${name} ne kaha: theek hoon`, `${name} نے کہا: ٹھیک ہوں`);
    case 'battery': return tr(`${name} ki battery ${x}%`, `${name} کی بیٹری ${x}%`);
    case 'permission_off': return tr(`${name} ke phone par ijazat band hui`, `${name} کے فون پر اجازت بند ہوئی`);
    case 'offline': return tr(`${name} ke phone se rabta nahi`, `${name} کے فون سے رابطہ نہیں`);
    case 'online': return tr(`${name} ka phone wapas online`, `${name} کا فون واپس آن لائن`);
    case 'joined': return tr(`${name} family mein shamil`, `${name} فیملی میں شامل`);
    default: return `${name}: ${kind}`;
  }
}
