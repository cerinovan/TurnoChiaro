// Servizio di pubblicazione: l'unico modo per pubblicare un piano.
// 1. verifica l'utente e il suo ruolo nell'azienda (con il suo token: valgono le regole RLS);
// 2. ricarica i dati dal database e li valida con lo stesso motore dell'app;
// 3. se non ci sono conflitti rigidi, pubblica con finalize_publish (riservata al servizio).
// I file in ../_shared sono copiati da app/ prima del deploy (vedi scripts/prepare-functions.sh).
import { createClient } from 'npm:@supabase/supabase-js@2.45.4';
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
    const { companyId, scheduleId, storeIds } = await req.json();
    const url = Deno.env.get('SUPABASE_URL')!;
    const asUser = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, {
      global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } }
    });
    const { data: { user } } = await asUser.auth.getUser();
    if (!user) return reply(401, { error: 'Accesso richiesto' });

    const { data: m } = await asUser.from('memberships').select('role')
      .eq('company_id', companyId).eq('user_id', user.id).eq('active', true).maybeSingle();
    if (!m) return reply(404, { error: 'Non trovato' }); // non rivela l'esistenza di altre aziende

    const rows = await A.fetchCompany(asUser, companyId);
    const sched = rows.schedules.find((s: { id: string }) => s.id === scheduleId);
    if (!sched) return reply(404, { error: 'Non trovato' });
    if (sched.status !== 'bozza') return reply(409, { error: 'Solo una bozza può essere pubblicata' });
    if (rows.company.status !== 'attiva') return reply(409, { error: 'Azienda non attiva: sola lettura' });

    const company = A.toCompany(rows);
    // Pubblicazione di alcuni negozi soltanto: i negozi devono essere di questa azienda.
    const scope: string[] | null = Array.isArray(storeIds) && storeIds.length ? storeIds : null;
    if (scope && scope.some(id => !company.stores.some((st: { id: string }) => st.id === id))) return reply(404, { error: 'Non trovato' });
    const input = E.resolveInput(company, sched.week_start);
    const shifts = rows.shifts.filter((s: { schedule_id: string }) => s.schedule_id === scheduleId).map(A.shiftFromRow);
    const issues = E.validate(input, shifts, { storeIds: scope });
    const blocking = issues.filter((i: { level: string }) => i.level === 'bloccante');
    if (blocking.length) return reply(422, { error: 'Conflitti rigidi non risolti', issues: blocking });

    const service = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
    const { error } = await service.rpc('finalize_publish', {
      p_schedule: scheduleId, p_user: user.id, p_user_name: user.email ?? '',
      p_snapshot: { settings: company.settings, templates: company.templates, stores: company.stores, employees: company.employees, authorizations: company.authorizations },
      p_summary: E.summary(input, shifts), p_stores: scope
    });
    if (error) return reply(409, { error: error.message });
    return reply(200, { ok: true, version: sched.version });
  } catch (err) {
    return reply(500, { error: (err as Error).message });
  }
});
