/* Operatoren für Prüfungen der Jahrgangsstufen 5–10: „Pfadi sagt“-Baustein oben in der Prüfung.
   Katalog, Erkennung und Baustein: vendor/pathfinder/core/pfops.js (pfadiOps). PathFinder fügt ihn schon beim Öffnen bzw.
   nach dem Generieren ein (probe gibt opsPfadi mit); beim Fertigstellen gleicht probe ihn noch einmal mit den Aufgaben ab.
   Gelöscht bleibt gelöscht, von Hand geänderter Text bleibt stehen. */
import { findOps, taskText, opsHtml, pfadiOps } from '../vendor/pathfinder/core/pfops.js';

// Pfadi „Aha!“ – dieselbe Figur wie in PathFinder (core/pathfinder.js, FIGURES.pfadiAha)
const PFADI = 'data:image/svg+xml,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20viewBox%3D%220%200%20100%20100%22%3E%3Cellipse%20cx%3D%2246%22%20cy%3D%2288%22%20rx%3D%2226%22%20ry%3D%225%22%20fill%3D%22%23000%22%20opacity%3D%22.08%22%2F%3E%3Cpath%20d%3D%22M46%2026c21%200%2032%2015%2032%2033s-10%2028-32%2028-32-10-32-28%2011-33%2032-33z%22%20fill%3D%22%239B8AFB%22%20stroke%3D%22%233d2a73%22%20stroke-width%3D%223.5%22%2F%3E%3Cpath%20d%3D%22M30%2070c4%209%2028%209%2032%200%22%20fill%3D%22%23C9C0FF%22%20opacity%3D%22.7%22%2F%3E%3Cpath%20d%3D%22M30%2030q-4-9%202-12M60%2030q4-9-2-12%22%20fill%3D%22none%22%20stroke%3D%22%233d2a73%22%20stroke-width%3D%223.5%22%20stroke-linecap%3D%22round%22%2F%3E%3Ccircle%20cx%3D%2232%22%20cy%3D%2218%22%20r%3D%223.5%22%20fill%3D%22%23FFD54A%22%20stroke%3D%22%233d2a73%22%20stroke-width%3D%222.5%22%2F%3E%3Ccircle%20cx%3D%2258%22%20cy%3D%2218%22%20r%3D%223.5%22%20fill%3D%22%23FFD54A%22%20stroke%3D%22%233d2a73%22%20stroke-width%3D%222.5%22%2F%3E%3Cpath%20d%3D%22M29%2055q7-8%2014%200M49%2055q7-8%2014%200%22%20fill%3D%22none%22%20stroke%3D%22%233d2a73%22%20stroke-width%3D%223.5%22%20stroke-linecap%3D%22round%22%2F%3E%3Cpath%20d%3D%22M34%2064q12%2017%2024%200z%22%20fill%3D%22%236B2E5E%22%20stroke%3D%22%233d2a73%22%20stroke-width%3D%223%22%20stroke-linejoin%3D%22round%22%2F%3E%3Cellipse%20cx%3D%2225%22%20cy%3D%2264%22%20rx%3D%224.5%22%20ry%3D%222.8%22%20fill%3D%22%23F49AC1%22%2F%3E%3Cellipse%20cx%3D%2267%22%20cy%3D%2264%22%20rx%3D%224.5%22%20ry%3D%222.8%22%20fill%3D%22%23F49AC1%22%2F%3E%3Cg%20transform%3D%22translate%2882%2022%29%22%3E%3Cpath%20d%3D%22M0-16a12%2012%200%200%201%207%2022v4h-14v-4A12%2012%200%200%201%200-16z%22%20fill%3D%22%23FFF3A6%22%20stroke%3D%22%233d2a73%22%20stroke-width%3D%223%22%20stroke-linejoin%3D%22round%22%2F%3E%3Crect%20x%3D%22-6%22%20y%3D%2210%22%20width%3D%2212%22%20height%3D%225%22%20rx%3D%222%22%20fill%3D%22%23B9B4C7%22%20stroke%3D%22%233d2a73%22%20stroke-width%3D%222.5%22%2F%3E%3C%2Fg%3E%3Cpath%20d%3D%22M64%2010l-4-3M99%2020l-5%200M97%205l-4%203%22%20stroke%3D%22%23F4B731%22%20stroke-width%3D%223%22%20stroke-linecap%3D%22round%22%2F%3E%3C%2Fsvg%3E';

/** Jahrgangsstufe aus dem Kursnamen („6b“ → 6), sonst 0 */
export const jgstOf = klasse => +(String(klasse || '').match(/^\s*(\d{1,2})/)?.[1] || 0);
/** Jgst. 5–10 (nicht Oberstufe) */
export const braucht = e => !e?.oberstufe && jgstOf(e?.klasse) >= 5 && jgstOf(e?.klasse) <= 10;
export const gefunden = (doc, fach = '') => findOps(taskText(doc), fach);
export const html = opsHtml;

/** Baustein anlegen, erneuern oder entfernen (nur Jgst. 5–10). Verändert doc; gibt doc zurück. */
export function pfadiOperatoren(doc, e) { if (doc && braucht(e)) pfadiOps(doc, { fach: e.fach || '', img: PFADI }); return doc; }
