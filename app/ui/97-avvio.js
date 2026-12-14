// ---------- Accesso, prima azienda, caricamento ----------
function showAuth(mode, msg) {
  showApp(false);
  const t = { login: 'Accedi', signup: 'Crea il tuo account', reset: 'Recupera la password', newpass: 'Scegli una nuova password' }[mode];
  $('#main').innerHTML = `<section class="authpage"><form class="auth" id="authF" data-mode="${mode}" novalidate>${LOGO.replace('<svg', '<svg class="mark"')}
    <h1>${t}</h1>${msg ? `<p class="note" role="status">${esc(msg)}</p>` : ''}
    ${mode !== 'newpass' ? '<label>Email<input type="email" id="ae" autocomplete="email" required></label>' : ''}
    ${mode !== 'reset' ? `<label>Password<input type="password" id="ap" autocomplete="${mode === 'login' ? 'current-password' : 'new-password'}" minlength="8" required></label>` : ''}
    <p class="warn" id="aerr" role="alert"></p>
    <button class="pri" type="submit">${{ login: 'Accedi', signup: 'Crea account', reset: 'Invia email', newpass: 'Salva password' }[mode]}</button>
    <div class="row">${mode === 'login' ? '<button type="button" data-auth-mode="signup">Non ho un account</button><button type="button" data-auth-mode="reset">Password dimenticata</button>' : mode !== 'newpass' ? '<button type="button" data-auth-mode="login">Ho già un account</button>' : ''}</div>
  </form></section>`;
  $('#ae')?.focus();
}
function showNoAccess(email) {
  showApp(false); $('#who').hidden = false;
  $('#main').innerHTML = `<section class="authpage"><div class="auth">${LOGO.replace('<svg', '<svg class="mark"')}<h1>Accesso non ancora attivo</h1>
    <p>L'indirizzo <b>${esc(email)}</b> non è nella scheda di nessuna persona.</p>
    <p class="note">Chiedi all'amministratore del negozio di scriverlo nella tua scheda, in Persone → «Accesso all'app». Poi tocca «Riprova».</p>
    <button class="pri" id="retry">Riprova</button></div></section>`;
}
function showOnboarding(canCancel) {
  showApp(false); $('#who').hidden = false;
  $('#main').innerHTML = `<section class="authpage"><form class="auth" id="newCo" novalidate>${LOGO.replace('<svg', '<svg class="mark"')}${canCancel ? '' : setupHeader(1)}<h1>Crea la tua azienda</h1>
    <p class="note">Sarai l'amministratore. Partirai con gli orari predefiniti (09:00–21:00, turni 09:00–15:00 e 15:00–21:00, compresenza 13:00–19:00, target 24/30/36 ore), tutti modificabili.</p>
    <label>Nome dell'azienda<input type="text" id="cn" required placeholder="Es. Bottega Aurora"></label>
    <p class="warn" id="aerr" role="alert"></p>
    <button class="pri" type="submit">Crea azienda</button>${canCancel ? '<button type="button" id="cancelNew">Annulla</button>' : '<button type="button" id="mkexample">Guarda prima un esempio</button><p class="note" style="margin:0">L\'esempio è un\'azienda già riempita (negozi, persone, turni): serve a provare l\'app. Poi la elimini e crei la tua.</p>'}</form></section>`;
  $('#cn').focus();
}
async function openCompany(id) {
  setSync('Caricamento…');
  const dip = data.user.memberships[id] === 'dipendente', fresh = st.cid !== id;   // ricaricare la stessa azienda non cambia schermata
  const c = dip ? await D.loadRoster(id) : await D.loadCompany(id);
  if (dip) st.view = 'mine'; else if (fresh && st.view !== 'setup') { st.view = 'month'; st.mtab = 'passi'; }   // chi gestisce i turni parte dal mese
  if (D.actAs) D.actAs(null);
  data.companies = [c]; st.cid = id; st.preview = null; st.members = null; st.pubError = null; st.self = null;
  if (cloud) try { localStorage.setItem('tc-company', id); } catch (e) { /* non disponibile */ }
  st.inbox = { leaves: [], notifs: [], loaded: false }; st.lvForm = false;
  // Chi gestisce i turni ed è anche una persona di un negozio parte con il filtro già sul suo negozio (cambiabile in ogni momento)
  if (fresh) { const me = dip ? null : c.employees.find(e => e.id === myEmp()), mine = me && c.stores.find(s => s.id === me.baseStoreId && s.active !== false); st.store = mine ? mine.id : ''; }
  applyGo(location.search);
  render(); setSync('Aggiornato'); loadInbox(); refreshPush();
}
async function boot(prefer) {
  try {
    const u = await D.user();
    if (!u) return showAuth('login');
    data.user.name = u.email; $('#email').textContent = u.email;
    try { await D.claimAccess(); } catch (e) { /* server non ancora aggiornato: si prosegue */ }
    data.list = await D.memberships();
    data.user.memberships = Object.fromEntries(data.list.map(m => [m.companyId, m.role]));
    if (!data.list.length) return (await D.canCreateCompany().catch(() => true)) ? showOnboarding(false) : showNoAccess(u.email);
    let id = prefer;
    if (!id && cloud) try { id = localStorage.getItem('tc-company'); } catch (e) { /* non disponibile */ }
    if (!data.list.some(m => m.companyId === id)) id = data.list[0].companyId;
    await openCompany(id);
  } catch (err) {
    showApp(false);
    $('#main').innerHTML = `<section class="band"><div class="empty"><h1>Connessione non riuscita</h1><p>${esc(err.message)}</p><button class="pri" id="retry">Riprova</button></div></section>`;
  }
}

