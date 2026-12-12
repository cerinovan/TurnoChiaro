// ---------- Render e eventi ----------
function showApp(on) {
  $('#cobar').hidden = !on; $('#nav').hidden = !on; $('#who').hidden = false;
  const real = cloud && !!data.user.name;
  $('#logout').hidden = !real; $('#email').hidden = !real;
}
function render() {
  if (!co()) return;
  showApp(true);
  const sel = $('#company');
  const list = cloud ? data.list.map(m => ({ id: m.companyId, name: m.name })) : data.companies;
  sel.innerHTML = list.map(c => `<option value="${esc(c.id)}"${c.id === st.cid ? ' selected' : ''}>${esc(c.name)}</option>`).join('') + (cloud ? '<option value="__new">+ Nuova azienda…</option>' : '');
  const staff = staffMode(), views = staff ? STAFF_VIEWS : teamViews();
  const inSetup = st.view === 'setup' && isAdmin() && !staff;
  if (st.view === 'setup' && !inSetup) st.view = views[0];
  if (!inSetup && !views.includes(st.view)) st.view = views[0];
  $('#role').textContent = st.preview ? 'Anteprima dipendente' : { amministratore: 'Amministratore', pianificatore: 'Pianificatore', dipendente: 'Dipendente' }[role()] || '';
  sel.disabled = !!st.preview;
  const pv = $('#pv'); pv.hidden = !st.preview;
  $('#tb').hidden = !(co().settings && co().settings.isTest);
  if (st.preview) pv.innerHTML = `<span>Anteprima: stai vedendo l'app come la vede <b>${esc(empLabel(st.preview.data, st.preview.empId))}</b> (dipendente). Solo turni pubblicati, nessuna modifica.</span><button type="button" id="pvExit">Esci dall'anteprima</button>`;
  document.querySelectorAll('#nav button').forEach(b => { b.hidden = !views.includes(b.dataset.v); if (b.dataset.v === st.view) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); });
  document.body.classList.toggle('staff', staff);
  $('#main').innerHTML = { mine: viewMine, month: viewMonth, plan: viewPlan, people: viewPeople, stores: viewStores, settings: viewSettings, history: viewHistory, setup: viewSetup, requests: viewRequests }[st.view]();
  $('#nav').hidden = inSetup; document.body.classList.toggle('setup', inSetup);
  document.body.classList.toggle('brushmode', st.view === 'plan' && !!st.brush && !!$('.palette.on'));
  const bar = $('.bar'); if (bar) document.documentElement.style.setProperty('--barh', bar.offsetHeight + 'px');
  refreshBell();
  persist();
}

