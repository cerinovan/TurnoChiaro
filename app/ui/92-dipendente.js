// ---------- Vista dipendente, anteprima e calendario mensile ----------
// Un dipendente vede solo i turni pubblicati (dal server: published_roster). L'amministratore può vedere l'app
// esattamente come la vede una persona («anteprima»): stessi dati, nessuna modifica possibile.
const staffMode = () => role() === 'dipendente' || !!st.preview;
/** Persona collegata all'account di un pianificatore o amministratore (per «I miei turni»). */
function myEmp() {
  if (st.preview) return null;
  if (!cloud) return (data.user.links || {})[st.cid] || null;
  const m = data.list.find(x => x.companyId === st.cid);
  return m && m.role !== 'dipendente' ? m.employeeId || null : null;
}
// In «I miei turni» anche pianificatori e amministratori vedono solo i turni pubblicati, come un dipendente.
const src = () => st.preview ? st.preview.data : st.view === 'mine' && st.self ? st.self : co();
const meId = () => st.preview ? st.preview.empId : role() === 'dipendente' ? co().me : myEmp();
const STAFF_VIEWS = ['mine', 'month', 'requests'], TEAM_BASE = ['plan', 'month', 'requests', 'people', 'stores', 'settings', 'history'];
const teamViews = () => myEmp() ? ['mine', ...TEAM_BASE] : TEAM_BASE;
async function loadSelf() {
  if (st.selfLoading) return;
  st.selfLoading = true;
  try {
    if (cloud) { await D.save(co()).catch(() => {}); st.self = await D.loadRoster(st.cid); } else st.self = demoRoster(co());
  } catch (err) { setSync(err.message, true); st.self = null; st.view = 'plan'; }
  st.selfLoading = false;
  if (st.view === 'mine') render();
}
function demoRoster(c) {
  const plans = {};
  Object.entries(c.plans).forEach(([w, p]) => {
    const sh = Object.values(p.pubShiftsByKey || {}).flat();
    const open = Object.values(p.pubOpenByKey || {}).flat();
    if (sh.length || open.length) plans[w] = { status: 'pubblicato', version: p.pubVersion, shifts: sh.map(x => ({ ...x })), versions: [], provisional: !!p.provisional, open: open.map(o => ({ ...o })) };
  });
  return { ...c, readOnly: true, plans, authorizations: [], audit: [],
    employees: c.employees.map(e => ({ ...e, weeks: {}, limits: {}, availability: {}, profile: {} })) };
}
async function startPreview(empId) {
  let d;
  if (cloud) { setSync('Caricamento…'); await D.save(co()).catch(() => {}); d = await D.loadRoster(st.cid); setSync('Aggiornato'); }
  else d = demoRoster(co());
  st.preview = { empId, data: d, back: st.view };
  st.view = 'mine'; render(); scrollTo(0, 0); $('#pvExit')?.focus();
  say('Anteprima: stai vedendo l\'app come ' + empLabel(d, empId));
}
function stopPreview() { const back = st.preview ? st.preview.back : 'plan'; st.preview = null; st.view = back; render(); say('Anteprima chiusa'); }
const empLabel = (c, id) => { const e = c.employees.find(x => x.id === id); return e ? (e.firstName + ' ' + e.lastName).trim() : '—'; };
const short = m => { const h = Math.floor(m / 60), mm = m % 60; return h + (mm ? ':' + String(mm).padStart(2, '0') : ''); };
const shortRange = x => short(x.start) + '-' + short(x.end);
function isoWeek(d) {
  const t = new Date(d + 'T12:00:00Z'), day = (t.getUTCDay() + 6) % 7;
  t.setUTCDate(t.getUTCDate() - day + 3);
  const y = new Date(Date.UTC(t.getUTCFullYear(), 0, 4));
  return 1 + Math.round(((t - y) / 864e5 - 3 + ((y.getUTCDay() + 6) % 7)) / 7);
}
/** Nome sul calendario: il nome proprio in maiuscolo, con l'iniziale del cognome se due persone si chiamano uguale. */
function calNames(c) {
  const out = {}, count = {};
  c.employees.forEach(e => { const f = e.firstName.trim().toUpperCase(); count[f] = (count[f] || 0) + 1; });
  c.employees.forEach(e => { const f = e.firstName.trim().toUpperCase(); out[e.id] = count[f] > 1 && e.lastName ? f + ' ' + e.lastName.trim()[0].toUpperCase() + '.' : f; });
  return out;
}
function weekCache(c) {
  const cache = {}, ws = (c.settings && c.settings.weekStartDay) || 0;
  return d => { const w = E.weekStartOf(d, ws); if (!cache[w]) { let inp = null; try { inp = E.resolveInput(c, w); } catch (e) { /* configurazione incompleta */ } cache[w] = { w, inp, plan: c.plans[w] }; } return cache[w]; };
}

