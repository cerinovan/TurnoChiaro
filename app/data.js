/* Collegamento al database (Supabase): accesso, caricamento e salvataggio.
 * Salva solo ciò che è cambiato rispetto all'ultimo stato letto o salvato. Il server applica comunque
 * le sue regole (RLS e trigger): una modifica non permessa viene respinta e segnalata. */
(function (root) {
  'use strict';
  const A = root.TurnoAdapter;
  let client = null;
  const snaps = {};
  let queue = Promise.resolve();

  const must = r => { if (r.error) throw new Error(r.error.message); return r.data; };
  const json = v => JSON.stringify(v);

  function init(cfg) {
    client = root.supabase.createClient(cfg.supabaseUrl, cfg.supabaseAnonKey, { auth: { persistSession: true, autoRefreshToken: true } });
    return client;
  }
  async function user() { const { data } = await client.auth.getUser(); return data.user || null; }
  const signIn = (email, password) => client.auth.signInWithPassword({ email, password }).then(must);
  const signUp = (email, password) => client.auth.signUp({ email, password, options: { emailRedirectTo: location.origin + location.pathname } }).then(must);
  const resetPassword = email => client.auth.resetPasswordForEmail(email, { redirectTo: location.origin + location.pathname }).then(must);
  const updatePassword = password => client.auth.updateUser({ password }).then(must);
  const signOut = () => client.auth.signOut();
  const onAuth = fn => client.auth.onAuthStateChange((ev, session) => fn(ev, session));

  /** Aziende dell'utente con il ruolo; per un dipendente anche la persona collegata. */
  async function memberships() {
    const rows = must(await client.rpc('my_memberships'));
    return rows.map(r => ({ companyId: r.company_id, role: r.role, name: r.name, status: r.status, employeeId: r.employee_id }));
  }
  /** Solo i turni pubblicati (vista dei dipendenti e anteprima dell'amministratore). */
  const loadRoster = cid => client.rpc('published_roster', { p_company: cid }).then(must).then(A.toRoster);
  const createCompany = (name, settings, templates) => client.rpc('create_company', { p_name: name, p_settings: settings, p_templates: templates }).then(must);
  const members = cid => client.rpc('company_members', { p_company: cid }).then(must);
  /** Collega l'account alle persone che hanno la sua email (confermata). Restituisce quante. */
  const claimAccess = () => client.rpc('claim_access').then(must);
  const canCreateCompany = () => client.rpc('can_create_company').then(must);
  /** Solo aziende di prova (il server lo verifica): svuota tutto il calendario, o elimina l'azienda intera. */
  const clearTestCalendar = cid => client.rpc('clear_test_calendar', { p_company: cid }).then(must);
  /** Solo amministratore (il server lo verifica): svuota tutto il calendario, anche nell'azienda vera. */
  const clearCalendar = cid => client.rpc('clear_calendar', { p_company: cid }).then(must);
  /** Scarta tutte le bozze (pianificatore e amministratore): le versioni pubblicate restano. */
  // ---------- Richieste di ferie e permessi, avvisi ----------
  const fmtDT = x => x ? new Date(x).toLocaleString('it-IT', { dateStyle: 'short', timeStyle: 'short' }) : '';
  const leaves = cid => client.from('leave_requests').select('*').eq('company_id', cid).order('created_at', { ascending: false }).limit(300).then(must)
    .then(rows => rows.map(r => ({ id: r.id, empId: r.employee_id, from: r.from_date, to: r.to_date, kind: r.kind, note: r.note, status: r.status,
      minutes: r.minutes || 0, decidedByName: r.decided_by_name || '', decidedAt: fmtDT(r.decided_at), decisionNote: r.decision_note || '', createdAt: fmtDT(r.created_at) })));
  const requestLeave = (cid, o) => client.rpc('request_leave', { p_company: cid, p_from: o.from, p_to: o.to, p_kind: o.kind, p_note: o.note || '', p_minutes: o.minutes > 0 ? Math.round(o.minutes) : null }).then(must).then(r => { flushPush(); return r; });
  const cancelLeave = id => client.rpc('cancel_leave', { p_id: id }).then(must);
  const decideLeave = (id, approve, note) => client.rpc('decide_leave', { p_id: id, p_approve: !!approve, p_note: note || '' }).then(must).then(r => { flushPush(); return r; });
  const deleteLeave = id => client.rpc('delete_leave', { p_id: id }).then(must);
  // ---------- Registro delle ore: saldo, correzioni, chiusura del mese ----------
  const ledger = cid => Promise.all([
    client.from('hour_ledger').select('*').eq('company_id', cid).order('created_at', { ascending: true }).limit(2000).then(must),
    client.from('month_adjustments').select('*').eq('company_id', cid).then(must),
    client.from('month_closures').select('company_id, month, closed_by_name, closed_at').eq('company_id', cid).then(must)
  ]).then(([e, a, c]) => ({
    entries: e.map(r => ({ id: r.id, empId: r.employee_id, month: r.month, kind: r.kind, source: r.source, minutes: r.minutes, note: r.note || '', by: r.created_by_name || '', at: fmtDT(r.created_at) })),
    adjustments: a.map(r => ({ empId: r.employee_id, month: r.month, minutes: r.minutes, note: r.note || '' })),
    closures: c.map(r => ({ month: r.month, by: r.closed_by_name || '', at: fmtDT(r.closed_at) }))
  }));
  const addLedger = (cid, o) => client.rpc('add_ledger_entry', { p_company: cid, p_employee: o.empId, p_month: o.month, p_kind: o.kind, p_minutes: Math.round(o.minutes), p_note: o.note || '' }).then(must);
  const deleteLedger = id => client.rpc('delete_ledger_entry', { p_id: id }).then(must);
  const setAdjustment = (cid, empId, month, minutes, note) => client.rpc('set_month_adjustment', { p_company: cid, p_employee: empId, p_month: month, p_minutes: Math.round(minutes || 0), p_note: note || '' }).then(must);
  const closeMonth = (cid, month, rows) => client.rpc('close_month', { p_company: cid, p_month: month, p_rows: rows.map(r => ({ employee_id: r.empId, extra: Math.round(r.extra || 0), recupero: Math.round(r.recupero || 0) })) }).then(must);
  const reopenMonth = (cid, month) => client.rpc('reopen_month', { p_company: cid, p_month: month }).then(must);
  const notifications = cid => client.from('notifications').select('id, kind, title, body, ref, created_at, read_at').eq('company_id', cid)
    .order('created_at', { ascending: false }).limit(60).then(must)
    .then(rows => rows.map(r => ({ id: r.id, kind: r.kind, title: r.title, body: r.body, ref: r.ref || {}, at: fmtDT(r.created_at), ts: r.created_at, read: !!r.read_at })));
  // ---------- Notifiche sul telefono ----------
  const pushCall = (action) => client.functions.invoke('push', { body: { action } }).then(r => { if (r.error) throw new Error(r.error.message); return r.data; });
  const pushKey = () => pushCall('key').then(d => d.publicKey);
  const pushTest = () => pushCall('test');
  const flushPush = () => pushCall('flush').catch(() => null);   // dopo una richiesta o una decisione; un errore non blocca niente
  const savePush = sub => client.rpc('save_push_subscription', { p_endpoint: sub.endpoint, p_p256dh: sub.keys.p256dh, p_auth: sub.keys.auth, p_user_agent: (navigator.userAgent || '').slice(0, 300) }).then(must);
  const removePush = endpoint => client.from('push_subscriptions').delete().eq('endpoint', endpoint).then(must);
  const markRead = ids => client.from('notifications').update({ read_at: new Date().toISOString() }).in('id', ids).then(must);
  const discardDrafts = (cid, from) => client.rpc('discard_drafts', { p_company: cid, p_from: from || null }).then(must);
  const deleteTestCompany = cid => client.rpc('delete_test_company', { p_company: cid }).then(must);
  const setMember = (cid, uid, patch) => client.from('memberships').update(patch).eq('company_id', cid).eq('user_id', uid).select().then(must);

  function snapshot(c) {
    const s = { company: json(A.companyRow(c)), stores: {}, employees: {}, templates: {}, auths: new Map(), plans: {} };
    c.stores.forEach(x => { s.stores[x.id] = json(A.storeRow(c.id, x)); });
    c.employees.forEach(x => { s.employees[x.id] = json(A.employeeRow(c.id, x)); });
    c.templates.forEach(x => { s.templates[x.id] = json(A.templateRow(c.id, x)); });
    c.authorizations.forEach(x => s.auths.set(x.id, x.status));
    Object.entries(c.plans).forEach(([w, p]) => { s.plans[w] = planKey(p); });
    return s;
  }
  const planKey = p => json({ id: p.scheduleId, v: p.version, a: p.algo || '', s: p.shifts.map(A.shiftToJson) });

  async function loadCompany(cid) {
    const c = A.toCompany(await A.fetchCompany(client, cid));
    snaps[cid] = snapshot(c);
    return c;
  }

  async function writeRows(table, rowsBySnap, snapMap, rows) {
    for (const row of rows) {
      const j = json(row);
      if (snapMap[row.id] === j) continue;
      if (snapMap[row.id] === undefined) must(await client.from(table).insert(row));
      else {
        const { id, company_id, ...patch } = row;
        const done = must(await client.from(table).update(patch).eq('id', id).select('id'));
        if (!done.length) throw new Error('Modifica non consentita per il tuo ruolo');
      }
      snapMap[row.id] = j;
    }
  }

  async function saveNow(c) {
    const s = snaps[c.id]; if (!s) return;
    const cr = A.companyRow(c);
    if (json(cr) !== s.company) {
      const { id, ...patch } = cr;
      const done = must(await client.from('companies').update(patch).eq('id', id).select('id'));
      if (!done.length) throw new Error('Solo un amministratore modifica le impostazioni aziendali');
      s.company = json(cr);
    }
    await writeRows('shift_templates', null, s.templates, c.templates.map(t => A.templateRow(c.id, t)));
    for (const id of Object.keys(s.templates)) {
      if (!c.templates.some(t => t.id === id)) { must(await client.from('shift_templates').delete().eq('id', id)); delete s.templates[id]; }
    }
    await writeRows('stores', null, s.stores, c.stores.map(x => A.storeRow(c.id, x)));
    await writeRows('employees', null, s.employees, c.employees.map(x => A.employeeRow(c.id, x)));
    for (const a of c.authorizations) {
      if (!s.auths.has(a.id)) { must(await client.from('authorizations').insert(A.authorizationRow(c.id, a))); s.auths.set(a.id, a.status); continue; }
      // Revoca (solo amministratore, lo verifica il database): da «approvata» a «revocata».
      if (a.status !== s.auths.get(a.id)) {
        const done = must(await client.from('authorizations').update({ status: a.status }).eq('id', a.id).select('id'));
        if (!done.length) throw new Error('Solo un amministratore può revocare un\'eccezione');
        s.auths.set(a.id, a.status);
      }
    }
    for (const [week, p] of Object.entries(c.plans)) {
      if (p.status !== 'bozza' || (!p.scheduleId && !p.shifts.length)) continue;
      if (!p.scheduleId) p.scheduleId = crypto.randomUUID();
      const k = planKey(p);
      if (s.plans[week] === k) continue;
      must(await client.rpc('save_draft', { p_company: c.id, p_schedule: p.scheduleId, p_week: week, p_version: p.version,
        p_algorithm: p.algo || null, p_shifts: p.shifts.map(A.shiftToJson) }));
      s.plans[week] = k;
    }
    const fresh = c.audit.filter(a => a._new);
    if (fresh.length) {
      must(await client.from('audit').insert(fresh.slice().reverse().map(a => ({ company_id: c.id, actor: a.by, action: a.action }))));
      fresh.forEach(a => { delete a._new; });
    }
  }
  /** Accoda un salvataggio: i salvataggi non si sovrappongono mai. */
  function save(c) { queue = queue.catch(() => {}).then(() => saveNow(c)); return queue; }

  /** Pubblica una o più settimane (piani in bozza), eventualmente solo alcuni negozi e giorni (scope: { storeIds, from, to }). */
  async function publish(c, plans, scope, opts) {
    await save(c);
    const sc = scope || {};
    const { data, error } = await client.functions.invoke('publish', { body: { companyId: c.id, scheduleIds: [].concat(plans).map(p => p.scheduleId),
      storeIds: sc.storeIds || null, from: sc.from || null, to: sc.to || null,
      provisional: !!(opts && opts.provisional), force: !!(opts && opts.force), reason: (opts && opts.reason) || '', notify: !(opts && opts.notify === false) } });
    if (error) {
      let body = null;
      try { body = await error.context.json(); } catch (e) { /* risposta non JSON */ }
      const err = new Error((body && body.error) || error.message);
      err.issues = body && body.issues;
      throw err;
    }
    return data;
  }

  root.TurnoData = { init, user, signIn, signUp, signOut, resetPassword, updatePassword, onAuth, memberships, createCompany,
    members, claimAccess, canCreateCompany, clearTestCalendar, clearCalendar, discardDrafts, leaves, requestLeave, cancelLeave, decideLeave, deleteLeave, ledger, addLedger, deleteLedger, setAdjustment, closeMonth, reopenMonth, notifications, markRead, pushKey, pushTest, flushPush, savePush, removePush, deleteTestCompany, setMember, loadCompany, loadRoster, save, publish };
})(typeof self !== 'undefined' ? self : this);
