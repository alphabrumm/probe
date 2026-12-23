<?php
// probe – Schnittstelle für die Oberfläche. Aufruf: POST api.php mit JSON { "a": "aktion", … }.
// Der Server sieht nie Passwörter, Schülernamen, Antworten oder Lösungen im Klartext: Diese verschlüsselt der Browser.

declare(strict_types=1);
require __DIR__ . '/intern/db.php'; require __DIR__ . '/intern/proj.php'; // Projekt-Sicherung der Kinder (eigene Datei)
require __DIR__ . '/intern/stats.php'; // Betriebsstatistik (Admin → Statistik): zählt jede Anfrage nebenbei, ohne Datenbank
register_shutdown_function('stat_flush');
$GLOBALS['STAT']['lt'] = ($_SERVER['HTTP_X_PROBE_LT'] ?? '') === '1';                          // Lasttest: getrennt zählen
$GLOBALS['STAT']['nf'] = max(0, min(100, (int)($_SERVER['HTTP_X_PROBE_NF'] ?? 0)));          // Ausfälle, die das Gerät seit der letzten Antwort erlebt hat
// nicht „lib“: manche Webspaces erlauben keinen Ordner dieses Namens

header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');
header('X-Content-Type-Options: nosniff');
header('Referrer-Policy: same-origin');

function out(array $data, int $code = 200): never { http_response_code($code); echo json_encode(['ok' => $code < 400] + $data, JSON_UNESCAPED_UNICODE); exit; }
function fail(string $msg, int $code = 400): never { out(['error' => $msg], $code); }
// Unerwartete Fehler als JSON statt leerer 500-Seite. SQLite „database is locked“ (Datenbank kurz blockiert, z. B. weil der Speicher des Hosters hängt):
// 503 mit busy – die Oberflächen versuchen es dann selbst noch einmal bzw. behandeln es wie einen kurzen Verbindungsausfall. Ins Fehlerprotokoll des Hosters.
set_exception_handler(function (Throwable $e): void {
    $busy = $e instanceof PDOException && (bool)preg_match('~database is locked|database table is locked|SQLITE_BUSY~i', $e->getMessage());
    error_log('probe ' . ($busy ? '(busy)' : '') . ': ' . get_class($e) . ': ' . $e->getMessage() . ' in ' . basename($e->getFile()) . ':' . $e->getLine());
    if (!headers_sent()) { http_response_code($busy ? 503 : 500); header('Content-Type: application/json; charset=utf-8'); if ($busy) header('Retry-After: 1'); }
    echo json_encode($busy ? ['ok' => false, 'busy' => true, 'error' => 'Der Server ist gerade kurz ausgelastet – bitte gleich noch einmal versuchen.']
        : ['ok' => false, 'error' => 'Fehler auf dem Server – bitte gleich noch einmal versuchen. Wenn es bleibt, dem Admin Bescheid geben.'], JSON_UNESCAPED_UNICODE);
});

$https = (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off') || ($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '') === 'https';
session_name(($_SERVER['HTTP_X_PROBE_TAB'] ?? '') === 'demo' ? 'probe_demo' : 'probe_sid'); // Demo-Fenster: eigene Sitzung, damit das echte Konto im anderen Tab angemeldet bleibt
// Sitzungen im eigenen Datenordner und so lange wie IDLE (8 h): Der Standard des Webspace räumt sonst nach ~24 Minuten ohne Anfrage auf
// (z. B. während die Lehrkraft auf die KI wartet) – und meldet ab, obwohl probe 8 Stunden zulässt.
ini_set('session.gc_maxlifetime', (string)(8 * 3600));
try { $sp = data_dir() . '/sitzungen'; if (is_dir($sp) || @mkdir($sp, 0700, true)) session_save_path($sp); } catch (Throwable $e) { }
session_set_cookie_params(['lifetime' => 0, 'path' => rtrim(dirname($_SERVER['SCRIPT_NAME']), '/') . '/', 'secure' => $https, 'httponly' => true, 'samesite' => 'Strict']);
session_start();

/* Notfall-Reset (z. B. Admin-Passwort verloren): Die Datei data/notfall.txt lässt sich nur per FTP anlegen
   (Workflow „probe: Notfall-Reset“). Inhalt: „Nutzername Salz Login-Wert“ – „*“ statt Nutzername = erstes Admin-Konto.
   probe setzt das Konto beim nächsten Aufruf auf dieses Startpasswort zurück, macht es zum Admin und löscht die Datei.
   Schlüssel und Prüfungen bleiben; mit dem Wiederherstellungscode bleiben sie lesbar. */
(function (): void {
    $d = data_dir(); $f = "$d/notfall.txt"; if (!is_file($f)) return;
    $p = preg_split('~\s+~', trim((string)file_get_contents($f))); @unlink($f);
    $log = fn(string $m) => file_put_contents("$d/notfall.log", date('Y-m-d H:i:s') . " $m\n", FILE_APPEND);
    if (count($p) !== 3 || !b64ok($p[1]) || !hexok($p[2])) { $log('ungültige Datei'); return; }
    $pdo = db();
    $st = $p[0] === '*' ? $pdo->query('SELECT id, kuerzel FROM users WHERE is_admin = 1 AND is_demo = 0 ORDER BY id LIMIT 1')
                        : $pdo->prepare('SELECT id, kuerzel FROM users WHERE kuerzel = ? AND is_demo = 0');
    if ($p[0] !== '*') $st->execute([$p[0]]);
    $u = $st->fetch(); if (!$u) { $log("Konto {$p[0]} nicht gefunden"); return; }
    $pdo->prepare('UPDATE users SET salt = ?, login_hash = ?, must_setup = 1, is_admin = 1, off_at = NULL WHERE id = ?')->execute([$p[1], password_hash($p[2], PASSWORD_DEFAULT), $u['id']]);
    $pdo->prepare('DELETE FROM login_fails WHERE kuerzel = ?')->execute([mb_strtolower($u['kuerzel'])]);
    $log("Konto {$u['kuerzel']} auf Startpasswort zurückgesetzt");
})();

if ($_SERVER['REQUEST_METHOD'] !== 'POST') fail('Nur POST', 405);
if (!str_starts_with($_SERVER['CONTENT_TYPE'] ?? '', 'application/json')) fail('JSON erwartet', 415);
// große Lernpfade mit Apps (bis 12 MB je App): mehr Speicher versuchen; zu große Anfragen verwirft PHP stillschweigend → klar melden
@ini_set('memory_limit', '512M');
$pmax = (function (string $v): int { $n = (int)$v; $u = strtolower(substr(trim($v), -1)); return $u === 'g' ? $n << 30 : ($u === 'm' ? $n << 20 : ($u === 'k' ? $n << 10 : $n)); })((string)ini_get('post_max_size'));
if ($pmax > 0 && (int)($_SERVER['CONTENT_LENGTH'] ?? 0) > $pmax) fail('Zu groß für den Webspace: höchstens ' . round($pmax / 1048576) . ' MB auf einmal (post_max_size). Die App oder der Lernpfad ist zu groß – Bilder und Töne verkleinern oder den Hoster bitten, post_max_size zu erhöhen.', 413);
$in = json_decode((string)file_get_contents('php://input'), true);
if (!is_array($in)) fail('Ungültige Anfrage');
$a = (string)($in['a'] ?? '');

const IDLE = 8 * 3600; // nach 8 Stunden ohne Aktivität abmelden
$uid = (int)($_SESSION['uid'] ?? 0);
if ($uid && time() - (int)($_SESSION['seen'] ?? 0) > IDLE) { $_SESSION = []; session_regenerate_id(true); $uid = 0; }
if ($uid) { $_SESSION['seen'] = time(); stat_dev('l', "u$uid"); }

/* ---------- Hilfen ---------- */
function str(array $in, string $k, int $max = 200, bool $req = false): string {
    $v = trim((string)($in[$k] ?? ''));
    if ($req && $v === '') fail("„{$k}“ fehlt");
    if (mb_strlen($v) > $max) fail("„{$k}“ ist zu lang");
    return $v;
}
function blob(array $in, string $k, int $max = 20_000_000): ?string {
    if (!array_key_exists($k, $in) || $in[$k] === null) return null;
    $v = (string)$in[$k]; if (strlen($v) > $max) fail('Daten zu groß'); return $v;
}
function b64ok(string $s, int $min = 16): bool { return strlen($s) >= $min && preg_match('~^[A-Za-z0-9+/=_-]+$~', $s) === 1; }
function hexok(string $s): bool { return preg_match('~^[0-9a-f]{64}$~', $s) === 1; }
function user(int $id): ?array { $st = db()->prepare('SELECT * FROM users WHERE id = ?'); $st->execute([$id]); return $st->fetch() ?: null; }
const OFF_MSG = 'Dieses Konto ist stillgelegt. Bitte wende dich an den Admin.';
function me(): array {
    global $uid; if (!$uid) fail('Bitte anmelden', 401);
    $u = user($uid); if (!$u) { $_SESSION = []; fail('Bitte anmelden', 401); }
    if ($u['off_at']) fail(OFF_MSG, 401); // stillgelegt: auch offene Sitzungen enden
    return $u;
}
function csrf(): void {
    if (!hash_equals((string)($_SESSION['csrf'] ?? ''), (string)($_SERVER['HTTP_X_PROBE_CSRF'] ?? ''))) fail('Sitzung abgelaufen – bitte neu laden', 403);
}
function need_keys(array $u): void { if ($u['must_setup']) fail('Bitte zuerst ein eigenes Passwort festlegen', 403); }
/** Fachschaften einer Lehrkraft: über ihre Fächer oder als Fachleitung */
function lps_my_fs(int $uid): array {
    $st = db()->prepare('SELECT DISTINCT fs.id, fs.name FROM fachschaften fs WHERE fs.id IN (SELECT f.fachschaft_id FROM user_faecher uf JOIN faecher f ON f.id = uf.fach_id WHERE uf.user_id = ?)
      OR fs.id IN (SELECT fachschaft_id FROM fachleitungen WHERE user_id = ?) ORDER BY fs.name'); $st->execute([$uid, $uid]); return $st->fetchAll();
}
/** mögliche Empfänger einer Freigabe (mit eingerichtetem Konto, ohne mich): eine Lehrkraft, eine Fachschaft oder alle */
/** Jahresplan, wenn ich ihn sehen darf (eigener oder mit mir geteilt); darf_w = bearbeiten */
function jp_access(array $u, int $id): ?array {
    $st = db()->prepare('SELECT p.*, k.w AS kw, k.user_id AS ku FROM jplans p LEFT JOIN jplan_keys k ON k.plan_id = p.id AND k.user_id = ? WHERE p.id = ?'); $st->execute([$u['id'], $id]); $p = $st->fetch();
    if (!$p || ((int)$p['owner_id'] !== (int)$u['id'] && !$p['ku'])) return null;
    $p['darf_w'] = (int)$p['owner_id'] === (int)$u['id'] || (int)$p['kw'] === 1; return $p;
}
/** Kolleg:in nicht mehr dabei: Folgen Kurse von ihr dem Plan, bekommt sie den jetzigen Stand als eigenen Plan (gleicher Inhalt, ihr bisheriger Schlüssel) – sonst stünden ihre Kurse ohne Plan da */
function jp_detach(PDO $pdo, array $p, array $k): void {
    $uid = (int)$k['user_id']; $id = (int)$p['id'];
    $n = $pdo->prepare('SELECT COUNT(*) FROM classes WHERE owner_id = ? AND plan_id = ?'); $n->execute([$uid, $id]);
    if ((int)$n->fetchColumn()) {
        $pdo->prepare('INSERT INTO jplans (owner_id, enc, key_owner, v, updated, updated_by) VALUES (?,?,?,1,?,?)')->execute([$uid, $p['enc'], $k['key_enc'], time(), $uid]); $neu = (int)$pdo->lastInsertId();
        $pdo->prepare('UPDATE classes SET plan_id = ? WHERE owner_id = ? AND plan_id = ?')->execute([$neu, $uid, $id]);
        $pdo->prepare('UPDATE jplan_mine SET plan_id = ? WHERE plan_id = ? AND user_id = ?')->execute([$neu, $id, $uid]);
    } else $pdo->prepare('DELETE FROM jplan_mine WHERE plan_id = ? AND user_id = ?')->execute([$id, $uid]);
    $pdo->prepare('DELETE FROM jplan_keys WHERE plan_id = ? AND user_id = ?')->execute([$id, $uid]);
}
function lps_members(string $scope, ?int $target, int $me): array {
    $base = 'SELECT id, kuerzel, name, pub_key FROM users WHERE is_demo = 0 AND must_setup = 0 AND pub_key IS NOT NULL AND off_at IS NULL AND id <> ?';
    if ($scope === 'lk') { $st = db()->prepare($base . ' AND id = ?'); $st->execute([$me, (int)$target]); }
    elseif ($scope === 'fs') { $st = db()->prepare($base . ' AND (id IN (SELECT uf.user_id FROM user_faecher uf JOIN faecher f ON f.id = uf.fach_id WHERE f.fachschaft_id = ?) OR id IN (SELECT user_id FROM fachleitungen WHERE fachschaft_id = ?)) ORDER BY kuerzel'); $st->execute([$me, (int)$target, (int)$target]); }
    else { $st = db()->prepare($base . ' ORDER BY kuerzel'); $st->execute([$me]); }
    return $st->fetchAll();
}
function admin(): array { $u = me(); csrf(); need_keys($u); if (!$u['is_admin']) fail('Nur für Admins', 403); return $u; }
function teacher(): array { $u = me(); csrf(); need_keys($u); return $u; }
/** freigegebene probe-Apps der Lehrkraft (Admin); null = alle (Admin, Demo). „eigene“ = eigene Apps bauen und geteilte nutzen */
/** neue Konten: die Beispiel-Apps für alle Fächer sind gleich freigegeben (Informatik-Apps und „eigene“ weiter nur über den Admin) */
function papp_default(int $uid): void {
    $ins = db()->prepare('INSERT OR IGNORE INTO papp_grants (user_id, app_id) VALUES (?, ?)');
    foreach (PAPP_BUILTIN as $id => $fach) if ($fach === '') $ins->execute([$uid, $id]);
}
/** neue Standard-Apps (Beispiel-Apps für alle Fächer, Fach '' in PAPP_BUILTIN) einmal an alle bestehenden Lehrkräfte verteilen, die schon
 *  Beispiel-Apps haben – wer vom Admin gar keine Beispiel-Apps bekommen hat, bleibt ohne. Schon verteilte Apps stehen in settings
 *  „papp_beispiele“, damit eine vom Admin später entzogene App nicht wiederkommt. Fehlt der Eintrag, gelten alle Beispiel-Apps außer
 *  Stromkreis-Labor, FlowPad und Experiment als verteilt (die beiden kamen nach der Freigabe je Lehrkraft dazu bzw. galten vorher nur für Informatik). */
function papp_beispiele_verteilen(): void {
    $alle = array_keys(array_filter(PAPP_BUILTIN, fn($f) => $f === ''));
    $s = setting('papp_beispiele'); $schon = $s === null ? array_values(array_diff($alle, ['stromkreislabor', 'flowpad', 'experiment'])) : (json_decode($s, true) ?: []);
    $neu = array_values(array_diff($alle, $schon)); if (!$neu) return;
    $pdo = db(); $pdo->exec('BEGIN IMMEDIATE');
    try {
        $s = setting('papp_beispiele'); if ($s !== null) { $schon = json_decode($s, true) ?: []; $neu = array_values(array_diff($alle, $schon)); } // ein gleichzeitiger Aufruf war schneller
        if ($neu && $schon) {
            $in = implode(',', array_fill(0, count($schon), '?'));
            $st = $pdo->prepare("SELECT DISTINCT g.user_id FROM papp_grants g JOIN users x ON x.id = g.user_id WHERE x.is_demo = 0 AND g.app_id IN ($in)"); $st->execute($schon);
            $ins = $pdo->prepare('INSERT OR IGNORE INTO papp_grants (user_id, app_id) VALUES (?, ?)');
            foreach ($st->fetchAll(PDO::FETCH_COLUMN) as $uid) foreach ($neu as $id) $ins->execute([(int)$uid, $id]);
        }
        $pdo->prepare('INSERT INTO settings (k, v, updated) VALUES (?, ?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v, updated = excluded.updated')->execute(['papp_beispiele', json_encode(array_values(array_unique(array_merge($schon, $neu)))), time()]);
        $pdo->exec('COMMIT');
    } catch (Throwable $e) { $pdo->exec('ROLLBACK'); throw $e; }
}
function papp_grants(array $u): ?array {
    if (!empty($u['is_admin']) || !empty($u['is_demo'])) return null;
    $st = db()->prepare('SELECT app_id FROM papp_grants WHERE user_id = ? ORDER BY app_id'); $st->execute([(int)$u['id']]); return $st->fetchAll(PDO::FETCH_COLUMN);
}
/** darf die Lehrkraft diese App nutzen? eigene (own…) und geteilte (sh…) über „eigene“ */
function papp_ok(?array $g, string $id): bool { return $g === null || in_array(preg_match('~^(own|sh)\d+$~', $id) ? 'eigene' : $id, $g, true); }
const PAPP_ID_RE = '~^[a-z0-9-]{1,40}$~';
function fake_salt(string $k): string { return base64_encode(substr(hash_hmac('sha256', mb_strtolower($k), server_secret(), true), 0, 16)); }
/** Adressen der Apps für Programmier-Aufgaben (JPad …); leer = Standard aus pathfinder (core/pfapp.js).
 *  Testinstanz: in config.local.php z. B. 'apps' => ['jpad' => 'https://alphabrumm.github.io/jpad/'] */
function apps_cfg(): ?array {
    $a = probe_config()['apps'] ?? null; if (!is_array($a)) return null;
    $o = []; foreach ($a as $k => $v) if (is_string($k) && preg_match('~^[a-z]{2,12}$~', $k) && is_string($v) && preg_match('~^(https://|http://(localhost|127\.0\.0\.1)(:\d+)?/)[^\s"<>]*$~', $v)) $o[$k] = $v;
    return $o ?: null;
}
/** Apps im Modul Unterricht (volle Fassung mit Lernpfaden, nicht die Prüfungsfassung); config 'apps_unterricht' => ['jpad' => …] */
/** eingebaute Apps, die ein Admin für alle ändern kann: Datei-Apps (ganz) bzw. Apps mit eigener Adresse (Steckbrief) – Dateien siehe appfile.php */
const PAPP_KIND = ['zellaufbau' => 'file', 'textwerkstatt' => 'file', 'quellenwerkbank' => 'file', 'skillbox' => 'file', 'sprachwerkstatt' => 'file', 'podcaststudio' => 'file', 'samplepad' => 'file', 'chemietoolbox' => 'file', 'textefolien' => 'file', 'rechenweg' => 'file', 'inspectormusic' => 'file', 'farbenlehre' => 'file', 'stromkreislabor' => 'file', 'experiment' => 'file',
    'qpad' => 'url', 'flowpad' => 'url', 'hyperpad' => 'url', 'weos' => 'url'];
const UAPPS = ['jpad' => 'https://jpad.pandapy.de/', 'qpad' => 'https://qpad.pandapy.de/', 'flowpad' => 'https://flowpad.pandapy.de/', 'hyperpad' => 'https://hyperpad.pandapy.de/', 'weos' => 'https://weos.pandapy.de/'];
function uapps(): array {
    $a = probe_config()['apps_unterricht'] ?? []; $o = UAPPS;
    if (is_array($a)) foreach ($a as $k => $v) if (is_string($k) && isset(UAPPS[$k]) && is_string($v) && preg_match('~^(https://|http://(localhost|127\.0\.0\.1)(:\d+)?/)[^\s"<>]*$~', $v)) $o[$k] = $v;
    return $o;
}
/** Apps mit eigener Kopie in probe (z. B. flowpad/ – nur diese Domain gibt das MDM in Prüfungen frei); legt der Deploy an (webspace.yml).
 *  Prüfungs-Aufgaben laden sie von dort, abgeschottet im Rahmen (pathfinder mountApp: gleicher Ursprung → sandbox). */
const LOCAL_APPS = ['flowpad'];
function local_apps(): array { return array_values(array_filter(LOCAL_APPS, fn($id) => is_file(__DIR__ . "/$id/index.html"))); }
function ip(): string { return (string)($_SERVER['REMOTE_ADDR'] ?? ''); }
/* Schulweite Einstellungen (nur Unkritisches im Klartext) */
function setting(string $k): ?string { $st = db()->prepare('SELECT v FROM settings WHERE k = ?'); $st->execute([$k]); $v = $st->fetchColumn(); return $v === false ? null : (string)$v; }
function set_setting(string $k, ?string $v): void { if ($v === null || $v === '') db()->prepare('DELETE FROM settings WHERE k = ?')->execute([$k]); else db()->prepare('INSERT INTO settings (k, v, updated) VALUES (?,?,?) ON CONFLICT(k) DO UPDATE SET v = excluded.v, updated = excluded.updated')->execute([$k, $v, time()]); }
/** Links für alle: Cloud-Speicher der Schule, Name und allgemeine Adresse der Lernplattform (lp_url: Menü „ByCS“ der Lehrkräfte) */
function links_public(): array { $u = setting('cloud_url'); return ['cloud' => $u ? ['name' => setting('cloud_name') ?: 'Cloud-Speicher', 'url' => $u] : null, 'lp' => setting('lp_name') ?: 'Lernplattform', 'lp_url' => setting('lp_url') ?: null]; }
/** Allgemeine https-Adresse ohne Freigabe-Token (kein ?…, kein #…, keine Freigabe-Pfade wie /s/…) – sonst Fehlermeldung */
function plain_url(string $u): string {
    $p = parse_url($u); if (!$p || strtolower($p['scheme'] ?? '') !== 'https' || empty($p['host'])) fail('Bitte eine Adresse mit https:// eintragen.');
    if (isset($p['query']) || isset($p['fragment']) || isset($p['user']) || preg_match('~/(s|f|share|shares|invite|public|index\.php/s)/~i', ($p['path'] ?? '') . '/')) fail('Bitte nur die allgemeine Adresse eintragen (z. B. die Startseite) – keine Freigabelinks mit Zugangsschlüssel.');
    return $u;
}
/** tägliche Sicherung: bei der Anmeldung (bzw. dem Öffnen) eines Admins, höchstens einmal in 24 Stunden, nie während einer Prüfung.
    Volle Kopie (VACUUM INTO, ~1 s bei 50 MB); läuft erst, nachdem die Antwort beim Browser ist. */
function auto_backup(array $u): void {
    if (empty($u['is_admin']) || !empty($u['is_demo'])) return;
    $all = glob(backup_dir() . '/probe-*.sqlite') ?: []; if ($all && max(array_map('filemtime', $all)) > time() - 86400) return;
    $pdo = db(); if ((int)$pdo->query("SELECT COUNT(*) FROM exams WHERE status IN ('offen', 'geschlossen')")->fetchColumn()) return;
    $h = @fopen(backup_dir() . '/.auto.lock', 'c'); if (!$h || !flock($h, LOCK_EX | LOCK_NB)) return; // zwei Admins gleichzeitig: nur eine Sicherung
    register_shutdown_function(function () use ($h) {
        if (session_status() === PHP_SESSION_ACTIVE) session_write_close(); // die nächste Anfrage des Admins wartet nicht auf die Sicherung
        if (function_exists('fastcgi_finish_request')) fastcgi_finish_request();
        try { // eigene Verbindung: die der Anfrage hat evtl. noch offene Lese-Cursor („SQL statements in progress“)
            $c = new PDO('sqlite:' . data_dir() . '/probe.sqlite', null, null, [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION]); $c->exec('PRAGMA busy_timeout = 5000');
            db_snapshot($c, 'auto'); proj_daily($c); $c = null;
        } catch (Throwable $e) { backup_log('FEHLER (auto): ' . $e->getMessage()); } finally { flock($h, LOCK_UN); fclose($h); }
    });
}
/** Admin-Benachrichtigungen (Admins und Abonnent:innen ohne Admin-Rechte): nur Anzahlen und Termine, keine Namen, Klassen oder Fächer */
function admin_tasks(): array {
    $pdo = db(); $T = []; $now = time(); $add = function (string $k, int $n) use (&$T) { if ($n > 0) $T[] = ['k' => $k, 'n' => $n]; };
    $real = (int)$pdo->query('SELECT COUNT(*) FROM users WHERE is_demo = 0 AND must_setup = 0 AND pub_key IS NOT NULL AND off_at IS NULL')->fetchColumn();
    $trust = $pdo->query('SELECT trust_tk FROM sol_tkid WHERE scope = 0')->fetchColumn();
    if (!$trust) $add('acc_setup', $real > 1 ? 1 : 0); // Bestätigung der Konten noch nicht eingerichtet
    else $add('acc', (int)$pdo->query('SELECT COUNT(*) FROM users WHERE is_demo = 0 AND must_setup = 0 AND pub_key IS NOT NULL AND off_at IS NULL AND acc_sig IS NULL')->fetchColumn());
    $st = $pdo->prepare('SELECT COUNT(*) FROM users WHERE is_demo = 0 AND must_setup = 1 AND off_at IS NULL AND COALESCE(start_at, created) < CAST(? AS INTEGER)'); $st->execute([$now - 14 * 86400]); $add('startpw', (int)$st->fetchColumn());
    $all = glob(backup_dir() . '/probe-*.sqlite') ?: []; $last = $all ? max(array_map('filemtime', $all)) : 0;
    if (!$last) $add('backup_none', 1); else $add('backup_old', $last < $now - 7 * 86400 ? (int)floor(($now - $last) / 86400) : 0); // Tage seit der letzten Sicherung
    $lf = backup_dir() . '/protokoll.log'; $err = 0;
    if (is_file($lf)) foreach (array_slice(file($lf, FILE_IGNORE_NEW_LINES) ?: [], -50) as $l) if (str_contains($l, 'FEHLER') && ($t = strtotime(substr($l, 0, 19))) && $t > $last) $err++;
    $add('backup_err', $err);
    $add('schoolkey', (int)$pdo->query('SELECT COUNT(*) FROM school_keys WHERE active = 1')->fetchColumn() ? 0 : 1);
    $nf = data_dir() . '/notfall.log'; $seen = (int)($pdo->query("SELECT v FROM settings WHERE k = 'notfall_seen'")->fetchColumn() ?: 0);
    $add('notfall', is_file($nf) && filemtime($nf) > $seen ? 1 : 0);
    $md = date('m-d', $now); // Schuljahresende: ab 15. Juli bis Ende September, solange Prüfungen oder Coaching-Daten des abgelaufenen Schuljahres da sind
    if ($md >= '07-15' && $md <= '09-30') { $sj = schuljahr(date('Y-m-d', $now - ($md >= '08-01' ? 60 * 86400 : 0)));
        $q = $pdo->prepare('SELECT (SELECT COUNT(*) FROM exams e JOIN users o ON o.id = e.owner_id AND o.is_demo = 0 WHERE e.schuljahr = ?) + (SELECT COUNT(*) FROM coachings c JOIN users o ON o.id = c.owner_id AND o.is_demo = 0 WHERE c.schuljahr = ?) + (SELECT COUNT(*) FROM talks t JOIN users o ON o.id = t.owner_id AND o.is_demo = 0 WHERE t.schuljahr = ?)');
        $q->execute([$sj, $sj, $sj]); $add('jahresende', (int)$q->fetchColumn()); }
    $tz = new DateTimeZone('Europe/Berlin'); $d0 = (new DateTime('now', $tz))->format('Y-m-d');
    $real = 'JOIN users o ON o.id = e.owner_id AND o.is_demo = 0';
    $d1 = (new DateTime('+13 days', $tz))->format('Y-m-d');
    $ex = $pdo->prepare("SELECT e.datum FROM exams e $real WHERE e.datum BETWEEN ? AND ? AND e.status = 'entwurf' ORDER BY e.datum"); $ex->execute([$d0, $d1]); // alle der nächsten 14 Tage
    $run = (int)$pdo->query("SELECT COUNT(*) FROM exams e $real WHERE e.status IN ('offen', 'geschlossen')")->fetchColumn();
    return ['tasks' => $T, 'exams' => $ex->fetchAll(PDO::FETCH_COLUMN), 'laeuft' => $run, 'vergangen' => adm_past(), 'speicher' => proj_usage()];
}
/** läuft gerade eine Prüfung (geöffnet in den letzten 24 Stunden und noch nicht beendet)? – vor Stilllegen und Löschen */
function exam_running(int $owner = 0): bool {
    $st = db()->prepare("SELECT 1 FROM exams e JOIN users o ON o.id = e.owner_id AND o.is_demo = 0 WHERE e.status IN ('offen', 'geschlossen') AND COALESCE(e.opened, e.updated) > CAST(? AS INTEGER)" . ($owner ? ' AND e.owner_id = ' . $owner : '') . ' LIMIT 1');
    $st->execute([time() - 86400]); return (bool)$st->fetchColumn();
}
/** nicht übernommene Coaching-Übergaben (enthalten Coaching-Daten), nach dem Schuljahr, in dem sie geschickt wurden */
function handover_sj(string $sj): array { return array_values(array_map(fn($h) => (int)$h['id'], array_filter(db()->query('SELECT id, created FROM c_handover')->fetchAll(), fn($h) => schuljahr(date('Y-m-d', (int)$h['created'])) === $sj))); }
/** nach dem Löschen: Speicher freigeben, damit nichts Gelöschtes in der Datei bleibt */
function purge_vacuum(): void { try { db()->exec('VACUUM'); db()->exec('PRAGMA wal_checkpoint(TRUNCATE)'); } catch (Throwable $e) { error_log('VACUUM: ' . $e->getMessage()); } }
/** Admin: was je Schuljahr da ist – nur Anzahlen */
function purge_info(): array {
    $J = []; $own = 'x.owner_id IN (SELECT id FROM users WHERE is_demo = 0)';
    $add = function (string $k, string $q) use (&$J) { foreach (db()->query($q)->fetchAll() as $r) $J[$r['schuljahr']][$k] = (int)$r['n']; };
    $add('pruefungen', "SELECT x.schuljahr, COUNT(*) AS n FROM exams x WHERE $own GROUP BY x.schuljahr");
    $add('beendet', "SELECT x.schuljahr, COUNT(*) AS n FROM exams x WHERE $own AND x.status IN ('beendet', 'veroeffentlicht') GROUP BY x.schuljahr");
    $add('archiviert', "SELECT x.schuljahr, COUNT(*) AS n FROM exams x WHERE $own AND x.status IN ('beendet', 'veroeffentlicht') AND x.archived IS NOT NULL GROUP BY x.schuljahr");
    $add('coachings', "SELECT x.schuljahr, COUNT(*) AS n FROM coachings x WHERE $own GROUP BY x.schuljahr");
    $add('ohne_auswertung', "SELECT x.schuljahr, COUNT(*) AS n FROM coachings x WHERE $own AND NOT EXISTS (SELECT 1 FROM coaching_reports r WHERE r.coaching_id = x.id) GROUP BY x.schuljahr");
    $add('auswertungen', 'SELECT x.schuljahr, COUNT(*) AS n FROM coaching_reports x GROUP BY x.schuljahr');
    $add('notizen', "SELECT x.schuljahr, COUNT(*) AS n FROM talks x WHERE $own GROUP BY x.schuljahr");
    $add('kurse', "SELECT x.schuljahr, COUNT(*) AS n FROM classes x WHERE $own AND x.kind <> 'sol' GROUP BY x.schuljahr");
    $add('sol', "SELECT x.schuljahr, COUNT(*) AS n FROM classes x WHERE $own AND x.kind = 'sol' GROUP BY x.schuljahr");
    $add('lernzeiten', "SELECT x.schuljahr, COUNT(*) AS n FROM lzeit z JOIN classes x ON x.id = z.class_id WHERE $own GROUP BY x.schuljahr");
    $add('laufend', "SELECT x.schuljahr, COUNT(*) AS n FROM units z JOIN classes x ON x.id = z.class_id WHERE $own AND z.status = 'laeuft' GROUP BY x.schuljahr");
    foreach (db()->query('SELECT created FROM c_handover')->fetchAll(PDO::FETCH_COLUMN) as $t) { $sj = schuljahr(date('Y-m-d', (int)$t)); $J[$sj]['uebergaben'] = ($J[$sj]['uebergaben'] ?? 0) + 1; }
    krsort($J); $o = []; $K = ['pruefungen', 'beendet', 'archiviert', 'coachings', 'ohne_auswertung', 'auswertungen', 'notizen', 'kurse', 'sol', 'lernzeiten', 'laufend', 'uebergaben'];
    foreach ($J as $sj => $x) { $z = ['schuljahr' => (string)$sj]; foreach ($K as $k) $z[$k] = $x[$k] ?? 0; $o[] = $z; }
    return $o;
}
/** Admin: Prüfungen der letzten 14 Tage (vor heute) je Tag – durchgeführt bzw. nie gestartet; nur Anzahlen, ohne Lehrkraft, Klasse, Fach */
function adm_past(): array {
    $tz = new DateTimeZone('Europe/Berlin'); $a = (new DateTime('-14 days', $tz))->format('Y-m-d'); $b = (new DateTime('-1 day', $tz))->format('Y-m-d');
    $st = db()->prepare("SELECT e.datum, COUNT(*) AS n, SUM(e.status = 'entwurf') AS nie FROM exams e JOIN users o ON o.id = e.owner_id AND o.is_demo = 0 WHERE e.datum BETWEEN ? AND ? GROUP BY e.datum ORDER BY e.datum DESC");
    $st->execute([$a, $b]); return array_map(fn($r) => ['datum' => $r['datum'], 'n' => (int)$r['n'], 'nie' => (int)$r['nie']], $st->fetchAll());
}
function ufields(array $u): array {
    $fl = db()->prepare('SELECT f.id, f.name FROM fachleitungen l JOIN fachschaften f ON f.id = l.fachschaft_id WHERE l.user_id = ? ORDER BY f.name');
    $fl->execute([$u['id']]);
    return ['id' => (int)$u['id'], 'kuerzel' => $u['kuerzel'], 'name' => $u['name'], 'is_admin' => (bool)$u['is_admin'], 'must_setup' => (bool)$u['must_setup'],
        'has_keys' => (bool)$u['pub_key'], 'demo' => (bool)$u['demo'], 'is_demo' => (bool)$u['is_demo'], 'is_berater' => (bool)($u['is_berater'] ?? 0), 'admin_notify' => (bool)($u['admin_notify'] ?? 0),
        'adm' => !$u['is_demo'] && ($u['is_admin'] || !empty($u['admin_notify'])) && $u['pub_key'] ? admin_tasks() : null, 'links' => links_public(), 'fachleitung' => $fl->fetchAll(), 'faecher' => user_faecher((int)$u['id']), 'prefs' => prefs_of($u),
        'rec_ok' => !empty($u['rec_at']), 'sec_due' => (int)($u['sec_due'] ?? 0), 'sec_n' => (int)($u['sec_n'] ?? 0)];
}
const SEC_FIRST = 7 * 86400; // erster Sicherheits-Check eine Woche nach dem Anlegen der Schlüssel
const PREFS = ['pruefungen', 'sol', 'unterricht', 'notizen', 'umfragen', 'coaching', 'planpad', 'willkommen', 'hk_rechts', 'hk_rot', 'fokus_ton_aus', 'start_c', 'presi', 'zeit_links']; // start_c: im Coaching-Zeitraum registriert (nur Coaching, Start im Coaching) // hk_rechts: Erwartungshorizont bei Hochkant-Fotos rechts (Linkshänder); hk_rot: Korrekturfarbe Rot statt Grün // willkommen: Einführung schon gesehen // Module (und PlanPad-Kopplung) im Konto-Menü
const PREFS_ON = ['pruefungen', 'unterricht', 'coaching']; // ohne eigene Wahl an (auch im Demomodus): Kurse, Prüfungen, Unterricht, Coaching (3.12.2026) – der Rest ist zunächst aus; eigene Wahl bleibt gespeichert
const THEMES = ['gelb', 'blau', 'nacht', 'weiss', 'gold', 'sepia', 'bunt']; // Farbschemata (app/themes/; bunt = app/icon.svg), Standard: gelb
const PRESI_THEMES = ['album', 'notiz', 'karte', 'hack', 'zeitung', 'modern']; // Stile der Baukasten-Presi (app/presithemes.js)
function prefs_of(array $u): array { $p = json_decode((string)($u['prefs'] ?? ''), true) ?: []; $o = []; $on = !empty($u['is_admin']) && empty($u['is_demo']) ? [] : PREFS_ON; /* Admin: alle Module zunächst aus (eigene Wahl möglich) */ foreach (PREFS as $k) $o[$k] = array_key_exists($k, $p) ? !empty($p[$k]) : in_array($k, $on, true); $o['theme'] = in_array($p['theme'] ?? '', THEMES, true) ? $p['theme'] : 'gelb'; $o['apps_aus'] = apps_aus($p['apps_aus'] ?? []); $o['apps_pin'] = apps_aus($p['apps_pin'] ?? []); $o['apps_weg'] = apps_aus($p['apps_weg'] ?? []); return $o; }
const MODULE = ['pruefungen', 'sol', 'unterricht', 'notizen', 'umfragen', 'presi', 'coaching']; // Module im Menü (Konto › Module)
/** Standard für neue Lehrkräfte (Admin › Links & Regeln): ['module' => [...] | null (= PREFS_ON), 'bis' => 'YYYY-MM-DD' | ''] */
function neu_module(): array {
    $m = json_decode((string)setting('neu_module'), true); $bis = (string)(setting('neu_module_bis') ?? '');
    if (!is_array($m) && ($old = setting('start_coaching_bis'))) { $m = ['coaching']; $bis = $old; } // frühere Einstellung „Nur Coaching bis“
    return ['module' => is_array($m) ? array_values(array_intersect(MODULE, $m)) : null, 'bis' => $bis];
}
/** prefs für ein neues Konto (null = Standard). Gilt bis einschließlich „bis“; Admin-Konten behalten ihren eigenen Start */
function start_prefs(): ?string {
    $n = neu_module(); if ($n['module'] === null || ($n['bis'] !== '' && date('Y-m-d') > $n['bis'])) return null;
    $p = []; foreach (MODULE as $k) $p[$k] = in_array($k, $n['module'], true);
    if ($p['coaching'] && !$p['pruefungen'] && !$p['unterricht']) $p['start_c'] = true; // Start im Coaching, ohne Fächerfrage und Kurse-Menü
    return json_encode($p);
}
/** ausgeblendete Beispiel-Apps (IDs der eingebauten Apps) */
function apps_aus($v): array { return array_slice(array_values(array_unique(array_filter(is_array($v) ? $v : [], fn($x) => is_string($x) && preg_match('/^[a-z0-9-]{1,40}$/', $x)))), 0, 50); }
function user_faecher(int $id): array {
    $st = db()->prepare('SELECT fach_id FROM user_faecher WHERE user_id = ?'); $st->execute([$id]);
    return array_map('intval', $st->fetchAll(PDO::FETCH_COLUMN));
}
function set_user_faecher(int $id, array $ids): void {
    db()->prepare('DELETE FROM user_faecher WHERE user_id = ?')->execute([$id]);
    $st = db()->prepare('INSERT OR IGNORE INTO user_faecher (user_id, fach_id) SELECT ?, id FROM faecher WHERE id = ?');
    foreach ($ids as $f) $st->execute([$id, (int)$f]);
}
function keys(array $u): array { return ['pub_key' => $u['pub_key'], 'priv_pw' => $u['priv_pw'], 'rec_salt' => $u['rec_salt'], 'priv_rec' => $u['priv_rec']]; }
function schuljahr(?string $datum = null): string {
    $t = $datum && preg_match('~^\d{4}-\d{2}-\d{2}$~', $datum) ? strtotime($datum) : time();
    $y = (int)date('Y', $t); $m = (int)date('n', $t);
    $s = $m >= 8 ? $y : $y - 1;
    return $s . '/' . str_pad((string)(($s + 1) % 100), 2, '0', STR_PAD_LEFT);
}
function own_exam(array $u, int $id): array {
    $st = db()->prepare('SELECT * FROM exams WHERE id = ? AND owner_id = ?'); $st->execute([$id, $u['id']]);
    return $st->fetch() ?: fail('Prüfung nicht gefunden', 404);
}
/** Schülerfassung für die Schüler-Geräte: verschlüsselt (doc_enc, Schlüssel nur im QR-Code) – alte Prüfungen noch im Klartext */
function student_doc(array $e): array {
    if (!empty($e['student_enc'])) return ['doc_enc' => $e['student_enc']];
    if (!empty($e['student_doc'])) return ['doc' => json_decode((string)$e['student_doc'], true)];
    return ['doc' => null]; // beendet: die Schülerfassung ist gelöscht
}
/** grüner Punkt: archiviert und die Bewertung seither nicht geändert */
function archived_ok(array $e): bool { return !empty($e['archived']) && (string)($e['archived_hash'] ?? '') === (string)($e['grading_hash'] ?? ''); }
const ARCH_STATES = ['beendet', 'veroeffentlicht'];
/** Fachschaft einer Prüfung (über das Fach) */
function exam_fachschaft(array $e): string {
    if (!$e['fach_id']) return '';
    $st = db()->prepare('SELECT s.name FROM faecher f JOIN fachschaften s ON s.id = f.fachschaft_id WHERE f.id = ?'); $st->execute([(int)$e['fach_id']]); return (string)($st->fetchColumn() ?: '');
}
/** Schüler-Gerät im Modul Unterricht: Geräteschlüssel prüfen (gesperrte Geräte abweisen) */
function ucoupling(array $in): array {
    $t = (string)($in['token'] ?? ''); if (!preg_match('~^[0-9a-f]{48}$~', $t)) fail('Nicht gekoppelt', 401);
    $st = db()->prepare('SELECT k.*, c.name, c.fach, c.owner_id, c.kind, c.link_enc, c.leih FROM ucouplings k JOIN classes c ON c.id = k.class_id WHERE k.token_hash = ?'); $st->execute([hash('sha256', $t)]); $k = $st->fetch(); $st->closeCursor();
    if (!$k) { $m = db()->prepare('SELECT 1 FROM ucouplings WHERE moved_hash = ?'); $m->execute([hash('sha256', $t)]);
        if ($m->fetchColumn()) out(['error' => 'Dieser Kurs ist jetzt im Symbol „pathfinder“ auf deinem Home-Bildschirm. Öffne pathfinder bitte dort.', 'moved' => true], 401); // an das Symbol übergeben (ut_take)
        fail('Diese Kopplung gibt es nicht mehr. Bitte deine Lehrkraft um einen neuen QR-Code.', 401); }
    stat_dev('u', preg_match('~^[0-9a-f]{32}$~', (string)($in['dev'] ?? '')) ? 'd' . $in['dev'] : 't' . $t); stat_id('kl', (int)$k['class_id']);
    if ((int)$k['revoked']) { if ($k['out_reason']) leih_fail((string)$k['out_reason']); fail('Dieses Gerät wurde von deiner Lehrkraft abgemeldet. Bitte um einen neuen QR-Code.', 401); }
    if ((int)$k['leih']) { // Leih-iPads: abgelaufene Anmeldung beenden; Eingaben (act) und Speichern halten sie offen
        if ($why = leih_why($k)) { leih_out([(int)$k['id']], $why, $why === 'inaktiv' ? (int)($k['act'] ?: $k['paired']) + LEIH_IDLE : time()); leih_fail($why); }
        if (!empty($in['act']) || ($GLOBALS['a'] ?? '') === 'ut_save') db()->prepare('UPDATE ucouplings SET act = ? WHERE id = ?')->execute([time(), $k['id']]);
    }
    $dev = (string)($in['dev'] ?? ''); // Geräte-Gruppe: alle Kopplungen eines pathfinder-Speichers (für die Prüfungssperre über alle Klassen)
    if (preg_match('~^[0-9a-f]{32}$~', $dev) && $dev !== (string)($k['dev'] ?? '')) { db()->prepare('UPDATE ucouplings SET dev = ? WHERE id = ?')->execute([$dev, $k['id']]); $k['dev'] = $dev; }
    if ($L = play_lock($k)) out(['error' => 'Du schreibst gerade eine Prüfung – pathfinder ist so lange gesperrt.', 'lock' => $L], 423);
    return $k;
}
/* ---------- Leih-iPads (Kurs-Schalter „leih“): nichts bleibt auf dem iPad, Anmeldung nur über den Tafel-QR-Code ----------
   Abgemeldet wird nach 15 Minuten ohne Eingabe, spätestens nach 100 Minuten, wenn eine Einheit endet und keine mehr läuft, oder mit „Fertig“.
   Der Stand liegt verschlüsselt auf dem Server; mit demselben Namen (Kennzeichen name_tag) geht es auf jedem iPad weiter. */
const LEIH_IDLE = 15 * 60, LEIH_MAX = 100 * 60;
/** Grund, warum eine Leih-Anmeldung jetzt endet (oder null) */
function leih_why(array $k): ?string {
    $now = time(); $p = (int)($k['paired'] ?: $k['created']);
    if ($now - $p > LEIH_MAX) return 'zeit';
    if ($now - (int)($k['act'] ?: $p) > LEIH_IDLE) return 'inaktiv';
    $q = db()->prepare("SELECT (SELECT COUNT(*) FROM units WHERE class_id = ? AND status IN ('laeuft', 'pausiert')) AS run, (SELECT MAX(ended) FROM units WHERE class_id = ? AND status = 'beendet') AS ended");
    $q->execute([$k['class_id'], $k['class_id']]); $r = $q->fetch(); $q->closeCursor();
    return !(int)$r['run'] && (int)$r['ended'] > $p ? 'ende' : null;
}
function leih_out(array $ids, string $why, ?int $at = null): void {
    if (!$ids) return; $st = db()->prepare('UPDATE ucouplings SET revoked = 1, out_reason = ?, out_at = ? WHERE id = ? AND revoked = 0');
    foreach ($ids as $id) $st->execute([$why, $at ?? time(), $id]);
}
function leih_fail(string $why): never {
    $m = ['inaktiv' => 'Du warst 15 Minuten nicht aktiv und wurdest abgemeldet. Deine Arbeit ist gespeichert – scanne den Tafel-QR-Code und gib deinen Namen wieder ein, dann geht es weiter.',
        'zeit' => 'Nach 100 Minuten wirst du von selbst abgemeldet. Deine Arbeit ist gespeichert – scanne den Tafel-QR-Code, um weiterzumachen.',
        'ende' => 'Deine Lehrkraft hat die Einheit beendet. Du wurdest abgemeldet – deine Arbeit ist gespeichert.',
        'fertig' => 'Du hast dich abgemeldet.',
        'anderes' => 'Du hast dich auf einem anderen iPad angemeldet – hier wurdest du abgemeldet.'][$why] ?? 'Du wurdest abgemeldet.';
    out(['error' => $m, 'logout' => $why], 401);
}
/** alle Leih-Anmeldungen eines Kurses prüfen (Dashboard: auch iPads, die gerade schlafen, gelten nach 15 Minuten als abgemeldet) */
function leih_sweep(int $cid): void {
    $st = db()->prepare('SELECT * FROM ucouplings WHERE class_id = ? AND revoked = 0 AND token_hash IS NOT NULL'); $st->execute([$cid]); $L = $st->fetchAll();
    foreach ($L as $k) if ($why = leih_why($k)) leih_out([(int)$k['id']], $why, $why === 'inaktiv' ? (int)($k['act'] ?: $k['paired']) + LEIH_IDLE : time());
}
/* ---------- ByCS (LTI): Schüler-Sitzung → Verknüpfung mit der Kennung im Kurs ---------- */
/** uid_hash der ByCS-Sitzung aus $in['lti'] (pathfinder schickt sie beim Einlösen eines QR-Codes mit); null ohne gültige Sitzung */
function lti_uid(array $in): ?string {
    $t = (string)($in['lti'] ?? ''); if (!preg_match('~^[A-Za-z0-9_-]{30,60}$~', $t)) return null;
    $st = db()->prepare('SELECT uid_hash FROM lti_sessions WHERE token_hash = ? AND expires > ?'); $st->execute([hash('sha256', $t), time()]); return $st->fetchColumn() ?: null;
}
function lti_link(string $uid, int $cid, string $sid): void { db()->prepare('INSERT OR REPLACE INTO lti_links (uid_hash, class_id, sid, created) VALUES (?,?,?,?)')->execute([$uid, $cid, $sid, time()]); }
function lti_sid(string $uid, int $cid): ?string { $st = db()->prepare('SELECT sid FROM lti_links WHERE uid_hash = ? AND class_id = ?'); $st->execute([$uid, $cid]); return $st->fetchColumn() ?: null; }

/** Konto zum Ausweis aus dem Kollegiumskurs (lti_reg) – nur wenn es mit genau diesem ByCS-Konto verknüpft ist */
function lti_reset_user(array $in): array {
    $st = db()->prepare('SELECT u.* FROM lti_reg r JOIN users u ON u.lti_uid = r.uid_hash AND u.is_demo = 0 WHERE r.token_hash = ? AND r.expires > ?');
    $st->execute([hash('sha256', str($in, 'reg', 80, true)), time()]); $u = $st->fetch();
    if (!$u) { throttle_fail('reset'); fail('Der Link ist abgelaufen. Bitte im ByCS-Kurs „probe Kollegium“ noch einmal auf probe tippen.', 410); }
    if ($u['off_at']) fail(OFF_MSG, 403);
    return $u;
}

/* ---------- Prüfungsmodus: pathfinder-Sperre für Prüflinge ----------
   Der Browser der Lehrkraft meldet beim Öffnen der Prüfung die Kennungen der Kinder aus der Prüfungsliste (keine Namen).
   Gesperrt ist die Kennung – auf jedem Gerät, in jedem Browser – und jede andere Kopplung desselben pathfinder-Speichers (andere Klassen).
   Frei wird pathfinder erst, wenn die Lehrkraft die Prüfung schließt oder beendet; Sicherheitsablauf 45 Minuten nach der Prüfungszeit. */
const LOCK_GRACE = 45 * 60, LOCK_NODUR = 4 * 3600;
function lock_until(array $e): int {
    if ((int)$e['dauer'] <= 0) return (int)$e['opened'] + LOCK_NODUR; // ohne Zeitvorgabe
    return (int)$e['opened'] + ((int)$e['dauer'] + (int)$e['verlaengert'] + (int)$e['zmax']) * 60 + LOCK_GRACE;
}
function play_lock(array $k): ?array {
    $dev = (string)($k['dev'] ?? '');
    $st = db()->prepare("SELECT l.class_id, l.enc, e.id, e.code, e.fach, e.art, e.opened, e.dauer, e.verlaengert, (SELECT COALESCE(MAX(zuschlag), 0) FROM participants WHERE exam_id = e.id) AS zmax
        FROM exam_locks l JOIN exams e ON e.id = l.exam_id WHERE e.status = 'offen' AND e.opened IS NOT NULL AND ((l.class_id = ? AND l.sid = ?)"
        . ($dev !== '' ? ' OR EXISTS (SELECT 1 FROM ucouplings d WHERE d.dev = ? AND d.revoked = 0 AND d.class_id = l.class_id AND d.sid = l.sid)' : '') . ') ORDER BY l.enc IS NULL');
    $st->execute($dev !== '' ? [$k['class_id'], $k['sid'], $dev] : [$k['class_id'], $k['sid']]);
    foreach ($st->fetchAll() as $x) {
        $until = lock_until($x); if ($until <= time()) continue;
        return ['exam' => (int)$x['id'], 'code' => $x['code'], 'fach' => $x['fach'], 'art' => $x['art'], 'until' => $until, 'c' => (int)$x['class_id'], 'enc' => $x['enc']];
    }
    return null;
}
function exam_meta(array $e): array {
    return ['id' => (int)$e['id'], 'schuljahr' => $e['schuljahr'], 'klasse' => $e['klasse'], 'fach_id' => $e['fach_id'] ? (int)$e['fach_id'] : null, 'fach' => $e['fach'],
        'datum' => $e['datum'], 'art' => $e['art'], 'titel' => $e['titel'], 'erwartet' => (int)$e['erwartet'], 'dauer' => (int)$e['dauer'], 'pin_on' => (bool)$e['pin_on'], 'pp_on' => (bool)($e['pp_on'] ?? 0),
        'skala' => $e['skala'], 'status' => $e['status'], 'roster_n' => (int)$e['roster_n'], 'aufgaben' => (int)$e['aufgaben'], 'punkte' => (float)$e['punkte'],
        'fertig' => (bool)$e['fertig'], 'has_draft' => (bool)$e['draft_enc'], 'updated' => (int)$e['updated'], 'skey_enc' => $e['skey_enc'] ?? null,
        'legacy_doc' => !empty($e['student_doc']), // alte, unverschlüsselte Schülerfassung: die Lehrkraft stellt sie beim nächsten Öffnen neu (verschlüsselt) fertig
        'code' => $e['code'], 'pin' => $e['pin'], 'join_open' => (bool)$e['join_open'], 'opened' => $e['opened'] ? (int)$e['opened'] : null,
        'ended' => $e['ended'] ? (int)$e['ended'] : null, 'expires' => $e['expires'] ? (int)$e['expires'] : null,
        'verlaengert' => (int)$e['verlaengert'], 'auto_abgabe' => (bool)$e['auto_abgabe'], 'pqr' => (bool)($e['pqr'] ?? 0), 'class_id' => $e['class_id'] ? (int)$e['class_id'] : null, 'nach_of' => !empty($e['nach_of']) ? (int)$e['nach_of'] : null,
        'archived' => !empty($e['archived']) ? (int)$e['archived'] : null, 'archived_ok' => archived_ok($e),
        'resp' => db()->query('SELECT status FROM respizienz WHERE exam_id = ' . (int)$e['id'] . ' ORDER BY id DESC LIMIT 1')->fetchColumn() ?: null,
        'teilnehmer' => (int)(db()->query('SELECT COUNT(*) FROM participants WHERE removed = 0 AND exam_id = ' . (int)$e['id'])->fetchColumn())];
}
/* Klassen */
function sol_scope(array $u): int { return $u['is_demo'] ? (int)$u['id'] : 0; } // Demo-Konten bekommen nie den Schlüssel der Schule
/** Lernplan, den diese Lehrkraft sehen darf (echte nur für echte Konten, Demo nur für das eigene Demo-Konto) */
function sol_plan(array $u, int $id): array {
    $st = db()->prepare("SELECT c.*, o.is_demo AS odemo, o.pub_key AS opub FROM classes c JOIN users o ON o.id = c.owner_id WHERE c.id = ? AND c.kind = 'sol'"); $st->execute([$id]);
    $c = $st->fetch() ?: fail('Lernplan nicht gefunden', 404);
    if ($u['is_demo'] ? (int)$c['owner_id'] !== (int)$u['id'] : (int)$c['odemo']) fail('Lernplan nicht gefunden', 404);
    return $c;
}
function sol_me(int $cid, int $uid): ?array { $st = db()->prepare('SELECT * FROM sol_members WHERE class_id = ? AND user_id = ?'); $st->execute([$cid, $uid]); return $st->fetch() ?: null; }
function sol_kl(array $u, int $cid): void { $m = sol_me($cid, (int)$u['id']); if (!$m || $m['role'] !== 'kl' || $m['status'] !== 'aktiv') fail('Nur für die Klassleitung', 403); }
function sol_sids($x): ?string { if ($x === null) return null; if (!is_array($x) || count($x) > 300) fail('Auswahl ungültig'); $L = [];
    foreach ($x as $s) { if (!is_string($s) || !preg_match('~^[A-Za-z0-9_-]{1,40}$~', $s)) fail('Auswahl ungültig'); $L[] = $s; } return json_encode(array_values(array_unique($L))); }
/** Belastung je Kind (Kennung): offene Aufträge (fällig nach jetzt, nicht erledigt) und Minuten in den nächsten 7 Tagen; dazu Ø und Maximum der Klasse */
function sol_load(int $cid, int $n): array {
    $pdo = db(); $now = time(); $T = $pdo->prepare('SELECT id, due, minutes, targets FROM sol_tasks WHERE class_id = ? AND due > ?'); $T->execute([$cid, $now]); $T = $T->fetchAll();
    $done = []; if ($T) { foreach ($pdo->query("SELECT task_id, sid FROM sol_status WHERE state = 'erledigt' AND task_id IN (" . implode(',', array_map(fn($t) => (int)$t['id'], $T)) . ')') as $r) $done[$r['task_id'] . '|' . $r['sid']] = 1; }
    $per = []; $days = array_fill(0, 7, 0); $tz = new DateTimeZone('Europe/Berlin'); $d0 = new DateTime('today', $tz); // Wochenstreifen nach Kalendertagen ab heute
    foreach ($T as $t) foreach (json_decode($t['targets'], true) ?: [] as $sid) {
        if (isset($done[$t['id'] . '|' . $sid])) continue;
        $p = &$per[$sid]; $p ??= ['open' => 0, 'min' => 0]; $p['open']++;
        if ($t['due'] <= $now + 7 * 86400) { $p['min'] += (int)$t['minutes']; $d = (int)$d0->diff(new DateTime((new DateTime('@' . (int)$t['due']))->setTimezone($tz)->format('Y-m-d'), $tz))->format('%r%a'); if ($d >= 0 && $d < 7) $days[$d] += (int)$t['minutes']; }
        unset($p);
    }
    $n = max($n, count($per), 1); $mins = array_column($per, 'min'); $opens = array_column($per, 'open');
    return ['n' => $n, 'avg_min' => (int)round(array_sum($mins) / $n), 'max_min' => $mins ? max($mins) : 0, 'avg_open' => round(array_sum($opens) / $n, 1), 'max_open' => $opens ? max($opens) : 0,
        'days' => array_map(fn($m) => (int)round($m / $n), $days), 'per' => $per];
}
function sol_targets($x, ?array $allowed): string { $L = json_decode(sol_sids($x) ?? '[]', true); if (!$L) fail('Bitte mindestens ein Kind wählen.');
    if ($allowed !== null && array_diff($L, $allowed)) fail('Diese Kinder gehören nicht zu deiner Gruppe.'); return json_encode($L); }
function sol_today(): string { return (new DateTime('now', new DateTimeZone('Europe/Berlin')))->format('Y-m-d'); }
/** SOL-Einheiten ohne Nachreichen enden zur Fälligkeit von selbst */
function sol_autoend(): void { $now = time();
    db()->prepare("UPDATE units SET status = 'beendet', ended = (SELECT t.due FROM sol_tasks t WHERE t.unit_id = units.id) WHERE status = 'laeuft' AND id IN (SELECT unit_id FROM sol_tasks WHERE unit_id IS NOT NULL AND late_ok = 0 AND due < ?)")->execute([$now]); }
/** Lehrkraft darf die Namen beim Erledigt-Stand sehen: eingetragen und aktiv – oder heute „Vertretung“ */
function sol_names(array $u, int $cid, ?array $me): bool { if ($me && $me['status'] === 'aktiv') return true; if ($me && $me['status'] !== 'aktiv') return false;
    $q = db()->prepare('SELECT 1 FROM sol_vertretung WHERE class_id = ? AND user_id = ? AND day = ?'); $q->execute([$cid, $u['id'], sol_today()]); return (bool)$q->fetchColumn(); }
/** eigene Aufträge der letzten 14 Tage, die fällig waren, bei denen nicht alle erledigt haben und deren Hinweis noch nicht gesehen ist */
function sol_over_count(int $uid, int $cid = 0): int { $now = time();
    $q = db()->prepare("SELECT COUNT(*) FROM sol_tasks t WHERE t.author_id = ? AND t.over_seen = 0" . ($cid ? ' AND t.class_id = ' . $cid : '') . "  AND t.due < ? AND t.due > ? AND EXISTS (SELECT 1 FROM json_each(t.targets) j WHERE NOT EXISTS (SELECT 1 FROM sol_status s WHERE s.task_id = t.id AND s.sid = j.value AND s.state = 'erledigt'))");
    $q->execute([$uid, $now, $now - 14 * 86400]); return (int)$q->fetchColumn(); }
/** Aufträge eines Kindes (Lernplan-Kopplung): Inhalt verschlüsselt, Stand des Kindes; dieses Schuljahr, höchstens 11 Monate zurück */
function sol_for_sid(int $cid, string $sid): array { $now = time();
    $T = db()->prepare('SELECT t.id, t.due, t.minutes, t.late_ok, t.targets, t.data_enc, t.updated, t.unit_id, s.state, s.at FROM sol_tasks t LEFT JOIN sol_status s ON s.task_id = t.id AND s.sid = ? WHERE t.class_id = ? AND t.due > ? ORDER BY t.due');
    $T->execute([$sid, $cid, $now - 330 * 86400]); $o = [];
    foreach ($T->fetchAll() as $t) { if (!in_array($sid, json_decode($t['targets'], true) ?: [], true)) continue;
        $o[] = ['id' => (int)$t['id'], 'due' => (int)$t['due'], 'minutes' => (int)$t['minutes'], 'late_ok' => (bool)$t['late_ok'], 'data_enc' => $t['data_enc'], 'updated' => (int)$t['updated'], 'unit' => $t['unit_id'] ? (int)$t['unit_id'] : null, 'state' => $t['state'] ?: 'neu', 'at' => $t['at'] ? (int)$t['at'] : null]; }
    return $o; }
/* ---------- Prüfungsplan am Lernplan: Einträge mit dem Klassenschlüssel verschlüsselt (Datum, Fach, Art, Stoff – der Server sieht nichts davon) ---------- */
const PP_ARTEN = ['Schulaufgabe', 'Kurzarbeit', 'AKL'];      // digitale Prüfungen, die von selbst im Plan erscheinen (Übungsprüfungen nicht)
const PP_ROLE = 'termine', PP_MAX = 2;                        // Sonderrolle „Terminbeauftragte:r“: höchstens zwei je Klasse
function pp_rules(): array { return ['tag' => max(1, min(5, (int)(setting('pplan_tag') ?: 1))), 'woche' => max(1, min(10, (int)(setting('pplan_woche') ?: 2)))]; }
function pp_entries(int $cid): array { $q = db()->prepare('SELECT id, data_enc, by_sid, by_user, updated FROM pdates WHERE class_id = ? ORDER BY id'); $q->execute([$cid]);
    return array_map(fn($x) => ['id' => (int)$x['id'], 'data_enc' => $x['data_enc'], 'by_sid' => $x['by_sid'], 'by_user' => $x['by_user'] ? (int)$x['by_user'] : null, 'updated' => (int)$x['updated']], $q->fetchAll()); }
/** digitale Prüfungen der Kurse, die mit dem Lernplan verbunden sind (Datum, Art und Fach liegen ohnehin im Klartext); sids = Teilgruppe oder null */
function pp_exams(int $cid): array {
    $q = db()->prepare("SELECT DISTINCT e.id, e.datum, e.art, COALESCE(NULLIF(l.fach, ''), e.fach) AS fach, l.sids FROM sol_links l JOIN sol_members m ON m.id = l.member_id JOIN exams e ON e.class_id = l.kurs_id
        WHERE m.class_id = ? AND m.status = 'aktiv' AND e.pp_on = 1 AND e.art IN ('Schulaufgabe', 'Kurzarbeit', 'AKL') AND e.datum >= ? ORDER BY e.datum");
    $q->execute([$cid, date('Y-m-d', time() - 30 * 86400)]);
    return array_map(fn($x) => ['id' => (int)$x['id'], 'd' => $x['datum'], 'a' => $x['art'] === 'AKL' ? 'angesagter Test' : $x['art'], 'f' => $x['fach'], 'sids' => $x['sids'] !== null ? json_decode($x['sids'], true) : null], $q->fetchAll());
}
function pp_roles(int $cid): array { $q = db()->prepare('SELECT sid FROM uroles WHERE class_id = ? AND role = ?'); $q->execute([$cid, PP_ROLE]); return $q->fetchAll(PDO::FETCH_COLUMN); }
/** Eintrag anlegen, ändern oder löschen – mit Protokoll (wer, wann, welcher Stand) */
function pp_put(int $cid, array $in, ?string $sid, ?int $uid): array {
    $pdo = db(); $now = time(); $id = (int)($in['entry'] ?? 0); $del = !empty($in['del']); $old = null;
    if ($id) { $q = $pdo->prepare('SELECT * FROM pdates WHERE id = ? AND class_id = ?'); $q->execute([$id, $cid]); $old = $q->fetch() ?: fail('Diesen Termin gibt es nicht mehr.', 404); }
    $log = $pdo->prepare('INSERT INTO pdates_log (class_id, pdate_id, op, data_enc, by_sid, by_user, at) VALUES (?,?,?,?,?,?,?)');
    $pdo->beginTransaction();
    if ($del) { if (!$old) fail('Termin fehlt'); $pdo->prepare('DELETE FROM pdates WHERE id = ?')->execute([$id]); $log->execute([$cid, $id, 'geloescht', $old['data_enc'], $sid, $uid, $now]); }
    else { $d = str($in, 'data_enc', 6000, true);
        if ($old) { $pdo->prepare('UPDATE pdates SET data_enc = ?, by_sid = ?, by_user = ?, updated = ? WHERE id = ?')->execute([$d, $sid, $uid, $now, $id]); $log->execute([$cid, $id, 'geaendert', $d, $sid, $uid, $now]); }
        else { $n = $pdo->prepare('SELECT COUNT(*) FROM pdates WHERE class_id = ?'); $n->execute([$cid]); if ((int)$n->fetchColumn() >= 400) fail('Zu viele Termine im Plan.');
            $pdo->prepare('INSERT INTO pdates (class_id, data_enc, by_sid, by_user, created, updated) VALUES (?,?,?,?,?,?)')->execute([$cid, $d, $sid, $uid, $now, $now]); $id = (int)$pdo->lastInsertId(); $log->execute([$cid, $id, 'neu', $d, $sid, $uid, $now]); } }
    $pdo->prepare('DELETE FROM pdates_log WHERE class_id = ? AND at < ?')->execute([$cid, $now - 400 * 86400]);
    $pdo->commit(); return ['id' => $id];
}
/* ---------- Lernzeit: eine Unterrichtsstunde mit einem Lernpaket (nur Zeiten, kein Personenbezug); je Kurs höchstens eine offene ---------- */
/** beendet Lernzeiten, deren Einheit beendet ist oder die lange vorbei sind; Helfer:innen beendeter Lernzeiten werden gelöscht */
function lz_sweep(int $cid): void {
    $pdo = db(); $t = time();
    $pdo->prepare("UPDATE lzeit SET ended = ? WHERE class_id = ? AND ended IS NULL AND ((started IS NOT NULL AND started < ? - dauer * 60 - 7200) OR unit_id IN (SELECT id FROM units WHERE class_id = ? AND status = 'beendet'))")->execute([$t, $cid, $t, $cid]);
    lz_wipe($cid);
}
/** beendete Lernzeiten des Kurses: Helfer:innen und die Team-Zeilen der Kinder löschen (die Auslosung für die Lehrkraft bleibt für die Abwechslung) */
function lz_wipe(int $cid): void {
    $pdo = db();
    $pdo->prepare('DELETE FROM lz_help WHERE lz_id IN (SELECT id FROM lzeit WHERE class_id = ? AND ended IS NOT NULL)')->execute([$cid]);
    $pdo->prepare('DELETE FROM lz_team WHERE lz_id IN (SELECT id FROM lzeit WHERE class_id = ? AND ended IS NOT NULL)')->execute([$cid]);
}
/** Vorgaben für Lernzeiten – nur Zahlen und Schalter, kein Personenbezug. $kurs: Vorgabe des Kurses (Dauer, Eigenarbeit; tm/s dürfen „automatisch“ = null sein),
 *  sonst die Schalter einer Lernzeit. sm = Eigenarbeit allein (still) oder im Team, tm = Teams, tg = Teamgröße, pp = Pflichtpause nach pa Minuten für pl Minuten */
function lzcfg_in(array $x, bool $kurs): array {
    $o = ['sm' => ($x['sm'] ?? '') === 'team' ? 'team' : 'still', 'tg' => max(2, min(8, (int)($x['tg'] ?? 2))), 'pp' => !empty($x['pp']), 'pa' => max(5, min(120, (int)($x['pa'] ?? 30))), 'pl' => max(1, min(15, (int)($x['pl'] ?? 2)))];
    if (!$kurs) return $o + ['tm' => !empty($x['tm'])];
    $d = max(10, min(240, (int)($x['d'] ?? 45)));
    return ['v' => 2, 'd' => $d, 's' => isset($x['s']) && is_numeric($x['s']) ? max(0, min($d, (int)$x['s'])) : null, 'tm' => isset($x['tm']) ? !empty($x['tm']) : null] + $o;
}
/** Wünsche „Mit wem klappt es nicht?“ verfallen mit dem Schuljahr (1. August) */
function wish_sweep(int $cid): void {
    $y = (int)date('Y') - ((int)date('n') < 8 ? 1 : 0);
    db()->prepare('DELETE FROM sep_wish WHERE class_id = ? AND at < ?')->execute([$cid, mktime(0, 0, 0, 8, 1, $y)]);
}
function lzcfg_of(array $z): array { return lzcfg_in(json_decode((string)($z['cfg'] ?? ''), true) ?: [], false); }
/** laufende Lernzeit des Kurses (gestartet, nicht beendet, höchstens 2 Stunden über der geplanten Dauer) */
function lz_active(int $cid): ?array {
    $st = db()->prepare('SELECT * FROM lzeit WHERE class_id = ? AND ended IS NULL AND started IS NOT NULL AND started >= ? - dauer * 60 - 7200 ORDER BY id DESC LIMIT 1');
    $st->execute([$cid, time()]); return $st->fetch() ?: null;
}
function lz_out(?array $z): ?array {
    if (!$z) return null; $i = fn($k) => $z[$k] !== null ? (int)$z[$k] : null;
    return ['id' => (int)$z['id'], 'unit' => (int)$z['unit_id'], 'lp' => $i('lp_id'), 'presi' => (bool)$z['presi'], 'dauer' => (int)$z['dauer'], 'still' => (int)$z['still'], 'started' => $i('started'), 'work_at' => $i('work_at'), 'ab_at' => $i('ab_at')]
        + lzcfg_of($z) + ['teams_v' => (int)($z['teams_v'] ?? 0)];
}
/** für die Lehrkraft: laufende Lernzeit und wer gerade hilft (Plätze; Namen nur im Browser über die Klassenliste) */
function lz_teacher(int $cid): array {
    $z = lz_active($cid); $h = [];
    if ($z) { $q = db()->prepare('SELECT sid FROM lz_help WHERE lz_id = ? ORDER BY at'); $q->execute([$z['id']]); $h = $q->fetchAll(PDO::FETCH_COLUMN); }
    return ['lz' => lz_out($z), 'lz_help' => $h];
}
/** offene Lernzeiten des Kurses beenden (außer der vorbereiteten zu $keepUnit), ihre Helfer:innen löschen */
function lz_close_others(int $cid, int $keepUnit): void {
    $pdo = db(); $pdo->prepare('UPDATE lzeit SET ended = ? WHERE class_id = ? AND ended IS NULL AND started IS NOT NULL AND unit_id != ?')->execute([time(), $cid, $keepUnit]);
    lz_wipe($cid);
}
/** neue Lernzeit zu einer Einheit; eine noch offene des Kurses endet (Helfer:innen weg). $start: gleich los (sonst beim Starten der vorbereiteten Einheit) */
function lz_new(int $cid, int $unit, array $z, bool $start): int {
    $pdo = db(); $t = time(); $d = max(10, min(240, (int)($z['dauer'] ?? 45))); $s = max(0, min($d, (int)($z['still'] ?? 0))); $pr = !empty($z['presi']) ? 1 : 0;
    if ($start) lz_close_others($cid, 0); else $pdo->prepare('UPDATE lzeit SET ended = ? WHERE unit_id = ? AND started IS NULL AND ended IS NULL')->execute([$t, $unit]); // vorbereitet: nur eine je Einheit
    $pdo->prepare('INSERT INTO lzeit (class_id, unit_id, lp_id, presi, dauer, still, started, work_at, cfg) VALUES (?,?,?,?,?,?,?,?,?)')
        ->execute([$cid, $unit, ($z['lp'] ?? null) !== null ? (int)$z['lp'] : null, $pr, $d, $s, $start ? $t : null, $start && !$pr ? $t : null, json_encode(lzcfg_in($z, false))]); // ohne Presi beginnt die Eigenarbeit gleich
    return (int)$pdo->lastInsertId();
}
/** alles, was an einer Lernzeit hängt: ergänzte bzw. angehängte Pflicht-Einheiten (with_id) und die Challenges für Schnellere (after_id) an ihr und an diesen */
function unit_fam(int $id): array {
    $pdo = db(); $q = $pdo->prepare('SELECT id FROM units WHERE with_id = ?'); $q->execute([$id]); $W = array_map('intval', $q->fetchAll(PDO::FETCH_COLUMN));
    $P = array_merge([$id], $W); $q = $pdo->prepare('SELECT id FROM units WHERE after_id IN (' . implode(',', array_fill(0, count($P), '?')) . ')'); $q->execute($P);
    return array_values(array_unique(array_merge($W, array_map('intval', $q->fetchAll(PDO::FETCH_COLUMN)))));
}
function fam_in(array $F): string { return $F ? implode(',', array_map('intval', $F)) : '0'; }
function own_class(array $u, int $id): array { $st = db()->prepare('SELECT * FROM classes WHERE id = ? AND owner_id = ?'); $st->execute([$id, $u['id']]); return $st->fetch() ?: fail('Klasse nicht gefunden', 404); }
/** passende Klasse zu Klassenname + Fach im Schuljahr: zuerst mit gleichem Fach, sonst eine Klasse ohne Fach */
function class_for(array $u, string $sj, string $klasse, int $fid): ?array {
    $st = db()->prepare("SELECT * FROM classes WHERE owner_id = ? AND kind <> 'sol' AND schuljahr = ? AND name = ? COLLATE NOCASE AND (fach_id = ? OR fach_id IS NULL) ORDER BY (fach_id IS NULL), id LIMIT 1");
    $st->execute([$u['id'], $sj, trim($klasse), $fid]); return $st->fetch() ?: null;
}
/** Jede Prüfung gehört zu einer Klasse (Name + Fach im Schuljahr): fehlt sie, wird sie angelegt – mit der Namensliste der Prüfung, falls die Klasse noch keine hat */
function ensure_classes(array $u, int $examId = 0): void {
    $pdo = db(); $now = time();
    $q = $pdo->prepare('SELECT 1 FROM exams WHERE owner_id = ? AND class_id IS NULL AND trim(klasse) <> \'\'' . ($examId ? ' AND id = ?' : '') . ' LIMIT 1');
    $q->execute($examId ? [$u['id'], $examId] : [$u['id']]); if (!$q->fetchColumn()) return;
    $tx = !$pdo->inTransaction(); if ($tx) $pdo->exec('BEGIN IMMEDIATE'); // gleichzeitige Aufrufe legen keine doppelten Klassen an
    $st = $pdo->prepare('SELECT * FROM exams WHERE owner_id = ? AND class_id IS NULL AND trim(klasse) <> \'\'' . ($examId ? ' AND id = ?' : '') . ' ORDER BY roster_n DESC, id');
    $st->execute($examId ? [$u['id'], $examId] : [$u['id']]);
    foreach ($st->fetchAll() as $e) {
        $fid = (int)$e['fach_id']; $c = class_for($u, $e['schuljahr'], $e['klasse'], $fid);
        if (!$c) {
            $pdo->prepare('INSERT INTO classes (owner_id, schuljahr, name, fach_id, fach, roster_enc, roster_n, gewicht, oberstufe, created, updated) VALUES (?,?,?,?,?,?,?,2,?,?,?)')
                ->execute([$u['id'], $e['schuljahr'], trim($e['klasse']), $fid ?: null, (string)$e['fach'], $e['roster_enc'], $e['roster_enc'] ? (int)$e['roster_n'] : 0, $e['skala'] === 'punkte' ? 1 : 0, $now, $now]);
            $cid = (int)$pdo->lastInsertId();
        } else {
            $cid = (int)$c['id'];
            if (!$c['roster_enc'] && $e['roster_enc']) $pdo->prepare('UPDATE classes SET roster_enc = ?, roster_n = ?, updated = ? WHERE id = ?')->execute([$e['roster_enc'], (int)$e['roster_n'], $now, $cid]);
        }
        $pdo->prepare('UPDATE exams SET class_id = ? WHERE id = ?')->execute([$cid, $e['id']]);
    }
    if ($tx) $pdo->exec('COMMIT');
}
function class_meta(array $c): array {
    $n = db()->prepare('SELECT COUNT(*) FROM exams WHERE class_id = ?'); $n->execute([$c['id']]);
    return ['id' => (int)$c['id'], 'schuljahr' => $c['schuljahr'], 'name' => $c['name'], 'fach_id' => $c['fach_id'] ? (int)$c['fach_id'] : null, 'fach' => $c['fach'],
        'oberstufe' => !empty($c['oberstufe']), 'leih' => !empty($c['leih']), 'hidden' => !empty($c['hidden']), 'has_roster' => !empty($c['roster_enc']),
        'lz_cfg' => json_decode((string)($c['lz_cfg'] ?? ''), true) ?: null,
        'roster_n' => (int)$c['roster_n'], 'gewicht' => (int)$c['gewicht'], 'n_exams' => (int)$n->fetchColumn(), 'link_enc' => $c['link_enc'] ?? null, 'ukey_enc' => $c['ukey_enc'] ?? null, 'created' => (int)$c['created'], 'updated' => (int)$c['updated']];
}
const STATES = ['entwurf', 'offen', 'geschlossen', 'beendet', 'veroeffentlicht'];
function new_code(): string {
    $A = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
    for ($t = 0; $t < 50; $t++) {
        $c = ''; for ($i = 0; $i < 8; $i++) $c .= $A[random_int(0, strlen($A) - 1)];
        $st = db()->prepare('SELECT 1 FROM exams WHERE code = ?'); $st->execute([$c]); if (!$st->fetchColumn()) return $c;
    }
    fail('Kein freier Prüfungscode');
}
function exam_by_code(string $code, bool $pqrDraft = false): array {
    // vor dem Start unbekannt – außer für die Info-Abfrage bei persönlichen QR-Codes (die gibt es schon vorher auf Papier)
    $st = db()->prepare("SELECT * FROM exams WHERE code = ? AND (status <> 'entwurf'" . ($pqrDraft ? ' OR pqr = 1' : '') . ')'); $st->execute([strtoupper(trim($code))]);
    return $st->fetch() ?: fail('Diese Prüfung gibt es nicht (mehr). Prüfe den Link oder scanne den QR-Code erneut.', 404);
}
/** Fotos handschriftlicher Lösungen (pphotos) an die Teilnehmer-Zeilen hängen: [{h, enc}] – die Lehrkraft setzt sie im Browser wieder in die Antworten ein */
function with_photos(array $rows): array {
    if (!$rows) return $rows;
    $st = db()->prepare('SELECT h, enc FROM pphotos WHERE participant_id = ?');
    foreach ($rows as &$r) { $st->execute([(int)$r['id']]); $r['photos'] = $st->fetchAll(); }
    return $rows;
}
function participant(array $e, string $token): array {
    $st = db()->prepare('SELECT * FROM participants WHERE exam_id = ? AND token_hash = ?'); $st->execute([$e['id'], hash('sha256', $token)]);
    $p = $st->fetch(); if ($p) { stat_dev('p', $token); stat_id('ex', (int)$e['id']); }
    return $p ?: fail('Diese Anmeldung gilt nicht mehr. Bitte melde dich bei deiner Lehrkraft.', 403);
}
function deadline(array $e, array $p): ?int { return (int)$e['dauer'] > 0 && $e['opened'] ? (int)$e['opened'] + ((int)$e['dauer'] + (int)$e['verlaengert'] + (int)$p['zuschlag']) * 60 : null; }
/** Nach dieser Zeit nimmt der Server nichts mehr an (2 Minuten Kulanz). Ohne automatische Abgabe: erst, wenn die Lehrkraft schließt oder beendet. */
function cutoff(array $e, array $p): ?int {
    $dl = deadline($e, $p); if (!$dl || !$e['auto_abgabe']) return null;
    return max($dl, (int)$e['auto_set']) + 120; // wird die automatische Abgabe nach Ablauf wieder eingeschaltet, zählt der Zeitpunkt des Einschaltens
}
/* Coaching */
function own_coaching(array $u, int $id): array {
    $st = db()->prepare('SELECT * FROM coachings WHERE id = ? AND owner_id = ?'); $st->execute([$id, $u['id']]);
    return $st->fetch() ?: fail('Coaching nicht gefunden', 404);
}
/** Coaching, bei dem die Lehrkraft Coach ist (angelegt oder hinzugefügt); 'role' = owner | coach, 'key_enc' = ihr Coaching-Schlüssel */
function member_coaching(array $u, int $id): array {
    $st = db()->prepare('SELECT c.*, m.key_enc AS my_key FROM coachings c LEFT JOIN coaching_members m ON m.coaching_id = c.id AND m.user_id = ? WHERE c.id = ? AND (c.owner_id = ? OR m.user_id IS NOT NULL)');
    $st->execute([$u['id'], $id, $u['id']]); $c = $st->fetch() ?: fail('Coaching nicht gefunden', 404);
    $c['role'] = (int)$c['owner_id'] === (int)$u['id'] ? 'owner' : 'coach'; return $c;
}
/** wer ein Kind coacht: Zuteilung, sonst die Anlegende */
function c_coach_of(array $c, string $tid): int {
    $st = db()->prepare('SELECT user_id FROM coaching_assign WHERE coaching_id = ? AND tid = ?'); $st->execute([$c['id'], $tid]);
    return (int)($st->fetchColumn() ?: $c['owner_id']);
}
/** Kind (neu) zuteilen; seine früheren, ungültig gewordenen Notizen gelten wieder */
function c_assign_to(int $cid, string $tid, int $uid): void {
    db()->prepare('INSERT INTO coaching_assign (coaching_id, tid, user_id) VALUES (?,?,?) ON CONFLICT(coaching_id, tid) DO UPDATE SET user_id = excluded.user_id')->execute([$cid, $tid, $uid]);
    db()->prepare('UPDATE coaching_notes SET valid = 1 WHERE coaching_id = ? AND tid = ? AND owner_id = ?')->execute([$cid, $tid, $uid]);
}
function c_meta(array $c, ?array $u = null): array {
    $n = fn(string $q) => (int)db()->query($q . (int)$c['id'])->fetchColumn();
    $x = [];
    if ($u) { // für die Liste: Rolle, Coaches, eigene Kinder, offene Anfragen an mich
        $uid = (int)$u['id']; $cid = (int)$c['id'];
        $x = ['role' => (int)$c['owner_id'] === $uid ? 'owner' : 'coach', 'n_coaches' => max(1, $n('SELECT COUNT(*) FROM coaching_members WHERE coaching_id = ')),
            'req_in' => (int)db()->query("SELECT COUNT(*) FROM coaching_requests WHERE status = 'offen' AND to_id = $uid AND coaching_id = $cid")->fetchColumn()];
        if ($x['n_coaches'] > 1) { $a = (int)db()->query("SELECT COUNT(*) FROM coaching_assign WHERE coaching_id = $cid AND user_id = $uid")->fetchColumn();
            $x['mine'] = (int)$c['owner_id'] === $uid ? (int)$c['roster_n'] - (int)db()->query("SELECT COUNT(*) FROM coaching_assign WHERE coaching_id = $cid AND user_id <> $uid")->fetchColumn() : $a;
            $o = user((int)$c['owner_id']); $x['owner'] = $o ? ($o['name'] ?: $o['kuerzel']) : ''; $x['owner_k'] = $o['kuerzel'] ?? null; }
    }
    return $x + ['id' => (int)$c['id'], 'schuljahr' => $c['schuljahr'], 'klasse' => $c['klasse'], 'titel' => $c['titel'], 'vorlage' => $c['vorlage'], 'gbogen' => $c['gbogen'], 'pub_key' => $c['pub_key'] ?? null, 'owner_id' => (int)$c['owner_id'],
        'rspec' => $c['rspec'] ? json_decode($c['rspec'], true) : null, 'class_id' => !empty($c['class_id']) ? (int)$c['class_id'] : null, 'gspec' => $c['gspec'] ? json_decode($c['gspec'], true) : null,
        'code' => $c['code'], 'open' => (bool)$c['open'], 'roster_n' => (int)$c['roster_n'], 'exported' => $c['exported'] ? (int)$c['exported'] : null,
        'reported' => $c['reported'] ? (int)$c['reported'] : null, 'created' => (int)$c['created'], 'updated' => (int)$c['updated'],
        'n_subs' => $n('SELECT COUNT(*) FROM coaching_subs WHERE coaching_id = '), 'n_done' => $n('SELECT COUNT(DISTINCT tid) FROM coaching_notes WHERE done = 1 AND valid = 1 AND coaching_id = ')];
}
/** Schulvorlagen, die diese Person sehen darf: echte Konten alle der Schule, Demo-Konten nur die eigenen */
function ct_visible(array $u, int $id): ?array {
    $st = db()->prepare('SELECT t.*, COALESCE(o.is_demo, 0) AS odemo FROM ctemplates t LEFT JOIN users o ON o.id = t.owner_id WHERE t.id = ?'); $st->execute([$id]); $t = $st->fetch();
    if (!$t) return null;
    return $u['is_demo'] ? ((int)$t['owner_id'] === (int)$u['id'] ? $t : null) : ((int)$t['odemo'] ? null : $t);
}
/** Einstellungen der Vorlagen (Schulberatung): aus = abgeschaltete Beispiele, std = Standard je Art, ersetzt = angepasste Fassung (Schulvorlage) → Beispiel.
    Schulweit; Demo-Konten haben eine eigene, die nur für sie gilt. Enthält keine Personendaten. */
function ct_cfg_key(array $u): string { return $u['is_demo'] ? 'coaching_tpl_u' . (int)$u['id'] : 'coaching_tpl'; }
function ct_cfg(array $u): array {
    $c = json_decode((string)setting(ct_cfg_key($u)), true); $c = is_array($c) ? $c : [];
    return ['aus' => array_values(array_filter((array)($c['aus'] ?? []), 'is_string')), 'std' => (object)array_filter((array)($c['std'] ?? []), 'is_string'), 'ersetzt' => (object)array_filter((array)($c['ersetzt'] ?? []), 'is_string')];
}
function ct_editor(array $u): void { if (!$u['is_berater'] && !$u['is_admin'] && !$u['is_demo']) fail('Nur für die Schulberatung', 403); }
/** Vorlage für ein Coaching: eingebaut (Kürzel) oder Schulvorlage „x<id>“ → Kopie der Vorlage */
function c_tpl(array $u, string $v, string $kind): ?string {
    if (!preg_match('~^x(\d+)$~', $v, $m)) { if (!preg_match('~^[a-z0-9-]{1,12}$~', $v)) fail('Unbekannte Vorlage'); return null; }
    $t = ct_visible($u, (int)$m[1]); if (!$t || $t['kind'] !== $kind) fail('Diese Vorlage gibt es nicht (mehr).');
    $s = json_decode($t['spec'], true); $s['id'] = $v; $s['kind'] = $kind; $s['own'] = true; $s['label'] = $s['label'] ?? $t['label'];
    return json_encode($s, JSON_UNESCAPED_UNICODE);
}
function new_ccode(): string {
    $A = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
    for ($t = 0; $t < 50; $t++) {
        $c = 'C'; for ($i = 0; $i < 9; $i++) $c .= $A[random_int(0, strlen($A) - 1)];
        $st = db()->prepare('SELECT 1 FROM coachings WHERE code = ?'); $st->execute([$c]); if (!$st->fetchColumn()) return $c;
    }
    fail('Kein freier Code');
}
function coaching_by_code(string $code): array {
    $st = db()->prepare('SELECT * FROM coachings WHERE code = ?'); $st->execute([strtoupper(preg_replace('~[^A-Za-z0-9]~', '', $code))]);
    return $st->fetch() ?: fail('Diesen Fragebogen gibt es nicht (mehr). Prüfe den QR-Code.', 404);
}
/* Umfragen */
const U_MIN = 5; // anonyme Umfragen: Ergebnisse erst ab so vielen Antworten (sonst ließe sich zurückrechnen, wer was geantwortet hat)
function own_survey(array $u, int $id): array {
    $st = db()->prepare('SELECT * FROM surveys WHERE id = ? AND owner_id = ?'); $st->execute([$id, $u['id']]);
    return $st->fetch() ?: fail('Umfrage nicht gefunden', 404);
}
function u_count(int $id): int { $st = db()->prepare('SELECT COUNT(*) FROM survey_answers WHERE survey_id = ?'); $st->execute([$id]); return (int)$st->fetchColumn(); }
/** Darf die Lehrkraft die Antworten sehen? Mit Namen immer; anonym erst ab U_MIN Antworten, mit Einmal-Codes zusätzlich erst nach dem Beenden */
function u_visible(array $s, int $n): bool { return $s['mode'] === 'name' || ($n >= U_MIN && ($s['mode'] === 'tafel' || $s['ended'])); }
function u_meta(array $s): array {
    $n = u_count((int)$s['id']);
    return ['id' => (int)$s['id'], 'schuljahr' => $s['schuljahr'], 'gruppe' => $s['gruppe'], 'titel' => $s['titel'], 'mode' => $s['mode'], 'code' => $s['code'],
        'open' => (bool)$s['open'], 'ended' => $s['ended'] ? (int)$s['ended'] : null, 'has_doc' => $s['doc_enc'] !== null, 'published' => $s['pub_doc'] !== null,
        'roster_n' => (int)$s['roster_n'], 'n' => $n, 'visible' => u_visible($s, $n), 'min' => U_MIN, 'created' => (int)$s['created'], 'updated' => (int)$s['updated']];
}
function new_ucode(): string {
    $A = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
    for ($t = 0; $t < 50; $t++) {
        $c = 'U'; for ($i = 0; $i < 7; $i++) $c .= $A[random_int(0, strlen($A) - 1)];
        $st = db()->prepare('SELECT 1 FROM surveys WHERE code = ?'); $st->execute([$c]); if (!$st->fetchColumn()) return $c;
    }
    fail('Kein freier Code');
}
function survey_by_code(string $code): array {
    $st = db()->prepare('SELECT * FROM surveys WHERE code = ?'); $st->execute([strtoupper(preg_replace('~[^A-Za-z0-9]~', '', $code))]);
    return $st->fetch() ?: fail('Diese Umfrage gibt es nicht (mehr). Prüfe den QR-Code.', 404);
}
/** Respizienz-Eintrag, auf den diese Fachleitung Zugriff hat (mit ihrem verschlüsselten Paket) */
function resp_for(array $u, int $rid): array {
    $st = db()->prepare('SELECT r.*, ' . who_sql('o') . ' AS lehrkraft, o.kuerzel AS lehrkraft_k, CASE WHEN r.signer_id IS NULL THEN \'\' ELSE ' . who_sql('sg') . ' END AS signer, sg.kuerzel AS signer_k, o.id IS NULL AS owner_gone,
        k.data_enc, s.name AS fachschaft, o.pub_key AS owner_pub FROM respizienz r JOIN respizienz_keys k ON k.resp_id = r.id AND k.user_id = ?
        LEFT JOIN fachschaften s ON s.id = r.fachschaft_id LEFT JOIN users o ON o.id = r.owner_id LEFT JOIN users sg ON sg.id = r.signer_id WHERE r.id = ?');
    $st->execute([$u['id'], $rid]); $r = $st->fetch(); if (!$r) fail('Nicht gefunden', 404); return $r;
}
/** Notizen zu einem Respizienz-Eintrag, je mit dem für $uid verschlüsselten Text (Lehrkraft: nur die für sie bestimmten) */
function resp_notes(int $rid, int $uid, bool $teacher): array {
    $st = db()->prepare('SELECT n.id, n.author_id, ' . who_sql('a') . ' AS author, a.kuerzel AS author_k, n.created, n.for_teacher, n.kind, n.enc FROM respizienz_notes n LEFT JOIN users a ON a.id = n.author_id WHERE n.resp_id = ? ORDER BY n.created, n.id'); $st->execute([$rid]); $out = [];
    foreach ($st->fetchAll() as $n) {
        if ($teacher && !(int)$n['for_teacher']) continue;
        $enc = json_decode($n['enc'], true); if (!isset($enc[(string)$uid])) continue;
        $out[] = ['id' => (int)$n['id'], 'author_id' => $n['author_id'] ? (int)$n['author_id'] : null, 'author' => $n['author'], 'author_k' => $n['author_k'], 'created' => (int)$n['created'], 'for_teacher' => (bool)$n['for_teacher'], 'kind' => $n['kind'], 'enc' => $enc[(string)$uid]];
    }
    return $out;
}
/** Anzeigename einer Lehrkraft live aus `users` (Name (Kürzel)) – Namen werden nicht mehr als Kopie in anderen Tabellen gespeichert */
/** Namen der Lehrkräfte nur noch verschlüsselt (tnames)? Dann speichert der Server keinen Klartext-Namen mehr */
function names_enc(): bool { static $x = null; if ($x === null) { $st = db()->prepare("SELECT v FROM settings WHERE k = 'names_enc'"); $st->execute(); $x = $st->fetchColumn() === '1'; } return $x; }
/** verschlüsselten Namen einer Lehrkraft speichern (vom Browser für den Namens-Schlüssel versiegelt) */
function tname_put(int $uid, $enc): void {
    if (!is_string($enc) || $enc === '' || strlen($enc) > 4000) return;
    db()->prepare('INSERT INTO tnames (user_id, enc, updated) VALUES (?,?,?) ON CONFLICT(user_id) DO UPDATE SET enc = excluded.enc, updated = excluded.updated')->execute([$uid, $enc, time()]);
}
function who_sql(string $a): string { return "CASE WHEN $a.id IS NULL THEN 'ehemaliges Konto' WHEN $a.name <> '' THEN $a.name || ' (' || $a.kuerzel || ')' ELSE '(' || $a.kuerzel || ')' END"; }
function owner_pub(array $e): string { $st = db()->prepare('SELECT pub_key FROM users WHERE id = ?'); $st->execute([$e['owner_id']]); return (string)$st->fetchColumn(); }
function throttle(string $k, int $max, int $win = 600): void {
    $pdo = db(); $pdo->prepare('DELETE FROM join_fails WHERE t < ?')->execute([time() - $win]);
    $st = $pdo->prepare('SELECT COUNT(*) FROM join_fails WHERE k = ? AND ip = ?'); $st->execute([$k, ip()]);
    if ((int)$st->fetchColumn() >= $max) fail('Zu viele Versuche – bitte ein paar Minuten warten.', 429);
}
const LOGIN_KUERZEL_MAX = 50; // Fehlversuche je Kürzel in einer Stunde, über alle IP-Adressen (Audit N2)
const DEMO_TTL = 4 * 3600; // Demo-Konten mit allen Prüfungen nach 4 Stunden löschen
function demo_cleanup(): void { db()->prepare('DELETE FROM users WHERE is_demo = 1 AND created < ?')->execute([time() - DEMO_TTL]);
    db()->exec("DELETE FROM settings WHERE k LIKE 'coaching\\_tpl\\_u%' ESCAPE '\\' AND CAST(substr(k, 15) AS INTEGER) NOT IN (SELECT id FROM users)"); } // Vorlagen-Einstellungen gelöschter Demo-Konten
function throttle_fail(string $k): void { db()->prepare('INSERT INTO join_fails (k, ip, t) VALUES (?,?,?)')->execute([$k, ip(), time()]); }
function student_state(array $e, array $p): array {
    return ['pid' => (int)$p['id'], 'status' => $p['status'], 'exam_status' => $e['status'], 'deadline' => deadline($e, $p), 'auto' => (bool)$e['auto_abgabe'], 'leih' => exam_leih($e), 'now' => time()];
}
/** Prüfung eines Kurses mit Leih-iPads: Das Gerät behält nach der Abgabe weder Ergebniscode noch Namen (Code gibt es auf dem Ergebniskärtchen) */
function exam_leih(array $e): bool {
    if (empty($e['class_id'])) return false;
    $q = db()->prepare('SELECT leih FROM classes WHERE id = ?'); $q->execute([(int)$e['class_id']]); return !empty($q->fetchColumn());
}

// Sitzung nur lesen: ohne Sperre der Sitzungsdatei laufen Anfragen aus mehreren Tabs (Live-Ansicht, zweiter Tab) parallel
if (!in_array($a, ['status', 'setup_admin', 'login', 'logout', 'demo_start', 'demo_end', 'lt_login', 'lti_register', 'lti_reset'], true)) session_write_close(); // diese schreiben die Sitzung (Anmeldung)

/** Geplante Unterrichtseinheiten: Ohne Zeitplaner auf dem Server prüft jede Unterrichts-Anfrage, ob eine geplante Einheit fällig ist –
 *  „bereit“ mit start_at ≤ jetzt startet (wie op „start“, samt Challenge für Schnellere), „läuft“/„pausiert“ mit end_at ≤ jetzt endet (wie op „end“).
 *  Erst lesen, nur bei Fälligkeit schreiben (keine Schreibsperre bei jeder Abfrage der Geräte). */
function units_tick(): void {
    static $done = false; if ($done) return; $done = true;
    $pdo = db(); $now = time();
    $q = $pdo->prepare("SELECT 1 FROM units WHERE (status = 'bereit' AND start_at IS NOT NULL AND start_at <= ?) OR (status IN ('laeuft', 'pausiert') AND end_at IS NOT NULL AND end_at <= ?) LIMIT 1");
    $q->execute([$now, $now]); $due = $q->fetchColumn(); $q->closeCursor(); if (!$due) return;
    $pdo->exec('BEGIN IMMEDIATE');
    try {
        $s = $pdo->prepare("SELECT id, start_at FROM units WHERE status = 'bereit' AND start_at IS NOT NULL AND start_at <= ?"); $s->execute([$now]); $S = $s->fetchAll(); $s->closeCursor();
        foreach ($S as $x) {
            $pdo->prepare("UPDATE units SET status = 'laeuft', started = ? WHERE id = ?")->execute([(int)$x['start_at'], $x['id']]);
            $pdo->prepare("UPDATE units SET status = 'laeuft', started = ? WHERE id IN (" . fam_in(unit_fam((int)$x['id'])) . ") AND status = 'bereit' AND start_at IS NULL")->execute([(int)$x['start_at']]);
        }
        $pdo->prepare("UPDATE units SET status = 'beendet', ended = end_at WHERE status IN ('laeuft', 'pausiert') AND end_at IS NOT NULL AND end_at <= ?")->execute([$now]);
        $pdo->exec('COMMIT');
    } catch (Throwable $e) { $pdo->exec('ROLLBACK'); error_log('units_tick: ' . $e->getMessage()); }
}
if (str_starts_with($a, 'ut_') || in_array($a, ['cl_overview', 'sol_board', 'sol_tasks'], true)) units_tick();
/** Zeitplan aus der Anfrage: start_at/end_at als Unix-Zeit (oder fehlend/null); Ende nach Start und höchstens ein Jahr voraus */
function sched_in(array $in, ?int $start0 = null): array {
    $t = fn($k) => isset($in[$k]) && $in[$k] !== null && $in[$k] !== '' ? (int)$in[$k] : null;
    $s = array_key_exists('start_at', $in) ? $t('start_at') : $start0; $e = $t('end_at');
    foreach ([$s, $e] as $x) if ($x !== null && ($x < 1_600_000_000 || $x > time() + 366 * 86400)) fail('Zeitpunkt ungültig');
    if ($e !== null && $e <= max(time(), $s ?? 0)) fail('Das Ende muss nach dem Start und in der Zukunft liegen.');
    return [$s, $e];
}

/* ---------- Anmeldung und Schlüssel ---------- */
switch ($a) {
case 'status': {
    demo_cleanup(); $n = (int)db()->query('SELECT COUNT(*) FROM users WHERE is_demo = 0')->fetchColumn();
    $u = $uid ? user($uid) : null; if ($u && $u['off_at']) $u = null; // stillgelegt
    if ($u) loesch_sweep(); // Sicherungen „vor dem Löschen“ nach 30 Tagen entfernen
    if ($u && empty($_SESSION['csrf'])) $_SESSION['csrf'] = bin2hex(random_bytes(16));
    if ($u) auto_backup($u); // Admin öffnet probe: höchstens einmal am Tag sichern
    $ro = 0; $cr = 0; $sr = 0; $ho = 0; if ($u) { $q = db()->prepare("SELECT COUNT(*) FROM respizienz r JOIN respizienz_keys k ON k.resp_id = r.id AND k.user_id = ? WHERE r.status = 'eingereicht'"); $q->execute([$u['id']]); $ro = (int)$q->fetchColumn();
        $q = db()->prepare("SELECT COUNT(*) FROM coaching_requests WHERE to_id = ? AND status = 'offen'"); $q->execute([$u['id']]); $cr = (int)$q->fetchColumn(); // „Mir zuteilen“-Anfragen an mich
        $q = db()->prepare('SELECT COUNT(*) FROM c_handover WHERE to_id = ?'); $q->execute([$u['id']]); $ho = (int)$q->fetchColumn(); // Coaching-Übergaben an mich
        $q = db()->prepare("SELECT COUNT(*) FROM sol_members m JOIN sol_members k ON k.class_id = m.class_id AND k.user_id = ? AND k.role = 'kl' AND k.status = 'aktiv' WHERE m.seen = 0 AND m.role = 'fl' AND m.status = 'aktiv'"); $q->execute([$u['id']]); $sr = (int)$q->fetchColumn(); // SOL: neu eingetragene Lehrkräfte (für Klassleitungen)
        $sr += sol_over_count((int)$u['id']); } // und eigene Aufträge, die fällig waren und nicht alle erledigt haben
    out(['resp_open' => $ro, 'c_req' => $cr, 'c_ho' => $ho, 'sol_req' => $sr, 'setup' => $n === 0, 'user' => $u ? ufields($u) : null, 'csrf' => $u ? $_SESSION['csrf'] : null, 'keys' => $u ? keys($u) : null,
        'https' => $GLOBALS['https']]);
}
case 'setup_admin': { // allererster Start: das erste Konto ist Admin, mit eigenem Passwort und Schlüsseln
    $pdo = db(); $pdo->exec('BEGIN IMMEDIATE'); // sofort sperren: zwei gleichzeitige Aufrufe legen nicht zwei Admins an (Audit B4)
    if ((int)$pdo->query('SELECT COUNT(*) FROM users WHERE is_demo = 0')->fetchColumn() > 0) fail('probe ist schon eingerichtet', 409);
    $k = str($in, 'kuerzel', 20, true); if (!preg_match('~^[\p{L}0-9._-]{2,20}$~u', $k)) fail('Nutzername: 2–20 Buchstaben, Ziffern oder . _ -');
    $salt = str($in, 'salt', 64, true); $auth = str($in, 'auth', 64, true);
    foreach (['pub_key', 'priv_pw', 'rec_salt', 'priv_rec'] as $f) if (!b64ok(str($in, $f, 4000, true))) fail('Schlüssel ungültig');
    if (!b64ok($salt) || !hexok($auth)) fail('Ungültige Anmeldedaten');
    $pdo->prepare('INSERT INTO users (kuerzel, name, is_admin, salt, login_hash, pub_key, priv_pw, rec_salt, priv_rec, must_setup, created, last_login, sec_due) VALUES (?,?,1,?,?,?,?,?,?,0,?,?,?)')
        ->execute([$k, str($in, 'name', 80), $salt, password_hash($auth, PASSWORD_DEFAULT), $in['pub_key'], $in['priv_pw'], $in['rec_salt'], $in['priv_rec'], time(), time(), time() + SEC_FIRST]);
    $id = (int)$pdo->lastInsertId(); $pdo->exec('COMMIT');
    session_regenerate_id(true); $_SESSION = ['uid' => $id, 'seen' => time(), 'csrf' => bin2hex(random_bytes(16))];
    $u = user($id); out(['user' => ufields($u), 'csrf' => $_SESSION['csrf'], 'keys' => keys($u)]);
}
case 'lti_reg_info': { // Selbstregistrierung über ByCS (Kurs „probe Kollegium“): gilt der Link noch?
    $st = db()->prepare('SELECT 1 FROM lti_reg WHERE token_hash = ? AND expires > ?'); $st->execute([hash('sha256', str($in, 'reg', 80, true)), time()]);
    if (!$st->fetchColumn()) fail('Der Link zum Anlegen ist abgelaufen. Bitte im ByCS-Kurs „probe Kollegium“ noch einmal auf probe tippen.', 410);
    $np = db()->query('SELECT npub FROM sol_tkid WHERE scope = 0')->fetchColumn() ?: null;
    out(['npub' => $np, 'names_enc' => names_enc()]); // Namens-Schlüssel: der Name geht nur verschlüsselt an den Server
}
case 'lti_register': { // Lehrkraft legt ihr Konto selbst an – nur mit einem frischen Link aus dem ByCS-Kurs „probe Kollegium“
    throttle('reg', 20); $pdo = db(); $pdo->beginTransaction();
    $st = $pdo->prepare('SELECT uid_hash FROM lti_reg WHERE token_hash = ? AND expires > ?'); $st->execute([hash('sha256', str($in, 'reg', 80, true)), time()]); $uh = $st->fetchColumn();
    if (!$uh) { throttle_fail('reg'); fail('Der Link zum Anlegen ist abgelaufen. Bitte im ByCS-Kurs „probe Kollegium“ noch einmal auf probe tippen.', 410); }
    $q = $pdo->prepare('SELECT kuerzel FROM users WHERE lti_uid = ?'); $q->execute([$uh]); if ($k0 = $q->fetchColumn()) fail("Du hast schon ein probe-Konto ($k0). Bitte melde dich damit an.", 409);
    $k = str($in, 'kuerzel', 20, true); if (!preg_match('~^[\p{L}0-9._-]{2,20}$~u', $k)) fail('Kürzel: 2–20 Buchstaben, Ziffern oder . _ -');
    if (preg_match('~^demo-~i', $k)) fail('Dieses Kürzel ist reserviert.');
    $q = $pdo->prepare('SELECT 1 FROM users WHERE kuerzel = ?'); $q->execute([$k]); if ($q->fetchColumn()) fail('Dieses Kürzel ist schon vergeben. Wenn es deins ist, melde dich mit deinem Passwort an – oder wähle ein anderes.', 409);
    $salt = str($in, 'salt', 64, true); $auth = str($in, 'auth', 64, true);
    foreach (['pub_key', 'priv_pw', 'rec_salt', 'priv_rec'] as $f) if (!b64ok(str($in, $f, 4000, true))) fail('Schlüssel ungültig');
    if (!b64ok($salt) || !hexok($auth)) fail('Ungültige Anmeldedaten');
    $pdo->prepare('INSERT INTO users (kuerzel, name, is_admin, salt, login_hash, pub_key, priv_pw, rec_salt, priv_rec, must_setup, created, last_login, lti_uid, via_lti, prefs, sec_due) VALUES (?,?,0,?,?,?,?,?,?,0,?,?,?,1,?,?)')
        ->execute([$k, names_enc() ? '' : str($in, 'name', 80), $salt, password_hash($auth, PASSWORD_DEFAULT), $in['pub_key'], $in['priv_pw'], $in['rec_salt'], $in['priv_rec'], time(), time(), $uh, start_prefs(), time() + SEC_FIRST]);
    $id = (int)$pdo->lastInsertId(); papp_default($id); $pdo->prepare('DELETE FROM lti_reg WHERE uid_hash = ?')->execute([$uh]); tname_put($id, $in['name_enc'] ?? null); $pdo->commit();
    session_regenerate_id(true); $_SESSION = ['uid' => $id, 'seen' => time(), 'csrf' => bin2hex(random_bytes(16))];
    $u = user($id); out(['user' => ufields($u), 'csrf' => $_SESSION['csrf'], 'keys' => keys($u)]);
}
case 'lti_reset_info': { // „Passwort vergessen“ (nur mit frischem Ausweis aus dem ByCS-Kurs „probe Kollegium“ und nur für verknüpfte Konten)
    throttle('reset', 30); $u = lti_reset_user($in);
    out(['kuerzel' => $u['kuerzel'], 'rec_salt' => $u['rec_salt'], 'priv_rec' => $u['priv_rec'], 'has_keys' => (bool)$u['pub_key']]); // priv_rec ist mit dem Wiederherstellungscode verschlüsselt
}
case 'lti_reset': {
    throttle('reset', 30); $u = lti_reset_user($in); $pdo = db();
    $salt = str($in, 'salt', 64, true); $auth = str($in, 'auth', 64, true);
    if (!b64ok($salt) || !hexok($auth) || !b64ok(str($in, 'priv_pw', 4000, true))) fail('Ungültige Daten');
    $pdo->beginTransaction();
    if (!empty($in['keep'])) { // mit Wiederherstellungscode: Schlüssel bleiben, nur neu mit dem neuen Passwort verschlüsselt
        if (!$u['pub_key']) fail('Keine Schlüssel vorhanden');
        $pdo->prepare('UPDATE users SET salt = ?, login_hash = ?, priv_pw = ?, must_setup = 0, pw_lti = ? WHERE id = ?')->execute([$salt, password_hash($auth, PASSWORD_DEFAULT), $in['priv_pw'], time(), $u['id']]);
    } else { // ohne Code neu beginnen – wie beim Startpasswort: alte verschlüsselte Daten sind unlesbar
        foreach (['pub_key', 'rec_salt', 'priv_rec'] as $f) if (!b64ok(str($in, $f, 4000, true))) fail('Schlüssel ungültig');
        if ($u['pub_key']) { $pdo->prepare('DELETE FROM sol_tkey WHERE user_id = ?')->execute([$u['id']]); $pdo->prepare('DELETE FROM exams WHERE owner_id = ?')->execute([$u['id']]); $pdo->prepare('UPDATE users SET demo = 0 WHERE id = ?')->execute([$u['id']]); }
        $pdo->prepare('UPDATE users SET acc_sig = NULL, acc_sig_by = NULL, salt = ?, login_hash = ?, pub_key = ?, priv_pw = ?, rec_salt = ?, priv_rec = ?, must_setup = 0, pw_lti = ?, rec_at = NULL, sec_due = ?, sec_n = 0 WHERE id = ?')
            ->execute([$salt, password_hash($auth, PASSWORD_DEFAULT), $in['pub_key'], $in['priv_pw'], $in['rec_salt'], $in['priv_rec'], time(), time() + SEC_FIRST, $u['id']]);
    }
    $pdo->prepare('DELETE FROM lti_reg WHERE uid_hash = ?')->execute([$u['lti_uid']]); $pdo->commit();
    session_regenerate_id(true); $_SESSION = ['uid' => (int)$u['id'], 'seen' => time(), 'csrf' => bin2hex(random_bytes(16))];
    $u = user((int)$u['id']); out(['user' => ufields($u), 'csrf' => $_SESSION['csrf'], 'keys' => keys($u)]);
}
case 'prelogin': { // Salz zum Kürzel (für unbekannte Kürzel ein gleichbleibendes Schein-Salz)
    $k = str($in, 'kuerzel', 20, true);
    $st = db()->prepare('SELECT salt FROM users WHERE kuerzel = ?'); $st->execute([$k]);
    out(['salt' => $st->fetchColumn() ?: fake_salt($k)]);
}
case 'login': {
    $k = str($in, 'kuerzel', 20, true); $auth = str($in, 'auth', 64, true);
    $pdo = db(); $pdo->prepare('DELETE FROM login_fails WHERE t < ?')->execute([time() - 3600]);
    // Sperre je Kürzel UND IP (10) sowie je IP insgesamt (100), jeweils in 15 Minuten: eine Schule teilt sich eine IP – Fehlversuche eines Geräts dürfen nicht alle Lehrkräfte aussperren
    $st = $pdo->prepare('SELECT COALESCE(SUM(kuerzel = ?), 0) AS k, COUNT(*) AS n FROM login_fails WHERE ip = ? AND t > ?'); $st->execute([mb_strtolower($k), ip(), time() - 900]); $lf = $st->fetch();
    if ((int)$lf['k'] >= 10 || (int)$lf['n'] >= 100) fail('Zu viele Fehlversuche – bitte 15 Minuten warten', 429);
    // Audit N2: zusätzlich je Kürzel über alle IPs (50 in einer Stunde) – sonst wären über viele Adressen beliebig viele Versuche auf ein Konto möglich
    $st = $pdo->prepare('SELECT COUNT(*) FROM login_fails WHERE kuerzel = ? AND t > ?'); $st->execute([mb_strtolower($k), time() - 3600]);
    if ((int)$st->fetchColumn() >= LOGIN_KUERZEL_MAX) fail('Zu viele Fehlversuche für dieses Konto – bitte in einer Stunde noch einmal versuchen', 429);
    $st = $pdo->prepare('SELECT * FROM users WHERE kuerzel = ?'); $st->execute([$k]); $u = $st->fetch();
    if (!$u || !password_verify($auth, $u['login_hash'])) {
        $pdo->prepare('INSERT INTO login_fails (ip, kuerzel, t) VALUES (?,?,?)')->execute([ip(), mb_strtolower($k), time()]);
        usleep(300000); fail('Nutzername oder Passwort stimmt nicht', 401);
    }
    if ($u['off_at']) fail(OFF_MSG, 403); // erst nach dem richtigen Passwort – verrät Fremden nichts
    $pdo->prepare('UPDATE users SET last_login = ? WHERE id = ?')->execute([time(), $u['id']]);
    if (($rg = (string)($in['reg'] ?? '')) !== '' && !$u['lti_uid'] && !$u['is_demo']) { // vorhandenes Konto aus dem Kurs „probe Kollegium“: mit dem ByCS-Konto verknüpfen
        $q = $pdo->prepare('SELECT uid_hash FROM lti_reg WHERE token_hash = ? AND expires > ?'); $q->execute([hash('sha256', $rg), time()]);
        if ($uh = $q->fetchColumn()) { $x = $pdo->prepare('SELECT 1 FROM users WHERE lti_uid = ?'); $x->execute([$uh]);
            if (!$x->fetchColumn()) { $pdo->prepare('UPDATE users SET lti_uid = ? WHERE id = ?')->execute([$uh, $u['id']]); $pdo->prepare('DELETE FROM lti_reg WHERE uid_hash = ?')->execute([$uh]); } }
    }
    loesch_sweep(); auto_backup($u); session_regenerate_id(true); $_SESSION = ['uid' => (int)$u['id'], 'seen' => time(), 'csrf' => bin2hex(random_bytes(16))];
    out(['user' => ufields($u), 'csrf' => $_SESSION['csrf'], 'keys' => keys($u)]);
}
case 'logout': { $_SESSION = []; session_destroy(); out([]); }
case 'demo_start': { // Demo-Modus: vorübergehendes Konto, Schlüssel erzeugt der Browser; nach DEMO_TTL automatisch gelöscht
    $pdo = db(); demo_cleanup();
    throttle('demo', 40, 3600); throttle_fail('demo'); // eine Schule teilt sich oft eine IP – daher großzügig
    if ((int)$pdo->query('SELECT COUNT(*) FROM users WHERE is_demo = 1')->fetchColumn() >= 80) fail('Gerade probieren sehr viele die Demo aus – bitte in ein paar Minuten noch einmal.', 429);
    $salt = str($in, 'salt', 64, true); $auth = str($in, 'auth', 64, true); $pub = str($in, 'pub_key', 400, true); $priv = str($in, 'priv_pw', 4000, true);
    if (!b64ok($salt) || !hexok($auth) || !b64ok($pub, 60) || strlen($priv) < 40) fail('Ungültige Schlüssel');
    for ($t = 0; $t < 20; $t++) {
        $A = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; $k = 'DEMO-'; for ($i = 0; $i < 4; $i++) $k .= $A[random_int(0, strlen($A) - 1)];
        try {
            $pdo->prepare("INSERT INTO users (kuerzel, name, salt, login_hash, pub_key, priv_pw, must_setup, created, last_login, is_demo) VALUES (?, 'Demo-Lehrkraft', ?, ?, ?, ?, 0, ?, ?, 1)")
                ->execute([$k, $salt, password_hash($auth, PASSWORD_DEFAULT), $pub, $priv, time(), time()]);
            break;
        } catch (PDOException $e) { if ($t === 19) fail('Demo konnte nicht angelegt werden'); }
    }
    $id = (int)$pdo->lastInsertId();
    $f = $pdo->query("SELECT id FROM faecher WHERE name = 'Physik' COLLATE NOCASE")->fetchColumn(); if ($f) set_user_faecher($id, [(int)$f]);
    session_regenerate_id(true); $_SESSION = ['uid' => $id, 'seen' => time(), 'csrf' => bin2hex(random_bytes(16))];
    $u = user($id); out(['user' => ufields($u), 'csrf' => $_SESSION['csrf'], 'keys' => keys($u), 'ttl' => DEMO_TTL]);
}
case 'demo_end': {
    $u = teacher(); if (!$u['is_demo']) fail('Das ist kein Demo-Konto');
    db()->prepare('DELETE FROM users WHERE id = ? AND is_demo = 1')->execute([$u['id']]); // Prüfungen, Teilnehmer und Berichte werden mitgelöscht
    $_SESSION = []; session_destroy(); out([]);
}
case 'unlock_check': { // Passwort erneut prüfen (Sitzung noch gültig, Schlüssel nach Neuladen wieder entsperren)
    $u = me(); csrf();
    $pdo = db(); $st = $pdo->prepare('SELECT COUNT(*) FROM login_fails WHERE kuerzel = ? AND ip = ? AND t > ?'); $st->execute([mb_strtolower($u['kuerzel']), ip(), time() - 900]);
    if ((int)$st->fetchColumn() >= 10) fail('Zu viele Fehlversuche – bitte 15 Minuten warten', 429);
    if (!password_verify(str($in, 'auth', 64, true), $u['login_hash'])) { $pdo->prepare('INSERT INTO login_fails (ip, kuerzel, t) VALUES (?,?,?)')->execute([ip(), mb_strtolower($u['kuerzel']), time()]); usleep(300000); fail('Passwort stimmt nicht', 401); }
    out(['salt' => $u['salt']]);
}
case 'setup_keys': { // erstes Anmelden mit Startpasswort: eigenes Passwort und Schlüsselpaar (neu oder per Wiederherstellungscode behalten)
    $u = me(); csrf(); if (!$u['must_setup']) fail('Schon eingerichtet', 409);
    $salt = str($in, 'salt', 64, true); $auth = str($in, 'auth', 64, true);
    if (!b64ok($salt) || !hexok($auth) || !b64ok(str($in, 'priv_pw', 4000, true))) fail('Ungültige Daten');
    if (!empty($in['keep'])) { // vorhandene Schlüssel behalten (mit Wiederherstellungscode entsperrt)
        if (!$u['pub_key']) fail('Keine Schlüssel vorhanden');
        db()->prepare('UPDATE users SET salt = ?, login_hash = ?, priv_pw = ?, must_setup = 0 WHERE id = ?')->execute([$salt, password_hash($auth, PASSWORD_DEFAULT), $in['priv_pw'], $u['id']]);
    } else {
        foreach (['pub_key', 'rec_salt', 'priv_rec'] as $f) if (!b64ok(str($in, $f, 4000, true))) fail('Schlüssel ungültig');
        $pdo = db(); $pdo->beginTransaction();
        if ($u['pub_key']) $pdo->prepare('DELETE FROM sol_tkey WHERE user_id = ?')->execute([$u['id']]); // Lehrkräfte-Schlüssel war für die alten Schlüssel verschlüsselt – bekommt sie neu
        if ($u['pub_key']) { $pdo->prepare('DELETE FROM exams WHERE owner_id = ?')->execute([$u['id']]); $pdo->prepare('UPDATE users SET demo = 0 WHERE id = ?')->execute([$u['id']]); } // alte Daten sind ohne Schlüssel unlesbar; Beispiele neu anlegen
        $pdo->prepare('UPDATE users SET acc_sig = NULL, acc_sig_by = NULL, salt = ?, login_hash = ?, pub_key = ?, priv_pw = ?, rec_salt = ?, priv_rec = ?, must_setup = 0, rec_at = NULL, sec_due = ?, sec_n = 0 WHERE id = ?')
            ->execute([$salt, password_hash($auth, PASSWORD_DEFAULT), $in['pub_key'], $in['priv_pw'], $in['rec_salt'], $in['priv_rec'], time() + SEC_FIRST, $u['id']]);
        $pdo->commit();
    }
    $u = user((int)$u['id']); out(['user' => ufields($u), 'keys' => keys($u)]);
}
case 'rec_renew': { // neuer Wiederherstellungscode (eingeloggt): dasselbe Schlüsselpaar, nur neu mit dem Code verschlossen – gilt erst, wenn die Lehrkraft
                    // den neuen Code gesichert hat (Block abgetippt). Kurse, Prüfungen und Archive bleiben unberührt.
    $u = me(); csrf(); if ($u['is_demo'] || !$u['pub_key'] || $u['must_setup']) fail('Für dieses Konto nicht möglich', 409);
    foreach (['rec_salt', 'priv_rec'] as $f) if (!b64ok(str($in, $f, 4000, true))) fail('Schlüssel ungültig');
    if ($u['rec_at']) { // Audit N3: einen schon gesicherten Code ersetzt nur, wer das Passwort kennt – eine gestohlene Sitzung reicht nicht
        $pdo = db(); $st = $pdo->prepare('SELECT COUNT(*) FROM login_fails WHERE kuerzel = ? AND ip = ? AND t > ?'); $st->execute([mb_strtolower($u['kuerzel']), ip(), time() - 900]);
        if ((int)$st->fetchColumn() >= 10) fail('Zu viele Fehlversuche – bitte 15 Minuten warten', 429);
        if (!password_verify(str($in, 'auth', 64), $u['login_hash'])) { $pdo->prepare('INSERT INTO login_fails (ip, kuerzel, t) VALUES (?,?,?)')->execute([ip(), mb_strtolower($u['kuerzel']), time()]); usleep(300000); fail('Passwort stimmt nicht', 401); }
    }
    db()->prepare('UPDATE users SET rec_salt = ?, priv_rec = ?, rec_at = ? WHERE id = ?')->execute([$in['rec_salt'], $in['priv_rec'], time(), $u['id']]);
    $u = user((int)$u['id']); out(['user' => ufields($u), 'keys' => keys($u)]);
}
case 'rec_confirm': { // Code beim Einrichten gesichert (Block abgetippt)
    $u = me(); csrf(); if (!$u['pub_key']) fail('Keine Schlüssel vorhanden', 409);
    db()->prepare('UPDATE users SET rec_at = ? WHERE id = ?')->execute([time(), $u['id']]);
    out(['user' => ufields(user((int)$u['id']))]);
}
case 'sec_info': { // Sicherheits-Check: was noch nicht gesichert ist – beendete Prüfungen ohne (aktuelles) Archiv, Coachings mit Notizen seit dem letzten Export
    $u = teacher(); $ex = db()->prepare("SELECT archived, archived_hash, grading_hash FROM exams WHERE owner_id = ? AND status IN ('beendet', 'veroeffentlicht')"); $ex->execute([$u['id']]);
    $na = 0; foreach ($ex->fetchAll() as $e) if (!archived_ok($e)) $na++;
    $co = db()->prepare('SELECT COUNT(DISTINCT n.coaching_id) FROM coaching_notes n JOIN coachings c ON c.id = n.coaching_id WHERE n.author_id = ? AND n.updated > COALESCE(c.exported, 0)'); $co->execute([$u['id']]);
    out(['exams_open' => $na, 'coach_open' => (int)$co->fetchColumn()]);
}
case 'sec_done': { // Sicherheits-Check erledigt: nächster nach 2 Wochen (nach dem ersten), danach alle 2 Monate
    $u = me(); csrf(); $n = (int)($u['sec_n'] ?? 0) + 1;
    db()->prepare('UPDATE users SET sec_n = ?, sec_due = ? WHERE id = ?')->execute([$n, time() + ($n === 1 ? 14 : 61) * 86400, $u['id']]);
    out(['user' => ufields(user((int)$u['id']))]);
}
case 'change_password': {
    $u = teacher();
    if (!password_verify(str($in, 'old_auth', 64, true), $u['login_hash'])) fail('Bisheriges Passwort stimmt nicht', 401);
    $salt = str($in, 'salt', 64, true); $auth = str($in, 'auth', 64, true);
    if (!b64ok($salt) || !hexok($auth) || !b64ok(str($in, 'priv_pw', 4000, true))) fail('Ungültige Daten');
    db()->prepare('UPDATE users SET salt = ?, login_hash = ?, priv_pw = ? WHERE id = ?')->execute([$salt, password_hash($auth, PASSWORD_DEFAULT), $in['priv_pw'], $u['id']]);
    out([]);
}

/* ---------- Admin ---------- */
case 'adm_pruefbetrieb': { // Admin: ob gerade geprüft wird und an welchen Tagen Prüfungen anstehen – nur Anzahlen, ohne Lehrkraft, Klasse, Fach, Titel
    admin(); $pdo = db(); $real = 'JOIN users o ON o.id = e.owner_id AND o.is_demo = 0';
    $run = (int)$pdo->query("SELECT COUNT(*) FROM exams e $real WHERE e.status IN ('offen', 'geschlossen')")->fetchColumn();
    $dev = $pdo->prepare("SELECT COUNT(*) FROM participants p JOIN exams e ON e.id = p.exam_id $real WHERE e.status IN ('offen', 'geschlossen') AND p.status = 'aktiv' AND p.last_seen > ?"); $dev->execute([time() - 120]);
    $tz = new DateTimeZone('Europe/Berlin'); $d0 = (new DateTime('now', $tz))->format('Y-m-d'); $d1 = (new DateTime('+13 days', $tz))->format('Y-m-d');
    $nx = $pdo->prepare("SELECT e.datum, COUNT(*) AS n FROM exams e $real WHERE e.status = 'entwurf' AND e.datum BETWEEN ? AND ? GROUP BY e.datum ORDER BY e.datum"); $nx->execute([$d0, $d1]);
    out(['laeuft' => $run, 'geraete' => (int)$dev->fetchColumn(), 'demnaechst' => array_map(fn($r) => ['datum' => $r['datum'], 'n' => (int)$r['n']], $nx->fetchAll()), 'vergangen' => adm_past(), 'jetzt' => time()]);
}
case 'adm_betrieb': { // Admin: Betriebsstatistik – Anfragen, Fehlerquote, Geräte, Prüfungen und Kurse je Tag (nur Anzahlen, siehe intern/stats.php)
    admin(); out(stat_report(max(7, min(365, (int)($in['tage'] ?? 30))), str($in, 'tag', 10)));
}
case 'admin_list': {
    admin(); $pdo = db();
    $users = $pdo->query('SELECT id, kuerzel, name, is_admin, is_berater, admin_notify, must_setup, pub_key IS NOT NULL AS has_keys, pub_key, acc_sig, acc_sig_by, last_login, created, start_at, off_at, via_lti, pw_lti FROM users WHERE is_demo = 0 ORDER BY kuerzel')->fetchAll();
    $fl = $pdo->query('SELECT user_id, fachschaft_id FROM fachleitungen')->fetchAll();
    $G = []; foreach ($pdo->query('SELECT user_id, app_id FROM papp_grants ORDER BY app_id') as $r) $G[(int)$r['user_id']][] = $r['app_id'];
    foreach ($users as &$x) { $x['fachleitung'] = array_values(array_map(fn($r) => (int)$r['fachschaft_id'], array_filter($fl, fn($r) => (int)$r['user_id'] === (int)$x['id']))); $x['faecher'] = user_faecher((int)$x['id']); $x['apps'] = $G[(int)$x['id']] ?? []; }
    unset($x);
    $ex = $pdo->query('SELECT schuljahr, COUNT(*) AS n FROM exams GROUP BY schuljahr ORDER BY schuljahr DESC')->fetchAll();
    out(['users' => $users, 'fachschaften' => $pdo->query('SELECT * FROM fachschaften ORDER BY name')->fetchAll(),
        'faecher' => $pdo->query('SELECT * FROM faecher ORDER BY sort, name')->fetchAll(), 'exams' => $ex,
        'names_enc' => names_enc(), 'tnames' => (int)$pdo->query('SELECT COUNT(*) FROM tnames t JOIN users u ON u.id = t.user_id AND u.is_demo = 0')->fetchColumn()]);
}
case 'user_save': {
    admin(); $pdo = db();
    $id = (int)($in['id'] ?? 0); $k = str($in, 'kuerzel', 20, true); $name = names_enc() ? '' : str($in, 'name', 80);
    if (!preg_match('~^[\p{L}0-9._-]{2,20}$~u', $k)) fail('Nutzername: 2–20 Buchstaben, Ziffern oder . _ -');
    $isAdmin = !empty($in['is_admin']) ? 1 : 0; $isBer = !empty($in['is_berater']) ? 1 : 0; $notify = !empty($in['admin_notify']) ? 1 : 0;
    $pdo->beginTransaction();
    try {
        if ($id) {
            if (!$isAdmin && (int)$pdo->query('SELECT COUNT(*) FROM users WHERE is_admin = 1 AND is_demo = 0 AND off_at IS NULL AND id <> ' . $id)->fetchColumn() === 0) fail('Mindestens ein Admin muss bleiben');
            $pdo->prepare('UPDATE users SET acc_sig = NULL, acc_sig_by = NULL WHERE id = ? AND kuerzel <> ?')->execute([$id, $k]); // neues Kürzel: Bestätigung gilt nicht mehr
            $pdo->prepare('UPDATE users SET kuerzel = ?, name = ?, is_admin = ?, is_berater = ?, admin_notify = ? WHERE id = ?')->execute([$k, $name, $isAdmin, $isBer, $notify, $id]);
        } else { // Startpasswort: Salz und Login-Wert rechnet der Browser des Admins aus
            $salt = str($in, 'salt', 64, true); $auth = str($in, 'auth', 64, true); if (!b64ok($salt) || !hexok($auth)) fail('Ungültiges Startpasswort');
            $pdo->prepare('INSERT INTO users (kuerzel, name, is_admin, is_berater, admin_notify, salt, login_hash, must_setup, created, start_at, prefs) VALUES (?,?,?,?,?,?,?,1,?,?,?)')
                ->execute([$k, $name, $isAdmin, $isBer, $notify, $salt, password_hash($auth, PASSWORD_DEFAULT), time(), time(), $isAdmin ? null : start_prefs()]);
            $id = (int)$pdo->lastInsertId(); papp_default($id);
        }
        $pdo->prepare('DELETE FROM fachleitungen WHERE user_id = ?')->execute([$id]);
        $st = $pdo->prepare('INSERT INTO fachleitungen (user_id, fachschaft_id) VALUES (?, ?)');
        foreach ((array)($in['fachleitung'] ?? []) as $f) $st->execute([$id, (int)$f]);
        if (isset($in['faecher'])) set_user_faecher($id, (array)$in['faecher']);
        if (isset($in['name_enc'])) tname_put($id, $in['name_enc']); // Name verschlüsselt (Namens-Schlüssel)
        $pdo->commit();
    } catch (PDOException $e) { $pdo->rollBack(); fail(str_contains($e->getMessage(), 'UNIQUE') ? 'Diesen Nutzernamen gibt es schon' : 'Speichern fehlgeschlagen'); }
    out(['id' => $id]);
}
case 'user_reset': { // Startpasswort neu setzen; die Lehrkraft braucht danach ihren Wiederherstellungscode
    admin(); $salt = str($in, 'salt', 64, true); $auth = str($in, 'auth', 64, true); if (!b64ok($salt) || !hexok($auth)) fail('Ungültiges Startpasswort');
    db()->prepare('UPDATE users SET salt = ?, login_hash = ?, must_setup = 1, start_at = ? WHERE id = ?')->execute([$salt, password_hash($auth, PASSWORD_DEFAULT), time(), (int)($in['id'] ?? 0)]);
    out([]);
}
case 'user_reset_many': { // mehrere Startpasswörter auf einmal (der Browser hat sie erzeugt und umgerechnet); das eigene Konto bleibt
    $me = admin(); $items = $in['items'] ?? null;
    if (!is_array($items) || !$items || count($items) > 500) fail('Keine Lehrkräfte ausgewählt');
    $pdo = db(); $pdo->beginTransaction(); $n = 0;
    $st = $pdo->prepare('UPDATE users SET salt = ?, login_hash = ?, must_setup = 1, start_at = ' . time() . ' WHERE id = ? AND is_demo = 0');
    foreach ($items as $it) {
        $id = (int)($it['id'] ?? 0); $salt = (string)($it['salt'] ?? ''); $auth = (string)($it['auth'] ?? '');
        if ($id === (int)$me['id']) continue;
        if (!b64ok($salt) || !hexok($auth)) { $pdo->rollBack(); fail('Ungültiges Startpasswort'); }
        $st->execute([$salt, password_hash($auth, PASSWORD_DEFAULT), $id]); $n += $st->rowCount();
    }
    $pdo->commit(); out(['reset' => $n]);
}
case 'user_off': { // Konto stilllegen bzw. wieder aktivieren: Anmelden gesperrt, alle Daten (Lernpakete, Kurse, Prüfungen, Coaching) bleiben
    $me = admin(); $pdo = db(); $id = (int)($in['id'] ?? 0); if ($id === (int)$me['id']) fail('Das eigene Konto kann man nicht stilllegen');
    $x = user($id); if (!$x || $x['is_demo']) fail('Konto nicht gefunden', 404);
    if (!empty($in['off'])) {
        if (exam_running($id)) fail('Bei dieser Lehrkraft läuft gerade eine Prüfung – bitte erst danach stilllegen.', 409);
        if (!$x['off_at']) $pdo->prepare('UPDATE users SET off_at = ? WHERE id = ?')->execute([time(), $id]);
    } else $pdo->prepare('UPDATE users SET off_at = NULL WHERE id = ?')->execute([$id]);
    out([]);
}
case 'user_data': { // was an einem Konto hängt – nur Anzahlen (Rückfrage vor dem endgültigen Löschen)
    admin(); $id = (int)($in['id'] ?? 0); $n = function (string $q) use ($id): int { $st = db()->prepare($q); $st->execute([$id]); return (int)$st->fetchColumn(); };
    out(['lernpakete' => $n('SELECT COUNT(*) FROM lpaths WHERE owner_id = ?'), 'geteilt' => $n('SELECT COUNT(*) FROM lpshares WHERE owner_id = ?'), 'kurse' => $n("SELECT COUNT(*) FROM classes WHERE owner_id = ? AND kind <> 'sol'"),
        'sol' => $n("SELECT COUNT(*) FROM classes WHERE owner_id = ? AND kind = 'sol'"), 'pruefungen' => $n('SELECT COUNT(*) FROM exams WHERE owner_id = ?'), 'coachings' => $n('SELECT COUNT(*) FROM coachings WHERE owner_id = ?'),
        'notizen' => $n('SELECT COUNT(*) FROM talks WHERE owner_id = ?'), 'umfragen' => $n('SELECT COUNT(*) FROM surveys WHERE owner_id = ?')]);
}
case 'user_delete': { // endgültig: nur stillgelegte Konten (oder solche, die nie eingerichtet wurden), mit eingetipptem Kürzel und Sicherung davor
    $me = admin(); $pdo = db(); $id = (int)($in['id'] ?? 0); if ($id === (int)$me['id']) fail('Das eigene Konto kann man nicht löschen');
    $x = user($id); if (!$x || $x['is_demo']) fail('Konto nicht gefunden', 404);
    if (!$x['off_at'] && $x['pub_key']) fail('Bitte das Konto zuerst stilllegen.', 409);
    if (mb_strtolower(str($in, 'confirm', 40)) !== mb_strtolower($x['kuerzel'])) fail('Zur Bestätigung bitte das Kürzel eintippen.');
    @set_time_limit(180);
    if ($x['pub_key'] && (!db_snapshot($pdo, 'loeschen-konto') || !proj_backup_loeschen())) fail('Die Sicherung vor dem Löschen ist fehlgeschlagen – es wurde nichts gelöscht (Protokoll unter „Sicherungen“).', 500);
    $q = $pdo->prepare('SELECT id FROM classes WHERE owner_id = ?'); $q->execute([$id]); $cids = $q->fetchAll(PDO::FETCH_COLUMN);
    $q = $pdo->prepare('SELECT p.id, (SELECT k.user_id FROM jplan_keys k WHERE k.plan_id = p.id ORDER BY k.w DESC, k.added, k.user_id LIMIT 1) AS neu FROM jplans p WHERE p.owner_id = ?'); $q->execute([$id]);
    foreach ($q->fetchAll() as $r) if ($r['neu']) { // geteilte Jahrespläne gehen an eine Kolleg:in über (zuerst, wer mitbearbeitet) statt mit dem Konto zu verschwinden
        $pdo->prepare('UPDATE jplans SET owner_id = ?, key_owner = (SELECT key_enc FROM jplan_keys WHERE plan_id = ? AND user_id = ?) WHERE id = ?')->execute([$r['neu'], $r['id'], $r['neu'], $r['id']]);
        $pdo->prepare('DELETE FROM jplan_keys WHERE plan_id = ? AND user_id = ?')->execute([$r['id'], $r['neu']]); }
    $pdo->prepare('DELETE FROM users WHERE id = ?')->execute([$id]); proj_drop($cids); backup_log("Ein Konto endgültig gelöscht von {$me['kuerzel']}"); purge_vacuum(); out([]);
}
case 'fachschaft_save': {
    admin(); $pdo = db(); $id = (int)($in['id'] ?? 0); $name = str($in, 'name', 60, true);
    try {
        $pdo->beginTransaction();
        if ($id) $pdo->prepare('UPDATE fachschaften SET name = ? WHERE id = ?')->execute([$name, $id]);
        else { $pdo->prepare('INSERT INTO fachschaften (name) VALUES (?)')->execute([$name]); $id = (int)$pdo->lastInsertId(); }
        if (isset($in['faecher'])) {
            $pdo->prepare('UPDATE faecher SET fachschaft_id = NULL WHERE fachschaft_id = ?')->execute([$id]);
            $st = $pdo->prepare('UPDATE faecher SET fachschaft_id = ? WHERE id = ?');
            foreach ((array)$in['faecher'] as $f) $st->execute([$id, (int)$f]);
        }
        $pdo->commit();
    } catch (PDOException $e) { $pdo->rollBack(); fail('Diese Fachschaft gibt es schon'); }
    out(['id' => $id]);
}
case 'fachschaften_auto': { // je angebotenem Fach ohne Fachschaft: Fachschaft gleichen Namens anlegen (oder vorhandene nutzen) und zuordnen
    admin(); $pdo = db(); $created = 0; $assigned = 0;
    $pdo->beginTransaction();
    $find = $pdo->prepare('SELECT id FROM fachschaften WHERE name = ?'); $ins = $pdo->prepare('INSERT INTO fachschaften (name) VALUES (?)'); $set = $pdo->prepare('UPDATE faecher SET fachschaft_id = ? WHERE id = ?');
    foreach ($pdo->query('SELECT id, name FROM faecher WHERE aktiv = 1 AND fachschaft_id IS NULL ORDER BY sort, name')->fetchAll() as $f) {
        $find->execute([$f['name']]); $id = (int)$find->fetchColumn();
        if (!$id) { $ins->execute([$f['name']]); $id = (int)$pdo->lastInsertId(); $created++; }
        $set->execute([$id, $f['id']]); $assigned++;
    }
    $pdo->commit(); out(['created' => $created, 'assigned' => $assigned]);
}
case 'fachschaft_delete': { admin(); db()->prepare('DELETE FROM fachschaften WHERE id = ?')->execute([(int)($in['id'] ?? 0)]); out([]); }
case 'fach_save': {
    admin(); $pdo = db(); $id = (int)($in['id'] ?? 0); $name = str($in, 'name', 60, true);
    try {
        if ($id) $pdo->prepare('UPDATE faecher SET name = ?, aktiv = ? WHERE id = ?')->execute([$name, !empty($in['aktiv']) ? 1 : 0, $id]);
        else { $pdo->prepare('INSERT INTO faecher (name, sort) VALUES (?, (SELECT COALESCE(MAX(sort), 0) + 10 FROM faecher))')->execute([$name]); $id = (int)$pdo->lastInsertId(); }
    } catch (PDOException $e) { fail('Dieses Fach gibt es schon'); }
    out(['id' => $id]);
}
/* Daten eines Schuljahres löschen – vier getrennte Aktionen (Entscheidung des Nutzers, 22.12.2026). NIE gelöscht werden dabei: Lernpakete und eigene Apps
   (lpaths, lpshares), die anonymen Auswertungen der Schulberatung (coaching_reports), Umfragen, Konten, Schülerverzeichnis. */
case 'adm_purge_info': { admin(); out(['jahre' => purge_info(), 'aktuell' => schuljahr(), 'laeuft' => exam_running(), 'tage' => LOESCH_TAGE]); }
case 'adm_purge': {
    $me = admin(); $pdo = db(); $what = str($in, 'what', 20, true); $sj = str($in, 'schuljahr', 9, true);
    if (!in_array($what, ['pruefungen', 'coachings', 'notizen', 'kurse'], true)) fail('Unbekannte Aktion');
    if (!preg_match('~^\d{4}/\d{2}$~', $sj)) fail('Bitte ein Schuljahr wählen');
    if (($in['confirm'] ?? '') !== 'LÖSCHEN') fail('Bitte LÖSCHEN eintippen');
    if (exam_running()) fail('Gerade läuft eine Prüfung – bitte erst danach löschen.', 409);
    @set_time_limit(180);
    if (!db_snapshot($pdo, "loeschen-$what") || ($what === 'kurse' && !proj_backup_loeschen())) fail('Die Sicherung vor dem Löschen ist fehlgeschlagen – es wurde nichts gelöscht (Protokoll unter „Sicherungen“).', 500);
    $own = 'owner_id IN (SELECT id FROM users WHERE is_demo = 0)'; $cids = [];
    $del = function (string $t, string $w = '') use ($pdo, $sj): int { $st = $pdo->prepare("DELETE FROM $t WHERE schuljahr = ?" . ($w ? " AND $w" : '')); $st->execute([$sj]); return $st->rowCount(); };
    $pdo->exec('BEGIN IMMEDIATE');
    try {
        if ($what === 'pruefungen') { $n = $del('exams', $own); $del('respizienz', "(owner_id IS NULL OR $own)"); } // eingereichte Kopien der Prüfungen gehören dazu
        elseif ($what === 'coachings') { $n = $del('coachings', $own); // coaching_reports bleibt (coaching_id wird NULL)
            $d = $pdo->prepare('DELETE FROM c_handover WHERE id = ?'); foreach (handover_sj($sj) as $h) $d->execute([$h]); }
        elseif ($what === 'notizen') $n = $del('talks', $own);
        else { $q = $pdo->prepare("SELECT id FROM classes WHERE schuljahr = ? AND $own"); $q->execute([$sj]); $cids = $q->fetchAll(PDO::FETCH_COLUMN); $n = $del('classes', $own); }
        $pdo->exec('COMMIT');
    } catch (Throwable $e) { $pdo->exec('ROLLBACK'); throw $e; }
    proj_drop($cids); backup_log("Gelöscht: $what $sj ($n) von {$me['kuerzel']}"); purge_vacuum();
    out(['deleted' => $n]);
}
case 'security_check': { // liegt die Datenbank geschützt? (Die Oberfläche versucht zusätzlich, sie direkt abzurufen.)
    admin(); $d = realpath(data_dir()); $root = realpath(__DIR__); $in_web = str_starts_with((string)$d, (string)$root . '/');
    // Audit N1: Der Browser probiert jede dieser Dateien mit GET (statische Dateien liefert der Hoster ohne die .htaccess aus). Nur Namen, keine Inhalte.
    $files = array_values(array_filter(['index.html', 'probe.sqlite', 'projekte.sqlite', 'secret.key', 'vapid.json', 'notfall.txt', 'notfall.log', 'lti/pepper.bin', 'lti/plattformen.json', 'lti/tool-schluessel.pem', 'sicherungen/protokoll.log'], fn($f) => is_file("$d/$f")));
    $bk = glob("$d/sicherungen/probe-*.sqlite") ?: []; if ($bk) { usort($bk, fn($a, $b) => filemtime($b) <=> filemtime($a)); $files[] = 'sicherungen/' . basename($bk[0]); }
    out(['inside_web' => $in_web, 'web' => $in_web ? str_replace('\\', '/', substr((string)$d, strlen((string)$root) + 1)) : null, 'files' => $files,
        'htaccess' => is_file($d . '/.htaccess'), 'php' => PHP_VERSION, 'https' => $GLOBALS['https']]);
}

/* ---------- Prüfungen der Lehrkraft ---------- */
/* ---------- Admin: Datenbank-Sicherungen ---------- */
case 'bk_list': {
    admin(); $L = [];
    foreach (glob(backup_dir() . '/probe-*.sqlite') ?: [] as $f) $L[] = ['name' => basename($f), 'size' => filesize($f), 'time' => filemtime($f)];
    usort($L, fn($a, $b) => $b['time'] <=> $a['time'] ?: strcmp($b['name'], $a['name']));
    $log = @file(backup_dir() . '/protokoll.log', FILE_IGNORE_NEW_LINES) ?: [];
    out(['backups' => $L, 'keep' => BACKUP_KEEP, 'log' => array_slice(array_reverse($log), 0, 15)]);
}
case 'bk_create': { $u = admin(); $n = db_snapshot(db(), 'manuell-' . preg_replace('~[^a-z0-9]~', '', strtolower($u['kuerzel']))); if (!$n) fail('Sicherung fehlgeschlagen (siehe Protokoll)', 500); out(['name' => $n]); }
case 'bk_download': { // nur Admins; jeder Download wird protokolliert
    $u = admin(); $n = basename(str($in, 'name', 120));
    if (!preg_match('~^probe-[0-9a-z-]+\.sqlite$~', $n) || !is_file($f = backup_dir() . "/$n")) fail('Sicherung nicht gefunden', 404);
    backup_log("heruntergeladen $n von {$u['kuerzel']}");
    header('Content-Type: application/vnd.sqlite3'); header('Content-Disposition: attachment; filename="' . $n . '"'); header('Content-Length: ' . filesize($f));
    readfile($f); exit;
}
case 'set_prefs': {
    $u = teacher(); $in = (array)($in['prefs'] ?? []); $p = prefs_of($u);
    foreach (PREFS as $k) if (array_key_exists($k, $in)) $p[$k] = (bool)$in[$k];
    if (array_key_exists('theme', $in)) $p['theme'] = in_array($in['theme'], THEMES, true) ? $in['theme'] : 'gelb';
    if (array_key_exists('apps_aus', $in)) $p['apps_aus'] = apps_aus($in['apps_aus']);
    foreach (['apps_pin', 'apps_weg'] as $k) if (array_key_exists($k, $in)) $p[$k] = apps_aus($in[$k]); // Leiste „Deine Apps“: angeheftet bzw. herausgenommen (nur App-Kennungen)
    db()->prepare('UPDATE users SET prefs = ? WHERE id = ?')->execute([json_encode($p), $u['id']]); out(['prefs' => $p]);
}
case 'my_faecher': { // Lehrkraft ergänzt oder ändert die eigenen Fächer
    $u = teacher(); set_user_faecher((int)$u['id'], (array)($in['faecher'] ?? []));
    out(['user' => ufields(user((int)$u['id']))]);
}
case 'catalog': {
    $u = teacher(); $pdo = db();
    $sj = $pdo->prepare('SELECT DISTINCT schuljahr FROM exams WHERE owner_id = ? ORDER BY schuljahr DESC'); $sj->execute([$uid]);
    $all = $pdo->query('SELECT id, name FROM faecher WHERE aktiv = 1 ORDER BY sort, name')->fetchAll();
    $mine = user_faecher((int)$u['id']);
    out(['faecher' => $mine ? array_values(array_filter($all, fn($f) => in_array((int)$f['id'], $mine, true))) : $all, 'eigene' => (bool)$mine, 'alle_faecher' => $all, 'arten' => ARTEN,
        'schuljahr' => schuljahr(), 'schuljahre' => array_values(array_unique(array_merge([schuljahr()], $sj->fetchAll(PDO::FETCH_COLUMN))))]);
}
case 'exam_list': {
    $u = teacher(); ensure_classes($u); $st = db()->prepare('SELECT * FROM exams WHERE owner_id = ? AND schuljahr = ? ORDER BY klasse COLLATE NOCASE, datum, id');
    $st->execute([$u['id'], str($in, 'schuljahr', 9) ?: schuljahr()]);
    out(['exams' => array_map('exam_meta', $st->fetchAll())]);
}
case 'demo_seed': { // Beispielprüfungen: Physik „7d“ geschrieben und zur Korrektur bereit, Physik „7p“ und Englisch „6a“ fertig vorbereitet (Inhalte im Browser verschlüsselt)
    $u = teacher(); $pdo = db();
    $X = $in['exams'] ?? null; if (!is_array($X) || count($X) < 1 || count($X) > 6) fail('Ungültige Beispieldaten');
    $pdo->beginTransaction();
    $st = $pdo->prepare('UPDATE users SET demo = 1 WHERE id = ?' . (empty($in['force']) ? ' AND demo = 0' : '')); $st->execute([$u['id']]);
    if (!$st->rowCount()) { $pdo->rollBack(); out(['skipped' => true]); }
    $fst = $pdo->prepare('SELECT id, name FROM faecher WHERE name = ? COLLATE NOCASE');
    $sj = schuljahr(); $day = fn(int $d) => schuljahr(date('Y-m-d', time() + $d * 86400)) === $sj ? date('Y-m-d', time() + $d * 86400) : date('Y-m-d');
    $res = [];
    foreach ($X as $x) {
        $done = !empty($x['done']); $datum = $day($done ? -7 : 7); $now = time();
        $fname = str($x, 'fach', 60) ?: 'Physik'; $fst->execute([$fname]); $f = $fst->fetch(); // Fach und Art je Beispiel
        $art = in_array($x['art'] ?? '', ARTEN, true) ? $x['art'] : 'Kurzarbeit';
        $opened = strtotime($datum . ' 08:05'); if ($opened > $now) $opened = $now - 3600;
        $parts = $done ? (array)($x['participants'] ?? []) : []; if (count($parts) > 40) fail('Zu viele Teilnehmer');
        $pdo->prepare("INSERT INTO exams (owner_id, schuljahr, klasse, fach_id, fach, datum, art, titel, erwartet, dauer, pin_on, pp_on, skala, status, draft_enc, key_enc, student_enc, roster_enc, roster_n,
            aufgaben, punkte, fertig, created, updated, code, pin, join_open, opened, ended) VALUES (?,?,?,?,?,?,?,?,?,?,1,1,'noten',?,?,?,?,?,?,?,?,1,?,?,?,?,0,?,?)")
            ->execute([$u['id'], schuljahr($datum), str($x, 'klasse', 20, true), $f ? (int)$f['id'] : null, $f ? $f['name'] : $fname, $datum, $art, str($x, 'titel', 200),
                max(0, min(200, (int)($x['roster_n'] ?? 0))), max(0, min(600, (int)($x['dauer'] ?? 20))), $done ? 'beendet' : 'entwurf',
                str($x, 'draft_enc', 2_000_000, true), str($x, 'key_enc', 40_000_000, true), $done ? null : blob($x, 'student_enc', 40_000_000), blob($x, 'roster_enc', 2_000_000), max(0, min(500, (int)($x['roster_n'] ?? 0))),
                max(0, (int)($x['aufgaben'] ?? 0)), max(0, (float)($x['punkte'] ?? 0)), $now, $now, $done ? new_code() : null, $done ? str_pad((string)random_int(0, 9999), 4, '0', STR_PAD_LEFT) : '',
                $done ? $opened : null, $done ? $opened + 20 * 60 : null]);
        $eid = (int)$pdo->lastInsertId(); $pids = [];
        if (!$done && ($sk = blob($x, 'skey_enc', 4000))) $pdo->prepare('UPDATE exams SET skey_enc = ? WHERE id = ?')->execute([$sk, $eid]);
        $ins = $pdo->prepare("INSERT INTO participants (exam_id, token_hash, identity_enc, status, joined, last_seen, saved, n_saves, fokus, answers_enc) VALUES (?,?,?,'abgegeben',?,?,?,?,?,?)");
        foreach ($parts as $p) {
            $t = $opened + max(1, min(20, (int)($p['minute'] ?? 15))) * 60;
            $ins->execute([$eid, hash('sha256', random_bytes(32)), str($p, 'identity_enc', 4000, true), $opened + 30, $t, $t, 6, max(0, (int)($p['fokus'] ?? 0)), str($p, 'answers_enc', 200_000, true)]);
            $pids[] = (int)$pdo->lastInsertId();
        }
        $res[] = ['klasse' => $x['klasse'], 'id' => $eid, 'pids' => $pids];
    }
    ensure_classes($u);
    $pdo->commit();
    out(['exams' => $res]);
}
/* ---------- Respizienz: Lehrkraft reicht ein, Fachleitung sieht durch und zeichnet ab ---------- */
case 'resp_targets': { // Lehrkraft: Fachschaft, Fachleitung(en) und Stand der Respizienz dieser Prüfung (mit den Notizen für sie)
    $u = teacher(); $e = own_exam($u, (int)($in['id'] ?? 0)); $pdo = db();
    if ($u['is_demo']) out(['demo' => true, 'fachschaft' => null, 'to' => [], 'last' => null, 'notes' => []]); // Demo-Prüfungen gehen nie an echte Fachleitungen
    $st = $pdo->prepare('SELECT s.id, s.name FROM faecher f JOIN fachschaften s ON s.id = f.fachschaft_id WHERE f.id = ? OR (? IS NULL AND f.name = ? COLLATE NOCASE) LIMIT 1');
    $st->execute([$e['fach_id'], $e['fach_id'], $e['fach']]); $fs = $st->fetch();
    $to = [];
    if ($fs) { $st = $pdo->prepare('SELECT u.id, u.kuerzel, u.name, u.pub_key FROM fachleitungen l JOIN users u ON u.id = l.user_id WHERE l.fachschaft_id = ? AND u.id <> ? AND u.pub_key IS NOT NULL AND u.must_setup = 0 AND u.is_demo = 0 AND u.off_at IS NULL ORDER BY u.kuerzel');
        $st->execute([$fs['id'], $u['id']]); $to = $st->fetchAll(); }
    $r = $pdo->prepare('SELECT r.id, r.created, r.updated, r.status, r.seen, r.signed, CASE WHEN r.signer_id IS NULL THEN \'\' ELSE ' . who_sql('sg') . ' END AS signer, sg.kuerzel AS signer_k, r.rueck, r.note_enc
        FROM respizienz r LEFT JOIN users sg ON sg.id = r.signer_id WHERE r.exam_id = ? ORDER BY r.id DESC LIMIT 1'); $r->execute([$e['id']]);
    $last = $r->fetch() ?: null;
    out(['fachschaft' => $fs ?: null, 'to' => $to, 'last' => $last, 'notes' => $last ? resp_notes((int)$last['id'], (int)$u['id'], true) : []]);
}
case 'resp_submit': { // einreichen; erneutes Einreichen ersetzt die Fassung, behält aber Notizen und Verlauf
    $u = teacher(); $e = own_exam($u, (int)($in['id'] ?? 0)); $pdo = db();
    if (!in_array($e['status'], ['beendet', 'veroeffentlicht'], true)) fail('Erst die Prüfung beenden und korrigieren.');
    if ($u['is_demo']) fail('Im Demo-Modus geht keine Prüfung an die Fachleitung.');
    $fsid = (int)($in['fachschaft_id'] ?? 0); $items = $in['items'] ?? null; if (!is_array($items) || !$items) fail('Keine Fachleitung als Empfänger');
    $ok = $pdo->prepare('SELECT 1 FROM fachleitungen l JOIN users u ON u.id = l.user_id WHERE l.fachschaft_id = ? AND l.user_id = ? AND u.pub_key IS NOT NULL AND u.off_at IS NULL');
    foreach ($items as $it) { $ok->execute([$fsid, (int)($it['user_id'] ?? 0)]); if (!$ok->fetchColumn()) fail('Empfänger ist keine Fachleitung dieser Fachschaft'); }
    $who = ''; $n = max(0, (int)($in['teilnehmer'] ?? 0)); $now = time(); // Name der Lehrkraft: live aus users (owner_id), keine Kopie
    $grp = !empty($e['nach_of']) ? (int)$e['nach_of'] : (int)$e['id']; // Paket: Originalprüfung mit ihren Nachholprüfungen
    $pdo->beginTransaction();
    $st = $pdo->prepare('SELECT id FROM respizienz WHERE exam_id = ? ORDER BY id DESC LIMIT 1'); $st->execute([$e['id']]); $rid = (int)$st->fetchColumn();
    if ($rid) {
        $pdo->prepare("UPDATE respizienz SET owner_id = ?, lehrkraft = ?, fachschaft_id = ?, schuljahr = ?, klasse = ?, fach = ?, art = ?, datum = ?, titel = ?, teilnehmer = ?, updated = ?,
            status = 'eingereicht', seen = NULL, signed = NULL, signer_id = NULL, signer = '', grp = ? WHERE id = ?")
            ->execute([$u['id'], $who, $fsid, $e['schuljahr'], $e['klasse'], $e['fach'], $e['art'], $e['datum'], $e['titel'], $n, $now, $grp, $rid]);
        $pdo->prepare('DELETE FROM respizienz_keys WHERE resp_id = ?')->execute([$rid]);
    } else {
        $pdo->prepare('INSERT INTO respizienz (exam_id, owner_id, lehrkraft, fachschaft_id, schuljahr, klasse, fach, art, datum, titel, teilnehmer, created, updated, grp) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
            ->execute([$e['id'], $u['id'], $who, $fsid, $e['schuljahr'], $e['klasse'], $e['fach'], $e['art'], $e['datum'], $e['titel'], $n, $now, $now, $grp]);
        $rid = (int)$pdo->lastInsertId();
    }
    $ins = $pdo->prepare('INSERT INTO respizienz_keys (resp_id, user_id, data_enc) VALUES (?,?,?)');
    foreach ($items as $it) $ins->execute([$rid, (int)$it['user_id'], str($it, 'data_enc', 20_000_000, true)]);
    $pdo->commit(); out(['id' => $rid]);
}
case 'resp_list': { // Fachleitung: alle eingereichten Prüfungen ihrer Fachschaften
    $u = teacher();
    $st = db()->prepare('SELECT r.id, r.exam_id, r.grp, ' . who_sql('o') . ' AS lehrkraft, o.kuerzel AS lehrkraft_k, r.schuljahr, r.klasse, r.fach, r.art, r.datum, r.titel, r.teilnehmer, r.created, r.updated, r.status, r.seen, r.signed, CASE WHEN r.signer_id IS NULL THEN \'\' ELSE ' . who_sql('sg') . ' END AS signer, sg.kuerzel AS signer_k, r.rueck, s.name AS fachschaft,
        (SELECT COUNT(*) FROM respizienz_notes n WHERE n.resp_id = r.id) AS notes
        FROM respizienz r JOIN respizienz_keys k ON k.resp_id = r.id AND k.user_id = ? LEFT JOIN fachschaften s ON s.id = r.fachschaft_id
        LEFT JOIN users o ON o.id = r.owner_id LEFT JOIN users sg ON sg.id = r.signer_id ORDER BY COALESCE(r.updated, r.created) DESC');
    $st->execute([$u['id']]); out(['items' => $st->fetchAll()]);
}
case 'resp_get': { // Fachleitung: Paket, Notizen, Empfänger für neue Notizen; peek = ohne „gesehen“ zu setzen (Archiv-Export)
    $u = teacher(); $pdo = db(); $r = resp_for($u, (int)($in['rid'] ?? 0));
    if ($r['status'] === 'eingereicht' && empty($in['peek'])) { $pdo->prepare("UPDATE respizienz SET status = 'gesehen', seen = ? WHERE id = ?")->execute([time(), $r['id']]); $r['status'] = 'gesehen'; $r['seen'] = time(); }
    $st = $pdo->prepare('SELECT u.id, u.kuerzel, u.name, u.pub_key FROM respizienz_keys k JOIN users u ON u.id = k.user_id WHERE k.resp_id = ? AND u.pub_key IS NOT NULL'); $st->execute([$r['id']]);
    $q = $pdo->prepare("SELECT COUNT(*) FROM respizienz r JOIN respizienz_keys k ON k.resp_id = r.id AND k.user_id = ? WHERE r.status = 'eingereicht'"); $q->execute([$u['id']]);
    $pk = []; if (!empty($r['grp'])) { $g = $pdo->prepare('SELECT r.id, r.exam_id, r.datum, r.art, r.klasse, r.status FROM respizienz r JOIN respizienz_keys k ON k.resp_id = r.id AND k.user_id = ? WHERE r.grp = ? ORDER BY r.exam_id = r.grp DESC, r.datum, r.id'); $g->execute([$u['id'], $r['grp']]);
        foreach ($g->fetchAll() as $x) $pk[] = ['id' => (int)$x['id'], 'nach' => (int)$x['exam_id'] !== (int)$r['grp'], 'datum' => $x['datum'], 'art' => $x['art'], 'klasse' => $x['klasse'], 'status' => $x['status']]; }
    out(['item' => $r, 'notes' => resp_notes((int)$r['id'], (int)$u['id'], false), 'fl' => $st->fetchAll(), 'open' => (int)$q->fetchColumn(), 'paket' => count($pk) > 1 ? $pk : []]);
}
case 'resp_note': { // Fachleitung: Notiz (intern oder für die Lehrkraft), optional zugleich Rückfrage oder Abzeichnen
    $u = teacher(); $pdo = db(); $r = resp_for($u, (int)($in['rid'] ?? 0));
    $kind = in_array($in['kind'] ?? '', ['notiz', 'rueckfrage', 'abgezeichnet'], true) ? $in['kind'] : 'notiz';
    $forT = $kind === 'rueckfrage' ? 1 : (!empty($in['for_teacher']) ? 1 : 0);
    $enc = $in['enc'] ?? null;
    if ($enc !== null) { // Empfänger: Fachleitungen dieser Prüfung, bei „für die Lehrkraft“ zusätzlich die Lehrkraft
        if (!is_array($enc) || !$enc) fail('Notiz fehlt');
        $st = $pdo->prepare('SELECT user_id FROM respizienz_keys WHERE resp_id = ?'); $st->execute([$r['id']]); $allowed = array_map('intval', $st->fetchAll(PDO::FETCH_COLUMN));
        if ($forT && $r['owner_id']) $allowed[] = (int)$r['owner_id'];
        foreach ($enc as $uid => $v) { if (!in_array((int)$uid, $allowed, true) || !is_string($v) || strlen($v) > 200_000) fail('Ungültiger Empfänger'); }
        if (!isset($enc[(string)$u['id']]) && !isset($enc[(int)$u['id']])) fail('Die Notiz muss auch für dich verschlüsselt sein');
    } elseif ($kind === 'rueckfrage') fail('Bitte schreib der Lehrkraft, was zu ändern ist.');
    $who = ''; $now = time(); // Verfasser/Abzeichnende: live aus users (author_id, signer_id), keine Kopie
    $pdo->beginTransaction();
    if ($enc !== null) $pdo->prepare('INSERT INTO respizienz_notes (resp_id, author_id, author, created, for_teacher, kind, enc) VALUES (?,?,?,?,?,?,?)')
        ->execute([$r['id'], $u['id'], $who, $now, $forT, $kind, json_encode($enc)]);
    if ($kind === 'rueckfrage') $pdo->prepare("UPDATE respizienz SET status = 'rueckfrage', rueck = ?, signed = NULL, signer_id = NULL, signer = '' WHERE id = ?")->execute([$now, $r['id']]);
    if ($kind === 'abgezeichnet') $pdo->prepare("UPDATE respizienz SET status = 'abgezeichnet', signed = ?, signer_id = ?, signer = ? WHERE id = ?")->execute([$now, $u['id'], $who, $r['id']]);
    $pdo->commit(); out([]);
}
case 'resp_note_delete': { // eigene Notiz löschen (Rückfragen und Abzeichnungen bleiben als Verlauf)
    $u = teacher(); $r = resp_for($u, (int)($in['rid'] ?? 0));
    db()->prepare("DELETE FROM respizienz_notes WHERE id = ? AND resp_id = ? AND author_id = ? AND kind = 'notiz'")->execute([(int)($in['nid'] ?? 0), $r['id'], $u['id']]); out([]);
}
case 'resp_reopen': { // Abzeichnung zurücknehmen
    $u = teacher(); $r = resp_for($u, (int)($in['rid'] ?? 0));
    db()->prepare("UPDATE respizienz SET status = 'gesehen', signed = NULL, signer_id = NULL, signer = '' WHERE id = ?")->execute([$r['id']]); out([]);
}
case 'school_key': { // aktiver Schul-Wiederherstellungsschlüssel (öffentlicher Teil; der private nur mit der Passphrase vom Blatt lesbar) – oder null
    teacher();
    $k = db()->query('SELECT kid, pub, priv_enc, salt, rounds, created FROM school_keys WHERE active = 1 ORDER BY id DESC LIMIT 1')->fetch();
    out(['key' => $k ?: null]);
}
case 'sk_list': { admin();
    out(['keys' => db()->query('SELECT s.id, s.kid, s.created, s.active, u.kuerzel AS von FROM school_keys s LEFT JOIN users u ON u.id = s.created_by ORDER BY s.id DESC')->fetchAll()]);
}
case 'sk_create': { // neuer Schulschlüssel – der bisherige wird inaktiv (ältere Archive brauchen weiterhin ihr altes Blatt)
    $u = admin(); $pdo = db();
    $kid = str($in, 'kid', 40, true); if (!preg_match('~^[0-9A-F]{4}(-[0-9A-F]{4}){3}$~', $kid)) fail('Kennung ungültig');
    $pub = str($in, 'pub', 400, true); $priv = str($in, 'priv_enc', 1000, true); $salt = str($in, 'salt', 64, true); $rounds = (int)($in['rounds'] ?? 0);
    if ($rounds < 100000) fail('Zu wenige Runden');
    $pdo->beginTransaction();
    $pdo->exec('UPDATE school_keys SET active = 0');
    $pdo->prepare('INSERT INTO school_keys (kid, pub, priv_enc, salt, rounds, created, created_by, active) VALUES (?,?,?,?,?,?,?,1)')->execute([$kid, $pub, $priv, $salt, $rounds, time(), $u['id']]);
    $pdo->commit();
    backup_log('Schul-Wiederherstellungsschlüssel ' . $kid . ' angelegt von ' . $u['kuerzel']);
    out([]);
}
case 'exam_get': {
    $u = teacher(); $e = own_exam($u, (int)($in['id'] ?? 0));
    out(['exam' => exam_meta($e) + ['draft_enc' => $e['draft_enc'], 'roster_enc' => $e['roster_enc'], 'ki_enc' => $e['ki_enc'] ?? null]]);
}
case 'exam_student': { // Schülersicht-Vorschau der Lehrkraft: die fertige Schülerfassung (mit dem Prüfungsschlüssel verschlüsselt, den nur sie hat)
    $u = teacher(); $e = own_exam($u, (int)($in['id'] ?? 0));
    if (empty($e['student_enc'])) fail(!empty($e['fertig']) || $e['status'] === 'entwurf' ? 'Bitte die Prüfung zuerst im Editor mit „✓ Fertig“ fertigstellen.' : 'Die Schülerfassung gibt es nur bis zum Ende der Prüfung.');
    out(['student_enc' => $e['student_enc']]);
}
case 'exam_ki': { // Eingaben des KI-Dialogs zu dieser Prüfung (mit dem persönlichen Schlüssel verschlüsselt) – für eine spätere Nachholprüfung
    $u = teacher(); $e = own_exam($u, (int)($in['id'] ?? 0));
    db()->prepare('UPDATE exams SET ki_enc = ? WHERE id = ?')->execute([str($in, 'ki_enc', 400_000, true), $e['id']]); out(['ok' => true]);
}
case 'exam_save': { // Rahmenbedingungen anlegen oder ändern
    $u = teacher(); $pdo = db(); $id = (int)($in['id'] ?? 0);
    $klasse = str($in, 'klasse', 20, true); $datum = str($in, 'datum', 10, true);
    if (!preg_match('~^\d{4}-\d{2}-\d{2}$~', $datum)) fail('Datum ungültig');
    $art = str($in, 'art', 30, true); if (!in_array($art, ARTEN, true)) fail('Art ungültig');
    $cid0 = (int)($in['class_id'] ?? 0); $cc = $cid0 ? own_class($u, $cid0) : null; // gewählte Klasse: Name und Fach kommen aus ihr
    if ($cc) { $klasse = $cc['name']; if ($cc['fach_id']) $in['fach_id'] = (int)$cc['fach_id']; }
    $fid = (int)($in['fach_id'] ?? 0); $st = $pdo->prepare('SELECT name FROM faecher WHERE id = ?'); $st->execute([$fid]); $fach = $st->fetchColumn(); if (!$fach) fail('Fach ungültig');
    $skala = ($in['skala'] ?? '') === 'punkte' ? 'punkte' : 'noten';
    $v = [$klasse, $fid, $fach, $datum, $art, max(0, min(200, (int)($in['erwartet'] ?? 0))), max(0, min(600, (int)($in['dauer'] ?? 0))), !empty($in['pin_on']) ? 1 : 0, !empty($in['pp_on']) ? 1 : 0, $skala, schuljahr($datum), time()];
    $cid = (int)($in['class_id'] ?? 0); if ($cid) own_class($u, $cid);
    if ($id) { own_exam($u, $id); $pdo->prepare('UPDATE exams SET klasse=?, fach_id=?, fach=?, datum=?, art=?, erwartet=?, dauer=?, pin_on=?, pp_on=?, skala=?, schuljahr=?, updated=? WHERE id=?')->execute([...$v, $id]); }
    else { $nach = (int)($in['nach_of'] ?? 0); if ($nach) own_exam($u, $nach); // Nachholprüfung: nur zu einer eigenen Prüfung
        $pdo->prepare('INSERT INTO exams (klasse, fach_id, fach, datum, art, erwartet, dauer, pin_on, pp_on, skala, schuljahr, updated, owner_id, created, nach_of) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)')->execute([...$v, $u['id'], time(), $nach ?: null]); $id = (int)$pdo->lastInsertId(); }
    // Klasse: ausdrücklich gewählt, sonst die Klasse mit gleichem Namen und Fach (passt die bisherige nicht mehr, neu zuordnen)
    $e = own_exam($u, $id);
    if (!$cid) {
        $cur = $e['class_id'] ? db()->query('SELECT * FROM classes WHERE id = ' . (int)$e['class_id'])->fetch() : null;
        $fits = $cur && $cur['schuljahr'] === $e['schuljahr'] && mb_strtolower(trim($cur['name'])) === mb_strtolower(trim($klasse)) && (!$cur['fach_id'] || (int)$cur['fach_id'] === $fid);
        $cid = $fits ? (int)$cur['id'] : 0;
    }
    $pdo->prepare('UPDATE exams SET class_id = ? WHERE id = ?')->execute([$cid ?: null, $id]);
    if (!$cid) { ensure_classes($u, $id); $cid = (int)own_exam($u, $id)['class_id']; $e = own_exam($u, $id); }
    if ($cid && !$e['roster_enc']) { // Namensliste der Klasse übernehmen (beides für dieselbe Lehrkraft verschlüsselt)
        $c = own_class($u, $cid);
        if ($c['roster_enc']) $pdo->prepare('UPDATE exams SET roster_enc = ?, roster_n = ?, erwartet = CASE WHEN erwartet = 0 THEN ? ELSE erwartet END WHERE id = ?')->execute([$c['roster_enc'], $c['roster_n'], $c['roster_n'], $id]);
    }
    out(['exam' => exam_meta(own_exam($u, $id))]);
}
/* ---------- Klassen: Lerngruppen der Lehrkraft (Name im Klartext wie bei Prüfungen, Namensliste verschlüsselt) ---------- */
case 'cl_list': {
    $u = teacher(); $sj = str($in, 'schuljahr', 9); ensure_classes($u);
    $st = db()->prepare('SELECT * FROM classes WHERE owner_id = ? AND kind <> \'sol\'' . ($sj ? ' AND schuljahr = ?' : '') . ' ORDER BY name'); $st->execute($sj ? [$u['id'], $sj] : [$u['id']]);
    out(['classes' => array_map('class_meta', $st->fetchAll())]);
}
case 'cl_get': { // Klasse mit Namensliste und ihren Prüfungen (mit verschlüsselter Notenübersicht)
    $u = teacher(); $c = own_class($u, (int)($in['id'] ?? 0));
    $st = db()->prepare('SELECT * FROM exams WHERE class_id = ? AND owner_id = ? ORDER BY datum, id'); $st->execute([$c['id'], $u['id']]);
    $d = db()->prepare('SELECT data_enc, n, created, updated FROM drops WHERE class_id = ?'); $d->execute([$c['id']]); $d = $d->fetch() ?: null;
    out(['class' => class_meta($c), 'roster_enc' => $c['roster_enc'], 'marks_enc' => $c['marks_enc'], 'marks_rev' => (int)$c['marks_rev'],
        'drop' => $d ? ['data_enc' => $d['data_enc'], 'n' => (int)$d['n'], 'created' => (int)$d['created'], 'updated' => $d['updated'] ? (int)$d['updated'] : null] : null, 'exams' => array_map(fn($e) => exam_meta($e) + ['notes_enc' => $e['notes_enc']], $st->fetchAll())]);
}
case 'cl_hide': { // Kurs aus- oder einblenden (nur die Übersichten „Prüfungen“ und „Unterricht“; Daten bleiben)
    $u = teacher(); $c = own_class($u, (int)($in['id'] ?? 0));
    db()->prepare('UPDATE classes SET hidden = ? WHERE id = ?')->execute([!empty($in['hidden']) ? 1 : 0, $c['id']]); out(['ok' => true]);
}
case 'cl_roster': { // nur die Namensliste eines Kurses ersetzen (z. B. Testschüler für die pathfinder-Vorschau anlegen) – verschlüsselt mit dem persönlichen Schlüssel
    $u = teacher(); $c = own_class($u, (int)($in['id'] ?? 0)); $r = blob($in, 'roster_enc', 600_000); if ($r === null) fail('Namensliste fehlt');
    db()->prepare('UPDATE classes SET roster_enc = ?, roster_n = ?, updated = ? WHERE id = ?')->execute([$r, max(0, min(200, (int)($in['roster_n'] ?? 0))), time(), $c['id']]);
    out(['ok' => true]);
}
case 'cl_save': { // Klasse: Name, Fach, Namensliste, Gewichtung, Oberstufenkurs
    $u = teacher(); $pdo = db(); $id = (int)($in['id'] ?? 0);
    $name = str($in, 'name', 20, true); $fid = (int)($in['fach_id'] ?? 0); $fach = '';
    if ($fid) { $st = $pdo->prepare('SELECT name FROM faecher WHERE id = ?'); $st->execute([$fid]); $fach = (string)$st->fetchColumn(); if ($fach === '') $fid = 0; }
    $roster = blob($in, 'roster_enc', 600_000); $n = max(0, min(200, (int)($in['roster_n'] ?? 0))); $gw = max(1, min(4, (int)($in['gewicht'] ?? 2))); $now = time();
    if ($id) {
        $c = own_class($u, $id); $ob = array_key_exists('oberstufe', $in) ? (!empty($in['oberstufe']) ? 1 : 0) : (int)$c['oberstufe'];
        $pdo->prepare('UPDATE classes SET name = ?, fach_id = ?, fach = ?, roster_enc = COALESCE(?, roster_enc), roster_n = ?, gewicht = ?, oberstufe = ?, updated = ? WHERE id = ?')
            ->execute([$name, $fid ?: null, $fach, $roster, $roster !== null ? $n : (int)$c['roster_n'], $gw, $ob, $now, $id]);
        if (array_key_exists('leih', $in)) $pdo->prepare('UPDATE classes SET leih = ? WHERE id = ?')->execute([!empty($in['leih']) ? 1 : 0, $id]); // Leih-iPads
        if (array_key_exists('link_enc', $in)) { // Link zum Kurs der Lernplattform: nur verschlüsselt (Klassenschlüssel); leer = entfernen
            if (!empty($in['ukey_enc']) && empty($c['ukey_enc'])) $pdo->prepare('UPDATE classes SET ukey_enc = ? WHERE id = ? AND ukey_enc IS NULL')->execute([str($in, 'ukey_enc', 4000), $id]);
            $pdo->prepare('UPDATE classes SET link_enc = ? WHERE id = ?')->execute([str($in, 'link_enc', 4000) ?: null, $id]); }
    } else {
        $sj = str($in, 'schuljahr', 9) ?: schuljahr();
        $pdo->prepare('INSERT INTO classes (owner_id, schuljahr, name, fach_id, fach, roster_enc, roster_n, gewicht, oberstufe, created, updated, ukey_enc, link_enc) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)')
            ->execute([$u['id'], $sj, $name, $fid ?: null, $fach, $roster, $n, $gw, !empty($in['oberstufe']) ? 1 : 0, $now, $now, str($in, 'ukey_enc', 4000) ?: null, str($in, 'link_enc', 4000) ?: null]);
        $id = (int)$pdo->lastInsertId();
        if (!empty($in['leih'])) $pdo->prepare('UPDATE classes SET leih = 1 WHERE id = ?')->execute([$id]); // Leih-iPads
        // vorhandene Prüfungen dieser Klasse (gleicher Name, gleiches Schuljahr, gleiches Fach falls angegeben) gehören dazu
        $pdo->prepare('UPDATE exams SET class_id = ? WHERE owner_id = ? AND class_id IS NULL AND schuljahr = ? AND klasse = ? COLLATE NOCASE' . ($fid ? ' AND fach_id = ?' : ''))
            ->execute($fid ? [$id, $u['id'], $sj, $name, $fid] : [$id, $u['id'], $sj, $name]);
    }
    if (is_array($in['lz_cfg'] ?? null)) $pdo->prepare('UPDATE classes SET lz_cfg = ? WHERE id = ?')->execute([json_encode(lzcfg_in($in['lz_cfg'], true)), $id]); // Vorgaben für Lernzeiten (erweiterte Einstellungen)
    out(['class' => class_meta(own_class($u, $id))]);
}
case 'cl_overview': { // Modul „Klassen“: alle Klassen des Schuljahres mit Prüfungen, Unterrichtseinheiten und Coachings
    $u = teacher(); $sj = str($in, 'schuljahr', 9) ?: schuljahr(); ensure_classes($u); $pdo = db();
    $st = $pdo->prepare('SELECT * FROM classes WHERE owner_id = ? AND kind <> \'sol\' AND schuljahr = ? ORDER BY name COLLATE NOCASE, fach'); $st->execute([$u['id'], $sj]); $C = $st->fetchAll();
    $ids = array_map(fn($c) => (int)$c['id'], $C) ?: [0]; $in_ = implode(',', $ids);
    $E = $pdo->query("SELECT id, class_id, art, datum, titel, status, fach FROM exams WHERE owner_id = " . (int)$u['id'] . " AND class_id IN ($in_) ORDER BY datum, id")->fetchAll();
    $N = $pdo->query("SELECT id, class_id, title, form, status, started FROM units WHERE class_id IN ($in_) ORDER BY started DESC")->fetchAll();
    $P = $pdo->query("SELECT class_id, COUNT(DISTINCT sid) AS n FROM ucouplings WHERE class_id IN ($in_) AND token_hash IS NOT NULL AND revoked = 0 GROUP BY class_id")->fetchAll(PDO::FETCH_KEY_PAIR);
    $st = $pdo->prepare('SELECT c.* FROM coachings c WHERE (c.owner_id = ? OR EXISTS (SELECT 1 FROM coaching_members m WHERE m.coaching_id = c.id AND m.user_id = ?)) AND c.schuljahr = ? ORDER BY c.klasse, c.created'); $st->execute([$u['id'], $u['id'], $sj]);
    $SOL = []; // je Kurs der nächste laufende SOL-Auftrag: erledigt / Kinder
    foreach ($pdo->query("SELECT t.id, t.kurs_id, t.targets, t.due FROM sol_tasks t WHERE t.author_id = " . (int)$u['id'] . " AND t.kurs_id IN ($in_) AND t.due > " . time() . " ORDER BY t.due DESC") as $t) {
        $tg = json_decode($t['targets'], true) ?: []; $d = $pdo->query("SELECT sid FROM sol_status WHERE task_id = " . (int)$t['id'] . " AND state = 'erledigt'")->fetchAll(PDO::FETCH_COLUMN);
        $SOL[$t['kurs_id']] = ['done' => count(array_intersect($tg, $d)), 'n' => count($tg), 'due' => (int)$t['due']];
    }
    out(['schuljahr' => $sj, 'classes' => array_map(fn($c) => class_meta($c) + ['paired' => (int)($P[$c['id']] ?? 0), 'sol' => $SOL[$c['id']] ?? null], $C),
        'exams' => array_map(fn($e) => ['id' => (int)$e['id'], 'class_id' => (int)$e['class_id'], 'art' => $e['art'], 'datum' => $e['datum'], 'titel' => $e['titel'], 'status' => $e['status'], 'fach' => $e['fach']], $E),
        'units' => array_map(fn($n) => ['id' => (int)$n['id'], 'class_id' => (int)$n['class_id'], 'title' => $n['title'], 'form' => $n['form'], 'status' => $n['status'], 'started' => (int)$n['started']], $N),
        'coachings' => array_map(fn($c) => ['id' => (int)$c['id'], 'klasse' => $c['klasse'], 'titel' => $c['titel'], 'class_id' => !empty($c['class_id']) ? (int)$c['class_id'] : null, 'roster_n' => (int)$c['roster_n'], 'open' => (bool)$c['open']], $st->fetchAll())]);
}
case 'cl_marks': { // eigene Noten der Klasse speichern; hat ein anderes Gerät inzwischen gespeichert, holt der Browser den neuen Stand und wendet seine Änderung erneut an
    $u = teacher(); $c = own_class($u, (int)($in['id'] ?? 0)); $m = blob($in, 'marks_enc', 2_000_000); if ($m === null) fail('Noten fehlen');
    $st = db()->prepare('UPDATE classes SET marks_enc = ?, marks_rev = marks_rev + 1, updated = ? WHERE id = ? AND marks_rev = ?'); $st->execute([$m, time(), $c['id'], (int)($in['rev'] ?? 0)]);
    if (!$st->rowCount()) { $c = own_class($u, $c['id']); out(['conflict' => true, 'marks_enc' => $c['marks_enc'], 'marks_rev' => (int)$c['marks_rev']]); }
    out(['rev' => (int)$c['marks_rev'] + 1]);
}
case 'cl_drop_new': { // PlanPad verbinden: neuer Token (nur einmal sichtbar); ein alter verliert seine Gültigkeit
    $u = teacher(); $c = own_class($u, (int)($in['id'] ?? 0));
    $t = rtrim(strtr(base64_encode(random_bytes(24)), '+/', '-_'), '=');
    db()->prepare('DELETE FROM drops WHERE class_id = ?')->execute([$c['id']]);
    db()->prepare('INSERT INTO drops (owner_id, class_id, token_hash, created) VALUES (?,?,?,?)')->execute([$u['id'], $c['id'], hash('sha256', $t), time()]);
    out(['token' => $t]);
}
case 'cl_drop_del': { $u = teacher(); $c = own_class($u, (int)($in['id'] ?? 0)); db()->prepare('DELETE FROM drops WHERE class_id = ?')->execute([$c['id']]); out([]); }
case 'cl_delete': { // nur leere Klassen: solange es Prüfungen gibt, gehört die Klasse dazu
    $u = teacher(); $c = own_class($u, (int)($in['id'] ?? 0));
    $n = db()->prepare('SELECT COUNT(*) FROM exams WHERE class_id = ?'); $n->execute([$c['id']]); $n = (int)$n->fetchColumn();
    if ($n) fail("Die Klasse enthält noch $n Prüfung" . ($n === 1 ? '' : 'en') . ' – lösche sie zuerst oder ordne sie einer anderen Klasse zu.', 409);
    db()->prepare('DELETE FROM classes WHERE id = ?')->execute([$c['id']]); out([]);
}
case 'exam_draft': { // Inhalt aus pathfinder: Entwurf (verschlüsselt), beim Fertigstellen auch Lösungsschlüssel und Schülerfassung
    $u = teacher(); $e = own_exam($u, (int)($in['id'] ?? 0));
    if ($e['status'] !== 'entwurf') fail('Die Prüfung wurde schon gestartet und lässt sich nicht mehr ändern', 409);
    $draft = blob($in, 'draft_enc'); if ($draft === null) fail('Inhalt fehlt');
    $f = ['draft_enc = ?', 'titel = ?', 'aufgaben = ?', 'punkte = ?', 'updated = ?'];
    $v = [$draft, str($in, 'titel', 200), max(0, (int)($in['aufgaben'] ?? 0)), max(0, (float)($in['punkte'] ?? 0)), time()];
    if (!empty($in['fertig'])) {
        $key = blob($in, 'key_enc', 40_000_000); $stud = blob($in, 'student_enc', 40_000_000); // mit probe-Apps (bis 12 MB je App)
        if (!$key || !$stud) fail(isset($in['student_doc']) ? 'probe wurde aktualisiert – bitte die Seite neu laden.' : 'Lösungsschlüssel oder Schülerfassung fehlt');
        if (!$e['skey_enc']) fail('Prüfungsschlüssel fehlt – bitte die Seite neu laden.');
        array_push($f, 'key_enc = ?', 'student_enc = ?', 'student_doc = NULL', 'fertig = 1'); array_push($v, $key, $stud);
    } else { $f[] = 'fertig = 0'; }
    db()->prepare('UPDATE exams SET ' . implode(', ', $f) . ' WHERE id = ?')->execute([...$v, $e['id']]);
    out(['exam' => exam_meta(own_exam($u, (int)$e['id']))]);
}
case 'exam_skey': { // Prüfungsschlüssel einmalig hinterlegen (verschlüsselt für die Lehrkraft); ein schon vorhandener bleibt – gedruckte QR-Codes enthalten ihn
    $u = teacher(); $e = own_exam($u, (int)($in['id'] ?? 0));
    $k = blob($in, 'skey_enc', 4000); if (!$k) fail('Schlüssel fehlt');
    db()->prepare('UPDATE exams SET skey_enc = ? WHERE id = ? AND skey_enc IS NULL')->execute([$k, $e['id']]);
    out(['exam' => exam_meta(own_exam($u, (int)$e['id']))]);
}
case 'exam_roster': { // Klassenliste (Vor- und Nachnamen) – verschlüsselt
    $u = teacher(); $e = own_exam($u, (int)($in['id'] ?? 0));
    $r = blob($in, 'roster_enc', 2_000_000); $n = max(0, min(500, (int)($in['roster_n'] ?? 0)));
    db()->prepare('UPDATE exams SET roster_enc = ?, roster_n = ?, erwartet = CASE WHEN ? > 0 THEN ? ELSE erwartet END, updated = ? WHERE id = ?')->execute([$r, $r ? $n : 0, $n, $n, time(), $e['id']]);
    out(['exam' => exam_meta(own_exam($u, (int)$e['id']))]);
}
case 'exam_pqr': { // Persönliche QR-Codes an/aus (nur vor dem Start); an: Prüfungscode schon jetzt vergeben, er steht in den gedruckten QR-Codes
    $u = teacher(); $e = own_exam($u, (int)($in['id'] ?? 0));
    if ($e['status'] !== 'entwurf') fail('Die Prüfung wurde schon gestartet.', 409);
    $on = !empty($in['on']) ? 1 : 0;
    db()->prepare('UPDATE exams SET pqr = ?, updated = ? WHERE id = ?')->execute([$on, time(), $e['id']]);
    if ($on && !$e['code']) db()->prepare('UPDATE exams SET code = ? WHERE id = ? AND code IS NULL')->execute([new_code(), $e['id']]);
    out(['exam' => exam_meta(own_exam($u, (int)$e['id']))]);
}
case 'exam_delete': { // endgültig: Inhalt, Abgaben, Bewertung, Ergebnisseiten, Kommentare (Respizienz-Fassung der Fachleitung bleibt)
    $u = teacher(); $e = own_exam($u, (int)($in['id'] ?? 0));
    if (in_array($e['status'], ['offen', 'geschlossen'], true)) fail('Die Prüfung läuft noch – bitte zuerst beenden.', 409);
    $pdo = db(); $pdo->exec('PRAGMA secure_delete = ON'); // gelöschte Daten in der Datei mit Nullen überschreiben
    $pdo->prepare('DELETE FROM exams WHERE id = ?')->execute([$e['id']]);
    try { $pdo->exec('PRAGMA wal_checkpoint(TRUNCATE)'); } catch (Throwable $x) { }
    out([]);
}
/* ---------- Schüler: ohne Konto, mit Prüfungscode und Gerätetoken ---------- */
/* ---------- Coaching ----------
   Schüler füllen vor dem Coachinggespräch einen Fragebogen aus (persönlicher QR-Code). Name und Antworten verschlüsselt ihr
   iPad für die Klassleitung; die Gesprächsnotizen verschlüsselt der Browser der Lehrkraft für sie selbst. Der Server sieht nur
   Klasse, Titel, Vorlagen und Zähler. Die Schulberatung bekommt nur Zahlen ohne Namen (für sie verschlüsselt). */
case 'c_list': {
    $u = teacher(); $sj = str($in, 'schuljahr', 9);
    $st = db()->prepare('SELECT c.* FROM coachings c WHERE (c.owner_id = ? OR EXISTS (SELECT 1 FROM coaching_members m WHERE m.coaching_id = c.id AND m.user_id = ?))' . ($sj ? ' AND c.schuljahr = ?' : '') . ' ORDER BY c.klasse, c.created');
    $st->execute($sj ? [$u['id'], $u['id'], $sj] : [$u['id'], $u['id']]);
    out(['coachings' => array_map(fn($c) => c_meta($c, $u), $st->fetchAll())]);
}
case 'c_save': { // anlegen oder ändern (Titel, Vorlagen, Klassenliste)
    $u = teacher(); if (!$u['pub_key']) fail('Kein Schlüssel');
    $id = (int)($in['id'] ?? 0); $klasse = str($in, 'klasse', 20, true); $titel = str($in, 'titel', 120);
    $vor = str($in, 'vorlage', 12, true); $gb = str($in, 'gbogen', 12, true);
    $roster = blob($in, 'roster_enc', 400_000); $n = max(0, min(200, (int)($in['roster_n'] ?? 0)));
    $tids = array_values(array_filter((array)($in['tids'] ?? []), fn($t) => is_string($t) && hexok($t)));
    if (count($tids) > 200) fail('Zu viele Schüler');
    $now = time(); $pdo = db();
    if ($id) {
        $c = own_coaching($u, $id);
        // Schulvorlage: Kopie nur beim Wechsel neu ziehen – spätere Änderungen der Schulberatung verändern laufende Coachings nicht
        $rs = $vor === $c['vorlage'] ? $c['rspec'] : c_tpl($u, $vor, 'reflexion'); $gs = $gb === $c['gbogen'] ? $c['gspec'] : c_tpl($u, $gb, 'gespraech');
        $pdo->prepare('UPDATE coachings SET klasse = ?, titel = ?, vorlage = ?, gbogen = ?, rspec = ?, gspec = ?, roster_enc = COALESCE(?, roster_enc), roster_n = ?, tids = ?, updated = ? WHERE id = ?')
            ->execute([$klasse, $titel, $vor, $gb, $rs, $gs, $roster, $roster !== null ? $n : (int)$c['roster_n'], $roster !== null ? json_encode($tids) : $c['tids'], $now, $id]);
    } else {
        $pk = str($in, 'pub_key', 200); $ke = blob($in, 'key_enc', 20_000); // Coaching-Schlüssel (öffentlich) und der private, für die Anlegende verschlüsselt
        $pdo->prepare('INSERT INTO coachings (owner_id, schuljahr, klasse, titel, vorlage, gbogen, rspec, gspec, code, roster_enc, roster_n, tids, pub_key, created, updated) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
            ->execute([$u['id'], schuljahr(), $klasse, $titel, $vor, $gb, c_tpl($u, $vor, 'reflexion'), c_tpl($u, $gb, 'gespraech'), new_ccode(), $roster, $n, json_encode($tids), $pk && $ke ? $pk : null, $now, $now]);
        $id = (int)$pdo->lastInsertId();
        if ($pk && $ke) $pdo->prepare('INSERT INTO coaching_members (coaching_id, user_id, key_enc, added) VALUES (?,?,?,?)')->execute([$id, $u['id'], $ke, $now]);
    }
    if (array_key_exists('class_id', $in)) { $cid = (int)$in['class_id']; if ($cid) own_class($u, $cid); db()->prepare('UPDATE coachings SET class_id = ? WHERE id = ?')->execute([$cid ?: null, $id]); }
    out(['coaching' => c_meta(own_coaching($u, $id))]);
}
case 'c_get': { // alles zu einem Coaching (verschlüsselt): Fragebögen aller Kinder, eigene Notizen, Coaches, Zuteilung, Anfragen
    $u = teacher(); $c = member_coaching($u, (int)($in['id'] ?? 0)); $cid = (int)$c['id']; $pdo = db();
    $s = $pdo->prepare('SELECT tid, identity_enc, answers_enc, at, n FROM coaching_subs WHERE coaching_id = ? ORDER BY at'); $s->execute([$cid]);
    $n = $pdo->prepare('SELECT id, tid, author_id, valid, note_enc, done, updated FROM coaching_notes WHERE coaching_id = ? AND owner_id = ?'); $n->execute([$cid, $u['id']]);
    $m = $pdo->prepare('SELECT u.id, u.kuerzel, u.name, u.pub_key FROM coaching_members m JOIN users u ON u.id = m.user_id WHERE m.coaching_id = ? ORDER BY (u.id <> ?), u.kuerzel'); $m->execute([$cid, $c['owner_id']]);
    $a = $pdo->prepare('SELECT tid, user_id FROM coaching_assign WHERE coaching_id = ?'); $a->execute([$cid]);
    $h = $pdo->prepare('SELECT tid, owner_id, MAX(done) AS done FROM coaching_notes WHERE coaching_id = ? AND valid = 1 GROUP BY tid, owner_id'); $h->execute([$cid]);
    $q = $pdo->prepare("SELECT id, tid, from_id, to_id, status, notes, created, decided FROM coaching_requests WHERE coaching_id = ? AND (status = 'offen' OR decided > ?) ORDER BY id"); $q->execute([$cid, time() - 14 * 86400]);
    out(['coaching' => c_meta($c, $u) + ['role' => $c['role']], 'key_enc' => $c['my_key'], 'roster_enc' => $c['roster_enc'], 'subs' => $s->fetchAll(),
        'notes' => array_map(fn($r) => ['id' => (int)$r['id'], 'tid' => $r['tid'], 'author_id' => $r['author_id'] ? (int)$r['author_id'] : null, 'valid' => (bool)$r['valid'], 'note_enc' => $r['note_enc'], 'done' => (int)$r['done'], 'updated' => (int)$r['updated']], $n->fetchAll()),
        'members' => array_map(fn($r) => ['id' => (int)$r['id'], 'kuerzel' => $r['kuerzel'], 'name' => $r['name'] ?: $r['kuerzel'], 'pub_key' => $r['pub_key'], 'owner' => (int)$r['id'] === (int)$c['owner_id']], $m->fetchAll()),
        'assign' => (object)array_map('intval', $a->fetchAll(PDO::FETCH_KEY_PAIR)),
        'has_notes' => array_map(fn($r) => ['tid' => $r['tid'], 'user_id' => (int)$r['owner_id'], 'done' => (bool)$r['done']], $h->fetchAll()),
        'requests' => array_map(fn($r) => ['id' => (int)$r['id'], 'tid' => $r['tid'], 'from_id' => (int)$r['from_id'], 'to_id' => (int)$r['to_id'], 'status' => $r['status'], 'notes' => (bool)$r['notes'], 'created' => (int)$r['created'], 'decided' => $r['decided'] ? (int)$r['decided'] : null], $q->fetchAll())]);
}
case 'c_rekey': { // bisheriges Coaching teilbar machen: Klassenliste und Fragebögen mit einem eigenen Coaching-Schlüssel neu verschlüsseln
    $u = teacher(); $c = own_coaching($u, (int)($in['id'] ?? 0)); if ($c['pub_key']) fail('Das Coaching hat schon einen eigenen Schlüssel.', 409);
    $pk = str($in, 'pub_key', 200, true); $ke = blob($in, 'key_enc', 20_000); $ro = blob($in, 'roster_enc', 400_000); if (!$ke || !$ro) fail('Daten fehlen');
    $pdo = db(); $pdo->exec('BEGIN IMMEDIATE');
    $up = $pdo->prepare('UPDATE coaching_subs SET identity_enc = ?, answers_enc = ? WHERE coaching_id = ? AND tid = ?');
    foreach ((array)($in['subs'] ?? []) as $s) { if (!hexok((string)($s['tid'] ?? ''))) continue; $up->execute([blob($s, 'identity_enc', 20_000), blob($s, 'answers_enc', 300_000), $c['id'], $s['tid']]); }
    $left = $pdo->prepare('SELECT COUNT(*) FROM coaching_subs WHERE coaching_id = ?'); $left->execute([$c['id']]);
    if ((int)$left->fetchColumn() !== count((array)($in['subs'] ?? []))) { $pdo->exec('ROLLBACK'); fail('Inzwischen ist ein neuer Fragebogen angekommen – bitte noch einmal versuchen.', 409); }
    $pdo->prepare('UPDATE coachings SET pub_key = ?, roster_enc = ?, updated = ? WHERE id = ?')->execute([$pk, $ro, time(), $c['id']]);
    $pdo->prepare('INSERT INTO coaching_members (coaching_id, user_id, key_enc, added) VALUES (?,?,?,?) ON CONFLICT(coaching_id, user_id) DO UPDATE SET key_enc = excluded.key_enc')->execute([$c['id'], $u['id'], $ke, time()]);
    $pdo->exec('COMMIT'); out([]);
}
case 'c_members': { // Coaches festlegen (nur die Anlegende): [{user_id, key_enc}] – entfernte Coaches geben ihre Kinder an die Anlegende zurück
    $u = teacher(); $c = own_coaching($u, (int)($in['id'] ?? 0)); if (!$c['pub_key']) fail('Das Coaching hat noch keinen eigenen Schlüssel.', 409);
    $pdo = db(); $now = time(); $want = [];
    foreach ((array)($in['members'] ?? []) as $m) { $id = (int)($m['user_id'] ?? 0); if ($id && $id !== (int)$u['id']) $want[$id] = $m['key_enc'] ?? null; }
    if (count($want) > 8) fail('Höchstens 8 weitere Coaches');
    $pdo->exec('BEGIN IMMEDIATE');
    $cur = $pdo->prepare('SELECT user_id FROM coaching_members WHERE coaching_id = ? AND user_id <> ?'); $cur->execute([$c['id'], $u['id']]);
    foreach ($cur->fetchAll(PDO::FETCH_COLUMN) as $old) { $old = (int)$old; if (isset($want[$old])) continue;
        $k = $pdo->prepare('SELECT COUNT(*) FROM coaching_notes WHERE coaching_id = ? AND owner_id = ? AND valid = 1'); $k->execute([$c['id'], $old]);
        if ((int)$k->fetchColumn()) { $pdo->exec('ROLLBACK'); $nm = user($old); fail(($nm['name'] ?: $nm['kuerzel']) . ' hat schon Gesprächsnotizen – übernimm zuerst die Kinder (Anfrage), dann kannst du entfernen.', 409); }
        $pdo->prepare('DELETE FROM coaching_members WHERE coaching_id = ? AND user_id = ?')->execute([$c['id'], $old]);
        $pdo->prepare('DELETE FROM coaching_assign WHERE coaching_id = ? AND user_id = ?')->execute([$c['id'], $old]);
        $pdo->prepare('DELETE FROM coaching_requests WHERE coaching_id = ? AND (from_id = ? OR to_id = ?)')->execute([$c['id'], $old, $old]); }
    foreach ($want as $id => $ke) {
        $x = $pdo->prepare('SELECT 1 FROM coaching_members WHERE coaching_id = ? AND user_id = ?'); $x->execute([$c['id'], $id]); if ($x->fetchColumn()) continue;
        $v = user($id); if (!$v || $v['is_demo'] || !$v['pub_key'] || !is_string($ke) || strlen($ke) > 20_000) { $pdo->exec('ROLLBACK'); fail('Kollegin/Kollege ungültig'); }
        $pdo->prepare('INSERT INTO coaching_members (coaching_id, user_id, key_enc, added) VALUES (?,?,?,?)')->execute([$c['id'], $id, $ke, $now]); }
    $pdo->exec('COMMIT'); out([]);
}
case 'c_assign': { // Zuteilung durch die Anlegende (Würfeln oder von Hand) – nur für Kinder, zu denen ihr Coach noch keine Notizen hat
    $u = teacher(); $c = own_coaching($u, (int)($in['id'] ?? 0)); $cid = (int)$c['id']; $pdo = db();
    $mem = $pdo->prepare('SELECT user_id FROM coaching_members WHERE coaching_id = ?'); $mem->execute([$cid]); $M = array_map('intval', $mem->fetchAll(PDO::FETCH_COLUMN)); $M[] = (int)$c['owner_id'];
    $tids = json_decode($c['tids'], true) ?: []; $skip = 0; $pdo->exec('BEGIN IMMEDIATE');
    foreach ((array)($in['assign'] ?? []) as $tid => $uid) {
        $uid = (int)$uid; if (!hexok((string)$tid) || !in_array($tid, $tids, true) || !in_array($uid, $M, true)) continue;
        $cur = c_coach_of($c, $tid);
        if ($cur === $uid) { $pdo->prepare('INSERT OR IGNORE INTO coaching_assign (coaching_id, tid, user_id) VALUES (?,?,?)')->execute([$cid, $tid, $uid]); continue; } // Zuteilung gilt als gespeichert (Würfeln danach gesperrt)
        $k = $pdo->prepare('SELECT COUNT(*) FROM coaching_notes WHERE coaching_id = ? AND tid = ? AND owner_id = ? AND valid = 1'); $k->execute([$cid, $tid, $cur]);
        if ((int)$k->fetchColumn()) { $skip++; continue; }
        c_assign_to($cid, $tid, $uid);
        $pdo->prepare("DELETE FROM coaching_requests WHERE coaching_id = ? AND tid = ? AND status = 'offen'")->execute([$cid, $tid]);
    }
    $pdo->exec('COMMIT'); out(['skipped' => $skip]);
}
case 'c_request': { // „Mir zuteilen“: Anfrage an den Coach des Kindes (oder zurückziehen)
    $u = teacher(); $c = member_coaching($u, (int)($in['id'] ?? 0)); $cid = (int)$c['id']; $pdo = db();
    if (!empty($in['cancel'])) { $pdo->prepare("DELETE FROM coaching_requests WHERE id = ? AND coaching_id = ? AND from_id = ? AND status = 'offen'")->execute([(int)$in['cancel'], $cid, $u['id']]); out([]); }
    $tid = (string)($in['tid'] ?? ''); if (!hexok($tid) || !in_array($tid, json_decode($c['tids'], true) ?: [], true)) fail('Unbekanntes Kind');
    $to = c_coach_of($c, $tid); if ($to === (int)$u['id']) fail('Das Kind ist dir schon zugeteilt.');
    $x = $pdo->prepare("SELECT 1 FROM coaching_requests WHERE coaching_id = ? AND tid = ? AND status = 'offen'"); $x->execute([$cid, $tid]); if ($x->fetchColumn()) fail('Für dieses Kind gibt es schon eine offene Anfrage.', 409);
    // hat der bisherige Coach noch keine Gesprächsnotizen zu dem Kind, wechselt es sofort (er bekommt nur einen Hinweis); sonst entscheidet er
    $n = $pdo->prepare('SELECT 1 FROM coaching_notes WHERE coaching_id = ? AND tid = ? AND owner_id = ? AND valid = 1'); $n->execute([$cid, $tid, $to]);
    if (!$n->fetchColumn()) {
        $pdo->beginTransaction(); c_assign_to($cid, $tid, (int)$u['id']);
        $pdo->prepare("INSERT INTO coaching_requests (coaching_id, tid, from_id, to_id, status, created, decided) VALUES (?,?,?,?,'direkt',?,?)")->execute([$cid, $tid, $u['id'], $to, time(), time()]);
        $pdo->commit(); out(['direct' => true]);
    }
    $pdo->prepare('INSERT INTO coaching_requests (coaching_id, tid, from_id, to_id, created) VALUES (?,?,?,?,?)')->execute([$cid, $tid, $u['id'], $to, time()]);
    out(['id' => (int)$pdo->lastInsertId()]);
}
case 'c_decide': { // Anfrage annehmen (mit oder ohne Notizen) oder ablehnen – nur der bisherige Coach
    $u = teacher(); $c = member_coaching($u, (int)($in['id'] ?? 0)); $cid = (int)$c['id']; $pdo = db(); $me = (int)$u['id'];
    $st = $pdo->prepare("SELECT * FROM coaching_requests WHERE id = ? AND coaching_id = ? AND to_id = ? AND status = 'offen'"); $st->execute([(int)($in['rid'] ?? 0), $cid, $me]);
    $r = $st->fetch() ?: fail('Anfrage nicht gefunden', 404); $now = time();
    $pdo->exec('BEGIN IMMEDIATE');
    if (empty($in['accept'])) { $pdo->prepare("UPDATE coaching_requests SET status = 'abgelehnt', decided = ? WHERE id = ?")->execute([$now, $r['id']]); $pdo->exec('COMMIT'); out([]); }
    $with = !empty($in['notes']); $from = (int)$r['from_id'];
    if ($with) { // meine Notizen zu diesem Kind gehen an die neue Coachin (für sie neu verschlüsselt), bei mir sind sie danach weg
        foreach ((array)($in['transfer'] ?? []) as $t) {
            $nid = (int)($t['id'] ?? 0); $enc = blob($t, 'note_enc', 400_000); if (!$enc) continue;
            $o = $pdo->prepare('SELECT * FROM coaching_notes WHERE id = ? AND coaching_id = ? AND tid = ? AND owner_id = ?'); $o->execute([$nid, $cid, $r['tid'], $me]); $o = $o->fetch(); if (!$o) continue;
            $pdo->prepare('INSERT INTO coaching_notes (coaching_id, tid, owner_id, author_id, valid, note_enc, done, updated) VALUES (?,?,?,?,1,?,?,?)
                ON CONFLICT(coaching_id, tid, owner_id, author_id) DO UPDATE SET note_enc = excluded.note_enc, done = excluded.done, valid = 1, updated = excluded.updated')
                ->execute([$cid, $r['tid'], $from, $o['author_id'], $enc, $o['done'], $o['updated']]);
            $pdo->prepare('DELETE FROM coaching_notes WHERE id = ?')->execute([$nid]);
        }
    }
    $pdo->prepare('UPDATE coaching_notes SET valid = 0 WHERE coaching_id = ? AND tid = ? AND owner_id = ?')->execute([$cid, $r['tid'], $me]); // was bleibt, gilt nicht mehr
    c_assign_to($cid, $r['tid'], $from);
    $pdo->prepare("UPDATE coaching_requests SET status = 'angenommen', notes = ?, decided = ? WHERE id = ?")->execute([$with ? 1 : 0, $now, $r['id']]);
    $pdo->exec('COMMIT'); out([]);
}
case 'c_open': { $u = teacher(); $c = own_coaching($u, (int)($in['id'] ?? 0)); db()->prepare('UPDATE coachings SET open = ?, updated = ? WHERE id = ?')->execute([!empty($in['open']) ? 1 : 0, time(), $c['id']]); out([]); }
case 'c_note': { // Gesprächsnotiz speichern (verschlüsselt für die Lehrkraft selbst) – nur der Coach des Kindes
    $u = teacher(); $c = member_coaching($u, (int)($in['id'] ?? 0));
    $tid = str($in, 'tid', 64, true); if (!hexok($tid)) fail('Ungültige Kennung');
    $enc = blob($in, 'note_enc', 400_000); if (!$enc) fail('Notiz fehlt');
    if (in_array($tid, json_decode($c['tids'], true) ?: [], true) && c_coach_of($c, $tid) !== (int)$u['id']) fail('Dieses Kind coacht jemand anderes – bitte zuerst übernehmen.', 409);
    db()->prepare('INSERT INTO coaching_notes (coaching_id, tid, owner_id, author_id, valid, note_enc, done, updated) VALUES (?,?,?,?,1,?,?,?)
        ON CONFLICT(coaching_id, tid, owner_id, author_id) DO UPDATE SET note_enc = excluded.note_enc, done = excluded.done, valid = 1, updated = excluded.updated')
        ->execute([$c['id'], $tid, $u['id'], $u['id'], $enc, !empty($in['done']) ? 1 : 0, time()]);
    out(['updated' => time()]);
}
case 'c_delete': { $u = teacher(); $c = own_coaching($u, (int)($in['id'] ?? 0)); db()->prepare('DELETE FROM coachings WHERE id = ?')->execute([$c['id']]); out([]); }
case 'c_exported': { $u = teacher(); foreach ((array)($in['ids'] ?? []) as $i) db()->prepare('UPDATE coachings SET exported = ? WHERE id = ? AND owner_id = ?')->execute([time(), (int)$i, $u['id']]); out([]); }
case 'c_colleagues': { // öffentliche Schlüssel der Kolleg:innen (Übergabe an die nächste Klassleitung)
    $u = teacher(); if ($u['is_demo']) out(['users' => []]);
    out(['users' => db()->query('SELECT id, kuerzel, name, pub_key FROM users WHERE is_demo = 0 AND must_setup = 0 AND pub_key IS NOT NULL AND off_at IS NULL AND id <> ' . (int)$u['id'] . ' ORDER BY kuerzel')->fetchAll()]);
}
case 'c_ho_send': { // Coaching-Übergabe per Klick: verschlüsselt für die Empfängerin (ihr öffentlicher Schlüssel); auf dem Server nur Absender, Empfängerin, Zeitpunkt
    $u = teacher(); if ($u['is_demo']) fail('Im Demo-Modus nicht möglich', 409);
    $to = (int)($in['to'] ?? 0); $r = db()->prepare('SELECT id FROM users WHERE id = ? AND is_demo = 0 AND must_setup = 0 AND pub_key IS NOT NULL AND off_at IS NULL'); $r->execute([$to]);
    if (!$r->fetchColumn() || $to === (int)$u['id']) fail('Diese Lehrkraft gibt es nicht (oder sie hat ihr Konto noch nicht eingerichtet).');
    $enc = str($in, 'data_enc', 3_000_000, true); if (!json_decode($enc)) fail('Ungültige Daten');
    db()->prepare('INSERT INTO c_handover (from_id, to_id, data_enc, created) VALUES (?,?,?,?)')->execute([$u['id'], $to, $enc, time()]);
    out(['id' => (int)db()->lastInsertId()]);
}
case 'c_ho_list': { // Übergaben an mich (wartend) und von mir (noch nicht übernommen)
    $u = teacher();
    $a = db()->prepare('SELECT h.id, h.created, f.kuerzel AS von FROM c_handover h LEFT JOIN users f ON f.id = h.from_id WHERE h.to_id = ? ORDER BY h.created'); $a->execute([$u['id']]);
    $b = db()->prepare('SELECT h.id, h.created, t.kuerzel AS an, t.id AS an_id FROM c_handover h JOIN users t ON t.id = h.to_id WHERE h.from_id = ? ORDER BY h.created'); $b->execute([$u['id']]);
    out(['in' => $a->fetchAll(), 'out' => $b->fetchAll()]);
}
case 'c_ho_get': { $u = teacher(); $r = db()->prepare('SELECT data_enc FROM c_handover WHERE id = ? AND to_id = ?'); $r->execute([(int)($in['id'] ?? 0), $u['id']]); $d = $r->fetchColumn(); if (!$d) fail('Diese Übergabe gibt es nicht mehr.', 404); out(['data_enc' => $d]); }
case 'c_ho_done': { // Empfängerin hat übernommen bzw. Absender zieht zurück: Kopie auf dem Server löschen
    $u = teacher(); $st = db()->prepare('DELETE FROM c_handover WHERE id = ? AND (to_id = ? OR from_id = ?)'); $st->execute([(int)($in['id'] ?? 0), $u['id'], $u['id']]);
    out(['deleted' => $st->rowCount()]);
}
case 'c_berater': { // Schulberatung: Empfänger der anonymisierten Auswertung
    $u = teacher();
    // Demo-Konto: Es ist selbst die Schulberatung (zum Ausprobieren), echte Empfänger sieht es nicht
    if ($u['is_demo']) out(['users' => [['id' => (int)$u['id'], 'kuerzel' => $u['kuerzel'], 'name' => 'Schulberatung (Demo)', 'pub_key' => $u['pub_key']]]]);
    $st = db()->prepare('SELECT id, kuerzel, name, pub_key FROM users WHERE is_berater = 1 AND pub_key IS NOT NULL AND must_setup = 0 AND is_demo = 0 AND off_at IS NULL ORDER BY kuerzel'); $st->execute();
    out(['users' => $st->fetchAll()]);
}
case 'c_report': { // anonymisierte Auswertung (nur Zahlen) an die Schulberatung; erneutes Einreichen ersetzt sie
    $u = teacher(); $c = own_coaching($u, (int)($in['id'] ?? 0));
    $enc = $in['enc'] ?? null; if (!is_array($enc) || !$enc) fail('Keine Empfänger');
    $ok = []; foreach ($enc as $k => $v) { if (!is_string($v) || strlen($v) > 200_000) fail('Daten zu groß'); $ok[(string)(int)$k] = $v; }
    preg_match('~\d+~', $c['klasse'], $m); $jg = (int)($m[0] ?? 0);
    db()->prepare('INSERT INTO coaching_reports (coaching_id, owner_id, lehrkraft, schuljahr, klasse, jgst, vorlage, enc, created) VALUES (?,?,?,?,?,?,?,?,?)
        ON CONFLICT(coaching_id) DO UPDATE SET enc = excluded.enc, created = excluded.created, klasse = excluded.klasse, jgst = excluded.jgst, vorlage = excluded.vorlage')
        ->execute([$c['id'], $u['id'], '', $c['schuljahr'], $c['klasse'], $jg, $c['vorlage'], json_encode($ok), time()]);
    db()->prepare('UPDATE coachings SET reported = ? WHERE id = ?')->execute([time(), $c['id']]);
    out([]);
}
case 'c_reports': { // Schulberatung: alle eingereichten Auswertungen, je mit dem für sie verschlüsselten Teil
    $u = teacher(); if (!$u['is_berater'] && !$u['is_demo']) fail('Nur für die Schulberatung', 403);
    $out = [];
    foreach (db()->query("SELECT r.id, CASE WHEN o.id IS NULL THEN 'ehemaliges Konto' ELSE COALESCE(NULLIF(o.name, ''), o.kuerzel) END AS lehrkraft, o.kuerzel AS lehrkraft_k, r.schuljahr, r.klasse, r.jgst, r.vorlage, r.enc, r.created
        FROM coaching_reports r LEFT JOIN users o ON o.id = r.owner_id ORDER BY r.schuljahr DESC, r.jgst, r.klasse")->fetchAll() as $r) {
        $e = json_decode($r['enc'], true); if (!isset($e[(string)$u['id']])) continue;
        $r['enc'] = $e[(string)$u['id']]; $out[] = $r;
    }
    out(['reports' => $out]);
}
/* ---------- Gespräche: einzelne Gesprächsnotizen ----------
   Der Server sieht nur Schuljahr und Zeitpunkte; mit wem, wann, wo, Thema und Inhalt verschlüsselt der Browser der Lehrkraft
   für sie selbst (wie die Coaching-Notizen). probe löscht nie von selbst. */
case 't_list': {
    $u = teacher(); $st = db()->prepare('SELECT id, schuljahr, enc, exported, created, updated FROM talks WHERE owner_id = ? ORDER BY id'); $st->execute([$u['id']]);
    out(['talks' => array_map(fn($t) => ['id' => (int)$t['id'], 'schuljahr' => $t['schuljahr'], 'enc' => $t['enc'], 'exported' => $t['exported'] ? (int)$t['exported'] : null, 'created' => (int)$t['created'], 'updated' => (int)$t['updated']], $st->fetchAll())]);
}
case 't_save': {
    $u = teacher(); $id = (int)($in['id'] ?? 0); $enc = blob($in, 'enc', 400_000); if (!$enc) fail('Notiz fehlt');
    $now = time(); $sj = schuljahr(preg_match('~^\d{4}-\d{2}-\d{2}$~', (string)($in['datum'] ?? '')) ? $in['datum'] : null);
    if ($id) {
        $st = db()->prepare('UPDATE talks SET enc = ?, schuljahr = ?, updated = ? WHERE id = ? AND owner_id = ?'); $st->execute([$enc, $sj, $now, $id, $u['id']]);
        if (!$st->rowCount()) fail('Gespräch nicht gefunden', 404);
    } else {
        $n = db()->prepare('SELECT COUNT(*) FROM talks WHERE owner_id = ?'); $n->execute([$u['id']]); if ((int)$n->fetchColumn() >= 3000) fail('Zu viele Gesprächsnotizen – bitte alte exportieren und löschen.');
        db()->prepare('INSERT INTO talks (owner_id, schuljahr, enc, created, updated) VALUES (?,?,?,?,?)')->execute([$u['id'], $sj, $enc, $now, $now]); $id = (int)db()->lastInsertId();
    }
    out(['id' => $id, 'updated' => $now, 'schuljahr' => $sj]);
}
case 't_delete': { $u = teacher(); foreach ((array)($in['ids'] ?? []) as $i) db()->prepare('DELETE FROM talks WHERE id = ? AND owner_id = ?')->execute([(int)$i, $u['id']]); out([]); }
case 't_exported': { $u = teacher(); foreach ((array)($in['ids'] ?? []) as $i) db()->prepare('UPDATE talks SET exported = ? WHERE id = ? AND owner_id = ?')->execute([time(), (int)$i, $u['id']]); out([]); }
/* Vorlagen der Schule: Selbstreflexion und Gesprächsbogen, gestaltet von der Schulberatung in pathfinder */
case 'ct_list': { // alle sichtbaren Vorlagen (für die Auswahl beim Anlegen nur freigegebene, für die Schulberatung alle)
    $u = teacher();
    $st = db()->prepare('SELECT t.id, t.kind, t.label, t.active, t.spec, t.updated, t.owner_id, COALESCE(NULLIF(o.name, \'\'), o.kuerzel, \'\') AS von, o.kuerzel AS von_k FROM ctemplates t LEFT JOIN users o ON o.id = t.owner_id
        WHERE ' . ($u['is_demo'] ? 't.owner_id = ?' : 'COALESCE(o.is_demo, 0) = 0 AND ? > 0') . ' ORDER BY t.kind DESC, t.label');
    $st->execute([$u['id']]);
    out(['templates' => array_map(fn($t) => ['id' => (int)$t['id'], 'kind' => $t['kind'], 'label' => $t['label'], 'active' => (bool)$t['active'], 'spec' => json_decode($t['spec'], true),
        'updated' => (int)$t['updated'], 'von' => $t['von'], 'von_k' => $t['von_k'], 'mine' => (int)$t['owner_id'] === (int)$u['id']], $st->fetchAll()), 'cfg' => ct_cfg($u), 'editor' => (bool)($u['is_berater'] || $u['is_admin'] || $u['is_demo'])]);
}
case 'ct_get': { $u = teacher(); ct_editor($u); $t = ct_visible($u, (int)($in['id'] ?? 0)) ?: fail('Vorlage nicht gefunden', 404); out(['doc' => json_decode($t['doc'], true)]); }
case 'ct_save': { // Schulberatung: Vorlage anlegen oder ändern (pathfinder-Dokument und die daraus berechnete Vorlage)
    $u = teacher(); ct_editor($u);
    $id = (int)($in['id'] ?? 0); $kind = str($in, 'kind', 10, true); if (!in_array($kind, ['reflexion', 'gespraech'], true)) fail('Unbekannte Art');
    $doc = blob($in, 'doc', 6_000_000); $spec = blob($in, 'spec', 400_000); if (!$doc || !$spec) fail('Inhalt fehlt');
    $d = json_decode($doc, true); $s = json_decode($spec, true);
    if (($d['form'] ?? '') !== 'befragung' || !is_array($s['sections'] ?? null)) fail('Das ist kein Fragebogen.');
    $label = str($in, 'label', 120) ?: 'Eigene Vorlage'; $now = time(); $pdo = db();
    if ($id) {
        $t = ct_visible($u, $id) ?: fail('Vorlage nicht gefunden', 404);
        $pdo->prepare('UPDATE ctemplates SET label = ?, doc = ?, spec = ?, updated = ? WHERE id = ?')->execute([$label, $doc, $spec, $now, $id]);
    } else {
        $pdo->prepare('INSERT INTO ctemplates (owner_id, kind, label, doc, spec, active, created, updated) VALUES (?,?,?,?,?,0,?,?)')->execute([$u['id'], $kind, $label, $doc, $spec, $now, $now]);
        $id = (int)$pdo->lastInsertId();
    }
    out(['id' => $id]);
}
case 'ct_cfg': { // Schulberatung: Beispiele an/aus, Standard je Art, angepasste Fassungen
    $u = teacher(); ct_editor($u); $id = fn($x) => is_string($x) && preg_match('~^([a-z]{2}|x\d{1,9})$~', $x);
    $aus = array_values(array_unique(array_filter((array)($in['aus'] ?? []), $id))); $std = []; $ers = [];
    foreach (['reflexion', 'gespraech'] as $k) if ($id($in['std'][$k] ?? null)) $std[$k] = $in['std'][$k];
    foreach ((array)($in['ersetzt'] ?? []) as $k => $v) if (preg_match('~^\d{1,9}$~', (string)$k) && $id($v) && ct_visible($u, (int)$k)) $ers[(string)$k] = $v;
    set_setting(ct_cfg_key($u), json_encode(['aus' => $aus, 'std' => (object)$std, 'ersetzt' => (object)$ers]));
    out(['cfg' => ct_cfg($u)]);
}
case 'ct_active': { $u = teacher(); ct_editor($u); $t = ct_visible($u, (int)($in['id'] ?? 0)) ?: fail('Vorlage nicht gefunden', 404); db()->prepare('UPDATE ctemplates SET active = ?, updated = ? WHERE id = ?')->execute([!empty($in['active']) ? 1 : 0, time(), $t['id']]); out([]); }
case 'ct_delete': { // laufende Coachings behalten ihre Kopie der Vorlage
    $u = teacher(); ct_editor($u); $t = ct_visible($u, (int)($in['id'] ?? 0)) ?: fail('Vorlage nicht gefunden', 404); db()->prepare('DELETE FROM ctemplates WHERE id = ?')->execute([$t['id']]); out([]);
}
/* Schüler (ohne Anmeldung, nur mit persönlichem QR-Code) */
case 'c_info': {
    $c = coaching_by_code((string)($in['code'] ?? ''));
    $o = user((int)$c['owner_id']);
    out(['klasse' => $c['klasse'], 'titel' => $c['titel'], 'vorlage' => $c['vorlage'], 'spec' => $c['rspec'] ? json_decode($c['rspec'], true) : null, 'open' => (bool)$c['open'], 'pub_key' => $c['pub_key'] ?: ($o['pub_key'] ?? null)]); // Kinder sehen keinen Namen („deine Coaching-Lehrkraft“)
}
case 'c_submit': {
    $c = coaching_by_code((string)($in['code'] ?? ''));
    if (!$c['open']) fail('Der Fragebogen ist geschlossen. Sprich mit deiner Klassleitung.', 409);
    $tid = (string)($in['tid'] ?? ''); if (!hexok($tid) || !in_array($tid, json_decode($c['tids'], true) ?: [], true)) fail('Dieser QR-Code gilt nicht (mehr). Sprich mit deiner Klassleitung.', 403);
    $id = blob($in, 'identity_enc', 20_000); $an = blob($in, 'answers_enc', 300_000); if (!$id || !$an) fail('Daten fehlen');
    db()->prepare('INSERT INTO coaching_subs (coaching_id, tid, identity_enc, answers_enc, at) VALUES (?,?,?,?,?) ON CONFLICT(coaching_id, tid) DO UPDATE SET identity_enc = excluded.identity_enc, answers_enc = excluded.answers_enc, at = excluded.at, n = n + 1')
        ->execute([$c['id'], $tid, $id, $an, time()]);
    out([]);
}
/* ---------- Umfragen ----------
   Fragebogen aus pathfinder (Art „Befragung“). Antworten verschlüsselt der Browser der Teilnehmenden mit dem Schlüssel der
   Lehrkraft. Drei Arten: tafel (ein QR-Code für alle, anonym), einmal (jede:r einen Code, der nur einmal gilt – verbrauchte
   Codes liegen getrennt von den Antworten, Antworten ohne Code und ohne Zeit), name (persönliche QR-Codes, mit Namen). */
case 'u_list': {
    $u = teacher(); $sj = str($in, 'schuljahr', 9);
    $st = db()->prepare('SELECT * FROM surveys WHERE owner_id = ?' . ($sj ? ' AND schuljahr = ?' : '') . ' ORDER BY created DESC');
    $st->execute($sj ? [$u['id'], $sj] : [$u['id']]);
    out(['surveys' => array_map('u_meta', $st->fetchAll())]);
}
case 'u_save': { // anlegen oder ändern: Gruppe, Titel, Art, Teilnehmende bzw. Einmal-Codes
    $u = teacher(); if (!$u['pub_key']) fail('Kein Schlüssel');
    $id = (int)($in['id'] ?? 0); $gruppe = str($in, 'gruppe', 40); $titel = str($in, 'titel', 160); $mode = str($in, 'mode', 8, true);
    if (!in_array($mode, ['tafel', 'einmal', 'name'], true)) fail('Unbekannte Art');
    $roster = blob($in, 'roster_enc', 600_000); $n = max(0, min(500, (int)($in['roster_n'] ?? 0)));
    $tids = array_values(array_unique(array_filter((array)($in['tids'] ?? []), fn($t) => is_string($t) && hexok($t))));
    if (count($tids) > 500) fail('Höchstens 500 Teilnehmende');
    if ($mode !== 'tafel' && $roster !== null && !$tids) fail('Teilnehmende fehlen');
    $now = time(); $pdo = db();
    if ($id) {
        $s = own_survey($u, $id);
        if ($mode !== $s['mode'] && u_count($id)) fail('Die Art lässt sich nicht mehr ändern – es gibt schon Antworten.');
        if ($s['mode'] === 'einmal' && $roster !== null) { // gedruckte Codes, die schon benutzt wurden, müssen bleiben
            $used = $pdo->prepare('SELECT tid FROM survey_used WHERE survey_id = ?'); $used->execute([$id]);
            foreach ($used->fetchAll(PDO::FETCH_COLUMN) as $t) if (!in_array($t, $tids, true)) fail('Benutzte Codes lassen sich nicht entfernen.');
        }
        $pdo->prepare('UPDATE surveys SET gruppe = ?, titel = ?, mode = ?, roster_enc = COALESCE(?, roster_enc), roster_n = ?, tids = ?, updated = ? WHERE id = ?')
            ->execute([$gruppe, $titel ?: $s['titel'], $mode, $roster, $roster !== null ? $n : (int)$s['roster_n'], $roster !== null ? json_encode($tids) : $s['tids'], $now, $id]);
    } else {
        $pdo->prepare('INSERT INTO surveys (owner_id, schuljahr, gruppe, titel, mode, code, roster_enc, roster_n, tids, created, updated) VALUES (?,?,?,?,?,?,?,?,?,?,?)')
            ->execute([$u['id'], schuljahr(), $gruppe, $titel, $mode, new_ucode(), $roster, $n, json_encode($tids), $now, $now]);
        $id = (int)$pdo->lastInsertId();
    }
    out(['survey' => u_meta(own_survey($u, $id))]);
}
case 'u_doc': { // Fragebogen aus pathfinder: Entwurf (verschlüsselt); beim Fertigstellen auch die Fassung für die Teilnehmenden
    $u = teacher(); $s = own_survey($u, (int)($in['id'] ?? 0));
    $enc = blob($in, 'doc_enc', 20_000_000); if (!$enc) fail('Inhalt fehlt');
    $pub = blob($in, 'pub_doc', 12_000_000);
    if ($pub !== null) {
        $d = json_decode($pub, true); if (!is_array($d) || ($d['form'] ?? '') !== 'befragung' || !is_array($d['stations'] ?? null)) fail('Das ist kein Fragebogen.');
        if (u_count((int)$s['id']) && $pub !== $s['pub_doc']) fail('Es gibt schon Antworten – die Fragen lassen sich nicht mehr ändern. Lege für neue Fragen eine neue Umfrage an.', 409);
    }
    $titel = str($in, 'titel', 160);
    db()->prepare('UPDATE surveys SET doc_enc = ?, pub_doc = COALESCE(?, pub_doc), titel = CASE WHEN ? <> \'\' THEN ? ELSE titel END, updated = ? WHERE id = ?')
        ->execute([$enc, $pub, $titel, $titel, time(), $s['id']]);
    out(['survey' => u_meta(own_survey($u, (int)$s['id']))]);
}
case 'u_get': { // alles zu einer Umfrage; Antworten nur, wenn sie sichtbar sein dürfen
    $u = teacher(); $s = own_survey($u, (int)($in['id'] ?? 0)); $m = u_meta($s); $ans = [];
    if ($m['visible']) { $st = db()->prepare('SELECT k, answers_enc FROM survey_answers WHERE survey_id = ? ORDER BY k'); $st->execute([$s['id']]); $ans = $st->fetchAll(); }
    if ($s['mode'] !== 'name') foreach ($ans as &$x) unset($x['k']); unset($x);
    if ($s['mode'] !== 'name') shuffle($ans);
    out(['survey' => $m, 'doc_enc' => $s['doc_enc'], 'roster_enc' => $s['roster_enc'], 'answers' => $ans]);
}
case 'u_open': {
    $u = teacher(); $s = own_survey($u, (int)($in['id'] ?? 0)); $open = !empty($in['open']);
    if ($open && !$s['pub_doc']) fail('Erst den Fragebogen fertigstellen.');
    if ($open && $s['ended'] && $s['mode'] === 'einmal') fail('Die Umfrage ist beendet. Für eine neue Runde lege eine neue Umfrage an.');
    db()->prepare('UPDATE surveys SET open = ?, ended = CASE WHEN ? THEN NULL ELSE ended END, updated = ? WHERE id = ?')->execute([$open ? 1 : 0, $open ? 1 : 0, time(), $s['id']]);
    out(['survey' => u_meta(own_survey($u, (int)$s['id']))]);
}
case 'u_end': { // beenden: keine Antworten mehr; anonyme Umfragen mit Einmal-Codes zeigen erst jetzt Ergebnisse (endgültig)
    $u = teacher(); $s = own_survey($u, (int)($in['id'] ?? 0));
    db()->prepare('UPDATE surveys SET open = 0, ended = ?, updated = ? WHERE id = ?')->execute([time(), time(), $s['id']]);
    out(['survey' => u_meta(own_survey($u, (int)$s['id']))]);
}
case 'u_delete': { $u = teacher(); $s = own_survey($u, (int)($in['id'] ?? 0)); db()->prepare('DELETE FROM surveys WHERE id = ?')->execute([$s['id']]); out([]); }
/* Teilnehmende (ohne Anmeldung) */
case 'u_info': {
    $s = survey_by_code((string)($in['code'] ?? '')); $o = user((int)$s['owner_id']);
    $doc = $s['open'] && $s['pub_doc'] ? json_decode($s['pub_doc'], true) : null;
    out(['titel' => $s['titel'], 'gruppe' => $s['gruppe'], 'mode' => $s['mode'], 'open' => (bool)$s['open'] && (bool)$s['pub_doc'], 'ended' => (bool)$s['ended'],
        'pub_key' => $o['pub_key'] ?? null, 'doc' => $doc]); // Kinder sehen keinen Namen („deine Lehrkraft“)
}
case 'u_submit': {
    $s = survey_by_code((string)($in['code'] ?? ''));
    if (!$s['open'] || !$s['pub_doc']) fail('Die Umfrage ist geschlossen.', 409);
    $enc = blob($in, 'answers_enc', 400_000); if (!$enc) fail('Antworten fehlen');
    $pdo = db(); $tid = (string)($in['tid'] ?? '');
    if ($s['mode'] !== 'tafel' && (!hexok($tid) || !in_array($tid, json_decode($s['tids'], true) ?: [], true))) fail('Dieser QR-Code gilt nicht (mehr). Sprich mit deiner Lehrkraft.', 403);
    if ($s['mode'] === 'name') {
        $pdo->prepare('INSERT INTO survey_answers (survey_id, k, answers_enc) VALUES (?,?,?) ON CONFLICT(survey_id, k) DO UPDATE SET answers_enc = excluded.answers_enc')
            ->execute([$s['id'], 'p' . $tid, $enc]);
        out([]);
    }
    if ($s['mode'] === 'tafel' && u_count((int)$s['id']) >= 3000) fail('Diese Umfrage nimmt keine Antworten mehr an.', 409);
    $pdo->beginTransaction();
    try {
        if ($s['mode'] === 'einmal') {
            $st = $pdo->prepare('INSERT OR IGNORE INTO survey_used (survey_id, tid) VALUES (?,?)'); $st->execute([$s['id'], $tid]);
            if (!$st->rowCount()) { $pdo->rollBack(); fail('Dieser Code wurde schon benutzt. Jeder Code gilt nur einmal.', 409); }
        }
        $pdo->prepare('INSERT INTO survey_answers (survey_id, k, answers_enc) VALUES (?,?,?)')->execute([$s['id'], bin2hex(random_bytes(16)), $enc]);
        $pdo->commit();
    } catch (Throwable $e) { if ($pdo->inTransaction()) $pdo->rollBack(); throw $e; }
    out([]);
}
case 'cfg': { // öffentliche Einstellungen für die Oberfläche
    out(['apps' => apps_cfg()]);
}
case 'p_info': {
    $e = exam_by_code(str($in, 'code', 12, true), true);
    out(['exam' => ['status' => $e['status'], 'titel' => $e['status'] === 'entwurf' ? '' : $e['titel'], 'fach' => $e['fach'], 'klasse' => $e['klasse'], 'art' => $e['art'], 'datum' => $e['datum'],
        'dauer' => (int)$e['dauer'], 'pin_on' => (bool)$e['pin_on'], 'join_open' => (bool)$e['join_open'], 'enc' => !empty($e['student_enc']), 'leih' => exam_leih($e)], 'pub_key' => owner_pub($e), 'now' => time()]
        + ($e['status'] === 'offen' && $e['join_open'] && $e['student_enc'] ? ['doc_enc' => $e['student_enc']] : [])); // verschlüsselt: prüft vor der Anmeldung, ob der QR-Code passt
}
case 'p_join': {
    $code = strtoupper(str($in, 'code', 12, true)); throttle('j:' . $code, 120); // je Prüfung und IP: eine Schule teilt sich eine IP – 15 Vertipper eines Kindes dürfen nicht die ganze Klasse aussperren
    $e = exam_by_code($code);
    if ($e['status'] !== 'offen') fail($e['status'] === 'geschlossen' ? 'Die Prüfung ist gerade geschlossen.' : 'Die Prüfung ist nicht geöffnet.', 409);
    if (!$e['join_open']) fail('Der Einlass ist geschlossen. Bitte melde dich bei deiner Lehrkraft.', 409);
    if ($e['pin_on'] && !hash_equals((string)$e['pin'], preg_replace('~\D~', '', (string)($in['pin'] ?? '')))) { throttle_fail('j:' . $code); usleep(400000); fail('Die PIN stimmt nicht.', 401); }
    $id = str($in, 'identity_enc', 4000, true);
    $token = bin2hex(random_bytes(24));
    db()->prepare('INSERT INTO participants (exam_id, token_hash, identity_enc, joined, last_seen) VALUES (?,?,?,?,?)')->execute([$e['id'], hash('sha256', $token), $id, time(), time()]);
    $p = participant($e, $token);
    $pl = $in['play'] ?? null; // Prüfungsmodus: pathfinder-Kopplungen, die dieser Browser kennt, gleich mitsperren (ergänzt die Sperre der Lehrkraft)
    if (is_array($pl)) { $q = db()->prepare('SELECT class_id, sid FROM ucouplings WHERE (token_hash = ? OR moved_hash = ?) AND revoked = 0');
        $ins = db()->prepare("INSERT OR IGNORE INTO exam_locks (exam_id, class_id, sid, src, enc, created) VALUES (?,?,?,'geraet',NULL,?)");
        foreach (array_slice($pl, 0, 20) as $t) { if (!is_string($t) || !preg_match('~^[0-9a-f]{48}$~', $t)) continue; $q->execute([hash('sha256', $t), hash('sha256', $t)]); foreach ($q->fetchAll() as $c) $ins->execute([$e['id'], $c['class_id'], $c['sid'], time()]); } }
    out(['token' => $token] + student_doc($e) + ['pub_key' => owner_pub($e), 'apps' => apps_cfg()] + student_state($e, $p));
}
case 'p_resume': {
    $e = exam_by_code(str($in, 'code', 12, true)); $p = participant($e, str($in, 'token', 64, true));
    db()->prepare('UPDATE participants SET last_seen = ? WHERE id = ?')->execute([time(), $p['id']]);
    out(student_doc($e) + ['pub_key' => owner_pub($e), 'apps' => apps_cfg()] + student_state($e, $p));
}
case 'p_photo': { // Foto einer handschriftlichen Lösung (verschlüsselt für die Lehrkraft) – nur einmal je Bild, vor dem p_save, der darauf verweist
    $e = exam_by_code(str($in, 'code', 12, true)); $p = participant($e, str($in, 'token', 64, true));
    $h = str($in, 'h', 64, true); if (!preg_match('~^[0-9a-f]{32}$~', $h)) fail('Ungültiges Foto');
    $enc = blob($in, 'enc', 4_000_000); if (!$enc) fail('Foto fehlt');
    if ($p['status'] === 'abgegeben') fail('Schon abgegeben', 409);
    if ($e['status'] !== 'offen') out(['saved' => false] + student_state($e, $p));
    $co = cutoff($e, $p); if ($co && time() > $co) out(['saved' => false, 'late' => true] + student_state($e, $p));
    $n = db()->prepare('SELECT COUNT(*) FROM pphotos WHERE participant_id = ? AND h <> ?'); $n->execute([$p['id'], $h]);
    if ((int)$n->fetchColumn() >= 60) fail('Zu viele Fotos', 413);
    db()->prepare('INSERT OR REPLACE INTO pphotos (participant_id, h, enc, at) VALUES (?,?,?,?)')->execute([$p['id'], $h, $enc, time()]);
    db()->prepare('UPDATE participants SET last_seen = ? WHERE id = ?')->execute([time(), $p['id']]);
    out(['saved' => true] + student_state($e, $p));
}
case 'p_save': { // Zwischenstand oder Abgabe (Antworten verschlüsselt für die Lehrkraft; Fotos nur als Verweis, siehe p_photo)
    $e = exam_by_code(str($in, 'code', 12, true)); $p = participant($e, str($in, 'token', 64, true));
    $final = !empty($in['final']); $ans = blob($in, 'answers_enc', 5_000_000); $prog = str($in, 'prog_enc', 4000) ?: null; // Fortschritt (verschlüsselt für die Lehrkraft)
    if ($p['status'] === 'abgegeben') fail('Schon abgegeben', 409);
    if ($e['status'] !== 'offen') { out(['saved' => false] + student_state($e, $p)); }
    $co = cutoff($e, $p);
    if ($co && time() > $co) { db()->prepare("UPDATE participants SET status = 'abgegeben', last_seen = ? WHERE id = ?")->execute([time(), $p['id']]); $p = participant($e, (string)$in['token']); out(['saved' => false, 'late' => true] + student_state($e, $p)); }
    $refs = null; // Verweise auf Fotos: alle müssen schon da sein, sonst wird nicht gespeichert (die Antworten zeigen nie auf ein fehlendes Foto)
    if (isset($in['refs']) && is_array($in['refs'])) {
        $refs = array_values(array_unique(array_filter(array_slice($in['refs'], 0, 60), fn($h) => is_string($h) && preg_match('~^[0-9a-f]{32}$~', $h))));
        $q = db()->prepare('SELECT h FROM pphotos WHERE participant_id = ?'); $q->execute([$p['id']]); $have = $q->fetchAll(PDO::FETCH_COLUMN);
        $missing = array_values(array_diff($refs, $have));
        if ($missing) out(['saved' => false, 'missing' => $missing] + student_state($e, $p));
    }
    $pdo = db(); $pdo->beginTransaction();
    $pdo->prepare('UPDATE participants SET answers_enc = COALESCE(?, answers_enc), prog_enc = COALESCE(?, prog_enc), saved = ?, last_seen = ?, n_saves = n_saves + 1, fokus = MAX(fokus, ?), status = ? WHERE id = ?')
        ->execute([$ans, $prog, time(), time(), max(0, (int)($in['fokus'] ?? 0)), $final ? 'abgegeben' : 'aktiv', $p['id']]);
    if ($refs !== null && $ans) { // Fotos, auf die nichts mehr verweist (neu fotografiert, gelöscht), entfernen
        $ph = implode(',', array_fill(0, count($refs), '?'));
        $pdo->prepare('DELETE FROM pphotos WHERE participant_id = ?' . ($refs ? " AND h NOT IN ($ph)" : ''))->execute(array_merge([$p['id']], $refs));
    }
    $pdo->commit();
    $p = participant($e, (string)$in['token']);
    out(['saved' => true] + student_state($e, $p));
}
case 'p_ping': {
    $e = exam_by_code(str($in, 'code', 12, true)); $p = participant($e, str($in, 'token', 64, true));
    db()->prepare('UPDATE participants SET last_seen = ?, fokus = MAX(fokus, ?) WHERE id = ?')->execute([time(), max(0, (int)($in['fokus'] ?? 0)), $p['id']]);
    out(student_state($e, $p));
}

/* ---------- Ergebnisseite der Schüler (Bericht verschlüsselt mit dem Ergebniscode) ---------- */
case 'r_get': {
    $rid = str($in, 'rid', 64, true); throttle('r', 40);
    db()->prepare('DELETE FROM reports WHERE expires < ?')->execute([time()]);
    $st = db()->prepare('SELECT report_enc, expires FROM reports WHERE rid = ?'); $st->execute([$rid]); $r = $st->fetch();
    if (!$r) { throttle_fail('r'); usleep(300000); fail('Zu diesem Code gibt es (noch) kein Ergebnis. Vielleicht ist die Korrektur noch nicht fertig – oder die Ergebnisseite ist schon abgelaufen.', 404); }
    out(['report_enc' => $r['report_enc'], 'expires' => (int)$r['expires']]);
}
case 'r_doc': { // Prüfung mit Musterlösung zur Ergebnisseite (verschlüsselt; den Schlüssel hat nur, wer den Ergebnisbericht öffnen kann)
    $rid = str($in, 'rid', 64, true); throttle('r', 40);
    db()->prepare('UPDATE exams SET pubdoc_enc = NULL WHERE pubdoc_enc IS NOT NULL AND expires < ?')->execute([time()]);
    $st = db()->prepare('SELECT e.pubdoc_enc FROM reports r JOIN exams e ON e.id = r.exam_id WHERE r.rid = ? AND r.expires >= ?'); $st->execute([$rid, time()]); $d = $st->fetchColumn();
    if (!$d) fail('Die Prüfung ist nicht (mehr) verfügbar.', 404);
    out(['doc_enc' => $d]);
}
case 'r_comment': {
    $rid = str($in, 'rid', 64, true); $c = str($in, 'comment_enc', 20000, true);
    $st = db()->prepare('SELECT exam_id FROM reports WHERE rid = ? AND expires >= ?'); $st->execute([$rid, time()]); $ex = $st->fetchColumn();
    if (!$ex) fail('Die Ergebnisseite ist abgelaufen.', 404);
    $st = db()->prepare('SELECT COUNT(*) FROM report_comments WHERE rid = ?'); $st->execute([$rid]); if ((int)$st->fetchColumn() >= 30) fail('Zu viele Kommentare');
    db()->prepare('INSERT INTO report_comments (exam_id, rid, comment_enc, created) VALUES (?,?,?,?)')->execute([$ex, $rid, $c, time()]);
    out([]);
}

/* ---------- Lehrkraft: Durchführung ---------- */
case 'exam_state': {
    $u = teacher(); $e = own_exam($u, (int)($in['id'] ?? 0)); $to = (string)($in['to'] ?? ''); $from = $e['status']; $pdo = db();
    if (!in_array($to, STATES, true)) fail('Unbekannter Zustand');
    $n = (int)$pdo->query('SELECT COUNT(*) FROM participants WHERE removed = 0 AND exam_id = ' . (int)$e['id'])->fetchColumn();
    $ok = match ([$from, $to]) {
        ['entwurf', 'offen'] => ((bool)$e['fertig'] ?: fail('Bitte zuerst den Inhalt fertigstellen („✓ Fertig“ im Editor).')) && ($e['student_enc'] ?: fail('Die Prüfung muss einmal neu fertiggestellt werden (verschlüsselt) – bitte die Seite neu laden.')),
        ['offen', 'geschlossen'], ['geschlossen', 'offen'], ['offen', 'beendet'], ['geschlossen', 'beendet'], ['veroeffentlicht', 'beendet'] => true,
        ['offen', 'entwurf'], ['geschlossen', 'entwurf'] => $n === 0 ?: fail('Es haben schon Schüler teilgenommen – zurück zum Entwurf geht nicht mehr.'),
        default => fail("Von „{$from}“ nach „{$to}“ geht nicht."),
    };
    if ($to === 'offen' && $from === 'entwurf') {
        $pdo->prepare('UPDATE exams SET status = ?, code = COALESCE(code, ?), pin = ?, join_open = 1, opened = ?, closed = NULL, ended = NULL, verlaengert = 0 WHERE id = ?')
            ->execute(['offen', new_code(), $e['pin_on'] ? str_pad((string)random_int(0, 9999), 4, '0', STR_PAD_LEFT) : '', time(), $e['id']]);
    } elseif ($to === 'entwurf') {
        $pdo->prepare("UPDATE exams SET status = 'entwurf', opened = NULL WHERE id = ?")->execute([$e['id']]);
        $pdo->prepare('DELETE FROM participants WHERE exam_id = ? AND removed = 1')->execute([$e['id']]); // nur entfernte Anmeldungen (sonst ginge es nicht zurück zum Entwurf)
    } elseif ($to === 'beendet' && $from === 'veroeffentlicht') {
        $pdo->prepare("DELETE FROM reports WHERE exam_id = ?")->execute([$e['id']]);
        $pdo->prepare("UPDATE exams SET status = 'beendet', published = NULL, expires = NULL, pubdoc_enc = NULL WHERE id = ?")->execute([$e['id']]);
    } else {
        $col = ['geschlossen' => 'closed', 'beendet' => 'ended', 'offen' => 'closed'][$to];
        $pdo->prepare("UPDATE exams SET status = ?, {$col} = ? WHERE id = ?")->execute([$to, $to === 'offen' ? null : time(), $e['id']]);
        if ($to === 'beendet') {
            $pdo->prepare("UPDATE participants SET status = 'abgegeben' WHERE exam_id = ? AND removed = 0")->execute([$e['id']]); // offene Arbeiten zählen mit dem letzten Stand (entfernte bleiben, wie sie sind)
            $pdo->prepare('UPDATE exams SET student_enc = NULL, student_doc = NULL WHERE id = ?')->execute([$e['id']]); // Schülerfassung wird nicht mehr gebraucht
        }
    }
    out(['exam' => exam_meta(own_exam($u, (int)$e['id']))]);
}
case 'exam_live': {
    $u = teacher(); $e = own_exam($u, (int)($in['id'] ?? 0));
    $st = db()->prepare('SELECT id, identity_enc, status, joined, last_seen, saved, n_saves, zuschlag, fokus, imported, prog_enc, answers_enc IS NOT NULL AS has_answers, removed FROM participants WHERE exam_id = ? ORDER BY id');
    $st->execute([$e['id']]);
    out(['exam' => exam_meta($e), 'now' => time(), 'participants' => $st->fetchAll()]);
}
case 'exam_lock': { // Prüfungsmodus: Browser der Lehrkraft meldet die Kennungen der Prüflinge (je Kennung optional der persönliche Prüfungslink, mit dem Klassenschlüssel verschlüsselt)
    $u = teacher(); $e = own_exam($u, (int)($in['id'] ?? 0)); $pdo = db();
    if (!in_array($e['status'], ['offen', 'geschlossen'], true)) fail('Die Prüfung läuft nicht.', 409);
    $cid = (int)($e['class_id'] ?? 0); if (!$cid) out(['n' => 0]);
    $L = $in['locks'] ?? null; if (!is_array($L) || count($L) > 300) fail('Ungültige Liste');
    $pdo->beginTransaction();
    $pdo->prepare("DELETE FROM exam_locks WHERE exam_id = ? AND src = 'lk'")->execute([$e['id']]);
    $ins = $pdo->prepare("INSERT OR REPLACE INTO exam_locks (exam_id, class_id, sid, src, enc, created) VALUES (?,?,?,'lk',?,?)"); $n = 0;
    foreach ($L as $x) {
        $sid = is_array($x) ? (string)($x['sid'] ?? '') : ''; if (!preg_match('~^[A-Za-z0-9_-]{1,40}$~', $sid)) continue;
        $enc = isset($x['enc']) && is_string($x['enc']) && strlen($x['enc']) <= 4000 && b64ok($x['enc']) ? $x['enc'] : null;
        $ins->execute([$e['id'], $cid, $sid, $enc, time()]); $n++;
    }
    $pdo->commit(); out(['n' => $n]);
}
case 'exam_join_open': { $u = teacher(); $e = own_exam($u, (int)($in['id'] ?? 0)); db()->prepare('UPDATE exams SET join_open = ? WHERE id = ?')->execute([!empty($in['open']) ? 1 : 0, $e['id']]); out([]); }
case 'exam_verlaengern': { // Zeit für alle verlängern (delta) oder zurücksetzen (set)
    $u = teacher(); $e = own_exam($u, (int)($in['id'] ?? 0));
    if (!in_array($e['status'], ['offen', 'geschlossen'], true)) fail('Die Prüfung läuft nicht.');
    $m = isset($in['set']) ? (int)$in['set'] : (int)$e['verlaengert'] + (int)($in['delta'] ?? 0);
    db()->prepare('UPDATE exams SET verlaengert = ? WHERE id = ?')->execute([max(0, min(240, $m)), $e['id']]);
    out(['exam' => exam_meta(own_exam($u, (int)$e['id']))]);
}
case 'exam_auto': {
    $u = teacher(); $e = own_exam($u, (int)($in['id'] ?? 0)); $on = !empty($in['on']);
    db()->prepare('UPDATE exams SET auto_abgabe = ?, auto_set = ? WHERE id = ?')->execute([$on ? 1 : 0, $on ? time() : $e['auto_set'], $e['id']]);
    out(['exam' => exam_meta(own_exam($u, (int)$e['id']))]);
}
case 'exam_zuschlag': {
    $u = teacher(); $e = own_exam($u, (int)($in['id'] ?? 0));
    db()->prepare('UPDATE participants SET zuschlag = ? WHERE id = ? AND exam_id = ?')->execute([max(0, min(240, (int)($in['minutes'] ?? 0))), (int)($in['pid'] ?? 0), $e['id']]); out([]);
}
case 'exam_participant_delete': {
    $u = teacher(); $e = own_exam($u, (int)($in['id'] ?? 0));
    // nur ausblenden (removed = 1) – Antworten bleiben und lassen sich wiederherstellen; eine Abgabe lässt sich nicht entfernen
    $st = db()->prepare('SELECT status FROM participants WHERE id = ? AND exam_id = ?'); $st->execute([(int)($in['pid'] ?? 0), $e['id']]);
    $s = $st->fetchColumn(); if ($s === false) fail('Teilnehmer nicht gefunden', 404);
    if ($s === 'abgegeben') fail('Wer abgegeben hat, lässt sich nicht entfernen.', 409);
    db()->prepare('UPDATE participants SET removed = 1 WHERE id = ? AND exam_id = ?')->execute([(int)$in['pid'], $e['id']]); out([]);
}
case 'exam_participant_restore': { // entfernte Anmeldung zurückholen
    $u = teacher(); $e = own_exam($u, (int)($in['id'] ?? 0));
    db()->prepare('UPDATE participants SET removed = 0 WHERE id = ? AND exam_id = ?')->execute([(int)($in['pid'] ?? 0), $e['id']]); out([]);
}
case 'exam_paper': { // Auswertung: Lösung auf Papier ergänzen – die Lehrkraft schreibt die Abgabe neu (verschlüsselt mit ihrem Schlüssel, Fotos in answers.__paper)
    $u = teacher(); $e = own_exam($u, (int)($in['id'] ?? 0)); $pid = (int)($in['pid'] ?? 0);
    if (!in_array($e['status'], ['beendet', 'veroeffentlicht'], true)) fail('Papierlösungen lassen sich erst ergänzen, wenn die Prüfung beendet ist.', 409); // sonst überschriebe das Gerät des Kindes die Abgabe
    $ans = str($in, 'answers_enc', 5_000_000, true);
    $st = db()->prepare('UPDATE participants SET answers_enc = ? WHERE id = ? AND exam_id = ?'); $st->execute([$ans, $pid, $e['id']]);
    if (!$st->rowCount()) fail('Teilnehmer nicht gefunden', 404);
    out([]);
}
case 'exam_import': { // Notfall: Abgabe per Datei (AirDrop) – die Lehrkraft entscheidet
    $u = teacher(); $e = own_exam($u, (int)($in['id'] ?? 0)); $pid = (int)($in['pid'] ?? 0);
    $ans = str($in, 'answers_enc', 5_000_000, true); $idn = str($in, 'identity_enc', 4000, true);
    $st = db()->prepare('SELECT id FROM participants WHERE id = ? AND exam_id = ?'); $st->execute([$pid, $e['id']]);
    if ($st->fetchColumn()) { db()->prepare("UPDATE participants SET answers_enc = ?, imported = 1, status = 'abgegeben', saved = ? WHERE id = ?")->execute([$ans, time(), $pid]);
        db()->prepare('DELETE FROM pphotos WHERE participant_id = ?')->execute([$pid]); } // die Datei enthält die Fotos vollständig
    else db()->prepare("INSERT INTO participants (exam_id, token_hash, identity_enc, status, joined, last_seen, saved, imported, answers_enc) VALUES (?,?,?,'abgegeben',?,?,?,1,?)")
        ->execute([$e['id'], hash('sha256', bin2hex(random_bytes(24))), $idn, time(), time(), time(), $ans]);
    out([]);
}

/* ---------- Lehrkraft: Auswertung ---------- */
case 'exam_results': {
    $u = teacher(); $e = own_exam($u, (int)($in['id'] ?? 0));
    $p = db()->prepare('SELECT id, identity_enc, answers_enc, status, saved, fokus, zuschlag, imported, removed FROM participants WHERE exam_id = ? ORDER BY id'); $p->execute([$e['id']]);
    $c = db()->prepare('SELECT id, rid, comment_enc, created, gelesen FROM report_comments WHERE exam_id = ? ORDER BY id'); $c->execute([$e['id']]);
    out(['exam' => exam_meta($e) + ['leih' => exam_leih($e)], 'key_enc' => $e['key_enc'], 'grading_enc' => $e['grading_enc'], 'notes_enc' => $e['notes_enc'], 'participants' => with_photos($p->fetchAll()), 'comments' => $c->fetchAll()]);
}
case 'exam_grading': {
    $u = teacher(); $e = own_exam($u, (int)($in['id'] ?? 0));
    $h = preg_match('~^[0-9a-f]{16,64}$~', (string)($in['ghash'] ?? '')) ? (string)$in['ghash'] : null; // Prüfsumme der Bewertung: ändert sie sich nach dem Archivieren, wird der Punkt rot
    db()->prepare('UPDATE exams SET grading_enc = ?, notes_enc = COALESCE(?, notes_enc), grading_hash = COALESCE(?, grading_hash), updated = ? WHERE id = ?')->execute([str($in, 'grading_enc', 5_000_000, true), blob($in, 'notes_enc', 400_000), $h, time(), $e['id']]);
    out(['exam' => exam_meta(own_exam($u, (int)$e['id']))]);
}
/* ---------- Modul Unterricht (Lehrkraft) ---------- */
case 'lp_list': { $u = teacher(); $st = db()->prepare('SELECT id, title, form, meta, created, updated FROM lpaths WHERE owner_id = ? ORDER BY updated DESC'); $st->execute([$u['id']]);
    out(['items' => array_map(fn($x) => ['meta' => json_decode((string)$x['meta'], true) ?: null] + $x, $st->fetchAll()), 'apps' => uapps(), 'apps_lokal' => local_apps()]); }
case 'lp_get': { $u = teacher(); $st = db()->prepare('SELECT id, owner_id, title, form, meta, doc_enc, plenum_enc, created, updated FROM lpaths WHERE id = ? AND owner_id = ?'); /* ohne presi_enc (groß, eigener Abruf) */ $st->execute([(int)($in['id'] ?? 0), $u['id']]); out(['item' => $st->fetch() ?: fail('Lernpfad nicht gefunden', 404)]); }
case 'lp_arch': { // Lernpaket ins Archiv legen bzw. zurückholen (Merker in meta; die Liste blendet archivierte aus)
    $u = teacher(); $id = (int)($in['id'] ?? 0); $pdo = db();
    $st = $pdo->prepare('SELECT meta FROM lpaths WHERE id = ? AND owner_id = ?'); $st->execute([$id, $u['id']]); $m = $st->fetchColumn();
    if ($m === false) fail('Lernpaket nicht gefunden', 404);
    $meta = json_decode((string)$m, true) ?: []; if (!empty($in['on'])) $meta['arch'] = 1; else unset($meta['arch']);
    $pdo->prepare('UPDATE lpaths SET meta = ? WHERE id = ? AND owner_id = ?')->execute([$meta ? json_encode($meta, JSON_UNESCAPED_UNICODE) : null, $id, $u['id']]); // „geändert“ bleibt
    out([]);
}
case 'lp_apps': { // Kennungen der Apps eines Lernpakets nachtragen (ältere Pakete; „geändert“ bleibt)
    $u = teacher(); $id = (int)($in['id'] ?? 0); $pdo = db();
    $st = $pdo->prepare('SELECT meta FROM lpaths WHERE id = ? AND owner_id = ?'); $st->execute([$id, $u['id']]); $m = $st->fetchColumn();
    if ($m === false) fail('Lernpaket nicht gefunden', 404);
    $meta = json_decode((string)$m, true) ?: []; $meta['apps'] = apps_aus($in['apps'] ?? []);
    $pdo->prepare('UPDATE lpaths SET meta = ? WHERE id = ? AND owner_id = ?')->execute([json_encode($meta, JSON_UNESCAPED_UNICODE), $id, $u['id']]);
    out([]);
}
case 'lp_save': { // Lernpfad der Lehrkraft (verschlüsselt); Titel und Art im Klartext für die Liste
    $u = teacher(); $pdo = db(); $id = (int)($in['id'] ?? 0); $doc = str($in, 'doc_enc', 40_000_000, true);
    $title = str($in, 'title', 200); $form = in_array($in['form'] ?? '', ['lernpfad', 'challenge', 'jpad', 'papp', 'app', 'html'], true) ? $in['form'] : 'lernpfad';
    if ($form === 'app' && !papp_ok(papp_grants($u), 'own0')) fail('Eigene probe-Apps sind für dich nicht freigegeben – frag deinen Admin.', 403);
    $m = (array)($in['meta'] ?? []); $jg = (int)($m['jg'] ?? 0);
    $mn = (int)($m['min'] ?? 0); // geplante Dauer in Minuten (Umfang aus dem KI-Dialog bzw. Einstellungen)
    $meta = array_filter(['fach' => str($m, 'fach', 60), 'jg' => $jg >= 5 && $jg <= 13 ? $jg : null, 'lbt' => str($m, 'lbt', 200), 'min' => $mn >= 5 && $mn <= 600 ? $mn : null, 'ki' => !empty($m['ki']) ? 1 : null, 'conv' => in_array($m['conv'] ?? '', ['lp', 'app'], true) ? $m['conv'] : null]); // ki: Entwurf „wartet auf die KI-Antwort“; conv: fremde HTML-Seite mit offener Umwandlung
    // Kompetenz-Schwerpunkte (höchstens 2 Kompetenzbereiche des Fachs: ko = feste Kennung, kon = Name; Einordnung des Materials, kein Personenbezug)
    $ko = array_slice(array_values(array_filter(array_map('strval', array_filter((array)($m['ko'] ?? []), 'is_scalar')), fn($x) => preg_match('/^[a-z]{2,12}$/', $x))), 0, 2);
    $kon = array_slice(array_values(array_filter(array_map(fn($x) => trim(preg_replace('/[\x00-\x1f<>]/u', '', (string)$x)), array_filter((array)($m['kon'] ?? []), 'is_scalar')), fn($x) => $x !== '' && mb_strlen($x) <= 80)), 0, 2);
    if ($ko) $meta['ko'] = $ko; if ($kon) $meta['kon'] = $kon;
    if (array_key_exists('apps', $m)) $meta['apps'] = apps_aus($m['apps']); // Kennungen der Apps im Lernpaket (für Leiste und Filter; kein Personenbezug) – auch leer, damit probe nicht nachträgt
    if ($id) { // Plenum (Präsentation vorhanden, verknüpfte Challenge für Schnellere) bleibt beim Speichern des Lernpfads erhalten
        $om = db()->prepare('SELECT meta FROM lpaths WHERE id = ? AND owner_id = ?'); $om->execute([$id, $u['id']]); $om = json_decode((string)$om->fetchColumn(), true) ?: [];
        foreach (['pl', 'ch', 'arch'] as $k) if (isset($om[$k])) $meta[$k] = (int)$om[$k];
        if (isset($om['pr'])) $meta['pr'] = $om['pr']; // Presi im Lernpaket (Titel, Folien, Abschluss ab) bleibt // arch: im Archiv (nur Ordnung, kein Personenbezug)
    }
    $meta = $meta ? json_encode($meta, JSON_UNESCAPED_UNICODE) : null;
    if ($id) { $st = $pdo->prepare('UPDATE lpaths SET title = ?, form = ?, meta = ?, doc_enc = ?, updated = ? WHERE id = ? AND owner_id = ?'); $st->execute([$title, $form, $meta, $doc, time(), $id, $u['id']]); if (!$st->rowCount()) fail('Lernpfad nicht gefunden', 404); }
    else { $pdo->prepare('INSERT INTO lpaths (owner_id, title, form, meta, doc_enc, created, updated) VALUES (?,?,?,?,?,?,?)')->execute([$u['id'], $title, $form, $meta, $doc, time(), time()]); $id = (int)$pdo->lastInsertId(); }
    out(['id' => $id]);
}
/* ---------- Lernpfade teilen: Kopie (doc_enc mit eigenem Schlüssel k), k je Empfänger mit dessen öffentlichem Schlüssel verschlüsselt ----------
   Der Server sieht nur Titel, Art und wer mit wem teilt. Fachschaft/alle: später hinzukommende Lehrkräfte ergänzt der Browser der teilenden Lehrkraft (lps_mine → missing). */
case 'lps_targets': { // Kolleg:innen (Kürzel, Name, öffentlicher Schlüssel) und die eigenen Fachschaften mit ihren Mitgliedern
    $u = teacher(); if ($u['is_demo']) out(['users' => [], 'fachschaften' => []]);
    $users = db()->query('SELECT id, kuerzel, name, pub_key FROM users WHERE is_demo = 0 AND must_setup = 0 AND pub_key IS NOT NULL AND off_at IS NULL AND id <> ' . (int)$u['id'] . ' ORDER BY kuerzel')->fetchAll();
    $fs = lps_my_fs((int)$u['id']); $out = [];
    foreach ($fs as $f) $out[] = ['id' => (int)$f['id'], 'name' => $f['name'], 'members' => lps_members('fs', (int)$f['id'], (int)$u['id'])];
    out(['users' => $users, 'fachschaften' => $out]);
}
case 'lps_save': { // teilen bzw. erneut teilen (gleicher Lernpfad, gleiche Empfängergruppe → Inhalt wird ersetzt)
    $u = teacher(); if ($u['is_demo']) fail('Im Demo-Konto kann nicht geteilt werden.');
    $pdo = db(); $scope = in_array($in['scope'] ?? '', ['lk', 'fs', 'alle'], true) ? $in['scope'] : fail('Empfänger fehlt');
    $target = $scope === 'alle' ? null : (int)($in['target'] ?? 0); $lp = (int)($in['lp_id'] ?? 0) ?: null;
    if ($scope === 'fs' && !in_array($target, array_map(fn($f) => (int)$f['id'], lps_my_fs((int)$u['id'])), true)) fail('Diese Fachschaft gehört nicht zu dir.');
    $doc = str($in, 'doc_enc', 40_000_000, true); $ok = str($in, 'owner_key', 4000, true);
    $title = str($in, 'title', 200); $form = in_array($in['form'] ?? '', ['lernpfad', 'challenge', 'jpad', 'papp', 'app', 'html'], true) ? $in['form'] : 'lernpfad';
    if ($form === 'app' && !papp_ok(papp_grants($u), 'own0')) fail('Eigene probe-Apps sind für dich nicht freigegeben – frag deinen Admin.', 403);
    $meta = isset($in['meta']) ? json_encode(array_filter(['fach' => str((array)$in['meta'], 'fach', 60), 'jg' => (int)(((array)$in['meta'])['jg'] ?? 0) ?: null, 'min' => (($n = (int)(((array)$in['meta'])['min'] ?? 0)) >= 5 && $n <= 600) ? $n : null]), JSON_UNESCAPED_UNICODE) : null;
    $allowed = array_map(fn($x) => (int)$x['id'], lps_members($scope, $target, (int)$u['id']));
    $keys = array_values(array_filter((array)($in['keys'] ?? []), fn($k) => is_array($k) && in_array((int)($k['user_id'] ?? 0), $allowed, true) && is_string($k['key_enc'] ?? null) && $k['key_enc'] !== '' && strlen($k['key_enc']) < 4000));
    if (!$keys) fail('Niemand zum Teilen gefunden (Empfänger brauchen ein eingerichtetes Konto).');
    $pdo->beginTransaction();
    $st = $pdo->prepare('SELECT id FROM lpshares WHERE owner_id = ? AND lp_id IS ? AND scope = ? AND target IS ?'); $st->execute([$u['id'], $lp, $scope, $target]); $sid = (int)$st->fetchColumn();
    if ($sid) { $pdo->prepare('UPDATE lpshares SET title = ?, form = ?, meta = ?, doc_enc = ?, owner_key = ?, updated = ? WHERE id = ?')->execute([$title, $form, $meta, $doc, $ok, time(), $sid]); $pdo->prepare('DELETE FROM lpshare_keys WHERE share_id = ?')->execute([$sid]); }
    else { $pdo->prepare('INSERT INTO lpshares (owner_id, lp_id, scope, target, title, form, meta, doc_enc, owner_key, created, updated) VALUES (?,?,?,?,?,?,?,?,?,?,?)')->execute([$u['id'], $lp, $scope, $target, $title, $form, $meta, $doc, $ok, time(), time()]); $sid = (int)$pdo->lastInsertId(); }
    $ins = $pdo->prepare('INSERT OR REPLACE INTO lpshare_keys (share_id, user_id, key_enc, state) VALUES (?,?,?,\'neu\')');
    foreach ($keys as $k) $ins->execute([$sid, (int)$k['user_id'], (string)$k['key_enc']]);
    $pdo->commit(); out(['id' => $sid, 'n' => count($keys)]);
}
case 'lps_mine': { // eigene geteilte Lernpfade; je Fachschaft/alle die Empfänger, denen der Schlüssel noch fehlt (neu hinzugekommen)
    $u = teacher(); $st = db()->prepare('SELECT s.id, s.lp_id, s.scope, s.target, s.title, s.form, s.owner_key, s.created, s.updated, s.updated_by, (SELECT kuerzel FROM users WHERE id = s.updated_by) AS by_kuerzel, (SELECT COUNT(*) FROM lpshare_keys k WHERE k.share_id = s.id) AS n,
      (SELECT COUNT(*) FROM lpshare_keys k WHERE k.share_id = s.id AND k.state = \'uebernommen\') AS taken, u2.kuerzel AS to_kuerzel, u2.name AS to_name, f.name AS fs_name
      FROM lpshares s LEFT JOIN users u2 ON s.scope = \'lk\' AND u2.id = s.target LEFT JOIN fachschaften f ON s.scope = \'fs\' AND f.id = s.target WHERE s.owner_id = ? ORDER BY s.updated DESC');
    $st->execute([$u['id']]); $items = $st->fetchAll();
    foreach ($items as &$x) {
      $x['missing'] = [];
      if ($x['scope'] !== 'lk') { $have = db()->prepare('SELECT user_id FROM lpshare_keys WHERE share_id = ?'); $have->execute([$x['id']]); $h = array_map('intval', $have->fetchAll(PDO::FETCH_COLUMN));
        foreach (lps_members($x['scope'], $x['target'] === null ? null : (int)$x['target'], (int)$u['id']) as $m) if (!in_array((int)$m['id'], $h, true)) $x['missing'][] = ['id' => (int)$m['id'], 'pub_key' => $m['pub_key']]; }
    }
    out(['items' => $items]);
}
case 'lps_addkeys': { // neu hinzugekommene Empfänger (nur aus der Gruppe der Freigabe)
    $u = teacher(); $sid = (int)($in['id'] ?? 0); $st = db()->prepare('SELECT * FROM lpshares WHERE id = ? AND owner_id = ?'); $st->execute([$sid, $u['id']]); $s = $st->fetch() ?: fail('nicht gefunden', 404);
    $allowed = array_map(fn($x) => (int)$x['id'], lps_members($s['scope'], $s['target'] === null ? null : (int)$s['target'], (int)$u['id']));
    $ins = db()->prepare('INSERT OR IGNORE INTO lpshare_keys (share_id, user_id, key_enc) VALUES (?,?,?)'); $n = 0;
    foreach ((array)($in['keys'] ?? []) as $k) if (in_array((int)($k['user_id'] ?? 0), $allowed, true) && is_string($k['key_enc'] ?? null) && strlen($k['key_enc']) < 4000) { $ins->execute([$sid, (int)$k['user_id'], $k['key_enc']]); $n++; }
    out(['n' => $n]);
}
case 'lps_update': { // neue Fassung für alle Empfänger (geteilte Apps: Nutzung, nicht Kopie) – Schlüssel und Status bleiben
    $u = teacher(); $doc = str($in, 'doc_enc', 40_000_000, true);
    $st = db()->prepare('UPDATE lpshares SET doc_enc = ?, title = ?, updated = ?, updated_by = ? WHERE id = ? AND owner_id = ?'); $st->execute([$doc, str($in, 'title', 200), time(), $u['id'], (int)($in['id'] ?? 0), $u['id']]);
    if (!$st->rowCount()) fail('nicht gefunden', 404); out([]);
}
case 'lps_doc': { // Inhalt einer eigenen Freigabe (Besitzerin: Änderungen von App-Admins übernehmen)
    $u = teacher(); $st = db()->prepare('SELECT doc_enc, owner_key, updated, updated_by FROM lpshares WHERE id = ? AND owner_id = ?'); $st->execute([(int)($in['id'] ?? 0), $u['id']]);
    out(['item' => $st->fetch() ?: fail('nicht gefunden', 404)]);
}
/* ---------- App-Admins einer eigenen, geteilten App: dürfen sie für alle Empfänger ändern. Alle Freigaben einer App haben denselben Schlüssel
   (beim Teilen übernommen bzw. beim Ernennen angeglichen) – so kann ein App-Admin mit seinem Schlüssel jede Freigabe neu verschlüsseln. ---------- */
case 'lps_admins': {
    $u = teacher(); $lp = (int)($in['lp_id'] ?? 0); $own = db()->prepare("SELECT 1 FROM lpaths WHERE id = ? AND owner_id = ? AND form = 'app'"); $own->execute([$lp, $u['id']]); if (!$own->fetchColumn()) fail('nicht gefunden', 404);
    $a = db()->prepare('SELECT user_id FROM lpshare_admins WHERE lp_id = ?'); $a->execute([$lp]);
    $s = db()->prepare("SELECT id, owner_key, created FROM lpshares WHERE lp_id = ? AND owner_id = ? AND form = 'app' ORDER BY created, id"); $s->execute([$lp, $u['id']]); $S = $s->fetchAll();
    $k = db()->prepare('SELECT k.user_id, x.pub_key FROM lpshare_keys k JOIN users x ON x.id = k.user_id WHERE k.share_id = ?');
    foreach ($S as &$x) { $k->execute([$x['id']]); $x['keys'] = $k->fetchAll(); }
    out(['admins' => array_map('intval', $a->fetchAll(PDO::FETCH_COLUMN)), 'shares' => $S]);
}
case 'lps_admins_set': { // Besitzerin: App-Admins festlegen; Freigaben mit abweichendem Schlüssel vorher angleichen (rekey)
    $u = teacher(); $lp = (int)($in['lp_id'] ?? 0); $pdo = db();
    $own = $pdo->prepare("SELECT 1 FROM lpaths WHERE id = ? AND owner_id = ? AND form = 'app'"); $own->execute([$lp, $u['id']]); if (!$own->fetchColumn()) fail('nicht gefunden', 404);
    $pdo->beginTransaction();
    foreach ((array)($in['rekey'] ?? []) as $r) {
        $sid = (int)($r['id'] ?? 0); $ok = $pdo->prepare("SELECT 1 FROM lpshares WHERE id = ? AND owner_id = ? AND lp_id = ? AND form = 'app'"); $ok->execute([$sid, $u['id'], $lp]); if (!$ok->fetchColumn()) fail('Freigabe nicht gefunden', 404);
        $pdo->prepare('UPDATE lpshares SET doc_enc = ?, owner_key = ? WHERE id = ?')->execute([str($r, 'doc_enc', 40_000_000, true), str($r, 'owner_key', 4000, true), $sid]);
        $up = $pdo->prepare('UPDATE lpshare_keys SET key_enc = ? WHERE share_id = ? AND user_id = ?');
        foreach ((array)($r['keys'] ?? []) as $k) if (is_string($k['key_enc'] ?? null) && strlen($k['key_enc']) < 4000) $up->execute([$k['key_enc'], $sid, (int)($k['user_id'] ?? 0)]);
    }
    $rec = $pdo->prepare("SELECT DISTINCT k.user_id FROM lpshare_keys k JOIN lpshares s ON s.id = k.share_id WHERE s.lp_id = ? AND s.owner_id = ? AND s.form = 'app'"); $rec->execute([$lp, $u['id']]);
    $R = array_map('intval', $rec->fetchAll(PDO::FETCH_COLUMN)); $want = array_values(array_unique(array_map('intval', (array)($in['users'] ?? []))));
    foreach ($want as $w) if (!in_array($w, $R, true)) fail('App-Admins müssen die App geteilt bekommen haben.');
    $pdo->prepare('DELETE FROM lpshare_admins WHERE lp_id = ?')->execute([$lp]);
    $ins = $pdo->prepare('INSERT INTO lpshare_admins (lp_id, user_id, added) VALUES (?,?,?)'); foreach ($want as $w) $ins->execute([$lp, $w, time()]);
    $pdo->commit(); out(['n' => count($want)]);
}
case 'lps_admin_update': { // App-Admin: neue Fassung für alle Freigaben der App (die Besitzerin übernimmt sie in ihre eigene beim nächsten Öffnen)
    $u = teacher(); $lp = (int)($in['lp_id'] ?? 0); $doc = str($in, 'doc_enc', 40_000_000, true);
    $ok = db()->prepare('SELECT 1 FROM lpshare_admins a JOIN lpshare_keys k ON k.user_id = a.user_id JOIN lpshares s ON s.id = k.share_id AND s.lp_id = a.lp_id WHERE a.lp_id = ? AND a.user_id = ?');
    $ok->execute([$lp, $u['id']]); if (!$ok->fetchColumn()) fail('Du bist (nicht mehr) App-Admin dieser App.', 403);
    $st = db()->prepare("UPDATE lpshares SET doc_enc = ?, title = ?, updated = ?, updated_by = ? WHERE lp_id = ? AND form = 'app' AND owner_id = (SELECT owner_id FROM lpaths WHERE id = ?)");
    $st->execute([$doc, str($in, 'title', 200), time(), $u['id'], $lp, $lp]); out(['n' => $st->rowCount()]);
}
case 'lps_delete': { $u = teacher(); db()->prepare('DELETE FROM lpshares WHERE id = ? AND owner_id = ?')->execute([(int)($in['id'] ?? 0), $u['id']]); out([]); }
case 'lps_inbox': { // mit mir geteilt (ohne Inhalt)
    $u = teacher(); $st = db()->prepare('SELECT s.id, s.lp_id, s.scope, s.title, s.form, s.meta, s.updated, k.state, o.kuerzel, o.name, f.name AS fs_name,
      EXISTS (SELECT 1 FROM lpshare_admins a WHERE a.lp_id = s.lp_id AND a.user_id = k.user_id) AS app_admin FROM lpshare_keys k JOIN lpshares s ON s.id = k.share_id
      JOIN users o ON o.id = s.owner_id LEFT JOIN fachschaften f ON s.scope = \'fs\' AND f.id = s.target WHERE k.user_id = ? AND k.state <> \'ausgeblendet\' ORDER BY s.updated DESC');
    $st->execute([$u['id']]); out(['items' => $st->fetchAll()]);
}
case 'lps_get': { // Inhalt und mein Schlüssel
    $u = teacher(); $st = db()->prepare('SELECT s.doc_enc, s.title, s.form, s.meta, k.key_enc FROM lpshare_keys k JOIN lpshares s ON s.id = k.share_id WHERE k.share_id = ? AND k.user_id = ?');
    $st->execute([(int)($in['id'] ?? 0), $u['id']]); out(['item' => $st->fetch() ?: fail('nicht gefunden', 404)]);
}
case 'lps_state': { // übernommen bzw. ausgeblendet
    $u = teacher(); $s = in_array($in['state'] ?? '', ['uebernommen', 'ausgeblendet', 'neu'], true) ? $in['state'] : fail('state');
    db()->prepare('UPDATE lpshare_keys SET state = ? WHERE share_id = ? AND user_id = ?')->execute([$s, (int)($in['id'] ?? 0), $u['id']]); out([]);
}
case 'lp_plenum': { // Präsentation fürs Plenum zum Lernpfad (Stand der App „Texte & Folien“, mit dem Schlüssel der Lehrkraft verschlüsselt) und Challenge für Schnellere
    $u = teacher(); $pdo = db(); $st = $pdo->prepare('SELECT id, meta, plenum_enc FROM lpaths WHERE id = ? AND owner_id = ?'); $st->execute([(int)($in['id'] ?? 0), $u['id']]);
    $x = $st->fetch() ?: fail('Lernpfad nicht gefunden', 404); $m = json_decode((string)$x['meta'], true) ?: []; $op = (string)($in['op'] ?? 'get');
    if ($op === 'get') out(['plenum_enc' => $x['plenum_enc'], 'ch' => isset($m['ch']) ? (int)$m['ch'] : null]);
    if ($op === 'save') { $m['pl'] = 1; $pdo->prepare('UPDATE lpaths SET plenum_enc = ?, meta = ? WHERE id = ?')->execute([str($in, 'plenum_enc', 30_000_000, true), json_encode($m, JSON_UNESCAPED_UNICODE), $x['id']]); out(['ok' => true]); }
    if ($op === 'del') { unset($m['pl']); $pdo->prepare('UPDATE lpaths SET plenum_enc = NULL, meta = ? WHERE id = ?')->execute([$m ? json_encode($m, JSON_UNESCAPED_UNICODE) : null, $x['id']]); out(['ok' => true]); }
    if ($op === 'ch') { // Challenge für Schnellere verknüpfen (eigene Challenge) oder lösen (0)
        $c = (int)($in['ch'] ?? 0);
        if ($c) { $q = $pdo->prepare("SELECT 1 FROM lpaths WHERE id = ? AND owner_id = ? AND form = 'challenge'"); $q->execute([$c, $u['id']]); if (!$q->fetchColumn()) fail('Challenge nicht gefunden', 404); $m['ch'] = $c; } else unset($m['ch']);
        $pdo->prepare('UPDATE lpaths SET meta = ? WHERE id = ?')->execute([$m ? json_encode($m, JSON_UNESCAPED_UNICODE) : null, $x['id']]); out(['ok' => true]);
    }
    fail('Unbekannt');
}
case 'lp_presi': { // Presi im Lernpaket: HTML-Präsentation, verschlüsselt mit dem Schlüssel der Lehrkraft; meta.pr = Titel, Folienzahl, erste Abschlussfolie (kein Personenbezug)
    $u = teacher(); $pdo = db(); $st = $pdo->prepare('SELECT id, meta FROM lpaths WHERE id = ? AND owner_id = ?'); $st->execute([(int)($in['id'] ?? 0), $u['id']]);
    $x = $st->fetch() ?: fail('Lernpaket nicht gefunden', 404); $m = json_decode((string)$x['meta'], true) ?: []; $op = (string)($in['op'] ?? 'get');
    if ($op === 'get') { $g = $pdo->prepare('SELECT presi_enc FROM lpaths WHERE id = ?'); $g->execute([$x['id']]); out(['presi_enc' => $g->fetchColumn() ?: null, 'pr' => $m['pr'] ?? null]); }
    if ($op === 'save') {
        $p = (array)($in['pr'] ?? []); $n = (int)($p['n'] ?? 0); $ab = (int)($p['ab'] ?? 0);
        $th = (string)($p['th'] ?? ''); $k = !empty($p['k']); // Baukasten-Presi: Theme legt probe beim Zeigen um sie
        $m['pr'] = array_filter(['t' => str($p, 't', 160), 'n' => $n > 0 && $n < 1000 ? $n : null, 'ab' => $ab > 0 && $ab <= $n ? $ab : null, 'f' => in_array($p['f'] ?? '', ['16:9', '4:3'], true) ? $p['f'] : null,
            'k' => $k ? 1 : null, 'th' => $k && in_array($th, PRESI_THEMES, true) ? $th : null, 'at' => time()], fn($v) => $v !== null && $v !== '');
        $pdo->prepare('UPDATE lpaths SET presi_enc = ?, meta = ? WHERE id = ?')->execute([str($in, 'presi_enc', 40_000_000, true), json_encode($m, JSON_UNESCAPED_UNICODE), $x['id']]);
        out(['pr' => $m['pr']]);
    }
    if ($op === 'th') { // nur das Theme wechseln (Presi bleibt unverändert)
        $th = (string)($in['th'] ?? ''); if (empty($m['pr']['k']) || !in_array($th, PRESI_THEMES, true)) fail('Diese Presi hat keinen wählbaren Stil.');
        $m['pr']['th'] = $th; $pdo->prepare('UPDATE lpaths SET meta = ? WHERE id = ?')->execute([json_encode($m, JSON_UNESCAPED_UNICODE), $x['id']]); out(['pr' => $m['pr']]);
    }
    if ($op === 'del') { unset($m['pr']); $pdo->prepare('UPDATE lpaths SET presi_enc = NULL, meta = ? WHERE id = ?')->execute([$m ? json_encode($m, JSON_UNESCAPED_UNICODE) : null, $x['id']]); out(['ok' => true]); }
    fail('Unbekannt');
}
case 'snap_has': { // welche App-Fassungen (Kennzeichen) liegen schon in meiner Ablage?
    $u = teacher(); $hs = array_values(array_filter(array_map('strval', (array)($in['hs'] ?? [])), fn($h) => preg_match('/^[A-Za-z0-9+\/]{16}$/', $h))); if (!$hs || count($hs) > 50) out(['has' => []]);
    $st = db()->prepare('SELECT h FROM lp_appsnaps WHERE owner_id = ? AND h IN (' . implode(',', array_fill(0, count($hs), '?')) . ')'); $st->execute([$u['id'], ...$hs]); out(['has' => $st->fetchAll(PDO::FETCH_COLUMN)]);
}
case 'snap_put': { // eine App-Fassung ablegen (gepackt, verschlüsselt; Inhalt kennt der Server nicht) – vorhandene bleibt
    $u = teacher(); $h = (string)($in['h'] ?? ''); if (!preg_match('/^[A-Za-z0-9+\/]{16}$/', $h)) fail('Kennzeichen ungültig');
    $enc = str($in, 'enc', 40_000_000, true);
    db()->prepare('INSERT OR IGNORE INTO lp_appsnaps (owner_id, h, enc, created) VALUES (?,?,?,?)')->execute([$u['id'], $h, $enc, time()]); out([]);
}
case 'snap_get': { // App-Fassungen holen (nur eigene)
    $u = teacher(); $hs = array_values(array_filter(array_map('strval', (array)($in['hs'] ?? [])), fn($h) => preg_match('/^[A-Za-z0-9+\/]{16}$/', $h))); if (!$hs || count($hs) > 20) out(['snaps' => (object)[]]);
    $st = db()->prepare('SELECT h, enc FROM lp_appsnaps WHERE owner_id = ? AND h IN (' . implode(',', array_fill(0, count($hs), '?')) . ')'); $st->execute([$u['id'], ...$hs]);
    out(['snaps' => (object)$st->fetchAll(PDO::FETCH_KEY_PAIR)]);
}
case 'lp_ready': { // vor dem Löschen eines Lernpakets: was davon liegt noch startklar in eigenen Kursen (vorbereitete Lernzeit mit diesem Lernpaket)
    $u = teacher(); $st = db()->prepare("SELECT n.id, n.title, c.name AS kurs, c.fach, z.presi FROM lzeit z JOIN units n ON n.id = z.unit_id JOIN classes c ON c.id = z.class_id
      WHERE z.lp_id = ? AND z.started IS NULL AND z.ended IS NULL AND n.status = 'bereit' AND c.owner_id = ? ORDER BY c.name, n.id"); $st->execute([(int)($in['id'] ?? 0), $u['id']]);
    out(['ready' => array_map(fn($r) => ['unit' => (int)$r['id'], 'title' => (string)$r['title'], 'kurs' => trim($r['kurs'] . ' ' . $r['fach']), 'presi' => (bool)$r['presi']], $st->fetchAll())]); }
case 'lp_del': { $u = teacher(); db()->prepare("DELETE FROM lpshares WHERE lp_id = ? AND owner_id = ? AND form = 'app'")->execute([(int)($in['id'] ?? 0), $u['id']]); /* geteilte App verschwindet mit ihr */ db()->prepare('DELETE FROM lpaths WHERE id = ? AND owner_id = ?')->execute([(int)($in['id'] ?? 0), $u['id']]); out([]); }
/* ---------- SOL: Lernplan einer Klasse (classes.kind = 'sol'), Lehrkräfte-Schlüssel, Lehrkräfte der Klasse ---------- */
case 'sol_key': { // mein Lehrkräfte-Schlüssel (für meinen öffentlichen Schlüssel verschlüsselt) und wer ihn noch braucht
    $u = teacher(); $pdo = db(); $sc = sol_scope($u);
    $k = $pdo->prepare('SELECT kid FROM sol_tkid WHERE scope = ?'); $k->execute([$sc]); $kid = $k->fetchColumn() ?: null;
    $m = $pdo->prepare('SELECT kid, key_enc FROM sol_tkey WHERE user_id = ?'); $m->execute([$u['id']]); $m = $m->fetch() ?: null;
    if ($m && $m['kid'] !== $kid) { $pdo->prepare('DELETE FROM sol_tkey WHERE user_id = ?')->execute([$u['id']]); $m = null; }
    $pend = [];
    if ($m && !$sc) { $st = $pdo->query('SELECT id, kuerzel, pub_key, acc_sig FROM users WHERE is_demo = 0 AND must_setup = 0 AND pub_key IS NOT NULL AND off_at IS NULL AND id NOT IN (SELECT user_id FROM sol_tkey) ORDER BY id LIMIT 40'); $pend = $st->fetchAll(); }
    $meta = null; if ($m && !$sc) { $q = $pdo->query('SELECT trust_tk, npub, npriv_tk FROM sol_tkid WHERE scope = 0'); $meta = $q->fetch() ?: null; }
    out(['kid' => $kid, 'key_enc' => $m['key_enc'] ?? null, 'pending' => $pend, 'trust_tk' => $meta['trust_tk'] ?? null, 'npub' => $meta['npub'] ?? null, 'npriv_tk' => $meta['npriv_tk'] ?? null]);
}
case 'sol_key_init': { // erste Lehrkraft erzeugt den Schlüssel im Browser; kommen zwei gleichzeitig, gilt der erste
    $u = teacher(); $pdo = db(); $sc = sol_scope($u); $kid = str($in, 'kid', 40, true); $ke = str($in, 'key_enc', 4000, true);
    if (!preg_match('~^[A-Za-z0-9_-]{8,40}$~', $kid)) fail('Schlüssel ungültig');
    $pdo->prepare('INSERT OR IGNORE INTO sol_tkid (scope, kid, created) VALUES (?,?,?)')->execute([$sc, $kid, time()]);
    $k = $pdo->prepare('SELECT kid FROM sol_tkid WHERE scope = ?'); $k->execute([$sc]);
    if ($k->fetchColumn() !== $kid) out(['taken' => true]);
    $pdo->prepare('INSERT OR REPLACE INTO sol_tkey (user_id, kid, key_enc, created) VALUES (?,?,?,?)')->execute([$u['id'], $kid, $ke, time()]);
    out(['ok' => true]);
}
case 'sol_key_give': { // Lehrkräfte-Schlüssel an Kolleginnen und Kollegen weitergeben (nur an echte Konten ohne Schlüssel)
    $u = teacher(); $pdo = db(); if (sol_scope($u)) out(['n' => 0]);
    $m = $pdo->prepare('SELECT t.kid FROM sol_tkey t JOIN sol_tkid i ON i.scope = 0 AND i.kid = t.kid WHERE t.user_id = ?'); $m->execute([$u['id']]); $kid = $m->fetchColumn() ?: fail('Du hast den Schlüssel selbst noch nicht', 403);
    $n = 0; $ok = $pdo->prepare('SELECT 1 FROM users WHERE id = ? AND is_demo = 0 AND must_setup = 0 AND pub_key IS NOT NULL AND off_at IS NULL');
    foreach (array_slice((array)($in['items'] ?? []), 0, 40) as $x) {
        $id = (int)($x['user_id'] ?? 0); $ke = str($x, 'key_enc', 4000, true); $ok->execute([$id]); if (!$ok->fetchColumn()) continue;
        $n += $pdo->prepare('INSERT OR IGNORE INTO sol_tkey (user_id, kid, key_enc, created) VALUES (?,?,?,?)')->execute([$id, $kid, $ke, time()]) ? 1 : 0;
    }
    out(['n' => $n]);
}
/* ---------- Lehrkräfte-Schlüssel: Bestätigung der Konten durch den Admin und verschlüsselte Namen ---------- */
case 'tk_meta_save': { // Admin (mit Lehrkräfte-Schlüssel): Liste der Prüfschlüssel (trust_tk) und – nur einmal – den Namens-Schlüssel ablegen
    $u = admin(); if (sol_scope($u)) fail('Nicht im Demo-Modus');
    $pdo = db(); $has = $pdo->prepare('SELECT 1 FROM sol_tkey t JOIN sol_tkid i ON i.scope = 0 AND i.kid = t.kid WHERE t.user_id = ?'); $has->execute([$u['id']]);
    if (!$has->fetchColumn()) fail('Du hast den Lehrkräfte-Schlüssel noch nicht', 403);
    if (isset($in['trust_tk'])) $pdo->prepare('UPDATE sol_tkid SET trust_tk = ? WHERE scope = 0')->execute([str($in, 'trust_tk', 20000, true)]);
    if (isset($in['npub'])) { if (!b64ok(str($in, 'npub', 400, true))) fail('Schlüssel ungültig');
        $pdo->prepare('UPDATE sol_tkid SET npub = ?, npriv_tk = ? WHERE scope = 0 AND npub IS NULL')->execute([$in['npub'], str($in, 'npriv_tk', 4000, true)]); }
    $q = $pdo->query('SELECT trust_tk, npub, npriv_tk FROM sol_tkid WHERE scope = 0'); out($q->fetch() ?: []);
}
case 'sign_key_save': { // Admin: eigener Prüfschlüssel (privat für den eigenen Schlüssel verschlüsselt)
    $u = admin(); if (!b64ok(str($in, 'sign_pub', 400, true))) fail('Schlüssel ungültig');
    db()->prepare('UPDATE users SET sign_pub = ?, sign_priv = ? WHERE id = ?')->execute([$in['sign_pub'], str($in, 'sign_priv', 4000, true), $u['id']]); out([]);
}
case 'adm_notfall_seen': { admin(); db()->prepare("INSERT INTO settings (k, v, updated) VALUES ('notfall_seen', ?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v, updated = excluded.updated")->execute([(string)time(), time()]); out(['adm' => admin_tasks()]); }
case 'adm_tasks': { $u = teacher(); if (!$u['is_admin'] && empty($u['admin_notify'])) fail('Nicht abonniert', 403); out(['adm' => $u['is_demo'] ? null : admin_tasks()]); }
case 'sign_key_get': { $u = admin(); out(['sign_pub' => $u['sign_pub'] ?? null, 'sign_priv' => $u['sign_priv'] ?? null]); }
case 'acc_sign': { // Admin bestätigt Konten: Unterschrift aus seinem Browser
    $u = admin(); $items = $in['items'] ?? null; if (!is_array($items) || count($items) > 500) fail('Ungültige Liste');
    $st = db()->prepare('UPDATE users SET acc_sig = ?, acc_sig_by = ? WHERE id = ? AND is_demo = 0 AND pub_key IS NOT NULL'); $n = 0;
    foreach ($items as $x) { $sig = (string)($x['sig'] ?? ''); if (!b64ok($sig) || strlen($sig) > 200) continue; $st->execute([$sig, $u['id'], (int)($x['id'] ?? 0)]); $n += $st->rowCount(); }
    out(['n' => $n]);
}
case 'tnames_list': { // verschlüsselte Namen aller Lehrkräfte (öffnen nur Browser mit dem Lehrkräfte-Schlüssel)
    $u = teacher(); if (sol_scope($u)) out(['items' => []]);
    out(['items' => db()->query('SELECT u.id, u.kuerzel, t.enc FROM tnames t JOIN users u ON u.id = t.user_id WHERE u.is_demo = 0')->fetchAll()]);
}
case 'tname_save': { // eigener Name (jede Lehrkraft) bzw. Namen anderer (Admin), vom Browser verschlüsselt
    $u = teacher(); if (sol_scope($u)) fail('Nicht im Demo-Modus');
    if (isset($in['items'])) { if (!$u['is_admin']) fail('Nur für Admins', 403); $ok = db()->prepare('SELECT 1 FROM users WHERE id = ? AND is_demo = 0');
        foreach (array_slice((array)$in['items'], 0, 500) as $x) { $ok->execute([(int)($x['id'] ?? 0)]); if ($ok->fetchColumn()) tname_put((int)$x['id'], $x['enc'] ?? null); } }
    else tname_put((int)$u['id'], $in['enc'] ?? null);
    if (names_enc()) db()->prepare("UPDATE users SET name = '' WHERE id = ?")->execute([$u['id']]);
    out([]);
}
case 'names_switch': { // Admin: Namen nur noch verschlüsselt – Klartext-Namen auf dem Server löschen
    admin(); if (($in['confirm'] ?? '') !== 'NAMEN VERSCHLÜSSELN') fail('Bestätigung fehlt');
    $pdo = db(); $pdo->exec('PRAGMA secure_delete = ON');
    $pdo->prepare("INSERT INTO settings (k, v, updated) VALUES ('names_enc', '1', ?) ON CONFLICT(k) DO UPDATE SET v = '1', updated = excluded.updated")->execute([time()]);
    $n = $pdo->exec("UPDATE users SET name = '' WHERE is_demo = 0 AND name <> ''"); out(['n' => $n]);
}
case 'sol_key_drop': { $u = teacher(); db()->prepare('DELETE FROM sol_tkey WHERE user_id = ?')->execute([$u['id']]); out([]); } // ließ sich nicht öffnen (z. B. neue Schlüssel)
case 'sol_list': { // Lernpläne des Schuljahres mit Klassleitungen, Zahl der Kinder und Lehrkräfte, meine Rolle
    $u = teacher(); $pdo = db(); $sj = str($in, 'schuljahr', 9) ?: schuljahr();
    $vis = $u['is_demo'] ? 'c.owner_id = ' . (int)$u['id'] : 'o.is_demo = 0';
    $st = $pdo->prepare("SELECT c.id, c.name, c.roster_n, c.owner_id, (SELECT COUNT(DISTINCT sid) FROM ucouplings k WHERE k.class_id = c.id AND k.token_hash IS NOT NULL AND k.revoked = 0) AS paired
        FROM classes c JOIN users o ON o.id = c.owner_id WHERE c.kind = 'sol' AND c.schuljahr = ? AND $vis ORDER BY c.name COLLATE NOCASE"); $st->execute([$sj]); $C = $st->fetchAll();
    $ids = implode(',', array_map(fn($c) => (int)$c['id'], $C) ?: [0]);
    $M = $pdo->query("SELECT m.id, m.class_id, m.user_id, m.role, m.status, m.seen, COALESCE(u.kuerzel, m.label) AS kuerzel, u.name FROM sol_members m LEFT JOIN users u ON u.id = m.user_id WHERE m.class_id IN ($ids) ORDER BY m.role DESC, m.created")->fetchAll();
    $Lk = $pdo->query("SELECT l.member_id, l.fach, l.sids IS NOT NULL AS part, json_array_length(COALESCE(l.sids, '[]')) AS n, k.name AS kurs, k.fach AS kfach FROM sol_links l JOIN sol_members m ON m.id = l.member_id LEFT JOIN classes k ON k.id = l.kurs_id WHERE m.class_id IN ($ids)")->fetchAll();
    out(['schuljahr' => $sj, 'items' => array_map(function ($c) use ($M, $Lk, $u) {
        $mm = array_values(array_filter($M, fn($m) => (int)$m['class_id'] === (int)$c['id'])); $me = null; foreach ($mm as $m) if ((int)$m['user_id'] === (int)$u['id']) $me = $m;
        $kl = $me && $me['role'] === 'kl' && $me['status'] === 'aktiv';
        $mine = $me ? array_values(array_map(fn($l) => ['fach' => $l['fach'], 'part' => (bool)$l['part'], 'n' => (int)$l['n'], 'kurs' => $l['kurs'] ? $l['kurs'] . ($l['kfach'] ? ' ' . $l['kfach'] : '') : null], array_filter($Lk, fn($l) => (int)$l['member_id'] === (int)$me['id']))) : [];
        return ['id' => (int)$c['id'], 'name' => $c['name'], 'roster_n' => (int)$c['roster_n'], 'paired' => (int)$c['paired'],
            'kl' => array_values(array_map(fn($m) => $m['kuerzel'], array_filter($mm, fn($m) => $m['role'] === 'kl' && $m['status'] === 'aktiv'))),
            'teachers' => count(array_filter($mm, fn($m) => $m['status'] === 'aktiv')), 'me' => $me ? ['role' => $me['role'], 'status' => $me['status'], 'links' => $mine] : null,
            'new' => $kl ? count(array_filter($mm, fn($m) => $m['role'] === 'fl' && $m['status'] === 'aktiv' && !(int)$m['seen'])) : 0,
            'load' => array_diff_key(sol_load((int)$c['id'], (int)$c['roster_n']), ['per' => 1]), 'over' => sol_over_count((int)$u['id'], (int)$c['id'])];
    }, $C)]);
}
case 'sol_create': { // Klassleitung legt den Lernplan ihrer Klasse an (Schlüssel und Namensliste kommen verschlüsselt aus dem Browser)
    $u = teacher(); $pdo = db(); $sj = str($in, 'schuljahr', 9) ?: schuljahr(); $name = str($in, 'name', 20, true); $now = time();
    $vis = $u['is_demo'] ? 'c.owner_id = ' . (int)$u['id'] : 'o.is_demo = 0';
    $d = $pdo->prepare("SELECT COALESCE((SELECT GROUP_CONCAT(COALESCE(x.kuerzel, m.label), ', ') FROM sol_members m LEFT JOIN users x ON x.id = m.user_id WHERE m.class_id = c.id AND m.role = 'kl'), '') FROM classes c JOIN users o ON o.id = c.owner_id WHERE c.kind = 'sol' AND c.schuljahr = ? AND c.name = ? COLLATE NOCASE AND $vis");
    $d->execute([$sj, $name]); $dup = $d->fetchColumn();
    if ($dup !== false) fail("Für die $name gibt es schon einen Lernplan" . ($dup ? " (Klassleitung $dup)" : '') . '.', 409);
    $other = $u['is_demo'] && !empty($in['demo_kl']) ? str($in, 'demo_kl', 40) : ''; // Demo: Lernplan einer anderen (erfundenen) Klassleitung
    $pdo->beginTransaction();
    $pdo->prepare("INSERT INTO classes (owner_id, schuljahr, name, fach, roster_enc, roster_n, gewicht, oberstufe, created, updated, kind, ukey_enc, sol_key_tk, sol_roster_tk) VALUES (?,?,?,'',?,?,2,0,?,?,'sol',?,?,?)")
        ->execute([$u['id'], $sj, $name, blob($in, 'roster_enc', 600_000), max(0, min(200, (int)($in['roster_n'] ?? 0))), $now, $now, str($in, 'ukey_enc', 4000, true), str($in, 'sol_key_tk', 4000, true), blob($in, 'sol_roster_tk', 600_000)]);
    $id = (int)$pdo->lastInsertId();
    if ($other) $pdo->prepare("INSERT INTO sol_members (class_id, user_id, label, role, status, seen, created) VALUES (?, NULL, ?, 'kl', 'aktiv', 1, ?)")->execute([$id, $other, $now]);
    else $pdo->prepare("INSERT INTO sol_members (class_id, user_id, role, status, seen, created) VALUES (?, ?, 'kl', 'aktiv', 1, ?)")->execute([$id, $u['id'], $now]);
    $pdo->commit(); out(['id' => $id]);
}
case 'sol_get': { // ein Lernplan: Schlüssel und Namensliste (Lehrkräfte-Schlüssel), Lehrkräfte mit Kursen und Teilgruppen, Kopplung
    $u = teacher(); $pdo = db(); $c = sol_plan($u, (int)($in['id'] ?? 0)); $me = sol_me((int)$c['id'], (int)$u['id']);
    $act = sol_names($u, (int)$c['id'], $me);
    $M = $pdo->prepare("SELECT m.id, m.user_id, m.role, m.status, m.seen, m.created, COALESCE(x.kuerzel, m.label) AS kuerzel, x.name FROM sol_members m LEFT JOIN users x ON x.id = m.user_id WHERE m.class_id = ? ORDER BY m.role DESC, m.created"); $M->execute([$c['id']]); $M = $M->fetchAll();
    $L = $pdo->prepare('SELECT l.id, l.member_id, l.kurs_id, l.fach, l.sids, k.name AS kurs, k.fach AS kfach FROM sol_links l JOIN sol_members m ON m.id = l.member_id LEFT JOIN classes k ON k.id = l.kurs_id WHERE m.class_id = ? ORDER BY l.created'); $L->execute([$c['id']]); $L = $L->fetchAll();
    $P = $pdo->prepare('SELECT sid, MAX(last_seen) AS seen FROM ucouplings WHERE class_id = ? AND token_hash IS NOT NULL AND revoked = 0 GROUP BY sid'); $P->execute([$c['id']]);
    out(['plan' => ['id' => (int)$c['id'], 'name' => $c['name'], 'schuljahr' => $c['schuljahr'], 'roster_n' => (int)$c['roster_n'], 'owner' => (int)$c['owner_id'] === (int)$u['id'], 'owner_pub' => $c['opub']],
        'sol_key_tk' => $c['sol_key_tk'], 'sol_roster_tk' => $c['sol_roster_tk'], 'me' => $me ? ['id' => (int)$me['id'], 'role' => $me['role'], 'status' => $me['status']] : null,
        'members' => array_map(fn($m) => ['id' => (int)$m['id'], 'kuerzel' => $m['kuerzel'], 'name' => $m['name'], 'role' => $m['role'], 'status' => $m['status'], 'seen' => (bool)$m['seen'], 'created' => (int)$m['created'], 'self' => (int)$m['user_id'] === (int)$u['id'],
            'links' => array_values(array_map(fn($l) => ['id' => (int)$l['id'], 'kurs_id' => $l['kurs_id'] ? (int)$l['kurs_id'] : null, 'kurs' => $l['kurs'] ? $l['kurs'] . ($l['kfach'] ? ' ' . $l['kfach'] : '') : null, 'fach' => $l['fach'],
                'n' => $l['sids'] === null ? null : count(json_decode($l['sids'], true) ?: []), 'sids' => $act || (int)$m['user_id'] === (int)$u['id'] ? json_decode((string)$l['sids'], true) : null], array_filter($L, fn($l) => (int)$l['member_id'] === (int)$m['id'])))], $M),
        'paired' => $act ? $P->fetchAll(PDO::FETCH_KEY_PAIR) : count($P->fetchAll()), 'names' => $act]);
}
case 'sol_join': { // „Ich unterrichte hier“ (ohne Bestätigung; die Klassleitung kann widersprechen) – je Kurs eine Verbindung mit Fach und Teilgruppe
    $u = teacher(); $pdo = db(); $c = sol_plan($u, (int)($in['id'] ?? 0)); $now = time(); $me = sol_me((int)$c['id'], (int)$u['id']);
    if ($me && $me['status'] !== 'aktiv') fail('Die Klassleitung hat dich aus diesem Lernplan ausgetragen. Wende dich an sie, wenn du doch hier unterrichtest.', 403);
    $kid = (int)($in['kurs_id'] ?? 0) ?: null; $fach = str($in, 'fach', 60); $sids = sol_sids($in['sids'] ?? null);
    if ($kid) { $k = own_class($u, $kid); if ($k['kind'] === 'sol') fail('Kurs ungültig'); if ($fach === '') $fach = (string)$k['fach']; }
    $pdo->beginTransaction();
    if (!$me) { $pdo->prepare("INSERT INTO sol_members (class_id, user_id, role, status, seen, created) VALUES (?, ?, 'fl', 'aktiv', 0, ?)")->execute([$c['id'], $u['id'], $now]); $mid = (int)$pdo->lastInsertId(); } else $mid = (int)$me['id'];
    $lid = (int)($in['link_id'] ?? 0);
    if (!$lid && $kid) { $q = $pdo->prepare('SELECT id FROM sol_links WHERE member_id = ? AND kurs_id = ?'); $q->execute([$mid, $kid]); $lid = (int)$q->fetchColumn(); }
    if ($lid) { $q = $pdo->prepare('UPDATE sol_links SET kurs_id = ?, fach = ?, sids = ? WHERE id = ? AND member_id = ?'); $q->execute([$kid, $fach, $sids, $lid, $mid]); if (!$q->rowCount()) fail('Verbindung nicht gefunden', 404); }
    else $pdo->prepare('INSERT INTO sol_links (member_id, kurs_id, fach, sids, created) VALUES (?,?,?,?,?)')->execute([$mid, $kid, $fach, $sids, $now]);
    $pdo->commit(); out(['ok' => true]);
}
case 'sol_unlink': { // eigene Verbindung (Kurs) lösen; ohne Verbindung bin ich nicht mehr eingetragen (außer als Klassleitung)
    $u = teacher(); $pdo = db(); $c = sol_plan($u, (int)($in['id'] ?? 0)); $me = sol_me((int)$c['id'], (int)$u['id']) ?: fail('Nicht eingetragen', 404);
    $pdo->prepare('DELETE FROM sol_links WHERE id = ? AND member_id = ?')->execute([(int)($in['link_id'] ?? 0), $me['id']]);
    $n = $pdo->prepare('SELECT COUNT(*) FROM sol_links WHERE member_id = ?'); $n->execute([$me['id']]);
    if (!(int)$n->fetchColumn() && $me['role'] !== 'kl' && $me['status'] === 'aktiv') $pdo->prepare('DELETE FROM sol_members WHERE id = ?')->execute([$me['id']]);
    out([]);
}
case 'sol_member': { // Klassleitung: austragen (bleibt gesperrt, bis sie wieder freigibt), freigeben, zweite Klassleitung, gesehen
    $u = teacher(); $pdo = db(); $c = sol_plan($u, (int)($in['id'] ?? 0)); sol_kl($u, (int)$c['id']); $op = (string)($in['op'] ?? '');
    if ($op === 'seen') { $pdo->prepare('UPDATE sol_members SET seen = 1 WHERE class_id = ?')->execute([$c['id']]); out([]); }
    if ($op === 'add_kl') {
        $x = user((int)($in['user_id'] ?? 0)); if (!$x || $x['is_demo'] || $x['must_setup'] || !$x['pub_key']) fail('Lehrkraft nicht gefunden', 404);
        $m = sol_me((int)$c['id'], (int)$x['id']);
        if ($m) $pdo->prepare("UPDATE sol_members SET role = 'kl', status = 'aktiv', seen = 1 WHERE id = ?")->execute([$m['id']]);
        else $pdo->prepare("INSERT INTO sol_members (class_id, user_id, role, status, seen, created) VALUES (?, ?, 'kl', 'aktiv', 1, ?)")->execute([$c['id'], $x['id'], time()]);
        out([]);
    }
    $st = $pdo->prepare('SELECT * FROM sol_members WHERE id = ? AND class_id = ?'); $st->execute([(int)($in['member_id'] ?? 0), $c['id']]); $m = $st->fetch() ?: fail('Lehrkraft nicht gefunden', 404);
    if ((int)$m['user_id'] === (int)$u['id']) fail('Dich selbst kannst du hier nicht austragen.');
    if ($op === 'sperren') $pdo->prepare("UPDATE sol_members SET status = 'gesperrt', role = 'fl', seen = 1 WHERE id = ?")->execute([$m['id']]);
    elseif ($op === 'freigeben') { $pdo->prepare('DELETE FROM sol_members WHERE id = ? AND NOT EXISTS (SELECT 1 FROM sol_links WHERE member_id = ?)')->execute([$m['id'], $m['id']]); $pdo->prepare("UPDATE sol_members SET status = 'aktiv', seen = 1 WHERE id = ?")->execute([$m['id']]); }
    else fail('Unbekannt');
    out([]);
}
case 'sol_roster': { // Klassleitung: Namensliste ändern (für die Lehrkräfte und für die Eigentümerin der Kopplung verschlüsselt)
    $u = teacher(); $c = sol_plan($u, (int)($in['id'] ?? 0)); sol_kl($u, (int)$c['id']);
    db()->prepare('UPDATE classes SET sol_roster_tk = ?, roster_enc = COALESCE(?, roster_enc), roster_n = ?, name = COALESCE(?, name), updated = ? WHERE id = ?')
        ->execute([blob($in, 'sol_roster_tk', 600_000) ?? fail('Namensliste fehlt'), blob($in, 'roster_enc', 600_000), max(0, min(200, (int)($in['roster_n'] ?? 0))), str($in, 'name', 20) ?: null, time(), $c['id']]);
    out([]);
}
case 'sol_delete': { // nur die Klassleitung, der die Kopplung gehört
    $u = teacher(); $c = sol_plan($u, (int)($in['id'] ?? 0)); if ((int)$c['owner_id'] !== (int)$u['id']) fail('Nur die Klassleitung, die den Lernplan angelegt hat', 403);
    db()->prepare('DELETE FROM classes WHERE id = ?')->execute([$c['id']]); out([]);
}
case 'sol_tasks': { // Aufträge eines Lernplans (Inhalt mit dem Klassenschlüssel), Erledigt-Stand und Belastung; Namen-genau nur für die Lehrkräfte der Klasse
    $u = teacher(); $pdo = db(); $c = sol_plan($u, (int)($in['id'] ?? 0)); $me = sol_me((int)$c['id'], (int)$u['id']); $kl = $me && $me['status'] === 'aktiv' && $me['role'] === 'kl'; $now = time(); sol_autoend();
    $act = sol_names($u, (int)$c['id'], $me); // Namen: Lehrkräfte der Klasse – andere nur mit „Vertretung heute“
    $T = $pdo->prepare('SELECT t.*, COALESCE(x.kuerzel, m.label) AS kuerzel, l.fach AS lfach, n.form AS uform, n.title AS utitle FROM sol_tasks t LEFT JOIN units n ON n.id = t.unit_id LEFT JOIN sol_members m ON m.id = t.member_id LEFT JOIN users x ON x.id = t.author_id LEFT JOIN sol_links l ON l.id = t.link_id WHERE t.class_id = ? ORDER BY t.due, t.id');
    $T->execute([$c['id']]); $T = $T->fetchAll(); $S = [];
    if ($T) foreach ($pdo->query('SELECT task_id, sid, state, at FROM sol_status WHERE task_id IN (' . implode(',', array_map(fn($t) => (int)$t['id'], $T)) . ')') as $r) $S[$r['task_id']][$r['sid']] = [$r['state'], (int)$r['at']];
    $load = sol_load((int)$c['id'], (int)$c['roster_n']); if (!$act) unset($load['per']);
    out(['tasks' => array_map(function ($t) use ($S, $act, $kl, $u, $now) {
        $tg = json_decode($t['targets'], true) ?: []; $st = $S[$t['id']] ?? []; $done = 0; $late = 0;
        foreach ($tg as $sid) if (($st[$sid][0] ?? '') === 'erledigt') { $done++; if ($st[$sid][1] > $t['due']) $late++; }
        $mine = (int)$t['author_id'] === (int)$u['id'];
        return ['id' => (int)$t['id'], 'due' => (int)$t['due'], 'minutes' => (int)$t['minutes'], 'late_ok' => (bool)$t['late_ok'], 'kuerzel' => $t['kuerzel'], 'fach' => $t['lfach'], 'link_id' => $t['link_id'] ? (int)$t['link_id'] : null,
            'data_enc' => $t['data_enc'], 'n' => count($tg), 'done' => $done, 'late' => $late, 'over' => $t['due'] < $now, 'over_seen' => (bool)$t['over_seen'], 'mine' => $mine, 'edit' => $mine || $kl, 'created' => (int)$t['created'],
            'targets' => $act ? $tg : null, 'st' => $act ? $st : null, 'unit' => $t['unit_id'] ? ['id' => (int)$t['unit_id'], 'form' => $t['uform'], 'title' => $t['utitle']] : null];
    }, $T), 'load' => $load, 'now' => $now, 'names' => $act, 'vertretung' => $act && !($me && $me['status'] === 'aktiv')]);
}
case 'sol_task_save': { // Auftrag stellen oder ändern (nur Lehrkräfte der Klasse; ändern nur die Verfasserin oder die Klassleitung)
    $u = teacher(); $pdo = db(); $c = sol_plan($u, (int)($in['id'] ?? 0)); $me = sol_me((int)$c['id'], (int)$u['id']); $now = time();
    if (!$me || $me['status'] !== 'aktiv') fail('Aufträge stellen nur die Lehrkräfte der Klasse – trag dich zuerst ein („Ich unterrichte hier“).', 403);
    $due = (int)($in['due'] ?? 0); if ($due < $now - 86400 || $due > $now + 366 * 86400) fail('Bitte eine Fälligkeit in den nächsten zwölf Monaten wählen.');
    $min = (int)($in['minutes'] ?? 0); if ($min < 1 || $min > 600) fail('Bitte die Bearbeitungszeit in Minuten angeben (1–600).');
    $data = str($in, 'data_enc', 200_000, true); $lid = (int)($in['link_id'] ?? 0); $link = null;
    if ($lid) { $q = $pdo->prepare('SELECT * FROM sol_links WHERE id = ? AND member_id = ?'); $q->execute([$lid, $me['id']]); $link = $q->fetch() ?: fail('Verbindung nicht gefunden', 404); }
    elseif ($me['role'] !== 'kl') fail('Bitte zuerst deinen Kurs bzw. dein Fach verbinden.');
    $tg = sol_targets($in['targets'] ?? null, $link && $link['sids'] !== null ? json_decode($link['sids'], true) : null);
    $tid = (int)($in['task_id'] ?? 0);
    if ($tid) {
        $q = $pdo->prepare('SELECT * FROM sol_tasks WHERE id = ? AND class_id = ?'); $q->execute([$tid, $c['id']]); $t = $q->fetch() ?: fail('Auftrag nicht gefunden', 404);
        if ((int)$t['author_id'] !== (int)$u['id'] && $me['role'] !== 'kl') fail('Ändern kann nur, wer den Auftrag gestellt hat (oder die Klassleitung).', 403);
        $pdo->prepare('UPDATE sol_tasks SET due = ?, minutes = ?, late_ok = ?, targets = ?, data_enc = ?, updated = ? WHERE id = ?')->execute([$due, $min, !empty($in['late_ok']) ? 1 : 0, $tg, $data, $now, $tid]);
        if ($t['unit_id']) $pdo->prepare("UPDATE units SET targets = ?, status = CASE WHEN ? > ? OR ? THEN 'laeuft' ELSE status END, ended = CASE WHEN ? > ? OR ? THEN NULL ELSE ended END WHERE id = ?")
            ->execute([$tg, $due, $now, !empty($in['late_ok']) ? 1 : 0, $due, $now, !empty($in['late_ok']) ? 1 : 0, $t['unit_id']]); // neue Fälligkeit oder Nachreichen: läuft wieder
    } else {
        $pdo->prepare('INSERT INTO sol_tasks (class_id, member_id, link_id, author_id, kurs_id, due, minutes, late_ok, targets, data_enc, created, updated) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)')
            ->execute([$c['id'], $me['id'], $link ? $link['id'] : null, $u['id'], $link ? $link['kurs_id'] : null, $due, $min, !empty($in['late_ok']) ? 1 : 0, $tg, $data, $now, $now]);
        $tid = (int)$pdo->lastInsertId();
        if (!empty($in['unit']) && is_array($in['unit'])) { $x = $in['unit']; $form = in_array($x['form'] ?? '', ['lernpfad', 'challenge'], true) ? $x['form'] : 'lernpfad'; // Lernpfad/Challenge: Einheit im Lernplan, Stand für mich
            $pdo->prepare("INSERT INTO units (class_id, title, form, doc_enc, targets, status, started, author_id) VALUES (?,?,?,?,?,'laeuft',?,?)")->execute([$c['id'], str($x, 'title', 200), $form, str($x, 'doc_enc', 40_000_000, true), $tg, $now, $u['id']]);
            $pdo->prepare('UPDATE sol_tasks SET unit_id = ? WHERE id = ?')->execute([(int)$pdo->lastInsertId(), $tid]); }
    }
    out(['id' => $tid]);
}
case 'sol_task_del': {
    $u = teacher(); $pdo = db(); $q = $pdo->prepare('SELECT * FROM sol_tasks WHERE id = ?'); $q->execute([(int)($in['task_id'] ?? 0)]); $t = $q->fetch() ?: fail('Auftrag nicht gefunden', 404);
    $c = sol_plan($u, (int)$t['class_id']); $me = sol_me((int)$c['id'], (int)$u['id']);
    if ((int)$t['author_id'] !== (int)$u['id'] && !($me && $me['role'] === 'kl' && $me['status'] === 'aktiv')) fail('Löschen kann nur, wer den Auftrag gestellt hat (oder die Klassleitung).', 403);
    $pdo->prepare('DELETE FROM sol_tasks WHERE id = ?')->execute([$t['id']]); if ($t['unit_id']) $pdo->prepare('DELETE FROM units WHERE id = ?')->execute([$t['unit_id']]); out([]);
}
case 'sol_kurs': { // „＋ SOL-Auftrag“ im Kurs: mit welchem Lernplan ist der Kurs verbunden – sonst die Lernpläne des Schuljahres zur Auswahl
    $u = teacher(); $pdo = db(); $k = own_class($u, (int)($in['kurs_id'] ?? 0)); if ($k['kind'] === 'sol') fail('Kurs ungültig');
    $q = $pdo->prepare("SELECT l.id AS link_id, m.class_id AS plan_id, c.name FROM sol_links l JOIN sol_members m ON m.id = l.member_id AND m.user_id = ? AND m.status = 'aktiv' JOIN classes c ON c.id = m.class_id WHERE l.kurs_id = ?");
    $q->execute([$u['id'], $k['id']]); $L = $q->fetchAll();
    $vis = $u['is_demo'] ? 'c.owner_id = ' . (int)$u['id'] : 'o.is_demo = 0';
    $P = $pdo->prepare("SELECT c.id, c.name FROM classes c JOIN users o ON o.id = c.owner_id WHERE c.kind = 'sol' AND c.schuljahr = ? AND $vis ORDER BY c.name COLLATE NOCASE"); $P->execute([$k['schuljahr']]);
    out(['links' => $L, 'plans' => $P->fetchAll(), 'kurs' => ['id' => (int)$k['id'], 'name' => $k['name'], 'fach' => $k['fach'], 'schuljahr' => $k['schuljahr']]]);
}
case 'ut_sol_set': { // Kind: Auftrag anfangen, abhaken oder zurückholen; nach der Fälligkeit nur, wenn Nachreichen erlaubt ist
    $pdo = db(); $k = ucoupling($in); if ($k['kind'] !== 'sol') fail('Das ist kein Lernplan.', 400); $now = time();
    $q = $pdo->prepare('SELECT * FROM sol_tasks WHERE id = ? AND class_id = ?'); $q->execute([(int)($in['task'] ?? 0), $k['class_id']]); $t = $q->fetch() ?: fail('Auftrag nicht gefunden', 404);
    if (!in_array($k['sid'], json_decode($t['targets'], true) ?: [], true)) fail('Dieser Auftrag ist nicht für dich.', 403);
    $st = (string)($in['state'] ?? ''); if (!in_array($st, ['neu', 'arbeit', 'erledigt'], true)) fail('Ungültig');
    if ($t['due'] < $now && !$t['late_ok']) fail('Die Fälligkeit ist vorbei – dieser Auftrag lässt sich nicht mehr ändern.', 409);
    $pdo->prepare('INSERT INTO sol_status (task_id, sid, state, at) VALUES (?,?,?,?) ON CONFLICT(task_id, sid) DO UPDATE SET state = excluded.state, at = excluded.at')->execute([$t['id'], $k['sid'], $st, $now]);
    $pdo->prepare('UPDATE ucouplings SET last_seen = ? WHERE id = ?')->execute([$now, $k['id']]);
    out(['state' => $st, 'at' => $now]);
}
case 'sol_over_seen': { // Lehrkraft hat die Übersicht „nicht erledigt“ ihrer fälligen Aufträge gesehen
    $u = teacher(); $c = sol_plan($u, (int)($in['id'] ?? 0));
    db()->prepare('UPDATE sol_tasks SET over_seen = 1 WHERE class_id = ? AND author_id = ? AND due < ?')->execute([$c['id'], $u['id'], time()]); out(['n' => sol_over_count((int)$u['id'])]);
}
case 'sol_kurs_stat': { // Kursstatistik: SOL-Aufträge aus diesem Kurs mit dem Stand je Kind (Namen aus der Namensliste des Lernplans)
    $u = teacher(); $pdo = db(); $k = own_class($u, (int)($in['kurs_id'] ?? 0));
    $T = $pdo->prepare('SELECT t.id, t.class_id, t.due, t.minutes, t.late_ok, t.targets, t.data_enc FROM sol_tasks t WHERE t.kurs_id = ? AND t.author_id = ? ORDER BY t.due'); $T->execute([$k['id'], $u['id']]); $T = $T->fetchAll();
    $S = []; if ($T) foreach ($pdo->query('SELECT task_id, sid, state, at FROM sol_status WHERE task_id IN (' . implode(',', array_map(fn($t) => (int)$t['id'], $T)) . ')') as $r) $S[$r['task_id']][$r['sid']] = [$r['state'], (int)$r['at']];
    $plans = []; foreach (array_unique(array_map(fn($t) => (int)$t['class_id'], $T)) as $pid) { $c = sol_plan($u, $pid); $plans[] = ['id' => $pid, 'name' => $c['name'], 'sol_key_tk' => $c['sol_key_tk'], 'sol_roster_tk' => $c['sol_roster_tk']]; }
    out(['tasks' => array_map(fn($t) => ['id' => (int)$t['id'], 'plan' => (int)$t['class_id'], 'due' => (int)$t['due'], 'minutes' => (int)$t['minutes'], 'late_ok' => (bool)$t['late_ok'], 'targets' => json_decode($t['targets'], true), 'data_enc' => $t['data_enc'], 'st' => $S[$t['id']] ?? []], $T), 'plans' => $plans, 'now' => time()]);
}
case 'sol_vertretung': { // „Vertretung heute“: Lehrkraft, die nicht zur Klasse gehört, sieht heute die Namen beim Erledigt-Stand (wird protokolliert)
    $u = teacher(); $c = sol_plan($u, (int)($in['id'] ?? 0)); $me = sol_me((int)$c['id'], (int)$u['id']);
    if ($me && $me['status'] !== 'aktiv') fail('Die Klassleitung hat dich aus diesem Lernplan ausgetragen.', 403);
    db()->prepare('INSERT OR IGNORE INTO sol_vertretung (class_id, user_id, day, at) VALUES (?,?,?,?)')->execute([$c['id'], $u['id'], sol_today(), time()]); out([]);
}
case 'sol_vlog': { // Klassleitung: wer hat „Vertretung heute“ genutzt (letzte 60 Tage)
    $u = teacher(); $c = sol_plan($u, (int)($in['id'] ?? 0)); sol_kl($u, (int)$c['id']);
    $q = db()->prepare('SELECT v.day, v.at, x.kuerzel, x.name FROM sol_vertretung v JOIN users x ON x.id = v.user_id WHERE v.class_id = ? AND v.at > ? ORDER BY v.at DESC LIMIT 100'); $q->execute([$c['id'], time() - 60 * 86400]);
    out(['items' => $q->fetchAll()]);
}
case 'pp_get': { // Prüfungsplan des Lernplans: Einträge, digitale Prüfungen, Grenzen, Terminbeauftragte (Kennungen), Protokoll (Klassleitung)
    $u = teacher(); $c = sol_plan($u, (int)($in['id'] ?? 0)); $me = sol_me((int)$c['id'], (int)$u['id']); $act = $me && $me['status'] === 'aktiv'; $kl = $act && $me['role'] === 'kl';
    if (!$act && !sol_names($u, (int)$c['id'], $me)) fail('Den Prüfungsplan sehen die Lehrkräfte der Klasse.', 403);
    $L = []; if ($kl) { $q = db()->prepare('SELECT l.op, l.data_enc, l.by_sid, l.at, x.kuerzel FROM pdates_log l LEFT JOIN users x ON x.id = l.by_user WHERE l.class_id = ? ORDER BY l.at DESC, l.id DESC LIMIT 80'); $q->execute([$c['id']]); $L = $q->fetchAll(); }
    $K = []; foreach (pp_entries((int)$c['id']) as $e) $K[] = $e['by_user']; $names = [];
    if ($K = array_values(array_unique(array_filter($K)))) { $q = db()->prepare('SELECT id, kuerzel FROM users WHERE id IN (' . implode(',', array_fill(0, count($K), '?')) . ')'); $q->execute($K); foreach ($q->fetchAll() as $x) $names[(int)$x['id']] = $x['kuerzel']; }
    out(['entries' => pp_entries((int)$c['id']), 'exams' => pp_exams((int)$c['id']), 'rules' => pp_rules(), 'roles' => pp_roles((int)$c['id']), 'log' => $L, 'kuerzel' => (object)$names, 'edit' => $act, 'kl' => $kl, 'sol_key_tk' => $c['sol_key_tk'], 'sol_roster_tk' => $c['sol_roster_tk']]);
}
case 'pp_save': { // Lehrkraft der Klasse: Termin anlegen, ändern, löschen
    $u = teacher(); $c = sol_plan($u, (int)($in['id'] ?? 0)); $me = sol_me((int)$c['id'], (int)$u['id']); if (!$me || $me['status'] !== 'aktiv') fail('Termine tragen die Lehrkräfte der Klasse ein.', 403);
    out(pp_put((int)$c['id'], $in, null, (int)$u['id']));
}
case 'pp_role': { // Klassleitung: Rolle „Terminbeauftragte:r“ vergeben oder entziehen (höchstens zwei)
    $u = teacher(); $c = sol_plan($u, (int)($in['id'] ?? 0)); sol_kl($u, (int)$c['id']); $sid = str($in, 'sid', 40, true); if (!preg_match('~^[A-Za-z0-9_-]{1,40}$~', $sid)) fail('Kennung ungültig');
    if (!empty($in['on'])) { $R = pp_roles((int)$c['id']); if (!in_array($sid, $R, true) && count($R) >= PP_MAX) fail('Höchstens ' . PP_MAX . ' Terminbeauftragte je Klasse – nimm zuerst jemandem die Rolle.');
        db()->prepare('INSERT OR IGNORE INTO uroles (class_id, sid, role, created) VALUES (?,?,?,?)')->execute([$c['id'], $sid, PP_ROLE, time()]); }
    else db()->prepare('DELETE FROM uroles WHERE class_id = ? AND sid = ? AND role = ?')->execute([$c['id'], $sid, PP_ROLE]);
    out(['roles' => pp_roles((int)$c['id'])]);
}
case 'ut_pp_save': { // Schüler-Gerät (Terminbeauftragte:r): Termin anlegen, ändern, löschen
    $k = ucoupling($in); if ($k['kind'] !== 'sol') fail('Nur im Lernplan', 400);
    if (!in_array((string)$k['sid'], pp_roles((int)$k['class_id']), true)) fail('Termine eintragen dürfen nur die Terminbeauftragten der Klasse.', 403);
    out(pp_put((int)$k['class_id'], $in, (string)$k['sid'], null));
}
case 'sol_demo': { // Demo-Modus: erfundene Lehrkräfte mit Fach und Teilgruppe in einen eigenen Lernplan setzen
    $u = teacher(); if (!$u['is_demo']) fail('Nur im Demo-Modus', 403); $pdo = db(); $c = sol_plan($u, (int)($in['id'] ?? 0)); $now = time();
    foreach (array_slice((array)($in['members'] ?? []), 0, 12) as $i => $x) {
        $pdo->prepare('INSERT INTO sol_members (class_id, user_id, label, role, status, seen, created) VALUES (?, NULL, ?, ?, ?, ?, ?)')
            ->execute([$c['id'], str($x, 'label', 40, true), ($x['role'] ?? '') === 'kl' ? 'kl' : 'fl', ($x['status'] ?? '') === 'gesperrt' ? 'gesperrt' : 'aktiv', !empty($x['seen']) ? 1 : 0, $now - 3600 * (12 - $i)]);
        $mid = (int)$pdo->lastInsertId();
        $lid = null; if (!empty($x['fach'])) { $pdo->prepare('INSERT INTO sol_links (member_id, kurs_id, fach, sids, created) VALUES (?, NULL, ?, ?, ?)')->execute([$mid, str($x, 'fach', 60), sol_sids($x['sids'] ?? null), $now]); $lid = (int)$pdo->lastInsertId(); }
        foreach (array_slice((array)($x['tasks'] ?? []), 0, 6) as $t) {
            $pdo->prepare('INSERT INTO sol_tasks (class_id, member_id, link_id, author_id, due, minutes, late_ok, targets, data_enc, created, updated) VALUES (?,?,?,NULL,?,?,?,?,?,?,?)')
                ->execute([$c['id'], $mid, $lid, $now + (int)($t['due'] ?? 0), max(1, min(600, (int)($t['minutes'] ?? 20))), !empty($t['late_ok']) ? 1 : 0, sol_targets($t['targets'] ?? null, null), str($t, 'data_enc', 200_000, true), $now - 86400 * 3, $now - 86400 * 3]);
            $tid = (int)$pdo->lastInsertId();
            foreach (array_slice((array)($t['status'] ?? []), 0, 60) as $z) $pdo->prepare('INSERT OR REPLACE INTO sol_status (task_id, sid, state, at) VALUES (?,?,?,?)')->execute([$tid, str($z, 'sid', 40, true), in_array($z['state'] ?? '', ['arbeit', 'erledigt'], true) ? $z['state'] : 'neu', $now + (int)($z['at'] ?? 0)]);
        }
    }
    out([]);
}
case 'ut_classes': { // Klassen des Schuljahres mit Anzahl gekoppelter Schüler und laufender Einheiten
    $u = teacher(); $sj = str($in, 'schuljahr', 9) ?: schuljahr();
    $st = db()->prepare("SELECT c.id, c.name, c.fach, c.roster_n, (SELECT COUNT(DISTINCT sid) FROM ucouplings k WHERE k.class_id = c.id AND k.token_hash IS NOT NULL AND k.revoked = 0) AS paired,
        (SELECT COUNT(*) FROM units n WHERE n.class_id = c.id AND n.status = 'laeuft') AS running, (SELECT COUNT(*) FROM units n WHERE n.class_id = c.id) AS units
        FROM classes c WHERE c.owner_id = ? AND c.kind <> 'sol' AND c.schuljahr = ? ORDER BY c.name COLLATE NOCASE, c.fach");
    $st->execute([$u['id'], $sj]); out(['schuljahr' => $sj, 'items' => $st->fetchAll()]);
}
case 'ut_overview': { // Modul Unterricht, Übersicht: je Kurs die Einheiten mit Zahlen (ohne Namen), laufende Lernzeit, Lernzeiten mit Presi
    $u = teacher(); $sj = str($in, 'schuljahr', 9) ?: schuljahr(); $pdo = db();
    $st = $pdo->prepare("SELECT c.id, c.name, c.fach, c.roster_n, c.hidden, c.plan_id, c.plan_enc, (SELECT COUNT(DISTINCT sid) FROM ucouplings k WHERE k.class_id = c.id AND k.token_hash IS NOT NULL AND k.revoked = 0) AS paired
        FROM classes c WHERE c.owner_id = ? AND c.kind <> 'sol' AND c.schuljahr = ? ORDER BY c.name COLLATE NOCASE, c.fach");
    $st->execute([$u['id'], $sj]); $C = $st->fetchAll(); $ids = array_map(fn($c) => (int)$c['id'], $C); $U = []; $N = []; $LZ = []; $LP = [];
    if ($ids) {
        $in_ = implode(',', $ids);
        foreach ($ids as $cid) { lz_sweep($cid); $z = lz_active($cid); if ($z) $LZ[$cid] = lz_out($z); }
        $U = $pdo->query("SELECT id, class_id, title, form, targets, status, started, ended, after_id, with_id, solo, start_at, end_at FROM units WHERE class_id IN ($in_) ORDER BY started DESC")->fetchAll();
        $uids = implode(',', array_map(fn($x) => (int)$x['id'], $U) ?: [0]);
        foreach ($pdo->query("SELECT unit_id, COUNT(*) AS n_on, COUNT(submitted) AS n_sub FROM uprogress WHERE unit_id IN ($uids) GROUP BY unit_id") as $r) $N[(int)$r['unit_id']] = ['on' => (int)$r['n_on'], 'sub' => (int)$r['n_sub']];
        $LP = array_map(fn($x) => ['unit' => (int)$x['unit_id'], 'lp' => (int)$x['lp_id']], $pdo->query("SELECT unit_id, lp_id FROM lzeit WHERE class_id IN ($in_) AND presi = 1 AND started IS NOT NULL AND lp_id IS NOT NULL")->fetchAll());
    }
    out(['schuljahr' => $sj, 'now' => time(), 'classes' => $C, 'units' => $U, 'counts' => $N, 'lz' => $LZ, 'lz_presi' => $LP]);
}
case 'ut_class': {
    $u = teacher(); $c = own_class($u, (int)($in['id'] ?? 0)); $pdo = db(); lz_sweep((int)$c['id']);
    if ((int)$c['leih']) leih_sweep((int)$c['id']);
    $k = $pdo->prepare('SELECT id, sid, created, paired, last_seen, revoked, (qr_hash IS NOT NULL AND token_hash IS NULL) AS open, name_enc, out_reason, out_at, note FROM ucouplings WHERE class_id = ? ORDER BY id'); $k->execute([$c['id']]);
    $n = $pdo->prepare('SELECT id, title, form, targets, status, started, ended, doc_v, after_id, with_id, solo, start_at, end_at, prev_doc_enc IS NOT NULL AS has_prev FROM units WHERE class_id = ? ORDER BY started DESC'); $n->execute([$c['id']]); sol_autoend();
    $sn = $pdo->prepare('SELECT n.id, n.title, n.form, n.targets, n.status, n.started, n.ended, n.doc_v, n.start_at, n.end_at, n.prev_doc_enc IS NOT NULL AS has_prev, n.class_id, t.id AS task_id, t.due, t.late_ok FROM units n JOIN sol_tasks t ON t.unit_id = n.id WHERE t.kurs_id = ? AND n.author_id = ? ORDER BY n.started DESC');
    $sn->execute([$c['id'], $u['id']]); $SU = array_map(fn($x) => array_diff_key($x, ['task_id' => 1, 'due' => 1, 'late_ok' => 1]) + ['sol' => ['plan' => (int)$x['class_id'], 'task' => (int)$x['task_id'], 'due' => (int)$x['due'], 'late_ok' => (bool)$x['late_ok']]], $sn->fetchAll());
    $SP = []; foreach (array_unique(array_map(fn($x) => $x['sol']['plan'], $SU)) as $pid) { try { $pc = sol_plan($u, $pid); $SP[] = ['id' => $pid, 'name' => $pc['name'], 'sol_key_tk' => $pc['sol_key_tk'], 'sol_roster_tk' => $pc['sol_roster_tk']]; } catch (Throwable $e) { } }
    $tu = (int)($c['tafel_until'] ?? 0) > time() && $c['tafel_hash'] ? (int)$c['tafel_until'] : null;
    $lp = $pdo->prepare('SELECT unit_id, lp_id FROM lzeit WHERE class_id = ? AND presi = 1 AND started IS NOT NULL AND lp_id IS NOT NULL'); $lp->execute([$c['id']]); // frühere Lernzeiten mit Presi (Karten im Lernzeit-Look)
    $LP = array_map(fn($x) => ['unit' => (int)$x['unit_id'], 'lp' => (int)$x['lp_id']], $lp->fetchAll());
    out(lz_teacher((int)$c['id']) + ['lz_presi' => $LP, 'class' => ['id' => (int)$c['id'], 'name' => $c['name'], 'fach' => $c['fach'], 'kind' => $c['kind'], 'leih' => !empty($c['leih']), 'schuljahr' => $c['schuljahr'], 'tafel_until' => $tu, 'apps' => json_decode((string)($c['apps'] ?? ''), true) ?: [], 'lz_cfg' => json_decode((string)($c['lz_cfg'] ?? ''), true) ?: null, 'plan_id' => (int)($c['plan_id'] ?? 0) ?: null, 'plan_enc' => $c['plan_enc'] ?? null, 'oberstufe' => !empty($c['oberstufe']), 'sep_enc' => $c['sep_enc'] ?? null, 'names_enc' => $c['names_enc'] ?? null, 'wishes' => (function () use ($c) { wish_sweep((int)$c['id']); $q = db()->prepare('SELECT sid, data_enc, at, seen FROM sep_wish WHERE class_id = ? ORDER BY at'); $q->execute([$c['id']]); return $q->fetchAll(); })()], 'ukey_enc' => $c['ukey_enc'], 'apps' => uapps(), 'couplings' => $k->fetchAll(), 'units' => array_merge($n->fetchAll(), $SU), 'sol_plans' => $SP, 'now' => time()]);
}
case 'ut_key': { // Klassenschlüssel einmalig hinterlegen (ein vorhandener bleibt – gedruckte QR-Codes enthalten ihn)
    $u = teacher(); $c = own_class($u, (int)($in['id'] ?? 0)); $k = blob($in, 'ukey_enc', 4000) ?: fail('Schlüssel fehlt');
    db()->prepare('UPDATE classes SET ukey_enc = ? WHERE id = ? AND ukey_enc IS NULL')->execute([$k, $c['id']]);
    out(['ukey_enc' => own_class($u, (int)$c['id'])['ukey_enc']]);
}
case 'ut_qr': { // neue QR-Codes: je Schüler ein Einmal-Geheimnis (nur der Hash liegt hier); noch nicht benutzte ältere verfallen
    $u = teacher(); $c = own_class($u, (int)($in['id'] ?? 0)); $pdo = db(); $pdo->beginTransaction();
    foreach ((array)($in['items'] ?? []) as $x) {
        $sid = str($x, 'sid', 40, true); $h = (string)($x['qr_hash'] ?? ''); if (!preg_match('~^[0-9a-f]{64}$~', $h)) fail('QR-Code ungültig');
        $pdo->prepare('DELETE FROM ucouplings WHERE class_id = ? AND sid = ? AND token_hash IS NULL')->execute([$c['id'], $sid]);
        $pdo->prepare('INSERT INTO ucouplings (class_id, sid, qr_hash, created) VALUES (?,?,?,?)')->execute([$c['id'], $sid, $h, time()]);
    }
    $pdo->commit(); out([]);
}
case 'ut_qr_add': { // Inbox: zusätzliche Einmal-Geheimnisse je Kennung (für jedes Gerät eines Kindes eins) – ältere, auch gedruckte QR-Codes bleiben gültig
    $u = teacher(); $c = own_class($u, (int)($in['id'] ?? 0)); $pdo = db(); $pdo->beginTransaction();
    foreach (array_slice((array)($in['items'] ?? []), 0, 300) as $x) {
        $sid = str($x, 'sid', 40, true); $h = (string)($x['qr_hash'] ?? ''); if (!preg_match('~^[0-9a-f]{64}$~', $h)) fail('Code ungültig');
        $n = $pdo->prepare('SELECT COUNT(*) FROM ucouplings WHERE class_id = ? AND sid = ? AND token_hash IS NULL'); $n->execute([$c['id'], $sid]);
        if ((int)$n->fetchColumn() >= 8) $pdo->prepare('DELETE FROM ucouplings WHERE id = (SELECT MIN(id) FROM ucouplings WHERE class_id = ? AND sid = ? AND token_hash IS NULL)')->execute([$c['id'], $sid]);
        $pdo->prepare('INSERT INTO ucouplings (class_id, sid, qr_hash, created) VALUES (?,?,?,?)')->execute([$c['id'], $sid, $h, time()]);
    }
    $pdo->commit(); out([]);
}
case 'ut_tafel': { // Tafel-QR-Code öffnen (15 Minuten, neues Geheimnis und neue PIN – beide kennt der Server nur als Hash) oder beenden
    $u = teacher(); $c = own_class($u, (int)($in['id'] ?? 0)); $pdo = db();
    if (($in['op'] ?? '') === 'end') { $pdo->prepare('UPDATE classes SET tafel_hash = NULL, tafel_pin = NULL, tafel_until = NULL, tafel_fails = 0 WHERE id = ?')->execute([$c['id']]); out([]); }
    if (($in['op'] ?? '') === 'more') { // denselben Code verlängern (QR-Folie am Ende der Eröffnung, solange sie zu sehen ist); Fehlversuche zählen weiter
        $until = time() + 15 * 60; $q = $pdo->prepare('UPDATE classes SET tafel_until = ? WHERE id = ? AND tafel_hash IS NOT NULL AND tafel_hash = ?'); $q->execute([$until, $c['id'], (string)($in['hash'] ?? '')]);
        if (!$q->rowCount()) fail('Dieser Tafel-Code gilt nicht mehr.', 409);
        out(['until' => $until, 'now' => time()]);
    }
    $h = (string)($in['hash'] ?? ''); $p = (string)($in['pin_hash'] ?? '');
    if (!preg_match('~^[0-9a-f]{64}$~', $h) || !preg_match('~^[0-9a-f]{64}$~', $p)) fail('Tafel-Code ungültig');
    $until = time() + 15 * 60;
    $pdo->prepare('UPDATE classes SET tafel_hash = ?, tafel_pin = ?, tafel_until = ?, tafel_fails = 0 WHERE id = ?')->execute([$h, $p, $until, $c['id']]);
    out(['until' => $until, 'now' => time()]);
}
case 'ut_merge': { // selbst eingetragene Person (Tafel-QR-Code) einem Namen der Klasse zuordnen: Kopplungen, Bearbeitungsstände und Empfängerlisten umschreiben
    $u = teacher(); $c = own_class($u, (int)($in['id'] ?? 0)); $pdo = db();
    $from = str($in, 'from', 40, true); $to = str($in, 'to', 40, true);
    if ($from[0] !== 'T') fail('Nur selbst eingetragene Namen lassen sich zuordnen.');
    $pdo->beginTransaction();
    if ($from === $to) { $pdo->prepare('UPDATE ucouplings SET name_enc = NULL WHERE class_id = ? AND sid = ?')->execute([$c['id'], $from]); $pdo->commit(); out([]); } // in die Namensliste aufgenommen
    $pdo->prepare('UPDATE ucouplings SET sid = ?, name_enc = NULL WHERE class_id = ? AND sid = ?')->execute([$to, $c['id'], $from]);
    $pdo->prepare('UPDATE lti_links SET sid = ? WHERE class_id = ? AND sid = ?')->execute([$to, $c['id'], $from]); // ByCS-Verknüpfung zieht mit
    $st = $pdo->prepare('SELECT p.unit_id, p.updated, p.submitted, q.updated AS t2, q.submitted AS s2 FROM uprogress p JOIN units n ON n.id = p.unit_id LEFT JOIN uprogress q ON q.unit_id = p.unit_id AND q.sid = ? WHERE n.class_id = ? AND p.sid = ?');
    $st->execute([$to, $c['id'], $from]);
    foreach ($st->fetchAll() as $x) {
        if ($x['t2'] !== null) { // beide haben an derselben Einheit gearbeitet: der neuere Stand bleibt, eine Abgabe geht nicht verloren
            $keepFrom = (int)$x['updated'] >= (int)$x['t2']; $sub = $x['submitted'] ?: $x['s2'];
            if ($keepFrom) { $pdo->prepare('DELETE FROM uprogress WHERE unit_id = ? AND sid = ?')->execute([$x['unit_id'], $to]); $pdo->prepare('UPDATE uprogress SET sid = ?, submitted = ? WHERE unit_id = ? AND sid = ?')->execute([$to, $sub, $x['unit_id'], $from]); }
            else { $pdo->prepare('DELETE FROM uprogress WHERE unit_id = ? AND sid = ?')->execute([$x['unit_id'], $from]); $pdo->prepare('UPDATE uprogress SET submitted = ? WHERE unit_id = ? AND sid = ?')->execute([$sub, $x['unit_id'], $to]); }
        } else $pdo->prepare('UPDATE uprogress SET sid = ? WHERE unit_id = ? AND sid = ?')->execute([$to, $x['unit_id'], $from]);
    }
    $pdo->prepare('UPDATE OR IGNORE uedit SET sid = ? WHERE sid = ? AND unit_id IN (SELECT id FROM units WHERE class_id = ?)')->execute([$to, $from, $c['id']]);
    $pdo->prepare('DELETE FROM uedit WHERE sid = ? AND unit_id IN (SELECT id FROM units WHERE class_id = ?)')->execute([$from, $c['id']]);
    $n = $pdo->prepare('SELECT id, targets FROM units WHERE class_id = ? AND targets IS NOT NULL'); $n->execute([$c['id']]);
    foreach ($n->fetchAll() as $x) { $t = json_decode($x['targets'], true) ?: []; if (!in_array($from, $t, true)) continue;
        $t = array_values(array_unique(array_map(fn($s) => $s === $from ? $to : $s, $t))); $pdo->prepare('UPDATE units SET targets = ? WHERE id = ?')->execute([json_encode($t), $x['id']]); }
    $pdo->commit(); proj_merge((int)$c['id'], $from, $to); out([]);
}
case 'ut_edit': { // JPad: Lehrkraft übernimmt den Code einer Person (lock → Gerät sperrt und bestätigt mit ack), schickt ihren Stand (files),
                 // gibt zurück (release, mit Dateien) oder verwirft (cancel); comments = Kommentare. Inhalte mit dem Klassenschlüssel verschlüsselt.
    $u = teacher(); $pdo = db(); $st = $pdo->prepare("SELECT n.* FROM units n JOIN classes c ON c.id = n.class_id WHERE n.id = ? AND ((c.owner_id = ? AND n.author_id IS NULL) OR n.author_id = ?)"); $st->execute([(int)($in['unit'] ?? 0), $u['id'], $u['id']]);
    $n = $st->fetch() ?: fail('Einheit nicht gefunden', 404); $sid = str($in, 'sid', 40, true); $op = (string)($in['op'] ?? 'state');
    $pdo->prepare('INSERT OR IGNORE INTO uedit (unit_id, sid) VALUES (?,?)')->execute([$n['id'], $sid]);
    $g = function () use ($pdo, $n, $sid) { $q = $pdo->prepare('SELECT lock, v, ack, files_enc, comments_enc, cupd FROM uedit WHERE unit_id = ? AND sid = ?'); $q->execute([$n['id'], $sid]); return $q->fetch(); };
    if ($op !== 'state' && $op !== 'comments' && $n['status'] !== 'laeuft') fail($n['status'] === 'pausiert' ? 'Die Einheit ist pausiert.' : 'Die Einheit ist beendet.', 409);
    $f = isset($in['files_enc']) ? str($in, 'files_enc', 600_000, true) : null;
    if ($op === 'lock') $pdo->prepare('UPDATE uedit SET lock = 1, v = v + 1, files_enc = NULL, updated = ? WHERE unit_id = ? AND sid = ?')->execute([time(), $n['id'], $sid]);
    elseif ($op === 'files') $pdo->prepare('UPDATE uedit SET files_enc = ?, updated = ? WHERE unit_id = ? AND sid = ? AND lock = 1')->execute([$f, time(), $n['id'], $sid]);
    elseif ($op === 'release' || $op === 'cancel') $pdo->prepare('UPDATE uedit SET lock = 0, v = v + 1, files_enc = ?, updated = ? WHERE unit_id = ? AND sid = ?')->execute([$op === 'release' ? $f : null, time(), $n['id'], $sid]);
    elseif ($op === 'comments') $pdo->prepare('UPDATE uedit SET comments_enc = ?, cupd = ?, updated = ? WHERE unit_id = ? AND sid = ?')->execute([isset($in['comments_enc']) ? str($in, 'comments_enc', 200_000) : null, time(), time(), $n['id'], $sid]);
    elseif ($op !== 'state') fail('Unbekannt');
    $e = $g(); out(['lock' => (int)$e['lock'], 'v' => (int)$e['v'], 'ack' => (int)$e['ack'], 'cupd' => (int)$e['cupd']] + ($op === 'state' ? ['files_enc' => $e['files_enc'], 'comments_enc' => $e['comments_enc']] : []));
}
/* ---------- probe-Apps: Freigaben, Apps je Klasse, Anfragen und Geteiltes ---------- */
case 'papp_rules': { // Freigaben der Apps (Admin): je App { alle, faecher: [Namen], lehrkraefte: [ids] }; ohne Eintrag gilt das Fach aus dem Steckbrief
    $u = teacher(); $R = []; papp_beispiele_verteilen();
    foreach (db()->query('SELECT app_id, rule FROM papp_rules') as $x) $R[$x['app_id']] = json_decode($x['rule'], true);
    $f = db()->query('SELECT name FROM faecher WHERE aktiv = 1 ORDER BY sort, name')->fetchAll(PDO::FETCH_COLUMN);
    $m = db()->prepare('SELECT f.name FROM user_faecher x JOIN faecher f ON f.id = x.fach_id WHERE x.user_id = ?'); $m->execute([$u['id']]);
    $O = []; // eingebaute Apps, von einem Admin für alle geändert (Steckbrief; die Datei selbst liefert appfile.php)
    foreach (db()->query('SELECT o.app_id, o.kind, o.manifest, o.hash, o.base_hash, o.updated, x.kuerzel FROM papp_override o LEFT JOIN users x ON x.id = o.updated_by') as $x)
        $O[$x['app_id']] = ['kind' => $x['kind'], 'manifest' => $x['manifest'], 'hash' => $x['hash'], 'base_hash' => $x['base_hash'], 'updated' => (int)$x['updated'], 'by' => $x['kuerzel']];
    out(['rules' => (object)$R, 'faecher' => $f, 'meine' => $m->fetchAll(PDO::FETCH_COLUMN), 'me' => (int)$u['id'], 'admin' => (bool)$u['is_admin'], 'overrides' => (object)$O, 'grants' => papp_grants($u)]);
}
/* ---------- eingebaute Apps für alle ändern (Admin): Datei-Apps ganz (Code, Steckbrief, Demo), Apps mit eigener Adresse nur den Steckbrief ---------- */
case 'adm_papp_override': {
    $a = admin(); $id = str($in, 'app', 60, true); $kind = PAPP_KIND[$id] ?? fail('Diese App lässt sich hier nicht ändern.');
    $pdo = db(); $pdo->beginTransaction();
    $cur = $pdo->prepare('SELECT * FROM papp_override WHERE app_id = ?'); $cur->execute([$id]); $c = $cur->fetch();
    $keep = function () use ($pdo, $c, $id) { // bisherige Fassung aufheben (die letzten 5)
        if (!$c) return;
        $pdo->prepare('INSERT INTO papp_override_ver (app_id, kind, html, manifest, hash, base_hash, at, by_id, note) VALUES (?,?,?,?,?,?,?,?,?)')
            ->execute([$id, $c['kind'], $c['html'], $c['manifest'], $c['hash'], $c['base_hash'], $c['updated'], $c['updated_by'], null]);
        $pdo->prepare('DELETE FROM papp_override_ver WHERE app_id = ? AND id NOT IN (SELECT id FROM papp_override_ver WHERE app_id = ? ORDER BY at DESC, id DESC LIMIT 5)')->execute([$id, $id]);
    };
    if (!empty($in['ack'])) { // neue mitgelieferte Fassung gesehen – die geänderte Fassung bleibt
        $b = preg_match('~^[0-9a-f]{8,64}$~', (string)($in['base_hash'] ?? '')) ? $in['base_hash'] : fail('Prüfwert fehlt');
        $pdo->prepare('UPDATE papp_override SET base_hash = ? WHERE app_id = ?')->execute([$b, $id]); $pdo->commit(); out([]);
    }
    if (!empty($in['reset'])) { $keep(); $pdo->prepare('DELETE FROM papp_override WHERE app_id = ?')->execute([$id]); $pdo->commit(); out([]); }
    if (isset($in['restore'])) { // eine frühere Fassung wieder aktuell machen
        $v = $pdo->prepare('SELECT * FROM papp_override_ver WHERE id = ? AND app_id = ?'); $v->execute([(int)$in['restore'], $id]); $r = $v->fetch() ?: fail('Fassung nicht gefunden', 404);
        $keep(); $pdo->prepare('DELETE FROM papp_override_ver WHERE id = ?')->execute([$r['id']]);
        $pdo->prepare('INSERT OR REPLACE INTO papp_override (app_id, kind, html, manifest, hash, base_hash, updated, updated_by) VALUES (?,?,?,?,?,?,?,?)')
            ->execute([$id, $r['kind'], $r['html'], $r['manifest'], $r['hash'], $r['base_hash'], time(), $a['id']]);
        $pdo->commit(); out([]);
    }
    $man = str($in, 'manifest', 2_000_000, true); $mj = json_decode($man, true);
    if (!is_array($mj) || !is_string($mj['name'] ?? null)) fail('Der Steckbrief der App ist ungültig.');
    $html = $kind === 'file' ? str($in, 'html', 12_500_000, true) : null;
    if ($html !== null && !preg_match('~id\s*=\s*["\']probe-app["\']~', $html)) fail('In der Datei steckt kein Steckbrief (probe-app).');
    $hash = substr(hash('sha256', ($html ?? '') . "\n" . $man), 0, 20); $base = preg_match('~^[0-9a-f]{8,64}$~', (string)($in['base_hash'] ?? '')) ? $in['base_hash'] : null;
    $keep();
    $pdo->prepare('INSERT OR REPLACE INTO papp_override (app_id, kind, html, manifest, hash, base_hash, updated, updated_by) VALUES (?,?,?,?,?,?,?,?)')
        ->execute([$id, $kind, $html, $man, $hash, $base, time(), $a['id']]);
    $pdo->commit(); out(['hash' => $hash]);
}
case 'adm_papp_versions': {
    admin(); $id = str($in, 'app', 60, true);
    $st = db()->prepare('SELECT v.id, v.at, v.hash, x.kuerzel AS by_kuerzel FROM papp_override_ver v LEFT JOIN users x ON x.id = v.by_id WHERE v.app_id = ? ORDER BY v.at DESC, v.id DESC'); $st->execute([$id]);
    out(['items' => $st->fetchAll()]);
}
case 'adm_papp_rule': {
    $a = admin(); $id = str($in, 'app', 60, true); if (!preg_match('~^[a-z0-9_-]{2,60}$~', $id)) fail('App unbekannt');
    if (!empty($in['reset'])) { db()->prepare('DELETE FROM papp_rules WHERE app_id = ?')->execute([$id]); out([]); }
    $r = (array)($in['rule'] ?? []);
    $rule = ['alle' => !empty($r['alle']), 'faecher' => array_values(array_slice(array_map(fn($x) => mb_substr((string)$x, 0, 60), (array)($r['faecher'] ?? [])), 0, 40)),
        'lehrkraefte' => array_values(array_slice(array_map('intval', (array)($r['lehrkraefte'] ?? [])), 0, 400))];
    db()->prepare('INSERT INTO papp_rules (app_id, rule, updated) VALUES (?,?,?) ON CONFLICT(app_id) DO UPDATE SET rule = excluded.rule, updated = excluded.updated')->execute([$id, json_encode($rule, JSON_UNESCAPED_UNICODE), time()]);
    out([]);
}
case 'adm_links': { // Admin: Cloud-Speicher der Schule (Name, allgemeine Adresse) und Name der Lernplattform – für alle sichtbar, nicht geheim
    admin();
    if (!empty($in['save'])) { $url = trim(str($in, 'cloud_url', 300)); set_setting('cloud_url', $url === '' ? null : plain_url($url));
        set_setting('cloud_name', trim(str($in, 'cloud_name', 40))); set_setting('lp_name', trim(str($in, 'lp_name', 40)));
        if (array_key_exists('lp_url', $in)) { $lu = trim(str($in, 'lp_url', 300)); set_setting('lp_url', $lu === '' ? null : plain_url($lu)); }
        if (array_key_exists('neu_module', $in)) { // Standard-Module für neue Lehrkräfte
            $nm = $in['neu_module']; $nb = trim(str($in, 'neu_module_bis', 10));
            if ($nb !== '' && !preg_match('~^\d{4}-\d{2}-\d{2}$~', $nb)) fail('Datum ungültig');
            if ($nm === null) { set_setting('neu_module', null); set_setting('neu_module_bis', null); }
            else { if (!is_array($nm)) fail('Module ungültig'); set_setting('neu_module', json_encode(array_values(array_intersect(MODULE, $nm)))); set_setting('neu_module_bis', $nb === '' ? null : $nb); }
            set_setting('start_coaching_bis', null);
        }
        if (isset($in['pp_tag'])) set_setting('pplan_tag', (string)max(1, min(5, (int)$in['pp_tag']))); if (isset($in['pp_woche'])) set_setting('pplan_woche', (string)max(1, min(10, (int)$in['pp_woche']))); }
    if (isset($in['bycs_play'])) { $b = trim(str($in, 'bycs_play', 300)); if ($b !== '' && !preg_match('~^https://[A-Za-z0-9.-]+/[^\s"<>]*$~', $b)) fail('Bitte die Adresse der probe-Aktivität mit https:// eintragen.'); set_setting('bycs_play', $b === '' ? null : $b); }
    out(['cloud_url' => setting('cloud_url') ?? '', 'cloud_name' => setting('cloud_name') ?? '', 'lp_name' => setting('lp_name') ?? '', 'lp_url' => setting('lp_url') ?? '', 'bycs_play' => setting('bycs_play') ?? '', 'neu_module' => neu_module()['module'], 'neu_module_bis' => neu_module()['bis'], 'module_std' => PREFS_ON] + pp_rules());
}
case 'adm_papp_grant': { // Admin: Apps für Lehrkräfte freigeben – mode add/remove (mehrere Lehrkräfte, nur die genannten Apps) oder set (eine Lehrkraft, genau diese Apps)
    admin(); $pdo = db(); $mode = in_array($in['mode'] ?? '', ['add', 'remove', 'set'], true) ? $in['mode'] : fail('Ungültige Aktion');
    $users = array_values(array_unique(array_filter(array_map('intval', (array)($in['users'] ?? [])))));
    $apps = array_values(array_unique(array_filter(array_map(fn($x) => strtolower(trim((string)$x)), (array)($in['apps'] ?? [])), fn($x) => preg_match(PAPP_ID_RE, $x))));
    if (!$users || count($users) > 500) fail('Keine Lehrkräfte ausgewählt'); if ($mode === 'set' && count($users) !== 1) fail('Genau eine Lehrkraft');
    if ($mode !== 'set' && !$apps) fail('Keine Apps ausgewählt'); if (count($apps) > 200) fail('Zu viele Apps');
    $ok = $pdo->prepare('SELECT 1 FROM users WHERE id = ? AND is_demo = 0'); $ins = $pdo->prepare('INSERT OR IGNORE INTO papp_grants (user_id, app_id) VALUES (?, ?)'); $del = $pdo->prepare('DELETE FROM papp_grants WHERE user_id = ? AND app_id = ?');
    $pdo->beginTransaction(); $n = 0;
    foreach ($users as $uid) { $ok->execute([$uid]); if (!$ok->fetchColumn()) continue; $n++;
        if ($mode === 'set') $pdo->prepare('DELETE FROM papp_grants WHERE user_id = ?')->execute([$uid]);
        foreach ($apps as $a) ($mode === 'remove' ? $del : $ins)->execute([$uid, $a]); }
    $pdo->commit(); out(['users' => $n]);
}
case 'adm_teachers': { admin(); out(['items' => db()->query('SELECT id, kuerzel, name FROM users WHERE is_demo = 0 ORDER BY kuerzel')->fetchAll()]); }
case 'ut_class_apps': { // Apps, die die Schüler dieser Klasse frei nutzen dürfen; docs = je App ihr Inhalt (mit dem Klassenschlüssel verschlüsselt)
    $u = teacher(); $c = own_class($u, (int)($in['id'] ?? 0));
    // zu große App-Inhalte ablehnen statt abschneiden: gekürzt ließen sie sich nicht mehr entschlüsseln
    foreach ((array)($in['docs'] ?? []) as $d) if (strlen((string)$d) > 8_000_000) fail('Der Inhalt einer App ist zu groß (über 8 MB) – es wurde nichts gespeichert.', 413);
    $pdo = db(); $pdo->beginTransaction();
    $ids = array_values(array_unique(array_filter(array_map(fn($x) => preg_replace('~[^a-z0-9_-]~', '', strtolower((string)$x)), (array)($in['apps'] ?? [])))));
    $g = papp_grants($u); $alt = json_decode((string)($c['apps'] ?? ''), true) ?: []; // schon freigegebene Apps bleiben (laufender Unterricht), neue nur mit Freigabe des Admins
    $ids = array_values(array_filter($ids, fn($x) => papp_ok($g, $x) || in_array($x, $alt, true)));
    $pdo->prepare('UPDATE classes SET apps = ? WHERE id = ?')->execute([json_encode($ids), $c['id']]);
    $pdo->prepare('DELETE FROM capps WHERE class_id = ? AND app_id NOT IN (' . implode(',', array_fill(0, count($ids) ?: 1, '?')) . ')')->execute(array_merge([$c['id']], $ids ?: ['-']));
    foreach ((array)($in['docs'] ?? []) as $k => $d) { $k = preg_replace('~[^a-z0-9_-]~', '', strtolower((string)$k)); if (!in_array($k, $ids, true)) continue;
        $pdo->prepare('INSERT INTO capps (class_id, app_id, doc_enc, updated) VALUES (?,?,?,?) ON CONFLICT(class_id, app_id) DO UPDATE SET doc_enc = excluded.doc_enc, updated = excluded.updated')->execute([$c['id'], $k, (string)$d, time()]); }
    $pdo->commit(); out(['apps' => $ids]);
}
case 'ut_shares': { // Anfragen („bitte übernehmen“) und Geteiltes der Schüler einer Klasse
    $u = teacher(); $c = own_class($u, (int)($in['id'] ?? 0));
    $st = db()->prepare("SELECT id, sid, unit_id, kind, title, app, status, created, decided, data_enc, reply_enc FROM ushare WHERE class_id = ? AND (status = 'offen' OR created > ?) ORDER BY created DESC LIMIT 200");
    $st->execute([$c['id'], time() - 120 * 86400]); out(['items' => $st->fetchAll()]);
}
case 'ut_share_decide': { // übernehmen (Stand wird der Stand des Schülers in der Einheit), ablehnen, gesehen; reply_enc = Kommentare (Klassenschlüssel)
    $u = teacher(); $pdo = db(); $st = $pdo->prepare('SELECT s.* FROM ushare s JOIN classes c ON c.id = s.class_id WHERE s.id = ? AND c.owner_id = ?'); $st->execute([(int)($in['share'] ?? 0), $u['id']]);
    $s = $st->fetch() ?: fail('Nicht gefunden', 404); $op = (string)($in['op'] ?? '');
    $to = ['uebernehmen' => 'uebernommen', 'ablehnen' => 'abgelehnt', 'gesehen' => 'gesehen', 'kommentar' => $s['status']][$op] ?? fail('Unbekannt');
    if ($s['status'] === 'ersetzt') fail('Inzwischen gibt es eine neuere Fassung.', 409);
    if ($op === 'uebernehmen') {
        if (!$s['unit_id']) fail('Diese Anfrage gehört zu keiner Einheit.');
        $m = isset($in['mine_enc']) ? str($in, 'mine_enc', 400_000, true) : null; // übernommener Stand auch als Sicherung für das Gerät
        $pdo->prepare('INSERT INTO uprogress (unit_id, sid, data_enc, updated, submitted, mine_enc) VALUES (?,?,?,?,NULL,?) ON CONFLICT(unit_id, sid) DO UPDATE SET data_enc = excluded.data_enc, updated = excluded.updated, mine_enc = COALESCE(excluded.mine_enc, uprogress.mine_enc)')
            ->execute([$s['unit_id'], $s['sid'], $s['data_enc'], time(), $m]);
    }
    $pdo->prepare('UPDATE ushare SET status = ?, decided = ?, reply_enc = COALESCE(?, reply_enc) WHERE id = ?')->execute([$to, time(), isset($in['reply_enc']) ? str($in, 'reply_enc', 200_000) : null, $s['id']]);
    out(['status' => $to]);
}
case 'ut_share': { // Schüler: private Kopie „an die Lehrkraft schicken“ (kind copy, mit Einheit) oder eigenes Projekt teilen (kind share)
    $pdo = db(); $k = ucoupling($in); $kind = ($in['kind'] ?? '') === 'copy' ? 'copy' : 'share'; $unit = null;
    if ($kind === 'copy') { $q = $pdo->prepare('SELECT id FROM units WHERE id = ? AND class_id = ?'); $q->execute([(int)($in['unit'] ?? 0), $k['class_id']]); $unit = $q->fetchColumn() ?: fail('Einheit nicht gefunden', 404); }
    $n = $pdo->prepare("SELECT COUNT(*) FROM ushare WHERE class_id = ? AND sid = ? AND created > ?"); $n->execute([$k['class_id'], $k['sid'], time() - 3600]);
    if ((int)$n->fetchColumn() > 30) fail('Zu viele Anfragen – bitte später noch einmal.', 429);
    $lid = str($in, 'local_id', 40);
    $pdo->prepare("UPDATE ushare SET status = 'ersetzt' WHERE class_id = ? AND sid = ? AND local_id = ? AND status = 'offen'")->execute([$k['class_id'], $k['sid'], $lid]); // ältere offene Anfrage desselben Projekts
    $pdo->prepare('INSERT INTO ushare (class_id, sid, unit_id, kind, title, app, local_id, hash, data_enc, created) VALUES (?,?,?,?,?,?,?,?,?,?)')
        ->execute([$k['class_id'], $k['sid'], $unit, $kind, '', str($in, 'app', 60), $lid, str($in, 'hash', 80), str($in, 'data_enc', 600_000, true), time()]);
    out(['id' => (int)$pdo->lastInsertId()]);
}
case 'ut_stats': { // Lehrkraft (Dashboard): Kennzahlen der Klasse für die Fortschrittsleiste der Schüler – Ø, Bester, Anzahl
    $u = teacher(); $st = db()->prepare("SELECT n.id FROM units n JOIN classes c ON c.id = n.class_id WHERE n.id = ? AND ((c.owner_id = ? AND n.author_id IS NULL) OR n.author_id = ?) AND n.status = 'laeuft'"); $st->execute([(int)($in['unit'] ?? 0), $u['id'], $u['id']]);
    $id = $st->fetchColumn() ?: fail('Einheit nicht gefunden', 404); $c = fn($k) => max(0, min(100, (int)round((float)($in[$k] ?? 0))));
    db()->prepare('UPDATE units SET stats = ? WHERE id = ?')->execute([json_encode(['avg' => $c('avg'), 'max' => $c('max'), 'n' => max(0, (int)($in['n'] ?? 0)), 't' => time()]), $id]); out([]);
}
case 'ut_watch': { // Lehrkraft schaut live zu (JPad): das Gerät sendet Änderungen schneller und zeigt „Lehrkraft schaut zu“
    $u = teacher(); $sid = str($in, 'sid', 40, true); $q = db()->prepare("SELECT class_id AS id FROM units WHERE class_id = ? AND author_id = ? AND status = 'laeuft' LIMIT 1"); $q->execute([(int)($in['id'] ?? 0), $u['id']]);
    $c = $q->fetch() ?: own_class($u, (int)($in['id'] ?? 0));
    db()->prepare('UPDATE ucouplings SET watch_until = ? WHERE class_id = ? AND sid = ?')->execute([empty($in['off']) ? time() + 25 : null, $c['id'], $sid]); out([]);
}
case 'ut_revoke': { // alle Geräte eines Schülers sperren (und offene QR-Codes ungültig machen)
    $u = teacher(); $c = own_class($u, (int)($in['id'] ?? 0)); $sid = str($in, 'sid', 40, true);
    db()->prepare('UPDATE ucouplings SET revoked = 1, qr_hash = NULL, out_reason = NULL, note = NULL WHERE class_id = ? AND sid = ?')->execute([$c['id'], $sid]); out([]);
}
case 'ut_note': { // Hinweis „zweiter Zugang“ gesehen (ok) oder diesen einen Zugang abmelden (off)
    $u = teacher(); $c = own_class($u, (int)($in['id'] ?? 0)); $kid = (int)($in['coupling'] ?? 0);
    if (($in['op'] ?? '') === 'off') db()->prepare('UPDATE ucouplings SET revoked = 1, note = NULL WHERE id = ? AND class_id = ?')->execute([$kid, $c['id']]);
    else db()->prepare('UPDATE ucouplings SET note = NULL WHERE id = ? AND class_id = ?')->execute([$kid, $c['id']]);
    out([]);
}
case 'ut_start': { // Unterrichtseinheit anlegen: Lernpfad, mit dem Klassenschlüssel verschlüsselt; targets = Liste von Kennungen oder null (alle); prepare = nur vorbereiten (status 'bereit', die Geräte sehen nichts)
    $u = teacher(); $c = own_class($u, (int)($in['id'] ?? 0)); $pdo = db();
    $t = isset($in['targets']) && is_array($in['targets']) ? json_encode(array_values(array_map('strval', $in['targets']))) : null;
    $form = in_array($in['form'] ?? '', ['lernpfad', 'challenge', 'jpad', 'papp', 'app', 'html', 'board'], true) ? $in['form'] : 'lernpfad';
    $after = (int)($in['after_id'] ?? 0); // Challenge für Schnellere: erst nach Abgabe dieser Einheit sichtbar
    if ($after) { $q = $pdo->prepare('SELECT 1 FROM units WHERE id = ? AND class_id = ?'); $q->execute([$after, $c['id']]); if (!$q->fetchColumn()) $after = 0; }
    $with = (int)($in['with_id'] ?? 0); // Lernzeit: Challenge „Pflicht für alle“ gehört zu dieser Einheit
    if ($with) { $q = $pdo->prepare('SELECT 1 FROM units WHERE id = ? AND class_id = ?'); $q->execute([$with, $c['id']]); if (!$q->fetchColumn()) $with = 0; }
    [$sa, $ea] = sched_in($in); $later = $sa !== null && $sa > time(); // geplant: startet später von selbst (status „bereit“ bis start_at)
    $pdo->prepare("INSERT INTO units (class_id, title, form, doc_enc, targets, status, started, after_id, start_at, end_at, with_id) VALUES (?,?,?,?,?,?,?,?,?,?,?)")->execute([$c['id'], str($in, 'title', 200), $form, str($in, 'doc_enc', 40_000_000, true), $t, empty($in['prepare']) && !$later ? 'laeuft' : 'bereit', $later ? $sa : time(), $after ?: null, $later ? $sa : null, $ea, $with ?: null]);
    $id = (int)$pdo->lastInsertId();
    // Lernzeit (Lernpfad/Challenge, nicht geplant): beginnt gleich oder beim Starten der vorbereiteten Einheit
    if (!$after && !$with && !$later && is_array($in['lz'] ?? null) && in_array($form, ['lernpfad', 'challenge'], true)) $lz = lz_new((int)$c['id'], $id, $in['lz'], empty($in['prepare']));
    if (!empty($lz) && !empty($u['is_demo']) && empty($in['prepare']) && ($ago = max(0, min(3600, (int)($in['lz']['ago'] ?? 0))))) { // nur Demo-Konten: vorbereitete Demo-Stunde „läuft schon seit …“
        $t0 = time() - $ago; $w = max(0, min($ago, (int)($in['lz']['work'] ?? 0)));
        $pdo->prepare('UPDATE lzeit SET started = ?, work_at = ? WHERE id = ?')->execute([$t0, $t0 + $w, $lz]); $pdo->prepare('UPDATE units SET started = ? WHERE id = ?')->execute([$t0, $id]); }
    out(['id' => $id, 'lz' => $lz ?? null]);
}
case 'ut_lz': { // Lernzeit (Lehrkraft): new = neue Lernzeit zu einer laufenden Einheit, work = Eigenarbeit beginnt (Presi geschlossen), ab = Abschluss starten, end = beenden, cfg = Dauer/Eigenarbeit ändern
    $u = teacher(); $c = own_class($u, (int)($in['id'] ?? 0)); $pdo = db(); $op = (string)($in['op'] ?? ''); $t = time(); lz_sweep((int)$c['id']);
    if ($op === 'new') {
        $q = $pdo->prepare("SELECT id FROM units WHERE id = ? AND class_id = ? AND author_id IS NULL AND status IN ('laeuft', 'pausiert') AND form IN ('lernpfad', 'challenge') AND after_id IS NULL"); $q->execute([(int)($in['unit'] ?? 0), $c['id']]);
        $uid = (int)($q->fetchColumn() ?: fail('Eine Lernzeit gibt es nur zu einem laufenden Lernpfad oder einer laufenden Challenge.'));
        $pdo->prepare("UPDATE units SET status = 'laeuft' WHERE id IN (" . fam_in(array_merge([$uid], unit_fam($uid))) . ") AND status = 'pausiert'")->execute([]); // pausiert bis zur nächsten Stunde → geht weiter
        lz_new((int)$c['id'], $uid, is_array($in['lz'] ?? null) ? $in['lz'] : [], true);
        out(['lz' => lz_out(lz_active((int)$c['id']))]);
    }
    if ($op === 'teams_hist') { // frühere Auslosungen des Kurses (nur für die Lehrkraft lesbar) – damit nicht immer dieselben zusammenarbeiten
        $q = $pdo->prepare('SELECT id, started, teams_enc FROM lzeit WHERE class_id = ? AND teams_enc IS NOT NULL ORDER BY id DESC LIMIT 10'); $q->execute([$c['id']]);
        out(['hist' => array_map(fn($x) => ['id' => (int)$x['id'], 'started' => (int)$x['started'], 'teams_enc' => $x['teams_enc']], $q->fetchAll())]);
    }
    $z = lz_active((int)$c['id']) ?: fail('Gerade läuft keine Lernzeit.', 404);
    if ($op === 'teams_get') out(['teams_enc' => $z['teams_enc'], 'teams_v' => (int)$z['teams_v']]);
    if ($op === 'teams') { // Auslosung speichern: teams_enc für die Lehrkraft, kids = je Kennung die eigene Zeile (Kursschlüssel). only_new: nur, wenn es noch keine gibt
        if (!empty($in['only_new']) && (int)$z['teams_v'] > 0) out(['lz' => lz_out($z), 'kept' => 1]);
        $te = blob($in, 'teams_enc', 120_000) ?: fail('Auslosung fehlt'); $kids = is_array($in['kids'] ?? null) ? $in['kids'] : []; if (count($kids) > 400) fail('Zu viele Einträge');
        $cf = lzcfg_of($z); $cf['tm'] = true; if (isset($in['tg'])) $cf['tg'] = max(2, min(8, (int)$in['tg']));
        $pdo->exec('BEGIN IMMEDIATE');
        $pdo->prepare('DELETE FROM lz_team WHERE lz_id = ?')->execute([$z['id']]); $ins = $pdo->prepare('INSERT OR REPLACE INTO lz_team (lz_id, sid, data_enc) VALUES (?,?,?)');
        foreach ($kids as $sid => $enc) { $sid = (string)$sid; $enc = (string)$enc; if ($sid === '' || strlen($sid) > 60 || $enc === '' || strlen($enc) > 4000) { $pdo->exec('ROLLBACK'); fail('Eintrag ungültig'); } $ins->execute([$z['id'], $sid, $enc]); }
        $pdo->prepare('UPDATE lzeit SET teams_enc = ?, teams_v = teams_v + 1, cfg = ? WHERE id = ?')->execute([$te, json_encode($cf), $z['id']]);
        // für die Abwechslung reichen die letzten 10 Auslosungen des Kurses – ältere werden gelöscht
        $pdo->prepare('UPDATE lzeit SET teams_enc = NULL WHERE class_id = ? AND teams_enc IS NOT NULL AND id NOT IN (SELECT id FROM lzeit WHERE class_id = ? AND teams_enc IS NOT NULL ORDER BY id DESC LIMIT 10)')->execute([$c['id'], $c['id']]);
        $pdo->exec('COMMIT');
    }
    elseif ($op === 'teams_off') { // heute doch ohne Teams: Zeilen der Kinder und die Auslosung dieser Lernzeit löschen
        $cf = lzcfg_of($z); $cf['tm'] = false; $pdo->prepare('DELETE FROM lz_team WHERE lz_id = ?')->execute([$z['id']]);
        $pdo->prepare('UPDATE lzeit SET teams_enc = NULL, teams_v = teams_v + 1, cfg = ? WHERE id = ?')->execute([json_encode($cf), $z['id']]); }
    elseif ($op === 'work') $pdo->prepare('UPDATE lzeit SET work_at = COALESCE(work_at, ?) WHERE id = ?')->execute([$t, $z['id']]);
    elseif ($op === 'ab') $pdo->prepare('UPDATE lzeit SET work_at = COALESCE(work_at, ?), ab_at = COALESCE(ab_at, ?) WHERE id = ?')->execute([$t, $t, $z['id']]);
    elseif ($op === 'cfg') { $d = max(10, min(240, (int)($in['dauer'] ?? $z['dauer']))); $s = max(0, min($d, (int)($in['still'] ?? $z['still'])));
        $cf = lzcfg_of($z); foreach (['sm', 'pp', 'pa', 'pl'] as $kk) if (array_key_exists($kk, $in)) $cf[$kk] = $in[$kk]; $cf = lzcfg_in($cf, false); // nur diese Lernzeit – die Vorgabe des Kurses bleibt
        $pdo->prepare('UPDATE lzeit SET dauer = ?, still = ?, cfg = ? WHERE id = ?')->execute([$d, $s, json_encode($cf), $z['id']]); }
    elseif ($op === 'end') { $pdo->prepare('UPDATE lzeit SET ended = ? WHERE id = ?')->execute([$t, $z['id']]); $pdo->prepare('DELETE FROM lz_help WHERE lz_id = ?')->execute([$z['id']]); $pdo->prepare('DELETE FROM lz_team WHERE lz_id = ?')->execute([$z['id']]);
        if (!empty($in['pause'])) $pdo->prepare("UPDATE units SET status = 'pausiert' WHERE id IN (" . fam_in(array_merge([(int)$z['unit_id']], unit_fam((int)$z['unit_id']))) . ") AND status = 'laeuft'")->execute([]); // bis zur nächsten Lernzeit
        out(['lz' => null]); }
    else fail('Unbekannt');
    out(['lz' => lz_out(lz_active((int)$c['id']))]);
}
case 'ut_kcfg': { // Kurs: Vorgaben für Lernzeiten (Dauer, Eigenarbeit, Teams, Pflichtpause – nur Zahlen und Schalter)
    $u = teacher(); $c = own_class($u, (int)($in['id'] ?? 0)); $cf = lzcfg_in(is_array($in['cfg'] ?? null) ? $in['cfg'] : [], true);
    db()->prepare('UPDATE classes SET lz_cfg = ? WHERE id = ?')->execute([json_encode($cf), $c['id']]); out(['lz_cfg' => $cf]);
}
/* ---------- Jahrespläne (v78, teilen seit v79): eigener Schlüssel je Plan; Kolleg:innen lesen oder bearbeiten mit ---------- */
case 'jp_list': { // eigene und mit mir geteilte Pläne, mit meinen Kursen, die ihnen folgen; id = nur dieser
    $u = teacher(); $pdo = db(); $one = (int)($in['id'] ?? 0); $me = (int)$u['id'];
    $st = $pdo->prepare('SELECT p.id, p.owner_id, p.enc, p.v, p.key_owner, p.updated, p.updated_by, k.key_enc, k.w, k.seen, m.enc AS mine_enc, o.kuerzel AS owner, o.name AS owner_name, b.kuerzel AS by_kuerzel
        FROM jplans p LEFT JOIN jplan_keys k ON k.plan_id = p.id AND k.user_id = :me LEFT JOIN jplan_mine m ON m.plan_id = p.id AND m.user_id = :me2
        JOIN users o ON o.id = p.owner_id LEFT JOIN users b ON b.id = p.updated_by
        WHERE (p.owner_id = :me3 OR k.user_id IS NOT NULL)' . ($one ? ' AND p.id = ' . $one : '') . ' ORDER BY p.updated DESC');
    $st->execute(['me' => $me, 'me2' => $me, 'me3' => $me]); $P = $st->fetchAll();
    $k = $pdo->prepare('SELECT id, name, fach, schuljahr, plan_id FROM classes WHERE owner_id = ? AND plan_id IS NOT NULL'); $k->execute([$me]); $K = [];
    foreach ($k->fetchAll() as $r) $K[(int)$r['plan_id']][] = ['id' => (int)$r['id'], 'name' => $r['name'], 'fach' => $r['fach'], 'schuljahr' => $r['schuljahr']];
    $q = $pdo->prepare('SELECT x.user_id AS id, x.w, u.kuerzel, u.name FROM jplan_keys x JOIN users u ON u.id = x.user_id WHERE x.plan_id = ? ORDER BY u.kuerzel');
    out(['plans' => array_map(function ($x) use ($K, $q, $me) { $own = (int)$x['owner_id'] === $me; $q->execute([$x['id']]);
        return ['id' => (int)$x['id'], 'enc' => $x['enc'], 'v' => (int)$x['v'], 'key' => $own ? $x['key_owner'] : $x['key_enc'], 'own' => $own, 'w' => $own || (int)$x['w'] === 1, 'neu' => !$own && !(int)$x['seen'],
            'owner' => $x['owner'], 'owner_name' => $x['owner_name'], 'by' => $x['by_kuerzel'], 'by_me' => (int)$x['updated_by'] === $me || !$x['updated_by'], 'updated' => (int)$x['updated'], 'mine_enc' => $x['mine_enc'],
            'kurse' => $K[(int)$x['id']] ?? [], 'mit' => array_map(fn($y) => ['id' => (int)$y['id'], 'w' => (int)$y['w'], 'kuerzel' => $y['kuerzel'], 'name' => $y['name']], $q->fetchAll())]; }, $P)]);
}
case 'jp_ver': { // hat jemand den Plan geändert? (nur Fassung, wer, ob ich noch darf)
    $u = teacher(); $p = jp_access($u, (int)($in['id'] ?? 0)); if (!$p) out(['v' => 0]);
    $b = $p['updated_by'] ? user((int)$p['updated_by']) : null; out(['v' => (int)$p['v'], 'by' => $b['kuerzel'] ?? null, 'w' => $p['darf_w']]);
}
case 'jp_new': { // im Menü: wie viele Pläne sind neu mit mir geteilt
    $u = teacher(); $st = db()->prepare('SELECT COUNT(*) FROM jplan_keys WHERE user_id = ? AND seen = 0'); $st->execute([$u['id']]); $n = (int)$st->fetchColumn();
    $st = db()->prepare("SELECT COUNT(*) FROM lpshare_keys k JOIN lpshares s ON s.id = k.share_id WHERE k.user_id = ? AND k.state = 'neu' AND s.form <> 'app'"); $st->execute([$u['id']]); out(['plaene' => $n, 'pakete' => (int)$st->fetchColumn()]);
}
case 'jp_seen': { $u = teacher(); db()->prepare('UPDATE jplan_keys SET seen = 1 WHERE user_id = ? AND plan_id = ?')->execute([$u['id'], (int)($in['id'] ?? 0)]); out([]); }
case 'jp_save': { // Jahresplan anlegen (id = 0; höchstens 60 je Lehrkraft) oder ändern – nur auf der Fassung, die der Browser kennt (v), sonst 409
    $u = teacher(); $pdo = db(); $id = (int)($in['id'] ?? 0); $enc = blob($in, 'enc', 400_000) ?: fail('Plan fehlt'); $key = blob($in, 'key', 4000) ?: null;
    if ($id) { $p = jp_access($u, $id) ?: fail('Jahresplan nicht gefunden', 404); if (!$p['darf_w']) fail('Du darfst diesen Jahresplan nur lesen.', 403);
        $own = (int)$p['owner_id'] === (int)$u['id']; if (!$p['key_owner'] && !($own && $key)) fail('Bitte die Seite neu laden (neue Fassung von probe).', 409);
        $st = $pdo->prepare('UPDATE jplans SET enc = ?, key_owner = COALESCE(key_owner, ?), v = v + 1, updated = ?, updated_by = ? WHERE id = ? AND v = CAST(? AS INTEGER)'); $st->execute([$enc, $own ? $key : null, time(), $u['id'], $id, (int)($in['v'] ?? 0)]);
        if (!$st->rowCount()) fail('Der Jahresplan wurde gerade von jemand anderem geändert.', 409); out(['id' => $id, 'v' => (int)$p['v'] + 1]); }
    if (!$key) fail('Bitte die Seite neu laden (neue Fassung von probe).', 409);
    $n = $pdo->prepare('SELECT COUNT(*) FROM jplans WHERE owner_id = ?'); $n->execute([$u['id']]); if ((int)$n->fetchColumn() >= 60) fail('Zu viele Jahrespläne – lösche zuerst einen, den du nicht mehr brauchst.');
    $pdo->prepare('INSERT INTO jplans (owner_id, enc, key_owner, v, updated, updated_by) VALUES (?,?,?,1,?,?)')->execute([$u['id'], $enc, $key, time(), $u['id']]); out(['id' => (int)$pdo->lastInsertId(), 'v' => 1]);
}
case 'jp_share': { // Eigentümerin: wer liest, wer bearbeitet mit – immer die ganze Liste, mit neuem Planschlüssel (wer nicht mehr dabei ist, kann neue Fassungen nicht öffnen)
    $u = teacher(); if ($u['is_demo']) fail('Im Demo-Konto kann nicht geteilt werden.'); $pdo = db(); $id = (int)($in['id'] ?? 0);
    $enc = blob($in, 'enc', 400_000) ?: fail('Plan fehlt'); $key = blob($in, 'key', 4000) ?: fail('Schlüssel fehlt');
    $ok = array_map(fn($x) => (int)$x['id'], lps_members('alle', null, (int)$u['id'])); $M = [];
    foreach ((array)($in['members'] ?? []) as $m) if (is_array($m) && in_array((int)($m['user_id'] ?? 0), $ok, true) && is_string($m['key_enc'] ?? null) && $m['key_enc'] !== '' && strlen($m['key_enc']) < 4000) $M[(int)$m['user_id']] = [$m['key_enc'], empty($m['w']) ? 0 : 1];
    $pdo->exec('BEGIN IMMEDIATE');
    try {
        $st = $pdo->prepare('SELECT * FROM jplans WHERE id = ? AND owner_id = ?'); $st->execute([$id, $u['id']]); $p = $st->fetch(); if (!$p) { $pdo->exec('ROLLBACK'); fail('Jahresplan nicht gefunden', 404); }
        if ((int)$p['v'] !== (int)($in['v'] ?? 0)) { $pdo->exec('ROLLBACK'); fail('Der Jahresplan wurde gerade von jemand anderem geändert.', 409); }
        $st = $pdo->prepare('SELECT * FROM jplan_keys WHERE plan_id = ?'); $st->execute([$id]); $alt = []; foreach ($st->fetchAll() as $r) $alt[(int)$r['user_id']] = $r;
        foreach ($alt as $uid => $r) if (!isset($M[$uid])) jp_detach($pdo, $p, $r); // vor dem neuen Schlüssel: wer mit einem Kurs folgt, behält eine eigene Kopie
        $pdo->prepare('UPDATE jplans SET enc = ?, key_owner = ?, v = v + 1, updated = ?, updated_by = ? WHERE id = ?')->execute([$enc, $key, time(), $u['id'], $id]);
        $pdo->prepare('DELETE FROM jplan_keys WHERE plan_id = ?')->execute([$id]);
        $ins = $pdo->prepare('INSERT INTO jplan_keys (plan_id, user_id, key_enc, w, seen, added) VALUES (?,?,?,?,?,?)');
        foreach ($M as $uid => [$ke, $w]) $ins->execute([$id, $uid, $ke, $w, (int)($alt[$uid]['seen'] ?? 0), (int)($alt[$uid]['added'] ?? time())]);
        $pdo->exec('COMMIT');
    } catch (PDOException $e) { try { $pdo->exec('ROLLBACK'); } catch (PDOException $x) { } throw $e; }
    out(['v' => (int)$p['v'] + 1, 'n' => count($M)]);
}
case 'jp_mine': { // welches meiner Lernpakete gehört zu welcher geplanten Lernzeit (nur für mich verschlüsselt; auch wer nur liest)
    $u = teacher(); $id = (int)($in['id'] ?? 0); if (!jp_access($u, $id)) fail('Jahresplan nicht gefunden', 404); $e = blob($in, 'enc', 100_000) ?: fail('leer');
    db()->prepare('INSERT INTO jplan_mine (plan_id, user_id, enc) VALUES (?,?,?) ON CONFLICT(plan_id, user_id) DO UPDATE SET enc = excluded.enc')->execute([$id, $u['id'], $e]); out([]);
}
case 'jp_del': { // Eigentümerin: Plan löschen (nur ohne eigenen Kurs; Kolleg:innen, deren Kurse folgen, behalten eine Kopie) – sonst: aus meiner Liste nehmen
    $u = teacher(); $pdo = db(); $id = (int)($in['id'] ?? 0); $p = jp_access($u, $id) ?: fail('Jahresplan nicht gefunden', 404); $own = (int)$p['owner_id'] === (int)$u['id'];
    if ($own) { $n = $pdo->prepare('SELECT COUNT(*) FROM classes WHERE owner_id = ? AND plan_id = ?'); $n->execute([$u['id'], $id]); if ((int)$n->fetchColumn()) fail('Diesem Jahresplan folgen noch Kurse von dir.', 409); }
    $pdo->exec('BEGIN IMMEDIATE');
    try {
        $st = $pdo->prepare('SELECT * FROM jplan_keys WHERE plan_id = ?' . ($own ? '' : ' AND user_id = ' . (int)$u['id'])); $st->execute([$id]);
        foreach ($st->fetchAll() as $r) jp_detach($pdo, $p, $r);
        if ($own) $pdo->prepare('DELETE FROM jplans WHERE id = ?')->execute([$id]);
        $pdo->exec('COMMIT');
    } catch (PDOException $e) { try { $pdo->exec('ROLLBACK'); } catch (PDOException $x) { } throw $e; }
    out([]);
}
case 'ut_plan': { // Kurs: folgt einem Jahresplan (plan_id; 0 = keinem) und/oder Zuordnung der Lernzeiten zu den Blöcken (plan_enc, nur für die Lehrkraft verschlüsselt)
    $u = teacher(); $c = own_class($u, (int)($in['id'] ?? 0)); $pdo = db();
    if (array_key_exists('plan_id', $in)) { $pid = (int)$in['plan_id'];
        if ($pid) { if (!jp_access($u, $pid)) fail('Jahresplan nicht gefunden', 404); }
        $pdo->prepare('UPDATE classes SET plan_id = ? WHERE id = ?')->execute([$pid ?: null, $c['id']]); }
    if (array_key_exists('plan_enc', $in)) { $e = blob($in, 'plan_enc', 400_000); $pdo->prepare('UPDATE classes SET plan_enc = ? WHERE id = ?')->execute([$e !== null && $e !== '' ? $e : null, $c['id']]); }
    $c = own_class($u, (int)$c['id']); out(['plan_id' => (int)($c['plan_id'] ?? 0) ?: null, 'plan_enc' => $c['plan_enc'] ?? null]);
}
case 'ut_sep': { // Kurs: Separationen (wer auf keinen Fall zusammenarbeitet) – nur verschlüsselt für die Lehrkraft; leer = löschen
    $u = teacher(); $c = own_class($u, (int)($in['id'] ?? 0)); $op = (string)($in['op'] ?? ''); $pdo = db();
    if ($op === 'names') { // Namensliste für „Mit wem klappt es nicht?“ (Kursschlüssel); leer = abschalten, dann auch die Wünsche löschen
        $s = blob($in, 'names_enc', 60_000); $on = $s !== null && $s !== '';
        $pdo->prepare('UPDATE classes SET names_enc = ? WHERE id = ?')->execute([$on ? $s : null, $c['id']]);
        if (!$on) $pdo->prepare('DELETE FROM sep_wish WHERE class_id = ?')->execute([$c['id']]);
        out([]); }
    if ($op === 'wish_seen') { // Lehrkraft hat Wünsche gesehen (das Kind liest dann „Deine Lehrkraft hat es gesehen“)
        $st = $pdo->prepare('UPDATE sep_wish SET seen = ? WHERE class_id = ? AND sid = ? AND seen IS NULL');
        foreach (array_slice((array)($in['sids'] ?? []), 0, 400) as $sid) $st->execute([time(), $c['id'], (string)$sid]);
        out([]); }
    $s = blob($in, 'sep_enc', 60_000);
    $pdo->prepare('UPDATE classes SET sep_enc = ? WHERE id = ?')->execute([$s !== null && $s !== '' ? $s : null, $c['id']]); out([]);
}
case 'ut_wish': { // Gerät: „Mit wem klappt es nicht?“ – Namensliste holen (nur für diesen Dialog), Wunsch abgeben (nur für die Lehrkraft verschlüsselt) oder zurückziehen
    $pdo = db(); $k = ucoupling($in); $op = (string)($in['op'] ?? ''); wish_sweep((int)$k['class_id']);
    $q = $pdo->prepare('SELECT names_enc FROM classes WHERE id = ?'); $q->execute([$k['class_id']]); $ne = $q->fetchColumn();
    if (!$ne || $k['kind'] === 'sol') fail('In diesem Kurs nicht möglich.');
    if ($op === 'put') { $d = blob($in, 'data_enc', 4000); if ($d === null || $d === '') fail('Wunsch fehlt');
        $pdo->prepare('INSERT INTO sep_wish (class_id, sid, data_enc, at, seen) VALUES (?,?,?,?,NULL) ON CONFLICT(class_id, sid) DO UPDATE SET data_enc = excluded.data_enc, at = excluded.at, seen = NULL')->execute([$k['class_id'], $k['sid'], $d, time()]); }
    elseif ($op === 'del') $pdo->prepare('DELETE FROM sep_wish WHERE class_id = ? AND sid = ?')->execute([$k['class_id'], $k['sid']]);
    $q = $pdo->prepare('SELECT at, seen FROM sep_wish WHERE class_id = ? AND sid = ?'); $q->execute([$k['class_id'], $k['sid']]); $w = $q->fetch();
    out(['wish' => $w ? ['at' => (int)$w['at'], 'seen' => !empty($w['seen'])] : null, 'me' => $k['sid']] + ($op === 'names' ? ['names_enc' => $ne] : []));
}
case 'ut_pause': { // Gerät: Pflichtpause beginnt (bis …) – nur in einer Lernzeit mit Pflichtpause, nie in Prüfungen; die Lehrkraft sieht „Pause“
    $pdo = db(); $k = ucoupling($in); $z = lz_active((int)$k['class_id']); $cf = $z ? lzcfg_of($z) : null;
    if (!$z || empty($cf['pp'])) out(['pause' => 0]);
    $t = max(0, min((int)($in['until'] ?? 0), time() + $cf['pl'] * 60 + 10)); if ($t <= time()) $t = 0;
    $pdo->prepare('UPDATE ucouplings SET pause_until = ? WHERE id = ?')->execute([$t ?: null, $k['id']]); out(['pause' => $t]);
}
case 'ut_unit': { // starten (vorbereitete), pausieren, fortsetzen, beenden, wieder öffnen, Empfänger ändern, löschen
    $u = teacher(); $pdo = db(); $st = $pdo->prepare('SELECT n.* FROM units n JOIN classes c ON c.id = n.class_id WHERE n.id = ? AND ((c.owner_id = ? AND n.author_id IS NULL) OR n.author_id = ?)'); $st->execute([(int)($in['unit'] ?? 0), $u['id'], $u['id']]);
    $n = $st->fetch() ?: fail('Einheit nicht gefunden', 404); $op = (string)($in['op'] ?? '');
    // Zustände: bereit (vorbereitet, Geräte sehen nichts) → laeuft ⇄ pausiert (Geräte: nur ansehen) → beendet; die Challenge für Schnellere (after_id) startet, pausiert und läuft weiter mit ihrem Lernpfad
    $kids = function ($from, $to, $extra = '') use ($pdo, $n) { $pdo->prepare("UPDATE units SET status = ?$extra WHERE id IN (" . fam_in(unit_fam((int)$n['id'])) . ") AND status = ?")->execute([$to, $from]); }; // auch die in der Lernzeit ergänzte Pflicht-Challenge
    if ($op === 'start') { if ($n['status'] !== 'bereit') fail('Die Einheit ist schon gestartet.'); $pdo->prepare("UPDATE units SET status = 'laeuft', started = ? WHERE id = ?")->execute([time(), $n['id']]);
        $pdo->prepare("UPDATE units SET status = 'laeuft', started = ? WHERE id IN (" . fam_in(unit_fam((int)$n['id'])) . ") AND status = 'bereit'")->execute([time()]); // angehängte Lernpfade und Challenges starten mit
        $q = $pdo->prepare('SELECT 1 FROM lzeit WHERE unit_id = ? AND started IS NULL AND ended IS NULL'); $q->execute([$n['id']]);
        if ($q->fetchColumn()) { lz_close_others((int)$n['class_id'], (int)$n['id']); $pdo->prepare('UPDATE lzeit SET started = ?, work_at = CASE WHEN presi = 0 THEN ? END WHERE unit_id = ? AND started IS NULL AND ended IS NULL')->execute([time(), time(), $n['id']]); } } // vorbereitete Lernzeit beginnt jetzt
    elseif ($op === 'pause') { if ($n['status'] !== 'laeuft') fail('Nur laufende Einheiten lassen sich pausieren.'); $pdo->prepare("UPDATE units SET status = 'pausiert' WHERE id = ?")->execute([$n['id']]); $kids('laeuft', 'pausiert'); }
    elseif ($op === 'resume') { if ($n['status'] !== 'pausiert') fail('Die Einheit ist nicht pausiert.'); $pdo->prepare("UPDATE units SET status = 'laeuft' WHERE id = ?")->execute([$n['id']]); $kids('pausiert', 'laeuft'); }
    elseif ($op === 'end') { $pdo->prepare("UPDATE units SET status = 'beendet', ended = ? WHERE id = ?")->execute([time(), $n['id']]); lz_sweep((int)$n['class_id']); }
    elseif ($op === 'reopen') $pdo->prepare("UPDATE units SET status = 'laeuft', ended = NULL, end_at = CASE WHEN end_at <= ? THEN NULL ELSE end_at END WHERE id = ?")->execute([time(), $n['id']]);
    elseif ($op === 'sched') { // Zeitplan ändern: Start (nur solange vorbereitet) und Ende; ein neues Ende nach „beendet“ öffnet die Einheit wieder (Verlängern)
        if ($n['status'] !== 'bereit' && array_key_exists('start_at', $in)) unset($in['start_at']);
        [$sa, $ea] = sched_in($in, $n['status'] === 'bereit' && $n['start_at'] !== null ? (int)$n['start_at'] : null);
        if ($n['status'] === 'bereit') $pdo->prepare('UPDATE units SET start_at = ?, end_at = ?, started = COALESCE(?, started) WHERE id = ?')->execute([$sa, $ea, $sa, $n['id']]);
        elseif ($n['status'] === 'beendet') { if ($ea === null) fail('Bitte ein neues Ende angeben.'); $pdo->prepare("UPDATE units SET status = 'laeuft', ended = NULL, end_at = ? WHERE id = ?")->execute([$ea, $n['id']]); }
        else $pdo->prepare('UPDATE units SET end_at = ? WHERE id = ?')->execute([$ea, $n['id']]);
    }
    elseif ($op === 'del') { if ($n['status'] === 'bereit') { // vorbereitet: ihre startklaren Challenges und die vorbereitete Lernzeit gehen mit
            $pdo->prepare("UPDATE units SET with_id = NULL, solo = 1 WHERE with_id = ? AND status = 'bereit'")->execute([$n['id']]); // angehängte Einheiten bleiben – als eigene Lernzeit
            $pdo->prepare("DELETE FROM units WHERE after_id = ? AND status = 'bereit'")->execute([$n['id']]);
            $pdo->prepare('DELETE FROM lzeit WHERE unit_id = ? AND started IS NULL')->execute([$n['id']]); }
        $pdo->prepare('DELETE FROM units WHERE id = ?')->execute([$n['id']]); }
    elseif ($op === 'doc') out(['doc_enc' => $n['doc_enc'], 'doc_v' => (int)$n['doc_v'], 'has_prev' => $n['prev_doc_enc'] !== null]); // Material der Einheit (mit dem Klassenschlüssel verschlüsselt), z. B. für die Live-Ansicht
    elseif ($op === 'docupd' || $op === 'docundo') { // laufende Einheit für die Klasse korrigieren – nur Lernpfad/Challenge, nie Prüfungen; die Geräte holen die neue Fassung beim nächsten Abgleich
        // auch vorbereitet oder pausiert (Förderchallenge: „Kind dazunehmen“ vor der Freigabe) – beendete Einheiten nicht
        if (!in_array($n['status'], ['laeuft', 'pausiert', 'bereit'], true) || !in_array($n['form'], ['lernpfad', 'challenge'], true)) fail('Nur laufende, pausierte oder vorbereitete Lernpfade und Challenges lassen sich ändern.');
        if ($op === 'docupd') $pdo->prepare('UPDATE units SET prev_doc_enc = doc_enc, doc_enc = ?, title = ?, doc_v = doc_v + 1 WHERE id = ?')->execute([str($in, 'doc_enc', 40_000_000, true), str($in, 'title', 200) ?: $n['title'], $n['id']]);
        else { if ($n['prev_doc_enc'] === null) fail('Es gibt keine vorige Fassung.'); $pdo->prepare('UPDATE units SET doc_enc = prev_doc_enc, prev_doc_enc = doc_enc, doc_v = doc_v + 1 WHERE id = ?')->execute([$n['id']]); }
        out(['ok' => true]);
    }
    elseif ($op === 'board') { // Fahrplan (Tafel mit Uhrzeiten) für die Geräte der Klasse – mit dem Klassenschlüssel verschlüsselt, nur laufende Lernpfade/Challenges
        if ($n['status'] !== 'laeuft' || !in_array($n['form'], ['lernpfad', 'challenge'], true)) fail('Den Fahrplan gibt es nur für laufende Lernpfade und Challenges.');
        $pdo->prepare('UPDATE units SET board_enc = ?, board_v = ? WHERE id = ?')->execute([str($in, 'board_enc', 200_000, true), max(time(), (int)$n['board_v'] + 1), $n['id']]); out(['ok' => true]);
    }
    elseif ($op === 'targets') { // Empfänger einer Einheit ändern (null = ganze Klasse); die Challenge für Schnellere (after_id) folgt ihrem Lernpfad. Entfernte behalten ihren Stand (wieder ergänzen: weiterarbeiten)
        if ($n['status'] === 'beendet') fail('Die Einheit ist beendet – erst wieder aufnehmen.');
        $t = isset($in['targets']) && is_array($in['targets']) ? json_encode(array_values(array_unique(array_map('strval', $in['targets'])))) : null; if ($t === '[]') fail('Bitte mindestens eine Person auswählen.');
        $pdo->prepare('UPDATE units SET targets = ? WHERE id = ? OR after_id = ?')->execute([$t, $n['id'], $n['id']]); }
    elseif ($op === 'attach' || $op === 'solo') { // Lerneinheit an eine andere Lernzeit hängen (als Pflicht) bzw. als eigene Lernzeit herauslösen – nur vorbereitete und beendete;
        // die Challenge für Schnellere hängt fest an ihrer Pflicht-Einheit und wandert immer mit; was an der Einheit als Pflicht hing, kommt mit zur neuen Lernzeit
        $grp = fn($x) => $x === 'bereit' ? 'r' : ($x === 'beendet' ? 'e' : '');
        if (!$grp($n['status'])) fail('In einer laufenden oder pausierten Lernzeit lässt sich nichts umhängen.');
        if ($n['after_id']) fail('Eine Challenge für Schnellere hängt an ihrem Lernpfad und wandert mit ihm.');
        if ($op === 'solo') { if (!$n['with_id']) fail('Die Einheit ist schon eine eigene Lernzeit.');
            $pdo->prepare('UPDATE units SET with_id = NULL, solo = 1 WHERE id = ?')->execute([$n['id']]);
            if ($n['status'] === 'bereit' && in_array($n['form'], ['lernpfad', 'challenge'], true) && is_array($in['lz'] ?? null)) { // vorbereitet: wieder eine eigene Lernzeit (eigene Presi, falls sie eine hatte)
                $q = $pdo->prepare('SELECT 1 FROM lzeit WHERE unit_id = ? AND started IS NULL AND ended IS NULL'); $q->execute([$n['id']]); if (!$q->fetchColumn()) lz_new((int)$n['class_id'], (int)$n['id'], $in['lz'], false); }
            out([]); }
        $q = $pdo->prepare('SELECT * FROM units WHERE id = ? AND class_id = ?'); $q->execute([(int)($in['to'] ?? 0), $n['class_id']]); $t = $q->fetch() ?: fail('Lernzeit nicht gefunden', 404);
        for ($i = 0; $t['with_id'] && $i < 9; $i++) { $q->execute([(int)$t['with_id'], $n['class_id']]); $t = $q->fetch() ?: fail('Lernzeit nicht gefunden', 404); } // zur Lernzeit selbst
        if ($t['after_id']) fail('An eine Challenge für Schnellere lässt sich nichts hängen.');
        if ((int)$t['id'] === (int)$n['id']) fail('Die Einheit gehört schon zu dieser Lernzeit.');
        if ($grp($t['status']) !== $grp($n['status'])) fail($n['status'] === 'bereit' ? 'Vorbereitetes lässt sich nur an eine vorbereitete Lernzeit hängen.' : 'Beendetes lässt sich nur an eine beendete Lernzeit hängen.');
        $pdo->prepare('UPDATE units SET with_id = ?, solo = 0 WHERE id = ? OR with_id = ?')->execute([$t['id'], $n['id'], $n['id']]); // flach: alles hängt direkt an der Lernzeit
        $pdo->prepare("UPDATE units SET start_at = NULL, end_at = NULL WHERE (id = ? OR with_id = ?) AND status = 'bereit'")->execute([$n['id'], $t['id']]); // startet mit der Lernzeit, nicht nach eigenem Zeitplan
        out(['to' => (int)$t['id']]);
    }
    else fail('Unbekannt');
    out([]);
}
case 'ut_bd_t': { // KollaBoard (Lehrkraft): alle Kärtchen mit Platz (sid → Name nur im Browser der Lehrkraft); put = eigenes Kärtchen (sid „L“), del = jedes Kärtchen löschen (Moderation)
    $u = teacher(); $pdo = db(); $st = $pdo->prepare("SELECT n.* FROM units n JOIN classes c ON c.id = n.class_id WHERE n.id = ? AND n.form = 'board' AND ((c.owner_id = ? AND n.author_id IS NULL) OR n.author_id = ?)"); $st->execute([(int)($in['unit'] ?? 0), $u['id'], $u['id']]);
    $n = $st->fetch() ?: fail('Board nicht gefunden', 404); $st->closeCursor();
    if (isset($in['put']) || isset($in['del'])) {
        $iid = (string)($in['put']['iid'] ?? $in['del'] ?? ''); if (!preg_match('~^[A-Za-z0-9_-]{8,24}$~', $iid)) fail('Kärtchen ungültig');
        $o = $pdo->prepare('SELECT sid FROM ub_items WHERE unit_id = ? AND iid = ?'); $o->execute([$n['id'], $iid]); $old = $o->fetch(); $o->closeCursor();
        if (isset($in['put']) && $old && $old['sid'] !== 'L') fail('Kärtchen der Schüler kannst du löschen, aber nicht ändern.', 403);
        $pdo->exec('BEGIN IMMEDIATE');
        try {
            $seq = $pdo->prepare('SELECT COALESCE(MAX(seq), 0) + 1 FROM ub_items WHERE unit_id = ?'); $seq->execute([$n['id']]); $q = (int)$seq->fetchColumn(); $seq->closeCursor();
            if (isset($in['put'])) $pdo->prepare('INSERT INTO ub_items (unit_id, iid, seq, sid, data_enc, created, updated) VALUES (?,?,?,?,?,?,?) ON CONFLICT(unit_id, iid) DO UPDATE SET seq = excluded.seq, data_enc = excluded.data_enc, updated = excluded.updated')
                ->execute([$n['id'], $iid, $q, 'L', str($in['put'], 'data_enc', 20000, true), time(), time()]);
            elseif ($old) $pdo->prepare('UPDATE ub_items SET seq = ?, data_enc = NULL, deleted = 1, updated = ? WHERE unit_id = ? AND iid = ?')->execute([$q, time(), $n['id'], $iid]);
            $pdo->exec('COMMIT');
        } catch (Throwable $e) { $pdo->exec('ROLLBACK'); throw $e; }
    }
    $it = $pdo->prepare('SELECT iid, seq, sid, data_enc, deleted FROM ub_items WHERE unit_id = ? AND seq > ? ORDER BY seq LIMIT 2000'); $it->execute([$n['id'], max(0, (int)($in['since'] ?? 0))]);
    out(['status' => $n['status'], 'items' => array_map(fn($x) => ['iid' => $x['iid'], 'seq' => (int)$x['seq'], 'sid' => $x['sid'], 'data_enc' => $x['data_enc'], 'deleted' => (int)$x['deleted']], $it->fetchAll())]);
}
case 'ut_status': { // Dashboard: Lebenszeichen der Geräte und geänderte Bearbeitungsstände seit „since“
    $u = teacher(); $c = own_class($u, (int)($in['id'] ?? 0)); $pdo = db(); $since = max(0, (int)($in['since'] ?? 0));
    // SOL-Einheiten aus diesem Kurs (liegen im Lernplan der Klasse, Stand für mich verschlüsselt): ihre Geräte und Stände kommen dazu
    $sq = $pdo->prepare('SELECT n.id, n.class_id FROM units n JOIN sol_tasks t ON t.unit_id = n.id WHERE t.kurs_id = ? AND n.author_id = ?'); $sq->execute([$c['id'], $u['id']]); $SU = $sq->fetchAll();
    $cls = implode(',', array_unique(array_merge([(int)$c['id']], array_map(fn($x) => (int)$x['class_id'], $SU)))); $uids = implode(',', array_map(fn($x) => (int)$x['id'], $SU) ?: [0]);
    if ((int)$c['leih']) leih_sweep((int)$c['id']); lz_sweep((int)$c['id']);
    // Leih-iPads: wer zuletzt abgemeldet wurde (die letzten 3 Stunden); zweite Zugänge (Safari über ByCS), die die Lehrkraft noch nicht gesehen hat
    $o = $pdo->prepare("SELECT k.sid, k.out_reason, k.out_at FROM ucouplings k WHERE k.class_id = ? AND k.out_reason IN ('inaktiv', 'zeit') AND k.out_at > ? AND NOT EXISTS (SELECT 1 FROM ucouplings x WHERE x.class_id = k.class_id AND x.sid = k.sid AND x.id > k.id)"); // nur, wenn es die letzte Anmeldung der Person war
    $o->execute([$c['id'], time() - 3 * 3600]); $OUTS = $o->fetchAll();
    $o = $pdo->prepare("SELECT id, sid, note, paired FROM ucouplings WHERE class_id = ? AND note IS NOT NULL AND revoked = 0"); $o->execute([$c['id']]); $NOTES = $o->fetchAll();
    $k = $pdo->query("SELECT sid, MAX(last_seen) AS seen, MAX(token_hash IS NOT NULL AND revoked = 0) AS paired, MAX(pause_until) AS pause FROM ucouplings WHERE class_id IN ($cls) GROUP BY sid");
    $p = $pdo->prepare("SELECT p.unit_id, p.sid, p.data_enc, p.updated, p.submitted, CASE WHEN p.hand_at >= ? THEN p.hand_enc END AS hand_enc FROM uprogress p JOIN units n ON n.id = p.unit_id WHERE (n.class_id = ? AND n.author_id IS NULL OR n.id IN ($uids)) AND p.updated >= ?"); $p->execute([$since, $c['id'], $since]); // Fotos nur, wenn sie seit „since“ neu sind
    $a = $pdo->prepare("SELECT a.id, a.unit_id, a.text_enc, a.targets, a.created, (SELECT GROUP_CONCAT(s.sid, char(31)) FROM uannounce_seen s WHERE s.ann_id = a.id) AS seen FROM uannounce a JOIN units n ON n.id = a.unit_id WHERE (n.class_id = ? AND n.author_id IS NULL OR n.id IN ($uids)) AND n.status = 'laeuft' ORDER BY a.created DESC");
    $a->execute([$c['id']]);
    $f = $pdo->prepare("SELECT f.unit_id, f.sid, COUNT(*) AS n, MAX(f.t) AS last, GROUP_CONCAT(CASE WHEN f.t > ? THEN f.t END) AS recent FROM ufokus f JOIN units n ON n.id = f.unit_id WHERE (n.class_id = ? AND n.author_id IS NULL OR n.id IN ($uids)) GROUP BY f.unit_id, f.sid");
    $f->execute([time() - 3600, $c['id']]);
    out(lz_teacher((int)$c['id']) + ['now' => time(), 'outs' => $OUTS, 'notes' => $NOTES, 'devices' => $k->fetchAll(), 'progress' => $p->fetchAll(), 'fokus' => $f->fetchAll(), 'anns' => array_map(fn($x) => ['id' => (int)$x['id'], 'unit_id' => (int)$x['unit_id'], 'text_enc' => $x['text_enc'], 'targets' => $x['targets'] ? json_decode($x['targets'], true) : null, 'created' => (int)$x['created'], 'seen' => $x['seen'] !== null && $x['seen'] !== '' ? explode(chr(31), $x['seen']) : []], $a->fetchAll())]);
}
case 'ut_ann': { // Ansage an die Klasse (alle oder einzelne) in einer laufenden Einheit – springt auf den Geräten von selbst auf
    $u = teacher(); $pdo = db(); $st = $pdo->prepare("SELECT n.* FROM units n JOIN classes c ON c.id = n.class_id WHERE n.id = ? AND ((c.owner_id = ? AND n.author_id IS NULL) OR n.author_id = ?) AND n.status = 'laeuft'"); $st->execute([(int)($in['unit'] ?? 0), $u['id'], $u['id']]);
    $n = $st->fetch() ?: fail('Die Einheit läuft nicht (mehr).', 404);
    $t = isset($in['targets']) && is_array($in['targets']) ? array_values(array_slice(array_map(fn($x) => substr((string)$x, 0, 40), $in['targets']), 0, 200)) : null;
    if ($t !== null && !$t) fail('Niemand ausgewählt.');
    $pdo->prepare('INSERT INTO uannounce (unit_id, text_enc, targets, created) VALUES (?,?,?,?)')->execute([$n['id'], str($in, 'text_enc', 20000, true), $t !== null ? json_encode($t) : null, time()]);
    out(['id' => (int)$pdo->lastInsertId()]);
}
/* ---------- Modul Unterricht (Schüler-Gerät; ohne Anmeldung, über den Geräteschlüssel) ---------- */
case 'ut_ann_seen': { // Gerät: Ansage gesehen (erscheint nicht wieder; die Lehrkraft sieht „gesehen: x/y“)
    $pdo = db(); $k = ucoupling($in); $id = (int)($in['ann'] ?? 0);
    $ok = $pdo->prepare('SELECT 1 FROM uannounce a JOIN units n ON n.id = a.unit_id WHERE a.id = ? AND n.class_id = ?'); $ok->execute([$id, $k['class_id']]); if (!$ok->fetchColumn()) fail('Ansage nicht gefunden', 404);
    $pdo->prepare('INSERT OR IGNORE INTO uannounce_seen (ann_id, sid, at) VALUES (?,?,?)')->execute([$id, $k['sid'], time()]); out([]);
}
case 'ut_pair': { // Einmal-QR-Code einlösen → Geräteschlüssel
    throttle('u', 30); $pdo = db(); $sec = str($in, 'secret', 80, true);
    $st = $pdo->prepare('SELECT k.*, c.name, c.fach, c.owner_id FROM ucouplings k JOIN classes c ON c.id = k.class_id WHERE k.class_id = ? AND k.qr_hash = ? AND k.token_hash IS NULL AND k.revoked = 0');
    $st->execute([(int)($in['class'] ?? 0), hash('sha256', $sec)]); $k = $st->fetch();
    if (!$k) { throttle_fail('u'); fail('Dieser QR-Code ist schon benutzt oder nicht mehr gültig. Bitte deine Lehrkraft um einen neuen.', 403); }
    $tok = bin2hex(random_bytes(24));
    $pdo->prepare('UPDATE ucouplings SET token_hash = ?, qr_hash = NULL, paired = ?, last_seen = ? WHERE id = ?')->execute([hash('sha256', $tok), time(), time(), $k['id']]);
    if ($uid = lti_uid($in)) lti_link($uid, (int)$k['class_id'], (string)$k['sid']); // aus ByCS gestartet: dieses Konto = diese Kennung
    out(['token' => $tok]);
}
case 'ut_move': { // Safari: Übergabe-Geheimnis für das Symbol auf dem Home-Bildschirm (eine Stunde gültig, jedes Laden erneuert es)
    $k = ucoupling($in); $sec = rtrim(strtr(base64_encode(random_bytes(16)), '+/', '-_'), '=');
    db()->prepare('UPDATE ucouplings SET move_hash = ?, move_until = ? WHERE id = ?')->execute([hash('sha256', $sec), time() + 3600, $k['id']]);
    out(['secret' => $sec]);
}
case 'ut_take': { // Symbol auf dem Home-Bildschirm übernimmt die Kopplung aus Safari: neuer Geräteschlüssel, der von Safari gilt nicht mehr
    throttle('u', 30); $pdo = db(); $sec = str($in, 'secret', 80, true);
    $st = $pdo->prepare('SELECT id, token_hash FROM ucouplings WHERE class_id = ? AND move_hash = ? AND move_until > ? AND revoked = 0'); $st->execute([(int)($in['class'] ?? 0), hash('sha256', $sec), time()]); $k = $st->fetch();
    if (!$k) { throttle_fail('u'); fail('Die Übergabe aus Safari ist abgelaufen oder schon benutzt. Öffne den Player in Safari noch einmal und lege das Symbol neu an – oder bitte deine Lehrkraft um einen neuen QR-Code.', 403); }
    $tok = bin2hex(random_bytes(24));
    $pdo->prepare('UPDATE ucouplings SET token_hash = ?, moved_hash = ?, move_hash = NULL, move_until = NULL, last_seen = ? WHERE id = ?')->execute([hash('sha256', $tok), $k['token_hash'], time(), $k['id']]);
    out(['token' => $tok]);
}
case 'ut_relink': { // Safari über ByCS, nachdem das Symbol die Kopplung übernommen hat: alte Kopplung dieses Geräts + ByCS-Sitzung derselben Kennung
                  // → eigener, zweiter Zugang (das Symbol bleibt gekoppelt); die Lehrkraft sieht einen Hinweis im Kurs
    throttle('u', 30); $pdo = db(); $t = (string)($in['token'] ?? ''); if (!preg_match('~^[0-9a-f]{48}$~', $t)) fail('Nicht gekoppelt', 401);
    $st = $pdo->prepare('SELECT k.* FROM ucouplings k JOIN classes c ON c.id = k.class_id WHERE k.moved_hash = ? AND k.revoked = 0 AND c.leih = 0'); $st->execute([hash('sha256', $t)]); $k = $st->fetch(); $st->closeCursor();
    $uid = lti_uid($in);
    if (!$k || !$uid || lti_sid($uid, (int)$k['class_id']) !== (string)$k['sid']) { throttle_fail('u'); fail('Dieser Kurs ist jetzt im Symbol „pathfinder“ auf deinem Home-Bildschirm. Öffne pathfinder bitte dort.', 403); }
    $tok = bin2hex(random_bytes(24));
    $pdo->prepare("INSERT INTO ucouplings (class_id, sid, token_hash, created, paired, last_seen, note) VALUES (?,?,?,?,?,?,'safari')")->execute([$k['class_id'], $k['sid'], hash('sha256', $tok), time(), time(), time()]);
    $pdo->prepare('UPDATE ucouplings SET moved_hash = NULL WHERE id = ?')->execute([$k['id']]); // die alte Kopplung von Safari gilt nur einmal
    out(['token' => $tok]);
}
case 'ut_act': { // Leih-iPads: Lebenszeichen alle 30 s (act = 1, wenn seitdem getippt wurde); beendet abgelaufene Anmeldungen
    ucoupling($in); out([]);
}
case 'ut_leave': { // Leih-iPads: „Fertig“ (abmelden) oder „Name falsch geschrieben“ (frische Anmeldung ohne Stand wieder entfernen)
    $pdo = db(); $k = ucoupling($in); if (!(int)$k['leih']) fail('Nur bei Leih-iPads.');
    if (($in['why'] ?? '') === 'falsch' && time() - (int)$k['paired'] < 600) {
        $q = $pdo->prepare('SELECT (SELECT COUNT(*) FROM uprogress p JOIN units n ON n.id = p.unit_id WHERE n.class_id = ? AND p.sid = ?) + (SELECT COUNT(*) FROM ucouplings WHERE class_id = ? AND sid = ? AND id <> ?)');
        $q->execute([$k['class_id'], $k['sid'], $k['class_id'], $k['sid'], $k['id']]); $n = (int)$q->fetchColumn(); $q->closeCursor();
        if (!$n) { $pdo->prepare('DELETE FROM ucouplings WHERE id = ?')->execute([$k['id']]); out(['gone' => true]); }
    }
    leih_out([(int)$k['id']], in_array($in['why'] ?? '', ['inaktiv', 'zeit'], true) ? $in['why'] : 'fertig'); out([]);
}
case 'ut_tafel_info': // Tafel-QR-Code: Klasse und öffentlicher Schlüssel der Lehrkraft (zum Verschlüsseln des Namens)
case 'ut_join': { // Tafel-QR-Code mit PIN einlösen → Geräteschlüssel; der Name kommt nur verschlüsselt (für die Lehrkraft)
    throttle('t', 120); $pdo = db(); $sec = str($in, 'secret', 80, true);
    $st = $pdo->prepare('SELECT c.*, u.pub_key, u.kuerzel FROM classes c JOIN users u ON u.id = c.owner_id WHERE c.id = ? AND c.tafel_hash = ?'); $st->execute([(int)($in['class'] ?? 0), hash('sha256', $sec)]); $c = $st->fetch();
    if (!$c || (int)$c['tafel_until'] < time()) { throttle_fail('t'); fail('Dieser Tafel-Code gilt nicht mehr. Bitte deine Lehrkraft, ihn neu zu zeigen.', 403); }
    if ($a === 'ut_tafel_info') { $uid = lti_uid($in); out(['class' => ['name' => $c['name'], 'fach' => $c['fach'], 'kind' => $c['kind'], 'leih' => !empty($c['leih'])], 'teacher' => $c['kuerzel'], 'pub_key' => $c['pub_key'], 'known' => $uid && lti_sid($uid, (int)$c['id']) !== null]); }
    if (!hash_equals((string)$c['tafel_pin'], hash('sha256', $sec . '|' . str($in, 'pin', 12, true)))) {
        throttle_fail('t');
        $f = (int)$c['tafel_fails'] + 1; // zu viele falsche PINs: Code verfällt (die Lehrkraft zeigt einen neuen)
        if ($f >= 25) { $pdo->prepare('UPDATE classes SET tafel_hash = NULL, tafel_pin = NULL, tafel_until = NULL, tafel_fails = 0 WHERE id = ?')->execute([$c['id']]); fail('Zu viele falsche PINs – der Tafel-Code gilt nicht mehr. Bitte deine Lehrkraft um einen neuen.', 403); }
        $pdo->prepare('UPDATE classes SET tafel_fails = ? WHERE id = ?')->execute([$f, $c['id']]); fail('Die PIN stimmt nicht.', 403);
    }
    $tok = bin2hex(random_bytes(24)); $leih = !empty($c['leih']);
    $uid = $leih ? null : lti_uid($in); $known = $uid ? lti_sid($uid, (int)$c['id']) : null; // aus ByCS gestartet und schon bekannt: wieder derselbe Platz, ohne neue Zuordnung
    // Leih-iPads: derselbe Name (Kennzeichen = HMAC mit dem Klassenschlüssel, berechnet auf dem iPad) → derselbe Platz, der Stand geht weiter.
    // Eine noch offene Anmeldung desselben Namens auf einem anderen iPad endet dabei.
    $tag = $leih && preg_match('~^[0-9a-f]{64}$~', (string)($in['tag'] ?? '')) ? (string)$in['tag'] : null;
    if ($tag) { $q = $pdo->prepare('SELECT sid FROM ucouplings WHERE class_id = ? AND name_tag = ? ORDER BY id LIMIT 1'); $q->execute([$c['id'], $tag]); $known = $q->fetchColumn() ?: null; $q->closeCursor(); }
    $ne = str($in, 'name_enc', 4000, !$known);
    $sid = $known ?: 'T' . bin2hex(random_bytes(8));
    if ($tag && $known) { $q = $pdo->prepare('SELECT id FROM ucouplings WHERE class_id = ? AND sid = ? AND revoked = 0 AND token_hash IS NOT NULL'); $q->execute([$c['id'], $sid]); leih_out(array_map('intval', $q->fetchAll(PDO::FETCH_COLUMN)), 'anderes'); }
    $pdo->prepare('INSERT INTO ucouplings (class_id, sid, token_hash, created, paired, last_seen, name_enc, name_tag, act) VALUES (?,?,?,?,?,?,?,?,?)')->execute([$c['id'], $sid, hash('sha256', $tok), time(), time(), time(), $known && !$tag ? null : $ne, $tag, $leih ? time() : null]);
    if ($uid && !$known) lti_link($uid, (int)$c['id'], $sid);
    out(['token' => $tok, 'known' => (bool)$known, 'leih' => $leih]);
}
case 'ut_poll': { // Gerät fragt nach: laufende Einheiten (Lernpfad nur, wenn noch nicht vorhanden), öffentlicher Schlüssel der Lehrkraft
    $pdo = db(); $k = ucoupling($in); if ($k['kind'] === 'sol') sol_autoend();
    if (time() - (int)($k['last_seen'] ?? 0) >= 60) $pdo->prepare('UPDATE ucouplings SET last_seen = ? WHERE id = ?')->execute([time(), $k['id']]); // höchstens 1× je Minute (Dashboard: aktiv bis 120 s)
    $have = array_map('intval', (array)($in['have'] ?? []));
    $hv = (array)($in['have_v'] ?? []); // Fassung des Lernpfads auf dem Gerät (korrigiert die Lehrkraft, kommt die neue)
    $hb = (array)($in['have_b'] ?? []); // Fassung des Fahrplans auf dem Gerät
    // lazy (pathfinder-App ab 18.12.2026): beendete Einheiten nur als Liste – den Lernpfad holt das Gerät erst beim Öffnen (ut_doc) und behält ihn.
    // Ausnahme Challenges: ihre Zuteilung (wer sie sieht) steht verschlüsselt im Lernpfad. Ältere App-Fassungen bekommen alles wie bisher.
    $lazy = !empty($in['lazy']);
    $n = $pdo->prepare("SELECT n.id, n.title, n.form, n.targets, n.started, n.status, n.end_at, n.doc_enc, n.doc_v, n.stats, n.board_enc, n.board_v, (SELECT pub_key FROM users WHERE id = n.author_id) AS apub, p.submitted,
        n.after_id, (SELECT a.status FROM units a WHERE a.id = n.after_id) AS after_st, (SELECT ap.submitted FROM uprogress ap WHERE ap.unit_id = n.after_id AND ap.sid = ?) AS after_sub, e.lock AS e_lock, e.v AS e_v, e.files_enc AS e_files, e.comments_enc AS e_cm, e.cupd AS e_cupd
        FROM units n LEFT JOIN uprogress p ON p.unit_id = n.id AND p.sid = ? LEFT JOIN uedit e ON e.unit_id = n.id AND e.sid = ? WHERE n.class_id = ? AND n.status IN ('laeuft', 'pausiert') ORDER BY n.started DESC");
    $n->execute([$k['sid'], $k['sid'], $k['sid'], $k['class_id']]); $L = [];
    foreach ($n->fetchAll() as $x) {
        if ($x['targets'] !== null && !in_array($k['sid'], json_decode($x['targets'], true) ?: [], true)) continue;
        if ($x['after_id'] && !$x['after_sub'] && in_array($x['after_st'], ['laeuft', 'pausiert', 'bereit'], true)) continue; // Challenge für Schnellere: erst nach Abgabe des Lernpfads
        $sx = $x['stats'] ? json_decode($x['stats'], true) : null; // Ø und Bester erst ab 3 Personen (sonst ließe sich zurückrechnen)
        $L[] = ['id' => (int)$x['id'], 'title' => $x['title'], 'form' => $x['form'], 'started' => (int)$x['started'], 'end_at' => $x['end_at'] ? (int)$x['end_at'] : null, 'pub' => $x['apub'], 'submitted' => $x['submitted'] ? (int)$x['submitted'] : null, 'stats' => $sx && ($sx['n'] ?? 0) >= 3 ? $sx : null, 'doc_v' => (int)$x['doc_v'], 'after' => $x['after_id'] ? (int)$x['after_id'] : null, 'board_v' => (int)$x['board_v']] + ($x['status'] === 'pausiert' ? ['paused' => 1] : [])
            + ($x['board_v'] && (int)($hb[$x['id']] ?? 0) !== (int)$x['board_v'] ? ['board_enc' => $x['board_enc']] : [])
            + (in_array((int)$x['id'], $have, true) && (int)($hv[$x['id']] ?? $x['doc_v']) === (int)$x['doc_v'] ? [] : ['doc_enc' => $x['doc_enc']])
            + ($x['e_v'] !== null ? ['edit' => ['lock' => (int)$x['e_lock'], 'v' => (int)$x['e_v'], 'files_enc' => $x['e_files'], 'comments_enc' => $x['e_cm'], 'cupd' => (int)$x['e_cupd']]] : []);
    }
    // Ansagen der Lehrkraft, die dieses Gerät noch nicht gesehen hat (je laufende Einheit)
    $an = $pdo->prepare('SELECT a.id, a.unit_id, a.text_enc, a.targets, a.created FROM uannounce a WHERE a.unit_id = ? AND NOT EXISTS (SELECT 1 FROM uannounce_seen s WHERE s.ann_id = a.id AND s.sid = ?) ORDER BY a.created');
    foreach ($L as &$lu) { $an->execute([$lu['id'], $k['sid']]); $A = [];
        foreach ($an->fetchAll() as $a) if ($a['targets'] === null || in_array($k['sid'], json_decode($a['targets'], true) ?: [], true)) $A[] = ['id' => (int)$a['id'], 'text_enc' => $a['text_enc'], 'created' => (int)$a['created']];
        if ($A) $lu['anns'] = $A; }
    unset($lu);
    $o = $pdo->prepare('SELECT u.pub_key, u.kuerzel FROM users u WHERE u.id = ?'); $o->execute([$k['owner_id']]); $ow = $o->fetch();
    // beendete Einheiten (dieses Schuljahr): auf dem Gerät nur ansehen bzw. als eigenes Projekt übernehmen
    $e = $pdo->prepare("SELECT id, title, form, targets, ended, doc_enc, doc_v, after_id, board_enc, board_v FROM units WHERE class_id = ? AND status = 'beendet' AND ended > ? ORDER BY ended DESC LIMIT " . ($lazy ? 150 : 30)); // neue App-Fassungen: nur Liste (Lernpfad beim Öffnen) – auch für „Alle meine JPad-Projekte“
    $e->execute([$k['class_id'], time() - 300 * 86400]); $E = [];
    foreach ($e->fetchAll() as $x) {
        if ($x['targets'] !== null && !in_array($k['sid'], json_decode($x['targets'], true) ?: [], true)) continue;
        if ($lazy && count($E) >= 30 && $x['form'] === 'challenge') continue; // ältere Challenges wie bisher nicht (Zuteilung steckt im Lernpfad)
        $E[] = ['id' => (int)$x['id'], 'title' => $x['title'], 'form' => $x['form'], 'ended' => (int)$x['ended'], 'after' => $x['after_id'] ? (int)$x['after_id'] : null, 'board_v' => (int)$x['board_v'], 'doc_v' => (int)$x['doc_v']]
            + ($x['board_v'] && (int)($hb[$x['id']] ?? 0) !== (int)$x['board_v'] ? ['board_enc' => $x['board_enc']] : [])
            + (in_array((int)$x['id'], $have, true) || ($lazy && $x['form'] !== 'challenge') ? [] : ['doc_enc' => $x['doc_enc']]);
    }
    $w = $pdo->prepare('SELECT MAX(watch_until) FROM ucouplings WHERE class_id = ? AND sid = ?'); $w->execute([$k['class_id'], $k['sid']]);
    // Apps, die die Lehrkraft für diese Klasse freigegeben hat (gesperrt, solange in der Klasse eine Prüfung läuft)
    $x = $pdo->prepare("SELECT COUNT(*) FROM exams WHERE class_id = ? AND status = 'offen'"); $x->execute([$k['class_id']]); $exam = (int)$x->fetchColumn() > 0;
    $ha = array_map('strval', (array)($in['have_apps'] ?? [])); $A = [];
    if (!$exam) { $q = $pdo->prepare('SELECT app_id, doc_enc, updated FROM capps WHERE class_id = ?'); $q->execute([$k['class_id']]);
        foreach ($q->fetchAll() as $y) $A[] = ['id' => $y['app_id'], 'v' => (int)$y['updated']] + (in_array($y['app_id'] . ':' . $y['updated'], $ha, true) ? [] : ['doc_enc' => $y['doc_enc']]); }
    $q = $pdo->prepare("SELECT id, local_id, kind, status, decided, hash, reply_enc FROM ushare WHERE class_id = ? AND sid = ? AND created > ? ORDER BY id"); $q->execute([$k['class_id'], $k['sid'], time() - 120 * 86400]);
    $SOLT = $k['kind'] === 'sol' ? sol_for_sid((int)$k['class_id'], (string)$k['sid']) : null;
    $PP = $k['kind'] === 'sol' ? ['entries' => array_map(fn($e) => ['id' => $e['id'], 'data_enc' => $e['data_enc'], 'updated' => $e['updated']], pp_entries((int)$k['class_id'])),
        'exams' => array_values(array_map(fn($x) => array_diff_key($x, ['sids' => 1]), array_filter(pp_exams((int)$k['class_id']), fn($x) => $x['sids'] === null || in_array((string)$k['sid'], $x['sids'], true)))),
        'rules' => pp_rules(), 'role' => in_array((string)$k['sid'], pp_roles((int)$k['class_id']), true)] : null;
    // Lernzeit des Kurses (nur, wenn das Kind zu ihrer Einheit gehört): Zeiten und Helfer:innen (Name mit dem Kursschlüssel, ohne Platz)
    $LZ = null; if ($k['kind'] !== 'sol' && ($z = lz_active((int)$k['class_id']))) {
        $q = $pdo->prepare('SELECT targets FROM units WHERE id = ?'); $q->execute([$z['unit_id']]); $tg = $q->fetchColumn();
        if ($tg === null || $tg === false || in_array($k['sid'], json_decode((string)$tg, true) ?: [], true)) {
            $q = $pdo->prepare('SELECT sid, name_enc FROM lz_help WHERE lz_id = ? ORDER BY at LIMIT 40'); $q->execute([$z['id']]); $HL = $q->fetchAll();
            $q = $pdo->prepare('SELECT data_enc FROM lz_team WHERE lz_id = ? AND sid = ?'); $q->execute([$z['id'], $k['sid']]); // nur die eigene Zeile: mein Team (Kursschlüssel)
            $LZ = array_diff_key(lz_out($z), ['lp' => 1, 'presi' => 1, 'teams_v' => 1, 'tg' => 1]) + ['helfer' => array_map(fn($x) => $x['name_enc'], $HL), 'ich' => in_array($k['sid'], array_column($HL, 'sid'), true), 'team' => $q->fetchColumn() ?: null];
        } }
    // Leih-iPads: Person steht (noch) nicht auf der Namensliste – nach 20 Sekunden, vorher ordnet probe genaue Treffer von selbst zu.
    // In die Liste aufgenommene behalten ihre Kennung „T…“, haben aber eine Anmeldung ohne name_enc (ut_merge).
    $noname = false;
    if ((int)$k['leih'] && $k['sid'][0] === 'T' && time() - (int)$k['paired'] > 20) { $q2 = $pdo->prepare('SELECT 1 FROM ucouplings WHERE class_id = ? AND sid = ? AND name_enc IS NULL LIMIT 1'); $q2->execute([$k['class_id'], $k['sid']]); $noname = !$q2->fetchColumn(); }
    // „Mit wem klappt es nicht?“: nur, wenn die Lehrkraft die Namensliste dafür bereitgestellt hat (ab Jgst. 8) – hier nur der Stand des eigenen Wunschs
    $WI = null; if ($k['kind'] !== 'sol') { $q2 = $pdo->prepare('SELECT names_enc IS NOT NULL FROM classes WHERE id = ?'); $q2->execute([$k['class_id']]);
        if ($q2->fetchColumn()) { $q2 = $pdo->prepare('SELECT at, seen FROM sep_wish WHERE class_id = ? AND sid = ?'); $q2->execute([$k['class_id'], $k['sid']]); $wr = $q2->fetch(); $WI = ['on' => 1, 'at' => $wr ? (int)$wr['at'] : 0, 'seen' => $wr ? !empty($wr['seen']) : false]; } }
    $PA = $LZ && !empty($LZ['pp']) && !$exam && (int)($k['pause_until'] ?? 0) > time() ? (int)$k['pause_until'] : 0; // laufende Pflichtpause (auch nach einem Neustart der App)
    out(($noname ? ['noname' => 1] : []) + ['wish' => $WI, 'pause' => $PA, 'lz' => $LZ, 'me' => $k['sid'], 'sol' => $SOLT, 'pp' => $PP, 'now' => time(), 'class' => ['name' => $k['name'], 'fach' => $k['fach'], 'kind' => $k['kind'], 'link_enc' => $k['link_enc']], 'links' => links_public(), 'teacher' => $ow['kuerzel'], 'pub_key' => $ow['pub_key'], 'units' => $L, 'ended' => $E, 'capps' => $A, 'exam' => $exam, 'shares' => $q->fetchAll(), 'now' => time(), 'watch' => (int)$w->fetchColumn() > time(), 'apps' => uapps()]);
}
case 'ut_bd': { // KollaBoard (Schüler-Gerät): Kärtchen seit „since“ holen; put = eigenes Kärtchen anlegen/ändern, del = eigenes löschen.
                // Schreiben nur, solange das Board läuft (pausiert = von der Lehrkraft gesperrt); Inhalt kennt der Server nicht (Klassenschlüssel)
    $pdo = db(); $k = ucoupling($in);
    $st = $pdo->prepare("SELECT * FROM units WHERE id = ? AND class_id = ? AND form = 'board' AND status IN ('laeuft', 'pausiert', 'beendet')"); $st->execute([(int)($in['unit'] ?? 0), $k['class_id']]); $n = $st->fetch() ?: fail('Dieses Board gibt es nicht (mehr).', 404); $st->closeCursor();
    if ($n['targets'] !== null && !in_array($k['sid'], json_decode($n['targets'], true) ?: [], true)) fail('Dieses Board ist nicht für dich.', 403);
    if (isset($in['put']) || isset($in['del'])) {
        if ($n['status'] !== 'laeuft') fail($n['status'] === 'pausiert' ? 'Das Board ist gerade gesperrt.' : 'Das Board ist beendet.', 423);
        throttle('bd', 240); $iid = (string)($in['put']['iid'] ?? $in['del'] ?? '');
        if (!preg_match('~^[A-Za-z0-9_-]{8,24}$~', $iid)) fail('Kärtchen ungültig');
        $o = $pdo->prepare('SELECT sid, deleted FROM ub_items WHERE unit_id = ? AND iid = ?'); $o->execute([$n['id'], $iid]); $old = $o->fetch(); $o->closeCursor();
        if ($old && $old['sid'] !== $k['sid']) fail('Das ist nicht dein Kärtchen.', 403);
        if ($old && (int)$old['deleted']) fail('Dieses Kärtchen wurde gelöscht.', 409);
        if (isset($in['put']) && !$old) { $c = $pdo->prepare('SELECT COUNT(*) FROM ub_items WHERE unit_id = ? AND sid = ? AND deleted = 0'); $c->execute([$n['id'], $k['sid']]);
            if ((int)$c->fetchColumn() >= 60) fail('Du hast schon sehr viele Kärtchen auf diesem Board.', 429); }
        $pdo->exec('BEGIN IMMEDIATE');
        try {
            $seq = $pdo->prepare('SELECT COALESCE(MAX(seq), 0) + 1 FROM ub_items WHERE unit_id = ?'); $seq->execute([$n['id']]); $q = (int)$seq->fetchColumn(); $seq->closeCursor();
            if (isset($in['put'])) {
                $pdo->prepare('INSERT INTO ub_items (unit_id, iid, seq, sid, data_enc, created, updated) VALUES (?,?,?,?,?,?,?) ON CONFLICT(unit_id, iid) DO UPDATE SET seq = excluded.seq, data_enc = excluded.data_enc, updated = excluded.updated')
                    ->execute([$n['id'], $iid, $q, $k['sid'], str($in['put'], 'data_enc', 20000, true), time(), time()]);
            } elseif ($old) $pdo->prepare('UPDATE ub_items SET seq = ?, data_enc = NULL, deleted = 1, updated = ? WHERE unit_id = ? AND iid = ?')->execute([$q, time(), $n['id'], $iid]);
            $pdo->exec('COMMIT');
        } catch (Throwable $e) { $pdo->exec('ROLLBACK'); throw $e; }
    }
    $it = $pdo->prepare('SELECT iid, seq, sid, data_enc, deleted FROM ub_items WHERE unit_id = ? AND seq > ? ORDER BY seq LIMIT 500'); $it->execute([$n['id'], max(0, (int)($in['since'] ?? 0))]);
    out(['status' => $n['status'], 'items' => array_map(fn($x) => ['iid' => $x['iid'], 'seq' => (int)$x['seq'], 'data_enc' => $x['data_enc'], 'deleted' => (int)$x['deleted'], 'mine' => $x['sid'] === $k['sid'] ? 1 : 0], $it->fetchAll())]); // andere Kärtchen ohne Kennung: der Name steht verschlüsselt im Kärtchen
}
case 'ut_help': { // Gerät: nach der Abgabe als Helfer:in melden (on = 1, name_enc = „Vorname N.“ mit dem Kursschlüssel) oder zurückziehen – nur in der laufenden Lernzeit
    $pdo = db(); $k = ucoupling($in); $z = lz_active((int)$k['class_id']); if (!$z || (int)($in['lz'] ?? 0) !== (int)$z['id']) fail('Die Lernzeit ist schon vorbei.', 409);
    if (!empty($in['on'])) { $q = $pdo->prepare('SELECT submitted FROM uprogress WHERE unit_id = ? AND sid = ?'); $q->execute([$z['unit_id'], $k['sid']]);
        if (!$q->fetchColumn()) fail('Helfen kannst du, sobald du abgegeben hast.');
        $pdo->prepare('INSERT OR REPLACE INTO lz_help (lz_id, sid, name_enc, at) VALUES (?,?,?,?)')->execute([$z['id'], $k['sid'], str($in, 'name_enc', 2000, true), time()]); }
    else $pdo->prepare('DELETE FROM lz_help WHERE lz_id = ? AND sid = ?')->execute([$z['id'], $k['sid']]);
    out([]);
}
case 'ut_fokus': { // Gerät: Lernpfad verlassen (Seite verborgen) – die Lehrkraft sieht es im Dashboard
    $pdo = db(); $k = ucoupling($in); $uid = (int)($in['unit'] ?? 0);
    $st = $pdo->prepare("SELECT id, targets FROM units WHERE id = ? AND class_id = ? AND status = 'laeuft'"); $st->execute([$uid, $k['class_id']]); $n = $st->fetch();
    if (!$n || ($n['targets'] !== null && !in_array($k['sid'], json_decode($n['targets'], true) ?: [], true))) out([]);
    $q = $pdo->prepare('SELECT MAX(t) FROM ufokus WHERE unit_id = ? AND sid = ?'); $q->execute([$uid, $k['sid']]);
    if (time() - (int)$q->fetchColumn() >= 2) $pdo->prepare('INSERT INTO ufokus (unit_id, sid, t) VALUES (?,?,?)')->execute([$uid, $k['sid'], time()]); // höchstens eines je 2 s
    out([]);
}
case 'ut_lockcheck': { // pathfinder: Ist eine meiner Kopplungen gerade für eine Prüfung gesperrt? (ohne Fehler, auch für den Sperrbildschirm)
    $T = $in['tokens'] ?? null; if (!is_array($T)) fail('Ungültig'); $dev = (string)($in['dev'] ?? '');
    $q = db()->prepare('SELECT * FROM ucouplings WHERE token_hash = ? AND revoked = 0');
    foreach (array_slice($T, 0, 30) as $t) {
        if (!is_string($t) || !preg_match('~^[0-9a-f]{48}$~', $t)) continue; $q->execute([hash('sha256', $t)]); $k = $q->fetch(); if (!$k) continue;
        if (preg_match('~^[0-9a-f]{32}$~', $dev) && $dev !== (string)($k['dev'] ?? '')) { db()->prepare('UPDATE ucouplings SET dev = ? WHERE id = ?')->execute([$dev, $k['id']]); $k['dev'] = $dev; }
        if ($L = play_lock($k)) out(['lock' => $L]);
    }
    out(['lock' => null]);
}
case 'ut_doc': { // pathfinder-App (lazy): den Lernpfad einer Einheit erst beim Öffnen holen – nur, was ut_poll diesem Kind auch zeigt
    $pdo = db(); $k = ucoupling($in);
    $st = $pdo->prepare("SELECT n.targets, n.status, n.ended, n.form, n.doc_enc, n.doc_v, n.after_id, (SELECT a.status FROM units a WHERE a.id = n.after_id) AS after_st,
        (SELECT ap.submitted FROM uprogress ap WHERE ap.unit_id = n.after_id AND ap.sid = ?) AS after_sub FROM units n WHERE n.id = ? AND n.class_id = ?");
    $st->execute([$k['sid'], (int)($in['unit'] ?? 0), $k['class_id']]); $r = $st->fetch() ?: fail('Einheit nicht gefunden', 404);
    if ($r['targets'] !== null && !in_array($k['sid'], json_decode($r['targets'], true) ?: [], true)) fail('Diese Einheit ist nicht für dich.', 403);
    $ok = in_array($r['status'], ['laeuft', 'pausiert'], true) ? !($r['after_id'] && !$r['after_sub'] && in_array($r['after_st'], ['laeuft', 'pausiert', 'bereit'], true))
        : ($r['status'] === 'beendet' && (int)$r['ended'] > time() - 300 * 86400);
    if (!$ok) fail('Diese Einheit ist gerade nicht freigegeben.', 403);
    out(['doc_enc' => $r['doc_enc'], 'doc_v' => (int)$r['doc_v']]);
}
case 'ut_mine': { // Gerät ohne eigenen Stand (z. B. nach einer neuen Kopplung): eigene Sicherung zurückholen – laufende und beendete Einheiten
    $pdo = db(); $k = ucoupling($in);
    $st = $pdo->prepare('SELECT n.targets, p.mine_enc, p.mine_at, p.mine_hand FROM units n LEFT JOIN uprogress p ON p.unit_id = n.id AND p.sid = ? WHERE n.id = ? AND n.class_id = ?');
    $st->execute([$k['sid'], (int)($in['unit'] ?? 0), $k['class_id']]); $r = $st->fetch() ?: fail('Einheit nicht gefunden', 404);
    if ($r['targets'] !== null && !in_array($k['sid'], json_decode($r['targets'], true) ?: [], true)) fail('Diese Einheit ist nicht für dich.', 403);
    // since: Stand auf dem Gerät (Zeitpunkt der letzten eigenen Sicherung) – nur ein neuerer kommt (gespeichert von einem anderen Zugang derselben Person)
    if (isset($in['since']) && (int)($r['mine_at'] ?? 0) <= (int)$in['since']) out(['mine_enc' => null, 'newer' => false]);
    out(['mine_enc' => $r['mine_enc'] ?? null, 'mine_at' => (int)($r['mine_at'] ?? 0), 'mine_hand' => $r['mine_hand'] ?? null]);
}
case 'ut_save': { // Bearbeitungsstand (für die Lehrkraft verschlüsselt); submit = Abgabe
    $pdo = db(); $k = ucoupling($in); $uid = (int)($in['unit'] ?? 0); if ($k['kind'] === 'sol') sol_autoend();
    $st = $pdo->prepare("SELECT * FROM units WHERE id = ? AND class_id = ? AND status IN ('laeuft', 'pausiert')"); $st->execute([$uid, $k['class_id']]); $n = $st->fetch() ?: fail('Diese Einheit ist beendet.', 409);
    if ($n['status'] === 'pausiert') fail('Diese Einheit ist pausiert – weiter geht es, wenn deine Lehrkraft sie fortsetzt.', 423);
    $st->closeCursor(); // offene Abfrage hielte einen Lese-Schnappschuss: das Schreiben unten scheiterte dann unter Last sofort mit „database is locked“ (Lasttest 6.12.2026)
    if ($n['targets'] !== null && !in_array($k['sid'], json_decode($n['targets'], true) ?: [], true)) fail('Diese Einheit ist nicht für dich.', 403);
    $d = str($in, 'data_enc', 400_000, true); $sub = !empty($in['submit']) ? time() : null;
    if (isset($in['ack'])) $pdo->prepare('UPDATE uedit SET ack = MAX(ack, ?) WHERE unit_id = ? AND sid = ?')->execute([(int)$in['ack'], $uid, $k['sid']]); // Gerät hat gesperrt
    $m = isset($in['mine_enc']) ? str($in, 'mine_enc', 400_000, true) : null; // Sicherung für das Gerät selbst (Klassenschlüssel)
    $h = isset($in['hand_enc']) ? str($in, 'hand_enc', 6_000_000, true) : null; // Freitext/Handschrift (Fotos), für die Lehrkraft verschlüsselt – nur bei Änderungen
    $mh = isset($in['mine_hand']) ? str($in, 'mine_hand', 6_000_000, true) : null; // eigene Freitext-Antworten für das Gerät (Klassenschlüssel): mit „Weitermachen“ auf einem anderen iPad wieder da
    $now = time();
    $pdo->prepare('INSERT INTO uprogress (unit_id, sid, data_enc, updated, submitted, mine_enc, hand_enc, hand_at, mine_at, mine_hand) VALUES (?,?,?,?,?,?,?,?,?,?) ON CONFLICT(unit_id, sid) DO UPDATE SET data_enc = excluded.data_enc, updated = excluded.updated, submitted = COALESCE(excluded.submitted, uprogress.submitted), mine_enc = COALESCE(excluded.mine_enc, uprogress.mine_enc), hand_enc = COALESCE(excluded.hand_enc, uprogress.hand_enc), hand_at = COALESCE(excluded.hand_at, uprogress.hand_at), mine_at = COALESCE(excluded.mine_at, uprogress.mine_at), mine_hand = COALESCE(excluded.mine_hand, uprogress.mine_hand)')
        ->execute([$uid, $k['sid'], $d, $now, $sub, $m, $h, $h !== null ? $now : null, $m !== null ? $now : null, $mh]);
    if ($k['kind'] === 'sol') { $q = $pdo->prepare('SELECT id FROM sol_tasks WHERE unit_id = ?'); $q->execute([$uid]); // SOL-Auftrag: Abgabe = erledigt, erstes Speichern = in Arbeit
        if ($tid = (int)$q->fetchColumn()) { if ($sub) $pdo->prepare("INSERT INTO sol_status (task_id, sid, state, at) VALUES (?,?,'erledigt',?) ON CONFLICT(task_id, sid) DO UPDATE SET state = 'erledigt', at = excluded.at WHERE sol_status.state <> 'erledigt'")->execute([$tid, $k['sid'], $sub]);
            else $pdo->prepare("INSERT OR IGNORE INTO sol_status (task_id, sid, state, at) VALUES (?,?,'arbeit',?)")->execute([$tid, $k['sid'], time()]); } }
    if (time() - (int)($k['last_seen'] ?? 0) >= 60) $pdo->prepare('UPDATE ucouplings SET last_seen = ? WHERE id = ?')->execute([time(), $k['id']]); // höchstens 1× je Minute (Dashboard: aktiv bis 120 s)
    out(['saved' => $now, 'submitted' => $sub]);
}
case 'exam_archive_put': { // Lehrkraft hat archiviert: Archiv-Kopie (für sie und den Schulschlüssel verschlüsselt) für das Jahresarchiv des Admins
    $u = teacher(); $e = own_exam($u, (int)($in['id'] ?? 0));
    if (!in_array($e['status'], ARCH_STATES, true)) fail('Archivieren geht erst nach dem Beenden der Prüfung.', 409);
    $a = blob($in, 'archive', 40_000_000); if (!$a || !is_array($j = json_decode($a, true)) || ($j['probe'] ?? '') !== 'archiv') fail('Archiv fehlt');
    $h = preg_match('~^[0-9a-f]{16,64}$~', (string)($in['ghash'] ?? '')) ? (string)$in['ghash'] : '';
    db()->prepare('UPDATE exams SET archive_enc = ?, archived = ?, archived_hash = ?, grading_hash = COALESCE(grading_hash, ?) WHERE id = ?')->execute([$a, time(), $h, $h, $e['id']]);
    out(['exam' => exam_meta(own_exam($u, (int)$e['id']))]);
}
case 'exam_restore': { // Prüfung aus einem Archiv einlesen: neue, beendete Prüfung mit Abgaben (alles für die Lehrkraft verschlüsselt)
    $u = teacher(); $pdo = db(); $m = (array)($in['meta'] ?? []); $now = time();
    $datum = preg_match('~^\d{4}-\d{2}-\d{2}$~', (string)($m['datum'] ?? '')) ? $m['datum'] : date('Y-m-d');
    $fname = str($m, 'fach', 60) ?: 'Fach'; $fst = $pdo->prepare('SELECT id, name FROM faecher WHERE name = ? COLLATE NOCASE'); $fst->execute([$fname]); $f = $fst->fetch();
    $art = in_array($m['art'] ?? '', ARTEN, true) ? $m['art'] : ARTEN[0];
    $P = (array)($in['participants'] ?? []); if (count($P) > 300) fail('Zu viele Teilnehmer');
    $pdo->beginTransaction();
    $pdo->prepare("INSERT INTO exams (owner_id, schuljahr, klasse, fach_id, fach, datum, art, titel, erwartet, dauer, pin_on, skala, status, draft_enc, key_enc, roster_enc, roster_n, aufgaben, punkte, fertig, created, updated, opened, ended, grading_enc, grading_hash)
        VALUES (?,?,?,?,?,?,?,?,?,?,0,?,'beendet',?,?,?,?,?,?,1,?,?,?,?,?,?)")
        ->execute([$u['id'], schuljahr($datum), str($m, 'klasse', 20, true), $f ? (int)$f['id'] : null, $f ? $f['name'] : $fname, $datum, $art, str($m, 'titel', 200),
            max(0, min(200, (int)($m['erwartet'] ?? 0))), max(0, min(600, (int)($m['dauer'] ?? 0))), ($m['skala'] ?? '') === 'punkte' ? 'punkte' : 'noten',
            str($in, 'draft_enc', 20_000_000, true), str($in, 'key_enc', 5_000_000, true), blob($in, 'roster_enc', 2_000_000), max(0, min(500, (int)($in['roster_n'] ?? 0))),
            max(0, (int)($m['aufgaben'] ?? 0)), max(0, (float)($m['punkte'] ?? 0)), $now, $now, (int)($m['opened'] ?? 0) ?: null, (int)($m['ended'] ?? 0) ?: $now,
            blob($in, 'grading_enc', 5_000_000), null]);
    $eid = (int)$pdo->lastInsertId(); $ids = [];
    $ins = $pdo->prepare('INSERT INTO participants (exam_id, token_hash, identity_enc, status, joined, last_seen, saved, n_saves, fokus, zuschlag, imported, answers_enc) VALUES (?,?,?,?,?,?,?,0,?,?,?,?)');
    foreach ($P as $p) {
        $t = (int)($p['saved'] ?? 0) ?: $now;
        $ins->execute([$eid, hash('sha256', random_bytes(32)), str($p, 'identity_enc', 4000, true), 'abgegeben', $t, $t, $t, max(0, (int)($p['fokus'] ?? 0)), max(0, (int)($p['zuschlag'] ?? 0)), !empty($p['imported']) ? 1 : 0, blob($p, 'answers_enc', 10_000_000)]);
        $ids[] = (int)$pdo->lastInsertId();
    }
    $cst = $pdo->prepare('INSERT INTO report_comments (exam_id, rid, comment_enc, created, gelesen) VALUES (?,?,?,?,1)');
    foreach ((array)($in['comments'] ?? []) as $c) { if (preg_match('~^[0-9a-f]{32,64}$~', (string)($c['rid'] ?? ''))) $cst->execute([$eid, $c['rid'], str($c, 'comment_enc', 20000, true), (int)($c['created'] ?? $now)]); }
    $pdo->commit();
    ensure_classes($u, $eid);
    out(['exam' => exam_meta(own_exam($u, $eid)), 'pids' => $ids]);
}
case 'fl_stats': { // Fachleitung: alle freigegebenen Prüfungen ihrer Fachschaften im Schuljahr – nur Rahmendaten, keine Inhalte oder Ergebnisse
    $u = teacher(); $sj = str($in, 'schuljahr', 9) ?: schuljahr();
    $st = db()->prepare("SELECT e.id, e.klasse, e.fach, e.art, e.datum, e.titel, e.archived, e.archived_hash, e.grading_hash, s.name AS fachschaft, COALESCE(NULLIF(us.name, ''), us.kuerzel) AS lehrkraft, us.kuerzel
        FROM exams e JOIN faecher f ON f.id = e.fach_id JOIN fachschaften s ON s.id = f.fachschaft_id JOIN fachleitungen l ON l.fachschaft_id = s.id AND l.user_id = ?
        JOIN users us ON us.id = e.owner_id WHERE e.schuljahr = ? AND e.status = 'veroeffentlicht' ORDER BY s.name, lehrkraft, e.datum");
    $st->execute([$u['id'], $sj]);
    out(['schuljahr' => $sj, 'items' => array_map(fn($e) => ['id' => (int)$e['id'], 'klasse' => $e['klasse'], 'fach' => $e['fach'], 'art' => $e['art'], 'datum' => $e['datum'], 'fachschaft' => $e['fachschaft'],
        'lehrkraft' => $e['lehrkraft'], 'lehrkraft_k' => $e['kuerzel'], 'kuerzel' => $e['kuerzel'], 'archiviert' => archived_ok($e)], $st->fetchAll())]);
}
case 'adm_exams': { // Admin: beendete Prüfungen eines Schuljahres aller Lehrkräfte – nur Rahmendaten (für das Jahresarchiv)
    admin(); $sj = str($in, 'schuljahr', 9) ?: schuljahr();
    $st = db()->prepare("SELECT e.id, e.klasse, e.fach, e.art, e.datum, e.archived, e.archived_hash, e.grading_hash, (e.archive_enc IS NOT NULL) AS snap, COALESCE(s.name, '') AS fachschaft, u.kuerzel
        FROM exams e JOIN users u ON u.id = e.owner_id LEFT JOIN faecher f ON f.id = e.fach_id LEFT JOIN fachschaften s ON s.id = f.fachschaft_id
        WHERE e.schuljahr = ? AND e.status IN ('beendet', 'veroeffentlicht') AND u.is_demo = 0 ORDER BY fachschaft, e.klasse, e.datum");
    $st->execute([$sj]);
    out(['schuljahr' => $sj, 'items' => array_map(fn($e) => ['id' => (int)$e['id'], 'klasse' => $e['klasse'], 'fach' => $e['fach'], 'art' => $e['art'], 'datum' => $e['datum'], 'fachschaft' => $e['fachschaft'],
        'kuerzel' => $e['kuerzel'], 'snap' => (bool)$e['snap'], 'archiviert' => archived_ok($e)], $st->fetchAll())]);
}
case 'adm_exam_blob': { // Admin: eine Prüfung fürs Jahresarchiv – nur Verschlüsseltes (Archiv-Kopie, sonst die für die Lehrkraft verschlüsselten Rohdaten)
    $a = admin(); $pdo = db(); $st = $pdo->prepare('SELECT e.*, u.kuerzel, u.pub_key FROM exams e JOIN users u ON u.id = e.owner_id WHERE e.id = ?'); $st->execute([(int)($in['id'] ?? 0)]);
    $e = $st->fetch() ?: fail('Prüfung nicht gefunden', 404);
    if (!in_array($e['status'], ARCH_STATES, true)) fail('Die Prüfung ist nicht beendet.', 409);
    if ($e['archive_enc'] && archived_ok($e)) out(['archive' => $e['archive_enc']]);
    $p = $pdo->prepare('SELECT id, identity_enc, answers_enc, status, saved, fokus, zuschlag, imported FROM participants WHERE exam_id = ? AND removed = 0 ORDER BY id'); $p->execute([$e['id']]);
    $c = $pdo->prepare('SELECT rid, comment_enc, created FROM report_comments WHERE exam_id = ? ORDER BY id'); $c->execute([$e['id']]);
    out(['raw' => ['probe' => 'roh', 'v' => 1, 'info' => ['klasse' => $e['klasse'], 'fach' => $e['fach'], 'art' => $e['art'], 'datum' => $e['datum'], 'schuljahr' => $e['schuljahr'], 'von' => $e['kuerzel']],
        'pub' => $e['pub_key'], 'meta' => ['schuljahr' => $e['schuljahr'], 'klasse' => $e['klasse'], 'fach' => $e['fach'], 'art' => $e['art'], 'datum' => $e['datum'], 'titel' => $e['titel'], 'dauer' => (int)$e['dauer'],
            'erwartet' => (int)$e['erwartet'], 'skala' => $e['skala'], 'aufgaben' => (int)$e['aufgaben'], 'punkte' => (float)$e['punkte'], 'opened' => (int)$e['opened'], 'ended' => (int)$e['ended']],
        'draft_enc' => $e['draft_enc'], 'key_enc' => $e['key_enc'], 'roster_enc' => $e['roster_enc'], 'roster_n' => (int)$e['roster_n'], 'grading_enc' => $e['grading_enc'],
        'participants' => with_photos($p->fetchAll()), 'comments' => $c->fetchAll()]]);
}
case 'adm_archive_log': { $a = admin(); backup_log('Jahresarchiv ' . str($in, 'schuljahr', 9) . ' erstellt von ' . $a['kuerzel'] . ' (' . (int)($in['n'] ?? 0) . ' Prüfungen)'); out([]); }
case 'exam_publish': { // Ergebnisse veröffentlichen (Quittieren): Berichte je Schüler, verschlüsselt mit dessen Ergebniscode
    $u = teacher(); $e = own_exam($u, (int)($in['id'] ?? 0));
    if (!in_array($e['status'], ['beendet', 'veroeffentlicht'], true)) fail('Erst die Prüfung beenden.');
    $days = max(1, min(90, (int)($in['days'] ?? 14))); $exp = strtotime('tomorrow', time()) + ($days - 1) * 86400 + 86399;
    // zu große Berichte ablehnen statt abschneiden: ein gekürzter verschlüsselter Bericht ließe sich nie mehr öffnen
    foreach ((array)($in['reports'] ?? []) as $r) if (strlen((string)($r['report_enc'] ?? '')) > 2_000_000) fail('Ein Ergebnisbericht ist zu groß (über 2 MB) – es wurde nichts veröffentlicht. Bitte Kommentare oder Bilder in der Auswertung kürzen.', 413);
    $pdo = db(); $pdo->beginTransaction();
    $pdo->prepare('DELETE FROM reports WHERE exam_id = ?')->execute([$e['id']]);
    $st = $pdo->prepare('INSERT OR REPLACE INTO reports (rid, exam_id, report_enc, expires) VALUES (?,?,?,?)');
    foreach ((array)($in['reports'] ?? []) as $r) {
        $rid = (string)($r['rid'] ?? ''); if (!preg_match('~^[0-9a-f]{32,64}$~', $rid)) continue;
        $st->execute([$rid, $e['id'], (string)($r['report_enc'] ?? ''), $exp]);
    }
    $pdo->prepare("UPDATE exams SET status = 'veroeffentlicht', published = ?, expires = ?, pubdoc_enc = ? WHERE id = ?")->execute([time(), $exp, blob($in, 'doc_enc', 8_000_000), $e['id']]);
    $pdo->commit();
    out(['exam' => exam_meta(own_exam($u, (int)$e['id']))]);
}
case 'comment_read': {
    $u = teacher(); $e = own_exam($u, (int)($in['id'] ?? 0));
    db()->prepare('UPDATE report_comments SET gelesen = 1 WHERE id = ? AND exam_id = ?')->execute([(int)($in['cid'] ?? 0), $e['id']]); out([]);
}
case 'st_pub': out(['bycs' => setting('bycs_play') ?? '']); // Adresse der probe-Aktivität in ByCS (für „Weiter mit ByCS“)
case 'ut_proj': proj_api($in); // Projekt-Sicherung: eigene Projekte der Kinder, verschlüsselt (intern/proj.php)
case 'adm_space': { admin(); out(['speicher' => proj_usage()]); }
case 'st_link': require_once __DIR__ . '/intern/stamm.php'; stamm_link($in); // Kärtchen + ByCS: ohne Konto (Schüler)
case 'st_dev': case 'st_dev_ack': case 'st_push': case 'stx_keys': case 'stx_put': case 'stx_revoke': require_once __DIR__ . '/intern/stamm.php'; stamm_inbox($a, $in); // Inbox: Geräte der Kinder (ByCS-Sitzung) und anonymer Einwurf der Lehrkräfte
case 'st_list': case 'st_get': case 'st_save': case 'st_kl': case 'st_del': case 'st_cfg': case 'st_cards': case 'st_unlink': case 'st_gate': require_once __DIR__ . '/intern/stamm.php'; stamm($a, $in); // Stammklassen (Etappe 2a)
case 'lt_setup': case 'lt_login': case 'lt_clean': require_once __DIR__ . '/intern/lasttest.php'; lasttest($a, $in); // Lasttest, nur Testinstanz (Schlüssel in config.deploy.php)
default: fail('Unbekannte Aktion', 404);
}
