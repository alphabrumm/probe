// probe – Test: Zugriffsrechte. Eine fremde Lehrkraft ruft jede Aktion mit den Nummern eines anderen Kontos auf.
// Nichts vom anderen Konto darf sich ändern, und nichts davon darf in einer Antwort stehen. Neue Aktionen sind von selbst dabei.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { starte, WURZEL } from './lib/umgebung.mjs';
import * as T from './lib/konto.mjs';
import { bestand } from './lib/bestand.mjs';

const src = readFileSync(join(WURZEL, 'api.php'), 'utf8'), teile = src.split(/^(?=case '[a-z])/m).slice(1);
const AKTIONEN = teile.map(t => ({ a: t.match(/^case '([a-z0-9_]+)'/)[1], ops: [...new Set([...t.matchAll(/\$op === '([a-z_0-9]+)'|\['op'\] \?\? ''\) === '([a-z_0-9]+)'|\['mode'\] \?\? ''\) === '([a-z_0-9]+)'/g)].map(m => m[1] || m[2] || m[3]))] }));
const FELDER = [...new Set([...src.matchAll(/\$in\['([a-z_0-9]+)'\]|(?:str|blob)\(\$in, '([a-z_0-9]+)'/g)].map(m => m[1] || m[2]))].filter(f => !['a', 'op'].includes(f));
// Tabellen, die sich beim Zugreifen ändern dürfen (Zähler, Sitzungen)
const EGAL = /^(login_fails|join_fails|settings)/;
// gewollt für Kolleg:innen sichtbar oder änderbar: gemeinsame Lernpläne (SOL)
const GEWOLLT = new Set(['sol_list', 'sol_get', 'sol_join', 'sol_tasks', 'sol_vertretung', 'sol_key', 'sol_key_init']);
let U, A, L, F, B;
before(async () => { U = await starte(); A = await T.admin(U); L = await T.lehrkraft(A, 'Brm'); B = await bestand(L); F = await T.lehrkraft(A, 'Fre'); });
after(() => U?.stop());

const abbild = () => new Map([...U.abbild()].filter(([k, z]) => !EGAL.test(k) && (!k.startsWith('users#') || z.id === L.user.id) && ![z.user_id, z.owner_id].includes(F.user.id)) // eigene Zeilen der fremden Lehrkraft zählen nicht
 .map(([k, z]) => [k, JSON.stringify(z)]));
/** alle Aktionen als S mit den Nummern 1…3; → Verstöße */
async function fremd(S, wer) {
  const out = []; let vor = abbild();
  const geheim = [...vor.values()].flatMap(z => Object.values(JSON.parse(z))).filter(x => typeof x === 'string' && x.length > 80 && !x.startsWith('MFkw'));
  for (const { a, ops } of AKTIONEN) {
    if (/^(logout|setup_admin|demo_start)$/.test(a)) continue; const vorher = out.length;
    for (const op of ops.length ? ops : ['']) for (const n of [1, 2, 3]) {
      const d = { op }; for (const f of FELDER) d[f] = /_enc$|^enc$|^key$/.test(f) ? '{"x":1}' : /^(ids|pids|units)$/.test(f) ? [1, 2, 3] : /^(title|titel|name|klasse|text)$/.test(f) ? 'FREMD' : f === 'to' ? 'beendet' : f === 'datum' ? T.heute() : f === 'v' ? 1 : n;
      const r = await S.roh(a, d); if (r.status < 400 && !GEWOLLT.has(a) && geheim.some(g => r.text.includes(JSON.stringify(g).slice(1, -1)))) out.push(`${wer}: ${a}${op ? '/' + op : ''} liefert Daten des anderen Kontos`);
      if (r.status >= 400) continue; const nach = abbild();
      for (const [k, z] of vor) if (nach.get(k) !== z && !GEWOLLT.has(a)) out.push(`${wer}: ${a}${op ? '/' + op : ''} (${n}) ${nach.has(k) ? 'ändert' : 'löscht'} ${k}`);
      vor = new Map([...vor.keys()].filter(k => nach.has(k)).map(k => [k, nach.get(k)]));
    }
    if (out.length > vorher && process.env.PROBE_LAUT) console.error(out.slice(vorher));
  }
  return [...new Set(out)];
}
test('fremde Lehrkraft: kein Zugriff auf Kurse, Prüfungen, Coachings, Notizen …', async () => { assert.ok(B.exam && AKTIONEN.length > 200); assert.deepEqual(await fremd(F, 'Lehrkraft'), []); });
test('ohne Anmeldung: nichts davon erreichbar', async () => { assert.deepEqual(await fremd(new T.Sitzung(U.url), 'ohne Anmeldung'), []); });
test('Gegenprobe: mit dem eigenen Konto schlägt dieselbe Prüfung an', async () => { const f = await fremd(L, 'eigenes Konto'); assert.ok(f.length > 20 && f.some(x => /liefert Daten/.test(x)), `nur ${f.length} Treffer – die Prüfung ist stumpf geworden`); });
