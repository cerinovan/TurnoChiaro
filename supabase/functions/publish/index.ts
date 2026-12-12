// Servizio di pubblicazione: l'unico modo per pubblicare un piano.
// 1. verifica l'utente e il suo ruolo nell'azienda (con il suo token: valgono le regole RLS);
// 2. ricarica i dati dal database e li valida con lo stesso motore dell'app;
// 3. pubblica con finalize_publish (riservata al servizio):
//    - nessun problema bloccante: pubblicazione normale;
//    - solo lacune (turni scoperti, ore da completare): serve `provisional: true`; la pubblicazione è «provvisoria»
//      e le colleghe vedono l'avviso. La può fare un pianificatore o un amministratore;
//    - errori veri (sovrapposizioni, indisponibilità, limiti…): solo un amministratore, con `force: true` e una motivazione.
// I file in ../_shared sono copiati da app/ prima del deploy (vedi scripts/prepare-functions.sh).
import { createClient } from 'npm:@supabase/supabase-js@2.45.4';
import { sendPending } from '../_lib/push.ts';
import '../_shared/engine.js';
import '../_shared/adapter.js';

// deno-lint-ignore no-explicit-any
const g = globalThis as any;
const E = g.TurnoEngine, A = g.TurnoAdapter;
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
    // Una o più settimane (pubblicazione mensile: tutte le settimane del mese), eventualmente solo alcuni
    // negozi (storeIds) e alcuni giorni (from / to, AAAA-MM-GG). Prima si controlla tutto, poi si pubblica.
    const body = await req.json();
    const { companyId, storeIds } = body;
    const ids: string[] = Array.isArray(body.scheduleIds) ? body.scheduleIds : body.scheduleId ? [body.scheduleId] : [];
    const day = /^\d{4}-\d{2}-\d{2}$/;
    const from: string | null = typeof body.from === 'string' && day.test(body.from) ? body.from : null;
    const to: string | null = typeof body.to === 'string' && day.test(body.to) ? body.to : null;
    if (!ids.length) return reply(400, { error: 'Nessuna settimana da pubblicare' });
    const url = Deno.env.get('SUPABASE_URL')!;
    const asUser = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, {
      global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } }
    });
    const { data: { user } } = await asUser.auth.getUser();
    if (!user) return reply(401, { error: 'Accesso richiesto' });

    const reason = typeof body.reason === 'string' ? body.reason.trim() : '';
    const { data: m } = await asUser.from('memberships').select('role')
      .eq('company_id', companyId).eq('user_id', user.id).eq('active', true).maybeSingle();
    if (!m || m.role === 'dipendente') return reply(404, { error: 'Non trovato' }); // non rivela l'esistenza di altre aziende

    const rows = await A.fetchCompany(asUser, companyId);
    if (rows.company.status !== 'attiva') return reply(409, { error: 'Azienda non attiva: sola lettura' });
    const company = A.toCompany(rows);
    const scope: string[] | null = Array.isArray(storeIds) && storeIds.length ? storeIds : null;
    if (scope && scope.some(id => !company.stores.some((st: { id: string }) => st.id === id))) return reply(404, { error: 'Non trovato' });

    // deno-lint-ignore no-explicit-any
    const jobs: any[] = [];
    // deno-lint-ignore no-explicit-any
    const blocking: any[] = [];
    for (const id of ids) {
      const sched = rows.schedules.find((s: { id: string }) => s.id === id);
      if (!sched) return reply(404, { error: 'Non trovato' });
      if (sched.status !== 'bozza') return reply(409, { error: 'Solo una bozza può essere pubblicata' });
      const input = E.resolveInput(company, sched.week_start);
      const shifts = rows.shifts.filter((s: { schedule_id: string }) => s.schedule_id === id).map(A.shiftFromRow);
      const issues = E.validate(input, shifts, { storeIds: scope, from, to });
      const jobBlocking = issues.filter((i: { level: string }) => i.level === 'bloccante');
      blocking.push(...jobBlocking);
      jobs.push({ sched, input, shifts, open: E.openSlots(input, jobBlocking) });
    }
    // deno-lint-ignore no-explicit-any
    const errs = blocking.filter((i: any) => !E.isGap(i)), gaps = blocking.filter((i: any) => E.isGap(i));
    if (errs.length && !(body.force === true && m.role === 'amministratore' && reason))
      return reply(422, { error: 'Conflitti rigidi non risolti', issues: errs.concat(gaps), errors: errs.length, gaps: gaps.length });
    if (!errs.length && gaps.length && body.provisional !== true)
      return reply(422, { error: 'Orario incompleto: confermare la pubblicazione provvisoria', issues: gaps, errors: 0, gaps: gaps.length });
    const provisional = blocking.length > 0;

    const service = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
    // Un solo avviso per persona anche se si pubblicano più settimane insieme: stessa «batch».
    const batch = crypto.randomUUID();
    for (const j of jobs) {
      const { error } = await service.rpc('finalize_publish', {
        p_schedule: j.sched.id, p_user: user.id, p_user_name: user.email ?? '',
        p_snapshot: { settings: company.settings, templates: company.templates, stores: company.stores, employees: company.employees, authorizations: company.authorizations },
        p_summary: E.summary(j.input, j.shifts), p_stores: scope, p_from: from, p_to: to,
        p_provisional: provisional, p_open: provisional ? j.open : [], p_forced_reason: errs.length ? reason : null,
        p_notify: body.notify !== false, p_batch: batch
      });
      if (error) return reply(409, { error: error.message });
    }
    // Notifiche sul telefono per gli avvisi appena creati (un errore qui non annulla la pubblicazione).
    if (body.notify !== false) { try { await sendPending(service); } catch (_e) { /* si riprova al prossimo invio */ } }
    return reply(200, { ok: true, versions: jobs.map(j => j.sched.version) });
  } catch (err) {
    return reply(500, { error: (err as Error).message });
  }
});
