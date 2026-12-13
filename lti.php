<?php
// probe – LTI 1.3 (Moodle/ByCS) · PROBELAUF
// Prüft nur, ob ein Start aus einem ByCS-Kurs bei probe ankommt und sich prüfen lässt. Es wird NICHTS über Nutzer gespeichert:
// Die Testseite zeigt nur an, was Moodle mitschickt. Gespeichert werden nur die Plattform-Daten (Admin) und probes eigener Schlüssel.
//   lti.php?a=setup   Einrichten (nur Admin, angemeldet in probe): Adressen für Moodle anzeigen, Daten von Moodle eintragen
//   lti.php?a=jwks    öffentlicher Schlüssel von probe (für Moodle „Public keyset“)
//   lti.php?a=login   Login-Start (OIDC, von Moodle aufgerufen)
//   lti.php?a=launch  Rückkehr von Moodle mit dem signierten id_token (Tool-URL und Weiterleitungs-URL)
// Je Plattform „Probelauf“ (nur anzeigen) oder „aktiv“: Lehrkräfte → probe-Anmeldung, Schüler → pathfinder mit einer Sitzung (lti_sessions),
// die beim Einlösen eines QR-Codes die Kopplung mit dem ByCS-Konto verknüpft (lti_links). Die ByCS-Kennung liegt nur als HMAC vor.

declare(strict_types=1);
require __DIR__ . '/intern/db.php';

header('X-Content-Type-Options: nosniff');
header('Cache-Control: no-store');
header('Referrer-Policy: no-referrer');

const LTI_STATE_TTL = 600;
date_default_timezone_set('Europe/Berlin');

