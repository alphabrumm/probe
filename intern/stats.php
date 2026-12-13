<?php
// probe – Betriebsstatistik (Admin → Statistik): Anfragen, Fehler, Antwortzeiten, Geräte, Prüfungen und Kurse je Tag.
// Gezählt wird nebenbei in jeder Anfrage an api.php – ohne SQLite (eine kleine Binärdatei je Tag in data/statistik/, Sperre per flock),
// damit die Statistik selbst unter Last keine Datenbank-Sperren erzeugt. Kosten je Anfrage: Datei öffnen, ~24 Byte lesen/schreiben.
// Datenschutz: keine Kennungen auf dem Server. Geräte setzen nur ein Bit in einem Bitmuster (Index = HMAC mit Tages-Schlüssel), aus dem sich
// die Anzahl schätzen lässt (Linear Counting); Prüfungen und Kurse ebenfalls nur als Bit (Anzahl verschiedener je Tag).
// Fehler, die den Server nie erreichen (508 des Hosters, Abbrüche), melden die Geräte mit der nächsten Anfrage (Kopfzeile X-Probe-NF).

declare(strict_types=1);

const ST_MIN = 6;                       // je Minute: Anfragen, Serverfehler (5xx), vom Gerät gemeldete Ausfälle, Summe ms, Lasttest-Anfragen, Lasttest-Fehler
const ST_MINB = 1440 * ST_MIN * 4;       // 34.560 Byte
const ST_HBITS = 8192;                   // Geräte je Stunde (alle Arten)
const ST_HOFF = ST_MINB;
const ST_DBITS = 65536;                  // Geräte je Tag und Art
const ST_DOFF = ST_HOFF + 24 * ST_HBITS / 8;
const ST_ARTEN = ['p' => 0, 'u' => 1, 'l' => 2]; // Prüfling, pathfinder, Lehrkraft
const ST_IBITS = 8192;                   // Prüfungen bzw. Kurse (Kennung modulo)
const ST_IOFF = ST_DOFF + 3 * ST_DBITS / 8;
const ST_IDS = ['ex' => 0, 'kl' => 1];
const ST_SIZE = ST_IOFF + 2 * ST_IBITS / 8; // 85.760 Byte je Tag
const ST_KEEP = 60;                      // Tage mit Detaildaten; danach nur die Tageszeile in tage.json

$GLOBALS['STAT'] = ['dev' => [], 'ids' => [], 'lt' => false, 'nf' => 0];

function stat_dev(string $art, string $key): void { if (isset(ST_ARTEN[$art]) && $key !== '') $GLOBALS['STAT']['dev'][$art . '|' . $key] = 1; }
function stat_id(string $kind, int $id): void { if (isset(ST_IDS[$kind]) && $id > 0) $GLOBALS['STAT']['ids'][$kind . '|' . $id] = 1; }
function stat_dir(): string { $d = data_dir() . '/statistik'; if (!is_dir($d)) @mkdir($d, 0770, true); return $d; }
function stat_now(): DateTime { return new DateTime('now', new DateTimeZone('Europe/Berlin')); }

