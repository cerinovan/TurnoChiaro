// ---------- Regole dei turni: profili, anteprima dell'effetto, ripristino ----------
const RULE_KEYS = ['hoursCheck', 'oneShiftPerDay', 'generatorBaseStoreOnly', 'generatorExtras', 'generatorWeekendRotation', 'generatorUnitedRests', 'alternation'];
const RULE_PRESETS = {
  semplice: { label: 'Semplice', hint: 'Copre i turni richiesti e basta: nessuna regola di equità.',
    v: { hoursCheck: 'mese', oneShiftPerDay: true, generatorBaseStoreOnly: true, generatorExtras: false, generatorWeekendRotation: false, generatorUnitedRests: false, alternation: 'off' } },
  consigliata: { label: 'Con alternanza (consigliata)', hint: 'Copre i turni richiesti e segnala chi fa solo mattine o solo pomeriggi.',
    v: { hoursCheck: 'mese', oneShiftPerDay: true, generatorBaseStoreOnly: true, generatorExtras: false, generatorWeekendRotation: false, generatorUnitedRests: false, alternation: 'avviso' } },
  equa: { label: 'Equa', hint: 'Come «Con alternanza», e in più alterna i weekend e tiene i riposi di seguito.',
    v: { hoursCheck: 'mese', oneShiftPerDay: true, generatorBaseStoreOnly: true, generatorExtras: false, generatorWeekendRotation: true, generatorUnitedRests: true, alternation: 'avviso' } }
};
const rulesOf = c => ({ hoursCheck: c.settings.hoursCheck === 'settimana' ? 'settimana' : 'mese', oneShiftPerDay: c.settings.oneShiftPerDay !== false, generatorBaseStoreOnly: c.settings.generatorBaseStoreOnly !== false, generatorExtras: !!c.settings.generatorExtras,
  generatorWeekendRotation: !!c.settings.generatorWeekendRotation, generatorUnitedRests: !!c.settings.generatorUnitedRests, alternation: (c.settings.alternation || {}).level || 'avviso' });
const presetKey = c => { const r = rulesOf(c); return Object.keys(RULE_PRESETS).find(k => RULE_KEYS.every(x => RULE_PRESETS[k].v[x] === r[x])) || 'personalizzato'; };
function applyRules(c, v) {
  RULE_KEYS.filter(k => k !== 'alternation').forEach(k => { if (k in v) c.settings[k] = v[k]; });
  if ('alternation' in v) c.settings.alternation = Object.assign({}, c.settings.alternation, { level: v.alternation });
}
/** Effetto di una regola: genera da zero la settimana aperta e conta i punti che interessano. */
function ruleMetrics(c, w) {
  const inp = E.resolveInput(c, w), g = E.generate(inp), iss = E.validate(inp, g.shifts), n = codes => iss.filter(i => codes.includes(i.code)).length;
  const mine = e => g.shifts.filter(x => x.empId === e.id), wkend = e => new Set(mine(e).filter(x => { const d = E.weekDates(w).indexOf(x.date); return d === 5 || d === 6; }).map(x => x.date)).size;
  const sep = inp.employees.filter(e => { const l = mine(e), rest = inp.dates.length - new Set(l.map(x => x.date)).size; return l.length && rest > 1 && !E.restsUnited(inp, l); }).length;
  const wk = inp.employees.filter(e => e.target > 0).map(wkend), spread = wk.length ? Math.max(...wk) - Math.min(...wk) : 0;
  return { 'turni scoperti': n(['copertura-mancante', 'compresenza-scoperta']), 'persone con riposi separati': sep, 'differenza di giorni nel weekend tra le persone': spread,
    'persone senza alternanza mattina/pomeriggio': n(['alternanza']), 'persone con ore diverse dal previsto': n(['target-mancante', 'target-superato']), 'turni extra': g.shifts.filter(x => x.kind === 'extra').length,
    'turni fuori dal negozio abituale': g.shifts.filter(x => { const e = inp.employees.find(y => y.id === x.empId); return e && e.baseStoreId && e.baseStoreId !== x.storeId; }).length };
}
/** Cambia una o più regole, mostra l'effetto sulla settimana aperta (con «Annulla») e registra la modifica. */
function setRules(patch, what) {
  const c = co(), before = rulesOf(c);
  let mb = null; try { mb = ruleMetrics(c, st.week); } catch (e) { mb = null; }
  applyRules(c, patch);
  let html = '';
  try {
    const ma = ruleMetrics(c, st.week), ch = Object.keys(ma).filter(k => mb && mb[k] !== ma[k]).map(k => `${k}: ${mb[k]} → ${ma[k]}`);
    html = `<b>Fatto.</b> Sulla settimana ${dlabel(st.week)} – ${dlabel(E.addDays(st.week, 6))} (generata da zero): ${ch.length ? esc(ch.join('; ')) : 'nessuna differenza'}.`;
  } catch (e) { html = '<b>Fatto.</b>'; }
  st.rulePv = { html, undo: before };
  audit('Regole dei turni: ' + what);
}