function lti_dir(): string { $d = data_dir() . '/lti'; if (!is_dir($d)) mkdir($d, 0700, true); return $d; }
function b64u(string $s): string { return rtrim(strtr(base64_encode($s), '+/', '-_'), '='); }
function unb64u(string $s): string { return (string)base64_decode(strtr($s, '-_', '+/') . str_repeat('=', (4 - strlen($s) % 4) % 4)); }
function h(?string $s): string { return htmlspecialchars((string)$s, ENT_QUOTES, 'UTF-8'); }
function base_url(): string {
    $https = (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off') || ($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '') === 'https';
    return ($https ? 'https' : 'http') . '://' . $_SERVER['HTTP_HOST'] . rtrim(dirname($_SERVER['SCRIPT_NAME']), '/') . '/lti.php';
}
/** geheimer Wert für den Schlüssel-Hash der ByCS-Kennung (liegt nur im Datenordner) */
function pepper(): string { $f = lti_dir() . '/pepper.bin'; if (!is_file($f)) { file_put_contents($f, random_bytes(32)); chmod($f, 0600); } return (string)file_get_contents($f); }
function app_url(string $f): string { return preg_replace('~lti\.php$~', $f, base_url()); }
function platforms(): array { $f = lti_dir() . '/plattformen.json'; return is_file($f) ? (json_decode((string)file_get_contents($f), true) ?: []) : []; }
function auto_on(): bool { return is_file(lti_dir() . '/auto-schuelerkurse.on'); } // neue Kurse einer bekannten Plattform automatisch als Schülerkurs zulassen
function save_platforms(array $p): void { file_put_contents(lti_dir() . '/plattformen.json', json_encode(array_values($p), JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE)); }

/** probes eigener RSA-Schlüssel (einmal erzeugt, liegt nur im Datenordner) */
function tool_key(): array {
    $f = lti_dir() . '/tool-schluessel.pem';
    if (!is_file($f)) {
        $k = openssl_pkey_new(['private_key_bits' => 2048, 'private_key_type' => OPENSSL_KEYTYPE_RSA]);
        openssl_pkey_export($k, $pem); file_put_contents($f, $pem); chmod($f, 0600);
    }
    $k = openssl_pkey_get_private((string)file_get_contents($f)); $d = openssl_pkey_get_details($k);
    return ['kid' => substr(hash('sha256', $d['key']), 0, 16), 'n' => b64u($d['rsa']['n']), 'e' => b64u($d['rsa']['e'])];
}

/** öffentlicher RSA-Schlüssel aus n/e (JWK) als PEM */
function jwk_pem(string $n, string $e): string {
    $int = function (string $b): string { if (ord($b[0]) > 0x7f) $b = "\0" . $b; return "\x02" . der_len(strlen($b)) . $b; };
    $seq = fn(string $x): string => "\x30" . der_len(strlen($x)) . $x;
    $rsa = $seq($int(unb64u($n)) . $int(unb64u($e)));
    $algo = $seq("\x06\x09\x2a\x86\x48\x86\xf7\x0d\x01\x01\x01\x05\x00");
    $bits = "\x03" . der_len(strlen($rsa) + 1) . "\0" . $rsa;
    return "-----BEGIN PUBLIC KEY-----\n" . chunk_split(base64_encode($seq($algo . $bits)), 64, "\n") . "-----END PUBLIC KEY-----\n";
}
function der_len(int $l): string { if ($l < 0x80) return chr($l); $s = ''; while ($l > 0) { $s = chr($l & 0xff) . $s; $l >>= 8; } return chr(0x80 | strlen($s)) . $s; }

/** Schlüssel der Plattform (Moodle „Public keyset URL“), 1 Stunde zwischengespeichert */
function platform_keys(array $p, bool $fresh = false): array {
    $f = lti_dir() . '/jwks-' . substr(hash('sha256', $p['jwks']), 0, 12) . '.json';
    if (!$fresh && is_file($f) && time() - filemtime($f) < 3600) return json_decode((string)file_get_contents($f), true) ?: [];
    $ch = curl_init($p['jwks']); curl_setopt_array($ch, [CURLOPT_RETURNTRANSFER => true, CURLOPT_TIMEOUT => 10, CURLOPT_FOLLOWLOCATION => true]);
    $r = curl_exec($ch); $code = (int)curl_getinfo($ch, CURLINFO_RESPONSE_CODE); $err = curl_error($ch); curl_close($ch);
    if ($r === false || $code !== 200) throw new RuntimeException("Schlüssel der Plattform nicht abrufbar ($code $err)");
    $j = json_decode((string)$r, true); if (!is_array($j['keys'] ?? null)) throw new RuntimeException('Antwort der Plattform enthält keine Schlüssel');
    file_put_contents($f, json_encode($j)); return $j;
}

function page(string $title, string $body, int $code = 200): never {
    http_response_code($code); header('Content-Type: text/html; charset=utf-8');
    echo '<!doctype html><html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>' . h($title) . ' · probe</title>'
        . '<style>:root{color-scheme:light dark}body{font:16px/1.5 system-ui,-apple-system,sans-serif;margin:0;padding:24px;background:Canvas;color:CanvasText}main{max-width:760px;margin:auto}'
        . 'h1{font-size:22px}code,input,textarea{font:14px ui-monospace,Menlo,monospace}table{border-collapse:collapse;width:100%}td,th{border-bottom:1px solid color-mix(in srgb,CanvasText 15%,transparent);padding:7px 6px;text-align:left;vertical-align:top}'
        . 'th{width:34%;font-weight:600}.ok{color:#139a43;font-weight:700}.bad{color:#d0302f;font-weight:700}.box{border:1px solid color-mix(in srgb,CanvasText 18%,transparent);border-radius:12px;padding:12px 16px;margin:14px 0}'
        . 'input{width:100%;box-sizing:border-box;padding:8px;border-radius:8px;border:1px solid color-mix(in srgb,CanvasText 25%,transparent);background:Canvas;color:CanvasText}label{display:block;margin:10px 0 4px;font-weight:600}'
        . 'button{font:inherit;font-weight:700;padding:10px 18px;border-radius:10px;border:0;background:#3b4fc4;color:#fff;margin-top:14px}small{opacity:.75}</style></head><body><main>' . $body . '</main></body></html>';
    exit;
}
function fail_page(string $msg): never { page('LTI-Fehler', '<h1>LTI-Start fehlgeschlagen</h1><p class="bad">' . h($msg) . '</p><p><small>Probelauf: Es wurde nichts gespeichert.</small></p>', 400); }

$a = (string)($_GET['a'] ?? '');

/* ---------- öffentlicher Schlüssel von probe ---------- */
if ($a === 'jwks') {
    $k = tool_key(); header('Content-Type: application/json');
    echo json_encode(['keys' => [['kty' => 'RSA', 'alg' => 'RS256', 'use' => 'sig', 'kid' => $k['kid'], 'n' => $k['n'], 'e' => $k['e']]]], JSON_UNESCAPED_SLASHES); exit;
}

/* ---------- Login-Start (OIDC): Moodle → probe → zurück zu Moodle ---------- */
if ($a === 'login') {
    $in = $_SERVER['REQUEST_METHOD'] === 'POST' ? $_POST : $_GET;
    $iss = (string)($in['iss'] ?? ''); $cid = (string)($in['client_id'] ?? '');
    $p = null; foreach (platforms() as $x) if ($x['iss'] === $iss && ($cid === '' || $x['client_id'] === $cid)) { $p = $x; break; }
    if (!$p) { // Übernahme beim nächsten Start (Admin hat sie für 10 Minuten eingeschaltet): Moodle zeigt die Daten nicht überall an
        $cf = lti_dir() . '/uebernahme.json'; $cap = is_file($cf) ? json_decode((string)file_get_contents($cf), true) : null;
        if ($cap && (int)$cap['until'] >= time() && preg_match('~^https://[^\s/?#]+(/[^\s?#]*)?$~', $iss) && $cid !== '') {
            $root = rtrim($iss, '/');
            $p = ['iss' => $iss, 'client_id' => $cid, 'deployment' => (string)($in['lti_deployment_id'] ?? ''), 'jwks' => "$root/mod/lti/certs.php", 'auth' => "$root/mod/lti/auth.php",
                  'token' => "$root/mod/lti/token.php", 'name' => 'übernommen am ' . date('d.m.Y H:i'), 'uebernommen' => time()];
            $P = platforms(); $P[] = $p; save_platforms($P); @unlink($cf);
        }
    }
    if (!$p && $cid !== '' && auto_on()) { // aus probe erzeugte bzw. wiederhergestellte ByCS-Kurse: neue Client-ID, aber bekannte Plattform → als Schülerkurs zulassen
        foreach (platforms() as $x) if ($x['iss'] === $iss) { // Adressen (Schlüsselsatz, Anmeldung) von der bekannten Plattform; Signatur wird beim Start wie immer geprüft
            $p = ['iss' => $iss, 'client_id' => $cid, 'deployment' => (string)($in['lti_deployment_id'] ?? ''), 'jwks' => $x['jwks'], 'auth' => $x['auth'], 'token' => $x['token'] ?? '',
                  'name' => 'automatisch zugelassen am ' . date('d.m.Y H:i'), 'kind' => 'schueler', 'mode' => 'aktiv', 'auto' => time()];
            $P = platforms(); $P[] = $p; save_platforms($P); break;
        }
    }
    if (!$p) fail_page("Diese Plattform ist in probe nicht eingetragen (iss: $iss, client_id: $cid). Admin: lti.php?a=setup");
    $state = b64u(random_bytes(24)); $nonce = b64u(random_bytes(24));
    foreach (glob(lti_dir() . '/state-*.json') ?: [] as $f) if (time() - filemtime($f) > LTI_STATE_TTL) @unlink($f); // alte aufräumen
    file_put_contents(lti_dir() . "/state-$state.json", json_encode(['nonce' => $nonce, 'iss' => $p['iss'], 'client_id' => $p['client_id'], 't' => time()]));
    $q = ['scope' => 'openid', 'response_type' => 'id_token', 'response_mode' => 'form_post', 'prompt' => 'none', 'client_id' => $p['client_id'],
          'redirect_uri' => base_url() . '?a=launch', 'login_hint' => (string)($in['login_hint'] ?? ''), 'state' => $state, 'nonce' => $nonce];
    if (isset($in['lti_message_hint'])) $q['lti_message_hint'] = (string)$in['lti_message_hint'];
    header('Location: ' . $p['auth'] . (str_contains($p['auth'], '?') ? '&' : '?') . http_build_query($q), true, 302); exit;
}

/* ---------- Rückkehr mit id_token: prüfen und anzeigen (nichts speichern) ---------- */
if ($a === 'launch') {
    if ($_SERVER['REQUEST_METHOD'] !== 'POST') page('LTI', '<h1>probe · LTI</h1><p>Diese Adresse wird von Moodle aufgerufen (Start über die Aktivität im Kurs).</p>');
    $state = (string)($_POST['state'] ?? ''); $jwt = (string)($_POST['id_token'] ?? '');
    if (isset($_POST['error'])) fail_page('Moodle meldet: ' . $_POST['error'] . ' ' . ($_POST['error_description'] ?? ''));
    if (!preg_match('~^[A-Za-z0-9_-]{20,64}$~', $state)) fail_page('Ungültiger state');
    $sf = lti_dir() . "/state-$state.json"; if (!is_file($sf)) fail_page('Start abgelaufen oder schon benutzt – bitte die Aktivität im Kurs neu öffnen.');
    $st = json_decode((string)file_get_contents($sf), true); @unlink($sf);
    if (time() - (int)$st['t'] > LTI_STATE_TTL) fail_page('Start abgelaufen – bitte neu öffnen.');
    $parts = explode('.', $jwt); if (count($parts) !== 3) fail_page('Kein gültiges id_token');
    $hd = json_decode(unb64u($parts[0]), true); $c = json_decode(unb64u($parts[1]), true);
    if (($hd['alg'] ?? '') !== 'RS256' || !is_array($c)) fail_page('Unerwartetes Token-Format');
    $p = null; foreach (platforms() as $x) if ($x['iss'] === $st['iss'] && $x['client_id'] === $st['client_id']) { $p = $x; break; }
    if (!$p) fail_page('Plattform nicht (mehr) eingetragen');
    // Signatur
    $ok = false;
    try {
        foreach ([false, true] as $fresh) {
            foreach (platform_keys($p, $fresh)['keys'] as $k) {
                if (($k['kty'] ?? '') !== 'RSA' || (isset($hd['kid'], $k['kid']) && $k['kid'] !== $hd['kid'])) continue;
                if (openssl_verify($parts[0] . '.' . $parts[1], unb64u($parts[2]), jwk_pem($k['n'], $k['e']), OPENSSL_ALGO_SHA256) === 1) { $ok = true; break 2; }
            }
        }
    } catch (Throwable $e) { fail_page($e->getMessage()); }
    if (!$ok) fail_page('Signatur des id_token ungültig');
    $aud = (array)($c['aud'] ?? []); $L = 'https://purl.imsglobal.org/spec/lti/claim/';
    $checks = [
        'Signatur (RS256, Schlüssel der Plattform)' => true,
        'Aussteller (iss) passt' => ($c['iss'] ?? '') === $p['iss'],
        'Empfänger (aud) = Client-ID' => in_array($p['client_id'], $aud, true),
        'nicht abgelaufen (exp)' => (int)($c['exp'] ?? 0) >= time() - 60,
        'nonce passt' => hash_equals($st['nonce'], (string)($c['nonce'] ?? '')),
        'Deployment-ID passt' => $p['deployment'] === '' || ($c[$L . 'deployment_id'] ?? '') === $p['deployment'],
        'Nachricht: Start einer Aktivität' => ($c[$L . 'message_type'] ?? '') === 'LtiResourceLinkRequest',
    ];
    $allOk = !in_array(false, $checks, true);
    $roles = array_map(fn($r) => preg_replace('~^.*[#/]~', '', (string)$r), (array)($c[$L . 'roles'] ?? []));
    $teacher = (bool)array_intersect($roles, ['Instructor', 'Administrator', 'ContentDeveloper', 'TeachingAssistant']);
    $ctx = (array)($c[$L . 'context'] ?? []); $rl = (array)($c[$L . 'resource_link'] ?? []);
    $pii = array_values(array_filter(['name', 'given_name', 'family_name', 'email', 'picture', 'preferred_username'], fn($k) => !empty($c[$k])));
    $ext = (array)($c[$L . 'ext'] ?? []); if (!empty($ext['user_username'])) $pii[] = 'ext.user_username';
    $lis = (array)($c[$L . 'lis'] ?? []); $ign = !empty($lis['person_sourcedid']) ? ['lis.person_sourcedid (ID-Nummer aus der Nutzerverwaltung)'] : []; // schickt Moodle immer mit, nicht abschaltbar
    if (($p['mode'] ?? 'aktiv') === 'aktiv') { // weiterleiten
        if (!$allOk) fail_page('Der Start aus ByCS ließ sich nicht prüfen (' . implode(', ', array_keys(array_filter($checks, fn($v) => !$v))) . '). Bitte die Aktivität neu öffnen.');
        if (($p['kind'] ?? 'schueler') === 'kollegium') { // Kurs „probe Kollegium“: nur Lehrkräfte eingeschrieben (in ByCS als Schüler, damit niemand den Kurs ändert)
            if ((string)($c['sub'] ?? '') === '') fail_page('ByCS hat keine Kennung mitgeschickt.');
            $uid = hash_hmac('sha256', $c['iss'] . '|' . (string)$c['sub'], pepper()); $db = db();
            $q = $db->prepare('SELECT kuerzel FROM users WHERE lti_uid = ? AND is_demo = 0'); $q->execute([$uid]); $k = $q->fetchColumn();
            $tok = b64u(random_bytes(32)); $db->prepare('DELETE FROM lti_reg WHERE expires < ? OR uid_hash = ?')->execute([time(), $uid]); // einmaliger Ausweis, 30 Minuten
            $db->prepare('INSERT INTO lti_reg (token_hash, uid_hash, expires) VALUES (?,?,?)')->execute([hash('sha256', $tok), $uid, time() + 1800]);
            if ($k) { header('Location: ' . app_url('') . '#k=' . rawurlencode((string)$k) . '&r=' . $tok, true, 303); exit; } // bekannt: Anmeldung mit vorausgefülltem Kürzel (+ „Passwort vergessen?“)
            header('Location: ' . app_url('') . '#reg=' . $tok, true, 303); exit;
        }
        if ($teacher) { header('Location: ' . app_url(''), true, 303); exit; }
        $tok = b64u(random_bytes(32)); $uid = hash_hmac('sha256', $c['iss'] . '|' . (string)($c['sub'] ?? ''), pepper());
        if ((string)($c['sub'] ?? '') === '') fail_page('ByCS hat keine Kennung mitgeschickt.');
        $db = db(); $db->prepare('DELETE FROM lti_sessions WHERE expires < ?')->execute([time()]);
        $db->prepare('INSERT INTO lti_sessions (token_hash, uid_hash, created, expires) VALUES (?,?,?,?)')->execute([hash('sha256', $tok), $uid, time(), time() + 180 * 86400]);
        header('Location: ' . app_url('play.html') . '#lti=' . $tok, true, 303); exit;
    }
    $row = fn($k, $v) => '<tr><th>' . h($k) . '</th><td>' . $v . '</td></tr>';
    $body = '<h1>' . ($allOk ? '<span class="ok">✓</span> LTI-Start erfolgreich' : '<span class="bad">!</span> LTI-Start mit Fehlern') . '</h1>'
        . '<p><small>Probelauf: probe zeigt nur an, was ByCS mitgeschickt hat. <b>Nichts davon wird gespeichert.</b></small></p>'
        . '<div class="box"><table>' . implode('', array_map(fn($k, $v) => $row($k, $v ? '<span class="ok">ja</span>' : '<span class="bad">nein</span>'), array_keys($checks), $checks)) . '</table></div>'
        . '<div class="box"><table>'
        . $row('Rolle', h($teacher ? 'Lehrkraft' : 'Schüler/in') . ' <small>(' . h(implode(', ', $roles) ?: '–') . ')</small>')
        . $row('Pseudonyme ByCS-Kennung (sub)', '<code>' . h((string)($c['sub'] ?? '–')) . '</code>')
        . $row('Kurs', h((string)($ctx['title'] ?? '–')) . ' <small>(ID ' . h((string)($ctx['id'] ?? '–')) . ')</small>')
        . $row('Aktivität', h((string)($rl['title'] ?? '–')) . ' <small>(ID ' . h((string)($rl['id'] ?? '–')) . ')</small>')
        . $row('Plattform', h((string)($c['iss'] ?? '')) . ' <small>Deployment ' . h((string)($c[$L . 'deployment_id'] ?? '–')) . '</small>')
        . $row('Personenbezogene Felder', $pii ? '<span class="bad">mitgeschickt: ' . h(implode(', ', $pii)) . '</span><br><small>In den Tool-Einstellungen bei Moodle auf „Nie“ stellen.</small>' : '<span class="ok">keine</span> <small>(kein Name, keine E-Mail, kein Benutzername)</small>')
        . ($ign ? $row('Weitere Kennung', '<span style="color:#b07a00;font-weight:700">mitgeschickt, wird ignoriert: ' . h(implode(', ', $ign)) . '</span><br><small>Moodle schickt sie immer mit (kein Schalter). probe speichert und verwendet sie nie.</small>') : '')
        . '</table></div>';
    page('LTI-Probelauf', $body);
}

/* ---------- Einrichten (nur Admin) ---------- */
if ($a === 'setup') {
    session_name('probe_sid'); $sp = data_dir() . '/sitzungen'; if (is_dir($sp)) session_save_path($sp); session_start(); // dieselbe Sitzung wie api.php
    $u = null; $uid = (int)($_SESSION['uid'] ?? 0);
    if ($uid) { $s = db()->prepare('SELECT id, kuerzel, is_admin FROM users WHERE id = ?'); $s->execute([$uid]); $u = $s->fetch() ?: null; }
    if (!$u || empty($u['is_admin'])) page('LTI einrichten', '<h1>LTI einrichten</h1><p class="bad">Nur für Admins: bitte zuerst in probe (gleiche Adresse) als Admin anmelden und diese Seite dann neu laden.</p>', 403);
    $_SESSION['lti_csrf'] = $_SESSION['lti_csrf'] ?? b64u(random_bytes(18));
    $msg = '';
    if ($_SERVER['REQUEST_METHOD'] === 'POST') {
        if (!hash_equals($_SESSION['lti_csrf'], (string)($_POST['csrf'] ?? ''))) page('LTI einrichten', '<p class="bad">Sitzung abgelaufen – bitte neu laden.</p>', 403);
        $f = fn($k, $max = 400) => trim(mb_substr((string)($_POST[$k] ?? ''), 0, $max));
        $new = ['iss' => rtrim($f('iss'), '/'), 'client_id' => $f('client_id'), 'deployment' => $f('deployment'), 'jwks' => $f('jwks'), 'auth' => $f('auth'), 'token' => $f('token'), 'name' => $f('name', 80) ?: 'ByCS'];
        if (!empty($_POST['kind'])) { $P = platforms(); foreach ($P as &$x) if ($x['client_id'] === $_POST['cid']) $x['kind'] = $_POST['kind'] === 'kollegium' ? 'kollegium' : 'schueler'; unset($x); save_platforms($P); $msg = 'Gespeichert.'; }
        elseif (!empty($_POST['mode'])) { $P = platforms(); foreach ($P as &$x) if ($x['client_id'] === $_POST['cid']) $x['mode'] = $_POST['mode'] === 'test' ? 'test' : 'aktiv'; unset($x); save_platforms($P); $msg = 'Gespeichert.'; }
        elseif (isset($_POST['auto'])) { $af = lti_dir() . '/auto-schuelerkurse.on'; if ($_POST['auto'] === '1') file_put_contents($af, (string)time()); else @unlink($af); $msg = $_POST['auto'] === '1' ? 'Neue Kurse werden jetzt automatisch als Schülerkurs zugelassen.' : 'Automatische Zulassung ausgeschaltet.'; }
        elseif (!empty($_POST['capture'])) { file_put_contents(lti_dir() . '/uebernahme.json', json_encode(['until' => time() + 600, 'by' => (int)$u['id']])); $msg = 'Übernahme ist 10 Minuten lang eingeschaltet: Jetzt im Kurs die Aktivität „probe (Test)“ öffnen.'; }
        elseif (!empty($_POST['del'])) { save_platforms(array_filter(platforms(), fn($x) => $x['client_id'] !== $_POST['del'])); $msg = 'Plattform entfernt.'; }
        elseif ($new['iss'] === '' || $new['client_id'] === '' || !preg_match('~^https://~', $new['jwks']) || !preg_match('~^https://~', $new['auth'])) $msg = 'Bitte Plattform-ID, Client-ID, Schlüssel-URL und Authentifizierungs-URL (https) angeben.';
        else { $P = array_filter(platforms(), fn($x) => !($x['iss'] === $new['iss'] && $x['client_id'] === $new['client_id'])); $P[] = $new; save_platforms($P);
            try { $n = count(platform_keys($new, true)['keys']); $msg = "Gespeichert. Schlüssel der Plattform abgerufen ($n). Jetzt im Kurs die Aktivität öffnen."; } catch (Throwable $e) { $msg = 'Gespeichert, aber: ' . $e->getMessage(); } }
    }
    $b = base_url(); tool_key();
    $cp = fn($label, $v) => '<label>' . h($label) . '</label><input readonly value="' . h($v) . '" onclick="this.select()">';
    $in = fn($k, $label, $hint = '') => '<label for="' . $k . '">' . h($label) . '</label><input id="' . $k . '" name="' . $k . '" autocomplete="off">' . ($hint ? "<small>$hint</small>" : '');
    $list = implode('', array_map(fn($x) => '<tr><td>' . h($x['name']) . '<br><small>' . h($x['iss']) . '</small></td><td><code>' . h($x['client_id']) . '</code><br><small>Deployment ' . h($x['deployment'] ?: '–') . '</small></td><td><form method="post" style="margin-bottom:8px"><input type="hidden" name="csrf" value="' . h($_SESSION['lti_csrf']) . '"><input type="hidden" name="cid" value="' . h($x['client_id']) . '"><input type="hidden" name="mode" value="' . (($x['mode'] ?? 'aktiv') === 'aktiv' ? 'test' : 'aktiv') . '"><b>' . (($x['mode'] ?? 'aktiv') === 'aktiv' ? 'aktiv' : 'Probelauf') . '</b><br><button style="margin:4px 0 0;padding:6px 10px">' . (($x['mode'] ?? 'aktiv') === 'aktiv' ? 'auf Probelauf stellen' : 'aktiv schalten') . '</button></form><form method="post" style="margin-bottom:8px"><input type="hidden" name="csrf" value="' . h($_SESSION['lti_csrf']) . '"><input type="hidden" name="cid" value="' . h($x['client_id']) . '"><input type="hidden" name="kind" value="' . (($x['kind'] ?? 'schueler') === 'kollegium' ? 'schueler' : 'kollegium') . '"><b>' . (($x['kind'] ?? 'schueler') === 'kollegium' ? 'Kurs „probe Kollegium“ (Lehrkräfte)' : 'Kurs für Schüler') . '</b><br><button style="margin:4px 0 0;padding:6px 10px">' . (($x['kind'] ?? 'schueler') === 'kollegium' ? 'als Schülerkurs nutzen' : 'als Kollegiumskurs nutzen') . '</button></form><form method="post"><input type="hidden" name="csrf" value="' . h($_SESSION['lti_csrf']) . '"><input type="hidden" name="del" value="' . h($x['client_id']) . '"><button style="background:#d0302f;margin:0;padding:6px 10px">Entfernen</button></form></td></tr>', platforms()));
    page('LTI einrichten', '<h1>probe · LTI einrichten (Probelauf)</h1>' . ($msg ? '<p class="box"><b>' . h($msg) . '</b></p>' : '')
        . '<div class="box"><h2>1 · In Moodle eintragen</h2><p>Im ByCS-Kurs: <b>Mehr → LTI-Tools → Tool hinzufügen</b> (manuell konfigurieren). Diese Werte übernehmen:</p>'
        . $cp('Tool-Name', 'probe (Test)') . $cp('Tool-URL', "$b?a=launch") . $cp('LTI-Version', 'LTI 1.3')
        . $cp('Typ des öffentlichen Schlüssels', 'Keyset-URL') . $cp('Public keyset (Keyset-URL)', "$b?a=jwks")
        . $cp('Login-URL (Initiate login URL)', "$b?a=login") . $cp('Weiterleitungs-URI (Redirection URI)', "$b?a=launch")
        . '<p><small>Außerdem: <b>Startcontainer: Neues Fenster</b> · Datenschutz: <b>Name, E-Mail und Benutzernamen nie</b> an das Tool senden · Bewertungen: nein.</small></p></div>'
        . '<div class="box"><h2>2 · Plattform übernehmen</h2><p>Moodle zeigt die Konfigurationsdetails nicht überall an. Einfacher: Knopf antippen und <b>innerhalb von 10 Minuten</b> im Kurs die Aktivität „probe (Test)“ öffnen. probe übernimmt Plattform-ID, Client-ID und Deployment-ID aus diesem einen Start, danach ist die Übernahme wieder aus.</p>'
        . (($cap = @json_decode((string)@file_get_contents(lti_dir() . '/uebernahme.json'), true)) && (int)$cap['until'] >= time() ? '<p class="ok">Übernahme läuft noch bis ' . date('H:i', (int)$cap['until']) . ' Uhr.</p>' : '')
        . '<form method="post"><input type="hidden" name="csrf" value="' . h($_SESSION['lti_csrf']) . '"><input type="hidden" name="capture" value="1"><button>Plattform beim nächsten Start übernehmen</button></form>'
        . '<details style="margin-top:12px"><summary>… oder Daten von Moodle von Hand eintragen</summary>'
        . '<form method="post"><input type="hidden" name="csrf" value="' . h($_SESSION['lti_csrf']) . '">'
        . $in('name', 'Bezeichnung', 'z. B. „ByCS Informatik 9“') . $in('iss', 'Plattform-ID', 'z. B. https://lernplattform.mebis.bycs.de') . $in('client_id', 'Client-ID') . $in('deployment', 'Deployment-ID')
        . $in('jwks', 'Public keyset URL', 'endet meist auf /mod/lti/certs.php') . $in('auth', 'Authentifizierungs-URL (Authentication request URL)', 'endet meist auf /mod/lti/auth.php') . $in('token', 'Access token URL', 'für den Probelauf nicht nötig')
        . '<button>Speichern</button></form></details></div>'
        . '<div class="box"><h2>3 · Weitere Kurse automatisch zulassen</h2><p>Wird ein Kurs mit probe-Aktivität in ByCS wiederhergestellt oder kopiert (z. B. „ByCS-Kurs aus probe erzeugen“), vergibt ByCS eine <b>neue Client-ID</b>. Eingeschaltet lässt probe solche Kurse einer schon eingetragenen Plattform beim ersten Start automatisch zu – <b>immer als Schülerkurs</b>, nie als Kollegiumskurs. Die Signatur von ByCS wird weiter geprüft.</p>'
        . '<p>Status: ' . (auto_on() ? '<b class="ok">eingeschaltet</b>' : '<b>ausgeschaltet</b>') . '</p>'
        . '<form method="post"><input type="hidden" name="csrf" value="' . h($_SESSION['lti_csrf']) . '"><input type="hidden" name="auto" value="' . (auto_on() ? '0' : '1') . '"><button>' . (auto_on() ? 'Ausschalten' : 'Einschalten') . '</button></form></div>'
        . ($list ? '<div class="box"><h2>Eingetragene Plattformen</h2><table>' . $list . '</table></div>' : '')
        . '<div class="box"><h2>3 · Betrieb</h2><p><b>aktiv:</b> Lehrkräfte landen auf der probe-Anmeldung, Schüler in pathfinder. Beim ersten Mal scannen sie den QR-Code ihres Unterrichts; danach erkennt probe sie beim Scannen wieder (gleicher Platz, keine Zuordnung). <b>Probelauf:</b> zeigt nur an, was ByCS schickt, speichert nichts.</p><p><b>Kurs „probe Kollegium“</b> (nur Gruppe „Lehrkräfte“, in ByCS mit der Rolle Schüler): Jeder Start gilt als Lehrkraft – bekannte Konten landen auf der Anmeldung mit vorausgefülltem Kürzel, neue können sich ein Konto anlegen (sofort nutzbar; im Admin-Bereich als „über ByCS“ markiert).</p></div>');
}

page('probe · LTI', '<h1>probe · LTI</h1><p>Probelauf. Einrichten: <a href="?a=setup">lti.php?a=setup</a> (Admin).</p>');
