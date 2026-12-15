// Prüft die feste Trennung der Inbox: In ein Päckchen darf nur ein Kopplungs-Code für einen Unterrichtskurs (kursPaket)
// oder – seit 14.12.2026 – der Hinweis auf eine freigegebene Auswertung (auswertungPaket: Titel, Datum, Ergebniscode, Ablauf)
// oder – seit 15.12.2026 – eine Textmitteilung einer Lehrkraft (mitteilungPaket: Kürzel, Text, Kennung, Zeitpunkt, Ablauf).
// Aufruf: node tools/test-inbox.mjs  (bricht mit Fehler ab, wenn die Regel verletzt ist)
import { readFileSync } from 'node:fs';
const src = f => readFileSync(new URL('../' + f, import.meta.url), 'utf8');
const ok = (c, m) => { if (!c) { console.error('✗ ' + m); process.exitCode = 1; } else console.log('✓ ' + m); };
const T = src('app/inbox.js'), P = src('app/unterricht-s.js');

// 1) Lehrkraft-Seite: nur zwei Importe, genau zwei Stellen versiegeln für ein Gerät – kursPaket() und auswertungPaket()
const imp = [...T.matchAll(/^import .* from '([^']+)';/gm)].map(m => m[1]).sort();
ok(JSON.stringify(imp) === JSON.stringify(['./klassen.js', './sol.js']), 'inbox.js importiert nur klassen.js und sol.js (nichts aus Prüfung, Coaching, Stammdaten-Pflege)');
ok(!/import\(/.test(T), 'inbox.js lädt nichts dynamisch nach');
const seals = [...T.matchAll(/K\.seal\(([^,]+),\s*([^;]+)/g)];
const dev = seals.filter(m => m[1].trim() !== 'S.keys.pub_key' && m[1].trim() !== 'H.S.keys.pub_key');
ok(dev.length === 3 && ['kursPaket', 'auswertungPaket', 'mitteilungPaket'].every(f => dev.some(m => m[2].trim().startsWith(f + '('))) && dev.every(m => /^(kursPaket|auswertungPaket|mitteilungPaket)\(/.test(m[2].trim())), 'genau drei Versiegelungen für ein Gerät: kursPaket(…), auswertungPaket(…) und mitteilungPaket(…)');
ok(!/sol_key|exam|coach|pruef|nta_enc|\.nta\b|sign_priv|draft|data_enc/i.test(T.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '').replace(/K\.newExamKey/g, 'K.newKey')), 'kein Prüfungs-, Coaching-, Stammdaten- oder Lehrkräfte-Schlüssel im Code der Inbox');

// 2) kursPaket: nur die erlaubten Felder, nur gültige Codes
const fn = T.match(/export function kursPaket[\s\S]*?\n}/)[0].replace('export ', '');
const kursPaket = new Function('KEY_RE', fn + '; return kursPaket;')(/^[A-Za-z0-9_-]{22}$/);
const good = kursPaket({ c: 7, s: 'a'.repeat(22), k: 'b'.repeat(22), v: 'Lena', n: 'Maier', geheim: 'x', priv: 'y' });
ok(JSON.stringify(Object.keys(good).sort()) === JSON.stringify(['c', 'k', 'n', 's', 't', 'v']) && good.t === 'kurs', 'kursPaket gibt nur t, c, s, k, v, n weiter');
for (const bad of [{ c: 0, s: 'a'.repeat(22), k: 'b'.repeat(22) }, { c: 7, s: 'kurz', k: 'b'.repeat(22) }, { c: 7, s: 'a'.repeat(22), k: '' }, { c: '7', s: 'a'.repeat(22), k: 'b'.repeat(22) }]) {
  let threw = false; try { kursPaket(bad); } catch (e) { threw = true; } ok(threw, 'kursPaket lehnt ab: ' + JSON.stringify(bad).slice(0, 50));
}

// 2b) auswertungPaket: nur Titel, Datum, Ergebniscode, Ablauf – keine Note, kein Name
const fa = T.match(/export function auswertungPaket[\s\S]*?\n}/)[0].replace('export ', '');
const RC_RE = /^[2-9A-HJKMNP-Z]{4}-[2-9A-HJKMNP-Z]{4}-[2-9A-HJKMNP-Z]{4}$/;
const auswertungPaket = new Function('RC_RE', fa + '; return auswertungPaket;')(RC_RE);
const ga = auswertungPaket({ c: 7, ti: 'Kurzarbeit Optik', d: '2026-12-15', rc: 'AB2C-DE3F-GH4J', bis: 1800000000, note: '1', v: 'Lena', n: 'Maier', k: 'x'.repeat(22), punkte: 19 });
ok(JSON.stringify(Object.keys(ga).sort()) === JSON.stringify(['bis', 'c', 'd', 'rc', 't', 'ti']) && ga.t === 'ausw', 'auswertungPaket gibt nur t, c, ti, d, rc, bis weiter (keine Note, kein Name, kein Schlüssel)');
for (const bad of [{ c: 7, rc: 'kein-code', bis: 1 }, { c: 0, rc: 'AB2C-DE3F-GH4J', bis: 1 }, { c: 7, rc: 'AB2C-DE3F-GH4J' }, { c: 7, rc: 'a'.repeat(22), bis: 1 }]) {
  let threw = false; try { auswertungPaket(bad); } catch (e) { threw = true; } ok(threw, 'auswertungPaket lehnt ab: ' + JSON.stringify(bad).slice(0, 50));
}

