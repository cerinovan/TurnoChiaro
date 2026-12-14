// ---------- Viste ----------
const PAL = [['#ffe1e3', '#d92d3a'], ['#ffe8d1', '#d35f00'], ['#fff1b8', '#9a7200'], ['#dff5d3', '#2f8a2f'], ['#d3f3ee', '#0f8577'],
  ['#d9ebff', '#1f6fd1'], ['#e6e1ff', '#5b45d6'], ['#f6dcff', '#a03bbd'], ['#ffdcef', '#c72f86'], ['#e8e8ee', '#55556a']];
// Colore scelto dall'amministratore per la persona (un solo colore deciso: lo sfondo si ricava schiarendolo); se manca, una tinta della tavolozza.
const HEXC = /^#[0-9a-f]{6}$/i;
const hexRgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
const rgbHex = a => '#' + a.map(v => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');
function colorPair(hex) {
  let c = hexRgb(hex);
  if ((0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]) / 255 > 0.6) c = c.map(v => v * 0.6); // troppo chiaro: si scurisce per restare leggibile
  return [rgbHex(c.map(v => v + (255 - v) * 0.84)), rgbHex(c)];
}
const COLOR_CHOICES = [['Rosso', '#d92d3a'], ['Arancio', '#d35f00'], ['Ocra', '#a8790a'], ['Verde', '#2f8a2f'], ['Verde acqua', '#0f8577'], ['Azzurro', '#1f6fd1'],
  ['Viola', '#5b45d6'], ['Lilla', '#a03bbd'], ['Rosa', '#c72f86'], ['Marrone', '#8a5a3c'], ['Grigio', '#55556a'], ['Blu notte', '#223a8f']];
const pcol = id => {
  const list = co().employees, i = list.findIndex(e => e.id === id), e = src().employees.find(x => x.id === id) || list[i];
  if (e && HEXC.test(e.color || '')) return colorPair(e.color);
  return PAL[(i < 0 ? 0 : i) % PAL.length];
};
const initials = n => String(n || '?').split(/\s+/).filter(Boolean).map(w => w[0]).slice(0, 2).join('').toUpperCase();
const avatar = (id, name) => { const [, dk] = pcol(id); return `<span class="av" style="--pd:${dk}">${esc(initials(name))}</span>`; };

// ---------- Controlli cliccabili: portano al giorno e al turno citati ----------
function issueWhere(i, week, shifts) {
  const r = i.ref || {}, sh = r.shiftId ? shifts.find(x => x.id === r.shiftId) : null;
  return { week, date: r.date || (sh && sh.date) || '', storeId: r.storeId || (sh && sh.storeId) || '', templateId: r.templateId || (sh && sh.templateId) || '', shiftId: r.shiftId || '', empId: r.empId || '' };
}
function issueItem(i, week, shifts) {
  const w = issueWhere(i, week, shifts), lbl = i.level === 'bloccante' ? (E.isGap(i) ? 'Da sistemare' : 'Errore') : i.level === 'avviso' ? 'Avviso' : 'Informazione';
  const go = w.date ? 'Vai al ' + longDate(w.date) : w.empId ? 'Vai alle ore della persona' : 'Vai alla settimana';
  const key = [w.week, w.date, w.storeId, w.templateId, w.shiftId, w.empId].join('|');
  // Ore diverse dal target: l'amministratore può accettarle una tantum per quella settimana.
  let acc = '';
  if ((i.code === 'target-superato' || i.code === 'target-mancante') && i.ref.empId && isAdmin() && !staffMode() && co().status === 'attiva') {
    const tot = (shifts || []).filter(x => x.empId === i.ref.empId).reduce((n, x) => n + x.end - x.start, 0);
    if (tot > 0) acc = `<button type="button" class="accept" data-accept="${esc(w.week || week)}|${esc(i.ref.empId)}|${tot}">Accetta ${E.hours(tot)} per questa settimana</button>`;
  }
  return `<li class="${i.level}"><button type="button" class="go" data-go="${esc(key)}"><b>${lbl}</b>${esc(i.msg)}${i.action ? `<span class="act">${esc(i.action)}</span>` : ''}<span class="goto">${esc(go)} →</span></button>${acc}</li>`;
}
function goToIssue(key) {
  const [week, date, storeId, templateId, shiftId, empId] = key.split('|');
  st.view = 'plan'; st.week = week; st.preview = null;
  if (date) st.day = E.weekDates(week).indexOf(date);
  if (storeId && st.store && st.store !== storeId) st.store = storeId;
  render();
  requestAnimationFrame(() => {
    const vis = sel => [...document.querySelectorAll(sel)].find(el => el.offsetParent !== null);
    const el = (shiftId && vis(`[data-edit="${CSS.escape(shiftId)}"]`)) || (date && planMode() === 'month' && vis(`[data-mdcell="${date}"]`)) || (storeId && date && templateId && vis(`[data-cell="${CSS.escape(storeId + '|' + date + '|' + templateId)}"]`))
      || (empId && !date && vis(`.meter[data-emp="${CSS.escape(empId)}"]`)) || (date && vis('.days [aria-pressed="true"]')) || vis('#t1');
    if (!el) return;
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    el.classList.remove('flash'); void el.offsetWidth; el.classList.add('flash');
    setTimeout(() => el.classList.remove('flash'), 2200);
  });
}

