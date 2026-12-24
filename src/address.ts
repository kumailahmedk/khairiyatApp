import * as Location from 'expo-location';
import { useEffect, useRef, useState } from 'react';
import { Platform } from 'react-native';
import crash from '../modules/crash-detector';
import { useLang } from './i18n';
import { distance } from './policy';

const found = new Map<string, string>();
async function look(lat: number, lng: number, lang: string): Promise<string | null> {
  if (Platform.OS === 'android') return (await crash?.placeName(lat, lng, lang)) || null;
  const [a] = await Location.reverseGeocodeAsync({ latitude: lat, longitude: lng });
  return a ? [...new Set([[a.streetNumber, a.street].filter(Boolean).join(' ') || a.name, a.district, a.city].filter(Boolean))].join(', ') || null : null;
}

/** The address as text, from the phone's own service. undefined while looking, null when it cannot be found now (it tries again). */
export function useAddress(at?: { lat: number; lng: number } | null): string | null | undefined {
  const lang = useLang() === 'ur' ? 'ur' : 'en';
  const lat = at?.lat, lng = at?.lng;
  const key = at ? `${lang}${at.lat.toFixed(4)},${at.lng.toFixed(4)}` : '';
  const [failed, setFailed] = useState('');
  const [, tick] = useState(0);
  useEffect(() => {
    if (lat === undefined || lng === undefined || found.has(key)) return;
    let on = true, timer: ReturnType<typeof setTimeout>;
    const go = async () => {
      const text = await look(lat, lng, lang).catch(() => null);
      if (text) found.set(key, text);
      if (!on) return;
      if (text) tick((x) => x + 1); else { setFailed(key); timer = setTimeout(go, 30_000); }
    };
    go();
    return () => { on = false; clearTimeout(timer); };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  // A few steps further, the last address stays on screen until the new one is here.
  const last = useRef<{ lat: number; lng: number; lang: string; text: string } | null>(null);
  const text = found.get(key);
  if (at && text) last.current = { lat: at.lat, lng: at.lng, lang, text };
  const near = at && last.current && last.current.lang === lang && distance(at, last.current) < 200 ? last.current.text : undefined;
  return text ?? near ?? (failed === key ? null : undefined);
}
