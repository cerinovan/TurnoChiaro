// ---------- Ore del mese: monte ore dei negozi, proroghe, ore di ognuno ----------
const monthTabs = () => staffMode() ? '' : `<div class="ptabs mtabs" role="tablist" aria-label="Passi, calendario o ore"><button type="button" role="tab" data-mtab="passi" aria-selected="${!st.mtab || st.mtab === 'passi'}">Passi</button><button type="button" role="tab" data-mtab="cal" aria-selected="${st.mtab === 'cal'}">Calendario</button><button type="button" role="tab" data-mtab="ore" aria-selected="${st.mtab === 'ore'}">Ore</button></div>`;
const hh = x => E.hours(x).replace(' ore', ' h');
/** Lo sfalso: la parte di un'ora che avanza arrotondando per difetto le ore dovute; se la persona la lavora, va nel saldo come recupero. */
const sfalsoNote = p => p.sfalso ? `<small class="note" title="Ore dovute arrotondate per difetto all'ora: se la persona lavora anche questi ${p.sfalso} minuti, vanno negli extra e quindi nel saldo da recuperare"> (+${p.sfalso} min sfalso)</small>` : '';
/** Ore di un negozio fatte da persone di altri negozi (in copertura) e ore dei suoi titolari fatte altrove. */
const crossNote = r => (r.incoming || r.outgoing) ? `<small class="note"> (titolari ${hh(r.due + (r.sfalso || 0))}${r.incoming ? ` + ${hh(r.incoming)} da altri negozi` : ''}${r.outgoing ? ` − ${hh(r.outgoing)} fatte altrove` : ''})</small>` : '';
const sgn = x => x === 0 ? '0 h' : (x > 0 ? '+' : '−') + hh(Math.abs(x));
const diffTxt = d => d === 0 ? '<span class="okt">torna ✓</span>' : d < 0 ? `<span class="warnt">mancano ${hh(-d)}</span>` : `<span class="warnt">${hh(d)} in più</span>`;
function viewHours() {
  const c = co(), m = st.month, [y, mo] = m.split('-').map(Number), canEdit0 = !staffMode() && c.status === 'attiva';
  const title = new Date(Date.UTC(y, mo - 1, 15)).toLocaleDateString('it-IT', { month: 'long', year: 'numeric', timeZone: 'UTC' });
  const L = ledgerData(); if (!L && canEdit0) loadLedger();
  const full = E.monthSheet(c, m, L || undefined), only = c.stores.find(x => x.id === st.store && x.active !== false);
  // Con un negozio scelto: solo quel negozio, i suoi titolari e chi ci fa dei turni in copertura (non le persone degli altri negozi)
  const sh = only ? Object.assign({}, full, { stores: full.stores.filter(r => r.id === only.id), people: full.people.filter(p => p.baseStoreId === only.id || (p.byStore[only.id] || 0) > 0) }) : full;
  const canEdit = canEdit0 && !sh.closed, nW = sh.weeks.length, eq = (sh.days / 7).toLocaleString('it-IT', { maximumFractionDigits: 1 }), dl = w => `${Number(w.slice(8))}/${Number(w.slice(5, 7))}`;
  const inp = (attr, val, ph) => `<input type="number" inputmode="decimal" min="0" max="${attr.startsWith('data-mb') ? 5000 : 60}" step="0.5" ${attr} value="${val ? val / 60 : ''}" placeholder="${ph || ''}" style="width:5.5em"${canEdit ? '' : ' disabled'}>`;
  const storeRows = sh.stores.map(r => `<tr><th scope="row">${esc(r.name)}</th><td>${inp(`data-mb="${esc(r.id)}|${m}" aria-label="Monte ore di ${esc(r.name)}"`, r.budget, '—')} h</td><td>${hh(r.planned)}</td>
    <td>${r.budget == null ? '<span class="note">scrivi il monte ore</span>' : diffTxt(r.planned - r.budget)}</td><td>${hh(r.expected)}${crossNote(r)}${r.budget != null && r.expected !== r.budget ? ` <span class="note">(${r.expected < r.budget ? 'mancano ' + hh(r.budget - r.expected) : hh(r.expected - r.budget) + ' in più'} rispetto al monte ore)</span>` : ''}</td>
    <td>${canEdit ? `<button type="button" data-mprop="${esc(r.id)}|${m}">Proponi le ore</button>` : ''}</td></tr>`).join('');
  const order = sh.people.slice().sort((a, b) => (c.stores.findIndex(s => s.id === a.baseStoreId) + 1 || 99) - (c.stores.findIndex(s => s.id === b.baseStoreId) + 1 || 99) || a.name.localeCompare(b.name));
  // Tabella compatta: la riga mostra se il mese torna; saldo, correzione e scorciatoie stanno nella riga che si apre.
  const openSet = st.hopen || new Set(), nCols = sh.weeks.length + 6;
  const rows = order.map(p => { const open = openSet.has(p.id), plus = p.weekly - p.base;
    const chip = (min, lbl) => `<button type="button" class="chipbtn${p.weekly === min ? ' on' : ''}" data-mhset="${esc(p.id)}|${m}|${min}"${canEdit ? '' : ' disabled'}>${lbl}</button>`;
    return `<tr class="prow${open ? ' open' : ''}"><th scope="row"><button type="button" class="rowtoggle" data-ptoggle="${esc(p.id)}" aria-expanded="${open}" aria-label="${open ? 'Chiudi' : 'Apri'} i dettagli di ${esc(p.name)}"><span class="chev" aria-hidden="true">${open ? '▾' : '▸'}</span><span>${esc(p.name)}${p.baseStoreId ? `<small class="note"> ${esc((c.stores.find(x => x.id === p.baseStoreId) || {}).name || '')}</small>` : ''}</span></button></th>
    <td>${inp(`data-mh="${esc(p.id)}|${m}" aria-label="Ore a settimana di ${esc(p.name)} in ${esc(title)}"`, p.prorogated ? p.weekly : 0, hh(p.base).replace(' h', ''))} h${p.prorogated ? ` <span class="pill warn">proroga ${plus > 0 ? '+' : ''}${hh(plus).replace(' h', '')}</span>` : ''}</td>
    ${p.cells.map(x => `<td>${x.counted ? hh(x.counted) : '—'}${x.credit ? `<small class="note" title="Ferie e permessi contano come ore pagate"> (${hh(x.credit)} ferie)</small>` : ''}${x.away ? `<small class="note" title="Ore fatte in un altro negozio: contano per lui e per il negozio dove le fa"> (${hh(x.away)} altrove)</small>` : ''}</td>`).join('')}
    <td><b>${hh(p.total)}</b></td><td>${hh(p.due)}${sfalsoNote(p)}</td><td>${diffTxt(p.diff)}</td><td>${balTxt(p)}</td></tr>`
    + (open ? `<tr class="pdetail"><td colspan="${nCols}"><div class="pdt">
        <div class="hnums ledger"><div><small>Contratto base</small><b>${hh(p.base)}</b></div><div><small>Saldo prec.</small><b>${hh(p.opening)}</b></div><div><small>REC</small><b>${p.rec ? hh(p.rec) : '—'}</b></div><div><small>Correzione</small><b>${p.adjust ? sgn(p.adjust) : '—'}</b></div><div><small>Extra</small><b>${p.extra ? '+' + hh(p.extra) : '—'}</b></div><div><small>Saldo a fine mese</small>${balTxt(p)}</div></div>
        <div class="row pdact"><span class="note">Ore a settimana:</span>${chip(p.base, 'Base ' + hh(p.base))}${chip(p.base + 360, '+6 → ' + hh(p.base + 360))}${chip(p.base + 720, '+12 → ' + hh(p.base + 720))}
          <span class="grow"></span><button type="button" data-ledg="${esc(p.id)}">Saldo…</button><button type="button" data-adj="${esc(p.id)}">Correggi ore…</button></div></div></td></tr>` : ''); }).join('');
  const totDue = sh.people.reduce((n, p) => n + p.due, 0), totTot = sh.people.reduce((n, p) => n + p.total, 0);
  // ---- Telefono: un biglietto per negozio e uno per persona (si apre toccando) ----
  const badP = sh.people.filter(p => p.diff !== 0).length, badS = sh.stores.filter(r => r.budget != null && r.planned !== r.budget).length;
  const summary = `<div class="hsum" role="status">${badP || badS ? `<b>${badP}</b> ${badP === 1 ? 'persona non torna' : 'persone non tornano'}${badS ? ` · <b>${badS}</b> ${badS === 1 ? 'negozio' : 'negozi'} da controllare` : ''}` : '<span class="okt">Tutto torna ✓</span>'}</div>`;
  const nStores = sh.stores.map(r => `<section class="card hcard" aria-label="${esc(r.name)}"><h3>${esc(r.name)}</h3>
      <label class="hbud">Monte ore di ${esc(title)} <span>${inp(`data-mb="${esc(r.id)}|${m}" aria-label="Monte ore di ${esc(r.name)}"`, r.budget, '—')} h</span></label>
      <div class="hnums"><div><small>Pianificate</small><b>${hh(r.planned)}</b></div><div><small>Dovute dalle persone</small><b>${hh(r.expected)}</b></div></div>
      ${crossNote(r) ? `<p class="note" style="margin:2px 0">${crossNote(r)}</p>` : ''}
      <p class="hdiff">${r.budget == null ? '<span class="note">Scrivi il monte ore per vedere se torna.</span>' : diffTxt(r.planned - r.budget)}</p>
      ${canEdit ? `<button type="button" class="pri" data-mprop="${esc(r.id)}|${m}">Proponi le ore</button>` : ''}</section>`).join('');
  const nPeople = order.slice().sort((a, b) => (a.diff === 0) - (b.diff === 0) || a.name.localeCompare(b.name)).map(p => {
    const pct = p.due ? Math.min(100, Math.round(p.total / p.due * 100)) : 0, open = st.hopen && st.hopen.has(p.id), plus = p.weekly - p.base;
    const stp = (d, lbl, sym) => `<button type="button" class="step" data-mhstep="${esc(p.id)}|${m}|${d}" aria-label="${lbl}"${canEdit ? '' : ' disabled'}>${sym}</button>`;
    const chip = (min, lbl) => `<button type="button" class="chipbtn${p.weekly === min ? ' on' : ''}" data-mhset="${esc(p.id)}|${m}|${min}"${canEdit ? '' : ' disabled'}>${lbl}</button>`;
    return `<details class="pcard ${p.diff === 0 ? 'ok' : 'bad'}" data-pid="${esc(p.id)}"${open ? ' open' : ''}><summary><span class="pn">${esc(p.name)}</span><span class="pw">${hh(p.weekly)} a settimana${p.prorogated ? ` · proroga ${plus > 0 ? '+' : ''}${hh(plus)}` : ''}</span><span class="pd">${diffTxt(p.diff)}</span><span class="hbar" aria-hidden="true"><i style="width:${pct}%"></i></span></summary>
      <div class="pbody">
        <div class="stepper"><span class="slabel">Ore a settimana di ${esc(title)}</span>${stp(-60, "Un'ora in meno", '−')}<span class="sval"><b>${hh(p.weekly)}</b></span>${stp(60, "Un'ora in più", '+')}</div>
        <div class="row quick" role="group" aria-label="Scorciatoie">${chip(p.base, 'Base ' + hh(p.base))}${chip(p.base + 360, '+6 → ' + hh(p.base + 360))}${chip(p.base + 720, '+12 → ' + hh(p.base + 720))}</div>
        <div class="wkchips" role="group" aria-label="Ore di ogni settimana">${p.cells.map(x => `<button type="button" class="wkchip" data-wkgo="${x.w}" aria-label="Settimana ${dl(x.w)}: ${x.counted ? hh(x.counted) : 'nessuna ora'}"><small>${dl(x.w)}</small><b>${x.counted ? hh(x.counted) : '—'}</b>${x.credit ? '<em>con ferie</em>' : ''}</button>`).join('')}</div>
        <div class="hnums"><div><small>Dovute</small><b>${hh(p.due)}</b>${sfalsoNote(p)}</div><div><small>Totale</small><b>${hh(p.total)}</b></div><div><small>Differenza</small><b>${diffTxt(p.diff)}</b></div></div>
        ${ledgerBlock(p, canEdit0)}
      </div></details>`;
  }).join('');
  const actives = c.stores.filter(x => x.active !== false), fsel = actives.length > 1 ? `<select id="fstore" aria-label="Negozio"><option value="">Tutti i negozi</option>${actives.map(x => `<option value="${esc(x.id)}"${st.store === x.id ? ' selected' : ''}>${esc(x.name)}</option>`).join('')}</select>` : '';
  return `<div class="band toolbar noprint"><div class="page"><div class="row">${monthTabs()}
      <div class="week"><button id="mprev" aria-label="Mese precedente">‹</button><strong class="cap">${esc(title)}</strong><button id="mnext" aria-label="Mese successivo">›</button></div>${fsel}</div></div></div>
  <div class="band hours-narrow" style="padding-top:0"><div class="page">${closeCard(sh, title, canEdit0)}${summary}${nStores}<div class="hlist">${nPeople || '<p class="note">Nessuna persona.</p>'}</div>
    <p class="note">Tocca una persona per cambiare le ore del mese (un'ora alla volta) e vedere le ore di ogni settimana. Ferie e permessi contano come ore pagate.</p></div></div>
  <div class="band hours-wide" style="padding-top:0"><div class="page">
    ${closeCard(sh, title, canEdit0)}
    <section class="card" aria-labelledby="hb"><h2 id="hb">Monte ore dei negozi · ${esc(title)}</h2>
      <p class="note" style="margin-top:0">Il monte ore lo dà l'azienda: è il totale delle ore dei turni del negozio (compresenze comprese). L'obiettivo è che a fine mese il conto torni. «Proponi le ore» parte dai contratti base e distribuisce le ore in più alle persone del negozio, un turno intero a settimana alla volta.</p>
      <div class="scroll"><table class="hours"><thead><tr><th>Negozio</th><th>Monte ore</th><th>Pianificate</th><th>Differenza</th><th>Ore dovute dalle persone</th><th></th></tr></thead><tbody>${storeRows || '<tr><td colspan="6">Nessun negozio.</td></tr>'}</tbody></table></div></section>
    <section class="card" aria-labelledby="hp"><h2 id="hp">Ore delle persone · ${sh.days} giorni</h2>
      <p class="note" style="margin-top:0">«Ore a settimana» è la proroga firmata: se è vuota vale il contratto base. Tocca ▸ davanti a una persona per saldo, correzione e scorciatoie. Il monte ore è mensile: contano solo i giorni di ${esc(title)} (${sh.days} giorni = ${eq} settimane); le settimane a cavallo contano per i giorni che cadono nel mese. Le ore dovute sono quelle × ${eq} settimane. Le ore di ogni settimana possono differire, conta il totale. Ferie e permessi contano come ore pagate.</p>
      <div class="scroll"><table class="hours people"><thead><tr><th>Persona</th><th>Ore a settimana</th>${sh.weekInfo.map(x => `<th>${dl(x.w)}${x.partial ? `<small class="note" style="display:block;font-weight:400">${x.from > x.w ? 'dal ' + dl(x.from) : 'fino al ' + dl(x.to)}</small>` : ''}</th>`).join('')}<th>Totale</th><th>Dovute</th><th>Differenza</th><th>Saldo a fine mese</th></tr></thead>
      <tbody>${rows || `<tr><td colspan="${nCols}">Nessuna persona.</td></tr>`}</tbody>
      <tfoot><tr><th scope="row">Totale</th><td></td>${sh.weeks.map((w, i) => `<td>${hh(sh.people.reduce((n, p) => n + p.cells[i].counted, 0))}</td>`).join('')}<td><b>${hh(totTot)}</b></td><td>${hh(totDue)}</td><td>${diffTxt(totTot - totDue)}</td><td></td></tr></tfoot></table></div></section>
  </div></div>`;
}
/** Cambia le ore a settimana di una persona in un mese (minuti); se coincidono con il contratto base si torna a «vuoto». */
function setMonthHours(empId, m, minutes) {
  const c = co(), em = c.employees.find(x => x.id === empId); if (!em) return;
  const base = E.baseHours(c, em), v = Math.max(60, Math.min(3600, Math.round(minutes / 15) * 15)), mh = Object.assign({}, em.monthHours);
  if (v === base) delete mh[m]; else mh[m] = v;
  em.monthHours = mh;
  audit(`${(em.firstName + ' ' + (em.lastName || '')).trim()}: ore a settimana di ${monthName(m)} ${v === base ? '(contratto base)' : '= ' + hh(v)}`);
}
/** Proposta delle ore del mese per un negozio: si applica subito, con «Annulla». */
function proposeHours(storeId, m) {
  const c = co(), r = E.proposeMonthHours(c, m, storeId), name = (c.stores.find(x => x.id === storeId) || {}).name || '';
  if (r.error === 'monte') return toast(`Scrivi prima il monte ore di ${name}.`, null, true);
  if (r.error === 'persone') return toast(`Nessuna persona ha ${name} come negozio abituale.`, null, true);
  const emps = c.employees.filter(e => r.weekly[e.id] != null), prev = emps.map(e => [e, (e.monthHours || {})[m]]);
  emps.forEach(e => { e.monthHours = Object.assign({}, e.monthHours, { [m]: r.weekly[e.id] }); });
  audit(`${name}: proposte le ore di ${monthName(m)} (${emps.map(e => e.firstName + ' ' + hh(r.weekly[e.id])).join(', ')})`);
  render();
  toast(`${name}: ${emps.map(e => e.firstName + ' ' + hh(r.weekly[e.id])).join(', ')} a settimana.${r.incoming || r.outgoing ? ` Tenuto conto di${r.incoming ? ' ' + hh(r.incoming) + ' in copertura da altri negozi' : ''}${r.incoming && r.outgoing ? ' e di' : ''}${r.outgoing ? ' ' + hh(r.outgoing) + ' dei titolari fatte altrove' : ''}.` : ''} ${r.left > 0 ? `Restano ${hh(r.left)} che non si distribuiscono in turni interi: saranno ore da recuperare.` : r.left < 0 ? `I contratti base superano il monte ore di ${hh(-r.left)}.` : 'Il conto torna con il monte ore.'}`,
    () => { prev.forEach(([e, v]) => { const mh = Object.assign({}, e.monthHours); if (v == null) delete mh[m]; else mh[m] = v; e.monthHours = mh; }); render(); }, r.left < 0);
}