// Riquadro «Pubblica <mese>»: usato in Turni (mese della settimana) e in Mese.
function pubPanel(m, scope) {
  const r = role();
  if (st.preview || (r !== 'amministratore' && r !== 'pianificatore')) return '';
  const c = co(), actives = c.stores.filter(s => s.active !== false), chk = monthCheck(m, scope), name = monthName(m);
  const sname = scope ? (actives.find(s => s.id === scope) || {}).name : '';
  const what = esc(name + (scope ? ' · ' + sname : ''));
  const done = !chk.todo.length, nb = chk.block.length, ne = chk.errs.length, ng = chk.gaps.length;
  const wk = w => { const d = E.weekDates(w); return `${Number(d[0].slice(8))}/${Number(d[0].slice(5, 7))}–${Number(d[6].slice(8))}/${Number(d[6].slice(5, 7))}`; };
  const [sk, sl] = pubState(chk), cnt = (n, one, many) => `${n} ${n === 1 ? one : many}`;
  const chip = `<span class="pill st-${sk}">${esc(sl.charAt(0).toUpperCase() + sl.slice(1))}</span>`;
  const rows = chk.weeks.map(x => {
    const e = x.issues.filter(i => i.level === 'bloccante' && !E.isGap(i)).length, g = x.issues.filter(i => i.level === 'bloccante' && E.isGap(i)).length;
    const w = x.issues.filter(i => i.level === 'avviso').length, txt = ([e ? cnt(e, 'errore', 'errori') : '', g ? `${g} da sistemare` : ''].filter(Boolean).join(' · ') || '✓ a posto') + (w ? ` · ${cnt(w, 'avviso', 'avvisi')}` : '');
    const pubd = x.p && x.p.status === 'pubblicato' && !x.needs;
    return `<li><button type="button" class="wkrow ${e ? 'bad' : g ? 'warn' : 'ok'}${x.w === st.week && st.view === 'plan' ? ' cur' : ''}" data-wkgo="${x.w}" aria-label="Vai alla settimana ${wk(x.w)}: ${esc(txt)}"><span class="wkd">${wk(x.w)}</span><span class="wkc">${esc(txt)}</span>${pubd ? '<small>pubblicata</small>' : ''}</button></li>`;
  }).join('');
  const sheet = E.monthSheet(c, m), bad = sheet.people.filter(p => p.diff !== 0).length + sheet.stores.filter(x => x.budget != null && x.planned !== x.budget).length;
  const hrow = `<li><button type="button" class="wkrow ${bad ? 'warn' : 'ok'}" data-gohours="${m}"><span class="wkd">Ore del mese</span><span class="wkc">${bad ? `${bad} ${bad === 1 ? 'da controllare' : 'da controllare'}` : '✓ il conto torna'}</span><small>vedi</small></button></li>`;
  const link = nb || chk.warn.length ? `<button type="button" class="linklike" data-probs="${m}|${esc(scope || '')}" aria-haspopup="dialog">Vedi l'elenco di ${esc(name)}</button>` : '';
  const btn = done ? `<button class="pri" disabled>Pubblicato</button>` : `<button class="pri" data-pub="${m}|${esc(scope || '')}" aria-haspopup="dialog">Pubblica…</button>`;
  const err = st.pubError ? `<ul class="issues"><li class="bloccante"><b>Pubblicazione respinta dal server</b>${esc(st.pubError.message)}${(st.pubError.issues || []).map(i => `<span class="act">${esc(i.msg)}</span>`).join('')}</li></ul>` : '';
  return `<section class="card pubcard" aria-labelledby="tpub"><div class="row" style="justify-content:space-between;align-items:center"><h2 id="tpub" style="margin:0">Pubblicazione di ${what}</h2>${chip}</div>
    ${err}<ul class="wkrows">${rows}${hrow}</ul>
    <div class="row" style="justify-content:space-between;align-items:center">${link || '<span></span>'}${btn}</div>
    <p class="note" style="margin:0">Si pubblica un mese alla volta: contano solo i giorni di ${esc(name)}${scope ? ' e il negozio scelto' : ''}. «Da sistemare» = turni scoperti o ore da completare (si può pubblicare come «da completare»); gli errori veri bloccano.</p></section>`;
}
/** Stato di pubblicazione di un mese (per negozio): bozza, pubblicato, oppure pubblicato ma da completare. */
function pubState(chk) {
  if (!chk.todo.length) return chk.weeks.some(x => x.p && x.p.status === 'pubblicato' && x.p.provisional) ? ['completare', 'pubblicato, da completare'] : ['pubblicato', 'pubblicato'];
  const was = chk.weeks.some(x => x.p && (x.p.versions || []).some(v => v.state === 'pubblicato'));
  return ['bozza', was ? 'bozza con modifiche da pubblicare' : 'bozza'];
}

