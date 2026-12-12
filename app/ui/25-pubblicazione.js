// ---------- Pubblicazione mensile ----------
// Si pubblica un mese alla volta (eventualmente un solo negozio): tutte le settimane che toccano il mese, solo per
// i giorni del mese. Contano solo i problemi di quei giorni; nelle settimane a cavallo di due mesi le ore
// settimanali sono un avviso, da completare con il mese accanto.
const monthOf = w => E.addDays(w, 3).slice(0, 7); // il mese di una settimana è quello del suo giovedì
const monthName = m => new Date(m + '-15T12:00:00').toLocaleDateString('it-IT', { month: 'long' });
const monthBounds = m => { const [y, mo] = m.split('-').map(Number); return [m + '-01', m + '-' + pad(new Date(Date.UTC(y, mo, 0)).getUTCDate())]; };
function monthWeeks(m) { const [f, t] = monthBounds(m), out = []; for (let w = E.weekStartOf(f, 0); w <= t; w = E.addDays(w, 7)) out.push(w); return out; }
/** Il piano pubblicato attuale della settimana copre già questi negozi e giorni? */
function pubCovers(p, storeIds, from, to) {
  if (!p || p.status !== 'pubblicato') return false;
  return (!p.pubStores || (storeIds && storeIds.every(id => p.pubStores.includes(id)))) && (!p.pubFrom || p.pubFrom <= from) && (!p.pubTo || p.pubTo >= to);
}
function monthCheck(m, storeId) {
  const c = co(), [from, to] = monthBounds(m), storeIds = storeId ? [storeId] : null;
  const weeks = monthWeeks(m).map(w => {
    const p = c.plans[w], inp = E.resolveInput(c, w), shifts = p ? p.shifts : [];
    const f = w > from ? w : from, t = E.addDays(w, 6) < to ? E.addDays(w, 6) : to;
    const issues = E.validate(inp, shifts, { storeIds, from: f, to: t }).map(i => ({ ...i, week: w }));
    return { w, p, issues, needs: !pubCovers(p, storeIds, f, t) };
  });
  const issues = weeks.flatMap(x => x.issues);
  const block = issues.filter(i => i.level === 'bloccante');
  return { m, from, to, storeIds, weeks, block, gaps: block.filter(E.isGap), errs: block.filter(i => !E.isGap(i)), warn: issues.filter(i => i.level === 'avviso'), todo: weeks.filter(x => x.needs) };
}
// opts: { provisional } pubblica anche con lacune (turni scoperti, ore da completare); { force, reason } (solo amministratore)
// anche con errori veri. Senza opzioni si pubblica solo se non c'è nessun problema bloccante.
async function publishMonth(m, storeId, opts) {
  opts = opts || {};
  const c = co(), chk = monthCheck(m, storeId);
  if (!chk.todo.length) return;
  if (chk.errs.length && !(opts.force && opts.reason && isAdmin())) return;
  if (chk.gaps.length && !chk.errs.length && !opts.provisional) return;
  const keep = st.week, items = chk.todo.map(x => { st.week = x.w; return { w: x.w, p: editable() }; });
  st.week = keep;
  // Le caselle ancora da assegnare, per ogni settimana, da mostrare alle colleghe.
  const open = {};
  chk.todo.forEach(x => { open[x.w] = E.openSlots(E.resolveInput(c, x.w), x.issues.filter(i => i.level === 'bloccante')).map(o => ({ storeId: o.store_id, date: o.date, templateId: o.template_id, start: o.start, end: o.end, overlap: o.overlap })); });
  const prov = chk.block.length > 0;
  await publishPlans(items, { storeIds: chk.storeIds, from: chk.from, to: chk.to },
    monthName(m) + (storeId ? ' · ' + (c.stores.find(x => x.id === storeId) || {}).name : ''),
    { provisional: prov, force: chk.errs.length > 0, reason: chk.errs.length ? opts.reason : '', open, notify: opts.notify !== false });
}
/** App dimostrativa: gli stessi avvisi del server (prima pubblicazione o turni cambiati), uno per persona anche per più settimane. */
const monthsTxt = ms => { const n = (ms || []).slice().sort().map(m => monthName(m)); return !n.length ? 'del periodo' : 'di ' + (n.length === 1 ? n[0] : n.slice(0, -1).join(', ') + ' e ' + n[n.length - 1]); };
const pubText = r => r.updated ? [`Il tuo orario ${monthsTxt(r.months)} è cambiato`, `${r.added} turni nuovi o spostati, ${r.removed} tolti rispetto alla versione precedente. Ora hai ${r.total} turni.${r.provisional ? ' Gli orari sono ancora provvisori.' : ''}`]
  : [`Orari ${monthsTxt(r.months)} pubblicati`, `Hai ${r.total} turni.${r.provisional ? ' Gli orari sono ancora provvisori.' : ''}`];
