// Prüft die feste Trennung der Inbox: In ein Päckchen darf nur ein Kopplungs-Code für einen Unterrichtskurs.
// Aufruf: node tools/test-inbox.mjs  (bricht mit Fehler ab, wenn die Regel verletzt ist)
import { readFileSync } from 'node:fs';
const src = f => readFileSync(new URL('../' + f, import.meta.url), 'utf8');
const ok = (c, m) => { if (!c) { console.error('✗ ' + m); process.exitCode = 1; } else console.log('✓ ' + m); };
const T = src('app/inbox.js'), P = src('app/unterricht-s.js');

// 1) Lehrkraft-Seite: nur zwei Importe, genau eine Stelle versiegelt für ein Gerät – und nur kursPaket()
const imp = [...T.matchAll(/^import .* from '([^']+)';/gm)].map(m => m[1]).sort();
ok(JSON.stringify(imp) === JSON.stringify(['./klassen.js', './sol.js']), 'inbox.js importiert nur klassen.js und sol.js (nichts aus Prüfung, Coaching, Stammdaten-Pflege)');
ok(!/import\(/.test(T), 'inbox.js lädt nichts dynamisch nach');
const seals = [...T.matchAll(/K\.seal\(([^,]+),\s*([^;]+)/g)];
const dev = seals.filter(m => m[1].trim() !== 'S.keys.pub_key' && m[1].trim() !== 'H.S.keys.pub_key');
ok(dev.length === 1 && /^kursPaket\(/.test(dev[0][2].trim()), 'genau eine Versiegelung für ein Gerät, und zwar kursPaket(…)');
ok(!/sol_key|exam|coach|pruef|nta_enc|\.nta\b|sign_priv|draft|data_enc/i.test(T.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '').replace(/K\.newExamKey/g, 'K.newKey')), 'kein Prüfungs-, Coaching-, Stammdaten- oder Lehrkräfte-Schlüssel im Code der Inbox');

// 2) kursPaket: nur die erlaubten Felder, nur gültige Codes
const fn = T.match(/export function kursPaket[\s\S]*?\n}/)[0].replace('export ', '');
const kursPaket = new Function('KEY_RE', fn + '; return kursPaket;')(/^[A-Za-z0-9_-]{22}$/);
const good = kursPaket({ c: 7, s: 'a'.repeat(22), k: 'b'.repeat(22), v: 'Lena', n: 'Maier', geheim: 'x', priv: 'y' });
ok(JSON.stringify(Object.keys(good).sort()) === JSON.stringify(['c', 'k', 'n', 's', 't', 'v']) && good.t === 'kurs', 'kursPaket gibt nur t, c, s, k, v, n weiter');
for (const bad of [{ c: 0, s: 'a'.repeat(22), k: 'b'.repeat(22) }, { c: 7, s: 'kurz', k: 'b'.repeat(22) }, { c: 7, s: 'a'.repeat(22), k: '' }, { c: '7', s: 'a'.repeat(22), k: 'b'.repeat(22) }]) {
  let threw = false; try { kursPaket(bad); } catch (e) { threw = true; } ok(threw, 'kursPaket lehnt ab: ' + JSON.stringify(bad).slice(0, 50));
}

// 3) pathfinder: nimmt nur t === 'kurs' an und löst nur wie einen persönlichen QR-Code ein
const run = P.match(/async function inboxRun[\s\S]*?\n}\n/)[0];
ok(/x\.t === 'kurs'/.test(run), 'pathfinder verwirft alles außer t === "kurs"');
const calls = [...run.matchAll(/api\('([a-z_]+)'/g)].map(m => m[1]);
ok(calls.every(a => ['st_dev', 'st_dev_ack', 'ut_pair'].includes(a)), 'pathfinder ruft in der Inbox nur st_dev, st_dev_ack und ut_pair auf: ' + [...new Set(calls)].join(', '));
ok(!/exam|coach|pruef/i.test(run.replace(/\/\/.*$/gm, '')), 'kein Bezug zu Prüfung oder Coaching im Inbox-Code von pathfinder');
if (process.exitCode) console.error('\nTrennung der Inbox verletzt.'); else console.log('\nTrennung der Inbox in Ordnung.');
