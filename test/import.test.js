const test = require('node:test'), assert = require('node:assert');
const E = require('../app/engine.js'), D = require('../app/demo.js'), I = require('./fixtures/dicembre-2026.js');

function company() {
  const c = D.build().companies ? D.build().companies[0] : D.build()[0];
  c.employees = c.employees.slice(0, 2); c.employees[0].firstName = 'Katia'; c.employees[1].firstName = 'Vittoria';
  return c;
}

test('importazione di dicembre: settimane complete senza problemi bloccanti, ore come sul foglio', () => {
  const c = company(), kat = c.employees[0].id;
  const r = I.apply(c, { storeId: c.stores[0].id, by: 'Test', fullDay: true, retireStores: [c.stores[1].id] });
  assert.deepStrictEqual(r.created, ['Anna', 'Melissa']);
  assert.strictEqual(c.employees.length, 4, 'Katia e Vittoria riusate');
  for (const w of I.WEEKS.slice(1, 4)) {
    const v = E.validate(E.resolveInput(c, w), c.plans[w].shifts).filter(i => i.level === 'bloccante');
    assert.deepStrictEqual(v.map(i => i.msg), [], w);
  }
  const tot = (name) => { const e = c.employees.find(x => x.firstName === name); return I.WEEKS.flatMap(w => c.plans[w].shifts).filter(s => s.empId === e.id && s.date.startsWith('2026-12')).reduce((n, s) => n + s.end - s.start, 0) / 60; };
  assert.deepStrictEqual([tot('Katia'), tot('Anna'), tot('Vittoria')], [149, 120, 144]);
  assert.strictEqual(c.employees.find(e => e.id === kat).weeks['2026-12-21'].target, 29 * 60);
  // 24/12: fasce del giorno 9–14 e 14–20 richieste, la 9–15 no; compresenza solo nei giorni del foglio.
  const inp = E.resolveInput(c, '2026-12-21'), day = inp.stores[0].days['2026-12-24'];
  assert.deepStrictEqual(day.reqs.map(q => E.fmtRange(q.start, q.end)).sort(), ['09:00–14:00', '13:00–19:00', '14:00–20:00']);
  assert.strictEqual(inp.stores[0].days['2026-12-22'].overlap, false);
  assert.strictEqual(inp.stores[0].days['2026-12-27'].overlap, true);
  // L'ultima settimana si completa con «Genera» senza toccare i turni importati.
  const w = '2026-12-28', g = E.generate(E.resolveInput(c, w), { locked: c.plans[w].shifts });
  assert.deepStrictEqual(E.validate(E.resolveInput(c, w), g.shifts).filter(i => i.level === 'bloccante'), []);
  // Rifarla non duplica nulla.
  const n = [c.templates.length, c.stores.length, c.employees.length, c.authorizations.length];
  I.apply(c, { storeId: c.stores[0].id, by: 'Test' });
  assert.deepStrictEqual([c.templates.length, c.stores.length, c.employees.length, c.authorizations.length], n);
});

test('pubblicazione di un solo negozio: contano solo i controlli di quel negozio e di chi ci lavora', () => {
  const c = company();
  I.apply(c, { storeId: c.stores[0].id, by: 'Test', fullDay: true });
  const w = '2026-12-14', inp = E.resolveInput(c, w), shifts = c.plans[w].shifts;
  const all = E.validate(inp, shifts).filter(i => i.level === 'bloccante');
  assert.ok(all.some(i => i.ref.storeId === c.stores[1].id), 'il negozio di prova scoperto blocca la settimana intera');
  assert.deepStrictEqual(E.validate(inp, shifts, { storeIds: [c.stores[0].id] }).filter(i => i.level === 'bloccante'), []);
  assert.ok(E.validate(inp, shifts, { storeIds: [c.stores[1].id] }).some(i => i.level === 'bloccante'));
});

test('pubblicazione mensile: contano solo i giorni del mese; ore delle settimane a cavallo come avviso', () => {
  const c = company();
  c.settings.hoursCheck = 'settimana';
  I.apply(c, { storeId: c.stores[0].id, by: 'Test', fullDay: true, retireStores: [c.stores[1].id] });
  // 28/12–3/1: il 2 e 3 gennaio sono scoperti, ma per dicembre non contano.
  const w = '2026-12-28', inp = E.resolveInput(c, w), sh = c.plans[w].shifts;
  assert.ok(E.validate(inp, sh).some(i => i.level === 'bloccante'));
  const dic = E.validate(inp, sh, { from: '2026-12-28', to: '2026-12-31' });
  assert.deepStrictEqual(dic.filter(i => i.level === 'bloccante'), []);
  assert.ok(dic.some(i => i.level === 'avviso' && i.code === 'target-mancante'), 'le ore della settimana restano visibili come avviso');
  const gen = E.validate(inp, sh, { from: '2027-01-01', to: '2027-01-03' });
  assert.ok(gen.some(i => i.level === 'bloccante' && i.ref.date === '2027-01-02'));
  // 30/11–6/12: il turno di Melissa (non attiva) è il 30 novembre, fuori da dicembre.
  const w1 = '2026-11-30';
  assert.deepStrictEqual(E.validate(E.resolveInput(c, w1), c.plans[w1].shifts, { from: '2026-12-01', to: '2026-12-06' }).filter(i => i.level === 'bloccante'), []);
});
