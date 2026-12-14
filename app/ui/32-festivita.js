// ---------- Festività: per ogni giorno si sceglie aperto, chiuso oppure orario ridotto (per negozio o per tutti) ----------
st.fest = st.fest || null;
const festState = (s, date) => {   // com'è oggi quel giorno per il negozio
  const x = s.exceptions && s.exceptions[date];
  if (x && Array.isArray(x.ranges)) return x.ranges.length ? { mode: 'ridotto', from: Math.min(...x.ranges.map(r => r[0])), to: Math.max(...x.ranges.map(r => r[1])) } : { mode: 'chiuso' };
  return { mode: 'aperto' };
};
function festRows(year, c) {
  const extra = ((c.settings || {}).holidayExtras || []).map(e => ({ date: year + '-' + e.md, name: e.name, kind: 'extra', md: e.md }));
  return E.holidays(year).concat(extra).sort((a, b) => a.date < b.date ? -1 : 1);
}
function openHolidays(storeId) {
  const c = co(), s0 = c.stores.find(x => x.id === storeId); if (!s0 || !isAdmin()) return;
  const year = Number((st.month || today()).slice(0, 4));
  st.fest = { storeId, year, all: false, rows: {}, kind: 'tutti' };
  drawHolidays(); $('#dlg').showModal();
}
const festNormal = (s, date) => E.resolveOpening(co(), Object.assign({}, s, { exceptions: {} }), date).ranges || [];   // orario normale del giorno (del negozio o dell'azienda)
function festDefaults(s, date) {   // orario ridotto proposto: quello normale del giorno, se c'è, altrimenti 10–18
  const o = festNormal(s, date), r = Array.isArray(o) && o.length ? [Math.min(...o.map(x => x[0])), Math.max(...o.map(x => x[1]))] : [600, 1080];
  return { from: r[0], to: r[1] };
}
function drawHolidays() {
  const c = co(), F = st.fest, s0 = c.stores.find(x => x.id === F.storeId), actives = c.stores.filter(x => x.active !== false), f = $('#dlgF');
  const rows = festRows(F.year, c).filter(r => F.kind === 'tutti' || r.kind !== 'particolare');
  const normalClosed = d => !festNormal(s0, d).length;
  const rowHtml = r => {
    const cur = festState(s0, r.date), ch = F.rows[r.date], mode = ch ? ch.mode : cur.mode, def = festDefaults(s0, r.date), from = ch && ch.from != null ? ch.from : cur.from != null ? cur.from : def.from, to = ch && ch.to != null ? ch.to : cur.to != null ? cur.to : def.to;
    const d = new Date(r.date + 'T12:00:00'), lab = `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}`, wd = E.GIORNI[E.dow(r.date)].slice(0, 3);
    return `<div class="frow${ch ? ' chg' : ''}"><span class="fd"><b>${lab}</b> <small class="note">${wd}</small></span><span class="fn">${esc(r.name)}${r.kind === 'particolare' ? ' <small class="note">(non festivo)</small>' : ''}${r.kind === 'extra' ? ` <button type="button" class="linklike" data-fxdel="${esc(r.md)}" aria-label="Togli ${esc(r.name)}">togli</button>` : ''}</span>
      <select data-fm="${r.date}" aria-label="${esc(r.name)}: apertura"><option value="aperto"${mode === 'aperto' ? ' selected' : ''}>${normalClosed(r.date) ? 'Come sempre chiuso' : 'Aperto (orario normale)'}</option><option value="chiuso"${mode === 'chiuso' ? ' selected' : ''}>Chiuso</option><option value="ridotto"${mode === 'ridotto' ? ' selected' : ''}>Orario ridotto</option></select>
      ${mode === 'ridotto' ? `<span class="ft"><input type="time" data-ff="${r.date}" value="${E.fmt(from)}" aria-label="Dalle"> – <input type="time" data-ft="${r.date}" value="${E.fmt(to)}" aria-label="Alle"></span>` : '<span></span>'}</div>`;
  };
  const n = Object.keys(F.rows).length;
  $('#dlgF').innerHTML = `<h2 id="dlgT">Festività · ${esc(s0.name)}</h2>
    <p class="note" style="margin:0">Per ogni giorno scegli se il negozio è <b>aperto</b>, <b>chiuso</b> o ha un <b>orario ridotto</b> (i centri commerciali sono spesso aperti nei festivi). Cambia solo ciò che vuoi: i giorni che non tocchi restano come sono. Con l'orario ridotto la persona richiesta è una, per tutto l'orario.</p>
    <div class="row" style="align-items:center"><button type="button" id="fyp" aria-label="Anno precedente">‹</button><strong class="num">${F.year}</strong><button type="button" id="fyn" aria-label="Anno successivo">›</button>
      <button type="button" id="fall0">Tutte chiuse</button><button type="button" id="fall1">Tutte aperte</button>
      <label class="inl"><input type="checkbox" id="fpart"${F.kind === 'tutti' ? ' checked' : ''}> con Vigilia e San Silvestro</label></div>
    <div class="fgrid" role="group" aria-label="Festività ${F.year}">${rows.map(rowHtml).join('')}</div>
    <div class="row" style="align-items:center"><input type="date" id="fxd" aria-label="Altra data"><input type="text" id="fxn" maxlength="40" placeholder="Nome (es. San Zeno, patrono)" aria-label="Nome"><button type="button" id="fxadd">Aggiungi ogni anno</button></div>
    ${actives.length > 1 ? `<label class="inl"><input type="checkbox" id="fall"${F.all ? ' checked' : ''}> Applica a tutti i negozi attivi (${actives.length}), non solo a ${esc(s0.name)}</label>` : ''}
    <p class="warn" id="fe" role="alert"></p>
    <div class="row" style="justify-content:flex-end"><button type="button" id="fx">Annulla</button><button type="button" class="pri" id="fok"${n ? '' : ' disabled'}>${n ? `Applica (${n} ${n === 1 ? 'giorno' : 'giorni'})` : 'Applica'}</button></div>`;
  const dlg = $('#dlgF');
  dlg.onclick = ev => { const b = ev.target.closest('button'); if (!b) return;
    if (b.id === 'fx') return $('#dlg').close();
    if (b.id === 'fyp' || b.id === 'fyn') { F.year += b.id === 'fyp' ? -1 : 1; F.rows = {}; return drawHolidays(); }
    if (b.id === 'fall0' || b.id === 'fall1') { festRows(F.year, c).filter(r => F.kind === 'tutti' || r.kind !== 'particolare').forEach(r => { const cur = F.rows[r.date] || {}; F.rows[r.date] = Object.assign({}, cur, { mode: b.id === 'fall0' ? 'chiuso' : 'aperto' }); }); return drawHolidays(); }
    if (b.id === 'fxadd') { const d = $('#fxd').value, nm = $('#fxn').value.trim(); if (!d || !nm) { $('#fe').textContent = 'Scrivi la data e il nome.'; return; }
      c.settings.holidayExtras = (c.settings.holidayExtras || []).filter(e => e.md !== d.slice(5)).concat([{ md: d.slice(5), name: nm }]); return drawHolidays(); }
    if (b.dataset.fxdel) { c.settings.holidayExtras = (c.settings.holidayExtras || []).filter(e => e.md !== b.dataset.fxdel); return drawHolidays(); }
    if (b.id === 'fok') return applyHolidays();
  };
  dlg.onchange = ev => { const t = ev.target;
    if (t.id === 'fall') { F.all = t.checked; return; }
    if (t.id === 'fpart') { F.kind = t.checked ? 'tutti' : 'festivi'; return drawHolidays(); }
    const rd = t.dataset;
    if (rd.fm) { const cur = F.rows[rd.fm] || {}, def = festDefaults(s0, rd.fm); F.rows[rd.fm] = Object.assign({ from: def.from, to: def.to }, cur, { mode: t.value }); return drawHolidays(); }
    if (rd.ff || rd.ft) { const date = rd.ff || rd.ft, cur = F.rows[date] || { mode: 'ridotto' }; F.rows[date] = Object.assign({}, cur, rd.ff ? { from: E.toMin(t.value) } : { to: E.toMin(t.value) }); drawHolidays(); }
  };
}
function applyHolidays() {
  const c = co(), F = st.fest, s0 = c.stores.find(x => x.id === F.storeId), targets = F.all ? c.stores.filter(x => x.active !== false) : [s0], err = $('#fe');
  const names = Object.fromEntries(festRows(F.year, c).map(r => [r.date, r.name]));
  const chosen = Object.entries(F.rows);
  for (const [date, r] of chosen) if (r.mode === 'ridotto') {
    const cur = festState(s0, date), def = festDefaults(s0, date), a = r.from != null ? r.from : cur.from != null ? cur.from : def.from, b = r.to != null ? r.to : cur.to != null ? cur.to : def.to;
    if (!(b > a)) { err.textContent = `${names[date]}: l'orario ridotto va da un'ora a una successiva (dalle ${E.fmt(a)} alle ${E.fmt(b)} non va).`; return; }
    r.from = a; r.to = b;
  }
  const tplFor = (a, b) => { let t = c.templates.find(x => x.start === a && x.end === b && x.enabled); if (!t) { t = { id: newId(), name: 'Ridotto ' + E.fmtRange(a, b), start: a, end: b, type: 'custom', enabled: true, enabledBy: data.user.name, enabledAt: now() }; c.templates.push(t); } return t; };
  let n = 0;
  targets.forEach(s => { s.exceptions = Object.assign({}, s.exceptions);
    chosen.forEach(([date, r]) => { const ex = Object.assign({}, s.exceptions[date], { reason: names[date] });
      if (r.mode === 'chiuso') { ex.ranges = []; delete ex.templateIds; }
      else if (r.mode === 'ridotto') { ex.ranges = [[r.from, r.to]]; ex.templateIds = [tplFor(r.from, r.to).id]; ex.overlap = false; }
      else { delete ex.ranges; delete ex.templateIds; }
      s.exceptions[date] = ex; n++; }); });
  const label = { chiuso: 'chiuso', aperto: 'aperto', ridotto: 'orario ridotto' };
  audit(`Festività ${F.year}, ${F.all ? 'tutti i negozi' : s0.name}: ${chosen.map(([d, r]) => `${d.slice(5)} ${label[r.mode]}`).join(', ')}`);
  $('#dlg').close(); st.fest = null; render();
  toast(`Festività ${F.year}: ${chosen.length} ${chosen.length === 1 ? 'giorno impostato' : 'giorni impostati'}${F.all ? ' su tutti i negozi' : ' per ' + s0.name}. Li vedi nel calendario con il nome della festività.`);
}
