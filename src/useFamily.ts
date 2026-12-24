import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { rows, supabase } from './supabase';
import type { Call, Contact, Controls, Ev, Loc, Msg, Outing, Place, Profile, Sos, Trip, Watcher } from './types';

export type Family = { people: Profile[]; controls: Controls[]; contacts: Contact[]; places: Place[]; trips: Trip[]; events: Ev[]; messages: Msg[]; sos: Sos[]; locations: Loc[]; outings: Outing[]; watchers: Watcher[]; calls: Call[] };
const empty: Family = { people: [], controls: [], contacts: [], places: [], trips: [], events: [], messages: [], sos: [], locations: [], outings: [], watchers: [], calls: [] };

/** The children this person looks after: all for a parent, the chosen ones for a sibling or helper. */
export const kidsOf = (me: Profile, d: Family) => d.people.filter((p) => p.role === 'child' && p.id !== me.id && (me.role === 'parent' || d.watchers.some((w) => w.child_id === p.id && w.watcher_id === me.id)));

/** Loads what this person may see. The live connection exists only while the app is on screen. */
export function useFamily(familyId: string) {
  const [data, setData] = useState<Family>(empty);
  const [error, setError] = useState(false), [loaded, setLoaded] = useState(false);
  const run = useRef(0);
  const reload = useCallback(async () => {
    const n = ++run.current;
    try {
      const recent = (t: string, limit: number) => supabase.from(t).select('*').order('at', { ascending: false }).limit(limit);
      const [people, controls, contacts, places, trips, events, messages, sos, locations, outings, watchers, calls] = await Promise.all([
        rows<Profile>(supabase.from('profiles').select('*').eq('family_id', familyId).order('created_at')),
        rows<Controls>(supabase.from('controls').select('*')),
        rows<Contact>(supabase.from('contacts').select('*').order('sort')),
        rows<Place>(supabase.from('places').select('*').order('name')),
        rows<Trip>(supabase.from('trips').select('*').eq('status', 'active')),
        rows<Ev>(supabase.rpc('latest_events')), rows<Msg>(recent('messages', 200)),
        rows<Sos>(supabase.from('sos').select('*').in('status', ['active', 'acked'])),
        rows<Loc>(supabase.rpc('latest_locations')),
        rows<Outing>(supabase.from('outings').select('*').eq('status', 'out')),
        rows<Watcher>(supabase.from('watchers').select('*')),
        rows<Call>(supabase.rpc('my_calls')).catch(() => []),
      ]);
      if (n !== run.current) return;
      setData({ people, controls, contacts, places, trips, events, messages, sos, locations, outings, watchers, calls });
      setError(false); setLoaded(true);
    } catch (e) { console.warn('load', e); if (n === run.current) setError(true); }
  }, [familyId]);

  useEffect(() => {
    let channel: ReturnType<typeof supabase.channel> | null = null, timer: ReturnType<typeof setTimeout> | undefined;
    const soon = () => { clearTimeout(timer); timer = setTimeout(reload, 300); };
    const open = () => {
      if (channel) return;
      supabase.auth.startAutoRefresh();
      reload();
      channel = supabase.channel('family-' + familyId);
      for (const table of ['messages', 'events', 'trips', 'sos', 'controls', 'locations', 'profiles', 'outings', 'watchers', 'calls'])
        channel.on('postgres_changes', { event: '*', schema: 'public', table }, soon);
      channel.subscribe();
    };
    const close = () => { clearTimeout(timer); supabase.auth.stopAutoRefresh(); if (channel) supabase.removeChannel(channel); channel = null; };
    if (AppState.currentState === 'active') open();
    const s = AppState.addEventListener('change', (st) => { if (st === 'active') open(); else if (st === 'background') close(); });
    return () => { s.remove(); close(); };
  }, [familyId, reload]);
  return { data, error, loaded, reload };
}
