<?php
// probe – Datenbank (eine SQLite-Datei) und Grundeinstellungen.
// Der Datenordner liegt standardmäßig in data/ (per .htaccess gesperrt). Besser außerhalb des Web-Verzeichnisses:
// dazu config.local.php anlegen mit  <?php return ['data' => '/pfad/ausserhalb/probe-daten'];

declare(strict_types=1);
date_default_timezone_set('Europe/Berlin'); // Schuljahr, Tagesgrenzen und Namen der Sicherungen unabhängig von der Zeitzone des Servers (Audit B3)

function probe_config(): array {
    static $c = null;
    if ($c !== null) return $c;
    $c = ['data' => dirname(__DIR__) . '/data'];
    // config.deploy.php schreibt nur der Test-Deploy (z. B. Adresse der Test-Fassung von JPad); config.local.php hat Vorrang
    $deploy = dirname(__DIR__) . '/config.deploy.php';
    if (is_file($deploy)) { $x = require $deploy; if (is_array($x)) $c = array_merge($c, $x); }
    $local = dirname(__DIR__) . '/config.local.php';
    if (is_file($local)) { $x = require $local; if (is_array($x)) $c = array_merge($c, $x); }
    return $c;
}

function data_dir(): string {
    $d = rtrim(probe_config()['data'], '/');
    if (!is_dir($d)) { mkdir($d, 0770, true); }
    // Schutz, falls der Ordner im Web-Verzeichnis liegt (Apache); zusätzlich leere index.html
    if (!is_file("$d/.htaccess")) file_put_contents("$d/.htaccess", "Require all denied\nDeny from all\n");
    if (!is_file("$d/index.html")) file_put_contents("$d/index.html", '');
    return $d;
}

/** Geheimnis des Servers (für Schein-Salze unbekannter Kürzel) */
function server_secret(): string {
    $f = data_dir() . '/secret.key';
    if (!is_file($f)) file_put_contents($f, bin2hex(random_bytes(32)));
    return trim((string)file_get_contents($f));
}

function db(): PDO {
    static $pdo = null;
    if ($pdo) return $pdo;
    $pdo = new PDO('sqlite:' . data_dir() . '/probe.sqlite', null, null, [
        PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
        PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
    ]);
    // synchronous = NORMAL: im WAL-Modus wartet nicht jedes Speichern auf die Festplatte (erst beim Checkpoint). Sicher bei Abstürzen von PHP/probe;
    // nur bei einem Stromausfall des Servers könnten die letzten Sekunden fehlen. Der Speicher des Hosters hängt sonst ab und zu mehrere Sekunden.
    $pdo->exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
    migrate($pdo);
    return $pdo;
}

const FAECHER = ['Berufliche Orientierung', 'Biologie', 'Chemie', 'Deutsch', 'Englisch', 'Ethik', 'Evangelische Religionslehre',
    'Französisch', 'Geographie', 'Geschichte', 'Griechisch', 'Informatik', 'Islamischer Unterricht', 'Israelitische Religionslehre',
    'Italienisch', 'Katholische Religionslehre', 'Kunst', 'Latein', 'Mathematik', 'Musik', 'Natur und Technik', 'Orthodoxe Religionslehre',
    'Physik', 'Politik und Gesellschaft', 'Russisch', 'Sozialpraktische Grundbildung', 'Spanisch', 'Sport', 'Wirtschaft und Recht',
    'Wirtschaftsinformatik'];

const ARTEN = ['Schulaufgabe', 'Kurzarbeit', 'AKL', 'Übungsprüfung'];

/* ---------- Sicherungen: vollständige Kopie der Datenbank in data/sicherungen/ (nicht abrufbar, wie data/) ---------- */
const DB_VERSION = 79;
/** eingebaute probe-Apps (Kennung → Fach; leer = Beispiel-App für alle Fächer) – wie BUILTIN in app/papps.js. Freigabe je Lehrkraft in papp_grants, dazu „eigene“ */
const PAPP_BUILTIN = ['jpad' => 'Informatik', 'qpad' => 'Informatik', 'flowpad' => '', 'hyperpad' => 'Informatik', 'weos' => 'Informatik',
    'zellaufbau' => '', 'textwerkstatt' => '', 'quellenwerkbank' => '', 'skillbox' => '', 'sprachwerkstatt' => '', 'podcaststudio' => '', 'samplepad' => '', 'chemietoolbox' => '', 'textefolien' => '', 'rechenweg' => '', 'inspectormusic' => '', 'farbenlehre' => '', 'stromkreislabor' => '', 'experiment' => ''];     // bei jeder neuen Migration erhöhen
const BACKUP_KEEP = 10;    // so viele Sicherungen (vor Updates, manuell) bleiben, ältere werden gelöscht
const LOESCH_KEEP = 20;    // Sicherungen direkt vor einem Löschen im Admin-Bereich („-loeschen-“): eigene Gruppe, …
const LOESCH_TAGE = 30;    // … und nach 30 Tagen weg (sonst blieben gelöschte Daten auf Dauer liegen)
const AUTO_KEEP = 7;       // tägliche automatische Sicherungen (bei der Anmeldung eines Admins): eine Woche
function backup_dir(): string { $d = data_dir() . '/sicherungen'; if (!is_dir($d)) mkdir($d, 0770, true); return $d; }
function backup_log(string $m): void { @file_put_contents(backup_dir() . '/protokoll.log', date('Y-m-d H:i:s') . " $m\n", FILE_APPEND); }
/** in sich stimmige Kopie (auch bei laufendem Betrieb); Rückgabe: Dateiname oder null */
function db_snapshot(PDO $pdo, string $why): ?string {
    $why = preg_replace('~[^a-z0-9-]~', '', strtolower($why)) ?: 'manuell';
    $name = 'probe-' . date('Y-m-d-His') . "-$why-" . bin2hex(random_bytes(2)) . '.sqlite'; $f = backup_dir() . "/$name";
    try { $pdo->exec('VACUUM INTO ' . $pdo->quote($f)); }
    catch (Throwable $e) { // ältere SQLite ohne VACUUM INTO: Protokoll in die Datei übernehmen, dann kopieren
        try { $pdo->exec('PRAGMA wal_checkpoint(TRUNCATE)'); if (!@copy(data_dir() . '/probe.sqlite', $f)) throw new RuntimeException('Kopieren fehlgeschlagen'); }
        catch (Throwable $e2) { @unlink($f); backup_log("FEHLER ($why): " . $e->getMessage() . ' / ' . $e2->getMessage()); return null; }
    }
    @chmod($f, 0640); backup_log("angelegt $name (" . round(filesize($f) / 1024) . ' KB)');
    $all = glob(backup_dir() . '/probe-*.sqlite') ?: []; usort($all, fn($a, $b) => filemtime($b) <=> filemtime($a) ?: strcmp($b, $a));
    $art = fn($f) => str_contains(basename($f), '-auto-') ? 'auto' : (str_contains(basename($f), '-loeschen-') ? 'loeschen' : '');
    foreach (['auto' => AUTO_KEEP, 'loeschen' => LOESCH_KEEP, '' => BACKUP_KEEP] as $k => $keep) { // Gruppen getrennt zählen – tägliche verdrängen keine Sicherung vor einem Update oder Löschen
        $g = array_values(array_filter($all, fn($f) => $art($f) === $k));
        foreach (array_slice($g, $keep) as $old) { @unlink($old); backup_log('gelöscht ' . basename($old) . ' (nur die letzten ' . $keep . ($k === 'auto' ? ' täglichen' : ($k ? ' vor einem Löschen' : '')) . ' bleiben)'); }
    }
    return $name;
}
/** Sicherungen „vor dem Löschen“ (Datenbank und Projekte der Kinder) nach 30 Tagen entfernen */
function loesch_sweep(): void {
    foreach (array_merge(glob(backup_dir() . '/probe-*-loeschen-*.sqlite') ?: [], glob(backup_dir() . '/projloesch-*.sqlite') ?: []) as $f)
        if ((int)@filemtime($f) < time() - LOESCH_TAGE * 86400 && @unlink($f)) backup_log('gelöscht ' . basename($f) . ' (Sicherung vor dem Löschen, älter als ' . LOESCH_TAGE . ' Tage)');
}

