# Testumgebung für probe

Startet das echte Webspace-Paket (`tools/paket.py`) auf dem eigenen Rechner, mit leerer Datenbank und erfundenen Namen.
`data/`, `config.local.php`, die Testinstanz und die echte Seite werden nie berührt. Fremde Adressen sind im Browser gesperrt.
Der Ordner `tests/` kommt nicht ins Paket und damit nie auf den Webspace.

**Voraussetzungen:** PHP 8.3 mit SQLite, Node ab 22, Python 3, `git submodule update --init`.
Für die Browser-Tests einmalig `npm install --no-save playwright && npx playwright install chromium`
(anderer Chromium: Umgebungsvariable `PROBE_CHROMIUM=/pfad/zu/chromium`).

## Benutzen

| Befehl | Zweck |
|---|---|
| `node tests/start.mjs` | probe mit Beispielkonten zum Selbst-Ausprobieren; zeigt Adressen und Passwörter |
| `node --test --test-concurrency=2 "tests/*.test.mjs"` | alle Tests |
| `node --test tests/api.test.mjs` | nur eine Datei |
| `node --test --test-name-pattern="Leih" tests/unterricht.test.mjs` | nur ein Test |
| `PROBE_DUNKEL=1 node --test tests/rundgang.test.mjs` | Rundgang im dunklen Modus |
| `PROBE_NUR='#/uk' node --test tests/rundgang.test.mjs` | Rundgang nur auf Adressen, die so beginnen |

## Was geprüft wird

| Datei | Inhalt | Neue Funktionen automatisch dabei? |
|---|---|---|
| `api.test.mjs` | jede Aktion aus `api.php` mit elf Arten kaputter Eingaben: nie ein Serverfehler, nie eine PHP-Warnung | ja, jede neue `case '…'` |
| `rechte.test.mjs` | fremde Lehrkraft und Unbekannte rufen jede Aktion mit den Nummern eines anderen Kontos auf: nichts ändert sich, nichts wird geliefert | ja; Inhalt neuer Tabellen in `lib/bestand.mjs` ergänzen |
| `rundgang.test.mjs` | öffnet alle verlinkten Seiten, drückt jeden Knopf, meldet Ausnahmen, Serverfehler, zu blasse Schrift, zu breite Seiten | ja, sobald die Seite verlinkt ist |
| `pruefung.test.mjs` | Prüfung mit 1 und mit 30 Kindern, Browser hell und dunkel, keine Lösungen auf Schülergeräten, kein Klartext in der Datenbank | nein |
| `unterricht.test.mjs` | Koppeln, Arbeiten ohne Netz, Leih-iPad, Lernplan, Coaching-Fragebogen | nein |
| `admin.test.mjs` | Löschen am Schuljahresende, Stilllegen, Startpasswort und Wiederherstellungscode | nein |
| `paket.test.mjs` | fehlt eine Seite oder ein Modul im Paket, ist etwas Gesperrtes erreichbar | ja |

Die Werkzeuge `tools/test-*.mjs` und `tools/lasttest.mjs` bleiben daneben gültig.

## Eine neue Funktion testen

```js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { starte } from './lib/umgebung.mjs';
import * as T from './lib/konto.mjs';
import * as W from './lib/browser.mjs';

test('neue Funktion', async () => {
  const U = await starte(), A = await T.admin(U), L = await T.lehrkraft(A, 'Brm'), kurs = await T.kurs(L);
  await L.api('meine_aktion', { id: kurs });                 // wie der Browser, mit echter Verschlüsselung
  const B = await W.browser(), p = await W.geraet(B, U, { ipad: true, dunkel: true });
  await W.anmelden(p, U, L); await W.gehe(p, '#/meine-seite');
  assert.deepEqual(await W.sichtpruefung(p), []);            // Kontrast und Überlauf
  assert.deepEqual(p.meldungen, []);                         // Ausnahmen, Serverfehler, fehlende Dateien
  await B.close(); assert.deepEqual(U.fehler(), []); U.stop(); // PHP-Meldungen
});
```

Drei Fragen lohnen sich bei jeder Funktion, die etwas speichert:
**Was passiert ohne Netz** (`p.ctx.setOffline(true)`), **was auf zwei Geräten gleichzeitig, und was bleibt danach auf dem Gerät** (`localStorage`, `sessionStorage`, `indexedDB`)?

Bekannte Fehler stehen als `todo` im Test oder in den Listen `BEKANNT`. Nach der Korrektur dort streichen, dann passt der Test auf, dass sie nicht wiederkommen.
