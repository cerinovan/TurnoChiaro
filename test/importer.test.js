const test = require('node:test'), assert = require('node:assert');
const fs = require('node:fs'), path = require('node:path');
const E = require('../app/engine.js'), D = require('../app/demo.js'), I = require('../app/importer.js');
const DEC = fs.readFileSync(path.join(__dirname, 'fixtures', 'dicembre-2026.txt'), 'utf8');

function company() {
  const c = D.build().companies[0];
  c.employees = c.employees.slice(0, 2); c.employees[0].firstName = 'Katia'; c.employees[1].firstName = 'Vittoria';
  return c;
}
const choices = { anna: '+', melissa: '+' };

test('lettura del testo: righe, giorni chiusi, assenze e errori con il numero di riga', () => {
  const p = I.parse(DEC);
  assert.deepStrictEqual(p.errors, []);
  assert.strictEqual(p.month, '2026-12'); assert.strictEqual(p.store, 'Grande Mela');
  assert.strictEqual(p.rows.filter(r => r.kind === 'turno').length, 72);
  assert.deepStrictEqual(p.rows.filter(r => r.kind === 'assenza').map(r => r.date + r.abs), ['2026-12-01recupero', '2026-12-02recupero']);
  assert.deepStrictEqual(p.closed.map(x => x.reason), ['Natale', 'Capodanno']);
  const bad = I.parse('TURNOCHIARO-IMPORT 1\nmese: 2026-12\n2026-12-01: Katia 15-9, Anna boh\n2026-13-01: Katia 9-15\nquesto no');
  assert.deepStrictEqual(bad.errors.map(e => e.line), [3, 3, 4, 5]);
  assert.match(I.parse('ciao').errors[0].msg, /TURNOCHIARO-IMPORT 1/);
  assert.match(I.parse('TURNOCHIARO-IMPORT 1\n2026-12-01: Katia 9-15').errors[0].msg, /mese/);
  assert.ok(I.parse('TURNOCHIARO-IMPORT 1\nmese: 2026-12\n2026-02-01: Katia 9-15').errors.some(e => /lontana/.test(e.msg)));
});

test('importazione di dicembre dal testo: ore come sul foglio, nessun errore bloccante, gruppi del giorno', () => {
  const c = company(), p = I.parse(DEC), s0 = c.stores[0];
  c.stores[1].active = false;   // il negozio di prova non c'entra con questo foglio
  assert.throws(() => I.apply(c, p, { storeId: s0.id }), /Chi è «Melissa»/);
  const r = I.apply(c, p, { storeId: s0.id, choices, by: 'Test' });
  assert.deepStrictEqual(r.created.sort(), ['Anna', 'Melissa']);
  assert.strictEqual(c.employees.length, 4, 'Katia e Vittoria riusate');
  assert.strictEqual(r.shifts, 72); assert.strictEqual(r.absences, 2); assert.strictEqual(r.closed, 2);
  const tot = name => { const e = c.employees.find(x => x.firstName === name); return Object.values(c.plans).flatMap(pl => pl.shifts).filter(s => s.empId === e.id && s.date.startsWith('2026-12')).reduce((n, s) => n + s.end - s.start, 0) / 60; };
  assert.deepStrictEqual([tot('Katia'), tot('Anna'), tot('Vittoria')], [149, 120, 144]);
  for (const w of ['2026-12-07', '2026-12-14', '2026-12-21']) {
    const v = E.validate(E.resolveInput(c, w), c.plans[w].shifts).filter(i => i.level === 'bloccante');
    assert.deepStrictEqual(v.map(i => i.msg), [], w);
  }
  const day = E.resolveInput(c, '2026-12-21').stores.find(x => x.id === s0.id).days;
  assert.deepStrictEqual(day['2026-12-24'].reqs.map(q => E.fmtRange(q.start, q.end)).sort(), ['09:00–14:00', '13:00–19:00', '14:00–20:00']);
  assert.strictEqual(day['2026-12-22'].overlap, false); assert.strictEqual(day['2026-12-27'].overlap, true);
  assert.deepStrictEqual(day['2026-12-25'].ranges, [], 'Natale chiuso');
  // 30 novembre: Anna lavora a Adigeo, negozio creato chiuso e aperto solo quel giorno
  const adigeo = c.stores.find(x => x.name === 'Adigeo');
  assert.ok(adigeo && Object.keys(adigeo.exceptions).join() === '2026-11-30');
  // REC di Vittoria il 1 e 2 dicembre, e il mese risulta importato
  const vit = c.employees.find(x => x.firstName === 'Vittoria');
  assert.deepStrictEqual(vit.absences.map(a => a.from + a.kind), ['2026-12-01recupero', '2026-12-02recupero']);
  assert.strictEqual(c.settings.imports['2026-12'].shifts, 72);
  assert.strictEqual(c.settings.importAliases.anna, c.employees.find(x => x.firstName === 'Anna').id);
});

