// probe – Test: eine Prüfung von „Starten“ bis zur Auswertung, erst nur die Schnittstelle, dann mit Browser (Lehrkraft und iPad eines Kindes).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { starte } from './lib/umgebung.mjs';
import * as T from './lib/konto.mjs';
import * as W from './lib/browser.mjs';

let U, B, A, L, c; const ANT = { q1: [0, 0] };
before(async () => { U = await starte(); A = await T.admin(U); L = await T.lehrkraft(A, 'Brm'); c = await T.kurs(L); });
after(async () => { await B?.close(); assert.deepEqual(U?.fehler(), []); U?.stop(); });
const abgaben = async id => { const o = {}; for (const p of (await L.api('exam_results', { id })).participants) { const n = await L.open(p.identity_enc); o[n.v] = { status: p.status, a: p.answers_enc ? (await L.open(p.answers_enc)).answers : null }; } return o; };

test('Schnittstelle: anmelden, speichern, abgeben, beenden', async () => {
  const p = await T.pruefung(L, c); assert.equal((await new T.Sitzung(U.url).roh('p_info', { code: 'XXXXXX' })).j.ok, false);
  const e = await T.starten(L, p.id), k = { code: e.code, pin: e.pin, k: p.k };
  assert.ok([401, 403].includes(await T.wirft(new T.Pruefling(U.url).anmelden({ ...k, pin: e.pin === '0000' ? '1111' : '0000', v: 'X', n: 'Y' }))), 'falsche PIN');
  const a = new T.Pruefling(U.url), b = new T.Pruefling(U.url); await a.anmelden({ ...k, v: 'Anna', n: 'Alm' }); await b.anmelden({ ...k, v: 'Berti', n: 'Brehm' });
  await a.speichern(ANT); await a.speichern({ ...ANT, k1: '4' }, true); await b.speichern(ANT);
  assert.equal(await T.wirft(a.api('p_save', { code: e.code, token: b.token.slice(0, -1) + (b.token.endsWith('0') ? '1' : '0'), answers_enc: await L.seal({ answers: {} }) })) >= 400, true, 'falscher Geräteschlüssel');
  await L.api('exam_state', { id: p.id, to: 'beendet' }); await T.wirft(b.speichern({ q1: [1, 1] }));
  const r = await abgaben(p.id); assert.deepEqual(r.Anna.a, { ...ANT, k1: '4' }); assert.deepEqual(r.Berti.a, ANT, 'nach dem Ende ändert sich nichts mehr');
});
test('Kinder bekommen keine Lösungen und der Server keine Namen', async () => {
  const p = await T.pruefung(L, c), e = await T.starten(L, p.id), a = new T.Pruefling(U.url); await a.anmelden({ code: e.code, pin: e.pin, k: p.k, v: 'Geheimvorname', n: 'Geheimnachname' }); await a.speichern({ e1: 'GEHEIMTEXT' });
  assert.doesNotMatch(JSON.stringify(a.doc), /GEHEIME-LOESUNG|GEHEIM-ERWARTUNG|"ok":true/); assert.doesNotMatch(JSON.stringify([...U.abbild().values()]), /Geheimvorname|Geheimnachname|GEHEIMTEXT|GEHEIME-LOESUNG/);
});
test('30 Kinder speichern gleichzeitig: alles kommt an', async () => {
  const p = await T.pruefung(L, c), e = await T.starten(L, p.id), K = await Promise.all(Array.from({ length: 30 }, async (_, i) => { const a = new T.Pruefling(U.url); await a.anmelden({ code: e.code, pin: e.pin, k: p.k, v: 'Kind' + i, n: 'Test' }); return a; }));
  for (let r = 0; r < 3; r++) await Promise.all(K.map((a, i) => a.speichern({ e1: `${i}-${r}` }, r === 2)));
  const r = await abgaben(p.id); assert.equal(Object.keys(r).length, 30); for (let i = 0; i < 30; i++) assert.equal(r['Kind' + i].a.e1, `${i}-2`);
});
for (const dunkel of [false, true]) test(`Browser (${dunkel ? 'dunkel' : 'hell'}): Kind schreibt auf dem iPad, Lehrkraft beendet und sieht die Abgabe`, async () => {
  B ||= await W.browser(); const p = await T.pruefung(L, c), e = await T.starten(L, p.id), s = await W.geraet(B, U, { ipad: true, dunkel }), t = await W.geraet(B, U, { dunkel });
  await s.goto(`${U.url}s.html?c=${e.code}#k=${p.k}`); await s.fill('#v', 'Anna'); await s.fill('#n', 'Alm'); await s.fill('#pin', e.pin); assert.deepEqual(await W.sichtpruefung(s), []); await s.click('#f .btn');
  await s.waitForSelector('#sbar:not([hidden])'); await s.click('[data-opt="0.1"]'); await s.fill('[data-xgap="0"]', 'Nordpol'); await s.fill('input[data-xans]', '4'); await s.fill('textarea[data-xans]', 'Weil <b>es</b> so ist'); assert.deepEqual(await W.sichtpruefung(s), []);
  await s.click('button:has-text("Abgeben")'); await s.waitForFunction(() => /Danke, Anna|abgegeben/i.test(document.body.innerText), null, { timeout: 15000 });
  await W.anmelden(t, U, L); await L.api('exam_state', { id: p.id, to: 'beendet' }); await W.gehe(t, '#/p/' + p.id); await t.waitForFunction(() => /Anna/.test(document.querySelector('#main').innerText)); assert.deepEqual(await W.sichtpruefung(t), []);
  const a = (await abgaben(p.id)).Anna.a; assert.equal(a.k1, '4'); assert.match(JSON.stringify(a.e1), /Weil <b>es/); assert.deepEqual([s.meldungen, t.meldungen, s.fremd, t.fremd], [[], [], [], []]);
  await s.ctx.close(); await t.ctx.close();
});
