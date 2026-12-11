const test = require('node:test');
const assert = require('node:assert/strict');
const E = require('../app/engine.js');
const D = require('../app/demo.js');
const WEEK = '2026-12-14';
const m = E.toMin;

const fresh = () => D.build();
const A = () => fresh().companies[0];
const codes = v => v.map(i => i.code);
const blocking = v => v.filter(i => i.level === 'bloccante');

test('minuti e orari', () => {
  assert.equal(m('09:00'), 540);
  assert.equal(E.fmt(1260), '21:00');
  assert.equal(E.hours(1800), '30 ore');
  assert.throws(() => m('25:99'));
});

test('date e settimane, indipendenti dall\'ora legale', () => {
  assert.equal(E.dow('2026-12-14'), 0);
  assert.equal(E.dow('2026-12-20'), 6);
  assert.equal(E.weekStartOf('2026-12-17', 0), '2026-12-14');
  assert.equal(E.addDays('2026-03-28', 2), '2026-03-30'); // passaggio all'ora legale
  assert.equal(E.weekDates(WEEK).length, 7);
});

test('componibilità dei target con durate arbitrarie', () => {
  assert.deepEqual(E.compose(1800, [360]), [360, 360, 360, 360, 360]);
  assert.equal(E.compose(2340, [360]), null); // 39 ore con soli turni da 6
  assert.deepEqual(E.compose(2340, [360, 180]).reduce((a, b) => a + b), 2340);
  assert.ok(E.compose(1440, [480, 240]));
});

test('ereditarietà orario: eccezione per data > negozio > azienda', () => {
  const c = A(); const sta = c.stores[1], cen = c.stores[0];
  assert.equal(E.resolveOpening(c, sta, '2026-12-17').source, 'eccezione');
  assert.equal(E.resolveOpening(c, sta, '2026-12-14').source, 'negozio');
  assert.deepEqual(E.resolveOpening(c, sta, '2026-12-14').ranges, []);
  assert.equal(E.resolveOpening(c, cen, '2026-12-15').source, 'azienda');
});

test('ereditarietà target: azienda → persona → settimana', () => {
  const c = A(); const e = c.employees[0];
  assert.equal(E.employeeTarget(c, e, WEEK).source, 'persona');
  e.weeks[WEEK] = { target: 1440 };
  assert.deepEqual(E.employeeTarget(c, e, WEEK), { value: 1440, source: 'settimana' });
  assert.equal(E.employeeTarget(c, e, '2026-12-21').value, 1800); // AC-05: altre settimane invariate
  e.profile.defaultTarget = null;
  assert.equal(E.employeeTarget(c, e, '2026-12-21').source, 'azienda');
});

test('fascia fuori orario: esclusa e segnalata, non richiesta', () => {
  const inp = E.resolveInput(A(), WEEK);
  const sun = inp.stores[0].days['2026-12-20'];
  assert.equal(sun.reqs.length, 1);
  assert.equal(sun.excluded[0].start, m('15:00'));
  assert.ok(codes(E.validate(inp, [])).includes('fascia-fuori-orario'));
});

test('compresenza solo nei giorni configurati (AC-02)', () => {
  const inp = E.resolveInput(A(), WEEK);
  const cen = inp.stores[0].days;
  assert.ok(!cen['2026-12-14'].reqs.some(r => r.type === 'overlap')); // lunedì no
  assert.equal(cen['2026-12-15'].reqs.filter(r => r.type === 'overlap').length, 1); // martedì sì
});

test('generazione: coperture complete, target esatti, extra marcati (AC-01, AC-04, AC-06)', () => {
  const inp = E.resolveInput(A(), WEEK);
  const g = E.generate(inp);
  const v = E.validate(inp, g.shifts);
  assert.deepEqual(blocking(v), []);
  E.summary(inp, g.shifts).forEach(s => assert.equal(s.assigned, s.target));
  assert.ok(g.shifts.some(s => s.kind === 'extra'));
  assert.ok(v.some(i => i.code === 'extra' && i.level === 'avviso'));
});

