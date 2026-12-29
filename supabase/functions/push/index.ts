// Sends queued notifications: Expo push to phones, WhatsApp and SMS (Twilio) to emergency contacts.
import { createClient } from 'npm:@supabase/supabase-js@2';

const readEnv = (name: string) => Deno.env.get(name) ?? '';
const database = createClient(readEnv('SUPABASE_URL'), readEnv('SUPABASE_SERVICE_ROLE_KEY'));
type QueuedNotification = {
  id: number;
  user_id: string;
  token: string | null;
  phone: string | null;
  title: string;
  body: string;
  kind: string;
  urgent: boolean;
  rings: boolean;
  // A parent's Home Screen page on iPhone, set only when they added it and allowed notifications (see 024).
  web_endpoint: string | null;
  web_p256dh: string | null;
  web_auth: string | null;
};

async function sendPush(rows: QueuedNotification[], sentTickets: Map<string, number>): Promise<number[]> {
  const messagesFor = (notification: QueuedNotification) => {
    // Only wakes the child's phone, to send a waiting SMS from its SIM or its location. Nothing is shown.
    if (notification.kind === 'sms' || notification.kind === 'locate' || notification.kind === 'call_end')
      return [
        {
          to: notification.token,
          priority: 'high',
          data: { kind: notification.kind },
          _contentAvailable: true,
        },
      ];
    // A newer Android app rings by itself, also when it is closed. Without a visible title the message reaches it at once.
    if (notification.rings && (notification.kind === 'alarm' || notification.kind === 'call'))
      return [
        {
          to: notification.token,
          priority: 'high',
          ttl: notification.kind === 'call' ? 60 : 3600,
          data: { kind: notification.kind, title: notification.title, body: notification.body },
          _contentAvailable: true,
        },
      ];
    const base = {
      to: notification.token,
      priority: notification.urgent ? 'high' : 'normal',
      data: { kind: notification.kind },
    };
    // An alert sounds the siren, a call rings. The sounds and channels are in the app.
    const [sound, channelId] =
      notification.kind === 'alarm'
        ? ['siren.wav', 'alarm']
        : notification.kind === 'call'
          ? ['ring.wav', 'call']
          : ['default', notification.urgent ? 'urgent' : 'normal'];
    const shown = {
      ...base,
      title: notification.title,
      body: notification.body,
      sound,
      channelId,
      ...(notification.kind === 'call' && { ttl: 60 }),
    };
    // The second, data-only message wakes the child's app so it can answer with a location.
    return notification.kind === 'ask' || notification.kind === 'controls'
      ? [shown, { ...base, priority: 'high', _contentAvailable: true }]
      : [shown];
  };
  const messages = rows.flatMap((notification) =>
    messagesFor(notification).map((message) => ({ id: notification.id, message })),
  );
  for (let index = 0; index < messages.length; index += 100) {
    const part = messages.slice(index, index + 100);
    const response = await fetch('https://exp.host/--/api/v2/push/send', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(part.map(({ message }) => message)),
    });
    if (!response.ok) return rows.map((notification) => notification.id);
    // Expo answers 200 even when one phone cannot be reached, for example without a Firebase key.
    const { data: tickets = [] } = await response.json().catch(() => ({}));
    for (const [position, ticket] of (tickets as Ticket[]).entries()) {
      const { id } = part[position];
      if (ticket.status === 'error') await noteProblem(id, ticket);
      else if (ticket.id) sentTickets.set(ticket.id, id);
    }
  }
  return [];
}

type Ticket = { status: string; id?: string; message?: string; details?: { error?: string } };
const noteProblem = async (id: number, ticket: Ticket) => {
  const problem = `${ticket.details?.error ?? 'refused'}: ${ticket.message ?? ''}`;
  console.error('push refused', problem);
  await database.rpc('note_problem', { p_id: id, p_problem: problem });
};
/** Some reasons, such as a wrong Firebase key, are known only seconds later. Asked last, so nothing waits for it. */
async function checkReceipts(sentTickets: Map<string, number>) {
  if (!sentTickets.size) return;
  await new Promise((resolve) => setTimeout(resolve, 5000));
  const response = await fetch('https://exp.host/--/api/v2/push/getReceipts', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ids: [...sentTickets.keys()].slice(0, 300) }),
  });
  const { data: receipts = {} } = await response.json();
  for (const [ticketId, receipt] of Object.entries(receipts as Record<string, Ticket>))
    if (receipt.status === 'error') await noteProblem(sentTickets.get(ticketId)!, receipt);
}