function demoPubNotify(c, p, w, days, sc, provisional, batch, month) {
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
    const prev = (c.notifs = c.notifs || []).find(n => n.batch === batch && n.to === e.id);
    if (prev) { const r = prev.ref; r.updated = r.updated || part.updated; r.provisional = r.provisional || part.provisional; r.total += part.total; r.added += part.added; r.removed += part.removed; r.week = r.week < part.week ? r.week : part.week; r.months = [...new Set([...(r.months || []), month])].sort();
      [prev.title, prev.body] = pubText(r); prev.kind = r.updated ? 'orari-aggiornati' : 'orari-pubblicati'; prev.read = false; prev.at = now(); return; }
    const [title, body] = pubText(part);
    c.notifs.unshift({ id: newId(), to: e.id, batch, kind: had ? 'orari-aggiornati' : 'orari-pubblicati', title, body, ref: part, at: now(), ts: new Date().toISOString(), read: false });
  });
}
async function publishPlans(items, scope, label, opts) {
  opts = opts || {};
  const c = co(), sc = scope.storeIds || null;
  if (cloud) {
    st.pubError = null; setSync('Pubblicazione…');
    try { await D.publish(c, items.map(x => x.p), scope, opts); await openCompany(st.cid); say('Pubblicato: ' + label); setSync('Pubblicato'); toast((opts.provisional ? 'Pubblicato come provvisorio: ' : 'Pubblicato: ') + label); }
    catch (err) { st.pubError = err; setSync('Pubblicazione respinta', true); render(); }
    return;
  }
  const batch = newId();
  for (const { w, p } of items) {
    const days = E.weekDates(w).filter(d => (!scope.from || d >= scope.from) && (!scope.to || d <= scope.to));
    const whole = days.length === 7;
    p.versions.forEach(x => { if (x.state === 'pubblicato' && (!sc || (x.stores && x.stores.every(id => sc.includes(id)))) && days[0] <= (x.from || w) && days[days.length - 1] >= (x.to || E.addDays(w, 6))) x.state = 'sostituito'; });
    p.versions.unshift({ n: p.version, state: 'pubblicato', at: now(), by: data.user.name, shifts: p.shifts.length, stores: sc,
      from: whole ? null : days[0], to: whole ? null : days[days.length - 1], summary: E.summary(E.resolveInput(c, w), p.shifts),
      provisional: !!opts.provisional, forced: opts.force ? opts.reason || '' : '',
      snapshot: JSON.stringify({ templates: c.templates, settings: c.settings }) });
    if (opts.notify !== false) demoPubNotify(c, p, w, days, sc, !!opts.provisional, batch, whole ? E.addDays(w, 3).slice(0, 7) : days[0].slice(0, 7));
    p.provisional = !!opts.provisional; p.pubOpenByKey = p.pubOpenByKey || {};
    p.status = 'pubblicato'; p.unlocked = false; p.pubStores = sc; p.pubFrom = whole ? null : days[0]; p.pubTo = whole ? null : days[days.length - 1]; p.pubVersion = p.version;
    p.pubByStore = p.pubByStore || {}; p.pubShiftsByKey = p.pubShiftsByKey || {};
    c.stores.filter(x => !sc || sc.includes(x.id)).forEach(x => days.forEach(d => {
      (p.pubByStore[x.id] = p.pubByStore[x.id] || {})[d] = p.version;
      p.pubShiftsByKey[x.id + '|' + d] = p.shifts.filter(y => y.storeId === x.id && y.date === d).map(y => ({ ...y }));
      p.pubOpenByKey[x.id + '|' + d] = opts.provisional ? ((opts.open || {})[w] || []).filter(o => o.storeId === x.id && o.date === d) : [];
    }));
    audit(`Settimana ${w}: pubblicata v${p.version}${opts.provisional ? ' — PROVVISORIA' : ''}${opts.force ? ' — forzata: ' + opts.reason : ''}${whole ? '' : ` (giorni ${days[0].slice(8)}/${days[0].slice(5, 7)} – ${days[days.length - 1].slice(8)}/${days[days.length - 1].slice(5, 7)})`}${sc ? ' (solo ' + sc.map(id => (c.stores.find(x => x.id === id) || {}).name).join(', ') + ')' : ''}`);
  }
  say('Pubblicato: ' + label); toast((opts.provisional ? 'Pubblicato come provvisorio: ' : 'Pubblicato: ') + label);
  render();
}

