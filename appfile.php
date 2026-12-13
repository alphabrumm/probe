<?php
// probe – eingebaute probe-App als Datei ausliefern: die von einem Admin geänderte Fassung (papp_override), sonst die mitgelieferte aus apps/.
// Lernpfade, Einheiten und Prüfungen verweisen auf appfile.php?id=… statt die App (bis zu 12 MB) mitzuschleppen; mountApp holt sie per fetch
// und setzt sie abgeschottet in den Rahmen. Direkt im Browser geöffnet läuft sie dank „CSP: sandbox“ ohne Zugriff auf probe.
declare(strict_types=1);
require __DIR__ . '/intern/db.php';

const PAPP_FILES = ['zellaufbau' => 'apps/zellaufbau.html', 'textwerkstatt' => 'apps/textwerkstatt.html', 'quellenwerkbank' => 'apps/quellenwerkbank.html',
    'skillbox' => 'apps/skillbox.html', 'sprachwerkstatt' => 'apps/sprachwerkstatt.html', 'podcaststudio' => 'apps/podcaststudio.html', 'samplepad' => 'apps/samplepad.html', 'chemietoolbox' => 'apps/chemietoolbox.html', 'textefolien' => 'apps/textefolien.html', 'rechenweg' => 'apps/rechenweg.html', 'inspectormusic' => 'apps/inspector-music.html', 'farbenlehre' => 'apps/farbenlehre.html', 'stromkreislabor' => 'apps/stromkreislabor.html', 'experiment' => 'apps/experiment.html'];

header('X-Content-Type-Options: nosniff');
header('Content-Security-Policy: sandbox allow-scripts');
$id = (string)($_GET['id'] ?? '');
if (!isset(PAPP_FILES[$id])) { http_response_code(404); header('Content-Type: text/plain; charset=utf-8'); echo 'App unbekannt'; exit; }
$html = null;
try { $st = db()->prepare("SELECT html FROM papp_override WHERE app_id = ? AND kind = 'file'"); $st->execute([$id]); $html = $st->fetchColumn() ?: null; } catch (Throwable $e) { }
if ($html === null) $html = (string)@file_get_contents(__DIR__ . '/' . PAPP_FILES[$id]);
if ($html === '') { http_response_code(404); header('Content-Type: text/plain; charset=utf-8'); echo 'App fehlt'; exit; }
$etag = '"' . substr(hash('sha256', $html), 0, 20) . '"';
header('Content-Type: text/html; charset=utf-8');
header('Cache-Control: no-cache');
header('ETag: ' . $etag);
if (trim((string)($_SERVER['HTTP_IF_NONE_MATCH'] ?? '')) === $etag) { http_response_code(304); exit; }
echo $html;
