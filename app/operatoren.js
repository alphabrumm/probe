/* Operatoren für Prüfungen der Jahrgangsstufen 5–7: „Pfadi sagt“-Baustein oben in der Prüfung.
   Beim Fertigstellen sucht probe, welche Operatoren („Berechne“, „Begründe“ …) in den Aufgaben vorkommen,
   und erklärt genau diese in je einem kurzen Satz. Die Lehrkraft kann den Baustein in PathFinder ändern oder löschen:
   gelöscht bleibt gelöscht (doc.pfadiOps = 'aus'), von Hand geänderter Text bleibt stehen; sonst passt probe ihn beim
   nächsten Fertigstellen an die Aufgaben an. */

// Pfadi „Aha!“ – dieselbe Figur wie in PathFinder (core/pathfinder.js, FIGURES.pfadiAha)
const PFADI = PFADI_SRC();

/** [Anzeige, Erkennung (klein geschrieben, ohne HTML), Erklärung, { Fach-Stichwort: eigene Erklärung }] */
const OPS = [
  ['Nenne', /\bnenne\b/, 'Zähle auf, ohne zu erklären – Stichworte reichen.'],
  ['Gib an', /\bgib\b[^.!?]*\ban\b/, 'Schreib das Gesuchte kurz hin, ohne Begründung.'],
  ['Beschreibe', /\bbeschreibe\b/, 'Sag genau und geordnet in eigenen Worten, was du siehst oder was passiert – noch ohne zu erklären, warum.',
    { physik: 'Sag genau in eigenen Worten, was du siehst oder beobachtest – noch ohne zu erklären, warum.', chemie: 'Sag genau in eigenen Worten, was du siehst oder beobachtest – noch ohne zu erklären, warum.' }],
  ['Erkläre', /\berkläre\b/, 'Mach verständlich, wie oder warum etwas so ist – mit Regeln, Gesetzen oder Ursachen.'],
  ['Erläutere', /\berläutere\b/, 'Erkläre ausführlich und mit einem Beispiel.'],
  ['Begründe', /\bbegründe\b/, 'Schreib, warum etwas so ist oder stimmt – mit „weil …“.'],
  ['Vergleiche', /\bvergleiche\b/, 'Stell Gemeinsamkeiten und Unterschiede gegenüber.'],
  ['Berechne', /\bberechne\b/, 'Rechne mit einem Rechenweg, den man nachvollziehen kann, und schreib das Ergebnis mit Einheit.',
    { mathe: 'Rechne mit einem Rechenweg, den man nachvollziehen kann, und schreib das Ergebnis deutlich hin.' }],
  ['Bestimme', /\bbestimme\b/, 'Finde das Ergebnis auf einem Weg deiner Wahl (rechnen, ablesen, zeichnen) und schreib den Weg auf.'],
  ['Ermittle', /\bermittle\b/, 'Finde das Ergebnis auf einem Weg deiner Wahl und schreib den Weg auf.'],
  ['Löse', /\blöse\b/, 'Finde die Lösung und schreib den Lösungsweg auf.'],
  ['Schätze', /\bschätze\b/, 'Gib einen ungefähren Wert an, ohne genau zu rechnen.'],
  ['Überprüfe', /\b(über)?prüfe\b/, 'Schau nach, ob etwas stimmt, und schreib auf, wie du das herausgefunden hast.'],
  ['Zeichne', /\bzeichne\b/, 'Zeichne sauber und genau, gerade Linien mit Lineal oder Geodreieck.'],
  ['Skizziere', /\bskizziere\b/, 'Zeichne nur das Wichtigste, vereinfacht und übersichtlich.'],
  ['Konstruiere', /\bkonstruiere\b/, 'Zeichne ganz genau mit Zirkel und Geodreieck, Schritt für Schritt.'],
  ['Beschrifte', /\bbeschrifte\b/, 'Schreib die passenden Fachbegriffe an die Teile der Abbildung.'],
  ['Ordne zu', /\bordne\b[^.!?]*\bzu\b/, 'Bring zusammen, was zusammengehört.'],
  ['Ergänze', /\bergänze\b|\bvervollständige\b/, 'Füll die Lücken oder fehlenden Teile passend aus.'],
  ['Stelle dar', /\bstelle?\b[^.!?]*\bdar\b/, 'Zeig einen Zusammenhang geordnet, z. B. als Text, Tabelle, Skizze oder Diagramm.'],
  ['Werte aus', /\bwerte\b[^.!?]*\baus\b/, 'Lies aus Messwerten, Tabelle oder Diagramm heraus, was sie zeigen, und fasse es zusammen.'],
  ['Fasse zusammen', /\bfasse?\b[^.!?]*\bzusammen\b/, 'Gib das Wichtigste kurz und in eigenen Worten wieder.'],
  ['Arbeite heraus', /\barbeite\b[^.!?]*\bheraus\b/, 'Such im Material die passenden Aussagen und gib sie in eigenen Worten wieder.'],
  ['Ordne ein', /\bordne\b[^.!?]*\bein\b/, 'Zeig, wohin etwas gehört, z. B. in eine Zeit oder einen größeren Zusammenhang.'],
  ['Belege', /\bbelege\b/, 'Zeig mit einer Textstelle (Zeile) oder einem Beispiel, dass deine Aussage stimmt.'],
  ['Untersuche', /\buntersuche\b/, 'Schau genau nach, worauf die Aufgabe dich hinweist, und schreib auf, was du findest.'],
  ['Deute', /\bdeute\b|\binterpretiere\b/, 'Erkläre, was etwas bedeutet.'],
  ['Beurteile', /\bbeurteile\b/, 'Prüfe eine Aussage und sag mit Gründen, ob sie stimmt.'],
  ['Bewerte', /\bbewerte\b/, 'Sag deine eigene Meinung und begründe sie.'],
  ['Nimm Stellung', /\bnimm\b[^.!?]*\bstellung\b/, 'Sag deine Meinung und begründe sie.'],
  ['Formuliere', /\bformuliere\b/, 'Schreib es in eigenen Worten als ganzen Satz.'],
  ['Übersetze', /\bübersetze\b/, 'Gib den Text genau und in gutem Deutsch wieder.'],
  ['Markiere', /\bmarkiere\b|\bunterstreiche\b/, 'Heb die passenden Stellen deutlich hervor.'],
];

