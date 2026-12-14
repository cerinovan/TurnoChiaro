const test = require('node:test'), assert = require('node:assert/strict');
const { setup, demo, text, PHONE } = require('./helpers');
let env; test.before(async () => { env = await setup(); }); test.after(() => env.close());

test('telefono: nessuna pagina principale scorre di lato e la barra in basso mostra le sezioni', async () => {
  const { page, errors } = await demo(env, { phone: true });
  for (const v of ['plan', 'month', 'requests', 'people', 'stores', 'settings', 'history']) {
    await page.click(`#nav [data-v=${v}]`); await page.waitForTimeout(150);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, 'scorrimento laterale in ' + v);
  }
  assert.deepEqual(errors, []);
});

test('telefono: la fascia «Settimana» non copre «Genera proposta» e le schede Calendario/Ore hanno il testo intero', async () => {
  const { page } = await demo(env, { phone: true });
  await page.click('#gen'); await page.waitForTimeout(400);   // se un altro elemento lo coprisse, il clic andrebbe in timeout
  await page.click('#nav [data-v=month]'); await page.waitForTimeout(150);
  const tabs = await page.locator('.mtabs button').evaluateAll(b => b.map(e => ({ w: e.getBoundingClientRect().width, cut: e.scrollWidth > e.clientWidth })));
  assert.equal(tabs.length, 3); assert.ok(tabs.every(t => !t.cut && t.w > 100));
});

test('telefono: il menu «Altro» è chiuso di base e contiene le azioni secondarie', async () => {
  const { page } = await demo(env, { phone: true });
  assert.equal(await page.locator('.morepop').count(), 0);
  await page.click('#moreBtn');
  assert.equal(await page.locator('.morepop #clearwk').isVisible(), true);
  assert.equal(await page.locator('.hero').count(), 0, 'sul telefono niente intestazione: resta la pastiglia dei problemi');
  assert.equal(await page.locator('.toolrow .wkstatus').isVisible(), true);
  assert.equal(await page.locator('.toolrow .pill.stat').first().isVisible(), false, 'le cifre di riepilogo non ci sono sul telefono');
});

test('telefono: la finestra degli avvisi si chiude con la × anche quando è alta', async () => {
  const { page } = await demo(env, { phone: true });
  await page.click('[data-pub]'); await page.waitForSelector('#pbOk');
  await page.evaluate(() => { document.querySelector('#dlg').scrollTop = 600; });
  assert.equal(await page.locator('#dlgX').isVisible(), true);
  await page.click('#dlgX'); assert.equal(await page.evaluate(() => document.querySelector('#dlg').open), false);
});
