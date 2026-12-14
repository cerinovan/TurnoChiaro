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
  const c0 = A(); c0.settings.generatorExtras = true; // extra automatici attivati (predefinito: spenti)
  const inp = E.resolveInput(c0, WEEK);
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
  e.limits.maxDays = { enabled: true, value: 4 };
  inp = E.resolveInput(c, WEEK);
  const g = E.generate(inp);
  assert.ok(new Set(g.shifts.filter(s => s.empId === 'e-luc').map(s => s.date)).size <= 4);
  assert.ok(codes(E.validate(inp, g.shifts)).includes('target-mancante')); // target 36 = 6 giorni > limite 4: diagnosticato
});

test('riposo minimo tra turni e giorni consecutivi: limiti dell\'azienda o della persona, anche a cavallo di due settimane', () => {
  const c = A(); c.settings.oneShiftPerDay = true;
  const inp0 = E.resolveInput(c, WEEK), d = inp0.dates;
  const mat = c.templates.find(t => t.start === m('09:00') && t.end === m('15:00')), pom = c.templates.find(t => t.start === m('15:00') && t.end === m('21:00'));
  const sh = (day, t, id) => ({ id: id || 'r' + day, empId: 'e-luc', storeId: 'st-sta', date: d[day], templateId: t.id, start: t.start, end: t.end, kind: 'extra' });
  // serale e poi mattina presto del giorno dopo: con fasce 15–21 e 9–15 sono 12 ore di riposo; con un minimo di 13 ore è un errore
  const plan = [sh(0, pom), sh(1, mat)];
  const lim = () => E.validate(E.resolveInput(c, WEEK), plan).filter(i => i.code === 'limite');
  assert.equal(lim().length, 0, 'limite spento: nessun vincolo');
  c.settings.limits = { minRestMinutes: { enabled: true, value: 13 * 60 } };
  assert.equal(lim().length, 1); assert.match(lim()[0].msg, /solo 12 ore di riposo dal turno prima, meno del minimo di 13 ore/);
  c.settings.limits.minRestMinutes.value = 11 * 60; assert.equal(lim().length, 0, '12 ore ≥ 11 ore');
  // il generatore non crea mai riposi più corti del minimo
  c.settings.limits.minRestMinutes.value = 13 * 60;
  const inp = E.resolveInput(c, WEEK), g = E.generate(inp);
  assert.ok(!E.validate(inp, g.shifts).some(i => i.code === 'limite'), 'nessuna violazione nel piano generato');
  // limite proprio della persona che prevale su quello aziendale spento
  c.settings.limits = {}; c.employees.find(x => x.id === 'e-luc').limits.minRestMinutes = { enabled: true, value: 13 * 60 };
  assert.equal(lim().length, 1);
  // giorni consecutivi: 4 di fila con massimo 3
  const c2 = A(); c2.settings.limits = { maxConsecutiveDays: { enabled: true, value: 3 } };
  const four = [0, 1, 2, 3].map(i => sh(i, mat, 'q' + i)), runs = () => E.validate(E.resolveInput(c2, WEEK), four).filter(i => i.code === 'limite');
  assert.equal(runs().length, 1); assert.match(runs()[0].msg, /4 giorni di fila, oltre il massimo di 3/);
  // a cavallo: due giorni già lavorati a fine settimana precedente + 2 in questa = 4 di fila
  const prevW = E.addDays(WEEK, -7), pd = E.weekDates(prevW);
  c2.plans = { [prevW]: { status: 'bozza', version: 1, versions: [], shifts: [5, 6].map(i => ({ id: 'p' + i, empId: 'e-luc', storeId: 'st-sta', date: pd[i], templateId: mat.id, start: mat.start, end: mat.end, kind: 'extra' })) } };
  assert.equal(E.resolveInput(c2, WEEK).employees.find(e => e.id === 'e-luc').tailDays, 2);
  const two = [0, 1].map(i => sh(i, mat, 'z' + i));
  assert.equal(E.validate(E.resolveInput(c2, WEEK), two).filter(i => i.code === 'limite').length, 1, 'con i 2 giorni della settimana prima fa 4 di fila');
  // riposo minimo dalla settimana precedente: finiva alle 21 di domenica
  const c3 = A(); c3.settings.limits = { minRestMinutes: { enabled: true, value: 13 * 60 } };
  c3.plans = { [prevW]: { status: 'bozza', version: 1, versions: [], shifts: [{ id: 'pp', empId: 'e-luc', storeId: 'st-sta', date: pd[6], templateId: pom.id, start: pom.start, end: pom.end, kind: 'extra' }] } };
  assert.equal(E.validate(E.resolveInput(c3, WEEK), [sh(0, mat, 'm0')]).filter(i => i.code === 'limite').length, 1, 'lunedì alle 9 dopo la domenica alle 21: solo 12 ore');
});

test('doppi turni: vietati per regola aziendale (predefinita), ammessi se la regola è spenta (AC-08)', () => {
  const c = A();
  const dbl = [
    { id: 1, empId: 'e-luc', storeId: 'st-cen', date: '2026-12-15', templateId: 'a-mat', start: m('09:00'), end: m('15:00'), kind: 'required' },
    { id: 2, empId: 'e-luc', storeId: 'st-sta', date: '2026-12-15', templateId: 'a-pom', start: m('15:00'), end: m('21:00'), kind: 'required' }
  ];
  const v = E.validate(E.resolveInput(c, WEEK), dbl).filter(i => i.code === 'doppio-turno');
  assert.equal(v.length, 1); assert.equal(v[0].level, 'bloccante'); assert.match(v[0].msg, /martedì 15 dicembre: due turni nello stesso giorno/);
  // Forzato da un amministratore: resta un avviso (non blocca la pubblicazione), con le ore del giorno.
  const forced = [dbl[0], { ...dbl[1], forced: true }];
  const vf = E.validate(E.resolveInput(c, WEEK), forced).filter(i => /doppio-turno/.test(i.code));
  assert.equal(vf.length, 1); assert.equal(vf[0].level, 'avviso'); assert.equal(vf[0].code, 'doppio-turno-forzato'); assert.match(vf[0].msg, /12 ore/);
  for (const co of fresh().companies) {
    const g = E.generate(E.resolveInput(co, WEEK)).shifts, seen = new Set();
    g.forEach(x => { const k = x.empId + x.date; assert.ok(!seen.has(k), 'doppio turno generato: ' + k); seen.add(k); });
  }
  c.settings.oneShiftPerDay = false;
  const inp = E.resolveInput(c, WEEK);
  const sh = [
    { id: 1, empId: 'e-luc', storeId: 'st-cen', date: '2026-12-15', templateId: 'a-mat', start: m('09:00'), end: m('15:00'), kind: 'required' },
    { id: 2, empId: 'e-luc', storeId: 'st-cen', date: '2026-12-15', templateId: 'a-pom', start: m('15:00'), end: m('21:00'), kind: 'required' }
  ];
  assert.deepEqual(E.validate(inp, sh).filter(i => i.ref.empId === 'e-luc' && i.code !== 'target-mancante'), []);
});

