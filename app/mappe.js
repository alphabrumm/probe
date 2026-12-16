/* pathfinder · Mappe zur Lerneinheit als ein PDF – entsteht nur auf dem iPad (nichts geht an den Server):
   1. Fahrplan der Stunde (A4), 2. Notizen (je Seite ein Bild), 3. Rechenwege (pathfinder), 4. Nachweis/Zertifikat von Lernpfad und Challenge.
   Fahrplan und Notizen schreibt diese Datei selbst; Rechenwege und Nachweise kommen als fertige PDFs von pathfinder und werden angehängt
   (beide Schreiber erzeugen einfache, unkomprimierte PDFs mit /Length an jedem Datenstrom – nur solche fügt mergePdfs zusammen). */
import { pageJpeg, hasNotes } from './pnotiz.js';
import { mathText } from '../vendor/pathfinder/core/pfmath.js';

const A4W = 595.28, A4H = 841.89;
const latin = u8 => { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return s; };
const bytes = s => { const u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i) & 255; return u; };
const rgb = hex => { const n = parseInt(String(hex).replace('#', ''), 16); return [(n >> 16) / 255, (n >> 8 & 255) / 255, (n & 255) / 255].map(v => v.toFixed(3)).join(' '); };

/* ---------- Text: WinAnsi (Helvetica) und griechische Buchstaben/Zeichen über die Symbol-Schrift ---------- */
const WIN = { '€': 128, '‚': 130, '„': 132, '…': 133, '‘': 145, '’': 146, '“': 147, '”': 148, '•': 149, '–': 150, '—': 151, '™': 153, '⋅': 183 };
const SYM = { 'Δ': 'D', 'Ω': 'W', 'Φ': 'F', 'Σ': 'S', 'Π': 'P', 'α': 'a', 'β': 'b', 'γ': 'g', 'δ': 'd', 'ε': 'e', 'η': 'h', 'θ': 'q', 'λ': 'l', 'μ': 'm', 'π': 'p', 'ρ': 'r', 'σ': 's', 'τ': 't', 'φ': 'f', 'ω': 'w', '→': '\xae', '←': '\xac', '≈': '\xbb', '≤': '\xa3', '≥': '\xb3', '≠': '\xb9', '∞': '\xa5', '√': '\xd6', '⇒': '\xde', '∆': 'D' };
const pstr = t => '(' + t.replace(/[\\()]/g, m => '\\' + m) + ')';
let MC = null; const mctx = () => MC || (MC = document.createElement('canvas').getContext('2d'));
const tw = (t, size, bold) => { const c = mctx(); c.font = `${bold ? 'bold ' : ''}${size}px Helvetica, Arial, sans-serif`; return c.measureText(t).width; };
/** Formatierung der Tafel (**fett**, $Formel$, x_2, x^2) entfernen bzw. als Tief-/Hochstellung markieren: [{ t, k: ''|'sub'|'sup' }] */
function runs(src) {
  let s = String(src || '').replace(/\*\*|__/g, '').replace(/\$/g, '').replace(/\\cdot/g, '·').replace(/\\Delta/g, 'Δ').replace(/\\(?:text|mathrm)\{([^}]*)\}/g, '$1').replace(/\\,/g, ' ');
  const out = []; let i = 0, buf = '';
  while (i < s.length) {
    const ch = s[i];
    if ((ch === '_' || ch === '^') && i + 1 < s.length) { if (buf) { out.push({ t: buf, k: '' }); buf = ''; }
      let j = i + 1, t; if (s[j] === '{') { const e = s.indexOf('}', j); t = s.slice(j + 1, e < 0 ? s.length : e); j = e < 0 ? s.length : e + 1; } else { t = s[j]; j++; }
      out.push({ t, k: ch === '_' ? 'sub' : 'sup' }); i = j; continue; }
    buf += ch; i++;
  }
  if (buf) out.push({ t: buf, k: '' }); return out;
}
const plainOf = src => runs(src).map(r => r.t).join('');

