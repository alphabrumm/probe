// probe · Teams in der Lernzeit (Lehrkraft): auslosen, ansehen, tauschen, „heute nicht da“, Übersicht für die Tafel; Separationen des Kurses.
// Datenschutz: Die Auslosung (wer mit wem) und die Separationen liegen nur für die Lehrkraft verschlüsselt beim Server (ihr öffentlicher Schlüssel) –
// der Kursschlüssel liegt auch auf den Schüler-Geräten und taugt dafür nicht. Jedes Kind bekommt nur seine eigene Zeile (Teamname und „Vorname N.“
// der anderen im Team, mit dem Kursschlüssel); sie wird gelöscht, sobald die Lernzeit endet. Der Server sieht nie, wer mit wem arbeitet.
import { ic } from './icons.js';
import { drawTeams, teamNames, addToTeams, teamsCheck, shortName, teamSizes } from './teams.js';
import { kcfg, kcfgFields, kcfgWire, kcfgRead, kcfgLine, wishOn, teamsDefault } from './kcfg.js';

const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
let X = {}; // aus unterricht.js: classKey, rosterOf, forSid, isTest, redraw, reload
export const teamsWire = o => { X = o; };

const mainUnit = P => P.units.find(u => u.id === P.lz?.unit) || null;
/** Kinder der Lernzeit: alle der Namensliste (und selbst eingetragene), für die die Einheit gilt. Testschüler getrennt (eigenes Team) */
function kids(P) { const u = mainUnit(P); if (!u) return { real: [], test: [] }; const R = X.rosterOf(P, u).filter(r => X.forSid(u, r.sid)); return { real: R.filter(r => !X.isTest(P, r.sid)), test: R.filter(r => X.isTest(P, r.sid)) }; }
const nameOf = (P, sid) => { const r = (P.roster || []).find(x => x.sid === sid); return r ? shortName(r) : '?'; };
const fullOf = (P, sid) => { const r = (P.roster || []).find(x => x.sid === sid); return r ? `${r.v} ${r.n}`.trim() : '?'; };
/** Team eines Kindes in der laufenden Lernzeit (Name) – für die Spalte „Team“ der Live-Tabelle */
export function teamOf(P, sid) { const T = P.teams; if (!T || T.lz !== P.lz?.id) return null; return T.by?.get(sid) || null; }
export const teamsOn = P => !!(P.lz?.tm && P.teams && P.teams.lz === P.lz.id && P.teams.data?.teams?.length);
function setTeams(P, v, data) { const by = new Map(); for (const t of data?.teams || []) for (const s of t.s) by.set(s, t.n); P.teams = data ? { v, lz: P.lz.id, data, by } : { v, lz: P.lz.id, data: null, by }; }

