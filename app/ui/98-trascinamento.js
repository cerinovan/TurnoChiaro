// ---------- Trascinamento dei turni (mouse e dita) ----------
// Su iPhone: tieni premuto un nome per mezzo secondo, poi trascinalo. Si spegne con l'interruttore sopra il tabellone;
// la scelta resta su questo dispositivo. Senza trascinamento resta sempre la modifica con il tocco (e da tastiera).
const DND_KEY = 'turnochiaro.trascina';
const dndOn = () => { try { return localStorage.getItem(DND_KEY) !== 'no'; } catch { return true; } };
const drag = { active: false, pending: null, timer: null, suppress: false, raf: 0 };
const dragReady = chip => !!(chip && (chip.dataset.edit || chip.dataset.pal) && chip.classList.contains('dnd') && dndOn() && st.view === 'plan' && co() && co().status === 'attiva');
function toast(msg, undo, bad) {
  const el = $('#toast'); clearTimeout(toast.t);
  el.className = 'toast' + (bad ? ' bad' : '');
  el.innerHTML = `<span>${esc(msg)}</span>${undo ? '<button type="button" id="undo">Annulla</button>' : ''}`;
  el.hidden = false; say(msg);
  if (undo) $('#undo').onclick = () => { el.hidden = true; undo(); };
  toast.t = setTimeout(() => { el.hidden = true; }, bad ? 9000 : 6000);
}
function dragStart(chip, x, y) {
  const r = chip.getBoundingClientRect(), g = chip.cloneNode(true);
  g.classList.add('dragghost'); g.removeAttribute('data-edit'); g.removeAttribute('data-pal'); g.setAttribute('aria-hidden', 'true'); g.tabIndex = -1;
  g.style.width = r.width + 'px';
  Object.assign(drag, { active: true, id: chip.dataset.edit, pal: chip.dataset.pal || null, src: chip, ghost: g, dx: x - r.left, dy: y - r.top, target: null });
  document.body.appendChild(g); chip.classList.add('dragging'); document.body.classList.add('dragmode');
  try { navigator.vibrate && navigator.vibrate(12); } catch { /* non supportato */ }
  dragMove(x, y);
}
function dropAt(x, y) {
  const el = document.elementFromPoint(x, y);
  return el ? el.closest('[data-drop]') || el.closest('.days [data-day]') : null;
}
function outsideCal(x, y) {
  const el = document.elementFromPoint(x, y);
  return !el || !el.closest('.boardwrap .board, .agenda .card, .agenda .days, #toast');
}
function dragMove(x, y) {
  drag.x = x; drag.y = y;
  drag.ghost.style.transform = `translate(${x - drag.dx}px,${y - drag.dy}px) rotate(-2deg)`;
  const t = dropAt(x, y);
  if (t !== drag.target) { if (drag.target) drag.target.classList.remove('over'); drag.target = t; if (t) t.classList.add('over'); }
  // Un turno portato fuori dal calendario si rimuove: il fantasma diventa rosso con «Rimuovi».
  drag.trash = !drag.pal && !t && outsideCal(x, y);
  drag.ghost.classList.toggle('trash', drag.trash);
  if (!drag.raf) drag.raf = requestAnimationFrame(autoScroll);
}
function autoScroll() {
  drag.raf = 0; if (!drag.active) return;
  const edge = 64, bottom = innerHeight - (innerWidth <= 700 ? 84 : 0);
  let dy = drag.y < edge + 60 ? -14 : drag.y > bottom - edge ? 14 : 0, moved = false;
  if (dy) { const y0 = scrollY; scrollBy(0, dy); moved = scrollY !== y0; }
  const sc = $('.boardwrap .scroll');
  if (sc && sc.offsetParent) {
    const r = sc.getBoundingClientRect(), l0 = sc.scrollLeft;
    if (drag.y > r.top && drag.y < r.bottom) { if (drag.x < r.left + edge) sc.scrollLeft -= 14; else if (drag.x > r.right - edge) sc.scrollLeft += 14; }
    moved = moved || sc.scrollLeft !== l0;
  }
  if (moved) dragMove(drag.x, drag.y);
}
function dragEnd(cancel) {
  clearTimeout(drag.timer); drag.timer = null; drag.pending = null;
  if (!drag.active) return;
  drag.active = false; drag.suppress = true; setTimeout(() => { drag.suppress = false; }, 400);
  drag.ghost.remove(); drag.src.classList.remove('dragging'); document.body.classList.remove('dragmode');
  const t = drag.target; if (t) t.classList.remove('over');
  if (!cancel && t && drag.pal) {
    if (t.dataset.drop) { const [sid, d, tid] = t.dataset.drop.split('|'); addFromPalette(drag.pal, sid, d, tid); }
    else { st.day = Number(t.dataset.day); render(); toast('Lascia il nome su una casella del giorno per assegnarlo.'); }
  } else if (!cancel && t) moveShift(drag.id, t);
  else if (!cancel && drag.trash && !drag.pal) removeShifts([drag.id], 'trascinato fuori dal calendario');
  else if (cancel) say('Spostamento annullato');
  drag.trash = false;
}
/** Toglie dei turni dalla bozza (mai quelli dei giorni pubblicati), con «Annulla» nel messaggio. */
function removeShifts(ids, why) {
  const p0 = plan(), set = new Set(ids.filter(id => { const x = p0.shifts.find(y => y.id === id); return x && !lockedAt(p0, x.storeId, x.date); }));
  if (!set.size) return toast('Nessun turno da togliere.');
  const oldIds = p0.shifts.map(x => x.id); // editable() può dare id nuovi (stesso ordine) se apre una nuova bozza
  const p = editable(), before = p.shifts.map(x => ({ ...x }));
  const gone = before.filter((x, i) => set.has(oldIds[i]));
  p.shifts = p.shifts.filter((x, i) => !set.has(oldIds[i]));
  const nm = id => (input().employees.find(e => e.id === id) || {}).name || 'Turno';
  const one = gone.length === 1 ? gone[0] : null;
  audit(`Settimana ${st.week}: ${one ? `rimosso il turno di ${nm(one.empId)} del ${one.date} ${E.fmtRange(one.start, one.end)}` : `rimossi ${gone.length} turni`} (${why})`);
  render();
  toast(one ? `Turno di ${nm(one.empId)} rimosso (${longDate(one.date)}, ${E.fmtRange(one.start, one.end)}).` : `${gone.length} turni rimossi.`,
    () => { p.shifts = before; audit(`Settimana ${st.week}: annullata la rimozione`); render(); say('Rimozione annullata'); });
}
/** «Scarta tutte le bozze»: in ogni settimana si torna all'ultima versione pubblicata (o a nessun turno). */
function openDiscard() {
  const c = co(), f = $('#dlgF'), from = E.weekStartOf(today(), 0);
  const hasPub = p => (p.versions || []).some(v => v.state === 'pubblicato');
  const all = Object.entries(c.plans).filter(([, p]) => p.status === 'bozza' && (p.shifts.length || p.scheduleId || hasPub(p))).sort(([a], [b]) => a.localeCompare(b));
  const pick = () => (f.querySelector('input[name=ddw]:checked') || {}).value === 'all' ? all : all.filter(([w]) => w >= from);
  const draw = () => {
    const drafts = pick();
    $('#ddN').innerHTML = `Tolgo le bozze di <b>${drafts.length}</b> ${drafts.length === 1 ? 'settimana' : 'settimane'}, in tutti i negozi. Le versioni pubblicate restano: dove c'erano, la settimana torna a quella; altrove resta vuota.`;
    $('#ddL').innerHTML = drafts.map(([w, p]) => `<li><span>${dlabel(w)} – ${dlabel(E.addDays(w, 6))}</span><b>${p.shifts.length} turni · ${hasPub(p) ? 'torna alla pubblicata' : 'resta vuota'}</b></li>`).join('') || '<li>Nessuna bozza.</li>';
    $('#ddOk').disabled = !drafts.length;
  };
  const past = all.filter(([w]) => w < from).length;
  f.oninput = draw;
  f.innerHTML = `<h2 id="dlgT">Scarta le bozze</h2>
    <fieldset class="clr"><legend class="note">Quali settimane</legend>
      <label><input type="radio" name="ddw" value="next" checked> Da questa settimana in poi (dal ${dlabel(from)})</label>
      <label><input type="radio" name="ddw" value="all"> Tutte, anche quelle passate${past ? ` (${past} in più)` : ''}</label>
    </fieldset>
    <p style="margin:0" id="ddN"></p>
    <ul class="hourlist" id="ddL"></ul>
    <p class="note" style="margin:0">Non si può annullare.</p>
    <div class="row" style="justify-content:flex-end"><button value="cancel" formnovalidate>Annulla</button><button type="button" id="ddOk" class="pri danger">Scarta bozze</button></div>`;
  draw();
  $('#ddOk').onclick = async () => {
    const drafts = pick(), allWeeks = (f.querySelector('input[name=ddw]:checked') || {}).value === 'all';
    $('#ddOk').disabled = true;
    try {
      if (cloud) { await D.save(c); await D.discardDrafts(c.id, allWeeks ? null : from); $('#dlg').close(); await openCompany(c.id); }
      else {
        drafts.forEach(([w, p]) => {
          if (!hasPub(p)) { delete c.plans[w]; return; }
          // si torna ai turni pubblicati (per negozio e giorno, come li vedono i dipendenti)
          p.shifts = Object.values(p.pubShiftsByKey || {}).flat().map(x => ({ ...x, id: newId() }));
          p.status = 'pubblicato'; p.version = p.pubVersion || p.version; p.unlocked = false;
        });
        audit(`Scartate le bozze${allWeeks ? '' : ' dalla settimana del ' + dlabel(from)} (${drafts.length})`); $('#dlg').close(); render();
      }
      toast(`Bozze scartate: ${drafts.length} ${drafts.length === 1 ? 'settimana' : 'settimane'}.`);
    } catch (err) { $('#ddOk').disabled = false; toast('Non riuscito: ' + err.message, null, true); }
  };
  $('#dlg').showModal();
}
/** «Svuota settimana»: toglie i turni della settimana (del negozio scelto, se c'è), tranne i giorni pubblicati. */
function openClear() {
  const c = co(), p = plan(), f = $('#dlgF');
  const only = c.stores.find(s => s.id === st.store && s.active !== false);
  const mine = p.shifts.filter(x => (!only || x.storeId === only.id) && !lockedAt(p, x.storeId, x.date));
  const kept = mine.filter(x => x.locked).length;
  const pub = p.shifts.filter(x => (!only || x.storeId === only.id) && lockedAt(p, x.storeId, x.date)).length;
  f.oninput = null;
  f.innerHTML = `<h2 id="dlgT">Svuota la settimana${only ? ' · ' + esc(only.name) : ''}</h2>
    <p style="margin:0">${dlabel(st.week)} – ${dlabel(E.addDays(st.week, 6))}: <strong>${mine.length}</strong> ${mine.length === 1 ? 'turno' : 'turni'} in bozza${only ? ' in ' + esc(only.name) : ' in tutti i negozi'}.${pub ? ` I ${pub} turni dei giorni già pubblicati restano.` : ''}</p>
    ${kept ? `<fieldset class="clr"><legend class="note">Cosa togliere</legend>
      <label><input type="radio" name="clr" value="free" checked> Solo i turni non bloccati: ${kept === 1 ? 'resta 1 turno bloccato' : `restano i ${kept} turni bloccati`} (messi a mano, coperture da altri negozi)</label>
      <label><input type="radio" name="clr" value="all"> Tutti i turni</label>
    </fieldset>` : ''}
    <p class="note" style="margin:0">Dopo puoi premere «Genera proposta» per ripartire, o annullare dal messaggio in basso.</p>
    <div class="row" style="justify-content:flex-end"><button value="cancel" formnovalidate>Annulla</button><button type="button" id="clrOk" class="pri danger"${mine.length ? '' : ' disabled'}>Svuota</button></div>`;
  $('#clrOk').onclick = () => {
    const r = f.querySelector('input[name=clr]:checked'), all = !r || r.value === 'all';
    const ids = mine.filter(x => all || !x.locked).map(x => x.id);
    $('#dlg').close();
    removeShifts(ids, `settimana svuotata${only ? ' — ' + only.name : ''}${all ? '' : ', tenuti i bloccati'}`);
  };
  $('#dlg').showModal();
}
/** Aggiunge un turno per una persona presa dalla legenda (trascinata o «a ripetizione»), con gli stessi controlli della scheda. */
function addFromPalette(empId, storeId, date, templateId) {
  const c = co(), inp = input(), s = inp.stores.find(x => x.id === storeId), day = s && s.days[date], tp = c.templates.find(x => x.id === templateId);
  const e = inp.employees.find(x => x.id === empId);
  if (!s || !day || !tp || !e) return;
  if (lockedAt(plan(), storeId, date)) return toast(`${longDate(date)} è già pubblicato: turno non aggiunto.`, null, true);
  if (!day.ranges.length) return toast(`${s.name} è chiuso ${longDate(date)}.`, null, true);
  if (!day.slots.includes(templateId)) return toast(`La fascia ${E.fmtRange(tp.start, tp.end)} è fuori dall'orario di ${s.name} ${longDate(date)}.`, null, true);
  const mine = plan().shifts.filter(o => o.empId === empId && o.date === date);
  const ov = mine.find(o => o.start < tp.end && o.end > tp.start);
  if (ov) return toast(`${e.name} è già in turno ${longDate(date)} ${E.fmtRange(ov.start, ov.end)}: turno non aggiunto.`, null, true);
  const man = e.manualTemplateIds || new Set();
  if (inp.rules.oneShiftPerDay && !man.has(templateId) && mine.some(o => !man.has(o.templateId)))
    return toast(`${e.name} ha già un turno ${longDate(date)}: nessuno fa due turni nello stesso giorno.${isAdmin() ? ' Per forzarlo usa + e la scheda del turno.' : ''}`, null, true);
  const p = editable(), before = p.shifts.map(x => ({ ...x }));
  const req = day.reqs.find(r => r.templateId === templateId);
  const cov = p.shifts.filter(o => o.storeId === storeId && o.date === date && o.templateId === templateId && o.kind !== 'extra').length;
  const kind = req && cov < req.staff ? (tp.type === 'overlap' ? 'overlap' : 'required') : 'extra';
  const x = { id: newId(), empId, storeId, date, templateId, start: tp.start, end: tp.end, kind, locked: !!(e.baseStoreId && e.baseStoreId !== storeId) };
  p.shifts.push(x);
  audit(`Settimana ${st.week}: assegnato ${e.name} a ${s.name}, ${date} ${E.fmtRange(tp.start, tp.end)}${kind === 'extra' ? ' (extra)' : ''}`);
  const bad = E.validate(input(), p.shifts).filter(i => i.level === 'bloccante' && (i.ref.shiftId === x.id || (i.ref.empId === empId && /limite|target-superato|indisponibile|assenza/.test(i.code))));
  render();
  toast(`${e.name} → ${s.name}, ${longDate(date)}, ${E.fmtRange(tp.start, tp.end)}${kind === 'extra' ? ' (extra)' : ''}` + (bad.length ? '. Attenzione: ' + bad[0].msg : ''),
    () => { p.shifts = before; audit(`Settimana ${st.week}: annullata l'assegnazione di ${e.name}`); render(); say('Assegnazione annullata'); }, bad.length > 0);
}
function moveShift(id, t) {
  const c = co(), inp = input(), idx = plan().shifts.findIndex(s => s.id === id);
  if (idx < 0) return;
  const x0 = plan().shifts[idx];
  let storeId = x0.storeId, date = x0.date, templateId = x0.templateId;
  if (t.dataset.drop) [storeId, date, templateId] = t.dataset.drop.split('|');
  else date = inp.dates[Number(t.dataset.day)];
  if (storeId === x0.storeId && date === x0.date && templateId === x0.templateId) return;
  const tp = c.templates.find(x => x.id === templateId), s = inp.stores.find(x => x.id === storeId), day = s && s.days[date];
  if (!tp || !day) return;
  if (lockedAt(plan(), storeId, date) || lockedAt(plan(), x0.storeId, x0.date)) return toast(`${longDate(date)} è già pubblicato: turno non spostato.`, null, true);
  if (!day.ranges.length) return toast(`${s.name} è chiuso ${longDate(date)}: turno non spostato.`, null, true);
  if (!day.slots.includes(templateId)) return toast(`La fascia ${E.fmtRange(tp.start, tp.end)} è fuori dall'orario di ${s.name} ${longDate(date)}: turno non spostato.`, null, true);
  const p = editable(), before = p.shifts.map(x => ({ ...x })), x = p.shifts[idx];
  const req = day.reqs.find(r => r.templateId === templateId);
  const occ = p.shifts.filter(o => o !== x && o.storeId === storeId && o.date === date && o.templateId === templateId && o.kind !== 'extra');
  const nm = id => (inp.employees.find(e => e.id === id) || {}).name || 'Turno';
  const where = o => `${(inp.stores.find(z => z.id === o.storeId) || {}).name || ''}, ${longDate(o.date)}, ${E.fmtRange(o.start, o.end)}`;
  // Regola: ogni copertura richiesta ha esattamente le persone previste. Se la casella di arrivo è già coperta e chi si
  // sposta lascia scoperta la sua, le due persone si scambiano; altrimenti chi arriva su una casella piena diventa extra.
  // tra chi occupa la casella, si preferisce chi è libero nell'orario che si libera
  const busy = o => p.shifts.some(z => z !== o && z !== x && z.empId === o.empId && z.date === x.date && z.start < x.end && z.end > x.start);
  const y = req && occ.length >= req.staff && x.kind !== 'extra' ? occ.filter(o => o.empId !== x.empId).sort((a, b) => busy(a) - busy(b))[0] : null;
  let kind;
  if (y) {
    const from = { storeId: x.storeId, date: x.date, templateId: x.templateId, start: x.start, end: x.end, kind: x.kind };
    kind = y.kind;
    Object.assign(y, from, { locked: true, forced: false });
  } else kind = req && occ.length < req.staff ? (tp.type === 'overlap' ? 'overlap' : 'required') : 'extra';
  Object.assign(x, { storeId, date, templateId, start: tp.start, end: tp.end, kind, locked: true, forced: false });
  const name = nm(x.empId), who = new Set([x.empId, y && y.empId]), moved = new Set([x.id, y && y.id]);
  const bad = E.validate(input(), p.shifts).filter(i => i.level === 'bloccante' && (moved.has(i.ref.shiftId) || (who.has(i.ref.empId) && /sovrapposizione|limite|target-superato|indisponibile|assenza|doppio-turno/.test(i.code))));
  // Due turni nello stesso giorno non si creano trascinando: si annulla subito (l'amministratore può forzarlo dalla scheda del turno).
  const dbl = bad.find(i => i.code === 'doppio-turno');
  if (dbl) { p.shifts = before; render(); return toast(`Spostamento annullato: ${dbl.msg}${isAdmin() ? ' Per forzarlo apri la scheda del turno.' : ''}`, null, true); }
  audit(y ? `Settimana ${st.week}: scambio con trascinamento — ${name} a ${where(x)}, ${nm(y.empId)} a ${where(y)}`
    : `Settimana ${st.week}: spostato con trascinamento il turno di ${name} a ${s.name}, ${date} ${E.fmtRange(tp.start, tp.end)}`);
  if (!t.dataset.drop) st.day = Number(t.dataset.day);
  render();
  toast((y ? `Scambio: ${name} → ${where(x)}; ${nm(y.empId)} → ${where(y)}` : `${name} → ${where(x)}${kind === 'extra' ? ' (extra)' : ''}`) + (bad.length ? '. Attenzione: ' + bad[0].msg : ''),
    () => { p.shifts = before; audit(`Settimana ${st.week}: annullato lo spostamento del turno di ${name}`); render(); say('Spostamento annullato'); }, bad.length > 0);
}
// mouse (e penna): il trascinamento parte dopo qualche pixel di movimento
$('#main').addEventListener('pointerdown', e => {
  if (e.pointerType === 'touch' || e.button !== 0) return;
  const chip = e.target.closest('.chip');
  if (dragReady(chip)) Object.assign(drag, { pending: chip, x0: e.clientX, y0: e.clientY });
});
addEventListener('pointermove', e => {
  if (e.pointerType === 'touch') return;
  if (drag.active) { e.preventDefault(); return dragMove(e.clientX, e.clientY); }
  if (drag.pending && Math.hypot(e.clientX - drag.x0, e.clientY - drag.y0) > 6) { const c = drag.pending; drag.pending = null; dragStart(c, e.clientX, e.clientY); }
});
addEventListener('pointerup', e => { if (e.pointerType !== 'touch') dragEnd(false); });
// dita: pressione lunga (mezzo secondo) senza muoversi, così lo scorrimento della pagina resta normale
$('#main').addEventListener('touchstart', e => {
  const chip = e.target.closest('.chip');
  if (e.touches.length !== 1 || !dragReady(chip)) return;
  const t = e.touches[0];
  Object.assign(drag, { pending: chip, x0: t.clientX, y0: t.clientY, x: t.clientX, y: t.clientY });
  clearTimeout(drag.timer);
  drag.timer = setTimeout(() => { drag.timer = null; const c = drag.pending; drag.pending = null; if (c) dragStart(c, drag.x, drag.y); }, 450);
}, { passive: true });
addEventListener('touchmove', e => {
  const t = e.touches[0];
  if (drag.active) { e.preventDefault(); return dragMove(t.clientX, t.clientY); }
  if (drag.pending) { drag.x = t.clientX; drag.y = t.clientY; if (Math.hypot(t.clientX - drag.x0, t.clientY - drag.y0) > 10) { clearTimeout(drag.timer); drag.timer = null; drag.pending = null; } }
}, { passive: false });
addEventListener('touchend', () => dragEnd(false));
addEventListener('touchcancel', () => dragEnd(true));
addEventListener('keydown', e => { if (e.key === 'Escape' && drag.active) dragEnd(true); else if (e.key === 'Escape' && st.brush && !$('#dlg').open) { st.brush = null; render(); say('Assegnazione a ripetizione terminata'); } });
addEventListener('click', e => { if (drag.suppress && e.target.closest && e.target.closest('#main')) { e.preventDefault(); e.stopPropagation(); } drag.suppress = false; }, true);
$('#main').addEventListener('contextmenu', e => { if (dndOn() && e.target.closest('.chip')) e.preventDefault(); });

