// probe · Teams für die Lernzeit: auslosen (rein rechnerisch, ohne Oberfläche – tools/test-teams.mjs prüft das).
// Regeln: Teamgröße g (Standard 2). Geht es nicht auf: bei Zweierteams ein Dreierteam, bei größeren Teams einzelne kleinere (höchstens eins kleiner).
// Separationen (wer auf keinen Fall zusammenarbeitet) werden nie zusammen gelost; wer zuletzt zusammen war, möglichst nicht wieder.
// Teamnamen sind Gerichte – so lässt sich ein Team in einer Durchsage ansprechen, ohne dass Außenstehende wissen, wer gemeint ist.

/** 60 Gerichte: ohne Alkohol und Schweinefleisch, nichts, was als Schimpfwort taugt */
export const GERICHTE = ['Apfelstrudel', 'Mousse au Chocolat', 'Kaiserschmarrn', 'Germknödel', 'Dampfnudel', 'Crème brûlée', 'Pfannkuchen', 'Waffel', 'Käsekuchen', 'Bienenstich',
  'Zimtschnecke', 'Muffin', 'Brownie', 'Panna cotta', 'Churros', 'Baklava', 'Milchreis', 'Donut', 'Eis-Sundae', 'Erdbeertorte',
  'Pizza Margherita', 'Lasagne', 'Spaghetti Napoli', 'Risotto', 'Gnocchi', 'Kässpätzle', 'Flammkuchen', 'Quiche', 'Ratatouille', 'Paella',
  'Falafel', 'Hummus', 'Couscous', 'Shakshuka', 'Burrito', 'Taco', 'Quesadilla', 'Gemüsecurry', 'Dal', 'Frühlingsrolle',
  'Sushi', 'Ramen', 'Dim Sum', 'Bibimbap', 'Pad Thai', 'Pho', 'Samosa', 'Biryani', 'Empanada', 'Börek',
  'Pierogi', 'Blini', 'Gazpacho', 'Minestrone', 'Bruschetta', 'Focaccia', 'Brezel', 'Kartoffelpuffer', 'Ofenkartoffel', 'Obstsalat'];

/** Größen der Teams für n Kinder bei gewünschter Größe g: [3, 2, 2, …] (größere zuerst) */
export function teamSizes(n, g = 2) {
  n = Math.max(0, n | 0); g = Math.max(2, Math.min(8, g | 0)); if (!n) return [];
  const k = g === 2 ? Math.max(1, Math.floor(n / 2)) : Math.ceil(n / g), base = Math.floor(n / k), extra = n % k;
  return Array.from({ length: k }, (_, i) => base + (i < extra ? 1 : 0));
}
const pk = (a, b) => a < b ? a + '\u0001' + b : b + '\u0001' + a;
/** verbotene Paare aus den Separationen (jede Gruppe: alle untereinander) */
export function sepPairs(sep) { const S = new Set(); for (const g of sep || []) for (let i = 0; i < g.length; i++) for (let j = i + 1; j < g.length; j++) if (g[i] !== g[j]) S.add(pk(g[i], g[j])); return S; }
/** Gewichte „waren zusammen“: letzte Lernzeit zählt am meisten (hist: neueste zuerst, je Eintrag Liste von Teams = Listen von Kennungen) */
function histW(hist) { const W = new Map(), w = [8, 4, 2, 1, 1, 1, 1, 1, 1, 1];
  (hist || []).slice(0, w.length).forEach((T, h) => { for (const t of T || []) for (let i = 0; i < t.length; i++) for (let j = i + 1; j < t.length; j++) { const k = pk(t[i], t[j]); W.set(k, (W.get(k) || 0) + w[h]); } });
  return W; }
const HARD = 1e6;
function shuffle(a, rnd) { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }

/** Kosten eines Teams und einer Auslosung; verletzt: Paare, die trotz Separation zusammen sind */
export function teamsCheck(teams, { sep = [], hist = [] } = {}) {
  const F = sepPairs(sep), W = histW(hist), bad = []; let again = 0;
  for (const t of teams) for (let i = 0; i < t.length; i++) for (let j = i + 1; j < t.length; j++) { const k = pk(t[i], t[j]); if (F.has(k)) bad.push([t[i], t[j]]); if (W.has(k)) again += W.get(k); }
  return { bad, again };
}
/** Auslosen: sids = Kennungen, size = Teamgröße, sep = Separationen (Gruppen), hist = frühere Auslosungen (neueste zuerst).
 *  Liefert { teams: [[sid, …], …], bad: [[a, b], …] (leer, wenn alle Separationen eingehalten sind), again } */
