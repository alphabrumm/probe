// probe – Klassen: Lerngruppe der Lehrkraft (Name, Fach, Namensliste) mit Notenübersicht.
// Die Namensliste ist mit dem Schlüssel der Lehrkraft verschlüsselt (wie die Klassenliste einer Prüfung); jede:r bekommt
// eine feste Kennung (sid), damit Noten auch nach Umbenennungen zusammenfinden. Prüfungen und Coachings übernehmen die Liste.
// Noten: Jede Auswertung legt eine verschlüsselte Notenübersicht ab (exams.notes_enc); Durchschnitte rechnet der Browser.
import * as PL from './pliste.js';
import { classForm } from './kmodul.js';
const $ = (s, r = document) => r.querySelector(s);
const nkey = r => `${r.n}|${r.v}`.toLowerCase().replace(/\s+/g, ' ').trim();
export const newSid = () => [...crypto.getRandomValues(new Uint8Array(6))].map(x => x.toString(36).padStart(2, '0')).join('').slice(0, 10);
const GROSS = new Set(['Schulaufgabe']), KLEIN = new Set(['AKL', 'Kurzarbeit']);
const UEB = 'Übungsprüfung'; // zählt nicht: Note steht in Klammern und geht in keinen Durchschnitt ein
const paren = (e, s) => e.art === UEB ? `(${s})` : s;
const KURZ = { Schulaufgabe: 'SA', Kurzarbeit: 'KA', AKL: 'AKL', 'Übungsprüfung': 'Üb' };
const fmt = (x, d = 2) => x == null || Number.isNaN(x) ? '–' : x.toLocaleString('de-DE', { minimumFractionDigits: d, maximumFractionDigits: d });
const mean = A => A.length ? A.reduce((s, x) => s + x, 0) / A.length : null;
const short = d => d ? new Date(d + 'T12:00').toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit' }) : '';
const today = () => { const d = new Date(); return new Date(d - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10); };
const newId = () => [...crypto.getRandomValues(new Uint8Array(6))].map(x => x.toString(16).padStart(2, '0')).join('');

/* ---------- Eigene Noten: mündlich, Referat, Beobachtung … (je Eintrag: wer, Art, Datum, Note, zählt als klein/groß/gar nicht) ---------- */
export const MART = [['Abfrage', 'Abfr.'], ['Unterrichtsbeitrag', 'UB'], ['Referat', 'Ref.'], ['Beobachtung', 'Beob.'], ['Projekt', 'Proj.'], ['Sonstiges', 'Sonst.']];
const MKURZ = Object.fromEntries(MART);
const ZAEHLT = [['k', 'kleiner Leistungsnachweis'], ['g', 'großer Leistungsnachweis'], ['0', 'zählt nicht (nur Notiz)']];
/** „2“, „2-“, „3+“, „2,5“ (Noten 1–6, Tendenz ±0,25) oder 0–15 (Notenpunkte); sonst null */
export function markVal(s, pkt) {
  s = String(s ?? '').trim().replace(',', '.').replace(/[–—−]/g, '-'); if (!s) return null;
  if (pkt) return /^\d{1,2}$/.test(s) && +s <= 15 ? +s : null;
  let m = s.match(/^([1-6])\s*([+-])$/); if (m) return Math.min(6, Math.max(1, +m[1] + (m[2] === '-' ? 0.25 : -0.25)));
  return /^[1-6](\.\d{1,2})?$/.test(s) && +s <= 6 ? +s : null;
}
async function openMarks(H, enc) {
  const { S, K } = H; if (!enc) return { v: 1, e: [], map: {}, ov: {}, cols: [] }; const m = await K.open(S.priv, enc);
  return { v: 1, e: Array.isArray(m?.e) ? m.e : [], map: m?.map && typeof m.map === 'object' ? m.map : {}, ov: m?.ov && typeof m.ov === 'object' ? m.ov : {}, cols: Array.isArray(m?.cols) ? m.cols : [] };
}
/* ---------- PlanPad: Noten mit Notiz, Art und Datum kommen verschlüsselt über die Ablage (drop.php) ---------- */
const PP_ART = { beitrag: 'Unterrichtsbeitrag', beobachtung: 'Beobachtung', 'präsentation': 'Referat', referat: 'Referat', abfrage: 'Abfrage', projekt: 'Projekt' };
const ppKey = x => `${x.v || ''}|${x.n || ''}`.toLowerCase().replace(/\s+/g, ' ').trim();
/** PlanPad-Einträge als eigene Noten (nur lesen; „zählt als“ lässt sich in probe ändern), mit Zuordnung zu den Namen der Klasse */
function ppMarks(D) {
  const L = D.pp?.items || [], out = [], M = D.marks, has = sid => D.roster.some(r => r.sid === sid);
  const byKey = new Map(D.roster.map(r => [nkey(r), r.sid])), low = s => String(s || '').toLowerCase().trim();
  const guessOf = x => { const c = D.roster.filter(r => low(r.v) === low(x.v) && (!x.n || low(r.n).startsWith(low(x.n).replace(/\.$/, '')))); return c.length === 1 ? c[0].sid : null; }; // nur Vorname (oder Nachname abgekürzt), eindeutig
  const names = new Map(); // je PlanPad-Name: wie zugeordnet
  for (const x of L) {
    const k = ppKey(x); if (names.has(k)) continue;
    const exact = byKey.get(nkey({ n: x.n || '', v: x.v || '' })) || null, m = M.map[k];
    const how = m === '-' ? { sid: null, st: 'aus' } : m && has(m) ? { sid: m, st: 'bestätigt' } : exact ? { sid: exact, st: 'genau' } : { sid: null, st: 'offen', guess: guessOf(x) };
    names.set(k, { x, k, exact, ...how, n: 0 });
  }
  for (const x of L) {
    const z = names.get(ppKey(x)); z.n++; if (!z.sid) continue;
    const kind = String(x.k || 'Beitrag'), art = PP_ART[kind.toLowerCase()] || 'Sonstiges';
    out.push({ id: 'pp:' + x.id, sid: z.sid, art, d: String(x.d || '').slice(0, 10), n: String(x.g || ''), t: (art === 'Sonstiges' ? kind + (x.t ? ': ' : '') : '') + (x.t || ''), w: M.ov['pp:' + x.id] || 'k', src: 'pp' });
  }
  const N = [...names.values()], ok = N.filter(z => z.st === 'genau' || z.st === 'bestätigt').length, mit = N.filter(z => z.st !== 'aus').length;
  return { list: out, names: N, open: N.filter(z => z.st === 'offen'), sugg: N.filter(z => z.st === 'offen' && z.guess), ok, odd: mit >= 3 && ok + N.filter(z => z.st === 'offen' && z.guess).length < mit / 2 }; // „odd“: nicht einmal die Hälfte passt (auch nicht als Vorschlag) – falsche Klasse gekoppelt?
}
/** Änderung speichern: op ändert die Liste; hat ein anderes Gerät dazwischen gespeichert, auf dessen Stand noch einmal anwenden */
export async function saveMarks(H, D, op) {
  const { S, api, K } = H;
  for (let t = 0; t < 4; t++) {
    const M = structuredClone(D.marks); op(M.e, M);
    const r = await api('cl_marks', { id: D.c.id, rev: D.rev, marks_enc: await K.seal(S.keys.pub_key, M) });
    if (!r.conflict) { D.marks = M; D.rev = r.rev; return; }
    D.marks = await openMarks(H, r.marks_enc); D.rev = r.marks_rev;
  }
  throw new Error('Speichern gerade nicht möglich – bitte neu laden.');
}