function viewPlan() {
  const c0 = co();
  if (!c0.stores.some(s => s.active !== false) || !c0.employees.some(e => e.active !== false)) {
    return `<section class="band"><div class="empty card">${LOGO.replace('<svg', '<svg width="64" height="64"')}<h1 style="margin-top:14px">Iniziamo</h1><p>Per preparare i turni servono almeno un negozio e una persona.</p>
      <div class="row">${isAdmin() ? '<button id="startSetup" class="pri">Avvia la configurazione guidata</button>' : ''}<button data-goto="stores"${isAdmin() ? '' : ' class="pri"'}>Aggiungi un negozio</button><button data-goto="people">Aggiungi una persona</button></div>
      <p class="note">Orari e turni predefiniti (09:00–15:00, 15:00–21:00, compresenza 13:00–19:00) si cambiano in Impostazioni.</p></div></section>`;
  }
  if (planMode() === 'month') return viewPlanMonth();
  const c = co(), p = plan(), inp = input(), sum = E.summary(inp, p.shifts);
  // Con un negozio scelto in alto, controlli e pubblicazione riguardano solo quel negozio.
  const actives = c.stores.filter(s => s.active !== false), scope = actives.some(s => s.id === st.store) ? st.store : '';
  const issues = E.validate(inp, p.shifts, { storeIds: scope ? [scope] : null });
  const block = issues.filter(i => i.level === 'bloccante'), warn = issues.filter(i => i.level === 'avviso');
  const pubWhat = p.status === 'pubblicato' ? (p.pubFrom ? ` · giorni ${Number(p.pubFrom.slice(8))}–${Number(p.pubTo.slice(8))}` : '') + (p.pubStores ? ' · solo ' + p.pubStores.map(id => (c.stores.find(x => x.id === id) || {}).name || '?').join(', ') : '') : '';
  const status = p.status === 'pubblicato' ? [p.provisional ? 'warn' : 'pub', 'Pubblicato · v' + p.version + pubWhat + (p.provisional ? ' · da completare' : '')]
    : block.length ? ['bad', 'Bozza v' + p.version + ' · ' + block.length + (block.length === 1 ? ' problema' : ' problemi') + ' in settimana']
    : ['ok', 'Bozza v' + p.version + ' · nessun problema'];
  // Con un negozio scelto, i numeri in alto e le ore riguardano solo quel negozio: le sue persone (negozio abituale)
  // più chi ci è stato messo in copertura questa settimana.
  const inScope = s => !scope || s.id === scope;
  const team = scope ? sum.filter(x => { const e = inp.employees.find(y => y.id === x.empId); return (e && e.baseStoreId === scope) || p.shifts.some(z => z.empId === x.empId && z.storeId === scope); }) : sum;
  const reqTot = inp.stores.filter(inScope).reduce((n, s) => n + Object.values(s.days).reduce((m, d) => m + d.reqs.reduce((k, r) => k + r.staff, 0), 0), 0);
  const covered = reqTot - issues.filter(i => i.code === 'copertura-mancante' || i.code === 'compresenza-scoperta').length;
  const extras = p.shifts.filter(s => s.kind === 'extra' && (!scope || s.storeId === scope)).length;
  const onTarget = team.filter(s => s.diff === 0).length;
  const dates = inp.dates, tpl = inp.templates, td = today();
  if (st.day == null || st.day < 0 || st.day > 6) st.day = Math.max(0, dates.indexOf(td));
  const stores = inp.stores.filter(s => !st.store || s.id === st.store);
  const empName = id => { const e = inp.employees.find(x => x.id === id); return e ? e.name : '—'; };
  const badShift = new Set(issues.filter(i => i.level === 'bloccante' && i.ref.shiftId).map(i => i.ref.shiftId));
  const slotIds = s => {
    const ids = Object.keys(tpl).filter(id => (tpl[id].type !== 'custom' && Object.values(s.days).some(d => d.slots.includes(id))) || p.shifts.some(x => x.storeId === s.id && x.templateId === id));
    return ids.sort((a, b) => tpl[a].start - tpl[b].start || tpl[a].end - tpl[b].end);
  };
  const slotLabel = t => `${E.fmtRange(t.start, t.end)}<small>${esc(t.name)}${t.type === 'overlap' && !/compresenza/i.test(t.name) ? ' · compresenza' : t.type === 'custom' ? ' · personalizzata' : ''}</small>`;
  const isLk = (sid, d) => lockedAt(p, sid, d);
  const canOv = c.status === 'attiva' && !staffMode() && (role() === 'amministratore' || role() === 'pianificatore');
  const lkDates = lockedDates(p), allLocked = lkDates.length === 7;
  const prefOf = x => { const e = inp.employees.find(y => y.id === x.empId); return e ? E.prefFor(inp, e, x) : null; };
  const chip = x => {
    const [bg, dk] = pcol(x.empId), n = empName(x.empId), pfNo = prefOf(x) === 'no';
    return `<button class="chip${dndOn() && !isLk(x.storeId, x.date) ? ' dnd' : ''}${x.kind === 'extra' ? ' extra' : ''}${badShift.has(x.id) ? ' bad' : ''}" style="--pc:${bg};--pd:${dk}" data-edit="${esc(x.id)}" aria-label="${esc(n)}${x.kind === 'extra' ? ', extra' : ''}${x.locked ? ', bloccato' : ''}${pfNo ? ', in un momento che preferirebbe evitare' : ''}: modifica"><span class="av">${esc(initials(n))}</span>${pfNo ? '<span class="pfmark" title="Preferirebbe evitare questo momento">↓</span>' : ''}<span>${esc(n)}${x.locked ? ' <span class="lock">bloccato</span>' : ''}${x.kind === 'extra' ? '<small>EXTRA · oltre copertura</small>' : ''}</span></button>`;
  };
  const cellHtml = (s, d, id) => {
    const day = s.days[d], t = tpl[id];
    const req = day.reqs.find(r => r.templateId === id);
    const here = p.shifts.filter(x => x.storeId === s.id && x.date === d && x.templateId === id);
    const cov = here.filter(x => x.kind !== 'extra').length;
    const fits = day.slots.includes(id);
    let h = req ? `<span class="req">${t.type === 'overlap' ? 'Compresenza' : 'Richiesto'} ${cov}/${req.staff}</span>` : fits ? '' : `<span class="req">Fuori orario</span>`;
    // Compresenza per singola data: chi fa i turni la chiede (o la toglie) qui, e il generatore la copre.
    if (t.type === 'overlap' && fits && canOv && !isLk(s.id, d)) h += req
      ? `<button type="button" class="ovd off" data-ovd="${esc(s.id)}|${d}|0" aria-label="Togli la compresenza ${esc(s.name)} ${dlabel(d)}">togli</button>`
      : `<button type="button" class="ovd" data-ovd="${esc(s.id)}|${d}|1" aria-label="Richiedi la compresenza ${esc(s.name)} ${dlabel(d)}">Serve compresenza</button>`;
    h += here.map(chip).join('');
    if (isLk(s.id, d)) { for (let i = cov; req && i < req.staff; i++) h += '<span class="hole">Scoperto</span>'; return h; }
    if (req) for (let i = cov; i < req.staff; i++) h += `<button class="hole" data-new="${esc(s.id)}|${d}|${esc(id)}|required">Scoperto: assegna</button>`;
    if (fits && (!req || cov >= req.staff)) h += `<button class="add" data-new="${esc(s.id)}|${d}|${esc(id)}|extra" aria-label="Aggiungi turno ${esc(s.name)} ${dlabel(d)} ${E.fmtRange(t.start, t.end)}">+</button>`;
    return h;
  };
  const dnd = dndOn() && c.status === 'attiva' && !allLocked;
  const dropAttr = (s, d, id) => dnd && !isLk(s.id, d) && s.days[d].slots.includes(id) ? ` data-drop="${esc(s.id)}|${d}|${esc(id)}"` : '';
  const rows = stores.map(s => `<tr class="store"><th colspan="8" scope="rowgroup">${esc(s.name)}</th></tr>` + slotIds(s).map(id =>
    `<tr><th class="slot" scope="row">${slotLabel(tpl[id])}</th>` + dates.map(d => s.days[d].ranges.length ? `<td><div class="cell" data-cell="${s.id}|${d}|${id}"${dropAttr(s, d, id)}>${cellHtml(s, d, id)}</div></td>` : `<td class="closed">Chiuso${p.shifts.filter(x => x.storeId === s.id && x.date === d && x.templateId === id).map(chip).join('')}</td>`).join('') + '</tr>').join('')).join('');
  const holeDay = d => issues.some(i => (i.code === 'copertura-mancante' || i.code === 'compresenza-scoperta') && i.ref.date === d);
  const dsel = dates[st.day];
  const agenda = `<div class="agenda"><div class="days" role="group" aria-label="Giorno">${dates.map((d, i) => `<button data-day="${i}" aria-pressed="${i === st.day}"><small>${E.GIORNI[E.dow(d)].slice(0, 3)}</small><b>${Number(d.slice(8))}</b>${holeDay(d) ? '<i title="Turni scoperti"></i>' : ''}</button>`).join('')}</div>
    ${stores.map(s => { const day = s.days[dsel]; return `<div class="card"><h3>${esc(s.name)}${day.source === 'eccezione' ? ` <span class="ovr">${esc(day.reason || 'orario speciale')}</span>` : ''}</h3>${day.ranges.length ? slotIds(s).filter(id => day.slots.includes(id) || p.shifts.some(x => x.storeId === s.id && x.date === dsel && x.templateId === id)).map(id => `<div class="slotrow"><div class="slotname">${slotLabel(tpl[id])}</div><div class="cell" data-cell="${s.id}|${dsel}|${id}"${dropAttr(s, dsel, id)}>${cellHtml(s, dsel, id)}</div></div>`).join('') : '<div class="slotrow"><div class="slotname">Chiuso</div><div class="note">Il negozio è chiuso in questo giorno.' + p.shifts.filter(x => x.storeId === s.id && x.date === dsel).map(chip).join('') + '</div></div>'}</div>`; }).join('')}</div>`;
  // Turni in negozi non attivi: contano nelle ore ma non hanno una riga nel tabellone.
  const ghost = p.shifts.filter(x => !inp.stores.some(s => s.id === x.storeId));
  const ghostHtml = ghost.length ? `<section class="card warnbox" aria-labelledby="tg"><h2 id="tg">Turni in negozi non attivi</h2><p class="note">Contano nelle ore della settimana ma il negozio non è attivo: spostali o rimuovili.</p>${ghost.map(x => `<div class="slotrow"><div class="slotname">${esc((c.stores.find(s => s.id === x.storeId) || {}).name || 'Negozio eliminato')}<small>${longDate(x.date)}</small></div><div class="cell">${chip(x)}</div></div>`).join('')}</section>` : '';
  const coverIds = new Set(scope ? team.filter(x => { const e = inp.employees.find(y => y.id === x.empId); return !e || e.baseStoreId !== scope; }).map(x => x.empId) : []);
  const meters = team.map(s => {
    const [, dk] = pcol(s.empId), max = Math.max(s.target, s.assigned, s.base || 0, 1), w = Math.min(100, s.assigned / max * 100);
    const od = s.exception ? s.target - s.base : 0;
    const over = od > 0 ? `<i class="over" style="left:${s.base / max * 100}%;width:${Math.min(s.assigned, s.target) / max * 100 - s.base / max * 100}%"></i>` : '';
    const ein = inp.employees.find(x => x.id === s.empId), nAbs = ein ? Object.keys(ein.absent || {}).length : 0;
    const absTxt = nAbs ? ` <small class="abs">${[...new Set(Object.values(ein.absent).map(a => (E.ABSENCE_KINDS[a.kind] || E.ABSENCE_KINDS.altro)[0].toLowerCase()))].join('/')} ${nAbs} ${nAbs === 1 ? 'giorno' : 'giorni'}</small>` : '';
    const badge = s.exception ? `<span class="oneoff">eccezione ${od > 0 ? '+' : '−'}${Math.abs(od) / 60} h · ${s.target / 60} invece di ${s.base / 60}</span>` : '';
    const txt = s.diff === 0 ? 'a target' : s.diff < 0 ? E.hours(-s.diff) + ' mancanti' : E.hours(s.diff) + ' in più';
    const elsewhere = st.store ? p.shifts.filter(x => x.empId === s.empId && x.storeId !== st.store).reduce((n, x) => n + x.end - x.start, 0) : 0;
    return `<div class="meter" data-emp="${esc(s.empId)}">${avatar(s.empId, s.name)}<button class="name linkish" data-hours="${esc(s.empId)}" aria-label="${esc(s.name)}${coverIds.has(s.empId) ? ', in copertura' : ''}: vedi i turni contati">${esc(s.name)}${coverIds.has(s.empId) ? ' <small class="cover">in copertura</small>' : ''}${absTxt}</button><div class="track" role="img" aria-label="${E.hours(s.assigned)} su ${E.hours(s.target)}"><i style="width:${od > 0 ? Math.min(w, s.base / max * 100) : w}%;--pd:${dk}"></i>${over}</div><span class="v num${s.diff ? ' ko' : ''}"><b>${s.assigned / 60}/${s.target / 60} h</b> · ${txt}${s.extra ? ` · ${s.extra} extra` : ''}${elsewhere ? ` · ${E.hours(elsewhere)} in altri negozi` : ''}</span>${badge}</div>`;
  }).join('');
  // Legenda trascinabile: le persone (prima quelle del negozio scelto) da trascinare sulle caselle, oppure da toccare
  // per «assegnare a ripetizione» toccando le caselle.
  const canPal = c.status === 'attiva' && !allLocked && !staffMode();
  if (st.brush && !inp.employees.some(e => e.id === st.brush)) st.brush = null;
  const palPeople = inp.employees.slice().sort((a, b) => ((st.store && a.baseStoreId !== st.store) - (st.store && b.baseStoreId !== st.store)) || a.name.localeCompare(b.name));
  const palChip = e => {
    const [bg, dk] = pcol(e.id), sm = sum.find(x => x.empId === e.id) || { assigned: 0, target: 0 }, away = st.store && e.baseStoreId !== st.store;
    return `<button type="button" class="chip pal${dndOn() ? ' dnd' : ''}${away ? ' away' : ''}" data-pal="${esc(e.id)}" aria-pressed="${st.brush === e.id}" style="--pc:${bg};--pd:${dk}" aria-label="${esc(e.name)}, ${sm.assigned / 60} ore su ${sm.target / 60}: ${st.brush === e.id ? 'smetti di assegnare' : 'assegna toccando le caselle'}"><span class="av">${esc(initials(e.name))}</span><span>${esc(e.name.split(' ')[0])}<small class="num">${sm.assigned / 60}/${sm.target / 60} h</small></span></button>`;
  };
  const bp = st.brush && inp.employees.find(e => e.id === st.brush);
  const palette = canPal ? `<div class="card palette${bp ? ' on' : ''}" role="group" aria-label="Persone da assegnare">
      <div class="palrow">${palPeople.map(palChip).join('')}</div>
      <p class="note palhint" aria-live="polite">${bp ? `<b>${esc(bp.name)}:</b> tocca le caselle (Scoperto o +) per assegnare. Tocca di nuovo il nome per smettere.` : `${dndOn() ? 'Trascina un nome su una casella per assegnarlo, quante volte vuoi. ' : ''}Oppure tocca un nome e poi le caselle: lo assegni a ripetizione.`}</p>
    </div>` : '';
  const wErr = block.filter(i => !E.isGap(i)).length, wGap = block.length - wErr, wTxt = [wErr ? `${wErr} ${wErr === 1 ? 'errore' : 'errori'}` : '', wGap ? `${wGap} da sistemare` : '', warn.length ? `${warn.length} ${warn.length === 1 ? 'avviso' : 'avvisi'}` : ''].filter(Boolean).join(' · ');
  const wState = p.status === 'pubblicato' ? 'Pubblicata' + (p.provisional ? ' (da completare)' : '') : 'Bozza';
  const weekChip = wTxt ? `<button type="button" class="pill ${wErr ? 'bad' : wGap ? 'warn' : 'ok'} probbtn wkstatus" data-probs="week" aria-haspopup="dialog">Settimana: ${wState} · ${esc(wTxt)} · vedi</button>` : `<span class="pill ok wkstatus" role="status">Settimana: ${wState} · tutto a posto ✓</span>`;
  const title = block.length ? `${block.length} ${block.length === 1 ? 'cosa da sistemare' : 'cose da sistemare'}` : p.status === 'pubblicato' ? 'Turni pubblicati' : p.shifts.length ? 'Turni pronti da pubblicare' : 'Settimana da preparare';
  return `${startCard()}
  <section class="band hero" aria-labelledby="t1"><div class="page">
    <div><h1 id="t1">${title}</h1>
    <p>${esc(c.name)} · ${weekRange(dates[0], dates[6])}${p.algo ? ' · proposta generata e verificata dai controlli (non dichiarata ottima)' : p.shifts.length ? '' : ' · tocca «Genera proposta» per iniziare'}</p></div>
    <div class="stat"><div><span class="num">${covered}/${reqTot}</span><span>turni coperti</span></div><div><span class="num">${onTarget}/${team.length}</span><span>persone a target</span></div><div><span class="num">${extras}</span><span>extra</span></div></div>
  </div></section>
  <div class="band toolbar"><div class="page">
    <div class="row">
      ${planModeTabs()}
      <div class="week"><button id="prev" aria-label="Settimana precedente">‹</button><strong class="num">${dlabel(dates[0])} – ${dlabel(dates[6])}</strong><button id="next" aria-label="Settimana successiva">›</button></div>
      ${c.stores.length > 1 ? `<select id="fstore" aria-label="Negozio"><option value="">Tutti i negozi</option>${c.stores.filter(s => s.active !== false).map(s => `<option value="${esc(s.id)}"${st.store === s.id ? ' selected' : ''}>${esc(s.name)}</option>`).join('')}</select>` : ''}
    </div>
    ${lkDates.length ? `<div class="lockbar" role="status"><span><b>${allLocked ? 'Turni pubblicati: bloccati.' : `Giorni pubblicati bloccati: ${dlabel(lkDates[0])}${lkDates.length > 1 ? ' – ' + dlabel(lkDates[lkDates.length - 1]) : ''}.`}</b> ${allLocked ? '' : 'Gli altri giorni li puoi preparare e generare. '}${isAdmin() ? 'Per cambiare i giorni pubblicati sbloccali: i dipendenti continuano a vedere la versione pubblicata finché non ripubblichi.' : 'Solo un amministratore può sbloccarli per modificarli.'}</span>${isAdmin() ? '<button id="unlock" class="pri">Sblocca per modificare</button>' : ''}</div>` : ''}
    <div class="row">${weekChip}
      <button id="gen"${allLocked ? ' disabled title="Turni pubblicati: sbloccali per rigenerare"' : ''}>Genera proposta${(() => { const o = c.stores.find(s => s.id === st.store && s.active !== false); return o ? ' · ' + esc(o.name) : ''; })()}</button>
      <details class="more"${matchMedia('(min-width:701px)').matches ? ' open' : ''}><summary>Altro</summary><div class="morebox">
        <button id="clearwk" type="button"${allLocked || !p.shifts.some(x => (!scope || x.storeId === scope) && !lockedAt(p, x.storeId, x.date)) ? ' disabled' : ''}>Svuota settimana</button>
        <button id="dropdrafts" type="button"${Object.values(c.plans).some(x => x.status === 'bozza' && (x.shifts.length || x.scheduleId || (x.versions || []).some(v => v.state === 'pubblicato'))) ? '' : ' disabled'}>Scarta tutte le bozze</button>
        <label class="switch"><input type="checkbox" id="dnd" role="switch"${dndOn() ? ' checked' : ''}><span class="knob" aria-hidden="true"></span>Trascina i turni</label>
      </div></details></div>
  </div></div>
  ${c.status !== 'attiva' ? '<p class="band note">Azienda sospesa: sola lettura.</p>' : ''}
  <div class="band" style="padding-top:0"><div class="page">
    ${palette}
    <div class="card boardwrap"><div class="scroll"><table class="board">
      <thead><tr><th scope="col">Turno</th>${dates.map(d => `<th class="day${d === td ? ' today' : ''}" scope="col">${dlabel(d)}</th>`).join('')}</tr></thead><tbody>${rows}</tbody></table></div></div>
    ${agenda}
    <p class="note">Ogni persona ha il suo colore. Rosso tratteggiato: turno scoperto. Giallo: turno extra oltre la copertura. Tocca un nome per modificarlo, + per aggiungere.${dndOn() ? ' Per spostare un turno trascinalo su un\'altra casella (se è già coperta, le due persone si scambiano); sul telefono tieni premuto il nome per mezzo secondo, poi trascinalo (anche su un altro giorno in alto).' : ' Trascinamento spento: lo riattivi con l\'interruttore «Trascina i turni».'}</p>
    ${pubPanel(monthOf(st.week), scope)}
  </div></div>
  <div class="band" style="padding-top:0"><div class="page cols">
    ${ghostHtml}<section class="card" aria-labelledby="t2"><h2 id="t2">Ore della settimana${scope ? ' · ' + esc((c.stores.find(x => x.id === scope) || {}).name || '') : ''}</h2>${scope ? '<p class="note" style="margin-top:0">Le persone di questo negozio e chi ci è stato messo in copertura. Le ore contano tutta la settimana, in tutti i negozi.</p>' : ''}${meters || '<p class="note">Nessuna persona in questo negozio.</p>'}</section>

  </div></div>`;
}