/* ---------- Separationen (nur für die Lehrkraft verschlüsselt) ---------- */
export async function sepLoad(H, P) {
  const e = P.c?.sep_enc || null; if (P.sepSrc === e && P.sep) return P.sep; let g = [];
  if (e) try { const d = await H.K.open(H.S.priv, e); g = (d?.g || []).filter(x => Array.isArray(x) && x.length >= 2).map(x => x.map(String)); } catch (er) { g = []; }
  P.sepSrc = e; P.sep = g; return g;
}
async function sepSave(H, P, g) {
  const enc = g.length ? await H.K.seal(H.S.keys.pub_key, { v: 1, g }) : ''; await H.api('ut_sep', { id: P.cid, sep_enc: enc }); P.c.sep_enc = enc || null; P.sepSrc = P.c.sep_enc; P.sep = g;
}
/** frühere Auslosungen (neueste zuerst, ohne die laufende Lernzeit): [{ teams: [[sid…]…], names: […] }] */
async function history(H, P) {
  const out = []; let r; try { r = await H.api('ut_lz', { id: P.cid, op: 'teams_hist' }); } catch (er) { return out; }
  for (const h of r.hist || []) { if (h.id === P.lz?.id) continue; try { const d = await H.K.open(H.S.priv, h.teams_enc); out.push({ teams: (d.teams || []).map(t => t.s), names: (d.teams || []).map(t => t.n) }); } catch (er) { } }
  return out;
}
/** neue Auslosung (ohne zu speichern): alle Kinder außer „heute nicht da“; Testschüler bilden ein eigenes Team */
async function fresh(H, P, { size, off = [] }) {
  const K = kids(P), sep = await sepLoad(H, P), hist = await history(H, P), offS = new Set(off);
  const r = drawTeams(K.real.map(x => x.sid).filter(s => !offS.has(s)), { size, sep, hist: hist.map(h => h.teams) });
  const tst = K.test.map(x => x.sid).filter(s => !offS.has(s)), names = teamNames(r.teams.length + (tst.length ? 1 : 0), { avoid: hist[0]?.names || [] });
  const teams = r.teams.map((s, i) => ({ n: names[i], s })); if (tst.length) teams.push({ n: names[names.length - 1], s: tst, test: true });
  return { data: { v: 1, at: Date.now(), size, teams, off: [...offS] }, bad: r.bad };
}
/** speichern: für die Lehrkraft die ganze Auslosung, je Kind nur die eigene Zeile (Kursschlüssel) */
async function save(H, P, data, { onlyNew = false } = {}) {
  const k = await X.classKey(H, P), kidsEnc = {};
  data = { ...data, teams: data.teams.filter(t => t.s.length) };
  for (const t of data.teams) for (const sid of t.s) kidsEnc[sid] = await H.K.sealExamDoc(k, { t: t.n, m: t.s.filter(s => s !== sid).map(s => nameOf(P, s)) });
  const r = await H.api('ut_lz', { id: P.cid, op: 'teams', teams_enc: await H.K.seal(H.S.keys.pub_key, data), kids: kidsEnc, tg: data.size, ...(onlyNew ? { only_new: 1 } : {}) });
  if (r.lz) P.lz = r.lz; if (r.kept) { P.teams = null; await teamsSync(H, P); return false; }
  setTeams(P, P.lz.teams_v, data); return true;
}
/** nach jedem Abgleich: Auslosung holen, wenn sie sich geändert hat; neue Lernzeit mit Teams → von selbst auslosen (einmal) */
export async function teamsSync(H, P) {
  const z = P.lz; if (!z?.started) { P.teams = null; return; }
  if (P.teams && P.teams.lz === z.id && P.teams.v === z.teams_v) return;
  if (P.tmBusy) return; P.tmBusy = true;
  try {
    if (z.teams_v > 0) { const r = await H.api('ut_lz', { id: P.cid, op: 'teams_get' }); let d = null; if (r.teams_enc) try { d = await H.K.open(H.S.priv, r.teams_enc); } catch (er) { d = null; } P.lz.teams_v = r.teams_v; setTeams(P, r.teams_v, d); X.redraw?.(H, P); }
    else if (z.tm && !(P.tmTried ||= new Set()).has(z.id)) { P.tmTried.add(z.id);
      const f = await fresh(H, P, { size: z.tg || 2 }); if (!f.data.teams.length) { setTeams(P, 0, null); return; }
      if (await save(H, P, f.data, { onlyNew: true })) H.toast(`${ic('users')} ${f.data.teams.length} Teams ausgelost${f.bad.length ? ' – ⚠ nicht alle Separationen ließen sich einhalten, bitte prüfen' : ''}`, f.bad.length ? 9000 : 4000);
      X.redraw?.(H, P); }
    else setTeams(P, 0, null);
  } catch (er) { if (z.teams_v === 0) H.toast('⚠ Teams nicht ausgelost: ' + H.esc(er.message), 6000); } finally { P.tmBusy = false; }
}
/** wer zur Lernzeit gehört, schon dabei ist (Stand oder gekoppelt), aber in keinem Team steht und nicht „heute nicht da“ ist */
export function teamless(P) {
  if (!teamsOn(P)) return []; const D = P.teams.data, off = new Set(D.off || []), u = mainUnit(P), K = kids(P), M = P.prog.get(u?.id) || new Map();
  return [...K.real, ...K.test].filter(r => !P.teams.by.has(r.sid) && !off.has(r.sid) && (M.has(r.sid) || r.self)).map(r => r.sid);
}

