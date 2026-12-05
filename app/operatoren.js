/* Operatoren für Prüfungen der Jahrgangsstufen 5–7: „Pfadi sagt“-Baustein oben in der Prüfung.
   Beim Fertigstellen sucht probe, welche Operatoren („Berechne“, „Begründe“ …) in den Aufgaben vorkommen (Katalog: PathFinder core/pfops.js),
   und erklärt genau diese in je einem kurzen Satz. Die Lehrkraft kann den Baustein in PathFinder ändern oder löschen:
   gelöscht bleibt gelöscht (doc.pfadiOps = 'aus'), von Hand geänderter Text bleibt stehen; sonst passt probe ihn beim
   nächsten Fertigstellen an die Aufgaben an. */

// Pfadi „Aha!“ – dieselbe Figur wie in PathFinder (core/pathfinder.js, FIGURES.pfadiAha)
const PFADI = PFADI_SRC();

import { findOps } from '../vendor/pathfinder/core/pfops.js'; // ein Katalog mit PathFinder (dort: Operatoren in Aufgaben fett)

/** Jahrgangsstufe aus dem Kursnamen („6b“ → 6), sonst 0 */
export const jgstOf = klasse => +(String(klasse || '').match(/^\s*(\d{1,2})/)?.[1] || 0);
export const braucht = e => !e?.oberstufe && [5, 6, 7].includes(jgstOf(e?.klasse));

