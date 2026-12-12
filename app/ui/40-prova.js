// ---------- Azienda di prova ----------
// Copia l'azienda attiva (impostazioni, fasce, negozi, persone e, se vuoi, i turni come bozze) in una nuova azienda
// «di prova», dove si può provare tutto senza toccare i dati veri. Gli accessi copiati sono solo quelli degli amministratori.
const clone = o => JSON.parse(JSON.stringify(o));
function copyParts(c, withShifts) {
  const sMap = {}, eMap = {};
  c.stores.forEach(x => { sMap[x.id] = newId(); });
  c.employees.forEach(x => { eMap[x.id] = newId(); });
  return { sMap, eMap, build(tMap) {
    const t = id => tMap[id] || null, ts = l => l ? l.map(t).filter(Boolean) : l, ss = l => l ? l.map(id => sMap[id]).filter(Boolean) : l;
    const stores = c.stores.map(x => { const y = clone(x); y.id = sMap[x.id]; y.templateIds = ts(y.templateIds);
      Object.values(y.exceptions || {}).forEach(ex => { if (ex.templateIds) ex.templateIds = ts(ex.templateIds); }); return y; });
    const employees = c.employees.map(x => { const y = clone(x); y.id = eMap[x.id]; y.baseStoreId = sMap[x.baseStoreId] || null;
      y.profile = Object.assign({}, y.profile, { templateIds: ts(y.profile && y.profile.templateIds), storeIds: ss(y.profile && y.profile.storeIds) });
      if (y.accessRole !== 'amministratore') { y.email = ''; y.accessRole = ''; } return y; });
    const plans = {};
    if (withShifts) Object.entries(c.plans).forEach(([w, p]) => {
      const sh = p.shifts.filter(x => sMap[x.storeId] && eMap[x.empId] && t(x.templateId))
        .map(x => Object.assign({}, x, { id: newId(), storeId: sMap[x.storeId], empId: eMap[x.empId], templateId: t(x.templateId) }));
      if (sh.length) plans[w] = { status: 'bozza', version: 1, shifts: sh, versions: [] };
    });
    return { stores, employees, plans };
  } };
}
/** Azienda di esempio già riempita (dati dimostrativi), segnata come «di prova»: si può eliminare dalle Impostazioni. */
async function createExample() {
  const dc = window.TurnoDemo.build().companies[0], settings = Object.assign(clone(dc.settings), { isTest: true, onboardingDismissed: true });
  setSync('Preparo l\'esempio…');
  const id = await D.createCompany('Azienda di esempio', settings, dc.templates.map(({ name, start, end, type }) => ({ name, start, end, type })));
  const n = await D.loadCompany(id), parts = copyParts(dc, true), free = n.templates.slice(), tMap = {};
  dc.templates.forEach(t => { const i = free.findIndex(y => y.name === t.name && y.start === t.start && y.end === t.end && y.type === t.type);
    if (i >= 0) { const y = free.splice(i, 1)[0]; tMap[t.id] = y.id; y.enabled = t.enabled; y.storeId = t.storeId ? parts.sMap[t.storeId] || null : null; } });
  const b = parts.build(tMap);
  n.stores = b.stores; n.employees = b.employees; n.plans = Object.assign(n.plans || {}, b.plans);
  await D.save(n);
  st.store = ''; st.view = 'plan'; st.setup = null;
  await boot(id);
  toast('Questa è un\'azienda di esempio. Quando vuoi, eliminala da Impostazioni e crea la tua.');
}
async function createTestCopy(withShifts) {
  const c = co(), name = c.name.replace(/\s*\(prova\)$/, '') + ' (prova)', settings = Object.assign(clone(c.settings), { isTest: true });
  const parts = copyParts(c, withShifts);
  if (!cloud) {
    const tMap = {}, templates = c.templates.map(t => { const y = clone(t); y.id = newId(); tMap[t.id] = y.id; return y; });
    const b = parts.build(tMap);
    templates.forEach(y => { if (y.storeId) y.storeId = parts.sMap[y.storeId] || null; });
    const n = Object.assign(clone({ legalName: c.legalName, code: c.code, timezone: c.timezone, locale: c.locale, weekStartDay: c.weekStartDay }),
      { id: newId(), name, status: 'attiva', settings, templates, stores: b.stores, employees: b.employees, plans: b.plans, authorizations: [], audit: [] });
    data.companies.push(n); data.user.memberships[n.id] = 'amministratore';
    st.cid = n.id; st.store = ''; st.self = null; st.view = 'plan'; st.rulePv = null;
    audit(`Azienda di prova creata copiando «${c.name}»`); render(); return toast(`Creata «${name}»: ora sei nell'azienda di prova.`);
  }
  setSync('Creo l\'azienda di prova…');
  await D.save(c);
  const id = await D.createCompany(name, settings, c.templates.map(({ name, start, end, type }) => ({ name, start, end, type })));
  const n = await D.loadCompany(id);
  // Le fasce create dal server hanno id nuovi: si abbinano per nome, orario e tipo.
  const free = n.templates.slice(), tMap = {};
  c.templates.forEach(t => { const i = free.findIndex(y => y.name === t.name && y.start === t.start && y.end === t.end && y.type === t.type);
    if (i >= 0) { const y = free.splice(i, 1)[0]; tMap[t.id] = y.id; y.enabled = t.enabled; y.storeId = t.storeId ? parts.sMap[t.storeId] || null : null; } });
  const b = parts.build(tMap);
  n.stores = b.stores; n.employees = b.employees; n.plans = Object.assign(n.plans || {}, b.plans);
  n.audit.unshift({ at: now(), by: data.user.name + ' (amministratore)', action: `Azienda di prova creata copiando «${c.name}»`, _new: true });
  await D.save(n);
  st.store = ''; st.view = 'plan';
  await boot(id);
  toast(`Creata «${name}»: ora sei nell'azienda di prova. La scegli o la lasci dal menu delle aziende in alto.`);
}
/** Pulizia dell'azienda di prova: svuota il calendario o elimina l'azienda. Conferma scrivendo una parola. */
function openWipe(all) {
  // Nell'azienda vera, per svuotare il calendario si scrive il nome dell'azienda.
  const c = co(), f = $('#dlgF'), real = !c.settings.isTest, word = all ? 'ELIMINA' : real ? c.name : 'SVUOTA';
  const weeks = Object.values(c.plans).filter(p => p.shifts.length || (p.versions || []).length).length;
  f.oninput = () => { $('#wOk').disabled = $('#wW').value.trim().toUpperCase() !== word.toUpperCase(); };
  f.innerHTML = `<h2 id="dlgT">${all ? 'Elimina l\'azienda di prova' : 'Svuota tutto il calendario'}</h2>
    <p style="margin:0">${all ? `«<b>${esc(c.name)}</b>» sparisce con tutti i suoi negozi, persone, turni e storico. L'azienda vera non cambia.`
      : `Tolgo da «<b>${esc(c.name)}</b>» tutti i turni di tutte le settimane (${weeks}), anche quelli pubblicati, e le ore accettate una tantum. Negozi, persone e impostazioni restano.${real ? ' <b>È l\'azienda vera:</b> i dipendenti non vedranno più nessun turno e lo storico delle pubblicazioni si perde.' : ''}`}</p>
    <p class="note" style="margin:0">Non si può annullare. Per confermare scrivi <b>${word}</b>.</p>
    <label>Conferma<input type="text" id="wW" autocomplete="off" aria-label="Scrivi ${word} per confermare"></label>
    <div class="row" style="justify-content:flex-end"><button value="cancel" formnovalidate>Annulla</button><button type="button" id="wOk" class="pri danger" disabled>${all ? 'Elimina azienda' : 'Svuota calendario'}</button></div>`;
  $('#wOk').onclick = async () => {
    if (all && !c.settings.isTest) return;
    $('#wOk').disabled = true;
    try {
      if (all) {
        if (cloud) { await D.deleteTestCompany(c.id); $('#dlg').close(); st.store = ''; await boot(); }
        else { data.companies = data.companies.filter(x => x.id !== c.id); delete data.user.memberships[c.id]; st.cid = data.companies[0].id; st.store = ''; $('#dlg').close(); render(); }
        toast(`Azienda di prova «${c.name}» eliminata.`);
      } else {
        if (cloud) { await D.save(c); await D.clearCalendar(c.id); $('#dlg').close(); await openCompany(c.id); }
        else { c.plans = {}; c.authorizations = []; audit(real ? 'Calendario svuotato: tutti i turni, anche pubblicati' : 'Calendario dell\'azienda di prova svuotato'); $('#dlg').close(); render(); }
        toast(real ? 'Calendario svuotato.' : 'Calendario dell\'azienda di prova svuotato.');
      }
    } catch (err) { $('#wOk').disabled = false; toast('Non riuscito: ' + err.message, null, true); }
  };
  $('#dlg').showModal(); $('#wW').focus();
}
