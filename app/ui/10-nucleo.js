const LOGO = `<svg viewBox="0 0 64 64" aria-hidden="true"><rect width="64" height="64" rx="16" fill="#4338ca"/><rect x="13" y="17" width="38" height="32" rx="6" fill="#fff"/><rect x="13" y="17" width="38" height="8" rx="4" fill="#c7c2ff"/><rect x="18" y="30" width="8" height="6" rx="2" fill="#4338ca"/><rect x="28" y="30" width="8" height="6" rx="2" fill="#f0c43a"/><rect x="38" y="30" width="8" height="6" rx="2" fill="#4338ca"/><rect x="18" y="39" width="8" height="6" rx="2" fill="#4338ca"/><rect x="28" y="39" width="8" height="6" rx="2" fill="#c7c2ff"/></svg>`;
const E = window.TurnoEngine, D = window.TurnoData, cfg = window.TurnoConfig || {};
const wantsCloud = !!cfg.supabaseUrl, cloud = wantsCloud && !!window.supabase && !!D;
const pad = n => String(n).padStart(2, '0');
const today = () => { const d = new Date(); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); };
const newId = () => (crypto.randomUUID ? crypto.randomUUID() : 'id' + Date.now().toString(36) + Math.random().toString(36).slice(2));
let data = cloud ? { user: { name: '', memberships: {} }, list: [], companies: [] } : window.TurnoDemo.build();
const st = { cid: cloud ? '' : 'az-a', view: 'plan', week: cloud ? E.weekStartOf(today(), 0) : '2026-12-14', store: '', pubError: null, members: null, month: '', preview: null, hl: '', rest: true };
const $ = s => document.querySelector(s);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const co = () => data.companies.find(c => c.id === st.cid);
const role = () => data.user.memberships[st.cid];
const isAdmin = () => role() === 'amministratore' && !st.preview;
const now = () => { const d = new Date(); return d.toLocaleDateString('it-IT') + ' ' + d.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' }); };
const audit = (action) => co().audit.unshift({ at: now(), by: data.user.name + ' (' + role() + ')', action, _new: true });
let saveTimer = null;
function setSync(txt, err) { const el = $('#sync'); if (el) { el.textContent = txt; el.classList.toggle('err', !!err); } }
function persist() {
  if (!cloud || !co() || co().readOnly) return;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    const c = co(); setSync('Salvataggio…');
    D.save(c).then(() => { setSync('Salvato'); if (st.accessDirty) { st.accessDirty = false; refreshAccess(); } }).catch(err => setSync('Non salvato: ' + err.message, true));
  }, 500);
}
const say = t => { $('#live').textContent = t; };
const dlabel = d => E.GIORNI[E.dow(d)].slice(0, 3) + ' ' + Number(d.slice(8)) ;
const weekRange = (a, b) => { const f = (d, o) => new Date(d + 'T12:00:00').toLocaleDateString('it-IT', o); return 'dal ' + (a.slice(5, 7) === b.slice(5, 7) ? f(a, { day: 'numeric' }) : f(a, { day: 'numeric', month: 'long' })) + ' al ' + f(b, { day: 'numeric', month: 'long', year: 'numeric' }); };
const longDate = d => new Date(d + 'T12:00:00').toLocaleDateString('it-IT', { weekday: 'long', day: 'numeric', month: 'long' });
const rangesTxt = r => !r ? '' : r.length ? r.map(x => E.fmtRange(x[0], x[1])).join(', ') : 'chiuso';
function parseRanges(txt) {
  const t = txt.trim().toLowerCase();
  if (!t) return null;
  if (t === 'chiuso' || t === 'no') return [];
  return t.split(',').map(p => { const [a, b] = p.split(/[–-]/).map(x => E.toMin(x.trim())); if (b <= a) throw new Error('Intervallo non valido: ' + p); return [a, b]; });
}

