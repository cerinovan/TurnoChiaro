const test = require('node:test'), assert = require('node:assert/strict');
const { setup, demo, text } = require('./helpers');
let env; test.before(async () => { env = await setup(); }); test.after(() => env.close());

test('Regole dei turni: tre gruppi, profili, effetto sulla settimana con annulla e ripristino', async () => {
  const { page, errors } = await demo(env);
  await page.click('[data-v="settings"]'); await page.waitForTimeout(150);
  assert.deepEqual(await page.locator('.rules fieldset legend').allTextContents(), ['Chi copre i turni', 'Equità e riposi', 'Contratto']);
  assert.match(await text(page, '#rprof option:checked'), /Con alternanza/);
  await page.check('#gur'); await page.waitForTimeout(800);
  assert.match(await text(page, '.rulepv span'), /persone con riposi separati: \d+ → \d+/);
  assert.match(await text(page, '#rprof option:checked'), /Personalizzato/);
  await page.click('#rulepvUndo'); await page.waitForTimeout(300);
  assert.equal(await page.isChecked('#gur'), false);
  await page.selectOption('#rprof', 'equa'); await page.waitForTimeout(1000);
  assert.equal(await page.isChecked('#gwk'), true); assert.equal(await page.isChecked('#gur'), true);
  await page.click('#rreset'); await page.waitForTimeout(800);
  assert.match(await text(page, '#rprof option:checked'), /Con alternanza/);
  assert.deepEqual(errors, []);
});

test('negozio abituale: due modi per il generatore e «jolly» per chi non ha negozio', async () => {
  const { page } = await demo(env);
  await page.click('[data-v="settings"]');
  assert.equal(await page.locator('input[name=gbase]:checked').getAttribute('value'), '1');
  await page.check('input[name=gbase][value="0"]'); await page.waitForTimeout(700);
  assert.equal(await page.locator('input[name=gbase]:checked').getAttribute('value'), '0');
  await page.click('[data-v="people"]');
  assert.match(await text(page, '[data-pbase] option'), /jolly/);
});
