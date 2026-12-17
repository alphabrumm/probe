/* probe · Wertung nachträglich anpassen (Auswertung, auch nach der Freigabe)
   Die Prüfung selbst (Schlüssel key_enc, Antworten) bleibt unverändert. Die Anpassung liegt in der Bewertung (grading_enc) als
   g.adj[Aufgaben-ID] = { pts, tp, rubric, solution, gaps, answer, ok } und wird vor jedem Bewerten auf eine Kopie des Schlüssels angewandt.
   g.adjLog = [{ at, tid, txt }] hält jede Änderung fest (Respizienz, Archiv); g.adjPub = true: nach der Freigabe geändert → neu veröffentlichen. */

const num = v => v == null || v === '' || !Number.isFinite(+v) ? null : Math.max(0, Math.round(+v * 100) / 100);

/** Schlüssel mit den Anpassungen (Kopie; ohne Anpassung derselbe Schlüssel) */
export function keyMitAnpassung(key, g) {
  const A = g?.adj || {}; if (!key?.tasks || !Object.keys(A).length) return key;
  return { ...key, tasks: key.tasks.map(t => { const a = A[t.id]; return a ? taskMit(t, a) : t; }) };
}
function taskMit(t, a) {
  const x = JSON.parse(JSON.stringify(t));
  if (num(a.pts) != null) x.pts = num(a.pts);
  if (Array.isArray(a.tp)) x.tp = a.tp.map(num);
  if (Array.isArray(a.rubric)) x.rubric = a.rubric.map(r => ({ t: String(r.t || ''), p: num(r.p) ?? 0 }));
  if (a.solution != null) x.solution = String(a.solution);
  if (x.type === 'gap' && Array.isArray(a.gaps)) x.gaps = x.gaps.map((alts, i) => Array.isArray(a.gaps[i]) && a.gaps[i].length ? a.gaps[i].map(String) : alts);
  if (x.type === 'task' && x.short && a.answer != null && String(a.answer).trim()) x.answer = String(a.answer);
  if (x.type === 'quiz' && a.ok) x.qs = x.qs.map((q, i) => Array.isArray(a.ok[i]) && a.ok[i].length ? { ...q, ok: a.ok[i].slice(), opts: q.opts.map(o => ({ ...o, ok: a.ok[i].includes(o.k) })) } : q);
  x.adjusted = true;
  return x;
}

/** Prüfungsdokument (Entwurf) mit den Anpassungen – für „Prüfung ansehen“ auf der Ergebnisseite und als Vorlage einer später erstellten Nachholprüfung */
export function docMitAnpassung(doc, g) {
  const A = g?.adj || {}; if (!doc?.stations || !Object.keys(A).length) return doc;
  const d = JSON.parse(JSON.stringify(doc));
  for (const s of d.stations) for (const b of s.blocks || []) {
    const a = A[b.id]; if (!a) continue;
    if (num(a.pts) != null) b.pts = num(a.pts);
    if (Array.isArray(a.tp)) b.tp = a.tp.map(num);
    if (Array.isArray(a.rubric)) b.rubric = a.rubric.map(r => ({ t: String(r.t || ''), p: num(r.p) ?? 0 }));
    if (a.solution != null) b.solution = String(a.solution);
    if (b.type === 'task' && a.answer != null && String(a.answer).trim()) b.answer = String(a.answer);
    if (b.type === 'quiz' && a.ok) (b.qs || []).forEach((q, i) => { if (Array.isArray(a.ok[i]) && a.ok[i].length) (q.opts || []).forEach(o => { o.ok = a.ok[i].includes(o.k); }); });
    if (b.type === 'gap' && Array.isArray(a.gaps) && !/\u27e6/.test(b.html || '')) { // Lücken in Formeln bleiben, wie sie sind
      let i = 0; b.html = String(b.html || '').replace(/\[\[(.+?)\]\]/g, (m) => { const n = a.gaps[i++]; return Array.isArray(n) && n.length ? `[[${n.map(v => String(v).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])).replace(/\]\]/g, '] ]')).join('|')}]]` : m; });
    }
  }
  return d;
}

/** Teile einer Aufgabe, auf die sich Teilpunkte verteilen lassen (gleiche Reihenfolge wie tp in pfsplit), sonst [] */
export function tpParts(t, strip = s => String(s || '').replace(/<[^>]*>/g, '').trim()) {
  switch (t.type) {
    case 'quiz': return t.qs.length > 1 ? t.qs.map((q, i) => strip(q.q) || `Frage ${i + 1}`) : [];
    case 'gap': return t.gaps.length > 1 ? t.gaps.map((_, i) => `${t.lab ? 'Feld' : 'Lücke'} ${i + 1}`) : [];
    case 'match': return t.pairs.length > 1 ? t.pairs.map(p => strip(p.b)) : [];
    case 'sort': return t.items.length > 1 ? t.items.map(x => strip(x.t)) : [];
    case 'order': return t.items.length > 1 ? t.items.map(strip) : [];
    case 'mark': { const G = (t.tgroups || []).length ? Math.max(...t.tgroups) + 1 : t.targets.length, L = Array.from({ length: G }, () => []);
      t.targets.forEach((w, j) => L[t.tgroups?.[j] ?? j].push(t.words[w])); return G > 1 ? L.map(x => x.join(' / ')) : []; }
    default: return [];
  }
}
