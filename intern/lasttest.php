<?php
// probe – Lasttest (nur Testinstanz): legt eine simulierte Schule an, meldet Lehrkräfte an und räumt wieder ab.
// Aktiv nur, wenn config.deploy.php bzw. config.local.php einen Schlüssel 'lasttest' setzt (schreibt der Test-Deploy, nie live).
// Alle Lehrkräfte sind Demo-Konten (is_demo = 1, Kürzel „lt-…“): demo_cleanup() löscht sie samt Klassen, Einheiten und Prüfungen
// spätestens nach DEMO_TTL, auch wenn lt_clean nie aufgerufen wird. Inhalte sind Zufallsdaten in der Größe echter verschlüsselter Stände.
declare(strict_types=1);

function lasttest(string $a, array $in): never {
    $key = (string)(probe_config()['lasttest'] ?? '');
    if ($key === '' || !hash_equals($key, (string)($in['key'] ?? ''))) fail('Unbekannte Aktion', 404);
    $pdo = db(); $now = time();
    $blob = fn(int $n) => base64_encode(random_bytes((int)($n * 3 / 4)));

    if ($a === 'lt_clean') {
        $n = $pdo->exec("DELETE FROM users WHERE is_demo = 1 AND kuerzel LIKE 'lt-%'");
        out(['deleted' => $n]);
    }

    if ($a === 'lt_login') { // Sitzung für eine Lasttest-Lehrkraft (wie nach dem Anmelden)
        $st = $pdo->prepare("SELECT id FROM users WHERE id = ? AND is_demo = 1 AND kuerzel LIKE 'lt-%'"); $st->execute([(int)($in['user'] ?? 0)]);
        $id = (int)($st->fetchColumn() ?: fail('Unbekannte Lehrkraft', 404));
        session_regenerate_id(true); $_SESSION = ['uid' => $id, 'seen' => time(), 'csrf' => bin2hex(random_bytes(16))];
        out(['csrf' => $_SESSION['csrf'], 'sid' => session_id()]);
    }

    // lt_setup: Klassen mit laufendem Lernpfad und gekoppelten Geräten, Prüfungen mit angemeldeten Prüflingen
    $nk = max(1, min(30, (int)($in['klassen'] ?? 10))); $np = max(1, min(10, (int)($in['pruefungen'] ?? 2)));
    $ns = max(1, min(40, (int)($in['schueler'] ?? 30))); $doc = max(1000, min(400_000, (int)($in['doc_bytes'] ?? 60_000)));
    $tag = bin2hex(random_bytes(3)); $sj = '2026/27'; $T = []; $K = []; $P = [];
    $pdo->beginTransaction();
    try {
        $mkUser = $pdo->prepare('INSERT INTO users (kuerzel, name, salt, login_hash, pub_key, priv_pw, must_setup, created, is_demo, prefs) VALUES (?,?,?,?,?,?,0,?,1,?)');
        $mkClass = $pdo->prepare('INSERT INTO classes (owner_id, schuljahr, name, fach, roster_n, created, updated) VALUES (?,?,?,?,?,?,?)');
        $mkUnit = $pdo->prepare("INSERT INTO units (class_id, title, doc_enc, status, started) VALUES (?, 'Lasttest', ?, 'laeuft', ?)");
        $mkCoup = $pdo->prepare('INSERT INTO ucouplings (class_id, sid, token_hash, created, paired, last_seen) VALUES (?,?,?,?,?,?)');
        $mkExam = $pdo->prepare("INSERT INTO exams (owner_id, schuljahr, klasse, titel, dauer, pin_on, status, fertig, created, updated, code, opened, student_doc, student_enc) VALUES (?,?,?,?,45,0,'offen',1,?,?,?,?,?,?)");
        $mkPart = $pdo->prepare('INSERT INTO participants (exam_id, token_hash, identity_enc, joined, last_seen) VALUES (?,?,?,?,?)');
        $nt = max($nk, $np);
        for ($i = 0; $i < $nt; $i++) {
            $mkUser->execute([sprintf('lt-%s-%02d', $tag, $i), 'Lasttest ' . ($i + 1), 'x', 'x', $blob(600), $blob(400), $now, '{"unterricht":true,"pruefungen":true}']);
            $T[] = ['id' => (int)$pdo->lastInsertId()];
        }
        for ($i = 0; $i < $nk; $i++) {
            $mkClass->execute([$T[$i]['id'], $sj, sprintf('LT%02d', $i + 1), 'Physik', $ns, $now, $now]); $cid = (int)$pdo->lastInsertId();
            $mkUnit->execute([$cid, $blob($doc), $now]); $unit = (int)$pdo->lastInsertId(); $dev = [];
            for ($s = 0; $s < $ns; $s++) { $tok = bin2hex(random_bytes(24)); $mkCoup->execute([$cid, sprintf('s%02d', $s + 1), hash('sha256', $tok), $now, $now, $now]); $dev[] = $tok; }
            $K[] = ['teacher' => $T[$i]['id'], 'class' => $cid, 'unit' => $unit, 'tokens' => $dev];
        }
        for ($i = 0; $i < $np; $i++) {
            $code = strtoupper('L' . bin2hex(random_bytes(3)));
            $mkExam->execute([$T[$i]['id'], $sj, sprintf('LT%02d', $i + 1), 'Lasttest', $now, $now, $code, $now, $blob(20_000), $blob(20_000)]); $eid = (int)$pdo->lastInsertId(); $tk = [];
            for ($s = 0; $s < $ns; $s++) { $tok = bin2hex(random_bytes(24)); $mkPart->execute([$eid, hash('sha256', $tok), $blob(300), $now, $now]); $tk[] = $tok; }
            $P[] = ['teacher' => $T[$i]['id'], 'exam' => $eid, 'code' => $code, 'tokens' => $tk];
        }
        $pdo->commit();
    } catch (Throwable $x) { $pdo->rollBack(); fail('Lasttest-Anlage fehlgeschlagen: ' . $x->getMessage(), 500); }
    out(['teachers' => array_column($T, 'id'), 'klassen' => $K, 'pruefungen' => $P, 'php' => PHP_VERSION, 'sqlite' => $pdo->query('SELECT sqlite_version()')->fetchColumn(), 'journal' => $pdo->query('PRAGMA journal_mode')->fetchColumn()]);
}
