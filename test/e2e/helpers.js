// Prove dell'interfaccia nel browser (Playwright). Si eseguono con `npm run test:e2e` (costruisce dist/ e avvia un server locale).
// Due modi: «demo» (l'app così com'è, con dati di esempio) e «cloud» (con un finto servizio dati al posto di Supabase: test/e2e/fake-data.js).
const http = require('node:http'), fs = require('node:fs'), path = require('node:path');
const { chromium, devices } = require('playwright');
const DIST = path.join(__dirname, '..', '..', 'dist');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png' };

function serve() {
  return new Promise(res => {
    const srv = http.createServer((req, rsp) => {
      const f = path.join(DIST, decodeURIComponent(req.url.split('?')[0]).replace(/\/$/, '/index.html'));
      if (!f.startsWith(DIST) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { rsp.writeHead(404); return rsp.end(); }
      rsp.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(rsp);
    }).listen(0, '127.0.0.1', () => res({ srv, url: `http://127.0.0.1:${srv.address().port}/` }));
  });
}
async function setup() {
  const { srv, url } = await serve(), browser = await chromium.launch();
  return { url, browser, async close() { await browser.close(); srv.close(); } };
}
const PHONE = devices['iPhone 13'];
/** Pagina «demo»: l'app con i dati di esempio. */
/** `start: 'plan'` (di base) porta ai Turni; `start: 'month'` lascia la schermata di partenza (i passi del mese). */
async function demo(env, { phone = false, size = { width: 1280, height: 1000 }, start = 'plan', allStores = true } = {}) {
  const ctx = await env.browser.newContext(phone ? { ...PHONE } : { viewport: size });
  const page = await ctx.newPage(), errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.route(/cdn\.jsdelivr\.net/, r => r.fulfill({ contentType: 'text/javascript', body: 'window.supabase={createClient(){return {}}};' }));
  await page.goto(env.url); await page.waitForSelector('.psteps, #gen');
  await page.evaluate(() => { const x = document.querySelector('#startX'); if (x) x.click(); });
  // L'utente della demo è anche una persona di Centro: l'app parte con il filtro su Centro. Di base le prove lo tolgono.
  if (allStores || start === 'plan') { await page.click('[data-v="plan"]'); await page.waitForSelector('#gen'); if (allStores && await page.locator('#fstore').count()) await page.selectOption('#fstore', ''); }
  if (start === 'month' && allStores) { await page.click('[data-v="month"]'); await page.waitForSelector('.psteps'); }
  return { page, ctx, errors };
}
/** Pagina «cloud»: con il finto servizio dati (nessun account: si registra davvero un nuovo utente di prova). */
async function cloud(env, { phone = false } = {}) {
  const ctx = await env.browser.newContext(phone ? { ...PHONE } : { viewport: { width: 1280, height: 1000 } });
  const page = await ctx.newPage(), errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.route(/cdn\.jsdelivr\.net/, r => r.fulfill({ contentType: 'text/javascript', body: 'window.supabase={createClient(){return {}}};' }));
  await page.route('**/config.js', r => r.fulfill({ contentType: 'text/javascript', body: "window.TurnoConfig={supabaseUrl:'https://x.supabase.co',supabaseAnonKey:'k'};" }));
  await page.route('**/data.js', r => r.fulfill({ contentType: 'text/javascript', body: fs.readFileSync(path.join(__dirname, 'fake-data.js'), 'utf8') }));
  await page.addInitScript(() => {   // notifiche sul telefono simulate
    let sub = null; const reg = { pushManager: { getSubscription: async () => sub, subscribe: async o => { window.__subKey = o.applicationServerKey.length; sub = { endpoint: 'https://push.example.com/x/1', toJSON() { return { endpoint: this.endpoint, keys: { p256dh: 'p'.repeat(87), auth: 'a'.repeat(22) } }; }, unsubscribe: async () => { sub = null; return true; } }; return sub; } } };
    Object.defineProperty(navigator, 'serviceWorker', { value: { ready: Promise.resolve(reg), register: () => Promise.resolve(reg), addEventListener() {} }, configurable: true });
    window.PushManager = function () {}; window.Notification = { permission: 'default', requestPermission: async () => { window.Notification.permission = 'granted'; return 'granted'; } };
  });
  await page.goto(env.url); await page.evaluate(() => sessionStorage.clear()); await page.reload(); await page.waitForSelector('#authF');
  return { page, ctx, errors };
}
/** Registra un utente nel finto servizio e crea l'azienda «nome». */
async function newCompany(page, name = 'Bottega Nuova') {
  await page.fill('#ae', 'moglie@example.com'); await page.fill('#ap', 'password123'); await page.click('button[type=submit]');
  await page.waitForSelector('#newCo'); await page.fill('#cn', name); await page.click('#newCo button[type=submit]');
  await page.waitForSelector('#wskip');
}
const text = async (page, sel) => (await page.locator(sel).first().textContent()).replace(/\s+/g, ' ').trim();
module.exports = { setup, demo, cloud, newCompany, text, PHONE };
