<?php
/* Projekt-Sicherung: eigene Projekte der Kinder aus pathfinder (JPad, QPad, FlowPad, HyperPad, wEOS) – verschlüsselt mit dem Kursschlüssel,
   am Platz des Kindes im Kurs (class_id + sid). Der Server sieht weder Titel noch Inhalt, nur App, Größe und Zeitpunkt.
   Eigene Datei data/projekte.sqlite: so wachsen die vollen Sicherungen der Hauptdatenbank (bis zu 17 Kopien) nicht mit.
   Gesichert wird sie einmal täglich (mit der täglichen Sicherung), die letzten 3 Kopien bleiben. Es gibt immer nur die neueste Fassung. */

const PROJ_APPS = ['jpad', 'qpad', 'flowpad', 'hyperpad', 'weos']; // vorerst nur der Informatikunterricht (kleine Stände: Code, Tabellen)
const PROJ_MAX = 400_000;   // Zeichen je Projekt (verschlüsselt); größere bleiben nur auf dem Gerät
const PROJ_N = 40;          // Projekte je Kind und Kurs
const PROJ_KEEP = 3;        // tägliche Sicherungen der Projekt-Datei

function proj_file(): string { return data_dir() . '/projekte.sqlite'; }
function pdb(): PDO {
    static $pdo = null; if ($pdo) return $pdo;
    $pdo = new PDO('sqlite:' . proj_file(), null, null, [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION, PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC]);
    $pdo->exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA busy_timeout = 5000;');
    $pdo->exec('CREATE TABLE IF NOT EXISTS uproj (
        class_id INTEGER NOT NULL, sid TEXT NOT NULL, pid TEXT NOT NULL, app TEXT NOT NULL,
        data_enc TEXT, size INTEGER NOT NULL DEFAULT 0, updated INTEGER NOT NULL, deleted INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY (class_id, sid, pid))');
    @chmod(proj_file(), 0640);
    return $pdo;
}
/** Schüler-Gerät: list (ohne Inhalte), get, put (base = Fassung, auf der das Gerät aufbaut – sonst Konflikt), del */
function proj_api(array $in): never {
    $k = ucoupling($in); $pdo = pdb(); $cid = (int)$k['class_id']; $sid = (string)$k['sid']; $op = (string)($in['op'] ?? 'list');
    $pid = (string)($in['pid'] ?? ''); if ($op !== 'list' && !preg_match('~^p[0-9a-f]{16}$~', $pid)) fail('Projekt ungültig');
    if ($op === 'list') {
        $st = $pdo->prepare('SELECT pid, app, size, updated, deleted FROM uproj WHERE class_id = ? AND sid = ?'); $st->execute([$cid, $sid]);
        out(['items' => array_map(fn($r) => ['pid' => $r['pid'], 'app' => $r['app'], 'size' => (int)$r['size'], 'updated' => (int)$r['updated'], 'deleted' => (int)$r['deleted']], $st->fetchAll()), 'apps' => PROJ_APPS, 'max' => PROJ_MAX]);
    }
    $st = $pdo->prepare('SELECT * FROM uproj WHERE class_id = ? AND sid = ? AND pid = ?'); $st->execute([$cid, $sid, $pid]); $r = $st->fetch() ?: null; $st->closeCursor();
    if ($op === 'get') { if (!$r || (int)$r['deleted']) fail('Projekt nicht gefunden', 404); out(['data_enc' => $r['data_enc'], 'updated' => (int)$r['updated'], 'app' => $r['app']]); }
    if ($op === 'del') { // Grabstein bleibt (ohne Inhalt): die anderen Geräte des Kindes entfernen das Projekt beim nächsten Abgleich
        if ($r) $pdo->prepare('UPDATE uproj SET data_enc = NULL, size = 0, deleted = 1, updated = ? WHERE class_id = ? AND sid = ? AND pid = ?')->execute([proj_stamp($r), $cid, $sid, $pid]);
        out([]);
    }
    if ($op !== 'put') fail('Unbekannt');
    $app = (string)($in['app'] ?? ''); if (!in_array($app, PROJ_APPS, true)) fail('Projekte dieser App werden nicht gesichert.');
    $d = (string)($in['data_enc'] ?? ''); if (strlen($d) < 24 || !preg_match('~^[A-Za-z0-9+/=_.:-]+$~', $d)) fail('Inhalt fehlt'); // nur Verschlüsseltes (Base64), nie Klartext
    if (strlen($d) > PROJ_MAX) out(['error' => 'Das Projekt ist zu groß für die Sicherung – es bleibt nur auf diesem Gerät.', 'big' => true], 413);
    if ($r && (int)$r['updated'] !== (int)($in['base'] ?? 0)) out(['conflict' => true, 'updated' => (int)$r['updated'], 'deleted' => (int)$r['deleted']]); // ein anderes Gerät war schneller
    if (!$r) { $n = $pdo->prepare('SELECT COUNT(*) FROM uproj WHERE class_id = ? AND sid = ? AND deleted = 0'); $n->execute([$cid, $sid]);
        if ((int)$n->fetchColumn() >= PROJ_N) out(['error' => 'Es sind schon ' . PROJ_N . ' Projekte gesichert – lösche zuerst ein altes.', 'full' => true], 413); }
    $t = proj_stamp($r);
    $pdo->prepare('INSERT INTO uproj (class_id, sid, pid, app, data_enc, size, updated, deleted) VALUES (?,?,?,?,?,?,?,0)
        ON CONFLICT(class_id, sid, pid) DO UPDATE SET app = excluded.app, data_enc = excluded.data_enc, size = excluded.size, updated = excluded.updated, deleted = 0')->execute([$cid, $sid, $pid, $app, $d, strlen($d), $t]);
    out(['updated' => $t]);
}
/** Fassungs-Stempel: Zeit in ms, immer größer als der vorige */
function proj_stamp(?array $r): int { return max((int)floor(microtime(true) * 1000), (int)($r['updated'] ?? 0) + 1); }
/** selbst eingetragene Person wird einem Namen zugeordnet (ut_merge): ihre Projekte ziehen mit */
function proj_merge(int $cid, string $from, string $to): void {
    if (!is_file(proj_file())) return;
    try { pdb()->prepare('UPDATE OR IGNORE uproj SET sid = ? WHERE class_id = ? AND sid = ?')->execute([$to, $cid, $from]); pdb()->prepare('DELETE FROM uproj WHERE class_id = ? AND sid = ?')->execute([$cid, $from]); } catch (Throwable $e) { }
}
/** Speicherplatz für Admin-Bereich und Admin-Benachrichtigungen: nur Anzahlen und Größen je App – keine Kennungen, keine Kurse */
function proj_usage(): array {
    $apps = []; $sum = 0; $file = is_file(proj_file()) ? (int)filesize(proj_file()) : 0;
    if ($file) try {
        foreach (pdb()->query('SELECT app, COUNT(*) AS n, COUNT(DISTINCT class_id || \':\' || sid) AS kids, SUM(size) AS bytes, MAX(size) AS big FROM uproj WHERE deleted = 0 GROUP BY app ORDER BY bytes DESC')->fetchAll() as $r) {
            $apps[] = ['app' => $r['app'], 'n' => (int)$r['n'], 'kids' => (int)$r['kids'], 'bytes' => (int)$r['bytes'], 'big' => (int)$r['big']]; $sum += (int)$r['bytes']; }
    } catch (Throwable $e) { }
    $main = is_file(data_dir() . '/probe.sqlite') ? (int)filesize(data_dir() . '/probe.sqlite') : 0; $bk = 0; $pbk = 0;
    foreach (glob(backup_dir() . '/probe-*.sqlite') ?: [] as $f) $bk += (int)filesize($f);
    foreach (array_merge(glob(backup_dir() . '/projekte-*.sqlite') ?: [], glob(backup_dir() . '/projloesch-*.sqlite') ?: []) as $f) $pbk += (int)filesize($f);
    $free = @disk_free_space(data_dir());
    return ['apps' => $apps, 'bytes' => $sum, 'file' => $file, 'db' => $main, 'backups' => $bk, 'proj_backups' => $pbk, 'max' => PROJ_MAX, 'free' => $free === false ? null : (int)$free];
}
/** Projekte der Kinder zu diesen Kursen löschen (Admin löscht Kurse bzw. ein Konto). Vorher eine eigene Kopie der Datei (30 Tage, loesch_sweep). false = Kopie fehlgeschlagen, nichts gelöscht */
function proj_backup_loeschen(): bool {
    if (!is_file(proj_file())) return true;
    $f = backup_dir() . '/projloesch-' . date('Y-m-d-His') . '-' . bin2hex(random_bytes(2)) . '.sqlite';
    try { $pdo = pdb(); try { $pdo->exec('VACUUM INTO ' . $pdo->quote($f)); } catch (Throwable $e) { $pdo->exec('PRAGMA wal_checkpoint(TRUNCATE)'); if (!@copy(proj_file(), $f)) throw $e; } }
    catch (Throwable $e) { @unlink($f); backup_log('FEHLER (Projekte vor dem Löschen): ' . $e->getMessage()); return false; }
    @chmod($f, 0640); backup_log('angelegt ' . basename($f) . ' (' . round(filesize($f) / 1024) . ' KB, Projekte der Kinder vor dem Löschen)'); return true;
}
function proj_drop(array $cids): void {
    if (!$cids || !is_file(proj_file())) return;
    try { $st = pdb()->prepare('DELETE FROM uproj WHERE class_id = ?'); foreach ($cids as $c) $st->execute([(int)$c]); pdb()->exec('VACUUM'); }
    catch (Throwable $e) { backup_log('FEHLER (Projekte löschen): ' . $e->getMessage()); } // die tägliche Wartung (proj_daily) räumt verwaiste Projekte nach
}
/** einmal täglich (mit der täglichen Sicherung): Projekte gelöschter Kurse und alte Grabsteine entfernen, dann die Datei sichern */
function proj_daily(PDO $main): void {
    if (!is_file(proj_file())) return;
    try {
        $pdo = pdb(); $ids = $main->query('SELECT id FROM classes')->fetchAll(PDO::FETCH_COLUMN);
        $have = $pdo->query('SELECT DISTINCT class_id FROM uproj')->fetchAll(PDO::FETCH_COLUMN);
        foreach (array_diff(array_map('intval', $have), array_map('intval', $ids)) as $gone) $pdo->prepare('DELETE FROM uproj WHERE class_id = ?')->execute([$gone]);
        $pdo->prepare('DELETE FROM uproj WHERE deleted = 1 AND updated < ?')->execute([(time() - 120 * 86400) * 1000]);
        $f = backup_dir() . '/projekte-' . date('Y-m-d-His') . '.sqlite';
        try { $pdo->exec('VACUUM INTO ' . $pdo->quote($f)); } catch (Throwable $e) { $pdo->exec('PRAGMA wal_checkpoint(TRUNCATE)'); if (!@copy(proj_file(), $f)) throw $e; }
        @chmod($f, 0640); backup_log('angelegt ' . basename($f) . ' (' . round(filesize($f) / 1024) . ' KB, Projekt-Sicherung der Kinder)');
        $all = glob(backup_dir() . '/projekte-*.sqlite') ?: []; rsort($all);
        foreach (array_slice($all, PROJ_KEEP) as $old) @unlink($old);
    } catch (Throwable $e) { backup_log('FEHLER (Projekte): ' . $e->getMessage()); }
}