function inh(src) { return src === 'settimana' || src === 'proroga' || src === 'eccezione' || src === 'negozio' || src === 'persona' || src === 'ricorrente' ? `<span class="ovr">sovrascritto: ${src}</span>` : `<span class="inh">ereditato: ${src}</span>`; }

const ACCESS = { '': 'Nessun accesso', dipendente: 'Dipendente (vede i turni pubblicati)', pianificatore: 'Pianificatore', amministratore: 'Amministratore' };
/** Stato dell'accesso di una persona: collegata a un account, in attesa di registrazione, o nessuno. */
function accessStatus(e) {
  if (!e.email || !e.accessRole) return 'Senza email e accesso non entra nell\'app.';
  if (!cloud) return 'Nella versione reale entra quando si registra con questa email.';
  if (!st.members) return '';
  const m = st.members.find(x => x.employee_id === e.id);
  return m ? `<b>Account collegato</b> (${esc(m.email)})` : 'In attesa: si collegherà da sola quando si registra con questa email e la conferma.';
}
function accessHtml(e, adm) {
  if (cloud && !st.members) loadMembers();
  const dis = adm ? '' : ' disabled';
  return `<h3 style="margin-top:14px">Accesso all'app</h3>
      <div class="row"><label>Email <input type="email" data-pmail="${esc(e.id)}" value="${esc(e.email || '')}" placeholder="email@esempio.it" autocomplete="off"${dis}></label>
      <label>Accesso <select data-pacc="${esc(e.id)}"${dis}>${Object.entries(ACCESS).map(([k, v]) => `<option value="${k}"${(e.accessRole || '') === k ? ' selected' : ''}>${v}</option>`).join('')}</select></label></div>
      <p class="note" data-accst="${esc(e.id)}">${accessStatus(e)}</p>`;
}
async function refreshAccess() {
  try { st.members = await D.members(st.cid); } catch (err) { return; }
  const c = co(), el = $('#members'); if (el) el.innerHTML = membersHtml();
  document.querySelectorAll('[data-accst]').forEach(n => { const e = c.employees.find(x => x.id === n.dataset.accst); if (e) n.innerHTML = accessStatus(e); });
}
// Selettore di colore proprio (il selettore nativo del telefono si chiude al primo tocco quando la pagina si ridisegna):
// una griglia di tinte e due cursori (tinta e chiaro/scuro); il colore si applica solo con «Usa questo colore».
function hslHex(h, sat, l) {
  sat /= 100; l /= 100;
  const k = n => (n + h / 30) % 12, a = sat * Math.min(l, 1 - l), f = n => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return rgbHex([255 * f(0), 255 * f(8), 255 * f(4)]);
}
function hexHsl(hex) {
  const [r, g, b] = hexRgb(hex).map(v => v / 255), mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn, l = (mx + mn) / 2;
  let h = 0; if (d) h = mx === r ? ((g - b) / d + (g < b ? 6 : 0)) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [Math.round(h * 60) % 360, d ? Math.round(d / (1 - Math.abs(2 * l - 1)) * 100) : 0, Math.round(l * 100)];
}
function openColorPicker(empId) {
  const c = co(), e = c.employees.find(x => x.id === empId), f = $('#dlgF'); if (!e) return;
  const nm = (e.firstName + ' ' + (e.lastName || '')).trim();
  let hex = HEXC.test(e.color || '') ? e.color.toLowerCase() : pcol(empId)[1];
  const [h0, , l0] = hexHsl(hex);
  const grays = [['#222222'], ['#55556a'], ['#8a8aa0']];
  const tints = []; [38, 50, 62].forEach(l => { for (let h = 0; h < 360; h += 30) tints.push(hslHex(h, 72, l)); });
  f.oninput = null;
  f.innerHTML = `<h2 id="dlgT">Colore di ${esc(nm)}</h2>
    <div class="cprev" id="cpv"></div>
    <div class="cgrid" role="group" aria-label="Tinte">${tints.concat(grays.map(g => g[0])).map(t => `<button type="button" class="sw" style="--sw:${t}" data-cpt="${t}" aria-label="Colore ${t}"></button>`).join('')}</div>
    <label>Tinta <input type="range" id="cpH" min="0" max="359" value="${h0}" class="hue"></label>
    <label>Chiaro / scuro <input type="range" id="cpL" min="25" max="68" value="${Math.min(68, Math.max(25, l0))}"></label>
    <div class="row" style="justify-content:flex-end"><button value="cancel" formnovalidate>Annulla</button><button type="button" id="cpOk" class="pri">Usa questo colore</button></div>`;
  const draw = () => {
    const [pc, pd] = colorPair(hex);
    $('#cpv').style.cssText = `--pc:${pc};--pd:${pd}`;
    $('#cpv').innerHTML = `<span class="mk" style="--pc:${pc};--pd:${pd}"><b>9-15</b> ${esc(e.firstName.toUpperCase())}</span><span class="mk rest" style="--pc:${pc};--pd:${pd}">R ${esc(e.firstName.toUpperCase())}</span><span class="av" style="--pd:${pd}">${esc(initials(nm))}</span>`;
  };
  const fromSliders = () => { hex = hslHex(Number($('#cpH').value), 72, Number($('#cpL').value)); draw(); };
  f.oninput = ev => { if (ev.target.id === 'cpH' || ev.target.id === 'cpL') fromSliders(); };
  f.onclick = ev => {
    const b = ev.target.closest('button'); if (!b) return;
    if (b.dataset.cpt) { ev.preventDefault(); hex = b.dataset.cpt; const [h, , l] = hexHsl(hex); $('#cpH').value = h; $('#cpL').value = Math.min(68, Math.max(25, l)); draw(); }
    if (b.id === 'cpOk') { ev.preventDefault(); $('#dlg').close(); setColor(empId, hex); }
  };
  draw(); $('#dlg').showModal();
}
/** Ore (anche con virgola, a mezz'ore) → minuti, al quarto d'ora; vuoto o fuori misura = errore. */
function hoursToMin(v) {
  const h = Number(String(v).trim().replace(',', '.'));
  if (!Number.isFinite(h) || h < 1 || h > 60) throw new Error('Indica le ore a settimana, da 1 a 60 (anche con la virgola, per esempio 29,5).');
  return Math.round(h * 4) * 15;
}
/** Ore del mese (monte ore di un negozio): da 1 a 5000, al quarto d'ora. */
function monthHoursToMin(v) {
  const h = Number(String(v).trim().replace(',', '.'));
  if (!Number.isFinite(h) || h < 1 || h > 5000) throw new Error('Indica le ore del mese, da 1 a 5000 (anche con la virgola).');
  return Math.round(h * 4) * 15;
}
/** Ore della settimana di una persona: qualsiasi valore; se coincide con quelle abituali si torna a «ereditato». */
function setColor(empId, hex) {
  const e = co().employees.find(x => x.id === empId); if (!e || !isAdmin()) return;
  if (hex && !HEXC.test(hex)) return;
  e.color = hex ? hex.toLowerCase() : '';
  audit(`${(e.firstName + ' ' + (e.lastName || '')).trim()}: colore ${hex ? hex.toLowerCase() : 'predefinito'}`);
  render();
}
/** Preferenze per giorno e parte del giorno: tocca una casella per passare da neutro a «volentieri» a «meglio di no». */
function prefsHtml(e) {
  const P = e.preferences || {}, st3 = { si: ['volentieri', '✓'], no: ['meglio di no', '✕'] };
  const cell = (d, part) => { const v = (P[d] || {})[part]; return `<button type="button" class="pf ${v || 'ne'}" data-pref="${esc(e.id)}|${d}|${part}" aria-label="${E.GIORNI[d]} ${part === 'M' ? 'mattina' : 'pomeriggio'}: ${v ? st3[v][0] : 'neutro'}. Tocca per cambiare" title="${v ? st3[v][0] : 'neutro'}">${v ? st3[v][1] : '·'}</button>`; };
  return `<div class="prefgrid" role="group" aria-label="Preferenze per giorno e parte del giorno"><span></span>${[0, 1, 2, 3, 4, 5, 6].map(d => `<b>${E.GIORNI[d].slice(0, 3)}</b>`).join('')}
    <span class="pl">Mattina</span>${[0, 1, 2, 3, 4, 5, 6].map(d => cell(d, 'M')).join('')}
    <span class="pl">Pomer.</span>${[0, 1, 2, 3, 4, 5, 6].map(d => cell(d, 'P')).join('')}</div>
    <p class="note" style="margin:4px 0 0">Tocca una casella: <b class="pfk si">✓ volentieri</b> · <b class="pfk no">✕ meglio di no</b> · · neutro. Sono preferenze, non divieti: il generatore le rispetta quando può, ma la copertura e le disponibilità vengono prima. Se un turno cade in un «meglio di no» compare un avviso.</p>`;
}
/** Elenco e modulo delle assenze di una persona (le vedono e le cambiano amministratore e pianificatore). */
function absencesHtml(e) {
  const td = today(), all = (e.absences || []).slice().sort((a, b) => a.from.localeCompare(b.from)), cur = all.filter(a => (a.to || a.from) >= td), past = all.filter(a => (a.to || a.from) < td);
  const dm = d => `${Number(d.slice(8))}/${Number(d.slice(5, 7))}`;
  const item = a => `<li><b>${esc((E.ABSENCE_KINDS[a.kind] || E.ABSENCE_KINDS.altro)[0])}</b> ${dm(a.from)}${a.to && a.to !== a.from ? ' – ' + dm(a.to) : ''} <span class="note">${a.from.slice(0, 4)}${a.minutes > 0 ? ' · ' + E.hours(a.minutes).replace(' ore', ' h') : ''}${a.note ? ' · ' + esc(a.note) : ''}</span> <button type="button" class="linklike" data-absdel="${esc(e.id)}|${esc(a.id)}">Togli</button></li>`;
  return `<ul class="abslist">${cur.map(item).join('') || '<li class="note">Nessuna assenza in programma.</li>'}</ul>
    ${past.length ? `<details><summary class="note">Passate (${past.length})</summary><ul class="abslist">${past.slice().reverse().map(item).join('')}</ul></details>` : ''}
    <div class="absadd" data-abs="${esc(e.id)}"><select data-ak aria-label="Tipo di assenza">${Object.entries(E.ABSENCE_KINDS).map(([k, v]) => `<option value="${k}">${v[0]}</option>`).join('')}</select>
      <label>Dal <input type="date" data-af></label><label>Al <input type="date" data-at></label><label>Ore <input type="number" data-ah inputmode="decimal" min="0.25" max="24" step="0.25" placeholder="giorno intero" style="width:7em" aria-label="Ore, vuoto vale tutto il giorno"></label>
      <input type="text" data-an placeholder="Nota (facoltativa)" aria-label="Nota"><button type="button" data-absadd="${esc(e.id)}">Aggiungi</button></div>
    <p class="note" style="margin:4px 0 0">I giorni di assenza non si assegnano, e le ore della settimana si adattano ai giorni in cui può lavorare. Chi non gestisce i turni non vede il tipo di assenza.</p>`;
}
function viewPeople() {
  const c = co(), inp = input(), sum = E.summary(inp, plan().shifts), adm = isAdmin();
  const add = adm && (st.addPerson || !c.employees.length) ? `<div class="panel"><h2>Nuova persona</h2><div class="row"><input type="text" id="pf" aria-label="Nome" placeholder="Nome"><input type="text" id="pl" aria-label="Cognome" placeholder="Cognome">
    <select id="pb" aria-label="Negozio abituale"><option value="">Negozio abituale (nessuno = jolly)…</option>${c.stores.filter(s => s.active !== false).map(s => `<option value="${esc(s.id)}">${esc(s.name)}</option>`).join('')}</select>
    <label class="inl">Ore a settimana <input type="number" id="pt" inputmode="decimal" min="1" max="60" step="0.5" value="${E.employeeTarget(c, { profile: {} }, st.week).value / 60}" style="width:5.5em" aria-label="Ore a settimana, abituali"></label><button id="padd" class="pri">Aggiungi</button><button type="button" id="pcancel">Annulla</button></div></div>` : '';
  // Una sola persona alla volta: si sceglie da un menu; accanto, il pulsante per aggiungerne una nuova.
  if (!c.employees.some(e => e.id === st.person)) st.person = (c.employees.find(e => e.active !== false) || c.employees[0] || {}).id;
  const opt = e => `<option value="${esc(e.id)}"${e.id === st.person ? ' selected' : ''}>${esc((e.firstName + ' ' + (e.lastName || '')).trim())}</option>`;
  const picker = `<div class="pickbar"><label class="grow">Persona <select id="psel" aria-label="Persona da gestire">${c.employees.filter(e => e.active !== false).map(opt).join('')}${c.employees.some(e => e.active === false) ? `<optgroup label="Non attive">${c.employees.filter(e => e.active === false).map(opt).join('')}</optgroup>` : ''}</select></label>${adm ? `<button type="button" id="pnew" class="pri">${st.addPerson ? 'Chiudi' : '+ Nuova persona'}</button>` : ''}</div>`;
  return `<section class="band"><div class="page"><div class="intro"><h1>Persone</h1><p class="note">Target, disponibilità e limiti per la settimana ${dlabel(st.week)}. I valori vuoti ereditano dal livello superiore. Disponibilità: «09:00–15:00», più intervalli separati da virgola, «no» per non disponibile.</p></div>${picker}${add}` + (c.employees.length ? '' : '<p class="note">Nessuna persona: aggiungine una con «+ Nuova persona».</p>') + c.employees.filter(e => e.id === st.person).map(e => {
    const t = E.employeeTarget(c, e, st.week), exc = E.exceptionFor(c, e.id, st.week), s = sum.find(x => x.empId === e.id) || { assigned: 0 };
    const usual = E.employeeTarget(c, { profile: e.profile }, st.week);
    // Una riga sola, da leggere: le ore si scrivono nella scheda «Ore» del mese (proroga), non qui.
    const mname = monthName(E.monthOfWeek(st.week)), hv = E.hours(t.value).replace(' ore', ' h'), goOre = `<button type="button" class="linklike" data-gohours="${E.monthOfWeek(st.week)}">Cambia nella scheda Ore</button>`;
    const hrsLine = exc ? `Eccezione per questa settimana: <b>${E.hours(exc.targetMinutes).replace(' ore', ' h')}</b> (si revoca da Storico).`
      : t.source === 'settimana' ? `Questa settimana: <b>${hv}</b>, modificata a mano. ${adm ? `<button type="button" class="linklike" data-wkreset="${esc(e.id)}">Ripristina</button>` : ''}`
      : t.source === 'proroga' ? `Ore a settimana di ${mname}: <b>${hv}</b> (proroga). ${goOre}`
      : `Ore a settimana: <b>${hv}</b> (contratto base). ${goOre}`;
    const tplIds = (e.profile.templateIds) || null;
    const days = [0, 1, 2, 3, 4, 5, 6];
    const wk = (e.weeks[st.week] || {}).avail || {};
    if (e.active === false) return `<div class="panel inactive"><div class="phead"><h2>${avatar(e.id, e.firstName + ' ' + e.lastName)}${esc(e.firstName + ' ' + e.lastName)}</h2><span class="note">Non attiva</span>${adm ? `<button data-pact="${esc(e.id)}">Riattiva</button>` : ''}</div></div>`;
    return `<div class="panel"><div class="phead"><h2>${avatar(e.id, e.firstName + ' ' + e.lastName)}${esc(e.firstName + ' ' + e.lastName)}</h2><span class="note">${E.hours(s.assigned)} / ${E.hours(t.value)}</span><span class="row"><button data-preview="${esc(e.id)}" title="Anteprima dell'app vista da questa persona">Vedi come ${esc(e.firstName)}</button>${adm ? `<button data-pact="${esc(e.id)}">Disattiva</button>` : ''}</span></div>
      <div class="row" style="margin-top:10px">
        ${adm ? `<label>Nome <input type="text" data-pnm="${esc(e.id)}|f" value="${esc(e.firstName)}" maxlength="40" autocomplete="off" style="width:9em"></label>
        <label>Cognome <input type="text" data-pnm="${esc(e.id)}|l" value="${esc(e.lastName || '')}" maxlength="40" autocomplete="off" style="width:9em"></label>` : ''}
        <label>Negozio abituale <select data-pbase="${esc(e.id)}"${adm ? '' : ' disabled'}><option value="">Nessuno (jolly: ovunque)</option>${c.stores.filter(x => x.active !== false || x.id === e.baseStoreId).map(x => `<option value="${esc(x.id)}"${x.id === e.baseStoreId ? ' selected' : ''}>${esc(x.name)}</option>`).join('')}</select></label>
        <div class="tgt"><span class="hrsline">${hrsLine}</span>
          <label>Ore abituali (contratto base) <input type="number" inputmode="decimal" min="1" max="60" step="0.5" data-tdef="${esc(e.id)}" value="${usual.value / 60}" style="width:6em"${adm ? '' : ' disabled'}></label>${e.profile.defaultTarget == null ? '<span class="note">(quelle dell\'azienda)</span>' : ''}</div>
        <div class="colrow" role="group" aria-label="Colore di ${esc(e.firstName)}"><span class="note">Colore</span>${COLOR_CHOICES.map(([n, h]) => `<button type="button" class="sw${(e.color || '').toLowerCase() === h ? ' on' : ''}" style="--sw:${h}" data-pcol="${esc(e.id)}|${h}" aria-label="${n}" aria-pressed="${(e.color || '').toLowerCase() === h}"${adm ? '' : ' disabled'}></button>`).join('')}
          <button type="button" class="linklike pickmore" data-pcpick="${esc(e.id)}"${adm ? '' : ' disabled'}>Altro colore…</button>
          ${e.color ? `<button type="button" class="linklike" data-pcol="${esc(e.id)}|"${adm ? '' : ' disabled'}>Predefinito</button>` : ''}</div>
      </div>
      <h3 style="margin-top:14px">Assenze (ferie, permessi…)</h3>${absencesHtml(e)}
      <h3 style="margin-top:14px">Preferenze</h3>${prefsHtml(e)}
      <h3 style="margin-top:14px">Disponibilità ricorrente</h3><div class="grid7">${days.map(d => `<label>${E.GIORNI[d].slice(0, 3)}<input type="text" data-avr="${e.id}|${d}" value="${esc(rangesTxt(e.availability[d]))}" placeholder="tutto il giorno"></label>`).join('')}</div>
      <h3 style="margin-top:14px">Questa settimana (sovrascrive)</h3><div class="grid7">${days.map(d => `<label>${E.GIORNI[d].slice(0, 3)}<input type="text" data-avw="${e.id}|${d}" value="${esc(rangesTxt(wk[d]))}" placeholder="eredita"></label>`).join('')}</div>
      <h3 style="margin-top:14px">Fasce utilizzabili ${tplIds ? '<span class="ovr">sovrascritto</span>' : '<span class="inh">ereditato: tutte le fasce non personalizzate</span>'}</h3>
      <div class="row">${c.templates.filter(x => x.enabled).map(x => `<label><input type="checkbox" data-tpl="${e.id}|${x.id}"${(tplIds || c.templates.filter(y => y.type !== 'custom').map(y => y.id)).includes(x.id) ? ' checked' : ''}${adm ? '' : ' disabled'}>${esc(x.name)} ${E.fmtRange(x.start, x.end)}</label>`).join('')}</div>
      ${accessHtml(e, adm)}
      <h3 style="margin-top:14px">Limiti contrattuali facoltativi</h3>
      <div class="limbox">${Object.entries(LIMIT_DEFS).map(([k, [lab, f, def, unit]]) => { const l = e.limits[k] || { enabled: false, value: def };
        return limRow(lab, unit, l.enabled, `data-lim="${e.id}|${k}"`, `data-limv="${e.id}|${k}|${f}"`, l.value / f, l.enabled ? 'attivo, rigido' : (c.settings.limits && c.settings.limits[k] && c.settings.limits[k].enabled ? 'vale quello di tutta l\'azienda' : 'disattivato'), !adm); }).join('')}</div>
      <p class="note">I limiti non sono consulenza legale: verificare con il consulente del lavoro.</p></div>`;
  }).join('') + '</div></section>';
}

