<?php
/* ---------- Push-Mitteilungen (v66): „pathfinder hat Post!“ ----------
   Nur für den Briefkasten in pathfinder: Wirft eine Lehrkraft eine Auswertung ein, klingelt der Server bei den Geräten des Kindes,
   die Mitteilungen eingeschaltet haben. Der Text ist fest (Service Worker play-sw.js) – der Server weiß nicht, was im Päckchen liegt.
   Standard Web Push (RFC 8030/8291/8292): VAPID-Schlüssel des Servers in data/vapid.json, Inhalt für das Gerät verschlüsselt
   (aes128gcm), der Push-Dienst (Apple, Google, Mozilla, Microsoft) sieht nur, dass und wann es klingelt.
   Zieladressen nur bei diesen Diensten (sonst könnte man den Server beliebige Adressen aufrufen lassen). */

const PUSH_HOSTS = '~^([a-z0-9-]+\.)*(push\.apple\.com|fcm\.googleapis\.com|push\.services\.mozilla\.com|notify\.windows\.com)$~';

function b64u(string $s): string { return rtrim(strtr(base64_encode($s), '+/', '-_'), '='); }
function unb64u(string $s): string { return (string)base64_decode(strtr($s, '-_', '+/') . str_repeat('=', (4 - strlen($s) % 4) % 4), true); }

/** Adresse eines Push-Dienstes? */
function push_endpoint_ok(string $ep): bool {
    if (strlen($ep) > 600 || !str_starts_with($ep, 'https://')) return false;
    $h = strtolower((string)parse_url($ep, PHP_URL_HOST)); $p = parse_url($ep, PHP_URL_PORT);
    return $h !== '' && ($p === null || $p === 443) && (bool)preg_match(PUSH_HOSTS, $h);
}

/** P-256-Punkt (65 Byte, unkomprimiert) → PEM, damit OpenSSL ihn nimmt */
function p256_pem(string $raw): string {
    $der = hex2bin('3059301306072a8648ce3d020106082a8648ce3d030107034200') . $raw;
    return "-----BEGIN PUBLIC KEY-----\n" . chunk_split(base64_encode($der), 64, "\n") . "-----END PUBLIC KEY-----\n";
}
function p256_raw($key): string { $d = openssl_pkey_get_details($key)['ec']; return "\x04" . str_pad($d['x'], 32, "\0", STR_PAD_LEFT) . str_pad($d['y'], 32, "\0", STR_PAD_LEFT); }
function p256_new() { return openssl_pkey_new(['private_key_type' => OPENSSL_KEYTYPE_EC, 'curve_name' => 'prime256v1']); }

/** VAPID-Schlüssel des Servers (einmal erzeugt, bleibt in data/) */
function vapid_keys(): array {
    static $V = null; if ($V) return $V;
    $f = data_dir() . '/vapid.json';
    if (is_file($f)) { $V = json_decode((string)file_get_contents($f), true); if (!empty($V['priv']) && !empty($V['pub'])) return $V; }
    $k = p256_new(); openssl_pkey_export($k, $pem);
    $V = ['priv' => $pem, 'pub' => b64u(p256_raw($k)), 'created' => time()];
    file_put_contents($f, json_encode($V), LOCK_EX); @chmod($f, 0600);
    return $V;
}
function vapid_public(): string { return vapid_keys()['pub']; }

/** ECDSA-Unterschrift (DER) → r||s (64 Byte) für JWT ES256 */
function der_to_raw(string $der): string {
    $o = 2 + (ord($der[1]) & 0x80 ? ord($der[1]) & 0x7f : 0); $r = '';
    for ($i = 0; $i < 2; $i++) { $l = ord($der[$o + 1]); $v = ltrim(substr($der, $o + 2, $l), "\0"); $r .= str_pad($v, 32, "\0", STR_PAD_LEFT); $o += 2 + $l; }
    return $r;
}
function vapid_header(string $ep): string {
    $V = vapid_keys(); $u = parse_url($ep);
    $sub = 'https://' . preg_replace('~[^a-z0-9.-]~', '', strtolower((string)($_SERVER['HTTP_HOST'] ?? 'probe.pandapy.de')));
    $h = b64u(json_encode(['typ' => 'JWT', 'alg' => 'ES256'])) . '.' . b64u(json_encode(['aud' => 'https://' . $u['host'], 'exp' => time() + 12 * 3600, 'sub' => $sub]));
    openssl_sign($h, $sig, openssl_pkey_get_private($V['priv']), OPENSSL_ALGO_SHA256);
    return 'vapid t=' . $h . '.' . b64u(der_to_raw($sig)) . ', k=' . $V['pub'];
}