function viewMonth() {
  const c = src(), staff = staffMode(), me = meId();
  if (!st.month) st.month = (st.week > today() ? st.week : today()).slice(0, 7);
  if (!staff && st.mtab === 'ore') return viewHours();
  if (!staff && (!st.mtab || st.mtab === 'passi')) return viewSteps();
  const [y, m] = st.month.split('-').map(Number);
  const first = st.month + '-01', last = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
  const start = E.weekStartOf(first, 0), stores = c.stores.filter(s => s.active !== false), only = stores.find(s => s.id === st.store);
  const wk = weekCache(c), names = calNames(c), td = today();
  const hl = staff ? me : st.hl, showRest = st.rest !== false, multi = !only && stores.length > 1;
  const rowsDates = []; for (let d = start; d <= last || E.dow(d) !== 0; d = E.addDays(d, 1)) { if (E.dow(d) === 0) rowsDates.push([]); rowsDates[rowsDates.length - 1].push(d); }
  const hours = {}, drafts = new Set(), worksHere = new Set();
  // I negozi disattivati non compaiono: né i loro turni, né le ore, né chi vi lavorava come «in riposo».
  const live = new Set(stores.map(s => s.id));
  const dayShifts = d => { const k = wk(d); return k.plan ? k.plan.shifts.filter(x => x.date === d && live.has(x.storeId) && (!only || x.storeId === only.id)).sort((a, b) => a.start - b.start || a.end - b.end) : null; };
  rowsDates.flat().forEach(d => { const sh = dayShifts(d); if (sh && d.slice(0, 7) === st.month) sh.forEach(x => { hours[x.empId] = (hours[x.empId] || 0) + x.end - x.start; worksHere.add(x.empId); }); });
  // Chi ha come negozio base uno disattivato e non lavora altrove nel mese non compare (altrimenti risulterebbe «in riposo» ogni giorno).
  const people = c.employees.filter(e => e.active !== false && (!only || e.baseStoreId === only.id || worksHere.has(e.id)) && (worksHere.has(e.id) || !e.baseStoreId || live.has(e.baseStoreId)));
  const absLbl = (empId, d) => { if (staff) return null; const ab = E.absenceOn(c.employees.find(e => e.id === empId) || {}, d); return ab ? (E.ABSENCE_KINDS[ab.kind] || E.ABSENCE_KINDS.altro)[1] : null; };
  const mark = (x, rest, day) => { const [bg, dk] = pcol(x.empId), dim = hl && x.empId !== hl ? ' dim' : hl && x.empId === hl ? ' me' : '';
    const sc = multi && !rest ? `<em>${esc((c.stores.find(s => s.id === x.storeId) || {}).code || '')}</em>` : '';
    const al = rest ? absLbl(x.empId, day) : null;
    return rest ? `<span class="mk rest${al ? ' abs' : ''}${dim}" data-lbl="${al || 'R'}" style="--pc:${bg};--pd:${dk}">${al || 'R'} <span class="nm">${esc(names[x.empId])}</span><span class="in">${esc(initials(empLabel(c, x.empId)))}</span></span>`
      : `<span class="mk${x.kind === 'extra' ? ' ex' : ''}${dim}" style="--pc:${bg};--pd:${dk}">${sc}<b>${shortRange(x)}</b> <span class="nm">${esc(names[x.empId])}</span><span class="in">${esc(initials(empLabel(c, x.empId)))}</span></span>`; };
  const cell = d => {
    const k = wk(d), out = d.slice(0, 7) !== st.month, sh = dayShifts(d);
    if (k.plan && k.plan.status === 'bozza') drafts.add(k.w);
    const days = k.inp ? k.inp.stores.filter(s => !only || s.id === only.id).map(s => s.days[d]).filter(Boolean) : [];
    const closedAll = days.length && days.every(x => !x.ranges.length);
    const reason = days.map(x => x.source === 'eccezione' && x.reason ? x.reason : '').find(Boolean);
    // Un negozio chiuso di solito tutta la settimana (es. aperto solo in date speciali) non va segnalato ogni giorno.
    const usuallyShut = id => { const so = c.stores.find(x => x.id === id); return !!so && [0, 1, 2, 3, 4, 5, 6].every(g => Array.isArray(so.opening[g]) && !so.opening[g].length); };
    const closedSome = multi && k.inp ? k.inp.stores.filter(s => s.days[d] && !s.days[d].ranges.length && !usuallyShut(s.id)).map(s => (c.stores.find(x => x.id === s.id) || {}).code || s.name) : [];
    let h = `<div class="dn">${Number(d.slice(8))}</div>`;
    if (closedAll) h += `<div class="closed">${esc(reason || 'Chiuso')}</div>`;
    else {
      if (reason) h += `<div class="why">${esc(reason)}</div>`;
      if (closedSome.length) h += `<div class="why">Chiuso: ${esc(closedSome.join(', '))}</div>`;
      if (sh) {
        h += sh.map(x => mark(x)).join('');
        // Caselle ancora da assegnare (orari provvisori): in tratteggio.
        h += (k.plan && k.plan.open ? k.plan.open.filter(o => o.date === d && (!only || o.storeId === only.id)).sort((a, b) => a.start - b.start) : [])
          .map(o => `<span class="mk open" style="--pc:#fff;--pd:#9a9aaa">${multi ? `<em>${esc((c.stores.find(z => z.id === o.storeId) || {}).code || '')}</em>` : ''}<b>${shortRange(o)}</b> <span class="nm">da assegnare</span><span class="in">?</span></span>`).join('');
        if (showRest) { const on = new Set(sh.map(x => x.empId)), allDay = k.plan.shifts.filter(x => x.date === d && live.has(x.storeId)).map(x => x.empId);
          h += `<div class="rests">${people.filter(e => !on.has(e.id) && !allDay.includes(e.id)).map(e => mark({ empId: e.id }, true, d)).join('')}</div>`; }
      }
    }
    return `<td data-mday="${d}" class="${out ? 'out' : ''}${d === td ? ' today' : ''}${closedAll ? ' shut' : ''}${d === st.mday ? ' sel' : ''}">${h}</td>`;
  };
  const mdetail = () => {
    const d = st.mday && rowsDates.flat().includes(st.mday) ? st.mday : null;
    if (!d) return '<p class="note mtip">Tocca un giorno per vedere i dettagli.</p>';
    const sh = dayShifts(d) || [];
    return `<div class="mdetail" id="mdet"><h2>${esc(longDate(d))}</h2>${sh.length ? `<ul>${sh.map(x => { const [bg, dk] = pcol(x.empId); return `<li style="--pc:${bg};--pd:${dk}"><b class="num">${E.fmtRange(x.start, x.end)}</b> ${esc(empLabel(c, x.empId))}<span class="note"> · ${esc((c.stores.find(s => s.id === x.storeId) || {}).name || '')}${x.kind === 'extra' ? ' · extra' : ''}</span></li>`; }).join('')}</ul>` : '<p class="note">Nessun turno.</p>'}</div>`;
  };
  const provMonth = rowsDates.flat().some(d => { const k = wk(d); return d.slice(0, 7) === st.month && k.plan && k.plan.status === 'pubblicato' && k.plan.provisional; });
  const grid = rowsDates.map(r => { const w = wk(r[0]); return `<tr>${r.map(cell).join('')}<th class="wn" scope="row">${isoWeek(r[0])}${w.plan && w.plan.status === 'bozza' ? '<small>bozza</small>' : !w.plan ? '<small>—</small>' : ''}</th></tr>`; }).join('');
  const title = new Date(Date.UTC(y, m - 1, 15)).toLocaleDateString('it-IT', { month: 'long', year: 'numeric', timeZone: 'UTC' });
  // Settimane del mese con monte ore accettato una tantum: asterisco accanto alle ore e nota in fondo.
  const monthWeeksList = [...new Set(rowsDates.flat().map(d => E.weekStartOf(d, 0)))];
  const oneOffs = staff ? [] : people.flatMap(e => monthWeeksList.map(w => ({ e, w, a: E.exceptionFor(c, e.id, w) })).filter(x => x.a));
  const starred = new Set(oneOffs.map(x => x.e.id));
  const legend = people.map(e => { const [bg, dk] = pcol(e.id); return `<span class="lg${hl && e.id !== hl ? ' dim' : ''}" style="--pc:${bg};--pd:${dk}"><i></i>${esc(names[e.id])} <b class="num">${(hours[e.id] || 0) / 60}h${starred.has(e.id) ? '*' : ''}</b></span>`; }).join('');
  const oneOffNote = oneOffs.length ? `<p class="note mfoot">* Eccezione della settimana: ${oneOffs.map(x => `${esc(names[x.e.id])}, settimana del ${dlabel(x.w)}: ${E.hours(x.a.targetMinutes)} invece di ${E.hours(E.employeeTarget(c, x.e, x.w).value)} («${esc(x.a.reason)}»)`).join('; ')}.</p>` : '';
  return `
  <div class="band toolbar noprint"><div class="page">
    ${monthTabs() ? `<div class="row">${monthTabs()}</div>` : ''}
    <div class="row">
      <div class="week"><button id="mprev" aria-label="Mese precedente">‹</button><strong class="cap">${esc(title)}</strong><button id="mnext" aria-label="Mese successivo">›</button></div>
      ${stores.length > 1 ? `<select id="fstore" aria-label="Negozio"><option value="">Tutti i negozi</option>${stores.map(s => `<option value="${esc(s.id)}"${st.store === s.id ? ' selected' : ''}>${esc(s.name)}</option>`).join('')}</select>` : ''}
      ${staff ? '' : `<select id="hl" aria-label="Evidenzia una persona"><option value="">Evidenzia: nessuno</option>${people.map(e => `<option value="${esc(e.id)}"${st.hl === e.id ? ' selected' : ''}>${esc(empLabel(c, e.id))}</option>`).join('')}</select>`}
      <label class="switch"><input type="checkbox" id="rest" role="switch"${showRest ? ' checked' : ''}><span class="knob" aria-hidden="true"></span>Riposi</label>
      <label class="switch"><input type="checkbox" id="mnotes" role="switch"${notesOn() ? ' checked' : ''}><span class="knob" aria-hidden="true"></span>Note in stampa e PDF</label>
    </div>
    ${provMonth ? provBanner([]) : ''}
    <div class="row"><button id="print"${staff ? ' class="pri"' : ''}>Stampa</button><button id="pdfm" title="Crea un PDF da condividere, stampare o salvare">PDF</button></div>
    ${staff ? '' : pubPanel(st.month, stores.some(s => s.id === st.store) ? st.store : '')}
  </div></div>
  <div class="band" style="padding-top:0"><div class="page">
    <div class="card month${notesOn() ? '' : ' nonotes'}">
      <div class="mhead"><h1 class="cap">${esc(title)}</h1><p class="note">${esc(c.name)}${only ? ' · ' + esc(only.name) : multi ? ' · tutti i negozi' : ''}${staff ? '' : drafts.size ? ' · contiene settimane in bozza' : ''}</p><div class="legend">${legend}</div></div>
      <table class="mgrid"><thead><tr>${['Lunedì', 'Martedì', 'Mercoledì', 'Giovedì', 'Venerdì', 'Sabato', 'Domenica'].map(g => `<th scope="col"><span class="lgday">${g}</span><span class="shday">${g.slice(0, 3)}</span></th>`).join('')}<th class="wn" scope="col"><span class="lgday">Sett.</span><span class="shday">#</span></th></tr></thead><tbody>${grid}</tbody></table>
      ${mdetail()}
      ${provMonth ? '<p class="note mfoot">Orari provvisori: i turni «da assegnare» non sono ancora assegnati e alcune ore possono cambiare.</p>' : ''}${oneOffNote}<p class="note mfoot">R = riposo (nessun turno quel giorno). ${staff ? 'Solo turni pubblicati.' : 'Le settimane «bozza» non sono ancora pubblicate.'} Ore del mese accanto ai nomi. Stampato da Turnochiaro.</p>
    </div>
  </div></div>`;
}


