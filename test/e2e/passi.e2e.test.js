const test = require('node:test'), assert = require('node:assert/strict');
const { setup, demo, text } = require('./helpers');
let env; test.before(async () => { env = await setup(); }); test.after(() => env.close());

test('Il mese è la schermata di partenza: cinque passi con il loro stato, ognuno porta alla schermata giusta', async () => {
  const { page, errors } = await demo(env, { start: 'month' });
  assert.match(await text(page, '#main h1'), /I passi di dicembre 2026/);
  assert.deepEqual((await page.locator('.mtabs button').allTextContents()).map(t => t.trim()), ['Passi', 'Calendario', 'Ore']);
  assert.equal(await page.locator('.psteps > li').count(), 5);
  assert.deepEqual((await page.locator('.pstep h2').allTextContents()).map(t => t.trim()),
    ['Monte ore dei negozi', 'Bozza dei turni e compresenze', 'Ore delle persone e proroghe', 'Pubblicazione', 'Chiusura del mese']);
  assert.match(await text(page, '.pstep.next h2'), /Monte ore/, 'il primo passo da fare è evidenziato');
  assert.match(await text(page, '.pstep:nth-child(1)'), /Mancano/);
  // «Scrivi i monte ore» porta alla scheda Ore; dopo averli scritti il passo è fatto
  await page.click('.pstep:nth-child(1) [data-gohours]'); await page.waitForTimeout(150);
  const wide = page.locator('.hours-wide');
  for (const i of [0, 1]) { const f = wide.locator('[data-mb]').nth(i); await f.fill('200'); await f.press('Tab'); await page.waitForTimeout(100); }
  await page.click('[data-mtab=passi]'); await page.waitForTimeout(150);
  assert.match(await text(page, '.pstep:nth-child(1) .pill'), /Fatto/);
  assert.match(await text(page, '.pstep:nth-child(1)'), /Scritto per tutti i negozi/);
  // la bozza porta alla prima settimana da sistemare
  await page.click('.pstep:nth-child(2) [data-wkgo]'); await page.waitForSelector('#gen');
  assert.equal(await page.locator('#gen').isVisible(), true);
  // la pubblicazione si apre dai passi
  await page.click('[data-v="month"]'); await page.click('[data-mtab=passi]'); await page.waitForTimeout(100);
  await page.click('.pstep:nth-child(4) [data-pub]'); await page.waitForSelector('#pbOk');
  assert.match(await text(page, '#dlgT'), /Pubblica dicembre/);
  await page.keyboard.press('Escape');
  assert.deepEqual(errors, []);
});

test('Passi (telefono): niente scorrimento laterale e il pulsante di ogni passo si tocca', async () => {
  const { page, errors } = await demo(env, { phone: true, start: 'month' });
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
  await page.click('.pstep:nth-child(3) [data-gohours]'); await page.waitForTimeout(150);
  assert.match(await text(page, '.mtabs [aria-selected=true]'), /Ore/);
  assert.deepEqual(errors, []);
});
