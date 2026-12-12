const test = require('node:test'), assert = require('node:assert/strict');
const { setup, demo, text } = require('./helpers');
let env; test.before(async () => { env = await setup(); }); test.after(() => env.close());
const openOre = async page => { await page.click('[data-v="month"]'); await page.click('[data-mtab=ore]'); await page.waitForTimeout(150); };

test('Ore (computer): monte ore, proposta con annulla, modifica a mano', async () => {
  const { page, errors } = await demo(env);
  await openOre(page);
  assert.deepEqual((await page.locator('.mtabs button').allTextContents()).map(t => t.trim()), ['Passi', 'Calendario', 'Ore']);
  const wide = page.locator('.hours-wide');
  await wide.locator('[data-mb]').first().fill('270'); await wide.locator('[data-mb]').first().press('Tab'); await page.waitForTimeout(150);
  assert.match(await text(page, '.hours-wide table.hours tbody tr'), /torna ✓/, 'pianificate = monte ore');
  await wide.locator('[data-mprop]').first().click(); await page.waitForTimeout(200);
  assert.match(await text(page, '#toast'), /Giulia 30 h, Marco 36 h, Sofia 30 h/);
  await page.click('#undo'); await page.waitForTimeout(150);
  assert.equal(await wide.locator('[data-mh]').first().inputValue(), '', 'annullata: di nuovo contratto base');
  await wide.locator('[data-mh]').first().fill('36'); await wide.locator('[data-mh]').first().press('Tab'); await page.waitForTimeout(150);
  assert.match((await wide.locator('table.hours').nth(1).locator('tbody tr').first().textContent()).replace(/\s+/g, ' '), /proroga \+6/);
  assert.deepEqual(errors, []);
});

test('Ore (telefono): biglietti, ± un\'ora alla volta, scorciatoie, ore di ogni settimana', async () => {
  const { page, errors } = await demo(env, { phone: true });
  await openOre(page);
  assert.equal(await page.locator('.hours-wide').isVisible(), false);
  assert.match(await text(page, '.hsum'), /persone non tornano/);
  const first = page.locator('details.pcard').first(); await first.locator('summary').click();
  const pid = await first.getAttribute('data-pid'), card = () => page.locator(`details.pcard[data-pid="${pid}"]`);
  const before = (await text(card(), '.sval')).replace(/\D/g, '');
  await card().locator('[data-mhstep$="|60"]').click(); await page.waitForTimeout(150);
  assert.equal(await card().evaluate(d => d.open), true, 'resta aperto');
  assert.equal(Number((await text(card(), '.sval')).replace(/\D/g, '')), Number(before) + 1, 'un\'ora in più');
  await card().locator('[data-mhstep$="|-60"]').click(); await page.waitForTimeout(100);
  assert.equal((await text(card(), '.sval')).replace(/\D/g, ''), before);
  assert.equal(await card().locator('.wkchip').count(), 5, 'le ore di ognuna delle 5 settimane');
  await card().locator('.chipbtn').nth(1).click(); await page.waitForTimeout(100);
  assert.match(await text(card(), '.chipbtn.on'), /\+6/);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, 'niente scorrimento laterale');
  assert.deepEqual(errors, []);
});

test('la scheda di pubblicazione ha la riga «Ore del mese» che porta alla scheda Ore', async () => {
  const { page } = await demo(env);
  await page.click('[data-gohours]'); await page.waitForTimeout(150);
  assert.equal(await text(page, '.mtabs [aria-selected=true]'), 'Ore');
});
