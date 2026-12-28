import * as Location from 'expo-location';
import { useEffect, useRef, useState } from 'react';
import { Platform } from 'react-native';
import crash from '../modules/crash-detector';
import { useLang } from './i18n';
import { distance } from './policy';

const found = new Map<string, string>();
async function look(lat: number, lng: number, lang: string): Promise<string | null> {
  if (Platform.OS === 'android') return (await crash?.placeName(lat, lng, lang)) || null;
  const [found] = await Location.reverseGeocodeAsync({ latitude: lat, longitude: lng });
  return found
    ? [
        ...new Set(
          [
            [found.streetNumber, found.street].filter(Boolean).join(' ') || found.name,
            found.district,
            found.city,
          ].filter(Boolean),
        ),
      ].join(', ') || null
    : null;
}

/** The address as text, from the phone's own service. undefined while looking, null when it cannot be found now (it tries again). */
export function useAddress(at?: { lat: number; lng: number } | null): string | null | undefined {
  const lang = useLang() === 'ur' ? 'ur' : 'en';
  const lat = at?.lat;
  const lng = at?.lng;
  const key = at ? `${lang}${at.lat.toFixed(4)},${at.lng.toFixed(4)}` : '';
  const [failed, setFailed] = useState('');
  const [, tick] = useState(0);
  useEffect(() => {
    if (lat === undefined || lng === undefined || found.has(key)) return;
    let isActive = true;
    let timer: ReturnType<typeof setTimeout>;
    const findAddress = async () => {
      const text = await look(lat, lng, lang).catch(() => null);
      if (text) found.set(key, text);
      if (!isActive) return;
      if (text) tick((count) => count + 1);
      else {
        setFailed(key);
        timer = setTimeout(findAddress, 30_000);
      }
    };
    findAddress();
    return () => {
      isActive = false;
      clearTimeout(timer);
    };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  // A few steps further, the last address stays on screen until the new one is here.
  const last = useRef<{ lat: number; lng: number; lang: string; text: string } | null>(null);
  const text = found.get(key);
  if (at && text) last.current = { lat: at.lat, lng: at.lng, lang, text };
  const near =
    at && last.current && last.current.lang === lang && distance(at, last.current) < 200
      ? last.current.text
      : undefined;
  return text ?? near ?? (failed === key ? null : undefined);
}
