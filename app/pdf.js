/* Calendario del mese in PDF (A4 orizzontale, un solo foglio), generato nel browser senza librerie.
 * Serve soprattutto da telefono, dove window.print() non è affidabile (iPhone, app installata sulla schermata Home):
 * il PDF si condivide, si stampa o si salva. Testo vettoriale in Helvetica, quindi nitido e leggero. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.TurnoPdf = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const PW = 841.89, PH = 595.28, M = 22;

  // Larghezze dei caratteri 32..126 di Helvetica e Helvetica-Bold (millesimi di corpo).
  const REG = [278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556, 1015,
    667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556, 333,
    556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584];
  const BOLD = [278, 333, 474, 556, 556, 889, 722, 238, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 333, 333, 584, 584, 584, 611, 975,
    722, 722, 722, 722, 667, 611, 778, 722, 278, 556, 722, 611, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 333, 278, 333, 584, 556, 333,
    556, 611, 556, 611, 556, 333, 611, 611, 278, 278, 556, 278, 889, 611, 611, 611, 611, 389, 556, 333, 611, 556, 778, 556, 556, 500, 389, 280, 389, 584];
  const WIN = { '€': 128, '‚': 130, 'ƒ': 131, '„': 132, '…': 133, '†': 134, '‡': 135, 'ˆ': 136, '‰': 137, 'Š': 138, '‹': 139, 'Œ': 140, 'Ž': 142, '‘': 145, '’': 146,
    '“': 147, '”': 148, '•': 149, '–': 150, '—': 151, '˜': 152, '™': 153, 'š': 154, '›': 155, 'œ': 156, 'ž': 158, 'Ÿ': 159 };

  /** Testo nella codifica WinAnsi del PDF (un carattere = un byte). */
  function enc(s) {
    let o = '';
    for (const ch of String(s)) {
      const c = ch.codePointAt(0);
      if (c < 32) o += ' ';
      else if (c <= 126 || (c >= 160 && c <= 255)) o += ch;
      else if (WIN[ch]) o += String.fromCharCode(WIN[ch]);
      else o += '?';
    }
    return o;
  }
  function cw(code, bold) {
    const t = bold ? BOLD : REG;
    if (code >= 32 && code <= 126) return t[code - 32];
    if (code === 150) return 556; if (code === 151) return 1000; if (code === 133) return 1000;
    if (code === 145 || code === 146) return bold ? 278 : 222; if (code === 147 || code === 148) return bold ? 500 : 333; if (code === 149) return 350;
    if (code === 183) return 278; if (code === 171 || code === 187) return 556;
    if (code >= 192 && code <= 255) { const b = String.fromCharCode(code).normalize('NFD').charCodeAt(0); if (b >= 32 && b <= 126) return t[b - 32]; }
    return 556;
  }
  /** Larghezza in punti di un testo con il corpo dato. */
  function tw(s, size, bold) { let w = 0; for (const ch of enc(s)) w += cw(ch.charCodeAt(0), bold); return w * size / 1000; }
  /** Accorcia con «…» finché sta nella larghezza data. */
  function fit(s, size, bold, maxW) {
    s = String(s); if (tw(s, size, bold) <= maxW) return s;
    while (s.length > 1 && tw(s + '…', size, bold) > maxW) s = s.slice(0, -1);
    return s + '…';
  }

  function rgb(c, fallback) {
    c = String(c || '').trim();
    let m = /^#([0-9a-f]{3})$/i.exec(c); if (m) return m[1].split('').map(x => parseInt(x + x, 16));
    m = /^#([0-9a-f]{6})$/i.exec(c); if (m) return [0, 2, 4].map(i => parseInt(m[1].slice(i, i + 2), 16));
    m = /^rgba?\(\s*(\d+)[ ,]+(\d+)[ ,]+(\d+)/i.exec(c); if (m) return [+m[1], +m[2], +m[3]];
    return fallback || [0, 0, 0];
  }
  const mix = (c, t) => c.map(v => Math.round(v + (255 - v) * t));
  const num = n => (Math.round(n * 100) / 100).toString();
  const col = c => c.map(v => num(v / 255)).join(' ');

  class Page {
    constructor() { this.ops = []; }
    fill(c) { this.ops.push(col(c) + ' rg'); }
    stroke(c, w) { this.ops.push(col(c) + ' RG ' + num(w) + ' w'); }
    rect(x, y, w, h, mode) { this.ops.push(`${num(x)} ${num(PH - y - h)} ${num(w)} ${num(h)} re ${mode || 'f'}`); }
    line(x1, y1, x2, y2) { this.ops.push(`${num(x1)} ${num(PH - y1)} m ${num(x2)} ${num(PH - y2)} l S`); }
    /** Testo con la linea di base a y (dall'alto). */
    text(s, x, y, size, bold, c) {
      this.fill(c || [30, 30, 46]);
      this.ops.push(`BT /${bold ? 'F2' : 'F1'} ${num(size)} Tf ${num(x)} ${num(PH - y)} Td (${enc(s).replace(/[\\()]/g, '\\$&')}) Tj ET`);
    }
  }

  function build(page) {
    const content = page.ops.join('\n');
    const objs = [
      '<< /Type /Catalog /Pages 2 0 R >>',
      '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PW} ${PH}] /Resources << /Font << /F1 5 0 R /F2 6 0 R >> >> /Contents 4 0 R >>`,
      `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
      '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
      '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>'
    ];
    let out = '%PDF-1.4\n%\xE2\xE3\xCF\xD3\n'; const offs = [];
    objs.forEach((o, i) => { offs.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
    const xref = out.length;
    out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n` + offs.map(o => String(o).padStart(10, '0') + ' 00000 n \n').join('');
    out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
    const bytes = new Uint8Array(out.length);
    for (let i = 0; i < out.length; i++) bytes[i] = out.charCodeAt(i) & 255;
    return bytes;
  }

  const INK = [30, 30, 46], GRAY = [90, 90, 110], LINE = [201, 201, 214], DARK = [47, 47, 61];

  /**
   * m = { title, sub, legend: [{ name, hours, pc, pd, dim }], head: [7 nomi], wnHead,
   *       rows: [{ wn, wnNote, cells: [{ day, out, shut, closed, why: [], marks: [{ text, pc, pd, ex, dim, me }], rests: [{ text, pd, dim }] }] }],
   *       notes: [testo] }
   */
  function monthPdf(m) {
    const p = new Page(), W = PW - 2 * M;
    m = Object.assign({}, m, { title: String(m.title || '').replace(/^./, c => c.toUpperCase()) });
    // titolo e legenda
    p.text(m.title || '', M, M + 17, 20, true, INK);
    p.text(m.sub || '', M + tw(m.title || '', 20, true) + 10, M + 17, 8.5, false, GRAY);
    let y = M + 28, x = M;
    (m.legend || []).forEach(l => {
      const t1 = l.name, t2 = l.hours, w = 14 + tw(t1, 8, true) + 4 + tw(t2, 8, true) + 6;
      if (x + w > M + W) { x = M; y += 15; }
      const pc = rgb(l.pc, [235, 235, 245]), pd = rgb(l.pd, [60, 60, 80]), k = l.dim ? 0.68 : 0;
      p.fill(mix(pc, k)); p.rect(x, y, w, 13); p.fill(mix(pd, k)); p.rect(x + 3.5, y + 3.5, 6, 6);
      p.text(t1, x + 13, y + 9.4, 8, true, mix(INK, k)); p.text(t2, x + 13 + tw(t1, 8, true) + 4, y + 9.4, 8, true, mix(GRAY, k));
      x += w + 5;
    });
    y += 19;
    // piè di pagina
    const noteSize = 6.5, notes = (m.notes || []).filter(Boolean);
    const wrap = (s, size, bold, maxW) => { const out = []; let line = ''; String(s).split(/\s+/).forEach(wd => { const t = line ? line + ' ' + wd : wd; if (tw(t, size, bold) > maxW && line) { out.push(line); line = wd; } else line = t; }); if (line) out.push(line); return out; };
    const noteLines = notes.flatMap(n => wrap(n, noteSize, false, W));
    const footH = noteLines.length ? noteLines.length * 8 + 4 : 0;
    // griglia
    const wnW = 26, colW = (W - wnW) / 7, headH = 15, rows = m.rows || [];
    const gridTop = y, gridBottom = PH - M - footH, rowH = Math.min(120, (gridBottom - gridTop - headH) / Math.max(1, rows.length));
    p.fill(DARK); p.rect(M, gridTop, W, headH);
    (m.head || []).forEach((d, i) => { const x0 = M + i * colW; p.text(d, x0 + (colW - tw(d, 8, true)) / 2, gridTop + 10.5, 8, true, [255, 255, 255]); });
    p.text(m.wnHead || 'Sett.', M + 7 * colW + (wnW - tw(m.wnHead || 'Sett.', 6.5, true)) / 2, gridTop + 10.2, 6.5, true, [255, 255, 255]);

    // Corpo dei testi: il più grande che fa stare ogni casella (larghezza e altezza).
    const pad = 3;
    const layout = (cell, f) => {
      const inner = colW - 2 * pad, items = []; let h = 0, ok = true;
      const dnS = Math.min(10, f + 2.5); h += dnS + 2;
      if (cell.closed) h += f + 6;
      (cell.why || []).forEach(() => { h += f + 1; });
      (cell.marks || []).forEach(k => { const w = tw(k.text, f, true) + 7; if (w > inner) ok = false; h += f + 3.2; });
      // inline dei riposi
      let lines = 0, cur = 0;
      (cell.rests || []).forEach(r => { const w = tw(r.text, f - 0.5, true) + 4; if (w > inner) ok = false; if (cur + w > inner && cur > 0) { lines++; cur = 0; } cur += w; });
      if (cur > 0) lines++;
      if (lines) h += 3 + lines * (f + 1.2);
      return { h, ok };
    };
    let f = 8.5;
    for (; f > 3.6; f -= 0.25) { if (rows.every(r => r.cells.every(c => { const l = layout(c, f); return l.ok && l.h <= rowH - 2; }))) break; }
    f = Math.max(f, 3.6);

    rows.forEach((r, ri) => {
      const top = gridTop + headH + ri * rowH;
      r.cells.forEach((c, ci) => {
        const x0 = M + ci * colW, inner = colW - 2 * pad;
        p.fill(c.shut ? [246, 246, 249] : c.out ? [241, 241, 245] : [255, 255, 255]); p.rect(x0, top, colW, rowH);
        let cy = top + 1.5;
        const dnS = Math.min(10, f + 2.5);
        p.text(String(c.day), x0 + pad, cy + dnS, dnS, true, c.out ? [163, 163, 180] : GRAY); cy += dnS + 2;
        if (c.closed) { const t = fit(String(c.closed).toUpperCase(), f, true, inner); p.text(t, x0 + (colW - tw(t, f, true)) / 2, cy + f + 3, f, true, GRAY); cy += f + 6; }
        (c.why || []).forEach(wh => { p.text(fit(String(wh).toUpperCase(), f - 0.5, true, inner), x0 + pad, cy + f - 0.5, f - 0.5, true, [217, 45, 58]); cy += f + 1; });
        (c.marks || []).forEach(k => {
          const pc = rgb(k.pc, [235, 235, 245]), pd = rgb(k.pd, [60, 60, 80]), s = k.dim ? 0.68 : 0, h = f + 2.6;
          p.fill(mix(pc, s)); p.rect(x0 + pad, cy, inner, h);
          p.fill(mix(pd, s)); p.rect(x0 + pad, cy, 1.6, h);
          if (k.ex) { p.stroke([240, 196, 58], 0.7); p.rect(x0 + pad, cy, inner, h, 'S'); }
          if (k.me) { p.stroke(pd, 1); p.rect(x0 + pad, cy, inner, h, 'S'); }
          p.text(fit(k.text, f, true, inner - 5), x0 + pad + 3.4, cy + f + 0.5, f, true, mix(INK, s));
          cy += f + 3.2;
        });
        if ((c.rests || []).length) {
          cy += 3; let cx = 0;
          c.rests.forEach(rr => {
            const w = tw(rr.text, f - 0.5, true) + 4;
            if (cx + w > inner && cx > 0) { cx = 0; cy += f + 1.2; }
            if (cy + f > top + rowH) return;
            p.text(rr.text, x0 + pad + cx, cy + f - 0.5, f - 0.5, true, mix(rgb(rr.pd, GRAY), rr.dim ? 0.68 : 0));
            cx += w;
          });
        }
      });
      // numero di settimana
      const wx = M + 7 * colW, n = String(r.wn || '');
      p.text(n, wx + (wnW - tw(n, 9, true)) / 2, top + rowH / 2 + 3, 9, true, GRAY);
      if (r.wnNote) p.text(r.wnNote, wx + (wnW - tw(r.wnNote, 5.5, true)) / 2, top + rowH / 2 + 10, 5.5, true, [154, 103, 0]);
    });
    // bordi
    p.stroke(LINE, 0.4);
    for (let ri = 0; ri <= rows.length; ri++) p.line(M, gridTop + headH + ri * rowH, M + 7 * colW, gridTop + headH + ri * rowH);
    for (let ci = 0; ci <= 7; ci++) p.line(M + ci * colW, gridTop + headH, M + ci * colW, gridTop + headH + rows.length * rowH);
    // note
    noteLines.forEach((l, i) => p.text(l, M, PH - M - footH + 8 + i * 8, noteSize, false, GRAY));
    return build(p);
  }

  return { monthPdf, tw, enc, REG, BOLD, PW, PH };
});
