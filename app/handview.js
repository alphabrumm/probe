// probe – handschriftliche Aufgaben: Korrektur-Anmerkungen (grün) über dem Foto anzeigen, Stempelwerte, Musterlösung.
// Gemeinsam für Auswertung (run.js), Korrekturdialog (handkorr.js), Respizienz (resp.js) und Ergebnisseite (result.js).
// Anmerkung ann = { w, h, s: [[x,y,x,y,…], …] (freie Striche), st: [{ id, k, x, y, adj }] (Stempel), man?: Punkte von Hand }
// Koordinaten in Bildpixeln (w × h). Werte der Stempel hängen vom Modus der Aufgabe ab (additiv/subtraktiv).
import { renderMath, MATH_CSS } from '../vendor/pathfinder/core/pfmath.js';
export { renderMath };

export const GREEN = '#139a43', RED = '#d0302f';
/** Korrekturfarbe einer Anmerkung (ann.col = 'rot'; sonst grün) */
export const annCol = ann => ann?.col === 'rot' ? RED : GREEN;
export const IMG_RE = /^data:image\/(png|jpeg);base64,[A-Za-z0-9+/=]+$/;
// [Schlüssel, Beschriftung, Erklärung]
export const STAMPS = [['ok', 'Korrekt', 'Haken – korrekt'], ['x', 'Fehler', 'Fehler – nicht korrekt'], ['ring', 'Ringel', 'unterringelt – ungenau'], ['miss', 'Fehlt', 'fehlt'],
  ['kons', 'Konsequent', 'Konsequenzfehler'], ['a', 'Ausdruck', 'Ausdruck'], ['r', 'Rechtschr.', 'Rechtschreibung'], ['s', 'Satzbau', 'Satzbau'], ['gr', 'Grammatik', 'Grammatik']];
// Startwert und ob es ▲▼ gibt – je Modus
const BASE = { sub: { ok: null, x: -1, ring: null, miss: -1, kons: null, a: null, r: null, s: null, gr: null }, add: { ok: 1, x: null, ring: null, miss: null, kons: null, a: null, r: null, s: null, gr: null } };
const ARW = { sub: { ok: false, x: true, ring: false, miss: true, kons: true, a: true, r: true, s: true, gr: true }, add: { ok: true, x: true, ring: false, miss: true, kons: true, a: true, r: true, s: true, gr: true } };
export const hasArrows = (k, mode) => !!ARW[mode]?.[k];
/** Wert eines Stempels in der Punktespalte (null = kein Eintrag) */
export function stampVal(st, mode) {
  const b = BASE[mode]?.[st.k] ?? null;
  if (!ARW[mode]?.[st.k]) return b;
  return b == null && !st.adj ? null : (b ?? 0) + (st.adj || 0);
}
/** Punkte aus den Stempeln: subtraktiv = Höchstpunkte + Abzüge, additiv = Summe; null = nichts zu rechnen */
export function annTotal(ann, mode, max) {
  if (!ann || !ann.st?.length) return null;
  const vs = ann.st.map(s => stampVal(s, mode)).filter(v => v != null);
  if (mode !== 'sub' && !vs.length) return null;
  const sum = vs.reduce((a, b) => a + b, 0), t = mode === 'sub' ? max + sum : sum;
  return Math.max(0, Math.min(max, Math.round(t * 2) / 2));
}
export const fmtV = v => (v > 0 ? '+' : v < 0 ? '−' : '') + String(Math.abs(v)).replace('.', ',');

