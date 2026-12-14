const test = require('node:test'), assert = require('node:assert/strict');
const { setup, demo, text } = require('./helpers');
let env; test.before(async () => { env = await setup(); }); test.after(() => env.close());

test('Turni, vista del mese: griglia, problemi per giorno, modifica e aggiunta di un turno', async () => {
  const { page, errors } = await demo(env);
  assert.deepEqual((await page.locator('.pmodes button').allTextContents()).map(t => t.trim()), ['Settimana', 'Mese']);
  await page.click('.pmodes [data-pmode=month]'); await page.waitForSelector('.pmgrid');
  assert.match(await text(page, '.toolbar .cap'), /dicembre 2026/);
  assert.equal(await page.locator('.hero').count(), 0, 'niente intestazione blu: tutto in una riga');
  assert.match(await text(page, '.toolrow .wkstatus'), /da sistemare|tutto a posto/);
  assert.deepEqual((await page.locator('.toolrow .pill.stat').allTextContents()).map(t => t.replace(/[\d/]+/g, '#').trim()), ['# coperti', '# tornano', '# extra']);
  assert.equal(await page.locator('.pmgrid tbody tr').count(), 5, 'cinque settimane');
  assert.ok(await page.locator('.pmgrid button.mk').count() > 20, 'i turni del mese sono tessere');
  assert.ok(await page.locator('.pmgrid td.gap, .pmgrid td.bad').count() > 0, 'i giorni con qualcosa da sistemare sono evidenziati');
  // un giorno: dettaglio dei problemi
  const day = page.locator('.pmgrid td:not(.out)', { has: page.locator('.fl') }).first();
  const dn = await day.locator('[data-tday]').getAttribute('data-tday');
  await day.locator('[data-tday]').click(); await page.waitForSelector('#pmday');
  assert.match(await text(page, '#pmday h2'), /\d/);
  assert.ok(await page.locator('#pmday .issues li').count() > 0, 'il dettaglio elenca cosa manca');
  await page.click('#tdclose');
  // tocco su un turno: si apre la scheda di modifica nella sua settimana
  const chip = page.locator('.pmgrid td:not(.out) button.mk:not(.lk)').nth(2);
  await chip.click(); await page.waitForSelector('#dlgT');
  assert.ok(await page.locator('#dlg').evaluate(d => d.open));
  await page.keyboard.press('Escape');
  // «+» aggiunge un turno
  const before = await page.locator('.pmgrid button.mk').count();
  await page.locator('.pmgrid tbody tr:nth-child(4) td:not(.out) [data-madd]').first().click(); await page.waitForSelector('#dlgT');
  await page.click('#fOk'); await page.waitForTimeout(250);
  assert.equal(await page.locator('.pmgrid button.mk').count(), before + 1, 'il turno nuovo compare nel mese');
  // Settimana ↔ Mese tengono il punto
  await page.click('.pmodes [data-pmode=week]'); await page.waitForSelector('#gen');
  assert.match(await text(page, '.toolbar .week'), /\d/);
  assert.deepEqual(errors, []);
});

test('Turni, vista del mese (telefono): elenco giorno per giorno senza scorrimento laterale', async () => {
  const { page, errors } = await demo(env, { phone: true });
  await page.click('.pmodes [data-pmode=month]'); await page.waitForSelector('.pmgrid');
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
  assert.equal(await page.locator('.pmgrid thead').isVisible(), false);
  assert.equal(await page.locator('.pmgrid td:not(.out) .dw').first().isVisible(), true, 'il giorno della settimana è scritto accanto al numero');
  await page.locator('.pmgrid td:not(.out) button.mk:not(.lk)').first().click(); await page.waitForSelector('#dlgT');
  assert.deepEqual(errors, []);
});

const drag = async (page, from, to) => {   // trascinamento con il mouse: parte dopo qualche pixel
  const a = await from.boundingBox(), b = typeof to.x === 'number' ? to : await to.boundingBox();
  await page.mouse.move(a.x + 12, a.y + a.height / 2); await page.mouse.down();
  await page.mouse.move(a.x + 40, a.y + a.height / 2 + 12, { steps: 4 });
  await page.mouse.move(b.x + (b.width || 0) / 2, b.y + (b.height || 0) / 2, { steps: 8 });
  await page.mouse.up(); await page.waitForTimeout(250);
};
const cellOf = (page, date) => page.locator(`.pmgrid td[data-mdcell="${date}"]`);
const chips = (page, date) => cellOf(page, date).locator('button.mk');

