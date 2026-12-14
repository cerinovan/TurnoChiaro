/* Turnochiaro — motore di pianificazione (modulo isolato, nessuna dipendenza).
 * Regola: nessun orario cablato. Tutti gli orari, le fasce, le durate e i target
 * arrivano dalla configurazione dell'azienda, del negozio e della persona.
 * Le durate sono in minuti, gli orari in minuti dalla mezzanotte locale.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.TurnoEngine = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const GIORNI = ['lunedì', 'martedì', 'mercoledì', 'giovedì', 'venerdì', 'sabato', 'domenica'];

  // ---------- Tempo ----------
  function toMin(hhmm) {
    const m = /^(\d{1,2}):(\d{2})$/.exec(String(hhmm).trim());
    if (!m) throw new Error('Orario non valido: ' + hhmm);
    const v = Number(m[1]) * 60 + Number(m[2]);
    if (Number(m[2]) > 59 || v > 1440) throw new Error('Orario non valido: ' + hhmm);
    return v;
  }
  function fmt(min) {
    const h = Math.floor(min / 60), m = min % 60;
    return String(h).padStart(2, '0') + ':' + String(m).padStart(2, '0');
  }
  function fmtRange(s, e) { return fmt(s) + '–' + fmt(e); }
  function hours(min) {
    const h = min / 60;
    return (Number.isInteger(h) ? String(h) : h.toFixed(1).replace('.', ',')) + (h === 1 ? ' ora' : ' ore');
  }
  // Date come 'YYYY-MM-DD', calcolate in UTC per evitare effetti dell'ora legale.
  function parseDate(s) { const [y, m, d] = s.split('-').map(Number); return Date.UTC(y, m - 1, d); }
  function fmtDate(t) { return new Date(t).toISOString().slice(0, 10); }
  function addDays(s, n) { return fmtDate(parseDate(s) + n * 86400000); }
  /** Giorno della settimana con 0 = lunedì … 6 = domenica. */
  function dow(s) { return (new Date(parseDate(s)).getUTCDay() + 6) % 7; }
  /** Primo giorno della settimana che contiene `date`, dato l'inizio settimana configurato (0 = lunedì). */
  function weekStartOf(date, weekStartDay) {
    const diff = (dow(date) - (weekStartDay || 0) + 7) % 7;
    return addDays(date, -diff);
  }
  function weekDates(weekKey) { return Array.from({ length: 7 }, (_, i) => addDays(weekKey, i)); }
  function overlaps(a, b) { return a.start < b.end && b.start < a.end; }
  function within(ranges, s, e) { return (ranges || []).some(r => r[0] <= s && e <= r[1]); }

  // ---------- Componibilità dei target ----------
  /** Restituisce la composizione con meno turni di `target` usando le durate date, o null. */
  function compose(target, durations) {
    const ds = [...new Set(durations.filter(d => d > 0))];
    if (target === 0) return [];
    if (!ds.length || target < 0) return null;
    const best = new Array(target + 1).fill(Infinity), from = new Array(target + 1).fill(0);
    best[0] = 0;
    for (let v = 1; v <= target; v++) for (const d of ds) if (d <= v && best[v - d] + 1 < best[v]) { best[v] = best[v - d] + 1; from[v] = d; }
    if (best[target] === Infinity) return null;
    const out = []; for (let v = target; v > 0; v -= from[v]) out.push(from[v]);
    return out.sort((a, b) => b - a);
  }

  // ---------- Risoluzione parametri (ereditarietà) ----------
  /** Orario di apertura di un negozio in una data: eccezione per data > orario negozio > predefinito aziendale. */
  function resolveOpening(company, store, date) {
    // Un'eccezione per data può cambiare l'orario (ranges) oppure solo compresenza/fasce del giorno (ranges assente).
    const ex = (store.exceptions || {})[date];
    if (ex && Array.isArray(ex.ranges)) return { ranges: ex.ranges, source: 'eccezione', reason: ex.reason || '' };
    const d = dow(date), reason = ex ? ex.reason || '' : undefined;
    if (store.opening && store.opening[d] !== undefined && store.opening[d] !== null) return { ranges: store.opening[d], source: 'negozio', reason };
    return { ranges: company.settings.opening[d] || [], source: 'azienda', reason };
  }
  function storeTemplates(company, store) {
    return company.templates.filter(t => t.enabled && (!t.storeId || t.storeId === store.id) &&
      (!store.templateIds || store.templateIds.includes(t.id) || t.type === 'custom'));
  }
  function staffFor(company, store, date, tplId) {
    const d = dow(date);
    const pick = o => (o && o[tplId] != null ? o[tplId] : null);
    return pick((store.staffByDate || {})[date]) ?? pick((store.staffByDow || {})[d]) ?? store.staffPerSlot ?? company.settings.staffPerSlot;
  }
  function overlapRequired(store, date) {
    const ex = (store.exceptions || {})[date];
    if (ex && typeof ex.overlap === 'boolean') return ex.overlap;
    const byDate = (store.overlapDates || {})[date];
    if (byDate !== undefined) return !!byDate;
    return !!(store.overlapDays || {})[dow(date)];
  }
  function weekOf(emp, weekKey) { return (emp.weeks || {})[weekKey] || {}; }
  // ---------- Ore del mese ----------
  /** Ogni settimana conta nel mese del suo giovedì: così le ore non si contano mai due volte. */
  const monthOfWeek = w => addDays(w, 3).slice(0, 7);
  function weeksOfMonth(m) {
    const out = []; let w = weekStartOf(m + '-01', 0);
    for (let i = 0; i < 7; i++, w = addDays(w, 7)) if (monthOfWeek(w) === m) out.push(w);
    return out;
  }
  /** Giorni del mese (YYYY-MM-DD) e settimane che li contengono: il monte ore è mensile, quindi contano solo i giorni del mese. */
  const monthDays = m => { const [y, mo] = m.split('-').map(Number), n = new Date(Date.UTC(y, mo, 0)).getUTCDate(), out = []; for (let d = 1; d <= n; d++) out.push(m + '-' + String(d).padStart(2, '0')); return out; };
  const weeksTouching = m => { const d = monthDays(m), out = []; for (let w = weekStartOf(d[0], 0); w <= d[d.length - 1]; w = addDays(w, 7)) out.push(w); return out; };
  /** Pasqua (calendario gregoriano, algoritmo di Meeus/Jones/Butcher): 'YYYY-MM-DD'. */
  function easter(y) {
    const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3),
      h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451),
      mo = Math.floor((h + l - 7 * m + 114) / 31), da = ((h + l - 7 * m + 114) % 31) + 1;
    return y + '-' + String(mo).padStart(2, '0') + '-' + String(da).padStart(2, '0');
  }
  /** Festività italiane di un anno (più, a parte, i giorni particolari non festivi come la Vigilia e San Silvestro): [{ date, name, kind }]. */
  function holidays(y) {
    const p = easter(y), f = (md, name, kind) => ({ date: y + '-' + md, name, kind: kind || 'festivo' });
    return [f('01-01', 'Capodanno'), f('01-06', 'Epifania'), { date: p, name: 'Pasqua', kind: 'festivo' }, { date: addDays(p, 1), name: 'Lunedì dell\'Angelo (Pasquetta)', kind: 'festivo' },
      f('04-25', 'Festa della Liberazione'), f('05-01', 'Festa dei lavoratori'), f('06-02', 'Festa della Repubblica'), f('08-15', 'Ferragosto'), f('11-01', 'Ognissanti'),
      f('12-08', 'Immacolata Concezione'), f('12-24', 'Vigilia di Natale', 'particolare'), f('12-25', 'Natale'), f('12-26', 'Santo Stefano'), f('12-31', 'San Silvestro', 'particolare')]
      .sort((a, b) => a.date < b.date ? -1 : 1);
  }
  /** Ore a settimana del contratto base: quelle della persona, oppure quelle dell'azienda. */
  function baseHours(company, emp) {
    if (emp.profile && emp.profile.defaultTarget != null) return emp.profile.defaultTarget;
    const d = company.settings.defaultTarget;
    return Number.isFinite(d) && d > 0 ? d : company.settings.allowedTargets[0];
  }
  /** Foglio ore di un mese: per ogni persona, le ore di ogni settimana (turni + ferie e permessi, che contano come ore pagate),
   *  le ore dovute (ore a settimana del mese × settimane) e la differenza; per ogni negozio, monte ore e ore pianificate. */
  function monthSheet(company, m, ledger) {
    ledger = ledger || {};
    // Il monte ore è mensile: contano solo i giorni del mese (le settimane a cavallo contano per i giorni che cadono nel mese).
    const days = monthDays(m), inM = d => d.startsWith(m + '-'), factor = days.length / 7;
    const weeks = weeksTouching(m), inputs = weeks.map(w => resolveInput(company, w)), stores = company.stores.filter(s => s.active !== false);
    const live = new Set(stores.map(s => s.id)), minutes = l => l.reduce((n, x) => n + x.end - x.start, 0);
    const shiftsOf = w => (company.plans[w] ? company.plans[w].shifts : []).filter(x => live.has(x.storeId) && inM(x.date));
    const entries = ledger.entries || [], adjs = ledger.adjustments || [], closed = (ledger.closures || []).find(c => c.month === m) || null;
    const people = company.employees.filter(e => e.active !== false).map(e => {
      const base = baseHours(company, e), weekly = e.monthHours && e.monthHours[m] > 0 ? e.monthHours[m] : base;
      const cells = weeks.map((w, i) => {
        const planned = minutes(shiftsOf(w).filter(x => x.empId === e.id)), ie = inputs[i].employees.find(x => x.id === e.id);
        // ferie e permessi di giornata intera: contano come ore pagate, fino alle ore della settimana (ripartite per tipo di assenza)
        const wd = weekDates(w).filter(inM), paid = Object.entries((ie && ie.absentPaid) || {}).filter(([d]) => inM(d));
        const full = ie && !ie.exception && ie.targetSource === 'ridotto per assenza' ? Math.min(paid.length * (ie.absentDur || 0), Math.round(ie.baseTarget * wd.length / 7)) : 0;
        const kinds = {}; paid.forEach(([, a]) => { kinds[a.kind] = (kinds[a.kind] || 0) + 1; });
        const nAbs = Object.values(kinds).reduce((n, v) => n + v, 0);
        let credit = full, rec = nAbs ? Math.round(full * (kinds.recupero || 0) / nAbs) : 0;
        // assenze «a ore» (permessi, recuperi di poche ore): le ore indicate, nei giorni di questa settimana
        const dates = wd;
        (e.absences || []).filter(a => a && a.minutes > 0).forEach(a => dates.forEach(d => { if (a.from <= d && d <= (a.to || a.from)) { credit += a.minutes; if (a.kind === 'recupero') rec += a.minutes; } }));
        // ore fatte in un negozio diverso dal suo (copertura): contano per lui e per il negozio dove le fa
        const away = e.baseStoreId ? minutes(shiftsOf(w).filter(x => x.empId === e.id && x.storeId !== e.baseStoreId)) : 0;
        return { w, planned, away, credit, rec, counted: planned + credit };
      });
      const adjust = adjs.filter(a => a.empId === e.id && a.month === m).reduce((n, a) => n + a.minutes, 0);
      const planned = cells.reduce((n, c) => n + c.planned, 0), credit = cells.reduce((n, c) => n + c.credit, 0), rec = cells.reduce((n, c) => n + c.rec, 0);
      const byStore = {}; weeks.forEach(w => shiftsOf(w).filter(x => x.empId === e.id).forEach(x => { byStore[x.storeId] = (byStore[x.storeId] || 0) + x.end - x.start; }));
      const away = cells.reduce((n, c) => n + c.away, 0), total = planned + credit + adjust;
      // Ore dovute = ore a settimana × giorni / 7, arrotondate per difetto all'ora: la parte che avanza (lo «sfalso», meno di un'ora) non è dovuta;
      // se la persona la lavora, finisce negli extra e quindi nel saldo da recuperare.
      const exactDue = weekly * factor, due = Math.floor(exactDue / 60 + 1e-9) * 60, sfalso = Math.max(0, Math.round(exactDue) - due);
      // registro delle ore: saldo all'inizio del mese (movimenti manuali del mese incluso; quelli automatici dei mesi precedenti)
      const mine = entries.filter(x => x.empId === e.id);
      const opening = mine.filter(x => (x.source === 'chiusura' ? x.month < m : x.month <= m)).reduce((n, x) => n + x.minutes, 0);
      const extra = Math.max(0, planned + (credit - rec) + adjust - due);
      const booked = mine.filter(x => x.source === 'chiusura' && x.month === m).reduce((n, x) => n + x.minutes, 0);
      return { id: e.id, name: (e.firstName + ' ' + (e.lastName || '')).trim(), baseStoreId: e.baseStoreId || null, base, weekly, prorogated: weekly !== base, due, cells, away, byStore,
        planned, credit, rec, adjust, total, diff: total - due, sfalso, opening, extra, balanceEnd: opening + (closed ? booked : extra - rec) };
    });
    const storeRows = stores.map(s => {
      const planned = weeks.reduce((n, w) => n + minutes(shiftsOf(w).filter(x => x.storeId === s.id)), 0), budget = s.monthBudgets && s.monthBudgets[m] > 0 ? s.monthBudgets[m] : null;
      const mine = people.filter(p => p.baseStoreId === s.id), ids = new Set(mine.map(p => p.id));
      // Le ore del negozio le fanno i suoi titolari e chi viene in copertura da altri negozi; i titolari possono fare ore altrove.
      const hereBase = weeks.reduce((n, w) => n + minutes(shiftsOf(w).filter(x => x.storeId === s.id && ids.has(x.empId))), 0);
      const due = mine.reduce((n, p) => n + p.due, 0), sfalso = mine.reduce((n, p) => n + p.sfalso, 0), incoming = planned - hereBase, outgoing = mine.reduce((n, p) => n + p.away, 0);
      return { id: s.id, name: s.name, budget, planned, diff: budget == null ? null : planned - budget, due, sfalso, incoming, outgoing, expected: due + sfalso + incoming - outgoing, people: mine.map(p => p.id) };
    });
    return { month: m, weeks, days: days.length, weekInfo: weeks.map(w => { const d = weekDates(w).filter(inM); return { w, from: d[0], to: d[d.length - 1], partial: d.length < 7 }; }), people, stores: storeRows, closed };
  }
  /** Propone le ore a settimana del mese (le «proroghe») per le persone di un negozio, in modo che la somma delle ore del mese
   *  torni con il monte ore: si parte dal contratto base e si aggiunge un turno intero (il più lungo) a settimana, a turno,
   *  a chi ha meno ore. Quel che non si riesce a distribuire con numeri «firmabili» resta fuori (diventa ore da recuperare). */
  function proposeMonthHours(company, m, storeId) {
    const store = company.stores.find(s => s.id === storeId), budget = store && store.monthBudgets && store.monthBudgets[m];
    const dm = monthDays(m), weeks = dm.length / 7, people = company.employees.filter(e => e.active !== false && e.baseStoreId === storeId);   // «weeks» = settimane equivalenti (giorni del mese / 7)
    if (!budget) return { error: 'monte' };
    if (!people.length) return { error: 'persone' };
    const durs = company.templates.filter(t => t.enabled !== false && t.type === 'standard').map(t => t.end - t.start), step = durs.length ? Math.max(...durs) : 360;
    const weekly = {}, order = people.map(e => e.id); people.forEach(e => { weekly[e.id] = baseHours(company, e); });
    const baseSum = people.reduce((n, e) => n + weekly[e.id], 0);
    // le ore del monte ore fatte da persone di altri negozi in copertura non sono dei titolari; quelle dei titolari fatte altrove contano per loro
    const live = new Set(company.stores.filter(s => s.active !== false).map(s => s.id)), mine = new Set(people.map(e => e.id)); let hereMine = 0, here = 0, outMine = 0;
    Object.values(company.plans).forEach(pl => (pl.shifts || []).forEach(x => { if (!live.has(x.storeId) || !x.date.startsWith(m + '-')) return; const t = x.end - x.start; if (x.storeId === storeId) { here += t; if (mine.has(x.empId)) hereMine += t; } else if (mine.has(x.empId)) outMine += t; }));
    const incoming = here - hereMine, outgoing = outMine, target = budget - incoming + outgoing;
    let extra = Math.floor(target / weeks) - baseSum;
    while (extra >= step) { const id = order.slice().sort((a, b) => weekly[a] - weekly[b])[0]; weekly[id] += step; extra -= step; }
    const total = Object.values(weekly).reduce((n, v) => n + Math.floor(v * weeks / 60 + 1e-9) * 60, 0);
    return { weekly, weeks, budget, step, baseWeekly: baseSum, total, incoming, outgoing, target, left: target - total };   // left > 0: ore non distribuibili; left < 0: i contratti base superano il monte ore
  }
  function employeeTarget(company, emp, weekKey) {
    const w = weekOf(emp, weekKey);
    if (w.target != null) return { value: w.target, source: 'settimana' };
    const mh = emp.monthHours && emp.monthHours[monthOfWeek(weekKey)];
    if (mh > 0) return { value: mh, source: 'proroga' };
    if (emp.profile && emp.profile.defaultTarget != null) return { value: emp.profile.defaultTarget, source: 'persona' };
    const d = company.settings.defaultTarget;
    return { value: Number.isFinite(d) && d > 0 ? d : company.settings.allowedTargets[0], source: 'azienda' };
  }
  /** Target suggeriti dall'azienda (scorciatoie): non sono un limite, ogni persona può avere qualsiasi numero di ore. */
  function allowedTargets(company) { return company.settings.allowedTargets; }
  function authorizationsFor(company, empId, weekKey) {
    return (company.authorizations || []).filter(a => a.empId === empId && a.weekKey === weekKey && a.status === 'approvata');
  }
  /** Eccezione della settimana: l'amministratore accetta, per una persona e una settimana, ore diverse dal solito
   *  (qualsiasi numero), con in più, se serve, un turno di durata diversa (fasce personalizzate, messe a mano).
   *  Vale l'ultima registrata e approvata (non revocata); le fasce di eventuali eccezioni precedenti ancora attive si sommano. */
  function exceptionFor(company, empId, weekKey) {
    const l = authorizationsFor(company, empId, weekKey);
    if (!l.length) return null;
    return Object.assign({}, l[l.length - 1], { templateIds: [...new Set(l.flatMap(a => a.templateIds || []))] });
  }
  /** Tipi di assenza (ferie, permessi…) e loro sigla sul calendario. */
  const ABSENCE_KINDS = { ferie: ['Ferie', 'FERIE'], permesso: ['Permesso', 'PERM.'], malattia: ['Malattia', 'MAL.'], recupero: ['Recupero ore', 'REC'], altro: ['Assenza', 'ASS.'] };
  /** L'assenza (se c'è) di una persona in una data: { kind, from, to, note }. */
  /** L'assenza di una giornata intera (blocca la disponibilità). Un'assenza «a ore» (minutes) non blocca: conta solo come ore pagate. */
  function absenceOn(emp, date) { return (emp.absences || []).find(a => a && !(a.minutes > 0) && a.from <= date && date <= (a.to || a.from)) || null; }
  function employeeAvailability(emp, weekKey, date) {
    const ab = absenceOn(emp, date);
    if (ab) return { ranges: [], source: 'assenza', absence: ab };
    const d = dow(date), w = weekOf(emp, weekKey);
    if (w.avail && w.avail[d] !== undefined) return { ranges: w.avail[d], source: 'settimana' };
    if (emp.availability && emp.availability[d] !== undefined) return { ranges: emp.availability[d], source: 'ricorrente' };
    return { ranges: [[0, 1440]], source: 'predefinita' };
  }

  /** Costruisce l'input già risolto per il motore: il motore non conosce valori predefiniti. */
  function resolveInput(company, weekKey) {
    const dates = weekDates(weekKey);
    const tpl = {}; company.templates.forEach(t => { tpl[t.id] = { ...t, duration: t.end - t.start }; });
    const dayTpl = new Set();
    const stores = company.stores.filter(s => s.active !== false).map(store => {
      const enabled = storeTemplates(company, store);
      const days = {};
      dates.forEach(date => {
        const op = resolveOpening(company, store, date);
        const reqs = [], excluded = [], slots = [];
        const ovl = overlapRequired(store, date);
        // Fasce richieste solo in quella data (eccezione con templateIds): sostituiscono quelle ordinarie del giorno.
        const ex = (store.exceptions || {})[date], only = ex && Array.isArray(ex.templateIds) && ex.templateIds.length ? ex.templateIds : null;
        const list = only ? company.templates.filter(t => t.enabled && only.includes(t.id)) : enabled;
        if (only) list.forEach(t => dayTpl.add(t.id));
        list.forEach(t => {
          const fits = within(op.ranges, t.start, t.end);
          if (fits) slots.push(t.id);
          const wanted = only ? (t.type !== 'overlap' || ovl) : t.type === 'standard' || (t.type === 'overlap' && ovl);
          if (!wanted || !op.ranges.length) return;
          if (fits) reqs.push({ key: store.id + '|' + date + '|' + t.id, storeId: store.id, date, templateId: t.id, start: t.start, end: t.end, type: t.type, staff: staffFor(company, store, date, t.id) });
          else excluded.push({ templateId: t.id, start: t.start, end: t.end, type: t.type });
        });
        days[date] = { ranges: op.ranges, source: op.source, reason: op.reason, overlap: ovl, reqs, excluded, slots };
      });
      return { id: store.id, name: store.name, days };
    });
    const employees = company.employees.filter(e => e.active !== false).map(emp => {
      const t = employeeTarget(company, emp, weekKey);
      const exc = exceptionFor(company, emp.id, weekKey);
      const base = (emp.profile && emp.profile.templateIds) || company.templates.filter(x => x.type !== 'custom').map(x => x.id);
      const dayOnly = emp.profile && emp.profile.templateIds ? [] : [...dayTpl];
      const allowedTpl = new Set([...base, ...dayOnly, ...(exc ? exc.templateIds : [])].filter(id => tpl[id] && tpl[id].enabled));
      const avail = {}, absent = {}; dates.forEach(d => { const av = employeeAvailability(emp, weekKey, d); avail[d] = av.ranges; if (av.absence) absent[d] = av.absence; });
      // Con giorni di assenza le ore abituali si adattano ai giorni in cui la persona può davvero lavorare: con un turno al giorno
      // non può fare più di (giorni disponibili × turno più lungo). Le ore scelte a mano per la settimana o accettate con
      // un'eccezione restano quelle.
      const openDay = d => stores.some(st => st.days[d] && st.days[d].ranges.length > 0);
      const absentDays = Object.keys(absent).length, absentPaid = Object.fromEntries(Object.entries(absent).filter(([d]) => openDay(d))), availDays = dates.filter(d => avail[d].length > 0).length;
      const oneShift = !company.settings || company.settings.oneShiftPerDay !== false;
      const maxDur = Math.max(0, ...[...allowedTpl].map(id => tpl[id].duration));
      // Ferie, permessi e recuperi contano come ore pagate: ogni giorno di assenza vale un turno intero (il più lungo), fino alle ore della settimana;
      // le ore da lavorare sono quelle che restano.
      const targetNow = !exc && t.source !== 'settimana' && Object.keys(absentPaid).length > 0 && oneShift && maxDur > 0 ? Math.max(0, t.value - Math.min(t.value, Object.keys(absentPaid).length * maxDur)) : t.value;
      const shrink = targetNow < t.value;
      // Settimana precedente (se c'è un piano, anche in bozza): giorni di fila già lavorati fino a domenica e fine dell'ultimo turno,
      // per il riposo minimo e i giorni consecutivi a cavallo di due settimane.
      const prevPlan = (company.plans || {})[addDays(weekKey, -7)], prevMine = prevPlan && prevPlan.shifts ? prevPlan.shifts.filter(x => x.empId === emp.id) : [];
      const prevDays = new Set(prevMine.map(x => x.date)); let tailDays = 0;
      for (let k = 1; k <= 7 && prevDays.has(addDays(weekKey, -k)); k++) tailDays++;
      const prevLastEnd = prevMine.length ? Math.max(...prevMine.map(x => (Math.round((parseDate(x.date) - parseDate(weekKey)) / 86400000)) * 1440 + x.end)) : null;
      return {
        id: emp.id, name: (emp.firstName + ' ' + (emp.lastName || '')).trim(), baseStoreId: emp.baseStoreId,
        // Con un'eccezione della settimana le ore sono quelle accettate: se i turni cambiano, i controlli tornano.
        absentDur: maxDur, target: exc ? exc.targetMinutes : targetNow, targetSource: exc ? 'eccezione' : shrink ? 'ridotto per assenza' : t.source, baseTarget: t.value, exception: exc, absent, absentPaid, absentDays,
        allowedTemplateIds: allowedTpl, pref: emp.preferences || {},
        // Fasce concesse solo dall'eccezione (turno di durata diversa): le mette a mano l'amministratore, il generatore no.
        manualTemplateIds: new Set((exc ? exc.templateIds : []).filter(id => !base.includes(id) && !dayOnly.includes(id))),
        avail, limits: emp.limits || {}, tailDays, prevLastEnd
      };
    });
    // Alternanza mattina/pomeriggio: nessuno fa solo mattine o solo pomeriggi in una settimana (se può fare entrambi).
    const alt = (company.settings && company.settings.alternation) || {};
    // extras: il generatore può aggiungere turni EXTRA su fasce già coperte per completare le ore (predefinito: no).
    const rules = { hoursCheck: company.settings && company.settings.hoursCheck === 'settimana' ? 'settimana' : 'mese', extras: !!(company.settings && company.settings.generatorExtras), alternation: ['bloccante', 'avviso', 'off'].includes(alt.level) ? alt.level : 'avviso', split: Number.isFinite(alt.split) ? alt.split : 720,
      // Un solo turno al giorno per persona (predefinito sì): niente doppi turni, nemmeno in negozi diversi.
      oneShiftPerDay: !company.settings || company.settings.oneShiftPerDay !== false,
      // Negozio abituale: il generatore mette ognuno solo nel suo (predefinito); senza negozio abituale la persona è «jolly» e va ovunque. Altrove la assegna chi pianifica, a mano.
      baseStoreOnly: !company.settings || company.settings.generatorBaseStoreOnly !== false,
      // Opzioni facoltative del generatore (predefinito: spente).
      // weekendRotation: chi ha lavorato più weekend nelle ultime settimane riposa per primo; unitedRests: più giorni di riposo = di seguito.
      weekendRotation: !!(company.settings && company.settings.generatorWeekendRotation), unitedRests: !!(company.settings && company.settings.generatorUnitedRests) };
    // Carico di weekend recente (ultime 4 settimane, le più vicine pesano di più): giorni di sabato/domenica lavorati.
    if (rules.weekendRotation) employees.forEach(e => {
      let load = 0;
      [1, 0.75, 0.5, 0.25].forEach((wt, k) => {
        const p = (company.plans || {})[addDays(weekKey, -7 * (k + 1))];
        if (p && p.shifts) load += wt * new Set(p.shifts.filter(s => s.empId === e.id && dow(s.date) >= 5).map(s => s.date)).size;
      });
      e.weekendLoad = load;
    });
    const dayIx = {}; dates.forEach((d, i) => { dayIx[d] = i; });
    rules.prefs = employees.some(e => Object.values(e.pref).some(p => p && (p.M || p.P)));
    // Limiti validi per tutta l'azienda (facoltativi): riposo minimo tra due turni e giorni consecutivi massimi; ogni persona può avere i suoi.
    const cl = (company.settings && company.settings.limits) || {};
    return { companyId: company.id, weekKey, dates, dayIx, templates: tpl, stores, employees, rules, companyLimits: cl };
  }

  // ---------- Mattina / pomeriggio ----------
  const PARTS = { M: 'mattina', P: 'pomeriggio' };
  /** Parte del giorno di un turno: mattina se inizia prima della soglia (predefinita 12:00), altrimenti pomeriggio. */
  /** Preferenza della persona per un turno: 'si' (volentieri), 'no' (meglio di no) o null, in base al giorno della settimana e a mattina/pomeriggio. */
  function prefFor(input, emp, s) {
    const p = emp.pref && emp.pref[dow(s.date)];
    return (p && p[dayPart(input, s)]) || null;
  }
  function dayPart(input, s) { return s.start < ((input.rules && input.rules.split) || 720) ? 'M' : 'P'; }
  /** La persona potrebbe fare in settimana almeno un turno di questa parte del giorno (fascia ammessa, negozio, disponibilità)? */
  function canDoPart(input, e, part) {
    return input.stores.some(st => Object.entries(st.days).some(([date, day]) =>
      day.slots.some(tid => { const t = input.templates[tid]; return e.allowedTemplateIds.has(tid) && dayPart(input, t) === part && within(e.avail[date], t.start, t.end); })));
  }
  /** Turni tutti della stessa parte del giorno, quando la persona potrebbe farne anche dell'altra: restituisce la parte, altrimenti null. */
  function alternationGap(input, e, list) {
    if (!input.rules || input.rules.alternation === 'off' || list.length < 2) return null;
    const parts = new Set(list.map(s => dayPart(input, s)));
    if (parts.size !== 1) return null;
    const only = [...parts][0];
    return canDoPart(input, e, only === 'M' ? 'P' : 'M') ? only : null;
  }

  /** I giorni di riposo (senza turni) della settimana sono tutti di seguito? Con un solo giorno di riposo, sì.
   *  Domenica e lunedì contano come consecutivi (si passa da una settimana all'altra): riposare domenica e lunedì è «di seguito». */
  function restsUnited(input, list) {
    const worked = new Set(list.map(s => s.date)), n = input.dates.length;
    const rest = input.dates.map(d => !worked.has(d));
    const blocks = rest.filter((r, i) => r && !rest[(i + n - 1) % n]).length;
    return blocks <= 1;
  }

  // ---------- Controlli elementari ----------
  function limitOn(emp, k) { const l = emp.limits[k]; return l && l.enabled ? l.value : null; }
  /** Limite della persona, o in mancanza quello dell'azienda (riposo minimo, giorni consecutivi). */
  function limitFor(input, emp, k) {
    const own = limitOn(emp, k); if (own != null) return own;
    const c = input.companyLimits && input.companyLimits[k]; return c && c.enabled ? c.value : null;
  }
  const absStart = (input, s) => input.dayIx[s.date] * 1440 + s.start, absEnd = (input, s) => input.dayIx[s.date] * 1440 + s.end;
  /** Il turno rispetta il riposo minimo rispetto agli altri turni (di giorni diversi) e alla fine della settimana precedente? */
  function restTooShort(input, emp, slot, others, min) {
    if (min == null || input.dayIx[slot.date] == null) return null;
    const a0 = absStart(input, slot), a1 = absEnd(input, slot);
    if (emp.prevLastEnd != null && a0 - emp.prevLastEnd < min && a0 >= emp.prevLastEnd) return a0 - emp.prevLastEnd;
    for (const o of others) {
      if (o.date === slot.date || input.dayIx[o.date] == null) continue;
      const b0 = absStart(input, o), b1 = absEnd(input, o), gap = a0 >= b1 ? a0 - b1 : b0 >= a1 ? b0 - a1 : null;
      if (gap != null && gap < min) return gap;
    }
    return null;
  }
  /** Giorni consecutivi lavorati più lunghi (con i giorni di fila già fatti a fine settimana precedente). */
  function longestRun(input, emp, days) {
    let run = emp.tailDays || 0, best = 0;
    input.dates.forEach(d => { if (days.has(d)) { run++; best = Math.max(best, run); } else run = 0; });
    return best;
  }
  function reasonCannot(input, emp, slot, empShifts, assigned) {
    if (!emp.allowedTemplateIds.has(slot.templateId)) return 'fascia';
    if (emp.absent && emp.absent[slot.date]) return 'assenza';
    if (!within(emp.avail[slot.date], slot.start, slot.end)) return 'indisponibile';
    if (empShifts.some(s => s.date === slot.date && overlaps(s, slot))) return 'sovrapposizione';
    const manual = emp.manualTemplateIds;
    if (input.rules && input.rules.oneShiftPerDay && !(manual && manual.has(slot.templateId)) &&
      empShifts.some(s => s.date === slot.date && !(manual && manual.has(s.templateId)))) return 'doppio-turno';
    const dur = slot.end - slot.start;
    if (assigned + dur > emp.target) return 'target';
    const md = limitOn(emp, 'maxDays'); if (md != null && !empShifts.some(s => s.date === slot.date) && new Set(empShifts.map(s => s.date)).size + 1 > md) return 'limite';
    if (restTooShort(input, emp, slot, empShifts, limitFor(input, emp, 'minRestMinutes')) != null) return 'riposo';
    const mc = limitFor(input, emp, 'maxConsecutiveDays');
    if (mc != null && longestRun(input, emp, new Set(empShifts.map(s => s.date).concat([slot.date]))) > mc) return 'consecutivi';
    return null;
  }

  // ---------- Generazione (euristica spiegabile con ricerca limitata) ----------
  function generate(input, opts) {
    opts = opts || {};
    const budget = opts.budget || 40000;
    const locked = (opts.locked || []).map(s => ({ ...s, locked: true }));
    // opts.storeIds: genera solo per questi negozi. opts.keep: turni degli altri negozi, tenuti così come sono
    // (contano per ore, limiti e sovrapposizioni, ma non vengono toccati né bloccati).
    const scope = opts.storeIds ? new Set(opts.storeIds) : null;
    const keep = (opts.keep || []).map(s => ({ ...s }));
    const inScope = st => !scope || scope.has(st.id);
    // opts.frozen: chiavi "negozio|data" dei giorni da non toccare (per esempio già pubblicati): niente turni nuovi
    // né extra; i turni che ci sono vanno passati in keep.
    const frozen = new Set(opts.frozen || []);
    const open = (storeId, date) => !frozen.has(storeId + '|' + date);
    // Il generatore usa solo le fasce ordinarie e punta al massimo delle ore componibile con quelle:
    // con un'eccezione da 39 ore riempie 36 ore e lascia all'amministratore il turno autorizzato.
    const emps = input.employees.map(e => {
      const manual = e.manualTemplateIds || new Set();
      if (!manual.size) return e;
      const allowed = new Set([...e.allowedTemplateIds].filter(id => !manual.has(id)));
      // Ore del turno autorizzato già messo a mano (bloccato): si tengono, il resto si compone con le fasce ordinarie.
      const done = keep.concat(locked).filter(s => s.empId === e.id && manual.has(s.templateId)).reduce((n, s) => n + s.end - s.start, 0);
      const durs = [...allowed].map(id => input.templates[id].duration);
      let t = e.target - done; while (t > 0 && !compose(t, durs)) t -= 15;
      return Object.assign({}, e, { allowedTemplateIds: allowed, target: Math.max(0, t) + done });
    });
    const byId = {}; emps.forEach(e => { byId[e.id] = e; });
    const shiftsOf = {}, assigned = {}; emps.forEach(e => { shiftsOf[e.id] = []; assigned[e.id] = 0; });
    keep.concat(locked).forEach(s => { if (shiftsOf[s.empId]) { shiftsOf[s.empId].push(s); assigned[s.empId] += s.end - s.start; } });

    const units = [];
    input.stores.filter(inScope).forEach(st => Object.entries(st.days).filter(([date]) => open(st.id, date)).forEach(([, day]) => day.reqs.forEach(r => {
      const already = locked.filter(s => s.storeId === r.storeId && s.date === r.date && s.templateId === r.templateId && s.kind !== 'extra').length;
      for (let i = already; i < r.staff; i++) units.push(r);
    })));

    const chosen = new Array(units.length).fill(undefined);
    let nodes = 0, best = null;
    const homeOk = (e, slot) => !(input.rules && input.rules.baseStoreOnly) || !e.baseStoreId || e.baseStoreId === slot.storeId;
    const cands = u => emps.filter(e => homeOk(e, u) && !reasonCannot(input, e, u, shiftsOf[e.id], assigned[e.id]));
    // Alternanza: si preferisce chi ha meno turni nella stessa parte del giorno rispetto all'altra.
    const altOn = input.rules && input.rules.alternation !== 'off';
    const lean = (e, u) => { const p = dayPart(input, u); return shiftsOf[e.id].reduce((n, s) => n + (dayPart(input, s) === p ? 1 : -1), 0); };
    const altGaps = () => altOn ? emps.filter(e => alternationGap(input, e, shiftsOf[e.id])).length : 0;
    const prefRank = (e, u) => { const p = prefFor(input, e, u); return p === 'si' ? -1 : p === 'no' ? 1 : 0; };
    // Il negozio abituale viene prima di tutto: chi è di un altro negozio (o è jolly) entra solo se nessuno del negozio può coprire.
    const order = (u, list) => list.slice().sort((a, b) =>
      ((a.baseStoreId === u.storeId ? 0 : 1) - (b.baseStoreId === u.storeId ? 0 : 1)) ||
      ((b.target - assigned[b.id]) - (a.target - assigned[a.id])) ||
      (altOn && (lean(a, u) - lean(b, u))) ||
      (prefRank(a, u) - prefRank(b, u)) ||
      ((a.baseStoreId === u.storeId ? 0 : 1) - (b.baseStoreId === u.storeId ? 0 : 1)) ||
      (shiftsOf[a.id].filter(s => s.date === u.date).length - shiftsOf[b.id].filter(s => s.date === u.date).length) ||
      a.name.localeCompare(b.name));

    function extrasFor(e) {
      let deficit = e.target - assigned[e.id];
      if (deficit <= 0) return [];
      const slots = [];
      input.stores.filter(inScope).forEach(st => {
        if (!homeOk(e, { storeId: st.id })) return;
        Object.entries(st.days).filter(([date]) => open(st.id, date)).forEach(([date, day]) => day.slots.forEach(tid => {
          const t = input.templates[tid];
          slots.push({ storeId: st.id, date, templateId: tid, start: t.start, end: t.end, kind: 'extra' });
        }));
      });
      // Preferenze morbide: negozio abituale, giorni senza altri turni, fasce più lunghe.
      slots.sort((a, b) => (altOn && (lean(e, a) - lean(e, b))) || ((a.storeId === e.baseStoreId ? 0 : 1) - (b.storeId === e.baseStoreId ? 0 : 1)) ||
        (shiftsOf[e.id].some(s => s.date === a.date) - shiftsOf[e.id].some(s => s.date === b.date)) ||
        ((b.end - b.start) - (a.end - a.start)) || a.date.localeCompare(b.date));
      const picked = [];
      let steps = 0;
      (function dfs(i) {
        if (assigned[e.id] === e.target) return true;
        if (++steps > 4000) return false;
        for (let k = i; k < slots.length; k++) {
          const s = slots[k];
          if (reasonCannot(input, e, s, shiftsOf[e.id], assigned[e.id])) continue;
          shiftsOf[e.id].push(s); assigned[e.id] += s.end - s.start; picked.push(s);
          if (dfs(k + 1)) return true;
          shiftsOf[e.id].pop(); assigned[e.id] -= s.end - s.start; picked.pop();
        }
        return false;
      })(0);
      return picked;
    }

    function leaf() {
      const added = [];
      const extrasOn = !!(input.rules && input.rules.extras);
      if (extrasOn) emps.forEach(e => { extrasFor(e).forEach(s => { s.empId = e.id; added.push(s); }); });
      const unassigned = chosen.filter(c => c === null).length;
      const deficit = emps.reduce((n, e) => n + Math.max(0, e.target - assigned[e.id]), 0);
      const gaps = altGaps();
      const score = unassigned * 100000 + gaps * 1000 + deficit + added.length;
      if (!best || score < best.score) {
        best = { score, unassigned, deficit, shifts: [] };
        units.forEach((u, i) => { if (chosen[i]) best.shifts.push({ empId: chosen[i], storeId: u.storeId, date: u.date, templateId: u.templateId, start: u.start, end: u.end, kind: u.type === 'overlap' ? 'overlap' : 'required' }); });
        added.forEach(s => best.shifts.push({ ...s }));
      }
      added.forEach(s => { const l = shiftsOf[s.empId]; l.splice(l.indexOf(s), 1); assigned[s.empId] -= s.end - s.start; });
      // Senza extra le ore mancanti non si possono recuperare (il totale dei turni richiesti è fisso): basta coprire tutto.
      return unassigned === 0 && gaps === 0 && (deficit === 0 || !extrasOn);
    }

    /** Miglioramento a ricerca locale (scambi e spostamenti di turni già assegnati): la copertura resta com'è; diminuisce un costo che
     *  somma, per persona, riposi non di seguito, weekend sempre alle stesse persone, alternanza mattina/pomeriggio e ore mancanti. */
    function refine(list) {
      const rules = input.rules, dur = s => s.end - s.start, minutes = l => l.reduce((n, s) => n + dur(s), 0);
      const weekendDays = l => new Set(l.filter(s => dow(s.date) >= 5).map(s => s.date)).size;
      const cost = (e, l) => {
        let c = Math.max(0, e.target - minutes(l));
        if (rules.alternation !== 'off' && alternationGap(input, e, l)) c += 1000;
        if (rules.unitedRests && !restsUnited(input, l)) c += 700;
        if (rules.weekendRotation) { const v = (e.weekendLoad || 0) + weekendDays(l); c += 40 * v * v; }
        // Preferenze: un turno in un momento «meglio di no» costa, uno «volentieri» fa risparmiare (sempre meno delle ore e delle regole).
        if (rules.prefs) l.forEach(s => { const p = prefFor(input, e, s); if (p === 'no') c += 150; else if (p === 'si') c -= 50; });
        return c;
      };
      const fixed = keep.concat(locked), cur = {};
      emps.forEach(e => { cur[e.id] = fixed.filter(s => s.empId === e.id).concat(list.filter(s => s.empId === e.id)); });
      const without = (l, s) => l.filter(x => x !== s);
      const can = (e, s, l) => homeOk(e, s) && !reasonCannot(input, e, s, l, minutes(l));
      const move = (s, from, to) => { cur[from.id] = without(cur[from.id], s); s.empId = to.id; cur[to.id].push(s); };
      const movable = list.filter(s => s.kind !== 'extra');
      const rebuild = () => { emps.forEach(e => { cur[e.id] = fixed.filter(s => s.empId === e.id).concat(list.filter(s => s.empId === e.id)); }); };
      // Ricottura simulata (con generatore pseudo-casuale fisso: stesso piano a parità di dati): prova spostamenti e scambi,
      // accettando ogni tanto un peggioramento per uscire dai vicoli ciechi; poi si tiene il migliore trovato.
      let seed = 0; for (const ch of input.weekKey + emps.length) seed = (seed * 31 + ch.charCodeAt(0)) >>> 0;
      const rnd = () => { seed = (seed + 0x6D2B79F5) >>> 0; let t = seed; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
      if (movable.length > 1 && emps.length > 1) {
        const costOf = {}; emps.forEach(e => { costOf[e.id] = cost(e, cur[e.id]); });
        let total = emps.reduce((n, e) => n + costOf[e.id], 0), bestTotal = total, bestAssign = movable.map(s => s.empId);
        const N = 25000, T0 = 400, T1 = 5;
        for (let it = 0; it < N; it++) {
          const T = T0 * Math.pow(T1 / T0, it / N);
          if (rnd() < 0.4) {
            const s = movable[Math.floor(rnd() * movable.length)], a = byId[s.empId], b = emps[Math.floor(rnd() * emps.length)];
            if (b.id === a.id || !can(b, s, cur[b.id])) continue;
            const la = without(cur[a.id], s), lb = cur[b.id].concat([{ ...s, empId: b.id }]), ca = cost(a, la), cb = cost(b, lb), d = ca + cb - costOf[a.id] - costOf[b.id];
            if (d <= 0 || rnd() < Math.exp(-d / T)) { cur[a.id] = la; s.empId = b.id; cur[b.id].push(s); costOf[a.id] = ca; costOf[b.id] = cb; total += d; }
          } else {
            const s1 = movable[Math.floor(rnd() * movable.length)], s2 = movable[Math.floor(rnd() * movable.length)];
            if (s1.empId === s2.empId) continue;
            const a = byId[s1.empId], b = byId[s2.empId], la = without(cur[a.id], s1), lb = without(cur[b.id], s2);
            if (!can(a, s2, la) || !can(b, s1, lb)) continue;
            const na = la.concat([{ ...s2, empId: a.id }]), nb = lb.concat([{ ...s1, empId: b.id }]), ca = cost(a, na), cb = cost(b, nb), d = ca + cb - costOf[a.id] - costOf[b.id];
            if (d <= 0 || rnd() < Math.exp(-d / T)) {
              s1.empId = b.id; s2.empId = a.id; cur[a.id] = la.concat([s2]); cur[b.id] = lb.concat([s1]); costOf[a.id] = ca; costOf[b.id] = cb; total += d;
            }
          }
          if (total < bestTotal - 1e-9) { bestTotal = total; bestAssign = movable.map(s => s.empId); }
        }
        movable.forEach((s, i) => { s.empId = bestAssign[i]; });
        rebuild();
      }
      // Discesa finale: finché un solo spostamento o scambio migliora, lo si fa.
      for (let pass = 0; pass < 40; pass++) {
        let improved = false;
        for (const s of movable) {
          const a = byId[s.empId], la = without(cur[a.id], s);
          let bestE = null, bestD = -0.5;
          for (const b of emps) {
            if (b.id === a.id || !can(b, s, cur[b.id])) continue;
            const d = cost(a, la) + cost(b, cur[b.id].concat([{ ...s, empId: b.id }])) - cost(a, cur[a.id]) - cost(b, cur[b.id]);
            if (d < bestD) { bestD = d; bestE = b; }
          }
          if (bestE) { move(s, a, bestE); improved = true; }
        }
        for (let i = 0; i < movable.length; i++) for (let j = i + 1; j < movable.length; j++) {
          const s1 = movable[i], s2 = movable[j];
          if (s1.empId === s2.empId) continue;
          const a = byId[s1.empId], b = byId[s2.empId], la = without(cur[a.id], s1), lb = without(cur[b.id], s2);
          if (!can(a, s2, la) || !can(b, s1, lb)) continue;
          const d = cost(a, la.concat([{ ...s2, empId: a.id }])) + cost(b, lb.concat([{ ...s1, empId: b.id }])) - cost(a, cur[a.id]) - cost(b, cur[b.id]);
          if (d < -0.5) {
            cur[a.id] = without(cur[a.id], s1); cur[b.id] = without(cur[b.id], s2);
            s1.empId = b.id; s2.empId = a.id; cur[b.id].push(s1); cur[a.id].push(s2); improved = true;
          }
        }
        if (!improved) break;
      }
      return list;
    }

    (function dfs() {
      if (++nodes > budget) return true; // budget esaurito: si tiene il migliore trovato
      let pick = -1, pickList = null;
      for (let i = 0; i < units.length; i++) {
        if (chosen[i] !== undefined) continue;
        const l = cands(units[i]);
        if (pick < 0 || l.length < pickList.length) { pick = i; pickList = l; if (!l.length) break; }
      }
      if (pick < 0) return leaf();
      const u = units[pick];
      for (const e of order(u, pickList)) {
        const s = { start: u.start, end: u.end, date: u.date };
        chosen[pick] = e.id; shiftsOf[e.id].push(s); assigned[e.id] += u.end - u.start;
        const done = dfs();
        shiftsOf[e.id].pop(); assigned[e.id] -= u.end - u.start;
        if (done) { chosen[pick] = undefined; return true; }
      }
      chosen[pick] = null; // nessun candidato o tutti falliti: copertura lasciata scoperta
      const done = pickList.length ? false : dfs();
      chosen[pick] = undefined;
      return done;
    })();

    // Se tutti i rami con candidati falliscono, nessuna foglia può essere stata raggiunta: ripiego goloso.
    if (!best) {
      units.forEach((u, i) => {
        const l = order(u, cands(u));
        if (l.length) { const e = l[0]; chosen[i] = e.id; shiftsOf[e.id].push({ start: u.start, end: u.end, date: u.date }); assigned[e.id] += u.end - u.start; } else chosen[i] = null;
      });
      leaf();
    }
    if (input.rules && (input.rules.unitedRests || input.rules.weekendRotation || input.rules.prefs)) best.shifts = refine(best.shifts);
    const shifts = keep.concat(locked, best.shifts).map((s, i) => ({ id: s.id || 'g' + i + '-' + s.empId + '-' + s.date, locked: !!s.locked, ...s }));
    return { shifts, nodes, exhausted: nodes > budget, algorithm: 'euristica-mrv-backtracking', algorithmVersion: '0.1' };
  }

  // ---------- Validazione e diagnostica ----------
  function storeName(input, id) { const s = input.stores.find(x => x.id === id); return s ? s.name : id; }
  const MESI = ['gennaio', 'febbraio', 'marzo', 'aprile', 'maggio', 'giugno', 'luglio', 'agosto', 'settembre', 'ottobre', 'novembre', 'dicembre'];
  /** Giorno nei messaggi: «giovedì 31 dicembre». */
  function dayLabel(date) { return GIORNI[dow(date)] + ' ' + Number(date.slice(8, 10)) + ' ' + MESI[Number(date.slice(5, 7)) - 1]; }

  /**
   * Controlli del piano, eventualmente limitati a ciò che si pubblica:
   * - opts.storeIds: solo alcuni negozi (coperture e turni di quei negozi, controlli personali di chi ci lavora);
   * - opts.from / opts.to (AAAA-MM-GG): solo alcuni giorni, per la pubblicazione mensile.
   * I controlli personali della settimana (ore, limiti settimanali) bloccano solo se la settimana è tutta nel periodo:
   * in una settimana a cavallo di due mesi diventano avvisi, da rivedere quando si pianifica l'altro mese.
   */
  function validate(input, shifts, opts) {
    const all = validateAll(input, shifts);
    const o = opts || {};
    const stores = o.storeIds && o.storeIds.length ? new Set(o.storeIds) : null;
    const from = o.from || null, to = o.to || null;
    if (!stores && !from && !to) return all;
    const inDates = d => (!from || d >= from) && (!to || d <= to);
    const ok = s => (!stores || stores.has(s.storeId)) && inDates(s.date);
    const byId = {}; shifts.forEach(s => { byId[s.id] = s; });
    const inScope = new Set(shifts.filter(ok).map(s => s.id));
    const people = new Set(shifts.filter(ok).map(s => s.empId));
    const wholeWeek = input.dates.every(inDates);
    const out = [];
    for (const i of all) {
      const r = i.ref || {};
      let keep;
      if (r.shiftId) keep = inScope.has(r.shiftId) || (i.code === 'sovrapposizione' && people.has(r.empId) && byId[r.shiftId] && inDates(byId[r.shiftId].date));
      else if (r.storeId || r.date) keep = (!r.storeId || !stores || stores.has(r.storeId)) && (!r.date || inDates(r.date));
      else if (r.empId) keep = people.has(r.empId);
      else keep = true;
      if (!keep) continue;
      if (!wholeWeek && i.level === 'bloccante' && r.empId && !r.shiftId && !r.date) {
        out.push(Object.assign({}, i, { level: 'avviso', msg: i.msg + ' (settimana a cavallo di due mesi: da completare con il mese accanto)' }));
      } else out.push(i);
    }
    return out;
  }
  function validateAll(input, shifts) {
    const issues = [];
    const add = (level, code, msg, ref, action) => issues.push({ level, code, msg, ref: ref || {}, action: action || '' });
    const byEmp = {}; input.employees.forEach(e => { byEmp[e.id] = []; });
    shifts.forEach(s => { (byEmp[s.empId] = byEmp[s.empId] || []).push(s); });
    const empById = {}; input.employees.forEach(e => { empById[e.id] = e; });

    // Configurazione: fasce escluse perché fuori orario
    input.stores.forEach(st => Object.entries(st.days).forEach(([date, day]) => day.excluded.forEach(x => {
      add(x.type === 'overlap' ? 'bloccante' : 'avviso', 'fascia-fuori-orario',
        `${st.name} — ${dayLabel(date)}: la fascia ${fmtRange(x.start, x.end)} supera l'orario di apertura (${day.ranges.map(r => fmtRange(r[0], r[1])).join(', ')}).`,
        { storeId: st.id, date }, x.type === 'overlap' ? 'Correggere l\'orario o togliere la compresenza in quel giorno.' : 'La fascia non è richiesta: correggere l\'orario o disattivare la fascia per il negozio.');
    })));

    // Copertura
    input.stores.forEach(st => Object.entries(st.days).forEach(([date, day]) => day.reqs.forEach(r => {
      const cov = shifts.filter(s => s.storeId === st.id && s.date === date && s.templateId === r.templateId && s.kind !== 'extra');
      if (cov.length < r.staff) {
        const why = explainUncovered(input, r, byEmp);
        add('bloccante', r.type === 'overlap' ? 'compresenza-scoperta' : 'copertura-mancante',
          `${st.name} — ${dayLabel(date)}, ${fmtRange(r.start, r.end)}${r.type === 'overlap' ? ' (compresenza)' : ''}: ${why.text}`,
          { storeId: st.id, date, templateId: r.templateId }, why.action);
      } else if (cov.length > r.staff) {
        add('bloccante', 'doppia-copertura', `${st.name} — ${dayLabel(date)}, ${fmtRange(r.start, r.end)}: ${cov.length} persone su ${r.staff} richieste.`, { storeId: st.id, date }, 'Marcare i turni in eccesso come extra o rimuoverli.');
      }
    })));

    // Turni
    shifts.forEach(s => {
      const e = empById[s.empId];
      const st = input.stores.find(x => x.id === s.storeId);
      const day = st && st.days[s.date];
      const where = `${st ? st.name : s.storeId} — ${dayLabel(s.date)} ${fmtRange(s.start, s.end)}`;
      if (!e) { add('bloccante', 'persona-inattiva', `${where}: persona non attiva o non appartenente all'azienda.`, { shiftId: s.id }, 'Riassegnare il turno.'); return; }
      if (!day) { add('bloccante', 'negozio-inattivo', `${where}: negozio non attivo.`, { shiftId: s.id }); return; }
      if (!day.ranges.length) add('bloccante', 'negozio-chiuso', `${e.name}, ${where}: il negozio è chiuso.`, { shiftId: s.id, empId: e.id }, 'Spostare il turno in un giorno di apertura.');
      else if (!within(day.ranges, s.start, s.end)) add('bloccante', 'fuori-apertura', `${e.name}, ${where}: il turno esce dall'orario di apertura.`, { shiftId: s.id, empId: e.id });
      const t = input.templates[s.templateId];
      if (!t || !t.enabled || t.start !== s.start || t.end !== s.end) add('bloccante', 'orario-non-abilitato', `${e.name}, ${where}: orario non presente tra le fasce abilitate.`, { shiftId: s.id, empId: e.id }, 'Un amministratore deve abilitare la fascia.');
      else if (!e.allowedTemplateIds.has(s.templateId)) add('bloccante', 'fascia-non-ammessa', `${e.name}, ${where}: fascia non utilizzabile da questa persona.`, { shiftId: s.id, empId: e.id }, 'Ampliare le fasce della persona o autorizzare un\'eccezione.');
      if (e.absent && e.absent[s.date]) { const ab = e.absent[s.date]; add('bloccante', 'assenza', `${e.name}, ${where}: è assente (${(ABSENCE_KINDS[ab.kind] || ABSENCE_KINDS.altro)[0].toLowerCase()} dal ${dayLabel(ab.from).slice(0, 3)} ${Number(ab.from.slice(8))}/${Number(ab.from.slice(5, 7))} al ${Number((ab.to || ab.from).slice(8))}/${Number((ab.to || ab.from).slice(5, 7))}).`, { shiftId: s.id, empId: e.id }, 'Riassegnare il turno o togliere l\'assenza.'); }
      else if (!within(e.avail[s.date], s.start, s.end)) add('bloccante', 'indisponibile', `${e.name}, ${where}: la persona non è disponibile.`, { shiftId: s.id, empId: e.id }, 'Riassegnare o aggiornare la disponibilità.');
      if (s.kind === 'extra') add('avviso', 'extra', `${e.name}, ${where}: EXTRA · oltre copertura, aggiunto per raggiungere il target.`, { shiftId: s.id, empId: e.id });
      // (la durata massima del turno non è più un limite: le durate sono quelle delle fasce)
    });

    // Persone
    input.employees.forEach(e => {
      const list = (byEmp[e.id] || []).slice().sort((a, b) => a.date.localeCompare(b.date) || a.start - b.start);
      for (let i = 1; i < list.length; i++) for (let j = 0; j < i; j++) if (list[j].date === list[i].date && overlaps(list[i], list[j])) {
        add('bloccante', 'sovrapposizione', `${e.name} — ${dayLabel(list[i].date)}: turni sovrapposti in ${storeName(input, list[j].storeId)} ${fmtRange(list[j].start, list[j].end)} e ${storeName(input, list[i].storeId)} ${fmtRange(list[i].start, list[i].end)}.`, { empId: e.id, shiftId: list[i].id }, 'Spostare uno dei due turni.');
      }
      if (input.rules && input.rules.oneShiftPerDay) for (let i = 1; i < list.length; i++) {
        const manual = e.manualTemplateIds || new Set();
        if (list[i].date === list[i - 1].date && !overlaps(list[i], list[i - 1]) && !manual.has(list[i].templateId) && !manual.has(list[i - 1].templateId)) {
          const pair = `${storeName(input, list[i - 1].storeId)} ${fmtRange(list[i - 1].start, list[i - 1].end)} e ${storeName(input, list[i].storeId)} ${fmtRange(list[i].start, list[i].end)}`;
          // Forzato da un amministratore (shift.forced): resta un avviso ben visibile, non blocca la pubblicazione.
          if (list[i].forced || list[i - 1].forced) add('avviso', 'doppio-turno-forzato', `${e.name} — ${dayLabel(list[i].date)}: due turni nello stesso giorno (${pair}), ${hours(list[i].end - list[i].start + list[i - 1].end - list[i - 1].start)} in tutto. Assegnati da un amministratore nonostante la regola.`,
            { empId: e.id, shiftId: list[i].forced ? list[i].id : list[i - 1].id }, 'Se non è voluto, sposta uno dei due turni.');
          else add('bloccante', 'doppio-turno', `${e.name} — ${dayLabel(list[i].date)}: due turni nello stesso giorno (${pair}).`,
            { empId: e.id, shiftId: list[i].id }, 'Spostare uno dei due turni su un altro giorno o a un collega.');
        }
      }
      const tot = list.reduce((n, s) => n + s.end - s.start, 0);
      const durs = [...e.allowedTemplateIds].map(id => input.templates[id].duration);
      const oneTxt = e.exception ? ' (eccezione della settimana)' : '';
      // Il target è libero (qualsiasi numero di ore). Se con le durate delle fasce non si raggiunge esattamente, è solo un avviso.
      const composable = e.exception || compose(e.target, durs);
      const monthly = input.rules && input.rules.hoursCheck === 'mese' && !e.exception; // le ore si controllano sul mese: in settimana solo informazione
      if (!composable) {
        add('avviso', 'target-non-componibile', `${e.name}: il target di ${hours(e.target)} non è raggiungibile con turni da ${[...new Set(durs)].map(hours).join(', ') || 'nessuna durata'} (assegnate ${hours(tot)}).`, { empId: e.id },
          'Aggiungi a mano un turno di durata diversa, oppure accetta le ore effettive con «Accetta … ore», o cambia il target.');
      }
      if (composable && tot < e.target) {
        const manualMissing = e.manualTemplateIds && e.manualTemplateIds.size && !list.some(s => e.manualTemplateIds.has(s.templateId));
        if (manualMissing) add('bloccante', 'target-mancante', `${e.name}: target ${hours(e.target)} (eccezione autorizzata), assegnate ${hours(tot)}; mancano ${hours(e.target - tot)}: il turno autorizzato va aggiunto a mano.`, { empId: e.id },
          `Aggiungere a mano il turno ${[...e.manualTemplateIds].map(id => input.templates[id] ? fmtRange(input.templates[id].start, input.templates[id].end) : '').join(', ')} in un giorno a scelta, anche accanto a un altro turno.`);
        else {
          // Senza turni extra automatici le ore mancanti sono un avviso (salvo un'eccezione della settimana).
          const soft = input.rules && !input.rules.extras && !e.exception;
          add(monthly ? 'info' : soft ? 'avviso' : 'bloccante', 'target-mancante', `${e.name}: target ${hours(e.target)}${oneTxt}, assegnate ${hours(tot)}; mancano ${hours(e.target - tot)}${explainDeficit(input, e, list)}`, { empId: e.id },
            soft ? 'Se servono, aggiungi a mano un turno extra (anche trascinando il nome dalla legenda); oppure cambia il target della settimana.' : 'Aggiungere un turno, ampliare la disponibilità o cambiare il target della settimana.');
        }
      } else if (tot > e.target) {
        add(monthly ? 'info' : 'bloccante', 'target-superato', `${e.name}: target ${hours(e.target)}${oneTxt}, assegnate ${hours(tot)}; ${hours(tot - e.target)} in eccesso.`, { empId: e.id }, 'Rimuovere o accorciare un turno.');
      }
      const md = limitOn(e, 'maxDays'); const nd = new Set(list.map(s => s.date)).size; if (md != null && nd > md) add('bloccante', 'limite', `${e.name}: ${nd} giorni lavorati oltre il limite di ${md}.`, { empId: e.id });
      // Riposo minimo tra due turni (anche rispetto alla settimana precedente) e giorni di fila.
      const mr = limitFor(input, e, 'minRestMinutes');
      if (mr != null) list.forEach(s => {
        const gap = restTooShort(input, e, s, list.filter(o => o.date < s.date), mr);
        if (gap != null) add('bloccante', 'limite', `${e.name}, ${dayLabel(s.date)} ${fmtRange(s.start, s.end)}: solo ${hours(gap)} di riposo dal turno prima, meno del minimo di ${hours(mr)}.`, { empId: e.id, shiftId: s.id }, 'Spostare uno dei due turni.');
      });
      const mc = limitFor(input, e, 'maxConsecutiveDays');
      if (mc != null) { const run = longestRun(input, e, new Set(list.map(s => s.date))); if (run > mc) add('bloccante', 'limite', `${e.name}: ${run} giorni di fila, oltre il massimo di ${mc}.`, { empId: e.id }, 'Dare un giorno di riposo in mezzo.'); }
      const unwanted = list.filter(s => prefFor(input, e, s) === 'no');
      if (unwanted.length) add('avviso', 'preferenza', `${e.name}: ${unwanted.length} ${unwanted.length === 1 ? 'turno' : 'turni'} in ${unwanted.length === 1 ? 'un momento' : 'momenti'} che avrebbe preferito evitare (${unwanted.map(s => dayLabel(s.date).slice(0, 3) + ' ' + PARTS[dayPart(input, s)]).join(', ')}).`, { empId: e.id, shiftId: unwanted[0].id }, 'Se si può, scambia il turno con un collega (trascinandolo): è solo una preferenza, non un divieto.');
      if (input.rules && input.rules.unitedRests && list.length && !restsUnited(input, list)) {
        const rest = input.dates.filter(d => !list.some(s => s.date === d));
        add('avviso', 'riposi-separati', `${e.name}: riposa ${rest.length} giorni ma non di seguito (${rest.map(d => dayLabel(d).slice(0, 3)).join(', ')}; domenica e lunedì contano come di seguito).`, { empId: e.id }, 'Spostare un turno per unire i riposi, oppure lasciare così.');
      }
      const gap = alternationGap(input, e, list);
      if (gap) add(input.rules.alternation, 'alternanza', `${e.name}: in settimana fa solo turni di ${PARTS[gap]} (${list.length}); mattine e pomeriggi vanno alternati.`, { empId: e.id },
        `Scambiare un turno di ${PARTS[gap]} con uno di ${PARTS[gap === 'M' ? 'P' : 'M']} di un collega (trascinandolo) o rigenerare la proposta.`);
      if (e.targetSource === 'ridotto per assenza') add('info', 'assenza-ore', `${e.name}: assente ${e.absentDays} ${e.absentDays === 1 ? 'giorno' : 'giorni'} questa settimana: ore ridotte da ${hours(e.baseTarget)} a ${hours(e.target)}.`, { empId: e.id });
      if (e.exception) {
        const x = e.exception, tp = [...(x.templateIds || [])].filter(id => input.templates[id]).map(id => fmtRange(input.templates[id].start, input.templates[id].end));
        add('info', 'eccezione', `${e.name}: ${hours(x.targetMinutes)} invece di ${hours(e.baseTarget)} questa settimana (eccezione accettata da ${x.by || 'un amministratore'}${x.at ? ' il ' + x.at : ''} — «${x.reason}»)${tp.length ? '; turno di durata diversa: ' + tp.join(', ') : ''}.`, { empId: e.id });
      }
    });
    const rank = { bloccante: 0, avviso: 1, info: 2 };
    return issues.sort((a, b) => rank[a.level] - rank[b.level]);
  }

  function explainUncovered(input, r, byEmp) {
    const count = {};
    input.employees.forEach(e => {
      const others = (byEmp[e.id] || []).filter(s => !(s.storeId === r.storeId && s.date === r.date && s.templateId === r.templateId));
      const tot = others.reduce((n, s) => n + s.end - s.start, 0);
      let why = reasonCannot(input, e, r, others, tot) || 'libera';
      if (why === 'libera' && input.rules && input.rules.baseStoreOnly && e.baseStoreId && e.baseStoreId !== r.storeId) why = 'altro-negozio';
      count[why] = (count[why] || 0) + 1;
    });
    if (count.libera) return { text: `copertura mancante; ${count.libera === 1 ? '1 persona compatibile ancora assegnabile' : count.libera + ' persone compatibili ancora assegnabili'}.`, action: 'Assegnare manualmente o rigenerare.' };
    const lab = { indisponibile: 'indisponibili', sovrapposizione: 'già in turno', 'doppio-turno': 'già in turno quel giorno', target: 'già al target', fascia: 'fascia non ammessa', negozio: 'negozio non ammesso', assenza: 'assenti', limite: 'al limite contrattuale', riposo: 'senza il riposo minimo', consecutivi: 'al massimo di giorni di fila', 'altro-negozio': 'di altri negozi' };
    if (count['altro-negozio']) {
      const parts = Object.entries(count).filter(([k]) => k !== 'altro-negozio').map(([k, n]) => `${n} ${lab[k]}`);
      return { text: `nessuna persona di questo negozio disponibile${parts.length ? ' (' + parts.join(', ') + ')' : ''}; ${count['altro-negozio'] === 1 ? '1 persona di un altro negozio potrebbe coprirlo' : count['altro-negozio'] + ' persone di altri negozi potrebbero coprirlo'}.`,
        action: 'Il generatore non sposta le persone tra negozi: assegnala a mano (il turno resta bloccato quando rigeneri).' };
    }
    const parts = Object.entries(count).map(([k, n]) => `${n} ${lab[k]}`);
    return { text: `nessuna persona disponibile e compatibile (${parts.join(', ') || 'nessuna persona'}).`, action: count.target ? 'Alzare il target di una persona o aggiungere personale.' : 'Aggiungere disponibilità o personale.' };
  }
  function explainDeficit(input, e, list) {
    const tot = list.reduce((n, s) => n + s.end - s.start, 0);
    let free = 0;
    input.stores.forEach(st => Object.entries(st.days).forEach(([date, day]) => day.slots.forEach(tid => {
      const t = input.templates[tid];
      if (!reasonCannot(input, e, { storeId: st.id, date, templateId: tid, start: t.start, end: t.end }, list, tot)) free++;
    })));
    return free ? '.' : ' e non ci sono turni compatibili.';
  }

  function summary(input, shifts) {
    return input.employees.map(e => {
      const tot = shifts.filter(s => s.empId === e.id).reduce((n, s) => n + s.end - s.start, 0);
      return { empId: e.id, name: e.name, target: e.target, base: e.baseTarget != null ? e.baseTarget : e.target, exception: !!e.exception, assigned: tot, diff: tot - e.target, extra: shifts.filter(s => s.empId === e.id && s.kind === 'extra').length };
    });
  }

  /** Problemi «bloccanti» che sono solo lacune (turni scoperti, ore da completare): si possono pubblicare come orario
   *  provvisorio. Gli altri (sovrapposizioni, indisponibilità, limiti, negozio chiuso…) sono errori veri. */
  const GAP_CODES = new Set(['copertura-mancante', 'compresenza-scoperta', 'doppia-copertura', 'target-mancante', 'target-superato', 'target-non-componibile', 'alternanza']);
  const isGap = i => GAP_CODES.has(i.code);
  /** Le caselle ancora da assegnare, da mostrare alle colleghe in un orario provvisorio. */
  function openSlots(input, issues) {
    return issues.filter(i => (i.code === 'copertura-mancante' || i.code === 'compresenza-scoperta') && i.ref && i.ref.templateId && input.templates[i.ref.templateId])
      .map(i => ({ store_id: i.ref.storeId, date: i.ref.date, template_id: i.ref.templateId, start: input.templates[i.ref.templateId].start, end: input.templates[i.ref.templateId].end, overlap: i.code === 'compresenza-scoperta' }));
  }

  /** Validazione della configurazione, prima della generazione (§7.5). */
  function validateConfig(company) {
    const out = [];
    company.templates.forEach(t => {
      if (t.end <= t.start && !company.settings.allowOvernightShifts) out.push({ level: 'bloccante', msg: `Fascia «${t.name}»: la fine (${fmt(t.end)}) non segue l'inizio (${fmt(t.start)}).` });
    });
    const durs = company.templates.filter(t => t.enabled && t.type !== 'custom').map(t => t.end - t.start);
    company.settings.allowedTargets.forEach(v => { if (!compose(v, durs)) out.push({ level: 'avviso', msg: `Il target ${hours(v)} non è componibile con le fasce abilitate.` }); });
    company.employees.forEach(e => {
      const ids = (e.profile && e.profile.templateIds) || company.templates.filter(t => t.type !== 'custom').map(t => t.id);
      if (!company.templates.some(t => t.enabled && ids.includes(t.id))) out.push({ level: 'bloccante', msg: `${e.firstName} ${e.lastName}: nessuna fascia utilizzabile.` });
    });
    return out;
  }

  return { easter, holidays, monthOfWeek, weeksOfMonth, monthDays, weeksTouching, baseHours, monthSheet, proposeMonthHours, GIORNI, toMin, fmt, fmtRange, hours, addDays, dow, weekStartOf, weekDates, overlaps, within, compose,
    resolveOpening, resolveInput, employeeTarget, employeeAvailability, allowedTargets, exceptionFor, ABSENCE_KINDS, absenceOn, prefFor, overlapRequired, isGap, openSlots, GAP_CODES, restsUnited,
    reasonCannot, generate, validate, summary, validateConfig };
});
