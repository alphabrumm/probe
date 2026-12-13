/* pathfinder · Notizblatt zur Lerneinheit: Handschrift (Apple Pencil oder Finger), Fotos und Screenshots.
   Bleibt NUR auf diesem iPad (IndexedDB von pathfinder, Speicher „n“) – geht nie an den Server oder an die Lehrkraft.
   Am Ende der Lerneinheit landen die Seiten in der Mappe (PDF, siehe mappe.js).
   Daten: { id: "Klasse:Einheit", pages: [{ bg: 'karo'|'linien'|'leer', it: [Strich | Bild] }], imgs: { id: data:image/jpeg }, updated }
   Strich = { t: 's', c: Farbe, w: Breite, a: Deckkraft, p: [x, y, Druck, …] }, Bild = { t: 'i', id, x, y, w, h } – Koordinaten auf der Seite 1000 × 1414 (A4) */
import { ic } from './icons.js';

export const PW = 1000, PH = 1414;
const COLORS = [['#1f2937', 'Schwarz'], ['#1d4ed8', 'Blau'], ['#dc2626', 'Rot'], ['#15803d', 'Grün']];
const BGS = [['karo', 'Kariert'], ['linien', 'Liniert'], ['leer', 'Blanko']];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const r1 = v => Math.round(v * 10) / 10;
export const emptyNotes = id => ({ id, pages: [{ bg: 'karo', it: [] }], imgs: {}, updated: 0 });
export const hasNotes = N => !!N?.pages?.some(p => p.it?.length);

/* ---------- Zeichnen (auch fürs PDF) ---------- */
function drawBg(x, bg, s) {
  x.fillStyle = '#fff'; x.fillRect(0, 0, PW * s, PH * s);
  if (bg === 'leer') return;
  x.lineWidth = Math.max(1, s * 1.1);
  if (bg === 'karo') { const g = PW / 42; x.strokeStyle = '#d5dde8'; x.beginPath(); for (let v = g; v < PW; v += g) { x.moveTo(v * s, 0); x.lineTo(v * s, PH * s); } for (let v = g; v < PH; v += g) { x.moveTo(0, v * s); x.lineTo(PW * s, v * s); } x.stroke(); }
  else { const g = PW / 26; x.strokeStyle = '#cbd5e1'; x.beginPath(); for (let v = g * 3; v < PH - g; v += g) { x.moveTo(60 * s, v * s); x.lineTo((PW - 60) * s, v * s); } x.stroke(); x.strokeStyle = '#f2a7a7'; x.beginPath(); x.moveTo(120 * s, 0); x.lineTo(120 * s, PH * s); x.stroke(); }
}
function drawStroke(x, it, s) {
  const p = it.p; if (!p || p.length < 3) return;
  x.strokeStyle = it.c; x.globalAlpha = it.a || 1; x.lineCap = 'round'; x.lineJoin = 'round';
  if (p.length === 3) { x.fillStyle = it.c; x.beginPath(); x.arc(p[0] * s, p[1] * s, it.w * (0.5 + p[2] * 0.7) * s / 2, 0, 7); x.fill(); x.globalAlpha = 1; return; }
  if (it.l) { x.lineWidth = Math.max(0.6, it.w * (it.a < 1 ? 1 : 0.85) * s); x.beginPath(); for (let i = 0; i < p.length; i += 3) (i ? x.lineTo : x.moveTo).call(x, p[i] * s, p[i + 1] * s); x.stroke(); x.globalAlpha = 1; return; } // mit Lineal, Geodreieck oder Zirkel
  for (let i = 3; i < p.length; i += 3) {
    const pr = (p[i - 1] + p[i + 2]) / 2; x.lineWidth = Math.max(0.6, it.w * (it.a < 1 ? 1 : 0.5 + pr * 0.7) * s);
    x.beginPath(); const mx0 = i >= 6 ? (p[i - 6] + p[i - 3]) / 2 : p[i - 3], my0 = i >= 6 ? (p[i - 5] + p[i - 2]) / 2 : p[i - 2];
    x.moveTo(mx0 * s, my0 * s); x.quadraticCurveTo(p[i - 3] * s, p[i - 2] * s, ((p[i - 3] + p[i]) / 2) * s, ((p[i - 2] + p[i + 1]) / 2) * s); x.stroke();
  }
  const n = p.length; x.beginPath(); x.moveTo((p[n - 6] + p[n - 3]) / 2 * s, (p[n - 5] + p[n - 2]) / 2 * s); x.lineTo(p[n - 3] * s, p[n - 2] * s); x.stroke(); // letztes halbes Stück bis zum Ende
  x.globalAlpha = 1;
}
/* ---------- Lineal, Geodreieck, Zirkel – im Maßstab des Karos: A4 = 210 mm = 1000 Einheiten, 1 Kästchen = 5 mm, 2 Kästchen = 1 cm ----------
   Werkzeug T: { k: 'lineal' | 'geo', x, y, a } (Ursprung in Blatt-Einheiten, Drehung a) oder { k: 'zirkel', nx, ny, sx, sy } (Einstich, Stiftspitze).
   Lineal: Messkante oben (y = 0), 0 bei 5 mm. Geodreieck: lange Kante unten (y = 0), 0 in der Mitte, Spitze oben. Werkzeuge kommen nicht ins PDF. */