/** Namensliste übernehmen: gleiche Namen behalten ihre Kennung */
export function keepSids(old = [], L = []) {
  const m = new Map(old.map(r => [nkey(r), r]));
  return L.map(r => { const o = m.get(nkey(r)), nta = ntaClean(r.nta || o?.nta); const st = r.st || o?.st, dv = st && st === o?.st ? { ...(o.dev ? { dev: o.dev } : {}), ...(o.devok ? { devok: o.devok } : {}) } : {}; return { n: r.n, v: r.v, sid: o?.sid || r.sid || newSid(), ...(st ? { st } : {}), ...dv, ...(nta ? { nta } : {}), ...(r.test || o?.test ? { test: true } : {}) }; }); // st: Schüler-ID aus dem Schülerverzeichnis (stammkurs.js)
}
/** Testschüler (r.test): stehen in der Namensliste des Kurses (verschlüsselt), zählen aber in keiner Statistik und nicht zur Kursgröße */
export const rosterN = R => (R || []).filter(r => !r.test).length;
export const testSids = R => new Set((R || []).filter(r => r.test).map(r => r.sid));

/* ---------- Nachteilsausgleich (je Kind in der Namensliste des Kurses, mit ihr verschlüsselt) ----------
   nta = { z: Zeitzuschlag in % (5er-Schritte), seh: Sehbehinderung, notiz: Maßnahmen (keine Diagnosen) } – fehlt, wenn nichts eingetragen ist */
export const NTA_Z = Array.from({ length: 11 }, (_, i) => i * 5); // 0 … 50 %
export function ntaClean(x) {
  if (!x) return null; const z = Math.max(0, Math.min(100, Math.round((+x.z || 0) / 5) * 5)), seh = !!x.seh, notiz = String(x.notiz || '').trim().slice(0, 500);
  return z || seh || notiz ? { z, ...(seh ? { seh } : {}), ...(notiz ? { notiz } : {}) } : null;
}
/** Zuschlag in Minuten, immer auf volle Minuten aufgerundet (45 min + 25 % = 57 min) */
export const ntaMin = (min, z) => min > 0 && z > 0 ? Math.ceil(min * z / 100 - 1e-9) : 0;
/** Kurzanzeige als Chips (Titel: Notiz) */
export function ntaChips(esc, nta, min = 0) {
  if (!nta) return ''; const t = esc(['Nachteilsausgleich', nta.notiz].filter(Boolean).join(': '));
  const z = Number.isFinite(+nta.z) && +nta.z > 0 ? +nta.z : 0; // Zahl erzwingen: der Wert kommt aus entschlüsselten Daten
  return (z ? ` <span class="chip nta" title="${t}">NA +${z} %${min ? ` = +${ntaMin(min, z)} min` : ''}</span>` : '')
    + (nta.seh ? ` <span class="chip nta" title="${t}">Sehbehinderung</span>` : '')
    + (!z && !nta.seh ? ` <span class="chip nta" title="${t}">NA</span>` : '');
}
/** Nachteilsausgleich der Kinder eines Kurses: find({ sid, n, v }) → nta | null */
export async function ntaOf(H, classId) {
  if (!classId) return { find: () => null, n: 0, L: [] };
  let R = []; try { R = (await loadClass(H, classId)).roster || []; } catch (er) { }
  const L = R.filter(r => r.nta), bySid = new Map(L.map(r => [r.sid, r.nta])), byKey = new Map(L.map(r => [nkey(r), r.nta]));
  return { n: L.length, L, find: r => (r?.sid && bySid.get(r.sid)) || (r && byKey.get(nkey(r))) || null };
}
export async function loadClass(H, id) {
  const { S, api, K } = H, r = await api('cl_get', { id });
  let roster = r.roster_enc ? await K.open(S.priv, r.roster_enc) : [];
  if (roster.some(x => !x.sid)) { // Liste aus einer Prüfung übernommen: feste Kennungen vergeben (für die eigenen Noten)
    roster = keepSids([], roster); const c = r.class;
    try { await api('cl_save', { id: c.id, name: c.name, fach_id: c.fach_id || 0, gewicht: c.gewicht, roster_enc: await K.seal(S.keys.pub_key, roster), roster_n: rosterN(roster) }); } catch (er) { }
  }
  let marks = { v: 1, e: [], map: {}, ov: {}, cols: [] }; try { marks = await openMarks(H, r.marks_enc); } catch (er) { }
  let pp = null; try { if (r.drop?.data_enc) pp = await K.open(S.priv, r.drop.data_enc); } catch (er) { pp = { error: true, items: [] }; }
  for (const e of r.exams) { try { e.notes = e.notes_enc ? await K.open(S.priv, e.notes_enc) : null; } catch (er) { e.notes = null; } delete e.notes_enc; }
  return { c: r.class, roster, exams: r.exams, marks, rev: r.marks_rev || 0, drop: r.drop, pp };
}

/* ---------- Anlegen und Bearbeiten: app/kmodul.js (Klasse, Fachklasse, Kurs) ---------- */
export { classForm };

