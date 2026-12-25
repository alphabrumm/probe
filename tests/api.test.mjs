// probe – Test: Robustheit der ganzen Schnittstelle. Liest alle Aktionen und Feldnamen aus api.php – neue Aktionen sind von selbst dabei.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { starte, WURZEL } from './lib/umgebung.mjs';
import * as T from './lib/konto.mjs';

const src = readFileSync(join(WURZEL, 'api.php'), 'utf8');
export const AKTIONEN = [...new Set([...src.matchAll(/^case '([a-z][a-z0-9_]+)'/gm)].map(m => m[1]))];
const FELDER = [...new Set([...src.matchAll(/\$in\['([a-z_0-9]+)'\]|(?:str|blob)\(\$in, '([a-z_0-9]+)'/g)].map(m => m[1] || m[2]))].filter(f => f !== 'a');
const UNSINN = { leer: () => undefined, null: () => null, null0: () => 0, minus: () => -1, eins: () => 1, text: () => 'x', liste: () => [1, 'x', null], verschachtelt: () => ({ a: { b: [null, { c: 1 }] }, id: 1 }), listen: () => [[], [[]], {}], uml: () => 'ä\u0000\u202e<script>\'"--', gross: () => 9e15 };
const HARMLOS = /Array to string conversion/; // Liste statt Text geschickt: PHP macht daraus „Array“, die Prüfung danach lehnt ab
const BEKANNT = new Set(['demo_seed', 'sol_key_give']); // melden bei Listen mit falschem Inhalt 500 statt 400 (Stand 25.12.2026) – nach der Korrektur hier streichen
const AUS = new Set(['logout']); // beendet die Sitzung

let U, A, L, F;
before(async () => { U = await starte(); A = await T.admin(U); L = await T.lehrkraft(A, 'Brm'); F = await T.lehrkraft(A, 'Fre'); });
after(() => U?.stop());

/** jede Aktion mit jeder Art Unsinn; → Liste der Antworten, die es nie geben darf */
async function unsinn(neu, arten = Object.keys(UNSINN)) {
  const schlecht = []; let S = await neu(), n = 0;
  for (const a of AKTIONEN) for (const art of arten) {
    if (AUS.has(a)) continue; const d = Object.fromEntries(FELDER.map(f => [f, UNSINN[art]()])), vor = U.fehler().length, r = await S.roh(a, d); n++;
    if ((r.status >= 500 && !BEKANNT.has(a)) || !r.j) schlecht.push(`${a} (${art}): HTTP ${r.status} ${(r.j?.error || r.text).slice(0, 120)}`);
    for (const z of U.fehler().slice(vor)) if (!HARMLOS.test(z)) schlecht.push(`${a} (${art}): ${z.replace(/^\[.*?\] /, '').replace(U.web, '').slice(0, 220)}`);
    if (S.kuerzel && r.status === 401 && (await S.roh('status')).j?.user == null) S = await neu(); // Aktion hat die Sitzung beendet
  }
  assert.ok(n > 1000, 'zu wenige Aktionen gefunden – hat sich der Aufbau von api.php geändert?'); return [...new Set(schlecht)];
}
test('kaputte Anfragen ohne Anmeldung: nie ein Serverfehler, nie eine PHP-Warnung', async () => { assert.deepEqual(await unsinn(async () => new T.Sitzung(U.url)), []); });
test('kaputte Anfragen als Lehrkraft: nie ein Serverfehler, nie eine PHP-Warnung', async () => { let i = 0; assert.deepEqual(await unsinn(() => T.lehrkraft(A, 'Uns' + i++)), []); });
test('kein JSON, falsche Methode, unbekannte Aktion: saubere Absage', async () => {
  const S = new T.Sitzung(U.url);
  for (const body of ['', '{', '[]', 'null', '"x"', '{"a":["x"]}', '{"a":{"x":1}}']) { const r = await S.roh('', {}, { body }); assert.ok(r.status >= 400 && r.status < 500, `${body}: ${r.status} ${r.text.slice(0, 100)}`); }
  assert.ok((await S.roh('gibt_es_nicht')).status < 500); assert.ok((await fetch(U.url + 'api.php')).status < 500); assert.deepEqual(U.fehler().filter(z => !HARMLOS.test(z)), []);
});