/* ---------- Zeile in der Karte „Lernzeit“ ---------- */
export function teamsRow(H, P) {
  const z = P.lz; if (!z?.tm) return '';
  const on = teamsOn(P), n = on ? P.teams.data.teams.length : 0, tl = on ? teamless(P) : [];
  const info = on ? `${n} ${n === 1 ? 'Team' : 'Teams'}${z.still ? (z.sm === 'team' ? ' · Eigenarbeit im Team' : ' · erst allein, dann im Team') : ''}` : P.tmBusy ? 'werden ausgelost …' : 'noch nicht ausgelost';
  return `<div class="lz-row lz-teams"><span class="lz-pi">${ic('users')}</span><b>Teams</b><span class="help">${H.esc(info)}</span>${tl.length ? `<button type="button" class="chip warn tm-less" data-tmadd="1" title="Antippen: zuteilen">${tl.length} ohne Team – zuteilen</button>` : ''}<span class="lz-sp"></span>
    ${on ? `<button type="button" class="btn sm" data-tmboard="1" title="Alle Teams groß zeigen – für die Tafel">${ic('board')} Tafel</button>` : ''}<button type="button" class="btn sm${on ? '' : ' pri'}" data-tmdlg="1" title="Teams ansehen, tauschen, neu auslosen">${ic('users')} ${on ? 'Ansehen' : 'Auslosen'}</button></div>`;
}
/** Klicks in der Karte – true, wenn erledigt */
export async function teamsClick(H, P, ev) {
  const b = ev.target.closest('[data-tmdlg],[data-tmboard],[data-tmadd],[data-tmstart]'); if (!b) return false;
  if (b.dataset.tmboard) { teamsBoard(H, P); return true; }
  if (b.dataset.tmadd) { b.disabled = true;
    try { const D = JSON.parse(JSON.stringify(P.teams.data)), sep = await sepLoad(H, P), hist = (await history(H, P)).map(h => h.teams), T = D.teams.filter(t => !t.test).map(t => t.s), L = teamless(P);
      for (const sid of L) { if (X.isTest(P, sid)) { let t = D.teams.find(x => x.test); if (!t) { t = { n: teamNames(1, { avoid: D.teams.map(x => x.n) })[0], s: [], test: true }; D.teams.push(t); } t.s.push(sid); } else if (T.length) addToTeams(T, sid, { sep, hist, size: D.size }); else { D.teams.unshift({ n: teamNames(1, { avoid: D.teams.map(x => x.n) })[0], s: [sid] }); T.push(D.teams[0].s); } }
      await save(H, P, D); H.toast(`✓ ${L.length === 1 ? H.esc(nameOf(P, L[0])) + ' ist' : L.length + ' Kinder sind'} jetzt in einem Team`, 4000); X.redraw?.(H, P); }
    catch (er) { H.toast('⚠ ' + H.esc(er.message)); b.disabled = false; } return true; }
  teamsDialog(H, P); return true;
}

