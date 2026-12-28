import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { rows, supabase } from './supabase';
import type {
  Call,
  Contact,
  Controls,
  FamilyEvent,
  SavedLocation,
  Message,
  Outing,
  Place,
  Profile,
  SosAlert,
  Trip,
  Watcher,
} from './types';

export type Family = {
  people: Profile[];
  controls: Controls[];
  contacts: Contact[];
  places: Place[];
  trips: Trip[];
  events: FamilyEvent[];
  messages: Message[];
  sos: SosAlert[];
  locations: SavedLocation[];
  outings: Outing[];
  watchers: Watcher[];
  calls: Call[];
};
const empty: Family = {
  people: [],
  controls: [],
  contacts: [],
  places: [],
  trips: [],
  events: [],
  messages: [],
  sos: [],
  locations: [],
  outings: [],
  watchers: [],
  calls: [],
};

/** The children this person looks after: all for a parent, the chosen ones for a sibling or helper. */
export const childrenOf = (me: Profile, family: Family) =>
  family.people.filter(
    (person) =>
      person.role === 'child' &&
      person.id !== me.id &&
      (me.role === 'parent' ||
        family.watchers.some((watcher) => watcher.child_id === person.id && watcher.watcher_id === me.id)),
  );

/** Loads what this person may see. The live connection exists only while the app is on screen. */
export function useFamily(familyId: string) {
  const [data, setData] = useState<Family>(empty);
  const [error, setError] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const run = useRef(0);
  const reload = useCallback(async () => {
    const thisLoad = ++run.current;
    try {
      const recent = (table: string, limit: number) =>
        supabase.from(table).select('*').order('at', { ascending: false }).limit(limit);
      const [
        people,
        controls,
        contacts,
        places,
        trips,
        events,
        messages,
        sos,
        locations,
        outings,
        watchers,
        calls,
      ] = await Promise.all([
        rows<Profile>(supabase.from('profiles').select('*').eq('family_id', familyId).order('created_at')),
        rows<Controls>(supabase.from('controls').select('*')),
        rows<Contact>(supabase.from('contacts').select('*').order('sort')),
        rows<Place>(supabase.from('places').select('*').order('name')),
        rows<Trip>(supabase.from('trips').select('*').eq('status', 'active')),
        rows<FamilyEvent>(supabase.rpc('latest_events')),
        rows<Message>(recent('messages', 200)),
        rows<SosAlert>(supabase.from('sos').select('*').in('status', ['active', 'acked'])),
        rows<SavedLocation>(supabase.rpc('latest_locations')),
        rows<Outing>(supabase.from('outings').select('*').eq('status', 'out')),
        rows<Watcher>(supabase.from('watchers').select('*')),
        rows<Call>(supabase.rpc('my_calls')).catch(() => []),
      ]);
      if (thisLoad !== run.current) return;
      setData({
        people,
        controls,
        contacts,
        places,
        trips,
        events,
        messages,
        sos,
        locations,
        outings,
        watchers,
        calls,
      });
      setError(false);
      setLoaded(true);
    } catch (error) {
      console.warn('load', error);
      if (thisLoad === run.current) setError(true);
    }
  }, [familyId]);

  useEffect(() => {
    let channel: ReturnType<typeof supabase.channel> | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const soon = () => {
      clearTimeout(timer);
      timer = setTimeout(reload, 300);
    };
    const open = () => {
      if (channel) return;
      supabase.auth.startAutoRefresh();
      reload();
      channel = supabase.channel('family-' + familyId);
      for (const table of [
        'messages',
        'events',
        'trips',
        'sos',
        'controls',
        'locations',
        'profiles',
        'outings',
        'watchers',
        'calls',
      ])
        channel.on('postgres_changes', { event: '*', schema: 'public', table }, soon);
      channel.subscribe();
    };
    const close = () => {
      clearTimeout(timer);
      supabase.auth.stopAutoRefresh();
      if (channel) supabase.removeChannel(channel);
      channel = null;
    };
    if (AppState.currentState === 'active') open();
    const subscription = AppState.addEventListener('change', (appState) => {
      if (appState === 'active') open();
      else if (appState === 'background') close();
    });
    return () => {
      subscription.remove();
      close();
    };
  }, [familyId, reload]);
  return { data, error, loaded, reload };
}
