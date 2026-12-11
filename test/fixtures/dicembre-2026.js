/* Calendario di dicembre 2026 trascritto dal foglio cartaceo (già caricato una volta nell'app, ora usato solo dai test).
 * La funzione lavora sui dati dell'app (come le modifiche fatte a mano): il salvataggio e i controlli del server
 * restano quelli di sempre. Si può rifare più volte: riusa persone, fasce e negozi già creati con lo stesso nome. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('../../app/engine.js'));
  else root.TurnoImport = factory(root.TurnoEngine);
})(typeof self !== 'undefined' ? self : this, function (E) {
  'use strict';
  const K = 'Katia', A = 'Anna', V = 'Vittoria', M = 'Melissa', ADIGEO = 'Adigeo';
  const S = (name, range, store) => ({ name, range, store: store || null });

  /** Turni per data, come scritti sul foglio. «store» assente = negozio principale scelto nell'importazione. */
  const SHIFTS = {
    '2026-11-30': [S(K, '9-15'), S(M, '15-21'), S(A, '9-15', ADIGEO)],
    '2026-12-01': [S(K, '9-15'), S(A, '15-21')],
    '2026-12-02': [S(A, '9-15'), S(K, '15-21')],
    '2026-12-03': [S(K, '9-15'), S(V, '15-21')],
    '2026-12-04': [S(V, '9-15'), S(A, '15-21')],
    '2026-12-05': [S(V, '9-15'), S(K, '15-21')],
    '2026-12-06': [S(K, '9-15'), S(V, '13-19'), S(A, '15-21')],
    '2026-12-07': [S(V, '9-15'), S(A, '15-21')],
    '2026-12-08': [S(K, '9-15'), S(V, '13-19'), S(A, '15-21')],
    '2026-12-09': [S(A, '9-15'), S(K, '15-21')],
    '2026-12-10': [S(K, '9-15'), S(V, '15-21')],
    '2026-12-11': [S(V, '9-15'), S(K, '15-21')],
    '2026-12-12': [S(K, '9-15'), S(V, '13-19'), S(A, '15-21')],
    '2026-12-13': [S(A, '9-15'), S(V, '13-19'), S(K, '15-21')],
    '2026-12-14': [S(K, '9-15'), S(V, '15-21')],
    '2026-12-15': [S(K, '9-15'), S(V, '15-21')],
    '2026-12-16': [S(V, '9-15'), S(A, '15-21')],
    '2026-12-17': [S(A, '9-15'), S(K, '15-21')],
    '2026-12-18': [S(K, '9-15'), S(V, '13-19'), S(A, '15-21')],
    '2026-12-19': [S(K, '9-15'), S(V, '13-19'), S(A, '15-21')],
    '2026-12-20': [S(A, '9-15'), S(V, '13-19'), S(K, '15-21')],
    '2026-12-21': [S(V, '9-15'), S(K, '15-21')],
    '2026-12-22': [S(K, '9-15'), S(V, '15-21')],
    '2026-12-23': [S(A, '9-15'), S(K, '15-21')],
    '2026-12-24': [S(K, '9-14'), S(V, '13-19'), S(A, '14-20')],
    '2026-12-25': [],
    '2026-12-26': [S(A, '9-15'), S(V, '15-21')],
    '2026-12-27': [S(A, '9-15'), S(V, '13-19'), S(K, '15-21')],
    '2026-12-28': [S(A, '9-15'), S(K, '15-21')],
    '2026-12-29': [S(V, '9-15'), S(A, '15-21')],
    '2026-12-30': [S(V, '9-15'), S(K, '15-21')],
    '2026-12-31': [S(K, '9-15'), S(V, '12-18')]
  };
  /** Giorni con orario diverso dal solito, sul negozio principale. */
  const SPECIAL = {
    '2026-12-24': { ranges: '9-20', reason: 'Vigilia di Natale' },
    '2026-12-25': { ranges: null, reason: 'Natale' },
    '2026-12-31': { ranges: '9-18', reason: 'San Silvestro' },
    '2027-01-01': { ranges: null, reason: 'Capodanno' }
  };
  const WEEKS = ['2026-11-30', '2026-12-07', '2026-12-14', '2026-12-21', '2026-12-28'];
  /** Settimane complete sul foglio: per queste l'obiettivo diventa le ore effettive. L'ultima finisce il 3 gennaio. */
  const FULL_WEEKS = WEEKS.slice(0, 4);
  const PEOPLE = [K, A, V, M];

  const hm = h => E.toMin((String(h).includes(':') ? h : h + ':00').padStart(5, '0'));
  const range = r => r.split('-').map(hm);
  const norm = v => String(v || '').trim().toLowerCase();
  const newId = () => (typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : 'id' + Date.now().toString(36) + Math.random().toString(36).slice(2));
  const noLimits = () => ({ maxWeeklyMinutes: { enabled: false, value: 2160 }, maxShifts: { enabled: false, value: 6 }, maxDays: { enabled: false, value: 6 }, maxShiftMinutes: { enabled: false, value: 480 } });

  /** Cosa farebbe l'importazione su questa azienda, senza cambiare nulla. */
  function preview(c) {
    const find = n => c.employees.find(e => norm(e.firstName) === norm(n));
    return {
      people: PEOPLE.map(n => ({ name: n, found: find(n) || null })),
      stores: c.stores.filter(s => s.active !== false && norm(s.name) !== norm(ADIGEO)),
      weeks: WEEKS.map(w => { const p = c.plans[w]; return { week: w, shifts: p ? p.shifts.length : 0, status: p ? p.status : null }; }),
      shifts: Object.values(SHIFTS).reduce((n, l) => n + l.length, 0)
    };
  }

  /**
   * Carica il calendario. opts: { storeId, by, now }. Restituisce un riepilogo.
   * - persone: riusa quelle con lo stesso nome; crea quelle mancanti (Melissa resta non attiva: ha un solo turno);
   * - negozio «Adigeo»: creato chiuso tutti i giorni, aperto solo il 30/11 per il turno di Anna;
   * - fasce 9–14, 14–20, 12–18: create come fasce personalizzate, richieste solo nei giorni in cui servono;
   * - compresenza e orari speciali: eccezioni per data sul negozio principale;
   * - turni: sostituiscono quelli delle cinque settimane (bloccati, così «Genera» non li tocca);
   * - opts.fullDay: orario 09:00–21:00 tutti i giorni sul negozio principale, come sul foglio;
   * - opts.retireStores / opts.retirePeople: id di negozi e persone di prova da disattivare (non si cancellano).
   */
  function apply(c, opts) {
    const by = opts.by || 'Importazione', log = [];
    const main = c.stores.find(s => s.id === opts.storeId);
    if (!main) throw new Error('Scegli il negozio in cui caricare i turni.');

    if (opts.fullDay) { for (let d = 0; d < 7; d++) main.opening[d] = [[hm('9'), hm('21')]]; log.push(`${main.name}: orario 09:00–21:00 tutti i giorni`); }
    (opts.retireStores || []).forEach(id => { const s = c.stores.find(x => x.id === id); if (s && s !== main && s.active !== false) { s.active = false; log.push(`Negozio disattivato: ${s.name}`); } });
    (opts.retirePeople || []).forEach(id => { const e = c.employees.find(x => x.id === id); if (e && !PEOPLE.some(n => norm(n) === norm(e.firstName)) && e.active !== false) { e.active = false; log.push(`Persona disattivata: ${e.firstName} ${e.lastName || ''}`.trim()); } });

    // Persone
    const created = [], emp = {};
    for (const n of PEOPLE) {
      let e = c.employees.find(x => norm(x.firstName) === norm(n));
      if (!e) {
        let k = c.employees.length + 1, code; do { code = 'P' + String(k++).padStart(3, '0'); } while (c.employees.some(x => x.code === code));
        e = { id: newId(), code, firstName: n, lastName: '', baseStoreId: main.id, role: '', active: true,
          profile: { defaultTarget: null, allowedTargets: null, templateIds: null, storeIds: null }, availability: {}, weeks: {}, limits: noLimits() };
        c.employees.push(e); created.push(n);
      }
      emp[n] = e;
    }

    // Fasce: riusa una fascia abilitata con lo stesso orario, altrimenti ne crea una personalizzata.
    const tplFor = (start, end) => {
      let t = c.templates.find(x => x.start === start && x.end === end && x.enabled && (!x.storeId || x.storeId === main.id));
      if (!t) {
        t = { id: newId(), name: 'Speciale ' + E.fmtRange(start, end), start, end, type: 'custom', enabled: true, enabledBy: by, enabledAt: opts.now || '' };
        c.templates.push(t); log.push(`Fascia creata: ${t.name}`);
      }
      return t;
    };
    const ovlTpl = c.templates.find(t => t.type === 'overlap' && t.enabled);

    // Negozio Adigeo (solo il 30 novembre)
    let adigeo = null;
    const adigeoDates = Object.entries(SHIFTS).filter(([, l]) => l.some(x => x.store === ADIGEO)).map(([d]) => d);
    if (adigeoDates.length) {
      adigeo = c.stores.find(s => norm(s.name) === norm(ADIGEO));
      if (!adigeo) {
        let k = 1, code; do { code = 'ADG' + (k > 1 ? k : ''); k++; } while (c.stores.some(x => x.code === code));
        adigeo = { id: newId(), code, name: ADIGEO, address: '', active: true, opening: { 0: [], 1: [], 2: [], 3: [], 4: [], 5: [], 6: [] }, exceptions: {}, overlapDays: {}, templateIds: null };
        c.stores.push(adigeo); log.push('Negozio creato: Adigeo (chiuso, aperto solo nei giorni importati)');
      }
      adigeo.active = true;
      adigeoDates.forEach(d => {
        const l = SHIFTS[d].filter(x => x.store === ADIGEO).map(x => range(x.range));
        adigeo.exceptions[d] = { ranges: l, reason: '', templateIds: l.map(([a, b]) => tplFor(a, b).id), overlap: false };
      });
    }

    // Eccezioni per data sul negozio principale: orari speciali, fasce del giorno, compresenza sì/no.
    const allDates = WEEKS.flatMap(w => E.weekDates(w));
    for (const d of allDates) {
      const list = (SHIFTS[d] || []).filter(x => !x.store);
      const sp = SPECIAL[d];
      const ex = {};
      if (sp) { ex.ranges = sp.ranges ? [range(sp.ranges)] : []; ex.reason = sp.reason; }
      const ovl = list.some(x => ovlTpl && range(x.range)[0] === ovlTpl.start && range(x.range)[1] === ovlTpl.end);
      if (SHIFTS[d] && ovl !== E.overlapRequired(Object.assign({}, main, { exceptions: {} }), d)) ex.overlap = ovl;
      if (sp && sp.ranges) {
        // Giorno con orario speciale: le fasce richieste sono quelle effettivamente usate.
        ex.templateIds = [...new Set(list.map(x => tplFor(...range(x.range)).id))];
        ex.overlap = ovl;
      }
      if (Object.keys(ex).length) { ex.reason = ex.reason || (ex.overlap ? 'Compresenza' : 'Senza compresenza'); main.exceptions[d] = ex; }
      else if (main.exceptions[d] && !Array.isArray(main.exceptions[d].ranges)) delete main.exceptions[d];
    }

    // Turni: sostituiscono quelli delle cinque settimane.
    const summary = [];
    for (const w of WEEKS) {
      const p = c.plans[w] || (c.plans[w] = { status: 'bozza', version: 1, shifts: [], versions: [] });
      const before = p.shifts.length;
      // Toglie le disponibilità di prova della settimana: restano solo quelle che servono ai turni importati.
      PEOPLE.forEach(n => { const wk = (emp[n].weeks || {})[w]; if (wk) delete wk.avail; });
      if (p.status === 'pubblicato') { p.version = Math.max(p.version, p.maxVersion || 0) + 1; p.maxVersion = p.version; p.scheduleId = null; p.status = 'bozza'; }
      const shifts = [];
      for (const d of E.weekDates(w)) {
        for (const x of SHIFTS[d] || []) {
          const [start, end] = range(x.range), store = x.store === ADIGEO ? adigeo : main;
          const t = tplFor(start, end);
          shifts.push({ id: newId(), empId: emp[x.name].id, storeId: store.id, date: d, templateId: t.id, start, end,
            kind: t.type === 'overlap' ? 'overlap' : 'required', locked: true });
        }
      }
      p.shifts = shifts; p.algo = 'importazione calendario';
      // Il foglio è la verità: se la disponibilità ricorrente esclude un turno importato, la settimana la apre per quel giorno.
      for (const s of shifts) {
        const e = c.employees.find(x => x.id === s.empId), wk = (e.weeks = e.weeks || {})[w] || (e.weeks[w] = {});
        const av = E.employeeAvailability(e, w, s.date).ranges;
        if (!av.some(([a, b]) => a <= s.start && b >= s.end)) { wk.avail = Object.assign({}, wk.avail, { [E.dow(s.date)]: [[0, 1440]] }); }
      }
      // Obiettivo settimanale = ore effettive (solo settimane complete); dove non è tra i target ammessi, eccezione motivata.
      const hours = {};
      shifts.forEach(s => { hours[s.empId] = (hours[s.empId] || 0) + s.end - s.start; });
      for (const n of PEOPLE) {
        const e = emp[n], tot = hours[e.id] || 0;
        e.weeks = e.weeks || {};
        if (!FULL_WEEKS.includes(w)) continue;
        if (!tot && n === M) continue;
        e.weeks[w] = Object.assign({ target: tot }, e.weeks[w] && e.weeks[w].avail ? { avail: e.weeks[w].avail } : {});
        const allowed = (e.profile && e.profile.allowedTargets) || c.settings.allowedTargets;
        const has = (c.authorizations || []).some(a => a.empId === e.id && a.weekKey === w && a.status === 'approvata' && a.targetMinutes === tot);
        if (!allowed.includes(tot) && !has) {
          c.authorizations.push({ id: newId(), empId: e.id, empName: e.firstName + ' ' + (e.lastName || ''), weekKey: w, status: 'approvata',
            exceptionType: 'ore da calendario', targetMinutes: tot, templateIds: [], reason: 'Ore effettive del calendario cartaceo di dicembre', by, at: opts.now || '' });
        }
      }
      summary.push({ week: w, before, after: shifts.length });
    }
    // Melissa ha un solo turno (30/11): la scheda resta, ma non viene proposta nelle settimane future.
    if (created.includes(M)) emp[M].active = false;
    return { created, summary, log, storeName: main.name, adigeo: !!adigeo };
  }

  return { SHIFTS, SPECIAL, WEEKS, PEOPLE, preview, apply };
});
