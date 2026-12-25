<?php
// probe – Testumgebung: Router für den eingebauten PHP-Server (php -S). Bildet die Regeln der .htaccess nach (gesperrte Ordner und Dateien,
// Kopfzeilen, kein Verzeichnis-Listing), damit Tests dasselbe sehen wie auf dem Webspace. Nur für lokale Tests, kommt nie ins Paket.
$p = rawurldecode((string)parse_url($_SERVER['REQUEST_URI'], PHP_URL_PATH));
$weg = function (int $code) { http_response_code($code); header('Content-Type: text/plain; charset=utf-8'); echo $code === 403 ? 'Gesperrt' : 'Nicht gefunden'; };
if (preg_match('~^/(.*/)?(data|intern|lib|tools|\.github)/~', $p)) { $weg(404); return true; }
if (preg_match('~/(config\.local\.php|config\.deploy\.php|\.git[^/]*|\.ht[^/]*|\.deploy-stand\.json|README\.md)$~', $p)) { $weg(403); return true; }
$root = $_SERVER['DOCUMENT_ROOT'];
if (preg_match('~^/([a-z]+\.php)(/.*)?$~', $p, $m) && is_file("$root/$m[1]")) return false; // PHP-Seiten (auch lokal.php/flowpad/…)
$f = realpath($root . ($p === '/' ? '/index.html' : $p));
if ($f !== false && is_dir($f) && is_file("$f/index.html")) { if (!str_ends_with($p, '/')) { header("Location: $p/", true, 301); return true; } $f .= '/index.html'; }
if ($f === false || !is_file($f) || !str_starts_with($f, realpath($root) . '/')) { $weg(404); return true; }
$typ = ['html' => 'text/html; charset=utf-8', 'js' => 'text/javascript; charset=utf-8', 'css' => 'text/css; charset=utf-8', 'json' => 'application/json', 'webmanifest' => 'application/manifest+json', 'svg' => 'image/svg+xml',
    'png' => 'image/png', 'gif' => 'image/gif', 'jpg' => 'image/jpeg', 'woff2' => 'font/woff2', 'woff' => 'font/woff', 'ttf' => 'font/ttf', 'txt' => 'text/plain; charset=utf-8', 'wasm' => 'application/wasm'];
header('Content-Type: ' . ($typ[strtolower(pathinfo($f, PATHINFO_EXTENSION))] ?? 'application/octet-stream'));
header('X-Content-Type-Options: nosniff'); header('Referrer-Policy: same-origin'); header('X-Frame-Options: SAMEORIGIN'); header('Cache-Control: no-cache');
header('Content-Length: ' . filesize($f));
readfile($f);
return true;