test('Turni, vista del mese: trascinare un turno su un altro giorno (stessa settimana e altra settimana), scambio e annulla', async () => {
  const { page, errors } = await demo(env, { size: { width: 1280, height: 1700 } });   // tutto il mese in vista: il test non scorre la pagina
  await page.click('.pmodes [data-pmode=month]'); await page.waitForSelector('.pmgrid');
  assert.ok(await page.locator('.pmgrid button.mk.dnd').count() > 0, 'le tessere delle bozze sono trascinabili');
  assert.equal(await page.locator('.pmgrid button.mk.lk.dnd').count(), 0, 'quelle pubblicate no');
  assert.ok(await page.locator('.palette .chip.pal').count() >= 5, 'la legenda delle persone c\'è');
  // stessa settimana: 14/12 → 16/12 (stessa fascia: scambio con chi la copre)
  const src = chips(page, '2026-12-14').first(), nm = (await src.locator('.nm').textContent()).trim(), before = await chips(page, '2026-12-16').count();
  await drag(page, src, cellOf(page, '2026-12-16'));
  assert.match(await text(page, '#toast'), new RegExp('Scambio|→'), 'spostamento o scambio con messaggio');
  // annulla
  if (await page.locator('#undo').count()) { await page.click('#undo'); await page.waitForTimeout(200); }
  assert.equal(await chips(page, '2026-12-16').count(), before, 'annullato: stesse tessere');
  // altra settimana: 15/12 → 22/12
  const s2 = chips(page, '2026-12-15').first(), nm2 = (await s2.locator('.nm').textContent()).trim();
  const b22 = await chips(page, '2026-12-22').count(), b15 = await chips(page, '2026-12-15').count();
  await drag(page, s2, cellOf(page, '2026-12-22'));
  assert.match(await text(page, '#toast'), /→/);
  assert.equal(await chips(page, '2026-12-22').count(), b22 + 1, 'il turno è arrivato nell\'altra settimana');
  assert.equal(await chips(page, '2026-12-15').count(), b15 - 1, 'e non è più dov\'era');
  assert.ok((await chips(page, '2026-12-22').allTextContents()).some(t => t.includes(nm2.toUpperCase())));
  await page.click('#undo'); await page.waitForTimeout(200);
  assert.equal(await chips(page, '2026-12-22').count(), b22, 'annullato anche tra settimane');
  assert.equal(await chips(page, '2026-12-15').count(), b15);
  assert.deepEqual(errors, []);
});

test('Turni, vista del mese: togliere un turno trascinandolo fuori, e assegnare un nome dalla legenda', async () => {
  const { page, errors } = await demo(env, { size: { width: 1280, height: 1700 } });
  await page.click('.pmodes [data-pmode=month]'); await page.waitForSelector('.pmgrid');
  // fuori dalla griglia = rimuovi
  const c = chips(page, '2026-12-16').first(), n0 = await chips(page, '2026-12-16').count();
  const bb = await page.locator('.toolbar').boundingBox();
  await drag(page, c, { x: bb.x + 50, y: bb.y + 6, width: 0, height: 0 });
  assert.equal(await chips(page, '2026-12-16').count(), n0 - 1, 'il turno trascinato fuori è stato tolto');
  assert.match(await text(page, '#toast'), /rimosso/);
  await page.click('#undo'); await page.waitForTimeout(150);
  assert.equal(await chips(page, '2026-12-16').count(), n0);
  // la legenda: un nome su un giorno con una casella scoperta (nelle settimane vuote tutte lo sono)
  const pal = page.locator('.palette .chip.pal').first(), who = (await pal.locator('span').nth(1).textContent()).replace(/\d.*$/, '').trim();
  const n1 = await chips(page, '2026-12-23').count();
  await drag(page, pal, cellOf(page, '2026-12-23'));
  assert.equal(await chips(page, '2026-12-23').count(), n1 + 1, 'il nome è andato nella prima casella scoperta');
  // tocca il nome e poi i giorni: assegnazione a ripetizione
  await page.waitForTimeout(500);   // il clic subito dopo un trascinamento viene ignorato apposta
  await page.locator('.palette .chip.pal').nth(1).click(); await page.waitForTimeout(100);
  assert.match(await text(page, '.palhint'), /tocca un giorno/i);
  await page.locator('.pmgrid td[data-mdcell="2026-12-24"] [data-tday]').click(); await page.waitForTimeout(250);
  await page.locator('.palette .chip.pal').nth(1).click();
  assert.deepEqual(errors, []);
});

test('Il menu del negozio compare solo se i negozi attivi sono più di uno (settimana, mese e ore)', async () => {
  const { page, errors } = await demo(env);
  assert.equal(await page.locator('#fstore').count(), 1, 'due negozi attivi: il menu c\'è');
  // disattiva Stazione dalla scheda Negozi
  await page.click('[data-v="stores"]'); await page.waitForTimeout(100);
  await page.selectOption('#ssel', { label: 'Stazione' }).catch(() => {});
  await page.locator('button[data-sact]').first().click(); await page.waitForTimeout(150);
  const inactive = await page.evaluate(() => [...document.querySelectorAll('#ssel option')].length);
  await page.click('[data-v="plan"]'); await page.waitForSelector('#gen');
  assert.equal(await page.locator('#fstore').count(), 0, 'un solo negozio attivo: niente menu nella settimana');
  await page.click('.pmodes [data-pmode=month]'); await page.waitForSelector('.pmgrid');
  assert.equal(await page.locator('#fstore').count(), 0, 'né nel mese');
  assert.ok(inactive >= 1);
  assert.deepEqual(errors, []);
});

