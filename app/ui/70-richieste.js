// ---------- Richieste di ferie e permessi, avvisi ----------
const LEAVE_KINDS = { ferie: 'Ferie', permesso: 'Permesso', recupero: 'Recupero ore', altro: 'Altro' };
const LEAVE_STATUS = { richiesta: ['In attesa', 'warn'], approvata: ['Approvata', 'ok'], rifiutata: ['Non accolta', 'bad'], annullata: ['Annullata', ''] };
st.inbox = st.inbox || { leaves: [], notifs: [], loaded: false };
const leavesAll = () => cloud ? st.inbox.leaves : (co().leaves = co().leaves || []);
/** Avvisi di chi guarda. Nell'app dimostrativa ogni avviso ha un destinatario: «managers» oppure l'id di una persona. */
const viewerKey = () => st.preview ? st.preview.empId : role() === 'dipendente' ? meId() : 'managers';
const myNotifs = () => cloud ? st.inbox.notifs : (co().notifs = co().notifs || []).filter(n => n.to === viewerKey() || (n.to === 'managers' && viewerKey() === 'managers'));
const unreadN = () => myNotifs().filter(n => !n.read).length;
const pendingN = () => !cloud || !staffMode() ? leavesAll().filter(r => r.status === 'richiesta').length : 0;
const rangeTxt = (a, b) => a === b ? longDate(a) : 'dal ' + longDate(a) + ' al ' + longDate(b);
const empName = id => { const e = (co().employees || []).find(x => x.id === id) || (src().employees || []).find(x => x.id === id); return e ? (e.firstName + ' ' + (e.lastName || '')).trim() : '—'; };
function demoNotify(to, kind, title, body, ref) { (co().notifs = co().notifs || []).unshift({ id: newId(), to, kind, title, body, ref: ref || {}, at: now(), ts: new Date().toISOString(), read: false }); }
async function loadInbox() {
  if (!cloud || !st.cid || st.preview) return;
  try {
    const [l, n] = await Promise.all([D.leaves(st.cid), D.notifications(st.cid)]);
    st.inbox = { leaves: l, notifs: n, loaded: true };
    refreshBell(); if (st.view === 'requests' && !st.lvBusy) render();
  } catch (e) { /* server non ancora aggiornato: le richieste e gli avvisi restano vuoti */ }
}
function refreshBell() {
  const b = $('#bell'); if (!b) return;
  const show = !!co() && (cloud || !!co());
  b.hidden = !show; const n = show ? unreadN() : 0, el = $('#bellN');
  el.hidden = !n; el.textContent = n > 99 ? '99+' : String(n); b.setAttribute('aria-label', n ? `Avvisi: ${n} da leggere` : 'Avvisi');
  const nav = document.querySelector('#nav [data-v="requests"]');
  if (nav) { let nb = nav.querySelector('.nb'); const p = pendingN(); if (!nb) { nb = document.createElement('span'); nb.className = 'nb'; nav.appendChild(nb); } nb.hidden = !p; nb.textContent = p; }
}
/** Controlli uguali a quelli del server. */
function checkLeave(o, mine) {
  if (!o.from || !o.to) throw new Error('Scegli le date.');
  if (o.to < o.from) throw new Error('La data di fine è prima di quella di inizio.');
  if ((new Date(o.to) - new Date(o.from)) / 864e5 > 120) throw new Error('Periodo troppo lungo (massimo 120 giorni).');
  if (mine.some(r => (r.status === 'richiesta' || r.status === 'approvata') && r.from <= o.to && o.from <= r.to)) throw new Error('Hai già una richiesta in quei giorni.');
  if (mine.filter(r => r.status === 'richiesta').length >= 10) throw new Error('Hai troppe richieste in attesa: aspetta una risposta.');
}
async function submitLeave(o) {
  const me = meId(); if (!me) throw new Error('Il tuo account non è collegato a una persona.');
  if (cloud) { if (st.preview) throw new Error('In anteprima le richieste non si possono inviare.'); await D.requestLeave(st.cid, o); await loadInbox(); return; }
  const c = co(), mine = leavesAll().filter(r => r.empId === me); checkLeave(o, mine);
  const rid = newId();
  leavesAll().unshift({ id: rid, empId: me, from: o.from, to: o.to, kind: o.kind, note: o.note || '', status: 'richiesta', createdAt: now() });
  demoNotify('managers', 'richiesta-nuova', 'Nuova richiesta', `${empName(me)} chiede ${(LEAVE_KINDS[o.kind] || 'assenza').toLowerCase()} dal ${o.from.slice(8)}/${o.from.slice(5, 7)} al ${o.to.slice(8)}/${o.to.slice(5, 7)}.`, { requestId: rid });
}
async function cancelLeaveReq(id) {
  if (cloud) { await D.cancelLeave(id); return loadInbox(); }
  const r = leavesAll().find(x => x.id === id); if (!r || r.status !== 'richiesta') throw new Error('Si può annullare solo una richiesta in attesa.'); r.status = 'annullata';
}
async function decideLeaveReq(id, approve, note) {
  const r0 = leavesAll().find(x => x.id === id); if (!r0) return { conflicts: 0 };
  if (cloud) {
    const res = await D.decideLeave(id, approve, note);
    if (approve && res && res.absence) { const em = co().employees.find(x => x.id === r0.empId); if (em) (em.absences = em.absences || []).push(res.absence); }
    await loadInbox(); return res || { conflicts: 0 };
  }
  const c = co(), r = r0; if (r.status !== 'richiesta') throw new Error('La richiesta è già stata decisa.');
  r.status = approve ? 'approvata' : 'rifiutata'; r.decidedByName = data.user.name; r.decidedAt = now(); r.decisionNote = note || '';
  let n = 0;
  if (approve) {
    const em = c.employees.find(x => x.id === r.empId); (em.absences = em.absences || []).push({ id: newId(), from: r.from, to: r.to, kind: r.kind, note: r.note || '', requestId: r.id });
    n = Object.values(c.plans).reduce((k, p) => k + p.shifts.filter(x => x.empId === r.empId && x.date >= r.from && x.date <= r.to).length, 0);
  }
  demoNotify(r.empId, 'richiesta-decisa', approve ? 'Richiesta approvata' : 'Richiesta rifiutata', `Dal ${r.from.slice(8)}/${r.from.slice(5, 7)} al ${r.to.slice(8)}/${r.to.slice(5, 7)}: ${approve ? 'approvata' : 'non accolta'}.${note ? ' «' + note + '»' : ''}`, { requestId: r.id });
  audit(`Richiesta di ${empName(r.empId)} (${r.from} – ${r.to}): ${approve ? 'approvata' : 'rifiutata'}`);
  return { conflicts: n };
}
/** Cancella del tutto una richiesta (solo amministratore). Se era approvata, toglie anche l'assenza che aveva creato. */
async function deleteLeaveReq(id) {
  const r = leavesAll().find(x => x.id === id); if (!r) return;
  const em = (co().employees || []).find(x => x.id === r.empId);
  if (cloud) {
    const res = await D.deleteLeave(id), gone = new Set((res && res.removedAbsences) || []);
    if (em && gone.size) em.absences = (em.absences || []).filter(a => !gone.has(a.id));
    await loadInbox(); return;
  }
  const c = co(); c.leaves = leavesAll().filter(x => x.id !== id);
  if (r.status === 'approvata' && em) em.absences = (em.absences || []).filter(a => !(a.requestId === id || (!a.requestId && a.from === r.from && a.to === r.to && a.kind === r.kind)));
  c.notifs = (c.notifs || []).filter(n => !(n.ref && n.ref.requestId === id));
  audit(`Richiesta di ${empName(r.empId)} (${r.from} – ${r.to}) cancellata`);
}
/** Conferma con una finestra (senza il «confirm» del browser, che sul telefono è brutto). Restituisce true se si conferma. */
function askConfirm(title, text, okLabel) {
  return new Promise(res => {
    const f = $('#dlgF'); f.oninput = null; f.onchange = null;
    f.innerHTML = `<h2 id="dlgT">${esc(title)}</h2><p style="margin:0">${esc(text)}</p><div class="row" style="justify-content:flex-end"><button type="button" id="cfNo">Annulla</button><button type="button" id="cfOk" class="pri danger">${esc(okLabel || 'Conferma')}</button></div>`;
    let done = false; const end = v => { if (done) return; done = true; if ($('#dlg').open) $('#dlg').close(); res(v); };
    f.onclick = e => { if (e.target.id === 'cfOk') end(true); else if (e.target.id === 'cfNo') end(false); };
    $('#dlg').addEventListener('close', () => end(false), { once: true });
    $('#dlg').showModal(); $('#cfNo').focus();
  });
}
function leaveCard(r, mode) {
  const [lbl, cls] = LEAVE_STATUS[r.status] || [r.status, ''];
  const who = mode === 'mgr' ? `<b>${esc(empName(r.empId))}</b> · ` : '';
  const decided = r.status === 'approvata' || r.status === 'rifiutata' ? `<span class="note">${esc(r.status === 'approvata' ? 'Approvata' : 'Non accolta')}${r.decidedByName ? ' da ' + esc(r.decidedByName) : ''}${r.decidedAt ? ' · ' + esc(r.decidedAt) : ''}${r.decisionNote ? ' — «' + esc(r.decisionNote) + '»' : ''}</span>` : '';
  const act = mode === 'mgr' && r.status === 'richiesta' ? `<div class="row lvact"><input type="text" data-lvnote="${esc(r.id)}" placeholder="Nota (facoltativa)" aria-label="Nota per ${esc(empName(r.empId))}" maxlength="300"><button class="pri" data-lvok="${esc(r.id)}">Approva</button><button data-lvno="${esc(r.id)}">Rifiuta</button></div>`
    : mode === 'mine' && r.status === 'richiesta' ? `<div class="row"><button data-lvcancel="${esc(r.id)}">Annulla la richiesta</button></div>` : '';
  const del = isAdmin() ? `<div class="row"><button class="linklike" data-lvdel="${esc(r.id)}">Elimina${r.status === 'approvata' ? ' (e toglie l\'assenza)' : ''}</button></div>` : '';
  return `<li class="lvcard"><div class="row" style="justify-content:space-between"><span>${who}<b>${esc(LEAVE_KINDS[r.kind] || r.kind)}</b> · ${esc(rangeTxt(r.from, r.to))}</span><span class="pill ${cls}">${esc(lbl)}</span></div>
    ${r.note ? `<p class="note" style="margin:2px 0">«${esc(r.note)}»</p>` : ''}${decided}${act}${del}</li>`;
}
function viewRequests() {
  const me = meId(), all = leavesAll(), staff = staffMode(), adm = !staff, canAsk = !!me;
  const mine = me ? all.filter(r => r.empId === me) : [];
  const td = today();
  const form = st.lvForm && canAsk ? `<div class="panel lvform"><h2>Nuova richiesta</h2>
    <div class="row"><label>Tipo <select id="lvk">${Object.entries(LEAVE_KINDS).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></label>
      <label>Dal <input type="date" id="lvf" value="${td}" min="${td}"></label><label>Al <input type="date" id="lvt" value="${td}" min="${td}"></label></div>
    <label>Nota (facoltativa)<input type="text" id="lvn" maxlength="300" placeholder="Es. viaggio già prenotato"></label>
    <p class="warn" id="lverr" role="alert"></p>
    <div class="row"><button class="pri" id="lvsend">Invia la richiesta</button><button id="lvcancel">Chiudi</button></div>
    <p class="note" style="margin:0">Le richieste sono per giorni interi. Per un permesso di poche ore scrivi l'orario nella nota.</p></div>` : '';
  const pending = adm ? all.filter(r => r.status === 'richiesta' && r.empId !== me) : [];
  const decided = adm ? all.filter(r => r.status !== 'richiesta' && r.empId !== me).slice(0, 30) : [];
  const note = st.preview && cloud ? '<p class="note">Anteprima: stai vedendo le richieste come le vede la persona. Non si possono inviare da qui.</p>' : '';
  return `<div id="pushbarHost">${pushBar()}</div><section class="band"><div class="page"><div class="intro"><h1>${adm ? 'Richieste di ferie e permessi' : 'Ferie e permessi'}</h1>
    <p class="note">${adm ? 'Le colleghe chiedono qui ferie, permessi e recuperi. Quando approvi, diventano un\'assenza nella loro scheda e il generatore non le mette di turno.' : 'Chiedi ferie, un permesso o un recupero ore: la pianificatrice risponde qui e ti arriva un avviso.'}</p></div>${note}
    ${adm ? `<div class="panel"><h2>Da decidere${pending.length ? ` <span class="pill warn">${pending.length}</span>` : ''}</h2>${pending.length ? `<ul class="lvlist">${pending.map(r => leaveCard(r, 'mgr')).join('')}</ul>` : '<p class="note">Nessuna richiesta in attesa.</p>'}</div>` : ''}
    ${form}
    ${canAsk ? `<div class="panel"><div class="row" style="justify-content:space-between"><h2 style="margin:0">Le mie richieste</h2>${st.lvForm ? '' : '<button class="pri" id="lvnew"' + (st.preview && cloud ? ' disabled' : '') + '>Nuova richiesta</button>'}</div>
      ${mine.length ? `<ul class="lvlist">${mine.map(r => leaveCard(r, 'mine')).join('')}</ul>` : '<p class="note">Non hai ancora fatto richieste.</p>'}</div>` : ''}
    ${adm && decided.length ? `<div class="panel"><h2>Già decise</h2><ul class="lvlist">${decided.map(r => leaveCard(r, 'dec')).join('')}</ul></div>` : ''}
    ${!canAsk && !adm ? '<div class="empty card"><h1>Account non collegato</h1><p>Il tuo account non è collegato a una persona: chiedi all\'amministratore di collegarlo.</p></div>' : ''}
  </div></section>`;
}
/** Elenco degli avvisi, in una finestra. Toccandone uno si va alla pagina giusta. */
function openBell() {
  const f = $('#dlgF'), list = myNotifs().slice(0, 60);
  f.oninput = null; f.onchange = null;
  f.innerHTML = `<h2 id="dlgT">Avvisi</h2>${list.length ? `<ul class="notifs">${list.map(n => `<li class="${n.read ? '' : 'new'}"><button type="button" data-nid="${esc(n.id)}"><b>${esc(n.title)}</b><span>${esc(n.body)}</span><small>${esc(n.at)}</small></button></li>`).join('')}</ul>` : '<p class="note">Nessun avviso, per ora.</p>'}
    ${cloud ? `<div class="pushbox" id="pushbox">${pushBoxInner()}</div>` : ''}
    <div class="row" style="justify-content:flex-end"><button type="button" id="nAll"${list.some(n => !n.read) ? '' : ' disabled'}>Segna tutti come letti</button><button value="cancel" formnovalidate>Chiudi</button></div>`;
  f.onclick = async e => {
    const all = e.target.closest('#nAll'), it = e.target.closest('[data-nid]'), pb = e.target.closest('#pushOn, #pushOff, #pushTest');
    if (pb) {
      pb.disabled = true;
      try {
        if (pb.id === 'pushOn') { await enablePush(); toast('Notifiche attivate su questo dispositivo.'); }
        else if (pb.id === 'pushOff') { await disablePush(); toast('Notifiche disattivate su questo dispositivo.'); }
        else { const r = await D.pushTest(); toast(r.sent ? 'Prova inviata: dovrebbe arrivare tra qualche secondo.' : 'Non è partita: riattiva le notifiche e riprova.', null, !r.sent); }
      } catch (ex) { toast(ex.message, null, true); }
      repaintPush(); return;
    }
    if (all) { await markNotifs(list.filter(n => !n.read).map(n => n.id)); return openBell(); }
    if (!it) return;
    const n = list.find(x => x.id === it.dataset.nid); if (!n) return;
    await markNotifs([n.id]); $('#dlg').close();
    const w = n.ref && n.ref.week;
    if (n.kind === 'richiesta-nuova' || n.kind === 'richiesta-decisa') st.view = 'requests';
    else { st.view = 'month'; const mo = n.ref && n.ref.months && n.ref.months[0]; if (w) st.week = w; st.month = mo || (w ? w.slice(0, 7) : st.month); }
    render();
  };
  $('#dlg').showModal();
}
async function markNotifs(ids) {
  if (!ids.length) return;
  if (cloud) { st.inbox.notifs.forEach(n => { if (ids.includes(n.id)) n.read = true; }); refreshBell(); try { await D.markRead(ids); } catch (e) { /* si riprova al prossimo caricamento */ } }
  else { (co().notifs || []).forEach(n => { if (ids.includes(n.id)) n.read = true; }); refreshBell(); }
}
setInterval(() => { if (cloud && document.visibilityState === 'visible' && co()) loadInbox(); }, 60000);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && cloud && co()) loadInbox(); });

