// ---------- Notifiche sul telefono (Web Push) ----------
const b64u8 = x => { const pad = '='.repeat((4 - x.length % 4) % 4), raw = atob((x + pad).replace(/-/g, '+').replace(/_/g, '/')); return Uint8Array.from(raw, ch => ch.charCodeAt(0)); };
const iosDev = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const isStandalone = () => navigator.standalone === true || (window.matchMedia && matchMedia('(display-mode: standalone)').matches);
st.push = st.push || { ready: false, supported: false, on: false, perm: 'default' };
const withTimeout = (p, ms) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), ms))]);
async function refreshPush() {
  const sup = cloud && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
  st.push = { ready: true, supported: !!sup, on: false, perm: 'Notification' in window ? Notification.permission : 'denied' };
  if (sup) { try { const reg = await withTimeout(navigator.serviceWorker.ready, 2500); st.push.on = Notification.permission === 'granted' && !!(await reg.pushManager.getSubscription()); } catch (e) { st.push.supported = false; } }
  repaintPush();
}
function repaintPush() { const el = $('#pushbox'); if (el) el.innerHTML = pushBoxInner(); if (['mine', 'requests'].includes(st.view) && !$('#dlg').open) { const bar = $('#pushbarHost'); if (bar) bar.innerHTML = pushBar(); } }
async function enablePush() {
  if (!cloud) throw new Error('Le notifiche si attivano nell\'app vera, non in quella dimostrativa.');
  if (iosDev && !isStandalone()) throw new Error('Sull\'iPhone prima aggiungi l\'app alla schermata Home.');
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') { await refreshPush(); throw new Error('Permesso non dato. Puoi cambiarlo dalle impostazioni del telefono.'); }
  const reg = await withTimeout(navigator.serviceWorker.ready, 5000), key = b64u8(await D.pushKey());
  let sub = await reg.pushManager.getSubscription();
  try { sub = sub || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key }); }
  catch (e) { const old = await reg.pushManager.getSubscription(); if (old) await old.unsubscribe(); sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key }); }
  await D.savePush(sub.toJSON());
  try { localStorage.removeItem('tc-push-no'); } catch (e) { /* non disponibile */ }
  await refreshPush();
}
async function disablePush() {
  const reg = await withTimeout(navigator.serviceWorker.ready, 5000), sub = await reg.pushManager.getSubscription();
  if (sub) { try { await D.removePush(sub.endpoint); } catch (e) { /* il server toglierà l'iscrizione quando non risponde più */ } await sub.unsubscribe(); }
  await refreshPush();
}
function pushBoxInner() {
  const p = st.push; if (!cloud || !p.ready) return '';
  if (iosDev && !isStandalone()) return '<p class="note" style="margin:0"><b>Notifiche sul telefono.</b> Sull\'iPhone vanno attivate dall\'app installata: tocca <b>Condividi</b> → <b>Aggiungi alla schermata Home</b>, apri Turnochiaro da lì e torna qui.</p>';
  if (!p.supported) return '<p class="note" style="margin:0"><b>Notifiche sul telefono.</b> Questo dispositivo o browser non le supporta.</p>';
  if (p.perm === 'denied') return '<p class="note" style="margin:0"><b>Notifiche sul telefono.</b> Sono bloccate: riattivale dalle impostazioni del telefono (Notifiche → Turnochiaro), poi torna qui.</p>';
  if (p.on) return '<p style="margin:0">✓ <b>Notifiche attive</b> su questo dispositivo.</p><div class="row"><button type="button" id="pushTest">Invia una prova</button><button type="button" id="pushOff">Disattiva</button></div>';
  return '<p style="margin:0"><b>Notifiche sul telefono.</b> Ricevi subito un avviso quando cambia il tuo orario o c\'è una risposta.</p><div class="row"><button type="button" class="pri" id="pushOn">Attiva le notifiche</button></div>';
}
/** Invito a vivere le notifiche, in cima a «I miei turni» e «Richieste», finché non sono attive né rifiutate. */
function pushBar() {
  const p = st.push; if (!cloud || st.preview || !p.ready || p.on) return '';
  try { if (localStorage.getItem('tc-push-no')) return ''; } catch (e) { /* non disponibile */ }
  const ios = iosDev && !isStandalone();
  if (!ios && !(p.supported && p.perm === 'default')) return '';
  return `<div class="pushbar" role="region" aria-label="Notifiche"><span><b>Vuoi saperlo subito?</b> ${ios ? 'Per le notifiche sul telefono aggiungi l\'app alla schermata Home: Condividi → Aggiungi alla schermata Home.' : 'Attiva le notifiche per sapere quando cambia il tuo orario o arriva una risposta.'}</span>${ios ? '' : '<button type="button" class="pri" id="pushOn">Attiva</button>'}<button type="button" class="linklike" id="pushLater">Più tardi</button></div>`;
}
/** Apre la pagina indicata da una notifica: ./?go=mine|requests|month&w=AAAA-MM-GG */
function applyGo(search) {
  const q = new URLSearchParams(search || ''), go = q.get('go'), w = q.get('w'), mm = q.get('m');
  if (!go || !co()) return false;
  const ok = ['mine', 'requests', 'month'].includes(go); if (!ok) return false;
  st.view = go; st.preview = null; if (w && /^\d{4}-\d{2}-\d{2}$/.test(w)) { st.week = w; st.month = w.slice(0, 7); }
  if (mm && /^\d{4}-\d{2}$/.test(mm)) st.month = mm;
  try { history.replaceState(null, '', location.pathname); } catch (e) { /* non disponibile */ }
  return true;
}
if ('serviceWorker' in navigator) navigator.serviceWorker.addEventListener('message', e => { if (e.data && e.data.type === 'go') { try { if (applyGo(new URL(e.data.url).search)) render(); loadInbox(); } catch (err) { /* indirizzo non valido */ } } });

