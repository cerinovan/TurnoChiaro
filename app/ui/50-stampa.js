// ---------- Stampa e PDF del mese ----------
// Le note in fondo al calendario (legenda dei riposi, monte ore una tantum, orari provvisori) si possono togliere dalla stampa e dal PDF.
const NOTES_KEY = 'turnochiaro.noteStampa';
const notesOn = () => { try { return localStorage.getItem(NOTES_KEY) !== 'no'; } catch { return true; } };
// Sul computer «Stampa» apre la stampa del browser. Su telefono e tablet window.print() non è affidabile
// (su iPhone non funziona nell'app installata sulla schermata Home): si crea un PDF su un solo foglio A4 orizzontale
// e lo si condivide (da lì: Stampa, Salva su File, WhatsApp, e-mail…). Il pulsante «PDF» fa lo stesso su qualunque dispositivo.
const isTouchDevice = () => { try { return matchMedia('(pointer:coarse)').matches || /iPhone|iPad|iPod|Android/i.test(navigator.userAgent); } catch { return false; } };
/** Legge il calendario del mese già disegnato e lo trasforma nei dati per il PDF. */
function scrapeMonth() {
  const root = $('.card.month'); if (!root) return null;
  const t = el => (el ? el.textContent.replace(/\s+/g, ' ').trim() : '');
  const v = (el, name) => (el.style.getPropertyValue(name) || '').trim();
  const nm = el => { const x = t(el); return el && getComputedStyle(el).textTransform === 'uppercase' ? x.toUpperCase() : x; };
  const lbl = el => { const x = t(el); return getComputedStyle(el).textTransform === 'uppercase' ? x.toUpperCase() : x; };
  return {
    title: t(root.querySelector('.mhead h1')), sub: t(root.querySelector('.mhead .note')),
    legend: [...root.querySelectorAll('.legend .lg')].map(e => ({ name: lbl(e).replace(/\s*[\d.,]+h\*?$/, ''), hours: t(e.querySelector('b')), pc: v(e, '--pc'), pd: v(e, '--pd'), dim: e.classList.contains('dim') })),
    head: [...root.querySelectorAll('.mgrid thead th .lgday')].map(e => t(e)).slice(0, 7),
    rows: [...root.querySelectorAll('.mgrid tbody tr')].map(tr => ({
      wn: t(tr.querySelector('th.wn')).replace(t(tr.querySelector('th.wn small')), '').trim(), wnNote: t(tr.querySelector('th.wn small')),
      cells: [...tr.querySelectorAll('td')].map(td => ({
        day: t(td.querySelector('.dn')), out: td.classList.contains('out'), shut: td.classList.contains('shut'), closed: t(td.querySelector('.closed')),
        why: [...td.querySelectorAll('.why')].map(t),
        marks: [...td.querySelectorAll('.mk:not(.rest)')].map(k => ({ text: [t(k.querySelector('em')), t(k.querySelector('b')), nm(k.querySelector('.nm'))].filter(Boolean).join(' '), pc: v(k, '--pc'), pd: v(k, '--pd'), ex: k.classList.contains('ex'), dim: k.classList.contains('dim'), me: k.classList.contains('me') })),
        rests: [...td.querySelectorAll('.mk.rest')].map(k => ({ text: (k.dataset.lbl || 'R') + ' ' + nm(k.querySelector('.nm')), pd: v(k, '--pd'), dim: k.classList.contains('dim') }))
      }))
    })),
    notes: root.classList.contains('nonotes') ? [] : [...root.querySelectorAll('.mfoot')].map(t)
  };
}
/** PDF del mese: lo condivide (telefono) o lo scarica. */
async function monthToPdf() {
  const m = scrapeMonth(); if (!m || !window.TurnoPdf) return toast('PDF non disponibile.', null, true);
  const bytes = TurnoPdf.monthPdf(m), name = 'turni-' + (st.month || 'mese') + '.pdf';
  const file = new File([bytes], name, { type: 'application/pdf' });
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file], title: m.title }); return; }
    catch (err) { if (err && err.name === 'AbortError') return; /* altrimenti si scarica */ }
  }
  const url = URL.createObjectURL(file), a = document.createElement('a');
  a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
  toast('PDF pronto: aprilo e stampalo o condividilo dal tuo telefono.');
}
function printMonth(forcePdf) {
  if (forcePdf || isTouchDevice()) return monthToPdf().catch(err => toast('PDF non riuscito: ' + err.message, null, true));
  fitPrint(); print();
}
// Area stampabile di un A4 orizzontale con margini di 8 mm, in pixel CSS (96 per pollice), con un piccolo margine.
const PRINT_W = 1055, PRINT_H = 718;
function fitPrint() {
  const m = $('.card.month'); if (!m) return;
  document.body.classList.add('printfit'); m.style.zoom = '';
  const z = Math.min(1, PRINT_H / m.scrollHeight, PRINT_W / m.scrollWidth);
  m.style.zoom = z < 1 ? String(Math.floor(z * 1000) / 1000) : '';
}
function unfitPrint() { document.body.classList.remove('printfit'); const m = $('.card.month'); if (m) m.style.zoom = ''; }
addEventListener('beforeprint', fitPrint);
addEventListener('afterprint', unfitPrint);
const LIMIT_DEFS = { maxDays: ['Giorni di lavoro max a settimana', 1, 6, 'giorni'], minRestMinutes: ['Riposo minimo tra due turni', 60, 660, 'ore'], maxConsecutiveDays: ['Giorni di fila max', 1, 6, 'giorni'] };
/** Una riga di limite: sopra il nome con la casella, a destra il valore con l'unità, sotto lo stato. */
function limRow(label, unit, checked, chkAttr, valAttr, value, note, dis) {
  return `<div class="limrow"><label class="lk"><input type="checkbox" ${chkAttr}${checked ? ' checked' : ''}${dis ? ' disabled' : ''}><span>${label}</span></label>
    <span class="lv"><input type="number" min="0" inputmode="decimal" ${valAttr} value="${value}" aria-label="${esc(label)} (${unit})"${dis ? ' disabled' : ''}><span class="unit">${unit}</span></span>
    <span class="note ln">${note}</span></div>`;
}
