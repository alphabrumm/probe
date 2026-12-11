// probe – Kurse mit dem Schülerverzeichnis verbinden (Teil 1 der Kopplung, siehe claude/probe-wege-play-bycs.md)
// Jeder Eintrag der Namensliste eines Kurses kann die Schüler-ID aus dem Schülerverzeichnis tragen (r.st). Sie liegt nur in der
// verschlüsselten Namensliste (persönlicher Schlüssel der Lehrkraft) – der Server kann Kurs und Schülerverzeichnis nicht verknüpfen.
// Die Kennung im Kurs (r.sid) bleibt, wie sie ist: gedruckte QR-Codes, Kopplungen und Prüfungslisten gelten weiter.
import { teacherKey } from './sol.js';

const norm = s => String(s || '').normalize('NFC').toLowerCase().replace(/\s+/g, ' ').trim();
export const stKey = p => norm(p.n) + '|' + norm(p.v);
const klNorm = s => String(s || '').trim().replace(/\s+/g, '').replace(/^0+(?=\d)/, '').toLowerCase();
const CACHE = new Map(); // Stammklasse-ID → [{ st, n, v, kl }]

/** Stammklassen eines Schuljahres (ohne Namen); [] wenn es kein Schülerverzeichnis gibt */
export async function stKlassen(H, sj) {
  try { return (await H.api('st_list')).klassen.filter(k => k.schuljahr === sj && +k.n > 0); } catch (e) { return []; }
}
/** Kinder einer Stammklasse entschlüsseln (Lehrkräfte-Schlüssel) */
export async function stKinder(H, k) {
  if (CACHE.has(k.id)) return CACHE.get(k.id);
  const tk = await teacherKey(H, false); if (!tk) throw new Error('Der Lehrkräfte-Schlüssel der Schule ist in diesem Browser noch nicht verfügbar – dein Konto muss zuerst vom Admin bestätigt sein.');
  const g = await H.api('st_get', { id: k.id }), L = [];
  for (const s of g.schueler) try { const p = await H.K.openExamDoc(tk, s.data_enc); L.push({ st: s.id, n: p.n, v: p.v, kl: k.name }); } catch (e) { }
  L.sort((a, b) => String(a.n).localeCompare(b.n, 'de') || String(a.v).localeCompare(b.v, 'de'));
  CACHE.set(k.id, L); return L;
}
/**
 * Namen eines Kurses im Schülerverzeichnis suchen. Zuerst in der Klasse, die zum Kursnamen passt („7d“ → 7d), sonst in allen.
 * Gleicher Name in mehreren Klassen: die Klasse, aus der die meisten anderen Kinder des Kurses kommen; sonst mehrdeutig.
 * → { map: Map(stKey → st), ok, fehlt: [Name], doppelt: [Name], klassen: [Name] }
 */
export async function stMatch(H, sj, names, kursName, prog = () => { }) {
  const KL = await stKlassen(H, sj); if (!KL.length) throw new Error(`Für das Schuljahr ${sj} gibt es noch kein Schülerverzeichnis (Admin → Schülerverzeichnis).`);
  const kn = klNorm(kursName), first = KL.filter(k => kn && (kn === klNorm(k.name) || kn.startsWith(klNorm(k.name)) && !/^\d/.test(kn.slice(klNorm(k.name).length)))).sort((a, b) => b.name.length - a.name.length);
  const want = new Set(names.map(stKey)), by = new Map(); // stKey → [{st, kl}]
  const take = async k => { for (const p of await stKinder(H, k)) { const key = stKey(p); if (!want.has(key)) continue; if (!by.has(key)) by.set(key, []); if (!by.get(key).some(x => x.st === p.st)) by.get(key).push(p); } };
  let i = 0; for (const k of first.slice(0, 1)) { prog(`Klasse ${k.name} …`); await take(k); }
  if (by.size < want.size) for (const k of KL) { if (k === first[0]) continue; prog(`Klasse ${k.name} (${++i} von ${KL.length}) …`); await take(k); }
  const cnt = new Map(); for (const c of by.values()) if (c.length === 1) cnt.set(c[0].kl, (cnt.get(c[0].kl) || 0) + 1);
  const map = new Map(), fehlt = [], doppelt = [];
  for (const r of names) {
    const key = stKey(r), c = by.get(key) || [];
    if (!c.length) { fehlt.push(`${r.n}, ${r.v}`); continue; }
    if (c.length === 1) { map.set(key, c[0].st); continue; }
    const best = c.slice().sort((a, b) => (cnt.get(b.kl) || 0) - (cnt.get(a.kl) || 0));
    if ((cnt.get(best[0].kl) || 0) > (cnt.get(best[1].kl) || 0)) map.set(key, best[0].st); else doppelt.push(`${r.n}, ${r.v} (${c.map(x => x.kl).join(', ')})`);
  }
  return { map, ok: map.size, fehlt, doppelt, klassen: [...cnt.keys()].sort() };
}