$('#main').addEventListener('change', e => {
  const t = e.target, d = t.dataset, c = co();
  if (t.id === 'fstore') { st.store = t.value; return render(); }
  if (t.id === 'psel') { st.person = t.value; return render(); }
  if (t.id === 'ssel') { st.storeSel = t.value; return render(); }
  if (t.id === 'hl') { st.hl = t.value; return render(); }
  if (t.id === 'rest') { st.rest = t.checked; return render(); }
  if (t.id === 'mnotes') { try { localStorage.setItem(NOTES_KEY, t.checked ? 'si' : 'no'); } catch { /* memoria non disponibile */ } return render(); }
  if (staffMode()) return;
  if (t.id === 'dnd') { try { localStorage.setItem(DND_KEY, t.checked ? 'si' : 'no'); } catch { /* memoria non disponibile */ } say(t.checked ? 'Trascinamento attivato' : 'Trascinamento disattivato'); render(); return $('#dnd')?.focus(); }
  const empOf = k => c.employees.find(x => x.id === k.split('|')[0]);
  if (d.avr) return guard(() => { const em = empOf(d.avr), day = d.avr.split('|')[1], r = parseRanges(t.value); if (r === null) delete em.availability[day]; else em.availability[day] = r; });
  if (d.mh !== undefined) return guard(() => {
    const [id, mm] = d.mh.split('|'), em = c.employees.find(x => x.id === id), v = t.value.trim(); if (!em) return;
    const mh = Object.assign({}, em.monthHours); if (!v) delete mh[mm]; else mh[mm] = hoursToMin(v); em.monthHours = mh;
    audit(`${em.firstName} ${em.lastName || ''}: ore a settimana di ${monthName(mm)} ${v ? '= ' + hh(mh[mm]) : '(contratto base)'}`.replace('  ', ' '));
  });
  if (d.mb !== undefined) return guard(() => {
    const [id, mm] = d.mb.split('|'), s = c.stores.find(x => x.id === id), v = t.value.trim(); if (!s) return;
    const mb = Object.assign({}, s.monthBudgets); if (!v) delete mb[mm]; else mb[mm] = monthHoursToMin(v); s.monthBudgets = mb;
    audit(`${s.name}: monte ore di ${monthName(mm)} ${v ? '= ' + hh(mb[mm]) : 'tolto'}`);
  });
  if (d.avw) return guard(() => { const em = empOf(d.avw), day = d.avw.split('|')[1], r = parseRanges(t.value), w = em.weeks[st.week] = em.weeks[st.week] || {}; w.avail = w.avail || {}; if (r === null) delete w.avail[day]; else w.avail[day] = r; });
  if (d.ovl) return guard(() => { const s = c.stores.find(x => x.id === d.ovl.split('|')[0]); s.overlapDays[d.ovl.split('|')[1]] = t.checked; audit(`${s.name}: compresenza ${E.GIORNI[d.ovl.split('|')[1]]} ${t.checked ? 'attivata' : 'tolta'}`); });
  if (!isAdmin()) return;
  if (d.tdef !== undefined) return guardReset(() => {
    const em = c.employees.find(x => x.id === d.tdef), v = hoursToMin(t.value);
    em.profile.defaultTarget = v; audit(`${em.firstName} ${em.lastName}: ore abituali = ${v / 60} ore`);
  });
  if (d.pnm !== undefined) {
    // Il nome si aggiorna sul posto, senza ridisegnare la pagina: così passando da Nome a Cognome non si perde quanto scritto.
    const [id, which] = d.pnm.split('|'), em = c.employees.find(x => x.id === id), v = t.value.trim().replace(/\s+/g, ' ');
    if (!em) return;
    if (which === 'f' && !v) { t.value = em.firstName; say('Il nome non può essere vuoto'); return; }
    const before = (em.firstName + ' ' + (em.lastName || '')).trim();
    if (which === 'f') em.firstName = v; else em.lastName = v;
    t.value = v;
    const after = (em.firstName + ' ' + (em.lastName || '')).trim();
    if (after === before) return;
    audit(`Nome cambiato: «${before}» → «${after}»`);
    const h = t.closest('.panel') && t.closest('.panel').querySelector('.phead h2');
    if (h && h.lastChild && h.lastChild.nodeType === 3) h.lastChild.textContent = after;
    const o = $('#psel') && $('#psel').querySelector(`option[value="${CSS.escape(id)}"]`); if (o) o.textContent = after;
    say('Nome aggiornato');
    return;
  }
  if (d.pbase !== undefined) return guard(() => { const em = c.employees.find(x => x.id === d.pbase); em.baseStoreId = t.value || null; audit(`${em.firstName} ${em.lastName}: negozio abituale ${(c.stores.find(x => x.id === t.value) || {}).name || 'nessuno (jolly)'}`); say('Negozio base aggiornato'); });
  if (d.pmail || d.pacc) return guard(() => {
    const em = c.employees.find(x => x.id === (d.pmail || d.pacc));
    if (d.pmail) {
      const v = t.value.trim().toLowerCase();
      if (v && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v)) throw new Error('Email non valida.');
      if (v && c.employees.some(x => x.id !== em.id && (x.email || '').toLowerCase() === v)) throw new Error('Questa email è già nella scheda di un\'altra persona.');
      if (cloud && em.email && em.email === data.user.name && v !== em.email) throw new Error('Non puoi cambiare l\'email della tua scheda: chiedi a un altro amministratore.');
      em.email = v; audit(`${em.firstName} ${em.lastName}: email di accesso ${v || 'tolta'}`);
    } else {
      if (cloud && em.email && em.email === data.user.name && t.value !== 'amministratore') throw new Error('Non puoi toglierti il ruolo di amministratore: chiedi a un altro amministratore.');
      em.accessRole = t.value; audit(`${em.firstName} ${em.lastName}: accesso ${ACCESS[t.value].toLowerCase()}`);
    }
    st.accessDirty = true;
  });
  if (d.tpl) return guard(() => { const [id, tid] = d.tpl.split('|'), em = c.employees.find(x => x.id === id); const cur = em.profile.templateIds || c.templates.filter(y => y.type !== 'custom').map(y => y.id); em.profile.templateIds = t.checked ? [...new Set(cur.concat(tid))] : cur.filter(x => x !== tid); });
  if (d.lim) return guard(() => { const em = empOf(d.lim); const k = d.lim.split('|')[1]; em.limits[k] = Object.assign({ value: (LIMIT_DEFS[k] || [])[2] || 6 }, em.limits[k], { enabled: t.checked }); audit(`${em.firstName} ${em.lastName}: limite ${d.lim.split('|')[1]} ${t.checked ? 'attivato' : 'disattivato'}`); });
  if (d.limv) return guard(() => { const [, k, f] = d.limv.split('|'), em = empOf(d.limv); em.limits[k] = Object.assign({ enabled: false }, em.limits[k], { value: Math.round(Number(t.value) * Number(f)) }); });
  if (d.open) return guard(() => { const [sid, day] = d.open.split('|'), s = c.stores.find(x => x.id === sid), r = parseRanges(t.value); if (r === null) delete s.opening[day]; else s.opening[day] = r; audit(`${s.name}: orario ${E.GIORNI[day]} ${r === null ? 'ereditato' : rangesTxt(r)}`); });
  if (d.dopen) return guard(() => { const r = parseRanges(t.value); c.settings.opening[d.dopen] = r || []; audit(`Orario aziendale ${E.GIORNI[d.dopen]}: ${rangesTxt(r || [])}`); });
  if (d.clim !== undefined) return guard(() => { const L = c.settings.limits = Object.assign({}, c.settings.limits); L[d.clim] = Object.assign({ value: LIMIT_DEFS[d.clim][2] }, L[d.clim], { enabled: t.checked }); audit(`Limite per tutti: ${LIMIT_DEFS[d.clim][0]} ${t.checked ? 'attivato' : 'disattivato'}`); });
  if (d.climv !== undefined) return guard(() => { const L = c.settings.limits = Object.assign({}, c.settings.limits), v = Number(String(t.value).replace(',', '.')); if (!(v > 0)) throw new Error('Indica un valore maggiore di zero.'); L[d.climv] = Object.assign({ enabled: false }, L[d.climv], { value: Math.round(v * LIMIT_DEFS[d.climv][1]) }); });
  if (t.id === 'gwk') return guard(() => setRules({ generatorWeekendRotation: t.checked }, 'riposi nel weekend alternati ' + (t.checked ? 'attivati' : 'spenti')));
  if (t.id === 'gur') return guard(() => setRules({ generatorUnitedRests: t.checked }, 'riposi di seguito ' + (t.checked ? 'attivati' : 'spenti')));
  if (t.id === 'gext') return guard(() => setRules({ generatorExtras: t.checked }, 'turni extra automatici ' + (t.checked ? 'attivati' : 'spenti')));
  if (t.name === 'gbase') return guard(() => setRules({ generatorBaseStoreOnly: t.value === '1' }, t.value === '1' ? 'solo nel negozio abituale' : 'preferisce il negozio abituale, ma può coprire anche altri'));
  if (t.id === 'ospd') return guard(() => setRules({ oneShiftPerDay: t.checked }, 'doppi turni nello stesso giorno ' + (t.checked ? 'vietati' : 'ammessi')));
  if (t.id === 'hchk') return guard(() => setRules({ hoursCheck: t.value }, 'controllo delle ore ' + (t.value === 'mese' ? 'sul mese' : 'sulla settimana')));
  if (t.id === 'rprof') return guard(() => { const p = RULE_PRESETS[t.value]; if (p) setRules(p.v, 'profilo «' + p.label + '»'); });
  if (t.id === 'altl') return guard(() => setRules({ alternation: t.value }, 'alternanza mattina/pomeriggio ' + { bloccante: 'obbligatoria', avviso: 'solo avviso', off: 'disattivata' }[t.value]));
  if (t.id === 'alts') return guard(() => { const a = c.settings.alternation = Object.assign({}, c.settings.alternation); a.split = E.toMin(t.value); audit('Il pomeriggio inizia dalle ' + t.value); });
  if (t.id === 'spp') return guard(() => { c.settings.staffPerSlot = Math.max(1, Number(t.value) || 1); });
});