/** Avviso per orari pubblicati come provvisori (con caselle ancora da assegnare). */
const provBanner = (open) => `<div class="provbar" role="status"><b>Orari provvisori</b>Alcuni turni non sono ancora assegnati${open && open.length ? ' (' + open.length + ')' : ''}: potrebbero cambiare. Ricontrolla quando vengono completati.</div>`;
function viewMine() {
  if (!staffMode() && !st.self && !cloud) st.self = demoRoster(co());
  if (!staffMode() && !st.self) { setTimeout(loadSelf); return '<section class="band"><div class="page"><p class="note" role="status">Caricamento dei tuoi turni pubblicati…</p></div></section>'; }
  const c = src(), me = meId(), e = c.employees.find(x => x.id === me);
  if (!e) return `<section class="band"><div class="page"><div class="empty card"><h1>Account non collegato</h1><p>Il tuo account non è collegato a nessuna persona dell'azienda. Chiedi all'amministratore di collegarlo.</p></div></div></section>`;
  const dates = E.weekDates(st.week), p = c.plans[st.week], td = today();
  const names = calNames(c), storeName = id => (c.stores.find(s => s.id === id) || {}).name || '';
  const live = new Set(c.stores.filter(s => s.active !== false).map(s => s.id));
  const mine = p ? p.shifts.filter(x => x.empId === me && live.has(x.storeId)) : [];
  const mins = mine.reduce((n, x) => n + x.end - x.start, 0);
  const all = Object.values(c.plans).flatMap(x => x.shifts.filter(s => s.empId === me && live.has(s.storeId))).sort((a, b) => a.date.localeCompare(b.date) || a.start - b.start);
  const nowMin = new Date().getHours() * 60 + new Date().getMinutes();
  const next = all.find(s => s.date > td || (s.date === td && s.end > nowMin));
  const [bg, dk] = pcol(me);
  const rows = dates.map(d => {
    const my = mine.filter(x => x.date === d).sort((a, b) => a.start - b.start);
    const mates = x => p.shifts.filter(o => o.empId !== me && live.has(o.storeId) && o.storeId === x.storeId && o.date === d && o.start < x.end && o.end > x.start)
      .map(o => `${esc((c.employees.find(z => z.id === o.empId) || {}).firstName || '')} ${shortRange(o)}`).join(', ');
    return `<li class="dayrow${d === td ? ' today' : ''}"><div class="dl"><small>${E.GIORNI[E.dow(d)].slice(0, 3)}</small><b>${Number(d.slice(8))}</b></div><div class="dr">${
      !p ? '<span class="note">—</span>' : my.length ? my.map(x => `<div class="myshift" style="--pc:${bg};--pd:${dk}"><b class="num">${E.fmtRange(x.start, x.end)}</b><span>${esc(storeName(x.storeId))}${x.kind === 'extra' ? ' · extra' : ''}</span>${mates(x) ? `<small>Con te: ${mates(x)}</small>` : ''}</div>`).join('') : '<span class="rest">Riposo</span>'}</div></li>`;
  }).join('');
  return `<div id="pushbarHost">${pushBar()}</div>
  <section class="band hero" aria-labelledby="t1"><div class="page">
    <div><h1 id="t1">Ciao ${esc(e.firstName)}</h1><p>${esc(c.name)} · i tuoi turni pubblicati</p></div>
    <div class="stat"><div><span class="num">${p ? E.hours(mins).replace(' ore', ' h') : '—'}</span><span>questa settimana</span></div><div><span class="num">${p ? mine.length : '—'}</span><span>turni</span></div>
    ${next ? `<div><span class="num" style="font-size:20px">${dlabel(next.date)}<br>${shortRange(next)}</span><span>prossimo turno · ${esc(storeName(next.storeId))}</span></div>` : ''}</div>
  </div></section>
  <div class="band toolbar"><div class="page"><div class="row">
    <div class="week"><button id="prev" aria-label="Settimana precedente">‹</button><strong class="num">${dlabel(dates[0])} – ${dlabel(dates[6])}</strong><button id="next" aria-label="Settimana successiva">›</button></div>
    <span class="pill ${p ? 'pub' : ''}" role="status">${p ? 'Pubblicato · v' + p.version : 'Non ancora pubblicato'}</span></div>
    <div class="row"><button data-goto="month">Calendario del mese</button></div>
    ${p && p.provisional ? provBanner(p.open) : ''}
    ${p && (p.publishedAt || (p.versions && p.versions[0] && p.versions[0].at)) ? `<p class="note" style="margin:4px 0 0">Orari aggiornati il ${esc(p.publishedAt || p.versions[0].at)}</p>` : ''}
  </div></div>
  <div class="band" style="padding-top:0"><div class="page">
    ${p ? `<ul class="mylist card">${rows}</ul>` : `<div class="empty card"><h2>Turni non ancora pubblicati</h2><p>Quando i turni di questa settimana saranno pubblicati li troverai qui.</p></div>`}
    <p class="note">${staffMode() ? 'Vedi solo i turni pubblicati. Per un cambio parla con chi prepara i turni.' : 'Qui ci sono solo i tuoi turni pubblicati, come li vedono i dipendenti. Le bozze sono in Turni.'}</p>
  </div></div>`;
}

