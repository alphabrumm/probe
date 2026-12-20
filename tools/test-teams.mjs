// Teams für die Lernzeit: Größenregel, Separationen, Abwechslung, Teamnamen (node tools/test-teams.mjs)
import assert from 'node:assert/strict';
import { teamSizes, drawTeams, teamNames, addToTeams, teamsCheck, GERICHTE, sepPairs, shortName } from '../app/teams.js';
let n = 0; const test = (t, f) => { f(); n++; console.log('✓', t); };
const ids = k => Array.from({ length: k }, (_, i) => 'S' + String(i + 1).padStart(2, '0'));
const cnt = a => a.reduce((m, x) => (m[x] = (m[x] || 0) + 1, m), {});
let seed = 7; const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;

test('Größen: Zweierteams, bei ungerader Zahl genau ein Dreierteam', () => {
  assert.deepEqual(cnt(teamSizes(29, 2)), { 3: 1, 2: 13 }); assert.deepEqual(cnt(teamSizes(30, 2)), { 2: 15 }); assert.deepEqual(teamSizes(3, 2), [3]); assert.deepEqual(teamSizes(1, 2), [1]); assert.deepEqual(teamSizes(0, 2), []);
});
test('Größen: größere Teams – Rest als kleinere Teams, höchstens eins kleiner, nie allein', () => {
  assert.deepEqual(cnt(teamSizes(30, 4)), { 4: 6, 3: 2 }); assert.deepEqual(cnt(teamSizes(29, 4)), { 4: 5, 3: 3 }); assert.deepEqual(cnt(teamSizes(30, 3)), { 3: 10 }); assert.deepEqual(cnt(teamSizes(31, 3)), { 3: 9, 2: 2 });
  for (let k = 2; k <= 40; k++) for (let g = 2; g <= 8; g++) { const S = teamSizes(k, g); assert.equal(S.reduce((a, b) => a + b, 0), k); assert.ok(Math.max(...S) - Math.min(...S) <= 1, `${k}/${g}`); assert.ok(Math.min(...S) >= 2 || k < 2, `${k}/${g} allein`); assert.ok(Math.max(...S) <= (g === 2 ? 3 : g), `${k}/${g} zu groß`); }
});
test('Auslosen: jedes Kind genau einmal, Größen wie geregelt', () => {
  for (const [k, g] of [[29, 2], [30, 2], [33, 3], [17, 4], [5, 2], [2, 2]]) { const r = drawTeams(ids(k), { size: g, rnd }); assert.deepEqual(r.teams.flat().sort(), ids(k)); assert.deepEqual(r.teams.map(t => t.length).sort(), teamSizes(k, g).sort()); assert.equal(r.bad.length, 0); }
});
test('Separationen: nie im selben Team (auch Dreiergruppe, auch viele)', () => {
  const sep = [['S01', 'S02'], ['S03', 'S04', 'S05'], ['S01', 'S10'], ['S20', 'S21'], ['S02', 'S10']];
  for (let i = 0; i < 200; i++) { const r = drawTeams(ids(29), { size: 2, sep, rnd }); assert.equal(r.bad.length, 0); const F = sepPairs(sep);
    for (const t of r.teams) for (const a of t) for (const b of t) assert.ok(a === b || !F.has(a < b ? a + '\u0001' + b : b + '\u0001' + a)); }
  for (let i = 0; i < 50; i++) assert.equal(drawTeams(ids(30), { size: 4, sep, rnd }).bad.length, 0);
});
test('Separationen unmöglich (4 Kinder alle getrennt, aber nur 2 Teams): wird gemeldet statt verschwiegen', () => {
  const r = drawTeams(ids(4), { size: 2, sep: [['S01', 'S02', 'S03', 'S04']], rnd }); assert.ok(r.bad.length >= 2); assert.equal(r.teams.flat().length, 4);
});
test('Abwechslung: wer zuletzt zusammen war, ist es nicht wieder (solange es anders geht)', () => {
  let hist = [];
  for (let i = 0; i < 8; i++) { const r = drawTeams(ids(28), { size: 2, hist, rnd }); assert.equal(r.again, 0, `Runde ${i + 1}: Wiederholung`); hist = [r.teams, ...hist]; }
  // nach vielen Runden (27 mögliche Partner): die jüngsten bleiben trotzdem auseinander
  const last = hist[0], r = drawTeams(ids(28), { size: 2, hist, rnd }); const L = new Set(last.map(t => [...t].sort().join('|')));
  for (const t of r.teams) assert.ok(!L.has([...t].sort().join('|')));
});
test('Abwechslung und Separationen zusammen, kleine Gruppe', () => {
  const sep = [['S01', 'S02']]; let hist = [];
  for (let i = 0; i < 4; i++) { const r = drawTeams(ids(6), { size: 2, sep, hist, rnd }); assert.equal(r.bad.length, 0); hist = [r.teams, ...hist]; }
});
test('Teamnamen: 60 verschiedene Gerichte, zufällig, die vom letzten Mal möglichst nicht', () => {
  assert.equal(GERICHTE.length, 60); assert.equal(new Set(GERICHTE).size, 60);
  const a = teamNames(15, { rnd }); assert.equal(new Set(a).size, 15); const b = teamNames(15, { avoid: a, rnd }); assert.ok(b.every(x => !a.includes(x)));
  assert.equal(new Set(teamNames(70, { rnd })).size, 70);
});
test('Nachzügler: kommt ins kleinste passende Team, nie zu jemandem, von dem er getrennt ist', () => {
  const T = [['S01', 'S02'], ['S03', 'S04'], ['S05']]; assert.equal(addToTeams(T, 'S06', { sep: [['S05', 'S06']] }), 0); assert.deepEqual(T[0], ['S01', 'S02', 'S06']);
  const U = [['S01', 'S02'], ['S03']]; addToTeams(U, 'S09'); assert.deepEqual(U[1], ['S03', 'S09']);
  assert.equal(teamsCheck([['a', 'b']], { sep: [['a', 'b']] }).bad.length, 1);
});
test('Kurzname „Vorname N.“', () => { assert.equal(shortName({ v: 'Ben', n: 'Berg' }), 'Ben B.'); assert.equal(shortName({ v: 'Zoë', n: '' }), 'Zoë'); });
console.log(`\n${n} Tests bestanden.`);
