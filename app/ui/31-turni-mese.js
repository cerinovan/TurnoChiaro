// ---------- Turni: la vista del mese (griglia come il foglio cartaceo, con i turni modificabili) ----------
const planMode = () => st.pview === 'month' ? 'month' : 'week';
const planModeTabs = () => `<div class="ptabs pmodes" role="tablist" aria-label="Settimana o mese"><button type="button" role="tab" data-pmode="week" aria-selected="${planMode() === 'week'}">Settimana</button><button type="button" role="tab" data-pmode="month" aria-selected="${planMode() === 'month'}">Mese</button></div>`;
/** Passa da Settimana a Mese e viceversa tenendo il punto in cui eri. */
function setPlanMode(mode) {
  if (mode === planMode()) return;
  st.tday = null;
  if (mode === 'month') { st.pview = 'month'; st.month = E.monthOfWeek(st.week); }
  else {
    st.pview = 'week';
    const ds = E.weekDates(st.week);
    if (!ds.some(d => d.startsWith(st.month + '-'))) st.week = E.weekStartOf(st.month + '-01', 0);
  }
  render();
}
function viewPlanMonth() {
  const c = co(), td = today(), staff = staffMode();
  if (!st.month) st.month = E.monthOfWeek(st.week);
  const m = st.month, [y, mo] = m.split('-').map(Number), last = new Date(Date.UTC(y, mo, 0)).toISOString().slice(0, 10);
  const stores = c.stores.filter(s => s.active !== false), only = stores.find(s => s.id === st.store), multi = !only && stores.length > 1, scope = only ? only.id : '';
  const names = calNames(c), live = new Set(stores.map(s => s.id)), wk = weekCache(c), hl = st.hl;
  const chk = monthCheck(m, scope), perDay = {};
  chk.weeks.forEach(x => x.issues.forEach(i => { const d = i.ref && i.ref.date; if (!d) return; const o = perDay[d] || (perDay[d] = { err: 0, gap: 0, warn: 0, items: [] }); if (i.level === 'bloccante') { if (E.isGap(i)) o.gap++; else o.err++; } else if (i.level === 'avviso') o.warn++; else return; o.items.push(i); }));
  const rows = []; for (let d = E.weekStartOf(m + '-01', 0); d <= last || E.dow(d) !== 0; d = E.addDays(d, 1)) { if (E.dow(d) === 0) rows.push([]); rows[rows.length - 1].push(d); }
  const dayShifts = d => { const k = wk(d); return k.plan ? k.plan.shifts.filter(x => x.date === d && live.has(x.storeId) && (!only || x.storeId === only.id)).sort((a, b) => a.start - b.start || a.end - b.end) : []; };
  const chip = (x, w) => { const [bg, dk] = pcol(x.empId), lk = lockedAt(c.plans[w], x.storeId, x.date), dim = hl && x.empId !== hl ? ' dim' : hl && x.empId === hl ? ' me' : '', sn = (c.stores.find(s => s.id === x.storeId) || {}).name || '';
    return `<button type="button" class="mk${x.kind === 'extra' ? ' ex' : ''}${lk ? ' lk' : ''}${dim}" style="--pc:${bg};--pd:${dk}" data-edit="${esc(x.id)}" data-mwk="${w}" title="${esc(empLabel(c, x.empId) + ' · ' + E.fmtRange(x.start, x.end) + (sn ? ' · ' + sn : '') + (lk ? ' · pubblicato' : ''))}"${lk ? ' aria-label="' + esc(names[x.empId] + ' ' + E.fmtRange(x.start, x.end) + ', pubblicato') + '"' : ''}>${multi ? `<em>${esc((c.stores.find(s => s.id === x.storeId) || {}).code || '')}</em>` : ''}<b>${shortRange(x)}</b> <span class="nm">${esc(names[x.empId])}</span></button>`; };
  const cell = d => {
    const k = wk(d), out = d.slice(0, 7) !== m, sh = dayShifts(d), st0 = perDay[d] || { err: 0, gap: 0, warn: 0 };
    const days = k.inp ? k.inp.stores.filter(s => !only || s.id === only.id).map(s => s.days[d]).filter(Boolean) : [];
    const closedAll = days.length && days.every(x => !x.ranges.length), reason = days.map(x => x.source === 'eccezione' && x.reason ? x.reason : '').find(Boolean);
    const cls = [out ? 'out' : '', d === td ? 'today' : '', closedAll ? 'shut' : '', st0.err ? 'bad' : st0.gap ? 'gap' : st0.warn ? 'warn' : '', d === st.tday ? 'sel' : ''].filter(Boolean).join(' ');
    const flag = out ? '' : st0.err ? `<span class="pill bad">${st0.err} ${st0.err === 1 ? 'errore' : 'errori'}</span>` : st0.gap ? `<span class="pill warn">${st0.gap} da sistemare</span>` : st0.warn ? `<span class="pill">${st0.warn} ${st0.warn === 1 ? 'avviso' : 'avvisi'}</span>` : '';
    return `<td data-mdcell="${d}" class="${cls}"><div class="dh"><button type="button" class="dn" data-tday="${d}" aria-label="${esc(longDate(d))}${flag ? ': ' + (st0.err ? st0.err + ' errori' : st0.gap ? st0.gap + ' da sistemare' : st0.warn + ' avvisi') : ''}"><span class="dw">${E.GIORNI[E.dow(d)].slice(0, 3)}</span> ${Number(d.slice(8))}</button>${out || staff || closedAll ? '' : `<button type="button" class="dadd" data-madd="${d}" aria-label="Aggiungi un turno ${esc(longDate(d))}">+</button>`}</div>`
      + (closedAll ? `<div class="closed">${esc(reason || 'Chiuso')}</div>` : (reason ? `<div class="why">${esc(reason)}</div>` : '') + sh.map(x => chip(x, k.w)).join('')) + (flag ? `<div class="fl">${flag}</div>` : '') + `</td>`;
  };
  const head = ['Lunedì', 'Martedì', 'Mercoledì', 'Giovedì', 'Venerdì', 'Sabato', 'Domenica'];
  const grid = `<table class="pmgrid"><thead><tr>${head.map(h => `<th scope="col">${h}</th>`).join('')}<th class="wn" scope="col">Sett.</th></tr></thead><tbody>${rows.map(r => { const w = wk(r[0]); return `<tr>${r.map(cell).join('')}<th class="wn" scope="row">${isoWeek(r[0])}${w.plan && w.plan.status === 'bozza' ? '<small>bozza</small>' : !w.plan ? '<small>—</small>' : ''}</th></tr>`; }).join('')}</tbody></table>`;
  const title = new Date(Date.UTC(y, mo - 1, 15)).toLocaleDateString('it-IT', { month: 'long', year: 'numeric', timeZone: 'UTC' });
  const sel = st.tday && st.tday.startsWith(m + '-') ? st.tday : null, selK = sel ? wk(sel) : null;
  const detail = sel ? `<section class="card pmday" id="pmday" aria-labelledby="tmd"><div class="row" style="justify-content:space-between;align-items:center"><h2 id="tmd" style="margin:0">${esc(longDate(sel))}</h2><button type="button" id="tdclose" aria-label="Chiudi il giorno">×</button></div>
      ${(perDay[sel] && perDay[sel].items.length) ? `<ul class="issues">${perDay[sel].items.map(i => issueItem(i, selK.w, selK.plan ? selK.plan.shifts : [])).join('')}</ul>` : '<p class="note" style="margin:6px 0">Nessun problema in questo giorno.</p>'}
      ${staff ? '' : `<div class="row"><button type="button" data-madd="${sel}">+ Aggiungi un turno</button></div>`}</section>` : '<p class="note noprint" style="margin:8px 0">Tocca un turno per modificarlo, «+» per aggiungerne uno, un giorno per vedere cosa manca. Il bordo rosso è un errore, il giallo ciò che resta da sistemare.</p>';
  const people = c.employees.filter(e => e.active !== false);
  return `<div class="band toolbar"><div class="page"><div class="row">${planModeTabs()}
      <div class="week"><button id="mprev" aria-label="Mese precedente">‹</button><strong class="cap">${esc(title)}</strong><button id="mnext" aria-label="Mese successivo">›</button></div>
      ${stores.length > 1 ? `<select id="fstore" aria-label="Negozio"><option value="">Tutti i negozi</option>${stores.map(s => `<option value="${esc(s.id)}"${st.store === s.id ? ' selected' : ''}>${esc(s.name)}</option>`).join('')}</select>` : ''}
      <select id="hl" aria-label="Evidenzia una persona"><option value="">Evidenzia: nessuno</option>${people.map(e => `<option value="${esc(e.id)}"${st.hl === e.id ? ' selected' : ''}>${esc(empLabel(c, e.id))}</option>`).join('')}</select></div></div></div>
  <section class="band pmonth" aria-label="Turni di ${esc(title)}"><div class="page">${grid}${detail}${pubPanel(m, scope)}</div></section>`;
}

/** «+» su un giorno del mese: apre la scheda di un nuovo turno nel negozio scelto (o nel primo aperto quel giorno). */
function addInMonth(date) {
  const c = co(); st.week = E.weekStartOf(date, 0);
  const inp = input(), open = inp.stores.filter(s => s.days[date] && s.days[date].ranges.length && (!st.store || s.id === st.store));
  const s = open[0]; if (!s) return toast(`Nessun negozio è aperto ${longDate(date)}.`, null, true);
  if (lockedAt(plan(), s.id, date)) return toast(lockMsg());
  const tp = c.templates.find(t => t.id === s.days[date].slots[0]) || c.templates.find(t => t.enabled);
  if (!tp) return toast('Non c\'è nessuna fascia: creala in Impostazioni.', null, true);
  openShift({ id: newId(), empId: (c.employees.find(x => x.active !== false) || {}).id, storeId: s.id, date, templateId: tp.id, start: tp.start, end: tp.end, kind: 'required', locked: true }, true);
}
