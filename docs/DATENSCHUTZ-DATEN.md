# probe · Datenschutz-Landkarte (Arbeitsfassung für Claude)

Stand: 11. Dezember 2026 · Datenbank v63 (Inbox: Kursschlüssel ohne Scan für verknüpfte Kinder; Testinstanz)
Ansicht für Menschen: Artifact „probe · Datenschutz-Landkarte“ (slug `a3db1f36-bb6b-44d2-8b9e-2eea00686b0a`, https://claude.ai/artifact/MEYw9JDJ6tBaXsw1M147Kf).
Gleiche Fassung im Projekt „Probe & PathFinder“ als `claude/probe-datenschutz-daten.md`.

## Pflegeregel (für jede Sitzung, Chat oder Code)

Bei jedem neuen oder umgebauten Feature in probe/PathFinder prüfen:
1. Kommt eine neue Tabelle/Spalte, ein neues API-Feld, eine Logdatei oder ein Export dazu? (`intern/db.php` migrate_steps, `api.php`, `lti.php`, Dateien unter `data/`)
2. Steht darin etwas über Personen (Schüler, Lehrkräfte) im Klartext, pseudonym oder verschlüsselt? Mit welchem Schlüssel, wer kann lesen?
3. Ändert sich etwas → den Nutzer **ausdrücklich darauf hinweisen** (vor dem Bau, wenn Klartext-Personenbezug neu entsteht), dann diese Datei, die Projekt-Doku und das Artifact (Array `D`, `LOG`, `STAND` im Script) aktualisieren und neu veröffentlichen.
4. Ändert sich nichts → kurz „Datenschutz-Landkarte: keine Änderung“ in der Antwort nennen.

Grundsätze (Entscheidungen des Nutzers als Datenschutzbeauftragter): keine Schülernamen oder sonstigen Schülerdaten im Klartext auf dem Server; keine Namenskopien von Lehrkräften in anderen Tabellen (Anzeige live aus `users`); keine Prüfungsinhalte im Klartext; Coaching nie im Klartext, nie an eine KI.

Kürzel: K = Klartext, P = pseudonym (nur Kennung), V = verschlüsselt, H = nur Hash.
Leser: Srv = Server/Hoster, Lk = Lehrkraft (Eigentümerin), Koll = alle Lehrkräfte, FL = Fachleitung, SB = Schulberatung, Adm = Admin, Kind = Play-Gerät, Tres = Schul-Passphrase.

## Schlüssel
- **persönlich** (Lk/FL/SB): ECDH P-256; privat nur verschlüsselt mit Passwort-Schlüssel (PBKDF2 600 000) und Wiederherstellungscode (200 000).
- **Kursschlüssel**: je Kurs/SOL-Klasse; Kinder per QR; Lk über persönlichen Schlüssel; Server nie.
- **Lehrkräfte-Schlüssel**: schulweit (`sol_tkey`); öffnet SOL-Namenslisten/-Kursschlüssel und seit v52 die Stammdaten der Stammklassen.
- **Prüfungsschlüssel**: je Prüfung, nur Schülerfassung (nach Ende gelöscht).
- **Berichtsschlüssel**: im Ergebniscode, nur eigener Bericht.
- **Coaching-Schlüssel**: je Coaching, für jedes Team-Mitglied verschlüsselt.
- **Schul-Wiederherstellungsschlüssel**: Passphrase im Tresor; nur Archive.
- **Freigabe-Schlüssel**: je geteiltem Lernpfad/App.
- **Namens-Schlüssel** (seit v53): ECDH-Paar; öffentlicher Teil `sol_tkid.npub` im Klartext (neue Lehrkräfte versiegeln damit ihren Namen), privater Teil `npriv_tk` mit dem Lehrkräfte-Schlüssel verschlüsselt.
- **Geräteschlüssel der Kinder** (seit v63, nur verknüpfte Kinder ab Jahrgang 8): ECDH P-256 je Gerät; privater Teil nicht auslesbar in der IndexedDB von Play, öffentlicher Teil an der Schüler-ID (`st_keys.pub`). Öffnet nur Inbox-Päckchen – und darin darf nur ein Kopplungs-Code für einen Unterrichtskurs liegen (Regel in `app/inbox.js`, geprüft mit `node tools/test-inbox.mjs`). Nie Prüfungs-, Coaching-, Stammdaten- oder Lehrkräfte-Schlüssel.
- **Prüfschlüssel der Admins** (seit v53): ECDSA P-256; privat `users.sign_priv` für den persönlichen Schlüssel versiegelt; die Liste der gültigen Prüfschlüssel `sol_tkid.trust_tk` mit dem Lehrkräfte-Schlüssel verschlüsselt (Server kann sie nicht fälschen). Der Lehrkräfte-Schlüssel wird nur an Konten weitergegeben, deren Kürzel und öffentlichen Schlüssel ein Admin unterschrieben hat.

## Daten

| Gruppe | Datenart | Tabellen | Srv | Lesbar für | Schlüssel |
|---|---|---|---|---|---|
| Lk | Kürzel (Pflicht) | users.kuerzel | K | Lk, Koll, FL, SB, Adm; Kinder sehen es nur in Play („Lehrkraft …“) | – |
| Lk | Name (freiwillig) | tnames.enc; users.name nur bis zur Umstellung durch den Admin („Klartext-Namen löschen“), danach leer | V | Koll (wer den Lehrkräfte-Schlüssel hat; neue Lehrkraft erst nach Bestätigung); Kinder nie (Coaching/Umfragen: „deine (Coaching-)Lehrkraft“) | Namens-Schlüssel |
| Lk | Bestätigung des Kontos (Unterschrift, welcher Admin) | users.acc_sig, acc_sig_by | K | – (nicht geheim) | – |
| Lk | Prüfschlüssel des Admins | users.sign_pub / sign_priv; sol_tkid.trust_tk | K / V | Adm / Koll | – / persönlich / Lehrkräfte-Schlüssel |
| Lk | Rollen, Fächer, Fachschaft, prefs | users, user_faecher, fachleitungen | K | Lk, Adm | – |
| Lk | Anlegen, letzter Login, via_lti, pw_lti, seit wann ein Startpasswort gilt (start_at, v54), Abo der Admin-Benachrichtigungen (admin_notify, v54) | users | K | Adm | – |
| Lk | Admin-Benachrichtigungen: Aufgaben als Anzahlen, nächste 5 Prüfungstermine (nur Datum), laufende Prüfungen (Anzahl) – keine Namen, Kürzel, Klassen oder Fächer | berechnet (users, exams, school_keys, sicherungen/protokoll.log, notfall.log; settings.notfall_seen) | K | Adm und Abonnent:innen ohne Admin-Rechte | – |
| Lk | Besitz von Kursen/Prüfungen/Coachings/Umfragen, SOL-Mitglieder | classes, exams, coachings, surveys, sol_members | K | Lk, Koll, Adm | – |
| Lk | Fehlanmeldungen IP + Kürzel (15 min) | login_fails | K | – | – |
| Lk | Klassleitung einer Stammklasse (Konto-ID), angelegt von | st_klassen.kl_user, created_by | K | Koll, Adm | – |
| Lk | Login-Wert; ByCS-Kennung | users.login_hash, lti_uid | H | – | HMAC/Hash |
| Lk | privater Schlüssel | users.priv_pw, priv_rec | V | Lk | Passwort / Wiederherstellungscode |
| Lk | Name in Respizienz/Coaching-Auswertung | respizienz, respizienz_notes, coaching_reports | – (seit v51 leer) | FL, SB live aus users | – |
| S | Kurs-Namensliste inkl. Nachteilsausgleich und – wenn verbunden – der Schüler-ID aus dem Schülerverzeichnis je Kind (seit 11.12.2026) sowie der über die Inbox versorgten Geräte (Schlüssel-Nr., Zeitpunkt, gesehen/gesperrt; v63) | classes.roster_enc | V | Lk | persönlich |
| S | Stammdaten: Name, Geschlecht, Ausbildungsrichtung, Sprachenfolge, weitere Merkmale | st_schueler.data_enc | V | Koll | Lehrkräfte-Schlüssel |
| S | Nachteilsausgleich der Stammklasse inkl. „eingetragen von/am“, Bestätigung der Klassleitung | st_schueler.nta_enc (für jedes Kind vorhanden, auch leer) | V | Koll | Lehrkräfte-Schlüssel |
| S | SOL-Namensliste | classes.sol_roster_tk | V | Koll | Lehrkräfte-Schlüssel |
| S | Name beim Tafel-Code | ucouplings.name_enc | V | Lk | persönlich |
| S | Prüfung: Identität, Antworten, Bewertung (inkl. Stand der App-Aufgaben als Text für die Korrektur), Notenübersicht | participants.identity_enc, answers_enc, prog_enc, exams.grading_enc, notes_enc | V | Lk | persönlich |
| S | Ergebnisbericht, Kommentare | reports, report_comments | V | Lk, Kind (eigener) | Berichtsschlüssel |
| S | Archiv | exams.archive_enc | V | Lk, Tres | persönlich / Schulschlüssel |
| S | Respizienz-Paket, Notizen | respizienz_keys, respizienz_notes.enc | V | FL, Lk | persönlich (je Empfänger) |
| S | Kursnoten; PlanPad-Noten | classes.marks_enc; drops | V | Lk | persönlich |
| S | Lernstand/Abgaben | uprogress.data_enc / mine_enc | V | Lk / Kind | persönlich / Kursschlüssel |
| S | Freitext-Antworten und Fotos handschriftlicher Lösungen in Lernpfad/Challenge (v58) | uprogress.hand_enc | V | Lk | persönlich |
| S | JPad-Code, Kommentare | uedit | V | Lk, Kind | persönlich / Kursschlüssel |
| S | geteilte Projekte inkl. Titel (seit v51) | ushare.data_enc, reply_enc | V | Lk, Kind | persönlich / Kursschlüssel |
| S | Ansagen, Kurs-Links, Apps je Kurs, Prüfungslink in Sperre | uannounce, classes.link_enc, capps, exam_locks.enc | V | Lk, Kind | Kursschlüssel |
| S | KollaBoard-Kärtchen (Text, Farbe, Spalte, angezeigter Name „Vorname N.“) und Spalten des Boards (v61) | ub_items.data_enc, units.doc_enc | V | Lk, alle Kinder des Kurses (Mitschüler sehen Beitrag mit Namen) | Kursschlüssel |
| S | SOL-Aufträge, Prüfungsplan | sol_tasks.data_enc, pdates | V | Lk, Koll, Kind | SOL-Kursschlüssel |
| S | Coaching: Liste, Fragebögen | coachings.roster_enc, coaching_subs | V | Coaching-Team | Coaching-Schlüssel |
| S | Coaching-Notizen | coaching_notes | V | Coach | persönlich |
| S | Coaching-Auswertung (Zahlen) | coaching_reports.enc | V | SB | persönlich |
| S | Gesprächsnotizen | talks | V | Lk | persönlich |
| S | Umfragen: Teilnehmende, Antworten | surveys.roster_enc, survey_answers | V | Lk | persönlich |
| S-pseud | Kennung, Kopplungszeiten, Gerätegruppe | ucouplings | P | Lk | – |
| S-pseud | Schüler-ID je Stammklasse, Anlage-/Änderungszeit | st_schueler | P | Koll | – |
| S-pseud | Kärtchen: Hash des Geheimnisses, Druckdatum; Verknüpfung ByCS-Konto ↔ Schüler-ID mit Datum | st_schueler.card_hash, card_at, lti_uid, linked | H/P | Koll (nur „verknüpft am“, nie die Kennung) | HMAC wie lti_sessions |
| S-pseud | Geräteschlüssel verknüpfter Kinder: öffentlicher Schlüssel je Gerät an der Schüler-ID, angelegt/zuletzt gesehen, gesperrt (v63; nicht für Jahrgang 5–7) | st_keys | P | Koll (jede Lehrkraft kann zu Schüler-IDs ihrer Kurslisten die Schlüssel abrufen – ohne Anmeldung, nur mit dem Ausweis der Schule) | – |
| S-pseud | Inbox-Päckchen: Kopplungs-Code eines Unterrichtskurses (Kurs, Einmal-Geheimnis, Kursschlüssel, Name fürs Gerät), für ein Gerät verschlossen; dazu Kennzeichen (tag), Tag des Einwurfs, abgeholt ja/nein. Kein Absender, kein Kurs im Klartext; Inhalt nach dem Abholen gelöscht, nie Abgeholtes nach 120 Tagen (v63) | st_inbox | V | nur das Gerät des Kindes | Geräteschlüssel |
| ohne | Ausweis „eine Lehrkraft dieser Schule“ für den Einwurf ohne Anmeldung: Hash eines Werts aus dem Lehrkräfte-Schlüssel (v63) | st_gates | H | – | – |
| S-pseud | ByCS-Kennung | lti_sessions, lti_links | H | – | HMAC (pepper.bin) |
| S-pseud | Verknüpfbar beim Server (keine eigene Spalte): Schüler-ID ↔ ByCS-Kennung (st_schueler.lti_uid) ↔ Platz im Kurs (lti_links) – für Kinder, die per Kärtchen verknüpft sind und Play über ByCS mit einem Kurs gekoppelt haben, kennt der Server pseudonym die Kurszugehörigkeit (und damit die Lehrkraft). Besteht seit v60; mit der Inbox entsteht die Kopplung ohne Scan | st_schueler, lti_links, ucouplings | P | – | – |
| S-pseud | Prüfung: Status, Zeiten, Fokus-Verluste, Zuschlag (Minuten) | participants | P | Lk | – |
| S-pseud | Fokus-Zeitpunkte Unterricht | ufokus | P | Lk | – |
| S-pseud | SOL: Empfänger, Fälligkeit, Minuten, Status | sol_tasks, sol_status | P | Lk, Koll | – |
| S-pseud | Ansage gesehen, Sonderrollen, Prüfungssperren | uannounce_seen, uroles, exam_locks | P | Lk | – |
| S-pseud | KollaBoard: wer welches Kärtchen angeheftet hat, Zeitpunkte, gelöscht ja/nein (v61) | ub_items.sid, created, updated, deleted | P | Lk (Name nur im Browser über die Klassenliste); Mitschüler sehen keine Kennung, nur „eigenes Kärtchen ja/nein“ | – |
| S-pseud | Coach ↔ Kind | coaching_assign | P | Lk | – |
| S-pseud | geteiltes Projekt: Art, App | ushare.kind, app | P | Lk | – |
| ohne | Kursname, Schuljahr, Fach | classes | K | alle | – |
| ohne | Stammklasse: Name, Schuljahr, Art (Klasse/Jahrgang), Anzahl Kinder | st_klassen | K | Koll | – |
| ohne | Prüfungs-Rahmendaten | exams | K | Lk, FL | – |
| ohne | Prüfungsentwurf, Lösungen | exams.draft_enc, key_enc | V | Lk | persönlich |
| ohne | Eingaben im KI-Dialog einer Prüfung (Fach, Thema, Aufgabenstile, „Weitere Bemerkungen für die KI“ – Freitext der Lehrkraft) | exams.ki_enc | V | Lk | persönlich |
| ohne | Kopplung Nachholprüfung → Originalprüfung, Respizienz-Paket | exams.nach_of, respizienz.grp | K | Lk, FL | – |
| ohne | Schülerfassung (nach Ende gelöscht) | exams.student_enc | V | Lk, Kind | Prüfungsschlüssel |
| ohne | Lernpfad-Inhalt | lpaths.doc_enc, units.doc_enc | V | Lk, Kind | persönlich / Freigabe / Kursschlüssel |
| S-pseud | Individuelle Challenge: Zuteilung Kennung → Stationen (wer bei welcher Prüfungsaufgabe unter 50 % lag), Herkunft (Prüfungs-ID, Aufgabennummern) | units.doc_enc (assign, verb) | V | Lk (mit Namen), Kinder des Kurses (nur Kennungen; Play zeigt jedem nur die eigenen Stationen) | Kursschlüssel |
| ohne | Plenumstafel (nur Unterrichtsinhalt) | lpaths.plenum_enc | V | Lk | persönlich |
| ohne | Fahrplan einer laufenden Einheit (Tafel mit Startzeit, nur Unterrichtsinhalt) | units.board_enc, board_v | V | Lk, Kind | Kursschlüssel |
| ohne | Challenge für Schnellere: erscheint nach Einheit X | units.after_id | K | Lk | – |
| ohne | Zeitplan einer Einheit: startet/endet von selbst (v62) | units.start_at, end_at | K | Lk, Kind (nur „noch X Tage“) | – |
| ohne | Lernpfad-Titel, Einordnung, Kennzahlen | lpaths.meta, units.title, stats | K | Lk | – |
| ohne | Coaching-Vorlagen, Umfragebögen | ctemplates, surveys.pub_doc | K | Lk | – |

Außerhalb der DB: Hoster-Logs (IP), `data/sicherungen` (volle Kopien, verschlüsselte Inhalte bleiben verschlüsselt: vor Updates und von Hand die letzten 10, dazu täglich bei der Anmeldung eines Admins die letzten 7), `notfall.log` (Kürzel), Play-IndexedDB auf Kindergeräten (seit v63 der private Geräteschlüssel für die Inbox, nicht auslesbar; seit v56 auch Notizblätter mit Handschrift, Fotos und Screenshots – nur dort, nie auf dem Server; die Mappe als PDF mit Name, Notizen, Rechenwegen und Nachweis entsteht ebenfalls nur auf dem Gerät; Aufnahmen und Samples von Podcast-Studio und SamplePad nur dort), SamplePad eigenständig (`apps/samplepad/`: Stand und Samples nur in der IndexedDB dieses Browsers, ohne Server), PlanPad lokal.

## Risiken (Kurzbewertung)
Gesamt: hoch geschützt. Hoch: manipulierter Code auf Server/Repo (Gegenmittel 2FA, Deploy nur per Workflow). Mittel: schwache Lehrkraft-Passwörter (Offline-Angriff nach DB-Diebstahl), entschlüsselte Daten/Exporte im Browser, gemeinsamer Lehrkräfte-Schlüssel (DSB-Freigabe, jährlich neu). Niedrig: Weitergabe des Lehrkräfte-Schlüssels (seit v53 nur an vom Admin unterschriebene Konten; Restrisiko: der Admin unterschreibt, was der Server anzeigt – nur bekannte Konten bestätigen; ein manipulierter Server könnte neuen Lehrkräften einen falschen Namens-Schlüssel geben und so deren Namen erfahren), Metadaten (Zuschlag, Fokus; bei Stammklassen der Zeitpunkt einer Änderung am Nachteilsausgleich, nicht der Inhalt), verlorenes Schülergerät, Schul-Passphrase, Sicherungen/Logs; Inbox (v63): Ein manipulierter Server könnte dem Browser der Lehrkraft einen eigenen Geräteschlüssel als den eines Kindes ausgeben und so den Kursschlüssel eines Unterrichtskurses erhalten (Lernpfade, Ansagen, Arbeitsstände ohne Namen; nie Prüfungen, Noten, Coaching) – Gegenmittel: weitere Geräte stehen im Kurs unter „Neu seit deinem letzten Besuch“, ab dem dritten neuen Gerät in 7 Tagen nur nach Freigabe; der Einwurf ohne Anmeldung verbirgt den Absender in Datenbank und Sicherungen, nicht vor einem Betreiber, der live mitliest (IP, Zeitpunkt).

## Änderungsprotokoll
- v63 (11.12.2026, Testinstanz): Inbox. Geräte per Kärtchen verknüpfter Kinder (ab Jahrgang 8; 5–7 wegen geteilter iPads ausgenommen) hinterlegen einen öffentlichen Schlüssel an der Schüler-ID (st_keys). Der Browser der Lehrkraft verschließt dafür einen Kopplungs-Code des Unterrichtskurses und wirft ihn ohne Anmeldung ein (st_inbox: kein Absender, kein Kurs im Klartext, nur der Tag; Inhalt nach dem Abholen gelöscht). Play löst ihn wie einen persönlichen QR-Code ein – kein Scan. Feste Trennung: nur Unterrichtskurse, nie Prüfungs-, Coaching-, Stammdaten- oder Lehrkräfte-Schlüssel (tools/test-inbox.mjs). Neu pseudonym beim Server: Geräteschlüssel je Schüler-ID mit Zeitpunkten. Berichtigung: Für verknüpfte Kinder, die Play über ByCS gekoppelt haben, kann der Server Schüler-ID und Kurs-Kennung schon seit v60 pseudonym verknüpfen (über die ByCS-Kennung); die frühere Aussage „nicht verknüpfbar“ gilt nur für Kinder ohne ByCS-Verknüpfung. Mit dem Nutzer (DSB) am 11.12.2026 so entschieden. Kein neuer Klartext.
- 11.12.2026 (ohne DB-Änderung, Testinstanz): Kurse mit dem Schülerverzeichnis verbinden. Im Kursformular übernimmt die Lehrkraft Kinder einer Stammklasse (ganz oder Auswahl) oder lässt die Namen des Kurses im Verzeichnis suchen; die Schüler-ID kommt je Kind in die verschlüsselte Namensliste (classes.roster_enc, persönlicher Schlüssel). Der Server kann Kurs und Schülerverzeichnis weiterhin nicht verknüpfen. Kennungen im Kurs (sid) bleiben unverändert. Kein neuer Klartext.
- 11.12.2026 (ohne DB-Änderung, Testinstanz): Individuelle Challenge nach einer Prüfung („Verbesserung …“). Der Browser der Lehrkraft rechnet je Kind die Aufgaben unter 50 % aus und legt die Zuteilung Kennung → Stationen im Lernpfad der Challenge ab (mit dem Kursschlüssel verschlüsselt; der Server sieht weder Zuteilung noch Empfänger, die Einheit gilt für ihn der ganzen Klasse). Kinder können die Zuteilung technisch entschlüsseln, sehen darin aber nur Kennungen, keine Namen; Play zeigt jedem nur die eigenen Stationen. Neu: ut_poll nennt dem Gerät seine eigene Kennung. An die KI gehen nur die Prüfungsaufgaben mit Lösungen – keine Namen, keine Antworten, keine Punkte. Der Bezug Prüfung → Challenge liegt in der verschlüsselten Bewertung (g.indch). Kein neuer Klartext.
- v62 (11.12.2026, Testinstanz): geplante Unterrichtseinheiten – Start- und Endzeit je Einheit (units.start_at, end_at) im Klartext, ohne Personenbezug. Der Server startet und beendet die Einheit zur geplanten Zeit (Prüfung bei jeder Unterrichts-Anfrage). Kein neuer Personenbezug.
- v61 (11.12.2026, Testinstanz): KollaBoard – gemeinsame Pinnwand mit Spalten als Unterrichtseinheit. Kärtchen mit dem Kursschlüssel verschlüsselt (ub_items.data_enc), Server kennt nur den pseudonymen Platz (sid). Neu gegenüber bisher: Beiträge eines Kindes sind für alle Kinder des Kurses sichtbar, immer mit Namen (Vorname + Anfangsbuchstabe, verschlüsselt); die Lehrkraft sieht zusätzlich den Namen laut Klassenliste, kann jedes Kärtchen entfernen (Inhalt wird auf dem Server gelöscht) und das Board sperren. Kein neuer Klartext-Personenbezug.
- v60 (10.12.2026): Schülerverzeichnis – persönliche Kärtchen (Server speichert nur SHA-256 des Geheimnisses) und Verknüpfung mit dem ByCS-Konto (nur HMAC). Neu: pseudonyme Zuordnung ByCS-Konto ↔ Schüler-ID beim Server; Name bleibt verschlüsselt. Kein neuer Klartext-Personenbezug.
- 10.12.2026 (ohne DB-Änderung, Testinstanz): KI-Korrektur auch für App-Aufgaben (FlowPad). In der Auswertung holt der Browser der Lehrkraft den Stand jeder App-Abgabe als Text (Tabelle mit Formeln/Werten, Diagramme) und legt ihn verschlüsselt in exams.grading_enc ab (g.apptext, nur die Lehrkraft kann ihn lesen). In den Export der KI-Korrektur kommt er nur, wenn die Lehrkraft die Aufgabe ankreuzt – wie Freitext und Code ohne Namen (Kennung S-XXXXXX, Namen im Text werden zu [Name]); die Datei entsteht im Browser und geht nur an eine KI, wenn die Lehrkraft sie dort hochlädt. Kein neuer Klartext auf dem Server. Außerdem (live seit 10.12.): Prüfungen laden FlowPad aus der Kopie probe/flowpad/ (abgeschottet, sieht den Browserspeicher von probe nicht); Warnung bei fremden Domains – beides ohne Personendaten.
- v59 (9.12.2026, Testinstanz): Fortschrittsbalken im Live-Dashboard einer Prüfung. Das Schülergerät schickt mit jeder Speicherung den Bearbeitungsstand (beantwortete Aufgaben, Anteil, Punkteanteil) in participants.prog_enc, wie die Antworten mit dem öffentlichen Schlüssel der Lehrkraft verschlüsselt (nur sie kann ihn lesen). Kein neuer Klartext. Ohne DB-Änderung dazu: „Schülersicht“ einer Prüfung (Vorschau im Browser der Lehrkraft ohne Serverkontakt, nichts wird gespeichert; während der Prüfung optional als Testschüler über dessen persönlichen Link) und „Play-Vorschau“ im Unterricht: legt bei Bedarf den erfundenen Testschüler „Test, Schüler“ in der verschlüsselten Namensliste an (classes.roster_enc, persönlich) und koppelt ihn einmal wie per QR-Code; sein Play-Speicher liegt nur im Browser der Lehrkraft (IndexedDB probe-unterricht-test-<Kennung>), getrennt vom echten Play.
- v58 (8.12.2026, Testinstanz): Freitext und Handschrift auch in Lernpfaden und Challenges (ohne XP, die Lehrkraft sieht die Lösung an). Antworten und Schwarz-Weiß-Fotos liegen in uprogress.hand_enc, wie der Stand mit dem öffentlichen Schlüssel der Lehrkraft verschlüsselt (nur sie kann sie lesen), dazu hand_at (Zeitpunkt). Kein neuer Klartext. Auf dem Schülergerät liegen sie im lokalen Speicher von probe; die Geräte-Sicherung (mine_enc) enthält die Fotos nicht. Gelöscht wie der übrige Stand mit der Einheit.
- v57 (8.12.2026, Testinstanz): Nachholprüfung. Neue Prüfung, gekoppelt über exams.nach_of (nur die ID der Originalprüfung); ihre Namensliste (die Lehrkraft kreuzt an, wer nachschreibt) liegt wie jede Namensliste in roster_enc (persönlich), ohne die QR-Codes und Ergebniscodes der ersten Prüfung. Die Eingaben im KI-Dialog werden je Prüfung in exams.ki_enc gemerkt (persönlicher Schlüssel). An die KI geht die alte Prüfung nur als Inhalt (Aufgaben, Lösungen, Punkte) – keine Namen, keine Antworten. Respizienz: Original und Nachholprüfung werden je einzeln für jede Fachleitung verschlüsselt eingereicht und über respizienz.grp (ID) als Paket gekoppelt. Kein neuer Klartext-Personenbezug.
- 7.12.2026 (ohne DB-Änderung): probe-App SamplePad. Eigene Samples (auch Sprachaufnahmen) liegen wie beim Podcast-Studio nur im Speicher von Play auf dem Schülergerät, eigenständig nur in der IndexedDB des Browsers. Zum Server gelangt nur der App-Stand der Einheit (Patterns, Song, Mixer, Titel und Namen der Samples) auf dem bisherigen Weg der App-Stände. Neuer Klartext-Personenbezug auf dem Server: keiner.
- v56 (7.12.2026, Testinstanz): Fahrplan für die Kinder: öffnet die Lehrkraft die Tafel in der laufenden Einheit, liegt sie mit dem Kursschlüssel verschlüsselt in units.board_enc (nur Unterrichtsinhalt und Startzeit, keine Personendaten). Notizblatt in Play (Handschrift, Fotos, Screenshots) und Mappe (PDF) nur auf dem Schülergerät – mit dem Nutzer am 7.12.2026 so abgesprochen. Neuer Klartext-Personenbezug auf dem Server: keiner.
- v55 (6.12.2026, Testinstanz): Plenumstafel am Lernpfad (lpaths.plenum_enc, verschlüsselt mit dem persönlichen Schlüssel, kommt nie auf Schülergeräte); units.after_id (Challenge für Schnellere erscheint erst nach Abgabe des Lernpfads – der Server prüft dazu die vorhandene Abgabe je Kennung). Für die Wiederholung entschlüsselt der Browser der Lehrkraft die letzte Einheit des Kurses und gibt nur Titel, Stationen und Merksätze in den KI-Prompt – keine Schülerdaten. Kein neuer Personenbezug.
- v54 (6.12.2026, Testinstanz): tägliche automatische Sicherung bei der Anmeldung eines Admins (nie während einer Prüfung), 7 bleiben. Admin-Benachrichtigungen auch für Konten ohne Admin-Rechte (Abo); nur Anzahlen und Prüfungstermine, keine Personendaten; neu im Klartext nur die Merker admin_notify und start_at.
- v53 (6.12.2026, Testinstanz): Admin bestätigt Konten per Unterschrift, Lehrkräfte-Schlüssel nur noch an bestätigte Konten (Risiko mittel → niedrig); Namen der Lehrkräfte verschlüsselt (tnames, Namens-Schlüssel), Klartext in users.name nach Schritt 2 gelöscht; Kinder sehen in Coaching-Fragebögen und Umfragen keinen Namen mehr.
- 6.12.2026: Kürzel und Name der Lehrkraft getrennt aufgeführt (Kürzel Pflicht, Name freiwillig; unterschiedliche Sichtbarkeit für Kinder).
- v52 (6.12.2026): Stammklassen (st_klassen, st_schueler): Namen/Stammdaten und Nachteilsausgleich nur verschlüsselt mit dem Lehrkräfte-Schlüssel (DSB-Freigabe 3.12.2026: alle Lehrkräfte dürfen Stammdaten sehen); neu im Klartext nur Klassenname/Schuljahr und die Klassleitung als Konto-ID (für die Rechteprüfung). nta_enc wird für jedes Kind geschrieben, damit nicht sichtbar ist, wer einen Nachteilsausgleich hat.
- v51 (6.12.2026): Risiko Schlüsselweitergabe erfasst. keine Namenskopien von Lehrkräften mehr (Respizienz, Coaching-Auswertung); ushare.title nur noch verschlüsselt; Migration mit secure_delete.
- v50 (5.12.2026): Bestandsaufnahme, keine Schülernamen im Klartext.
