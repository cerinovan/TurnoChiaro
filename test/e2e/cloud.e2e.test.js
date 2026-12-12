const test = require('node:test'), assert = require('node:assert/strict');
const { setup, cloud, newCompany, text } = require('./helpers');
let env; test.before(async () => { env = await setup(); }); test.after(() => env.close());

test('primo accesso: configurazione guidata in 4 passi, scheda «Per iniziare» e profilo scelto', async () => {
  const { page, errors } = await cloud(env, { phone: true });
  await newCompany(page, 'Bottega Nuova');
  assert.equal(await text(page, '.steps li.on'), '2Negozio');
  assert.equal(await page.locator('#nav').isHidden(), true, 'durante la configurazione non c\'è la navigazione');
  await page.click('#wnext'); assert.match(await text(page, '#werr'), /nome del negozio/);
  await page.fill('#wsn', 'Centro'); await page.fill('[data-wopen="0"]', '09:00-20:00'); await page.click('#wcopy'); await page.fill('[data-wopen="6"]', 'chiuso');
  await page.check('[data-wov="5"]'); await page.click('#wnext'); await page.waitForSelector('#wpp');
  await page.fill('#wpp', 'Anna Rossi 30\nMarco Verdi, 24 ore\nGiulia De Luca\n  \nSofia 36');
  assert.match(await text(page, '#wpprev'), /4 persone.*Giulia De Luca · 24 ore \(predefinite\)/);
  await page.click('#wnext'); await page.waitForSelector('input[name=wprof]');
  await page.check('input[name=wprof][value=equa]'); await page.click('#wnext'); await page.waitForTimeout(300);
  assert.match(await text(page, '.startcard h2'), /Per iniziare/);
  assert.equal(await page.locator('.checklist li.ok').count(), 2);
  await page.click('#nav [data-v=people]'); await page.waitForTimeout(150);
  assert.equal(await page.locator('#psel option').count(), 4);
  await page.click('#nav [data-v=settings]'); await page.waitForTimeout(150);
  assert.match(await text(page, '#rprof option:checked'), /Equa/);
  assert.deepEqual(errors, []);
});

test('«Guarda prima un esempio» crea un\'azienda di prova già riempita', async () => {
  const { page } = await cloud(env);
  await page.fill('#ae', 'a@example.com'); await page.fill('#ap', 'password123'); await page.click('button[type=submit]'); await page.waitForSelector('#newCo');
  await page.click('#mkexample'); await page.waitForTimeout(2500);
  assert.match(await page.evaluate(() => [...document.querySelectorAll('#company option')].map(o => o.textContent).join('|')), /Azienda di esempio/);
  assert.equal(await page.isVisible('#tb'), true, 'fascia «Azienda di prova»');
  await page.click('#nav [data-v=people]'); await page.waitForTimeout(150);
  assert.equal(await page.locator('#psel option').count(), 7);
});

test('richieste di ferie (servizio dati): approvazione con avviso di turni già presenti, lettura avvisi, eliminazione', async () => {
  const { page, errors } = await cloud(env);
  await newCompany(page); await page.click('#wskip');
  await page.click('#nav [data-v=stores]'); await page.waitForSelector('#sadd'); await page.fill('#sn', 'Centro'); await page.click('#sadd'); await page.waitForTimeout(150);
  await page.click('#nav [data-v=people]'); await page.click('#pnew'); await page.fill('#pf', 'Katia'); await page.fill('#pl', 'X'); await page.click('#padd'); await page.waitForTimeout(2000);
  await page.evaluate(async () => { const D = window.TurnoData, ms = await D.memberships(), cid = ms[0].companyId, c = await D.loadCompany(cid);
    await D.requestLeave(cid, { empId: c.employees[0].id, from: '2027-01-10', to: '2027-01-14', kind: 'ferie', note: 'Mare' });
    await D._seedNotif({ id: 'n1', cid, kind: 'richiesta-nuova', title: 'Nuova richiesta', body: 'Katia X chiede ferie.', ref: {}, at: 'ora', ts: '2026-12-12', read: false }); });
  await page.click('#nav [data-v=plan]');
  await page.evaluate(() => { Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true }); document.dispatchEvent(new Event('visibilitychange')); });
  await page.waitForTimeout(600);
  assert.equal(await text(page, '#bellN'), '1'); assert.equal(await text(page, '#nav [data-v=requests] .nb'), '1');
  await page.click('#nav [data-v=requests]'); await page.waitForTimeout(150);
  await page.click('[data-lvok]'); await page.waitForTimeout(300);
  assert.match(await text(page, '#toast'), /ha già 2 turni/);
  await page.click('[data-lvdel]'); await page.waitForSelector('#cfOk'); await page.click('#cfOk'); await page.waitForTimeout(250);
  assert.equal(await page.evaluate(() => window.__calls.includes('deleteLeave')), true);
  await page.click('#bell'); await page.waitForSelector('.notifs'); await page.click('[data-nid]'); await page.waitForTimeout(250);
  assert.equal(await page.evaluate(() => window.__calls.includes('markRead')), true);
  assert.deepEqual(errors, []);
});

test('notifiche sul telefono: attivazione, prova e disattivazione; apertura da ?go=', async () => {
  const { page, errors } = await cloud(env);
  await newCompany(page); await page.click('#wskip'); await page.waitForTimeout(300);
  await page.click('#nav [data-v=requests]'); await page.waitForTimeout(300);
  assert.equal(await page.locator('.pushbar').count(), 1);
  await page.click('#pushOn'); await page.waitForTimeout(500);
  assert.equal(await page.locator('.pushbar').count(), 0);
  assert.equal(await page.evaluate(() => window.__subKey), 65, 'chiave pubblica di 65 byte');
  assert.ok(await page.evaluate(() => window.__calls.some(x => x.startsWith('savePush:'))));
  await page.click('#bell'); await page.waitForSelector('.pushbox');
  assert.match(await text(page, '#pushbox'), /Notifiche attive/);
  await page.click('#pushTest'); await page.waitForTimeout(250); assert.ok(await page.evaluate(() => window.__calls.includes('pushTest')));
  await page.click('#pushOff'); await page.waitForTimeout(250);
  assert.match(await text(page, '#pushbox'), /Attiva le notifiche/);
  await page.keyboard.press('Escape');
  await page.goto(env.url + '?go=requests'); await page.waitForTimeout(800);
  assert.equal(await page.evaluate(() => document.querySelector('#nav [aria-current]').dataset.v), 'requests');
  assert.deepEqual(errors, []);
});
