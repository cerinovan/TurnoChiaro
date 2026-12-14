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
  const canDrag = dndOn() && c.status === 'attiva' && !staff;
  const canOv = c.status === 'attiva' && !staff && (role() === 'amministratore' || role() === 'pianificatore'), ovlTpl = c.templates.find(t => t.type === 'overlap' && t.enabled);
  const chip = (x, w) => { const [bg, dk] = pcol(x.empId), lk = lockedAt(c.plans[w], x.storeId, x.date), dim = hl && x.empId !== hl ? ' dim' : hl && x.empId === hl ? ' me' : '', sn = (c.stores.find(s => s.id === x.storeId) || {}).name || '';
    return `<button type="button" class="mk${x.kind === 'extra' ? ' ex' : ''}${lk ? ' lk' : ''}${canDrag && !lk ? ' dnd' : ''}${dim}" style="--pc:${bg};--pd:${dk}" data-edit="${esc(x.id)}" data-mwk="${w}" title="${esc(empLabel(c, x.empId) + ' · ' + E.fmtRange(x.start, x.end) + (sn ? ' · ' + sn : '') + (lk ? ' · pubblicato' : ''))}"${lk ? ' aria-label="' + esc(names[x.empId] + ' ' + E.fmtRange(x.start, x.end) + ', pubblicato') + '"' : ''}>${multi ? `<em>${esc((c.stores.find(s => s.id === x.storeId) || {}).code || '')}</em>` : ''}<b>${shortRange(x)}</b> <span class="nm">${esc(names[x.empId])}</span></button>`; };
  const cell = d => {
    const k = wk(d), out = d.slice(0, 7) !== m, sh = dayShifts(d), st0 = perDay[d] || { err: 0, gap: 0, warn: 0 };
    const days = k.inp ? k.inp.stores.filter(s => !only || s.id === only.id).map(s => s.days[d]).filter(Boolean) : [];
    const closedAll = days.length && days.every(x => !x.ranges.length), reason = days.map(x => x.source === 'eccezione' && x.reason ? x.reason : '').find(Boolean);
    const cls = [out ? 'out' : '', d === td ? 'today' : '', closedAll ? 'shut' : '', st0.err ? 'bad' : st0.gap ? 'gap' : st0.warn ? 'warn' : '', d === st.tday ? 'sel' : ''].filter(Boolean).join(' ');
    const flag = out ? '' : st0.err ? `<span class="pill bad">${st0.err} ${st0.err === 1 ? 'errore' : 'errori'}</span>` : st0.gap ? `<span class="pill warn">${st0.gap} da sistemare</span>` : st0.warn ? `<span class="pill">${st0.warn} ${st0.warn === 1 ? 'avviso' : 'avvisi'}</span>` : '';
    return `<td data-mdcell="${d}" class="${cls}"><div class="dh"><button type="button" class="dn" data-tday="${d}" aria-label="${esc(longDate(d))}${flag ? ': ' + (st0.err ? st0.err + ' errori' : st0.gap ? st0.gap + ' da sistemare' : st0.warn + ' avvisi') : ''}"><span class="dw">${E.GIORNI[E.dow(d)].slice(0, 3)}</span> ${Number(d.slice(8))}</button>${out || staff || closedAll ? '' : `<button type="button" class="dadd" data-madd="${d}" aria-label="Aggiungi un turno ${esc(longDate(d))}">+</button>`}</div>`
      + (closedAll ? `<div class="closed">${esc(reason || 'Chiuso')}</div>` : (reason ? `<div class="why">${esc(reason)}</div>` : '') + sh.map(x => chip(x, k.w)).join('') + ovBtns(d, k, only)) + (flag ? `<div class="fl">${flag}</div>` : '') + `</td>`;
  };
  const head = ['Lunedì', 'Martedì', 'Mercoledì', 'Giovedì', 'Venerdì', 'Sabato', 'Domenica'];
  const grid = `<table class="pmgrid"><thead><tr>${head.map(h => `<th scope="col">${h}</th>`).join('')}<th class="wn" scope="col">Sett.</th></tr></thead><tbody>${rows.map(r => { const w = wk(r[0]); return `<tr>${r.map(cell).join('')}<th class="wn" scope="row">${isoWeek(r[0])}${w.plan && w.plan.status === 'bozza' ? '<small>bozza</small>' : !w.plan ? '<small>—</small>' : ''}</th></tr>`; }).join('')}</tbody></table>`;
  const title = new Date(Date.UTC(y, mo - 1, 15)).toLocaleDateString('it-IT', { month: 'long', year: 'numeric', timeZone: 'UTC' });
  const sel = st.tday && st.tday.startsWith(m + '-') ? st.tday : null, selK = sel ? wk(sel) : null;
  const detail = sel ? `<section class="card pmday" id="pmday" aria-labelledby="tmd"><div class="row" style="justify-content:space-between;align-items:center"><h2 id="tmd" style="margin:0">${esc(longDate(sel))}</h2><button type="button" id="tdclose" aria-label="Chiudi il giorno">×</button></div>
      ${(perDay[sel] && perDay[sel].items.length) ? `<ul class="issues">${perDay[sel].items.map(i => issueItem(i, selK.w, selK.plan ? selK.plan.shifts : [])).join('')}</ul>` : '<p class="note" style="margin:6px 0">Nessun problema in questo giorno.</p>'}
      ${staff ? '' : `<div class="row"><button type="button" data-madd="${sel}">+ Aggiungi un turno</button></div>`}</section>` : '<p class="note noprint" style="margin:8px 0">Tocca un turno per modificarlo, «+» per aggiungerne uno, un giorno per vedere cosa manca. Il bordo rosso è un errore, il giallo ciò che resta da sistemare.</p>';
  // Intestazione blu: cosa resta da sistemare nel mese, turni coperti, persone che tornano con le ore, extra
  let reqTot = 0, nSh = 0, extras = 0;
  rows.flat().forEach(d => { if (!d.startsWith(m + '-')) return; const k = wk(d); if (k.inp) k.inp.stores.filter(s => !only || s.id === only.id).forEach(s => { const dd = s.days[d]; if (dd) reqTot += dd.reqs.reduce((n, r) => n + r.staff, 0); }); const sh = dayShifts(d); nSh += sh.length; extras += sh.filter(x => x.kind === 'extra').length; });
  const covered = reqTot - chk.block.filter(i => i.code === 'copertura-mancante' || i.code === 'compresenza-scoperta').length, [pk] = pubState(chk);
  const sheet = E.monthSheet(c, m, ledgerData() || undefined), team = sheet.people.filter(p => !only || p.baseStoreId === only.id || (p.byStore[only.id] || 0) > 0), onTarget = team.filter(p => p.diff === 0).length;
  const people = c.employees.filter(e => e.active !== false);
  const hrs = {}; rows.flat().forEach(d => { if (d.startsWith(m + '-')) dayShifts(d).forEach(x => { hrs[x.empId] = (hrs[x.empId] || 0) + x.end - x.start; }); });
  const palOrder = people.slice().sort((a, b) => ((only && a.baseStoreId !== only.id) - (only && b.baseStoreId !== only.id)) || (a.firstName + a.lastName).localeCompare(b.firstName + b.lastName));
  const palChip = e => { const [bg, dk] = pcol(e.id), away = only && e.baseStoreId !== only.id, nm = (e.firstName + ' ' + (e.lastName || '')).trim();
    return `<button type="button" class="chip pal${canDrag ? ' dnd' : ''}${away ? ' away' : ''}" data-pal="${esc(e.id)}" aria-pressed="${st.brush === e.id}" style="--pc:${bg};--pd:${dk}" aria-label="${esc(nm)}, ${(hrs[e.id] || 0) / 60} ore nel mese: ${st.brush === e.id ? 'smetti di assegnare' : 'assegna toccando i giorni'}"><span class="av">${esc(initials(nm))}</span><span>${esc(e.firstName)}<small class="num">${(hrs[e.id] || 0) / 60} h</small></span></button>`; };
  const bp = st.brush && people.find(e => e.id === st.brush);
  const palette = !staff && c.status === 'attiva' ? `<div class="card palette${bp ? ' on' : ''}" role="group" aria-label="Persone da assegnare"><div class="palrow">${palOrder.map(palChip).join('')}<select id="hl" aria-label="Evidenzia una persona" style="margin-left:auto"><option value="">Evidenzia: nessuno</option>${people.map(e => `<option value="${esc(e.id)}"${st.hl === e.id ? ' selected' : ''}>${esc(empLabel(c, e.id))}</option>`).join('')}</select></div>
      <p class="note palhint" aria-live="polite">${bp ? `<b>${esc(bp.firstName)}:</b> tocca un giorno (il numero o il +) per assegnarla alla prima casella scoperta. Tocca di nuovo il nome per smettere.` : `${dndOn() ? 'Trascina un nome su un giorno: va nella prima casella ancora scoperta. Trascina un turno su un altro giorno per spostarlo, fuori dal mese per toglierlo. ' : ''}Oppure tocca un nome e poi i giorni.`}</p></div>` : '';
  const mErr = chk.errs.length, mGap = chk.gaps.length, mWarn = chk.warn.length, mState = pk === 'pubblicato' ? 'Pubblicato' : pk === 'completare' ? 'Pubblicato (da completare)' : 'Bozza';
  const mTxt = [mErr ? `${mErr} ${mErr === 1 ? 'errore' : 'errori'}` : '', mGap ? `${mGap} da sistemare` : '', mWarn ? `${mWarn} ${mWarn === 1 ? 'avviso' : 'avvisi'}` : ''].filter(Boolean).join(' · ');
  const mChip = mTxt ? `<button type="button" class="pill ${mErr ? 'bad' : mGap ? 'warn' : 'ok'} probbtn wkstatus" data-probs="${m}|${esc(scope)}" aria-haspopup="dialog">${mState} · ${esc(mTxt)} · vedi</button>` : `<span class="pill ok wkstatus" role="status">${mState} · tutto a posto ✓</span>`;
  return `<div class="band toolbar"><div class="page"><div class="row toolrow">${planModeTabs()}
      <div class="week"><button id="mprev" aria-label="Mese precedente">‹</button><strong class="cap">${esc(title)}</strong><button id="mnext" aria-label="Mese successivo">›</button></div>
      ${stores.length > 1 ? `<select id="fstore" aria-label="Negozio"><option value="">Tutti i negozi</option>${stores.map(s => `<option value="${esc(s.id)}"${st.store === s.id ? ' selected' : ''}>${esc(s.name)}</option>`).join('')}</select>` : ''}
      ${staff ? '' : `<span class="tbend">${moreMenu(`<button id="dropdrafts" type="button" role="menuitem">Scarta tutte le bozze</button><label class="switch"><input type="checkbox" id="dnd" role="switch"${dndOn() ? ' checked' : ''}><span class="knob" aria-hidden="true"></span>Trascina i turni</label>`)}</span>`}
      <div class="toolpills">${mChip}${statPills(covered, reqTot, onTarget, team.length, extras, 'tornano')}</div></div></div></div>
  <section class="band pmonth" aria-label="Turni di ${esc(title)}"><div class="page">${palette}${grid}${detail}${pubPanel(m, scope)}</div></section>`;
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

