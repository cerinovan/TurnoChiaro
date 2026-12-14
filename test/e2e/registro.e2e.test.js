const test = require('node:test'), assert = require('node:assert/strict');
const { setup, demo, text } = require('./helpers');
let env; test.before(async () => { env = await setup(); }); test.after(() => env.close());
const openOre = async page => { await page.click('[data-v="month"]'); await page.click('[data-mtab=ore]'); await page.waitForTimeout(200); };
const row = page => page.locator('.hours-wide table.hours').nth(1).locator('tbody tr.prow').first();
const rowTxt = async page => (await row(page).textContent()).replace(/\s+/g, ' ');
const detail = page => page.locator('.hours-wide table.hours').nth(1).locator('tbody tr.pdetail').first();
const openRow = async page => { if (!(await detail(page).count())) { await row(page).locator('[data-ptoggle]').click(); await page.waitForTimeout(100); } };
const detailTxt = async page => (await detail(page).textContent()).replace(/\s+/g, ' ');

test('Registro ore (computer): saldo iniziale, rettifica, correzione, chiusura e riapertura del mese', async () => {
  const { page, errors } = await demo(env);
  await openOre(page);
  assert.match(await text(page.locator('.hours-wide table.hours').nth(1), 'thead'), /Saldo a fine mese/);
  // la riga si apre: saldo e correzione stanno nei dettagli
  assert.equal(await row(page).locator('[data-ledg]').count(), 0, 'nella riga chiusa non ci sono i pulsanti');
  await openRow(page); assert.equal(await detail(page).locator('[data-ledg], [data-adj]').count(), 2);
  // saldo iniziale
  await detail(page).locator('[data-ledg]').click(); await page.waitForTimeout(100);
  await page.selectOption('#lgK', 'rettifica'); await page.fill('#lgH', '3');
  await page.click('#lgAdd'); assert.match(await text(page, '#lgE'), /motivo della rettifica/, 'la rettifica vuole il motivo');
  await page.selectOption('#lgK', 'saldo-iniziale'); await page.fill('#lgH', '12'); await page.fill('#lgN', 'partenza');
  await page.click('#lgAdd'); await page.waitForTimeout(250);
  assert.equal(await page.locator('#dlg').evaluate(d => d.open), false, 'la finestra si chiude');
  assert.match(await detailTxt(page), /Saldo prec\.\s*12 h/, 'saldo precedente = 12 h');
  assert.match(await rowTxt(page), /12 h/, 'e saldo a fine mese nella riga');
  // correzione delle ore fatte
  await detail(page).locator('[data-adj]').click(); await page.waitForTimeout(100);
  await page.fill('#adH', '2'); await page.click('#adOk'); assert.match(await text(page, '#adE'), /motivo/, 'la correzione vuole il motivo');
  await page.fill('#adN', 'chiusura in ritardo'); await page.click('#adOk'); await page.waitForTimeout(250);
  assert.match(await detailTxt(page), /Correzione\s*\+2 h/, 'correzione +2 h');
  // chiusura del mese
  await page.click('.hours-wide [data-closem]'); await page.waitForTimeout(100);
  assert.match(await text(page, '#dlgT'), /Chiudere dicembre/);
  await page.click('#cfOk'); await page.waitForTimeout(300);
  assert.match(await text(page, '.panel.closed'), /dicembre 2026 è chiuso/);
  assert.equal(await page.locator('[data-mb]:not([disabled])').count(), 0, 'a mese chiuso i monte ore sono bloccati');
  await page.click('.hours-wide [data-reopenm]'); await page.click('#cfOk'); await page.waitForTimeout(300);
  assert.equal(await page.locator('.panel.closed').count(), 0, 'mese riaperto');
  assert.match(await rowTxt(page), /12 h/, 'il saldo iniziale resta');
  await row(page).locator('[data-ptoggle]').click(); await page.waitForTimeout(100);
  assert.equal(await detail(page).count(), 0, 'la riga si richiude');
  assert.deepEqual(errors, []);
});

test('Registro ore (telefono): saldo nel biglietto e permesso a ore nelle assenze', async () => {
  const { page, errors } = await demo(env, { phone: true });
  await openOre(page);
  const first = page.locator('details.pcard').first(); await first.locator('summary').click();
  assert.match(await text(first, '.ledger'), /Saldo prec\./);
  await first.locator('[data-ledg]').click(); await page.waitForTimeout(100);
  await page.fill('#lgH', '6'); await page.click('#lgAdd'); await page.waitForTimeout(250);
  assert.match(await text(page.locator('details.pcard').first(), '.ledger'), /6 h/);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, 'niente scorrimento laterale');
  // permesso di due ore dalla scheda persona
  await page.click('[data-v="people"]'); await page.waitForTimeout(150);
  const box = page.locator('[data-abs]').first();
  await box.locator('[data-ak]').selectOption('permesso'); await box.locator('[data-af]').fill('2026-12-17'); await box.locator('[data-ah]').fill('2');
  await box.locator('[data-absadd]').click(); await page.waitForTimeout(150);
  assert.match(await text(page, '.abslist'), /2 h/, 'il permesso mostra le ore');
  await box.locator('[data-ah]').fill('2'); await box.locator('[data-at]').fill('2026-12-18'); await box.locator('[data-af]').fill('2026-12-17');
  await box.locator('[data-absadd]').click(); await page.waitForTimeout(150);
  assert.match(await text(page, '#live'), /un solo giorno/, 'le ore valgono per un solo giorno');
  assert.deepEqual(errors, []);
});
