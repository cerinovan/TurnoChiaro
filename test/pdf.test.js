const test = require('node:test');
const assert = require('node:assert/strict');
const P = require('../app/pdf.js');

const mk = (text, pc, pd, extra) => Object.assign({ text, pc, pd }, extra);
function model(weeks, heavy) {
  const names = [['KATIA', '#ffe8d1', '#d35f00'], ['ANNA', '#d4f5ee', '#0f7a66'], ['VITTORIA', '#e0f5d4', '#2a7d1f']];
  return {
    title: 'Dicembre 2026', sub: 'Capello Point Verona · tutti i negozi', head: ['Lunedì', 'Martedì', 'Mercoledì', 'Giovedì', 'Venerdì', 'Sabato', 'Domenica'], wnHead: 'Sett.',
    legend: names.map(([n, pc, pd], i) => ({ name: n, hours: [149, 120, 144][i] + 'h', pc, pd })),
    rows: Array.from({ length: weeks }, (_, r) => ({ wn: 49 + r, wnNote: r === 0 ? 'bozza' : '',
      cells: Array.from({ length: 7 }, (_, c) => ({ day: r * 7 + c + 1, out: r === 0 && c < 2, shut: r === 2 && c === 6, closed: r === 2 && c === 6 ? 'Natale' : '',
        why: r === 1 && c === 3 ? ['Orario ridotto'] : [],
        marks: (r === 2 && c === 6) ? [] : [mk('CEN 9-15 ' + names[(r + c) % 3][0], names[(r + c) % 3][1], names[(r + c) % 3][2]),
          mk('CEN 15-21 ' + names[(r + c + 1) % 3][0], names[(r + c + 1) % 3][1], names[(r + c + 1) % 3][2], { ex: c === 3 })].concat(heavy ? [mk('STA 13-19 ' + names[0][0], names[0][1], names[0][2]), mk('STA 9-15 ' + names[1][0], names[1][1], names[1][2])] : []),
        rests: (r === 2 && c === 6) ? [] : names.map(([n, , pd]) => ({ text: 'R ' + n, pd })) })) })),
    notes: ['R = riposo (nessun turno quel giorno). Le settimane «bozza» non sono ancora pubblicate. Ore del mese accanto ai nomi.']
  };
}

test('tabelle delle larghezze complete e testo in WinAnsi', () => {
  assert.equal(P.REG.length, 95); assert.equal(P.BOLD.length, 95);
  assert.equal(P.enc('Lunedì «ok» – è'), 'Lunedì «ok» \x96 è');
  assert.ok(P.tw('Mercoledì', 8, true) > P.tw('Lunedì', 8, true));
  assert.equal(Math.round(P.tw('AAAA', 10, false)), Math.round(4 * 6.67));
});

test('PDF valido: intestazione, una sola pagina, xref coerente', () => {
  const bytes = P.monthPdf(model(6, true));
  const s = Buffer.from(bytes).toString('latin1');
  assert.ok(s.startsWith('%PDF-1.4'));
  assert.ok(s.trimEnd().endsWith('%%EOF'));
  assert.equal((s.match(/\/Type \/Page\b/g) || []).length, 1);
  const start = Number(/startxref\n(\d+)/.exec(s)[1]);
  assert.ok(s.slice(start).startsWith('xref'));
  const offs = [...s.slice(start).matchAll(/(\d{10}) 00000 n/g)].map(x => Number(x[1]));
  offs.forEach((o, i) => assert.ok(s.slice(o).startsWith(`${i + 1} 0 obj`), 'offset oggetto ' + (i + 1)));
  const len = Number(/\/Length (\d+)/.exec(s)[1]);
  const body = s.slice(s.indexOf('stream\n') + 7, s.indexOf('\nendstream'));
  assert.equal(body.length, len);
});

test('si genera anche con calendari vuoti e testo con parentesi', () => {
  const m = model(5, false); m.title = 'Mese (prova) \\ test'; m.rows[0].cells[2].marks[0].text = 'CEN (9-15) X';
  assert.ok(P.monthPdf(m).length > 500);
  assert.ok(P.monthPdf({ title: 'Vuoto', rows: [], head: [], legend: [] }).length > 200);
});