/* ---------- Eine Klasse: Notenübersicht und Prüfungen ---------- */
export async function viewClass(H, id, keep) {
  const { main, esc } = H;
  if (!keep) main.innerHTML = '<p class="help">entschlüsselt …</p>';
  let D; try { D = keep || await loadClass(H, id); } catch (er) { main.innerHTML = `<a class="back" href="#/klassen">‹ Kurse</a><p class="err">${esc(er.message)}</p>`; return; }
  drawClass(H, D);
}
function gradeModel(D) {
  const { roster, exams, c } = D, gw = c.gewicht || 2;
  const cols = exams.filter(e => e.art !== 'Übungsprüfung' || e.notes); // Übungsprüfungen nur, wenn ausgewertet (zählen nicht)
  const bySid = new Map(roster.map((r, i) => [r.sid, i])), byName = new Map(roster.map((r, i) => [nkey(r), i]));
  const cell = roster.map(() => ({})), extra = [];
  for (const e of cols) for (const row of e.notes?.rows || []) {
    const i = row.sid && bySid.has(row.sid) ? bySid.get(row.sid) : byName.get(nkey(row));
    if (i == null) extra.push({ e, row }); else cell[i][e.id] = row;
  }
  const skalen = new Set(cols.filter(e => e.notes).map(e => e.skala)), pkt = skalen.has('punkte') && !skalen.has('noten');
  const man = roster.map(() => []), lost = [];
  const PP = ppMarks(D);
  for (const m of [...D.marks.e, ...PP.list].sort((a, b) => (a.d || '').localeCompare(b.d || ''))) { const i = bySid.get(m.sid); if (i == null) lost.push(m); else man[i].push(m); }
  const arts = MART.map(a => a[0]).filter(a => man.some(L => L.some(m => m.art === a && !m.c)));
  const imp = (D.marks.cols || []).slice().sort((a, b) => (a.d || '').localeCompare(b.d || '')), icell = man.map(L => Object.fromEntries(L.filter(m => m.c).map(m => [m.c, m])));
  const order = [...cols.map(e => ({ e, d: e.datum })), ...imp.map(c => ({ c, d: c.d }))].sort((a, b) => (a.d || '').localeCompare(b.d || ''));
  const vals = (i, w, set) => [...cols.filter(e => set.has(e.art)).map(e => cell[i][e.id]?.nw ? null : cell[i][e.id]?.note), ...man[i].filter(m => m.w === w).map(m => markVal(m.n, pkt))].filter(x => x != null);
  const avgG = i => mean(vals(i, 'g', GROSS)), avgK = i => mean(vals(i, 'k', KLEIN));
  const total = i => { const g = avgG(i), k = avgK(i); return g == null ? k : k == null ? g : (gw * g + k) / (gw + 1); };
  return { gw, cols, cell, extra, skalen, pkt, man, lost, arts, avgG, avgK, total, PP, imp, icell, order };
}
/** Noten eines Kurses: Tabelle mit allen Leistungsnachweisen, in root gezeichnet (eigene Seite oder Bereich „Noten“ der Kursseite) */
export function notenMount(H, D, root) {
  const { S, esc, fmtDate } = H;
  const { c, roster, exams } = D, G = gradeModel(D), { gw, cols, cell, extra, skalen, pkt, man, arts } = G;
  const ihead = c => `<th class="k-ex k-imp"><button type="button" data-ic="${esc(c.id)}" title="${esc(`${c.t} vom ${fmtDate(c.d)} · ${c.w === 'g' ? 'großer' : 'kleiner'} Leistungsnachweis – antippen zum Bearbeiten`)}"${c.w === 'g' ? ' class="g"' : ''}>${esc(c.t.length > 12 ? c.t.slice(0, 11) + '…' : c.t)}<br><span>${esc(short(c.d))}</span></button></th>`;
  const ival = (c, m) => m ? `<b>${esc(m.n)}</b>` : '<span class="help">–</span>';
  const head = e => `<th class="k-ex${e.art === UEB ? ' k-ueb' : ''}"><a href="#/p/${e.id}" title="${esc(`${e.art} ${e.fach} vom ${fmtDate(e.datum)}${e.titel ? ' – ' + e.titel : ''}${e.art === UEB ? ' (zählt nicht für den Durchschnitt)' : ''}`)}">${esc(KURZ[e.art] || e.art)}<br><span>${esc(short(e.datum))}</span></a></th>`;
  const val = (e, x) => !e.notes ? (['beendet', 'veroeffentlicht'].includes(e.status) ? '<span class="help" title="Auswertung öffnen, dann erscheinen die Noten">?</span>' : '<span class="help">·</span>') : x ? `${x.nw ? `<span class="k-ueb" title="nicht gewertet – fiktive Leistung, zählt nicht">(${x.note})</span>` : e.art === UEB ? `<span class="k-ueb" title="Übungsprüfung – zählt nicht">(${x.note})</span>` : `<b>${x.note}</b>`}${x.tt ? '<sup title="Täuschungsversuch">T</sup>' : ''}${x.pending ? '<sup title="noch nicht alles bewertet">*</sup>' : ''}` : '<span class="help">–</span>';
  const mk = m => `<span class="k-mk${m.w === 'g' ? ' g' : m.w === '0' ? ' o' : ''}${m.src ? ' pp' : ''}" title="${esc(`${m.art} ${fmtDate(m.d)}${m.t ? ' – ' + m.t : ''}${m.w === 'g' ? ' (groß)' : m.w === '0' ? ' (zählt nicht)' : ''}${m.src ? ' · aus PlanPad' : ''}`)}">${esc(m.n)}</span>`;
  const pend = cols.filter(e => !e.notes && ['beendet', 'veroeffentlicht'].includes(e.status));
  root.innerHTML = `<section class="card"><div class="bar"><h2 style="margin:0">Noten</h2>${roster.length ? '<button class="btn sm" id="kmk">＋ Noten eintragen</button><button class="btn sm" id="kimp" title="Ergebnisse eines Leistungsnachweises als CSV (Nachname, Vorname, Note)">⤒ Noten importieren</button>' : ''}${D.drop || S.user.prefs?.planpad ? `<button class="btn sm${D.drop ? ' pp-on' : ''}" id="kpp" title="Noten mit Notizen aus PlanPad übernehmen">${D.drop ? `⇄ PlanPad${D.pp?.items ? ` · ${D.pp.items.length}` : ''}` : '⇄ PlanPad verbinden'}</button>` : ''}<span class="sp"></span><span class="help">Ø groß : klein = ${gw} : 1</span></div>
      ${!roster.length ? `<p class="help">Noch keine Namen – über ${D.el ? '„Mehr“ › ' : ''}„Kurs bearbeiten“ eintragen oder die Klassenliste einlesen.</p>`
        : `<div class="scroll-x"><table class="k-tab"><tr><th>Name</th>${G.order.map(o => o.e ? head(o.e) : ihead(o.c)).join('')}${arts.map(a => `<th class="k-man" title="${esc(a)} (eigene Noten)">${esc(MKURZ[a])}</th>`).join('')}<th class="k-avg">Ø groß</th><th class="k-avg">Ø klein</th><th class="k-avg">Gesamt</th></tr>
        ${roster.map((r, i) => `<tr><td class="k-who" data-i="${i}" title="Noten von ${esc(r.v)} ${esc(r.n)} ansehen und eintragen"><b>${esc(r.n)}</b>, ${esc(r.v)}${r.test ? ' <span class="chip u-test" title="Testschüler: zählt in keiner Statistik">🧪 Test</span>' : ''}${ntaChips(esc, r.nta)}</td>${G.order.map(o => o.e ? `<td>${val(o.e, cell[i][o.e.id])}</td>` : `<td>${ival(o.c, G.icell[i][o.c.id])}</td>`).join('')}${arts.map(a => `<td class="k-man" data-i="${i}">${man[i].filter(m => m.art === a && !m.c).map(mk).join(' ') || '<span class="help">·</span>'}</td>`).join('')}<td class="k-avg">${fmt(G.avgG(i))}</td><td class="k-avg">${fmt(G.avgK(i))}</td><td class="k-avg"><b>${fmt(G.total(i))}</b></td></tr>`).join('')}
        <tr class="k-foot"><td>Kurs-Ø</td>${G.order.map(o => o.e ? `<td>${o.e.notes ? paren(o.e, fmt(mean(o.e.notes.rows.filter(x => !x.nw).map(x => x.note).filter(x => x != null)), 1)) : ''}</td>` : `<td>${fmt(mean(G.icell.map((r, i) => roster[i].test ? null : markVal(r[o.c.id]?.n, pkt)).filter(x => x != null)), 1)}</td>`).join('')}${arts.map(a => `<td>${fmt(mean(man.flatMap((L, i) => roster[i].test ? [] : L.filter(m => m.art === a && m.w !== '0').map(m => markVal(m.n, pkt))).filter(x => x != null)), 1)}</td>`).join('')}<td class="k-avg"></td><td class="k-avg"></td><td class="k-avg">${fmt(mean(roster.map((r, i) => r.test ? null : G.total(i)).filter(x => x != null)))}</td></tr></table></div>
        <p class="help">Auf einen Namen tippen: alle Noten dieser Person, eigene Noten eintragen oder ändern. ${pkt ? 'Notenpunkte 0–15. ' : skalen.size > 1 ? '⚠ Noten und Notenpunkte gemischt – Durchschnitte nur bedingt sinnvoll. ' : 'Tendenzen zählen ±0,25 (2- = 2,25). '}„–“ nicht teilgenommen · „·“ noch nicht ausgewertet · „?“ ausgewertet, aber die Noten fehlen noch: Auswertung einmal öffnen${pend.length ? ` (${pend.map(e => `<a href="#/p/${e.id}">${esc(KURZ[e.art] || e.art)} ${esc(short(e.datum))}</a>`).join(', ')})` : ''} · * noch nicht alles bewertet · (Note) Übungsprüfung, zählt nicht für den Durchschnitt · <span class="k-mk g">fett</span> groß, <span class="k-mk o">grau</span> zählt nicht${D.drop ? ', <span class="k-mk pp">blau</span> aus PlanPad' : ''}.</p>
        ${extra.length ? `<p class="help">⚠ Nicht in der Namensliste: ${extra.map(x => `${esc(x.row.v)} ${esc(x.row.n)} (${esc(KURZ[x.e.art] || x.e.art)} ${esc(short(x.e.datum))}: ${x.row.note})`).join(', ')} – Name in der Auswertung zuordnen oder in der Klasse ergänzen.</p>` : ''}
        ${D.pp?.items ? `<div class="pp-info${G.PP.odd ? ' odd' : ''}">
          ${G.PP.odd ? `<p><b>⚠ Ist das die richtige Klasse?</b> Nur ${G.PP.ok + G.PP.sugg.length} von ${G.PP.names.length} Namen aus PlanPad passen zu dieser Klasse.</p>` : ''}
          <p>⇄ Noten aus PlanPad-Klasse <b>„${esc(D.pp.c || '?')}“</b>${D.drop?.updated ? ` · zuletzt ${esc(new Date(D.drop.updated * 1000).toLocaleString('de-DE', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }))}` : ''} · ${G.PP.ok} von ${G.PP.names.length} Namen zugeordnet${G.PP.sugg.length ? ` · <b>${G.PP.sugg.length} Vorschl${G.PP.sugg.length === 1 ? 'ag' : 'äge'} prüfen</b>` : ''}${G.PP.open.length - G.PP.sugg.length > 0 ? ` · ${G.PP.open.length - G.PP.sugg.length} ohne Zuordnung` : ''}</p>
          <div class="btns"><button class="btn sm${G.PP.open.length ? ' pri' : ''}" id="kmap">Zuordnung ${G.PP.open.length ? 'prüfen' : 'ansehen'}</button>${G.PP.odd ? '<button class="btn sm ghost danger" id="kppoff">Verbindung trennen</button>' : ''}</div>
          ${G.PP.open.length ? '<p class="help">Noten ohne bestätigte Zuordnung zählen nicht.</p>' : ''}</div>` : ''}
        ${D.pp?.error ? '<p class="help">⚠ Der Stand aus PlanPad ließ sich nicht entschlüsseln.</p>' : ''}
        ${G.lost.length ? `<p class="help">⚠ ${G.lost.length} eigene Note${G.lost.length === 1 ? '' : 'n'} gehör${G.lost.length === 1 ? 't' : 'en'} zu Namen, die nicht mehr in der Liste stehen.</p>` : ''}`}
    </section>`;
  if ($('#kmk')) $('#kmk').onclick = () => massDialog(H, D, G);
  if ($('#kimp')) $('#kimp').onclick = () => importDialog(H, D, G);
  root.querySelectorAll('[data-ic]').forEach(b => b.onclick = () => colDialog(H, D, G, D.marks.cols.find(c => c.id === b.dataset.ic)));
  if ($('#kpp')) $('#kpp').onclick = () => ppDialog(H, D);
  if ($('#kmap')) $('#kmap').onclick = () => mapDialog(H, D, G);
  if ($('#kppoff')) $('#kppoff').onclick = () => ppDialog(H, D);
  root.querySelectorAll('.k-who, td.k-man').forEach(td => td.onclick = () => personDialog(H, D, +td.dataset.i));
}
/** neu zeichnen, wo die Noten gerade stehen */
function drawClass(H, D) { if (D.el) { const el = D.el.isConnected ? D.el : document.getElementById('kNo'); if (el) { D.el = el; notenMount(H, D, el); } return; } pageClass(H, D); }
/** eigene Seite (ohne Modul Unterricht): Noten und Prüfungen */
function pageClass(H, D) {
  const { S, main, esc, api, toast } = H, { c, roster, exams } = D; S.exFrom = 0;
  main.innerHTML = `<a class="back" href="#/klassen">‹ Kurse</a>
    <h1>${esc(c.name)}${c.fach ? ' ' + esc(c.fach) : ''}</h1><p class="sub">Schuljahr ${esc(c.schuljahr)} · ${rosterN(roster)} Schüler:innen${roster.length > rosterN(roster) ? ` (+ ${roster.length - rosterN(roster)} Test)` : ''} · ${exams.length} Prüfung${exams.length === 1 ? '' : 'en'} <span class="c-lock">🔒 Namen und Noten nur für dich lesbar</span></p>
    <div class="bar"><button class="btn pri" id="kx">＋ Neue Prüfung</button><span class="sp"></span><button class="btn" id="ked">✎ Kurs bearbeiten</button><button class="btn ghost danger" id="kdel" aria-label="Kurs löschen" title="Kurs löschen">🗑</button></div>
    <section class="card" id="kPr"><h2>Prüfungen</h2>${PL.exStrip(H, exams)}</section><div id="kNo" style="margin-top:16px"></div>`;
  notenMount(H, D, $('#kNo')); PL.stripEnd(main);
  $('#kPr').onclick = ev => { PL.exClick(H, $('#kPr'), ev, { list: exams, neu: () => H.exNeu(c.id), redo: () => viewClass(H, c.id) }); };
  $('#kx').onclick = () => H.examForm(null, { ...c, roster });
  $('#ked').onclick = () => classForm(H, D, { onSaved: () => viewClass(H, c.id) });
  $('#kdel').onclick = async () => {
    if (exams.length) return toast(`Der Kurs enthält noch ${exams.length} Prüfung${exams.length === 1 ? '' : 'en'}. Lösche sie zuerst oder ordne sie einem anderen Kurs zu.`, 6000);
    if (!confirm(`Kurs ${c.name} löschen? Die Namensliste und die eigenen Noten werden gelöscht.`)) return;
    try { await api('cl_delete', { id: c.id }); toast('🗑 Kurs gelöscht'); location.hash = '#/klassen'; } catch (er) { toast('⚠ ' + esc(er.message)); }
  };
}
const artSel = (v = 'Abfrage') => `<select class="m-art">${MART.map(([a]) => `<option${a === v ? ' selected' : ''}>${a}</option>`).join('')}</select>`;
const wSel = (v = 'k') => `<select class="m-w">${ZAEHLT.map(([k, t]) => `<option value="${k}"${k === v ? ' selected' : ''}>${t}</option>`).join('')}</select>`;
/** Abfrage und Referat zählen klein, Beobachtungen meist nur als Notiz */
const wFor = art => art === 'Beobachtung' ? '0' : 'k';

