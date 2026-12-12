// Servizio delle notifiche sul telefono.
//  - action «key»:   restituisce la chiave pubblica (la crea la prima volta); serve al telefono per iscriversi;
//  - action «flush»: invia gli avvisi recenti non ancora inviati (si chiama dopo una richiesta o una decisione);
//  - action «test»:  manda una notifica di prova ai dispositivi di chi chiama.
// Chiunque abbia un account può chiamarlo: invia solo avvisi già creati dal database, una volta sola, ai loro destinatari.
import { createClient } from 'npm:@supabase/supabase-js@2.45.4';
import { sendPending, sendTest, vapidKeys } from '../_lib/push.ts';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS'
};
const reply = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return reply(405, { error: 'Metodo non ammesso' });
  try {
    const url = Deno.env.get('SUPABASE_URL')!;
    const asUser = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } } });
    const { data: { user } } = await asUser.auth.getUser();
    if (!user) return reply(401, { error: 'Accesso richiesto' });
    const body = await req.json().catch(() => ({}));
    const service = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
    if (body.action === 'key') return reply(200, { publicKey: (await vapidKeys(service)).publicKey });
    if (body.action === 'flush') return reply(200, await sendPending(service));
    if (body.action === 'test') return reply(200, await sendTest(service, user.id));
    return reply(400, { error: 'Azione non valida' });
  } catch (err) {
    return reply(500, { error: (err as Error).message });
  }
});
