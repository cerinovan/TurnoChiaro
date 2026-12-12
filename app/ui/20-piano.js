// ---------- Piano ----------
function plan() {
  const c = co();
  if (!c.plans[st.week]) c.plans[st.week] = { status: 'bozza', version: 1, shifts: [], versions: [] };
  return c.plans[st.week];
}
function editable() {
  const p = plan();
  if (p.status === 'pubblicato') {
    p.version = Math.max(p.version, p.maxVersion || 0) + 1; p.maxVersion = p.version;
    p.scheduleId = null; p.status = 'bozza'; p.shifts = p.shifts.map(s => ({ ...s, id: newId() }));
    audit(`Settimana ${st.week}: aperta bozza v${p.version} da piano pubblicato`);
  }
  return p;
}
const input = () => E.resolveInput(co(), st.week);
/** Giorno già pubblicato per quel negozio e non sbloccato dall'amministratore: non si tocca. */
function lockedAt(p, storeId, date) {
  if (!p || p.unlocked) return false;
  return (p.versions || []).some(v => v.state === 'pubblicato' && (!v.stores || v.stores.includes(storeId)) &&
    (!v.from || date >= v.from) && (!v.to || date <= v.to));
}
/** Giorni bloccati della settimana corrente (per i negozi attivi): elenco di date. */
function lockedDates(p) {
  const c = co(), stores = c.stores.filter(s => s.active !== false && (!st.store || s.id === st.store));
  return E.weekDates(st.week).filter(d => stores.some(s => lockedAt(p, s.id, d)));
}
const lockMsg = () => isAdmin() ? 'Giorno pubblicato: tocca «Sblocca per modificare» per cambiarlo.' : 'Giorno pubblicato: solo un amministratore può sbloccarlo.';
function doGenerate() {
  const p0 = plan(), c = co(), inp = input();
  const frozenSet = new Set(); c.stores.forEach(s => E.weekDates(st.week).forEach(d => { if (lockedAt(p0, s.id, d)) frozenSet.add(s.id + '|' + d); }));
  const p = editable();
  const isFrozen = s => frozenSet.has(s.storeId + '|' + s.date);
  // Con un negozio scelto nel filtro si genera solo quello: i turni degli altri negozi restano com'erano.
  const only = c.stores.find(s => s.id === st.store && s.active !== false);
  const mine = s => !only || s.storeId === only.id;
  const away = s => { const e = c.employees.find(x => x.id === s.empId); return !!(e && e.baseStoreId && e.baseStoreId !== s.storeId); };
  // I giorni già pubblicati restano come sono: i loro turni contano per le ore ma non si toccano.
  const frozen = [...frozenSet];
  const g = E.generate(inp, only
    ? { storeIds: [only.id], frozen, locked: p.shifts.filter(s => mine(s) && !isFrozen(s) && (s.locked || away(s))), keep: p.shifts.filter(s => !mine(s) || isFrozen(s)) }
    : { frozen, locked: p.shifts.filter(s => !isFrozen(s) && (s.locked || away(s))), keep: p.shifts.filter(isFrozen) });
  p.shifts = g.shifts.map(s => ({ ...s, id: newId() }));
  p.algo = g.algorithm + ' ' + g.algorithmVersion;
  audit(`Settimana ${st.week}: proposta generata${only ? ' solo ' + only.name : ''} (${p.shifts.length} turni, ${g.nodes} nodi esplorati${g.exhausted ? ', ricerca interrotta per limite' : ''})`);
  say(only ? `Proposta generata per ${only.name}: gli altri negozi non sono cambiati` : 'Proposta generata');
  render();
}
