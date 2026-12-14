/* Importazione di un mese da testo (il foglio cartaceo, trascritto): un giorno per riga.
 *
 *   TURNOCHIARO-IMPORT 1
 *   mese: 2026-12
 *   negozio: Grande Mela
 *   2026-12-01: Katia 9-15, Anna 15-21, Vittoria REC
 *   2026-12-25: chiuso Natale
 *   2026-11-30: Anna 9-15 @Adigeo
 *
 * Dopo «orario» si può scrivere: riposo (ignorato), REC (recupero ore), ferie, permesso, malattia.
 * Sostituisce i turni dei soli giorni scritti, per i soli negozi nominati; non tocca gli altri giorni.
 * Lavora sui dati dell'app come una modifica a mano: il salvataggio e i controlli del server restano quelli di sempre. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./engine.js'));
  else root.TurnoImporter = factory(root.TurnoEngine);
})(typeof self !== 'undefined' ? self : this, function (E) {
  'use strict';
  const FORMAT = 'TURNOCHIARO-IMPORT 1';
  const norm = v => String(v || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ').trim().toLowerCase();
  const newId = () => (typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : 'id' + Date.now().toString(36) + Math.random().toString(36).slice(2));
  const KEYWORDS = { riposo: 'riposo', r: 'riposo', rec: 'recupero', 'r.ore': 'recupero', 'r ore': 'recupero', recupero: 'recupero', ferie: 'ferie', perm: 'permesso', permesso: 'permesso', mal: 'malattia', malattia: 'malattia' };
  const TIME = '\\d{1,2}(?:[:.]\\d{2})?';
  const ITEM = new RegExp('^(.+?)\\s+(' + TIME + '\\s*[-–—]\\s*' + TIME + '|riposo|r\\.?\\s?ore|recupero|rec|ferie|permesso|perm|malattia|mal|r)\\s*(?:@\\s*(.+))?$', 'i');
  const hm = h => { const m = String(h).trim().match(/^(\d{1,2})(?:[:.](\d{2}))?$/); if (!m) return NaN; const v = Number(m[1]) * 60 + Number(m[2] || 0); return Number(m[1]) <= 24 && Number(m[2] || 0) < 60 ? v : NaN; };
  const validDate = d => { if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return false; const t = new Date(d + 'T12:00:00Z'); return !isNaN(t) && t.toISOString().slice(0, 10) === d; };
  const hash = s => { let h = 5381; for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0; return (h >>> 0).toString(36); };

  /** Legge il testo. Restituisce { month, store, rows, closed, errors, dates, hash }; non cambia niente. */
  function parse(text) {
    const out = { month: '', store: '', rows: [], closed: [], errors: [], dates: [], hash: hash(String(text || '').trim()) };
    const lines = String(text || '').replace(/\r/g, '').split('\n');
    let head = false;
    lines.forEach((raw, i) => {
      const line = raw.replace(/#.*$/, '').trim(), n = i + 1; if (!line) return;
      if (!head) { if (norm(line) !== norm(FORMAT)) out.errors.push({ line: n, msg: `La prima riga deve essere «${FORMAT}».` }); head = true; return; }
      let m = line.match(/^(mese|negozio)\s*:\s*(.+)$/i);
      if (m) { if (norm(m[1]) === 'mese') { if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(m[2].trim())) out.errors.push({ line: n, msg: 'Il mese va scritto come 2026-12.' }); else out.month = m[2].trim(); } else out.store = m[2].trim(); return; }
      m = line.match(/^(\d{4}-\d{2}-\d{2})\s*:\s*(.*)$/);
      if (!m) { out.errors.push({ line: n, msg: `Riga non riconosciuta: «${line.slice(0, 50)}».` }); return; }
      const date = m[1]; if (!validDate(date)) { out.errors.push({ line: n, msg: `Data non valida: ${date}.` }); return; }
      out.dates.push(date);
      const closed = m[2].match(/^chiuso\b\s*(.*)$/i);
      if (closed) { out.closed.push({ line: n, date, reason: closed[1].trim() }); return; }
      m[2].split(',').map(s => s.trim()).filter(Boolean).forEach(item => {
        const it = item.match(ITEM);
        if (!it) { out.errors.push({ line: n, msg: `${date}: non capisco «${item.slice(0, 40)}» (serve «Nome 9-15», «Nome REC» o «Nome riposo»).` }); return; }
        const what = it[2].replace(/\s+/g, ' ').trim(), kw = KEYWORDS[what.toLowerCase().replace(/\s+/g, ' ')] || KEYWORDS[what.toLowerCase().replace(/[\s.]/g, '.')];
        const row = { line: n, date, name: it[1].trim(), store: it[3] ? it[3].trim() : '' };
        if (kw === 'riposo') row.kind = 'riposo';
        else if (kw) { row.kind = 'assenza'; row.abs = kw; }
        else {
          const [a, b] = what.split(/\s*[-–—]\s*/).map(hm);
          if (!(a >= 0 && b > a && b <= 1440)) { out.errors.push({ line: n, msg: `${date}: orario non valido «${what}».` }); return; }
          Object.assign(row, { kind: 'turno', start: a, end: b });
        }
        out.rows.push(row);
      });
    });
    if (!head) out.errors.push({ line: 1, msg: 'Il testo è vuoto.' });
    if (!out.month && !out.errors.length) out.errors.push({ line: 2, msg: 'Manca la riga «mese: 2026-12».' });
    if (out.rows.length > 800) out.errors.push({ line: 0, msg: 'Troppe righe: un mese alla volta.' });
    if (out.month) {
      const [y, mo] = out.month.split('-').map(Number), a = E.addDays(out.month + '-01', -7), b = E.addDays(new Date(Date.UTC(y, mo, 0)).toISOString().slice(0, 10), 7);
      out.dates.filter(d => d < a || d > b).slice(0, 1).forEach(d => out.errors.push({ line: 0, msg: `La data ${d} è lontana dal mese ${out.month}.` }));
    }
    out.dates = [...new Set(out.dates)].sort();
    return out;
  }

  /** Chi è ogni nome del testo: per nome, per nome già usato in passato (alias), per scelta; null = da scegliere. */
  function resolvePeople(c, parsed, choices) {
    choices = choices || {}; const al = (c.settings && c.settings.importAliases) || {}, seen = new Map();
    parsed.rows.filter(r => r.kind !== 'riposo').forEach(r => { const k = norm(r.name); if (!seen.has(k)) seen.set(k, r.name); });
    return [...seen].map(([key, name]) => {
      const ch = choices[key];
      if (ch === '-') return { key, name, emp: null, how: 'ignorata' };
      if (ch === '+') return { key, name, emp: null, how: 'nuova' };
      const byId = ch && c.employees.find(e => e.id === ch);
      if (byId) return { key, name, emp: byId, how: 'scelta' };
      const exact = c.employees.find(e => norm(e.firstName) === key || norm(e.firstName + ' ' + (e.lastName || '')) === key);
      if (exact) return { key, name, emp: exact, how: 'nome' };
      const viaAlias = al[key] && c.employees.find(e => e.id === al[key]);
      if (viaAlias) return { key, name, emp: viaAlias, how: 'alias' };
      return { key, name, emp: null, how: null };
    });
  }

  /** Mette i dati nell'azienda `c` (la cambia). opts: { storeId, choices, by, now }. Restituisce un riepilogo. */
  function apply(c, parsed, opts) {
    opts = opts || {}; const by = opts.by || 'Importazione', log = [];
    if (parsed.errors.length) throw new Error(parsed.errors[0].msg);
    const main = c.stores.find(s => s.id === opts.storeId) || c.stores.find(s => norm(s.name) === norm(parsed.store));
    if (!main) throw new Error('Scegli il negozio principale.');
    c.settings = c.settings || {};
    const people = resolvePeople(c, parsed, opts.choices), pending = people.find(p => !p.how);
    if (pending) throw new Error(`Chi è «${pending.name}»? Scegli una persona, creala oppure ignorala.`);
    // persone
    const created = [], emp = {}, aliases = (c.settings.importAliases = c.settings.importAliases || {});
    for (const p of people) {
      if (p.how === 'ignorata') continue;
      let e = p.emp;
      if (p.how === 'nuova') {
        let k = c.employees.length + 1, code; do { code = 'P' + String(k++).padStart(3, '0'); } while (c.employees.some(x => x.code === code));
        e = { id: newId(), code, firstName: p.name, lastName: '', baseStoreId: main.id, role: '', active: true, color: '',
          profile: { defaultTarget: null, allowedTargets: null, templateIds: null, storeIds: null }, availability: {}, weeks: {}, monthHours: {}, absences: [], preferences: {},
          limits: { maxDays: { enabled: false, value: 6 } } };
        c.employees.push(e); created.push(p.name);
      }
      emp[p.key] = e;
      if (p.how === 'scelta' || p.how === 'nuova') aliases[p.key] = e.id;
    }
    const rows = parsed.rows.filter(r => r.kind === 'turno' && emp[norm(r.name)]);
    // negozi: quelli nominati altrove; se non esistono si creano chiusi, aperti solo nei giorni importati
    const storeFor = name => {
      if (!name || norm(name) === norm(main.name)) return main;
      let s = c.stores.find(x => norm(x.name) === norm(name));
      if (!s) {
        let k = 1, code; const base = norm(name).replace(/[^a-z0-9]/g, '').slice(0, 4).toUpperCase() || 'NEG';
        do { code = base + (k > 1 ? k : ''); k++; } while (c.stores.some(x => x.code === code));
        s = { id: newId(), code, name, address: '', active: true, opening: { 0: [], 1: [], 2: [], 3: [], 4: [], 5: [], 6: [] }, exceptions: {}, overlapDays: {}, templateIds: null, monthBudgets: {} };
        c.stores.push(s); log.push(`Negozio creato: ${name} (chiuso, aperto solo nei giorni importati)`);
      }
      if (s.active === false) s.active = true;
      return s;
    };
    rows.forEach(r => { r.storeObj = storeFor(r.store); });
    const tplFor = (start, end, store) => {
      let t = c.templates.find(x => x.start === start && x.end === end && x.enabled && (!x.storeId || x.storeId === store.id));
      if (!t) { t = { id: newId(), name: 'Speciale ' + E.fmtRange(start, end), start, end, type: 'custom', enabled: true, enabledBy: by, enabledAt: opts.now || '' }; c.templates.push(t); log.push(`Fascia creata: ${t.name}`); }
      return t;
    };
    const ovlTpl = c.templates.find(t => t.type === 'overlap' && t.enabled);
    // giorni importati: quelli con almeno un turno o un giorno chiuso
    const dates = [...new Set(rows.map(r => r.date).concat(parsed.closed.map(x => x.date)))].sort();
    const stores = [...new Set(rows.map(r => r.storeObj).concat(parsed.closed.length ? [main] : []))];
    // orari e fasce del giorno: chiusure, orari più larghi del solito, fasce speciali, compresenza sì/no
    for (const s of stores) {
      for (const d of dates) {
        const list = rows.filter(r => r.storeObj === s && r.date === d), cl = s === main ? parsed.closed.find(x => x.date === d) : null;
        const ex = {};
        if (cl) { ex.ranges = []; ex.reason = cl.reason || 'Chiuso'; }
        else if (list.length) {
          const prev = s.exceptions && s.exceptions[d], open = prev && Array.isArray(prev.ranges) ? prev.ranges : (E.resolveOpening(c, Object.assign({}, s, { exceptions: {} }), d).ranges || []);
          const outside = list.some(x => !open.some(([a, b]) => a <= x.start && b >= x.end));
          const tpls = list.map(x => tplFor(x.start, x.end, s)), custom = tpls.some(t => t.type === 'custom');
          const ovl = !!ovlTpl && list.some(x => x.start === ovlTpl.start && x.end === ovlTpl.end);
          if (outside) { const all = open.concat(list.map(x => [x.start, x.end])); ex.ranges = [[Math.min(...all.map(r => r[0])), Math.max(...all.map(r => r[1]))]]; }
          if (ovl !== E.overlapRequired(Object.assign({}, s, { exceptions: {} }), d)) ex.overlap = ovl;
          if (outside || custom) { ex.templateIds = [...new Set(tpls.map(t => t.id))]; ex.overlap = ovl; }
        }
        s.exceptions = s.exceptions || {};
        if (Object.keys(ex).length) { const old = s.exceptions[d] || {}; s.exceptions[d] = Object.assign({}, old, ex, { reason: ex.reason || (ex.overlap ? 'Compresenza' : 'Senza compresenza') }); }
        else if (s.exceptions[d] && !Array.isArray(s.exceptions[d].ranges)) delete s.exceptions[d];
      }
    }
    // turni: sostituiscono quelli dei giorni scritti, solo nei negozi nominati (bloccati: «Genera» non li tocca)
    const touched = new Set(stores.map(s => s.id)), summary = [], weeks = [...new Set(dates.map(d => E.weekStartOf(d, 0)))].sort();
    for (const w of weeks) {
      const p = c.plans[w] || (c.plans[w] = { status: 'bozza', version: 1, shifts: [], versions: [] });
      const wd = new Set(E.weekDates(w).filter(d => dates.includes(d))), before = p.shifts.length;
      if (p.status === 'pubblicato') { p.version = Math.max(p.version, p.maxVersion || 0) + 1; p.maxVersion = p.version; p.scheduleId = null; p.status = 'bozza'; }
      p.shifts = p.shifts.filter(s => !(wd.has(s.date) && touched.has(s.storeId)));
      for (const r of rows.filter(x => wd.has(x.date))) {
        const t = tplFor(r.start, r.end, r.storeObj), e = emp[norm(r.name)];
        p.shifts.push({ id: newId(), empId: e.id, storeId: r.storeObj.id, date: r.date, templateId: t.id, start: r.start, end: r.end, kind: t.type === 'overlap' ? 'overlap' : 'required', locked: true });
        // il foglio è la verità: se la disponibilità esclude il turno, la settimana la apre per quel giorno
        const wk = (e.weeks = e.weeks || {})[w] || (e.weeks[w] = {}), av = E.employeeAvailability(e, w, r.date).ranges;
        if (!av.some(([a, b]) => a <= r.start && b >= r.end)) wk.avail = Object.assign({}, wk.avail, { [E.dow(r.date)]: [[0, 1440]] });
      }
      p.algo = 'importazione da foglio';
      summary.push({ week: w, before, after: p.shifts.length });
    }
    // assenze (REC, ferie…): si rifanno ad ogni importazione dello stesso mese
    let absences = 0;
    c.employees.forEach(e => { if ((e.absences || []).some(a => a.imp === parsed.month)) e.absences = e.absences.filter(a => a.imp !== parsed.month); });
    for (const r of parsed.rows.filter(x => x.kind === 'assenza' && emp[norm(x.name)])) {
      const e = emp[norm(r.name)];
      if ((e.absences || []).some(a => a.from <= r.date && (a.to || a.from) >= r.date && a.kind === r.abs)) continue;
      (e.absences = e.absences || []).push({ id: newId(), from: r.date, to: r.date, kind: r.abs, note: 'Importato dal foglio', imp: parsed.month }); absences++;
    }
    const n = rows.length;
    c.settings.imports = Object.assign({}, c.settings.imports, { [parsed.month]: { at: opts.now || '', by, shifts: n, hash: parsed.hash } });
    return { created, summary, log, storeName: main.name, shifts: n, absences, closed: parsed.closed.length, weeks, dates };
  }

  /** Cosa farebbe l'importazione, senza cambiare niente (lavora su una copia). */
  function preview(c, parsed, opts) {
    opts = opts || {};
    const people = resolvePeople(c, parsed, opts.choices), main = c.stores.find(s => s.id === opts.storeId) || c.stores.find(s => norm(s.name) === norm(parsed.store)) || null;
    const out = { people, main, done: (c.settings && c.settings.imports && c.settings.imports[parsed.month]) || null, errors: parsed.errors.slice(), unresolved: people.filter(p => !p.how),
      shifts: parsed.rows.filter(r => r.kind === 'turno').length, absences: parsed.rows.filter(r => r.kind === 'assenza').length, closed: parsed.closed.length, hours: [], weeks: [], issues: { errors: 0, gaps: 0, msgs: [] }, notes: [] };
    const byP = {}; parsed.rows.filter(r => r.kind === 'turno').forEach(r => { const w = E.weekStartOf(r.date, 0), k = norm(r.name); const o = byP[k] || (byP[k] = { name: r.name, byWeek: {}, total: 0 }); o.byWeek[w] = (o.byWeek[w] || 0) + r.end - r.start; o.total += r.end - r.start; });
    out.hours = Object.values(byP).sort((a, b) => a.name.localeCompare(b.name));
    out.weeks = [...new Set(parsed.dates.map(d => E.weekStartOf(d, 0)))].sort().map(w => { const p = c.plans[w]; return { week: w, shifts: p ? p.shifts.length : 0, published: !!p && p.status === 'pubblicato' }; });
    parsed.rows.filter(r => r.kind === 'turno' && r.store && main && norm(r.store) !== norm(main.name)).forEach(r => { if (!c.stores.some(s => norm(s.name) === norm(r.store)) && !out.notes.includes(`Negozio nuovo: ${r.store}`)) out.notes.push(`Negozio nuovo: ${r.store}`); });
    if (parsed.errors.length || out.unresolved.length || !main) return out;
    try {
      const copy = JSON.parse(JSON.stringify(c)), r = apply(copy, parsed, opts);
      out.created = r.created; out.log = r.log;
      for (const w of r.weeks) {
        const p = copy.plans[w], ds = r.dates.filter(d => E.weekStartOf(d, 0) === w), from = ds[0], to = ds[ds.length - 1];
        const v = E.validate(E.resolveInput(copy, w), p.shifts, { from, to }).filter(i => i.level === 'bloccante');
        v.forEach(i => { if (E.isGap(i)) out.issues.gaps++; else out.issues.errors++; });
        v.slice(0, 4).forEach(i => out.issues.msgs.push(i.msg));
      }
    } catch (e) { out.errors.push({ line: 0, msg: e.message }); }
    return out;
  }

  return { FORMAT, parse, resolvePeople, apply, preview, norm };
});