/** Stempel als SVG-Gruppe (Mittelpunkt x,y; u = Größe) */
export function stampSvg(k, x, y, u, extra = '', col = GREEN) {
  const L = { r: 'R', s: 'S', gr: 'G' }[k]; // Buchstaben-Stempel: Rechtschreibung, Satzbau, Grammatik
  if (L) return `<g transform="translate(${x} ${y}) scale(${u})"${extra}><text x="0" y=".38" font-size="1.08" font-weight="700" text-anchor="middle" font-family="Helvetica, Arial, sans-serif" fill="${col}">${L}</text></g>`;
  const P = {
    ok: 'M-.5 .02 L-.14 .42 L.56 -.5',
    x: 'M.3 -.55 L0 .35 M-.45 .35 H.45', // Fehlerzeichen: Schrägstrich, darunter mittig ein waagrechter Strich
    ring: 'M-1.1 .1 q.275 .32 .55 0 t.55 0 t.55 0 t.55 0',
    miss: 'M-.42 -.5 L0 .48 L.42 -.5 M-.62 .18 L.62 -.2',
    kons: 'M.3 -.55 L0 .35 M-.45 .35 H.45 M.27 .2 L.45 .35 L.27 .5', // wie Fehler, der Strich als Pfeil nach rechts
    a: 'M-.4 .52 L0 -.52 L.4 .52 M-.24 .14 H.24',
  }[k] || '';
  return `<g transform="translate(${x} ${y}) scale(${u})"${extra}><path d="${P}" fill="none" stroke="${col}" stroke-width=".11" stroke-linecap="round" stroke-linejoin="round"/></g>`;
}
export const stampIcon = (k, col = GREEN) => `<svg viewBox="-0.75 -0.75 1.5 1.5" width="26" height="26" aria-hidden="true">${stampSvg(k === 'ring' ? 'ring' : k, 0, 0, k === 'ring' ? 0.6 : 1, '', col)}</svg>`;
export const unit = ann => Math.max(12, (ann.w || 1000) * 0.045);
/** Striche und Stempel als SVG-Inhalt */
export const txtSize = ann => Math.max(10, (ann.w || 1000) * 0.03);
const escX = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
export function annSvgInner(ann, { text = true } = {}) {
  const lw = Math.max(2, (ann.w || 1000) * 0.0035), u = unit(ann), fs = txtSize(ann), c = annCol(ann);
  return (text ? (ann.tx || []).filter(t => t.t).map(t => `<text x="${t.x}" y="${t.y}" font-size="${fs}" fill="${c}" font-family="Helvetica, Arial, sans-serif" font-weight="600">${String(t.t).split('\n').map((l, j) => `<tspan x="${t.x}" dy="${j ? 1.2 : 0.9}em">${escX(l)}</tspan>`).join('')}</text>`).join('') : '')
    + (ann.s || []).map(p => `<polyline points="${p.join(' ')}" fill="none" stroke="${c}" stroke-width="${lw}" stroke-linecap="round" stroke-linejoin="round"/>`).join('')
    + (ann.tx || []).filter(t => t.at).map(t => { const s = (ann.st || []).find(z => z.id === t.at); return s ? `<line x1="${s.x}" y1="${s.y}" x2="${t.x}" y2="${t.y}" stroke="${c}" stroke-width="${lw * 0.6}" stroke-dasharray="${lw * 2} ${lw * 1.5}" opacity=".55"/>` : ''; }).join('') // Textfeld hängt am Stempel
    + (ann.st || []).map(s => stampSvg(s.k, s.x, s.y, u, '', c)).join('');
}
/**
 * Nur ansehen: Foto mit Anmerkungen und Punktespalte rechts daneben (Werte auf Höhe ihres Stempels).
 * vals: [{ y, v }] – fertige Werte (Ergebnisseite) oder aus ann + mode berechnet
 */