export const MM = PW / 210;
const RUL = { L: 160, H: 30, off: 5 }, GEO = 80; // mm
const tl = (T, lx, ly) => { const c = Math.cos(T.a), s = Math.sin(T.a); return [T.x + (lx * c - ly * s) * MM, T.y + (lx * s + ly * c) * MM]; };
const tlInv = (T, px, py) => { const dx = (px - T.x) / MM, dy = (py - T.y) / MM, c = Math.cos(-T.a), s = Math.sin(-T.a); return [dx * c - dy * s, dx * s + dy * c]; };
const tPoly = T => T.k === 'lineal' ? [[0, 0], [RUL.L, 0], [RUL.L, RUL.H], [0, RUL.H]] : [[-GEO, 0], [GEO, 0], [0, -GEO]];
export function toolEdges(T) { if (!T || T.k === 'zirkel') return []; const P = tPoly(T).map(([a, b]) => tl(T, a, b)), I = T.k === 'lineal' ? [[0, 1], [2, 3]] : [[0, 1], [1, 2], [2, 0]]; return I.map(([i, j]) => [...P[i], ...P[j]]); }
export function toolHit(T, px, py) {
  if (!T) return false; if (T.k === 'zirkel') return !!zirkelHit(T, px, py);
  const [x, y] = tlInv(T, px, py), P = tPoly(T); let ins = false;
  for (let i = 0, j = P.length - 1; i < P.length; j = i++) { const [xi, yi] = P[i], [xj, yj] = P[j]; if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) ins = !ins; }
  return ins;
}
/** nächste Kante, wenn der Punkt höchstens tol Einheiten daneben liegt */
export function nearEdge(T, px, py, tol) { let best = null; for (const e of toolEdges(T)) { const [x1, y1, x2, y2] = e, dx = x2 - x1, dy = y2 - y1, t = ((px - x1) * dx + (py - y1) * dy) / (dx * dx + dy * dy); if (t < -0.03 || t > 1.03) continue; const d = Math.hypot(px - x1 - t * dx, py - y1 - t * dy); if (d < tol && (!best || d < best.d)) best = { e, d }; } return best && best.e; }
export const onEdge = (e, px, py) => { const [x1, y1, x2, y2] = e, dx = x2 - x1, dy = y2 - y1, t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / (dx * dx + dy * dy))); return [r1(x1 + t * dx), r1(y1 + t * dy)]; };
const ZLEG = 95 * MM; // Schenkel des Zirkels
export const zR = T => Math.hypot(T.sx - T.nx, T.sy - T.ny);
export function zHinge(T) { const mx = (T.nx + T.sx) / 2, my = (T.ny + T.sy) / 2, r = zR(T), h = Math.sqrt(Math.max(0, ZLEG * ZLEG - r * r / 4)); let ux = -(T.sy - T.ny) / (r || 1), uy = (T.sx - T.nx) / (r || 1); if (uy > 0) { ux = -ux; uy = -uy; } return [mx + ux * h, my + uy * h]; }
const segD = (px, py, x1, y1, x2, y2) => { const dx = x2 - x1, dy = y2 - y1, t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / (dx * dx + dy * dy || 1))); return Math.hypot(px - x1 - t * dx, py - y1 - t * dy); };
/** Zirkel: 'n' Einstich (ganzen Zirkel verschieben), 's' Stiftspitze (Radius), 'h' Griff (drehen und zeichnen) */
export function zirkelHit(T, px, py) {
  const [hx, hy] = zHinge(T);
  if (Math.hypot(px - T.sx, py - T.sy) < 9 * MM) return 's'; if (Math.hypot(px - T.nx, py - T.ny) < 9 * MM) return 'n'; if (Math.hypot(px - hx, py - hy) < 12 * MM) return 'h';
  if (segD(px, py, hx, hy, T.nx, T.ny) < 4 * MM) return 'n'; if (segD(px, py, hx, hy, T.sx, T.sy) < 4 * MM) return 'h'; return '';
}
const degOf = a => Math.round(((-a * 180 / Math.PI) % 180 + 180) % 180);
export function drawTools(x, T, S, lbl = false) {
  if (!T) return; x.save(); x.scale(S, S); x.lineCap = 'round';
  if (T.k === 'zirkel') {
    const [hx, hy] = zHinge(T), r = zR(T);
    x.setLineDash([2 * MM, 2 * MM]); x.strokeStyle = 'rgba(37,99,235,.35)'; x.lineWidth = 0.4 * MM; x.beginPath(); x.arc(T.nx, T.ny, r, 0, 7); x.stroke(); x.setLineDash([]);
    x.strokeStyle = 'rgba(71,85,105,.85)'; x.lineWidth = 2.6 * MM; x.beginPath(); x.moveTo(T.nx, T.ny); x.lineTo(hx, hy); x.lineTo(T.sx, T.sy); x.stroke();
    x.fillStyle = '#1f2937'; x.beginPath(); x.arc(T.nx, T.ny, 1.2 * MM, 0, 7); x.fill(); x.fillStyle = '#f59e0b'; x.beginPath(); x.arc(T.sx, T.sy, 1.6 * MM, 0, 7); x.fill();
    x.fillStyle = 'rgba(30,41,59,.9)'; x.beginPath(); x.arc(hx, hy, 5 * MM, 0, 7); x.fill();
    const t = `r = ${String(Math.round(r / MM) / 10).replace('.', ',')} cm`; x.font = `600 ${4 * MM}px -apple-system, system-ui, sans-serif`; x.textAlign = 'center';
    const tw = x.measureText(t).width; x.fillStyle = 'rgba(255,255,255,.92)'; x.fillRect(hx - tw / 2 - 2 * MM, hy - 13 * MM, tw + 4 * MM, 6.5 * MM); x.fillStyle = '#1e3a8a'; x.fillText(t, hx, hy - 8 * MM);
    x.restore(); return;
  }
  x.translate(T.x, T.y); x.rotate(T.a); x.scale(MM, MM); // ab hier Millimeter
  const P = tPoly(T); x.beginPath(); P.forEach(([a, b], i) => i ? x.lineTo(a, b) : x.moveTo(a, b)); x.closePath();
  x.fillStyle = T.k === 'lineal' ? 'rgba(255,240,190,.6)' : 'rgba(200,222,255,.55)'; x.fill(); x.lineWidth = 0.3; x.strokeStyle = '#1e3a8a'; x.stroke();
  x.strokeStyle = '#1f2937'; x.fillStyle = '#1f2937'; x.lineWidth = 0.14; x.textAlign = 'center'; x.textBaseline = 'alphabetic';
  if (T.k === 'lineal') {
    x.beginPath(); for (let m = 0; m <= 150; m++) { const X = RUL.off + m, l = m % 10 === 0 ? 6 : m % 5 === 0 ? 4.2 : 2.6; x.moveTo(X, 0); x.lineTo(X, l); } x.stroke();
    x.font = '600 3.2px -apple-system, system-ui, sans-serif'; for (let c = 0; c <= 15; c++) x.fillText(String(c), RUL.off + c * 10, 10.5);
    x.font = '2.6px -apple-system, system-ui, sans-serif'; x.textAlign = 'right'; x.fillText('cm', RUL.L - 2, RUL.H - 3);
  } else {
    x.beginPath(); for (let m = -75; m <= 75; m++) { const l = m % 10 === 0 ? 5 : m % 5 === 0 ? 3.6 : 2.2; x.moveTo(m, 0); x.lineTo(m, -l); } x.stroke();
    x.font = '600 3px -apple-system, system-ui, sans-serif'; for (let c = -7; c <= 7; c++) if (c) x.fillText(String(Math.abs(c)), c * 10, -7.2);
    x.beginPath(); x.moveTo(0, 0); x.lineTo(0, -GEO + 6); x.stroke(); x.beginPath(); x.arc(0, 0, 1.2, Math.PI, 0); x.stroke(); // Mittellinie, Nullpunkt
    x.strokeStyle = 'rgba(30,58,138,.35)'; x.lineWidth = 0.1; x.beginPath(); for (let y = 10; y < GEO - 8; y += 10) { const hw = GEO - y - 1.5; x.moveTo(-hw, -y); x.lineTo(hw, -y); } x.stroke(); // Parallelen
    x.strokeStyle = '#1f2937'; x.lineWidth = 0.14; x.beginPath(); x.arc(0, 0, 50, Math.PI, 2 * Math.PI); x.stroke();
    x.beginPath(); for (let d = 0; d <= 180; d++) { const th = d * Math.PI / 180, c = Math.cos(th), s = -Math.sin(th), l = d % 10 === 0 ? 4 : d % 5 === 0 ? 2.8 : 1.5; x.moveTo(50 * c, 50 * s); x.lineTo((50 - l) * c, (50 - l) * s); } x.stroke();
    x.font = '2.4px -apple-system, system-ui, sans-serif';
    for (let d = 20; d < 170; d += 10) { /* 10° und 170° ohne Zahl (sonst über der cm-Skala) */ const th = d * Math.PI / 180, c = Math.cos(th), s = -Math.sin(th); x.fillStyle = '#1f2937'; x.fillText(String(180 - d), 43 * c, 43 * s + 0.9); x.fillStyle = '#b91c1c'; x.fillText(String(d), 38 * c, 38 * s + 0.9); }
  }
  if (lbl) { const t = degOf(T.a) + '°'; if (T.k === 'lineal') x.translate(RUL.L / 2, RUL.H + 14); else x.translate(0, -26); x.rotate(-T.a); x.font = '700 5px -apple-system, system-ui, sans-serif'; x.textAlign = 'center'; const w = x.measureText(t).width;
    x.fillStyle = 'rgba(30,58,138,.92)'; x.fillRect(-w / 2 - 2.5, -6, w + 5, 8); x.fillStyle = '#fff'; x.fillText(t, 0, -0.2); }
  x.restore();
}
const IMG = new Map(); // Bildquelle → geladenes Bild (zum Zeichnen ohne Warten)
const imgEl = src => new Promise(ok => { if (!src) return ok(null); if (IMG.has(src)) return ok(IMG.get(src)); const im = new Image(); im.onload = () => { IMG.set(src, im); ok(im); }; im.onerror = () => ok(null); im.src = src; });
export const preload = imgs => Promise.all(Object.values(imgs || {}).map(imgEl));
/** Seite zeichnen – sofort, ohne Warten (Bilder vorher mit preload laden; fehlende fehlen einmal) */
export function drawPage(x, page, imgs, s, sel = null) {
  drawBg(x, page.bg, s);
  for (const it of page.it) if (it.t === 'i') { const im = IMG.get(imgs[it.id]); if (im) x.drawImage(im, it.x * s, it.y * s, it.w * s, it.h * s); } // Bilder unten, Schrift darüber
  for (const it of page.it) if (it.t === 's') drawStroke(x, it, s);
  if (sel) { x.strokeStyle = '#2563eb'; x.lineWidth = 2; x.setLineDash([8, 6]); x.strokeRect(sel.x * s, sel.y * s, sel.w * s, sel.h * s); x.setLineDash([]); x.fillStyle = '#2563eb'; x.fillRect((sel.x + sel.w - 18) * s, (sel.y + sel.h - 18) * s, 36 * s, 36 * s); }
}
/** Seite als JPEG (fürs PDF); w = Breite in Pixeln */
export async function pageJpeg(page, imgs, w = 1240) {
  await preload(imgs); const c = document.createElement('canvas'), s = w / PW; c.width = w; c.height = Math.round(PH * s); const x = c.getContext('2d');
  drawPage(x, page, imgs, s); const u = c.toDataURL('image/jpeg', 0.86);
  return { w: c.width, h: c.height, data: atob(u.split(',')[1]) };
}
/** Foto/Screenshot verkleinern (höchstens 1600 px) */
function shrink(file) {
  return new Promise((ok, no) => { const u = URL.createObjectURL(file), im = new Image();
    im.onload = () => { const r = Math.min(1, 1600 / Math.max(im.naturalWidth, im.naturalHeight)), c = document.createElement('canvas'); c.width = Math.round(im.naturalWidth * r); c.height = Math.round(im.naturalHeight * r);
      const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(im, 0, 0, c.width, c.height); URL.revokeObjectURL(u); ok({ src: c.toDataURL('image/jpeg', 0.85), w: c.width, h: c.height }); };
    im.onerror = () => { URL.revokeObjectURL(u); no(new Error('Das Bild lässt sich nicht öffnen.')); }; im.src = u; });
}
const CSS = `
.pn-w { position: fixed; inset: 0; z-index: 9000; background: #e7eaf0; display: flex; flex-direction: column; font: 14px/1.4 -apple-system, system-ui, sans-serif; color: #1f2937; -webkit-user-select: none; user-select: none; }
.pn-w, .pn-w * { -webkit-touch-callout: none; -webkit-user-select: none; user-select: none; -webkit-tap-highlight-color: transparent; }
.pn-top { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; padding: calc(env(safe-area-inset-top) + 6px) max(10px, env(safe-area-inset-right)) 6px max(10px, env(safe-area-inset-left)); background: #fff; border-bottom: 1px solid #d6dbe4; }
.pn-top b { font-size: 15px; margin-right: 6px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 40vw; }
.pn-top .sp { flex: 1; }
.pn-w button { font: inherit; min-height: 40px; min-width: 40px; padding: 0 10px; border-radius: 10px; border: 1px solid #cfd6e0; background: #fff; color: inherit; display: inline-flex; align-items: center; gap: 5px; cursor: pointer; }
.pn-w button.on { background: #1f2937; color: #fff; border-color: #1f2937; }
.pn-w button:disabled { opacity: .4; }
.pn-w button svg { width: 18px; height: 18px; }
.pn-col { width: 26px; height: 26px; border-radius: 50%; display: inline-block; border: 2px solid #fff; box-shadow: 0 0 0 1px #cfd6e0; }
.pn-w button.on .pn-col { box-shadow: 0 0 0 2px #fbbf24; }
.pn-hint { margin: 0; padding: 7px 14px; background: #fff7d6; border-bottom: 1px solid #f1e2a8; font-size: 13px; color: #5b4a12; }
.pn-stage { flex: 1; min-height: 0; position: relative; overflow: hidden; touch-action: none; }
.pn-stage canvas { position: absolute; left: 0; top: 0; background: #fff; box-shadow: 0 2px 14px rgba(0,0,0,.18); touch-action: none; transform-origin: 0 0; }
.pn-stage canvas.pn-ov { pointer-events: none; background: transparent; box-shadow: none; }
.pn-view { position: absolute; right: 12px; bottom: 12px; z-index: 2; background: #fffe !important; box-shadow: 0 2px 8px rgba(0,0,0,.15); }
.pn-bot { display: flex; align-items: center; justify-content: center; gap: 8px; padding: 6px 10px calc(env(safe-area-inset-bottom) + 6px); background: #fff; border-top: 1px solid #d6dbe4; }
.pn-bot span { min-width: 70px; text-align: center; font-weight: 600; }
.pn-grp { display: inline-flex; gap: 4px; padding: 0 4px; border-left: 1px solid #e3e7ee; }
@media (max-width: 700px) { .pn-top b { max-width: 100%; flex-basis: 100%; } }`;

