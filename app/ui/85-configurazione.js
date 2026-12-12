// ---------- Configurazione guidata (primo accesso) e scheda «Per iniziare» ----------
const SETUP_STEPS = ['Azienda', 'Negozio', 'Persone', 'Regole'];
const setupHeader = n => `<ol class="steps" aria-label="Passi della configurazione">${SETUP_STEPS.map((t, i) => `<li class="${i + 1 === n ? 'on' : i + 1 < n ? 'done' : ''}"${i + 1 === n ? ' aria-current="step"' : ''}><span aria-hidden="true">${i + 1 < n ? '✓' : i + 1}</span>${t}</li>`).join('')}</ol>`;
/** «Anna Rossi 30», «Anna Rossi, 30 ore»: una persona per riga; il numero finale sono le ore a settimana (facoltativo). */
function parsePeople(txt, defH) {
  return String(txt || '').split(/\n/).map(l => l.trim()).filter(Boolean).map(l => {
    const m = l.match(/^(.*?)[\s,;:\-–]+(\d+(?:[.,]\d+)?)\s*(?:h|ore)?$/i);
    let name = l, h = null;
    if (m && m[1].trim()) { name = m[1].trim(); h = Number(m[2].replace(',', '.')); }
    const parts = name.replace(/[,;]+$/, '').trim().split(/\s+/), first = parts.shift() || '';
    return { first, last: parts.join(' '), hours: h && h > 0 && h <= 60 ? h : defH, own: !!(h && h > 0 && h <= 60) };
  }).filter(p => p.first);
}
const peoplePreview = (txt, defH) => { const l = parsePeople(txt, defH); return l.length ? `<p class="note" style="margin:6px 0 2px">Ho trovato ${l.length} ${l.length === 1 ? 'persona' : 'persone'}:</p><ul class="hourlist">${l.map(p => `<li><b>${esc(p.first)}</b> ${esc(p.last)} · ${p.hours} ore${p.own ? '' : ' (predefinite)'}</li>`).join('')}</ul>` : '<p class="note">Scrivi una persona per riga.</p>'; };
function viewSetup() {
  const c = co(), S = st.setup = st.setup || { step: 2 }, n = S.step;
  const defH = E.employeeTarget(c, { profile: {} }, st.week).value / 60;
  let body = '';
  if (n === 2) {
    const ov = c.templates.find(t => t.type === 'overlap' && t.enabled !== false);
    S.open = S.open || {};
    body = `<h1>Il tuo primo negozio</h1><p class="note">Orari e compresenza si cambiano quando vuoi in <b>Negozi</b>.</p>
      <label>Nome del negozio<input type="text" id="wsn" value="${esc(S.sname || '')}" placeholder="Es. Centro" autocomplete="off"></label>
      <fieldset class="optset"><legend>Orari di apertura</legend><div class="grid7">${[0, 1, 2, 3, 4, 5, 6].map(d => `<label>${E.GIORNI[d].slice(0, 3)}<input type="text" data-wopen="${d}" value="${esc(S.open[d] !== undefined ? S.open[d] : rangesTxt(c.settings.opening[d]))}" aria-label="Orario di ${E.GIORNI[d]}"></label>`).join('')}</div>
        <p class="note">Scrivi per esempio <b>09:00-21:00</b>, oppure <b>chiuso</b>. <button type="button" class="linklike" id="wcopy">Copia il lunedì su tutti i giorni</button></p></fieldset>
      ${ov ? `<fieldset class="optset"><legend>Compresenza ${E.fmtRange(ov.start, ov.end)}</legend><p class="note" style="margin:0">Segna i giorni in cui, in quella fascia, servono due persone insieme. Se non ti serve, lascia tutto spento.</p>
        <div class="row">${[0, 1, 2, 3, 4, 5, 6].map(d => `<label class="inl"><input type="checkbox" data-wov="${d}"${(S.ov || {})[d] ? ' checked' : ''}> ${E.GIORNI[d].slice(0, 3)}</label>`).join('')}</div></fieldset>` : ''}`;
  } else if (n === 3) {
    const stores = c.stores.filter(x => x.active !== false);
    body = `<h1>Le persone</h1><p class="note">Una persona per riga, con le ore a settimana se vuoi: <b>Anna Rossi 30</b>. Senza ore valgono quelle predefinite (${defH}). Il cognome è tutto ciò che segue la prima parola; potrai correggere i nomi nella scheda.</p>
      <label>Elenco<textarea id="wpp" rows="6" placeholder="Anna Rossi 30&#10;Marco Verdi 24&#10;Giulia Neri 36">${esc(S.people || '')}</textarea></label>
      <div id="wpprev">${peoplePreview(S.people, defH)}</div>
      <label>Negozio abituale <select id="wpb"><option value="">Nessuno (jolly: ovunque)</option>${stores.map(x => `<option value="${esc(x.id)}"${(S.base !== undefined ? S.base : S.storeId) === x.id ? ' selected' : ''}>${esc(x.name)}</option>`).join('')}</select></label>
      <p class="note">Il generatore mette ognuno solo nel suo negozio abituale; chi non ne ha è un «jolly». Si cambia per persona in <b>Persone</b>.</p>`;
  } else {
    S.profile = S.profile || 'consigliata';
    body = `<h1>Come vuoi i turni?</h1><p class="note">Scegli un profilo: è solo il punto di partenza, le regole si cambiano una per una in <b>Impostazioni</b>.</p>
      <fieldset class="optset" style="border:0;padding:0">${Object.entries(RULE_PRESETS).map(([k, p]) => `<label class="opt"><input type="radio" name="wprof" value="${k}"${S.profile === k ? ' checked' : ''}><span><b>${esc(p.label)}</b><span class="note">${esc(p.hint)}</span></span></label>`).join('')}</fieldset>`;
  }
  const last = n === 4;
  return `<section class="authpage"><div class="auth setup">${setupHeader(n)}${body}<p class="warn" id="werr" role="alert"></p>
    <div class="row" style="justify-content:space-between;margin-top:6px"><span>${n > 2 ? '<button type="button" id="wback">Indietro</button>' : ''}<button type="button" class="linklike" id="wskip">Salta, ci penso dopo</button></span>
      <button type="button" class="pri" id="wnext">${last ? 'Fine: vai ai turni' : 'Avanti'}</button></div></div></section>`;
}
function setupInput(e) {
  const t = e.target, S = st.setup; if (!S) return;
  if (t.id === 'wsn') S.sname = t.value;
  else if (t.dataset.wopen !== undefined) (S.open = S.open || {})[t.dataset.wopen] = t.value;
  else if (t.dataset.wov !== undefined) (S.ov = S.ov || {})[t.dataset.wov] = t.checked;
  else if (t.id === 'wpp') { S.people = t.value; const el = $('#wpprev'); if (el) el.innerHTML = peoplePreview(S.people, E.employeeTarget(co(), { profile: {} }, st.week).value / 60); }
  else if (t.id === 'wpb') S.base = t.value;
  else if (t.name === 'wprof') S.profile = t.value;
}
function setupClick(e) {
  const b = e.target.closest('button'); if (!b) return;
  const c = co(), S = st.setup, err = m => { const el = $('#werr'); if (el) el.textContent = m || ''; };
  if (b.id === 'wskip') { st.setup = null; st.view = 'plan'; return render(); }
  if (b.id === 'wback') { S.step = Math.max(2, S.step - 1); return render(); }
  if (b.id === 'wcopy') { const v = (document.querySelector('[data-wopen="0"]') || {}).value || ''; S.open = S.open || {}; for (let d = 0; d < 7; d++) S.open[d] = v; return render(); }
  if (b.id !== 'wnext') return;
  try {
    if (S.step === 2) {
      const name = (S.sname || '').trim(); if (!name) throw new Error('Scrivi il nome del negozio.');
      const open = {};
      for (let d = 0; d < 7; d++) {
        const txt = S.open && S.open[d] !== undefined ? S.open[d] : rangesTxt(c.settings.opening[d]);
        const r = parseRanges(txt); if (r !== null && rangesTxt(r) !== rangesTxt(c.settings.opening[d])) open[d] = r;
      }
      const ovd = {}; Object.entries(S.ov || {}).forEach(([d, v]) => { if (v) ovd[d] = true; });
      let s = S.storeId && c.stores.find(x => x.id === S.storeId);
      if (!s) { const code = (name.replace(/[^A-Za-z]/g, '').slice(0, 3) || 'NEG').toUpperCase(); s = { id: newId(), code: c.stores.some(x => x.code === code) ? code + (c.stores.length + 1) : code, name, address: '', active: true, exceptions: {}, templateIds: null }; c.stores.push(s); S.storeId = s.id; audit(`Negozio aggiunto: ${name}`); }
      s.name = name; s.opening = open; s.overlapDays = ovd;
      S.step = 3; return render();
    }
    if (S.step === 3) {
      const list = parsePeople(S.people, E.employeeTarget(c, { profile: {} }, st.week).value / 60);
      if (!list.length) throw new Error('Scrivi almeno una persona (una per riga).');
      (S.pids || []).forEach(id => { c.employees = c.employees.filter(x => x.id !== id); });
      S.pids = []; const base = S.base !== undefined ? S.base : (S.storeId || '');
      list.forEach(p => {
        let n = c.employees.length + 1, code; do { code = 'P' + String(n++).padStart(3, '0'); } while (c.employees.some(x => x.code === code));
        const id = newId(); S.pids.push(id);
        c.employees.push({ id, code, firstName: p.first, lastName: p.last, baseStoreId: base || null, role: '', active: true, profile: { defaultTarget: p.own ? hoursToMin(p.hours) : null, templateIds: null }, availability: {}, weeks: {},
          limits: { maxDays: { enabled: false, value: 6 }, minRestMinutes: { enabled: false, value: 660 }, maxConsecutiveDays: { enabled: false, value: 6 } } });
      });
      audit(`Persone aggiunte: ${list.length}`);
      S.step = 4; return render();
    }
    const p = RULE_PRESETS[S.profile || 'consigliata']; applyRules(c, p.v); audit(`Regole dei turni: profilo «${p.label}»`);
    st.setup = null; st.view = 'plan'; render(); toast('Tutto pronto. Premi «Genera proposta» per la prima settimana.');
  } catch (ex) { err(ex.message); }
}
/** Scheda «Per iniziare» in Turni: cosa resta da fare, con un collegamento per ogni voce. Si chiude con la X. */
function startCard() {
  const c = co();
  if (!isAdmin() || staffMode() || st.preview || c.settings.onboardingDismissed || (c.settings.isTest)) return '';
  const plans = Object.values(c.plans || {});
  const steps = [
    ['Un negozio con i suoi orari', c.stores.some(x => x.active !== false), 'stores', 'Aggiungi il negozio'],
    ['Almeno due persone, con le loro ore', c.employees.filter(x => x.active !== false).length >= 2, 'people', 'Aggiungi le persone'],
    ['Preparare la prima settimana', plans.some(p => p.shifts && p.shifts.length), 'plan', 'Genera una proposta'],
    ['Pubblicare il primo mese', plans.some(p => p.status === 'pubblicato' || (p.versions || []).some(v => v.state === 'pubblicato')), 'plan', 'Pubblica…'],
    ['Dare l\'accesso alle colleghe', c.employees.some(x => x.email), 'people', 'Scrivi le email']
  ];
  const left = steps.filter(x => !x[1]).length;
  if (!left) return '';
  return `<section class="band startcard"><div class="page"><div class="card" style="position:relative"><button type="button" class="linklike" id="startX" style="position:absolute;right:10px;top:8px" aria-label="Nascondi questa scheda">Nascondi</button>
    <h2 style="margin:0 0 4px">Per iniziare</h2><p class="note" style="margin:0 0 8px">${left === steps.length ? 'Cinque passi per avere i primi turni.' : `Ancora ${left} ${left === 1 ? 'passo' : 'passi'}.`}
    <button type="button" class="linklike" id="startSetup">Avvia la configurazione guidata</button></p>
    <ul class="checklist">${steps.map(([t, ok, v, go]) => `<li class="${ok ? 'ok' : ''}"><span aria-hidden="true">${ok ? '✓' : '○'}</span><span>${esc(t)}</span>${ok ? '' : `<button type="button" class="linklike" data-goto="${v}">${esc(go)} →</button>`}</li>`).join('')}</ul></div></div></section>`;
}