// Push to a parent's Home Screen page on iPhone, the free way to reach the app when it is swiped away. The library
// is loaded here, inside a try, and not at the top: if it ever fails to load, only web push is skipped and the
// phones and emergency contacts are still alerted. Silent, data-only kinds carry no message, so they are left out.
const SILENT_KINDS = new Set(['sms', 'locate', 'call_end']);
async function sendWebPush(rows: QueuedNotification[]) {
  const publicKey = readEnv('VAPID_PUBLIC');
  const privateKey = readEnv('VAPID_PRIVATE');
  if (!publicKey || !privateKey) return; // web push is not set up on this project
  let webpush;
  try {
    webpush = (await import('npm:web-push@3.6.7')).default;
    webpush.setVapidDetails(readEnv('VAPID_SUBJECT') || 'mailto:help@khairiyat.app', publicKey, privateKey);
  } catch (error) {
    console.error('web-push load failed', error);
    return;
  }
  await Promise.all(
    rows.map(async (notification) => {
      if (SILENT_KINDS.has(notification.kind)) return;
      const subscription = {
        endpoint: notification.web_endpoint!,
        keys: { p256dh: notification.web_p256dh!, auth: notification.web_auth! },
      };
      const payload = JSON.stringify({
        title: notification.title,
        body: notification.body,
        kind: notification.kind,
      });
      try {
        await webpush.sendNotification(subscription, payload, {
          TTL: notification.kind === 'call' ? 60 : 3600,
          urgency: notification.urgent ? 'high' : 'normal',
        });
      } catch (error) {
        const status = (error as { statusCode?: number }).statusCode;
        // 404/410 mean Apple has forgotten this subscription: drop it so it is not tried again.
        if (status === 404 || status === 410)
          await database.rpc('web_push_dead', { p_endpoint: notification.web_endpoint });
        else console.error('web push failed', notification.id, status, String(error).slice(0, 200));
      }
    }),
  );
}

async function sendSms(notification: QueuedNotification): Promise<boolean> {
  if (!readEnv('TWILIO_SID')) {
    console.error('SMS not configured, contact was NOT alerted', notification.id);
    return false;
  }
  const response = await fetch(
    `https://api.twilio.com/2010-04-01/Accounts/${readEnv('TWILIO_SID')}/Messages.json`,
    {
      method: 'POST',
      headers: {
        Authorization: 'Basic ' + btoa(`${readEnv('TWILIO_SID')}:${readEnv('TWILIO_TOKEN')}`),
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams({
        To: notification.phone!,
        From: readEnv('TWILIO_FROM'),
        Body: notification.body,
      }),
    },
  );
  if (!response.ok) console.error('SMS failed', notification.id, response.status);
  return response.ok;
}

// WhatsApp lets a business write first only with an approved template. Ours has one variable: the alert text.
async function sendWhatsApp(notification: QueuedNotification): Promise<boolean> {
  const response = await fetch(
    `https://graph.facebook.com/${readEnv('WHATSAPP_VERSION') || 'v26.0'}/${readEnv('WHATSAPP_PHONE_ID')}/messages`,
    {
      method: 'POST',
      headers: { Authorization: `Bearer ${readEnv('WHATSAPP_TOKEN')}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        to: notification.phone!.replace('+', ''),
        type: 'template',
        template: {
          name: readEnv('WHATSAPP_TEMPLATE') || 'emergency_alert',
          language: { code: readEnv('WHATSAPP_LANG') || 'en' },
          components: [
            { type: 'body', parameters: [{ type: 'text', text: notification.body.replace(/\s+/g, ' ') }] },
          ],
        },
      }),
    },
  );
  if (!response.ok)
    console.error('WhatsApp failed', notification.id, response.status, (await response.text()).slice(0, 300));
  return response.ok;
}

Deno.serve(async (request) => {
  if (!readEnv('PUSH_SECRET') || request.headers.get('x-push-secret') !== readEnv('PUSH_SECRET'))
    return new Response('no', { status: 401 });
  const { data, error } = await database.rpc('claim_notifications');
  if (error) return new Response(error.message, { status: 500 });
  const rows = (data ?? []) as QueuedNotification[];
  const pushRows = rows.filter((notification) => notification.token);
  const webRows = rows.filter((notification) => notification.web_endpoint);
  const smsRows = rows.filter((notification) => notification.phone && notification.kind !== 'whatsapp');
  const whatsAppRows = readEnv('WHATSAPP_TOKEN')
    ? rows.filter((notification) => notification.kind === 'whatsapp')
    : [];
  const sentTickets = new Map<string, number>();
  const failed = pushRows.length
    ? await sendPush(pushRows, sentTickets).catch(() => pushRows.map((notification) => notification.id))
    : [];
  await Promise.all(
    whatsAppRows.map(async (notification) => {
      if (!(await sendWhatsApp(notification).catch(() => false))) failed.push(notification.id);
    }),
  );
  for (const notification of smsRows)
    if (!(await sendSms(notification).catch(() => false))) failed.push(notification.id);
  if (webRows.length) await sendWebPush(webRows).catch((error) => console.error('web push batch', error));
  if (failed.length) await database.rpc('retry_notifications', { p_ids: failed });
  await checkReceipts(sentTickets).catch((error) => console.error('receipts', error));
  return Response.json({ sent: rows.length - failed.length, failed: failed.length });
});