/** Für mehrere auf einmal: Art, Datum, Thema, dann je Name eine Note */
function massDialog(H, D, G) {
  const { dialog, esc, field, toast, withBusy } = H, { roster } = D;
  const d = dialog('Noten eintragen', `
    <div class="row">${field('Art', artSel())}${field('Datum', `<input type="date" class="m-d" value="${today()}">`)}${field('Zählt als', wSel())}</div>
    ${field('Thema (optional)', '<input type="text" class="m-t" maxlength="120" placeholder="z. B. Referat Hebelgesetz">')}
    <div class="m-list">${roster.map((r, i) => `<label class="m-row"><span><b>${esc(r.n)}</b>, ${esc(r.v)}</span><input type="text" class="m-n" data-i="${i}" maxlength="4" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="–"></label>`).join('')}</div>
    <p class="help">${G.pkt ? 'Notenpunkte 0–15.' : 'Noten 1–6, auch mit Tendenz (2-, 3+) oder Komma (2,5).'} Leere Felder werden übersprungen.</p>
    <div class="err" id="err"></div><button class="btn pri" id="go">Speichern</button>`, { wide: true });
  const art = $('.m-art', d.el), w = $('.m-w', d.el);
  art.onchange = () => { w.value = wFor(art.value); };
  d.el.querySelectorAll('.m-n').forEach(inp => inp.onkeydown = ev => { if (ev.key === 'Enter') { ev.preventDefault(); const n = d.el.querySelector(`.m-n[data-i="${+inp.dataset.i + 1}"]`); (n || $('#go', d.el)).focus(); } });
  $('#go', d.el).onclick = async () => {
    const dt = $('.m-d', d.el).value || today(), t = $('.m-t', d.el).value.trim(), add = [], bad = [];
    d.el.querySelectorAll('.m-n').forEach(inp => { inp.classList.remove('bad'); const v = inp.value.trim(); if (!v) return; if (markVal(v, G.pkt) == null) { inp.classList.add('bad'); bad.push(inp); return; } add.push({ id: newId(), sid: roster[+inp.dataset.i].sid, art: art.value, d: dt, n: v.replace('.', ','), t, w: w.value }); });
    if (bad.length) { $('#err', d.el).textContent = bad.length === 1 ? 'Eine Eingabe ist keine gültige Note.' : `${bad.length} Eingaben sind keine gültigen Noten.`; bad[0].focus(); return; }
    if (!add.length) { $('#err', d.el).textContent = 'Noch keine Note eingetragen.'; return; }
    try { await withBusy('verschlüsselt …', () => saveMarks(H, D, L => L.push(...add))); d.close(); toast(`✓ ${add.length} Note${add.length === 1 ? '' : 'n'} gespeichert`); drawClass(H, D); }
    catch (er) { $('#err', d.el).textContent = er.message; }
  };
  setTimeout(() => $('.m-n', d.el)?.focus(), 50);
}

