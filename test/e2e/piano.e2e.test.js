const test = require('node:test'), assert = require('node:assert/strict');
const { setup, demo, text } = require('./helpers');
let env; test.before(async () => { env = await setup(); }); test.after(() => env.close());

test('Turni: fascia «Settimana», scheda del mese con le settimane e niente riquadro Controlli in fondo', async () => {
  const { page, errors } = await demo(env);
  assert.match(await text(page, '.wkstatus'), /^Settimana:/);
  assert.equal(await page.locator('#t3').count(), 0);
  assert.ok(await page.locator('.pubcard .wkrow').count() >= 5, 'una riga per settimana del mese, più «Ore del mese»');
  assert.deepEqual(errors, []);
});

test('la finestra dei controlli ha due schede e le voci del mese sono raggruppate per settimana', async () => {
  const { page } = await demo(env);
  await page.click('.wkstatus'); await page.waitForSelector('#dlg .ptabs');
  assert.equal(await page.locator('#dlg .ptabs button').count(), 2);
  await page.click('[data-ptab=month]');
  assert.ok(await page.locator('.wkh').count() >= 1);
  await page.keyboard.press('Escape');
  assert.equal(await page.evaluate(() => document.querySelector('#dlg').open), false);
});

test('Pubblica…: riepilogo, pubblicazione «da completare» e stato aggiornato', async () => {
  const { page } = await demo(env);
  await page.click('[data-pub]'); await page.waitForSelector('#pbOk');
  assert.match(await text(page, '#dlgT'), /Pubblica dicembre/);
  assert.ok(await page.locator('.pubchk li').count() >= 2);
  assert.equal(await page.isChecked('#pbN'), true, 'avvisa le colleghe è acceso di base');
  await page.click('#pbOk'); await page.waitForTimeout(300);
  assert.match(await text(page, '.pubcard .pill'), /completare|ubblicat/i);
});

test('ogni finestra si chiude con la ×; quelle senza campi anche toccando fuori', async () => {
  const { page } = await demo(env);
  const open = () => page.evaluate(() => document.querySelector('#dlg').open);
  await page.click('#bell'); assert.equal(await open(), true);
  await page.click('#dlgX'); assert.equal(await open(), false);
  await page.click('#bell'); await page.mouse.click(5, 5); await page.waitForTimeout(100); assert.equal(await open(), false, 'toccando fuori');
  await page.click('[data-pub]'); await page.waitForSelector('#pbOk');
  await page.mouse.click(5, 5); await page.waitForTimeout(100); assert.equal(await open(), true, 'Pubblica… ha dei campi: non si chiude toccando fuori');
  await page.click('#dlgX'); assert.equal(await open(), false);
});

test('Genera proposta riempie la settimana e il menu «⋯» contiene le azioni secondarie', async () => {
  const { page } = await demo(env);
  assert.equal(await page.locator('.morepop').count(), 0, 'il menu è chiuso di base');
  await page.click('#moreBtn');
  assert.deepEqual((await page.locator('.morepop button, .morepop label').allTextContents()).map(t => t.trim()), ['Svuota settimana', 'Scarta tutte le bozze', 'Trascina i turni']);
  const n0 = await page.locator('.boardwrap .chip').count();
  await page.click('#clearwk'); await page.waitForSelector('#clrOk'); await page.click('#clrOk'); await page.waitForTimeout(200);
  assert.ok(await page.locator('.boardwrap .chip').count() < n0, 'svuotata');
  await page.click('#gen'); await page.waitForTimeout(500);
  assert.ok(await page.locator('.boardwrap .chip').count() > 0, 'rigenerata');
});

test('il trascinamento dei turni è attivo di base (caselle di destinazione e turni trascinabili)', async () => {
  const { page } = await demo(env);
  const cells = await page.locator('.boardwrap .cell[data-drop]').count();
  assert.ok(cells > 0, 'il trascinamento è attivo di base');
  const chips = page.locator('.boardwrap .cell .chip.dnd');
  assert.ok(await chips.count() > 1);
});
