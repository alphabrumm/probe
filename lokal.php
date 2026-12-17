<?php
// probe – Kopie einer großen App beim Host (z. B. flowpad/) mit CORS ausliefern: lokal.php/flowpad/js/main.js → flowpad/js/main.js
// Prüfungen laden FlowPad aus probe/flowpad/ (das MDM gibt in Prüfungen nur die Domain von probe frei). Die App läuft abgeschottet
// (sandbox, Ursprung „null“) und darf Skripte, Schriften und JSON nur mit „Access-Control-Allow-Origin“ laden. Beim Hoster liefert
// nginx statische Dateien aber direkt aus, ohne die .htaccess – die Kopfzeile fehlt dann (nur HEAD-Anfragen gehen an Apache).
// Deshalb setzt der Deploy in flowpad/index.html <base href="../lokal.php/flowpad/">: die Seite selbst kommt weiter statisch,
// alles, was sie nachlädt, kommt über diese Datei. Nur Lesen, nur Dateien der Kopie, keine Sitzung, keine Datenbank.
declare(strict_types=1);

const LOKAL = ['flowpad']; // wie LOCAL_APPS in api.php
const TYPEN = ['html' => 'text/html; charset=utf-8', 'js' => 'text/javascript; charset=utf-8', 'mjs' => 'text/javascript; charset=utf-8', 'css' => 'text/css; charset=utf-8',
  'json' => 'application/json; charset=utf-8', 'webmanifest' => 'application/manifest+json', 'svg' => 'image/svg+xml', 'png' => 'image/png', 'jpg' => 'image/jpeg', 'jpeg' => 'image/jpeg',
  'gif' => 'image/gif', 'webp' => 'image/webp', 'ico' => 'image/x-icon', 'ttf' => 'font/ttf', 'otf' => 'font/otf', 'woff' => 'font/woff', 'woff2' => 'font/woff2', 'txt' => 'text/plain; charset=utf-8',
  'wasm' => 'application/wasm', 'mp3' => 'audio/mpeg', 'wav' => 'audio/wav'];

header('Access-Control-Allow-Origin: *'); // auch bei Fehlern und 304, sonst meldet der Browser nur „CORS“
header('X-Content-Type-Options: nosniff');
$nein = function (int $code, string $t) { http_response_code($code); header('Content-Type: text/plain; charset=utf-8'); header('Cache-Control: no-store'); echo $t; exit; };
if (!in_array($_SERVER['REQUEST_METHOD'] ?? 'GET', ['GET', 'HEAD'], true)) $nein(405, 'Nur GET');

$pfad = (string)($_SERVER['PATH_INFO'] ?? '');
if ($pfad === '' && isset($_SERVER['REQUEST_URI'], $_SERVER['SCRIPT_NAME'])) { // manche Server setzen PATH_INFO nicht
  $u = rawurldecode((string)parse_url((string)$_SERVER['REQUEST_URI'], PHP_URL_PATH)); $s = (string)$_SERVER['SCRIPT_NAME'];
  if (str_starts_with($u, $s)) $pfad = substr($u, strlen($s));
}
$teile = array_values(array_filter(explode('/', $pfad), fn($x) => $x !== ''));
if (!$teile || !in_array($teile[0], LOKAL, true)) $nein(404, 'Unbekannt');
foreach ($teile as $t) if ($t === '..' || $t[0] === '.' || preg_match('/[\x00-\x1f\\\\]/', $t)) $nein(404, 'Unbekannt'); // keine versteckten Dateien, kein Ausbruch
if (str_ends_with($pfad, '/') || count($teile) === 1) $teile[] = 'index.html';

$wurzel = realpath(__DIR__ . '/' . $teile[0]);
$datei = realpath(__DIR__ . '/' . implode('/', $teile));
if ($wurzel === false || $datei === false || !is_file($datei) || !str_starts_with($datei, $wurzel . DIRECTORY_SEPARATOR)) $nein(404, 'Nicht gefunden');
$endung = strtolower(pathinfo($datei, PATHINFO_EXTENSION));
if (!isset(TYPEN[$endung])) $nein(404, 'Nicht gefunden'); // nur bekannte Arten, nie .php oder .htaccess

$zeit = (int)filemtime($datei); $groesse = (int)filesize($datei);
$etag = '"' . dechex($zeit) . '-' . dechex($groesse) . '"';
header('Content-Type: ' . TYPEN[$endung]);
header('Cache-Control: no-cache'); // wie die übrigen Dateien von probe: immer nachfragen, sonst mischt Safari alte und neue Fassungen
header('ETag: ' . $etag);
header('Last-Modified: ' . gmdate('D, d M Y H:i:s', $zeit) . ' GMT');
$inm = trim((string)($_SERVER['HTTP_IF_NONE_MATCH'] ?? ''));
if ($inm !== '' ? in_array($etag, array_map('trim', explode(',', $inm)), true) : (($ims = strtotime((string)($_SERVER['HTTP_IF_MODIFIED_SINCE'] ?? ''))) !== false && $ims >= $zeit)) { http_response_code(304); exit; }
header('Content-Length: ' . $groesse);
if (($_SERVER['REQUEST_METHOD'] ?? 'GET') === 'HEAD') exit;
readfile($datei);
