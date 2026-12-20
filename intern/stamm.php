<?php
// probe – Stammklassen (Etappe 2a): gemeinsame Klassenliste je Klasse bzw. Jahrgang für alle Lehrkräfte der Schule.
// Namen und Stammdaten (data_enc) sowie der Nachteilsausgleich samt „eingetragen von/am“ (nta_enc) sind im Browser mit dem
// Lehrkräfte-Schlüssel der Schule verschlüsselt (wie SOL, app/sol.js teacherKey). Der Server sieht nur Klassenname, Schuljahr,
// Art, die Klassleitung (Konto-ID) und zufällige Schüler-IDs. Demo-Konten haben ihren eigenen Bereich (scope = Konto-ID).
// Rechte: Lesen und Pflegen alle Lehrkräfte. Den Nachteilsausgleich ändern alle – außer der Admin schaltet „nur durch die
// Klassleitung“ ein (st_nta_nur_kl): dann nur Klassleitung und Admin; Klassen ohne eingetragene Klassleitung bleiben für alle offen.
declare(strict_types=1);

function stamm(string $a, array $in): never {
    $u = $a === 'st_cfg' && !empty($in['save']) ? admin() : teacher();
    $pdo = db(); $sc = sol_scope($u); $now = time(); $me = (int)$u['id'];
    $nurKl = setting('st_nta_nur_kl') === '1';
    $klasse = function (int $id) use ($pdo, $sc): array {
        $st = $pdo->prepare('SELECT * FROM st_klassen WHERE id = ? AND scope = ?'); $st->execute([$id, $sc]);
        $k = $st->fetch(); $st->closeCursor(); return $k ?: fail('Diese Stammklasse gibt es nicht (mehr).', 404);
    };
    $mayNta = fn(array $k): bool => !$nurKl || $u['is_admin'] || !$k['kl_user'] || (int)$k['kl_user'] === $me;
    $art = fn($x) => $x === 'jahrgang' ? 'jahrgang' : 'klasse';
    $enc = function ($x, int $max, string $what) { $x = (string)$x; if ($x === '' || strlen($x) > $max || !preg_match('~^[A-Za-z0-9+/=._:-]+$~', $x)) fail("$what ungültig"); return $x; };

    switch ($a) {
    case 'st_cfg': // Einstellung „Nachteilsausgleich nur durch die Klassleitung“ (setzen nur Admin)
        if (!empty($in['save'])) { if (array_key_exists('nta_nur_kl', $in)) set_setting('st_nta_nur_kl', !empty($in['nta_nur_kl']) ? '1' : null);
            if (array_key_exists('bremse', $in)) set_setting('st_inbox_bremse', !empty($in['bremse']) ? '1' : null); } // Inbox: auffällig viele neue Geräte – nur warnen (Standard) oder erst nach Freigabe
        out(['nta_nur_kl' => setting('st_nta_nur_kl') === '1', 'bremse' => setting('st_inbox_bremse') === '1']);

    case 'st_list': {
        $st = $pdo->prepare('SELECT k.id, k.schuljahr, k.name, k.art, k.kl_user, k.kl_since, k.created, k.updated, u.kuerzel AS kl_kuerzel, u.name AS kl_name,
            (SELECT COUNT(*) FROM st_schueler s WHERE s.klasse_id = k.id) AS n, (SELECT COUNT(*) FROM st_schueler s WHERE s.klasse_id = k.id AND s.linked IS NOT NULL) AS nl
            FROM st_klassen k LEFT JOIN users u ON u.id = k.kl_user WHERE k.scope = ? ORDER BY k.schuljahr DESC, k.name');
        $st->execute([$sc]);
        out(['klassen' => $st->fetchAll(), 'nta_nur_kl' => $nurKl, 'me' => $me, 'admin' => (bool)$u['is_admin'], 'bremse' => setting('st_inbox_bremse') === '1']);
    }

    case 'st_get': {
        $k = $klasse((int)($in['id'] ?? 0));
        $l = $pdo->prepare('SELECT kuerzel, name FROM users WHERE id = ?'); $l->execute([(int)$k['kl_user']]); $kl = $l->fetch() ?: null; $l->closeCursor();
        $st = $pdo->prepare('SELECT id, data_enc, nta_enc, kid, updated, card_at, linked FROM st_schueler WHERE klasse_id = ? ORDER BY created, id'); $st->execute([$k['id']]);
        out(['klasse' => $k + ['kl_kuerzel' => $kl['kuerzel'] ?? null, 'kl_name' => $kl['name'] ?? null, 'darf_nta' => $mayNta($k)], 'schueler' => $st->fetchAll(), 'nta_nur_kl' => $nurKl]);
    }

    case 'st_save': { // Klasse anlegen (bzw. vorhandene mit gleichem Namen und Schuljahr verwenden) und Kinder ergänzen, ändern, entfernen
        $kid = (string)($in['kid'] ?? ''); if (!preg_match('~^[A-Za-z0-9+/=_-]{8,64}$~', $kid)) fail('Schlüssel-Kennung fehlt');
        $add = (array)($in['add'] ?? []); $upd = (array)($in['upd'] ?? []); $del = array_values(array_filter((array)($in['del'] ?? []), 'is_string'));
        if (count($add) + count($upd) + count($del) > 400) fail('Zu viele Änderungen auf einmal');
        $pdo->exec('BEGIN IMMEDIATE'); // Schreibsperre sofort: kein „database is locked“ mitten im Speichern
        try {
            $exists = false;
            if ((int)($in['id'] ?? 0)) $k = $klasse((int)$in['id']);
            else {
                $sj = trim(str($in, 'schuljahr', 9, true)); if (!preg_match('~^\d{4}/\d{2}$~', $sj)) fail('Schuljahr ungültig (z. B. 2026/27)');
                $name = trim(str($in, 'name', 20, true)); if ($name === '') fail('Klassenname fehlt');
                $st = $pdo->prepare('SELECT id FROM st_klassen WHERE scope = ? AND schuljahr = ? AND name = ?'); $st->execute([$sc, $sj, $name]); $id = (int)$st->fetchColumn(); $st->closeCursor();
                if ($id) $exists = true;
                else { $pdo->prepare('INSERT INTO st_klassen (scope, schuljahr, name, art, created, created_by, updated) VALUES (?,?,?,?,?,?,?)')->execute([$sc, $sj, $name, $art($in['art'] ?? ''), $now, $me, $now]); $id = (int)$pdo->lastInsertId(); }
                $k = $klasse($id);
            }
            $ntaChange = array_filter($add, fn($x) => !empty($x['nta_enc'])) || array_filter($upd, fn($x) => array_key_exists('nta_enc', (array)$x));
            if ($ntaChange && !$mayNta($k)) fail('Den Nachteilsausgleich dieser Klasse ändert nur die Klassleitung (Einstellung des Admins).', 403);
            $ins = $pdo->prepare('INSERT INTO st_schueler (id, klasse_id, data_enc, nta_enc, kid, created, updated) VALUES (?,?,?,?,?,?,?)'); $ids = [];
            foreach ($add as $x) { $x = (array)$x; $sid = bin2hex(random_bytes(8));
                $ins->execute([$sid, $k['id'], $enc($x['data_enc'] ?? '', 20_000, 'Stammdaten'), empty($x['nta_enc']) ? null : $enc($x['nta_enc'], 8_000, 'Nachteilsausgleich'), $kid, $now, $now]); $ids[] = $sid; }
            foreach ($upd as $x) { $x = (array)$x; $sid = (string)($x['id'] ?? ''); $set = ['updated = ?', 'kid = ?']; $v = [$now, $kid];
                if (isset($x['data_enc'])) { $set[] = 'data_enc = ?'; $v[] = $enc($x['data_enc'], 20_000, 'Stammdaten'); }
                if (array_key_exists('nta_enc', $x)) { $set[] = 'nta_enc = ?'; $v[] = $x['nta_enc'] === null || $x['nta_enc'] === '' ? null : $enc($x['nta_enc'], 8_000, 'Nachteilsausgleich'); }
                $v[] = $sid; $v[] = $k['id'];
                $pdo->prepare('UPDATE st_schueler SET ' . implode(', ', $set) . ' WHERE id = ? AND klasse_id = ?')->execute($v); }
            if ($del) { $q = $pdo->prepare('DELETE FROM st_schueler WHERE id = ? AND klasse_id = ?'); foreach ($del as $sid) $q->execute([$sid, $k['id']]); }
            if (!$exists || $add || $upd || $del) $pdo->prepare('UPDATE st_klassen SET updated = ? WHERE id = ?')->execute([$now, $k['id']]);
            $pdo->exec('COMMIT');
        } catch (Throwable $x) { $pdo->exec('ROLLBACK'); throw $x; }
        out(['id' => (int)$k['id'], 'exists' => $exists, 'ids' => $ids]);
    }

    case 'st_kl': { // Klassleitung: „Ich bin die Klassleitung“, abgeben, oder (Admin) eine Lehrkraft eintragen
        $k = $klasse((int)($in['id'] ?? 0)); $op = (string)($in['op'] ?? '');
        $cur = (int)$k['kl_user'];
        if ($op === 'ich') { if ($cur && $cur !== $me && !$u['is_admin']) fail('Für diese Klasse ist schon eine Klassleitung eingetragen. Ändern kann das der Admin.', 409); $to = $me; }
        elseif ($op === 'weg') { if ($cur !== $me && !$u['is_admin']) fail('Austragen kann nur die Klassleitung selbst oder der Admin.', 403); $to = null; }
        elseif ($op === 'setzen') { if (!$u['is_admin']) fail('Nur für Admins', 403); $to = (int)($in['user'] ?? 0) ?: null;
            if ($to) { $q = $pdo->prepare('SELECT id FROM users WHERE id = ? AND is_demo = ?'); $q->execute([$to, (int)$u['is_demo']]); if (!$q->fetchColumn()) fail('Unbekannte Lehrkraft'); } }
        else fail('Unbekannte Aktion');
        $pdo->prepare('UPDATE st_klassen SET kl_user = ?, kl_since = ?, updated = ? WHERE id = ?')->execute([$to, $to ? $now : null, $now, $k['id']]);
        out(['kl_user' => $to]);
    }

    case 'st_cards': { // persönliche Kärtchen: Hash des neuen Geheimnisses je Kind (das Geheimnis selbst steht nur auf dem Kärtchen)
        $k = $klasse((int)($in['id'] ?? 0)); $C = (array)($in['cards'] ?? []); if (count($C) > 400) fail('Zu viele auf einmal');
        $q = $pdo->prepare('UPDATE st_schueler SET card_hash = ?, card_at = ? WHERE id = ? AND klasse_id = ?'); $n = 0;
        foreach ($C as $c) { $c = (array)$c; $h = (string)($c['hash'] ?? ''); if (!preg_match('~^[0-9a-f]{64}$~', $h)) fail('Kärtchen ungültig'); $q->execute([$h, $now, (string)($c['id'] ?? ''), $k['id']]); $n += $q->rowCount(); }
        out(['n' => $n]);
    }

    case 'st_unlink': { // Verknüpfung mit ByCS lösen (z. B. falsches Kind hat das Kärtchen benutzt) – Kärtchen danach neu drucken
        $k = $klasse((int)($in['id'] ?? 0));
        $pdo->prepare('UPDATE st_schueler SET lti_uid = NULL, linked = NULL, card_hash = NULL, card_at = NULL WHERE id = ? AND klasse_id = ?')->execute([(string)($in['sid'] ?? ''), $k['id']]);
        $pdo->prepare('DELETE FROM st_keys WHERE st_id = ? AND st_id IN (SELECT id FROM st_schueler WHERE klasse_id = ?)')->execute([(string)($in['sid'] ?? ''), $k['id']]); // Geräte-Schlüssel und Inbox des Kindes
        out(['ok' => true]);
    }

    case 'st_gate': { // Inbox: Einwurf-Ausweis „irgendeine Lehrkraft dieser Schule“ hinterlegen (Hash eines Werts aus dem Lehrkräfte-Schlüssel)
        $h = (string)($in['hash'] ?? ''); if (!preg_match('~^[0-9a-f]{64}$~', $h)) fail('Ausweis ungültig');
        $pdo->prepare('INSERT OR IGNORE INTO st_gates (hash, scope, created) VALUES (?,?,?)')->execute([$h, $sc, $now]); out(['ok' => true]);
    }

    case 'st_del': { // ganze Stammklasse löschen: Admin, oder wer sie angelegt hat, solange sie leer ist
        $k = $klasse((int)($in['id'] ?? 0));
        $n = $pdo->prepare('SELECT COUNT(*) FROM st_schueler WHERE klasse_id = ?'); $n->execute([$k['id']]); $n = (int)$n->fetchColumn();
        if (!$u['is_admin'] && !((int)$k['created_by'] === $me && $n === 0)) fail('Ganze Klassen löscht nur der Admin.', 403);
        $pdo->prepare('DELETE FROM st_klassen WHERE id = ?')->execute([$k['id']]);
        out(['deleted' => true]);
    }
    }
    fail('Unbekannte Aktion', 404);
}

/** Kärtchen gescannt und über ByCS gestartet: ByCS-Konto (HMAC) mit dem Kind verknüpfen. Kein Konto nötig; Name bleibt verschlüsselt. */
function stamm_link(array $in): never {
    throttle('stl', 30); $pdo = db(); $now = time();
    $uid = lti_uid($in) ?: fail('Bitte pathfinder über den ByCS-Kurs öffnen (Knopf „Weiter mit ByCS“).', 401);
    $sid = (string)($in['sid'] ?? ''); $sec = (string)($in['sec'] ?? '');
    if (!preg_match('~^[0-9a-f]{16}$~', $sid) || !preg_match('~^[A-Za-z0-9_-]{16,40}$~', $sec)) fail('Dieses Kärtchen ist ungültig.', 400);
    $st = $pdo->prepare('SELECT s.id, s.card_hash, s.lti_uid, k.name, k.schuljahr FROM st_schueler s JOIN st_klassen k ON k.id = s.klasse_id WHERE s.id = ?'); $st->execute([$sid]); $r = $st->fetch(); $st->closeCursor();
    if (!$r || !$r['card_hash'] || !hash_equals((string)$r['card_hash'], hash('sha256', $sec))) { throttle_fail('stl'); fail('Dieses Kärtchen ist nicht mehr gültig. Bitte deine Klassleitung um ein neues.', 403); }
    if ($r['lti_uid'] && !hash_equals((string)$r['lti_uid'], $uid)) fail('Dieses Kärtchen wurde schon mit einem anderen ByCS-Konto benutzt. Bitte melde das deiner Klassleitung.', 409);
    $o = $pdo->prepare('SELECT id FROM st_schueler WHERE lti_uid = ? AND id <> ?'); $o->execute([$uid, $sid]);
    if ($o->fetchColumn()) fail('Dein ByCS-Konto ist schon mit einem anderen Kärtchen verknüpft. Bitte melde das deiner Klassleitung.', 409);
    if (!$r['lti_uid']) $pdo->prepare('UPDATE st_schueler SET lti_uid = ?, linked = ? WHERE id = ? AND lti_uid IS NULL')->execute([$uid, $now, $sid]);
    out(['ok' => true, 'klasse' => $r['name'], 'schuljahr' => $r['schuljahr']]);
}

/* ---------- Inbox (v63): Kursschlüssel ohne Scan ----------
   Gerät eines verknüpften Kindes (ByCS-Sitzung): hinterlegt seinen öffentlichen Schlüssel an der Schüler-ID und holt Päckchen ab.
   Lehrkraft: wirft Päckchen OHNE Anmeldung ein (Browser sendet keine Sitzung) und weist sich nur als „eine Lehrkraft dieser Schule“
   aus (gate = Wert aus dem Lehrkräfte-Schlüssel, hier nur als Hash) – die Datenbank kennt keinen Absender; „day“ ist nur der Tag.
   Der Inhalt ist für den Geräteschlüssel verschlossen; hinein darf nur ein Kopplungs-Code für einen Unterrichtskurs oder der Hinweis auf eine Auswertung (app/inbox.js).
   Bei Auswertungen klingelt der Server per Push (v66, intern/push.php) – Text fest „pathfinder hat Post!“.
   Jahrgang 5–7 (geteilte iPads): keine Geräteschlüssel, keine Inbox. */
function stamm_inbox(string $a, array $in): never {
    $pdo = db(); $now = time();
    $shared = fn(string $kl): bool => (bool)preg_match('~^0?[5-7](\D|$)~', trim($kl));
    if ($a === 'st_dev' || $a === 'st_dev_ack' || $a === 'st_push') {
        throttle('std', 120); $uid = lti_uid($in) ?? fail('Bitte pathfinder über ByCS starten.', 401);
        $st = $pdo->prepare('SELECT s.id, k.name FROM st_schueler s JOIN st_klassen k ON k.id = s.klasse_id WHERE s.lti_uid = ?'); $st->execute([$uid]); $s = $st->fetch(); $st->closeCursor();
        if (!$s) out(['linked' => false]);
        if ($shared((string)$s['name'])) out(['linked' => true, 'allowed' => false]);
        $kid = (string)($in['kid'] ?? ''); if ($kid === '') out(['linked' => true, 'allowed' => true, 'known' => false, 'items' => []]);
        if (!preg_match('~^[A-Za-z0-9_-]{16,32}$~', $kid)) fail('Geräteschlüssel ungültig');
        $q = $pdo->prepare('SELECT id, revoked FROM st_keys WHERE st_id = ? AND kid = ?'); $q->execute([$s['id'], $kid]); $key = $q->fetch(); $q->closeCursor();
        if (!$key && isset($in['pub'])) {
            $pub = (string)$in['pub']; if (strlen($pub) < 80 || strlen($pub) > 400 || !preg_match('~^[A-Za-z0-9+/=]+$~', $pub)) fail('Geräteschlüssel ungültig');
            $n = $pdo->prepare('SELECT COUNT(*) FROM st_keys WHERE st_id = ? AND created > ?'); $n->execute([$s['id'], $now - 30 * 86400]);
            if ((int)$n->fetchColumn() >= 12) fail('Zu viele neue Geräte – bitte deine Lehrkraft ansprechen.', 429);
            $pdo->prepare('INSERT INTO st_keys (st_id, kid, pub, created, seen) VALUES (?,?,?,?,?)')->execute([$s['id'], $kid, $pub, $now, $now]);
            $key = ['id' => (int)$pdo->lastInsertId(), 'revoked' => 0];
        }
        if (!$key) out(['linked' => true, 'allowed' => true, 'known' => false, 'items' => []]);
        if ((int)$key['revoked']) out(['linked' => true, 'allowed' => true, 'known' => true, 'revoked' => true, 'items' => []]);
        if ($a === 'st_push') { // Mitteilungen ein/aus (nur „pathfinder hat Post!“) – Adresse nur bei bekannten Push-Diensten
            require_once __DIR__ . '/push.php';
            if (!empty($in['off'])) { $pdo->prepare('DELETE FROM st_push WHERE key_id = ?')->execute([$key['id']]); out(['ok' => true, 'push' => false]); }
            $ep = (string)($in['ep'] ?? ''); $pk = (string)($in['p256dh'] ?? ''); $au = (string)($in['auth'] ?? '');
            if (!push_endpoint_ok($ep) || !preg_match('~^[A-Za-z0-9_-]{80,100}$~', $pk) || !preg_match('~^[A-Za-z0-9_-]{16,32}$~', $au)) fail('Mitteilungen: Anmeldung ungültig');
            $pdo->prepare('INSERT INTO st_push (key_id, ep, p256dh, auth, created) VALUES (?,?,?,?,?) ON CONFLICT(key_id) DO UPDATE SET ep = excluded.ep, p256dh = excluded.p256dh, auth = excluded.auth, fails = 0')
                ->execute([$key['id'], $ep, $pk, $au, $now]);
            out(['ok' => true, 'push' => true]);
        }
        if ($a === 'st_dev_ack') {
            $ack = $pdo->prepare('UPDATE st_inbox SET fetched = 1, box = NULL WHERE id = ? AND key_id = ?');
            foreach (array_slice((array)($in['ids'] ?? []), 0, 100) as $id) $ack->execute([(int)$id, $key['id']]);
            out(['ok' => true]);
        }
        $pdo->prepare('UPDATE st_keys SET seen = ? WHERE id = ? AND (seen IS NULL OR seen < ?)')->execute([$now, $key['id'], $now - 3600]);
        $it = $pdo->prepare('SELECT id, box FROM st_inbox WHERE key_id = ? AND fetched = 0 AND box IS NOT NULL ORDER BY id LIMIT 50'); $it->execute([$key['id']]);
        $pu = $pdo->prepare('SELECT 1 FROM st_push WHERE key_id = ?'); $pu->execute([$key['id']]); $push = (bool)$pu->fetchColumn(); $pu->closeCursor();
        require_once __DIR__ . '/push.php';
        out(['linked' => true, 'allowed' => true, 'known' => true, 'items' => $it->fetchAll(), 'push' => $push, 'vapid' => vapid_public()]);
    }
    // Einwurf der Lehrkräfte: ohne Sitzung, nur mit dem Ausweis der Schule
    throttle('stx', 400); $g = (string)($in['gate'] ?? '');
    $q = $pdo->prepare('SELECT scope FROM st_gates WHERE hash = ?'); $q->execute([hash('sha256', $g)]); $sc = $q->fetchColumn(); $q->closeCursor();
    if ($g === '' || $sc === false) { throttle_fail('stx'); fail('Kein Zugang zur Inbox.', 403); }
    $own = 'SELECT k.id FROM st_keys k JOIN st_schueler s ON s.id = k.st_id JOIN st_klassen c ON c.id = s.klasse_id WHERE c.scope = ?';
    if ($a === 'stx_keys') { // Geräteschlüssel zu Schüler-IDs + welche Päckchen (tag) es dafür schon gibt
        $ids = array_values(array_filter(array_map('strval', array_slice((array)($in['ids'] ?? []), 0, 400)), fn($x) => (bool)preg_match('~^[0-9a-f]{16}$~', $x))); if (!$ids) out(['keys' => []]);
        $ph = implode(',', array_fill(0, count($ids), '?'));
        $k = $pdo->prepare("SELECT k.id, k.st_id AS st, k.pub, k.created FROM st_keys k JOIN st_schueler s ON s.id = k.st_id JOIN st_klassen c ON c.id = s.klasse_id WHERE c.scope = ? AND k.revoked = 0 AND k.st_id IN ($ph) ORDER BY k.id");
        $k->execute([$sc, ...$ids]); $K = $k->fetchAll(); $t = $pdo->prepare('SELECT tag FROM st_inbox WHERE key_id = ?');
        foreach ($K as &$x) { $t->execute([$x['id']]); $x['tags'] = $t->fetchAll(PDO::FETCH_COLUMN); $x['id'] = (int)$x['id']; $x['created'] = (int)$x['created']; }
        unset($x); $j = $pdo->prepare("SELECT s.id, c.name FROM st_schueler s JOIN st_klassen c ON c.id = s.klasse_id WHERE c.scope = ? AND s.id IN ($ph)"); $j->execute([$sc, ...$ids]);
        $shared5_7 = array_values(array_map(fn($r) => $r['id'], array_filter($j->fetchAll(), fn($r) => $shared((string)$r['name'])))); // Jahrgang 5–7: bewusst keine Inbox
        out(['keys' => $K, 'shared' => $shared5_7, 'bremse' => setting('st_inbox_bremse') === '1']); // bremse: Admin-Einstellung „auffällige Geräte erst nach Freigabe“
    }
    if ($a === 'stx_put') {
        $ok = $pdo->prepare("SELECT 1 FROM ($own AND k.revoked = 0) WHERE id = ?"); $ins = $pdo->prepare('INSERT OR IGNORE INTO st_inbox (key_id, tag, box, day) VALUES (?,?,?,?)'); $n = 0; $ring = [];
        foreach (array_slice((array)($in['items'] ?? []), 0, 300) as $x) {
            $kid = (int)($x['key'] ?? 0); $tag = (string)($x['tag'] ?? ''); $box = (string)($x['box'] ?? '');
            if (!preg_match('~^[0-9a-f]{32,64}$~', $tag) || strlen($box) < 50 || strlen($box) > 4000 || !str_starts_with($box, '{"v":1,') || json_decode($box) === null) fail('Päckchen ungültig'); // Format von K.seal (crypto.js)
            $ok->execute([$sc, $kid]); $has = $ok->fetchColumn(); $ok->closeCursor(); if (!$has) continue;
            $c = $pdo->prepare('SELECT COUNT(*) FROM st_inbox WHERE key_id = ? AND fetched = 0'); $c->execute([$kid]); if ((int)$c->fetchColumn() >= 60) continue; // voller Briefkasten
            $ins->execute([$kid, $tag, $box, intdiv($now, 86400)]); $n += $ins->rowCount();
            if ($ins->rowCount() && !empty($x['ring'])) $ring[] = $kid; // „klingeln“ setzt der Browser der Lehrkraft nur bei Auswertungen
        }
        $pdo->prepare('DELETE FROM st_inbox WHERE fetched = 0 AND day < ?')->execute([intdiv($now, 86400) - 120]); // nie abgeholt: nach 120 Tagen weg
        $rung = 0; if ($ring) { require_once __DIR__ . '/push.php'; try { $rung = push_ring($pdo, $ring); } catch (Throwable $e) { } }
        out(['n' => $n, 'rung' => $rung]);
    }
    if ($a === 'stx_revoke') { // Gerät sperren: Schlüssel ungültig, offene Päckchen weg
        $kid = (int)($in['key'] ?? 0); $ok = $pdo->prepare("SELECT 1 FROM ($own) WHERE id = ?"); $ok->execute([$sc, $kid]); if (!$ok->fetchColumn()) fail('Gerät nicht gefunden', 404); $ok->closeCursor();
        $pdo->prepare('UPDATE st_keys SET revoked = 1 WHERE id = ?')->execute([$kid]); $pdo->prepare('DELETE FROM st_push WHERE key_id = ?')->execute([$kid]); $pdo->prepare('DELETE FROM st_inbox WHERE key_id = ? AND fetched = 0')->execute([$kid]);
        out(['ok' => true]);
    }
    fail('Unbekannt', 404);
}
