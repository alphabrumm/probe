// probe – Wertung je Prüfling: „nicht gewertet“ (fiktive Leistung, zählt in keiner Statistik) oder „Täuschungsversuch“ (Note 6 bzw. 0 Punkte, zählt).
// Steht verschlüsselt in der Bewertung: g.wert[pid] = { s: 'nicht' | 'taeusch', grund }; dazu g.gfb[pid] (Gesamtfeedback, sieht der Schüler)
// und g.lnotiz (Notiz für Lehrkraft und Respizienz, sieht der Schüler nie).

export const GRUENDE = ['Übung (freiwillige Teilnahme)', 'krank abgebrochen', 'technische Störung', 'schreibt nach', 'Testschüler'];

/** Wertung an die Ergebnisse hängen: x.w, x.counts; Täuschungsversuch setzt die Note */
export function applyWert(RS, g, skala) {
  for (const x of RS) {
    const w = g?.wert?.[x.p.id];
    x.w = w && (w.s === 'nicht' || w.s === 'taeusch') ? w : null;
    if (x.w?.s === 'taeusch') x.note = skala === 'punkte' ? 0 : 6;
    x.counts = x.w?.s !== 'nicht';
  }
  return RS;
}
/** Reihenfolge der Listen: erst alle gewerteten, darunter die nicht gewerteten (je in der bisherigen Reihenfolge) */
export const byWert = RS => [...RS.filter(x => x.counts !== false), ...RS.filter(x => x.counts === false)];
/** nur, was in Verteilung, Durchschnitt und Teilnehmerzahl zählt */
export const counted = RS => RS.filter(x => x.counts !== false);

/** kurzer Vermerk für Tabellen und Protokoll */
export function wertText(x, skala) {
  if (!x.w) return '';
  if (x.w.s === 'taeusch') return 'Täuschungsversuch';
  return `nicht gewertet${x.w.grund ? ` (${x.w.grund})` : ''} – fiktive Leistung ${skala === 'punkte' ? `${x.note} Punkte` : `Note ${x.note}`}`;
}
export function wertChip(x, esc) {
  if (!x.w) return '';
  return x.w.s === 'taeusch' ? ' <span class="chip bad">Täuschungsversuch</span>'
    : ` <span class="chip" title="${esc(x.w.grund || '')}">nicht gewertet${x.w.grund ? ': ' + esc(x.w.grund) : ''}</span>`;
}
/** Note in Tabellen: nicht gewertet in Klammern (fiktive Leistung) */
export const noteCell = x => x.w?.s === 'nicht' ? `<span class="help" title="fiktive Leistung – zählt nicht">(${x.note})</span>` : `<b>${x.note}</b>`;