function viewSettings() {
  const c = co(), adm = isAdmin(), cfg = E.validateConfig(c), days = [0, 1, 2, 3, 4, 5, 6];
  const used = id => Object.values(c.plans).some(p => p.versions.length && p.shifts.some(s => s.templateId === id));
  return `<section class="band"><div class="page"><div class="intro"><h1>Impostazioni</h1><p class="note">${esc(c.legalName)} · fuso ${esc(c.timezone)} · ${adm ? 'Sei amministratore di questa azienda.' : 'Sei pianificatore: le impostazioni sono in sola lettura' + (cloud ? ', e il server lo verifica.' : '.')}</p></div>
  ${cfg.length ? `<ul class="issues">${cfg.map(i => `<li class="${i.level}"><b>${i.level}</b> ${esc(i.msg)}</li>`).join('')}</ul>` : ''}
  <div class="panel"><h2>Catalogo fasce</h2><div class="scroll"><table><thead><tr><th>Nome</th><th>Orario</th><th>Durata</th><th>Tipo</th><th>Stato</th><th></th></tr></thead><tbody>
  ${c.templates.map(t => `<tr><td>${esc(t.name)}</td><td class="num">${E.fmtRange(t.start, t.end)}</td><td>${E.hours(t.end - t.start)}</td><td>${{ standard: 'Standard', overlap: 'Compresenza', custom: 'Personalizzata' }[t.type]}</td><td>${t.enabled ? 'Abilitata' : 'Disattivata'}${t.enabledBy ? `<span class="inh">da ${esc(t.enabledBy)}, ${esc(t.enabledAt)}</span>` : ''}</td><td><button data-toggle="${t.id}"${adm ? '' : ' disabled'}>${t.enabled ? 'Disattiva' : 'Riattiva'}</button>${used(t.id) ? '' : ` <button data-del="${t.id}"${adm ? '' : ' disabled'}>Elimina</button>`}</td></tr>`).join('')}
  </tbody></table></div>
  <div class="row" style="margin-top:12px"><input type="text" id="tn" aria-label="Nome fascia" placeholder="Nome" ${adm ? '' : 'disabled'}><input type="time" id="ts" aria-label="Inizio" value="08:00" ${adm ? '' : 'disabled'}><input type="time" id="te" aria-label="Fine" value="14:00" ${adm ? '' : 'disabled'}><select id="tt" aria-label="Tipo" ${adm ? '' : 'disabled'}><option value="standard">Standard</option><option value="overlap">Compresenza</option><option value="custom">Personalizzata</option></select><button id="tadd" ${adm ? '' : 'disabled'}>Aggiungi fascia</button></div>
  <p class="note">Una fascia usata in piani pubblicati non si elimina: si disattiva.</p></div>
  ${adm && c.settings.isTest ? `<div class="panel danger-zone"><h2>Azienda di prova: pulizia</h2><p class="note" style="margin-top:0">Questi pulsanti esistono solo nelle aziende di prova. Nell'azienda vera non compaiono e il server li rifiuta.</p>
    <div class="row"><button id="dropdrafts" class="danger">Scarta tutte le bozze</button><button id="wipecal" class="danger">Svuota tutto il calendario</button><button id="delco" class="danger">Elimina questa azienda di prova</button></div></div>` : ''}
  ${!c.settings.isTest && (role() === 'amministratore' || role() === 'pianificatore') && !st.preview ? `<div class="panel"><h2>Bozze</h2><p class="note" style="margin-top:0">Toglie le bozze (di base dalla settimana in corso in poi, oppure tutte): dove c'era una versione pubblicata si torna a quella. Lo stesso pulsante è anche in Turni.</p>
    <div class="row"><button id="dropdrafts" class="danger">Scarta tutte le bozze</button></div></div>` : ''}
  ${adm && !c.settings.isTest ? `<div class="panel danger-zone"><h2>Svuota tutto il calendario</h2><p class="note" style="margin-top:0">Toglie tutti i turni di tutte le settimane, anche quelli già pubblicati (i dipendenti non li vedranno più), e le ore accettate una tantum. Negozi, persone e impostazioni restano. Solo per gli amministratori; per confermare si scrive il nome dell'azienda. Per provare, meglio una copia di prova qui sotto.</p>
    <div class="row"><button id="wipecal" class="danger">Svuota tutto il calendario</button></div></div>` : ''}
  ${adm && !c.settings.isTest ? `<div class="panel"><h2>Azienda di prova</h2><p class="note" style="margin-top:0">Crea una copia di «${esc(c.name)}» con le stesse impostazioni, fasce, negozi e persone, per provare senza toccare i dati veri. Gli accessi copiati sono solo quelli degli amministratori: altre persone le inviti dalla loro scheda nella copia.</p>
    <div class="row"><label><input type="checkbox" id="cpsh"> Copia anche i turni (come bozze)</label><button id="mkcopy" class="pri">Crea copia di prova</button></div></div>` : ''}
  <div class="panel rules"><h2>Regole dei turni</h2>
    <p class="note" style="margin-top:0">Guidano la generazione automatica. Puoi sempre correggere i turni a mano. Quando cambi una regola vedi subito l'effetto sulla settimana aperta e puoi annullare.</p>
    ${st.rulePv ? `<div class="rulepv" role="status"><span>${st.rulePv.html}</span>${adm ? '<button type="button" class="linklike" id="rulepvUndo">Annulla</button>' : ''}</div>` : ''}
    <div class="row"><label>Profilo <select id="rprof"${adm ? '' : ' disabled'}>${Object.entries(RULE_PRESETS).map(([k, p]) => `<option value="${k}"${presetKey(c) === k ? ' selected' : ''}>${esc(p.label)}</option>`).join('')}${presetKey(c) === 'personalizzato' ? '<option value="personalizzato" selected>Personalizzato</option>' : ''}</select></label>
      <button type="button" id="rreset"${adm ? '' : ' disabled'}>Ripristina consigliate</button></div>
    <p class="note" id="rprofhint">${esc((RULE_PRESETS[presetKey(c)] || { hint: 'Hai scelto le regole una per una.' }).hint)}</p>

    <fieldset class="optset"><legend>Chi copre i turni</legend>
      <label><input type="checkbox" id="ospd"${c.settings.oneShiftPerDay === false ? '' : ' checked'}${adm ? '' : ' disabled'}><span><b>Un solo turno al giorno per persona</b><span class="note"> Niente doppi turni, nemmeno in negozi diversi. L'amministratore può forzarne uno a mano.</span></span></label>
      <label><input type="radio" name="gbase" value="1"${c.settings.generatorBaseStoreOnly === false ? '' : ' checked'}${adm ? '' : ' disabled'}><span><b>Solo nel suo negozio abituale</b><span class="note"> Negli altri negozi la metti tu, a mano: il turno resta bloccato quando rigeneri.</span></span></label>
      <label><input type="radio" name="gbase" value="0"${c.settings.generatorBaseStoreOnly === false ? ' checked' : ''}${adm ? '' : ' disabled'}><span><b>Preferisci il suo negozio, ma può coprire anche altri</b><span class="note"> Il generatore ricorre agli altri negozi solo se serve a coprire un turno. Chi non ha un negozio abituale («jolly») va ovunque.</span></span></label>
      <label><input type="checkbox" id="gext"${c.settings.generatorExtras ? ' checked' : ''}${adm ? '' : ' disabled'}><span><b>Turni extra automatici</b><span class="note"> Aggiunge turni su fasce già coperte per completare le ore. Spento: copre solo i turni richiesti e le ore mancanti sono un avviso.</span></span></label>
    </fieldset>

    <fieldset class="optset"><legend>Equità e riposi</legend>
      <label class="selrow"><span><b>Controllo delle ore</b><span class="note"> Sul mese: una settimana con più o meno ore non è un problema se il totale del mese torna (si vede nella scheda <em>Ore</em> del mese). Sulla settimana: ogni settimana deve avere le sue ore.</span></span>
        <select id="hchk" aria-label="Controllo delle ore"${adm ? '' : ' disabled'}><option value="mese"${c.settings.hoursCheck === 'settimana' ? '' : ' selected'}>Sul mese</option><option value="settimana"${c.settings.hoursCheck === 'settimana' ? ' selected' : ''}>Sulla settimana</option></select></label>
      <label class="selrow"><span><b>Mattine e pomeriggi</b><span class="note"> Nessuno fa solo mattine o solo pomeriggi in una settimana (non vale con un solo turno o con disponibilità in una sola parte del giorno).</span></span>
        <select id="altl" aria-label="Alternanza mattina e pomeriggio"${adm ? '' : ' disabled'}>${[['avviso', 'Avviso (non blocca)'], ['bloccante', 'Obbligatoria (blocca la pubblicazione)'], ['off', 'Disattivata']].map(([k, v]) => `<option value="${k}"${((c.settings.alternation || {}).level || 'avviso') === k ? ' selected' : ''}>${v}</option>`).join('')}</select></label>
      <label><input type="checkbox" id="gwk"${c.settings.generatorWeekendRotation ? ' checked' : ''}${adm ? '' : ' disabled'}><span><b>Weekend alternati</b><span class="note"> Chi ha lavorato più sabati e domeniche nelle ultime settimane riposa per primo.</span></span></label>
      <label><input type="checkbox" id="gur"${c.settings.generatorUnitedRests ? ' checked' : ''}${adm ? '' : ' disabled'}><span><b>Riposi di seguito</b><span class="note"> Chi riposa più di un giorno a settimana li ha attaccati (domenica e lunedì contano come di seguito).</span></span></label>
    </fieldset>

    <fieldset class="optset"><legend>Contratto</legend>
    <div class="limbox">${['minRestMinutes', 'maxConsecutiveDays'].map(k => { const l = (c.settings.limits || {})[k] || { enabled: false, value: LIMIT_DEFS[k][2] };
      return limRow(LIMIT_DEFS[k][0], LIMIT_DEFS[k][3], l.enabled, `data-clim="${k}"`, `data-climv="${k}"`, l.value / LIMIT_DEFS[k][1], l.enabled ? 'attivo, rigido' : 'disattivato', !adm); }).join('')}</div>
    <p class="note" style="margin-top:6px">Facoltativi, rigidi se attivi. Valgono per tutte le persone, salvo un limite diverso nella scheda della persona. Non sono consulenza legale: verificare con il consulente del lavoro.</p>
    </fieldset>

    <details class="adv"><summary>Avanzate</summary>
      <div class="row" style="margin-top:8px"><label>Il pomeriggio inizia dalle <input type="time" id="alts" value="${E.fmt((c.settings.alternation || {}).split ?? 720)}"${adm ? '' : ' disabled'}></label></div>
      <p class="note">Un turno è «pomeriggio» se inizia da quest'ora in poi. Serve solo per la regola mattine e pomeriggi.</p>
    </details>
  </div>
  <div class="panel"><h2>Ore settimanali</h2><div class="row"><label>Ore predefinite <input type="number" inputmode="decimal" id="tdefault" min="1" max="60" step="0.5" value="${E.employeeTarget(c, { profile: {} }, st.week).value / 60}" style="width:6em" ${adm ? '' : 'disabled'}></label>
  </div>
    <details class="adv"><summary>Avanzate</summary><div class="row" style="margin-top:8px"><label>Scorciatoie (ore, separate da virgola) <input type="text" id="targets" aria-label="Scorciatoie in ore, separate da virgola" value="${c.settings.allowedTargets.map(v => v / 60).join(', ')}" ${adm ? '' : 'disabled'}></label><button id="tsave2" ${adm ? '' : 'disabled'}>Salva</button></div></details>
    <p class="note">Le ore a settimana di ogni persona sono libere (anche 29 o 34): le predefinite valgono per chi non ha ore sue; le scorciatoie sono i pulsanti rapidi nella scheda. Se con i turni di 6 ore non si arriva esattamente alle ore volute, compare solo un avviso.</p></div>
  <div class="panel"><h2>Orario di apertura predefinito</h2><div class="grid7">${days.map(d => `<label>${E.GIORNI[d].slice(0, 3)}<input type="text" data-dopen="${d}" value="${esc(rangesTxt(c.settings.opening[d]))}" ${adm ? '' : 'disabled'}></label>`).join('')}</div>
  <div class="row" style="margin-top:12px"><label>Persone per fascia <input type="number" min="1" id="spp" value="${c.settings.staffPerSlot}" style="width:5em" ${adm ? '' : 'disabled'}></label></div></div>
  ${cloud ? `<div class="panel"><h2>Utenti</h2><div id="members">${membersHtml()}</div><p class="note">Per dare accesso a qualcuno apri la sua scheda in <b>Persone</b> e scrivi la sua email in «Accesso all'app». Quando si registra con quella email entra da solo, con il ruolo scelto. Chi si registra con un'email che non è in nessuna scheda non vede nulla.</p></div>` : ''}</div></section>`;
}