export function annViewHtml(img, ann, mode, { link = true } = {}) {
  if (!IMG_RE.test(img || '')) return '';
  const q = rotOf(ann), pic = q && ann.w && ann.h // von der Lehrkraft gedreht: ann.w × ann.h ist das gedrehte Bild
    ? `<span class="hk-rot" style="width:${ann.w}px;aspect-ratio:${ann.w}/${ann.h}"><img src="${img}" alt="Handschriftliche Lösung" style="width:calc(100% * ${q % 2 ? ann.h / ann.w : 1});transform:translate(-50%,-50%) rotate(${q * 90}deg)"></span>`
    : `<img src="${img}" alt="Handschriftliche Lösung">`;
  if (!ann || !ann.w || (!ann.s?.length && !ann.st?.length && !ann.tx?.some(t => t.t))) return q ? `<div class="hk-view"><div class="hk-pic">${pic}</div></div>` : link ? `<a class="hand-ans" href="${img}" target="_blank" rel="noopener" title="groß ansehen">${pic}</a>` : `<div class="hand-ans">${pic}</div>`;
  const vals = (ann.st || []).map(s => ({ y: s.y, v: s.v !== undefined ? s.v : stampVal(s, mode) })).filter(x => x.v != null);
  return `<div class="hk-view"><div class="hk-pic">${pic}<svg viewBox="0 0 ${ann.w} ${ann.h}" preserveAspectRatio="none" aria-hidden="true">${annSvgInner(ann)}</svg></div>`
    + colHtml(vals, ann.h, 'hk-col', 44, annCol(ann)) + '</div>';
}
/** Punktespalte: Werte auf Höhe ihres Stempels; liegen Stempel etwa auf gleicher Höhe, stehen die Werte nebeneinander */
export function colHtml(vals, h, cls, step, col = GREEN) {
  const rows = [], near = h * 0.045;
  for (const x of vals.slice().sort((a, b) => a.y - b.y)) { const r = rows.find(r => Math.abs(r.y - x.y) < near); if (r) r.items.push(x); else rows.push({ y: x.y, items: [x] }); }
  const n = Math.max(1, ...rows.map(r => r.items.length));
  return `<div class="${cls}" style="width:${16 + n * step}px;--hkc:${col}">${rows.flatMap(r => r.items.map((x, j) => `<span class="${x.v < 0 ? 'neg' : x.v > 0 ? 'pos' : ''}" style="top:${(100 * r.y / h).toFixed(2)}%;left:${6 + j * step}px">${fmtV(x.v)}</span>`)).join('')}</div>`;
}
/** Drehung des Fotos in Vierteldrehungen (0–3, im Uhrzeigersinn) */
export const rotOf = ann => { const q = +(ann?.rot || 0); return q >= 1 && q <= 3 ? Math.round(q) : 0; };
/** Foto gedreht als Bild (für den Korrekturdialog); das Original bleibt, wie es abgegeben wurde */
const ROTC = new Map();
export async function rotImage(img, q) {
  q = ((q % 4) + 4) % 4; if (!q) return img; const key = q + ':' + img.length + ':' + img.slice(-48);
  if (ROTC.has(key)) return ROTC.get(key);
  const im = await new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => no(new Error('Bild')); i.src = img; });
  const odd = q % 2 === 1, w = odd ? im.height : im.width, h = odd ? im.width : im.height, cv = document.createElement('canvas'); cv.width = w; cv.height = h;
  const g = cv.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, w, h); g.translate(w / 2, h / 2); g.rotate(q * Math.PI / 2); g.drawImage(im, -im.width / 2, -im.height / 2);
  const out = cv.toDataURL(/^data:image\/jpeg/.test(img) ? 'image/jpeg' : 'image/png', 0.85); if (ROTC.size > 40) ROTC.clear(); ROTC.set(key, out); return out;
}
/** Anmerkungen mitdrehen: d = +1 (90° rechts) oder −1 (links); ändert ann (w, h, Striche, Stempel, Textfelder, rot) */
export function rotateAnn(ann, d) {
  const W = ann.w, H = ann.h, f = d > 0 ? (x, y) => [H - y, x] : (x, y) => [y, W - x];
  ann.s = (ann.s || []).map(p => { const o = []; for (let j = 0; j < p.length; j += 2) o.push(...f(p[j], p[j + 1]).map(Math.round)); return o; });
  for (const o of [...(ann.st || []), ...(ann.tx || [])]) [o.x, o.y] = f(o.x, o.y).map(Math.round);
  ann.w = H; ann.h = W; ann.rot = (rotOf(ann) + d + 4) % 4; if (!ann.rot) delete ann.rot;
}
/** für die Ergebnisseite: Anmerkung mit fertigen Werten (der Schüler braucht den Modus nicht) */
export function annForReport(ann, mode) {
  if (!ann || !ann.w) return null;
  return { w: ann.w, h: ann.h, ...(rotOf(ann) ? { rot: rotOf(ann) } : {}), ...(ann.col === 'rot' ? { col: 'rot' } : {}), s: ann.s || [], tx: (ann.tx || []).filter(t => t.t).map(t => ({ x: t.x, y: t.y, t: String(t.t).slice(0, 2000), ...(t.at ? { at: t.at } : {}) })), st: (ann.st || []).map(s => ({ k: s.k, x: s.x, y: s.y, v: stampVal(s, mode), ...((ann.tx || []).some(t => t.at === s.id && t.t) ? { id: s.id } : {}) })) };
}
/** Musterlösung als Text mit $…$: Rich-Text aus dem Editor (Formeln als pf-tex-Span mit data-tex) wird zurück in Text mit Formeln verwandelt */
export function solText(sol) {
  const t = String(sol || ''); if (!/<[a-z][^>]*>/i.test(t)) return t;
  const d = new DOMParser().parseFromString(`<div>${t}</div>`, 'text/html');
  d.querySelectorAll('[data-tex]').forEach(n => n.replaceWith(`$${n.getAttribute('data-tex').replace(/\u27e6/g, '[[').replace(/\u27e7/g, ']]')}$`));
  d.querySelectorAll('br').forEach(n => n.replaceWith('\n')); d.querySelectorAll('p, div, li').forEach(n => n.append('\n'));
  return d.body.textContent.replace(/\n{3,}/g, '\n\n').trim();
}
/** Erwartungshorizont u. Ä.: $…$ rendern; KI-Texte mit TeX ohne $ (z. B. E_{kin, unten}, v^{2}, \\sqrt{…}) werden dafür eingerahmt */
export function mathTx(t) {
  const parts = String(t || '').split(/(\$\$[\s\S]+?\$\$|\$[^$\n]+?\$)/);
  const wrap = x => x.replace(/\\(?:sqrt|frac)\{[^{}]*(?:\{[^{}]*\}[^{}]*)*\}(?:\{[^{}]*(?:\{[^{}]*\}[^{}]*)*\})?|[A-Za-zΔ\u0370-\u03ff]+(?:[_^](?:\{[^{}]+\}|[A-Za-z0-9]))+/g, m => `$${m}$`);
  return renderMath(parts.map((x, i) => i % 2 ? x : wrap(x)).join(''));
}
/** Antwort/Lösung einer Lücke: Formel-Begriffe ($\\Delta s$) als Formel, sonst Text */
export const ansTx = s => { s = String(s ?? ''); return s.includes('$') ? renderMath(s) : s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); };
export const solutionHtml = sol => sol ? `<div class="hk-solbox"><b>Musterlösung</b><div>${renderMath(solText(sol))}</div></div>` : '';
let css = false;
export function ensureCss() {
  if (css) return; css = true;
  const st = document.createElement('style');
  st.textContent = MATH_CSS + `
.hk-view{display:flex;align-items:flex-start;gap:0;max-width:720px}
.hk-pic{position:relative;line-height:0;flex:0 1 auto;min-width:0}
.hk-pic img{display:block;max-width:100%;height:auto;border:1px solid var(--line,#ccc);border-radius:10px;background:#fff}
.hk-pic svg{position:absolute;inset:0;width:100%;height:100%;pointer-events:none}
.hk-rot{position:relative;display:block;max-width:100%;overflow:hidden;border:1px solid var(--line,#ccc);border-radius:10px;background:#fff}
.hk-rot img{position:absolute;left:50%;top:50%;max-width:none!important;height:auto;border:0!important;border-radius:0!important}
.hk-col{position:relative;align-self:stretch;width:56px;flex:none;border-left:2px dashed color-mix(in srgb,var(--hkc,${GREEN}) 35%,transparent);margin-left:6px}
.hk-col span{position:absolute;left:6px;transform:translateY(-50%);font-weight:800;font-size:15px;color:var(--hkc,${GREEN});line-height:1;white-space:nowrap}
.hk-solbox{margin:8px 0;padding:8px 12px;border-radius:10px;background:color-mix(in srgb,${GREEN} 9%,transparent);border:1px solid color-mix(in srgb,${GREEN} 30%,transparent)}
.hk-solbox>b{display:block;margin-bottom:4px;color:${GREEN}}`;
  document.head.append(st);
}