/** am Ende jeder Anfrage (register_shutdown_function): nie einen Fehler nach außen geben */
function stat_flush(): void {
    try {
        $S = $GLOBALS['STAT']; $now = stat_now(); $day = $now->format('Y-m-d');
        $min = (int)$now->format('G') * 60 + (int)$now->format('i'); $hr = (int)$now->format('G');
        $code = (int)http_response_code(); $e = error_get_last();
        $err = ($code >= 500 || ($e && in_array($e['type'], [E_ERROR, E_CORE_ERROR, E_COMPILE_ERROR], true))) ? 1 : 0;
        $ms = (int)min(600000, round((microtime(true) - (float)($_SERVER['REQUEST_TIME_FLOAT'] ?? microtime(true))) * 1000));
        $h = @fopen(stat_dir() . "/$day.bin", 'c+b'); if (!$h) return;
        if (!flock($h, LOCK_EX)) { fclose($h); return; }
        if ((fstat($h)['size'] ?? 0) < ST_SIZE) ftruncate($h, ST_SIZE);
        $o = $min * ST_MIN * 4; fseek($h, $o); $r = unpack('V6', (string)fread($h, ST_MIN * 4)) ?: array_fill(1, 6, 0);
        if ($S['lt']) { $r[5]++; $r[6] += $err + $S['nf']; }
        else { $r[1]++; $r[2] += $err; $r[3] += $S['nf']; $r[4] += $ms; }
        fseek($h, $o); fwrite($h, pack('V6', ...array_values($r)));
        if (!$S['lt']) {
            $k = hash_hmac('sha256', $day, server_secret() . '|statistik', true); // Tages-Schlüssel: Bits verschiedener Tage lassen sich nicht verknüpfen
            foreach (array_keys($S['dev']) as $x) {
                [$art, $key] = explode('|', $x, 2); $v = unpack('N', hash_hmac('sha256', $key, $k, true))[1];
                stat_bit($h, ST_DOFF + ST_ARTEN[$art] * ST_DBITS / 8, $v % ST_DBITS);
                stat_bit($h, ST_HOFF + $hr * ST_HBITS / 8, $v % ST_HBITS);
            }
            foreach (array_keys($S['ids']) as $x) { [$kind, $id] = explode('|', $x, 2); stat_bit($h, ST_IOFF + ST_IDS[$kind] * ST_IBITS / 8, (int)$id % ST_IBITS); }
        }
        fflush($h); flock($h, LOCK_UN); fclose($h);
    } catch (Throwable $e) { }
}
function stat_bit($h, int $off, int $bit): void {
    $p = $off + ($bit >> 3); $m = 1 << ($bit & 7); fseek($h, $p); $b = ord((string)fread($h, 1));
    if (!($b & $m)) { fseek($h, $p); fwrite($h, chr($b | $m)); }
}

/* ---------- Auswertung ---------- */
function stat_pop(string $s): int { static $T = null; if ($T === null) { $T = []; for ($i = 0; $i < 256; $i++) $T[$i] = substr_count(decbin($i), '1'); }
    $n = 0; foreach (count_chars($s, 1) as $byte => $c) $n += $T[$byte] * $c; return $n; }
/** Linear Counting: aus dem Anteil leerer Bits die Anzahl schätzen (bis etwa zur Hälfte der Bits recht genau) */
function stat_lc(string $s, int $m): int { $z = $m - stat_pop($s); if ($z <= 0) return $m * 4; return (int)round(-$m * log($z / $m)); }