/* ---------- Dialog: Teams ansehen, tauschen, neu auslosen ---------- */
export async function teamsDialog(H, P) {
  const { dialog, esc, toast } = H, z = P.lz; if (!z) return;
  const sep = await sepLoad(H, P);
  let W, dirty = false, sel = null;
  if (teamsOn(P)) W = JSON.parse(JSON.stringify(P.teams.data)); else { W = (await fresh(H, P, { size: z.tg || 2 })).data; dirty = true; }
  W.off = W.off || []; W.size = W.size || z.tg || 2;
  const d = dialog(`${ic('users')} Teams · ${esc(mainUnit(P)?.title || 'Lernzeit')}`, `<div class="tm-bar"><label class="f tm-size">Teamgröße<span class="lz-min"><input type="number" id="tmG" min="2" max="8" step="1" value="${W.size}" inputmode="numeric"></span></label>
      <button class="btn" id="tmNew" title="Alle Teams neu auslosen – wer zuletzt zusammen war, möglichst nicht wieder">${ic('refresh')} Neu auslosen</button><button class="btn" id="tmAbs" title="Fehlende Kinder ankreuzen – danach wird neu ausgelost">${ic('user')} Heute fehlen …</button><button class="btn" id="tmSep" title="Wer auf keinen Fall zusammenarbeiten soll">${ic('shield')} Separationen${sep.length ? ` (${sep.length})` : ''}</button><span class="sp"></span><button class="btn" id="tmBoard">${ic('board')} Tafel</button></div>
    <div id="tmWarn"></div><div class="tm-grid" id="tmGrid"></div>
    <div class="tm-offbox"><b>Heute nicht da</b><div class="tm-off" id="tmOff"></div><p class="help" style="margin:6px 0 0">Kommt ein Kind doch noch: antippen – probe setzt es in ein passendes Team, die anderen bleiben, wie sie sind.</p></div>
    <p class="help" id="tmHelp"></p><div class="err" id="err"></div>
    <div class="btns"><button class="btn ghost danger" id="tmNone" title="Diese Lernzeit ohne Teams – die Kinder sehen kein Team mehr">Heute ohne Teams</button><span class="sp" style="flex:1"></span><button class="btn" data-close>Schließen</button><button class="btn pri" id="tmSave">Speichern</button></div>`, { wide: true });
  const kid = (sid, off = false) => `<button type="button" class="tm-kid${sel === sid ? ' sel' : ''}${X.isTest(P, sid) ? ' test' : ''}" data-sid="${esc(sid)}"${off ? ' data-off="1"' : ''} title="${esc(fullOf(P, sid))}">${esc(nameOf(P, sid))}</button>`;
  const drawD = () => {
    const chk = teamsCheck(W.teams.map(t => t.s), { sep }), badS = new Set(chk.bad.flat());
    $('#tmWarn', d.el).innerHTML = chk.bad.length ? `<p class="tm-warn" role="alert">${ic('warn')} Separation nicht eingehalten: ${chk.bad.map(([a, b]) => `<b>${esc(nameOf(P, a))}</b> und <b>${esc(nameOf(P, b))}</b>`).join(', ')}. Tausche eines der Kinder.</p>` : '';
    $('#tmGrid', d.el).innerHTML = W.teams.map((t, i) => `<div class="tm-card${t.s.some(s => badS.has(s)) && t.s.filter(s => badS.has(s)).length > 1 ? ' bad' : ''}${t.test ? ' test' : ''}" data-ti="${i}"><button type="button" class="tm-name" data-team="${i}" title="${sel ? 'Hierher wechseln' : 'Team'}">${esc(t.n)}${t.test ? ' <small>Test</small>' : ''}<small>${t.s.length}</small></button><div class="tm-kids">${t.s.map(s => kid(s)).join('') || '<span class="help">leer</span>'}</div></div>`).join('') || '<p class="help">Keine Kinder für Teams.</p>';
    $('#tmOff', d.el).innerHTML = W.off.map(s => kid(s, true)).join('') || '<span class="help">niemand</span>';
    $('#tmHelp', d.el).innerHTML = sel ? `<b>${esc(nameOf(P, sel))}</b> gewählt: Tippe ein zweites Kind zum Tauschen, einen Teamnamen zum Wechseln.` : 'Kind antippen, dann ein zweites: Die beiden tauschen. Kind antippen, dann einen Teamnamen: Es wechselt dorthin. Die Kinder sehen ihr Team auf dem iPad, sobald du speicherst.';
    $('#tmSave', d.el).disabled = !dirty; $('#tmSave', d.el).textContent = teamsOn(P) ? 'Speichern' : 'Teams speichern';
    $('#tmNone', d.el).hidden = !teamsOn(P); absBtn();
  };
  const find = sid => { for (const t of W.teams) { const i = t.s.indexOf(sid); if (i >= 0) return [t, i]; } return null; };
  d.el.addEventListener('click', async ev => {
    const tn = ev.target.closest('[data-team]'); if (tn && sel) { const f = find(sel), t = W.teams[+tn.dataset.team]; if (f && t && f[0] !== t) { f[0].s.splice(f[1], 1); t.s.push(sel); W.teams = W.teams.filter(x => x.s.length); dirty = true; } sel = null; return drawD(); }
    const k = ev.target.closest('.tm-kid'); if (!k) return; const sid = k.dataset.sid;
    if (k.dataset.off) { W.off = W.off.filter(s => s !== sid); if (X.isTest(P, sid)) { let t = W.teams.find(x => x.test); if (!t) { t = { n: teamNames(1, { avoid: W.teams.map(x => x.n) })[0], s: [], test: true }; W.teams.push(t); } t.s.push(sid); }
      else { const T = W.teams.filter(t => !t.test); if (T.length) addToTeams(T.map(t => t.s), sid, { sep, size: W.size }); else W.teams.unshift({ n: teamNames(1, { avoid: W.teams.map(x => x.n) })[0], s: [sid] }); }
      sel = null; dirty = true; return drawD(); }
    if (!sel) { sel = sid; return drawD(); } if (sel === sid) { sel = null; return drawD(); }
    const A = find(sel), B = find(sid); if (A && B) { if (A[0] === B[0]) { sel = sid; return drawD(); } A[0].s[A[1]] = sid; B[0].s[B[1]] = sel; dirty = true; } sel = null; drawD();
  });
  $('#tmNew', d.el).onclick = async () => { const g = Math.max(2, Math.min(8, Math.round(+$('#tmG', d.el).value) || 2)); $('#tmNew', d.el).disabled = true;
    try { const f = await fresh(H, P, { size: g, off: W.off }); W = f.data; sel = null; dirty = true; drawD(); } finally { $('#tmNew', d.el).disabled = false; } };
  $('#tmG', d.el).addEventListener('change', () => $('#tmNew', d.el).click());
  const absBtn = () => { $('#tmAbs', d.el).innerHTML = `${ic('user')} Heute fehlen${W.off.filter(s => !X.isTest(P, s)).length ? ` (${W.off.filter(s => !X.isTest(P, s)).length})` : ' …'}`; };
  $('#tmAbs', d.el).onclick = () => absDialog(H, P, W.off, async off => { // ankreuzen → neu auslosen (Separationen und Abwechslung wie immer) → speichern
    const g = Math.max(2, Math.min(8, Math.round(+$('#tmG', d.el).value) || 2)), f = await fresh(H, P, { size: g, off: [...off, ...W.off.filter(s => X.isTest(P, s))] });
    await H.withBusy('Teams werden neu ausgelost und verschlüsselt …', () => save(H, P, f.data)); W = JSON.parse(JSON.stringify(P.teams?.data || f.data)); W.off = W.off || []; W.size = W.size || g; sel = null; dirty = false; drawD();
    toast(`${ic('users')} Neu ausgelost und gespeichert${off.length ? ` – ohne ${off.length === 1 ? '1 fehlendes Kind' : off.length + ' fehlende Kinder'}` : ''}`, 5000); X.redraw?.(H, P); });
  $('#tmSep', d.el).onclick = () => sepDialog(H, P, async () => { const s2 = await sepLoad(H, P); sep.length = 0; sep.push(...s2); $('#tmSep', d.el).innerHTML = `${ic('shield')} Separationen${sep.length ? ` (${sep.length})` : ''}`; drawD(); });
  $('#tmBoard', d.el).onclick = () => teamsBoard(H, P, W);
  $('#tmSave', d.el).onclick = async () => { $('#tmSave', d.el).disabled = true;
    try { await H.withBusy('Teams werden verschlüsselt …', () => save(H, P, W)); d.close(); toast(`${ic('users')} Teams gespeichert – die Kinder sehen ihr Team auf dem iPad${z.still && z.sm !== 'team' ? ' nach der Eigenarbeit' : ''}`, 5000); X.redraw?.(H, P); }
    catch (er) { $('#err', d.el).textContent = er.message; $('#tmSave', d.el).disabled = false; } };
  $('#tmNone', d.el).onclick = async () => { if (!confirm('Diese Lernzeit ohne Teams? Die Kinder sehen dann kein Team mehr.')) return;
    try { const r = await H.api('ut_lz', { id: P.cid, op: 'teams_off' }); P.lz = r.lz; P.teams = null; (P.tmTried ||= new Set()).add(P.lz.id); d.close(); toast('Diese Lernzeit läuft ohne Teams.'); X.redraw?.(H, P); } catch (er) { $('#err', d.el).textContent = er.message; } };
  drawD();
}
/** „Heute fehlen …“: Kinder ankreuzen; „Speichern und neu auslosen“ ruft done(off) */
function absDialog(H, P, off0, done) {
  const { dialog, esc } = H, K = kids(P).real.slice().sort((a, b) => fullOf(P, a.sid).localeCompare(fullOf(P, b.sid), 'de')), on = new Set(off0);
  const d = dialog(`${ic('user')} Heute fehlen …`, `<p class="help" style="margin-top:0">Kreuze an, wer heute nicht da ist. Danach lost probe die Teams neu aus – mit den Separationen des Kurses und möglichst nicht wieder dieselben wie zuletzt.</p>
    <div class="tm-abs">${K.map(k => `<label class="tm-absk"><input type="checkbox" value="${esc(k.sid)}"${on.has(k.sid) ? ' checked' : ''}><span>${esc(fullOf(P, k.sid))}</span></label>`).join('')}</div><p class="err" id="abErr"></p>
    <div class="btns"><span class="help" id="abN" style="flex:1"></span><button class="btn" data-close>Abbrechen</button><button class="btn pri" id="abOk">${ic('refresh')} Speichern und neu auslosen</button></div>`, { wide: true });
  const n = () => { const c = d.el.querySelectorAll('.tm-abs input:checked').length; d.el.querySelector('#abN').textContent = c ? `${c} fehlen · ${K.length - c} da` : `alle ${K.length} da`; };
  d.el.querySelector('.tm-abs').addEventListener('change', n); n();
  d.el.querySelector('#abOk').onclick = async () => { const b = d.el.querySelector('#abOk'); b.disabled = true;
    try { await done([...d.el.querySelectorAll('.tm-abs input:checked')].map(i => i.value)); d.close(); } catch (er) { d.el.querySelector('#abErr').textContent = er.message; b.disabled = false; } };
}
/** Teams ad hoc einschalten (Lernzeit ohne Teams gestartet): Dialog mit frischer Auslosung */
export function teamsStart(H, P) { if (P.lz) { P.lz.tm = true; teamsDialog(H, P); } }