/** Jahrgangsstufe aus dem Kursnamen („6b“ → 6), sonst 0 */
export const jgstOf = klasse => +(String(klasse || '').match(/^\s*(\d{1,2})/)?.[1] || 0);
export const braucht = e => !e?.oberstufe && [5, 6, 7].includes(jgstOf(e?.klasse));

const plain = h => String(h || '').replace(/data:[^"'\s)]+/g, ' ').replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&[a-z]+;/g, ' ');
const istOps = b => b?.auto === 'operatoren';

/** Text der Aufgaben (ohne den Pfadi-Baustein selbst, ohne ausgeblendete Bausteine) */
function aufgabenText(doc) {
  const out = [];
  for (const s of doc.stations || []) for (const b of s.blocks || []) {
    if (b.hide || istOps(b) || (b.type === 'info' && b.kind === 'figur')) continue;
    out.push(plain(JSON.stringify({ ...b, img: undefined, src: undefined })).replace(/\\n|\\"/g, ' '));
  }
  return out.join(' \n ').toLowerCase();
}

// \b kennt in JavaScript keine Umlaute („übersetze“) – Wortgrenzen deshalb über Buchstaben-Klassen (Imperativ Singular: Aufgaben duzen in 5–7)
const B = '(?:(?<=[\\p{L}\\d])(?![\\p{L}\\d])|(?<![\\p{L}\\d])(?=[\\p{L}\\d]))';
const RX = OPS.map(o => new RegExp(o[1].source.replaceAll('\\b', B), 'u'));

/** Operatoren in der Reihenfolge ihres ersten Auftretens */
export function gefunden(doc, fach = '') {
  const t = aufgabenText(doc), f = String(fach).toLowerCase();
  return OPS.map(([name, , txt, fx], i) => {
    const m = RX[i].exec(t); if (!m) return null;
    const eigen = fx && Object.entries(fx).find(([k]) => f.includes(k) || (k === 'mathe' && f.includes('mathematik')));
    return { name, txt: eigen ? eigen[1] : txt, at: m.index };
  }).filter(Boolean).sort((a, b) => a.at - b.at);
}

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
