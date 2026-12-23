// Sends queued notifications: Expo push to phones, SMS (Twilio) to emergency contacts.
import { createClient } from 'npm:@supabase/supabase-js@2';

const env = (k: string) => Deno.env.get(k) ?? '';
const db = createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'));
type Row = { id: number; token: string | null; phone: string | null; title: string; body: string; kind: string; urgent: boolean };

async function sendPush(rows: Row[]): Promise<number[]> {
  const messages = rows.flatMap((r) => {
    // Tells the child's phone to send a waiting SMS from its SIM. Nothing is shown.
    if (r.kind === 'sms') return [{ to: r.token, priority: 'high', data: { kind: 'sms' }, _contentAvailable: true }];
    const base = { to: r.token, priority: r.urgent ? 'high' : 'normal', data: { kind: r.kind } };
    const shown = { ...base, title: r.title, body: r.body, sound: 'default', channelId: r.urgent ? 'urgent' : 'normal' };
    // The second, data-only message wakes the child's app so it can answer with a location.
    return r.kind === 'ask' || r.kind === 'controls' ? [shown, { ...base, priority: 'high', _contentAvailable: true }] : [shown];
  });
  for (let i = 0; i < messages.length; i += 100) {
    const res = await fetch('https://exp.host/--/api/v2/push/send', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(messages.slice(i, i + 100)),
    });
    if (!res.ok) return rows.map((r) => r.id);
  }
  return [];
}

async function sendSms(r: Row): Promise<boolean> {
  if (!env('TWILIO_SID')) { console.error('SMS not configured, contact was NOT alerted', r.id); return false; }
  const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${env('TWILIO_SID')}/Messages.json`, {
    method: 'POST',
    headers: { Authorization: 'Basic ' + btoa(`${env('TWILIO_SID')}:${env('TWILIO_TOKEN')}`), 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ To: r.phone!, From: env('TWILIO_FROM'), Body: r.body }),
  });
  if (!res.ok) console.error('SMS failed', r.id, res.status);
  return res.ok;
}

Deno.serve(async (req) => {
  if (!env('PUSH_SECRET') || req.headers.get('x-push-secret') !== env('PUSH_SECRET')) return new Response('no', { status: 401 });
  const { data, error } = await db.rpc('claim_notifications');
  if (error) return new Response(error.message, { status: 500 });
  const rows = (data ?? []) as Row[];
  const push = rows.filter((r) => r.token), sms = rows.filter((r) => r.phone);
  const failed = push.length ? await sendPush(push).catch(() => push.map((r) => r.id)) : [];
  for (const r of sms) if (!(await sendSms(r).catch(() => false))) failed.push(r.id);
  if (failed.length) await db.rpc('retry_notifications', { p_ids: failed });
  return Response.json({ sent: rows.length - failed.length, failed: failed.length });
});