class Doc {
  constructor() { this.pages = []; this.imgs = []; }
  page() { this.cur = { ops: [], im: [] }; this.pages.push(this.cur); return this; }
  color(hex, stroke) { this.cur.ops.push(`${rgb(hex)} ${stroke ? 'RG' : 'rg'}`); }
  rect(x, y, w, h, fill, stroke, lw = 1, r = 0) {
    if (fill) this.color(fill); if (stroke) { this.color(stroke, true); this.cur.ops.push(`${lw} w`); }
    const Y = A4H - y - h, op = fill && stroke ? 'B' : fill ? 'f' : 'S';
    if (!r) { this.cur.ops.push(`${x.toFixed(2)} ${Y.toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)} re ${op}`); return; }
    const k = r * 0.5523, X2 = x + w, Y2 = Y + h; // abgerundete Ecken
    this.cur.ops.push(`${x + r} ${Y} m ${X2 - r} ${Y} l ${X2 - r + k} ${Y} ${X2} ${Y + r - k} ${X2} ${Y + r} c ${X2} ${Y2 - r} l ${X2} ${Y2 - r + k} ${X2 - r + k} ${Y2} ${X2 - r} ${Y2} c ${x + r} ${Y2} l ${x + r - k} ${Y2} ${x} ${Y2 - r + k} ${x} ${Y2 - r} c ${x} ${Y + r} l ${x} ${Y + r - k} ${x + r - k} ${Y} ${x + r} ${Y} c h ${op}`.replace(/(\d+\.\d{3})\d+/g, '$1'));
  }
  line(x1, y1, x2, y2, col, lw = 1) { this.color(col, true); this.cur.ops.push(`${lw} w ${x1} ${A4H - y1} m ${x2} ${A4H - y2} l S`); }
  /** eine Zeile mit Tief-/Hochstellung und griechischen Buchstaben; gibt die Breite zurück */
  text(src, x, y, size, { bold = false, col = '#1f2937', measure = false } = {}) {
    let xx = x; const R = typeof src === 'string' ? runs(src) : src;
    for (const r of R) {
      const sz = r.k ? size * 0.68 : size, dy = r.k === 'sub' ? -size * 0.22 : r.k === 'sup' ? size * 0.36 : 0;
      for (const seg of String(r.t).match(/[ΔΩΦΣΠαβγδεηθλμπρστφω→←≈≤≥≠∞√⇒∆]+|[^ΔΩΦΣΠαβγδεηθλμπρστφω→←≈≤≥≠∞√⇒∆]+/g) || []) {
        const sym = SYM[seg[0]] != null; let t = '';
        for (const ch of seg) { if (sym) t += SYM[ch]; else { const c = ch.codePointAt(0), b = c < 128 || (c >= 160 && c < 256) ? c : WIN[ch]; if (b != null) t += String.fromCharCode(b); } }
        if (!t) continue; const w = sym ? sz * 0.6 * t.length : tw(t.replace(/[^\x20-\xff]/g, ''), sz, bold);
        if (!measure) { this.color(col); this.cur.ops.push(`BT /${sym ? 'F3' : bold ? 'F2' : 'F1'} ${sz.toFixed(1)} Tf ${xx.toFixed(2)} ${(A4H - y + dy).toFixed(2)} Td ${pstr(t)} Tj ET`); }
        xx += w;
      }
    }
    return xx - x;
  }
  width(src, size, bold) { return this.text(src, 0, 0, size, { bold, measure: true }); }
  /** Absatz umbrechen; gibt die Zeilen als Listen von Teilstücken zurück */
  wrap(src, size, bold, maxW) {
    const words = String(src || '').split(/\s+/).filter(Boolean), lines = []; let line = '';
    for (const wd of words) { const t = line ? line + ' ' + wd : wd; if (line && this.width(t, size, bold) > maxW) { lines.push(line); line = wd; } else line = t; }
    if (line) lines.push(line); return lines.length ? lines : [''];
  }
  image(jpeg, x, y, w, h) { const n = this.imgs.push(jpeg); this.cur.im.push(n); this.cur.ops.push(`q ${w.toFixed(2)} 0 0 ${h.toFixed(2)} ${x.toFixed(2)} ${(A4H - y - h).toFixed(2)} cm /Im${n} Do Q`); }
  bytes() {
    // 1 Katalog, 2 Seitenbaum, 3–5 Schriften, dann die Bilder, danach je Seite: Seite + Inhalt
    const objs = [], NI = this.imgs.length, base = 6 + NI;
    objs.push('<< /Type /Catalog /Pages 2 0 R >>');
    objs.push(`<< /Type /Pages /Kids [${this.pages.map((_, i) => `${base + 2 * i} 0 R`).join(' ')}] /Count ${this.pages.length} >>`);
    objs.push('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
    objs.push('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
    objs.push('<< /Type /Font /Subtype /Type1 /BaseFont /Symbol >>');
    for (const im of this.imgs) objs.push(`<< /Type /XObject /Subtype /Image /Width ${im.w} /Height ${im.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${im.data.length} >>\nstream\n${im.data}\nendstream`);
    this.pages.forEach((p, i) => {
      const xo = p.im.length ? ` /XObject << ${p.im.map(n => `/Im${n} ${5 + n} 0 R`).join(' ')} >>` : '';
      objs.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${A4W} ${A4H}] /Resources << /Font << /F1 3 0 R /F2 4 0 R /F3 5 0 R >>${xo} >> /Contents ${base + 2 * i + 1} 0 R >>`);
      const cs = p.ops.join('\n'); objs.push(`<< /Length ${cs.length} >>\nstream\n${cs}\nendstream`);
    });
    return bytes(write(objs, 'probe Mappe'));
  }
}
function write(objs, producer) {
  let out = '%PDF-1.4\n%\xe2\xe3\xcf\xd3\n'; const off = [];
  objs.forEach((o, i) => { off.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const xref = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n` + off.map(o => String(o).padStart(10, '0') + ' 00000 n \n').join('');
  return out + `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R /Info << /Producer (${producer}) >> >>\nstartxref\n${xref}\n%%EOF`;
}

/* ---------- PDFs aneinanderhängen (nur die einfachen, unkomprimierten von probe/pathfinder) ---------- */
function parsePdf(u8) {
  const s = latin(u8), O = new Map(), re = /(\d+) 0 obj\n/g; let m;
  while ((m = re.exec(s))) {
    const n = +m[1], i = re.lastIndex, st = s.indexOf('stream\n', i), en = s.indexOf('\nendobj', i);
    if (en < 0) break;
    if (st >= 0 && st < en) { const d = s.slice(i, st), L = +(/\/Length (\d+)/.exec(d) || [])[1]; if (!(L >= 0)) throw new Error('PDF ohne Längenangabe'); O.set(n, { d, data: s.substr(st + 7, L) }); re.lastIndex = s.indexOf('endobj', st + 7 + L) + 6; }
    else { O.set(n, { d: s.slice(i, en) }); re.lastIndex = en + 7; }
  }
  const root = +(/\/Root (\d+) 0 R/.exec(s.slice(s.lastIndexOf('trailer'))) || [])[1], cat = O.get(root)?.d || '', pagesN = +(/\/Pages (\d+) 0 R/.exec(cat) || [])[1];
  const kids = [...((/\/Kids \[([^\]]*)\]/.exec(O.get(pagesN)?.d || '') || [])[1] || '').matchAll(/(\d+) 0 R/g)].map(x => +x[1]);
  return { O, kids };
}
export function mergePdfs(list) {
  const objs = ['', ''], kids = [];
  for (const u8 of list.filter(Boolean)) {
    let P; try { P = parsePdf(u8); } catch (e) { console.error(e); continue; }
    const map = new Map(); let n = objs.length; for (const k of P.O.keys()) map.set(k, ++n);
    const ren = t => t.replace(/(\d+) 0 R/g, (x, k) => map.has(+k) ? `${map.get(+k)} 0 R` : x);
    for (const [k, o] of P.O) { let d = ren(o.d); if (P.kids.includes(k)) d = d.replace(/\/Parent \d+ 0 R/, '/Parent 2 0 R'); objs[map.get(k) - 1] = o.data != null ? `${d}stream\n${o.data}\nendstream` : d; }
    kids.push(...P.kids.map(k => map.get(k)));
  }
  for (let i = 0; i < objs.length; i++) if (objs[i] == null) objs[i] = '<< >>';
  objs[0] = '<< /Type /Catalog /Pages 2 0 R >>'; objs[1] = `<< /Type /Pages /Kids [${kids.map(k => `${k} 0 R`).join(' ')}] /Count ${kids.length} >>`;
  return bytes(write(objs, 'probe Mappe'));
}

/* ---------- Fahrplan als A4-Seite ---------- */
const ACC = { notiz: ['#c2185b', '#ffd43b'], zeitung: ['#111111', '#e9e4d8'], chat: ['#1a7f5a', '#dcf3e4'], album: ['#7c3aed', '#efe7ff'], forscher: ['#1d63a8', '#ffe9a3'], karte: ['#8a3b12', '#f6e8c8'],
  level: ['#5b3fd6', '#ffe08a'], hack: ['#15803d', '#dcfce7'], lumi: ['#5648a8', '#fff1b3'], comic: ['#d6002a', '#fff3b0'], bauplan: ['#174684', '#dbe8f7'], synth: ['#9d2bb5', '#fde2f7'],
  aquarell: ['#2f6f96', '#f8e3e6'], winter: ['#a61d2c', '#e6f0e9'], standard: ['#6d5bd0', '#f3efff'] };
const hhmm = t => { const d = new Date(t); return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'); };
function boardPage(D, B) {
  const T0 = B.tf || {}, mt = x => mathText(x), [acc, soft] = ACC[B.design] || ACC.album, M = 48, W = A4W - 2 * M; D.page(); let y = M;
  const tf = { ...T0, titel: mt(T0.titel), war: (T0.war || []).map(mt), heute: (T0.heute || []).map(mt), ablauf: (T0.ablauf || []).map(a => ({ ...a, t: mt(a.t) })), ch: T0.ch ? mt(T0.ch) : T0.ch }; // Formeln als Text (das PDF kennt keinen Formelsatz)
  D.rect(0, 0, A4W, 8, acc);
  const meta = [B.kurs, B.fach, B.t0 ? new Date(B.t0).toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }) : ''].filter(Boolean).join(' · ');
  D.text('FAHRPLAN DER STUNDE', M, y + 18, 9.5, { bold: true, col: acc }); D.text(meta, M + W - D.width(meta, 9.5), y + 18, 9.5, { col: '#6b7280' }); y += 30;
  for (const l of D.wrap(tf.titel || 'Fahrplan', 24, true, W)) { D.text(l, M, y + 22, 24, { bold: true, col: '#111827' }); y += 30; }
  y += 8; D.line(M, y, M + W, y, '#e5e7eb', 1); y += 18;
  const sect = (title, items, bg) => {
    if (!items?.length) return; const lines = items.map(t => D.wrap(t, 12, false, W - 44)), h = 34 + lines.reduce((a, l) => a + l.length * 17 + 5, 0);
    D.rect(M, y, W, h, bg, null, 1, 10); D.text(title, M + 16, y + 24, 13.5, { bold: true, col: acc }); let yy = y + 46;
    for (const L of lines) { D.rect(M + 18, yy - 7, 5, 5, acc, null, 1, 2.5); L.forEach((l, i) => D.text(l, M + 32, yy + i * 17, 12, { col: '#1f2937' })); yy += L.length * 17 + 5; }
    y += h + 14;
  };
  sect('Wo sind wir stehen geblieben?', tf.war, '#f5f6f8');
  sect('Das erwartet dich heute', tf.heute, soft);
  if (tf.ablauf?.length) {
    D.text('Ablauf', M, y + 16, 13.5, { bold: true, col: acc }); y += 28; let t = B.t0 || 0;
    tf.ablauf.forEach((a, i) => {
      const L = D.wrap(a.t, 12, false, W - 150), h = Math.max(26, L.length * 16 + 10);
      if (i % 2 === 0) D.rect(M, y, W, h, '#f8fafc', null, 1, 6);
      D.text(t ? hhmm(t) : '', M + 12, y + 17, 12, { bold: true, col: acc }); D.text(`${+a.m || 0} min`, M + 64, y + 17, 10.5, { col: '#6b7280' });
      L.forEach((l, k) => D.text(l, M + 120, y + 17 + k * 16, 12, { col: '#111827' })); y += h; t += (+a.m || 0) * 60000;
    });
    if (B.t0) { D.text(hhmm(t), M + 12, y + 17, 12, { bold: true, col: '#6b7280' }); D.text('Ende', M + 120, y + 17, 12, { col: '#6b7280' }); y += 26; }
    y += 10;
  }
  if (tf.ch) { const L = D.wrap(`Schneller fertig? Challenge „${plainOf(tf.ch)}“`, 12, true, W - 32), h = L.length * 17 + 18; D.rect(M, y, W, h, null, acc, 1.4, 10); L.forEach((l, i) => D.text(l, M + 16, y + 22 + i * 17, 12, { bold: true, col: acc })); y += h + 10; }
  D.text('Fahrplan · in dein Heft übernehmen', M, A4H - 30, 8.5, { col: '#9ca3af' });
}
async function notePages(D, N, title) {
  const pages = N.pages.filter(p => p.it?.length);
  for (let i = 0; i < pages.length; i++) {
    const im = await pageJpeg(pages[i], N.imgs || {}), M = 28, h = A4H - 2 * M - 16, w = h * im.w / im.h, x = (A4W - w) / 2;
    D.page(); D.image(im, x, M, w, h); D.text(`Notizen · ${plainOf(title)} · Seite ${i + 1} von ${pages.length}`, M, A4H - 14, 8, { col: '#9ca3af' });
  }
}
/**
 * Mappe bauen: o = { title, board: { tf, t0, kurs, fach, design } | null, notes, parts: [Uint8Array] (Rechenwege, Nachweise) } → Uint8Array | null
 */
export async function buildMappe(o) {
  const D = new Doc();
  if (o.board?.tf) boardPage(D, o.board);
  if (hasNotes(o.notes)) await notePages(D, o.notes, o.title || '');
  const own = D.pages.length ? D.bytes() : null, parts = [own, ...(o.parts || [])].filter(Boolean);
  if (!parts.length) return null;
  return parts.length === 1 ? parts[0] : mergePdfs(parts);
}