/**
 * Notizblatt öffnen. o = { title, load: async () => Daten | null, save: async Daten => {}, key }
 * Rückgabe: { close }
 */
export async function openNotes(o) {
  if (!document.getElementById('pncss')) { const st = document.createElement('style'); st.id = 'pncss'; st.textContent = CSS; document.head.append(st); }
  let N = (await o.load().catch(() => null)) || emptyNotes(o.key); if (!N.pages?.length) N.pages = [{ bg: 'karo', it: [] }]; N.imgs = N.imgs || {};
  let pi = 0, tool = 'pen', col = COLORS[0][0], sel = null, pencil = false, undo = [], saveT = null, live = null;
  const w = document.createElement('div'); w.className = 'pn-w'; w.setAttribute('role', 'dialog'); w.setAttribute('aria-label', 'Notizen');
  w.innerHTML = `<div class="pn-top"><b>${ic('note')} Notizen · ${esc(o.title || '')}</b>
      <span class="pn-grp">${COLORS.map(([c, n]) => `<button data-col="${c}" title="Stift ${n}" aria-label="Stift ${n}"><span class="pn-col" style="background:${c}"></span></button>`).join('')}</span>
      <span class="pn-grp"><button data-tool="mark" title="Textmarker">${ic('edit')} Marker</button><button data-tool="erase" title="Radierer: Striche antippen oder darüberwischen">${ic('x')} Radierer</button><button data-tool="hand" title="Bilder verschieben und vergrößern; mit dem Finger blättern">${ic('hand')} Bilder</button></span>
      <span class="pn-grp"><button data-geo="lineal" title="Lineal (1 cm = 2 Kästchen): mit einem Finger verschieben, mit zwei Fingern drehen; am Rand zieht der Stift gerade Linien"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true"><path d="M3 15 15 3l6 6L9 21z"/><path d="M7 11l2 2M10 8l2 2M13 5l2 2M6 15l1.5 1.5M9 12l1.5 1.5M12 9l1.5 1.5"/></svg> Lineal</button><button data-geo="geo" title="Geodreieck mit mm- und Winkelskala: mit einem Finger verschieben, mit zwei Fingern drehen; an den Kanten gerade Linien"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true"><path d="M2 19h20L12 7z"/><path d="M7 19a5 5 0 0 1 10 0"/><path d="M12 19v-3"/></svg> Geodreieck</button><button data-geo="zirkel" title="Zirkel: Einstich verschiebt, Stiftspitze stellt den Radius ein, am Griff drehen oder mit dem Stift an der Spitze zeichnen"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="4.5" r="1.8"/><path d="M11 6.2 5 21M13 6.2 19 21M16.5 14.5l2 .8"/></svg> Zirkel</button></span>
      <span class="pn-grp"><button data-a="img" title="Foto oder Screenshot einfügen">${ic('camera')} Bild</button><button data-a="undo" title="Rückgängig">${ic('undo')}</button><button data-a="delimg" hidden title="Ausgewähltes Bild entfernen">${ic('trash')} Bild weg</button></span>
      <span class="sp"></span><button data-a="bg" title="Papier: kariert, liniert oder blanko">Papier: <span data-bgn></span></button><button data-a="x" title="Notizen schließen – alles ist gespeichert">${ic('check')} Fertig</button></div>
    <p class="pn-hint">${ic('info')} Deine Notizen bleiben nur auf diesem iPad. Am Ende der Stunde bekommst du sie zusammen mit dem Fahrplan als PDF-Mappe – übernimm sie dann in dein Schulheft.</p>
    <div class="pn-stage"><canvas></canvas><canvas class="pn-ov"></canvas></div>
    <div class="pn-bot"><button data-a="prev" title="Vorige Seite">${ic('back')}</button><span data-pn></span><button data-a="next" title="Nächste Seite" style="transform:scaleX(-1)">${ic('back')}</button><button data-a="add">${ic('plus')} Seite</button><button data-a="delp" title="Diese Seite löschen">${ic('trash')}</button></div>
    <input type="file" accept="image/*" hidden>`;
  document.body.appendChild(w);
  const $ = s => w.querySelector(s), cv = $('canvas'), ov = $('.pn-ov'), stage = $('.pn-stage'), x = cv.getContext('2d'), ox = ov.getContext('2d');
  let TL = null, lblT = 0; // Lineal, Geodreieck oder Zirkel auf dem Blatt (nur in dieser Sitzung, nicht im PDF)
  const vbtn = document.createElement('button'); vbtn.className = 'pn-view'; vbtn.hidden = true; vbtn.dataset.a = 'view'; vbtn.innerHTML = `${ic('full')} Ganze Seite`; vbtn.title = 'Zoom und Drehung zurücksetzen'; stage.appendChild(vbtn);
  await preload(N.imgs);
  /* Ansicht: Blatt in Grundgröße cw×ch (passt ganz hinein), darauf Zoom s, Drehung r und Verschiebung tx/ty (zwei Finger) */
  let cw = 300, ch = 424, bx = 0, by = 0, V = { s: 1, r: 0, tx: 0, ty: 0 }, S = 1;
  const page = () => N.pages[pi];
  const applyV = () => { cv.style.transform = ov.style.transform = `translate(${bx + V.tx}px, ${by + V.ty}px) rotate(${V.r}rad) scale(${V.s})`; vbtn.hidden = Math.abs(V.s - 1) < .02 && Math.abs(V.r) < .01 && Math.abs(V.tx) + Math.abs(V.ty) < 2; };
  /** Bildpunkte passend zum Zoom (scharf), höchstens etwa 10 Mio. Pixel (iPad-Grenze) */
  const backing = () => { const dpr = Math.min(3, devicePixelRatio || 1); let k = dpr * V.s; const max = Math.sqrt(10e6 / (cw * ch)); k = Math.min(k, max); ov.width = cv.width = Math.round(cw * k); ov.height = cv.height = Math.round(ch * k); S = cv.width / PW; redraw(); drawOv(); };
  const drawOv = () => { ox.clearRect(0, 0, ov.width, ov.height); drawTools(ox, TL, S, Date.now() < lblT); };
  const showLbl = () => { lblT = Date.now() + 1400; clearTimeout(showLbl.t); showLbl.t = setTimeout(drawOv, 1450); };
  const fit = () => { const r = stage.getBoundingClientRect(); cw = Math.max(240, Math.min(r.width - 28, (r.height - 28) * PW / PH, 1100)); ch = cw * PH / PW; bx = (r.width - cw) / 2; by = Math.max(14, (r.height - ch) / 2);
    cv.style.width = ov.style.width = cw + 'px'; cv.style.height = ov.style.height = ch + 'px'; applyV(); backing(); };
  const redraw = () => { x.clearRect(0, 0, cv.width, cv.height); drawPage(x, page(), N.imgs, S, sel); };
  const ui = () => {
    w.querySelectorAll('[data-col]').forEach(b => b.classList.toggle('on', tool === 'pen' && b.dataset.col === col));
    w.querySelectorAll('[data-tool]').forEach(b => b.classList.toggle('on', tool === b.dataset.tool));
    w.querySelectorAll('[data-geo]').forEach(b => b.classList.toggle('on', TL?.k === b.dataset.geo));
    $('[data-a="delimg"]').hidden = !sel; $('[data-a="undo"]').disabled = !undo.length;
    $('[data-pn]').textContent = `Seite ${pi + 1} / ${N.pages.length}`; $('[data-a="prev"]').disabled = pi === 0; $('[data-a="next"]').disabled = pi >= N.pages.length - 1; $('[data-a="delp"]').disabled = N.pages.length < 2 && !page().it.length;
    $('[data-bgn]').textContent = (BGS.find(b => b[0] === page().bg) || BGS[0])[1];
  };
  const save = () => { clearTimeout(saveT); saveT = setTimeout(() => { N.updated = Date.now(); o.save(N).catch(() => { }); }, 500); };
  const snap = () => { undo.push({ pi, it: JSON.stringify(page().it) }); if (undo.length > 60) undo.shift(); };
  /** Bildschirmpunkt → Punkt auf dem Blatt (0…1000 × 0…1414), auch gezoomt und gedreht */
  const toPage = (cx, cy) => { const R = stage.getBoundingClientRect(), qx = cx - R.left - bx - V.tx, qy = cy - R.top - by - V.ty, c = Math.cos(-V.r), sn = Math.sin(-V.r);
    return [r1((qx * c - qy * sn) / V.s / cw * PW), r1((qx * sn + qy * c) / V.s / cw * PW)]; };
  const pt = ev => { const [px, py] = toPage(ev.clientX, ev.clientY); return [px, py, ev.pressure > 0 && ev.pointerType === 'pen' ? Math.round(ev.pressure * 100) / 100 : 0.5]; };
  const hitImg = (px, py) => [...page().it].reverse().find(it => it.t === 'i' && px >= it.x && px <= it.x + it.w && py >= it.y && py <= it.y + it.h) || null;
  const nearStroke = (px, py, rr = 16) => page().it.filter(it => it.t === 's' && (() => { for (let i = 0; i < it.p.length; i += 3) if (Math.hypot(it.p[i] - px, it.p[i + 1] - py) < rr + it.w / 2) return true; return false; })());
  /* Zeiger einzeln verfolgen: ein Strich gehört genau einem Zeiger (Stift oder Finger) – ein aufgelegter Handballen oder ein zweiter Finger
     beendet ihn nicht mehr; zwei Finger = Blatt verschieben, zoomen, drehen */
  let drag = null, act = null, actPen = false, penAt = 0; const T = new Map(); let G = null;
  /* Werkzeug bewegen: Finger (oder Maus) auf dem Werkzeug – einer verschiebt, zwei drehen (Lineal, Geodreieck); Zirkel: Einstich, Spitze, Griff */
  const TD = new Map(); let TG = null;
  const ang = (ax, ay, bx2, by2) => Math.atan2(by2 - ay, bx2 - ax);
  const snapA = a => { let d = -a * 180 / Math.PI, k = Math.round(d); const m = Math.round(d / 45) * 45; if (Math.abs(d - m) < 0.8) k = m; return -k * Math.PI / 180; };
  const tStart = () => { const L = [...TD.values()];
    if (TL.k === 'zirkel') { const P = L[0]; TG = { k: P.zk, p0: [P.x, P.y], n0: [TL.nx, TL.ny], s0: [TL.sx, TL.sy], th0: ang(TL.nx, TL.ny, P.x, P.y), sth0: ang(TL.nx, TL.ny, TL.sx, TL.sy), acc: 0, last: ang(TL.nx, TL.ny, P.x, P.y) };
      if (P.zk === 'h') { snap(); live = { t: 's', c: tool === 'mark' ? '#facc15' : col, w: tool === 'mark' ? 22 : 3.2, ...(tool === 'mark' ? { a: 0.38 } : {}), l: 1, p: [] }; page().it.push(live); TG.live = live; } return; }
    if (L.length === 1) TG = { k: 'm', p0: [L[0].x, L[0].y], o0: [TL.x, TL.y], a0: TL.a };
    else TG = { k: 'r', A0: [L[0].x, L[0].y], B0: [L[1].x, L[1].y], o0: [TL.x, TL.y], a0: TL.a };
  };
  const arcPts = (cx, cy, r, a0, a1) => { const n = Math.max(2, Math.ceil(Math.abs(a1 - a0) / (Math.PI / 180))), out = []; for (let i = 0; i <= n; i++) { const t = a0 + (a1 - a0) * i / n; out.push(r1(cx + r * Math.cos(t)), r1(cy + r * Math.sin(t)), 0.5); } return out; };
  const tMove = () => { const L = [...TD.values()];
    if (TG.k === 'm') { TL.x = TG.o0[0] + L[0].x - TG.p0[0]; TL.y = TG.o0[1] + L[0].y - TG.p0[1]; }
    else if (TG.k === 'r' && L.length >= 2) { const a = snapA(TG.a0 + ang(L[0].x, L[0].y, L[1].x, L[1].y) - ang(TG.A0[0], TG.A0[1], TG.B0[0], TG.B0[1])), d = a - TG.a0, c = Math.cos(d), s = Math.sin(d);
      const M0 = [(TG.A0[0] + TG.B0[0]) / 2, (TG.A0[1] + TG.B0[1]) / 2], M = [(L[0].x + L[1].x) / 2, (L[0].y + L[1].y) / 2], ox0 = TG.o0[0] - M0[0], oy0 = TG.o0[1] - M0[1];
      TL.a = a; TL.x = M[0] + ox0 * c - oy0 * s; TL.y = M[1] + ox0 * s + oy0 * c; showLbl(); }
    else if (TG.k === 'n') { const dx = L[0].x - TG.p0[0], dy = L[0].y - TG.p0[1]; TL.nx = TG.n0[0] + dx; TL.ny = TG.n0[1] + dy; TL.sx = TG.s0[0] + dx; TL.sy = TG.s0[1] + dy; }
    else if (TG.k === 's') { const a = ang(TL.nx, TL.ny, L[0].x, L[0].y), r = Math.min(170, Math.max(5, Math.round(Math.hypot(L[0].x - TL.nx, L[0].y - TL.ny) / MM))) * MM; TL.sx = TL.nx + r * Math.cos(a); TL.sy = TL.ny + r * Math.sin(a); }
    else if (TG.k === 'h') { const th = ang(TL.nx, TL.ny, L[0].x, L[0].y); let d = th - TG.last; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; TG.acc += d; TG.last = th;
      const r = zR(TL), a1 = TG.sth0 + TG.acc; TL.sx = TL.nx + r * Math.cos(a1); TL.sy = TL.ny + r * Math.sin(a1); if (TG.live) { TG.live.p = arcPts(TL.nx, TL.ny, r, TG.sth0, a1); redraw(); } }
    drawOv(); };
  const tEnd = () => { if (TG?.live) { if (Math.abs(TG.acc) < 0.02) { page().it = page().it.filter(it => it !== TG.live); undo.pop(); } else save(); live = null; redraw(); ui(); } TG = null; if (TD.size) tStart(); drawOv(); };
  const gStart = () => { const [a, b] = [...T.values()]; const m = [(a.x + b.x) / 2, (a.y + b.y) / 2], R = stage.getBoundingClientRect();
    const qx = m[0] - R.left - bx - V.tx, qy = m[1] - R.top - by - V.ty, c = Math.cos(-V.r), sn = Math.sin(-V.r);
    G = { d: Math.hypot(b.x - a.x, b.y - a.y) || 1, an: Math.atan2(b.y - a.y, b.x - a.x), s: V.s, r: V.r, L: [(qx * c - qy * sn) / V.s, (qx * sn + qy * c) / V.s] }; };
  const gMove = () => { const [a, b] = [...T.values()], R = stage.getBoundingClientRect(), m = [(a.x + b.x) / 2 - R.left - bx, (a.y + b.y) / 2 - R.top - by];
    V.s = Math.min(6, Math.max(0.5, G.s * Math.hypot(b.x - a.x, b.y - a.y) / G.d)); V.r = G.r + Math.atan2(b.y - a.y, b.x - a.x) - G.an;
    const c = Math.cos(V.r), sn = Math.sin(V.r); V.tx = m[0] - (G.L[0] * c - G.L[1] * sn) * V.s; V.ty = m[1] - (G.L[0] * sn + G.L[1] * c) * V.s; applyV(); };
  const gEnd = () => { G = null; const k = Math.round(V.r / (Math.PI / 2)) * Math.PI / 2; if (Math.abs(V.r - k) < 0.07) { V.r = k; } applyV(); backing(); }; // fast gerade: einrasten
  const finish = () => { if ((drag?.k === 'draw' && live && live.p.length < 3) || (drag?.k === 'arc' && live && live.p.length < 6) || (drag?.k === 'line' && live && Math.hypot(live.p[0] - live.p[3], live.p[1] - live.p[4]) < 1)) { page().it = page().it.filter(it => it !== live); undo.pop(); } const changed = !!drag && drag.k !== 'none'; live = null; drag = null; act = null; actPen = false; redraw(); ui(); if (changed) save(); };
  const cancelStroke = () => { if (drag?.k === 'draw' && live) { page().it = page().it.filter(it => it !== live); undo.pop(); } live = null; drag = null; act = null; actPen = false; redraw(); ui(); };
  stage.addEventListener('pointerdown', ev => {
    if (ev.target.closest('button')) return;
    ev.preventDefault();
    if (ev.pointerType === 'pen') { pencil = true; penAt = Date.now(); }
    if (ev.pointerType === 'touch') {
      // Stift schreibt gerade oder eben noch, oder breite Berührung: Handballen – weder Strich noch Geste
      if (pencil && ((act != null && actPen) || Date.now() - penAt < 700 || ev.width > 110)) return; // Daumen ist breiter als eine Fingerkuppe, aber schmaler als ein Handballen
    }
    if (TL && ev.pointerType !== 'pen' && !T.size && act == null) { // Finger oder Maus auf dem Werkzeug
      const [px, py] = toPage(ev.clientX, ev.clientY), zk = TL.k === 'zirkel' ? zirkelHit(TL, px, py) : toolHit(TL, px, py) ? 'm' : '';
      if (zk || (TD.size === 1 && TL.k !== 'zirkel')) { if (TD.size >= 2 || (TL.k === 'zirkel' && TD.size)) return; if (TG?.live) tEnd(); TD.set(ev.pointerId, { x: px, y: py, zk }); try { stage.setPointerCapture(ev.pointerId); } catch (e) { } tStart(); drawOv(); return; }
    }
    if (ev.pointerType === 'touch') {
      T.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
      if (T.size === 2) { if (act != null && drag?.k === 'draw') cancelStroke(); else if (act != null) finish(); gStart(); return; } // zweiter Finger: Geste statt Strich
      if (T.size > 2 || (pencil && tool !== 'hand')) return; // Handballen beim Schreiben mit dem Stift
    }
    if (act != null) return; // es zeichnet schon ein anderer Zeiger
    try { stage.setPointerCapture(ev.pointerId); } catch (e) { }
    const [px, py, pr] = pt(ev); act = ev.pointerId; actPen = ev.pointerType === 'pen';
    if (tool === 'hand') {
      const s0 = sel; if (sel && Math.abs(px - (sel.x + sel.w)) < 44 / V.s && Math.abs(py - (sel.y + sel.h)) < 44 / V.s) { snap(); drag = { k: 'size', x0: px, y0: py, w0: sel.w, h0: sel.h }; }
      else { const h = hitImg(px, py); sel = h; if (h) { snap(); drag = { k: 'move', x0: px, y0: py, ix: h.x, iy: h.y }; } else drag = { k: 'none' }; }
      if (sel !== s0 || sel) redraw(); ui(); return;
    }
    snap();
    if (tool === 'erase') { const del = nearStroke(px, py, 16 / V.s); if (del.length) { page().it = page().it.filter(it => !del.includes(it)); redraw(); } drag = { k: 'erase', hit: !!del.length }; ui(); return; }
    live = tool === 'mark' ? { t: 's', c: '#facc15', w: 22, a: 0.38, p: [px, py, pr] } : { t: 's', c: col, w: 3.2, p: [px, py, pr] };
    if (TL?.k === 'zirkel' && Math.hypot(px - TL.sx, py - TL.sy) < 9 * MM) { // Stift an der Zirkelspitze: Kreisbogen
      live.l = 1; live.p = []; page().it.push(live); const a = ang(TL.nx, TL.ny, TL.sx, TL.sy); drag = { k: 'arc', a0: a, last: ang(TL.nx, TL.ny, px, py), acc: 0 }; return; }
    const e = TL && nearEdge(TL, px, py, 4.5 * MM);
    if (e) { const q = onEdge(e, px, py); live.l = 1; live.p = [...q, 0.5, ...q, 0.5]; page().it.push(live); drag = { k: 'line', e, q }; redraw(); return; } // am Lineal entlang: gerade
    page().it.push(live); drag = { k: 'draw' }; drawStroke(x, live, S);
  });
  stage.addEventListener('pointermove', ev => {
    if (TD.has(ev.pointerId)) { const [px, py] = toPage(ev.clientX, ev.clientY), d = TD.get(ev.pointerId); d.x = px; d.y = py; if (TG) tMove(); return; }
    if (T.has(ev.pointerId)) { T.set(ev.pointerId, { x: ev.clientX, y: ev.clientY }); if (G && T.size >= 2) { gMove(); return; } }
    if (ev.pointerId !== act || !drag) return;
    if (actPen) penAt = Date.now();
    const [px, py] = pt(ev);
    if (drag.k === 'draw' && live) { let evs = ev.getCoalescedEvents ? ev.getCoalescedEvents() : null; if (!evs?.length) evs = [ev]; const p = live.p, n0 = p.length;
      for (const e of evs) { const [qx, qy, qp] = pt(e); if (Math.hypot(qx - p[p.length - 3], qy - p[p.length - 2]) < 0.6) continue; p.push(qx, qy, qp); }
      if (p.length > n0) drawStroke(x, { ...live, p: p.slice(Math.max(0, n0 - 6)) }, S); // nur das neue Stück zeichnen
      return; }
    if (drag.k === 'line') { const q = onEdge(drag.e, px, py); live.p = [...drag.q, 0.5, ...q, 0.5]; redraw(); return; }
    if (drag.k === 'arc') { const th = ang(TL.nx, TL.ny, px, py); let d = th - drag.last; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; drag.acc += d; drag.last = th;
      const r = zR(TL), a1 = drag.a0 + drag.acc; live.p = arcPts(TL.nx, TL.ny, r, drag.a0, a1); TL.sx = TL.nx + r * Math.cos(a1); TL.sy = TL.ny + r * Math.sin(a1); redraw(); drawOv(); return; }
    if (drag.k === 'erase') { const del = nearStroke(px, py, 16 / V.s); if (del.length) { page().it = page().it.filter(it => !del.includes(it)); drag.hit = true; redraw(); } return; }
    if (drag.k === 'move' && sel) { sel.x = r1(Math.min(PW - 40, Math.max(40 - sel.w, drag.ix + px - drag.x0))); sel.y = r1(Math.min(PH - 40, Math.max(40 - sel.h, drag.iy + py - drag.y0))); redraw(); return; }
    if (drag.k === 'size' && sel) { const f = Math.max(0.15, (drag.w0 + px - drag.x0) / drag.w0); sel.w = r1(Math.min(PW * 1.2, drag.w0 * f)); sel.h = r1(drag.h0 * sel.w / drag.w0); redraw(); }
  }, { passive: true });
  const up = ev => {
    if (TD.has(ev.pointerId)) { TD.delete(ev.pointerId); tEnd(); return; }
    if (T.has(ev.pointerId)) { T.delete(ev.pointerId); if (G && T.size < 2) { gEnd(); return; } }
    if (ev.pointerType === 'pen') penAt = Date.now();
    if (ev.pointerId !== act) return; // fremder Zeiger (z. B. Handballen) beendet den Strich nicht
    if (drag?.k === 'erase' && !drag.hit) undo.pop();
    finish();
  };
  stage.addEventListener('pointerup', up); stage.addEventListener('pointercancel', up);
  stage.addEventListener('wheel', ev => { ev.preventDefault(); // Rechner: Strg + Mausrad zoomt, Mausrad verschiebt, Umschalt + Mausrad über Lineal/Geodreieck dreht
    if (ev.shiftKey && TL && TL.k !== 'zirkel') { const [px, py] = toPage(ev.clientX, ev.clientY); if (toolHit(TL, px, py)) { const d = (ev.deltaY || ev.deltaX) > 0 ? 1 : -1, a = -Math.round(-TL.a * 180 / Math.PI + d) * Math.PI / 180, dd = a - TL.a, c = Math.cos(dd), s = Math.sin(dd), ox0 = TL.x - px, oy0 = TL.y - py; TL.a = a; TL.x = px + ox0 * c - oy0 * s; TL.y = py + ox0 * s + oy0 * c; showLbl(); drawOv(); return; } }
    if (ev.ctrlKey || ev.metaKey) { const R = stage.getBoundingClientRect(), mx = ev.clientX - R.left - bx, my = ev.clientY - R.top - by, k = Math.min(6, Math.max(0.5, V.s * Math.exp(-ev.deltaY / 300))) / V.s;
      V.tx = mx - (mx - V.tx) * k; V.ty = my - (my - V.ty) * k; V.s *= k; } else { V.tx -= ev.deltaX; V.ty -= ev.deltaY; }
    applyV(); clearTimeout(wT); wT = setTimeout(backing, 250); }, { passive: false });
  let wT = null;
  ['gesturestart', 'gesturechange', 'gestureend'].forEach(t => w.addEventListener(t, e => e.preventDefault())); // Safari: Seite selbst nicht zoomen
  // iPad: aufgelegter Handballen (z. B. unten auf der Leiste) soll kein Menü „Kopieren / Ersetzen …“, keine Textauswahl und keine Lupe öffnen
  w.addEventListener('touchstart', e => { if (!e.target.closest('button, input')) e.preventDefault(); }, { passive: false });
  ['selectstart', 'contextmenu', 'dragstart'].forEach(t => w.addEventListener(t, e => e.preventDefault()));
  const fileIn = w.querySelector('input[type=file]');
  fileIn.onchange = async () => {
    setTimeout(() => document.documentElement.removeAttribute('data-pf-camera'), 1500);
    const f = fileIn.files?.[0]; fileIn.value = ''; if (!f) return;
    try { const im = await shrink(f), id = 'b' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); N.imgs[id] = im.src;
      const iw = Math.min(PW * 0.8, Math.max(PW * 0.4, im.w)), ih = iw * im.h / im.w, it = { t: 'i', id, w: r1(iw), h: r1(ih), x: r1((PW - iw) / 2), y: r1(Math.max(40, Math.min(PH - ih - 40, PH * 0.15))) };
      await preload(N.imgs); snap(); page().it.push(it); sel = it; tool = 'hand'; redraw(); ui(); save(); }
    catch (er) { alert(er.message); }
  };
  let closed = false;
  const close = () => { if (closed) return; closed = true; clearTimeout(saveT); N.updated = Date.now(); o.save(N).catch(() => { }); removeEventListener('resize', fit); w.remove(); o.onClose?.(); };
  w.addEventListener('click', ev => {
    const c = ev.target.closest('[data-col]'); if (c) { tool = 'pen'; col = c.dataset.col; sel = null; redraw(); ui(); return; }
    const gb = ev.target.closest('[data-geo]'); if (gb) { const k = gb.dataset.geo; if (TL?.k === k) TL = null; else {
        const R = stage.getBoundingClientRect(), [cx, cy] = toPage(R.left + R.width / 2, R.top + R.height / 2), a = -V.r, c = Math.cos(a), s = Math.sin(a), off = (lx, ly) => [lx * c - ly * s, lx * s + ly * c];
        if (k === 'zirkel') { const [dx, dy] = off(25 * MM, 0); TL = { k, nx: cx - dx, ny: cy - dy, sx: cx + dx, sy: cy + dy }; }
        else { const [dx, dy] = k === 'lineal' ? off(RUL.L / 2 * MM, RUL.H / 2 * MM) : off(0, -27 * MM); TL = { k, x: cx - dx, y: cy - dy, a }; showLbl(); } }
      drawOv(); ui(); return; }
    const t = ev.target.closest('[data-tool]'); if (t) { tool = t.dataset.tool; if (tool !== 'hand') sel = null; redraw(); ui(); return; }
    const a = ev.target.closest('[data-a]')?.dataset.a; if (!a) return;
    if (a === 'x') return close();
    if (a === 'view') { V = { s: 1, r: 0, tx: 0, ty: 0 }; applyV(); backing(); return; }
    if (a === 'img') { document.documentElement.setAttribute('data-pf-camera', String(Date.now())); fileIn.click(); return; } // Foto-/Kamera-Auswahl ist kein Fokus-Verlust
    if (a === 'undo') { const u = undo.pop(); if (u) { pi = u.pi; page().it = JSON.parse(u.it); sel = null; redraw(); ui(); save(); } return; }
    if (a === 'delimg' && sel) { snap(); const id = sel.id; page().it = page().it.filter(it => it !== sel); if (!N.pages.some(p => p.it.some(it => it.id === id))) delete N.imgs[id]; sel = null; redraw(); ui(); save(); return; }
    if (a === 'bg') { const i = BGS.findIndex(b => b[0] === page().bg); page().bg = BGS[(i + 1) % BGS.length][0]; redraw(); ui(); save(); return; }
    if (a === 'prev' && pi > 0) { pi--; sel = null; undo = []; redraw(); ui(); return; }
    if (a === 'next' && pi < N.pages.length - 1) { pi++; sel = null; undo = []; redraw(); ui(); return; }
    if (a === 'add') { N.pages.splice(pi + 1, 0, { bg: page().bg, it: [] }); pi++; sel = null; undo = []; redraw(); ui(); save(); return; }
    if (a === 'delp') { if (page().it.length && !confirm('Diese Seite mit allen Notizen löschen?')) return; N.pages.splice(pi, 1); if (!N.pages.length) N.pages.push({ bg: 'karo', it: [] }); pi = Math.min(pi, N.pages.length - 1); sel = null; undo = []; redraw(); ui(); save(); }
  });
  addEventListener('resize', fit);
  requestAnimationFrame(() => { fit(); ui(); });
  return { close };
}
