// probe – Testumgebung zum Ausprobieren: node tests/start.mjs [Port]   (Ende mit Strg+C, danach ist alles gelöscht)
// Startet probe mit erfundenen Konten und Inhalten und zeigt die Adressen für Lehrkraft und Schülergeräte.
import { starte } from './lib/umgebung.mjs';
import * as T from './lib/konto.mjs';
import * as B from './lib/bestand.mjs';

const U = await starte({ port: +process.argv[2] || 0 }), A = await T.admin(U), L = await T.lehrkraft(A, 'Brm'), F = await T.lehrkraft(A, 'Fre', { faecher: ['Physik', 'Mathematik'], is_berater: 1 });
const b = await B.bestand(L), p = await T.pruefung(L, b.kurs), e = await T.starten(L, p.id), t = await B.tafel(L, b.kurs, b.k), q = await B.qr(L, b.kurs, b.k, T.KLASSE[1]), s = await B.qr(L, b.sol.id, b.sol.k, T.KLASSE[1]);
console.log(`
probe läuft: ${U.url}

Anmelden             Kürzel / Passwort
  Admin              admin / ${A.pw}
  Lehrkraft (Daten)  Brm / ${L.pw}
  Lehrkraft (leer)   Fre / ${F.pw}   (auch Schulberatung)

Kinder (jeweils in einem privaten Fenster öffnen)
  Prüfung            ${U.url}s.html?c=${e.code}#k=${p.k}   PIN ${e.pin}, Name z. B. Anna Alm
  Unterricht, Berti  ${U.url}${q.adresse}
  Lernplan, Berti    ${U.url}${s.adresse}
  Tafel-Code         ${U.url}${t.adresse}   PIN ${t.pin}
  Coaching-Bogen     ${U.url}c.html?c=${b.ccode}#p=${B.b64({ v: 'Anna', n: 'Alm', t: b.kids[0].t })}

Datenbank: ${U.daten}/probe.sqlite   PHP-Meldungen: ${U.dir}/php.log
Ende mit Strg+C – danach ist alles gelöscht.`);
for (const x of ['SIGINT', 'SIGTERM']) process.on(x, () => { U.stop(); process.exit(); });
setInterval(() => { const f = U.fehler(); if (f.length > (globalThis.nF || 0)) { console.log(f.slice(globalThis.nF || 0).join('\n')); globalThis.nF = f.length; } }, 2000);