/** Eine Person: Prüfungsnoten, eigene Noten (ändern, löschen) und neue eintragen */
function personDialog(H, D, i) {
  const { dialog, esc, field, toast, withBusy, fmtDate } = H, r = D.roster[i];
  let G = gradeModel(D), editing = null;
  const d = dialog(esc(`${r.v} ${r.n}`), '<div id="pd"></div>', { wide: true });
  const draw = () => {
    G = gradeModel(D); const ex = G.cols.filter(e => G.cell[i][e.id]), M = G.man[i].slice().reverse(), e0 = M.find(m => m.id === editing);
    $('#pd', d.el).innerHTML = `
      <p class="sub" style="margin-top:0">Ø groß <b>${fmt(G.avgG(i))}</b> · Ø klein <b>${fmt(G.avgK(i))}</b> · Gesamt <b>${fmt(G.total(i))}</b></p>
      ${ex.length ? `<h3>Prüfungen</h3><ul class="m-ul">${ex.map(e => `<li><span>${esc(e.art)} · ${esc(fmtDate(e.datum))}${e.titel ? ' · ' + esc(e.titel) : ''}</span>${G.cell[i][e.id].nw ? `<span class="k-ueb" title="nicht gewertet – fiktive Leistung">(${G.cell[i][e.id].note}) nicht gewertet</span>` : e.art === UEB ? `<span class="k-ueb" title="zählt nicht für den Durchschnitt">(${G.cell[i][e.id].note})</span>` : `<b>${G.cell[i][e.id].note}</b>${G.cell[i][e.id].tt ? ' <span class="help">Täuschungsversuch</span>' : ''}`}</li>`).join('')}</ul>${ex.some(e => e.art === UEB || G.cell[i][e.id].nw) ? '<p class="help">Noten in Klammern zählen nicht für den Durchschnitt (Übungsprüfung oder nicht gewertet).</p>' : ''}` : ''}
      <h3>Eigene Noten</h3>
      ${M.length ? `<ul class="m-ul">${M.map(m => m.c ? `<li><span>${esc((D.marks.cols.find(c => c.id === m.c) || {}).t || 'Leistungsnachweis')} · ${esc(fmtDate(m.d))} · <i>${m.w === 'g' ? 'groß' : 'klein'}</i> <small class="chip">Spalte</small></span><b>${esc(m.n)}</b></li>` : m.src ? `<li><span>${esc(m.art)} · ${esc(fmtDate(m.d))}${m.t ? ' · ' + esc(m.t) : ''} <small class="chip">PlanPad</small>${markVal(m.n, G.pkt) == null ? ' <i>(keine Note erkannt)</i>' : ''}</span><b>${esc(m.n)}</b>${wSel(m.w).replace('class="m-w"', `class="m-w sm" data-ov="${m.id}" title="zählt als"`).replace('kleiner Leistungsnachweis', 'klein').replace('großer Leistungsnachweis', 'groß').replace('zählt nicht (nur Notiz)', 'zählt nicht')}</li>`
        : `<li${m.id === editing ? ' class="on"' : ''}><span>${esc(m.art)} · ${esc(fmtDate(m.d))}${m.t ? ' · ' + esc(m.t) : ''}${m.w === 'g' ? ' · <i>groß</i>' : m.w === '0' ? ' · <i>zählt nicht</i>' : ''}</span><b>${esc(m.n)}</b><button class="btn sm ghost" data-ed="${m.id}" title="ändern">✎</button><button class="btn sm ghost danger" data-del="${m.id}" title="löschen">🗑</button></li>`).join('')}</ul>${M.some(m => m.src) ? '<p class="help">Noten aus PlanPad änderst du in PlanPad; hier nur, wie sie zählen.</p>' : ''}` : '<p class="help">Noch keine.</p>'}
      <h3>${e0 ? 'Note ändern' : 'Neue Note'}</h3>
      <div class="row">${field('Art', artSel(e0?.art))}${field('Datum', `<input type="date" class="m-d" value="${e0?.d || today()}">`)}${field('Note', `<input type="text" class="m-n" maxlength="4" autocomplete="off" autocapitalize="off" value="${esc(e0?.n || '')}" placeholder="${G.pkt ? '0–15' : 'z. B. 2-'}">`)}</div>
      <div class="row">${field('Thema (optional)', `<input type="text" class="m-t" maxlength="120" value="${esc(e0?.t || '')}">`)}${field('Zählt als', wSel(e0?.w))}</div>
      <div class="err" id="err"></div><div class="btns"><button class="btn pri" id="go">${e0 ? 'Änderung speichern' : 'Note speichern'}</button>${e0 ? '<button class="btn" id="cx">Abbrechen</button>' : ''}</div>`;
    const art = $('.m-art', d.el), w = $('.m-w:not([data-ov])', d.el); if (!e0) art.onchange = () => { w.value = wFor(art.value); };
    d.el.querySelectorAll('[data-ov]').forEach(s => s.onchange = async () => {
      const id = s.dataset.ov, v = s.value;
      try { await withBusy('verschlüsselt …', () => saveMarks(H, D, (L, M) => { if (v === 'k') delete M.ov[id]; else M.ov[id] = v; })); draw(); drawClass(H, D); toast('✓ gespeichert'); } catch (er) { $('#err', d.el).textContent = er.message; }
    });
    d.el.querySelectorAll('[data-ed]').forEach(b => b.onclick = () => { editing = b.dataset.ed; draw(); $('.m-n', d.el).focus(); });
    d.el.querySelectorAll('[data-del]').forEach(b => b.onclick = async () => {
      if (!confirm('Diese Note löschen?')) return; const id = b.dataset.del;
      try { await withBusy('verschlüsselt …', () => saveMarks(H, D, L => { const k = L.findIndex(m => m.id === id); if (k >= 0) L.splice(k, 1); })); if (editing === id) editing = null; draw(); drawClass(H, D); toast('🗑 gelöscht'); } catch (er) { $('#err', d.el).textContent = er.message; }
    });
    if ($('#cx', d.el)) $('#cx', d.el).onclick = () => { editing = null; draw(); };
    $('.m-n', d.el).onkeydown = ev => { if (ev.key === 'Enter') { ev.preventDefault(); $('#go', d.el).click(); } };
    $('#go', d.el).onclick = async () => {
      const n = $('.m-n', d.el).value.trim(); if (markVal(n, G.pkt) == null) { $('#err', d.el).textContent = G.pkt ? 'Bitte Notenpunkte 0–15 eintragen.' : 'Bitte eine Note 1–6 eintragen (auch 2-, 3+ oder 2,5).'; return; }
      const m = { id: editing || newId(), sid: r.sid, art: art.value, d: $('.m-d', d.el).value || today(), n: n.replace('.', ','), t: $('.m-t', d.el).value.trim(), w: w.value };
      try { await withBusy('verschlüsselt …', () => saveMarks(H, D, L => { const k = L.findIndex(x => x.id === m.id); if (k >= 0) L[k] = m; else L.push(m); })); editing = null; draw(); drawClass(H, D); toast('✓ gespeichert'); }
      catch (er) { $('#err', d.el).textContent = er.message; }
    };
  };
  draw();
}

