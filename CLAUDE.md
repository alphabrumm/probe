# Hinweise für Claude

- **Zweige:** gearbeitet wird nur auf `main` (alle Sitzungen; keine eigenen Arbeitszweige auf `test` oder `live` pushen).
  `test` und `live` sind nur Spiegel: Testinstanz (coach.pandapy.de) = `git push origin main:test`, echte Seite = `git push origin main:live`.
  Vor dem Pushen `git pull --ff-only` – arbeitet eine andere Sitzung parallel, deren Stand übernehmen, nie mit `--force` überschreiben.
- **Prüfungsformat** (Aufgabenarten, Textformat, Bewertung) gehört pathfinder: `vendor/pathfinder/core/pftext.js`, `core/pfsplit.js`.
  Ändert sich daran etwas Relevantes, in pathfinder `node tools/doku.mjs` ausführen und dem Nutzer den aktualisierten
  Claude-Skill „probe-pruefung“ (`vendor/pathfinder/docs/skill/probe-pruefung/SKILL.md`) zum Speichern vorschlagen.
- Neue Datenbank-Migration (`intern/db.php`, `migrate_steps`): `DB_VERSION` erhöhen. Vor jedem Umbau sichert probe die Datenbank
  automatisch nach `data/sicherungen/`; Migrationen laufen in einer Transaktion.
- Untermodul aktualisieren: `git -C vendor/pathfinder fetch && git -C vendor/pathfinder checkout <commit>`, dann hier committen.
- FTP-Deploy = Push `main:live`, nur auf „Go FTP“. `data/` und `config.local.php` nie ins Paket oder überschreiben.
- Geschlossene Prüfungen nehmen keine Nachreichung übers Netz an; Schüler-Geräte bekommen nie Lösungen.
- Testinstanz: `git push origin main:test` (eigener Ordner `FTP_DIR_TEST`, eigene Datenbank). Neue Funktionen dort zeigen lassen, bevor `live`.
  Der Test-Deploy schreibt `config.deploy.php` (Programmier-Aufgaben öffnen die Test-Fassung von JPad auf GitHub Pages).
- **FlowPad in Prüfungen** lädt aus der Kopie `probe/flowpad/` (der Deploy baut sie aus dem FlowPad-Repo: live = Zweig `live`, test = `main`), weil das MDM
  in Prüfungen nur die Domain von probe freigibt. Sie läuft abgeschottet (sandbox, Ursprung „null“) und braucht `Access-Control-Allow-Origin: *`
  (`flowpad/.htaccess`). FlowPad-Korrekturen erreichen Prüfungen erst mit dem nächsten probe-Deploy. Bestehende Prüfungen behalten die Adresse von „Fertig“.
- Programmier-Aufgaben (Typ `app`, JPad …): Protokoll und Anbindung weiterer Apps in `vendor/pathfinder/docs/APP-AUFGABEN.md`.
- **JPad-Prüfungen laufen immer in probe** – mit der probe-Fassung von JPad (`probe.pandapy.de/jpad/`, Build `npm run build-jpad-pruefung`
  im JPad-Repo: nur eingerahmt, mit `?pfapp`, gleicher Ursprung, ohne Glühbirne/Cheat Sheet). Jede neue JPad-Prüfung und jede Änderung am
  Prüfungsprotokoll (JPad `App.ts`, `vendor/pathfinder/core/pfapp.js`, `pfsplit.js`) vorher damit testen: Startcode und Musterlösung jeder
  JPad-Aufgabe in dieser Fassung ausführen und mit `gradeExam` bewerten (Musterlösung = volle Punkte, Startcode = 0).
- **Coaching** (`app/coaching.js`, `app/cvorlagen.js`, `c.html`): Gesprächsnotizen und Fragebögen sind besonders schützenswert – nie im Klartext an den Server, nie an eine KI, nie automatisch löschen (nur Hinweis ab 15. Juli). Übergabe nur mit Einwilligung und nur Felder mit `w: true`.
- probe-App „Rechenweg“ (`apps/rechenweg.html`) wird erzeugt: nach Änderungen an `vendor/pathfinder/core/pfrwcore.js`/`pfrechenweg.js` (also auch nach dem Aktualisieren des Untermoduls) `node tools/build-rechenweg.mjs` ausführen und mitcommitten; Demo, Steckbrief und App-Rahmen stehen in `tools/build-rechenweg.mjs`.
- **Datenschutz-Landkarte** (`docs/DATENSCHUTZ-DATEN.md`, gleiche Fassung als Projekt-Doku `claude/probe-datenschutz-daten.md`, Ansicht als Artifact
  „probe · Datenschutz-Landkarte“): Bei jedem neuen oder umgebauten Feature prüfen, ob sich ändert, welche Personendaten im Klartext,
  pseudonym oder verschlüsselt (mit welchem Schlüssel, für wen) liegen. Den Nutzer **immer darauf hinweisen**, neuer Klartext-Personenbezug
  vorher absprechen; dann Datei, Projekt-Doku und Artifact aktualisieren. Keine Namenskopien von Lehrkräften in anderen Tabellen speichern.