test('nessuna sovrapposizione tra negozi diversi', () => {
  const inp = E.resolveInput(A(), WEEK);
  const sh = [
    { id: 1, empId: 'e-luc', storeId: 'st-cen', date: '2026-12-15', templateId: 'a-mat', start: m('09:00'), end: m('15:00'), kind: 'required' },
    { id: 2, empId: 'e-luc', storeId: 'st-sta', date: '2026-12-15', templateId: 'a-cmp', start: m('13:00'), end: m('19:00'), kind: 'extra' }
  ];
  assert.ok(codes(E.validate(inp, sh)).includes('sovrapposizione'));
  const g = E.generate(inp);
  assert.ok(!codes(E.validate(inp, g.shifts)).includes('sovrapposizione'));
});

test('assegnazione in negozio diverso dal base è consentita (AC-03)', () => {
  const inp = E.resolveInput(A(), WEEK);
  const sh = [{ id: 1, empId: 'e-ann', storeId: 'st-cen', date: '2026-12-14', templateId: 'a-mat', start: m('09:00'), end: m('15:00'), kind: 'required' }];
  const v = E.validate(inp, sh).filter(i => i.ref.shiftId === 1);
  assert.deepEqual(v, []);
});

test('limiti: disattivati non vincolano, attivati sono rigidi (AC-07)', () => {
  const c = A(); const e = c.employees.find(x => x.id === 'e-luc');
  let inp = E.resolveInput(c, WEEK);
  assert.deepEqual(blocking(E.validate(inp, E.generate(inp).shifts)), []);
  e.limits.maxWeeklyMinutes = { enabled: true, value: 1800 };
  inp = E.resolveInput(c, WEEK);
  const g = E.generate(inp);
  assert.ok(g.shifts.filter(s => s.empId === 'e-luc').reduce((n, s) => n + s.end - s.start, 0) <= 1800);
  assert.ok(codes(E.validate(inp, g.shifts)).includes('target-mancante')); // target 36 > limite 30: diagnosticato
});

test('nessun riposo implicito: due turni non sovrapposti nello stesso giorno sono ammessi (AC-08)', () => {
  const inp = E.resolveInput(A(), WEEK);
  const sh = [
    { id: 1, empId: 'e-luc', storeId: 'st-cen', date: '2026-12-15', templateId: 'a-mat', start: m('09:00'), end: m('15:00'), kind: 'required' },
    { id: 2, empId: 'e-luc', storeId: 'st-cen', date: '2026-12-15', templateId: 'a-pom', start: m('15:00'), end: m('21:00'), kind: 'required' }
  ];
  assert.deepEqual(E.validate(inp, sh).filter(i => i.ref.empId === 'e-luc' && i.code !== 'target-mancante'), []);
});

test('39 ore: impossibili con soli turni da 6, possibili con turno parziale autorizzato (AC-09)', () => {
  const c = A(); const e = c.employees.find(x => x.id === 'e-mar');
  e.weeks[WEEK] = { target: 2340 };
  let inp = E.resolveInput(c, WEEK);
  let v = E.validate(inp, E.generate(inp).shifts);
  assert.ok(codes(v).includes('target-non-ammesso'));
  const msg = v.find(i => i.code === 'target-non-componibile').msg;
  assert.match(msg, /39 ore non è raggiungibile con turni da 6 ore/);
  c.authorizations.push({ empId: 'e-mar', weekKey: WEEK, status: 'approvata', targetMinutes: 2340, templateIds: ['a-par'], reason: 'Inventario di fine anno', by: 'Sara Conti' });
  inp = E.resolveInput(c, WEEK);
  const g = E.generate(inp);
  v = E.validate(inp, g.shifts);
  assert.deepEqual(blocking(v), []);
  assert.equal(E.summary(inp, g.shifts).find(s => s.empId === 'e-mar').assigned, 2340);
  assert.ok(g.shifts.some(s => s.empId === 'e-mar' && s.templateId === 'a-par'));
});

test('copertura impossibile: diagnostica con negozio, giorno, fascia e causa (AC-11)', () => {
  const c = A();
  c.employees.forEach(e => { e.availability[2] = []; }); // nessuno il mercoledì
  const inp = E.resolveInput(c, WEEK);
  const v = E.validate(inp, E.generate(inp).shifts);
  const i = v.find(x => x.code === 'copertura-mancante' && x.ref.date === '2026-12-16');
  assert.match(i.msg, /Centro — mercoledì \d+ dicembre, 09:00–15:00: nessuna persona disponibile e compatibile \(7 indisponibili\)/);
});