/** ein Tag aus seiner Datei: Summen, Spitzen, Geräte; mit $detail auch der Verlauf in 5-Minuten-Schritten und die Geräte je Stunde */
function stat_day(string $day, bool $detail = false): ?array {
    $f = stat_dir() . "/$day.bin"; if (!is_file($f)) return null;
    $b = (string)file_get_contents($f); if (strlen($b) < ST_SIZE) $b = str_pad($b, ST_SIZE, "\0");
    $M = array_values(unpack('V*', substr($b, 0, ST_MINB)));
    $t = ['req' => 0, 'err' => 0, 'nf' => 0, 'ms' => 0, 'lt_req' => 0, 'lt_err' => 0]; $peak = 0; $peakAt = null; $ltPeak = 0; $aktiv = 0;
    for ($i = 0; $i < 1440; $i++) {
        [$q, $e, $n, $ms, $lq, $le] = array_slice($M, $i * ST_MIN, ST_MIN);
        $t['req'] += $q; $t['err'] += $e; $t['nf'] += $n; $t['ms'] += $ms; $t['lt_req'] += $lq; $t['lt_err'] += $le;
        if ($q > $peak) { $peak = $q; $peakAt = sprintf('%02d:%02d', intdiv($i, 60), $i % 60); }
        if ($q + $lq > $ltPeak) $ltPeak = $q + $lq; if ($q) $aktiv++;
    }
    $dev = []; foreach (ST_ARTEN as $a => $j) $dev[$a] = stat_lc(substr($b, ST_DOFF + $j * ST_DBITS / 8, ST_DBITS / 8), ST_DBITS);
    $hours = []; for ($h = 0; $h < 24; $h++) $hours[] = stat_lc(substr($b, ST_HOFF + $h * ST_HBITS / 8, ST_HBITS / 8), ST_HBITS);
    $row = ['tag' => $day, 'req' => $t['req'], 'err' => $t['err'], 'nf' => $t['nf'], 'ms' => $t['req'] ? (int)round($t['ms'] / $t['req']) : 0,
        'spitze' => $peak, 'spitze_um' => $peakAt, 'spitze_lt' => $ltPeak, 'lt_req' => $t['lt_req'], 'lt_err' => $t['lt_err'], 'minuten' => $aktiv,
        'geraete' => $dev, 'geraete_h' => max($hours), 'pruefungen' => stat_pop(substr($b, ST_IOFF, ST_IBITS / 8)),
        'kurse' => stat_pop(substr($b, ST_IOFF + ST_IBITS / 8, ST_IBITS / 8))];
    if ($detail) {
        $V = []; // je 5 Minuten: Anfragen, Spitze je Minute, Serverfehler, gemeldete Ausfälle, ms-Mittel, Lasttest-Anfragen, Lasttest-Fehler
        for ($s = 0; $s < 288; $s++) { $q = $e = $n = $ms = $lq = $le = $pk = 0;
            for ($i = $s * 5; $i < $s * 5 + 5; $i++) { $r = array_slice($M, $i * ST_MIN, ST_MIN); $q += $r[0]; $e += $r[1]; $n += $r[2]; $ms += $r[3]; $lq += $r[4]; $le += $r[5]; $pk = max($pk, $r[0] + $r[4]); }
            $V[] = [$q, $pk, $e, $n, $q ? (int)round($ms / $q) : 0, $lq, $le]; }
        $row['verlauf'] = $V; $row['stunden'] = $hours;
    }
    return $row;
}

/** Admin: Tageszeilen der letzten $n Tage (abgeschlossene Tage aus tage.json, heute frisch) und der Verlauf eines Tages */
function stat_report(int $n, string $tag): array {
    $dir = stat_dir(); $cf = "$dir/tage.json"; $C = is_file($cf) ? (json_decode((string)file_get_contents($cf), true) ?: []) : [];
    $heute = stat_now()->format('Y-m-d'); $neu = false; $rows = [];
    for ($i = $n - 1; $i >= 0; $i--) {
        $d = (new DateTime("$heute 12:00", new DateTimeZone('Europe/Berlin')))->modify("-$i days")->format('Y-m-d');
        if ($d !== $heute && isset($C[$d])) { $rows[] = $C[$d]; continue; }
        $r = stat_day($d); if ($r && $d !== $heute) { $C[$d] = $r; $neu = true; }
        $rows[] = $r ?: ['tag' => $d, 'leer' => true];
    }
    // Aufräumen: Detaildateien älter als ST_KEEP Tage (vorher in tage.json übernommen)
    $grenze = (new DateTime("$heute 12:00"))->modify('-' . ST_KEEP . ' days')->format('Y-m-d');
    foreach (glob("$dir/????-??-??.bin") ?: [] as $f) { $d = basename($f, '.bin');
        if ($d < $grenze) { if (!isset($C[$d]) && ($r = stat_day($d))) { $C[$d] = $r; $neu = true; } @unlink($f); } }
    if ($neu) { ksort($C); file_put_contents($cf, json_encode($C), LOCK_EX); }
    $D = preg_match('~^\d{4}-\d{2}-\d{2}$~', $tag) ? stat_day($tag, true) : null;
    $seit = $C ? array_key_first($C) : null; foreach (glob("$dir/????-??-??.bin") ?: [] as $f) { $d = basename($f, '.bin'); if (!$seit || $d < $seit) $seit = $d; }
    return ['tage' => $rows, 'detail' => $D, 'tag' => $tag, 'heute' => $heute, 'seit' => $seit, 'jetzt' => time()];
}
