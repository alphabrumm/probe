// probe – Test: Unterricht mit pathfinder. Koppeln, Lernpfad bearbeiten, kurz ohne Netz, Leih-iPad, Lernplan (SOL), Coaching-Fragebogen.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { starte } from './lib/umgebung.mjs';
import * as T from './lib/konto.mjs';
import * as W from './lib/browser.mjs';
import * as B from './lib/bestand.mjs';

let U, Br, L, c, k, u;
before(async () => { U = await starte(); Br = await W.browser(); L = await T.lehrkraft(await T.admin(U), 'Brm'); c = await T.kurs(L); k = await B.kursschluessel(L, c); u = await B.einheit(L, c, k); });
after(async () => { await Br?.close(); assert.deepEqual(U?.fehler(), []); U?.stop(); });
const stand = async (unit, sid) => { const r = U.sql('SELECT data_enc, submitted FROM uprogress WHERE unit_id = ?' + (sid ? ' AND sid = ?' : ''), unit, ...(sid ? [sid] : []))[0]; return r ? { ...(await L.open(r.data_enc)), ab: !!r.submitted } : null; };
const bis = async (f, ms = 25000) => { const t = Date.now(); for (;;) { const r = await f(); if (r) return r; if (Date.now() - t > ms) throw new Error('Zeit abgelaufen: ' + f); await new Promise(x => setTimeout(x, 300)); } };
const opt = (p, t) => p.click(`button.opt:has-text("${t}")`);

test('koppeln, bearbeiten, kurz ohne Netz weiterarbeiten, abgeben', async () => {
  const q = await B.qr(L, c, k, T.KLASSE[0]), p = await W.geraet(Br, U, { ipad: true }); await p.goto(U.url + q.adresse); await p.click(`[data-open="${c}:${u}:live"]`);
  await opt(p, 'Eisen'); await bis(async () => (await stand(u))?.prog?.quiz); assert.deepEqual(await W.sichtpruefung(p), []);
  await p.ctx.setOffline(true); await opt(p, 'zwei'); await p.waitForTimeout(4000); assert.match(await p.innerText('#sbSave'), /offline/); await p.ctx.setOffline(false);
  await bis(async () => (await stand(u))?.sum?.solved === 1); await p.click('#sbSub'); await bis(async () => (await stand(u)).ab);
  assert.equal(U.sql('SELECT COUNT(*) AS n FROM ucouplings WHERE token_hash IS NOT NULL')[0].n, 1); const z = await W.geraet(Br, U, { ipad: true }); await z.goto(U.url + q.adresse); await z.waitForTimeout(1500); assert.equal(U.sql('SELECT COUNT(*) AS n FROM ucouplings WHERE token_hash IS NOT NULL')[0].n, 1, 'QR-Code gilt nur einmal');
  assert.deepEqual([p.meldungen, p.fremd], [[], []]); await p.ctx.close(); await z.ctx.close();
});
test('Leih-iPad: anmelden, abmelden, nichts bleibt, mit demselben Namen geht es weiter', async () => {
  const lc = await T.kurs(L, { name: '6a', leih: 1 }), lk = await B.kursschluessel(L, lc), lu = await B.einheit(L, lc, lk), t = await B.tafel(L, lc, lk);
  const an = async (p, v) => { await p.goto(U.url + t.adresse); await p.fill('#jPin', t.pin); await p.fill('#jV', v); await p.fill('#jN', 'Brehm'); await p.click('#jGo'); };
  const p = await W.geraet(Br, U, { ipad: true }); await an(p, 'Berti'); await p.click('[data-lf="1"]'); await opt(p, 'Eisen'); await bis(async () => (await stand(lu))?.prog?.quiz); await p.waitForTimeout(1000);
  await p.click('#sbBack'); await p.click('[data-leihout]'); await p.waitForSelector('.u-leihend'); await p.waitForTimeout(2000);
  const rest = await p.evaluate(async () => JSON.stringify([Object.entries(localStorage), Object.entries(sessionStorage), (await indexedDB.databases()).map(d => d.name).filter(n => /leih/.test(n))])); assert.doesNotMatch(rest, /Berti|Brehm|quiz|leih-/);
  const z = await W.geraet(Br, U, { ipad: true }); await an(z, 'berti '); await z.waitForSelector('#sbar:not([hidden])'); assert.equal(U.sql('SELECT COUNT(DISTINCT sid) AS n FROM ucouplings WHERE class_id = ?', lc)[0].n, 1, 'derselbe Platz'); assert.deepEqual([p.meldungen, z.meldungen], [[], []]);
  await p.ctx.close(); await z.ctx.close();
});
test('Lernplan (SOL): Kind mit Auftrag kann pathfinder normal bedienen', { todo: '„Mein Lernplan“ liegt im Vollbild über allem (Klasse .u-board doppelt vergeben: app/student.css und play.html)' }, async () => {
  const s = await B.lernplan(L), q = await B.qr(L, s.id, s.k, T.KLASSE[1]), p = await W.geraet(Br, U, { ipad: true }); await p.goto(U.url + q.adresse); await p.waitForSelector('[data-col="new"]'); await p.waitForTimeout(500);
  try { assert.notEqual(await p.evaluate(() => getComputedStyle(document.querySelector('[data-col="new"]').parentElement).position), 'fixed', 'Aufträge überdecken die ganze Seite'); assert.ok(await p.evaluate(() => { const b = document.querySelector('[data-reload]'), r = b.getBoundingClientRect(); return b.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)); }), 'Knöpfe oben sind verdeckt'); } finally { await p.ctx.close(); }
});
test('Coaching: Fragebogen mit persönlichem Code kommt an, geschlossen kommt nichts mehr an', async () => {
  const b = await B.bestand(await T.lehrkraft(await (async () => { const A = new T.Konto(U.url); await A.anmelden('admin', 'admin-passwort-1'); return A; })(), 'Coa'), '8a'), p = await W.geraet(Br, U, { ipad: true });
  await p.goto(`${U.url}c.html?c=${b.ccode}#p=${B.b64({ v: 'Anna', n: 'Alm', t: b.kids[0].t })}`); await p.waitForSelector('#app:not([hidden])'); assert.equal(new URL(p.url()).hash, '', 'Name und Code stehen nicht mehr in der Adresse'); assert.deepEqual(await W.sichtpruefung(p), []);
  await p.click('button:has-text("Abschicken")'); await p.waitForSelector('text=Danke, Anna'); assert.equal(U.sql('SELECT COUNT(*) AS n FROM coaching_subs')[0].n, 1); assert.equal(await p.evaluate(() => sessionStorage.length), 0); assert.deepEqual([p.meldungen, p.fremd], [[], []]); await p.ctx.close();
  U.sql('UPDATE coachings SET open = 0 WHERE id = ?', b.coaching); assert.equal(await T.wirft(new T.Sitzung(U.url).api('c_submit', { code: b.ccode, tid: B.sha('probe-coaching|' + b.kids[1].t), identity_enc: '{"x":1}', answers_enc: '{"x":1}' })), 409);
});