// 2c) mitteilungPaket: nur Kurs, Kürzel, Text (≤ 1000), Kennung, Zeitpunkt, Ablauf – kein Schlüssel, kein Name, keine Prüfungsdaten
const fm = T.match(/export function mitteilungPaket[\s\S]*?\n}/)[0].replace('export ', '');
const mitteilungPaket = new Function('MID_RE', fm + '; return mitteilungPaket;')(/^[0-9a-f]{16}$/);
const gm = mitteilungPaket({ c: 7, kz: 'Brm', tx: '  Bringt morgen das Geodreieck mit.  ', id: '0123456789abcdef', at: 1800000000, bis: 1802592000, k: 'x'.repeat(22), rc: 'AB2C-DE3F-GH4J', v: 'Lena', note: '1' });
ok(JSON.stringify(Object.keys(gm).sort()) === JSON.stringify(['at', 'bis', 'c', 'id', 'kz', 't', 'tx']) && gm.t === 'msg' && gm.tx === 'Bringt morgen das Geodreieck mit.', 'mitteilungPaket gibt nur t, c, kz, tx, id, at, bis weiter (kein Schlüssel, kein Code, kein Name)');
ok(mitteilungPaket({ c: 7, tx: 'x'.repeat(5000), id: '0123456789abcdef', at: 1, bis: 2 }).tx.length === 1000, 'mitteilungPaket kürzt den Text auf 1000 Zeichen');
for (const bad of [{ c: 7, tx: '', id: '0123456789abcdef', at: 1, bis: 2 }, { c: 7, tx: 'a', id: 'kurz', at: 1, bis: 2 }, { c: 0, tx: 'a', id: '0123456789abcdef', at: 1, bis: 2 }, { c: 7, tx: 'a', id: '0123456789abcdef', at: 5, bis: 2 }]) {
  let threw = false; try { mitteilungPaket(bad); } catch (e) { threw = true; } ok(threw, 'mitteilungPaket lehnt ab: ' + JSON.stringify(bad).slice(0, 50));
}
ok(/darfMitteilen\(H\)/.test(T.match(/export async function inboxMitteilung[\s\S]*?\n}/)[0]), 'Mitteilungen nur, wenn darfMitteilen (Admin oder Admin-Benachrichtigungen)');

// 3) pathfinder: nimmt nur t === 'kurs' an und löst nur wie einen persönlichen QR-Code ein
const run = P.match(/async function inboxRun[\s\S]*?\n}\n/)[0], pf = P.match(/const postFields = [\s\S]*?: null;\n/)?.[0] || '', mf = P.match(/const msgFields = [\s\S]*?: null;\n/)?.[0] || ''; // Briefkasten: postFields (Auswertung), msgFields (Mitteilung)
ok(/x\.t === 'kurs'/.test(run) && /postFields\(x\)/.test(run) && /msgFields\(x\)/.test(run) && /x\.t === 'ausw'/.test(pf) && /x\.t === 'msg'/.test(mf) && !/x\.t === '(?!kurs'|ausw'|msg')/.test(run + pf + mf), 'pathfinder nimmt nur t === "kurs", "ausw" (postFields) und "msg" (msgFields) an');
ok(JSON.stringify([...mf.split('? {')[1].matchAll(/\b([a-z]+):/g)].map(m => m[1])) === JSON.stringify(['c', 'kz', 'tx', 'id', 'at', 'bis']) && !/x\.k\b|x\.s\b|x\.rc\b/.test(mf), 'Mitteilung: pathfinder übernimmt nur Kurs, Kürzel, Text, Kennung, Zeitpunkt, Ablauf');
ok(/rc:[\s\S]*bis:/.test(pf) && JSON.stringify([...pf.split('? {')[1].matchAll(/\b([a-z]+):/g)].map(m => m[1])) === JSON.stringify(['c', 'ti', 'd', 'rc', 'bis']) && !/note|punkte|x\.v\b|x\.n\b|x\.k\b/.test(pf), 'Auswertung: pathfinder übernimmt nur Titel, Datum, Ergebniscode, Ablauf (Kurs-Nr. zur Anzeige)');
const calls = [...run.matchAll(/api\('([a-z_]+)'/g)].map(m => m[1]);
ok(calls.every(a => ['st_dev', 'st_dev_ack', 'ut_pair'].includes(a)), 'pathfinder ruft in der Inbox nur st_dev, st_dev_ack und ut_pair auf: ' + [...new Set(calls)].join(', '));
ok(!/exam|coach|pruef/i.test(run.replace(/\/\/.*$/gm, '')), 'kein Bezug zu Prüfung oder Coaching im Inbox-Code von pathfinder');
if (process.exitCode) console.error('\nTrennung der Inbox verletzt.'); else console.log('\nTrennung der Inbox in Ordnung.');
