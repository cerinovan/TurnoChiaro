const test = require('node:test');
const assert = require('node:assert/strict');
const E = require('../app/engine.js');
const D = require('../app/demo.js');
const A = require('../app/adapter.js');

// Riproduce le righe che il database restituirebbe per un'azienda demo, le riconverte e verifica che il motore
// dia lo stesso risultato: è il percorso usato dal servizio di pubblicazione.
test('righe del database ↔ forma del motore: stessa validazione', () => {
  const c = D.build().companies[0];
  const week = '2026-12-14';
  const shifts = E.generate(E.resolveInput(c, week)).shifts.map((s, i) => ({ ...s, id: 'sh' + i }));
  c.authorizations = [{ id: 'au1', empId: 'e-mar', weekKey: week, targetMinutes: 2340, templateIds: ['a-par'], reason: 'Inventario', by: 'Sara', status: 'approvata' }];
  const rows = {
    company: { ...A.companyRow(c), status: 'attiva' },
    stores: c.stores.map(s => A.storeRow(c.id, s)),
    employees: c.employees.map(e => A.employeeRow(c.id, e)),
    shift_templates: c.templates.map(t => A.templateRow(c.id, t)),
    authorizations: c.authorizations.map(a => ({ ...A.authorizationRow(c.id, a), approved_at: '2026-12-10T10:00:00Z' })),
    schedules: [{ id: 'sc1', week_start: week, version: 1, status: 'bozza', algorithm: 'x' }],
    shifts: shifts.map(s => ({ id: s.id, schedule_id: 'sc1', employee_id: s.empId, store_id: s.storeId, date: s.date, template_id: s.templateId,
      start_min: s.start, end_min: s.end, kind: s.kind, locked: false })),
    audit: []
  };
  const back = A.toCompany(rows);
  assert.equal(back.plans[week].shifts.length, shifts.length);
  assert.equal(back.plans[week].status, 'bozza');
  const before = E.validate(E.resolveInput(c, week), shifts).map(i => i.code).sort();
  const after = E.validate(E.resolveInput(back, week), back.plans[week].shifts).map(i => i.code).sort();
  assert.deepEqual(after, before);
  assert.equal(back.authorizations[0].empName, 'Marco Verdi');
  assert.deepEqual(A.storeRow(c.id, back.stores[0]), rows.stores[0]);
  assert.deepEqual(A.employeeRow(c.id, back.employees[1]), rows.employees[1]);
});

test('bozza e versioni pubblicate: la bozza è il piano corrente, le pubblicate vanno nello storico', () => {
  const rows = {
    company: { id: 'c', name: 'X', settings: { opening: {}, allowedTargets: [1440], staffPerSlot: 1 } }, stores: [], employees: [], shift_templates: [], authorizations: [], audit: [],
    schedules: [
      { id: 'a', week_start: '2026-12-14', version: 1, status: 'sostituito', published_at: '2026-12-01T10:00:00Z', published_by_name: 'a@b.it' },
      { id: 'b', week_start: '2026-12-14', version: 2, status: 'pubblicato', published_at: '2026-12-02T10:00:00Z', published_by_name: 'a@b.it' },
      { id: 'c', week_start: '2026-12-14', version: 3, status: 'bozza' }],
    shifts: []
  };
  const p = A.toCompany(rows).plans['2026-12-14'];
  assert.equal(p.scheduleId, 'c');
  assert.equal(p.version, 3);
  assert.deepEqual(p.versions.map(v => v.n + v.state), ['2pubblicato', '1sostituito']);
});

test('vista dei dipendenti: published_roster → solo turni pubblicati, nessun dato personale degli altri', () => {
  const c = D.build().companies[0];
  const week = '2026-12-14';
  const shifts = E.generate(E.resolveInput(c, week)).shifts;
  const r = A.toRoster({
    company: { id: c.id, name: c.name, status: 'attiva', settings: c.settings },
    me: 'e-ann',
    stores: c.stores.map(s => { const x = A.storeRow(c.id, s); return { ...x }; }),
    employees: c.employees.map(e => ({ id: e.id, first_name: e.firstName, last_name: e.lastName, active: true })),
    templates: c.templates.map(t => A.templateRow(c.id, t)),
    schedules: [{ week_start: week, version: 2, published_at: '2026-12-10T10:00:00Z', shifts: shifts.map(s => ({ employee_id: s.empId, store_id: s.storeId,
      date: s.date, template_id: s.templateId, start_min: s.start, end_min: s.end, kind: s.kind })) }]
  });
  assert.equal(r.readOnly, true);
  assert.equal(r.me, 'e-ann');
  assert.equal(r.plans[week].status, 'pubblicato');
  assert.equal(r.plans[week].shifts.length, shifts.length);
  assert.ok(r.employees.every(e => !Object.keys(e.weeks).length && !Object.keys(e.limits).length));
  assert.ok(r.employees.every(e => !e.absences), 'i dipendenti non ricevono le assenze degli altri');
  // il motore legge orari e chiusure anche dalla vista ridotta
  const inp = E.resolveInput(r, week);
  assert.equal(inp.stores.length, c.stores.length);
});

test('assenze: scritte e riletta dal database, sempre come elenco', () => {
  const e = { id: 'e1', code: 'P1', firstName: 'A', lastName: 'B', absences: [{ id: 'x', from: '2026-12-20', to: '2026-12-24', kind: 'ferie', note: '' }] };
  const row = A.employeeRow('c', e);
  assert.deepEqual(row.absences, e.absences);
  assert.deepEqual(A.employeeRow('c', { ...e, absences: undefined }).absences, []);
  assert.deepEqual(A.employeeRow('c', { ...e, absences: 'boh' }).absences, []);
});

test('preferenze: sempre un oggetto', () => {
  const e = { id: 'e1', code: 'P1', firstName: 'A', lastName: 'B', preferences: { 5: { M: 'no' } } };
  assert.deepEqual(A.employeeRow('c', e).preferences, { 5: { M: 'no' } });
  assert.deepEqual(A.employeeRow('c', { ...e, preferences: undefined }).preferences, {});
  assert.deepEqual(A.employeeRow('c', { ...e, preferences: [1] }).preferences, {});
});
