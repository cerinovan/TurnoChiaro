// ---------- Modale turno ----------
/** Elenco dei turni che contano nelle ore della settimana di una persona, con dove si trovano. */
function openHours(empId) {
  const c = co(), p = plan(), inp = input(), e = c.employees.find(x => x.id === empId); if (!e) return;
  const mine = p.shifts.filter(x => x.empId === empId).sort((a, b) => a.date.localeCompare(b.date) || a.start - b.start);
  const tot = mine.reduce((n, x) => n + x.end - x.start, 0), target = (inp.employees.find(x => x.id === empId) || {}).target || 0;
  const why = x => {
    const s = inp.stores.find(y => y.id === x.storeId);
    if (!s) return 'negozio non attivo: non compare nel tabellone';
    if (!s.days[x.date].ranges.length) return 'negozio chiuso quel giorno';
    if (st.store && st.store !== x.storeId) return 'altro negozio: scegli «Tutti i negozi» per vederlo';
    return '';
  };
  $('#dlgF').innerHTML = `<h2 id="dlgT">Turni di ${esc(e.firstName + ' ' + (e.lastName || ''))}</h2>
    <p class="note" style="margin:0">Settimana ${dlabel(inp.dates[0])} – ${dlabel(inp.dates[6])}: <strong>${E.hours(tot)}</strong> su ${E.hours(target)}.</p>
    <ul class="hourlist">${mine.map(x => { const w = why(x), t = c.templates.find(y => y.id === x.templateId); return `<li${w ? ' class="ko"' : ''}><span>${esc(longDate(x.date))} · ${esc((c.stores.find(y => y.id === x.storeId) || {}).name || '?')} · ${E.fmtRange(x.start, x.end)}${t && t.type === 'custom' ? ' · ' + esc(t.name) : ''}${x.kind === 'extra' ? ' · extra' : ''}${lockedAt(p, x.storeId, x.date) ? ' · pubblicato' : ''}${w ? `<br><small>${w}</small>` : ''}</span><b>${E.hours(x.end - x.start)}</b></li>`; }).join('') || '<li>Nessun turno in questa settimana.</li>'}</ul>
    <div class="row" style="justify-content:flex-end"><button value="cancel" formnovalidate class="pri">Chiudi</button></div>`;
  $('#dlg').showModal();
}
function openShift(sh, isNew) {
  const c = co(), inp = input(), f = $('#dlgF');
  const tplFor = sid => c.templates.filter(t => t.enabled && (!t.storeId || t.storeId === sid));
  const draw = () => {
    const cur = read();
    const trial = plan().shifts.filter(x => x.id !== sh.id).concat([cur]);
    const v = E.validate(inp, trial).filter(i => i.level === 'bloccante' && i.code !== 'doppio-turno' && (i.ref.shiftId === cur.id || (i.ref.empId === cur.empId && /sovrapposizione|limite|target-superato/.test(i.code))));
    const dd = sameDay(cur);
    $('#dlgW').innerHTML = v.map(i => `<li>${esc(i.msg)}</li>`).join('');
    // Doppio turno: avviso grande; il pianificatore non può salvare, l'amministratore deve confermare.
    const box = $('#dlgDbl');
    const ov = dd.filter(o => o.start < cur.end && o.end > cur.start);
    if (ov.length) {
      box.hidden = false;
      box.innerHTML = `<strong>${esc(nmE(cur.empId))} è già in turno a quest'ora</strong>${ov.map(o => `<br>${esc((c.stores.find(z => z.id === o.storeId) || {}).name || '')} ${E.fmtRange(o.start, o.end)}`).join('')}<br>Scegli un'altra persona o un'altra fascia.`;
      $('#fOk').textContent = 'Salva'; $('#fOk').classList.remove('danger'); $('#fOk').disabled = true;
    } else if (dd.length) {
      const tot = dd.reduce((n, o) => n + o.end - o.start, 0) + (cur.end - cur.start || 0);
      // La conferma resta se cambiano solo fascia o tipo; cambiando persona o giorno va ridata.
      const k = cur.empId + '|' + cur.date, was = box.dataset.k === k && $('#fForce') && $('#fForce').checked;
      box.dataset.k = k;
      box.hidden = false;
      box.innerHTML = `<strong>Attenzione: ${esc(nmE(cur.empId))} ha già un turno ${esc(longDate(cur.date))}</strong>${dd.map(o => `<br>${esc((c.stores.find(z => z.id === o.storeId) || {}).name || '')} ${E.fmtRange(o.start, o.end)}`).join('')}<br>Con questo farebbe <b>${E.hours(tot)}</b> in un giorno. Nessuno dovrebbe fare due turni nello stesso giorno.${isAdmin() ? '<br><label class="sure"><input type="checkbox" id="fForce"> Sono un amministratore e voglio assegnarlo comunque</label>' : '<br>Solo un amministratore può forzarlo.'}`;
      $('#fOk').textContent = isAdmin() ? 'Assegna comunque' : 'Salva';
      $('#fOk').classList.toggle('danger', isAdmin());
      if (was && $('#fForce')) $('#fForce').checked = true;
      $('#fOk').disabled = !isAdmin() || !($('#fForce') && $('#fForce').checked);
    } else { box.hidden = true; box.innerHTML = ''; $('#fOk').textContent = 'Salva'; $('#fOk').classList.remove('danger'); $('#fOk').disabled = false; }
    const t = c.templates.find(x => x.id === cur.templateId);
    $('#dlgH').textContent = t ? E.hours(t.end - t.start) : '';
  };
  const read = () => {
    const t = c.templates.find(x => x.id === $('#fT').value) || {};
    return { ...sh, empId: $('#fE').value, storeId: $('#fS').value, date: $('#fD').value, templateId: t.id, start: t.start, end: t.end, kind: $('#fK').value, locked: $('#fL').checked };
  };
  // Altri turni della stessa persona nello stesso giorno (qualsiasi negozio), se vale la regola «un turno al giorno».
  const sameDay = cur => {
    if (!inp.rules || !inp.rules.oneShiftPerDay) return [];
    const man = (inp.employees.find(e => e.id === cur.empId) || {}).manualTemplateIds || new Set();
    if (man.has(cur.templateId)) return [];
    return plan().shifts.filter(o => o.id !== sh.id && o.empId === cur.empId && o.date === cur.date && !man.has(o.templateId));
  };
  const nmE = id => { const e = c.employees.find(x => x.id === id); return e ? (e.firstName + ' ' + (e.lastName || '')).trim() : '—'; };
  const busyDay = (eid, d) => plan().shifts.some(o => o.id !== sh.id && o.empId === eid && o.date === d);
  const tplOpts = sid => tplFor(sid).map(t => `<option value="${t.id}"${t.id === sh.templateId ? ' selected' : ''}>${esc(t.name)} ${E.fmtRange(t.start, t.end)}</option>`).join('');
  f.innerHTML = `<h2 id="dlgT">${isNew ? 'Nuovo turno' : 'Modifica turno'}</h2>
    <label>Persona<select id="fE">${c.employees.filter(e => e.active !== false).map(e => `<option value="${e.id}"${e.id === sh.empId ? ' selected' : ''}>${esc(e.firstName + ' ' + e.lastName)}${busyDay(e.id, sh.date) ? ' · già di turno quel giorno' : ''}</option>`).join('')}</select></label>
    <label>Negozio<select id="fS">${c.stores.filter(s => s.active !== false).map(s => `<option value="${s.id}"${s.id === sh.storeId ? ' selected' : ''}>${esc(s.name)}</option>`).join('')}</select></label>
    <label>Giorno<select id="fD">${inp.dates.map(d => `<option value="${d}"${d === sh.date ? ' selected' : ''}>${E.GIORNI[E.dow(d)]} ${Number(d.slice(8))}</option>`).join('')}</select></label>
    <label>Fascia (solo fasce abilitate da un amministratore)<select id="fT">${tplOpts(sh.storeId)}</select></label>
    <p class="note" style="margin:0">Durata: <strong id="dlgH"></strong></p>
    <label>Tipo<select id="fK"><option value="required"${sh.kind === 'required' ? ' selected' : ''}>Copertura richiesta</option><option value="overlap"${sh.kind === 'overlap' ? ' selected' : ''}>Compresenza</option><option value="extra"${sh.kind === 'extra' ? ' selected' : ''}>Extra oltre copertura</option></select></label>
    <label style="display:flex"><input type="checkbox" id="fL"${sh.locked ? ' checked' : ''}> Blocca (la rigenerazione lo conserva)</label>
    <ul class="warn" id="dlgW" aria-live="polite"></ul>
    <div class="dblbox" id="dlgDbl" role="alert" hidden></div>
    <div class="row" style="justify-content:space-between">${isNew ? '<span></span>' : '<button type="button" id="fR">Rimuovi</button>'}<div class="row"><button value="cancel" formnovalidate>Annulla</button><button type="button" id="fOk" class="pri">Salva</button></div></div>`;
  f.oninput = e => { if (e.target.id === 'fS') $('#fT').innerHTML = tplOpts($('#fS').value); if (e.target.id === 'fForce') { $('#fOk').disabled = !e.target.checked; return; } draw(); };
  $('#fOk').onclick = () => {
    const cur = read();
    if (!cur.templateId) return;
    if (lockedAt(plan(), cur.storeId, cur.date)) return toast(`${longDate(cur.date)} è già pubblicato: scegli un altro giorno${isAdmin() ? ' o sblocca la settimana' : ''}.`, null, true);
    const dd = sameDay(cur);
    if (dd.some(o => o.start < cur.end && o.end > cur.start) || (dd.length && !(isAdmin() && $('#fForce') && $('#fForce').checked))) return draw();
    cur.forced = dd.length > 0; if (cur.forced) cur.locked = true;
    const p = editable();
    // Una persona messa a mano in un negozio diverso dal suo resta lì quando si rigenera.
    const who = c.employees.find(x => x.id === cur.empId);
    if (who && who.baseStoreId && who.baseStoreId !== cur.storeId) cur.locked = true;
    p.shifts = p.shifts.filter(x => x.id !== sh.id).concat([cur]);
    audit(`Settimana ${st.week}: ${isNew ? 'aggiunto' : 'modificato'} turno ${E.fmtRange(cur.start, cur.end)} del ${cur.date}`);
    $('#dlg').close(); render(); say('Turno salvato');
    if (cur.forced) { audit(`Settimana ${st.week}: doppio turno forzato per ${nmE(cur.empId)} il ${cur.date}`); toast(`Doppio turno assegnato a ${nmE(cur.empId)} ${longDate(cur.date)}: resta segnalato nei Controlli.`, null, true); }
  };
  if (!isNew) $('#fR').onclick = ev => {
    if (ev.target.dataset.sure) { const p = editable(); p.shifts = p.shifts.filter(x => x.id !== sh.id); audit(`Settimana ${st.week}: rimosso turno del ${sh.date}`); $('#dlg').close(); render(); say('Turno rimosso'); }
    else { ev.target.dataset.sure = 1; ev.target.textContent = 'Conferma rimozione'; }
  };
  $('#dlg').showModal(); draw(); $('#fE').focus();
}