/** Datenbank auf den neuesten Stand bringen: vorher eine Sicherung, dann alles in einer Transaktion (ganz oder gar nicht) */
function migrate(PDO $pdo): void {
    $v = (int)$pdo->query('PRAGMA user_version')->fetchColumn();
    if ($v >= DB_VERSION) return;
    if ($v > 0 && db_snapshot($pdo, "vor-v$v-auf-v" . DB_VERSION) === null) { // ohne Sicherung kein Umbau: Datenbank bleibt unverändert, nächster Aufruf versucht es erneut
        backup_log("Umbau v$v → v" . DB_VERSION . ' abgebrochen: Sicherung fehlgeschlagen');
        if (!headers_sent()) { http_response_code(503); header('Content-Type: application/json; charset=utf-8'); header('Retry-After: 60'); }
        echo json_encode(['error' => "probe wird gerade aktualisiert, aber die Sicherung der Datenbank vor dem Umbau ist fehlgeschlagen (z. B. Speicherplatz voll). Die Daten sind unverändert (Stand v$v). Bitte den Admin informieren: Protokoll in data/sicherungen/protokoll.log."], JSON_UNESCAPED_UNICODE);
        exit;
    }
    $pdo->exec('BEGIN IMMEDIATE'); // ein zweiter gleichzeitiger Aufruf wartet und findet dann den neuen Stand vor
    try {
        $v = (int)$pdo->query('PRAGMA user_version')->fetchColumn();
        if ($v < DB_VERSION) migrate_steps($pdo, $v);
        $pdo->exec('COMMIT');
    } catch (Throwable $e) { $pdo->exec('ROLLBACK'); throw $e; }
}
function migrate_steps(PDO $pdo, int $v): void {
    if ($v < 1) {
        $pdo->exec(<<<SQL
        CREATE TABLE users (
            id INTEGER PRIMARY KEY, kuerzel TEXT NOT NULL UNIQUE COLLATE NOCASE, name TEXT NOT NULL DEFAULT '',
            is_admin INTEGER NOT NULL DEFAULT 0,
            salt TEXT NOT NULL, login_hash TEXT NOT NULL,          -- Login-Wert (im Browser aus dem Passwort abgeleitet), hier nochmals gehasht
            pub_key TEXT, priv_pw TEXT, rec_salt TEXT, priv_rec TEXT, -- Schlüsselpaar: privat nur verschlüsselt (Passwort bzw. Wiederherstellungscode)
            must_setup INTEGER NOT NULL DEFAULT 1,                  -- 1 = Startpasswort, beim nächsten Anmelden eigenes Passwort wählen
            created INTEGER NOT NULL, last_login INTEGER
        );
        CREATE TABLE fachschaften (id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE COLLATE NOCASE);
        CREATE TABLE faecher (
            id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE COLLATE NOCASE, sort INTEGER NOT NULL DEFAULT 0, aktiv INTEGER NOT NULL DEFAULT 1,
            fachschaft_id INTEGER REFERENCES fachschaften(id) ON DELETE SET NULL
        );
        CREATE TABLE fachleitungen (
            user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            fachschaft_id INTEGER NOT NULL REFERENCES fachschaften(id) ON DELETE CASCADE,
            PRIMARY KEY (user_id, fachschaft_id)
        );
        CREATE TABLE exams (
            id INTEGER PRIMARY KEY, owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            schuljahr TEXT NOT NULL, klasse TEXT NOT NULL, fach_id INTEGER REFERENCES faecher(id) ON DELETE SET NULL, fach TEXT NOT NULL DEFAULT '',
            datum TEXT NOT NULL DEFAULT '', art TEXT NOT NULL DEFAULT '', titel TEXT NOT NULL DEFAULT '',
            erwartet INTEGER NOT NULL DEFAULT 0, dauer INTEGER NOT NULL DEFAULT 0, pin_on INTEGER NOT NULL DEFAULT 1, skala TEXT NOT NULL DEFAULT 'noten',
            status TEXT NOT NULL DEFAULT 'entwurf',
            draft_enc TEXT, key_enc TEXT, student_doc TEXT, roster_enc TEXT, roster_n INTEGER NOT NULL DEFAULT 0,
            aufgaben INTEGER NOT NULL DEFAULT 0, punkte REAL NOT NULL DEFAULT 0, fertig INTEGER NOT NULL DEFAULT 0,
            created INTEGER NOT NULL, updated INTEGER NOT NULL
        );
        CREATE INDEX exams_owner ON exams(owner_id, schuljahr);
        CREATE TABLE login_fails (ip TEXT NOT NULL, kuerzel TEXT NOT NULL, t INTEGER NOT NULL);
        PRAGMA user_version = 1;
        SQL);
        $st = $pdo->prepare('INSERT INTO faecher (name, sort) VALUES (?, ?)');
        foreach (FAECHER as $i => $f) $st->execute([$f, $i * 10]);
    }
    if ($v < 2) { // Fächer, die eine Lehrkraft unterrichtet (legt der Admin an, die Lehrkraft kann ergänzen)
        $pdo->exec(<<<SQL
        CREATE TABLE user_faecher (
            user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            fach_id INTEGER NOT NULL REFERENCES faecher(id) ON DELETE CASCADE,
            PRIMARY KEY (user_id, fach_id)
        );
        PRAGMA user_version = 2;
        SQL);
    }
    if ($v < 3) { // Durchführung und Auswertung
        $pdo->exec(<<<SQL
        ALTER TABLE exams ADD COLUMN code TEXT;
        ALTER TABLE exams ADD COLUMN pin TEXT NOT NULL DEFAULT '';
        ALTER TABLE exams ADD COLUMN join_open INTEGER NOT NULL DEFAULT 1;
        ALTER TABLE exams ADD COLUMN opened INTEGER;
        ALTER TABLE exams ADD COLUMN closed INTEGER;
        ALTER TABLE exams ADD COLUMN ended INTEGER;
        ALTER TABLE exams ADD COLUMN grading_enc TEXT;
        ALTER TABLE exams ADD COLUMN published INTEGER;
        ALTER TABLE exams ADD COLUMN expires INTEGER;
        CREATE UNIQUE INDEX exams_code ON exams(code);
        CREATE TABLE participants (
            id INTEGER PRIMARY KEY, exam_id INTEGER NOT NULL REFERENCES exams(id) ON DELETE CASCADE,
            token_hash TEXT NOT NULL UNIQUE, identity_enc TEXT NOT NULL,     -- Name und Ergebniscode, verschlüsselt für die Lehrkraft
            status TEXT NOT NULL DEFAULT 'aktiv',                            -- aktiv | abgegeben
            joined INTEGER NOT NULL, last_seen INTEGER NOT NULL, saved INTEGER, n_saves INTEGER NOT NULL DEFAULT 0,
            zuschlag INTEGER NOT NULL DEFAULT 0, fokus INTEGER NOT NULL DEFAULT 0, imported INTEGER NOT NULL DEFAULT 0,
            answers_enc TEXT                                                 -- letzter Stand der Antworten, verschlüsselt für die Lehrkraft
        );
        CREATE INDEX participants_exam ON participants(exam_id);
        CREATE TABLE reports (rid TEXT PRIMARY KEY, exam_id INTEGER NOT NULL REFERENCES exams(id) ON DELETE CASCADE, report_enc TEXT NOT NULL, expires INTEGER NOT NULL);
        CREATE TABLE report_comments (id INTEGER PRIMARY KEY, exam_id INTEGER NOT NULL REFERENCES exams(id) ON DELETE CASCADE, rid TEXT NOT NULL, comment_enc TEXT NOT NULL, created INTEGER NOT NULL, gelesen INTEGER NOT NULL DEFAULT 0);
        CREATE TABLE join_fails (k TEXT NOT NULL, ip TEXT NOT NULL, t INTEGER NOT NULL);
        PRAGMA user_version = 3;
        SQL);
    }
    if ($v < 4) { // Zeit für alle verlängern, automatische Abgabe abschaltbar
        $pdo->exec(<<<SQL
        ALTER TABLE exams ADD COLUMN verlaengert INTEGER NOT NULL DEFAULT 0;   -- Minuten für alle
        ALTER TABLE exams ADD COLUMN auto_abgabe INTEGER NOT NULL DEFAULT 1;   -- bei 0:00 automatisch abgeben
        ALTER TABLE exams ADD COLUMN auto_set INTEGER;                         -- wann die automatische Abgabe zuletzt eingeschaltet wurde
        PRAGMA user_version = 4;
        SQL);
    }
    if ($v < 5) { // Beispielprüfungen je Lehrkraft (einmalig angelegt)
        $pdo->exec(<<<SQL
        ALTER TABLE users ADD COLUMN demo INTEGER NOT NULL DEFAULT 0;
        PRAGMA user_version = 5;
        SQL);
    }
    if ($v < 6) { // Demo-Modus: vorübergehende Konten ohne Anmeldung
        $pdo->exec(<<<SQL
        ALTER TABLE users ADD COLUMN is_demo INTEGER NOT NULL DEFAULT 0;
        PRAGMA user_version = 6;
        SQL);
    }
    if ($v < 7) { // Respizienz: korrigierte Prüfung mit Klarnamen an die Fachleitung (verschlüsselt je Empfänger)
        $pdo->exec(<<<SQL
        CREATE TABLE respizienz (
            id INTEGER PRIMARY KEY, exam_id INTEGER REFERENCES exams(id) ON DELETE SET NULL, owner_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
            lehrkraft TEXT NOT NULL DEFAULT '', fachschaft_id INTEGER REFERENCES fachschaften(id) ON DELETE SET NULL,
            schuljahr TEXT NOT NULL, klasse TEXT NOT NULL, fach TEXT NOT NULL, art TEXT NOT NULL, datum TEXT NOT NULL, titel TEXT NOT NULL DEFAULT '', teilnehmer INTEGER NOT NULL DEFAULT 0,
            created INTEGER NOT NULL, status TEXT NOT NULL DEFAULT 'eingereicht',   -- eingereicht | gesehen | abgezeichnet
            seen INTEGER, signed INTEGER, signer_id INTEGER REFERENCES users(id) ON DELETE SET NULL, signer TEXT NOT NULL DEFAULT '',
            note_enc TEXT                                                      -- Bemerkung der Fachleitung, verschlüsselt für die Lehrkraft
        );
        CREATE INDEX respizienz_exam ON respizienz(exam_id);
        CREATE TABLE respizienz_keys (resp_id INTEGER NOT NULL REFERENCES respizienz(id) ON DELETE CASCADE, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            data_enc TEXT NOT NULL, PRIMARY KEY (resp_id, user_id));
        PRAGMA user_version = 7;
        SQL);
    }
    if ($v < 8) { // Respizienz: Rückfrage an die Lehrkraft, Notizen der Fachleitung (je Empfänger verschlüsselt), erneutes Einreichen behält den Verlauf
        $pdo->exec(<<<SQL
        ALTER TABLE respizienz ADD COLUMN updated INTEGER;                  -- zuletzt (erneut) eingereicht
        ALTER TABLE respizienz ADD COLUMN rueck INTEGER;                    -- Rückfrage an die Lehrkraft gestellt
        CREATE TABLE respizienz_notes (
            id INTEGER PRIMARY KEY, resp_id INTEGER NOT NULL REFERENCES respizienz(id) ON DELETE CASCADE,
            author_id INTEGER REFERENCES users(id) ON DELETE SET NULL, author TEXT NOT NULL DEFAULT '', created INTEGER NOT NULL,
            for_teacher INTEGER NOT NULL DEFAULT 0, kind TEXT NOT NULL DEFAULT 'notiz', -- notiz | rueckfrage | abgezeichnet
            enc TEXT NOT NULL                                                   -- JSON { user_id: verschlüsselter Text } – nur die Empfänger können lesen
        );
        CREATE INDEX respizienz_notes_resp ON respizienz_notes(resp_id);
        PRAGMA user_version = 8;
        SQL);
    }
    if ($v < 9) { // Persönliche QR-Codes: Schüler melden sich mit einem eigenen QR-Code an (Prüfungscode wird dafür schon vor dem Start vergeben)
        $pdo->exec(<<<SQL
        ALTER TABLE exams ADD COLUMN pqr INTEGER NOT NULL DEFAULT 0;
        PRAGMA user_version = 9;
        SQL);
    }
    if ($v < 10) { // Coaching: Fragebogen der Schüler (verschlüsselt für die Klassleitung), Gesprächsnotizen, anonymisierte Auswertung für die Schulberatung
        $pdo->exec(<<<SQL
        ALTER TABLE users ADD COLUMN is_berater INTEGER NOT NULL DEFAULT 0;
        CREATE TABLE coachings (
            id INTEGER PRIMARY KEY, owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            schuljahr TEXT NOT NULL, klasse TEXT NOT NULL, titel TEXT NOT NULL DEFAULT '',
            vorlage TEXT NOT NULL, gbogen TEXT NOT NULL,                     -- Reflexionsbogen der Schüler, Gesprächsbogen der Lehrkraft
            code TEXT NOT NULL UNIQUE, open INTEGER NOT NULL DEFAULT 1,       -- Fragebogen annehmen?
            roster_enc TEXT, roster_n INTEGER NOT NULL DEFAULT 0,             -- Klassenliste mit persönlichen Schlüsseln, verschlüsselt
            tids TEXT NOT NULL DEFAULT '[]',                                  -- Prüfwerte der persönlichen Schlüssel (SHA-256), nicht umkehrbar
            exported INTEGER, reported INTEGER, created INTEGER NOT NULL, updated INTEGER NOT NULL
        );
        CREATE INDEX coachings_owner ON coachings(owner_id, schuljahr);
        CREATE TABLE coaching_subs (
            coaching_id INTEGER NOT NULL REFERENCES coachings(id) ON DELETE CASCADE, tid TEXT NOT NULL,
            identity_enc TEXT NOT NULL, answers_enc TEXT NOT NULL, at INTEGER NOT NULL, n INTEGER NOT NULL DEFAULT 1,
            PRIMARY KEY (coaching_id, tid)
        );
        CREATE TABLE coaching_notes (
            coaching_id INTEGER NOT NULL REFERENCES coachings(id) ON DELETE CASCADE, tid TEXT NOT NULL,
            note_enc TEXT NOT NULL, done INTEGER NOT NULL DEFAULT 0, updated INTEGER NOT NULL,
            PRIMARY KEY (coaching_id, tid)
        );
        CREATE TABLE coaching_reports (
            id INTEGER PRIMARY KEY, coaching_id INTEGER UNIQUE REFERENCES coachings(id) ON DELETE SET NULL,
            owner_id INTEGER REFERENCES users(id) ON DELETE SET NULL, lehrkraft TEXT NOT NULL DEFAULT '',
            schuljahr TEXT NOT NULL, klasse TEXT NOT NULL, jgst INTEGER NOT NULL DEFAULT 0, vorlage TEXT NOT NULL DEFAULT '',
            enc TEXT NOT NULL, created INTEGER NOT NULL                       -- JSON { user_id: verschlüsselte Zahlen } – nur die Schulberatung kann lesen
        );
        PRAGMA user_version = 10;
        SQL);
    }
    if ($v < 11) { // Umfragen: Fragebogen aus pathfinder (Befragung), anonym (Tafel-QR), anonym mit Einmal-Codes oder mit Namen
        $pdo->exec(<<<SQL
        CREATE TABLE surveys (
            id INTEGER PRIMARY KEY, owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            schuljahr TEXT NOT NULL, gruppe TEXT NOT NULL DEFAULT '', titel TEXT NOT NULL DEFAULT '',
            mode TEXT NOT NULL,                                               -- tafel | einmal | name
            code TEXT NOT NULL UNIQUE, open INTEGER NOT NULL DEFAULT 0, ended INTEGER,
            doc_enc TEXT,                                                     -- Fragebogen zum Bearbeiten, verschlüsselt für die Lehrkraft
            pub_doc TEXT,                                                     -- veröffentlichter Fragebogen (nur Fragen, für die Teilnehmenden)
            roster_enc TEXT, roster_n INTEGER NOT NULL DEFAULT 0,             -- Teilnehmende bzw. Einmal-Codes, verschlüsselt
            tids TEXT NOT NULL DEFAULT '[]',                                  -- Prüfwerte der Codes (SHA-256)
            created INTEGER NOT NULL, updated INTEGER NOT NULL
        );
        CREATE INDEX surveys_owner ON surveys(owner_id, schuljahr);
        -- Antworten: verschlüsselt für die Lehrkraft. Anonyme Antworten tragen weder Code noch Zeit, ihre Kennung ist zufällig
        -- (WITHOUT ROWID: gespeichert nach Kennung, nicht nach Eingang) – so lässt sich keine Antwort einem Code zuordnen.
        CREATE TABLE survey_answers (survey_id INTEGER NOT NULL REFERENCES surveys(id) ON DELETE CASCADE, k TEXT NOT NULL, answers_enc TEXT NOT NULL,
            PRIMARY KEY (survey_id, k)) WITHOUT ROWID;
        -- verbrauchte Einmal-Codes, getrennt von den Antworten
        CREATE TABLE survey_used (survey_id INTEGER NOT NULL REFERENCES surveys(id) ON DELETE CASCADE, tid TEXT NOT NULL,
            PRIMARY KEY (survey_id, tid)) WITHOUT ROWID;
        PRAGMA user_version = 11;
        SQL);
    }
    if ($v < 12) { // Coaching-Vorlagen der Schule: von der Schulberatung in pathfinder gestaltet (nur Fragen, keine Personendaten)
        $pdo->exec(<<<SQL
        CREATE TABLE ctemplates (
            id INTEGER PRIMARY KEY, owner_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
            kind TEXT NOT NULL,                                               -- reflexion | gespraech
            label TEXT NOT NULL DEFAULT '', doc TEXT NOT NULL, spec TEXT NOT NULL, -- pathfinder-Dokument, daraus die Vorlage
            active INTEGER NOT NULL DEFAULT 0, created INTEGER NOT NULL, updated INTEGER NOT NULL
        );
        ALTER TABLE coachings ADD COLUMN rspec TEXT;                          -- Kopie der Schulvorlage (Selbstreflexion) beim Anlegen
        ALTER TABLE coachings ADD COLUMN gspec TEXT;                          -- Kopie der Schulvorlage (Gesprächsbogen)
        PRAGMA user_version = 12;
        SQL);
    }
    if ($v < 13) { // Gespräche: einzelne Gesprächsnotizen (Schüler:in, Eltern, Kollegium …) – alles verschlüsselt für die Lehrkraft
        $pdo->exec(<<<SQL
        CREATE TABLE talks (
            id INTEGER PRIMARY KEY, owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            schuljahr TEXT NOT NULL, enc TEXT NOT NULL,                       -- wer, wann, wo, Thema, Ziele, Notizen, Vereinbarungen: nur verschlüsselt
            exported INTEGER, created INTEGER NOT NULL, updated INTEGER NOT NULL
        );
        CREATE INDEX talks_owner ON talks(owner_id, schuljahr);
        PRAGMA user_version = 13;
        SQL);
    }
    if ($v < 14) { // Klassen: Lerngruppe der Lehrkraft mit Namensliste (verschlüsselt); Prüfungen und Coachings übernehmen sie
        $pdo->exec(<<<SQL
        CREATE TABLE classes (
            id INTEGER PRIMARY KEY, owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            schuljahr TEXT NOT NULL, name TEXT NOT NULL, fach_id INTEGER REFERENCES faecher(id) ON DELETE SET NULL, fach TEXT NOT NULL DEFAULT '',
            roster_enc TEXT, roster_n INTEGER NOT NULL DEFAULT 0,             -- Namen (mit fester Kennung je Schüler), verschlüsselt
            gewicht INTEGER NOT NULL DEFAULT 2,                               -- große : kleine Leistungsnachweise = gewicht : 1
            created INTEGER NOT NULL, updated INTEGER NOT NULL
        );
        CREATE INDEX classes_owner ON classes(owner_id, schuljahr);
        ALTER TABLE exams ADD COLUMN class_id INTEGER REFERENCES classes(id) ON DELETE SET NULL;
        ALTER TABLE exams ADD COLUMN notes_enc TEXT;                         -- Notenübersicht der Auswertung (für die Klasse), verschlüsselt
        ALTER TABLE coachings ADD COLUMN class_id INTEGER REFERENCES classes(id) ON DELETE SET NULL;
        PRAGMA user_version = 14;
        SQL);
    }
    if ($v < 15) { // Klassen: eigene Noten (mündlich, Referat, Beobachtung …), verschlüsselt; rev gegen gleichzeitiges Speichern auf zwei Geräten
        $pdo->exec(<<<SQL
        ALTER TABLE classes ADD COLUMN marks_enc TEXT;
        ALTER TABLE classes ADD COLUMN marks_rev INTEGER NOT NULL DEFAULT 0;
        PRAGMA user_version = 15;
        SQL);
    }
    if ($v < 16) { // PlanPad → probe: Ablage je Klasse (nur schreiben mit Token; Inhalt mit dem Schlüssel der Lehrkraft verschlüsselt)
        $pdo->exec(<<<SQL
        CREATE TABLE drops (
            id INTEGER PRIMARY KEY, owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            class_id INTEGER NOT NULL UNIQUE REFERENCES classes(id) ON DELETE CASCADE,
            token_hash TEXT NOT NULL UNIQUE, data_enc TEXT, n INTEGER NOT NULL DEFAULT 0,  -- letzter Stand aus PlanPad (Noten mit Notiz), verschlüsselt
            created INTEGER NOT NULL, updated INTEGER
        );
        PRAGMA user_version = 16;
        SQL);
    }
    if ($v < 17) { // Einstellungen je Lehrkraft (welche Bereiche im Menü stehen, PlanPad-Kopplung) – nichts Personenbezogenes über SuS
        $pdo->exec(<<<SQL
        ALTER TABLE users ADD COLUMN prefs TEXT;
        UPDATE users SET prefs = '{"notizen":' || CASE WHEN EXISTS (SELECT 1 FROM talks t WHERE t.owner_id = users.id) THEN 'true' ELSE 'false' END
            || ',"umfragen":' || CASE WHEN EXISTS (SELECT 1 FROM surveys s WHERE s.owner_id = users.id) THEN 'true' ELSE 'false' END || '}'; -- wer sie schon nutzt, behält sie im Menü
        PRAGMA user_version = 17;
        SQL);
    }
    if ($v < 18) { // Schülerfassung nur noch verschlüsselt (Schlüssel kennt nur die Lehrkraft, Schüler bekommen ihn über den QR-Code); nach dem Ende gelöscht
        $pdo->exec(<<<SQL
        ALTER TABLE exams ADD COLUMN skey_enc TEXT;     -- Prüfungsschlüssel, verschlüsselt für die Lehrkraft
        ALTER TABLE exams ADD COLUMN student_enc TEXT;  -- Schülerfassung, AES-GCM mit dem Prüfungsschlüssel
        UPDATE exams SET student_doc = NULL WHERE status IN ('beendet', 'veroeffentlicht');
        PRAGMA user_version = 18;
        SQL);
    }
    if ($v < 19) { // Schul-Wiederherstellungsschlüssel: öffentlicher Teil + privater Teil verschlüsselt mit der Schul-Passphrase (nur auf Papier im Tresor)
        $pdo->exec(<<<SQL
        CREATE TABLE school_keys (
            id INTEGER PRIMARY KEY, kid TEXT NOT NULL UNIQUE, pub TEXT NOT NULL, priv_enc TEXT NOT NULL, salt TEXT NOT NULL, rounds INTEGER NOT NULL,
            created INTEGER NOT NULL, created_by INTEGER REFERENCES users(id) ON DELETE SET NULL, active INTEGER NOT NULL DEFAULT 1
        );
        PRAGMA user_version = 19;
        SQL);
    }
    if ($v < 20) { // „Prüfung ansehen“ auf der Ergebnisseite: Prüfung mit Musterlösung, verschlüsselt (Schlüssel steht in den Ergebnisberichten)
        $pdo->exec(<<<SQL
        ALTER TABLE exams ADD COLUMN pubdoc_enc TEXT;
        PRAGMA user_version = 20;
        SQL);
    }
    if ($v < 21) { // Archivierung: Stand der Bewertung (Prüfsumme), wann archiviert, Archiv-Kopie (für die Lehrkraft und den Schulschlüssel verschlüsselt)
        $pdo->exec(<<<SQL
        ALTER TABLE exams ADD COLUMN grading_hash TEXT;
        ALTER TABLE exams ADD COLUMN archived INTEGER;
        ALTER TABLE exams ADD COLUMN archived_hash TEXT;
        ALTER TABLE exams ADD COLUMN archive_enc TEXT;
        PRAGMA user_version = 21;
        SQL);
    }
    if ($v < 22) { // Modul Unterricht: Lernpfade der Lehrkraft, Kopplung der Schüler-Geräte je Klasse, Unterrichtseinheiten, Bearbeitungsstand (alles Inhaltliche verschlüsselt)
        $pdo->exec(<<<SQL
        ALTER TABLE classes ADD COLUMN ukey_enc TEXT;               -- Klassenschlüssel (für die Lehrkraft verschlüsselt); Schüler bekommen ihn über den QR-Code
        CREATE TABLE lpaths (
            id INTEGER PRIMARY KEY, owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            title TEXT NOT NULL DEFAULT '', form TEXT NOT NULL DEFAULT 'lernpfad', doc_enc TEXT NOT NULL, created INTEGER NOT NULL, updated INTEGER NOT NULL
        );
        CREATE INDEX lpaths_owner ON lpaths(owner_id);
        CREATE TABLE ucouplings (                                   -- ein Eintrag je QR-Code bzw. gekoppeltem Gerät; der Server kennt nur die Kennung (sid), keine Namen
            id INTEGER PRIMARY KEY, class_id INTEGER NOT NULL REFERENCES classes(id) ON DELETE CASCADE, sid TEXT NOT NULL,
            qr_hash TEXT, token_hash TEXT UNIQUE, created INTEGER NOT NULL, paired INTEGER, last_seen INTEGER, revoked INTEGER NOT NULL DEFAULT 0
        );
        CREATE INDEX ucouplings_class ON ucouplings(class_id, sid);
        CREATE TABLE units (                                        -- Unterrichtseinheit: ein Lernpfad, in einer Klasse gestartet
            id INTEGER PRIMARY KEY, class_id INTEGER NOT NULL REFERENCES classes(id) ON DELETE CASCADE, title TEXT NOT NULL DEFAULT '', form TEXT NOT NULL DEFAULT 'lernpfad',
            doc_enc TEXT NOT NULL, targets TEXT, status TEXT NOT NULL DEFAULT 'laeuft', started INTEGER NOT NULL, ended INTEGER
        );
        CREATE INDEX units_class ON units(class_id, status);
        CREATE TABLE uprogress (                                    -- Bearbeitungsstand je Schüler und Einheit, für die Lehrkraft verschlüsselt
            unit_id INTEGER NOT NULL REFERENCES units(id) ON DELETE CASCADE, sid TEXT NOT NULL, data_enc TEXT NOT NULL, updated INTEGER NOT NULL, submitted INTEGER,
            PRIMARY KEY (unit_id, sid)
        );
        CREATE INDEX uprogress_upd ON uprogress(unit_id, updated);
        PRAGMA user_version = 22;
        SQL);
    }
    if ($v < 23) { // Einordnung der Lernpfade (Fach, Jahrgangsstufe, Lernbereich) im Klartext – zum Ordnen, ohne alles zu entschlüsseln
        $pdo->exec(<<<SQL
        ALTER TABLE lpaths ADD COLUMN meta TEXT;
        PRAGMA user_version = 23;
        SQL);
    }
    if ($v < 24) { // Tafel-QR-Code (Modul Unterricht): gemeinsamer Code mit PIN, 15 Minuten gültig; selbst eingetragene Namen (für die Lehrkraft verschlüsselt)
        $pdo->exec(<<<SQL
        ALTER TABLE classes ADD COLUMN tafel_hash TEXT;
        ALTER TABLE classes ADD COLUMN tafel_pin TEXT;
        ALTER TABLE classes ADD COLUMN tafel_until INTEGER;
        ALTER TABLE classes ADD COLUMN tafel_fails INTEGER NOT NULL DEFAULT 0;
        ALTER TABLE ucouplings ADD COLUMN name_enc TEXT;
        PRAGMA user_version = 24;
        SQL);
    }
    if ($v < 25) { // Modul Unterricht, JPad: Live-Ansicht der Lehrkraft (das Gerät sendet dann öfter und zeigt einen Hinweis)
        $pdo->exec(<<<SQL
        ALTER TABLE ucouplings ADD COLUMN watch_until INTEGER;
        PRAGMA user_version = 25;
        SQL);
    }
    if ($v < 26) { // Modul Unterricht, JPad: Lehrkraft bearbeitet den Code einer Person (Sperre mit Version und Bestätigung) und kommentiert Zeilen
        $pdo->exec(<<<SQL
        CREATE TABLE IF NOT EXISTS uedit (
          unit_id INTEGER NOT NULL REFERENCES units(id) ON DELETE CASCADE, sid TEXT NOT NULL,
          lock INTEGER NOT NULL DEFAULT 0, v INTEGER NOT NULL DEFAULT 0, ack INTEGER NOT NULL DEFAULT 0,
          files_enc TEXT, comments_enc TEXT, cupd INTEGER NOT NULL DEFAULT 0, updated INTEGER NOT NULL DEFAULT 0,
          PRIMARY KEY (unit_id, sid));
        PRAGMA user_version = 26;
        SQL);
    }
    if ($v < 27) { // probe-Apps: Freigaben (Admin), Apps je Klasse (für die Schüler, mit dem Klassenschlüssel verschlüsselt), Anfragen und Geteiltes der Schüler
        $pdo->exec(<<<SQL
        CREATE TABLE IF NOT EXISTS papp_rules (app_id TEXT PRIMARY KEY, rule TEXT NOT NULL, updated INTEGER NOT NULL DEFAULT 0);
        ALTER TABLE classes ADD COLUMN apps TEXT;
        CREATE TABLE IF NOT EXISTS capps (
          class_id INTEGER NOT NULL REFERENCES classes(id) ON DELETE CASCADE, app_id TEXT NOT NULL, doc_enc TEXT NOT NULL, updated INTEGER NOT NULL,
          PRIMARY KEY (class_id, app_id));
        CREATE TABLE IF NOT EXISTS ushare (
          id INTEGER PRIMARY KEY, class_id INTEGER NOT NULL REFERENCES classes(id) ON DELETE CASCADE, sid TEXT NOT NULL,
          unit_id INTEGER REFERENCES units(id) ON DELETE SET NULL, kind TEXT NOT NULL, title TEXT, app TEXT, local_id TEXT, hash TEXT,
          data_enc TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'offen', created INTEGER NOT NULL, decided INTEGER, reply_enc TEXT);
        CREATE INDEX IF NOT EXISTS ushare_class ON ushare(class_id, status);
        PRAGMA user_version = 27;
        SQL);
    }
    if ($v < 28) { // Modul Unterricht: Kennzahlen der Klasse je Einheit (Ø und bester Fortschritt, nur Zahlen ohne Personenbezug; berechnet von der Lehrkraft)
        $pdo->exec(<<<SQL
        ALTER TABLE units ADD COLUMN stats TEXT;
        PRAGMA user_version = 28;
        SQL);
    }
    if ($v < 29) { // pathfinder: Kopplung von Safari an das Symbol auf dem Home-Bildschirm übergeben (iOS: getrennte Speicher)
        $pdo->exec(<<<SQL
        ALTER TABLE ucouplings ADD COLUMN move_hash TEXT;
        ALTER TABLE ucouplings ADD COLUMN move_until INTEGER;
        ALTER TABLE ucouplings ADD COLUMN moved_hash TEXT;
        PRAGMA user_version = 29;
        SQL);
    }
    if ($v < 30) { // Lernpfade teilen (mit einer Lehrkraft, der Fachschaft oder allen): Kopie mit eigenem Schlüssel, je Empfänger verschlüsselt
        $pdo->exec(<<<SQL
        CREATE TABLE IF NOT EXISTS lpshares (
          id INTEGER PRIMARY KEY, owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, lp_id INTEGER REFERENCES lpaths(id) ON DELETE SET NULL,
          scope TEXT NOT NULL, target INTEGER, title TEXT NOT NULL DEFAULT '', form TEXT NOT NULL DEFAULT 'lernpfad', meta TEXT,
          doc_enc TEXT NOT NULL, owner_key TEXT NOT NULL, created INTEGER NOT NULL, updated INTEGER NOT NULL);
        CREATE INDEX IF NOT EXISTS lpshares_owner ON lpshares(owner_id);
        CREATE TABLE IF NOT EXISTS lpshare_keys (share_id INTEGER NOT NULL REFERENCES lpshares(id) ON DELETE CASCADE,
          user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, key_enc TEXT NOT NULL, state TEXT NOT NULL DEFAULT 'neu', PRIMARY KEY (share_id, user_id));
        CREATE INDEX IF NOT EXISTS lpshare_keys_user ON lpshare_keys(user_id, state);
        PRAGMA user_version = 30;
        SQL);
    }
    if ($v < 31) { // (Zwischenstand der Testinstanz: Klassen über Fachklassen – mit v32 wieder entfernt)
        $pdo->exec(<<<SQL
        ALTER TABLE classes ADD COLUMN kind TEXT NOT NULL DEFAULT 'fach';
        ALTER TABLE classes ADD COLUMN parent_id INTEGER REFERENCES classes(id) ON DELETE SET NULL;
        ALTER TABLE classes ADD COLUMN roster_mode TEXT NOT NULL DEFAULT 'eigen';
        PRAGMA user_version = 31;
        SQL);
    }
    if ($v < 32) { // Klassen: Name + Fach + Namensliste; „Oberstufenkurs“ (Kurse im Modul Klassen, neue Prüfungen mit Notenpunkten)
        $pdo->exec(<<<SQL
        ALTER TABLE classes ADD COLUMN oberstufe INTEGER NOT NULL DEFAULT 0;
        UPDATE coachings SET class_id = NULL WHERE class_id IN (SELECT id FROM classes WHERE kind = 'klasse');
        UPDATE classes SET parent_id = NULL, roster_mode = 'eigen';
        DELETE FROM classes WHERE kind = 'klasse';
        UPDATE classes SET oberstufe = 1 WHERE name LIKE 'Q1%' OR name LIKE 'Q 1%' OR EXISTS (SELECT 1 FROM exams e WHERE e.class_id = classes.id AND e.skala = 'punkte');
        PRAGMA user_version = 32;
        SQL);
    }
    if ($v < 33) { // geteiltes Coaching: mehrere Coaches, Zuteilung „wer coacht wen“, Übernahme-Anfragen; Notizen je Verfasser:in
        $pdo->exec(<<<SQL
        ALTER TABLE coachings ADD COLUMN pub_key TEXT;                 -- Coaching-Schlüssel: Klassenliste und Fragebögen dafür verschlüsselt (NULL: für die Anlegende, wie bisher)
        CREATE TABLE coaching_members (
            coaching_id INTEGER NOT NULL REFERENCES coachings(id) ON DELETE CASCADE, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            key_enc TEXT NOT NULL,                                     -- privater Coaching-Schlüssel, für dieses Mitglied verschlüsselt
            added INTEGER NOT NULL, PRIMARY KEY (coaching_id, user_id)
        );
        CREATE INDEX coaching_members_user ON coaching_members(user_id);
        CREATE TABLE coaching_assign (
            coaching_id INTEGER NOT NULL REFERENCES coachings(id) ON DELETE CASCADE, tid TEXT NOT NULL,
            user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, PRIMARY KEY (coaching_id, tid)
        );
        CREATE TABLE coaching_requests (
            id INTEGER PRIMARY KEY, coaching_id INTEGER NOT NULL REFERENCES coachings(id) ON DELETE CASCADE, tid TEXT NOT NULL,
            from_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, to_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            status TEXT NOT NULL DEFAULT 'offen', notes INTEGER NOT NULL DEFAULT 0, created INTEGER NOT NULL, decided INTEGER
        );
        CREATE INDEX coaching_requests_c ON coaching_requests(coaching_id, status);
        CREATE TABLE coaching_notes2 (
            id INTEGER PRIMARY KEY, coaching_id INTEGER NOT NULL REFERENCES coachings(id) ON DELETE CASCADE, tid TEXT NOT NULL,
            owner_id INTEGER REFERENCES users(id) ON DELETE CASCADE,   -- wer sie lesen kann (für dessen Schlüssel verschlüsselt)
            author_id INTEGER REFERENCES users(id) ON DELETE SET NULL, -- wer sie geschrieben hat
            valid INTEGER NOT NULL DEFAULT 1,                          -- 0: Kind ohne Notizen abgegeben – gilt nicht mehr, nur noch für den Verfasser sichtbar
            note_enc TEXT NOT NULL, done INTEGER NOT NULL DEFAULT 0, updated INTEGER NOT NULL,
            UNIQUE (coaching_id, tid, owner_id, author_id)
        );
        INSERT INTO coaching_notes2 (coaching_id, tid, owner_id, author_id, note_enc, done, updated)
            SELECT n.coaching_id, n.tid, c.owner_id, c.owner_id, n.note_enc, n.done, n.updated FROM coaching_notes n JOIN coachings c ON c.id = n.coaching_id;
        DROP TABLE coaching_notes;
        ALTER TABLE coaching_notes2 RENAME TO coaching_notes;
        CREATE INDEX coaching_notes_c ON coaching_notes(coaching_id, owner_id);
        PRAGMA user_version = 33;
        SQL);
    }
    if ($v < 34) { // App-Admins: eingebaute Apps durch Admins für alle geändert; eigene Apps mit weiteren App-Admins
        $pdo->exec(<<<SQL
        CREATE TABLE papp_override (                                   -- eingebaute App, von einem Admin für alle geändert
            app_id TEXT PRIMARY KEY, kind TEXT NOT NULL,                -- 'file': ganze HTML-Datei · 'url': nur Steckbrief (App mit eigener Adresse)
            html TEXT, manifest TEXT NOT NULL, hash TEXT NOT NULL,
            base_hash TEXT,                                            -- Prüfwert der mitgelieferten Fassung beim Ändern (neue Original-Fassung erkennen)
            updated INTEGER NOT NULL, updated_by INTEGER REFERENCES users(id) ON DELETE SET NULL
        );
        CREATE TABLE papp_override_ver (                               -- die letzten 5 Fassungen je App
            id INTEGER PRIMARY KEY, app_id TEXT NOT NULL, kind TEXT NOT NULL, html TEXT, manifest TEXT NOT NULL, hash TEXT NOT NULL, base_hash TEXT,
            at INTEGER NOT NULL, by_id INTEGER REFERENCES users(id) ON DELETE SET NULL, note TEXT
        );
        CREATE INDEX papp_override_ver_a ON papp_override_ver(app_id, at);
        CREATE TABLE lpshare_admins (                                  -- weitere App-Admins einer geteilten eigenen App (dürfen sie für alle ändern)
            lp_id INTEGER NOT NULL REFERENCES lpaths(id) ON DELETE CASCADE, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            added INTEGER NOT NULL, PRIMARY KEY (lp_id, user_id)
        );
        ALTER TABLE lpshares ADD COLUMN updated_by INTEGER;            -- wer die geteilte Fassung zuletzt geändert hat (Besitzerin oder App-Admin)
        PRAGMA user_version = 34;
        SQL);
    }
    if ($v < 35) { // laufende Einheit für die Klasse korrigieren (Lernpfad/Challenge): Fassung zählen, vorige Fassung zum Zurücknehmen
        $pdo->exec(<<<SQL
        ALTER TABLE units ADD COLUMN doc_v INTEGER NOT NULL DEFAULT 0;
        ALTER TABLE units ADD COLUMN prev_doc_enc TEXT;
        PRAGMA user_version = 35;
        SQL);
    }
    if ($v < 36) { // Ansagen an die Klasse in einer laufenden Einheit (Text mit dem Klassenschlüssel verschlüsselt); gesehen je Gerät
        $pdo->exec(<<<SQL
        CREATE TABLE uannounce (
            id INTEGER PRIMARY KEY, unit_id INTEGER NOT NULL REFERENCES units(id) ON DELETE CASCADE,
            text_enc TEXT NOT NULL, targets TEXT, created INTEGER NOT NULL    -- targets: JSON-Liste der Kennungen oder NULL (alle)
        );
        CREATE INDEX uannounce_u ON uannounce(unit_id);
        CREATE TABLE uannounce_seen (ann_id INTEGER NOT NULL REFERENCES uannounce(id) ON DELETE CASCADE, sid TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (ann_id, sid));
        PRAGMA user_version = 36;
        SQL);
    }
    if ($v < 37) { // Sicherung des eigenen Stands für das Gerät (Klassenschlüssel): nach einer neuen Kopplung holt das iPad seinen Stand zurück
        $pdo->exec(<<<SQL
        ALTER TABLE uprogress ADD COLUMN mine_enc TEXT;
        PRAGMA user_version = 37;
        SQL);
    }
    if ($v < 38) { // SOL: Lernplan einer Klasse (classes.kind = 'sol'), Lehrkräfte-Schlüssel, Lehrkräfte der Klasse mit Kurs und Teilgruppe
        $pdo->exec(<<<SQL
        -- classes.kind (seit v31, Standard 'fach' = Kurs): 'sol' = Lernplan einer Klasse (Eigentümer = Klassleitung)
        ALTER TABLE classes ADD COLUMN sol_key_tk TEXT;              -- Klassenschlüssel (wie im QR-Code), mit dem Lehrkräfte-Schlüssel verschlüsselt
        ALTER TABLE classes ADD COLUMN sol_roster_tk TEXT;           -- Namensliste, mit dem Lehrkräfte-Schlüssel verschlüsselt
        CREATE TABLE sol_tkid (scope INTEGER PRIMARY KEY, kid TEXT NOT NULL, created INTEGER NOT NULL);   -- scope 0 = Schule, sonst Demo-Konto
        CREATE TABLE sol_tkey (user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, kid TEXT NOT NULL, key_enc TEXT NOT NULL, created INTEGER NOT NULL);
        CREATE TABLE sol_members (
            id INTEGER PRIMARY KEY, class_id INTEGER NOT NULL REFERENCES classes(id) ON DELETE CASCADE, user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
            label TEXT, role TEXT NOT NULL DEFAULT 'fl', status TEXT NOT NULL DEFAULT 'aktiv', seen INTEGER NOT NULL DEFAULT 0, created INTEGER NOT NULL   -- label: nur Demo
        );
        CREATE UNIQUE INDEX sol_members_u ON sol_members(class_id, user_id);
        CREATE TABLE sol_links (
            id INTEGER PRIMARY KEY, member_id INTEGER NOT NULL REFERENCES sol_members(id) ON DELETE CASCADE, kurs_id INTEGER REFERENCES classes(id) ON DELETE SET NULL,
            fach TEXT NOT NULL DEFAULT '', sids TEXT, created INTEGER NOT NULL   -- sids: JSON-Liste (Teilgruppe) oder NULL = alle Kinder
        );
        PRAGMA user_version = 38;
        SQL);
    }
    if ($v < 39) { // SOL-Aufträge: Inhalt mit dem Klassenschlüssel; im Klartext nur Fälligkeit, Minuten, Empfänger-Kennungen und Status (zum Zählen der Belastung)
        $pdo->exec(<<<SQL
        CREATE TABLE sol_tasks (
            id INTEGER PRIMARY KEY, class_id INTEGER NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
            member_id INTEGER REFERENCES sol_members(id) ON DELETE SET NULL, link_id INTEGER REFERENCES sol_links(id) ON DELETE SET NULL,
            author_id INTEGER REFERENCES users(id) ON DELETE SET NULL, kurs_id INTEGER REFERENCES classes(id) ON DELETE SET NULL,
            due INTEGER NOT NULL, minutes INTEGER NOT NULL, late_ok INTEGER NOT NULL DEFAULT 0, targets TEXT NOT NULL,   -- targets: JSON-Liste der Kennungen
            data_enc TEXT NOT NULL, unit_id INTEGER REFERENCES units(id) ON DELETE SET NULL, created INTEGER NOT NULL, updated INTEGER NOT NULL
        );
        CREATE INDEX sol_tasks_c ON sol_tasks(class_id, due);
        CREATE TABLE sol_status (task_id INTEGER NOT NULL REFERENCES sol_tasks(id) ON DELETE CASCADE, sid TEXT NOT NULL, state TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (task_id, sid)); -- neu | arbeit | erledigt
        PRAGMA user_version = 39;
        SQL);
    }
    if ($v < 40) { // SOL: Hinweis an die Lehrkraft nach der Fälligkeit (wer nicht erledigt hat) – gesehen merken
        $pdo->exec(<<<SQL
        ALTER TABLE sol_tasks ADD COLUMN over_seen INTEGER NOT NULL DEFAULT 0;
        PRAGMA user_version = 40;
        SQL);
    }
    if ($v < 41) { // SOL-Einheiten (Lernpfad/Challenge eines SOL-Auftrags): Verfasserin der Einheit (Stand für sie verschlüsselt); Vertretung heute
        $pdo->exec(<<<SQL
        ALTER TABLE units ADD COLUMN author_id INTEGER REFERENCES users(id) ON DELETE SET NULL;
        CREATE TABLE sol_vertretung (class_id INTEGER NOT NULL REFERENCES classes(id) ON DELETE CASCADE, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, day TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (class_id, user_id, day));
        PRAGMA user_version = 41;
        SQL);
    }
    if ($v < 42) { // Links: Lernplattform-Kurs je Kurs (mit dem Klassenschlüssel verschlüsselt) und Cloud-Speicher der Schule (Einstellung, allgemeine Adresse)
        $pdo->exec(<<<SQL
        ALTER TABLE classes ADD COLUMN link_enc TEXT;
        CREATE TABLE IF NOT EXISTS settings (k TEXT PRIMARY KEY, v TEXT NOT NULL, updated INTEGER NOT NULL);
        PRAGMA user_version = 42;
        SQL);
    }
    if ($v < 43) { // Prüfungsplan am Lernplan (Einträge mit dem Klassenschlüssel verschlüsselt), Änderungsprotokoll, Sonderrollen der Schüler (nur Kennung, kein Name)
        $pdo->exec(<<<SQL
        CREATE TABLE pdates (id INTEGER PRIMARY KEY, class_id INTEGER NOT NULL REFERENCES classes(id) ON DELETE CASCADE, data_enc TEXT NOT NULL,
            by_sid TEXT, by_user INTEGER REFERENCES users(id) ON DELETE SET NULL, created INTEGER NOT NULL, updated INTEGER NOT NULL);
        CREATE INDEX pdates_class ON pdates(class_id);
        CREATE TABLE pdates_log (id INTEGER PRIMARY KEY, class_id INTEGER NOT NULL REFERENCES classes(id) ON DELETE CASCADE, pdate_id INTEGER, op TEXT NOT NULL,
            data_enc TEXT, by_sid TEXT, by_user INTEGER REFERENCES users(id) ON DELETE SET NULL, at INTEGER NOT NULL);
        CREATE INDEX pdates_log_class ON pdates_log(class_id, at);
        CREATE TABLE uroles (class_id INTEGER NOT NULL REFERENCES classes(id) ON DELETE CASCADE, sid TEXT NOT NULL, role TEXT NOT NULL, created INTEGER NOT NULL, PRIMARY KEY (class_id, sid, role));
        PRAGMA user_version = 43;
        SQL);
    }
    if ($v < 44) { // Prüfung erscheint erst im Prüfungsplan, wenn die Lehrkraft „Termin steht“ einschaltet (bestehende Prüfungen: ein)
        $pdo->exec(<<<SQL
        ALTER TABLE exams ADD COLUMN pp_on INTEGER NOT NULL DEFAULT 0;
        UPDATE exams SET pp_on = 1;
        PRAGMA user_version = 44;
        SQL);
    }
    if ($v < 45) { // probe-Apps: Freigabe je Lehrkraft (Admin). Bestehende Lehrkräfte behalten genau die Apps, die sie bisher sahen; neue sehen keine
        $pdo->exec('CREATE TABLE IF NOT EXISTS papp_grants (user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, app_id TEXT NOT NULL, PRIMARY KEY (user_id, app_id))');
        $R = []; foreach ($pdo->query('SELECT app_id, rule FROM papp_rules') as $x) $R[$x['app_id']] = json_decode((string)$x['rule'], true) ?: [];
        $ins = $pdo->prepare('INSERT OR IGNORE INTO papp_grants (user_id, app_id) VALUES (?, ?)');
        $mf = $pdo->prepare('SELECT f.name FROM user_faecher x JOIN faecher f ON f.id = x.fach_id WHERE x.user_id = ?');
        $lc = fn($x) => mb_strtolower(trim((string)$x));
        foreach ($pdo->query('SELECT id FROM users WHERE is_demo = 0')->fetchAll(PDO::FETCH_COLUMN) as $uid) {
            $uid = (int)$uid; $mf->execute([$uid]); $meine = array_map($lc, $mf->fetchAll(PDO::FETCH_COLUMN));
            $ins->execute([$uid, 'eigene']); // eigene Apps bauen und geteilte nutzen
            foreach (PAPP_BUILTIN as $id => $fach) {
                $r = $R[$id] ?? null;
                if ($r) { $rf = array_map($lc, (array)($r['faecher'] ?? [])); $ok = !empty($r['alle']) || in_array($uid, array_map('intval', (array)($r['lehrkraefte'] ?? [])), true) || ($rf && (!$meine || array_intersect($rf, $meine))); }
                else $ok = $fach === '' || in_array($lc($fach), $meine, true); // Beispiel-Apps: alle; JPad, QPad …: Lehrkräfte mit dem Fach
                if ($ok) $ins->execute([$uid, $id]);
            }
        }
        $pdo->exec('PRAGMA user_version = 45');
    }
    if ($v < 46) { // Prüfungsmodus: pathfinder-Sperre für Prüflinge (Kennung je Klasse; enc = persönlicher Prüfungslink, mit dem Klassenschlüssel verschlüsselt) und Geräte-Gruppe der Kopplungen
        $pdo->exec(<<<SQL
        CREATE TABLE exam_locks (exam_id INTEGER NOT NULL REFERENCES exams(id) ON DELETE CASCADE, class_id INTEGER NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
            sid TEXT NOT NULL, src TEXT NOT NULL DEFAULT 'lk', enc TEXT, created INTEGER NOT NULL, PRIMARY KEY (exam_id, class_id, sid));
        CREATE INDEX exam_locks_sid ON exam_locks(class_id, sid);
        ALTER TABLE ucouplings ADD COLUMN dev TEXT;
        CREATE INDEX ucouplings_dev ON ucouplings(dev);
        PRAGMA user_version = 46;
        SQL);
    }
    if ($v < 47) { // ByCS (LTI): Schüler-Sitzung aus dem ByCS-Start und Verknüpfung „dieses ByCS-Konto = diese Kennung im Kurs“; die ByCS-Kennung nur als Schlüssel-Hash
        $pdo->exec(<<<SQL
        CREATE TABLE lti_sessions (token_hash TEXT PRIMARY KEY, uid_hash TEXT NOT NULL, created INTEGER NOT NULL, expires INTEGER NOT NULL);
        CREATE INDEX lti_sessions_uid ON lti_sessions(uid_hash);
        CREATE TABLE lti_links (uid_hash TEXT NOT NULL, class_id INTEGER NOT NULL REFERENCES classes(id) ON DELETE CASCADE, sid TEXT NOT NULL, created INTEGER NOT NULL, PRIMARY KEY (uid_hash, class_id));
        CREATE INDEX lti_links_class ON lti_links(class_id, sid);
        PRAGMA user_version = 47;
        SQL);
    }
    if ($v < 48) { // ByCS (LTI): Lehrkräfte melden sich über den Kurs „probe Kollegium“ an bzw. registrieren sich selbst (lti_uid = HMAC der ByCS-Kennung)
        $pdo->exec(<<<SQL
        ALTER TABLE users ADD COLUMN lti_uid TEXT;
        ALTER TABLE users ADD COLUMN via_lti INTEGER NOT NULL DEFAULT 0;
        CREATE UNIQUE INDEX users_lti ON users(lti_uid) WHERE lti_uid IS NOT NULL;
        CREATE TABLE lti_reg (token_hash TEXT PRIMARY KEY, uid_hash TEXT NOT NULL, expires INTEGER NOT NULL);
        PRAGMA user_version = 48;
        SQL);
    }
    if ($v < 49) { // „Passwort vergessen“ über ByCS: Zeitpunkt der letzten Rücksetzung (Hinweis für den Admin)
        $pdo->exec(<<<SQL
        ALTER TABLE users ADD COLUMN pw_lti INTEGER;
        PRAGMA user_version = 49;
        SQL);
    }
    if ($v < 50) { // Unterricht: „Fokus verlassen“ je Kind und Einheit festhalten (wie in der Prüfung), nur zur Kennung
        $pdo->exec(<<<SQL
        CREATE TABLE ufokus (unit_id INTEGER NOT NULL REFERENCES units(id) ON DELETE CASCADE, sid TEXT NOT NULL, t INTEGER NOT NULL);
        CREATE INDEX ufokus_us ON ufokus(unit_id, sid, t);
        PRAGMA user_version = 50;
        SQL);
    }
    if ($v < 51) { // Datensparsamkeit: keine Namenskopien von Lehrkräften mehr (Respizienz, Coaching-Auswertung – Anzeige live aus users),
                   // Titel geteilter Schülerprojekte nur noch verschlüsselt (steht im Paket für die Lehrkraft)
        $pdo->exec('PRAGMA secure_delete = ON'); // alte Werte auch in freien Seiten der Datei überschreiben
        $pdo->exec(<<<SQL
        UPDATE respizienz SET lehrkraft = '', signer = '';
        UPDATE respizienz_notes SET author = '';
        UPDATE coaching_reports SET lehrkraft = '';
        UPDATE ushare SET title = NULL;
        PRAGMA user_version = 51;
        SQL);
    }
    if ($v < 52) { // Stammklassen (Etappe 2a): gemeinsame Klassenliste je Klasse bzw. Jahrgang, verschlüsselt mit dem Lehrkräfte-Schlüssel der Schule.
                   // Lesbar nur: Klassenname, Schuljahr, Art, Klassleitung (Konto-ID, keine Namenskopie), Zeitstempel und zufällige Schüler-IDs.
                   // Namen/Stammdaten (data_enc) und Nachteilsausgleich samt „eingetragen von/am“ (nta_enc) liegen nur verschlüsselt vor.
        $pdo->exec(<<<SQL
        CREATE TABLE st_klassen (
            id INTEGER PRIMARY KEY, scope INTEGER NOT NULL DEFAULT 0,                 -- 0 = Schule, sonst Demo-Konto
            schuljahr TEXT NOT NULL, name TEXT NOT NULL COLLATE NOCASE, art TEXT NOT NULL DEFAULT 'klasse', -- klasse | jahrgang (Oberstufe)
            kl_user INTEGER REFERENCES users(id) ON DELETE SET NULL, kl_since INTEGER,  -- Klassleitung bzw. Oberstufenkoordination (optional)
            created INTEGER NOT NULL, created_by INTEGER REFERENCES users(id) ON DELETE SET NULL, updated INTEGER NOT NULL,
            UNIQUE (scope, schuljahr, name)
        );
        CREATE TABLE st_schueler (
            id TEXT PRIMARY KEY,                                                       -- Schüler-ID (zufällig)
            klasse_id INTEGER NOT NULL REFERENCES st_klassen(id) ON DELETE CASCADE,
            data_enc TEXT NOT NULL, nta_enc TEXT, kid TEXT NOT NULL,                   -- verschlüsselt mit dem Lehrkräfte-Schlüssel (kid = Schlüssel-Kennung)
            created INTEGER NOT NULL, updated INTEGER NOT NULL
        );
        CREATE INDEX st_schueler_k ON st_schueler(klasse_id);
        PRAGMA user_version = 52;
        SQL);
    }
    if ($v < 53) { // Lehrkräfte: Admin bestätigt Konten mit einer Unterschrift (Weitergabe des Lehrkräfte-Schlüssels nur an bestätigte Konten);
                   // Namen der Lehrkräfte verschlüsselt (Namens-Schlüssel, privat nur mit dem Lehrkräfte-Schlüssel lesbar)
        $pdo->exec(<<<SQL
        ALTER TABLE users ADD COLUMN acc_sig TEXT;          -- Unterschrift eines Admins über Schlüssel-ID, Konto, Kürzel und öffentlichen Schlüssel
        ALTER TABLE users ADD COLUMN acc_sig_by INTEGER;    -- welcher Admin (Konto-ID)
        ALTER TABLE users ADD COLUMN sign_pub TEXT;         -- Admin: öffentlicher Prüfschlüssel (ECDSA P-256)
        ALTER TABLE users ADD COLUMN sign_priv TEXT;        -- Admin: privater Prüfschlüssel, für den eigenen Schlüssel verschlüsselt
        ALTER TABLE sol_tkid ADD COLUMN trust_tk TEXT;      -- Prüfschlüssel der Admins, mit dem Lehrkräfte-Schlüssel verschlüsselt (der Server kann sie nicht fälschen)
        ALTER TABLE sol_tkid ADD COLUMN npub TEXT;          -- Namens-Schlüssel: öffentlicher Teil (neue Lehrkräfte verschlüsseln damit ihren Namen)
        ALTER TABLE sol_tkid ADD COLUMN npriv_tk TEXT;      -- Namens-Schlüssel: privater Teil, mit dem Lehrkräfte-Schlüssel verschlüsselt
        CREATE TABLE tnames (user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, enc TEXT NOT NULL, updated INTEGER NOT NULL); -- { k: Kürzel, n: Name }, verschlüsselt
        PRAGMA user_version = 53;
        SQL);
    }
    if ($v < 54) { // Admin-Benachrichtigungen auch für Konten ohne Admin-Rechte (Abo); seit wann ein Startpasswort gilt
        $pdo->exec(<<<SQL
        ALTER TABLE users ADD COLUMN admin_notify INTEGER NOT NULL DEFAULT 0;
        ALTER TABLE users ADD COLUMN start_at INTEGER;
        UPDATE users SET start_at = created WHERE must_setup = 1;
        PRAGMA user_version = 54;
        SQL);
    }
    if ($v < 55) { // Plenum: Präsentation zum Lernpfad (Stand der App „Texte & Folien“, mit dem Schlüssel der Lehrkraft verschlüsselt);
                   // Challenge für Schnellere erscheint auf den Geräten erst, wenn der Lernpfad (after_id) abgegeben oder beendet ist
        $pdo->exec(<<<SQL
        ALTER TABLE lpaths ADD COLUMN plenum_enc TEXT;
        ALTER TABLE units ADD COLUMN after_id INTEGER;
        PRAGMA user_version = 55;
        SQL);
    }
    if ($v < 56) { // Fahrplan für die Kinder: öffnet die Lehrkraft die Tafel in der laufenden Einheit, bekommen die Geräte sie (mit dem Klassenschlüssel verschlüsselt)
        $pdo->exec(<<<SQL
        ALTER TABLE units ADD COLUMN board_enc TEXT;
        ALTER TABLE units ADD COLUMN board_v INTEGER NOT NULL DEFAULT 0;
        PRAGMA user_version = 56;
        SQL);
    }
    if ($v < 57) { // Nachholprüfung: Kopplung an die Originalprüfung (nur die Kennung), Eingaben des KI-Dialogs (persönlicher Schlüssel), Respizienz als Paket (Kennung der Originalprüfung)
        $pdo->exec(<<<SQL
        ALTER TABLE exams ADD COLUMN nach_of INTEGER;
        ALTER TABLE exams ADD COLUMN ki_enc TEXT;
        ALTER TABLE respizienz ADD COLUMN grp INTEGER;
        PRAGMA user_version = 57;
        SQL);
    }
    if ($v < 58) { // Freitext und Handschrift in Lernpfad/Challenge: Antworten (Fotos) getrennt vom Stand, für die Lehrkraft verschlüsselt – nur gesendet, wenn sie sich ändern
        $pdo->exec(<<<SQL
        ALTER TABLE uprogress ADD COLUMN hand_enc TEXT;
        ALTER TABLE uprogress ADD COLUMN hand_at INTEGER;
        PRAGMA user_version = 58;
        SQL);
    }
    if ($v < 59) { // Prüfung: Fortschritt je Teilnehmer (beantwortete Aufgaben und Punkte) – für die Lehrkraft verschlüsselt, der Server sieht nur Chiffre
        $pdo->exec(<<<SQL
        ALTER TABLE participants ADD COLUMN prog_enc TEXT;
        PRAGMA user_version = 59;
        SQL);
    }
    if ($v < 60) { // Schülerverzeichnis: persönliches Kärtchen (nur Hash des Geheimnisses) und Verknüpfung mit dem ByCS-Konto (nur HMAC, wie lti_sessions)
        $pdo->exec(<<<SQL
        ALTER TABLE st_schueler ADD COLUMN card_hash TEXT;
        ALTER TABLE st_schueler ADD COLUMN card_at INTEGER;
        ALTER TABLE st_schueler ADD COLUMN lti_uid TEXT;
        ALTER TABLE st_schueler ADD COLUMN linked INTEGER;
        CREATE UNIQUE INDEX st_schueler_lti ON st_schueler(lti_uid) WHERE lti_uid IS NOT NULL;
        PRAGMA user_version = 60;
        SQL);
    }
    if ($v < 61) { // KollaBoard: Kärtchen einer gemeinsamen Pinnwand (Einheit der Form „board“) – Inhalt mit dem Klassenschlüssel verschlüsselt,
                   // sid = Platz der Person in der Klasse (pseudonym, wie uprogress); seq = fortlaufend je Board, damit Geräte nur Neues holen
        $pdo->exec(<<<SQL
        CREATE TABLE IF NOT EXISTS ub_items (
            unit_id INTEGER NOT NULL REFERENCES units(id) ON DELETE CASCADE,
            iid TEXT NOT NULL,
            seq INTEGER NOT NULL,
            sid TEXT NOT NULL,
            data_enc TEXT,
            deleted INTEGER NOT NULL DEFAULT 0,
            created INTEGER NOT NULL,
            updated INTEGER NOT NULL,
            PRIMARY KEY (unit_id, iid)
        );
        CREATE INDEX IF NOT EXISTS ub_items_seq ON ub_items(unit_id, seq);
        PRAGMA user_version = 61;
        SQL);
    }
    if ($v < 62) { // geplante Unterrichtseinheiten: startet/endet von selbst (Unix-Zeit; ohne Personenbezug)
        $pdo->exec(<<<SQL
        ALTER TABLE units ADD COLUMN start_at INTEGER;
        ALTER TABLE units ADD COLUMN end_at INTEGER;
        PRAGMA user_version = 62;
        SQL);
    }
    if ($v < 63) { // Inbox: Geräte verknüpfter Kinder hinterlegen einen öffentlichen Schlüssel an der Schüler-ID; Lehrkräfte legen dafür
                   // verschlossene Päckchen ab (nur der Kursschlüssel als Kopplungs-Code, siehe app/inbox.js). Kein Absender, Tag nur tagesgenau.
        $pdo->exec(<<<SQL
        CREATE TABLE IF NOT EXISTS st_keys (
            id INTEGER PRIMARY KEY, st_id TEXT NOT NULL REFERENCES st_schueler(id) ON DELETE CASCADE, kid TEXT NOT NULL, pub TEXT NOT NULL,
            created INTEGER NOT NULL, seen INTEGER, revoked INTEGER NOT NULL DEFAULT 0, UNIQUE(st_id, kid));
        CREATE TABLE IF NOT EXISTS st_inbox (
            id INTEGER PRIMARY KEY, key_id INTEGER NOT NULL REFERENCES st_keys(id) ON DELETE CASCADE, tag TEXT NOT NULL, box TEXT,
            day INTEGER NOT NULL, fetched INTEGER NOT NULL DEFAULT 0, UNIQUE(key_id, tag));
        CREATE TABLE IF NOT EXISTS st_gates (hash TEXT PRIMARY KEY, scope TEXT NOT NULL, created INTEGER NOT NULL);
        PRAGMA user_version = 63;
        SQL);
    }
    if ($v < 64) { // Leih-iPads (Kurs-Schalter): Abmelden nach 15 Minuten ohne Eingabe, nach 100 Minuten, am Ende der Einheit oder mit „Fertig“;
                   // Wiedererkennen über ein Namens-Kennzeichen (HMAC mit dem Klassenschlüssel – der Server kennt den Namen nicht).
                   // Zweiter Zugang (Safari über ByCS neben dem Symbol): note = Hinweis für die Lehrkraft. Gerätesicherung mit Zeitpunkt
                   // (neuerer Stand gewinnt) und eigenen Freitext-Antworten (mit dem Klassenschlüssel).
        $pdo->exec(<<<SQL
        ALTER TABLE classes ADD COLUMN leih INTEGER NOT NULL DEFAULT 0;
        ALTER TABLE ucouplings ADD COLUMN act INTEGER;
        ALTER TABLE ucouplings ADD COLUMN out_reason TEXT;
        ALTER TABLE ucouplings ADD COLUMN out_at INTEGER;
        ALTER TABLE ucouplings ADD COLUMN name_tag TEXT;
        ALTER TABLE ucouplings ADD COLUMN note TEXT;
        CREATE INDEX IF NOT EXISTS ucouplings_tag ON ucouplings(class_id, name_tag);
        ALTER TABLE uprogress ADD COLUMN mine_at INTEGER;
        ALTER TABLE uprogress ADD COLUMN mine_hand TEXT;
        PRAGMA user_version = 64;
        SQL);
    }
    if ($v < 65) { // Prüfungen: Fotos handschriftlicher Lösungen einzeln (verschlüsselt für die Lehrkraft), nur bei Änderung hochgeladen.
                   // In den Antworten steht dann nur ein Verweis „ref:<h>“; h ist ein Hash über Teilnehmer-Token und Bild (nicht über Teilnehmer hinweg vergleichbar).
        $pdo->exec(<<<SQL
        CREATE TABLE IF NOT EXISTS pphotos (
            participant_id INTEGER NOT NULL REFERENCES participants(id) ON DELETE CASCADE, h TEXT NOT NULL, enc TEXT NOT NULL, at INTEGER NOT NULL,
            PRIMARY KEY (participant_id, h));
        PRAGMA user_version = 65;
        SQL);
    }
    if ($v < 66) { // Push-Mitteilungen für den Briefkasten in pathfinder: Anmeldung beim Push-Dienst je Geräteschlüssel (nur „pathfinder hat Post!“,
                   // der Inhalt bleibt in der Inbox). ep = Adresse beim Push-Dienst (Apple, Google …), p256dh/auth = Schlüssel des Geräts für den Push-Inhalt.
        $pdo->exec(<<<SQL
        CREATE TABLE IF NOT EXISTS st_push (
            key_id INTEGER PRIMARY KEY REFERENCES st_keys(id) ON DELETE CASCADE, ep TEXT NOT NULL, p256dh TEXT NOT NULL, auth TEXT NOT NULL,
            created INTEGER NOT NULL, last_push INTEGER, fails INTEGER NOT NULL DEFAULT 0);
        PRAGMA user_version = 66;
        SQL);
    }
    if ($v < 67) { // Wiederherstellungscode: rec_at = wann die Lehrkraft den Code nachweislich gesichert hat (Block abgetippt; NULL = noch offen,
                   // „Später sichern“); sec_due/sec_n = nächster Sicherheits-Check (1 Woche nach dem Anlegen, 2 Wochen später, dann alle 2 Monate).
                   // Bestehende Konten haben den Code beim Einrichten ausgedruckt (Häkchen) – gelten als gesichert, erster Check in einer Woche.
        $pdo->exec(<<<SQL
        ALTER TABLE users ADD COLUMN rec_at INTEGER;
        ALTER TABLE users ADD COLUMN sec_due INTEGER;
        ALTER TABLE users ADD COLUMN sec_n INTEGER NOT NULL DEFAULT 0;
        UPDATE users SET rec_at = created, sec_due = CAST(strftime('%s','now') AS INTEGER) + 7 * 86400 WHERE pub_key IS NOT NULL AND must_setup = 0;
        CREATE TABLE IF NOT EXISTS c_handover (                    -- Coaching-Übergabe per Klick: nur für den öffentlichen Schlüssel der Empfängerin verschlüsselt,
            id INTEGER PRIMARY KEY,                                -- weg, sobald sie übernimmt oder der Absender zurückzieht (nie automatisch nach Zeit)
            from_id INTEGER REFERENCES users(id) ON DELETE SET NULL, to_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            data_enc TEXT NOT NULL, created INTEGER NOT NULL);
        CREATE INDEX IF NOT EXISTS c_handover_to ON c_handover(to_id);
        PRAGMA user_version = 67;
        SQL);
    }
    if ($v < 68) { // Presi im Lernpaket: HTML-Präsentation (Eröffnung/Abschluss) zum Lernpfad, mit dem Schlüssel der Lehrkraft verschlüsselt –
                   // eigene Spalte, damit sie nie mit dem Lernpfad an die Kinder geht und lp_get schlank bleibt; Titel/Folienzahl in meta.pr
        $pdo->exec(<<<SQL
        ALTER TABLE lpaths ADD COLUMN presi_enc TEXT;
        PRAGMA user_version = 68;
        SQL);
    }
    if ($v < 69) { // Lernzeit: eine Unterrichtsstunde mit einem Lernpaket (Eröffnung – Eigenarbeit ohne Rückfragen – Arbeitsphase – Abschluss).
                   // Nur Zeiten und Kennungen, kein Personenbezug. Helfer:innen (freiwillig, nach der Abgabe): Platz (sid, pseudonym) und
                   // Anzeigename „Vorname N.“ mit dem Kursschlüssel verschlüsselt – weg, sobald die Lernzeit endet. lz_cfg = Standard je Kurs (Dauer, Eigenarbeit).
        $pdo->exec(<<<SQL
        CREATE TABLE IF NOT EXISTS lzeit (
            id INTEGER PRIMARY KEY, class_id INTEGER NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
            unit_id INTEGER NOT NULL REFERENCES units(id) ON DELETE CASCADE, lp_id INTEGER, presi INTEGER NOT NULL DEFAULT 0,
            dauer INTEGER NOT NULL, still INTEGER NOT NULL DEFAULT 0, started INTEGER, work_at INTEGER, ab_at INTEGER, ended INTEGER);
        CREATE INDEX IF NOT EXISTS lzeit_class ON lzeit(class_id, ended);
        CREATE INDEX IF NOT EXISTS lzeit_unit ON lzeit(unit_id);
        CREATE TABLE IF NOT EXISTS lz_help (
            lz_id INTEGER NOT NULL REFERENCES lzeit(id) ON DELETE CASCADE, sid TEXT NOT NULL, name_enc TEXT NOT NULL, at INTEGER NOT NULL,
            PRIMARY KEY (lz_id, sid));
        ALTER TABLE classes ADD COLUMN lz_cfg TEXT;
        PRAGMA user_version = 69;
        SQL);
    }
    if ($v < 70) { // Lernzeit: in der Stunde ergänzte Challenge „Pflicht für alle“ gehört zur Einheit with_id (steht in der Karte „Lernzeit“ bei ihr) – nur eine Verknüpfung
        $pdo->exec(<<<SQL
        ALTER TABLE units ADD COLUMN with_id INTEGER;
        PRAGMA user_version = 70;
        SQL);
    }
    if ($v < 71) { // Kurs ausblenden (z. B. Testklasse): erscheint dann nicht in den Übersichten „Prüfungen“ und „Unterricht“
        $pdo->exec(<<<SQL
        ALTER TABLE classes ADD COLUMN hidden INTEGER NOT NULL DEFAULT 0;
        PRAGMA user_version = 71;
        SQL);
    }
    if ($v < 72) { // Anmeldung entfernen (Live-Ansicht, z. B. doppelt): nur ausgeblendet, Antworten bleiben – wiederherstellbar; Abgaben lassen sich nicht entfernen
        $pdo->exec(<<<SQL
        ALTER TABLE participants ADD COLUMN removed INTEGER NOT NULL DEFAULT 0;
        PRAGMA user_version = 72;
        SQL);
    }
    if ($v < 73) { // App-Fassungen der Lernpakete: je Lehrkraft und Fassung einmal (verschlüsselt mit ihrem Schlüssel, gepackt) – Lernpakete verweisen per Kennzeichen h
        $pdo->exec(<<<SQL
        CREATE TABLE IF NOT EXISTS lp_appsnaps (
            owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, h TEXT NOT NULL, enc TEXT NOT NULL, created INTEGER NOT NULL,
            PRIMARY KEY (owner_id, h)
        );
        PRAGMA user_version = 73;
        SQL);
    }
    if ($v < 74) { // Teams in der Lernzeit. lzeit.cfg = Schalter dieser Lernzeit (Eigenarbeit allein/im Team, Teams, Teamgröße, Pflichtpause – nur Zahlen).
                   // lzeit.teams_enc = Auslosung (wer mit wem, Teamnamen) nur für die Lehrkraft (ihr öffentlicher Schlüssel); bleibt für die Abwechslung,
                   // höchstens die letzten 10 je Kurs. lz_team = je Kind sein eigenes Team („Vorname N.“ der anderen, Teamname) mit dem Kursschlüssel –
                   // das Gerät bekommt nur die eigene Zeile; weg, sobald die Lernzeit endet. classes.sep_enc = Separationen (wer nie zusammen),
                   // nur für die Lehrkraft (ihr öffentlicher Schlüssel) – der Kursschlüssel liegt auch auf den Schüler-Geräten und taugt dafür nicht.
        $pdo->exec(<<<SQL
        ALTER TABLE lzeit ADD COLUMN cfg TEXT;
        ALTER TABLE lzeit ADD COLUMN teams_enc TEXT;
        ALTER TABLE lzeit ADD COLUMN teams_v INTEGER NOT NULL DEFAULT 0;
        CREATE TABLE IF NOT EXISTS lz_team (
            lz_id INTEGER NOT NULL REFERENCES lzeit(id) ON DELETE CASCADE, sid TEXT NOT NULL, data_enc TEXT NOT NULL,
            PRIMARY KEY (lz_id, sid));
        ALTER TABLE classes ADD COLUMN sep_enc TEXT;
        PRAGMA user_version = 74;
        SQL);
    }
    if ($v < 75) { // „Mit wem klappt es nicht?“ und Pflichtpause.
                   // classes.names_enc = Namensliste für die iPads (Kennung + „Vorname N.“, Kursschlüssel) – nur für den Dialog „Mit wem klappt es nicht?“
                   // (ab Jgst. 8, Entscheidung des DSB vom 20.12.2026); das Gerät holt sie erst beim Öffnen des Dialogs.
                   // sep_wish = Wunsch eines Kindes (Kennungen der genannten Kinder, auf feste Länge aufgefüllt), nur für die Lehrkraft verschlüsselt
                   // (ihr öffentlicher Schlüssel); der Server sieht nur, dass und wann ein Platz einen Wunsch abgegeben hat und ob die Lehrkraft ihn gesehen hat.
                   // ucouplings.pause_until = Pflichtpause dieses Geräts bis … (nur Zeitpunkt; nie in Prüfungen).
        $pdo->exec(<<<SQL
        ALTER TABLE classes ADD COLUMN names_enc TEXT;
        CREATE TABLE IF NOT EXISTS sep_wish (
            class_id INTEGER NOT NULL REFERENCES classes(id) ON DELETE CASCADE, sid TEXT NOT NULL, data_enc TEXT NOT NULL, at INTEGER NOT NULL, seen INTEGER,
            PRIMARY KEY (class_id, sid));
        ALTER TABLE ucouplings ADD COLUMN pause_until INTEGER;
        PRAGMA user_version = 75;
        SQL);
    }
    if ($v < 76) { // Lerneinheiten umhängen: units.solo = als eigene Lernzeit herausgelöst (beendete Einheiten eines Tages werden sonst auf einer Karte zusammengefasst). Kein Personenbezug.
        $pdo->exec(<<<SQL
        ALTER TABLE units ADD COLUMN solo INTEGER NOT NULL DEFAULT 0;
        PRAGMA user_version = 76;
        SQL);
    }
    if ($v < 77) { // Konto stilllegen: users.off_at = seit wann (NULL = aktiv). Anmelden gesperrt, alle Daten bleiben; endgültig löschen geht erst danach.
        $pdo->exec(<<<SQL
        ALTER TABLE users ADD COLUMN off_at INTEGER;
        PRAGMA user_version = 77;
        SQL);
    }
    if ($v < 78) { // Jahresplan: jplans = Plan einer Lehrkraft (Lernbereiche in ihrer Reihenfolge, eigene Blöcke; nur für sie verschlüsselt, Material wie ein Lernpaket –
                   // bleibt beim Löschen der Kurse). classes.plan_id = Kurs folgt diesem Plan (mehrere Kurse können demselben folgen);
                   // classes.plan_enc = was nur in diesem Kurs gilt (welche Lernzeit in welchem Block liegt, Stunden; persönlicher Schlüssel). Kein Personenbezug zu Kindern.
        $pdo->exec(<<<SQL
        CREATE TABLE IF NOT EXISTS jplans (
            id INTEGER PRIMARY KEY, owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, enc TEXT NOT NULL, updated INTEGER NOT NULL);
        CREATE INDEX IF NOT EXISTS jplans_owner ON jplans(owner_id);
        ALTER TABLE classes ADD COLUMN plan_id INTEGER;
        ALTER TABLE classes ADD COLUMN plan_enc TEXT;
        PRAGMA user_version = 78;
        SQL);
    }
    if ($v < 79) { // Jahrespläne teilen: jplans.enc liegt mit einem eigenen Schlüssel je Plan verschlüsselt (key_owner = für die Eigentümerin versiegelt; NULL = ältere
                   // Fassung, direkt für sie versiegelt), jplan_keys = Kolleg:innen mit ihrem Schlüssel (w = 1 darf bearbeiten, 0 nur lesen). v zählt die Fassung
                   // (zwei bearbeiten gleichzeitig: die zweite Speicherung merkt es). jplan_mine = nur für mich verschlüsselt: welches meiner Lernpakete zu welcher
                   // geplanten Lernzeit gehört (bleibt, wenn der Kurs gelöscht wird). Kein Personenbezug zu Kindern.
        $pdo->exec(<<<SQL
        ALTER TABLE jplans ADD COLUMN v INTEGER NOT NULL DEFAULT 1;
        ALTER TABLE jplans ADD COLUMN key_owner TEXT;
        ALTER TABLE jplans ADD COLUMN updated_by INTEGER;
        CREATE TABLE IF NOT EXISTS jplan_keys (
            plan_id INTEGER NOT NULL REFERENCES jplans(id) ON DELETE CASCADE, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            key_enc TEXT NOT NULL, w INTEGER NOT NULL DEFAULT 0, seen INTEGER NOT NULL DEFAULT 0, added INTEGER NOT NULL, PRIMARY KEY (plan_id, user_id));
        CREATE INDEX IF NOT EXISTS jplan_keys_user ON jplan_keys(user_id);
        CREATE TABLE IF NOT EXISTS jplan_mine (
            plan_id INTEGER NOT NULL REFERENCES jplans(id) ON DELETE CASCADE, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            enc TEXT NOT NULL, PRIMARY KEY (plan_id, user_id));
        PRAGMA user_version = 79;
        SQL);
    }
}
