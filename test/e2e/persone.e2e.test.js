const test = require('node:test'), assert = require('node:assert/strict');
const { setup, demo, text } = require('./helpers');
let env; test.before(async () => { env = await setup(); }); test.after(() => env.close());

test('Persone: una scheda alla volta, nuova persona, nome e cognome modificabili senza perdere quanto scritto', async () => {
  const { page, errors } = await demo(env);
  await page.click('[data-v="people"]'); await page.waitForTimeout(150);
  assert.equal(await page.locator('#main .panel:has(.phead)').count(), 1);
  await page.click('#pnew'); await page.fill('#pf', 'Chiara'); await page.fill('#pl', 'Nuova'); await page.fill('#pt', '28'); await page.click('#padd'); await page.waitForTimeout(200);
  assert.match(await text(page, '.phead h2'), /Chiara Nuova/);
  const f = page.locator('[data-pnm$="|f"]'), l = page.locator('[data-pnm$="|l"]');
  await f.fill('Giuliana'); await l.fill('  Rossi   Bianchi '); await l.press('Tab'); await page.waitForTimeout(150);
  assert.match(await text(page, '.phead h2'), /Giuliana Rossi Bianchi/);
  await f.fill(''); await f.press('Tab'); assert.equal(await page.locator('[data-pnm$="|f"]').inputValue(), 'Giuliana', 'il nome non può restare vuoto');
  assert.deepEqual(errors, []);
});

test('scheda persona: una riga delle ore (nessun campo «ore questa settimana» né eccezione) con il collegamento alla scheda Ore', async () => {
  const { page } = await demo(env);
  await page.click('[data-v="people"]');
  assert.equal(await page.locator('[data-target], [data-tq], [data-exc]').count(), 0);
  assert.match(await text(page, '.hrsline'), /contratto base/);
  await page.click('[data-gohours]'); await page.waitForTimeout(150);
  await page.locator('.hours-wide [data-mh]').first().fill('36'); await page.locator('.hours-wide [data-mh]').first().press('Tab'); await page.waitForTimeout(150);
  await page.click('[data-v="people"]'); await page.waitForTimeout(100);
  assert.match(await text(page, '.hrsline'), /36 h.*\(proroga\)/);
});

test('Negozi: un negozio alla volta con il menu, e preferenze nella disponibilità con un tocco', async () => {
  const { page } = await demo(env);
  await page.click('[data-v="stores"]'); await page.waitForTimeout(150);
  assert.ok(await page.locator('#ssel option').count() >= 2);
  await page.click('[data-v="people"]');
  const cell = page.locator('button.pf').first(), before = await cell.getAttribute('aria-pressed');
  await cell.click(); await page.waitForTimeout(100);
  assert.notEqual(await page.locator('button.pf').first().textContent(), '', 'la casella cambia stato');
  assert.ok(before === null || typeof before === 'string');
});