const plain = h => String(h || '').replace(/data:[^"'\s)]+/g, ' ').replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&[a-z]+;/g, ' ');
const istOps = b => b?.auto === 'operatoren';

/** Text der Aufgaben (ohne den Pfadi-Baustein selbst, ohne ausgeblendete Bausteine) – jedes Textfeld als eigene Zeile */
function aufgabenText(doc) {
  const out = [], walk = v => { if (typeof v === 'string') { if (!/^(data:|https?:|blob:)/.test(v)) out.push(plain(v)); } else if (Array.isArray(v)) v.forEach(walk); else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) if (!/^(id|img|src|type|kind|k|ka|kb|app)$/.test(k)) walk(x); };
  for (const s of doc.stations || []) for (const b of s.blocks || []) if (!b.hide && !istOps(b) && !(b.type === 'info' && b.kind === 'figur')) walk(b);
  return out.join('\n');
}

/** Operatoren in der Reihenfolge ihres ersten Auftretens (Erkennung und Erklärungen: vendor/pathfinder/core/pfops.js) */
export const gefunden = (doc, fach = '') => findOps(aufgabenText(doc), fach);

const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
export const html = L => `<p><b>So sind die Arbeitsaufträge gemeint:</b></p><ul>${L.map(o => `<li><b>${esc(o.name)}:</b> ${esc(o.txt)}</li>`).join('')}</ul>`;

/** Pfadi-Baustein oben in der Prüfung anlegen, erneuern oder (ohne Operatoren) entfernen. Verändert doc; gibt doc zurück. */
export function pfadiOperatoren(doc, e) {
  if (!doc || !braucht(e) || doc.pfadiOps === 'aus') return doc;
  const st = doc.stations || []; if (!st.length) return doc;
  let alt = null; for (const s of st) { const i = (s.blocks || []).findIndex(istOps); if (i >= 0) { alt = { s, i }; break; } }
  if (!alt && doc.pfadiOps === 'an') { doc.pfadiOps = 'aus'; return doc; } // war schon einmal drin und wurde gelöscht: nicht wieder anlegen
  if (alt && alt.s.blocks[alt.i].html !== alt.s.blocks[alt.i].autoHtml) return doc; // von der Lehrkraft geändert: so lassen
  const L = gefunden(doc, e.fach);
  if (!L.length) { if (alt) alt.s.blocks.splice(alt.i, 1); return doc; }
  const h = html(L), b = { id: alt ? alt.s.blocks[alt.i].id : 'ops' + Math.random().toString(36).slice(2, 8), type: 'info', kind: 'figur', title: '', html: h, autoHtml: h, img: PFADI, name: 'Pfadi', auto: 'operatoren' };
  if (alt) alt.s.blocks[alt.i] = b; else (st[0].blocks = st[0].blocks || []).unshift(b);
  doc.pfadiOps = 'an';
  return doc;
}

function PFADI_SRC() { return 'data:image/svg+xml,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20viewBox%3D%220%200%20100%20100%22%3E%3Cellipse%20cx%3D%2246%22%20cy%3D%2288%22%20rx%3D%2226%22%20ry%3D%225%22%20fill%3D%22%23000%22%20opacity%3D%22.08%22%2F%3E%3Cpath%20d%3D%22M46%2026c21%200%2032%2015%2032%2033s-10%2028-32%2028-32-10-32-28%2011-33%2032-33z%22%20fill%3D%22%239B8AFB%22%20stroke%3D%22%233d2a73%22%20stroke-width%3D%223.5%22%2F%3E%3Cpath%20d%3D%22M30%2070c4%209%2028%209%2032%200%22%20fill%3D%22%23C9C0FF%22%20opacity%3D%22.7%22%2F%3E%3Cpath%20d%3D%22M30%2030q-4-9%202-12M60%2030q4-9-2-12%22%20fill%3D%22none%22%20stroke%3D%22%233d2a73%22%20stroke-width%3D%223.5%22%20stroke-linecap%3D%22round%22%2F%3E%3Ccircle%20cx%3D%2232%22%20cy%3D%2218%22%20r%3D%223.5%22%20fill%3D%22%23FFD54A%22%20stroke%3D%22%233d2a73%22%20stroke-width%3D%222.5%22%2F%3E%3Ccircle%20cx%3D%2258%22%20cy%3D%2218%22%20r%3D%223.5%22%20fill%3D%22%23FFD54A%22%20stroke%3D%22%233d2a73%22%20stroke-width%3D%222.5%22%2F%3E%3Cpath%20d%3D%22M29%2055q7-8%2014%200M49%2055q7-8%2014%200%22%20fill%3D%22none%22%20stroke%3D%22%233d2a73%22%20stroke-width%3D%223.5%22%20stroke-linecap%3D%22round%22%2F%3E%3Cpath%20d%3D%22M34%2064q12%2017%2024%200z%22%20fill%3D%22%236B2E5E%22%20stroke%3D%22%233d2a73%22%20stroke-width%3D%223%22%20stroke-linejoin%3D%22round%22%2F%3E%3Cellipse%20cx%3D%2225%22%20cy%3D%2264%22%20rx%3D%224.5%22%20ry%3D%222.8%22%20fill%3D%22%23F49AC1%22%2F%3E%3Cellipse%20cx%3D%2267%22%20cy%3D%2264%22%20rx%3D%224.5%22%20ry%3D%222.8%22%20fill%3D%22%23F49AC1%22%2F%3E%3Cg%20transform%3D%22translate%2882%2022%29%22%3E%3Cpath%20d%3D%22M0-16a12%2012%200%200%201%207%2022v4h-14v-4A12%2012%200%200%201%200-16z%22%20fill%3D%22%23FFF3A6%22%20stroke%3D%22%233d2a73%22%20stroke-width%3D%223%22%20stroke-linejoin%3D%22round%22%2F%3E%3Crect%20x%3D%22-6%22%20y%3D%2210%22%20width%3D%2212%22%20height%3D%225%22%20rx%3D%222%22%20fill%3D%22%23B9B4C7%22%20stroke%3D%22%233d2a73%22%20stroke-width%3D%222.5%22%2F%3E%3C%2Fg%3E%3Cpath%20d%3D%22M64%2010l-4-3M99%2020l-5%200M97%205l-4%203%22%20stroke%3D%22%23F4B731%22%20stroke-width%3D%223%22%20stroke-linecap%3D%22round%22%2F%3E%3C%2Fsvg%3E'; }