/** Inhalt für ein Gerät verschlüsseln (RFC 8291, aes128gcm, ein Datensatz) */
function push_encrypt(string $plain, string $uaPub, string $auth): string {
    $as = p256_new(); $asPub = p256_raw($as);
    $ecdh = openssl_pkey_derive(openssl_pkey_get_public(p256_pem($uaPub)), $as, 32);
    if ($ecdh === false || strlen($ecdh) !== 32) throw new RuntimeException('ECDH');
    $ikm = hash_hkdf('sha256', $ecdh, 32, "WebPush: info\0" . $uaPub . $asPub, $auth);
    $salt = random_bytes(16);
    $cek = hash_hkdf('sha256', $ikm, 16, "Content-Encoding: aes128gcm\0", $salt);
    $nonce = hash_hkdf('sha256', $ikm, 12, "Content-Encoding: nonce\0", $salt);
    $ct = openssl_encrypt($plain . "\x02", 'aes-128-gcm', $cek, OPENSSL_RAW_DATA, $nonce, $tag);
    return $salt . pack('N', 4096) . chr(65) . $asPub . $ct . $tag;
}

/** An mehrere Geräte klingeln (parallel, kurze Wartezeit). $S: Liste von ['ep','p256dh','auth'] → HTTP-Status je Eintrag (0 = Fehler) */
function push_send(array $S, string $plain = '{"t":"post"}'): array {
    $out = array_fill(0, count($S), 0); if (!$S || !function_exists('curl_multi_init')) return $out;
    $m = curl_multi_init(); $H = [];
    foreach (array_values($S) as $i => $s) {
        try {
            if (!push_endpoint_ok($s['ep'])) continue;
            $ua = unb64u((string)$s['p256dh']); $au = unb64u((string)$s['auth']); if (strlen($ua) !== 65 || $ua[0] !== "\x04" || strlen($au) !== 16) continue;
            $body = push_encrypt($plain, $ua, $au);
            $c = curl_init($s['ep']);
            curl_setopt_array($c, [CURLOPT_POST => true, CURLOPT_POSTFIELDS => $body, CURLOPT_RETURNTRANSFER => true, CURLOPT_TIMEOUT => 6, CURLOPT_CONNECTTIMEOUT => 3,
                CURLOPT_FOLLOWLOCATION => false, CURLOPT_PROTOCOLS => CURLPROTO_HTTPS,
                CURLOPT_HTTPHEADER => ['Authorization: ' . vapid_header($s['ep']), 'Content-Encoding: aes128gcm', 'Content-Type: application/octet-stream', 'TTL: 172800', 'Urgency: normal', 'Topic: pf-post']]);
            curl_multi_add_handle($m, $c); $H[$i] = $c;
        } catch (Throwable $e) { }
    }
    do { $st = curl_multi_exec($m, $run); if ($run) curl_multi_select($m, 1.0); } while ($run && $st === CURLM_OK);
    foreach ($H as $i => $c) { $out[$i] = (int)curl_getinfo($c, CURLINFO_RESPONSE_CODE); curl_multi_remove_handle($m, $c); curl_close($c); }
    curl_multi_close($m);
    return $out;
}

/** Bei diesen Geräteschlüsseln klingeln (höchstens alle 2 Minuten je Gerät); abgelaufene Anmeldungen werden entfernt */
function push_ring(PDO $pdo, array $keyIds): int {
    $keyIds = array_values(array_unique(array_map('intval', $keyIds))); if (!$keyIds) return 0; $now = time();
    $ph = implode(',', array_fill(0, count($keyIds), '?'));
    $q = $pdo->prepare("SELECT p.key_id, p.ep, p.p256dh, p.auth FROM st_push p JOIN st_keys k ON k.id = p.key_id WHERE k.revoked = 0 AND p.key_id IN ($ph) AND (p.last_push IS NULL OR p.last_push < ?)");
    $q->execute([...$keyIds, $now - 120]); $S = $q->fetchAll(); if (!$S) return 0;
    $r = push_send($S); $n = 0;
    $ok = $pdo->prepare('UPDATE st_push SET last_push = ?, fails = 0 WHERE key_id = ?'); $bad = $pdo->prepare('UPDATE st_push SET fails = fails + 1, last_push = ? WHERE key_id = ?');
    $del = $pdo->prepare('DELETE FROM st_push WHERE key_id = ?');
    foreach ($S as $i => $s) {
        $c = $r[$i];
        if ($c >= 200 && $c < 300) { $ok->execute([$now, $s['key_id']]); $n++; }
        elseif ($c === 404 || $c === 410) $del->execute([$s['key_id']]); // Anmeldung beim Push-Dienst erloschen
        else { $bad->execute([$now, $s['key_id']]); }
    }
    $pdo->exec('DELETE FROM st_push WHERE fails >= 20');
    return $n;
}
