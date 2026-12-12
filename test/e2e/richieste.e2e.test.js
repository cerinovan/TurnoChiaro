const test = require('node:test'), assert = require('node:assert/strict');
const { setup, demo, text } = require('./helpers');
let env; test.before(async () => { env = await setup(); }); test.after(() => env.close());

test('ferie: la collega chiede, l\'amministratrice approva, diventa un\'assenza; l\'amministratore elimina', async () => {
  const { page, errors } = await demo(env);
  await page.click('[data-v="people"]'); await page.locator('[data-preview]').first().click(); await page.waitForTimeout(200);
  await page.click('[data-v="requests"]'); await page.click('#lvnew');
  await page.fill('#lvf', '2026-12-22'); await page.fill('#lvt', '2026-12-24'); await page.fill('#lvn', 'Viaggio'); await page.click('#lvsend'); await page.waitForTimeout(200);
  assert.match(await text(page, '.lvcard'), /Ferie.*In attesa/);
  await page.click('#lvnew'); await page.fill('#lvf', '2026-12-23'); await page.fill('#lvt', '2026-12-26'); await page.click('#lvsend');
  assert.match(await text(page, '#lverr'), /già una richiesta/);
  await page.click('#lvcancel'); await page.click('#pvExit'); await page.waitForTimeout(200);
  assert.equal(await text(page, '#bellN'), '1');
  await page.click('[data-v="requests"]'); await page.fill('[data-lvnote]', 'Buone feste'); await page.click('[data-lvok]'); await page.waitForTimeout(250);
  assert.match(await text(page, '#toast'), /Approvata/);
  await page.click('[data-v="people"]'); await page.waitForTimeout(100);
  assert.match(await text(page, '.abslist'), /Ferie/);
  await page.click('[data-v="requests"]'); await page.click('[data-lvdel]'); await page.waitForSelector('#cfOk'); await page.click('#cfOk'); await page.waitForTimeout(250);
  assert.equal(await page.locator('.lvcard').count(), 0);
  await page.click('[data-v="people"]'); await page.waitForTimeout(100);
  assert.doesNotMatch(await text(page, '.abslist'), /Ferie/, 'sparisce anche l\'assenza');
  assert.deepEqual(errors, []);
});

test('pubblicando, la collega riceve l\'avviso con il mese, che apre il calendario del mese', async () => {
  const { page } = await demo(env);
  await page.click('[data-pub]'); await page.waitForSelector('#pbOk'); await page.click('#pbOk'); await page.waitForTimeout(400);
  await page.click('[data-v="people"]'); await page.locator('[data-preview]').first().click(); await page.waitForTimeout(200);
  assert.equal(await text(page, '#bellN'), '1');
  await page.click('#bell'); await page.waitForSelector('.notifs');
  assert.match(await text(page, '.notifs li'), /Orari di dicembre pubblicati/);
  await page.click('[data-nid]'); await page.waitForTimeout(250);
  assert.equal(await page.evaluate(() => document.querySelector('#nav [aria-current]').dataset.v), 'month');
});
