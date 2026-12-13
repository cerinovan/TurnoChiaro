// ---------- Importa un mese da testo (il foglio cartaceo, letto e trascritto) ----------
const IMP = window.TurnoImporter;
st.imp = st.imp || { text: '', storeId: '', choices: {} };
const impDone = m => ((co().settings || {}).imports || {})[m] || null;
/** Riquadro in fondo ai Passi: solo per l'amministratore. Dopo l'importazione del mese il pulsante si spegne. */
function importCard(m) {
  if (!isAdmin()) return '';
  const rec = impDone(m), name = monthName(m);
  return `<section class="card" style="padding:16px;margin-top:14px" aria-labelledby="timp"><h2 id="timp" style="font-size:17px;margin:0 0 4px">Importa da foglio</h2>
    ${rec ? `<p style="margin:4px 0 8px">✓ ${esc(name)} è stato importato${rec.at ? ' il ' + esc(rec.at) : ''}${rec.by ? ' da ' + esc(rec.by) : ''} (${rec.shifts} turni). Per non sovrascrivere per sbaglio, il pulsante è spento.</p>
      <div class="row"><button type="button" class="pri" disabled>Già importato</button><button type="button" class="linklike" data-impagain="${m}">Consenti di importarlo di nuovo</button></div>`
    : `<p class="note" style="margin:4px 0 8px">Hai un foglio cartaceo nuovo? Mandalo a Claude: ti risponde con un testo da incollare qui. Prima di importare vedi un'anteprima; i turni entrano come bozza.</p>
      <div class="row"><button type="button" class="pri" data-impopen="${m}">Importa da testo</button></div>`}</section>`;
}
const impHm = x => `${Math.floor(x / 60)}${x % 60 ? ':' + String(x % 60).padStart(2, '0') : ''} h`;
function openImport(m) {
  const f = $('#dlgF'); f.oninput = null; f.onchange = null;
  const c = co(); let parsed = null;
  const step1 = () => {
    parsed = null;
    f.innerHTML = `<h2 id="dlgT">Importa un mese da testo</h2>
      <p class="note" style="margin:0">Incolla il testo che ti ha preparato Claude dal foglio (comincia con «${esc(IMP.FORMAT)}»). Non cambia niente finché non confermi.</p>
      <label>Testo<textarea id="imT" rows="9" spellcheck="false" style="width:100%;font:13px/1.4 ui-monospace,Menlo,monospace" placeholder="${esc(IMP.FORMAT)}\nmese: 2026-12\nnegozio: Grande Mela\n2026-12-01: Katia 9-15, Anna 15-21">${esc(st.imp.text)}</textarea></label>
      <p class="warn" id="imE" role="alert"></p>
      <div class="row" style="justify-content:flex-end"><button type="button" id="imX">Annulla</button><button type="button" class="pri" id="imGo">Controlla</button></div>`;
  };
  const step2 = () => {
    if (!st.imp.storeId) { const ms = c.stores.filter(x => x.active !== false), hit = ms.find(x => IMP.norm(x.name) === IMP.norm(parsed.store)) || ms[0]; st.imp.storeId = hit ? hit.id : ''; }
    const opts = { storeId: st.imp.storeId, choices: st.imp.choices, by: data.user.name, now: now() }, pv = IMP.preview(c, parsed, opts);
    const stores = c.stores.filter(s => s.active !== false), name = monthName(parsed.month || m);
    const emps = c.employees.filter(e => e.active !== false).map(e => [e.id, (e.firstName + ' ' + (e.lastName || '')).trim()]);
    const opt = (v, t, sel) => `<option value="${esc(v)}"${sel ? ' selected' : ''}>${esc(t)}</option>`;
    const people = pv.people.map(p => `<label class="imppl"><span>${esc(p.name)} nel testo è…</span><select data-impp="${esc(p.key)}" style="width:100%" aria-label="Chi è ${esc(p.name)}">
        ${p.how ? '' : opt('', 'Scegli…', true)}${emps.map(([id, n]) => opt(id, n, p.emp && p.emp.id === id)).join('')}${opt('+', `Crea una nuova persona`, p.how === 'nuova')}${opt('-', 'Ignora', p.how === 'ignorata')}</select></label>`).join('');
    const weeks = [...new Set(pv.hours.flatMap(h => Object.keys(h.byWeek)))].sort(), dl = w => `${Number(w.slice(8))}/${Number(w.slice(5, 7))}`;
    const hours = pv.hours.map(h => `<tr><th scope="row">${esc(h.name)}</th>${weeks.map(w => `<td>${h.byWeek[w] ? impHm(h.byWeek[w]) : '—'}</td>`).join('')}<td><b>${impHm(h.total)}</b></td></tr>`).join('');
    const pubW = pv.weeks.filter(w => w.published), problems = pv.errors.length || pv.unresolved.length || !pv.main, blocked = problems || pv.done || c.status !== 'attiva';
    f.innerHTML = `<h2 id="dlgT">Importa ${esc(name)}: controlla</h2>
      ${pv.errors.length ? `<ul class="issues">${pv.errors.slice(0, 8).map(e => `<li class="bloccante"><b>${e.line ? 'Riga ' + e.line : 'Testo'}</b>${esc(e.msg)}</li>`).join('')}</ul>` : ''}
      ${pv.done ? `<p class="warn" role="alert">Questo mese risulta già importato${pv.done.at ? ' il ' + esc(pv.done.at) : ''}${pv.done.by ? ' da ' + esc(pv.done.by) : ''}. Per importarlo di nuovo, prima «Consenti di importarlo di nuovo» dai Passi.</p>` : ''}
      <label>Negozio principale <select id="imS">${stores.map(s => opt(s.id, s.name, s.id === st.imp.storeId)).join('')}</select></label>
      <p style="margin:6px 0"><b>${pv.shifts}</b> turni${pv.absences ? ` · ${pv.absences} recuperi/assenze` : ''}${pv.closed ? ` · ${pv.closed} ${pv.closed === 1 ? 'giorno chiuso' : 'giorni chiusi'}` : ''} · dal ${esc(longDate(parsed.dates[0]))} al ${esc(longDate(parsed.dates[parsed.dates.length - 1]))}</p>
      ${people ? `<div class="impplist">${people}</div>` : ''}
      ${hours ? `<div class="scroll"><table class="hours"><thead><tr><th>Ore dal foglio</th>${weeks.map(w => `<th>${dl(w)}</th>`).join('')}<th>Totale</th></tr></thead><tbody>${hours}</tbody></table></div>` : ''}
      ${pv.notes.concat(pv.log || []).length ? `<ul class="note" style="margin:6px 0">${pv.notes.concat(pv.log || []).map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}
      ${pubW.length ? `<p class="warn">${pubW.length === 1 ? 'La settimana del ' + dl(pubW[0].week) + ' è già pubblicata' : 'Le settimane del ' + pubW.map(w => dl(w.week)).join(', ') + ' sono già pubblicate'}: importando diventano una nuova bozza, da ripubblicare.</p>` : ''}
      ${!problems ? `<p class="note" style="margin:4px 0">Dopo l'importazione: ${pv.issues.errors ? `<b>${pv.issues.errors} errori</b>` : 'nessun errore'}${pv.issues.gaps ? `, ${pv.issues.gaps} da sistemare` : ''}.${pv.issues.msgs.length ? ' Per esempio: ' + esc(pv.issues.msgs[0]) : ''}</p>` : ''}
      <div class="row" style="justify-content:flex-end"><button type="button" id="imBack">Indietro</button><button type="button" class="pri" id="imOk"${blocked ? ' disabled' : ''}>Importa</button></div>`;
  };
  step1();
  f.onchange = ev => {
    const t = ev.target;
    if (t.id === 'imS') { st.imp.storeId = t.value; return step2(); }
    if (t.dataset && t.dataset.impp !== undefined) { if (t.value) st.imp.choices[t.dataset.impp] = t.value; else delete st.imp.choices[t.dataset.impp]; return step2(); }
  };
  f.oninput = ev => { if (ev.target.id === 'imT') st.imp.text = ev.target.value; };
  f.onclick = ev => {
    const b = ev.target.closest('button'); if (!b) return;
    if (b.id === 'imX') return $('#dlg').close();
    if (b.id === 'imBack') return step1();
    if (b.id === 'imGo') {
      st.imp.text = $('#imT').value; parsed = IMP.parse(st.imp.text);
      if (!st.imp.text.trim()) { $('#imE').textContent = 'Incolla il testo del foglio.'; return; }
      st.imp.choices = {}; st.imp.storeId = ''; return step2();
    }
    if (b.id === 'imOk') {
      try {
        const r = IMP.apply(c, parsed, { storeId: st.imp.storeId, choices: st.imp.choices, by: data.user.name, now: now() });
        audit(`Importazione da foglio, ${monthName(parsed.month)}: ${r.shifts} turni${r.absences ? ', ' + r.absences + ' recuperi' : ''}${r.created.length ? ', persone nuove: ' + r.created.join(', ') : ''}`);
        st.imp.text = ''; st.imp.choices = {}; $('#dlg').close(); st.month = parsed.month || st.month; render();
        toast(`Importati ${r.shifts} turni di ${monthName(parsed.month)}: sono in bozza.`);
      } catch (ex) { toast(ex.message, null, true); }
    }
  };
  $('#dlg').showModal(); (parsed ? $('#imBack') : $('#imT')).focus();
}
async function impAgain(m) {
  if (!await askConfirm(`Importare di nuovo ${monthName(m)}?`, 'Il pulsante si riaccende: potrai incollare di nuovo il testo. I turni dei giorni scritti nel testo verranno sostituiti.', 'Consenti')) return;
  const s = co().settings, imports = Object.assign({}, s.imports); delete imports[m]; s.imports = imports;
  audit(`Importazione di ${monthName(m)}: consentita di nuovo`); render();
}
