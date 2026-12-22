# probe – digitale Prüfungen

probe ist eine leichtgewichtige Prüfungsplattform für das iPad im Klassenzimmer. Prüfungen entstehen mit
[pathfinder](https://github.com/alphabrumm/pathfinder) (als Untermodul in `vendor/pathfinder` eingebunden), Schüler brauchen
kein Konto. Läuft auf normalem Webspace mit PHP und SQLite.

> Der Name: Eine *probe* ist eine Raumsonde – und in Bayern heißt der Leistungsnachweis „probe“.

## Stand: Phase 1–5

* **Einrichtung:** Beim allerersten Aufruf legst du das Admin-Konto an.
* **Admin:** Lehrkräfte (Nutzername = Login, Startpasswort, Admin, Fachleitung), Fachschaften mit ihren Fächern, Fächerliste
  (vorbelegt nach LehrplanPLUS Gymnasium Bayern), Schuljahresende (Jahresarchiv; Prüfungen, Coachings,
  Gesprächsnotizen und Kurse je Schuljahr getrennt löschen – nie Lernpakete und Auswertungen der Schulberatung), Sicherheitscheck.
  Konten werden stillgelegt (alles bleibt) und erst danach auf Wunsch endgültig gelöscht. Oberfläche: `app/admin.js`.
* **Modul „Klassen“** (`app/kmodul.js`): Klassen entstehen nur hier – Name, Fach, Namensliste, Häkchen „Oberstufenkurs“ (eigene Rubrik,
  neue Prüfungen mit Notenpunkten). Klassen gleichen Namens (8a Physik, 8a Mathe) stehen in einer Zeile, mit Prüfungen, Unterrichtseinheiten und
  dem Coaching der Klasse. Namen einlesen (Datei oder „Namen aus anderen Klassen übernehmen“) ergänzt die Liste – alle oder ausgewählte, mehrere
  Listen nacheinander für Mischklassen; ebenso bei Coaching und der Klassenliste einer Prüfung. Prüfungen wählen ihre Klasse aus einer Liste; ohne
  Klasse verweisen Prüfungen und Unterricht auf „Klassen“. Beim ersten Login erklärt ein **Willkommensdialog** den Aufbau (Nutzermenü → 👋 Einführung).
* **Lehrkraft:** erstes Anmelden mit Startpasswort → eigenes Passwort und Wiederherstellungscode. Übersicht
  Schuljahr → Klassen → Prüfungen. Neue Prüfung mit Klasse, Fach, Datum, Art (Schulaufgabe, Kurzarbeit, AKL, Übungsprüfung),
  Bearbeitungszeit, Teilnehmerzahl, Einlass-PIN, Notenskala. Inhalt mit dem eingebetteten pathfinder (mit KI, leer oder als
  fertige Prüfung laden – Text einer externen KI oder gesicherte `.probe.json`; „Diese Prüfung sichern“ im „…“-Menü). Klassenliste als CSV oder zum Einfügen.
* **Durchführung:** QR-Code und PIN (auch für den Beamer), Live-Liste mit Klassenliste, Zeit für alle oder einzelne verlängern,
  automatische Abgabe abschaltbar, Schließen/Beenden, Notfall-Abgabe per Datei.
* **Auswertung:** Notenschlüssel per Regler, Freitext bewerten, Antworten akzeptieren, Aufgaben streichen, Ergebnisseiten
  mit Ergebniscode veröffentlichen, Kommentare der Schüler.
  * **⇩ Prüfung laden:** Dialog „nur die Prüfungsvorlage, keine Schülerergebnisse“, dann die Prüfung mit Lösungen als .json (wie „Prüfungsdatei für probe“ in pathfinder) – z. B. als
    Nachschrift über „Prüfungsdatei laden“ in einer neuen Prüfung.
  * **Prüfungsprotokoll (PDF):** Übersicht, dann die **Prüfung mit Musterlösung** (Text, Bilder als JPEG, Lösungen grün), dann je Prüfling
    eine Seite. Bilder bettet `pdf.js` ein (`toJpeg`, `image()`); das Protokoll entsteht deshalb asynchron.
  * **„👁 Prüfung ansehen“ auf der Ergebnisseite:** Beim Veröffentlichen wird die Prüfung (mit Musterlösung) einmal mit einem zufälligen
    Schlüssel verschlüsselt (`exams.pubdoc_enc`, DB v20); der Schlüssel steht in jedem Ergebnisbericht (`dk`). Die Schüler öffnen sie
    schreibgeschützt in pathfinder: „Mit Lösungen“ und Vorschau zum selbst Ausprobieren, ohne Export, Dokumente oder KI. `r_doc` liefert
    sie nur zu einem gültigen Ergebniscode; beim Zurückziehen der Veröffentlichung bzw. nach Ablauf wird sie gelöscht.
* **Archivierung** (`app/archiv.js`, `app/zip.js`, DB v21):
  * **📦 Archivieren** (Auswertung) bzw. **📦 Schuljahr archivieren** (Übersicht): Archiv-Datei je Prüfung (`<Klasse>_<Fach>_<Art>_<Datum>_<Login>.probe-archiv.json`,
    mehrere als ZIP) mit Aufgaben, Lösungsschlüssel, Klassenliste, Abgaben (Namen, Antworten, Fotos), Bewertung und Kommentaren – verschlüsselt für die
    Lehrkraft und den Schul-Wiederherstellungsschlüssel (Hinweis vor jedem Export). Eine Kopie geht verschlüsselt an den Server (`exams.archive_enc`).
  * **Punkte:** grün = archiviert und die Bewertung seither unverändert (Prüfsumme `grading_hash` = `archived_hash`), rot = noch nicht bzw. seither
    geändert. **Brille:** grau = in Respizienz, orange = Rückfrage, grün = respiziert.
  * **📂 Prüfung einlesen:** Archiv (.json oder .zip, auch das Jahresarchiv) öffnen – mit eigenem Schlüssel oder der Schul-Passphrase – und Prüfungen
    als neue, beendete Prüfungen mit Abgaben und Noten anlegen (`exam_restore`; Teilnehmer-Nummern in der Bewertung werden umgeschrieben).
  * **Admin → Schuljahresende → Jahresarchiv:** ZIP aller beendeten Prüfungen eines Schuljahres, Ordner je Fachschaft („ohne Fachschaft“). Archivierte
    Prüfungen kommen als Archiv-Kopie (Lehrkraft + Schul-Passphrase), nicht archivierte als `…_NICHT-ARCHIVIERT.probe-roh.json` (nur für die Lehrkraft
    lesbar, ebenfalls einlesbar). Der Admin sieht nur die Dateinamen.
  * **Respizienz → 📊 Statistik** (Fachleitung): „Prüfungen der Fachschaft“ – alle veröffentlichten Prüfungen des Schuljahres nach Lehrkraft (Klasse, Fach,
    Art, Datum) mit rotem/grünem Punkt, ohne Inhalte und Ergebnisse (`fl_stats` liest nur Rahmendaten).
* **KI-gestützte Korrektur** (`app/ki.js`): ein Knopf „KI-Korrektur“ öffnet einen Assistenten in drei Schritten –
  1. Aufgaben wählen (empfohlen: wo getippt oder geschrieben wird; reine Auswahlaufgaben ausgegraut; gemerkt in `g.kiSel`) und
  Export erstellen, 2. Datei laden oder Text kopieren und in einer KI (z. B. ByLKI, Claude) abschicken, 3. Antwort der KI
  einfügen (auch viele einzelne JSON-Schnipsel; direkt erreichbar, wenn man später mit der Antwort zurückkommt). Der Export
  enthält nur die gewählten Aufgaben im pathfinder-Textformat (mit Lösungen, Erwartungshorizont und Material davor), eine
  Anleitung für die KI und die Antworten aller Schüler – ohne Namen, je Schüler eine Korrektur-Kennung `S-XXXXXX` (aus dem
  Ergebniscode abgeleitet, nicht umkehrbar). Vorschläge liegen in der verschlüsselten Bewertung (`g.ki`), pink mit KI-Sternen
  je Aufgabe; übernehmen oder ablehnen.
* **Bewerten je Schüler:** ‹ Vorheriger / Nächster › im Dialogkopf (speichert beim Wechseln); Schalter „Nur offene
  KI-Vorschläge“ (nur wenn KI-Vorschläge eingelesen sind, standardmäßig an); Code-Antworten mit Syntax-Highlighting
  (`app/hl.js`: Java für JPad, SQL für QPad) und Programmlauf als eigener Kasten; neben der Note ▲/▼, wenn ein halber Punkt
  die Note ändern würde (nur Ansicht, nicht in CSV, Protokoll oder Ergebnisseite).
* **Persönliche QR-Codes** (`app/pqr.js`, Spalte `exams.pqr`): Schalter in „Durchführung“ (braucht die Klassenliste).
  „QR-Codes generieren“ ergänzt je Schüler:in einen zufälligen Schlüssel und den Zugangscode zur Auswertung (verschlüsselt in
  der Klassenliste) und vergibt den Prüfungscode schon vor dem Start; das PDF hat je Schüler:in ein A4-Blatt mit Name, Prüfung,
  Datum, Zugangscode, QR-Code und Karopapier (5 mm) als Schmierblatt. Der QR-Code enthält `s.html?c=<Code>#p=…` – der Teil
  nach `#` (Name, Schlüssel, Zugangscode) geht nie an den Server. Anmeldung dann ohne Namenseingabe (PIN bleibt), Zuordnung
  über den Schlüssel; nach dem Start zeigt die Live-Ansicht statt des QR-Codes „Scanne jetzt deinen persönlichen QR-Code“
  (gemeinsamer QR-Code auf Wunsch für vergessene Blätter). Vor dem Start gescannt: Name und „nicht geöffnet“, später nur neu laden.
* **Namen:** Anmeldungen werden der Klassenliste zugeordnet (`app/names.js`) – auch mit Rufnamen („Max“ für „Maximilian Antony“),
  einem Teil eines Doppelnamens, Kurzformen („Basti“), Tippfehlern oder vertauschtem Vor- und Nachnamen. In der Auswertung
  steht der Name aus der Klassenliste (auch in Notenliste, Protokoll, Ergebnisseite); die Lehrkraft kann von Hand zuordnen und
  doppelte Anmeldungen zusammenführen (fehlende Antworten kommen aus der zweiten Anmeldung). Das steht nur in der verschlüsselten
  Bewertung und lässt sich jederzeit wieder trennen; die Abgaben selbst bleiben unverändert.
* **Respizienz:** Die Lehrkraft reicht die korrigierte Prüfung bei der Fachleitung ihrer Fachschaft ein (nur wenn es dort eine
  Fachleitung mit eingerichtetem Konto gibt). Das Paket – Prüfung mit Lösungen, Antworten, Bewertung, Klarnamen – wird für jede
  Fachleitung einzeln verschlüsselt. Die Fachleitung sieht unter „Respizienz“ Verteilung, Notenschlüssel, Ergebnisse und jede
  Antwort, kann die Prüfung ansehen, drucken, als Prüfungsprotokoll (PDF) ausgeben und **Notizen** ergänzen (intern oder für die
  Lehrkraft, je Empfänger verschlüsselt). Ablauf: eingereicht → *Rückfrage an die Lehrkraft* ⇄ erneut eingereicht → *abgezeichnet*.
  Auf den Kacheln der Lehrkraft steht „In Respizienz“, „Rückfrage der Fachleitung“ oder „✓ respiziert“.
* **Respizienz-Archiv:** Die Fachleitung exportiert eingereichte Prüfungen (Schuljahr, optional nur abgezeichnete) als Datei.
  Inhalt AES-256-GCM mit zufälligem Archivschlüssel; diesen gibt es verschlüsselt für die Fachleitung, für jeden Admin
  (Rückfallweg) und optional mit einer Archiv-Passphrase (z. B. für die Nachfolge). „📂 Archiv öffnen“ (Respizienz bzw.
  Admin → Schuljahresende) entschlüsselt nur im Browser – das Archiv wird nicht auf den Server geladen.
* **Löschen:** 🗑 auf der Kachel in der Übersicht, mit doppelter Nachfrage. Löscht die Prüfung endgültig vom Server (Inhalt, Lösungen,
  Klassenliste, Abgaben, Bewertung, Ergebnisseiten, Kommentare; SQLite `secure_delete`). Laufende Prüfungen erst beenden.
  Eine bei der Fachleitung eingereichte Fassung (Respizienz) bleibt dort erhalten.
* **Beispielprüfungen** für jede Lehrkraft (`app/demo.js`: Physik 7d geschrieben, Physik 7p und Englisch 6a vorbereitet – `app/demo-englisch.js`)
  und ein **Demo-Modus** ohne Konto (nach 4 Stunden gelöscht).

## Coaching (Prototyp)

Lerncoaching der Klassleitung (`app/coaching.js`, `app/cvorlagen.js`, Schülerseite `c.html` + `app/cstudent.js`, DB v10):

* **Anlegen:** Klasse, Titel, Selbstreflexion (kompakt oder mit Fähigkeiten-Raster) und Gesprächsbogen (Fokus, flexibel, offen/Oberstufe)
  nach den Herrschinger Arbeitsentwürfen; Klassenliste verschlüsselt. Je Schüler:in ein persönlicher QR-Code (A4-PDF).
* **Fragebogen:** `c.html?c=<Code>#p=…` – Name und Schlüssel nur im Link-Teil nach `#` (geht nie an den Server). Das iPad verschlüsselt
  Name und Antworten für die Klassleitung; der Server prüft nur einen nicht umkehrbaren Prüfwert (SHA-256) des persönlichen Schlüssels.
* **Dashboard:** Stand je Kind (Fragebogen, Gespräch, Wiedervorlage, Einwilligung), Klassenstatistik der Ankreuzfragen.
* **Coachinggespräch:** links Gesprächsbogen (speichert automatisch, verschlüsselt), rechts die Selbstreflexion.
* **Drucken** für den Schul-Safe (A4 im Layout der Vorlagen, mit Unterschriftsfeldern für die Einwilligung).
* **Export** (Datei mit Passphrase und eigenem Schlüssel), **Übergabe** an die nächste Klassleitung: nur bei „Ja“ und nur die
  Weitergabe-Felder (Ziele, Hilfen, Vereinbarung, Ergebnis) – für deren probe-Konto oder mit Passphrase verschlüsselt.
* **Schulberatung** (Rolle im Admin): bekommt nur Zahlen (Häufigkeiten 1–2 als „1–2“, Mittelwerte ab 3 Antworten), für sie
  verschlüsselt; Ansicht nach Jahrgangsstufen.
* **Aufbewahrung:** probe löscht nie selbst. Ab dem 15. Juli nach Schuljahresende erinnert es bei jeder Anmeldung an Export oder
  Löschen. Admin → Schuljahresende: Coachings eines Schuljahres löschen; die eingereichten anonymen Auswertungen bleiben. Lesen kann der Admin nichts davon.
* KI-Funktionen haben keinen Zugriff auf Coaching-Daten. „Beispiel anlegen“ erzeugt eine erfundene Klasse zum Ausprobieren.

**Vorlagen der Schule:** Die Schulberatung gestaltet Selbstreflexion und Gesprächsbogen im Reiter *Schulberatung* in
pathfinder (neu, als Text oder ausgehend von einer eingebauten Vorlage) und gibt sie frei; Klassleitungen wählen sie beim Anlegen.
Ein Coaching speichert eine Kopie der Vorlage (`coachings.rspec/gspec`) – spätere Änderungen betreffen nur neue Coachings.
Vorlagen enthalten nur Fragen (Klartext, Tabelle `ctemplates`); Hinweistexte werden vor dem Anzeigen bereinigt. Skala, Auswahl
und Raster gehen in die Statistik ein, Fragen mit „Weitergabe“ in die Übergabe, die Einwilligung bleibt `weitergabe`.
**Leerbögen (DIN A4):** Für Kolleginnen und Kollegen, die auf Papier coachen, druckt die Schulberatung jede Vorlage leer
(„🖨 Leerbogen“ je Zeile, „🖨 Standard-Bögen leer“ für Standard-Selbstreflexion plus Standard-Gesprächsbogen).
`printHtml(tpl, {}, { blank: true })` gibt dafür Textfelder mit Schreiblinien (6 mm) aus; Kompakt- und Gesprächsbögen passen
auf eine Seite, „mit Fähigkeiten“ und „Fokus“ auf zwei.

## Datenbank-Sicherungen

`db_snapshot()` (`intern/db.php`) legt mit `VACUUM INTO` eine in sich stimmige Kopie unter `data/sicherungen/` ab
(gesperrt wie `data/`): automatisch, bevor ein Update die Datenbank umbaut (`DB_VERSION`; die Migration selbst läuft dann in
einer Transaktion), und von Hand unter Admin → „Sicherungen“. Es bleiben die letzten 10. Download nur für Admins, jeder
Download steht im Protokoll (`sicherungen/protokoll.log`). Wiederherstellen: Datei per FTP als `data/probe.sqlite`
zurückspielen (vorher `probe.sqlite-wal` und `-shm` entfernen).

## Handschriftliche Aufgaben

Baustein „Handschriftliche Aufgabe“ (pathfinder, `### Handschrift` mit `Erwartung:` und `Lösung:`): Die Schüler fotografieren ihre
Lösung, das iPad macht daraus ein zugeschnittenes Schwarz-Weiß-Bild (`core/pfscan.js`). Die Musterlösung (Text/LaTeX,
`core/pfmath.js`) steht nie in der Schülerfassung; sie sehen Lehrkraft, Respizienz und nach dem Veröffentlichen die Ergebnisseite.
Korrektur (`app/handkorr.js`): Foto antippen → groß, grün frei zeichnen oder stempeln (✓ ✗ unterringelt, fehlt, Konsequenzfehler – ohne Abzug, A, R, S, G) und Textfelder,
Punktespalte rechts, additiv oder subtraktiv (je Aufgabe), ‹ › zum vorherigen/nächsten Schüler. Gespeichert verschlüsselt in der
Bewertung (`g.hk`, `g.hkMode`); Anzeige mit `app/handview.js`. Nie an eine KI, Punkte nur von Hand bzw. aus den Stempeln.

## Icons

`app/icons.js`, Stil „Linie“ (2 px, abgerundet, Farbe = Textfarbe – passt so zu jedem Farbschema, hell und dunkel). Das Modul ersetzt Emojis
in der Oberfläche automatisch durch Icons (`EMOJI`-Tabelle; auch später eingefügter Inhalt, per MutationObserver). Nicht angefasst:
Lernpfad-Inhalte (`.lp`), Eingabefelder, `<option>`, Code, `class="no-ic"`, Texte in `alert()`/`confirm()`. Status: 🟢 Kreis (läuft),
🔴 Quadrat (beendet), 🟡 Raute (private Kopie) – Farbe und Form. Steht ein Emoji allein in einem Knopf, bekommt das Icon eine Bezeichnung
für Screenreader. Neues Icon: Pfad in `PATHS`, Emoji in `EMOJI`, Bezeichnung in `LABEL`; im Code auch direkt `ic('name')`.

## Farbschemata

Konto-Menü → „Farbe“: Gelb (Standard, dunkelblau auf Gelb), Blau, Nachtblau, Weiß, Nachtblau und Gold, Sepia und Bunt (das bunte `app/icon.svg`); die Schemata (`app/themes/<name>.css` setzen nur Farb-Variablen, auch für Kopfleiste
und Dunkelmodus; `<name>.svg` ist das passende Symbol in Menüband, Anmeldung, Tab und links im eingebauten pathfinder; Schülerseiten zeigen das gelbe Standard-Symbol). Gespeichert am Konto
(`prefs.theme`); `app/theme-boot.js` merkt sich nur den Namen auf dem Gerät, damit beim Laden nichts aufflackert.

## Modul SOL (selbst organisiertes Lernen) – Schritt 1: Grundgerüst

`app/sol.js`, DB v38 (`classes.kind = 'sol'`, `sol_tkid`, `sol_tkey`, `sol_members`, `sol_links`), Aktionen `sol_*`. Im Konto-Menü unter „Module“ (Standard an).

* **Begriffe:** *Klasse* = Schülergruppe (z. B. 7d) mit 1–2 Klassleitungen; *Kurs* = bisherige „Klasse“ in probe (z. B. 7d Physik) – das Modul heißt jetzt „Kurse“.
  Je Klasse ein **Lernplan** (bei den Kindern „Mein Lernplan“ oben in pathfinder).
* **Anlegen** nur durch die Klassleitung („＋ Lernplan anlegen“, Häkchen „Ich bin Klassleitung“, Namensliste wie bei Kursen; ein Lernplan je Klasse und Schuljahr).
  Gekoppelt wird wie im Unterricht („▦ Kinder koppeln“ → persönliche QR-Codes oder Tafel-QR-Code); die Seite ist die Kursseite ohne Unterricht.
  „＋ Zweite Klassleitung“ verwaltet mit (Namensliste, Lehrkräfte); die Kopplung bleibt bei der Klassleitung, die angelegt hat.
* **Lehrkräfte tragen sich selbst ein** („Ich unterrichte hier“, ohne Bestätigung): je Kurs (oder Fach ohne Kurs) mit „alle Kinder“ oder einer Teilgruppe;
  Kinder aus dem eigenen Kurs werden über gleiche Namen vorausgewählt. Die Klassleitung sieht „neu“ (Zähler an der Kachel und im Menü, `status` → `sol_req`)
  und kann **widersprechen**: ausgetragen, bis sie wieder freigibt (selbst eintragen geht dann nicht).
* **Schlüssel:** ein *Lehrkräfte-Schlüssel* für die ganze Schule – die erste Lehrkraft, die SOL öffnet, erzeugt ihn im Browser; weitergegeben wird er von Browser
  zu Browser (jede angemeldete Lehrkraft mit Schlüssel verschlüsselt ihn für Kolleg:innen ohne Schlüssel mit deren öffentlichem Schlüssel; nach neuem
  Startpasswort mit neuen Schlüsseln bekommt man ihn neu). Demo-Konten haben einen eigenen und sehen nur ihre eigenen Lernpläne. Je Lernplan: Klassenschlüssel
  (wie im QR-Code der Kinder) und Namensliste, beide mit dem Lehrkräfte-Schlüssel verschlüsselt – die Namen nie mit dem Klassenschlüssel.
* **Demo-Modus:** Lernplan 7d (Klassleitung = Demo-Lehrkraft) mit erfundenen Lehrkräften (Deutsch, Mathematik, Englisch, Religion als Teilgruppen, 2 „neu“),
  dazu 7a, 7b und 8c anderer Klassleitungen.
* **Aufträge** (Schritt 2a, DB v39 `sol_tasks`, `sol_status`): „＋ SOL-Auftrag“ im Lernplan und gelb im Kurs (Unterricht); ein noch nicht verbundener Kurs
  wird dabei einmal mit dem Lernplan verbunden. Titel, Arbeitsauftrag, Links, Fach (aus dem Kurs), Fälligkeit (Datum, Standard 8:30 Uhr), Zeitbedarf in Minuten,
  „Nach der Fälligkeit noch abgeben“ (Standard aus), an die ganze Gruppe oder einzelne Kinder; Vorschau der Belastung. Inhalt mit dem Klassenschlüssel verschlüsselt,
  im Klartext nur Fälligkeit, Minuten, Empfänger-Kennungen und Status. Liste im Lernplan mit Fach-Label (`app/fach.js`, Standardfarben der Fächer), erledigt x/y,
  „zu spät“ (z. B. 12 min) und – für die Lehrkräfte der Klasse – Namen je Status; vergangene Aufträge eingeklappt. Ändern/Löschen: wer gestellt hat, und die Klassleitung.
* **Belastung** (`sol_load`): je Kind offene Aufträge und Minuten in den nächsten 7 Tagen, Ø und Maximum; Wochenstreifen (Ø Minuten je Kalendertag, ab 90 min gelb)
  auf der Kachel und im Lernplan; „je Kind“ nur für Lehrkräfte der Klasse. Kurs-Kachel (Kurse): „SOL 7/21“, solange ein SOL-Auftrag aus dem Kurs läuft.
* **Mein Lernplan** (Schritt 3, DB v40): oben in pathfinder ein Board „Neu“, „In Arbeit“ und (blasser) „Archiv“ (die letzten drei, ältere aufklappbar);
  `ut_poll` liefert die Aufträge des Kindes (höchstens 11 Monate zurück), pathfinder entschlüsselt sie mit dem Klassenschlüssel und fragt alle 10 s nach.
  Antippen: Arbeitsauftrag, Links, „Anfangen“, „✓ Erledigt“, im Archiv „Zurückholen“ (`ut_sol_set`). **Ziehen:** Karte kurz gedrückt halten (Maus: einfach ziehen)
  und in eine andere Spalte legen = Anfangen / Erledigt / Zurückholen; Lernpfad-Aufträge nur zwischen Neu und In Arbeit, nach der Fälligkeit ohne Nachreichen fest. Nach der Fälligkeit: ohne Nachreichen „nicht erledigt“
  im Archiv und gesperrt; mit Nachreichen „überfällig“, Abhaken zählt als „zu spät“ (Serverzeit).
* **Für die Lehrkraft:** nach der Fälligkeit Hinweis „Fällig gewesen, nicht alle erledigt“ mit Namen im Lernplan, Zähler im Menü (`status` → `sol_req`,
  `sol_tasks.over_seen`) und an der Kachel; im Kurs (Unterricht) „SOL-Aufträge aus diesem Kurs“: je Kind erledigt / zu spät / nicht erledigt / in Arbeit.
* **Lernpfad oder Challenge als SOL-Auftrag** (Schritt 2b, DB v41 `units.author_id`): im Auftrag-Dialog „Lernpfad oder Challenge (optional)“ aus „Lernpakete“.
  Die Einheit liegt im Lernplan der Klasse (mit dessen Klassenschlüssel), der Stand der Kinder ist für die Lehrkraft verschlüsselt, die den Auftrag gestellt hat.
  Sie erscheint im Kurs unter Unterricht mit „SOL · fällig …“ (Live-Ansicht, Ansage, Korrigieren wie gewohnt; Namen aus dem Lernplan). In pathfinder öffnet der Auftrag
  den Lernpfad; erstes Speichern = „in Arbeit“, „Abgeben“ = erledigt. Ohne Nachreichen endet die Einheit zur Fälligkeit von selbst (`sol_autoend`).
* **Vertretung heute** (Schritt 4, `sol_vertretung`): Lehrkräfte, die nicht zur Klasse gehören, sehen nach „Vertretung heute“ bis zum Abend die Namen beim
  Erledigt-Stand (der Server gibt sie sonst nur an Lehrkräfte der Klasse); die Klassleitung sieht unter „Wer hatte hier ‚Vertretung heute‘?“, wer es genutzt hat.


### Prüfungsplan und Sonderrollen (Datenbank-Version 43)

- Am Lernplan hängt ein **Prüfungsplan**: alle Kinder sehen ihn in pathfinder unter „Mein Lernplan“, die Lehrkräfte der Klasse im Lernplan in probe (`app/pplan.js`, gemeinsam für beide Seiten).
- Einträge (Datum, Fach, Art, Stoff) sind mit dem Klassenschlüssel verschlüsselt (`pdates`); jede Änderung steht im Protokoll (`pdates_log`, nur für die Klassleitung).
- **Sonderrolle „Terminbeauftragte:r“** (`uroles`, nur Kennung): vergibt die Klassleitung unter „Kinder“ → „Terminbeauftragte festlegen“, höchstens zwei. Sie tragen in pathfinder ein (`ut_pp_save`), der Server prüft die Rolle.
- Digitale Prüfungen aus probe (Schulaufgabe, Kurzarbeit, angesagter Test – keine Übungsprüfungen) der verbundenen Kurse erscheinen von selbst („aus probe“), bei Teilgruppen nur für deren Kinder.
- Warnungen beim Eintragen: mehr Schulaufgaben an einem Tag oder in einer Kalenderwoche als erlaubt (Admin → „Links & Regeln“, Standard 1 und 2), weniger als eine Woche vorher angekündigt, Wochenende. Es wird nichts gesperrt.
- Beim Stellen eines SOL-Auftrags zeigt probe die Prüfungen rund um die Fälligkeit.
## Rechenweg an Rechenaufgaben

In Lernpfaden und Challenges der MINT-Fächer steht an jeder Aufgabe mit Ergebnis der Knopf **Rechenweg** (pathfinder,
`vendor/pathfinder/core/pfrechenweg.js`): Gegeben/Gesucht, Formeln und Umformungen Zeile für Zeile – als schwebendes
Fenster oder geteilte Ansicht, mit einstellbarer Führung (frei, halb, geführt; Angaben im Lernpfad: `Rechenweg: …`).
pathfinder gibt dafür das Fach des Kurses an den Player (`fach`); ohne Fach-Angabe erscheint der Knopf bei Zahlen-Ergebnissen.
Der Rechenweg liegt im Arbeitsstand der Einheit (wie die übrigen Eingaben, also verschlüsselt für die Lehrkraft) und ist
dort im Nur-Lesen aufklappbar. In Prüfungen gibt es das Werkzeug (noch) nicht. Die pathfinder-Demo (Anna Alm, Mathematik,
„Bruchrechnen-Sprint“, Station 3) zeigt beide Darstellungen.

Dasselbe Werkzeug gibt es als probe-App **Rechenweg** (`apps/rechenweg.html`, MINT-Fächer): ein Blatt je App-Aufgabe, Vorlage
mit Führung, Startgleichung, Gegeben, Gesucht und Formeln, Prüfung über das Ergebnis (mit Einheit und Toleranz), Ereignisse
für die einzelnen Handgriffe. Der Demo-Lernpfad der App erklärt die Bedienung Schritt für Schritt und zeigt die drei
Führungsstufen an Beispielen. Die Datei wird aus den pathfinder-Quellen erzeugt: nach Änderungen am Rechenweg
`node tools/build-rechenweg.mjs` (`--check` meldet, ob sie veraltet ist) – nicht von Hand ändern.

## Modul Unterricht (Variante Lernpfad/Challenge)

* **Ablauf einer Einheit:** „＋ Lernzeit“ (Zeitstrahl und Kursansicht, ein gemeinsamer Dialog: neu mit KI, aus den Lernpaketen, selbst) bzw. „In Kurs legen …“ an der Kachel eines Lernpakets legt eine Lernzeit **startklar** an (lavendel, die Geräte sehen nichts; `ut_start` mit `prepare`).
  „▶ Starten“ an der Karte schickt es los (grün, `ut_unit` op `start`; eine angehängte Challenge startet mit, ein vorhandener Fahrplan öffnet sich).
  „⏸ Pausieren“ (gelb, op `pause`/`resume`): pathfinder zeigt die Einheit nur zum Ansehen, `ut_save` antwortet 423; Abgaben erst beim Beenden. „■ Beenden“ (rot) wie bisher.
  „▶ Gleich starten“ im Dialog überspringt das Vorbereiten. Eine Challenge für Schnellere hängt in der Liste unter ihrem Lernpfad.

`app/unterricht.js` (Lehrkraft), `play.html` + `app/unterricht-s.js` (Schüler), DB v22 (`lpaths`, `ucouplings`, `units`, `uprogress`,
`classes.ukey_enc`), Aktionen `lp_*` und `ut_*`. Im Konto-Menü unter „Module“ einschalten.

* **Lernpakete** (früher „Lernpakete“; Lernpfad bzw. Challenge mit Fahrplan): im pathfinder-Editor (Formen Lernpfad und Challenge) erstellen oder einen aus pathfinder exportierten Lernpfad einlesen (HTML-Datei, auch Originaldesign, SCORM-/ZIP-Paket oder .json – übernommen wird nur das eingebettete Dokument `pf-doc`, nicht der Player); Fach, Jahrgangsstufe und Lernbereich aus der pathfinder-Einordnung (⚙ Allgemein) stehen auf der Kachel und dienen als Filter (`lpaths.meta`, Klartext, ohne Inhalt). Beim Starten stehen passende Lernpfade (gleiches Fach, Jahrgangsstufe aus dem Klassennamen) oben;
  verschlüsselt für die Lehrkraft gespeichert, auf allen Geräten gleich.
* **Klasse** (dieselbe wie bei Prüfungen) trägt die **QR-Kopplung**: je Schüler ein Einmal-QR-Code
  `play.html#u=<Klasse>.<Geheimnis>.<Klassenschlüssel>.<Name>` (der Teil hinter „#“ geht nie an den Server; der Server speichert nur den
  Hash des Geheimnisses). Beim Scannen bekommt das Gerät einen Geräteschlüssel (IndexedDB); der Code ist danach verbraucht. Neuer
  QR-Code je Person (z. B. zweites Gerät), „Abmelden“ sperrt alle Geräte der Person. Der Server kennt nur die Kennung (sid), keine Namen.
* **📣 Ansage** (laufende Einheit): Text an alle oder an einzelne (Liste mit Name und Fortschritt, sortierbar); springt auf den Geräten beim
  nächsten Abgleich von selbst auf (anders als Kommentare), jede nur einmal; mit dem Klassenschlüssel verschlüsselt (`uannounce`,
  `uannounce_seen`, DB v36). Unter der Einheit: Uhrzeit, Empfänger, „gesehen x/y“.
* **Für die Klasse korrigieren** (laufende Einheit, nur Lernpfad/Challenge – nie Prüfungen): „✎ Für die Klasse korrigieren“ öffnet die Kopie der
  Einheit in pathfinder (ohne laufendes Speichern, mit den Apps der Lehrkraft für App-Aufgaben); „Fertig“ zeigt, was sich ändert (geändert/neu/gelöscht, wer Gelöschtes schon gelöst hatte), dann
  „Für die Klasse übernehmen“ (auf Wunsch auch unter „Lernpakete“, Herkunft `doc.srcLp`). Die Geräte holen die neue Fassung beim nächsten
  Abgleich (`units.doc_v`, `ut_poll` mit `have_v`), der Stand bleibt (Kennungen der Bausteine). „↶ Vorige Fassung“ (`prev_doc_enc`) – DB v35.
* **KI-Entwurf:** Sobald im KI-Dialog der Prompt erstellt ist, legt probe unter „Lernpakete“ eine Kachel „⏳ wartet auf die KI-Antwort“ an
  (Angaben des Dialogs und Prompt verschlüsselt; `meta.ki`). „✎ Antwort einfügen“ setzt den Dialog bei Schritt 4 fort – auch nach dem Abmelden oder
  auf einem anderen Gerät; aus dem Entwurf wird derselbe Lernpfad. Solange der Editor offen ist, hält probe die Anmeldung aktiv; Sitzungen liegen in
  `data/sitzungen/` und gelten wie die Abmeldung nach Inaktivität 8 Stunden (der Webspace räumte sie sonst nach ~24 Minuten auf).
* **JPad-Lernumgebung bauen:** „＋ Lernpaket ▾“ → „JPad-Lernpfad“ → „Mit KI erstellen“ (Art und Fach Informatik vorgewählt) → im Schritt „Aufgaben“
  „Als Java-Projekt realisieren“ (SQL- und Tabellen-Projekt stehen schon da, haben aber noch keine Funktion).
  JPad öffnet sich im Modus `?pfapp=autor`: links Startcode, rechts der Lernpfad-Editor von JPad (pathfinder mit Programmier-Aufgaben).
  Code, Lernpfad (als HTML wie in JPad-Projektdateien) und Titel werden laufend verschlüsselt als Material „JPad“ gespeichert;
  „✎ Bearbeiten“ öffnet es wieder dort. Leere Entwürfe aus dem Startdialog werden nicht mehr gespeichert.
* **JPad-Projekte** (☕ JPad-Projekt bzw. JPad-Projektdatei über „Datei einlesen“): Material mit JCode (JPad lädt Startcode und
  Lernpfad selbst), Projektdatei oder leerem Projekt. Auf dem Schüler-Gerät läuft JPad im Lernmodus (`?pfapp=unterricht`, Adresse aus
  config `apps_unterricht`, Standard jpad.pandapy.de; Test-Deploy: GitHub Pages) im Vollbild-Fenster von pathfinder (`core/pfapp.js`).
  Der eigene Stand liegt im Gerät (IndexedDB, Store `u`) und geht bei Änderungen verschlüsselt an die Lehrkraft (Dateien, letzter Lauf).
  Dashboard: Code-Umfang und letzter Lauf je Person, **👁 Ansehen** = Live-Ansicht (JPad schreibgeschützt, neuer Stand alle 3 s);
  das Gerät zeigt dann „Deine Lehrkraft schaut gerade zu“ und sendet schneller (`ut_watch`, Datenbank v25).
  In der Live-Ansicht: **✎ Bearbeiten** sperrt den Editor auf dem iPad; erst wenn das Gerät seinen letzten Stand geschickt und die Sperre
  bestätigt hat (`ack` zur Version `v`), wird der Code für die Lehrkraft frei. Ihre Änderungen sieht der Schüler live; **↩ Zurückgeben**
  übergibt ihren Stand, **✕ Verwerfen** gibt ohne Änderung frei (Schließen gibt automatisch zurück). **💬 Kommentar** zur Cursorzeile:
  blinkender grüner Kreis in der Haltepunkt-Spalte und Eintrag unter „Achtung“ (Zeilentext zum Wiederfinden). Inhalte mit dem
  Klassenschlüssel verschlüsselt (`uedit`, `ut_edit`, Datenbank v26).
* **Beendete JPad-Einheit:** Beendet die Lehrkraft, erscheint auf dem iPad ein Dialog: **Ansehen** (JPad schreibgeschützt, ausführen
  geht), **In JPad weiterarbeiten** (JPad im neuen Tab mit `?von=probe` übernimmt Code, Lernpfad und Sprites als eigenes Projekt – die
  Lehrkraft sieht das nicht mehr), **Als Datei sichern** (JPad-Projektdatei) oder zur Übersicht. Unter „Beendete JPad-Projekte“
  (dieses Schuljahr, `ut_poll` → `ended`) geht das jederzeit wieder; der eigene Stand kommt aus dem Gerät (IndexedDB).
* **Tafel-QR-Code** (Knopf in der Klasse, mit „Was ist das?“): gemeinsamer Code `play.html#t=<Klasse>.<Geheimnis>.<Klassenschlüssel>`
  plus 4-stellige PIN im Vollbild für Beamer/Tafel, 15 Minuten gültig (Server kennt Geheimnis und PIN nur als Hash; nach 25 falschen PINs
  verfällt der Code). Schüler ohne persönlichen Code tragen PIN, Vor- und Nachnamen ein und sind sofort gekoppelt (sid `T…`); der Name geht
  nur für die Lehrkraft verschlüsselt an den Server (`ucouplings.name_enc`). Genaue Namenstreffer ordnet probe beim Öffnen der Klasse selbst
  zu, sonst „⇄ Namen zuordnen“ (Vorschläge wie bei Prüfungen, `names.js`) oder „in die Namensliste aufnehmen“; Kopplungen, Bearbeitungsstände
  und Empfängerlisten wandern mit (`ut_merge`). Datenbank v24.
* **Unterrichtseinheit:** „▶ Unterricht starten“ (ganze Klasse oder Auswahl) – der Lernpfad wird mit dem Klassenschlüssel verschlüsselt
  und erscheint auf den gekoppelten Geräten (Abfrage alle 10 s). Er läuft über mehrere Stunden, bis die Lehrkraft „Beenden“ tippt
  (wieder öffnen möglich). Schüler senden ihren Stand nur bei Änderungen (gebündelt, für die Lehrkraft verschlüsselt) plus
  Lebenszeichen alle 45 s; „Abgeben“ markiert die Abgabe. pathfinder meldet den Stand über `host.onProgress` (Kurzfassung je Station).
* **pathfinder** (`play.html`, Symbol; alte Adresse `l.html` leitet weiter; Name auf dem Home-Bildschirm „pathfinder“): je gekoppelter Klasse eine Kachel; in der Klasse 🟢 laufende Einheiten
  (Stand geht an die Lehrkraft), 🔴 beendete (nur ansehen, `opts.readonly` in pathfinder), 🟡 **private Kopien** und eigene Projekte
  (IndexedDB-Store `p`, nur auf dem iPad). „✎ Private Kopie“ einer beendeten Einheit; „📤 An Lehrkraft schicken“ (`ut_share`, für die
  Lehrkraft verschlüsselt, mit Prüfsumme). Die Lehrkraft sieht unter **📥 Anfragen** Kopien und geteilte Projekte: 👁 ansehen,
  **Übernehmen** (wird der Stand in der Einheit, auch nachgereicht nach dem Ende), **Ablehnen**, 💬 Kommentar (Klassenschlüssel).
  Übernommen und seitdem unverändert → die Kopie wird auf dem iPad zum eigenen Stand (wieder 🟢/🔴); geändert → bleibt 🟡.
  Ist nur eine Klasse gekoppelt, öffnet der Player gleich diese Klasse. Datenbank v27 (`ushare`).
* **Style** (`app/playstyle.js`): Knopf oben rechts auf der Startseite von pathfinder (ohne sichtbaren Titel und App-Symbol). Acht fertige Themen zum Antippen oder ein eigenes über einen KI-Prompt
  aus der Beschreibung des Kindes; die KI antwortet nur mit einem Steckbrief (JSON: Hintergrund, Karte, Text, Akzent, Ecken, Schrift, Muster – feste Werte,
  kein CSS). Jeder Wert wird geprüft, zu schwacher Kontrast korrigiert. Gilt für den Player (Startseite, Mein Lernplan, Kopfleiste, Fenster), nie für
  Lernpfade; gespeichert nur auf dem iPad (IndexedDB-Store `s`, Version 4). **Hintergrundbild:** die KI zeichnet eins als SVG (eigener Block nach dem JSON;
  probe lässt nur Formen und Farbverläufe zu, entfernt Skripte, Links, Bilder und Verweise nach außen, höchstens 60 kB, angezeigt nur als CSS-Hintergrund)
  oder „Bild wählen“ (eigenes Bild, im Browser auf 1600 px verkleinert, JPEG); Regler „dunkler – heller“. Startseite von pathfinder im Querformat in voller Breite (bis 1240 px).
  **Girlande:** zweites, schmales SVG (`id="girlande"`, viewBox 1200 × 140), das oben am Lernplan herabhängt – von der KI oder bei den fertigen Styles
  selbst gezeichnet. **Schriften** u. a. Handschrift (Noteworthy/Bradley Hand) und Pixel („PF Pixel“, `app/fonts/pf-pixel.ttf`, gebaut mit `tools/pixelfont.py`
  aus DejaVu Sans). **Meine Styles:** höchstens 5 eigene, je mit eigenem Bild, zum Wechseln und Löschen. **Größe:** „A− · 100 % · A+“ oben (85–175 %),
  gilt für den Player selbst, nicht für Lernpfade.
* **QR-Code im Player scannen** („▦ QR-Code scannen“, z. B. im Web-Clip aus dem MDM): Kamera im Player, eigener QR-Leser ohne Bibliothek
  (`app/qrscan.js`, liest die Codes von `app/qr.js`: Byte-Modus, Fehlerkorrektur M, Versionen 1–10; Test: `node tools/test-qrscan.mjs`).
  Codes einer anderen probe-Adresse werden abgelehnt.
* **Safari → Home-Bildschirm:** iOS gibt dem Symbol einen eigenen, leeren Speicher (IndexedDB wird nicht übernommen – am iPhone
  getestet). Deshalb schreibt der Player in Safari je Kopplung ein Übergabe-Geheimnis hinter „#“ in die Adresse (`ut_move`, eine Stunde
  gültig, bei jedem Laden neu; der Teil hinter „#“ geht nie an den Server). Das Symbol übernimmt beim ersten Start die Kopplung
  (`ut_take`: neuer Geräteschlüssel; der von Safari gilt danach nicht mehr und zeigt einen Hinweis aufs Symbol). Datenbank v29.
* **Stand nach neuer Kopplung:** Das Gerät schickt seinen Stand zusätzlich mit dem Klassenschlüssel verschlüsselt (`uprogress.mine_enc`, DB v37;
  beim „Übernehmen“ einer Kopie schreibt die Lehrkraft ihn mit). Fehlt auf dem iPad der Stand einer Einheit (Symbol gelöscht, neues Gerät, neu
  gekoppelt), holt pathfinder ihn mit `ut_mine` zurück – auch für beendete Einheiten und JPad – und zeigt „Dein Stand wurde wiederhergestellt“.
* **Live-Ansicht für Lernpfad, Challenge und Lernpfad + App:** 👁 neben dem Namen öffnet den Stand der Person (`lv.html`: pathfinder
  schreibgeschützt mit `setProgress`, bei Lernpfad + App links die App mit ihrem Stand), alle 2 s neu; „📍 mitgehen“ springt zur Station,
  in der die Person gerade ist (`prog.here`). Das iPad zeigt „👁 Deine Lehrkraft schaut zu“ und sendet schneller (`ut_watch`, Abfrage alle 8 s).
  **💬 Kommentar** (optional zur aktuellen Station): auf dem iPad blinkt oben ein grüner Punkt, der Kommentar öffnet sich als Fenster mit
  „→ Station“; gelesen = Punkt aus, Kommentare bleiben abrufbar (`uedit.comments_enc`, Klassenschlüssel, wie bei JPad).
* **Fortschrittsleiste:** In der Kopfleiste des Players sieht jede Person ihren Fortschritt, einen Strich für den Ø der Klasse und einen
  goldenen für den/die Beste (anonym, erst ab 3 Personen). Die Kennzahlen berechnet das Dashboard der Lehrkraft aus den entschlüsselten
  Ständen und legt nur die Zahlen (Ø, Bester, Anzahl) an der Einheit ab (`ut_stats`, `units.stats`, Datenbank v28) – sie aktualisieren sich,
  solange das Dashboard offen ist. Im Dashboard dieselbe Leiste je Zeile; Zeilen mehr als 20 % (relativ) hinter dem Ø pastellrot, mehr als
  20 % davor pastellgrün (ab Ø 10 %); Bearbeitungszeit als +/− % zum Ø, in der Bearbeitungsstatistik je Einheit und im Schnitt.
* **probe-Apps** (`app/papps.js`, Protokoll in pathfinder `core/pfpapp.js`, `docs/PROBE-APPS.md`): kleine HTML-Lern-Apps, die links neben
  einem Lernpfad laufen; App-Aufgaben im Lernpfad sind gelöst, wenn die App ein Ereignis meldet. Eingebaut als **Beispiel-Apps** (jede Lehrkraft
  sieht sie unabhängig vom Fach; ✕ blendet sie fürs Konto aus, Nutzermenü „Beispiel-Apps einblenden“ holt sie zurück, `prefs.apps_aus`;
  Freigaben des Admins gelten weiter): **Zellaufbau** (`apps/zellaufbau.html`, Natur und Technik/Biologie), **Textwerkstatt** (Deutsch:
  Text auf Sepia-Blatt markieren, gliedern, zitieren, Randnotizen), **Quellen-Werkbank** (Geschichte: Karikatur mit Symbolen deuten,
  Karteikarte zur Quellenkritik, Aussage aus Bausteinen), **Mathe-Skillbox** (Umstellen, Funktionen, Ableiten, Integrieren),
  **Sprach-Werkstatt** (`apps/sprachwerkstatt.html`, Englisch/Französisch/Spanisch/Italienisch: Vokabeln mit Karten, Schreiben und Hören, Sätze bauen,
  Lücken, Hörtext mit der Stimme des iPads samt Fragen und Diktat, Nachsprechen mit eigener Aufnahme, Schreiben mit Checkliste, Sprachmittlung;
  Vorlesen und Aufnehmen über den Player – die Aufnahme bleibt im Arbeitsspeicher, nichts wird gespeichert; keine Aussprache-Bewertung, weil
  ein Test mit Vosk im Browser auch schlechte Aussprache als richtig erkannte),
  **Podcast-Studio** (`apps/podcaststudio.html`, alle Fächer: Skript mit Rollen und „Skript aufnehmen“ – Teleprompter, „Weiter“ je Zeile, die App schneidet
  auf die Spuren A/B –, Jingle-Raster mit 18 selbst erzeugten Klängen, Instrumenten-Sets Standard/Elektro/Rock/Entspannung, Stimmung
  Happy/Neutral/Nachdenklich, Lautstärke je Ton durch langes Drücken, eigene Sounds (bis 10 s, Tempo per WSOLA unabhängig von der Tonhöhe,
  Tonhöhe, Lautstärke, Effekt; als WAV im Speicher von pathfinder und in der Projektdatei), drei Spuren, Schnitt, Effekte, 14 Geräusche, Musik leiser beim Sprechen, Mischen zu M4A auf dem iPad – WebCodecs-AAC, sonst MediaRecorder in Echtzeit, sonst WAV –, Teilen und
  Abgabelink aus der Vorlage über eine Leiste von pathfinder; Aufnahmen NUR im Speicher von pathfinder auf dem iPad, Projektdatei `.podcast.zip` zum Sichern
  und Öffnen, Hinweis darauf bei jedem Start),
  **SamplePad** (`apps/samplepad.html`, alle Fächer: Sampler mit 16 Pads und Step-Sequencer – Klänge aus den Kits des Podcast-Studios
  (Standard/Elektro/Rock/Entspannung, Geräusche), eigene Samples per Mikrofon (bis 30 s), Audiodatei (bis 60 s) oder aus einer `.podcast.zip`
  (eigene Sounds, Aufnahmen, Jingle); Anfang/Ende, Tonhöhe, rückwärts, abschneiden; Zerschneiden mit Anschlagserkennung oder 2/4/8/16 gleichen
  Stücken auf Pads; bis 8 Patterns mit 1/2/4 Takten, Lautstärke und Tonhöhe je Schritt, Tempo, Swing, Live-Einspielen mit Quantisierung und
  Metronom, Ton-Modus (ein Pad auf 16 Tonhöhen), Song aus Patterns, Mixer (Lautstärke, Panorama, Hall, Echo, stumm, Solo), Mischen zu M4A in
  Stereo, Projektdatei `.samplepad.zip`; Vorlage mit Beat-Notation `Kick: x...x...`. Samples NUR im Speicher von pathfinder. **Eigenständig ohne
  Lernpfad** unter `apps/samplepad/` (Rahmenseite spielt den Player: Stand und Samples in IndexedDB, Mikrofon, Teilen; zum Home-Bildschirm
  hinzufügbar) – die App selbst bleibt eine reine probe-App und besteht den probe-Check),
  **Chemie-Toolbox** (`apps/chemietoolbox.html`, Chemie 8–13, mit Prüfungsmodus): interaktives Periodensystem (Steckbrief, Schalenmodell, Einfärben; Elemente finden, Valenzelektronen, Schalen besetzen), Strukturformeln (Lewis-Formeln auf einem Raster mit Bindungen, freien Elektronenpaaren und Ladungen; Oktett- und Formalladungsprüfung, Molekülgestalt), Ionen und Salze (Verhältnisformeln, Namen), Ausgleichen mit Atombilanz, Redoxgleichungen Schritt für Schritt (Oxidationszahlen, Teilgleichungen sauer/basisch, kgV, Gesamtgleichung), Rechnen (molare Masse, Stoffmenge, Konzentration, Teilchenzahl, Stöchiometrie), Säuren und Basen (pH, pH-Skala, Säure-Base-Paare, Titration) und Spickzettel. Die App bestimmt Oxidationszahlen, Lösungen und Bewertung selbst aus der Vorlage.,
  **Texte & Folien** (`apps/textefolien.html`, alle Fächer, mit Prüfungsmodus): schlankes Office – Dokumente (Überschriften, Formatierung, Farben, Textmarker, Listen, Tabellen, Bilder, Seitenumbruch) und Präsentationen (6 Layouts, 5 Designs, Text- und Bildfelder frei verschieben, Notizen, Präsentationsmodus); Export als .docx, .pptx und PDF selbst erzeugt (ohne Bibliothek, PDF mit den Standardschriften) und über die Leiste von pathfinder geteilt; Bilder stark verkleinert im Stand (zusammen höchstens ca. 180 kB), keine Netzwerk- und Speicherzugriffe;
  und
  **Inspector Music** (`apps/inspector-music.html`, Musik: Noten, Harmonik, Quintenzirkel, Notenlesen, Intervalle; gebaut in `alphabrumm/bach`
  mit `node tools/build-inspector.js` → `inspector/app.html`, für ein Update einfach hierher kopieren) – jede mit eigenem Design, Deko und Demo.
  Eingebaute Apps reisen in Lernpfaden und Prüfungen nur als Verweis auf ihre Datei (`fileAppHtml`), sonst sprengen große Apps die
  Upload-Grenze. Weitere Informatik-Apps mit eigener Adresse: **HyperPad** (HTML/CSS, `apps/hyperpad.json`) und **wEOS** (EOS, `apps/weos.json`).
  JPad, QPad, FlowPad, HyperPad und wEOS sehen nur Lehrkräfte mit dem Fach Informatik (Meine Fächer) oder mit Freigabe des Admins. Dazu die großen Informatik-Apps **QPad** (SQL) und **FlowPad** (Tabellenkalkulation und
  Datenflussdiagramme) als probe-Apps **mit eigener Adresse** (Fach Informatik): probe öffnet sie mit `?probeapp=1`, der Steckbrief kommt
  von der App (`probe-app.json`, sonst `apps/qpad.json` bzw. `apps/flowpad.json`), die Adressen aus `UAPPS` in `api.php`
  (Testinstanz: GitHub Pages über `config.deploy.php`). Beide können Prüfungen (Vorlage + `Prüfung:`, Bewertung durch die App). Jede App bringt im Steckbrief einen kleinen **Demo-Lernpfad** mit
  (`demo`, Pflicht; der probe-Check liest ihn und prüft die Ereignisse): „▶ Demo“ auf der App-Kachel öffnet links die App,
  rechts die Demo zum Ausprobieren (nichts wird gespeichert). **„＋ Lernpaket ▾“** (Lernpakete): einfacher Lernpfad bzw.
  Challenge, darunter je nutzbarer App „…-Lernpfad“ und „…-Challenge“ (mit KI – Art und Fach vorgewählt – oder selbst bauen:
  links die App, rechts der Editor). **✎ App anpassen** (rechts unten auf der Kachel; eingebaute Apps als eigene Kopie): Änderungswunsch →
  Prompt mit dem **vollständigen Code** für eine andere KI, die nur mit SUCHEN/ERSETZEN-Blöcken antwortet (kein Neubau, wenig KI-Kosten) →
  probe setzt die Blöcke ein → probe-Check, 👁 Vorher/Nachher (Stand der alten Fassung in die neue laden) → speichern; außerdem
  Steckbrief-Formular, Demo-Lernpfad im Editor, die letzten 5 Fassungen zum Wiederherstellen; danach Lernpfade mit der App auf die
  neue Fassung umstellen (laufende Einheiten behalten ihre). **Design der App** (`theme` im Steckbrief: Farben hell/dunkel, Stationen,
  Bausteine, Knöpfe, Schrift – auch eine eigene WOFF2-Schrift mit freier Lizenz –, Deko-Motiv; kein freies CSS, der probe-Check prüft
  Kontrast und Lizenz): neue Lernpfade und das Gerüst zur App starten im Design der App, im KI-Dialog ist es vorgewählt, die Demo zeigt es;
  die Lehrkraft passt es in ⚙ an („🧩 Design der App übernehmen“ stellt es wieder her). **App-Entwürfe:** „✨ KI-Prompt generieren“ legt eine neue
  App sofort als verschlüsselten Entwurf ab (Kachel „In Bearbeitung“, „Weiter bauen“ öffnet den ausgefüllten Dialog auch nach dem Abmelden);
  ebenso Änderungen mit ✎ Bearbeiten (Wunsch, eingefügte Antwort, geprüfte Fassung) – die bisherige Fassung bleibt bis zum Speichern nutzbar.
  **🔎 Prüf-Prompt:** die KI gleicht eine bestehende App mit dem vollständigen Regelwerk ab (Code und probe-Check dabei); der Korrektur-Prompt
  enthält das Regelwerk ebenfalls. Apps dürfen eingebettetes **WebAssembly** nutzen. **Geteilte Ansicht** (`app/split.js`, Schüler-Player, Bauen, Demo,
  Live-Ansicht): Trennlinie mit Griff zum Ziehen, App bzw. Lernpfad ausblenden (Lasche holt sie zurück), Breite je Gerät gemerkt; der
  Lernpfad blendet die App je Station aus („App: ausblenden“) und bei App-Aufgaben wieder ein. **📤 Teilen** (Lernpfade und eigene Apps; mit einer Lehrkraft, der eigenen Fachschaft oder allen): Lernpfade als **Kopie**
  (Empfänger übernehmen sie unter „📥 Mit dir geteilt“), Apps nur **zum Nutzen** (erscheinen bei den Apps „geteilt von …“, nicht bearbeitbar; neue
  Fassungen kommen automatisch). **🛡 App-Admins** (im Teilen-Dialog, nur die Besitzerin): weitere Kolleg:innen dürfen die geteilte App für alle
  ändern; alle Freigaben einer App haben dafür denselben Schlüssel (beim Ernennen angeglichen), die Besitzerin übernimmt Änderungen beim nächsten
  Öffnen in ihre Fassung (die vorige bleibt unter „Versionen“; `lpshare_admins`, DB v34). **Eingebaute Apps für alle ändern** (Admins, „✎ Bearbeiten“):
  Datei-Apps ganz, Apps mit eigener Adresse (QPad …) nur Steckbrief und Demo; gespeichert in der Datenbank (`papp_override`, letzte 5 Fassungen,
  „↶ Auf Original zurücksetzen“), ausgeliefert über `appfile.php?id=…`; kommt eine neue mitgelieferte Fassung, sehen Admins „🆕 neue Original-Fassung“. Verschlüsselt: Kopie mit eigenem Schlüssel, dieser je Empfänger mit dessen öffentlichem Schlüssel
  (`lpshares`, `lpshare_keys`, DB v30); der Server sieht nur Titel, Art und wer mit wem teilt. Später hinzukommende Lehrkräfte einer Fachschaft
  bzw. „alle“ ergänzt der Browser der teilenden Lehrkraft beim nächsten Öffnen von „Unterricht“. **＋ Eigene probe-App** (beschreiben → Prompt für eine andere KI →
  HTML einfügen → probe-Check: Sandbox ohne Netz, keine externen Quellen, Testlauf). Im KI-Dialog (Schritt 2) erscheinen passende
  Apps je Fach und Jahrgangsstufe als „Als …-Projekt realisieren“. Dashboard: Spalte „App“ (Zusammenfassung der App) und 👁 Live-Ansicht.
* **Apps der Klasse:** „🧩 Apps“ in der Klasse – die gewählten Apps sehen die Schüler im Player unter „Apps“ und legen damit eigene
  Projekte an („📤 Mit Lehrkraft teilen“). Inhalt mit dem Klassenschlüssel verschlüsselt (`capps`); gesperrt, solange in der Klasse eine
  Prüfung offen ist. **Admin → Apps:** Freigabe je App für alle, für Fächer oder einzelne Lehrkräfte (`papp_rules`); ohne Eintrag gilt
  das Fach aus dem Steckbrief der App; eigene Apps nur für die Lehrkraft, die sie angelegt hat.
* **Dashboard:** laufende Einheiten live (alle 7 s; zuletzt aktiv, Fortschritt, Stationen, Tipps, Zeit, Abgabe), beendete Einheiten
  (die letzten 3 als Kacheln, ältere eingeklappt), **Bearbeitungsstatistik** (Schüler × Einheiten, keine Note), Kopplung.
* **Fremde HTML-Seiten** (`app/fremd.js`, Laufzeit `app/fremdrt.js`): „Datei einlesen“ erkennt HTML-Seiten, die kein pathfinder-Export
  sind (z. B. von einer anderen KI gebaut), und legt sie als Material `html` an (Kachel „HTML · fremd“). Beim Einlesen ein Bericht, was in probe
  nicht geht (Dateien aus dem Internet, fetch, IndexedDB, eingebettete Seiten); „Dateien aus dem Internet einbetten“ lädt Skripte, Stylesheets,
  Schriften und Bilder einmal im Browser der Lehrkraft und baut sie ein – Schüler-Geräte verbinden sich nie mit fremden Servern.
  Im Unterricht läuft die Seite wie eine probe-App ohne Lernpfad (abgeschottet, CSP ohne Netz). Ohne eigene probe-Anbindung setzt pathfinder eine
  Brücke davor: Ersatz für localStorage/sessionStorage (der Stand landet als `state.ls` verschlüsselt beim Gerät und bei der Lehrkraft und
  ist beim nächsten Öffnen schon eingebacken), alert/confirm als Hinweis in der Seite. Dashboard: „geöffnet“, Fokus, Abgabe; Prozent nur mit
  Anbindung (`summary.pct` → `sum`). **Nie in Prüfungen.**
  **Konvertieren:** (a) in einen Lernpfad/eine Challenge – Import-Dialog von pathfinder (`openKIImport`, Vorgaben über
  `startDialog: 'import'`/`importPreset`, `host.importStarted`/`importDone`), die KI listet „Nicht übernommen:“ auf; (b) „HTML behalten, nur
  anbinden“ – Antwort als Änderungsblöcke oder Datei, probe-Check, vorige Fassung bleibt (`doc.prev`). Die Seite kommt im Prompt (bis 100 KB)
  oder als Datei zur KI (dann enthält der Prompt nur das Protokoll); eingebettete Bibliotheken, große minifizierte Blöcke und große Bilder ersetzt
  `slimHtml` durch Platzhalter (`PROBE-EINGEBETTET-n`), `fatHtml` setzt sie beim Übernehmen wieder ein.
  Dashboard: 👁 nur bei angebundenen Seiten (sonst Hinweis „nicht angebunden“).
* **Vorlage ansehen** (jede Einheit): die Fassung der Klasse schreibgeschützt – Lernpfad/Challenge in pathfinder mit Lösungen (`readOnly`),
  Lernpfad + App mit der App links, fremde Seite als Vorschau, JPad ohne Speichern.
  Eine offene Umwandlung steht verschlüsselt im Material (`doc.conv`) und im Klartext nur als `meta.conv` (`lp`/`app`) für das Label
  „Umwandlung offen“ – „Antwort einsetzen“ setzt den Dialog dort fort, auch auf einem anderen Gerät.

## Module

Die Einträge im oberen Menü sind **Module**: Prüfungen, Unterricht, Notizen, Umfragen und Coaching (Lernpfade, Challenges und
Prüfungen baut probe mit dem eingebauten pathfinder – kein eigenes Modul, damit nichts nur im Browser des freien pathfinder landet). Jede Lehrkraft schaltet
sie im Konto-Menü (Kürzel ▾ oben rechts) unter „Module“ ein oder aus (`users.prefs`, Aktion `set_prefs`). Ohne eigene Wahl
sind Prüfungen und Coaching an, der Rest aus (`PREFS_ON`). Ausschalten blendet nur aus – Daten bleiben. Ist „Prüfungen“ aus,
startet probe im ersten eingeschalteten Modul. **Respizienz** (Fachleitung) und **Schulberatung** gehören zur Rolle und sind
nicht abwählbar. Die PlanPad-Kopplung steht darunter unter „Kopplung“; eine schon verbundene Klasse zeigt PlanPad weiter an.
Geplant: Module, die der Admin Fächern (oder allen Fächern) und einzelnen Lehrkräften freigibt, z. B. ein JPad-Modul.

## Klassen

Unter **Prüfungen** legt die Lehrkraft Klassen an (Name, optional Fach, Namensliste eintippen oder Klassenliste einlesen).
Jede Prüfung liegt automatisch in ihrer Klasse (gleicher Name und Fach im Schuljahr, `ensure_classes()`): fehlt sie, entsteht sie
mit der Namensliste der Prüfung. Klassen mit Prüfungen lassen sich nicht löschen. Die Namensliste ist verschlüsselt
(`classes.roster_enc`), jede:r hat eine feste Kennung (`sid`). Neue Prüfungen einer Klasse bekommen Klasse, Fach und
Namensliste; Coachings können eine Klasse übernehmen. **Noten** (`#/k/<id>`): Jede Auswertung legt eine verschlüsselte
Notenübersicht ab (`exams.notes_enc`); der Browser rechnet Ø große (Schulaufgaben), Ø kleine (Kurzarbeiten, AKL) und Gesamt
(Gewichtung je Klasse, Standard 2 : 1). Übungsprüfungen zählen nicht. Das Löschen eines Schuljahres löscht auch seine Klassen.
**Eigene Noten** (Abfrage, Unterrichtsbeitrag, Referat, Beobachtung, Projekt, Sonstiges): „＋ Noten eintragen“ für mehrere auf
einmal, Tipp auf einen Namen für eine Person (ändern, löschen). Jede Note zählt klein, groß oder gar nicht (Beobachtungen
standardmäßig nicht); Tendenzen ±0,25. Gespeichert als ein verschlüsselter Block je Klasse (`classes.marks_enc`, Einträge
`{id, sid, art, d, n, t, w}`); `marks_rev` verhindert, dass zwei Geräte sich überschreiben (der Browser wendet seine Änderung
auf den neuen Stand an).
**Noten importieren** (CSV mit Nachname, Vorname, Note; `;`, Tab oder `,`, Kopfzeile wird erkannt): Titel, klein/groß, Datum →
„Import prüfen“ zeigt je Name die Note (unscharfe Treffer gelb, Zeilen ohne Treffer zum Zuordnen) → eigene Spalte
(`marks.cols` `{id, t, w, d}`, Einträge mit `c`). Spaltenkopf antippen: Titel, Art, Datum, Noten ändern oder Spalte löschen.
**PlanPad** (`drop.php`, Tabelle `drops`): „⇄ PlanPad verbinden“ erzeugt einen Code (`PROBE1.` + Base64url von
`{v, u: …/drop.php, t: Token, k: öffentlicher Schlüssel, c: Klasse}`), der nur einmal angezeigt wird; der Server speichert nur
den Hash des Tokens. PlanPad schickt damit den ganzen Stand seiner Noten der Klasse (Datum, Note, Art, Unterrichtsnotiz,
Vor-/Nachname), verschlüsselt mit dem Schlüssel der Lehrkraft (`K.seal`-Format), per CORS ohne Cookies; jede Sendung
ersetzt die vorige. Der Token erlaubt nur Schreiben in diese eine Klasse. probe ordnet von selbst nur bei gleichem Vor- und
Nachnamen zu; ein eindeutiger Vorname (oder abgekürzter Nachname) ist nur ein Vorschlag und zählt erst nach Bestätigung in
„Zuordnung prüfen“ (`marks.map`, `'-'` = bewusst nicht zuordnen; dort auch jede Zuordnung änderbar). Angezeigt wird die
PlanPad-Klasse, aus der die Noten kommen; passt nicht einmal die Hälfte der Namen, warnt probe „Ist das die richtige Klasse?“; PlanPad-Noten sind in probe nur lesbar, „zählt als“ lässt sich
ändern (`marks.ov`). „Verbindung trennen“ löscht die Ablage.

### Links zu Lernplattform und Cloud-Speicher (DB-Version 42)
- **Cloud-Speicher der Schule** (Admin → Links): Name und allgemeine Startadresse (`settings`, Klartext – nicht geheim). Freigabelinks mit
  Zugangsschlüssel lehnt der Server ab (`plain_url`: kein `?…`/`#…`, keine Pfade wie `/s/…`). Erscheint oben in probe und an jeder Kurs-Kachel in pathfinder.
- **Kurs auf der Lernplattform** (beim Anlegen/Bearbeiten eines Kurses: „Möchtest du deinen Kurs mit der … verlinken?“): `classes.link_enc`,
  im Browser mit dem Klassenschlüssel verschlüsselt (`sealExamDoc`; fehlt der Schlüssel, entsteht er dabei). pathfinder entschlüsselt ihn mit dem
  Schlüssel aus der Kopplung. Name der Lernplattform (Admin) steht auf dem Knopf. Links öffnen die Web-Version in Safari (`target="_blank"`).

## Notizen

Bereich **Notizen** (intern `talks`, früher „Gespräche“): einzelne Gesprächsnotizen mit Schüler:innen, Eltern, Kolleg:innen oder frei – mit wem, Klasse, wann,
wo, Anlass, Thema, Ziele, Notizen, Vereinbarungen, Wiedervorlage, wer informiert ist. Keine Anhänge. Alles verschlüsselt für
die Lehrkraft (Tabelle `talks`: nur Schuljahr und Zeitpunkte im Klartext), automatisch gespeichert und bis zum Eintreffen beim
Server verschlüsselt in IndexedDB gepuffert. Filter, Suche, Wiedervorlagen, Druck, verschlüsselter Export (Passphrase).
Wie beim Coaching: nie automatisch löschen, ab 15. Juli bei jeder Anmeldung an Export/Löschen erinnern; der Admin löscht sie
mit den Coaching-Daten.

## Umfragen

Reiter **Umfragen**: Fragebogen im eingebetteten pathfinder gestalten (Art „Befragung“, Stil Lumi) – leer, aus einer Vorlage
(Feedback zum Unterricht, Klassenklima, Stimmungsbarometer), mit der KI („Umfrage erstellen“) oder als Text einer anderen KI.
Drei Arten der Teilnahme:

- **Anonym – ein QR-Code für alle** (Tafel, Beamer, Moodle). Ergebnisse ab 5 Antworten.
- **Anonym mit Einmal-Codes**: QR-Zettel (8 je A4-Seite) oder Links, mit oder ohne Namen. Jeder Code gilt einmal; verbrauchte
  Codes (`survey_used`) liegen getrennt von den Antworten, Antworten tragen weder Code noch Uhrzeit und eine zufällige Kennung
  (Tabellen `WITHOUT ROWID`). Ergebnisse erst nach dem Beenden (endgültig) und ab 5 Antworten.
- **Mit Namen**: persönliche QR-Codes, die Lehrkraft sieht, wer was geantwortet hat; erneutes Abschicken ersetzt.

Antworten, Teilnehmerliste und der Entwurf des Fragebogens sind mit dem Schlüssel der Lehrkraft verschlüsselt; im Klartext
liegen nur Titel, Gruppe, Zähler und der veröffentlichte Fragebogen (die Fragen). Die Mindestzahl prüft der Server: Vorher
liefert er die Antworten gar nicht aus. Auswertung je Frage (Mittelwert, Verteilung, Raster, Freitexte in zufälliger
Reihenfolge), Druck. Teilnehmende: `u.html?u=<Code>` (Player von pathfinder); auf dem Gerät bleibt nach dem Abschicken nur der
Vermerk „schon teilgenommen“ (IndexedDB, ohne Inhalt) bei anonymen Umfragen.

## Operatoren in Prüfungen der Jahrgangsstufen 5–10 („Pfadi sagt“)

Schon **beim Öffnen und direkt nach dem Generieren** einer Prüfung für einen Kurs der Jgst. 5–10 (Zahl am Anfang des Kursnamens,
nicht Oberstufe) setzt pathfinder (probe gibt `opsPfadi` mit) oben in den
ersten Teil einen Baustein „Figur sagt“ mit Pfadi: „So sind die Arbeitsaufträge gemeint“ und je ein kurzer Satz zu jedem Operator,
der in den Aufgaben vorkommt (Nenne, Beschreibe, Begründe, Berechne, Ordne zu, Gib an …), in der Reihenfolge des ersten Auftretens.
Katalog, Erkennung und Fach-Varianten (z. B. „Berechne“ in Mathematik ohne Einheit) stehen in pathfinder `core/pfops.js` –
derselbe Katalog, mit dem pathfinder Operatoren in Aufgabentexten für Schüler fett hervorhebt; den Baustein baut `app/operatoren.js`.
- Erkannt werden die Du-Form und „… Sie“ (groß), trennbare Verben nur mit ihrem Teil im selben Satz („Ordne … zu“, „Gib … an“).
- Beim Fertigstellen gleicht probe den Baustein noch einmal mit den Aufgaben ab (`pfadiOps` aus pathfinder `core/pfops.js`). Hat die Lehrkraft den Text geändert, bleibt er stehen;
  hat sie den Baustein gelöscht, kommt er nicht wieder (`doc.pfadiOps = 'aus'`).
- Der Baustein ist ein normaler Info-Baustein: er geht unverändert in die Schülerfassung und zählt nicht in die Bewertung.

## Prüfungsformat und Claude-Skill

Prüfungen sind Texte im pathfinder-Textformat mit `Art: Prüfung`. Format, Aufgabenarten und Bewertung stehen in
[PRUEFUNGSFORMAT.md](https://github.com/alphabrumm/pathfinder/blob/main/docs/PRUEFUNGSFORMAT.md) (im Untermodul:
`vendor/pathfinder/docs/PRUEFUNGSFORMAT.md`). Der Claude-Skill **probe-pruefung**
(`vendor/pathfinder/docs/skill/probe-pruefung/SKILL.md`) erstellt damit in jedem Claude-Chat Prüfungen, die probe unter
„Fertige Prüfung laden“ direkt einliest. Beides wird in pathfinder mit `node tools/doku.mjs` aus dem Code erzeugt.
**Ändert sich das Prüfungsformat, muss der Skill aktualisiert werden.**

## Verschlüsselung

Alles wird im Browser verschlüsselt (WebCrypto), der Server speichert nur Chiffretext:

* Jede Lehrkraft hat ein Schlüsselpaar (ECDH P-256). Der private Schlüssel liegt auf dem Server zweimal verschlüsselt:
  mit einem Schlüssel aus dem Passwort (PBKDF2-SHA256, 600 000 Runden) und mit einem aus dem Wiederherstellungscode.
* Aus dem Passwort entstehen zwei getrennte Werte: der **Login-Wert** (geht an den Server, dort mit `password_hash` gespeichert)
  und der **Passwort-Schlüssel** (verlässt den Browser nie). Der Server kennt das Passwort also nicht.
* Prüfungsinhalt mit Lösungen, Lösungsschlüssel und Klassenliste sind für den öffentlichen Schlüssel der Lehrkraft verschlüsselt.
  Im Klartext stehen nur Klasse, Fach, Datum, Art, Titel, Anzahl Aufgaben/Punkte.
* **Schülerfassung** (Aufgaben ohne Lösungen, `exams.student_enc`): AES-256-GCM mit einem zufälligen **Prüfungsschlüssel** je Prüfung.
  Den Schlüssel hat die Lehrkraft für sich verschlüsselt (`exams.skey_enc`); die Schüler bekommen ihn nur über den QR-Code bzw.
  Link (`s.html?c=<Code>#k=<Schlüssel>`, persönlicher QR-Code: Feld `k` in `#p=…`) – der Teil hinter „#“ geht nie an den Server.
  Ohne passenden Schlüssel zeigt die Schülerseite „Bitte den QR-Code neu scannen“, noch vor der Anmeldung. Beim Beenden der Prüfung
  löscht der Server die Schülerfassung. Ältere, noch unverschlüsselte Entwürfe stellt probe beim nächsten Öffnen verschlüsselt neu
  fertig (persönliche QR-Codes dann neu drucken); starten lässt sich eine Prüfung nur noch verschlüsselt (DB v18).
* **Schul-Wiederherstellungsschlüssel** (Admin → Schulschlüssel, DB v19 `school_keys`): Notfallweg für Prüfungsarchive, wenn eine
  Lehrkraft ihre Archive nicht mehr öffnen kann. Schlüsselpaar wie bei den Lehrkräften; der private Teil ist mit der **Schul-Passphrase**
  verschlüsselt (24 Zeichen, 120 Bit, PBKDF2 600 000 Runden). Die Passphrase wird nur einmal angezeigt und als Blatt (PDF) für den Tresor
  der Schulleitung gedruckt – sie steht nie auf dem Server; aktiv wird der Schlüssel erst nach der Bestätigung „ausgedruckt“. Archive
  bekommen einen Empfänger `{t:'school', kid, pub, salt, rounds, priv, k}`: Der private Teil liegt (passphrase-verschlüsselt) im Archiv
  selbst, öffnen geht also mit Datei + Blatt auch ohne Server. Ein neuer Schulschlüssel ersetzt den alten; frühere Archive brauchen
  weiterhin ihr Blatt (Kennung steht im Archiv und auf dem Blatt). „Passphrase vom Blatt prüfen“ für die Tresor-Kontrolle.
  Gilt nur für Prüfungsarchive (bisher: Respizienz-Archive) – nie für Coaching, Gesprächsnotizen oder Fragebögen.
* Startpasswort vom Admin: rechnet ebenfalls der Browser um. Nach einem neuen Startpasswort öffnet nur der
  Wiederherstellungscode die alten Prüfungen wieder.
* **Admin-Passwort verloren** (und kein zweiter Admin): GitHub → Actions → „probe – Notfall-Reset“ mit einem Startpasswort starten.
  Der Workflow legt per FTP `data/notfall.txt` ab (erzeugt mit `node tools/notfall.mjs [Nutzername|*] [Startpasswort]`); probe setzt das
  Konto beim nächsten Aufruf darauf zurück, macht es zum Admin und löscht die Datei (Protokoll in `data/notfall.log`).
  Wer FTP-Zugang hat, hat ohnehin die Kontrolle über den Server – über das Web lässt sich die Datei nicht anlegen.

## Installation auf dem Webspace

1. Ordner per FTP hochladen (oder per GitHub Actions, siehe unten). Nötig: PHP 8.1+ mit `pdo_sqlite`, HTTPS.
2. Aufrufen, Admin-Konto anlegen.
3. Admin → **Sicherheit** prüfen: Die Datenbank darf von außen nicht abrufbar sein. Besser liegt der Datenordner außerhalb
   des Web-Verzeichnisses: `config.local.php` neben `api.php` mit `<?php return ['data' => '/pfad/ausserhalb/probe-daten'];`
4. pathfinder und probe am besten unter derselben Domain betreiben – dann findet probe beim Anlegen die Lernpfade,
   die im selben Browser in pathfinder gespeichert sind.

## Veröffentlichen

`.github/workflows/webspace.yml` überträgt per FTP(S): Push auf `test` → Test-Ordner, Push auf `live` (oder Tag `live-…`) → echter Ordner.

```
git push origin main:test     # auf dem Test-Ordner ausprobieren
git push origin main:live     # freigeben
```

Repository-Secrets: `FTP_SERVER`, `FTP_USERNAME`, `FTP_PASSWORD`, `FTP_DIR`, `FTP_DIR_TEST` (optional Variable `FTP_PROTOCOL`).
`data/` und `config.local.php` auf dem Webspace werden nie überschrieben.

### Testinstanz

Die Testinstanz ist eine zweite, komplett getrennte probe auf demselben Webspace: eigener Ordner (Secret `FTP_DIR_TEST`,
z. B. `/probe-test/`), am besten mit eigener Subdomain (z. B. `test-probe.pandapy.de` → dieser Ordner). Sie hat ihre eigene
Datenbank (`data/` im Test-Ordner) – also eigene Konten und Prüfungen, nichts geht in die echte probe.

* `git push origin <zweig>:test` überträgt einen beliebigen Stand (auch einen Feature-Zweig) in den Test-Ordner.
* Der Test-Deploy schreibt zusätzlich `config.deploy.php`: Programmier-Aufgaben öffnen dort die **Test-Fassung von JPad**
  (`https://alphabrumm.github.io/jpad/`, änderbar mit der Repository-Variable `TEST_APP_JPAD`). Die echte probe nutzt `https://jpad.pandapy.de/`.
* Eigene Einstellungen der Testinstanz gehen weiter in `config.local.php` im Test-Ordner (hat Vorrang).

## Programmier-Aufgaben (JPad, später QPad und FlowPad)

`### JPad: Titel` im Prüfungstext (Aufgabenart `app` in pathfinder): Die Schüler programmieren in JPad, das sich als Vollbild-Fenster
über der Prüfung öffnet; der Stand (Dateien und letzter Programmlauf) ist ihre Antwort und wird wie alle Antworten verschlüsselt.
Mehrere Aufgaben mit `Projekt: Name` bauen am selben Programm weiter. Bewertet wird automatisch nach Ausgabe und Pflicht-Code –
oder mit `Erwartung:` von der Lehrkraft. In der Auswertung öffnet „▶ In JPad öffnen“ den Code des Schülers zum Ausführen.
Adressen der Apps: Standard in `vendor/pathfinder/core/pfapp.js`, sonst `config.local.php` mit `'apps' => ['jpad' => 'https://…/']`.
Wie eine App angebunden wird: `vendor/pathfinder/docs/APP-AUFGABEN.md`.

Von Hand: `python3 tools/paket.py /tmp/probe-out --zip Webspace.zip` baut dasselbe Paket als Zip zum Entpacken im
Wurzelordner. Das Skript hängt an alle Skript- und Style-Verweise `?v=<Commit>` an, damit Safari nach einem Update keine
alten Dateien aus dem Zwischenspeicher verwendet; `.htaccess` setzt dazu `Cache-Control: no-cache`.
Deshalb nie den Repo-Ordner direkt hochladen, sondern immer das Paket.

## Lokal ausprobieren

```
git clone --recursive https://github.com/alphabrumm/probe && cd probe
php -S localhost:8800
```
(Der eingebaute PHP-Server beachtet keine `.htaccess` – der Sicherheitscheck meldet deshalb lokal die Datenbank als abrufbar.)

## Aufbau

| Datei | Zweck |
| --- | --- |
| `index.html`, `app/probe.js`, `app/probe.css` | Oberfläche (Einrichtung, Anmeldung, Prüfungen, Admin) |
| `app/crypto.js` | Schlüssel, Passwort-Ableitung, Ver- und Entschlüsseln |
| `editor.html` | pathfinder, eingebettet (nur Prüfungen), wird als Vollbild-Rahmen geöffnet |
| `api.php`, `intern/db.php` | Schnittstelle und Datenbank (SQLite, eine Datei) |
| `vendor/pathfinder` | pathfinder als Git-Untermodul |

## Presi (HTML-Präsentationen)

Modul „Presi“ (im Konto-Menü einschalten): HTML-Datei öffnen oder hineinziehen, sie läuft im Vollbild in einem abgeschotteten Rahmen
(sandbox ohne `allow-same-origin` – kein Zugriff auf probe). Die letzten fünf Dateien bleiben je Konto nur im Browser (IndexedDB
`probe-presi`), nichts geht an den Server. Code: `app/presi.js`.