// ---------- Registro delle ore: saldo da recuperare, correzioni, chiusura del mese ----------
st.ledger = st.ledger || { cid: null, data: null };
const ledgerData = () => (st.ledger.cid === st.cid ? st.ledger.data : null);
async function loadLedger(force) {
  if (staffMode() || !st.cid || !D.ledger) return;
  if (!force && st.ledger.cid === st.cid) return;
  const cid = st.cid; st.ledger = { cid, data: { entries: [], adjustments: [], closures: [] } };   // finché arriva, il registro è vuoto: niente richieste doppie
  try { const d = await D.ledger(cid); if (st.cid === cid) { st.ledger = { cid, data: d }; if (st.view === 'month' && st.mtab === 'ore') render(); } }
  catch (e) { /* il server non ha ancora il registro delle ore: resta vuoto */ }
}
const balTxt = p => p.balanceEnd < 0 ? `<span class="warnt" title="I recuperi superano le ore da recuperare">${sgn(p.balanceEnd)}</span>` : `<b>${hh(p.balanceEnd)}</b>`;
function ledgerBlock(p, can) {
  return `<div class="hnums ledger"><div><small>Saldo prec.</small><b>${hh(p.opening)}</b></div><div><small>REC</small><b>${p.rec ? hh(p.rec) : '—'}</b></div><div><small>Extra</small><b>${p.extra ? '+' + hh(p.extra) : '—'}</b></div><div><small>Saldo a fine mese</small>${balTxt(p)}</div></div>
    ${p.adjust ? `<p class="note" style="margin:2px 0">Correzione delle ore fatte: <b>${sgn(p.adjust)}</b></p>` : ''}
    <div class="row"><button type="button" data-ledg="${esc(p.id)}">Saldo e movimenti…</button><button type="button" data-adj="${esc(p.id)}">Correggi ore…</button></div>`;
}
/** Chiusura del mese: fissa gli extra e i recuperi nel saldo di ognuno. */
function closeCard(sh, title, can) {
  if (staffMode()) return '';
  if (sh.closed) return `<div class="band" style="padding:8px 0"><div class="page"><div class="panel closed" role="status"><b>${esc(title)} è chiuso.</b> Gli extra e i recuperi sono nel saldo di ognuno${sh.closed.by ? ` (chiuso da ${esc(sh.closed.by)}${sh.closed.at ? ' · ' + esc(sh.closed.at) : ''})` : ''}. Per cambiare le ore va riaperto.
    ${isAdmin() ? `<div class="row"><button type="button" data-reopenm="${esc(sh.month)}">Riapri il mese</button></div>` : ''}</div></div></div>`;
  return `<div class="band" style="padding:8px 0"><div class="page"><div class="row" style="justify-content:space-between"><span class="note">A fine mese, quando il conto torna, chiudilo: gli extra e i recuperi vanno nel saldo.</span>${can ? `<button type="button" data-closem="${esc(sh.month)}">Chiudi il mese</button>` : ''}</div></div></div>`;
}
const hoursNum = v => { const n = Number(String(v).replace(',', '.')); return Number.isFinite(n) ? n : NaN; };
function ledgerReload() { return loadLedger(true); }
function openLedger(empId) {
  const c = co(), e = c.employees.find(x => x.id === empId); if (!e) return;
  const m = st.month, L = ledgerData() || { entries: [] }, name = (e.firstName + ' ' + (e.lastName || '')).trim();
  const mine = L.entries.filter(x => x.empId === empId).slice().sort((a, b) => a.month.localeCompare(b.month) || String(a.at).localeCompare(String(b.at)));
  const kindTxt = { 'saldo-iniziale': 'Saldo iniziale', rettifica: 'Rettifica', extra: 'Extra del mese', recupero: 'Recupero' };
  const f = $('#dlgF'); f.oninput = null; f.onchange = null;
  const draw = () => {
    f.innerHTML = `<h2 id="dlgT">Saldo ore di ${esc(name)}</h2>
      <p class="note" style="margin:0">Le ore da recuperare si portano avanti di mese in mese, senza scadenza. Gli extra e i recuperi li scrive la chiusura del mese; qui si scrivono il saldo di partenza e le rettifiche.</p>
      <ul class="abslist">${mine.map(x => `<li><b>${esc(kindTxt[x.kind] || x.kind)}</b> ${esc(monthName(x.month))} ${x.month.slice(0, 4)}: <b>${sgn(x.minutes)}</b>${x.note ? ` <span class="note">· ${esc(x.note)}</span>` : ''}${x.source === 'manuale' && isAdmin() ? ` <button type="button" class="linklike" data-ldel="${esc(x.id)}">Togli</button>` : ''}</li>`).join('') || '<li class="note">Nessun movimento: il saldo è zero.</li>'}</ul>
      ${staffMode() ? '' : `<div class="panel"><div class="row"><label>Tipo <select id="lgK"><option value="saldo-iniziale">Saldo iniziale</option><option value="rettifica">Rettifica</option></select></label>
        <label>Ore (− per togliere) <input type="number" id="lgH" inputmode="decimal" step="0.25" style="width:6em"></label></div>
        <label>Nota <input type="text" id="lgN" maxlength="300" placeholder="Obbligatoria per una rettifica"></label>
        <p class="warn" id="lgE" role="alert"></p><div class="row"><button type="button" class="pri" id="lgAdd">Aggiungi</button><button type="button" id="lgX">Chiudi</button></div></div>`}`;
  };
  draw();
  f.onclick = async ev => {
    const b = ev.target.closest('button'); if (!b) return;
    if (b.id === 'lgX') return $('#dlg').close();
    if (b.dataset.ldel) { try { await D.deleteLedger(b.dataset.ldel); await ledgerReload(); toast('Movimento tolto'); $('#dlg').close(); render(); } catch (ex) { toast(ex.message, null, true); } return; }
    if (b.id === 'lgAdd') {
      const err = $('#lgE'), h = hoursNum($('#lgH').value), kind = $('#lgK').value, note = $('#lgN').value.trim();
      if (!Number.isFinite(h) || h === 0) { err.textContent = 'Scrivi le ore, diverse da zero.'; return; }
      if (kind === 'rettifica' && !note) { err.textContent = 'Scrivi il motivo della rettifica.'; return; }
      try { await D.addLedger(st.cid, { empId, month: m, kind, minutes: Math.round(h * 60), note }); await ledgerReload(); $('#dlg').close(); render(); toast('Saldo aggiornato'); }
      catch (ex) { err.textContent = ex.message; }
    }
  };
  $('#dlg').showModal();
}
function openAdjust(empId) {
  const c = co(), e = c.employees.find(x => x.id === empId); if (!e) return;
  const m = st.month, L = ledgerData() || { adjustments: [] }, cur = L.adjustments.find(a => a.empId === empId && a.month === m), name = (e.firstName + ' ' + (e.lastName || '')).trim();
  const f = $('#dlgF'); f.oninput = null; f.onchange = null;
  f.innerHTML = `<h2 id="dlgT">Correggi le ore di ${esc(name)}</h2>
    <p class="note" style="margin:0">Di base le ore fatte sono quelle dei turni più le ferie e i permessi. Se ${esc(name)} ha lavorato di più o di meno (per esempio una chiusura in ritardo), scrivi la differenza di ${esc(monthName(m))}: si somma al totale del mese.</p>
    <div class="row"><label>Ore (− per togliere) <input type="number" id="adH" inputmode="decimal" step="0.25" style="width:6em" value="${cur ? cur.minutes / 60 : ''}"></label></div>
    <label>Motivo <input type="text" id="adN" maxlength="300" value="${cur ? esc(cur.note) : ''}" placeholder="Obbligatorio"></label>
    <p class="warn" id="adE" role="alert"></p>
    <div class="row" style="justify-content:flex-end">${cur ? '<button type="button" id="adDel">Togli la correzione</button>' : ''}<button type="button" id="adX">Annulla</button><button type="button" class="pri" id="adOk">Salva</button></div>`;
  const save = async minutes => {
    try { await D.setAdjustment(st.cid, empId, m, minutes, $('#adN').value.trim()); await ledgerReload(); $('#dlg').close(); render(); toast(minutes ? 'Correzione salvata' : 'Correzione tolta'); }
    catch (ex) { $('#adE').textContent = ex.message; }
  };
  f.onclick = ev => {
    const b = ev.target.closest('button'); if (!b) return;
    if (b.id === 'adX') return $('#dlg').close();
    if (b.id === 'adDel') { $('#adN').value = $('#adN').value || 'tolta'; return save(0); }
    if (b.id === 'adOk') {
      const h = hoursNum($('#adH').value);
      if (!Number.isFinite(h)) { $('#adE').textContent = 'Scrivi le ore.'; return; }
      if (h !== 0 && !$('#adN').value.trim()) { $('#adE').textContent = 'Scrivi il motivo della correzione.'; return; }
      return save(Math.round(h * 60));
    }
  };
  $('#dlg').showModal(); $('#adH').focus();
}
async function closeMonthDlg(m) {
  const c = co(), L = ledgerData() || { entries: [], adjustments: [], closures: [] }, sh = E.monthSheet(c, m, L), title = monthName(m);
  const rows = sh.people.filter(p => p.extra > 0 || p.rec > 0);
  const text = rows.length ? 'Nel saldo ore andranno: ' + rows.map(p => `${p.name} ${[p.extra ? '+' + hh(p.extra) + ' extra' : '', p.rec ? '−' + hh(p.rec) + ' recupero' : ''].filter(Boolean).join(', ')}`).join('; ') + '. Poi le ore del mese non si cambiano finché non lo riapri.'
    : 'Non ci sono extra né recuperi da registrare nel saldo. Poi le ore del mese non si cambiano finché non lo riapri.';
  if (!await askConfirm(`Chiudere ${title}?`, text, 'Chiudi il mese')) return;
  try { await D.closeMonth(st.cid, m, rows.map(p => ({ empId: p.id, extra: p.extra, recupero: p.rec }))); await ledgerReload(); render(); toast(`${title} chiuso`); }
  catch (ex) { toast(ex.message, null, true); }
}
async function reopenMonthDlg(m) {
  if (!await askConfirm(`Riaprire ${monthName(m)}?`, 'I movimenti di extra e recuperi di questo mese tornano da calcolare. Il saldo iniziale e le rettifiche restano.', 'Riapri il mese')) return;
  try { await D.reopenMonth(st.cid, m); await ledgerReload(); render(); toast('Mese riaperto'); }
  catch (ex) { toast(ex.message, null, true); }
}