/* ---------- Übersicht für die Tafel ---------- */
export function teamsBoard(H, P, W = null) {
  const { esc } = H, D = W || P.teams?.data; if (!D?.teams?.length) return;
  document.querySelector('.tm-board')?.remove();
  const el = document.createElement('div'); el.className = 'tm-board'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', 'Teams');
  const T = D.teams.filter(t => !t.test && t.s.length);
  el.innerHTML = `<div class="tm-btop"><b>Teams heute</b> · ${esc(P.c.name)}${P.c.fach ? ' ' + esc(P.c.fach) : ''}<span class="sp"></span><button class="btn" data-bclose>Schließen</button></div>
    <div class="tm-bgrid" style="--n:${Math.ceil(Math.sqrt(T.length * 1.6))}">${T.map(t => `<div class="tm-bcard"><b>${esc(t.n)}</b>${t.s.map(s => `<span>${esc(nameOf(P, s))}</span>`).join('')}</div>`).join('')}</div>`;
  document.body.appendChild(el); const close = () => { el.remove(); document.removeEventListener('keydown', key); }, key = ev => { if (ev.key === 'Escape') close(); };
  el.addEventListener('click', ev => { if (ev.target.closest('[data-bclose]')) close(); }); document.addEventListener('keydown', key);
}