function membersHtml() {
  if (!st.members) { loadMembers(); return '<p class="note">Caricamento…</p>'; }
  const adm = isAdmin(), c = co(), rl = { amministratore: 'Amministratore', pianificatore: 'Pianificatore', dipendente: 'Dipendente' };
  return `<div class="tblwrap"><table class="members"><thead><tr><th>Email</th><th>Ruolo</th><th></th></tr></thead><tbody>${st.members.map(m => `<tr${m.active ? '' : ' class="inactive"'}><td>${esc(m.email)}</td><td>${rl[m.role] || m.role}${m.employee_id ? ' · ' + esc(empLabel(c, m.employee_id)) : ''}${m.active ? '' : ' (disattivato)'}</td><td>${m.employee_id ? '<span class="note">dalla scheda in Persone</span>' : adm && m.email !== data.user.name ? `${m.role === 'dipendente' ? '' : `<button data-mrole="${esc(m.user_id)}|${m.role === 'amministratore' ? 'pianificatore' : 'amministratore'}">Rendi ${m.role === 'amministratore' ? 'pianificatore' : 'amministratore'}</button> `}<button data-mact="${esc(m.user_id)}|${m.active ? '0' : '1'}">${m.active ? 'Disattiva' : 'Riattiva'}</button>` : ''}</td></tr>`).join('')}</tbody></table></div>`;
}
async function loadMembers() {
  try { st.members = await D.members(st.cid); } catch (err) { st.members = []; setSync(err.message, true); }
  const el = $('#members'); if (el) el.innerHTML = membersHtml();
  const c = co(); document.querySelectorAll('[data-accst]').forEach(n => { const e = c.employees.find(x => x.id === n.dataset.accst); if (e) n.innerHTML = accessStatus(e); });
}