/** Caselle richieste ancora scoperte in un giorno, nell'ordine in cui compaiono. */
function uncoveredSlots(date) {
  const c = co(), w = E.weekStartOf(date, 0), inp = E.resolveInput(c, w), sh = (c.plans[w] || { shifts: [] }).shifts, out = [];
  inp.stores.filter(s => !st.store || s.id === st.store).forEach(s => { const d = s.days[date]; if (!d || !d.ranges.length) return;
    d.reqs.forEach(r => { const n = sh.filter(x => x.storeId === s.id && x.date === date && x.templateId === r.templateId && x.kind !== 'extra').length; if (n < r.staff) out.push({ storeId: s.id, templateId: r.templateId }); }); });
  return out;
}
/** Un nome trascinato (o toccato) su un giorno del mese: va nella prima casella scoperta in cui può stare. */
function assignInMonth(empId, date) {
  const c = co(), w = E.weekStartOf(date, 0), e = c.employees.find(x => x.id === empId); if (!e) return;
  st.week = w; const inp = input(), nm = (e.firstName + ' ' + (e.lastName || '')).trim(), mine = (c.plans[w] || { shifts: [] }).shifts.filter(o => o.empId === empId && o.date === date);
  const slots = uncoveredSlots(date), fit = slots.find(sl => { const tp = c.templates.find(t => t.id === sl.templateId); if (!tp) return false;
    if (mine.some(o => o.start < tp.end && o.end > tp.start)) return false;
    const av = E.employeeAvailability(e, w, date); if (av.absence) return false;
    return av.ranges.some(([a, b]) => a <= tp.start && b >= tp.end); });
  if (!fit) return toast(slots.length ? `${nm} non può coprire le caselle scoperte di ${longDate(date)} (già in turno, assente o non disponibile).` : `Nessuna casella scoperta ${longDate(date)}: per un turno in più usa il «+» del giorno.`, null, true);
  addFromPalette(empId, fit.storeId, date, fit.templateId);
}
/** Un turno trascinato su un altro giorno del mese: stesso negozio e fascia; se la casella è già coperta le due persone si scambiano. */
function moveInMonth(id, fw, toDate) {
  const c = co(), tw = E.weekStartOf(toDate, 0); fw = fw || tw;
  const ps0 = c.plans[fw], i0 = ps0 ? ps0.shifts.findIndex(s => s.id === id) : -1; if (i0 < 0) return;
  const x0 = ps0.shifts[i0]; if (x0.date === toDate) return;
  if (fw === tw) { st.week = fw; return moveShift(id, { dataset: { drop: `${x0.storeId}|${toDate}|${x0.templateId}` } }); }
  // da una settimana a un'altra: lavora su due piani
  const inpD = E.resolveInput(c, tw), s = inpD.stores.find(z => z.id === x0.storeId), day = s && s.days[toDate], tp = c.templates.find(t => t.id === x0.templateId);
  if (!s || !day || !tp) return;
  const pd0 = c.plans[tw] || (c.plans[tw] = { status: 'bozza', version: 1, shifts: [], versions: [] });
  if (lockedAt(pd0, x0.storeId, toDate) || lockedAt(ps0, x0.storeId, x0.date)) return toast(`${longDate(toDate)} è già pubblicato: turno non spostato.`, null, true);
  if (!day.ranges.length) return toast(`${s.name} è chiuso ${longDate(toDate)}: turno non spostato.`, null, true);
  if (!day.slots.includes(x0.templateId)) return toast(`La fascia ${E.fmtRange(tp.start, tp.end)} è fuori dall'orario di ${s.name} ${longDate(toDate)}: turno non spostato.`, null, true);
  const was = st.week; st.week = fw; const ps = editable(); st.week = tw; const pd = editable(); st.week = was;
  const beforeS = ps.shifts.map(x => ({ ...x })), beforeD = pd.shifts.map(x => ({ ...x })), x = ps.shifts[i0];
  const req = day.reqs.find(r => r.templateId === x0.templateId);
  const occ = pd.shifts.filter(o => o.storeId === x0.storeId && o.date === toDate && o.templateId === x0.templateId && o.kind !== 'extra');
  const busy = o => ps.shifts.some(z => z !== x && z.empId === o.empId && z.date === x.date && z.start < x.end && z.end > x.start);
  const y = req && occ.length >= req.staff && x.kind !== 'extra' ? occ.filter(o => o.empId !== x.empId).sort((a, b) => busy(a) - busy(b))[0] : null;
  const nmOf = eid => { const e = c.employees.find(z => z.id === eid); return e ? (e.firstName + ' ' + (e.lastName || '')).trim() : 'Turno'; };
  let kind;
  ps.shifts = ps.shifts.filter(z => z !== x);
  if (y) { kind = y.kind; pd.shifts = pd.shifts.filter(z => z !== y); ps.shifts.push(Object.assign({}, y, { storeId: x.storeId, date: x.date, templateId: x.templateId, start: x.start, end: x.end, kind: x.kind, locked: true, forced: false })); }
  else kind = req && occ.length < req.staff ? (tp.type === 'overlap' ? 'overlap' : 'required') : 'extra';
  pd.shifts.push(Object.assign({}, x, { date: toDate, templateId: x0.templateId, start: tp.start, end: tp.end, kind, locked: true, forced: false }));
  const who = new Set([x.empId, y && y.empId]);
  const check = (w, p) => E.validate(E.resolveInput(c, w), p.shifts).filter(i => i.level === 'bloccante' && who.has(i.ref.empId) && /sovrapposizione|limite|target-superato|indisponibile|assenza|doppio-turno/.test(i.code));
  const bad = check(fw, ps).concat(check(tw, pd)), dbl = bad.find(i => i.code === 'doppio-turno');
  if (dbl) { ps.shifts = beforeS; pd.shifts = beforeD; render(); return toast(`Spostamento annullato: ${dbl.msg}${isAdmin() ? ' Per forzarlo apri la scheda del turno.' : ''}`, null, true); }
  audit(y ? `Scambio con trascinamento nel mese — ${nmOf(x.empId)} a ${longDate(toDate)}, ${nmOf(y.empId)} a ${longDate(x.date)}` : `Spostato con trascinamento nel mese il turno di ${nmOf(x.empId)} a ${s.name}, ${toDate} ${E.fmtRange(tp.start, tp.end)}`);
  render();
  toast(y ? `Scambio: ${nmOf(x.empId)} → ${longDate(toDate)}; ${nmOf(y.empId)} → ${longDate(x.date)}` : `${nmOf(x.empId)} → ${longDate(toDate)}, ${E.fmtRange(tp.start, tp.end)}${kind === 'extra' ? ' (extra)' : ''}` + (bad.length ? '. Attenzione: ' + bad[0].msg : ''),
    () => { ps.shifts = beforeS; pd.shifts = beforeD; audit('Annullato lo spostamento nel mese'); render(); say('Spostamento annullato'); }, bad.length > 0);
}

