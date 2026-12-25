// probe – Testumgebung: baut das echte Webspace-Paket (tools/paket.py), startet es mit dem PHP-Server und einem leeren Datenordner.
// Nichts davon berührt data/ oder config.local.php im Projekt. Jede Umgebung hat eigenen Port, eigenen Ordner, eigene Datenbank.
import { spawn, execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync, rmSync, existsSync, mkdirSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

export const WURZEL = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const freierPort = () => new Promise((ok, no) => { const s = createServer(); s.on('error', no); s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => ok(port)); }); });

/** Umgebung starten. { port, behalten, arbeiter } → { url, daten, sql(q, …werte), abbild(), fehler(), stop() } */
export async function starte({ port = 0, behalten = false, arbeiter = 6, config = {} } = {}) {
  if (!existsSync(join(WURZEL, 'vendor/pathfinder/core'))) throw new Error('Untermodul fehlt: git submodule update --init');
  const dir = mkdtempSync(join(tmpdir(), 'probe-test-')), web = join(dir, 'web'), daten = join(dir, 'daten'), log = join(dir, 'php.log');
  execFileSync('python3', [join(WURZEL, 'tools/paket.py'), web, 'test'], { stdio: 'pipe' });
  mkdirSync(daten); writeFileSync(log, '');
  const cfg = JSON.stringify({ data: daten, ...config });
  writeFileSync(join(web, 'config.local.php'), `<?php return json_decode(${JSON.stringify(cfg).replace(/\$/g, '\\$')}, true);\n`);
  port ||= await freierPort();
  const srv = spawn('php', ['-d', 'display_errors=0', '-d', 'log_errors=1', '-d', `error_log=${log}`, '-d', 'error_reporting=-1', '-d', 'post_max_size=64M', '-d', 'upload_max_filesize=64M', '-d', 'opcache.enable_cli=1',
    '-S', `127.0.0.1:${port}`, '-t', web, join(WURZEL, 'tests/lib/router.php')], { env: { ...process.env, PHP_CLI_SERVER_WORKERS: String(arbeiter) }, stdio: 'ignore', detached: true });
  const url = `http://localhost:${port}/`; // localhost gilt im Browser als sicherer Ursprung (WebCrypto)
  for (let i = 0; ; i++) { try { await fetch(url + 'manifest.webmanifest'); break; } catch (e) { if (i > 100) throw new Error('PHP-Server startet nicht'); await new Promise(r => setTimeout(r, 50)); } }
  let aus = false;
  const stop = () => { if (aus) return; aus = true; try { process.kill(-srv.pid); } catch (e) { } if (!behalten) rmSync(dir, { recursive: true, force: true }); };
  process.once('exit', stop);
  const DB = `$d=new PDO('sqlite:'.$argv[1],null,null,[PDO::ATTR_ERRMODE=>PDO::ERRMODE_EXCEPTION,PDO::ATTR_DEFAULT_FETCH_MODE=>PDO::FETCH_ASSOC]);$d->exec('PRAGMA busy_timeout=5000');`;
  /** direkt in die Testdatenbank schauen oder eine Lage herstellen (z. B. Zeit zurückdrehen) */
  const sql = (q, ...w) => JSON.parse(execFileSync('php', ['-r', `${DB}$s=$d->prepare($argv[2]);$s->execute(json_decode($argv[3],true));echo json_encode($s->columnCount()?$s->fetchAll():['n'=>$s->rowCount()],JSON_INVALID_UTF8_SUBSTITUTE);`, join(daten, 'probe.sqlite'), q, JSON.stringify(w)], { encoding: 'utf8', maxBuffer: 1 << 28 }));
  /** Abbild der ganzen Datenbank: Map „Tabelle#Schlüssel“ → Zeile (um zu prüfen, was sich durch eine Aktion geändert hat) */
  const abbild = () => new Map(Object.entries(JSON.parse(execFileSync('php', ['-r', `${DB}$o=[];foreach($d->query("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'")->fetchAll(PDO::FETCH_COLUMN) as $t){$pk=[];foreach($d->query("PRAGMA table_info($t)") as $c)if($c['pk'])$pk[]=$c['name'];foreach($d->query('SELECT '.($pk?'':'rowid AS _r, ')."* FROM $t") as $z)$o[$t.'#'.implode('|',array_map(fn($k)=>$z[$k],$pk?:['_r']))]=$z;}echo json_encode((object)$o,JSON_INVALID_UTF8_SUBSTITUTE);`, join(daten, 'probe.sqlite')], { encoding: 'utf8', maxBuffer: 1 << 28 }))));
  /** Zeilen aus dem PHP-Fehlerprotokoll (Warnungen, Ausnahmen) */
  const fehler = () => readFileSync(log, 'utf8').split('\n').filter(l => /PHP |probe( \(busy\))?: /.test(l));
  return { url, dir, web, daten, port, sql, abbild, fehler, stop };
}