/* ---------- „Mit wem klappt es nicht?“ – Wünsche der Kinder (ab Jgst. 8) ---------- */
/** höchstens 10 % der Kursgröße (aufgerundet), mindestens 1 – dieselbe Regel rechnet pathfinder */
export const wishMax = n => Math.max(1, Math.ceil(n * 0.1));
/** Namensliste für die iPads bereitstellen bzw. zurücknehmen (Kennung + „Vorname N.“, Kursschlüssel – nur für den Dialog der Kinder) und die Wünsche lesen.
 *  Ein Wunsch ist nur für die Lehrkraft verschlüsselt; er gilt erst, wenn sie ihn als Separation übernimmt. */
export async function wishSync(H, P) {
  P.wishes = []; if (!P.c || P.c.kind === 'sol') return;
  const R = (P.roster || []).filter(r => !X.isTest(P, r.sid)), on = wishOn(P.c) && R.length >= 3;
  const want = on ? R.map(r => ({ s: r.sid, n: shortName(r) })).sort((a, b) => a.n.localeCompare(b.n, 'de') || (a.s < b.s ? -1 : 1)) : null;
  try { const key = await X.classKey(H, P); let have = null;
    if (P.c.names_enc) try { have = (await H.K.openExamDoc(key, P.c.names_enc))?.l || null; } catch (er) { have = null; }
    if (JSON.stringify(have) !== JSON.stringify(want)) { const enc = want ? await H.K.sealExamDoc(key, { v: 1, l: want }) : ''; await H.api('ut_sep', { id: P.cid, op: 'names', names_enc: enc }); P.c.names_enc = enc || null; if (!want) P.c.wishes = []; }
  } catch (er) { }
  if (!on) return; const known = new Set(R.map(r => r.sid)), max = wishMax(R.length);
  for (const w of P.c.wishes || []) { if (!known.has(w.sid)) continue;
    try { const d = await H.K.open(H.S.priv, w.data_enc), L = [...new Set((Array.isArray(d?.w) ? d.w : []).map(String))].filter(x => known.has(x) && x !== w.sid).slice(0, max);
      if (L.length) P.wishes.push({ sid: w.sid, w: L, at: +w.at || 0, seen: !!+w.seen }); } catch (er) { } }
}
export const wishNew = P => (P.wishes || []).filter(w => !w.seen).length;

