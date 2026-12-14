const test = require('node:test'), assert = require('node:assert/strict');
const { setup, demo, text } = require('./helpers');
let env; test.before(async () => { env = await setup(); }); test.after(() => env.close());

test('Festività: aperto, chiuso o orario ridotto per ogni giorno, su un negozio o su tutti', async () => {
  const { page, errors } = await demo(env, { size: { width: 1280, height: 1700 } });
  await page.click('[data-v="stores"]'); await page.waitForTimeout(100);
  await page.locator('button[data-fest]').first().click(); await page.waitForSelector('.fgrid');
  assert.match(await text(page, '#dlgT'), /Festività · /);
  const names = (await page.locator('.frow .fn').allTextContents()).map(t => t.replace(/\(non festivo\)/, '').trim());
  for (const n of ['Capodanno', 'Epifania', 'Pasqua', 'Lunedì dell\'Angelo (Pasquetta)', 'Ferragosto', 'Immacolata Concezione', 'Natale', 'Santo Stefano', 'Vigilia di Natale', 'San Silvestro']) assert.ok(names.includes(n), n);
  assert.equal(await page.locator('#fok').isDisabled(), true, 'senza modifiche non si applica niente');
  // l'anno è quello del mese mostrato: dicembre 2026
  assert.equal(await page.locator('#dlgF strong.num').textContent(), '2026');
  await page.selectOption('[data-fm="2026-12-08"]', 'chiuso');
  await page.selectOption('[data-fm="2026-12-25"]', 'ridotto');
  await page.fill('[data-ff="2026-12-25"]', '10:00'); await page.fill('[data-ft="2026-12-25"]', '18:00');
  await page.selectOption('[data-fm="2026-12-26"]', 'aperto');
  assert.match(await text(page, '#fok'), /Applica \(3 giorni\)/);
  // data non valida: orario ridotto al contrario
  await page.fill('[data-ft="2026-12-25"]', '09:00'); await page.click('#fok');
  assert.match(await text(page, '#fe'), /orario ridotto/);
  await page.fill('[data-ft="2026-12-25"]', '18:00');
  await page.check('#fall');   // su tutti i negozi
  await page.click('#fok'); await page.waitForTimeout(250);
  assert.match(await text(page, '#toast'), /Festività 2026: 3 giorni impostati su tutti i negozi/);
  // eccezioni salvate nei negozi
  const li = (await page.locator('.panel li').allTextContents()).join(' | ');
  assert.match(li, /2026-12-08: chiuso/); assert.match(li, /2026-12-25: 10:00–18:00/);
  // nel calendario del mese compaiono con il nome della festività
  await page.click('[data-v="plan"]'); await page.waitForSelector('#gen'); if (await page.locator('#fstore').count()) await page.selectOption('#fstore', '');
  await page.click('.pmodes [data-pmode=month]'); await page.waitForSelector('.pmgrid');
  assert.match(await text(page, '.pmgrid td[data-mdcell="2026-12-08"]'), /Immacolata Concezione/);
  assert.match(await text(page, '.pmgrid td[data-mdcell="2026-12-25"]'), /Natale/);
  // la Vigilia e San Silvestro si possono togliere dall'elenco
  await page.click('[data-v="stores"]'); await page.locator('button[data-fest]').first().click(); await page.waitForSelector('.fgrid');
  await page.uncheck('#fpart');
  assert.equal(await page.locator('.frow:has-text("Vigilia di Natale")').count(), 0);
  // un giorno in più (patrono) che resta ogni anno
  await page.fill('#fxd', '2026-05-21'); await page.fill('#fxn', 'San Zeno'); await page.click('#fxadd');
  assert.equal(await page.locator('.frow:has-text("San Zeno")').count(), 1);
  await page.click('#fyn');
  assert.equal(await page.locator('.frow:has-text("San Zeno")').count(), 1, 'riappare anche l\'anno dopo');
  assert.equal(await page.locator('#dlgF strong.num').textContent(), '2027');
  assert.deepEqual(errors, []);
});

test('Festività (telefono): la finestra sta nello schermo', async () => {
  const { page, errors } = await demo(env, { phone: true });
  await page.click('#nav [data-v="stores"]'); await page.waitForTimeout(100);
  await page.locator('button[data-fest]').first().click(); await page.waitForSelector('.fgrid');
  assert.equal(await page.evaluate(() => { const d = document.querySelector('#dlg'); return d.scrollWidth <= d.clientWidth + 1; }), true);
  assert.deepEqual(errors, []);
});
