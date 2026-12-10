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
        if (!empty($in['save'])) set_setting('st_nta_nur_kl', !empty($in['nta_nur_kl']) ? '1' : null);
        out(['nta_nur_kl' => setting('st_nta_nur_kl') === '1']);

    case 'st_list': {
        $st = $pdo->prepare('SELECT k.id, k.schuljahr, k.name, k.art, k.kl_user, k.kl_since, k.created, k.updated, u.kuerzel AS kl_kuerzel, u.name AS kl_name,
            (SELECT COUNT(*) FROM st_schueler s WHERE s.klasse_id = k.id) AS n, (SELECT COUNT(*) FROM st_schueler s WHERE s.klasse_id = k.id AND s.linked IS NOT NULL) AS nl
            FROM st_klassen k LEFT JOIN users u ON u.id = k.kl_user WHERE k.scope = ? ORDER BY k.schuljahr DESC, k.name');
        $st->execute([$sc]);
        out(['klassen' => $st->fetchAll(), 'nta_nur_kl' => $nurKl, 'me' => $me, 'admin' => (bool)$u['is_admin']]);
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
        out(['ok' => true]);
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
    $uid = lti_uid($in) ?: fail('Bitte Play über den ByCS-Kurs öffnen (Knopf „Weiter mit ByCS“).', 401);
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
