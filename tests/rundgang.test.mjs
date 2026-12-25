// probe – Test: Rundgang. Öffnet alle Seiten (Demo-Konto mit Inhalt, Admin), drückt jeden Knopf einmal und meldet Ausnahmen, Serverfehler und Unlesbares.
// PROBE_DUNKEL=1: dunkler Modus. PROBE_NUR='#/uk': nur Adressen, die so beginnen.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { starte } from './lib/umgebung.mjs';
import * as T from './lib/konto.mjs';
import * as W from './lib/browser.mjs';
import * as R from './lib/rundgang.mjs';

const dunkel = !!process.env.PROBE_DUNKEL, nur = process.env.PROBE_NUR || '#/', sicht = true;
// bekannt (Stand 25.12.2026) – nach der Korrektur streichen: blasse Fach-Schilder, ausgeblendete Kurse und gesperrte Zeilen im KI-Dialog; dunkel: gelber Knopf, aktiver Filter, Prüfungsplan im Lernplan
const BEKANNT = [/fach-tag/, /› Dialog\] Kontrast (2\.[1-7]|3\.0)/, /Player für Schüler/, /„Alle“/, /^#\/sol\/\d+ \[\(ansehen\)\] Kontrast 1\./];
let U, B, A; before(async () => { U = await starte(); B = await W.browser(); A = await T.admin(U); }); after(async () => { await B?.close(); U?.stop(); });
async function lauf(p, start, name) {
  const L = (await R.adressen(p, start)).filter(x => x.startsWith(nur)), F = []; p.antwort = false; F.push(...p.meldungen.splice(0).map(x => `beim Öffnen: ${x}`)); let n = 0;
  for (const s of L) { const f = await R.druecken(p, s, { sicht }); n += f.gedrueckt; F.push(...f.map(x => `${x.seite} [${x.knopf}] ${x.was}`)); }
  console.log(`# ${name}: ${L.length} Seiten, ${n} Knöpfe`); assert.ok(n > L.length, 'kaum Knöpfe gefunden'); assert.deepEqual([...new Set(F)].filter(x => !BEKANNT.some(b => b.test(x))), []); assert.deepEqual(U.fehler(), []);
}
test('Demo-Konto: alle Seiten, alle Knöpfe', async () => {
  const p = await W.geraet(B, U, { dunkel }); await p.goto(U.url + '#demo=cpus'); await p.waitForSelector('#bMe', { timeout: 90000 }); await W.ruhe(p); await p.waitForTimeout(3000); await p.click('text=Tour beenden');
  await lauf(p, ['#/', '#/klassen', '#/unterricht', '#/sol', '#/coaching', '#/notizen', '#/umfragen', '#/presi', '#/berater', '#/unterricht/plaene', '#/unterricht/pakete', '#/unterricht/apps'], 'Demo-Konto');
});
test('Admin: alle Seiten, alle Knöpfe', async () => { const p = await W.geraet(B, U, { dunkel }); await T.lehrkraft(A, 'Brm'); await W.anmelden(p, U, A); await lauf(p, ['#/admin'], 'Admin'); });
