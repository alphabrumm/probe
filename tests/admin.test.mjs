// probe – Test: Admin. Löschen am Schuljahresende trifft genau das Gewählte, Konten stilllegen und zurücksetzen, Sicherung davor.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { starte } from './lib/umgebung.mjs';
import * as T from './lib/konto.mjs';
import { bestand } from './lib/bestand.mjs';

let U, A, L, B, sj; const n = (t, w = '1=1') => U.sql(`SELECT COUNT(*) AS n FROM ${t} WHERE ${w}`)[0].n;
before(async () => { U = await starte(); A = await T.admin(U); L = await T.lehrkraft(A, 'Brm'); B = await bestand(L); sj = (await L.api('catalog')).schuljahr; });
after(() => { assert.deepEqual(U?.fehler(), []); U?.stop(); });
const weg = (what, mehr = {}) => A.api('adm_purge', { what, schuljahr: sj, confirm: 'LÖSCHEN', ...mehr });

test('Löschen: nur Admin, nur mit Bestätigung, nie während einer Prüfung', async () => {
  assert.equal(await T.wirft(L.api('adm_purge', { what: 'kurse', schuljahr: sj, confirm: 'LÖSCHEN' })), 403); assert.equal(await T.wirft(weg('notizen', { confirm: 'ja' })), 400); assert.equal(await T.wirft(weg('notizen')), 409, 'Prüfung läuft');
  await L.api('exam_state', { id: B.laufend, to: 'beendet' });
});
test('Löschen: anderes Schuljahr bleibt, jede Aktion löscht nur ihren Bereich, vorher gibt es eine Sicherung', async () => {
  await weg('kurse', { schuljahr: '2019/20' }); assert.equal(n('classes'), 2);
  const T4 = { talks: 'notizen', exams: 'pruefungen', coachings: 'coachings', classes: 'kurse' }, da = () => Object.fromEntries(Object.keys(T4).map(t => [t, n(t) > 0])), soll = da(); assert.deepEqual(Object.values(soll), [true, true, true, true]);
  for (const [t, what] of Object.entries(T4)) { await weg(what); soll[t] = false; assert.deepEqual(da(), soll, what); assert.ok(readdirSync(join(U.daten, 'sicherungen')).some(f => f.includes('loeschen-' + what)), 'Sicherung vor ' + what); }
  for (const t of ['participants', 'coaching_subs', 'coaching_notes', 'units', 'uprogress', 'ucouplings', 'lzeit', 'sol_tasks', 'sol_members']) assert.equal(n(t), 0, t + ' hat verwaiste Zeilen');
  for (const t of ['lpaths', 'jplans', 'surveys']) assert.ok(n(t) > 0, t + ' muss bleiben');
});
test('Konto stilllegen beendet offene Sitzungen, Freigeben öffnet es wieder', async () => {
  await A.api('user_off', { id: L.user.id, off: 1 }); assert.equal(await T.wirft(L.api('cl_list')), 401); assert.equal(await T.wirft(new T.Konto(U.url).anmelden('Brm', L.pw)), 403);
  await A.api('user_off', { id: L.user.id, off: 0 }); await new T.Konto(U.url).anmelden('Brm', L.pw);
});
test('Passwort vergessen: neues Startpasswort vom Admin, alte Daten mit Wiederherstellungscode', async () => {
  const alt = await L.seal({ t: 'von früher' }), start = T.K.startPassword(), salt = T.K.randomSalt(), { auth } = await T.K.fromPassword(start, salt); await A.api('user_reset', { id: L.user.id, salt, auth });
  const N = new T.Konto(U.url), r = await N.anmelden('Brm', start); assert.ok(r.user.must_setup); const priv = await T.K.unwrapPriv(r.keys.priv_rec, await T.K.fromRecovery(L.code, r.keys.rec_salt)); assert.equal((await T.K.open(priv, alt)).t, 'von früher');
});