/** Le tre cifre del riepilogo, come pastiglie piccole (sul telefono restano solo i problemi). */
const statPills = (covered, reqTot, onTarget, nTeam, extras, tgt) => `<span class="pill stat xs-hide" title="Turni coperti sul totale richiesto">${covered}/${reqTot} coperti</span><span class="pill stat xs-hide" title="Persone le cui ore tornano">${onTarget}/${nTeam} ${tgt}</span><span class="pill stat xs-hide" title="Turni extra, oltre la copertura richiesta">${extras} extra</span>`;
/** Menu delle azioni meno usate: «⋯» con una tendina sopra la pagina (non sposta niente), si chiude toccando fuori o con Esc. */
const moreMenu = items => `<span class="moremenu"><button type="button" id="moreBtn" class="morebtn" aria-haspopup="menu" aria-expanded="${st.menuOpen ? 'true' : 'false'}" aria-label="Altre azioni">⋯</button>${st.menuOpen ? `<div class="morepop" role="menu">${items}</div>` : ''}</span>`;
addEventListener('keydown', e => { if (e.key === 'Escape' && st.menuOpen && !$('#dlg').open) { st.menuOpen = false; render(); $('#moreBtn')?.focus(); } });

/** «Serve compresenza» / «togli» per ogni negozio che quel giorno può avere la fascia di compresenza (come nella settimana). */
function ovBtns(d, k, only) {
  const c = co(), tpl = c.templates.find(t => t.type === 'overlap' && t.enabled);
  const can = c.status === 'attiva' && !staffMode() && (role() === 'amministratore' || role() === 'pianificatore');
  if (!tpl || !can || !k.inp || d.slice(0, 7) !== st.month) return '';
  const list = k.inp.stores.filter(s => (!only || s.id === only.id) && s.days[d] && s.days[d].ranges.length && s.days[d].slots.includes(tpl.id) && !lockedAt(c.plans[k.w], s.id, d));
  const multi = list.length > 1;
  return list.map(s => { const on = s.days[d].reqs.some(r => r.templateId === tpl.id), tag = multi ? `<em>${esc((c.stores.find(z => z.id === s.id) || {}).code || '')}</em> ` : '';
    return on ? `<span class="ovon">${tag}<b>Compresenza</b> <button type="button" class="ovd off" data-ovd="${esc(s.id)}|${d}|0" data-mwk="${k.w}" aria-label="Togli la compresenza ${esc(s.name)} ${esc(longDate(d))}">togli</button></span>`
      : `<button type="button" class="ovd" data-ovd="${esc(s.id)}|${d}|1" data-mwk="${k.w}" aria-label="Richiedi la compresenza ${esc(s.name)} ${esc(longDate(d))}">${tag}Serve compresenza</button>`; }).join('');
}