test('turno fuori catalogo bloccato, doppia copertura bloccata', () => {
  const inp = E.resolveInput(A(), WEEK);
  const sh = [
    { id: 1, empId: 'e-luc', storeId: 'st-cen', date: '2026-12-15', templateId: 'a-mat', start: m('08:00'), end: m('15:00'), kind: 'required' },
    { id: 2, empId: 'e-mar', storeId: 'st-cen', date: '2026-12-16', templateId: 'a-mat', start: m('09:00'), end: m('15:00'), kind: 'required' },
    { id: 3, empId: 'e-sof', storeId: 'st-cen', date: '2026-12-16', templateId: 'a-mat', start: m('09:00'), end: m('15:00'), kind: 'required' }
  ];
  const c = codes(E.validate(inp, sh));
  assert.ok(c.includes('orario-non-abilitato'));
  assert.ok(c.includes('doppia-copertura'));
});

test('motore senza costanti di orario: catalogo 08–14 / 14–20 (AC-14)', () => {
  const b = fresh().companies[1];
  const inp = E.resolveInput(b, WEEK);
  const g = E.generate(inp);
  assert.deepEqual(blocking(E.validate(inp, g.shifts)), []);
  assert.ok(g.shifts.every(s => [m('08:00'), m('11:00'), m('14:00')].includes(s.start)));
  // Fasce da 8 e 4 ore e target 32: tutto funziona senza toccare il codice.
  b.templates = [
    { id: 'x1', name: 'Lunga', start: m('08:00'), end: m('16:00'), type: 'standard', enabled: true },
    { id: 'x2', name: 'Sera', start: m('16:00'), end: m('20:00'), type: 'standard', enabled: true }
  ];
  b.settings.allowedTargets = [1920, 1440];
  b.employees.forEach(e => { e.profile.defaultTarget = 1440; });
  const inp2 = E.resolveInput(b, WEEK);
  const g2 = E.generate(inp2);
  assert.deepEqual(blocking(E.validate(inp2, g2.shifts)), []);
});

test('isolamento: l\'input di un\'azienda contiene solo i suoi dati (AC-16)', () => {
  const d = fresh();
  const inp = E.resolveInput(d.companies[1], WEEK);
  assert.ok(inp.employees.every(e => d.companies[1].employees.some(x => x.id === e.id)));
  // Un turno con una persona di un'altra azienda è respinto.
  const v = E.validate(inp, [{ id: 1, empId: 'e-giu', storeId: 'st-por', date: '2026-12-14', templateId: 'b-mat', start: m('08:00'), end: m('14:00'), kind: 'required' }]);
  assert.ok(codes(v).includes('persona-inattiva'));
});

test('validazione configurazione: fasce incoerenti e persone senza fasce', () => {
  const c = A();
  c.templates.push({ id: 'bad', name: 'Rotta', start: m('15:00'), end: m('10:00'), type: 'standard', enabled: false });
  c.employees[0].profile.templateIds = ['inesistente'];
  const v = E.validateConfig(c);
  assert.equal(v.length, 2);
});

test('generazione limitata a un negozio: gli altri restano com\'erano', () => {
  const demo = D.build('2026-12-14'), c = demo.companies[0], w = '2026-12-14';
  const inp = E.resolveInput(c, w);
  const [a, b] = inp.stores;
  const full = E.generate(inp).shifts;
  const other = full.filter(s => s.storeId === b.id);
  const g = E.generate(inp, { storeIds: [a.id], keep: other });
  const bAfter = g.shifts.filter(s => s.storeId === b.id);
  assert.deepStrictEqual(bAfter.map(s => s.id).sort(), other.map(s => s.id).sort());
  assert.ok(bAfter.every(s => !s.locked || other.find(o => o.id === s.id).locked));
  assert.ok(g.shifts.some(s => s.storeId === a.id));
  assert.ok(!E.validate(inp, g.shifts).some(i => i.code === 'sovrapposizione'));
});
