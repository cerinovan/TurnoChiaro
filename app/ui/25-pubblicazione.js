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
async function publishPlans(items, scope, label, opts) {
  opts = opts || {};
  const c = co();
  st.pubError = null; setSync('Pubblicazione…');
  try { await D.publish(c, items.map(x => x.p), scope, opts, items.map(x => x.w)); await openCompany(st.cid); say('Pubblicato: ' + label); setSync('Pubblicato'); toast((opts.provisional ? 'Pubblicato come provvisorio: ' : 'Pubblicato: ') + label); }
  catch (err) { st.pubError = err; setSync('Pubblicazione respinta', true); render(); }
}