// Salva subito quando l'app va in secondo piano o viene chiusa (su iPhone succede spesso).
addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden' && cloud && co() && !co().readOnly) { clearTimeout(saveTimer); D.save(co()).catch(() => {}); } });
if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
  navigator.serviceWorker.register('sw.js').catch(() => { /* non disponibile in questo contesto */ });
}
if (cloud) {
  D.init(cfg);
  D.onAuth(ev => { if (ev === 'PASSWORD_RECOVERY') showAuth('newpass'); });
  if (!/type=recovery/.test(location.hash)) boot();
} else if (wantsCloud) {
  showApp(false);
  $('#main').innerHTML = `<section class="band"><div class="empty"><h1>Sei offline</h1><p>Turnochiaro ha bisogno della connessione per leggere e salvare i turni.</p><button class="pri" onclick="location.reload()">Riprova</button></div></section>`;
} else {
  // Modalità dimostrativa: apre a metà lavoro, con proposta già generata per entrambe le aziende demo.
  $('#mode').textContent = 'Modalità dimostrativa: dati di esempio, nessun salvataggio né accesso reale.';
  // Le tre settimane prima di quella demo sono già pubblicate, così calendario del mese e vista dipendente hanno dati.
  const demoWeek = st.week;
  data.companies.forEach(c => {
    st.cid = c.id;
    [-14, -7].forEach(k => { st.week = E.addDays(demoWeek, k); doGenerate(); publishPlans([{ w: st.week, p: plan() }], {}, 'settimana', { notify: false }); });
    st.week = demoWeek; doGenerate(); c.audit = c.audit.slice(0, 1);
  });
  st.cid = 'az-a'; st.week = demoWeek;
  render();
}
