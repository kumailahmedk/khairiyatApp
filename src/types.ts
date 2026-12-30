export type Profile = {
  id: string;
  family_id: string | null;
  name: string;
  role: 'parent' | 'child' | 'helper';
  birth_year: number | null;
  battery: number | null;
  permissions_ok: boolean;
  sms_ok?: boolean;
  crash_ok?: boolean | null;
  lang?: 'en' | 'ur' | 'ro';
  phone?: string | null;
  last_seen: string;
};
export type Call = {
  id: string;
  from_id: string;
  to_id: string;
  status: 'ringing' | 'active' | 'declined' | 'missed' | 'ended';
  offer: string;
  answer: string | null;
  video: boolean; // the caller is sending their camera, one way, with the sound
  at: string;
};
export type Controls = {
  child_id: string;
  location_on: boolean;
  crash_level: number;
  crash_always?: boolean;
  late_alerts: boolean;
  location_always?: boolean;
  locate_at?: string | null;
};
export type Contact = { id: string; child_id: string; name: string; phone: string; sort: number };
export type Place = { id: string; name: string; lat: number; lng: number; radius: number };
export type SavedLocation = {
  id: string;
  user_id: string;
  lat: number;
  lng: number;
  accuracy: number | null;
  reason: 'trip' | 'ask' | 'sos' | 'always';
  at: string;
};
export type Trip = {
  id: string;
  user_id: string;
  destination: string;
  started_at: string;
  eta: string;
  status: string;
};
export type Watcher = { child_id: string; watcher_id: string };
export type Outing = { id: string; user_id: string; place: string; back_at: string; status: string };
export type FamilyEvent = { id: number; user_id: string; kind: string; detail: string | null; at: string };
export type Message = {
  id: string;
  from_id: string;
  to_id: string | null;
  kind: 'text' | 'ask';
  body: string;
  at: string;
};
export type SosAlert = {
  id: string;
  user_id: string;
  kind: 'manual' | 'crash';
  status: 'pending' | 'active' | 'acked' | 'closed';
  peak_g: number | null;
  lat: number | null;
  lng: number | null;
  fire_at: string;
  acked_by: string | null;
  voice_at?: string | null;
  video_at?: string | null;
  silent?: boolean;
};