/* ---------- Separationen des Kurses ---------- */
export async function sepDialog(H, P, after = null) {
  const { dialog, esc, toast } = H; let G = (await sepLoad(H, P)).map(g => [...g]), pick = [];
  const R = (P.roster || []).filter(r => !X.isTest(P, r.sid)), known = new Set(R.map(r => r.sid));
  const d = dialog(`${ic('shield')} Separationen · ${esc(P.c.name)}${P.c.fach ? ' ' + esc(P.c.fach) : ''}`, `<p class="help" style="margin-top:0">Wer hier zusammen steht, kommt beim Auslosen <b>nie ins selbe Team</b>. Das sehen nur du – nicht die Kinder, und der Server speichert es nur verschlüsselt mit deinem Schlüssel.</p>
    <div id="spW"></div><div id="spL"></div>
    <fieldset class="prefs"><legend>Neue Separation</legend><p class="help" style="margin:0 0 8px">Tippe nacheinander die Kinder an, die auf keinen Fall zusammenarbeiten sollen.</p><div class="tm-pick" id="spP"></div>
      <div class="btns" style="margin-top:10px"><span class="help" id="spN" style="flex:1"></span><button class="btn pri" id="spAdd" disabled>${ic('plus')} Separation speichern</button></div></fieldset>
    <div class="err" id="err"></div><div class="btns"><button class="btn" data-close>Fertig</button></div>`);
  const W = P.wishes || [], sepd = (a, b) => G.some(g => g.includes(a) && g.includes(b)), day = t => new Date(t * 1000).toLocaleDateString('de-DE', { day: 'numeric', month: 'numeric' });
  const drawW = () => { const el = $('#spW', d.el); if (!W.length) { el.innerHTML = wishOn(P.c) ? '<p class="help tm-wnone">Die Kinder können in pathfinder unter „Mit wem klappt es nicht?“ einzelne Mitschüler:innen nennen. Bisher hat niemand etwas gemeldet.</p>' : ''; return; }
    const cnt = new Map(); for (const w of W) for (const t of w.w) cnt.set(t, (cnt.get(t) || 0) + 1); const multi = [...cnt].filter(([, n]) => n >= 2).sort((a, b) => b[1] - a[1]);
    el.innerHTML = `<fieldset class="prefs tm-wish"><legend>Von den Kindern gemeldet</legend><p class="help" style="margin:0 0 8px">„Mit wem klappt es nicht?“ – das siehst nur du. Nichts davon gilt, bevor du den Wunsch annimmst; das Kind erfährt nur, dass du es gesehen hast.</p>
      ${multi.length ? `<div class="tm-warn">${ic('warn')}<span>Mehrfach genannt: ${multi.map(([t, n]) => `<b>${esc(fullOf(P, t))}</b> (${n}×)`).join(', ')} – vielleicht lohnt ein Gespräch.</span></div>` : ''}
      ${W.filter(w => w.w.some(t => !sepd(w.sid, t))).length > 1 ? `<div class="btns tm-wtop"><span class="help" style="flex:1">${W.length} Kinder haben etwas gemeldet.</span><button type="button" class="btn pri" data-wevery="1" title="Alle offenen Wünsche aller Kinder annehmen">${ic('check')} Alle annehmen</button></div>` : ''}
      <ul class="tm-seps">${W.map((w, i) => { const open = w.w.filter(t => !sepd(w.sid, t));
        return `<li class="tm-wi"><span><b>${esc(fullOf(P, w.sid))}</b> <span class="help">${day(w.at)}${w.seen ? ' · gesehen' : ' · neu'}</span><span class="tm-wn">${w.w.map(t => sepd(w.sid, t) ? `<span class="chip good" title="Diese beiden kommen nie ins selbe Team">${ic('check')} ${esc(fullOf(P, t))}</span>` : `<button type="button" class="btn sm" data-wsep="${i}|${esc(t)}" title="Wunsch annehmen: die beiden kommen beim Auslosen nie ins selbe Team">${esc(fullOf(P, t))} · Wunsch annehmen</button>`).join('')}</span></span>
          ${open.length > 1 ? `<button type="button" class="btn sm pri" data-wall="${i}" title="Alle Wünsche dieses Kindes annehmen">Wünsche annehmen</button>` : ''}${w.seen ? '' : `<button type="button" class="btn sm ghost" data-wseen="${i}" title="Nicht annehmen – das Kind sieht nur „Deine Lehrkraft hat es gesehen“">Gesehen</button>`}</li>`; }).join('')}</ul></fieldset>`; };
  const seenW = async L => { const S = L.filter(w => !w.seen).map(w => w.sid); if (!S.length) return; try { await H.api('ut_sep', { id: P.cid, op: 'wish_seen', sids: S }); for (const w of L) w.seen = true; for (const x of P.c.wishes || []) if (S.includes(x.sid)) x.seen = 1; after?.(); X.redrawHead?.(H, P); } catch (er) { $('#err', d.el).textContent = er.message; } };
  const drawS = () => { drawW();
    $('#spL', d.el).innerHTML = G.length ? `<ul class="tm-seps">${G.map((g, i) => `<li><span>${g.map(s => known.has(s) ? `<b>${esc(fullOf(P, s))}</b>` : '<span class="help">(nicht mehr im Kurs)</span>').join(' <span class="tm-x" aria-label="nicht mit">✕</span> ')}</span><button type="button" class="btn sm ghost" data-spdel="${i}" title="Separation löschen" aria-label="Separation löschen">${ic('trash')}</button></li>`).join('')}</ul>` : '<p class="help">Noch keine Separationen.</p>';
    $('#spP', d.el).innerHTML = R.map(r => `<button type="button" class="tm-kid${pick.includes(r.sid) ? ' sel' : ''}" data-sid="${esc(r.sid)}">${esc(r.v)} ${esc(r.n)}</button>`).join('') || '<span class="help">Die Namensliste ist leer.</span>';
    $('#spAdd', d.el).disabled = pick.length < 2; $('#spN', d.el).textContent = pick.length ? `${pick.map(s => nameOf(P, s)).join(' ✕ ')}` : '';
  };
  const put = async g => { try { await sepSave(H, P, g); G = g.map(x => [...x]); after?.(); } catch (er) { $('#err', d.el).textContent = er.message; } drawS(); };
  d.el.addEventListener('click', ev => {
    const k = ev.target.closest('#spP .tm-kid'); if (k) { const s = k.dataset.sid; pick = pick.includes(s) ? pick.filter(x => x !== s) : [...pick, s]; return drawS(); }
    const del = ev.target.closest('[data-spdel]'); if (del) { const g = G.filter((_, i) => i !== +del.dataset.spdel); return put(g); }
    const ws = ev.target.closest('[data-wsep]'); if (ws) { const [i, t] = ws.dataset.wsep.split('|'), w = W[+i]; if (!w || sepd(w.sid, t)) return; return put([...G, [w.sid, t]]).then(() => seenW([w])).then(drawS); }
    const wa = ev.target.closest('[data-wall]'); if (wa) { const w = W[+wa.dataset.wall]; if (!w) return; return put([...G, ...w.w.filter(t => !sepd(w.sid, t)).map(t => [w.sid, t])]).then(() => seenW([w])).then(drawS); }
    if (ev.target.closest('[data-wevery]')) { const add = [], has = (a, b) => sepd(a, b) || add.some(g => g.includes(a) && g.includes(b)); for (const w of W) for (const t of w.w) if (!has(w.sid, t)) add.push([w.sid, t]);
      if (!add.length) return; return put([...G, ...add]).then(() => seenW(W)).then(() => { drawS(); toast(`✓ ${add.length} ${add.length === 1 ? 'Wunsch' : 'Wünsche'} angenommen – gilt ab der nächsten Auslosung`, 5000); }); }
    const wn = ev.target.closest('[data-wseen]'); if (wn) { const w = W[+wn.dataset.wseen]; if (w) return seenW([w]).then(drawS); }
  });
  $('#spAdd', d.el).onclick = async () => { if (pick.length < 2) return; const g = [...G, [...pick]]; pick = []; await put(g); toast('✓ Separation gespeichert – gilt ab der nächsten Auslosung', 4000); };
  drawS();
}

