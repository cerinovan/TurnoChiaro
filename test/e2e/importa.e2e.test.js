const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const { setup, demo, text } = require('./helpers');
const DEC = fs.readFileSync(path.join(__dirname, '..', 'fixtures', 'dicembre-2026.txt'), 'utf8');
let env; test.before(async () => { env = await setup(); }); test.after(() => env.close());

test('Importa da testo: anteprima, scelta delle persone, importazione una sola volta, riaccensione', async () => {
  const { page, errors } = await demo(env, { start: 'month' });
  await page.click('[data-impopen]'); await page.waitForSelector('#imT');
  await page.fill('#imT', 'ciao'); await page.click('#imGo'); await page.waitForTimeout(100);
  assert.match(await text(page, '#dlgF .issues'), /TURNOCHIARO-IMPORT 1/, 'errore con il numero di riga');
  assert.equal(await page.locator('#imOk').isDisabled(), true);
  await page.click('#imBack'); await page.fill('#imT', DEC); await page.click('#imGo'); await page.waitForTimeout(150);
  assert.match(await text(page, '#dlgF'), /72 turni/);
  assert.equal(await page.locator('#imOk').isDisabled(), true, 'prima bisogna dire chi sono le persone');
  for (const sel of await page.locator('select[data-impp]').all()) await sel.selectOption('+');
  await page.waitForTimeout(150);
  assert.match(await text(page, '#dlgF'), /Ore dal foglio/);
  assert.equal(await page.locator('#imOk').isDisabled(), false);
  await page.click('#imOk'); await page.waitForTimeout(300);
  assert.match(await text(page, '#toast'), /Importati 72 turni di dicembre/);
  // il pulsante si spegne e si riaccende solo a richiesta
  assert.equal(await page.locator('[data-impopen]').count(), 0);
  assert.match(await text(page, '#timp ~ p'), /è stato importato/);
  assert.equal(await page.locator('#timp ~ .row button.pri').isDisabled(), true);
  await page.click('[data-impagain]'); await page.waitForSelector('#cfOk'); await page.click('#cfOk'); await page.waitForTimeout(200);
  assert.equal(await page.locator('[data-impopen]').count(), 1, 'consentito di nuovo');
  // i turni importati sono in calendario
  await page.click('[data-v="plan"]'); await page.waitForSelector('#gen');
  assert.ok(await page.locator('.boardwrap .chip').count() > 0);
  assert.deepEqual(errors, []);
});

test('Importa da testo (telefono): niente scorrimento laterale nell\'anteprima', async () => {
  const { page, errors } = await demo(env, { phone: true, start: 'month' });
  await page.click('[data-impopen]'); await page.fill('#imT', DEC); await page.click('#imGo'); await page.waitForTimeout(150);
  assert.equal(await page.evaluate(() => { const d = document.querySelector('#dlg'); return d.scrollWidth > d.clientWidth + 1; }), false);
  assert.deepEqual(errors, []);
});