test('rifare l\'importazione non duplica niente, tocca solo i giorni scritti e i negozi nominati', () => {
  const c = company(), p = I.parse(DEC), s0 = c.stores[0], other = c.stores[1];
  I.apply(c, p, { storeId: s0.id, choices });
  const kat = c.employees.find(x => x.firstName === 'Katia');
  // un turno manuale in un altro negozio e uno in un giorno non scritto: restano
  const w = '2026-12-14';
  c.plans[w].shifts.push({ id: 'x1', empId: kat.id, storeId: other.id, date: '2026-12-16', templateId: c.templates[0].id, start: 540, end: 900, kind: 'required' });
  c.plans['2027-01-04'] = { status: 'bozza', version: 1, shifts: [{ id: 'x2', empId: kat.id, storeId: s0.id, date: '2027-01-05', templateId: c.templates[0].id, start: 540, end: 900, kind: 'required' }], versions: [] };
  const n = [c.templates.length, c.stores.length, c.employees.length, c.employees.map(e => (e.absences || []).length).join(), Object.values(c.plans).flatMap(x => x.shifts).length];
  I.apply(c, p, { storeId: s0.id });   // gli alias ricordano Anna e Melissa
  assert.deepStrictEqual([c.templates.length, c.stores.length, c.employees.length, c.employees.map(e => (e.absences || []).length).join(), Object.values(c.plans).flatMap(x => x.shifts).length], n);
  assert.ok(c.plans[w].shifts.some(s => s.id === 'x1'));
  assert.ok(c.plans['2027-01-04'].shifts.some(s => s.id === 'x2'));
});

test('settimana già pubblicata: diventa una nuova bozza; anteprima senza cambiare niente', () => {
  const c = company(), p = I.parse(DEC), s0 = c.stores[0];
  c.plans['2026-12-07'] = { status: 'pubblicato', version: 2, shifts: [], versions: [] };
  const before = JSON.stringify(c);
  const pv = I.preview(c, p, { storeId: s0.id, choices });
  assert.strictEqual(JSON.stringify(c), before, 'l\'anteprima non cambia niente');
  assert.ok(pv.weeks.find(x => x.week === '2026-12-07').published);
  assert.deepStrictEqual(pv.hours.map(h => [h.name, h.total / 60]).sort(), [['Anna', 126], ['Katia', 155], ['Melissa', 6], ['Vittoria', 144]].sort(), 'ore dal foglio, novembre compreso');
  assert.deepStrictEqual(pv.unresolved, []); assert.strictEqual(pv.issues.errors, 0);
  const none = I.preview(c, p, { storeId: s0.id });
  assert.deepStrictEqual(none.unresolved.map(x => x.name).sort(), ['Anna', 'Melissa'], 'da scegliere');
  I.apply(c, p, { storeId: s0.id, choices });
  assert.strictEqual(c.plans['2026-12-07'].status, 'bozza'); assert.strictEqual(c.plans['2026-12-07'].version, 3);
  assert.strictEqual(I.preview(c, p, { storeId: s0.id }).done.shifts, 72, 'risulta già importato');
});