test('Il menu «⋯» è una tendina: non sposta la pagina, si chiude toccando fuori e con Esc', async () => {
  const { page, errors } = await demo(env);
  const y0 = (await page.locator('.boardwrap').boundingBox()).y;
  await page.click('#moreBtn'); assert.equal(await page.locator('.morepop').isVisible(), true);
  assert.equal((await page.locator('.boardwrap').boundingBox()).y, y0, 'il tabellone non si sposta quando il menu si apre');
  assert.equal(await page.getAttribute('#moreBtn', 'aria-expanded'), 'true');
  await page.mouse.click(5, 400); await page.waitForTimeout(100);
  assert.equal(await page.locator('.morepop').count(), 0, 'toccando fuori si chiude');
  await page.click('#moreBtn'); await page.keyboard.press('Escape'); await page.waitForTimeout(100);
  assert.equal(await page.locator('.morepop').count(), 0, 'con Esc si chiude');
  // anche nel mese
  await page.click('.pmodes [data-pmode=month]'); await page.waitForSelector('.pmgrid');
  await page.click('#moreBtn');
  assert.deepEqual((await page.locator('.morepop button, .morepop label').allTextContents()).map(t => t.trim()), ['Scarta tutte le bozze', 'Trascina i turni']);
  assert.deepEqual(errors, []);
});

test('Mese: «Serve compresenza» / «togli» per ogni giorno, come nella settimana', async () => {
  const { page, errors } = await demo(env, { size: { width: 1280, height: 1700 } });
  await page.click('.pmodes [data-pmode=month]'); await page.waitForSelector('.pmgrid');
  const cell = page.locator('.pmgrid tbody tr:nth-child(4) td[data-mdcell="2026-12-22"]');   // martedì 22, settimana in bozza
  const btn = cell.locator('button.ovd:not(.off)').first();
  assert.equal(await btn.count(), 1, 'il giorno ha «Serve compresenza»');
  const flag0 = (await cell.locator('.fl').allTextContents()).join(' '), on0 = await cell.locator('.ovon').count();
  await btn.click(); await page.waitForTimeout(200);
  assert.match(await text(page, '#toast'), /Compresenza richiesta/);
  assert.equal(await page.locator('.pmgrid td[data-mdcell="2026-12-22"] .ovon').count(), on0 + 1, 'ora è richiesta');
  const flag1 = (await page.locator('.pmgrid td[data-mdcell="2026-12-22"] .fl').allTextContents()).join(' ');
  assert.notEqual(flag1, flag0, 'la compresenza scoperta compare tra le cose da sistemare');
  await page.locator('.pmgrid td[data-mdcell="2026-12-22"] button.ovd.off').first().click(); await page.waitForTimeout(200);
  assert.match(await text(page, '#toast'), /Compresenza tolta/);
  assert.equal(await page.locator('.pmgrid td[data-mdcell="2026-12-22"] .ovon').count(), on0, 'tolta: com\'era prima');
  assert.deepEqual(errors, []);
});

test('Telefono: la tendina «⋯» sta tutta dentro lo schermo, nel mese come nella settimana', async () => {
  const { page, errors } = await demo(env, { phone: true });
  const inside = async () => { const b = await page.locator('.morepop').boundingBox(), w = page.viewportSize().width; return b.x >= 0 && b.x + b.width <= w; };
  await page.click('#moreBtn'); assert.equal(await inside(), true, 'settimana');
  await page.mouse.click(5, 300); await page.waitForTimeout(100);
  await page.click('.pmodes [data-pmode=month]'); await page.waitForSelector('.pmgrid');
  await page.click('#moreBtn'); assert.equal(await inside(), true, 'mese');
  assert.equal(await page.locator('.morepop button').first().isVisible(), true);
  assert.deepEqual(errors, []);
});

test('Barra di Turni: «Genera proposta» e «⋯» allineati con i comandi in alto, le pastiglie sulla riga sotto', async () => {
  const { page, errors } = await demo(env);
  const top = sel => page.evaluate(s => Math.round(document.querySelector(s).getBoundingClientRect().top), sel);
  assert.equal(await top('#gen'), await top('#moreBtn'), 'Genera proposta e ⋯ sulla stessa riga');
  assert.equal(await top('#gen'), await top('.pmodes'), 'e sulla riga dell\'interruttore Settimana | Mese');
  assert.ok(await top('.toolpills') > await top('#gen'), 'le pastiglie stanno sotto');
  await page.click('.pmodes [data-pmode=month]'); await page.waitForSelector('.pmgrid');
  assert.equal(await top('#moreBtn'), await top('.pmodes'), 'anche nel mese');
  assert.deepEqual(errors, []);
});
