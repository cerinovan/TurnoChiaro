const test = require('node:test'), assert = require('node:assert/strict');
const { setup, demo, text } = require('./helpers');
let env; test.before(async () => { env = await setup(); }); test.after(() => env.close());

test('Turni, vista del mese: griglia, problemi per giorno, modifica e aggiunta di un turno', async () => {
  const { page, errors } = await demo(env);
  assert.deepEqual((await page.locator('.pmodes button').allTextContents()).map(t => t.trim()), ['Settimana', 'Mese']);
  await page.click('.pmodes [data-pmode=month]'); await page.waitForSelector('.pmgrid');
  assert.match(await text(page, '.toolbar .cap'), /dicembre 2026/);
  assert.equal(await page.locator('.pmgrid tbody tr').count(), 5, 'cinque settimane');
  assert.ok(await page.locator('.pmgrid button.mk').count() > 20, 'i turni del mese sono tessere');
  assert.ok(await page.locator('.pmgrid td.gap, .pmgrid td.bad').count() > 0, 'i giorni con qualcosa da sistemare sono evidenziati');
  // un giorno: dettaglio dei problemi
  const day = page.locator('.pmgrid td:not(.out)', { has: page.locator('.fl') }).first();
  const dn = await day.locator('[data-tday]').getAttribute('data-tday');
  await day.locator('[data-tday]').click(); await page.waitForSelector('#pmday');
  assert.match(await text(page, '#pmday h2'), /\d/);
  assert.ok(await page.locator('#pmday .issues li').count() > 0, 'il dettaglio elenca cosa manca');
  await page.click('#tdclose');
  // tocco su un turno: si apre la scheda di modifica nella sua settimana
  const chip = page.locator('.pmgrid td:not(.out) button.mk:not(.lk)').nth(2);
  await chip.click(); await page.waitForSelector('#dlgT');
  assert.ok(await page.locator('#dlg').evaluate(d => d.open));
  await page.keyboard.press('Escape');
  // «+» aggiunge un turno
  const before = await page.locator('.pmgrid button.mk').count();
  await page.locator('.pmgrid tbody tr:nth-child(4) td:not(.out) [data-madd]').first().click(); await page.waitForSelector('#dlgT');
  await page.click('#fOk'); await page.waitForTimeout(250);
  assert.equal(await page.locator('.pmgrid button.mk').count(), before + 1, 'il turno nuovo compare nel mese');
  // Settimana ↔ Mese tengono il punto
  await page.click('.pmodes [data-pmode=week]'); await page.waitForSelector('#gen');
  assert.match(await text(page, '.toolbar .week'), /\d/);
  assert.deepEqual(errors, []);
});

test('Turni, vista del mese (telefono): elenco giorno per giorno senza scorrimento laterale', async () => {
  const { page, errors } = await demo(env, { phone: true });
  await page.click('.pmodes [data-pmode=month]'); await page.waitForSelector('.pmgrid');
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
  assert.equal(await page.locator('.pmgrid thead').isVisible(), false);
  assert.equal(await page.locator('.pmgrid td:not(.out) .dw').first().isVisible(), true, 'il giorno della settimana è scritto accanto al numero');
  await page.locator('.pmgrid td:not(.out) button.mk:not(.lk)').first().click(); await page.waitForSelector('#dlgT');
  assert.deepEqual(errors, []);
});
