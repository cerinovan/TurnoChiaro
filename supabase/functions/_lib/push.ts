// Invio delle notifiche sul telefono (Web Push). Usato dal servizio «push» e da quello di pubblicazione.
// Le chiavi VAPID si creano da sole la prima volta e restano nella tabella push_keys, leggibile solo dal servizio.
// deno-lint-ignore-file no-explicit-any
import webpush from 'npm:web-push@3.6.7';

// Indirizzo pubblico del sito: serve solo a identificare chi invia (richiesto dallo standard VAPID).
export const SITE = 'https://turnochiaro.enrico-vanoni.workers.dev';

export async function vapidKeys(service: any): Promise<{ publicKey: string; privateKey: string }> {
  const read = async () => {
    const { data } = await service.from('push_keys').select('public_key, private_key').eq('id', true).maybeSingle();
    return data ? { publicKey: data.public_key as string, privateKey: data.private_key as string } : null;
  };
  const have = await read();
  if (have) return have;
  const k = webpush.generateVAPIDKeys();
  const { error } = await service.from('push_keys').insert({ id: true, public_key: k.publicKey, private_key: k.privateKey });
  if (error) { const again = await read(); if (again) return again; throw new Error(error.message); }
  return k;
}

const VIEW: Record<string, string> = { 'orari-pubblicati': 'month', 'orari-aggiornati': 'month', 'richiesta-nuova': 'requests', 'richiesta-decisa': 'requests' };

async function deliver(service: any, subs: any[], payload: string): Promise<number> {
  let sent = 0;
  await Promise.all(subs.map(async (s) => {
    try {
      await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, { TTL: 86400, urgency: 'normal' });
      sent++;
      await service.from('push_subscriptions').update({ last_ok: new Date().toISOString() }).eq('id', s.id);
    } catch (e) {
      const code = (e as { statusCode?: number }).statusCode;
      if (code === 404 || code === 410) await service.from('push_subscriptions').delete().eq('id', s.id); // dispositivo non più valido
    }
  }));
  return sent;
}

/** Invia gli avvisi recenti non ancora inviati (ognuno una volta sola) ai dispositivi di chi li deve ricevere. */
export async function sendPending(service: any): Promise<{ sent: number }> {
  const { data: rows, error } = await service.rpc('claim_push_notifications', { p_minutes: 15 });
  if (error || !rows || !rows.length) return { sent: 0 };
  const keys = await vapidKeys(service);
  webpush.setVapidDetails(SITE, keys.publicKey, keys.privateKey);
  const users = [...new Set(rows.map((r: any) => r.user_id))];
  const { data: subs } = await service.from('push_subscriptions').select('id, user_id, endpoint, p256dh, auth').in('user_id', users);
  let sent = 0;
  for (const n of rows) {
    const mine = (subs || []).filter((s: any) => s.user_id === n.user_id);
    if (!mine.length) continue;
    const month = n.ref && Array.isArray(n.ref.months) && n.ref.months[0] ? `&m=${encodeURIComponent(n.ref.months[0])}` : n.ref && n.ref.week ? `&w=${encodeURIComponent(n.ref.week)}` : '';
    const payload = JSON.stringify({ title: n.title, body: n.body, tag: n.id, url: `./?go=${VIEW[n.kind] || 'month'}${VIEW[n.kind] === 'requests' ? '' : month}` });
    sent += await deliver(service, mine, payload);
  }
  return { sent };
}

/** Notifica di prova ai dispositivi di un utente. */
export async function sendTest(service: any, userId: string): Promise<{ sent: number; devices: number }> {
  const keys = await vapidKeys(service);
  webpush.setVapidDetails(SITE, keys.publicKey, keys.privateKey);
  const { data: subs } = await service.from('push_subscriptions').select('id, endpoint, p256dh, auth').eq('user_id', userId);
  const payload = JSON.stringify({ title: 'Notifica di prova', body: 'Funziona: riceverai qui gli avvisi di Turnochiaro.', tag: 'prova', url: './' });
  return { sent: await deliver(service, subs || [], payload), devices: (subs || []).length };
}
