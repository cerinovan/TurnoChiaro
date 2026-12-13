// ---------- Il mese: schermata di partenza, con i passi da fare e il loro stato ----------
/** Stato di ogni passo del mese: ok, warn (da sistemare), bad (errori), todo (non ancora). Ognuno porta alla schermata giusta. */
function monthSteps(m) {
  const c = co(), L = ledgerData(); if (!L) loadLedger();
  const sheet = E.monthSheet(c, m, L || undefined), chk = monthCheck(m, ''), name = monthName(m), td = today();
  const names = a => a.length > 3 ? a.slice(0, 3).join(', ') + ' e altri ' + (a.length - 3) : a.join(', ');
  const noBudget = sheet.stores.filter(r => r.budget == null), badP = sheet.people.filter(p => p.diff !== 0), badS = sheet.stores.filter(r => r.budget != null && r.planned !== r.budget);
  const firstBad = (chk.weeks.find(x => x.issues.some(i => i.level === 'bloccante')) || chk.weeks[0] || {}).w;
  const [pk, pl] = pubState(chk), ended = chk.to < td, closed = !!sheet.closed;
  const steps = [];
  steps.push({ key: 'budget', title: 'Monte ore dei negozi', st: !sheet.stores.length ? 'todo' : noBudget.length ? 'warn' : 'ok',
    text: !sheet.stores.length ? 'Non ci sono negozi attivi.' : noBudget.length ? `Mancano: ${names(noBudget.map(r => r.name))}. Il monte ore lo dà l'azienda: scrivilo per ogni negozio.` : `Scritto per tutti i negozi (${sheet.stores.length}).`,
    btn: `<button type="button" class="pri" data-gohours="${m}">${noBudget.length ? 'Scrivi i monte ore' : 'Vedi i monte ore'}</button>` });
  steps.push({ key: 'bozza', title: 'Bozza dei turni e compresenze', st: chk.errs.length ? 'bad' : chk.gaps.length ? 'warn' : 'ok',
    text: chk.errs.length ? `${chk.errs.length} ${chk.errs.length === 1 ? 'errore' : 'errori'} da correggere` + (chk.gaps.length ? ` e ${chk.gaps.length} da sistemare.` : '.') : chk.gaps.length ? `${chk.gaps.length} turni o ore da sistemare in ${name}. Nei giorni di compresenza tocca «Serve compresenza», poi «Genera proposta».` : `Tutti i turni di ${name} sono coperti.`,
    btn: `<button type="button" data-wkgo="${firstBad || chk.weeks[0].w}">${chk.gaps.length || chk.errs.length ? 'Apri la prima settimana da sistemare' : 'Apri le settimane'}</button>` });
  steps.push({ key: 'ore', title: 'Ore delle persone e proroghe', st: badP.length || badS.length ? 'warn' : 'ok',
    text: badP.length ? `${badP.length} ${badP.length === 1 ? 'persona non torna' : 'persone non tornano'}: ${names(badP.map(p => `${p.name} ${p.diff < 0 ? 'mancano ' + hh(-p.diff) : hh(p.diff) + ' in più'}`))}.` : badS.length ? `${badS.length} ${badS.length === 1 ? 'negozio non torna' : 'negozi non tornano'} con il monte ore.` : 'Il conto torna per tutti.',
    btn: `<button type="button" data-gohours="${m}">Apri le ore</button>` });
  steps.push({ key: 'pub', title: 'Pubblicazione', st: pk === 'pubblicato' ? 'ok' : pk === 'completare' ? 'warn' : chk.errs.length ? 'bad' : 'todo',
    text: pk === 'pubblicato' ? `${name} è pubblicato: le colleghe vedono i turni.` : pk === 'completare' ? `${name} è pubblicato ma da completare: le colleghe vedono un avviso «orari provvisori».` : `${name} è in bozza: le colleghe non vedono ancora i turni.`,
    btn: pk === 'pubblicato' ? '<button type="button" class="pri" disabled>Pubblicato</button>' : `<button type="button" class="pri" data-pub="${m}|" aria-haspopup="dialog">Pubblica…</button>` });
  steps.push({ key: 'close', title: 'Chiusura del mese', st: closed ? 'ok' : ended ? 'warn' : 'todo',
    text: closed ? 'Chiuso: gli extra e i recuperi sono nel saldo di ognuno.' : ended ? `${name} è finito: se il conto torna, chiudilo così extra e recuperi vanno nel saldo.` : `Si chiude a fine mese (dal ${Number(chk.to.slice(8))}/${Number(chk.to.slice(5, 7))}): extra e recuperi vanno nel saldo ore.`,
    btn: closed ? (isAdmin() ? `<button type="button" data-reopenm="${m}">Riapri il mese</button>` : '') : `<button type="button"${ended ? ' class="pri"' : ''} data-closem="${m}">Chiudi il mese</button>` });
  return steps;
}
function viewSteps() {
  const c = co(), m = st.month, [y, mo] = m.split('-').map(Number), canEdit = !staffMode() && c.status === 'attiva';
  const title = new Date(Date.UTC(y, mo - 1, 15)).toLocaleDateString('it-IT', { month: 'long', year: 'numeric', timeZone: 'UTC' });
  if (!c.stores.some(s => s.active !== false) || !c.employees.some(e => e.active !== false)) return viewPlan();
  const steps = monthSteps(m), next = steps.find(s => s.st !== 'ok' && s.key !== 'close') || steps.find(s => s.st !== 'ok');
  const lbl = { ok: 'Fatto', warn: 'Da sistemare', bad: 'Errori', todo: 'Da fare' };
  const done = steps.filter(s => s.st === 'ok').length;
  return `<div class="band toolbar noprint"><div class="page"><div class="row">${monthTabs()}
      <div class="week"><button id="mprev" aria-label="Mese precedente">‹</button><strong class="cap">${esc(title)}</strong><button id="mnext" aria-label="Mese successivo">›</button></div></div></div></div>
    <div class="band" style="padding-top:0"><div class="page"><section aria-labelledby="tstp"><h1 id="tstp" style="font-size:clamp(22px,3.2vw,30px)">I passi di ${esc(title)}</h1>
      <p class="note" role="status">${done} su ${steps.length} fatti${next ? ` · prossimo: <b>${esc(next.title)}</b>` : ' · tutto a posto ✓'}</p>
      <ol class="psteps">${steps.map((s, i) => `<li class="pstep ${s.st}${next && next.key === s.key ? ' next' : ''}"><span class="pn" aria-hidden="true">${s.st === 'ok' ? '✓' : i + 1}</span>
        <div class="pbd"><div class="row" style="justify-content:space-between;align-items:center"><h2>${esc(s.title)}</h2><span class="pill ${s.st}">${lbl[s.st]}</span></div>
        <p>${s.text}</p>${canEdit && s.btn ? `<div class="row">${s.btn}</div>` : ''}</div></li>`).join('')}</ol>${canEdit ? importCard(m) : ''}</section></div></div>`;
}