/** Descrizione breve delle lacune (turni scoperti, ore da completare…) di un controllo del mese. */
const GAP_LBL = { 'copertura-mancante': ['turno scoperto', 'turni scoperti'], 'compresenza-scoperta': ['compresenza scoperta', 'compresenze scoperte'], 'doppia-copertura': ['casella con troppe persone', 'caselle con troppe persone'],
  'target-mancante': ['persona con ore mancanti', 'persone con ore mancanti'], 'target-superato': ['persona con ore in più', 'persone con ore in più'], 'alternanza': ['persona senza alternanza mattina/pomeriggio', 'persone senza alternanza mattina/pomeriggio'] };
/** «Pubblica…»: un solo riepilogo per negozio e mese. Completo se non ci sono problemi, «da completare» se restano lacune,
 *  forzato (solo amministratore, con motivazione) se ci sono errori veri. */
function openPublish(m, scope0) {
  const c = co(), f = $('#dlgF'), actives = c.stores.filter(s => s.active !== false), adm = isAdmin();
  let scope = scope0 || '', mode = '', reason = '', sure = false, notify = true;
  const stateOf = sid => { const k = monthCheck(m, sid); return { k, st: pubState(k) }; };
  const draw = () => {
    const { k: chk, st: [sk, sl] } = stateOf(scope), ne = chk.errs.length, ng = chk.gaps.length, nb = chk.block.length;
    const was = chk.weeks.some(x => x.p && (x.p.versions || []).some(v => v.state === 'pubblicato'));
    const avail = { full: nb === 0, prov: ne === 0 && ng > 0, force: adm && ne > 0 };
    if (!avail[mode]) mode = avail.full ? 'full' : avail.prov ? 'prov' : avail.force ? 'force' : '';
    const kinds = {}; chk.gaps.forEach(i => { kinds[i.code] = (kinds[i.code] || 0) + 1; });
    const gapList = Object.entries(kinds).map(([k, n]) => `${n} ${(GAP_LBL[k] || ['lacuna', 'lacune'])[n === 1 ? 0 : 1]}`).join(', ');
    const opts = `<option value="">Tutti i negozi · ${esc(stateOf('').st[1])}</option>` + actives.map(x => `<option value="${esc(x.id)}"${x.id === scope ? ' selected' : ''}>${esc(x.name)} · ${esc(stateOf(x.id).st[1])}</option>`).join('');
    const radio = (v, title, hint) => `<label class="opt${avail[v] ? '' : ' off'}"><input type="radio" name="pbm" value="${v}"${mode === v ? ' checked' : ''}${avail[v] ? '' : ' disabled'}><span><b>${title}</b><span class="note">${hint}</span></span></label>`;
    f.innerHTML = `<h2 id="dlgT">Pubblica ${esc(monthName(m))}</h2>
      ${actives.length > 1 ? `<label>Cosa pubblicare <select id="pbS">${opts.replace(`<option value="">Tutti`, `<option value=""${scope ? '' : ' selected'}>Tutti`)}</select></label>` : ''}
      <p class="note" style="margin:6px 0 0">Ora: <b>${esc(sl)}</b></p>
      <ul class="pubchk">
        <li class="${ne ? 'bad' : 'ok'}"><span aria-hidden="true">${ne ? '✕' : '✓'}</span>${ne ? `${ne} ${ne === 1 ? 'errore vero' : 'errori veri'} (per esempio una persona in due posti insieme)` : 'Nessun errore'}</li>
        <li class="${ng ? 'warn' : 'ok'}"><span aria-hidden="true">${ng ? '!' : '✓'}</span>${ng ? `Da completare: ${esc(gapList)}` : 'Nessun turno scoperto né ore da sistemare'}</li>
        ${chk.warn.length ? `<li><span aria-hidden="true">i</span>${chk.warn.length} ${chk.warn.length === 1 ? 'avviso' : 'avvisi'}, non bloccanti</li>` : ''}
      </ul>
      ${nb ? `<p class="row" style="margin:0"><button type="button" class="linklike" data-probs="${m}|${esc(scope)}">Vedi l'elenco dei problemi</button></p>` : ''}
      <fieldset class="optset" style="margin-top:10px"><legend>Come pubblicare</legend>
        ${radio('full', 'Pubblica', 'Le colleghe vedono gli orari così come sono.')}
        ${radio('prov', 'Pubblica come da completare', 'Le colleghe vedono l\'avviso «Orari provvisori» e i turni scoperti come «da assegnare». Potrai ripubblicare quando li completi.')}
        ${adm ? radio('force', 'Pubblica comunque, anche con errori', 'Solo amministratore. Resta nello Storico, con la motivazione.') : ''}
      </fieldset>
      <label class="inl" style="margin:6px 0 0"><input type="checkbox" id="pbN"${notify ? ' checked' : ''}> Avvisa le colleghe che hanno un account</label>
      ${ne && !adm ? '<p class="note" style="margin:0">Gli errori veri vanno sistemati, oppure li forza un amministratore.</p>' : ''}
      ${mode === 'force' ? `<div class="dblbox"><strong>Attenzione: stai pubblicando con ${ne} ${ne === 1 ? 'errore vero' : 'errori veri'}</strong>
        <ul style="margin:6px 0 0;padding-left:18px">${chk.errs.slice(0, 5).map(i => `<li>${esc(i.msg)}</li>`).join('')}${ne > 5 ? `<li>… e altri ${ne - 5}</li>` : ''}</ul>
        <label>Motivazione (obbligatoria)<input type="text" id="pbR" value="${esc(reason)}" placeholder="Es. la collega ha cambiato turno, sistemo lunedì"></label>
        <label class="sure"><input type="checkbox" id="pbC"${sure ? ' checked' : ''}> Sono un amministratore e voglio pubblicare comunque</label></div>` : ''}
      ${was && mode ? '<p class="note" style="margin:6px 0 0">Il mese era già stato pubblicato: le colleghe vedranno gli orari aggiornati.</p>' : ''}
      <div class="row" style="justify-content:flex-end"><button value="cancel" formnovalidate>Annulla</button><button type="button" id="pbOk" class="pri${mode === 'force' ? ' danger' : ''}"${ready() ? '' : ' disabled'}>${mode === 'prov' ? 'Pubblica da completare' : mode === 'force' ? 'Pubblica comunque' : 'Pubblica'}</button></div>`;
  };
  const ready = () => { const chk = monthCheck(m, scope); if (!chk.todo.length || !mode) return false; return mode !== 'force' || !!(reason.trim() && sure); };
  f.onchange = e => {
    const t = e.target;
    if (t.id === 'pbS') { scope = t.value; mode = ''; reason = ''; sure = false; return draw(); }
    if (t.name === 'pbm') { mode = t.value; return draw(); }
    if (t.id === 'pbC') { sure = t.checked; $('#pbOk').disabled = !ready(); }
    if (t.id === 'pbN') notify = t.checked;
  };
  f.oninput = e => { if (e.target.id === 'pbR') { reason = e.target.value; $('#pbOk').disabled = !ready(); } };
  f.onclick = e => {
    if (e.target.closest('[data-probs]')) { const k = e.target.closest('[data-probs]').dataset.probs; $('#dlg').close(); return openProblems(k); }
    if (e.target.id !== 'pbOk' || !ready()) return;
    const o = { provisional: mode !== 'full', force: mode === 'force', reason: mode === 'force' ? reason.trim() : '', notify };
    $('#dlg').close(); publishMonth(m, scope, o);
  };
  draw();
  $('#dlg').showModal();
}
/** Finestra con i problemi della settimana («week») o del mese («aaaa-mm|negozio»): il calendario resta in primo piano. */
$('#dlg').addEventListener('close', () => { $('#dlgF').onclick = null; $('#dlgF').onchange = null; });
function openProblems(key) {
  const c = co(), f = $('#dlgF');
  const actives = c.stores.filter(s => s.active !== false);
  const [m0, sc0] = key === 'week' ? [monthOf(st.week), actives.some(s => s.id === st.store) ? st.store : ''] : key.split('|');
  const hasWeek = st.view === 'plan';
  let tab = key === 'week' && hasWeek ? 'week' : 'month';
  const wkItems = () => { const p = plan(); return E.validate(input(), p.shifts, { storeIds: sc0 ? [sc0] : null }).filter(i => i.level !== 'info').map(i => issueItem(i, st.week, p.shifts)); };
  const mo = () => { const chk = monthCheck(m0, sc0 || ''), n = i => i.level === 'bloccante' ? 0 : 1;
    return chk.weeks.map(x => { const is = x.issues.filter(i => i.level !== 'info').sort((a, b) => n(a) - n(b));
      const d = E.weekDates(x.w); return { w: x.w, label: `${Number(d[0].slice(8))}/${Number(d[0].slice(5, 7))} – ${Number(d[6].slice(8))}/${Number(d[6].slice(5, 7))}`, items: is.map(i => issueItem(i, x.w, (x.p || { shifts: [] }).shifts)) }; }); };
  const draw = () => {
    const wi = hasWeek ? wkItems() : [], mw = mo(), mn = mw.reduce((k, x) => k + x.items.length, 0);
    const body = tab === 'week' ? `<ul class="issues probs">${wi.join('') || '<li>Nessuna segnalazione in questa settimana.</li>'}</ul>`
      : mw.some(x => x.items.length) ? mw.map(x => x.items.length ? `<h3 class="wkh">${x.label}</h3><ul class="issues probs">${x.items.join('')}</ul>` : '').join('') : '<ul class="issues probs"><li>Nessuna segnalazione nel mese.</li></ul>';
    f.innerHTML = `<h2 id="dlgT">Controlli${sc0 ? ' · ' + esc((c.stores.find(s => s.id === sc0) || {}).name || '') : ''}</h2>
      ${hasWeek ? `<div class="ptabs" role="tablist"><button type="button" role="tab" data-ptab="week" aria-selected="${tab === 'week'}">Questa settimana (${wi.length})</button><button type="button" role="tab" data-ptab="month" aria-selected="${tab === 'month'}">${esc(monthName(m0))} (${mn})</button></div>` : `<p class="note" style="margin:0">${esc(monthName(m0))}</p>`}
      <p class="note" style="margin:0">Tocca una voce per andare al giorno e al turno da sistemare. <b>Errore</b>: blocca la pubblicazione. <b>Da sistemare</b>: turno scoperto o ore da completare. <b>Avviso</b>: non blocca.</p>
      ${body}
      <div class="row" style="justify-content:flex-end"><button value="cancel" formnovalidate class="pri">Chiudi</button></div>`;
  };
  f.oninput = null; f.onchange = null;
  f.onclick = ev => {
    const b = ev.target.closest('button'); if (!b) return;
    if (b.dataset.ptab) { ev.preventDefault(); tab = b.dataset.ptab; return draw(); }
    if (b.dataset.go) { ev.preventDefault(); $('#dlg').close(); return goToIssue(b.dataset.go); }
    if (b.dataset.accept) { ev.preventDefault(); const [w, eid, mins] = b.dataset.accept.split('|'); return openException(eid, w, Number(mins)); }
  };
  draw();
  if (!$('#dlg').open) $('#dlg').showModal();
}
/** L'amministratore accetta per una sola settimana un monte ore diverso dal target (in più o in meno). */
/** Eccezione della settimana (solo amministratore): ore a piacere per una persona in una settimana, con in più, se serve,
 *  un turno di durata diversa (messo a mano). Unisce le vecchie «39 ore» e «monte ore una tantum». Si può revocare. */
function revokeException(id) {
  const c = co(), a = c.authorizations.find(x => x.id === id); if (!a || a.status !== 'approvata' || !isAdmin()) return;
  a.status = 'revocata';
  audit(`Eccezione revocata: ${a.empName}, settimana ${a.weekKey} (${E.hours(a.targetMinutes)})`);
}
function openException(empId, week, minutes) {
  if (!isAdmin()) return;
  const c = co(), e = c.employees.find(x => x.id === empId), f = $('#dlgF'); if (!e) return;
  const base = E.employeeTarget(c, { profile: e.profile, weeks: {} }, week).value, nm = (e.firstName + ' ' + (e.lastName || '')).trim();
  const cur = E.exceptionFor(c, empId, week), hrs = minutes != null ? minutes : cur ? cur.targetMinutes : base;
  const custom = c.templates.filter(t => t.enabled && t.type === 'custom');
  const curTpl = cur ? cur.templateIds : [];
  f.oninput = null;
  f.innerHTML = `<h2 id="dlgT">Eccezione della settimana — ${esc(nm)}</h2>
    <p style="margin:0">Settimana ${dlabel(week)} – ${dlabel(E.addDays(week, 6))}. Ore abituali: <strong>${E.hours(base)}</strong>.</p>
    ${cur ? `<div class="provbar"><b>Eccezione attiva: ${E.hours(cur.targetMinutes)}${curTpl.length ? ' con turno di durata diversa' : ''}</b>«${esc(cur.reason)}» — ${esc(cur.by || '')} ${esc(cur.at || '')}<br><button type="button" id="xRev" class="danger">Revoca l'eccezione</button></div>` : ''}
    <label>Ore in questa settimana <input type="number" inputmode="decimal" id="xH" min="1" max="60" step="0.5" value="${hrs / 60}" style="width:7em"></label>
    ${custom.length ? `<label style="display:flex;gap:8px;align-items:center"><input type="checkbox" id="xT"${curTpl.length ? ' checked' : ''}> Serve un turno di durata diversa (lo aggiungi tu a mano)</label>
      <label id="xSw"${curTpl.length ? '' : ' hidden'}>Fascia <select id="xS">${custom.map(t => `<option value="${t.id}"${curTpl.includes(t.id) ? ' selected' : ''}>${esc(t.name)} ${E.fmtRange(t.start, t.end)}</option>`).join('')}</select></label>` : '<p class="note" style="margin:0">Per un turno di durata diversa serve prima una fascia personalizzata in Impostazioni.</p>'}
    <p class="note" style="margin:0">Vale solo per questa settimana e solo con queste ore: se poi i turni cambiano, i controlli tornano a segnalarlo. Resta evidenziata nelle ore della settimana, nei controlli, nello Storico e nel calendario stampato.</p>
    <label>Motivazione (obbligatoria)<input type="text" id="xR" required placeholder="Es. inventario, sostituzione di una collega, ferie"></label>
    <ul class="warn" id="xW"></ul>
    <div class="row" style="justify-content:flex-end"><button value="cancel" formnovalidate>Annulla</button><button type="button" id="xOk" class="pri">${cur ? 'Sostituisci con queste ore' : 'Accetta queste ore'}</button></div>`;
  f.onchange = ev => { if (ev.target.id === 'xT') $('#xSw').hidden = !ev.target.checked; };
  if ($('#xRev')) $('#xRev').onclick = () => { revokeException(cur.id); $('#dlg').close(); render(); toast(`Eccezione revocata: ${nm} torna a ${E.hours(base)}.`); };
  $('#xOk').onclick = () => {
    let mins; try { mins = hoursToMin($('#xH').value); } catch (err) { $('#xW').innerHTML = `<li>${esc(err.message)}</li>`; return; }
    const reason = $('#xR').value.trim();
    if (!reason) { $('#xW').innerHTML = '<li>Inserisci una motivazione.</li>'; return; }
    const tpl = custom.length && $('#xT').checked ? [$('#xS').value] : [];
    // L'eccezione nuova sostituisce quella attiva: così ne vale una sola.
    c.authorizations.filter(a => a.empId === empId && a.weekKey === week && a.status === 'approvata').forEach(a => { a.status = 'revocata'; });
    c.authorizations.push({ id: newId(), empId, empName: nm, weekKey: week, status: 'approvata', exceptionType: 'eccezione', targetMinutes: mins, templateIds: tpl, reason, by: data.user.name, at: now() });
    audit(`Eccezione della settimana per ${nm}, ${week}: ${E.hours(mins)} invece di ${E.hours(base)}${tpl.length ? ' con turno di durata diversa' : ''} — ${reason}`);
    $('#dlg').close(); render(); say('Eccezione registrata');
    toast(`${nm}: ${E.hours(mins)} per la settimana del ${dlabel(week)}.${tpl.length ? ' Aggiungi a mano il turno di durata diversa.' : ''}`);
  };
  if (!$('#dlg').open) $('#dlg').showModal(); $('#xH').focus();
}