export function drawTeams(sids, { size = 2, sep = [], hist = [], rnd = Math.random, rounds = 60 } = {}) {
  const ids = [...new Set(sids)]; if (!ids.length) return { teams: [], bad: [], again: 0 };
  const sizes = teamSizes(ids.length, size), F = sepPairs(sep), W = histW(hist);
  const c2 = (a, b) => { const k = pk(a, b); return (F.has(k) ? HARD : 0) + (W.get(k) || 0); };
  const cAdd = (t, x) => { let c = 0; for (const y of t) c += c2(x, y); return c; };
  const cT = t => { let c = 0; for (let i = 0; i < t.length; i++) for (let j = i + 1; j < t.length; j++) c += c2(t[i], t[j]); return c; };
  let best = null, bestC = Infinity;
  for (let r = 0; r < rounds && bestC > 0; r++) {
    // zuerst die mit den meisten Einschränkungen, sonst zufällig; jedes Kind ins Team mit den geringsten Kosten (bei Gleichstand zufällig)
    const deg = new Map(ids.map(x => [x, 0])); for (const k of F) { const [a, b] = k.split('\u0001'); if (deg.has(a) && deg.has(b)) { deg.set(a, deg.get(a) + 1); deg.set(b, deg.get(b) + 1); } }
    const order = shuffle([...ids], rnd).sort((a, b) => deg.get(b) - deg.get(a)), T = shuffle(sizes.map(n => ({ n, m: [] })), rnd);
    for (const x of order) { let bt = null, bc = Infinity; for (const t of shuffle([...T], rnd)) { if (t.m.length >= t.n) continue; const c = cAdd(t.m, x); if (c < bc) { bc = c; bt = t; } } bt.m.push(x); }
    // nachbessern: zwei Kinder aus verschiedenen Teams tauschen, solange es besser wird
    let imp = true, guard = 0;
    while (imp && guard++ < 40) { imp = false;
      for (let a = 0; a < T.length; a++) for (let b = a + 1; b < T.length; b++) for (let i = 0; i < T[a].m.length; i++) for (let j = 0; j < T[b].m.length; j++) {
        const A = T[a].m, B = T[b].m, before = cT(A) + cT(B), x = A[i], y = B[j]; A[i] = y; B[j] = x;
        if (cT(A) + cT(B) < before - 1e-9) imp = true; else { A[i] = x; B[j] = y; } } }
    const c = T.reduce((s, t) => s + cT(t.m), 0);
    if (c < bestC) { bestC = c; best = T.map(t => [...t.m]); }
  }
  best.sort((a, b) => b.length - a.length);
  return { teams: best, ...teamsCheck(best, { sep, hist }) };
}
/** Teamnamen: zufällige Gerichte, möglichst nicht die vom letzten Mal */
export function teamNames(n, { avoid = [], rnd = Math.random } = {}) {
  const av = new Set(avoid), pool = shuffle(GERICHTE.filter(x => !av.has(x)), rnd), rest = shuffle(GERICHTE.filter(x => av.has(x)), rnd), all = [...pool, ...rest];
  return Array.from({ length: n }, (_, i) => i < all.length ? all[i] : `${all[i % all.length]} ${Math.floor(i / all.length) + 1}`);
}
/** ein Kind nachträglich zuteilen: ins Team mit den geringsten Kosten, das noch am kleinsten ist (Zweierteam → Dreierteam); verändert teams */
export function addToTeams(teams, sid, { sep = [], hist = [], size = 2 } = {}) {
  if (!teams.length) { teams.push([sid]); return 0; }
  const F = sepPairs(sep), W = histW(hist), cost = t => t.reduce((c, y) => c + (F.has(pk(sid, y)) ? HARD : 0) + (W.get(pk(sid, y)) || 0), 0);
  let bi = 0, bs = Infinity; teams.forEach((t, i) => { const s = cost(t) + t.length * 100 + (t.length >= Math.max(size, 2) + 1 ? 5000 : 0); if (s < bs) { bs = s; bi = i; } });
  teams[bi].push(sid); return bi;
}
/** „Vorname N.“ */
export const shortName = r => `${String(r?.v || '').trim()} ${String(r?.n || '').trim().slice(0, 1)}${r?.n ? '.' : ''}`.trim() || 'ohne Namen';
