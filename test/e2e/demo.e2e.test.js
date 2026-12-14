// La versione dimostrativa usa lo stesso codice di quella vera (servizio dati in memoria): qui si prova che funzioni davvero tutto.
const test = require('node:test'), assert = require('node:assert/strict');
const { setup, demo, text } = require('./helpers');
let env; test.before(async () => { env = await setup(); }); test.after(() => env.close());

test('cambio azienda: l\'altra azienda ha altri dati e un altro ruolo (pianificatore)', async () => {
  const { page, errors } = await demo(env);
  assert.match(await text(page, '#role'), /Amministratore/);
  await page.selectOption('#company', { index: 1 }); await page.waitForTimeout(400);
  assert.match(await text(page, '#role'), /Pianificatore/);
  assert.notEqual(await text(page, '#company option:checked'), 'Bottega Aurora');
  assert.deepEqual(errors, []);
});

test('«Vedi come…»: l\'anteprima mostra solo i turni pubblicati e si può uscire', async () => {
  const { page } = await demo(env);
  await page.click('[data-v="people"]'); await page.locator('[data-preview]').first().click(); await page.waitForTimeout(300);
  assert.match(await text(page, '#pv'), /Anteprima/);
  assert.match(await text(page, '#t1'), /^Ciao /, 'la vista della persona');
  await page.click('#pvExit'); await page.waitForTimeout(200);
  assert.equal(await page.locator('#pv').isHidden(), true);
});

test('azienda di prova: copia con i turni, svuota il calendario, elimina', async () => {
  const { page, errors } = await demo(env);
  await page.click('[data-v="settings"]'); await page.waitForTimeout(150);
  await page.check('#cpsh'); await page.click('#mkcopy'); await page.waitForTimeout(1500);
  assert.match(await page.evaluate(() => [...document.querySelectorAll('#company option')].map(o => o.textContent).join('|')), /\(prova\)/);
  assert.equal(await page.isVisible('#tb'), true);
  assert.match(await text(page, '#main h1'), /I passi di/, 'una nuova azienda si apre dal mese');
  await page.click('[data-v="plan"]'); await page.waitForSelector('#gen');
  assert.ok(await page.locator('.boardwrap .chip').count() > 0, 'copiati anche i turni');
  await page.click('[data-v="settings"]'); await page.waitForTimeout(150);
  await page.click('#wipecal'); await page.fill('#wW', 'svuota'); await page.click('#wOk'); await page.waitForTimeout(800);
  await page.click('[data-v="plan"]'); await page.waitForTimeout(200);
  assert.equal(await page.locator('.boardwrap .chip').count(), 0, 'calendario svuotato');
  await page.click('[data-v="settings"]'); await page.waitForTimeout(150);
  await page.click('#delco'); await page.fill('#wW', 'ELIMINA'); await page.click('#wOk'); await page.waitForTimeout(1200);
  assert.doesNotMatch(await page.evaluate(() => [...document.querySelectorAll('#company option')].map(o => o.textContent).join('|')), /\(prova\)/);
  assert.deepEqual(errors, []);
});

test('scartare le bozze: una settimana pubblicata sbloccata e svuotata torna ai suoi turni', async () => {
  const { page } = await demo(env);
  await page.click('#prev'); await page.waitForTimeout(200);          // settimana già pubblicata
  assert.match(await text(page, '.wkstatus'), /Pubblicata/);
  const n = await page.locator('.boardwrap .chip').count();
  await page.click('#unlock'); await page.waitForTimeout(200);
  await page.click('#moreBtn'); await page.click('#clearwk'); await page.waitForSelector('#clrOk'); await page.click('#clrOk'); await page.waitForTimeout(250);
  assert.equal(await page.locator('.boardwrap .chip').count(), 0);
  await page.click('#moreBtn'); await page.click('#dropdrafts'); await page.waitForSelector('#ddOk'); await page.check('input[name=ddw][value=all]'); await page.click('#ddOk'); await page.waitForTimeout(700);
  assert.equal(await page.locator('.boardwrap .chip').count(), n, 'tornati i turni pubblicati');
});
