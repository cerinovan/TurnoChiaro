const test = require('node:test'), assert = require('node:assert/strict');
const { setup, demo, text } = require('./helpers');
let env; test.before(async () => { env = await setup(); }); test.after(() => env.close());
const openOre = async page => { await page.click('[data-v="month"]'); await page.click('[data-mtab=ore]'); await page.waitForTimeout(150); };

test('Ore (computer): monte ore, proposta con annulla, modifica a mano', async () => {
  const { page, errors } = await demo(env);
  await openOre(page);
  assert.deepEqual((await page.locator('.mtabs button').allTextContents()).map(t => t.trim()), ['Passi', 'Calendario', 'Ore']);
  const wide = page.locator('.hours-wide');
  await wide.locator('[data-mb]').first().fill('258'); await wide.locator('[data-mb]').first().press('Tab'); await page.waitForTimeout(150);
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

test('Ore: un turno in copertura in un altro negozio conta per la persona e per il negozio, e si vede nel conto', async () => {
  const { page, errors } = await demo(env, { start: 'month' });
  // Giulia (di Centro) fa un turno a Stazione: lo metto con l'importazione da testo
  await page.click('[data-impopen]'); await page.waitForSelector('#imT');
  await page.fill('#imT', 'TURNOCHIARO-IMPORT 1\nmese: 2026-12\nnegozio: Centro\n2026-12-16: Giulia 9-15 @Stazione');
  await page.click('#imGo'); await page.waitForTimeout(150);
  await page.selectOption('select[data-impp]', await page.locator('select[data-impp] option', { hasText: 'Giulia Rossi' }).first().getAttribute('value'));
  await page.click('#imOk'); await page.waitForTimeout(300);
  await openOre(page);
  const wide = page.locator('.hours-wide');
  const storeRows = (await wide.locator('table.hours').first().locator('tbody tr').allTextContents()).map(t => t.replace(/\s+/g, ' '));
  assert.match(storeRows.find(t => /^Stazione/.test(t)), /\+ 6 h da altri negozi/, 'Stazione riceve 6 h in copertura');
  assert.match(storeRows.find(t => /^Centro/.test(t)), /− 6 h fatte altrove/, 'i titolari di Centro hanno fatto 6 h altrove');
  assert.match((await wide.locator('table.hours').nth(1).locator('tbody tr', { hasText: 'Giulia' }).first().textContent()).replace(/\s+/g, ' '), /6 h altrove/, 'la persona vede dove le ha fatte');
  assert.deepEqual(errors, []);
});

test('Ore: con un negozio scelto si vedono solo quel negozio e i suoi titolari (non le persone degli altri negozi)', async () => {
  const { page, errors } = await demo(env, { start: 'month' });
  await openOre(page);
  const wide = page.locator('.hours-wide'), names = async () => (await wide.locator('table.hours').nth(1).locator('tbody th').allTextContents()).map(t => t.replace(/[▸▾]/g, '').replace(/\s+/g, ' ').trim());
  const stores = async () => (await wide.locator('table.hours').first().locator('tbody th').allTextContents()).map(t => t.trim());
  assert.deepEqual(await stores(), ['Centro', 'Stazione']);
  assert.equal((await names()).length, 7, 'tutti i negozi: tutte le persone');
  await page.selectOption('#fstore', { label: 'Centro' }); await page.waitForTimeout(150);
  assert.deepEqual(await stores(), ['Centro']);
  assert.deepEqual((await names()).map(n => n.split(' ')[0]).sort(), ['Giulia', 'Marco', 'Sofia'], 'solo i titolari di Centro');
  assert.equal(await page.locator('details.pcard').count() > 0 && (await page.locator('.hours-narrow .hcard').count()), 1, 'anche sul telefono un solo negozio');
  await page.selectOption('#fstore', ''); await page.waitForTimeout(100);
  assert.equal((await names()).length, 7);
  assert.deepEqual(errors, []);
});

test('Ore (computer): tabella compatta senza scorrimento laterale, riga che si apre con le scorciatoie', async () => {
  const { page, errors } = await demo(env, { start: 'month' });
  await openOre(page);
  const tbl = page.locator('.hours-wide table.hours').nth(1);
  assert.equal(await tbl.evaluate(t => t.parentElement.scrollWidth <= t.parentElement.clientWidth + 1), true, 'nessuno scorrimento laterale a 1280 px');
  assert.deepEqual((await tbl.locator('thead th').allTextContents()).map(t => t.replace(/\s+/g, ' ').trim()).filter(t => !/^\d|dal|fino/.test(t)), ['Persona', 'Ore a settimana', 'Totale', 'Dovute', 'Differenza', 'Saldo a fine mese']);
  await tbl.locator('tr.prow [data-ptoggle]').first().click(); await page.waitForTimeout(100);
  assert.equal(await tbl.locator('tr.pdetail').count(), 1);
  assert.equal(await tbl.locator('tr.pdetail .chipbtn').count(), 3, 'Base, +6, +12');
  await tbl.locator('tr.pdetail .chipbtn').nth(1).click(); await page.waitForTimeout(150);
  assert.match((await tbl.locator('tr.prow').first().textContent()).replace(/\s+/g, ' '), /proroga \+6/, 'la scorciatoia +6 cambia le ore');
  assert.equal(await tbl.locator('tr.pdetail').count(), 1, 'la riga resta aperta');
  assert.deepEqual(errors, []);
});