/** Come guard, ma con valore non valido avvisa e ripristina il campo com'era (per le ore). */
function guardReset(fn) { try { fn(); } catch (err) { toast(err.message, null, true); } render(); }
function guard(fn) { try { fn(); render(); } catch (err) { say(err.message); const el = document.activeElement; if (el && el.setCustomValidity) { el.setCustomValidity(err.message); el.reportValidity(); setTimeout(() => el.setCustomValidity(''), 2500); } } }

$('#company').onchange = e => {
  const v = e.target.value; st.store = ''; st.preview = null;
  if (v === '__new') return showOnboarding(true);
  return D.save(co()).catch(() => {}).then(() => openCompany(v)).then(() => say('Azienda attiva: ' + co().name));
};
$('#pv').onclick = e => { if (e.target.closest('#pvExit')) stopPreview(); };
$('#logout').onclick = () => D.signOut().then(() => { try { localStorage.removeItem('tc-company'); } catch (e) { /* */ } location.reload(); });
$('#main').addEventListener('submit', async e => {
  e.preventDefault();
  const f = e.target, err = $('#aerr'), btn = f.querySelector('button[type=submit]');
  btn.disabled = true; err.textContent = '';
  try {
    if (f.id === 'newCo') {
      const name = $('#cn').value.trim(); if (!name) throw new Error('Inserisci il nome dell\'azienda.');
      const tpls = window.TurnoDemo.defaultTemplates('n').map(({ name, start, end, type }) => ({ name, start, end, type }));
      const id = await D.createCompany(name, window.TurnoDemo.defaultSettings(), tpls);
      st.view = 'setup'; st.setup = { step: 2 }; return boot(id);
    }
    const mode = f.dataset.mode, email = $('#ae')?.value.trim(), pw = $('#ap')?.value;
    if (mode !== 'newpass' && !/^\S+@\S+\.\S+$/.test(email || '')) throw new Error('Inserisci un\'email valida.');
    if (mode !== 'reset' && (pw || '').length < 8) throw new Error('La password deve avere almeno 8 caratteri.');
    if (mode === 'login') { await D.signIn(email, pw); return boot(); }
    if (mode === 'signup') { const r = await D.signUp(email, pw); return r.session ? boot() : showAuth('login', 'Ti abbiamo inviato un\'email di conferma. Aprila, poi torna qui e accedi.'); }
    if (mode === 'reset') { await D.resetPassword(email); return showAuth('login', 'Se l\'email è registrata, riceverai un link per scegliere una nuova password.'); }
    if (mode === 'newpass') { await D.updatePassword(pw); history.replaceState(null, '', location.pathname); return boot(); }
  } catch (ex) {
    err.textContent = /Invalid login/i.test(ex.message) ? 'Email o password non corrette.' : /not confirmed/i.test(ex.message) ? 'Conferma prima l\'email: apri il link che ti abbiamo inviato.' : ex.message;
    btn.disabled = false;
  }
});
$('#nav').onclick = e => { const v = e.target.closest('button')?.dataset.v; if (v) { st.menuOpen = false; st.addPerson = false; st.addStore = false; st.rulePv = null; if (v === 'mine') st.self = null; st.view = v; render(); $('#main h1')?.setAttribute('tabindex', '-1'); $('#main h1')?.focus(); } };
$('#bell').onclick = () => openBell();
$('#main').addEventListener('toggle', e => { const el = e.target; if (el && el.matches && el.matches('details.pcard')) { st.hopen = st.hopen || new Set(); if (el.open) st.hopen.add(el.dataset.pid); else st.hopen.delete(el.dataset.pid); } }, true);
// Ogni finestra si chiude con la × in alto; le finestre senza campi da compilare anche toccando fuori.
$('#dlgX').onclick = () => $('#dlg').close();
$('#dlg').addEventListener('click', e => { if (e.target === e.currentTarget && !$('#dlgF').querySelector('input:not([type=checkbox]):not([type=radio]), textarea, select')) e.currentTarget.close(); });
$('#main').addEventListener('input', e => { if (st.view === 'setup') setupInput(e); });
$('#main').addEventListener('click', e => {
  if (st.view === 'setup') return setupClick(e);
  if (st.menuOpen && !e.target.closest('.moremenu')) { st.menuOpen = false; document.querySelector('.morepop')?.remove(); document.getElementById('moreBtn')?.setAttribute('aria-expanded', 'false'); }
  if (e.target.closest('.morepop') && e.target.closest('button')) { st.menuOpen = false; setTimeout(() => { document.querySelector('.morepop')?.remove(); document.getElementById('moreBtn')?.setAttribute('aria-expanded', 'false'); }); }
  const md = e.target.closest('[data-mday]');
  if (md && !e.target.closest('button')) { st.mday = md.dataset.mday; render(); return $('#mdet')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); }
  const b = e.target.closest('button'); if (!b) return;
  const c = co(), d = b.dataset;
  if (d.mwk) st.week = d.mwk;   // un turno del mese: la modifica lavora sulla sua settimana
  if (d.authMode) return showAuth(d.authMode);
  if (b.id === 'retry') return boot();
  if (b.id === 'cancelNew') return boot(st.cid);
  if (d.mhstep || d.mhset) return guard(() => {
    if (staffMode()) return;
    const [id, mm, x] = (d.mhstep || d.mhset).split('|'), em = c.employees.find(y => y.id === id); if (!em) return;
    const cur = em.monthHours && em.monthHours[mm] > 0 ? em.monthHours[mm] : E.baseHours(c, em);
    setMonthHours(id, mm, d.mhstep ? cur + Number(x) : Number(x));
  });
  if (d.mtab) { st.mtab = d.mtab; return render(); }
  if (d.impopen) return openImport(d.impopen);
  if (d.impagain) return impAgain(d.impagain);
  if (b.id === 'moreBtn') { st.menuOpen = !st.menuOpen; return render(); }
  if (d.pmode) return setPlanMode(d.pmode);
  if ((d.tday || d.madd) && st.brush && st.view === 'plan' && planMode() === 'month') return assignInMonth(st.brush, d.tday || d.madd);
  if (d.tday) { st.tday = st.tday === d.tday ? null : d.tday; render(); return $('#pmday')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); }
  if (b.id === 'tdclose') { st.tday = null; return render(); }
  if (d.madd) return addInMonth(d.madd);
  if (d.fest) return openHolidays(d.fest);
  if (d.ptoggle) { st.hopen = st.hopen || new Set(); if (st.hopen.has(d.ptoggle)) st.hopen.delete(d.ptoggle); else st.hopen.add(d.ptoggle); render(); return document.querySelector(`[data-ptoggle="${CSS.escape(d.ptoggle)}"]`)?.focus(); }
  if (d.ledg) return openLedger(d.ledg);
  if (d.adj) return openAdjust(d.adj);
  if (d.closem) return closeMonthDlg(d.closem);
  if (d.reopenm) return reopenMonthDlg(d.reopenm);
  if (d.mprop) { const [sid, mm] = d.mprop.split('|'); return proposeHours(sid, mm); }
  if (d.gohours) { st.view = 'month'; st.month = d.gohours; st.mtab = 'ore'; return render(); }
  if (d.wkgo) { st.view = 'plan'; st.week = d.wkgo; st.preview = null; st.mday = null; render(); return window.scrollTo({ top: 0, behavior: 'smooth' }); }
  if (b.id === 'mkexample') return createExample().catch(ex => { setSync(ex.message, true); });
  if (!c) return;
  if (b.id === 'pushOn') return enablePush().then(() => { toast('Notifiche attivate su questo dispositivo.'); render(); }).catch(ex => { toast(ex.message, null, true); render(); });
  if (b.id === 'pushLater') { try { localStorage.setItem('tc-push-no', '1'); } catch (e) { /* non disponibile */ } return render(); }
  if (b.id === 'lvnew') { st.lvForm = true; return render(); }
  if (b.id === 'lvcancel') { st.lvForm = false; return render(); }
  if (b.id === 'lvsend') return (async () => {
    const err = $('#lverr');
    try { st.lvBusy = true; const lh = Number(String(($('#lvh') || {}).value || '').replace(',', '.')); await submitLeave({ kind: $('#lvk').value, from: $('#lvf').value, to: $('#lvt').value, note: $('#lvn').value.trim(), minutes: Number.isFinite(lh) && lh > 0 ? Math.round(lh * 60) : 0 }); st.lvForm = false; st.lvBusy = false; render(); toast('Richiesta inviata: ti avviso appena risponde la pianificatrice.'); }
    catch (ex) { st.lvBusy = false; if (err) err.textContent = ex.message; }
  })();
  if (d.lvcancel) return (async () => { try { await cancelLeaveReq(d.lvcancel); render(); toast('Richiesta annullata'); } catch (ex) { toast(ex.message, null, true); } })();
  if (d.lvdel) return (async () => {
    const r = leavesAll().find(x => x.id === d.lvdel); if (!r || !isAdmin()) return;
    const ok = await askConfirm('Eliminare la richiesta?', `${empName(r.empId)}: ${LEAVE_KINDS[r.kind] || r.kind.toLowerCase()} ${rangeTxt(r.from, r.to)}. Sparisce del tutto${r.status === 'approvata' ? ', insieme all\'assenza che aveva creato nella scheda' : ''}. Non si può annullare.`, 'Elimina');
    if (!ok) return;
    try { await deleteLeaveReq(d.lvdel); render(); toast('Richiesta eliminata'); } catch (ex) { toast(ex.message, null, true); }
  })();
  if (d.lvok || d.lvno) return (async () => {
    const id = d.lvok || d.lvno, note = ((document.querySelector(`[data-lvnote="${CSS.escape(id)}"]`) || {}).value || '').trim();
    try {
      const res = await decideLeaveReq(id, !!d.lvok, note); render();
      toast(d.lvok ? (res.conflicts ? `Approvata. Attenzione: ha già ${res.conflicts} ${res.conflicts === 1 ? 'turno' : 'turni'} in quei giorni: sistemali in Turni.` : 'Approvata: ora è un\'assenza nella sua scheda.') : 'Richiesta non accolta', null, !!(d.lvok && res.conflicts));
    } catch (ex) { toast(ex.message, null, true); }
  })();
  if (b.id === 'startSetup') { st.setup = { step: 2 }; st.view = 'setup'; return render(); }
  if (b.id === 'startX') return guard(() => { c.settings.onboardingDismissed = true; audit('Scheda «Per iniziare» nascosta'); });
  if (d.goto) { st.view = d.goto; return render(); }
  if (b.id === 'mprev' || b.id === 'mnext') { const [y, m] = st.month.split('-').map(Number), n = new Date(Date.UTC(y, m - 1 + (b.id === 'mprev' ? -1 : 1), 1)); st.month = n.toISOString().slice(0, 7); return render(); }
  if (b.id === 'print') return printMonth(false);
  if (b.id === 'pdfm') return printMonth(true);
  if (d.preview) return startPreview(d.preview).catch(err => setSync(err.message, true));
  if (b.id === 'unlock') { if (!isAdmin()) return; editable().unlocked = true; render(); say('Turni sbloccati: nuova bozza aperta'); return toast('Turni sbloccati: puoi modificarli. Ripubblica il mese quando hai finito.'); }
  if (d.wkreset) return guard(() => { const em = c.employees.find(x => x.id === d.wkreset); if (em && em.weeks[st.week]) { delete em.weeks[st.week].target; audit(`${em.firstName} ${em.lastName || ''}: ore della settimana ${st.week} ripristinate`.replace('  ', ' ')); } });
  if (d.pref) return guard(() => {
    const [eid, dd, part] = d.pref.split('|'), em = c.employees.find(x => x.id === eid), cur = ((em.preferences || {})[dd] || {})[part] || null;
    const next = cur === null ? 'si' : cur === 'si' ? 'no' : null;
    const P = em.preferences = Object.assign({}, em.preferences), day = P[dd] = Object.assign({}, P[dd]);
    if (next) day[part] = next; else delete day[part];
    if (!day.M && !day.P) delete P[dd];
    audit(`${(em.firstName + ' ' + (em.lastName || '')).trim()}: preferenza ${E.GIORNI[dd]} ${part === 'M' ? 'mattina' : 'pomeriggio'} = ${next === 'si' ? 'volentieri' : next === 'no' ? 'meglio di no' : 'neutro'}`);
  });
  if (d.absadd) return guard(() => {
    const box = b.closest('[data-abs]'), em = c.employees.find(x => x.id === d.absadd), from = box.querySelector('[data-af]').value, to = box.querySelector('[data-at]').value || from;
    if (!from) throw new Error('Indica il primo giorno di assenza.');
    if (to < from) throw new Error('L\'ultimo giorno non può essere prima del primo.');
    if (E.addDays(from, 366) < to) throw new Error('Un\'assenza può durare al massimo un anno.');
    const kind = box.querySelector('[data-ak]').value, note = box.querySelector('[data-an]').value.trim();
    const ah = box.querySelector('[data-ah]') ? Number(String(box.querySelector('[data-ah]').value).replace(',', '.')) : 0, mins = Number.isFinite(ah) && ah > 0 ? Math.round(ah * 60) : 0;
    if (mins && (to !== from || mins < 15 || mins > 1440)) throw new Error('Le ore valgono per un solo giorno (Dal e Al uguali), da 15 minuti a 24 ore.');
    em.absences = (em.absences || []).concat([Object.assign({ id: newId(), from, to, kind, note }, mins ? { minutes: mins } : {})]);
    audit(`${(em.firstName + ' ' + (em.lastName || '')).trim()}: ${E.ABSENCE_KINDS[kind][0].toLowerCase()} dal ${from} al ${to}${note ? ' (' + note + ')' : ''}`);
    toast(`${E.ABSENCE_KINDS[kind][0]} registrata: ${(em.firstName + ' ' + (em.lastName || '')).trim()}.`);
  });
  if (d.absdel) return guard(() => {
    const [eid, aid] = d.absdel.split('|'), em = c.employees.find(x => x.id === eid), a = (em.absences || []).find(x => x.id === aid); if (!a) return;
    em.absences = em.absences.filter(x => x.id !== aid);
    audit(`${(em.firstName + ' ' + (em.lastName || '')).trim()}: tolta l'assenza dal ${a.from} al ${a.to || a.from}`);
  });
  if (d.pcpick !== undefined) { if (isAdmin()) openColorPicker(d.pcpick); return; }
  if (d.pcol !== undefined) { if (!isAdmin()) return; const [eid, hex] = d.pcol.split('|'); return setColor(eid, hex); }
  if (b.id === 'clearwk') return openClear();
  if (b.id === 'dropdrafts') { if (role() === 'amministratore' || role() === 'pianificatore') openDiscard(); return; }
  if (b.id === 'wipecal') { if (isAdmin()) openWipe(false); return; }
  if (b.id === 'delco') { if (isAdmin() && c.settings.isTest) openWipe(true); return; }
  if (b.id === 'mkcopy') { if (!isAdmin()) return; b.disabled = true; return createTestCopy(!!$('#cpsh')?.checked).catch(err => { b.disabled = false; setSync(err.message, true); toast('Copia non riuscita: ' + err.message, null, true); }); }
  if (d.ovd) return guard(() => {
    const [sid, date, on] = d.ovd.split('|'), s = c.stores.find(x => x.id === sid), want = on === '1';
    s.overlapDates = Object.assign({}, s.overlapDates);
    if (!!(s.overlapDays || {})[E.dow(date)] === want) delete s.overlapDates[date]; else s.overlapDates[date] = want;
    audit(`${s.name}: compresenza ${longDate(date)} ${want ? 'richiesta' : 'tolta'}`);
    const left = want ? 0 : plan().shifts.filter(x => x.storeId === sid && x.date === date && (c.templates.find(t => t.id === x.templateId) || {}).type === 'overlap').length;
    toast(want ? `Compresenza richiesta: ${s.name}, ${longDate(date)}. «Genera proposta» la copre.` : `Compresenza tolta: ${s.name}, ${longDate(date)}.${left ? ' Il turno già assegnato resta: trascinalo fuori dal calendario per toglierlo.' : ''}`);
  });
  if (b.id === 'gen') { if (lockedDates(plan()).length === 7) return; return doGenerate(); }
  if (d.pub) { const [m, sid] = d.pub.split('|'); return openPublish(m, sid || ''); }
  if (d.go) return goToIssue(d.go);
  if (b.id === 'prev' || b.id === 'next') { st.week = E.addDays(st.week, b.id === 'prev' ? -7 : 7); st.day = null; return render(); }
  if (d.day !== undefined) { st.day = Number(d.day); return render(); }
  if (d.hours) return openHours(d.hours);
  if (d.probs) return openProblems(d.probs);
  if (d.accept) { const [w, eid, mins] = d.accept.split('|'); return openException(eid, w, Number(mins)); }
  if (d.edit) { const sh = plan().shifts.find(s => s.id === d.edit); if (sh && lockedAt(plan(), sh.storeId, sh.date)) return toast(lockMsg()); return openShift(sh, false); }
  if (d.pal) { st.brush = st.brush === d.pal ? null : d.pal; render(); const n = $(`[data-pal="${CSS.escape(d.pal)}"]`); if (n) n.focus(); return; }
  if (d.new && st.brush && st.view === 'plan') { const [storeId, date, templateId] = d.new.split('|'); return addFromPalette(st.brush, storeId, date, templateId); }
  if (d.new) { const [storeId, date, templateId, kind] = d.new.split('|'); if (lockedAt(plan(), storeId, date)) return toast(lockMsg()); const t = c.templates.find(x => x.id === templateId); return openShift({ id: newId(), empId: (c.employees.find(x => x.active !== false) || {}).id, storeId, date, templateId, start: t.start, end: t.end, kind: kind === 'required' && t.type === 'overlap' ? 'overlap' : kind, locked: true }, true); }
  if (d.revoke) { if (isAdmin()) { revokeException(d.revoke); render(); toast('Eccezione revocata.'); } return; }
  if (!isAdmin()) return; // la UI nasconde o disabilita; il server verifica comunque
  if (b.id === 'sadd') return guard(() => {
    const name = $('#sn').value.trim(); if (!name) throw new Error('Inserisci il nome del negozio.');
    const code = ($('#sc').value.trim() || name.replace(/[^A-Za-z]/g, '').slice(0, 3) || 'NEG').toUpperCase();
    if (c.stores.some(x => x.code === code)) throw new Error('Codice già usato in questa azienda.');
    const nid = newId(); st.storeSel = nid; st.addStore = false;
    c.stores.push({ id: nid, code, name, address: $('#sa').value.trim(), active: true, opening: {}, exceptions: {}, overlapDays: {}, templateIds: null });
    audit(`Negozio aggiunto: ${name}`);
  });
  if (d.sact) return guard(() => { const s = c.stores.find(x => x.id === d.sact); s.active = s.active === false; audit(`${s.name}: ${s.active ? 'riattivato' : 'disattivato'}`); });
  if (b.id === 'snew') { st.addStore = !st.addStore; render(); return $('#sn')?.focus(); }
  if (b.id === 'scancel') { st.addStore = false; return render(); }
  if (b.id === 'pnew') { st.addPerson = !st.addPerson; render(); return $('#pf')?.focus(); }
  if (b.id === 'pcancel') { st.addPerson = false; return render(); }
  if (b.id === 'padd') return guard(() => {
    const first = $('#pf').value.trim(); if (!first) throw new Error('Inserisci il nome.');
    let n = c.employees.length + 1, code; do { code = 'P' + String(n++).padStart(3, '0'); } while (c.employees.some(x => x.code === code));
    const nid = newId(); st.person = nid; st.addPerson = false;
    c.employees.push({ id: nid, code, firstName: first, lastName: $('#pl').value.trim(), baseStoreId: $('#pb').value || null, role: '', active: true,
      profile: { defaultTarget: hoursToMin($('#pt').value), templateIds: null, storeIds: null }, availability: {}, weeks: {},
      limits: { maxDays: { enabled: false, value: 6 }, minRestMinutes: { enabled: false, value: 660 }, maxConsecutiveDays: { enabled: false, value: 6 } } });
    audit(`Persona aggiunta: ${first} ${$('#pl').value.trim()}`);
  });
  if (d.pact) return guard(() => { const em = c.employees.find(x => x.id === d.pact); em.active = em.active === false; audit(`${em.firstName} ${em.lastName}: ${em.active ? 'riattivata' : 'disattivata'}`); });
  if (d.mrole || d.mact) {
    const [uid, v] = (d.mrole || d.mact).split('|');
    return D.setMember(c.id, uid, d.mrole ? { role: v } : { active: v === '1' }).then(r => { if (!r.length) throw new Error('Modifica non consentita'); st.members = null; render(); }).catch(err => setSync(err.message, true));
  }
  if (d.toggle) return guard(() => { const t = c.templates.find(x => x.id === d.toggle); t.enabled = !t.enabled; t.enabledBy = data.user.name; t.enabledAt = now(); audit(`Fascia ${t.name} ${t.enabled ? 'riattivata' : 'disattivata'}`); });
  if (d.del) return guard(() => { c.templates = c.templates.filter(x => x.id !== d.del); audit('Fascia eliminata'); });
  if (b.id === 'tadd') return guard(() => { const s = E.toMin($('#ts').value), en = E.toMin($('#te').value); if (en <= s) throw new Error('La fine deve seguire l\'inizio.'); const name = $('#tn').value.trim() || E.fmtRange(s, en); c.templates.push({ id: newId(), name, start: s, end: en, type: $('#tt').value, enabled: true, enabledBy: data.user.name, enabledAt: now() }); audit(`Fascia aggiunta: ${name} ${E.fmtRange(s, en)}`); });
  if (b.id === 'rreset') return guard(() => setRules(RULE_PRESETS.consigliata.v, 'ripristinate le impostazioni consigliate'));
  if (b.id === 'rulepvUndo') return guard(() => { const u = st.rulePv && st.rulePv.undo; if (u) { applyRules(co(), u); audit('Regole dei turni: modifica annullata'); } st.rulePv = null; });
  if (b.id === 'tsave2') return guard(() => { const v = $('#targets').value.split(',').map(x => Math.round(Number(x.trim().replace(',', '.')) * 60)).filter(x => x > 0); if (!v.length) throw new Error('Indica almeno una scorciatoia.'); c.settings.allowedTargets = v; c.settings.defaultTarget = hoursToMin($('#tdefault').value); audit('Ore predefinite: ' + c.settings.defaultTarget / 60 + '; scorciatoie: ' + v.map(x => x / 60).join(', ') + ' ore'); });
  if (d.addex) return guard(() => { const s = c.stores.find(x => x.id === d.addex), date = $('#exd-' + s.id).value.trim(); if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error('Data nel formato AAAA-MM-GG.'); const r = parseRanges($('#exr-' + s.id).value) || []; s.exceptions[date] = { ranges: r, reason: $('#exm-' + s.id).value.trim() || 'Eccezione' }; audit(`${s.name}: eccezione ${date} ${rangesTxt(r)}`); });
  if (d.rmex) return guard(() => { const [sid, date] = d.rmex.split('|'); delete c.stores.find(x => x.id === sid).exceptions[date]; audit('Eccezione rimossa ' + date); });
});