function viewHistory() {
  const c = co();
  const vers = Object.entries(c.plans).flatMap(([w, p]) => p.versions.map(v => ({ w, ...v })));
  return `<section class="band"><div class="page"><div class="intro"><h1>Storico</h1></div><div class="cols"><div class="panel"><h2>Versioni pubblicate</h2>${vers.length ? `<table><thead><tr><th>Settimana</th><th>Versione</th><th>Stato</th><th>Pubblicata</th></tr></thead><tbody>${vers.map(v => `<tr><td>${v.w}</td><td>v${v.n} · ${v.shifts} turni${v.stores ? ' · solo ' + esc(v.stores.map(id => (c.stores.find(s => s.id === id) || {}).name || '?').join(', ')) : ''}</td><td>${v.state}${v.provisional ? ' · provvisoria' : ''}${v.forced ? `<span class="inh">forzata: ${esc(v.forced)}</span>` : ''}</td><td>${esc(v.at)}<span class="inh">${esc(v.by)}</span></td></tr>`).join('')}</tbody></table>` : '<p class="note">Nessuna versione pubblicata.</p>'}</div>
  <div class="panel"><h2>Registro attività</h2><ul class="issues">${c.audit.map(a => `<li><b>${esc(a.at)}</b> ${esc(a.action)}<span class="act">${esc(a.by)} · azienda ${esc(c.code)}</span></li>`).join('') || '<li>Vuoto.</li>'}</ul>
  <h2 style="margin-top:18px">Eccezioni della settimana</h2><ul class="issues">${c.authorizations.map(a => `<li${a.status === 'approvata' ? ' class="avviso"' : ' class="info"'}><b>${esc(a.weekKey)}${a.status === 'revocata' ? ' · revocata' : ''}</b> ${esc(a.empName)}: ${E.hours(a.targetMinutes)} — «${esc(a.reason)}»<span class="act">${esc(a.by)}, ${esc(a.at)}${a.templateIds.length ? '; fasce: ' + esc(a.templateIds.map(id => (c.templates.find(t => t.id === id) || {}).name).join(', ')) : ''}</span>${a.status === 'approvata' && isAdmin() ? `<button type="button" class="accept" data-revoke="${esc(a.id)}">Revoca</button>` : ''}</li>`).join('') || '<li>Nessuna.</li>'}</ul></div></div></div></section>`;
}

