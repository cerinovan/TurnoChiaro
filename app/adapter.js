/* Conversione tra righe del database (Supabase) e forma usata dal motore e dall'interfaccia.
 * Condiviso tra app (browser) e servizio di pubblicazione (Deno), così entrambi validano gli stessi dati. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.TurnoAdapter = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const TABLES = ['stores', 'employees', 'shift_templates', 'authorizations', 'schedules', 'shifts'];

  /** Legge tutti i dati di un'azienda con un client Supabase (le regole RLS limitano a ciò che l'utente può vedere). */
  async function fetchCompany(client, companyId) {
    const one = (t, q) => q.then(r => { if (r.error) throw new Error(t + ': ' + r.error.message); return r.data; });
    const [company, ...rest] = await Promise.all([
      one('companies', client.from('companies').select('*').eq('id', companyId).single()),
      ...TABLES.map(t => one(t, client.from(t).select('*').eq('company_id', companyId))),
      one('audit', client.from('audit').select('*').eq('company_id', companyId).order('at', { ascending: false }).limit(100))
    ]);
    const rows = { company };
    TABLES.forEach((t, i) => { rows[t] = rest[i]; });
    rows.audit = rest[TABLES.length];
    return rows;
  }

  // Compresenza: overlap_days = { 0..6: sì/no per giorno della settimana, dates: { 'aaaa-mm-gg': sì/no } }.
  const weekOv = o => Object.fromEntries(Object.entries(o || {}).filter(([k]) => k !== 'dates'));
  const shiftFromRow = r => ({ id: r.id, empId: r.employee_id, storeId: r.store_id, date: r.date, templateId: r.template_id,
    start: r.start_min, end: r.end_min, kind: r.kind, locked: r.locked, forced: !!r.forced });
  const shiftToJson = s => ({ id: s.id, empId: s.empId, storeId: s.storeId, date: s.date, templateId: s.templateId,
    start: s.start, end: s.end, kind: s.kind, locked: !!s.locked, forced: !!s.forced });
  const fmtAt = t => t ? new Date(t).toLocaleString('it-IT', { dateStyle: 'short', timeStyle: 'short' }) : '';

  function toCompany(rows) {
    const c = rows.company;
    const emps = rows.employees.map(r => ({ id: r.id, code: r.code, firstName: r.first_name, lastName: r.last_name, baseStoreId: r.base_store_id,
      role: r.role, active: r.active, color: r.color || '', monthHours: r.month_hours && typeof r.month_hours === 'object' && !Array.isArray(r.month_hours) ? r.month_hours : {}, absences: Array.isArray(r.absences) ? r.absences : [], preferences: r.preferences && typeof r.preferences === 'object' && !Array.isArray(r.preferences) ? r.preferences : {}, email: r.email || '', accessRole: r.access_role || '', profile: r.profile || {}, availability: r.availability || {}, weeks: r.weeks || {}, limits: r.limits || {} }));
    const name = id => { const e = emps.find(x => x.id === id); return e ? e.firstName + ' ' + e.lastName : ''; };
    const byWeek = {};
    rows.schedules.forEach(s => { (byWeek[s.week_start] = byWeek[s.week_start] || []).push(s); });
    const plans = {};
    Object.entries(byWeek).forEach(([week, list]) => {
      list.sort((a, b) => b.version - a.version);
      const cur = list.find(s => s.status === 'bozza') || list.find(s => s.status === 'pubblicato') || list[0];
      plans[week] = {
        scheduleId: cur.id, version: cur.version, status: cur.status === 'bozza' ? 'bozza' : 'pubblicato',
        algo: cur.algorithm || '', maxVersion: list[0].version, pubStores: cur.status !== 'bozza' ? cur.published_stores || null : null,
        provisional: cur.status !== 'bozza' && !!cur.provisional,
        pubFrom: cur.status !== 'bozza' ? cur.published_from || null : null, pubTo: cur.status !== 'bozza' ? cur.published_to || null : null,
        shifts: rows.shifts.filter(x => x.schedule_id === cur.id).map(shiftFromRow),
        versions: list.filter(s => s.status !== 'bozza').map(s => ({ n: s.version, state: s.status, at: fmtAt(s.published_at), by: s.published_by_name || '',
          shifts: rows.shifts.filter(x => x.schedule_id === s.id).length, summary: s.summary, stores: s.published_stores || null, from: s.published_from || null, to: s.published_to || null, provisional: !!s.provisional, forced: s.forced_reason || '' }))
      };
      // Per ogni negozio, la versione pubblicata più recente che lo comprende.
      const pub = list.filter(s => s.status !== 'bozza' && s.published_at).sort((a, b) => (a.published_at < b.published_at ? 1 : -1));
      plans[week].pubByStore = {};
      // pubByStore[negozio][giorno] = versione pubblicata che vale per quel giorno.
      const days = Array.from({ length: 7 }, (_, i) => { const d = new Date(week + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + i); return d.toISOString().slice(0, 10); });
      rows.stores.forEach(st => days.forEach(day => {
        const v = pub.find(s => (!s.published_stores || s.published_stores.includes(st.id)) && (!s.published_from || day >= s.published_from) && (!s.published_to || day <= s.published_to));
        if (v) (plans[week].pubByStore[st.id] = plans[week].pubByStore[st.id] || {})[day] = v.version;
      }));
    });
    return {
      id: c.id, name: c.name, legalName: c.legal_name, code: c.code, timezone: c.timezone, status: c.status, settings: c.settings,
      templates: rows.shift_templates.map(r => ({ id: r.id, storeId: r.store_id, name: r.name, start: r.start_min, end: r.end_min, type: r.type,
        enabled: r.enabled, enabledBy: r.enabled_by || '', enabledAt: fmtAt(r.enabled_at) })),
      stores: rows.stores.map(r => ({ id: r.id, code: r.code, name: r.name, address: r.address, active: r.active, opening: r.opening || {},
        exceptions: r.exceptions || {}, overlapDays: weekOv(r.overlap_days), overlapDates: (r.overlap_days || {}).dates || {}, monthBudgets: r.month_budgets && typeof r.month_budgets === 'object' && !Array.isArray(r.month_budgets) ? r.month_budgets : {}, templateIds: r.template_ids, staffPerSlot: r.staff_per_slot })),
      employees: emps,
      authorizations: rows.authorizations.slice().sort((a, b) => (a.approved_at < b.approved_at ? -1 : 1)).map(r => ({ id: r.id, empId: r.employee_id, empName: name(r.employee_id), weekKey: r.week_start,
        status: r.status, exceptionType: r.exception_type, targetMinutes: r.target_minutes, templateIds: r.template_ids || [], reason: r.reason,
        by: r.approved_by_name, at: fmtAt(r.approved_at) })),
      audit: rows.audit.map(r => ({ at: fmtAt(r.at), by: r.actor, action: r.action })),
      plans
    };
  }

  /** Turni pubblicati come li vede un dipendente (risposta di published_roster): solo lettura, niente dati personali degli altri. */
  function toRoster(j) {
    const c = j.company, plans = {};
    (j.schedules || []).forEach(s => {
      plans[s.week_start] = { status: 'pubblicato', version: s.version, publishedAt: fmtAt(s.published_at), versions: [], provisional: !!s.provisional,
        open: (s.open || []).map(o => ({ storeId: o.store_id, date: o.date, templateId: o.template_id, start: o.start_min, end: o.end_min, overlap: !!o.overlap })),
        shifts: (s.shifts || []).map((x, i) => ({ id: s.week_start + '-' + i, empId: x.employee_id, storeId: x.store_id, date: x.date,
          templateId: x.template_id, start: x.start_min, end: x.end_min, kind: x.kind, locked: false })) };
    });
    return {
      id: c.id, name: c.name, status: c.status, settings: c.settings || {}, readOnly: true, me: j.me || null,
      templates: (j.templates || []).map(r => ({ id: r.id, storeId: r.store_id, name: r.name, start: r.start_min, end: r.end_min, type: r.type, enabled: r.enabled })),
      stores: (j.stores || []).map(r => ({ id: r.id, code: r.code, name: r.name, address: '', active: r.active, opening: r.opening || {},
        exceptions: r.exceptions || {}, overlapDays: weekOv(r.overlap_days), overlapDates: (r.overlap_days || {}).dates || {}, templateIds: r.template_ids, staffPerSlot: r.staff_per_slot })),
      employees: (j.employees || []).map(r => ({ id: r.id, code: '', firstName: r.first_name, lastName: r.last_name || '', baseStoreId: r.base_store_id,
        role: '', active: r.active, color: r.color || '', profile: {}, availability: {}, weeks: {}, limits: {} })),
      authorizations: [], audit: [], plans
    };
  }

  // Righe scrivibili dal client (solo i campi che l'utente può impostare).
  const companyRow = c => ({ id: c.id, name: c.name, legal_name: c.legalName || '', code: c.code || '', timezone: c.timezone, settings: c.settings });
  const storeRow = (cid, s) => ({ id: s.id, company_id: cid, code: s.code, name: s.name, address: s.address || '', active: s.active !== false,
    opening: s.opening || {}, exceptions: s.exceptions || {}, overlap_days: Object.assign({}, weekOv(s.overlapDays), Object.keys(s.overlapDates || {}).length ? { dates: s.overlapDates } : {}), template_ids: s.templateIds || null, staff_per_slot: s.staffPerSlot || null, month_budgets: s.monthBudgets && typeof s.monthBudgets === 'object' ? s.monthBudgets : {} });
  const employeeRow = (cid, e) => ({ id: e.id, company_id: cid, code: e.code, first_name: e.firstName, last_name: e.lastName || '',
    base_store_id: e.baseStoreId || null, role: e.role || '', color: /^#[0-9a-f]{6}$/i.test(e.color || '') ? e.color : null, active: e.active !== false, email: (e.email || '').trim().toLowerCase() || null, access_role: e.accessRole || null, profile: e.profile || {}, availability: e.availability || {},
    weeks: e.weeks || {}, month_hours: e.monthHours && typeof e.monthHours === 'object' ? e.monthHours : {}, limits: e.limits || {}, absences: Array.isArray(e.absences) ? e.absences : [], preferences: e.preferences && typeof e.preferences === 'object' && !Array.isArray(e.preferences) ? e.preferences : {} });
  const templateRow = (cid, t) => ({ id: t.id, company_id: cid, store_id: t.storeId || null, name: t.name, start_min: t.start, end_min: t.end,
    type: t.type, enabled: t.enabled, enabled_by: t.enabledBy || null });
  const authorizationRow = (cid, a) => ({ id: a.id, company_id: cid, employee_id: a.empId, week_start: a.weekKey, exception_type: a.exceptionType || 'turno parziale',
    target_minutes: a.targetMinutes, template_ids: a.templateIds || [], reason: a.reason, approved_by_name: a.by || '', status: a.status || 'approvata' });

  return { fetchCompany, toCompany, toRoster, shiftFromRow, shiftToJson, companyRow, storeRow, employeeRow, templateRow, authorizationRow };
});