test('39 ore: impossibili con soli turni da 6, possibili con turno parziale autorizzato (AC-09)', () => {
  const c = A(); c.settings.generatorExtras = true; const e = c.employees.find(x => x.id === 'e-mar');
  e.weeks[WEEK] = { target: 2340 };
  let inp = E.resolveInput(c, WEEK);
  let v = E.validate(inp, E.generate(inp).shifts);
  assert.ok(!codes(v).includes('target-non-ammesso'), 'il target è libero: nessun «non ammesso»');
  assert.equal(v.find(i => i.code === 'target-non-componibile').level, 'avviso', 'non componibile: solo un avviso');
  const msg = v.find(i => i.code === 'target-non-componibile').msg;
  assert.match(msg, /39 ore non è raggiungibile con turni da 6 ore/);
  c.authorizations.push({ empId: 'e-mar', weekKey: WEEK, status: 'approvata', targetMinutes: 2340, templateIds: ['a-par'], reason: 'Inventario di fine anno', by: 'Sara Conti' });
  inp = E.resolveInput(c, WEEK);
  // Il generatore non piazza il turno autorizzato: riempie 36 ore con turni da 6 e lascia le 3 all'amministratore.
  const g = E.generate(inp);
  assert.ok(!g.shifts.some(s => s.empId === 'e-mar' && s.templateId === 'a-par'));
  assert.equal(E.summary(inp, g.shifts).find(s => s.empId === 'e-mar').assigned, 2160);
  v = E.validate(inp, g.shifts);
  assert.deepEqual(blocking(v).map(i => i.code), ['target-mancante']);
  assert.match(blocking(v)[0].msg, /il turno autorizzato va aggiunto a mano/);
  // L'amministratore lo aggiunge a mano nello stesso giorno di un pomeriggio: la regola «un turno al giorno» non vale per il turno autorizzato.
  const pm = g.shifts.find(s => s.empId === 'e-mar' && s.start >= m('15:00'));
  const shifts = g.shifts.concat({ id: 'par', empId: 'e-mar', storeId: pm.storeId, date: pm.date, templateId: 'a-par', start: m('09:00'), end: m('12:00'), kind: 'extra' });
  v = E.validate(inp, shifts);
  assert.deepEqual(blocking(v), []);
  assert.equal(E.summary(inp, shifts).find(s => s.empId === 'e-mar').assigned, 2340);
  // Rigenerando con il turno autorizzato bloccato, Marco resta a 39 ore esatte.
  const g2 = E.generate(inp, { locked: [shifts[shifts.length - 1]] });
  assert.equal(E.summary(inp, g2.shifts).find(s => s.empId === 'e-mar').assigned, 2340);
  assert.deepEqual(blocking(E.validate(inp, g2.shifts)), []);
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

test('alternanza mattina/pomeriggio: segnalata, rispettata dal generatore, configurabile', () => {
  const c = A(), inp = () => E.resolveInput(c, WEEK);
  const cen = c.stores.find(s => s.id === 'st-cen'), mat = c.templates.find(t => t.start === m('09:00') && t.end === m('15:00'));
  const pom = c.templates.find(t => t.start === m('15:00') && t.end === m('21:00'));
  const sh = (date, t) => ({ id: 'x' + date + t.id, empId: 'e-mar', storeId: cen.id, date, templateId: t.id, start: t.start, end: t.end, kind: 'required' });
  const allMorning = E.weekDates(WEEK).slice(0, 4).map(d => sh(d, mat));
  const alt = v => E.validate(inp(), v).filter(i => i.code === 'alternanza');
  assert.equal(alt(allMorning).length, 1);
  assert.equal(alt(allMorning)[0].level, 'avviso', 'predefinito: avviso, non blocca');
  assert.match(alt(allMorning)[0].msg, /solo turni di mattina/);
  assert.equal(alt(allMorning.slice(0, 3).concat(sh(E.weekDates(WEEK)[3], pom))).length, 0, 'una mattina e un pomeriggio bastano');
  assert.equal(alt(allMorning.slice(0, 1)).length, 0, 'un solo turno non conta');
  // Chi è disponibile solo la mattina non viene segnalato.
  const marco = c.employees.find(e => e.id === 'e-mar'); const saved = marco.availability;
  marco.availability = Object.fromEntries([0, 1, 2, 3, 4, 5, 6].map(d => [d, [[m('09:00'), m('15:00')]]]));
  assert.equal(alt(allMorning).length, 0);
  marco.availability = saved;
  c.settings.alternation = { level: 'bloccante' }; assert.equal(alt(allMorning)[0].level, 'bloccante');
  c.settings.alternation = { level: 'off' }; assert.equal(alt(allMorning).length, 0);
  c.settings.alternation = { level: 'bloccante', split: m('16:00') };
  assert.equal(alt(allMorning).length, 0, 'con la soglia alle 16:00 tutte le fasce sono mattina: nessun pomeriggio da alternare');
  c.settings.alternation = { level: 'bloccante', split: m('10:00') };
  assert.equal(alt(allMorning).length, 1, 'con la soglia alle 10:00 il 09–15 resta mattina');
  assert.equal(alt(E.weekDates(WEEK).slice(0, 3).map(d => sh(d, pom))).length, 1, 'tre pomeriggi 15–21 restano da alternare');
  c.settings.alternation = {};
  // Generatore: nessuna persona con soli turni di una parte del giorno, in tutte le aziende demo e settimane.
  for (const co of fresh().companies) for (const w of ['2026-12-07', WEEK, '2026-12-21']) {
    const i2 = E.resolveInput(co, w);
    assert.equal(E.validate(i2, E.generate(i2).shifts).filter(i => i.code === 'alternanza').length, 0, co.name + ' ' + w);
  }
});

test('il generatore mette ognuno solo nel suo negozio base; i turni messi a mano altrove restano', () => {
  const c = A(), inp = E.resolveInput(c, WEEK), base = id => inp.employees.find(e => e.id === id).baseStoreId;
  const g = E.generate(inp).shifts;
  assert.ok(g.every(s => !base(s.empId) || base(s.empId) === s.storeId), 'nessuna persona fuori dal suo negozio');
  // Giulia (Centro) messa a mano alla Stazione e bloccata: rigenerando resta lì.
  const forced = { id: 'f1', empId: 'e-giu', storeId: 'st-sta', date: '2026-12-15', templateId: 'a-mat', start: m('09:00'), end: m('15:00'), kind: 'required', locked: true };
  const g2 = E.generate(inp, { locked: [forced] }).shifts;
  assert.ok(g2.some(s => s.id === 'f1' && s.storeId === 'st-sta'));
  assert.equal(g2.filter(s => s.storeId === 'st-sta' && s.date === '2026-12-15' && s.templateId === 'a-mat' && s.kind !== 'extra').length, 1);
  // Se nel negozio non c'è nessuno, la diagnostica suggerisce di assegnare a mano qualcuno di un altro negozio.
  c.employees.filter(e => e.baseStoreId === 'st-sta').forEach(e => { e.availability[1] = []; });
  const i3 = E.resolveInput(c, WEEK), v = E.validate(i3, []).find(i => i.code === 'copertura-mancante' && i.ref.storeId === 'st-sta' && i.ref.date === '2026-12-15');
  assert.match(v.msg, /nessuna persona di questo negozio disponibile.*di altri negozi potrebbero coprirlo/);
  assert.match(v.action, /assegnala a mano/);
  c.settings.generatorBaseStoreOnly = false;
  const i4 = E.resolveInput(c, WEEK);
  assert.equal(i4.rules.baseStoreOnly, false);
  assert.doesNotMatch(E.validate(i4, []).find(i => i.code === 'copertura-mancante' && i.ref.storeId === 'st-sta').msg, /altri negozi/, 'con la regola spenta chi è di un altro negozio conta come disponibile');
});

test('negozio abituale: gli altri negozi entrano solo se serve; senza negozio la persona è «jolly»', () => {
  const c = A(), TUE = '2026-12-15';
  c.stores.find(x => x.id === 'st-cen').overlapDays = {};   // martedì al Centro: 2 turni per 3 persone, quindi una è libera
  ['e-ann', 'e-luc', 'e-pao'].forEach(id => { c.employees.find(e => e.id === id).availability[1] = []; });   // alla Stazione resta solo Elena
  const gaps = (shifts, cc = c) => E.validate(E.resolveInput(cc, WEEK), shifts).filter(i => i.code === 'copertura-mancante' && i.ref.storeId === 'st-sta' && i.ref.date === TUE);
  const awayOf = (shifts, cc = c) => shifts.filter(x => { const e = cc.employees.find(y => y.id === x.empId); return e.baseStoreId && e.baseStoreId !== x.storeId; });
  // «Solo nel suo negozio»: la Stazione resta con un turno scoperto.
  assert.equal(gaps(E.generate(E.resolveInput(c, WEEK)).shifts).length, 1);
  // «Preferisci il suo, ma può coprire altri»: lo copre qualcuno del Centro, e solo quel turno è fuori dal negozio abituale.
  c.settings.generatorBaseStoreOnly = false;
  const open = E.generate(E.resolveInput(c, WEEK)).shifts;
  assert.equal(gaps(open).length, 0);
  assert.equal(awayOf(open).length, 1, 'un solo turno fuori dal negozio abituale');
  // Jolly: senza negozio abituale vale anche con «solo nel suo negozio».
  c.settings.generatorBaseStoreOnly = true;
  c.employees.find(e => e.id === 'e-giu').baseStoreId = null;
  const jolly = E.generate(E.resolveInput(c, WEEK)).shifts;
  assert.equal(gaps(jolly).length, 0);
  assert.ok(jolly.every(x => c.employees.find(e => e.id === x.empId).baseStoreId === x.storeId || x.empId === 'e-giu'), 'fuori sede solo la persona jolly');
});

test('settimana a cavallo: i giorni già pubblicati restano, gli altri si generano', () => {
  const demo = D.build('2026-12-28'), c = demo.companies[0], w = '2026-12-28';
  const inp = E.resolveInput(c, w);
  const dec = E.weekDates(w).filter(d => d <= '2026-12-31');
  const full = E.generate(inp).shifts;
  const kept = full.filter(s => dec.includes(s.date));
  const frozen = inp.stores.flatMap(s => dec.map(d => s.id + '|' + d));
  const g = E.generate(inp, { frozen, keep: kept });
  const decAfter = g.shifts.filter(s => dec.includes(s.date));
  // Dicembre identico, gennaio riempito.
  assert.deepStrictEqual(decAfter.map(s => s.id).sort(), kept.map(s => s.id).sort());
  const jan = g.shifts.filter(s => s.date >= '2027-01-01');
  assert.ok(jan.length > 0);
  const holes = E.validate(inp, g.shifts, { from: '2027-01-01', to: '2027-01-03' }).filter(i => i.code === 'copertura-mancante');
  assert.equal(holes.length, 0);
  assert.ok(!E.validate(inp, g.shifts).some(i => i.code === 'sovrapposizione' || i.code === 'doppio-turno'));
});

test('eccezione con sole ore: accettata dall\'amministratore per una settimana, i controlli tornano se le ore cambiano', () => {
  const c = A(), w = WEEK, inp = () => E.resolveInput(c, w);
  c.settings.hoursCheck = 'settimana';
  const mat = c.templates.find(t => t.start === m('09:00') && t.end === m('15:00')), pom = c.templates.find(t => t.start === m('15:00') && t.end === m('21:00'));
  const d = E.weekDates(w), sh = (i, t) => ({ id: 's' + i, empId: 'e-giu', storeId: 'st-cen', date: d[i], templateId: t.id, start: t.start, end: t.end, kind: 'required' });
  const six = [0, 1, 2, 3, 4, 5].map(i => sh(i, i % 2 ? pom : mat)); // 36 ore, target di Giulia 30
  const giu = v => E.validate(inp(), v).filter(i => i.ref.empId === 'e-giu');
  assert.ok(giu(six).some(i => i.code === 'target-superato' && i.level === 'bloccante'));
  c.authorizations.push({ id: 'o1', empId: 'e-giu', weekKey: w, status: 'approvata', exceptionType: 'eccezione', targetMinutes: 2160, templateIds: [], reason: 'inventario', by: 'Admin', at: '' });
  const v = giu(six);
  assert.ok(!v.some(i => /^target/.test(i.code) && i.level === 'bloccante'), 'accettate: nessun blocco sulle ore');
  assert.ok(v.some(i => i.code === 'eccezione' && /36 ore invece di 30 ore/.test(i.msg)));
  const s = E.summary(inp(), six).find(x => x.empId === 'e-giu');
  assert.equal(s.exception, true); assert.equal(s.base, 1800); assert.equal(s.diff, 0);
  // Le ore cambiano: il blocco torna.
  assert.ok(giu(six.slice(0, 5)).some(i => i.code === 'target-mancante' && /eccezione della settimana/.test(i.msg)));
  // Solo quella settimana.
  assert.equal(E.resolveInput(c, E.addDays(w, 7)).employees.find(e => e.id === 'e-giu').target, 1800);
});

test('senza extra automatici (predefinito): nessuna fascia raddoppiata, ore mancanti come avviso', () => {
  for (const co of fresh().companies) {
    co.settings.hoursCheck = 'settimana';
    const inp = E.resolveInput(co, WEEK), g = E.generate(inp);
    assert.equal(inp.rules.extras, false);
    assert.ok(!g.shifts.some(s => s.kind === 'extra'), 'nessun extra generato in ' + co.name);
    const v = E.validate(inp, g.shifts);
    assert.ok(v.filter(i => i.code === 'target-mancante').every(i => i.level === 'avviso'));
    assert.ok(!v.some(i => i.code === 'copertura-mancante'));
  }
});

test('pubblicazione provvisoria: lacune ed errori veri si distinguono, le caselle aperte si elencano', () => {
  const c = A(), inp = E.resolveInput(c, WEEK);
  const g = E.generate(inp).shifts;
  // Tolgo due turni richiesti: lacune (non errori).
  const sh = g.filter(s => s.kind !== 'extra');
  const less = sh.slice(2);
  const v = E.validate(inp, less).filter(i => i.level === 'bloccante');
  assert.ok(v.some(i => i.code === 'copertura-mancante'));
  assert.ok(v.every(E.isGap), 'solo lacune: ' + v.filter(i => !E.isGap(i)).map(i => i.code));
  const open = E.openSlots(inp, v);
  assert.ok(open.length >= 2); assert.ok(open.every(o => o.store_id && o.date && o.end > o.start));
  // Una persona in due posti insieme è un errore vero.
  const x = sh[0], twin = { ...x, id: 'twin', storeId: inp.stores.find(s => s.id !== x.storeId).id };
  const v2 = E.validate(inp, sh.concat([twin])).filter(i => i.level === 'bloccante');
  assert.ok(v2.some(i => i.code === 'sovrapposizione' && !E.isGap(i)));
  assert.ok(E.GAP_CODES.has('target-superato') && !E.GAP_CODES.has('limite') && !E.GAP_CODES.has('indisponibile'));
});

function sequence(c, weeks) {
  let w = WEEK; const out = []; c.plans = {};
  for (let k = 0; k < weeks; k++) {
    const inp = E.resolveInput(c, w), g = E.generate(inp);
    c.plans[w] = { status: 'bozza', version: 1, shifts: g.shifts, versions: [] };
    out.push({ w, inp, shifts: g.shifts, issues: E.validate(E.resolveInput(c, w), g.shifts) });
    w = E.addDays(w, 7);
  }
  return out;
}
const splitCount = seq => seq.reduce((n, x) => n + x.inp.employees.filter(e => { const l = x.shifts.filter(s => s.empId === e.id); return 7 - new Set(l.map(s => s.date)).size >= 2 && !E.restsUnited(x.inp, l); }).length, 0);

test('riposi uniti: opzione facoltativa del generatore, domenica e lunedì contano come di seguito', () => {
  const off = sequence(A(), 6), c = A(); c.settings.generatorUnitedRests = true;
  const on = sequence(c, 6);
  assert.equal(on[0].inp.rules.unitedRests, true); assert.equal(off[0].inp.rules.unitedRests, false);
  assert.equal(splitCount(on), 0, 'nessuno ha riposi separati');
  assert.ok(splitCount(off) > 0, 'senza l\'opzione capita');
  on.forEach(x => assert.ok(!x.issues.some(i => i.code === 'copertura-mancante'), 'coperture complete'));
  on.forEach(x => assert.ok(!x.issues.some(i => i.level === 'bloccante' && !/target/.test(i.code))));
  // deterministico: stesso piano a parità di dati
  const c2 = A(); c2.settings.generatorUnitedRests = true;
  assert.deepEqual(sequence(c2, 2).map(x => x.shifts.map(s => s.empId + s.date + s.templateId).sort()), on.slice(0, 2).map(x => x.shifts.map(s => s.empId + s.date + s.templateId).sort()));
  // sull'orario di prima c'era l'avviso, con l'opzione accesa e un piano manuale con riposi separati
  const probe = A(); probe.settings.generatorUnitedRests = true;
  const inp = E.resolveInput(probe, WEEK), d = inp.dates;
  const mk = (i, day) => ({ id: 'p' + i, empId: 'e-giu', storeId: 'st-cen', date: d[day], templateId: 'a-mat', start: m('09:00'), end: m('15:00'), kind: 'extra' });
  const v = E.validate(inp, [0, 2, 3, 4, 6].map((day, i) => mk(i, day))).filter(i => i.code === 'riposi-separati');
  assert.equal(v.length, 1); assert.equal(v[0].level, 'avviso'); assert.match(v[0].msg, /riposa 2 giorni ma non di seguito/);
  const v2 = E.validate(inp, [0, 1, 2, 3, 6].map((day, i) => mk(i, day))).filter(i => i.code === 'riposi-separati');
  assert.equal(v2.length, 0, 'venerdì e sabato di seguito');
  const plain = A(), inpOff = E.resolveInput(plain, WEEK);
  assert.equal(E.validate(inpOff, [0, 2, 3, 4, 6].map((day, i) => mk(i, day))).filter(i => i.code === 'riposi-separati').length, 0);
});

test('weekend a rotazione: i weekend lavorati si distribuiscono tra le persone da una settimana all\'altra', () => {
  const off = sequence(A(), 6), c = A(); c.settings.generatorWeekendRotation = true;
  const on = sequence(c, 6);
  const free = ['e-giu', 'e-mar', 'e-luc', 'e-pao', 'e-ele']; // le persone che possono lavorare sabato e domenica
  const days = seq => free.map(id => seq.reduce((n, x) => n + new Set(x.shifts.filter(s => s.empId === id && E.dow(s.date) >= 5).map(s => s.date)).size, 0));
  const spread = a => Math.max(...a) - Math.min(...a);
  assert.ok(spread(days(on)) < spread(days(off)), `con la rotazione la differenza scende: ${days(off)} → ${days(on)}`);
  on.forEach(x => assert.ok(!x.issues.some(i => i.code === 'copertura-mancante')));
  // lo storico delle settimane precedenti pesa: dopo due weekend pieni, il carico è maggiore
  const inp = E.resolveInput(c, E.addDays(WEEK, 14)), load = id => inp.employees.find(e => e.id === id).weekendLoad;
  assert.ok(Object.values(inp.employees).every(e => typeof e.weekendLoad === 'number'));
  assert.ok(load('e-ann') === 0, 'chi non lavora nel weekend ha carico zero');
});

test('target libero: qualsiasi numero di ore, default aziendale esplicito, nessun blocco per target fuori catalogo', () => {
  const c = A(), giu = c.employees.find(e => e.id === 'e-giu');
  giu.weeks[WEEK] = { target: 29 * 60 };                       // 29 ore: non è nel catalogo 24/30/36 e non è multiplo di 6
  let inp = E.resolveInput(c, WEEK), e = inp.employees.find(x => x.id === 'e-giu');
  assert.equal(e.target, 1740); assert.equal(e.targetSource, 'settimana');
  const g = E.generate(inp), v = E.validate(inp, g.shifts);
  assert.ok(!v.some(i => i.level === 'bloccante' && /^target/.test(i.code) && i.code !== 'target-superato'), 'nessun blocco sui target');
  assert.ok(v.some(i => i.code === 'target-non-componibile' && i.level === 'avviso'));
  assert.ok(!v.some(i => i.code === 'target-superato'), 'il generatore non supera mai il target');
  // default aziendale esplicito; senza, il primo suggerimento
  delete giu.weeks[WEEK]; giu.profile.defaultTarget = null;
  assert.equal(E.employeeTarget(c, giu, WEEK).value, c.settings.allowedTargets[0]);
  c.settings.defaultTarget = 1980;
  assert.deepEqual(E.employeeTarget(c, giu, WEEK), { value: 1980, source: 'azienda' });
  giu.profile.defaultTarget = 1500;
  assert.deepEqual(E.employeeTarget(c, giu, WEEK), { value: 1500, source: 'persona' });
});

test('eccezione della settimana unica: ore a piacere, turno di durata diverso facoltativo, revocabile', () => {
  const c = A(), w = WEEK, mar = () => E.resolveInput(c, w).employees.find(e => e.id === 'e-mar');
  assert.equal(mar().exception, null);
  // senza turno di durata diversa: 34 ore accettate
  c.authorizations.push({ id: 'x1', empId: 'e-mar', weekKey: w, status: 'approvata', exceptionType: 'eccezione', targetMinutes: 2040, templateIds: [], reason: 'sostituzione', by: 'Admin', at: '' });
  assert.equal(mar().target, 2040); assert.equal(mar().targetSource, 'eccezione'); assert.equal(mar().manualTemplateIds.size, 0);
  // con il turno parziale: le ore sono quelle dell'eccezione e il turno è solo manuale
  c.authorizations.push({ id: 'x2', empId: 'e-mar', weekKey: w, status: 'approvata', exceptionType: 'eccezione', targetMinutes: 2340, templateIds: ['a-par'], reason: 'inventario', by: 'Admin', at: '' });
  assert.equal(mar().target, 2340); assert.ok(mar().manualTemplateIds.has('a-par'));
  const inp = E.resolveInput(c, w), v = E.validate(inp, E.generate(inp).shifts);
  assert.ok(v.some(i => i.code === 'target-mancante' && /va aggiunto a mano/.test(i.msg)), 'il turno corto va messo a mano');
  assert.ok(v.some(i => i.code === 'eccezione' && /turno di durata diversa/.test(i.msg)));
  // revoca: tornano le ore abituali e il turno non è più utilizzabile; altre settimane mai toccate
  c.authorizations.forEach(a => { a.status = 'revocata'; });
  assert.equal(mar().exception, null); assert.equal(mar().target, E.employeeTarget(c, c.employees.find(e => e.id === 'e-mar'), w).value);
  assert.ok(!mar().allowedTemplateIds.has('a-par'));
  assert.equal(E.exceptionFor(c, 'e-mar', E.addDays(w, 7)), null);
});

test('assenze con intervallo di date: giorni non disponibili, ore adattate ai giorni possibili, mai nel generatore', () => {
  const c = A(), giu = c.employees.find(e => e.id === 'e-giu'), d = E.weekDates(WEEK);
  const get = () => E.resolveInput(c, WEEK).employees.find(e => e.id === 'e-giu');
  assert.equal(get().targetSource, 'persona'); assert.equal(get().target, 1800);
  giu.absences = [{ id: 'a1', from: d[0], to: d[2], kind: 'ferie', note: '' }];            // lun–mer
  assert.deepEqual(Object.keys(get().absent), d.slice(0, 3));
  assert.equal(get().target, 720, '3 giorni di ferie valgono 3 turni (18 ore, pagate): restano 12 ore da lavorare'); assert.equal(get().targetSource, 'ridotto per assenza');
  const inp = E.resolveInput(c, WEEK), g = E.generate(inp);
  assert.ok(!g.shifts.some(s => s.empId === 'e-giu' && d.slice(0, 3).includes(s.date)), 'nessun turno nei giorni di ferie');
  const v = E.validate(inp, g.shifts);
  assert.ok(v.some(i => i.code === 'assenza-ore' && /ridotte da 30 ore a 12 ore/.test(i.msg)));
  assert.ok(!v.some(i => i.ref.empId === 'e-giu' && i.level === 'bloccante' && /target/.test(i.code)), 'nessun problema sulle ore');
  // un turno messo a mano in ferie: errore con il motivo
  const mat = c.templates.find(t => t.start === m('09:00') && t.end === m('15:00'));
  const bad = E.validate(inp, [{ id: 'x', empId: 'e-giu', storeId: 'st-cen', date: d[1], templateId: mat.id, start: mat.start, end: mat.end, kind: 'extra' }]).find(i => i.code === 'assenza');
  assert.ok(bad && bad.level === 'bloccante' && /è assente \(ferie dal/.test(bad.msg));
  // ore scelte per la settimana, o eccezione: non si adattano
  giu.weeks[WEEK] = { target: 1800 }; assert.equal(get().target, 1800);
  delete giu.weeks[WEEK];
  c.authorizations.push({ id: 'ex', empId: 'e-giu', weekKey: WEEK, status: 'approvata', exceptionType: 'eccezione', targetMinutes: 1800, templateIds: [], reason: 'x', by: 'A', at: '' });
  assert.equal(get().target, 1800); c.authorizations.length = 0;
  // assente in un giorno di chiusura dei negozi: non vale ore pagate, le ore restano
  const sun = c.stores.every(s => !E.resolveOpening(c, s, d[6]).ranges.length);
  giu.absences = [{ id: 'a2', from: d[6], to: d[6], kind: 'permesso' }];
  if (sun) { assert.equal(get().target, 1800); assert.equal(get().targetSource, 'persona'); } else { assert.equal(get().target, 1440, 'un giorno di permesso vale un turno'); }
  // intervallo che esce dalla settimana
  giu.absences = [{ id: 'a3', from: E.addDays(d[0], -3), to: d[0], kind: 'malattia' }];
  assert.deepEqual(Object.keys(get().absent), [d[0]]);
  assert.equal(E.absenceOn(giu, d[0]).kind, 'malattia'); assert.equal(E.absenceOn(giu, d[1]), null);
  assert.equal(E.ABSENCE_KINDS.ferie[1], 'FERIE');
});

test('preferenze nella disponibilità: il generatore le tiene conto, i controlli avvisano, nessun divieto', () => {
  const sat = d => E.dow(d) === 5, countOn = (g, id) => g.shifts.filter(s => s.empId === id && sat(s.date)).length;
  const base = A(), inpB = E.resolveInput(base, WEEK), gB = E.generate(inpB);
  assert.equal(inpB.rules.prefs, false);
  const c = A(), giu = c.employees.find(e => e.id === 'e-giu');
  const before = countOn(gB, 'e-giu');
  giu.preferences = { 5: { M: 'no', P: 'no' } };           // sabato: meglio di no
  const inp = E.resolveInput(c, WEEK), g = E.generate(inp);
  assert.equal(inp.rules.prefs, true);
  assert.ok(countOn(g, 'e-giu') <= before, `con «meglio di no» Giulia non fa più sabati (${before} → ${countOn(g, 'e-giu')})`);
  const v = E.validate(inp, g.shifts);
  assert.ok(!v.some(i => i.level === 'bloccante' && i.code !== 'target-superato'), 'mai un blocco per una preferenza');
  // un turno messo a mano nel momento «meglio di no»: avviso, non errore
  const d = inp.dates[5], mat = c.templates.find(t => t.start === m('09:00') && t.end === m('15:00'));
  const manual = [{ id: 'm1', empId: 'e-giu', storeId: 'st-cen', date: d, templateId: mat.id, start: mat.start, end: mat.end, kind: 'extra' }];
  const w = E.validate(inp, manual).filter(i => i.code === 'preferenza');
  assert.equal(w.length, 1); assert.equal(w[0].level, 'avviso'); assert.match(w[0].msg, /1 turno in un momento che avrebbe preferito evitare \(sab mattina\)/);
  assert.equal(E.prefFor(inp, inp.employees.find(e => e.id === 'e-giu'), manual[0]), 'no');
  // «volentieri» sposta i turni verso chi li preferisce, a parità di copertura
  const c2 = A(); c2.employees.find(e => e.id === 'e-mar').preferences = { 5: { M: 'si', P: 'si' }, 6: { M: 'si', P: 'si' } };
  const g2 = E.generate(E.resolveInput(c2, WEEK)), wk = (gg, id) => gg.shifts.filter(s => s.empId === id && E.dow(s.date) >= 5).length;
  assert.ok(wk(g2, 'e-mar') >= wk(gB, 'e-mar'), 'chi preferisce il weekend ne fa almeno quanti prima');
  // senza preferenze il piano non cambia
  assert.deepEqual(E.generate(E.resolveInput(A(), WEEK)).shifts.map(s => s.empId + s.date + s.templateId).sort(), gB.shifts.map(s => s.empId + s.date + s.templateId).sort());
});

test('ore del mese: la proroga diventa il target delle settimane, le ferie contano come ore pagate, il foglio dice se il conto torna', () => {
  const c = A(), M = '2026-12';
  assert.deepEqual(E.weeksOfMonth(M), ['2026-11-30', '2026-12-07', '2026-12-14', '2026-12-21', '2026-12-28'], 'dicembre ha 5 settimane (conta il giovedì)');
  assert.deepEqual(E.weeksOfMonth('2027-02'), ['2027-02-01', '2027-02-08', '2027-02-15', '2027-02-22']);
  const giu = c.employees.find(e => e.id === 'e-giu');
  assert.equal(E.employeeTarget(c, giu, WEEK).source, 'persona');
  giu.monthHours = { [M]: 2160 };
  assert.deepEqual(E.employeeTarget(c, giu, WEEK), { value: 2160, source: 'proroga' }, 'la proroga del mese vale per ogni settimana');
  assert.equal(E.employeeTarget(c, giu, '2027-01-04').source, 'persona', 'un altro mese non cambia');
  giu.weeks[WEEK] = { target: 1440 };
  assert.equal(E.employeeTarget(c, giu, WEEK).source, 'settimana', 'la settimana singola vince sul mese');
  delete giu.weeks[WEEK];
  const sh = E.monthSheet(c, M), g = sh.people.find(p => p.id === 'e-giu');
  assert.equal(g.weekly, 2160); assert.equal(g.due, Math.floor(2160 * 31 / 7 / 60) * 60, 'ore a settimana × giorni del mese / 7, per difetto all\'ora (36 h × 31/7 = 159,4 → 159 h)'); assert.equal(g.sfalso, Math.round(2160 * 31 / 7) - g.due); assert.equal(g.prorogated, true);
  assert.equal(sh.days, 31); assert.deepEqual(sh.weekInfo.map(x => x.partial), [true, false, false, false, true], 'la prima e l\'ultima settimana sono a cavallo');
  assert.equal(g.cells.length, 5);
  assert.equal(g.total, g.cells.reduce((n, x) => n + x.planned + x.credit, 0));
  assert.equal(g.diff, g.total - g.due);
  // Ferie: una settimana intera di assenza vale le ore a settimana, non va oltre.
  giu.absences = [{ id: 'a', from: '2026-12-14', to: '2026-12-20', kind: 'ferie', note: '' }];
  const wk = E.monthSheet(c, M).people.find(p => p.id === 'e-giu').cells.find(x => x.w === '2026-12-14');
  assert.ok(wk.credit > 0 && wk.counted === wk.planned + wk.credit, 'le ferie contano come ore pagate');
  assert.ok(wk.credit <= 2160, 'ma al massimo le ore della settimana');
  // Controllo sul mese: le settimane sopra o sotto non sono un problema in sé.
  const inp = E.resolveInput(c, WEEK), v = E.validate(inp, []);
  assert.ok(!v.some(i => i.code === 'target-mancante' && i.level !== 'info'), 'sul mese le ore della settimana sono solo informazioni');
  c.settings.hoursCheck = 'settimana';
  assert.ok(E.validate(E.resolveInput(c, WEEK), []).some(i => i.code === 'target-mancante' && i.level !== 'info'), 'sulla settimana tornano un avviso o un errore');
});

test('proposta delle ore del mese: parte dal contratto base e aggiunge un turno a settimana a chi ha meno ore, fino al monte ore', () => {
  const c = A(), M = '2026-12', cen = c.stores.find(s => s.id === 'st-cen');
  const people = c.employees.filter(e => e.active !== false && e.baseStoreId === 'st-cen');
  const base = people.reduce((n, e) => n + E.baseHours(c, e), 0);
  assert.deepEqual(E.proposeMonthHours(c, M, 'st-cen'), { error: 'monte' }, 'senza monte ore non si propone nulla');
  const eq = 31 / 7;   // dicembre: 31 giorni = 4,43 settimane
  cen.monthBudgets = { [M]: Math.ceil((base + 2 * 360) * eq) };   // due turni a settimana in più rispetto ai contratti base
  const r = E.proposeMonthHours(c, M, 'st-cen');
  const n = people.length;   // ogni persona arrotonda per difetto all'ora: restano meno di n ore, lo sfalso
  assert.ok(cen.monthBudgets[M] - r.total >= 0 && cen.monthBudgets[M] - r.total < 60 * n && r.left >= 0 && r.left < 60 * n);
  const added = people.map(e => r.weekly[e.id] - E.baseHours(c, e));
  assert.equal(added.reduce((n, x) => n + x, 0), 720); assert.ok(added.every(x => x === 0 || x === 360), 'si aggiunge un turno intero a settimana');
  cen.monthBudgets = { [M]: Math.ceil((base + 2 * 360) * eq) + 600 };   // 10 ore del mese non distribuibili
  const l2 = E.proposeMonthHours(c, M, 'st-cen').left;
  assert.ok(l2 >= 600 && l2 < 600 + 60 * n, 'il resto non si inventa: diventa ore da recuperare');
  cen.monthBudgets = { [M]: Math.round((base - 360) * eq) };
  assert.ok(E.proposeMonthHours(c, M, 'st-cen').left < 0, 'se i contratti base superano il monte ore lo dice');
});

test('registro delle ore: extra, recuperi (REC), correzioni e saldo che si porta avanti', () => {
  const c = A(), M = '2026-12', giu = c.employees.find(e => e.id === 'e-giu');
  const pick = () => E.monthSheet(c, M, led).people.find(p => p.id === 'e-giu');
  let led = { entries: [], adjustments: [], closures: [] };
  const base = pick();
  assert.equal(base.opening, 0); assert.equal(base.rec, 0); assert.equal(base.adjust, 0);
  // saldo iniziale (manuale, dal mese) + un movimento automatico di un mese precedente + uno dello stesso mese che non conta all'apertura
  led.entries = [{ empId: 'e-giu', month: '2026-12', minutes: 360, source: 'manuale', kind: 'saldo-iniziale' }, { empId: 'e-giu', month: '2026-11', minutes: 120, source: 'chiusura', kind: 'extra' },
    { empId: 'e-giu', month: '2026-12', minutes: -999, source: 'chiusura', kind: 'recupero' }, { empId: 'e-giu', month: '2027-01', minutes: 60, source: 'manuale', kind: 'rettifica' }];
  assert.equal(pick().opening, 480, 'manuale del mese + automatico dei mesi prima; non quelli di dopo né la chiusura dello stesso mese');
  // correzione delle ore fatte
  led.adjustments = [{ empId: 'e-giu', month: M, minutes: 120 }, { empId: 'e-giu', month: '2026-11', minutes: 999 }];
  assert.equal(pick().adjust, 120); assert.equal(pick().total, base.total + 120);
  // un giorno intero di recupero: conta come ora pagata (credit) e come recupero (rec); un permesso a ore non blocca la disponibilità
  giu.absences = [{ id: 'r', from: '2026-12-15', to: '2026-12-15', kind: 'recupero', note: '' }];
  const withRec = pick(), wk = withRec.cells.find(x => x.w === '2026-12-14');
  assert.ok(withRec.rec > 0 && withRec.rec <= wk.credit && wk.rec === withRec.rec, 'il recupero scala dal saldo e conta come ore pagate');
  giu.absences = [{ id: 'p', from: '2026-12-17', to: '2026-12-17', kind: 'recupero', minutes: 120, note: '' }];
  assert.equal(pick().rec, 120); assert.equal(pick().credit, 120);
  assert.deepEqual(E.employeeAvailability(giu, '2026-12-14', '2026-12-17').ranges, [[0, 1440]], 'un permesso a ore non blocca la giornata');
  // extra e saldo a fine mese: le ore fatte oltre le dovute (senza i recuperi) diventano saldo; i recuperi lo consumano
  const p0 = pick();
  assert.equal(p0.balanceEnd, p0.opening + p0.extra - p0.rec);
  led.closures = [{ month: M }]; led.entries.push({ empId: 'e-giu', month: M, minutes: 300, source: 'chiusura', kind: 'extra' });
  assert.equal(pick().balanceEnd, 480 - 999 + 300 + 0, 'a mese chiuso si usano i movimenti registrati');
  assert.equal(E.monthSheet(c, M, led).closed.month, M);
});

test('ore fatte in un altro negozio: contano per la persona e per il negozio dove le fa, e il conto del negozio le tiene presenti', () => {
  const c = D.build().companies[0], [A, B] = c.stores, w = '2026-12-14', m = '2026-12';
  const emps = c.employees.filter(e => e.baseStoreId === A.id).slice(0, 1).concat(c.employees.filter(e => e.baseStoreId === B.id).slice(0, 1));
  assert.strictEqual(emps.length, 2, 'una persona per negozio nei dati di prova');
  const [ka, bo] = emps; c.plans = {};
  const tpl = c.templates.find(t => t.type === 'standard'), sh = (e, store, date) => ({ id: e.id + store.id + date, empId: e.id, storeId: store.id, date, templateId: tpl.id, start: tpl.start, end: tpl.end, kind: 'required' });
  // Ka (di A) fa 2 turni a A e 1 turno in copertura a B; Bo (di B) fa 2 turni a B
  c.plans[w] = { status: 'bozza', version: 1, versions: [], shifts: [sh(ka, A, '2026-12-14'), sh(ka, A, '2026-12-15'), sh(ka, B, '2026-12-16'), sh(bo, B, '2026-12-14'), sh(bo, B, '2026-12-15')] };
  const dur = tpl.end - tpl.start, sheet = E.monthSheet(c, m);
  const pk = sheet.people.find(p => p.id === ka.id), sa = sheet.stores.find(s => s.id === A.id), sb = sheet.stores.find(s => s.id === B.id);
  assert.strictEqual(pk.planned, 3 * dur, 'tutte le sue ore contano per lui');
  assert.strictEqual(pk.away, dur, 'una è fatta altrove');
  assert.strictEqual(pk.cells.find(x => x.w === w).away, dur);
  assert.strictEqual(sb.planned, 3 * dur, 'le ore in copertura contano per il negozio dove sono fatte');
  assert.strictEqual(sa.planned, 2 * dur);
  assert.deepStrictEqual([sb.incoming, sb.outgoing, sa.incoming, sa.outgoing], [dur, 0, 0, dur]);
  const dueA = sa.due, dueB = sb.due;
  assert.strictEqual(sa.expected, dueA + sa.sfalso - dur, 'il negozio A «perde» le ore dei titolari fatte altrove');
  assert.strictEqual(sb.expected, dueB + sb.sfalso + dur, 'il negozio B «riceve» le ore della copertura');
  // la proposta delle ore tiene conto della copertura: monte ore uguale, le ore dei titolari scendono/salgono
  A.monthBudgets = { [m]: 40 * 3600 }; B.monthBudgets = { [m]: 40 * 3600 };
  const pa = E.proposeMonthHours(c, m, A.id), pb = E.proposeMonthHours(c, m, B.id);
  assert.deepStrictEqual([pa.incoming, pa.outgoing, pb.incoming, pb.outgoing], [0, dur, dur, 0]);
  assert.strictEqual(pa.target, 40 * 3600 + dur); assert.strictEqual(pb.target, 40 * 3600 - dur);
});

test('monte ore mensile: contano solo i giorni del mese, anche per le settimane a cavallo', () => {
  const c = A(), w = '2026-11-30', M = '2026-12', N = '2026-11';
  const cen = c.stores.find(s => s.id === 'st-cen'), e = c.employees.find(x => x.baseStoreId === 'st-cen' && x.active !== false);
  const tpl = c.templates.find(t => t.type === 'standard'), dur = tpl.end - tpl.start;
  const sh = (date, i) => ({ id: 'q' + i, empId: e.id, storeId: cen.id, date, templateId: tpl.id, start: tpl.start, end: tpl.end, kind: 'required' });
  // settimana 30/11–6/12: il 30/11 è di novembre, 1–3/12 sono di dicembre
  c.plans = { [w]: { status: 'bozza', version: 1, versions: [], shifts: [sh('2026-11-30', 1), sh('2026-12-01', 2), sh('2026-12-03', 3)] },
    '2026-12-28': { status: 'bozza', version: 1, versions: [], shifts: [sh('2026-12-31', 4), sh('2027-01-01', 5), sh('2027-01-02', 6)] } };
  const dic = E.monthSheet(c, M), p = dic.people.find(x => x.id === e.id);
  assert.equal(dic.stores.find(s => s.id === cen.id).planned, 3 * dur, 'il negozio: solo i giorni di dicembre');
  assert.equal(p.planned, 3 * dur, 'solo 1/12, 3/12 e 31/12');
  assert.deepEqual(p.cells.map(x => x.planned / dur), [2, 0, 0, 0, 1], 'per settimana, solo i giorni di dicembre');
  const gen = E.monthSheet(c, '2027-01'), pj = gen.people.find(x => x.id === e.id);
  assert.equal(pj.planned, 2 * dur, 'gennaio: 1/1 e 2/1, anche se stanno nella settimana del 28/12');
  assert.deepEqual(gen.weekInfo.map(x => x.partial), [true, false, false, false, false], 'gennaio 2027 finisce di domenica: solo la prima settimana è a cavallo');
  const nov = E.monthSheet(c, N);
  assert.equal(nov.people.find(x => x.id === e.id).planned, 1 * dur, 'novembre: il 30/11, anche se la sua settimana è di dicembre');
  // nessun giorno si perde e nessuno si conta due volte
  assert.equal(nov.people.find(x => x.id === e.id).planned + p.planned + pj.planned, 6 * dur);
  // le ore dovute si riducono ai giorni del mese
  const fl = (w, d) => Math.floor(w * d / 7 / 60 + 1e-9) * 60;
  assert.equal(p.due, fl(p.weekly, 31)); assert.equal(pj.due, fl(pj.weekly, 31)); assert.equal(nov.people[0].due, fl(nov.people[0].weekly, 30));
  assert.ok(p.sfalso >= 0 && p.sfalso < 60, 'lo sfalso è meno di un\'ora');
});

test('sfalso: le ore dovute si arrotondano per difetto all\'ora e la parte che avanza, se lavorata, va nel saldo da recuperare', () => {
  const c = A(), M = '2026-12', e = c.employees.find(x => x.active !== false);
  e.monthHours = { [M]: 1800 };   // 30 h a settimana: 30 × 31/7 = 132,86 h
  const at = min => E.monthSheet(c, M, { adjustments: [{ empId: e.id, month: M, minutes: min, note: 'prova' }] }).people.find(p => p.id === e.id);
  const sh = at(0);
  assert.equal(sh.due, 132 * 60, 'dovute: 132 h');
  assert.equal(sh.sfalso, 51, 'lo sfalso: 51 minuti (132,86 − 132)');
  assert.equal(sh.extra, 0, 'senza lavorare di più non c\'è nessun extra');
  assert.equal(at(132 * 60).extra, 0, 'fatte 132 h: nessun extra');
  assert.equal(at(133 * 60).extra, 60, 'fatte 133 h: 1 h di extra, che comprende i 51 minuti di sfalso');
});

test('festività italiane: Pasqua e Pasquetta calcolate, date fisse, giorni particolari a parte', () => {
  assert.equal(E.easter(2026), '2026-04-05'); assert.equal(E.easter(2027), '2027-03-28'); assert.equal(E.easter(2025), '2025-04-20'); assert.equal(E.easter(2038), '2038-04-25');
  const h = E.holidays(2027), by = n => h.find(x => x.name.startsWith(n));
  assert.equal(by('Pasqua').date, '2027-03-28'); assert.equal(by('Lunedì dell').date, '2027-03-29');
  assert.deepEqual(h.filter(x => x.kind === 'festivo').map(x => x.date.slice(5)).filter(d => !['03-28', '03-29'].includes(d)), ['01-01', '01-06', '04-25', '05-01', '06-02', '08-15', '11-01', '12-08', '12-25', '12-26']);
  assert.deepEqual(h.filter(x => x.kind === 'particolare').map(x => x.date), ['2027-12-24', '2027-12-31']);
  assert.ok(h.every((x, i) => i === 0 || h[i - 1].date <= x.date), 'in ordine di data');
});