function viewStores() {
  const c = co(), adm = isAdmin(), days = [0, 1, 2, 3, 4, 5, 6];
  const add = adm && (st.addStore || !c.stores.length) ? `<div class="panel"><h2>Nuovo negozio</h2><div class="row"><input type="text" id="sn" aria-label="Nome" placeholder="Nome"><input type="text" id="sc" aria-label="Codice" placeholder="Codice (es. CEN)" style="width:10em"><input type="text" id="sa" aria-label="Indirizzo" placeholder="Indirizzo"><button id="sadd" class="pri">Aggiungi</button><button type="button" id="scancel">Annulla</button></div></div>` : '';
  // Un solo negozio alla volta, scelto da un menu; accanto il pulsante per aggiungerne uno.
  if (!c.stores.some(x => x.id === st.storeSel)) st.storeSel = (c.stores.find(x => x.active !== false) || c.stores[0] || {}).id;
  const sopt = x => `<option value="${esc(x.id)}"${x.id === st.storeSel ? ' selected' : ''}>${esc(x.name)}${x.code ? ' · ' + esc(x.code) : ''}</option>`;
  const picker = `<div class="pickbar"><label class="grow">Negozio <select id="ssel" aria-label="Negozio da gestire">${c.stores.filter(x => x.active !== false).map(sopt).join('')}${c.stores.some(x => x.active === false) ? `<optgroup label="Non attivi">${c.stores.filter(x => x.active === false).map(sopt).join('')}</optgroup>` : ''}</select></label>${adm ? `<button type="button" id="snew" class="pri">${st.addStore ? 'Chiudi' : '+ Nuovo negozio'}</button>` : ''}</div>`;
  return `<section class="band"><div class="page"><div class="intro"><h1>Negozi</h1><p class="note">Orari per giorno (es. 09:00–13:00, 15:00–19:00 oppure «chiuso»); vuoto = orario aziendale. La compresenza non è mai automatica.${adm ? '' : ' Solo un amministratore modifica gli orari; la compresenza può essere gestita dal pianificatore.'}</p></div>${picker}${add}` + (c.stores.length ? '' : '<p class="note">Nessun negozio: aggiungine uno con «+ Nuovo negozio».</p>') + c.stores.filter(s => s.id === st.storeSel).map(s => s.active === false ? `<div class="panel inactive"><div class="phead"><h2>${esc(s.name)}</h2><span class="note">Non attivo</span>${adm ? `<button data-sact="${esc(s.id)}">Riattiva</button>` : ''}</div></div>` : `
    <div class="panel"><div class="phead"><h2>${esc(s.name)} <span class="note">${esc(s.code)} · ${esc(s.address)}</span></h2>${adm ? `<button data-sact="${esc(s.id)}">Disattiva</button>` : ''}</div>
    <h3>Orario di apertura settimanale</h3><div class="grid7">${days.map(d => { const own = s.opening[d]; return `<label>${E.GIORNI[d].slice(0, 3)}<input type="text" data-open="${s.id}|${d}" value="${esc(rangesTxt(own))}" placeholder="${esc(rangesTxt(c.settings.opening[d]))}"${adm ? '' : ' disabled'}>${own !== undefined && own !== null ? '<span class="ovr">negozio</span>' : '<span class="inh">azienda</span>'}</label>`; }).join('')}</div>
    <h3 style="margin-top:14px">Compresenza richiesta</h3><p class="note" style="margin:0">Ogni settimana in questi giorni. Per una data sola usa «Serve compresenza» nel calendario di Turni.</p><div class="row">${days.map(d => `<label><input type="checkbox" data-ovl="${s.id}|${d}"${s.overlapDays[d] ? ' checked' : ''}>${E.GIORNI[d]}</label>`).join('')}</div>
    <h3 style="margin-top:14px">Eccezioni per data</h3>
    <ul>${Object.entries(s.exceptions).sort(([a], [b]) => a < b ? -1 : 1).map(([d, x]) => `<li>${d}: ${esc(Array.isArray(x.ranges) ? rangesTxt(x.ranges) : 'orario normale')}${typeof x.overlap === 'boolean' ? (x.overlap ? ' · con compresenza' : ' · senza compresenza') : ''}${x.templateIds && x.templateIds.length ? ' · fasce ' + esc(x.templateIds.map(id => { const t = c.templates.find(y => y.id === id); return t ? E.fmtRange(t.start, t.end) : '?'; }).join(', ')) : ''} — ${esc(x.reason)} <button data-rmex="${s.id}|${d}"${adm ? '' : ' disabled'}>Rimuovi</button></li>`).join('') || '<li class="note">Nessuna eccezione.</li>'}</ul>
    <div class="row"><input type="text" aria-label="Data" placeholder="AAAA-MM-GG" id="exd-${s.id}" ${adm ? '' : 'disabled'}><input type="text" aria-label="Orario" placeholder="chiuso o 09:00–13:00" id="exr-${s.id}" ${adm ? '' : 'disabled'}><input type="text" aria-label="Motivo" placeholder="Motivo" id="exm-${s.id}" ${adm ? '' : 'disabled'}><button data-addex="${s.id}"${adm ? '' : ' disabled'}>Aggiungi eccezione</button></div></div>`).join('') + '</div></section>';
}