/* ---------- PlanPad verbinden ---------- */
const b64u = s => btoa(String.fromCharCode(...new TextEncoder().encode(s))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
function ppDialog(H, D) {
  const { S, api, dialog, esc, toast, fmtDate, withBusy } = H, c = D.c, name = `${c.name}${c.fach ? ' ' + c.fach : ''}`;
  const when = t => t ? new Date(t * 1000).toLocaleString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '';
  const d = dialog('PlanPad verbinden', '<div id="ppd"></div>', { wide: true });
  const show = code => {
    $('#ppd', d.el).innerHTML = `
      ${code ? `<p><b>Verbindungscode für ${esc(name)}</b> – in PlanPad in der Klasse unter ☰ Klasse → „Mit probe verbinden“ einfügen:</p>
        <textarea id="ppc" rows="4" readonly class="mono" style="width:100%;font-size:12px">${esc(code)}</textarea>
        <div class="btns"><button class="btn pri" id="ppcopy">Code kopieren</button></div>
        <p class="help">Der Code erscheint nur jetzt. Er erlaubt PlanPad nur, Noten in diese Klasse zu <b>schreiben</b> – lesen kann damit niemand etwas.</p>`
      : D.drop ? `<p>Verbunden seit ${esc(when(D.drop.created))}. ${D.drop.updated ? `Zuletzt empfangen: <b>${esc(when(D.drop.updated))}</b> aus PlanPad-Klasse <b>„${esc(D.pp?.c || '?')}“</b> · ${D.pp?.items?.length ?? 0} Noten.` : 'Aus PlanPad ist noch nichts angekommen.'}</p>`
      : `<p>PlanPad schickt die <b>Noten mit Notiz, Art und Datum</b> dieser Klasse hierher. Sie erscheinen in der Notentabelle beim passenden Namen.</p>`}
      <ul class="help" style="margin:8px 0 12px;padding-left:18px">
        <li>Nur Noten, keine anderen Notizen, Fotos, Sitzpläne oder Beobachtungen.</li>
        <li>PlanPad verschlüsselt vor dem Senden mit deinem probe-Schlüssel. Der Server sieht nur Zeitpunkt und Größe.</li>
        <li>Nur in eine Richtung: probe schickt nichts an PlanPad. Gesendet wird der jeweils aktuelle Stand (Änderungen und Löschungen in PlanPad kommen mit).</li>
      </ul>
      <div class="btns">${D.drop ? '<button class="btn" id="ppnew">Neuen Code erzeugen</button><button class="btn ghost danger" id="ppdel">Verbindung trennen</button>' : '<button class="btn pri" id="ppnew">Verbindungscode erzeugen</button>'}</div>`;
    if ($('#ppcopy', d.el)) $('#ppcopy', d.el).onclick = async () => { try { await navigator.clipboard.writeText(code); toast('✓ kopiert'); } catch (er) { $('#ppc', d.el).select(); document.execCommand('copy'); toast('✓ kopiert'); } };
    if ($('#ppnew', d.el)) $('#ppnew', d.el).onclick = async () => {
      if (D.drop && !confirm('Neuen Code erzeugen? Der bisherige gilt dann nicht mehr – PlanPad muss neu verbunden werden.')) return;
      try {
        const r = await withBusy('…', () => api('cl_drop_new', { id: c.id }));
        const cd = 'PROBE1.' + b64u(JSON.stringify({ v: 1, u: new URL('drop.php', location.href).href, t: r.token, k: S.keys.pub_key, c: name }));
        D.drop = { created: Math.floor(Date.now() / 1000), updated: null, n: 0 }; D.pp = null; show(cd); drawClass(H, D);
      } catch (er) { toast('⚠ ' + esc(er.message)); }
    };
    if ($('#ppdel', d.el)) $('#ppdel', d.el).onclick = async () => {
      if (!confirm('Verbindung zu PlanPad trennen? Die übernommenen PlanPad-Noten verschwinden aus der Tabelle.')) return;
      try { await api('cl_drop_del', { id: c.id }); D.drop = null; D.pp = null; d.close(); drawClass(H, D); toast('Verbindung getrennt'); } catch (er) { toast('⚠ ' + esc(er.message)); }
    };
  };
  show(null);
}
/** Zuordnung PlanPad-Name → Name der Klasse: genaue Treffer von selbst, Vorschläge (nur Vorname) erst nach Bestätigung, alles änderbar */
function mapDialog(H, D, G) {
  const { dialog, esc, toast, withBusy } = H, N = G.PP.names.slice().sort((a, b) => ({ offen: 0, aus: 2 }[a.st] ?? 1) - ({ offen: 0, aus: 2 }[b.st] ?? 1) || `${a.x.n} ${a.x.v}`.localeCompare(`${b.x.n} ${b.x.v}`, 'de'));
  const label = z => z.st === 'genau' ? '<span class="chip good">passt genau</span>' : z.st === 'bestätigt' ? '<span class="chip">von dir zugeordnet</span>' : z.st === 'aus' ? '<span class="chip">nicht zuordnen</span>' : z.guess ? '<span class="chip warn">? Vorschlag</span>' : '<span class="chip warn">offen</span>';
  const sel = z => { const v = z.sid || z.guess || ''; return `<option value="-"${z.st === 'aus' ? ' selected' : ''}>– nicht zuordnen –</option>${z.st === 'offen' && !z.guess ? '<option value="" selected>– bitte wählen –</option>' : ''}${D.roster.map(r => `<option value="${esc(r.sid)}"${r.sid === v && z.st !== 'aus' ? ' selected' : ''}>${esc(r.n)}, ${esc(r.v)}</option>`).join('')}`; };
  const d = dialog('PlanPad-Zuordnung', `<p class="help">Links die Namen aus PlanPad-Klasse „${esc(D.pp?.c || '?')}“ (mit Anzahl Noten), rechts der Name in dieser Klasse. Gleicher Vor- und Nachname passt von selbst; alles andere zählt erst, wenn du es hier speicherst.</p>
    <div class="m-list pp-map">${N.map((z, i) => `<label class="m-row"><span><b>${esc(z.x.n || '')}</b>${z.x.n ? ', ' : ''}${esc(z.x.v || '')} <small>(${z.n})</small><br>${label(z)}</span><select data-i="${i}">${sel(z)}</select></label>`).join('')}</div>
    <div class="err" id="err"></div><button class="btn pri" id="go">Zuordnung speichern</button>`, { wide: true });
  $('#go', d.el).onclick = async () => {
    const set = [];
    d.el.querySelectorAll('select[data-i]').forEach(s => { const z = N[+s.dataset.i], v = s.value; if (v === '') return; if (v === z.exact) { if (D.marks.map[z.k]) set.push([z.k, null]); return; } if (v !== D.marks.map[z.k]) set.push([z.k, v]); });
    if (!set.length) { d.close(); return; }
    try { await withBusy('verschlüsselt …', () => saveMarks(H, D, (L, M) => { for (const [k, v] of set) { if (v == null) delete M.map[k]; else M.map[k] = v; } })); d.close(); drawClass(H, D); toast('✓ Zuordnung gespeichert'); }
    catch (er) { $('#err', d.el).textContent = er.message; }
  };
}

/* ---------- Leistungsnachweis als eigene Spalte: CSV importieren (Nachname, Vorname, Note) oder von Hand ---------- */
/** CSV/Text → [{n, v, g}]: Trennzeichen ; Tab oder , – Kopfzeile wird erkannt; „2,5“ in Komma-Dateien wird wieder zusammengesetzt */
export function parseGradeCsv(text) {
  const lines = String(text || '').replace(/^﻿/, '').split(/\r?\n/).map(l => l.trim()).filter(Boolean); if (!lines.length) return [];
  const sep = [';', '\t', ','].find(s => lines.slice(0, 5).every(l => l.includes(s))) || ';';
  const cells = l => { const out = []; let cur = '', q = false; for (const ch of l) { if (ch === '"') q = !q; else if (ch === sep && !q) { out.push(cur.trim()); cur = ''; } else cur += ch; } out.push(cur.trim()); return out; };
  let rows = lines.map(cells), iN = 0, iV = 1, iG = 2;
  const h = rows[0].map(x => x.toLowerCase());
  if (h.some(x => /name|note|punkte/.test(x))) {
    const f = re => h.findIndex(x => re.test(x));
    iV = f(/vorname|rufname/); iN = f(/nachname|familienname|^name$|schüler/); iG = f(/note|punkte|ergebnis/);
    if (iN < 0) iN = 0; if (iV < 0) iV = iN === 0 ? 1 : 0; if (iG < 0) iG = h.length - 1; rows = rows.slice(1);
  }
  return rows.map(r => {
    let g = r[iG] ?? '';
    if (sep === ',' && r.length === iG + 2 && /^[0-6]$/.test(r[iG] || '') && /^\d{1,2}$/.test(r[iG + 1] || '')) g = `${r[iG]},${r[iG + 1]}`; // 2,5 ohne Anführungszeichen
    return { n: r[iN] || '', v: r[iV] || '', g: String(g).trim() };
  }).filter(x => x.n || x.v);
}
function importDialog(H, D, G) {
  const { dialog, esc, field, pickFile } = H;
  const d = dialog('Noten importieren', `
    ${field('Titel der Arbeit', '<input type="text" id="it" maxlength="60" placeholder="z. B. AKL Kräftegleichgewicht">')}
    <div class="row">${field('Art', '<select id="iw"><option value="k">kleiner Leistungsnachweis</option><option value="g">großer Leistungsnachweis</option></select>')}${field('Geschrieben am', `<input type="date" id="id" value="${today()}">`)}</div>
    ${field('Noten als CSV', '<textarea id="ic" rows="6" placeholder="Nachname;Vorname;Note – je Zeile (auch mit Komma oder Tab getrennt)"></textarea>', 'Datei wählen oder Inhalt einfügen. Eine Kopfzeile (Nachname, Vorname, Note) wird erkannt.')}
    <div class="btns" style="margin:-4px 0 10px"><button class="btn sm" id="ifile">⤒ CSV-Datei wählen</button></div>
    <div class="err" id="err"></div><button class="btn pri" id="go">Weiter: Zuordnung prüfen</button>`, { wide: true });
  $('#ifile', d.el).onclick = () => pickFile('.csv,.txt,text/csv,text/plain', async f => { $('#ic', d.el).value = await f.text(); });
  $('#go', d.el).onclick = () => {
    const t = $('#it', d.el).value.trim(), rows = parseGradeCsv($('#ic', d.el).value);
    if (!t) { $('#err', d.el).textContent = 'Bitte einen Titel eintragen.'; $('#it', d.el).focus(); return; }
    if (!rows.length) { $('#err', d.el).textContent = 'In der CSV wurden keine Zeilen erkannt (Nachname, Vorname, Note).'; return; }
    d.close(); colDialog(H, D, G, null, { t, w: $('#iw', d.el).value, d: $('#id', d.el).value || today(), rows });
  };
}
/** Spalte bearbeiten (col) oder neu aus dem Import (imp): Kopf, je Name eine Note; Zuordnung der CSV-Zeilen sichtbar und korrigierbar */
async function colDialog(H, D, G, col, imp) {
  const { dialog, esc, field, toast, withBusy } = H, { roster } = D;
  const val = roster.map(r => col ? (D.marks.e.find(m => m.c === col.id && m.sid === r.sid)?.n || '') : ''), from = roster.map(() => null), rest = [];
  if (imp) {
    const { matchRoster } = await import('./names.js');
    const people = imp.rows.map((x, k) => ({ id: k, v: x.v, n: x.n })), M = matchRoster(roster, people);
    imp.rows.forEach((x, k) => { const hit = M.byPerson.get(k); if (hit) { val[hit.idx] = x.g; from[hit.idx] = hit.exact ? null : `${x.n}, ${x.v}`; } else rest.push(x); });
  }
  const C = col || imp, n = imp ? imp.rows.length - rest.length : 0, fuzzy = from.filter(Boolean).length;
  const opts = `<option value="">– zuordnen zu … –</option>${roster.map((r, i) => `<option value="${i}">${esc(r.n)}, ${esc(r.v)}</option>`).join('')}`;
  const d = dialog(col ? 'Leistungsnachweis bearbeiten' : 'Import prüfen', `
    ${field('Titel', `<input type="text" id="ct" maxlength="60" value="${esc(C.t)}">`)}
    <div class="row">${field('Art', `<select id="cw"><option value="k"${C.w !== 'g' ? ' selected' : ''}>kleiner Leistungsnachweis</option><option value="g"${C.w === 'g' ? ' selected' : ''}>großer Leistungsnachweis</option></select>`)}${field('Geschrieben am', `<input type="date" id="cd" value="${esc(C.d)}">`)}</div>
    ${imp ? `<p class="${rest.length || fuzzy ? 'warnbox' : 'help'}">${n} von ${imp.rows.length} Zeilen zugeordnet${fuzzy ? ` · <b>${fuzzy} nicht ganz gleich geschrieben</b> (gelb – bitte prüfen)` : ''}${rest.length ? ` · <b>${rest.length} ohne Treffer</b> (unten)` : ''}.</p>` : ''}
    ${rest.length ? `<p style="margin:8px 0 2px"><b>Ohne Treffer in der Klasse</b> – zuordnen oder weglassen:</p><div class="m-list m-rest">${rest.map((x, k) => `<label class="m-row"><span>${esc(x.n)}, ${esc(x.v)}: <b>${esc(x.g)}</b></span><select data-rest="${k}">${opts}</select></label>`).join('')}</div>` : ''}
    <div class="m-list">${roster.map((r, i) => `<label class="m-row${from[i] ? ' fuzzy' : ''}"${from[i] ? ` title="aus der CSV: ${esc(from[i])}"` : ''}><span><b>${esc(r.n)}</b>, ${esc(r.v)}${from[i] ? ` <small>(CSV: ${esc(from[i])})</small>` : ''}</span><input type="text" class="m-n" data-i="${i}" maxlength="4" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="–" value="${esc(val[i])}"></label>`).join('')}</div>
    <p class="help">${G.pkt ? 'Notenpunkte 0–15.' : 'Noten 1–6, auch 2-, 3+ oder 2,5.'} Leer = nicht mitgeschrieben.</p>
    <div class="err" id="err"></div><div class="btns"><button class="btn pri" id="go">${col ? 'Speichern' : 'Spalte anlegen'}</button>${col ? '<button class="btn ghost danger" id="cdel">Spalte löschen</button>' : ''}</div>`, { wide: true });
  d.el.querySelectorAll('[data-rest]').forEach(s => s.onchange = () => { if (s.value === '') return; const inp = d.el.querySelector(`.m-n[data-i="${s.value}"]`); inp.value = rest[+s.dataset.rest].g; inp.closest('.m-row').classList.add('fuzzy'); });
  d.el.querySelectorAll('.m-n').forEach(inp => inp.onkeydown = ev => { if (ev.key === 'Enter') { ev.preventDefault(); const nx = d.el.querySelector(`.m-n[data-i="${+inp.dataset.i + 1}"]`); (nx || $('#go', d.el)).focus(); } });
  if ($('#cdel', d.el)) $('#cdel', d.el).onclick = async () => {
    if (!confirm(`Spalte „${col.t}“ mit allen ihren Noten löschen?`)) return;
    try { await withBusy('verschlüsselt …', () => saveMarks(H, D, (L, M) => { M.cols = (M.cols || []).filter(c => c.id !== col.id); for (let k = L.length - 1; k >= 0; k--) if (L[k].c === col.id) L.splice(k, 1); })); d.close(); drawClass(H, D); toast('🗑 Spalte gelöscht'); }
    catch (er) { $('#err', d.el).textContent = er.message; }
  };
  $('#go', d.el).onclick = async () => {
    const t = $('#ct', d.el).value.trim(), w = $('#cw', d.el).value, dt = $('#cd', d.el).value || today(), add = [], bad = [];
    if (!t) { $('#err', d.el).textContent = 'Bitte einen Titel eintragen.'; return; }
    const id = col?.id || newId();
    d.el.querySelectorAll('.m-n').forEach(inp => { inp.classList.remove('bad'); const v = inp.value.trim(); if (!v) return; if (markVal(v, G.pkt) == null) { inp.classList.add('bad'); bad.push(inp); return; } add.push({ id: newId(), c: id, sid: roster[+inp.dataset.i].sid, art: 'Leistungsnachweis', d: dt, n: v.replace('.', ','), t, w }); });
    if (bad.length) { $('#err', d.el).textContent = bad.length === 1 ? 'Eine Eingabe ist keine gültige Note.' : `${bad.length} Eingaben sind keine gültigen Noten.`; bad[0].focus(); return; }
    if (!add.length) { $('#err', d.el).textContent = 'Noch keine Note eingetragen.'; return; }
    try {
      await withBusy('verschlüsselt …', () => saveMarks(H, D, (L, M) => {
        M.cols = (M.cols || []).filter(c => c.id !== id); M.cols.push({ id, t, w, d: dt });
        for (let k = L.length - 1; k >= 0; k--) if (L[k].c === id) L.splice(k, 1); L.push(...add);
      }));
      d.close(); drawClass(H, D); toast(`✓ ${t}: ${add.length} Note${add.length === 1 ? '' : 'n'} ${col ? 'gespeichert' : 'übernommen'}`);
    } catch (er) { $('#err', d.el).textContent = er.message; }
  };
}