/* ---------- Vorgaben des Kurses (Mehr › Lernzeit-Vorgaben): dieselben Felder wie in „Erweiterte Einstellungen“ beim Kurs ---------- */
export function kcfgDialog(H, P) {
  const { dialog, api, toast } = H, k0 = kcfg(P.c);
  const d = dialog(`${ic('sliders')} Vorgaben für Lernzeiten · ${H.esc(P.c.name)}${P.c.fach ? ' ' + H.esc(P.c.fach) : ''}`, `${kcfgFields(k0, { kurs: true, wish: teamsDefault(P.c) })}
    <div class="kc-g"><div class="kc-h">Separationen</div><p class="help" style="margin:0 0 8px">Kinder, die auf keinen Fall zusammenarbeiten sollen.</p><button class="btn" id="kcSep">${ic('shield')} Separationen …</button></div>
    <div class="err" id="err"></div><div class="btns"><button class="btn" data-close>Abbrechen</button><button class="btn pri" id="kcOk">Speichern</button></div>`);
  const W = kcfgWire(d.el, k0); let tmOwn = !k0.tmAuto; $('#kcTm', d.el).addEventListener('change', () => { tmOwn = true; });
  $('#kcSep', d.el).onclick = () => sepDialog(H, P);
  $('#kcOk', d.el).onclick = async () => { const cfg = kcfgRead(d.el, { kurs: true, k0, own: W.own }); if (!tmOwn) cfg.tm = null;
    try { const r = await api('ut_kcfg', { id: P.cid, cfg }); P.c.lz_cfg = r.lz_cfg; await wishSync(H, P).catch(() => { }); d.close(); toast(`✓ Vorgaben gespeichert: ${H.esc(kcfgLine(kcfg(P.c)))}`, 6000); } catch (er) { $('#err', d.el).textContent = er.message; } };
}
export { teamSizes };