- **Dunkelmodus:** Jede neue oder geänderte Oberfläche in probe und pathfinder im hellen UND dunklen Modus prüfen (Playwright mit `colorScheme: 'dark'`), bevor sie auf `test` geht – Schrift muss auf ihrem Hintergrund in beiden Modi lesbar sein.
- **Inbox** (`app/inbox.js`, pathfinder-App `inboxRun` in `app/unterricht-s.js`, Server `stamm_inbox`): In ein Päckchen darf **ausschließlich** ein Kopplungs-Code für einen Unterrichtskurs (`kursPaket`) oder – seit 14.12.2026 (Entscheidung des DSB) – der Hinweis auf eine freigegebene Auswertung (`auswertungPaket`: Titel, Datum, Ergebniscode, Ablauf; keine Note, kein Name) – nie Prüfungs-, Coaching-, Stammdaten-/Nachteilsausgleichs- oder Lehrkräfte-Schlüssel. Weitere Arten (z. B. Mitteilungen) nur nach ausdrücklicher Entscheidung. **Briefkasten** in pathfinder (`postAdd`/`postFields`, Briefkasten-PIN): Auswertungen liegen nur verschlossen auf dem Gerät (Schlüssel nur mit PIN; ohne PIN noch für den Geräteschlüssel), vor dem Öffnen nur Anzahl; 5 falsche PINs → 10 Minuten Pause, 10 → Briefkasten geleert. **Push** (v66, `intern/push.php`, `play-sw.js`): Text fest „pathfinder hat Post!“, nur bei Auswertungen (`ring`), Zieladressen nur Apple/Google/Mozilla/Microsoft; nach Änderungen `node tools/test-push.mjs`. Nach jeder Änderung an diesen Stellen `node tools/test-inbox.mjs` ausführen; der Einwurf läuft ohne Sitzung (kein Absender in der Datenbank). Jahrgang 5–7 (geteilte iPads) bekommt keine Geräteschlüssel.
- **Leih-iPads** (Kurs-Schalter `classes.leih`; pathfinder-App `LEIH`, `leihEnd`, `leihWipe` in `app/unterricht-s.js`; Server `leih_why`, `leih_sweep` in `api.php`): Auf dem iPad darf nichts bleiben – Kopplung, Stände und App-Speicher nur im Speicher der Sitzung (`probe-unterricht-leih-<id>`), nie in `probe-unterricht`. Abmelden nach 15 Minuten ohne Eingabe, 100 Minuten, Ende der Einheit, „Fertig“. Namen gehen nur verschlüsselt (Lehrkraft) und als Kennzeichen (HMAC mit dem Kursschlüssel) an den Server. Nach Änderungen den Ablauf (Anmelden, Abmelden, Wiederanmelden mit gleichem Namen, Vertipper, „Fertig“, Ende der Einheit) mit Playwright im hellen und dunklen Modus durchspielen.
- **Projekt-Sicherung** (`intern/proj.php`, eigene Datei `data/projekte.sqlite`; pathfinder-App `projSync` in `app/unterricht-s.js`): eigene Projekte der Kinder aus JPad, QPad, FlowPad, HyperPad und wEOS, nur verschlüsselt mit dem Kursschlüssel (nie Klartext, auch kein Titel), höchstens 400 KB je Projekt, nur die neueste Fassung. Keine Ansicht für Lehrkräfte bauen (sie sehen Projekte nur über „Teilen“). Weitere Apps nur nach Absprache in `PROJ_APPS` (Server und pathfinder-App) aufnehmen. Admin sieht nur Summen je App (`proj_usage`).
- **Prüfungsablauf-Dokument** (Claude-Doc „probe · So laufen Prüfungen ab“, https://claude.ai/artifact/Jxvj7EwRcfuQb99RzVUiVp, Doc-ID 917a5fd7-fb86-4810-8e1c-f453c4c9a3e3): Ändert sich technisch oder im Ablauf etwas an Prüfungen
  (Vorbereitung, Durchführung, Auswertung, individuelle Challenges, Freigabe, Respizienz, Archiv, Schülersicht, Speicherorte/Tabellen/Schlüssel/Status),
  das Dokument im selben Arbeitsgang mit den Docs-Werkzeugen aktualisieren (Wunsch des Nutzers). Fehlen die Docs-Werkzeuge, den Nutzer darauf hinweisen.
