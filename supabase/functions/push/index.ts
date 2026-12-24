// Sends queued notifications: Expo push to phones, WhatsApp and SMS (Twilio) to emergency contacts.
import { createClient } from 'npm:@supabase/supabase-js@2';

const env = (k: string) => Deno.env.get(k) ?? '';
const db = createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'));
type Row = { id: number; token: string | null; phone: string | null; title: string; body: string; kind: string; urgent: boolean };

async function sendPush(rows: Row[]): Promise<number[]> {
  const messages = rows.flatMap((r) => {
    // Only wakes the child's phone, to send a waiting SMS from its SIM or its location. Nothing is shown.
    if (r.kind === 'sms' || r.kind === 'locate') return [{ to: r.token, priority: 'high', data: { kind: r.kind }, _contentAvailable: true }];
    const base = { to: r.token, priority: r.urgent ? 'high' : 'normal', data: { kind: r.kind } };
    // An alert sounds the siren, a call rings. The sounds and channels are in the app.
    const [sound, channelId] = r.kind === 'alarm' ? ['siren.wav', 'alarm'] : r.kind === 'call' ? ['ring.wav', 'call'] : ['default', r.urgent ? 'urgent' : 'normal'];
    const shown = { ...base, title: r.title, body: r.body, sound, channelId, ...(r.kind === 'call' && { ttl: 45 }) };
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

// WhatsApp lets a business write first only with an approved template. Ours has one variable: the alert text.
async function sendWhatsApp(r: Row): Promise<boolean> {
  const res = await fetch(`https://graph.facebook.com/${env('WHATSAPP_VERSION') || 'v26.0'}/${env('WHATSAPP_PHONE_ID')}/messages`, {
    method: 'POST', headers: { Authorization: `Bearer ${env('WHATSAPP_TOKEN')}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      messaging_product: 'whatsapp', to: r.phone!.replace('+', ''), type: 'template',
      template: { name: env('WHATSAPP_TEMPLATE') || 'emergency_alert', language: { code: env('WHATSAPP_LANG') || 'en' },
        components: [{ type: 'body', parameters: [{ type: 'text', text: r.body.replace(/\s+/g, ' ') }] }] },
    }),
  });
  if (!res.ok) console.error('WhatsApp failed', r.id, res.status, (await res.text()).slice(0, 300));
  return res.ok;
}

Deno.serve(async (req) => {
  if (!env('PUSH_SECRET') || req.headers.get('x-push-secret') !== env('PUSH_SECRET')) return new Response('no', { status: 401 });
  const { data, error } = await db.rpc('claim_notifications');
  if (error) return new Response(error.message, { status: 500 });
  const rows = (data ?? []) as Row[];
  const push = rows.filter((r) => r.token), sms = rows.filter((r) => r.phone && r.kind !== 'whatsapp');
  const wa = env('WHATSAPP_TOKEN') ? rows.filter((r) => r.kind === 'whatsapp') : [];
  const failed = push.length ? await sendPush(push).catch(() => push.map((r) => r.id)) : [];
  await Promise.all(wa.map(async (r) => { if (!(await sendWhatsApp(r).catch(() => false))) failed.push(r.id); }));
  for (const r of sms) if (!(await sendSms(r).catch(() => false))) failed.push(r.id);
  if (failed.length) await db.rpc('retry_notifications', { p_ids: failed });
  return Response.json({ sent: rows.length - failed.length, failed: failed.length });
});
