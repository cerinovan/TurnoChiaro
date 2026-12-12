/* Servizio dati «in memoria»: ha la stessa interfaccia di data.js (Supabase) e fa in locale quello che il server fa per davvero
 * (versioni pubblicate, avvisi, richieste di ferie…). Serve per la versione dimostrativa e per le prove: l'interfaccia usa lo stesso
 * codice con l'uno e con l'altro, senza rami «demo». I dati sono di esempio e vivono solo finché la pagina è aperta. */
(function (root) {
  const E = root.TurnoEngine, Demo = root.TurnoDemo;
  const clone = o => JSON.parse(JSON.stringify(o));
  const newId = () => (crypto.randomUUID ? crypto.randomUUID() : 'id' + Date.now().toString(36) + Math.random().toString(36).slice(2));
  const nowTxt = () => { const d = new Date(); return d.toLocaleDateString('it-IT') + ' ' + d.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' }); };
  const monthName = m => new Date(m + '-15T12:00:00').toLocaleDateString('it-IT', { month: 'long' });
  const hasPub = p => (p.versions || []).some(v => v.state === 'pubblicato');
  const monthsTxt = ms => { const n = (ms || []).slice().sort().map(monthName); return !n.length ? 'del periodo' : 'di ' + (n.length === 1 ? n[0] : n.slice(0, -1).join(', ') + ' e ' + n[n.length - 1]); };
  const pubText = r => r.updated ? [`Il tuo orario ${monthsTxt(r.months)} è cambiato`, `${r.added} turni nuovi o spostati, ${r.removed} tolti rispetto alla versione precedente. Ora hai ${r.total} turni.${r.provisional ? ' Gli orari sono ancora provvisori.' : ''}`]
    : [`Orari ${monthsTxt(r.months)} pubblicati`, `Hai ${r.total} turni.${r.provisional ? ' Gli orari sono ancora provvisori.' : ''}`];

  function create() {
    const seed = Demo.build(), demoWeek = '2026-12-14';
    const db = { companies: {}, roles: {}, links: seed.user.links || {}, leaves: [], notifs: [], ledger: {} };
    const led = cid => (db.ledger[cid] = db.ledger[cid] || { entries: [], adjustments: [], closures: [] });
    const isAdmin = cid => db.roles[cid] === 'amministratore';
    const user = { id: 'demo', email: seed.user.name };
    seed.companies.forEach(c => { db.companies[c.id] = c; db.roles[c.id] = seed.user.memberships[c.id]; });
    let acting = null;   // nella versione dimostrativa si può «agire come» una persona (anteprima dipendente)
    const actor = () => acting || 'managers';
    const comp = id => { const c = db.companies[id]; if (!c) throw new Error('Azienda non trovata'); return c; };
    const addAudit = (c, action) => c.audit.unshift({ at: nowTxt(), by: user.email + ' (' + db.roles[c.id] + ')', action });
    const notify = (to, kind, title, body, ref, extra) => db.notifs.unshift(Object.assign({ id: newId(), to, kind, title, body, ref: ref || {}, at: nowTxt(), ts: new Date().toISOString(), read: false }, extra));
    const empName = (c, id) => { const e = c.employees.find(x => x.id === id); return e ? (e.firstName + ' ' + (e.lastName || '')).trim() : '—'; };

    // ---------- pubblicazione (come finalize_publish nel database) ----------
    function pubNotify(c, p, w, days, sc, provisional, batch, month) {
      const prevKeys = p.pubShiftsByKey || {}, stores = c.stores.filter(x => !sc || sc.includes(x.id)), sig = x => x.storeId + '|' + x.date + '|' + x.templateId;
      const had = stores.some(x => days.some(d => prevKeys[x.id + '|' + d]));
      const oldL = had ? stores.flatMap(x => days.flatMap(d => prevKeys[x.id + '|' + d] || [])) : [];
      const newL = p.shifts.filter(y => (!sc || sc.includes(y.storeId)) && days.includes(y.date));
      c.employees.filter(e => e.active !== false).forEach(e => {
        const nw = newL.filter(x => x.empId === e.id), od = oldL.filter(x => x.empId === e.id);
        const oldS = new Set(od.map(sig)), newS = new Set(nw.map(sig));
        const add = nw.filter(x => !oldS.has(sig(x))).length, rem = od.filter(x => !newS.has(sig(x))).length;
        if (had ? add + rem === 0 : nw.length === 0) return;
        const part = { updated: had, provisional, total: nw.length, added: add, removed: rem, week: w, months: [month] };
        const prev = db.notifs.find(n => n.batch === batch && n.to === e.id);
        if (prev) { const r = prev.ref; r.updated = r.updated || part.updated; r.provisional = r.provisional || part.provisional; r.total += part.total; r.added += part.added; r.removed += part.removed; r.week = r.week < part.week ? r.week : part.week; r.months = [...new Set([...(r.months || []), month])].sort();
          [prev.title, prev.body] = pubText(r); prev.kind = r.updated ? 'orari-aggiornati' : 'orari-pubblicati'; prev.read = false; prev.at = nowTxt(); return; }
        const [title, body] = pubText(part);
        notify(e.id, had ? 'orari-aggiornati' : 'orari-pubblicati', title, body, part, { batch });
      });
    }
    function publishWeeks(c, weeks, scope, opts) {
      opts = opts || {}; scope = scope || {};
      const sc = scope.storeIds || null, batch = newId();
      for (const w of weeks) {
        const p = c.plans[w]; if (!p) continue;
        const days = E.weekDates(w).filter(d => (!scope.from || d >= scope.from) && (!scope.to || d <= scope.to));
        const whole = days.length === 7;
        p.versions = p.versions || [];
        p.versions.forEach(x => { if (x.state === 'pubblicato' && (!sc || (x.stores && x.stores.every(id => sc.includes(id)))) && days[0] <= (x.from || w) && days[days.length - 1] >= (x.to || E.addDays(w, 6))) x.state = 'sostituito'; });
        p.versions.unshift({ n: p.version, state: 'pubblicato', at: nowTxt(), by: user.email, shifts: p.shifts.length, stores: sc,
          from: whole ? null : days[0], to: whole ? null : days[days.length - 1], summary: E.summary(E.resolveInput(c, w), p.shifts),
          provisional: !!opts.provisional, forced: opts.force ? opts.reason || '' : '', snapshot: JSON.stringify({ templates: c.templates, settings: c.settings }) });
        if (opts.notify !== false) pubNotify(c, p, w, days, sc, !!opts.provisional, batch, whole ? E.addDays(w, 3).slice(0, 7) : days[0].slice(0, 7));
        p.provisional = !!opts.provisional; p.pubOpenByKey = p.pubOpenByKey || {};
        p.status = 'pubblicato'; p.unlocked = false; p.pubStores = sc; p.pubFrom = whole ? null : days[0]; p.pubTo = whole ? null : days[days.length - 1]; p.pubVersion = p.version;
        p.pubByStore = p.pubByStore || {}; p.pubShiftsByKey = p.pubShiftsByKey || {};
        c.stores.filter(x => !sc || sc.includes(x.id)).forEach(x => days.forEach(d => {
          (p.pubByStore[x.id] = p.pubByStore[x.id] || {})[d] = p.version;
          p.pubShiftsByKey[x.id + '|' + d] = p.shifts.filter(y => y.storeId === x.id && y.date === d).map(y => ({ ...y }));
          p.pubOpenByKey[x.id + '|' + d] = opts.provisional ? ((opts.open || {})[w] || []).filter(o => o.storeId === x.id && o.date === d) : [];
        }));
        addAudit(c, `Settimana ${w}: pubblicata v${p.version}${opts.provisional ? ' — PROVVISORIA' : ''}${opts.force ? ' — forzata: ' + opts.reason : ''}${whole ? '' : ` (giorni ${days[0].slice(8)}/${days[0].slice(5, 7)} – ${days[days.length - 1].slice(8)}/${days[days.length - 1].slice(5, 7)})`}${sc ? ' (solo ' + c.stores.filter(x => sc.includes(x.id)).map(x => x.name).join(', ') + ')' : ''}`);
      }
    }
    // Le tre settimane di dicembre: le due precedenti sono già pubblicate, così calendario del mese e vista dipendente hanno dati.
    Object.values(db.companies).forEach(c => {
      const gen = w => { const g = E.generate(E.resolveInput(c, w)); c.plans[w] = { status: 'bozza', version: 1, shifts: g.shifts, versions: [], algo: g.algorithm }; };
      [-14, -7].forEach(k => { const w = E.addDays(demoWeek, k); gen(w); publishWeeks(c, [w], {}, { notify: false }); });
      gen(demoWeek); c.audit = c.audit.slice(0, 1);
    });
    db.notifs = [];

    // ---------- roster (vista dei dipendenti: solo i turni pubblicati) ----------
    function roster(c) {
      const plans = {};
      Object.entries(c.plans).forEach(([w, p]) => {
        const sh = Object.values(p.pubShiftsByKey || {}).flat(), open = Object.values(p.pubOpenByKey || {}).flat();
        if (sh.length || open.length) plans[w] = { status: 'pubblicato', version: p.pubVersion, shifts: sh.map(x => ({ ...x })), versions: [], provisional: !!p.provisional, open: open.map(o => ({ ...o })) };
      });
      return Object.assign(clone(c), { readOnly: true, me: db.links[c.id] || null, plans, authorizations: [], audit: [],
        employees: c.employees.map(e => ({ ...clone(e), weeks: {}, limits: {}, availability: {}, profile: {} })) });
    }

    const api = {
      defaultWeek: demoWeek, isMemory: true,
      init() {}, onAuth() {}, async user() { return user; }, async signIn() {}, async signUp() { return { session: {} }; }, async signOut() {},
      async resetPassword() {}, async updatePassword() {}, async claimAccess() {}, async canCreateCompany() { return true; }, async setMember() { return [{}]; },
      actAs(empId) { acting = empId || null; },
      async memberships() { return Object.values(db.companies).map(c => ({ companyId: c.id, role: db.roles[c.id], name: c.name, status: c.status, employeeId: db.links[c.id] || null })); },
      async members() { return []; },
      async createCompany(name, settings, tpls) {
        const id = newId(), templates = tpls.map(t => ({ ...t, id: newId(), enabled: true, storeId: null }));
        db.companies[id] = { id, name, legalName: name, code: name.replace(/[^A-Za-z]/g, '').slice(0, 3).toUpperCase() || 'AZ', timezone: 'Europe/Rome', locale: 'it', weekStartDay: 0, status: 'attiva', settings: clone(settings), templates, stores: [], employees: [], authorizations: [], plans: {}, audit: [] };
        db.roles[id] = 'amministratore'; return id;
      },
      async loadCompany(id) { return clone(comp(id)); },
      async loadRoster(id) { return roster(comp(id)); },
      async save(c) { const x = clone(c); x.audit.forEach(a => { delete a._new; }); c.audit.forEach(a => { delete a._new; }); db.companies[c.id] = x; },
      async publish(c, plans, scope, opts, weeks) { await this.save(c); publishWeeks(db.companies[c.id], weeks || [], scope, opts); },
      async clearTestCalendar(id) { const c = comp(id); if (!c.settings.isTest) throw new Error('Si può fare solo in un\'azienda di prova'); c.plans = {}; c.authorizations = []; addAudit(c, 'Calendario dell\'azienda di prova svuotato'); },
      async clearCalendar(id) { const c = comp(id); c.plans = {}; c.authorizations = []; addAudit(c, 'Calendario svuotato: tutti i turni, anche pubblicati'); },
      async discardDrafts(id, from) {
        const c = comp(id);
        Object.entries(c.plans).filter(([w, p]) => p.status === 'bozza' && (!from || w >= from) && (p.shifts.length || p.scheduleId || hasPub(p))).forEach(([w, p]) => {
          if (!hasPub(p)) { delete c.plans[w]; return; }
          p.shifts = Object.values(p.pubShiftsByKey || {}).flat().map(x => ({ ...x, id: newId() }));
          p.status = 'pubblicato'; p.version = p.pubVersion || p.version; p.unlocked = false;
        });
        addAudit(c, 'Bozze scartate');
      },
      async deleteTestCompany(id) { if (!comp(id).settings.isTest) throw new Error('Si può fare solo in un\'azienda di prova'); delete db.companies[id]; delete db.roles[id]; },

      // ---------- registro delle ore (come le funzioni del database) ----------
      async ledger(cid) { comp(cid); return clone(led(cid)); },
      async addLedger(cid, o) {
        const c = comp(cid), L = led(cid);
        if (!['saldo-iniziale', 'rettifica'].includes(o.kind)) throw new Error('Tipo di movimento non valido');
        if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(o.month || '')) throw new Error('Mese non valido');
        if (!o.minutes || Math.abs(o.minutes) > 600000) throw new Error('Indica un numero di ore diverso da zero');
        if (o.kind === 'rettifica' && !String(o.note || '').trim()) throw new Error('Scrivi il motivo della rettifica');
        if (!c.employees.some(e => e.id === o.empId)) throw new Error('Persona non trovata');
        const id = newId(); L.entries.push({ id, empId: o.empId, month: o.month, kind: o.kind, source: 'manuale', minutes: Math.round(o.minutes), note: String(o.note || '').slice(0, 300), by: user.email, at: nowTxt() });
        addAudit(c, `Saldo ore di ${empName(c, o.empId)}: ${o.kind === 'saldo-iniziale' ? 'saldo iniziale' : 'rettifica'} ${o.minutes > 0 ? '+' : '−'}${(Math.abs(o.minutes) / 60).toFixed(1).replace('.0', '')} ore`);
        return id;
      },
      async deleteLedger(id) {
        for (const cid of Object.keys(db.ledger)) {
          const L = db.ledger[cid], x = L.entries.find(e => e.id === id); if (!x) continue;
          if (!isAdmin(cid)) throw new Error('Solo un amministratore può toglierlo');
          if (x.source !== 'manuale') throw new Error('I movimenti della chiusura si tolgono riaprendo il mese');
          L.entries = L.entries.filter(e => e.id !== id); addAudit(comp(cid), 'Saldo ore: tolto un movimento manuale'); return;
        }
        throw new Error('Movimento non trovato');
      },
      async setAdjustment(cid, empId, month, minutes, note) {
        const c = comp(cid), L = led(cid);
        if (L.closures.some(x => x.month === month)) throw new Error('Il mese è chiuso: riaprilo per correggere le ore');
        L.adjustments = L.adjustments.filter(a => !(a.empId === empId && a.month === month));
        if (!minutes) return;
        if (!String(note || '').trim()) throw new Error('Scrivi il motivo della correzione');
        L.adjustments.push({ empId, month, minutes: Math.round(minutes), note: String(note).trim().slice(0, 300) });
        addAudit(c, `Ore di ${empName(c, empId)}, ${month}: correzione ${minutes > 0 ? '+' : '−'}${(Math.abs(minutes) / 60).toFixed(1).replace('.0', '')} ore`);
      },
      async closeMonth(cid, month, rows) {
        const c = comp(cid), L = led(cid);
        if (L.closures.some(x => x.month === month)) throw new Error('Il mese è già chiuso');
        let n = 0;
        rows.forEach(r => {
          if (r.extra > 0) { L.entries.push({ id: newId(), empId: r.empId, month, kind: 'extra', source: 'chiusura', minutes: Math.round(r.extra), note: '', by: user.email, at: nowTxt() }); n++; }
          if (r.recupero > 0) { L.entries.push({ id: newId(), empId: r.empId, month, kind: 'recupero', source: 'chiusura', minutes: -Math.round(r.recupero), note: '', by: user.email, at: nowTxt() }); n++; }
        });
        L.closures.push({ month, by: user.email, at: nowTxt() });
        addAudit(c, `Mese ${month} chiuso (${n} movimenti nel saldo ore)`);
      },
      async reopenMonth(cid, month) {
        const c = comp(cid), L = led(cid);
        if (!isAdmin(cid)) throw new Error('Solo un amministratore può riaprire un mese');
        if (!L.closures.some(x => x.month === month)) throw new Error('Il mese non è chiuso');
        L.entries = L.entries.filter(e => !(e.source === 'chiusura' && e.month === month)); L.closures = L.closures.filter(x => x.month !== month);
        addAudit(c, `Mese ${month} riaperto`);
      },

      // ---------- richieste di ferie e avvisi ----------
      async leaves(cid) { return clone(db.leaves.filter(r => r.cid === cid && (!acting || r.empId === acting))); },
      async requestLeave(cid, o) {
        const me = acting || db.links[cid]; if (!me) throw new Error('Il tuo account non è collegato a una persona.');
        const mine = db.leaves.filter(r => r.cid === cid && r.empId === me);
        if (!o.from || !o.to) throw new Error('Scegli le date.');
        if (o.to < o.from) throw new Error('La data di fine è prima di quella di inizio.');
        if ((new Date(o.to) - new Date(o.from)) / 864e5 > 120) throw new Error('Periodo troppo lungo (massimo 120 giorni).');
        if (mine.some(r => (r.status === 'richiesta' || r.status === 'approvata') && r.from <= o.to && o.from <= r.to)) throw new Error('Hai già una richiesta in quei giorni.');
        if (mine.filter(r => r.status === 'richiesta').length >= 10) throw new Error('Hai troppe richieste in attesa: aspetta una risposta.');
        const c = comp(cid), id = newId(), kinds = { ferie: 'ferie', permesso: 'permesso', recupero: 'recupero ore', altro: 'assenza' };
        if (o.minutes > 0 && (!(o.minutes >= 15 && o.minutes <= 1440) || o.to !== o.from)) throw new Error('Le ore valgono per un solo giorno, da 15 minuti a 24 ore');
        db.leaves.unshift({ id, cid, empId: me, from: o.from, to: o.to, kind: o.kind, note: o.note || '', minutes: o.minutes > 0 ? Math.round(o.minutes) : 0, status: 'richiesta', createdAt: nowTxt(), decidedByName: '', decidedAt: '', decisionNote: '' });
        notify('managers', 'richiesta-nuova', 'Nuova richiesta', `${empName(c, me)} chiede ${kinds[o.kind] || 'assenza'} dal ${o.from.slice(8)}/${o.from.slice(5, 7)} al ${o.to.slice(8)}/${o.to.slice(5, 7)}.`, { requestId: id });
        return id;
      },
      async cancelLeave(id) { const r = db.leaves.find(x => x.id === id); if (!r || r.status !== 'richiesta') throw new Error('Si può annullare solo una richiesta in attesa.'); r.status = 'annullata'; },
      async decideLeave(id, approve, note) {
        const r = db.leaves.find(x => x.id === id); if (!r) throw new Error('Richiesta non trovata');
        if (r.status !== 'richiesta') throw new Error('La richiesta è già stata decisa.');
        const c = comp(r.cid); r.status = approve ? 'approvata' : 'rifiutata'; r.decidedByName = user.email; r.decidedAt = nowTxt(); r.decisionNote = note || '';
        let ab = null, n = 0;
        if (approve) {
          const em = c.employees.find(x => x.id === r.empId); ab = { id: newId(), from: r.from, to: r.to, kind: r.kind, note: r.note || '', requestId: r.id };
          if (r.minutes > 0) ab.minutes = r.minutes;
          em.absences = (em.absences || []).concat([ab]);
          n = Object.values(c.plans).reduce((k, p) => k + p.shifts.filter(x => x.empId === r.empId && x.date >= r.from && x.date <= r.to).length, 0);
        }
        notify(r.empId, 'richiesta-decisa', approve ? 'Richiesta approvata' : 'Richiesta rifiutata', `Dal ${r.from.slice(8)}/${r.from.slice(5, 7)} al ${r.to.slice(8)}/${r.to.slice(5, 7)}: ${approve ? 'approvata' : 'non accolta'}.${note ? ' «' + note + '»' : ''}`, { requestId: r.id });
        addAudit(c, `Richiesta di ${empName(c, r.empId)} (${r.from} – ${r.to}): ${approve ? 'approvata' : 'rifiutata'}`);
        return { absence: ab, conflicts: n };
      },
      async deleteLeave(id) {
        const r = db.leaves.find(x => x.id === id); if (!r) throw new Error('Richiesta non trovata');
        const c = comp(r.cid), em = c.employees.find(x => x.id === r.empId); let gone = [];
        if (r.status === 'approvata' && em) { gone = (em.absences || []).filter(a => a.requestId === id || (!a.requestId && a.from === r.from && a.to === r.to && a.kind === r.kind)).map(a => a.id); em.absences = (em.absences || []).filter(a => !gone.includes(a.id)); }
        db.leaves = db.leaves.filter(x => x.id !== id); db.notifs = db.notifs.filter(n => !(n.ref && n.ref.requestId === id));
        addAudit(c, `Richiesta di ${empName(c, r.empId)} (${r.from} – ${r.to}) cancellata`);
        return { removedAbsences: gone };
      },
      async notifications(cid) { return clone(db.notifs.filter(n => n.to === actor())); },
      async markRead(ids) { db.notifs.forEach(n => { if (ids.includes(n.id)) n.read = true; }); },
      async pushKey() { throw new Error('Le notifiche sul telefono funzionano solo nell\'app vera.'); }, async pushTest() { return { sent: 0, devices: 0 }; },
      async flushPush() {}, async savePush() {}, async removePush() {}
    };
    return api;
  }
  root.TurnoMemory = { create };
})(window);
