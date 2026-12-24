// Jahresplan im Kurs: Lernbereiche des Lehrplans (in der Reihenfolge der Lehrkraft) und eigene Blöcke; Lernzeiten liegen darin.
// Nichts ist Pflicht: Ein Kurs ohne Plan und eine Lernzeit ohne Lernbereich bleiben möglich.
// Speicher: jplans.enc = der Plan (für mehrere Kurse derselbe), verschlüsselt mit einem eigenen Schlüssel je Plan – den haben die Eigentümerin und
// die Kolleg:innen, mit denen sie ihn teilt (lesen oder bearbeiten; Seite „Jahrespläne“: app/jplaene.js). classes.plan_enc = was nur in diesem Kurs
// gilt (Lernzeit → Block, Stunden, Kompetenz-Schwerpunkte) und jplan_mine = Slot → mein Lernpaket – beides nur mit dem persönlichen Schlüssel.
// Jede Änderung am Plan läuft über mut(): Hat inzwischen jemand anderes gespeichert (409), wird sie auf der neuen Fassung noch einmal ausgeführt.
// Im Klartext nur: Kurs folgt Plan Nr. x, wer mit wem teilt. Nie etwas je Kind.
import { ic } from './icons.js';
import { exState, exTodo } from './pliste.js';

const $ = (s, r = document) => r.querySelector(s);
const KI = '<svg class="ki-ico" viewBox="0 0 24 24" width="1.1em" height="1.1em" aria-hidden="true"><path fill="currentColor" d="M10 2.5l1.7 5.3a3 3 0 0 0 1.9 1.9L19 11.5l-5.4 1.8a3 3 0 0 0-1.9 1.9L10 20.5l-1.7-5.3a3 3 0 0 0-1.9-1.9L1 11.5l5.4-1.8a3 3 0 0 0 1.9-1.9z"/><path fill="currentColor" d="M19 1.5l.8 2.2a1.4 1.4 0 0 0 .8.8l2.2.8-2.2.8a1.4 1.4 0 0 0-.8.8l-.8 2.2-.8-2.2a1.4 1.4 0 0 0-.8-.8l-2.2-.8 2.2-.8a1.4 1.4 0 0 0 .8-.8z"/></svg>'; // KI-Sternchen wie in der KI-Korrektur (Knopf .btn.ki)
let LPM = null; const lpl = async () => LPM || (LPM = await import('../vendor/pathfinder/core/pflehrplan.js'));
const bid = () => 'b' + Math.random().toString(36).slice(2, 8);
const jgOf = name => { const m = String(name || '').match(/1[0-3]|[5-9]/); return m ? +m[0] : 0; };
const fmtD = t => t ? new Date(t * 1000).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit' }) : '';
/** Lernzeiten des Kurses für den Plan: ohne angehängte Challenges (sie gehören zu ihrer Lernzeit) */
const unitsOf = P => (P.units || []).filter(u => !u.after_id && !u.with_id).slice().sort((a, b) => (a.started || 0) - (b.started || 0));
/** Vorschlag: eine Lernzeit ab 60 Minuten zählt als 2 Stunden (45 Minuten je Unterrichtsstunde) */
const stdGuess = u => u.started && u.ended && u.ended - u.started >= 3600 ? 2 : 1;
const cur = P => P.jp?.plans?.find(x => x.id === P.c.plan_id) || null;
const stdTxt = n => `${n} Std.`;
/* Planungsslot → Lernzeit: Für die Lehrkraft ist beides dasselbe Ding. Sobald im Kurs die konkrete Lernzeit entstanden ist, verschwindet der Slot;
   wird sie gelöscht oder in einen anderen Block gelegt, ist er wieder da. Gespeichert im Kurs (plan_enc): k.ph = { Slot: 'u<Einheit>' }.
   pl.mine = { Slot: Lernpaket } – aus welchem Slot ein Lernpaket erzeugt wurde: persönlich, je Plan, unabhängig vom Kurs (nächstes Jahr: „In den Kurs legen“). */
const slotMap = P => { const K = P.jp?.k?.u || {}, KX = P.jp?.k?.ex || {}, PH = P.jp?.k?.ph || {}, U = new Set([...(P.units || []).map(u => 'u' + u.id), ...(P.D?.exams || []).map(e => 'e' + e.id)]), at = v => (v[0] === 'e' ? KX : K)[v.slice(1)]?.b; // belegte Slots, deren Lernzeit es noch gibt: Slot → Block
  const M = {}; for (const [ph, v] of Object.entries(PH)) if (typeof v === 'string' && U.has(v) && at(v)) M[ph] = at(v); return M; };
const slotSet = (P, ph, uid) => { const v = /^e/.test(uid) ? String(uid) : 'u' + uid, PH = P.jp.k.ph = P.jp.k.ph || {}; for (const k of Object.keys(PH)) if (PH[k] === v) delete PH[k]; PH[ph] = v; };
/* Prüfungen im Plan. Geplant: Eintrag in blocks[].items mit pr = { art, lb: [Blöcke], w: Zeitraum } – Teil des Plans, also auch für Kolleg:innen sichtbar, mit denen er geteilt ist.
   Echt: k.ex = { Prüfung: { b: Block, in dem sie steht, lb: [geprüfte Blöcke] } } – nur in diesem Kurs, nur mit dem persönlichen Schlüssel; Kolleg:innen sehen davon nichts.
   Prüfungen zählen nicht in den Stundenrichtwert. k.u[Einheit].vb = Prüfung: Verbesserungs-Challenge, steht direkt hinter ihr. */
const ART = { AKL: 'AKL (angekündigter kleiner Leistungsnachweis)' }, PART = ['AKL', 'Kurzarbeit', 'Schulaufgabe', 'Übungsprüfung'];
const isPr = x => !!x?.pr, lzItems = b => (Array.isArray(b?.items) ? b.items : []).filter(x => !x.pr);
/** Prüfungen des Kurses für den Plan: Nachholprüfungen gehören zu ihrer Originalprüfung */
/** ohne das Modul Prüfungen (Einstellung der Lehrkraft) zeigt der Plan keine eigenen Prüfungen; vorgemerkte Plätze bleiben sichtbar, weil sie zum Plan gehören */
const exOn = H => H.S.user?.prefs?.pruefungen !== false;
const examsOf = P => { const L = P.D?.exams || [], I = new Set(L.map(e => e.id)); return L.filter(e => !(e.nach_of && I.has(e.nach_of))); };
const exTime = e => new Date(e.datum + 'T12:00:00').getTime() / 1000;
const bName = b => (b.nr ? b.nr + ' ' : '') + b.t;
/** „prüft 1.1, 1.2“ – mit Nummer, wenn es eine gibt, sonst mit Titel */
const lbTxt = (pl, L) => pl.d.blocks.filter(b => (L || []).includes(b.id)).map(b => b.nr || b.t).join(', ');
/** merken, dass ein Lernpaket aus einem Slot dieses Plans entsteht (schon beim Entwurf „wartet auf die KI-Antwort“) */
export async function planLink(H, P, lpId, slot) {
  try { if (!lpId || !slot || !P.c.plan_id) return; await planLoad(H, P); const pl = cur(P); if (!pl) return;
    if (pl.mine[slot.ph] !== lpId) { pl.mine[slot.ph] = lpId; await H.api('jp_mine', { id: pl.id, enc: await H.K.seal(H.S.keys.pub_key, { m: pl.mine }) }); }
    await lpsLoad(H, P);
  } catch (er) { console.warn('Jahresplan (Lernpaket merken):', er); }
}
/** meine Lernpakete zu den Slots (Titel; ki = Entwurf, wartet auf die KI-Antwort) – gelöschte fehlen, dann ist der Slot wieder leer */
async function lpsLoad(H, P) { P.jp.lps = new Map(); if (!Object.keys(cur(P)?.mine || {}).length) return;
  try { for (const x of (await H.api('lp_list')).items || []) { let m = x.meta; if (typeof m === 'string') try { m = JSON.parse(m); } catch (e) { m = null; } P.jp.lps.set(+x.id, { t: x.title || 'ohne Titel', ki: !!m?.ki }); } } catch (e) { } }
/** zugeklappte Blöcke je Kurs – nur auf diesem Gerät gemerkt */
const zuKey = P => `probe-jp-zu-${P.cid || 'p' + P.c.plan_id}`;
const zuGet = P => { try { return new Set(JSON.parse(localStorage.getItem(zuKey(P)) || '[]')); } catch (e) { return new Set(); } };
const zuSet = (P, S) => { try { localStorage.setItem(zuKey(P), JSON.stringify([...S])); } catch (e) { } };

const openK = async (H, enc) => { const d = await H.K.open(H.S.priv, enc), o = x => (x && typeof x === 'object' && !Array.isArray(x) ? x : {}); return { ...o(d), v: 1, u: o(d?.u), ph: o(d?.ph), ex: o(d?.ex) }; }; // unbekannte Felder bleiben erhalten
export async function planLoad(H, P, force = false) {
  const jp = P.jp = P.jp || {}; if (jp.loaded && !force) return jp;
  jp.k = { v: 1, u: {}, ph: {}, ex: {} };
  if (P.c.plan_enc) try { jp.k = await openK(H, P.c.plan_enc); } catch (e) { console.warn('Jahresplan (Kurs):', e); }
  delete jp.err; try { jp.plans = await loadPlans(H); } catch (e) { jp.plans = []; jp.err = e.message; }
  await lpsLoad(H, P);
  jp.loaded = true; return jp;
}
/** Pläne laden und öffnen (eigene und geteilte); id = nur dieser. Nicht lesbare (neues Schlüsselpaar) kommen mit zu: true */
export async function loadPlans(H, id = 0) {
  const { K, S } = H, r = await H.api('jp_list', id ? { id } : {}), out = [];
  for (const x of r.plans || []) { const { enc, key, mine_enc, ...m } = x, pl = { ...m, kurse: x.kurse || [], mit: x.mit || [], mine: {} };
    try { pl.k = key ? (await K.open(S.priv, key)).k : null; pl.d = key ? await K.openExamDoc(pl.k, enc) : await K.open(S.priv, enc); if (!Array.isArray(pl.d?.blocks)) throw new Error('leer'); } catch (e) { pl.zu = true; pl.d = { name: 'nicht lesbar', blocks: [] }; }
    if (mine_enc) try { const o = await K.open(S.priv, mine_enc); if (o && typeof o.m === 'object') pl.mine = o.m || {}; } catch (e) { }
    if (!pl.zu || !id) out.push(pl); }
  return out;
}
/** neuen Plan anlegen (eigener Schlüssel je Plan) */
export async function createPlan(H, d, mine = null) {
  const { K, S } = H, k = K.newExamKey(), { id } = await H.api('jp_save', { id: 0, enc: await K.sealExamDoc(k, d), key: await K.seal(S.keys.pub_key, { k }) });
  if (mine && Object.keys(mine).length) await H.api('jp_mine', { id, enc: await K.seal(S.keys.pub_key, { m: mine }) }).catch(() => { });
  return id;
}
/** eigene, unabhängige Kopie eines Plans (Kennungen bleiben: gemerkte Lernpakete kommen mit) */
export const copyPlan = (H, pl, name) => createPlan(H, { ...structuredClone(pl.d), name }, pl.mine);
/** Plan ändern: fn(d) ändert eine Kopie (false = nichts zu tun) – bei gleichzeitigem Speichern einer Kolleg:in auf deren Fassung noch einmal */
export async function mut(H, pl, fn) {
  const { K, S } = H; if (!pl.w) throw new Error('Du darfst diesen Jahresplan nur lesen.');
  for (let n = 0; ; n++) {
    const d = structuredClone(pl.d); if (fn(d) === false) return false; const k = pl.k || K.newExamKey();
    try { const r = await H.api('jp_save', { id: pl.id, v: pl.v, enc: await K.sealExamDoc(k, d), ...(pl.k ? {} : { key: await K.seal(S.keys.pub_key, { k }) }) }); pl.d = d; pl.v = r.v; pl.k = k; pl.by_me = true; return true; }
    catch (er) { if (er.status !== 409 || n >= 3) throw er; const f = (await loadPlans(H, pl.id))[0]; if (!f) throw er; Object.assign(pl, f); }
  }
}
export const kz = x => x.kuerzel + (x.name ? ` (${x.name})` : '');
/** „Geteilt von …“ / „Gemeinsam mit …“ in einem Satz (HTML) */
export function mitTxt(H, pl) {
  const { esc } = H; if (pl.own && !pl.mit.length) return '';
  if (!pl.own) return `Geteilt von ${esc(pl.owner + (pl.owner_name ? ` (${pl.owner_name})` : ''))} · ${pl.w ? 'du bearbeitest mit' : 'du kannst lesen, nicht ändern'}`;
  const f = (w, t) => { const L = pl.mit.filter(x => !!+x.w === w); return L.length ? `${t} ${esc(L.map(x => x.kuerzel).join(', '))}` : ''; };
  return 'Geteilt · ' + [f(true, 'bearbeiten mit:'), f(false, 'lesen:')].filter(Boolean).join(' · ');
}
const saveK = async (H, P) => { const enc = await H.K.seal(H.S.keys.pub_key, P.jp.k); await H.api('ut_plan', { id: P.cid, plan_enc: enc }); P.c.plan_enc = enc; };

/** geplante Lernzeit (Slot): leer → Lernpaket erzeugen; gibt es mein Lernpaket schon → in den Kurs legen */
function phRow(H, P, pl, x, W, NK) {
  const { esc } = H, lp = P.jp.lps?.get(+pl.mine[x.id]), sub = x.z || x.s;
  const b = !lp ? `<button type="button" class="btn sm ki" data-jp="phgen" title="Lernpaket für diese Lernzeit mit der KI erzeugen – sie kennt den ganzen Lernbereich und was davor und danach kommt">${KI} Lernpaket erzeugen</button>`
    : lp.ki ? `<button type="button" class="btn sm ki" data-jp="phopen" title="Der Prompt ist erstellt – hier die Antwort der KI einfügen">${KI} Antwort einfügen</button>`
      : NK ? `<button type="button" class="btn sm jp-lp" data-jp="phopen">${ic('edit')} Lernpaket öffnen</button>` : `<button type="button" class="btn sm jp-lp" data-jp="phput" title="Dein Lernpaket startklar in diesen Kurs legen">${ic('plus')} In den Kurs legen</button>`;
  return `<li class="jp-ph" data-ph="${esc(x.id)}"><span class="jp-phc" aria-hidden="true"><svg viewBox="0 0 16 16" width="16" height="16"><circle cx="8" cy="8" r="6.4" pathLength="32"/></svg></span><span class="jp-ut">${esc(x.t)}</span>${sub || (lp && !lp.ki) ? `<span class="help jp-phd">${sub ? `<span>${esc(sub)}</span>` : ''}${lp && !lp.ki ? `<span class="jp-phlp">${ic('box')} ${esc(lp.t)}</span>` : ''}</span>` : ''}<span class="help nowrap jp-phst">${lp && !lp.ki ? 'Lernpaket fertig' : 'geplant'} · ${+x.std || 0} Std.</span><span class="jp-act">${b}${W ? `<button type="button" class="btn sm ghost" data-jp="phdel" aria-label="Geplante Lernzeit entfernen" title="Aus dem Plan entfernen (gilt überall, wo der Plan genutzt wird; dein Lernpaket bleibt)">✕</button>` : ''}</span></li>`;
}

/** geplante Prüfung (Slot) */
function prRow(H, pl, x, W, NK) {
  const { esc } = H, t = lbTxt(pl, x.pr.lb);
  return `<li class="jp-ph jp-pr" data-ph="${esc(x.id)}"><span class="jp-phc" aria-hidden="true">${ic('checkbox')}</span><span class="jp-ut">${esc(x.pr.art)}${x.t ? `: ${esc(x.t)}` : ''}</span>${t ? `<span class="help jp-phd"><span>prüft ${esc(t)}</span></span>` : ''}<span class="help nowrap jp-phst">geplant${x.pr.w ? ` · ${esc(x.pr.w)}` : ''}</span><span class="jp-act">${NK || !exOn(H) ? '' : `<button type="button" class="btn sm jp-lp" data-jp="prgo" title="Prüfung anlegen – die KI bekommt die Lernbereiche und deine gehaltenen Lernzeiten mit">${ic('plus')} Prüfung erstellen</button>`}${W ? `<button type="button" class="btn sm ghost" data-jp="predit" aria-label="Geplante Prüfung bearbeiten" title="Art, Thema, Zeitraum und Lernbereiche ändern">${ic('edit')}</button>` : ''}</span></li>`;
}
/** echte Prüfung des Kurses */
function exRow(H, pl, e, o, opts, inside) {
  const { esc } = H, [st, lab] = exState(e), t = inside ? lbTxt(pl, o.lb) : '';
  return `<li data-u="e${e.id}" class="jp-ex"><span class="jp-grip" data-jgrip aria-hidden="true" title="Ziehen: in einen anderen Block legen">⠿</span><span class="jp-ut"><a href="#/p/${e.id}">${ic('checkbox')} ${esc(e.art)}: ${esc(e.titel || 'ohne Titel')}</a>${inside ? `<span class="help">${t ? `prüft ${esc(t)}` : 'noch keine Lernbereiche gewählt'} · <button type="button" class="linkbtn" data-jp="exlb" data-ex="${e.id}">ändern</button></span>` : ''}</span><span class="help nowrap">${esc(e.datum.slice(8, 10) + '.' + e.datum.slice(5, 7) + '.')}${st === 'todo' || st === 'pub' ? '' : ` · ${esc(lab)}`}</span>
    <a class="btn sm${st === 'todo' || st === 'run' ? ' pri' : ''}" href="#/p/${e.id}">${exTodo(e)}</a><select data-ju="e${e.id}" aria-label="Lernbereich für die Prüfung „${esc(e.titel || '')}“">${opts}</select></li>`;
}

/** Abschnitt „Jahresplan“ der Kursseite (aus dem geladenen Stand; leer, solange nichts geladen ist) */
export function planHtml(H, P, open = false) {
  const { esc } = H, jp = P.jp; if (!jp?.loaded || P.c.kind === 'sol') return '';
  const pl = cur(P), W = !!pl?.w, NK = !P.cid, fold = (sum, body) => NK ? `<div class="jp">${body}</div>` : `<details class="card u-fold jp" data-usec="plan"${open ? ' open' : ''}><summary><h2>Jahresplan</h2><span class="help">${sum}</span></summary>${body}</details>`;
  if (!pl) return fold('freiwillig · Lernzeiten nach Lernbereichen ordnen', `<p class="help">Ein Jahresplan zeigt die Lernbereiche des Lehrplans mit ihren Stundenrichtwerten. Deine Lernzeiten legst du hinein und siehst, wie weit du bist. Der Kurs funktioniert auch ohne.</p>
    <div class="bar"><button class="btn" data-jp="new">${ic('plus')} Jahresplan anlegen …</button></div>${jp.err ? `<p class="err">${esc(jp.err)}</p>` : ''}`);
  const U = unitsOf(P), K = jp.k.u, B = pl.d.blocks, ids = new Set(B.map(b => b.id));
  const inB = b => U.filter(u => K[u.id]?.b === b.id), hrs = L => L.reduce((s, u) => s + (+K[u.id]?.std || 0), 0);
  const XE = NK || !exOn(H) ? [] : examsOf(P), KX = jp.k.ex, inX = b => XE.filter(e => KX[e.id]?.b === b.id), XI = new Map(XE.map(e => [e.id, e]));
  const free = U.filter(u => !ids.has(K[u.id]?.b)), freeX = XE.filter(e => !ids.has(KX[e.id]?.b)).sort((a, b) => exTime(a) - exTime(b)), nFree = free.length + freeX.length;
  const opts = sel => `<option value="">– nicht einsortiert –</option>${B.map(b => `<option value="${esc(b.id)}"${sel === b.id ? ' selected' : ''}>${esc(((b.nr ? b.nr + ' ' : '') + b.t).slice(0, 60))}</option>`).join('')}`;
  const urow = (u, inside) => `<li data-u="${u.id}"><span class="jp-grip" data-jgrip aria-hidden="true" title="Ziehen: in einen anderen Block legen">⠿</span><span class="jp-ut">${esc(u.title || 'ohne Titel')}${inside && XI.has(+K[u.id]?.vb) ? `<span class="help">Verbesserung zur Prüfung „${esc(XI.get(+K[u.id].vb).titel || XI.get(+K[u.id].vb).art)}“</span>` : ''}</span><span class="help nowrap">${u.status === 'bereit' || u.status === 'geplant' ? 'startklar' : esc(fmtD(u.started))}</span>
    ${inside ? `<label class="jp-std"><input type="number" min="0" max="40" step="1" value="${+K[u.id]?.std || 0}" data-jstd="${u.id}" aria-label="Stunden für „${esc(u.title || '')}“"> Std.</label>` : ''}
    <select data-ju="${u.id}" aria-label="Lernbereich für „${esc(u.title || '')}“">${opts(inside ? K[u.id].b : '')}</select></li>`;
  let soll = 0, ist = 0; const ZU = zuGet(P);
  const SM = slotMap(P);
  // Lernzeiten und Prüfungen eines Blocks in zeitlicher Reihenfolge; die Verbesserung steht direkt hinter ihrer Prüfung
  const mix = (L, EX, one) => [...L.map(u => ({ t: XI.has(+K[u.id]?.vb) && one.has(+K[u.id].vb) ? exTime(XI.get(+K[u.id].vb)) + 1 : (u.started || 0), h: () => urow(u, true) })), ...EX.map(e => ({ t: exTime(e), h: () => exRow(H, pl, e, KX[e.id], opts(KX[e.id].b), true) }))].sort((a, b) => a.t - b.t).map(x => x.h()).join('');
  const open_ = b => (Array.isArray(b.items) ? b.items : []).filter(x => SM[x.id] !== b.id);
  const rows = B.map((b, i) => { const L = inB(b), EX = inX(b), h = hrs(L), s = +b.std || 0, ITA = open_(b), IT = ITA.filter(x => !x.pr), IP = ITA.filter(isPr), hp = IT.reduce((q, x) => q + (+x.std || 0), 0), has = L.length + EX.length + ITA.length > 0, zu = ZU.has(b.id) && has; if (!b.opt) { soll += s; ist += h; }
    return `<div class="jp-b${b.opt ? ' opt' : ''}" data-b="${esc(b.id)}"><div class="jp-bh">${W ? `<span class="jp-grip" data-jbgrip role="button" tabindex="0" aria-label="„${esc(b.t)}“ verschieben: ziehen oder Pfeiltasten hoch und runter" title="Ziehen: Block nach oben oder unten verschieben (Tastatur: Pfeiltasten)">⠿</span>` : '<span class="jp-gut" aria-hidden="true"></span>'}<b${has ? ' data-jp="fold" class="jp-bt"' : ''}>${b.nr ? esc(b.nr) + ' ' : ''}${esc(b.t)}${has ? `&nbsp;<button type="button" class="jp-chev" data-jp="fold" aria-expanded="${!zu}" aria-label="${zu ? 'Lernzeiten zeigen' : 'Lernzeiten ausblenden'}" title="${zu ? 'Aufklappen' : 'Zuklappen'}">${zu ? '▸' : '▾'}</button>` : ''}</b>${b.opt ? `<span class="chip">${esc(b.g || 'optional')}</span>` : ''}${W ? `<span class="jp-act">
        <button type="button" class="btn sm ki" data-jp="gen" title="Den Lernbereich in Lernzeiten einteilen – nach dem Stundenrahmen, mit KI oder ohne. Die Lernzeiten sind zunächst leer.">${KI} Lernzeiten planen</button>
        <button type="button" class="btn sm ghost" data-jp="edit" aria-label="Block bearbeiten" title="Titel und Stunden ändern">${ic('edit')}</button></span>` : ''}</div>
      ${s && !NK ? `<div class="jp-bar" role="img" aria-label="${h} von ${s} Stunden"><i style="width:${Math.min(100, Math.round(h / s * 100))}%"${h > s ? ' class="over"' : ''}></i></div>` : ''}
      <span class="help">${NK ? (s ? stdTxt(s) : 'ohne Stundenrahmen') : `${L.length} ${L.length === 1 ? 'Lernzeit' : 'Lernzeiten'} · ${s ? `${h} von ${s} Std.` : stdTxt(h)}`}${IT.length ? ` · ${IT.length} geplant (${hp} Std.)` : ''}${EX.length + IP.length ? ` · ${EX.length + IP.length} ${EX.length + IP.length === 1 ? 'Prüfung' : 'Prüfungen'}` : ''}</span>
      ${L.length + EX.length && !zu ? `<ul class="jp-u">${mix(L, EX, new Set(EX.map(e => e.id)))}</ul>` : ''}
      ${ITA.length && !zu ? `<ul class="jp-u jp-phs">${ITA.map(x => x.pr ? prRow(H, pl, x, W, NK) : phRow(H, P, pl, x, W, NK)).join('')}</ul>` : ''}</div>`; }).join('');
  const cnt = b => inB(b).length + inX(b).length + open_(b).length, anyU = B.some(cnt), allZu = anyU && B.every(b => !cnt(b) || ZU.has(b.id));
  const ko = new Map(); U.forEach(u => { if (ids.has(K[u.id]?.b) || K[u.id]?.ko) (K[u.id]?.ko || []).forEach(k => ko.set(k, (ko.get(k) || 0) + 1)); });
  const others = pl.kurse.filter(k => k.id !== P.cid);
  return fold(`${esc(pl.d.name || '')}${soll ? ` · ${ist} von ${soll} Std.` : ''}${nFree ? ` · ${nFree} nicht einsortiert` : ''}`,
    `${mitTxt(H, pl) && !NK ? `<p class="help jp-mit">${ic('users')} ${mitTxt(H, pl)}</p>` : ''}${others.length && !NK ? `<p class="help">Diesem Plan ${others.length === 1 ? 'folgt' : 'folgen'} auch ${esc(others.map(k => k.name).join(', '))} – Änderungen an Reihenfolge und Blöcken gelten für alle. Welche Lernzeit wo liegt, gilt nur hier.</p>` : ''}
    ${rows || '<p class="help">Noch keine Blöcke.</p>'}
    ${nFree ? `<div class="jp-b free" data-b=""><div class="jp-bh"><span class="jp-gut" aria-hidden="true"></span><b>Noch nicht einsortiert</b></div><span class="help">Zieh Lernzeiten und Prüfungen am Griff ⠿ in ihren Lernbereich oder wähle ihn aus – auch nachträglich.</span><ul class="jp-u">${free.map(u => urow(u, false)).join('')}${freeX.map(e => exRow(H, pl, e, {}, opts(''), false)).join('')}</ul></div>` : NK ? '' : '<div class="jp-b free jp-zone" data-b=""><b>Hier ablegen: nicht einsortiert</b></div>'}
    ${ko.size ? `<p class="help jp-ko"><b>Kompetenzen im Blick:</b> ${[...ko].sort((a, b) => b[1] - a[1]).map(([k, n]) => `${esc(k)} ${n}×`).join(' · ')}</p>` : ''}
    <div class="bar jp-foot">${W ? `<button class="btn sm" data-jp="add">${ic('plus')} Eigener Block</button>${exOn(H) ? `<button class="btn sm" data-jp="pradd" title="Eine Prüfung im Plan vormerken – erstellt wird sie später">${ic('plus')} Prüfung vormerken</button>` : ''}` : ''}${anyU ? `<button class="btn sm ghost" data-jp="foldall" data-zu="${allZu ? 0 : 1}">${allZu ? 'Alle aufklappen' : 'Alle zuklappen'}</button>` : ''}<span class="sp"></span>${NK ? '' : `<a class="btn sm ghost" href="#/unterricht/plaene/${pl.id}" title="Plan allein ansehen, teilen oder kopieren">Plan öffnen</a><button class="btn sm ghost" data-jp="off" title="Der Kurs folgt dem Plan nicht mehr – Plan und Zuordnung bleiben erhalten">Vom Plan lösen</button>`}</div>`);
}

/** Abschnitt (neu) zeichnen und bedienbar machen – nach jedem Zeichnen der Kursseite aufrufen */
export function planMount(H, P, isOpen, X = {}) {
  const el = $('#uPlan'); if (!el) return;
  const paint = () => { const e = $('#uPlan'); if (e) e.innerHTML = planHtml(H, P, isOpen()); };
  if (!P.jp?.loaded) { if (!P.jp?.busy) { P.jp = P.jp || {}; P.jp.busy = true; planLoad(H, P).then(paint).catch(er => console.warn('Jahresplan:', er)).finally(() => { P.jp.busy = false; }); } }
  else paint();
  watch(H, P, paint, X);
  const run = async fn => { try { await fn(); } catch (er) { H.toast('⚠ ' + H.esc(er.message)); } paint(); };
  el.onclick = ev => {
    const t = ev.target.closest('[data-jp]'); if (!t) return; const pl = cur(P), a = t.dataset.jp, b = t.closest('[data-b]')?.dataset.b;
    if (a === 'new') return newDialog(H, P, paint);
    if (!pl) return;
    if (a === 'fold') { const Z = zuGet(P); if (Z.has(b)) Z.delete(b); else Z.add(b); zuSet(P, Z); return paint(); }
    if (a === 'foldall') { zuSet(P, +t.dataset.zu ? new Set(pl.d.blocks.map(x => x.id)) : new Set()); return paint(); }
    if (a === 'gen') return genDialog(H, P, pl, pl.d.blocks.find(x => x.id === b), paint);
    if (a === 'phgen') { const x = pl.d.blocks.find(q => q.id === b), id = t.closest('[data-ph]')?.dataset.ph, it = x?.items?.find(q => q.id === id); if (!it || !X.neu) return;
      return X.neu({ thema: it.t, extra: fadenText(pl, x, it, slotMap(P)), slot: { ph: it.id }, lb: x.lb || '', jg: +pl.d.jg || 0, min: (+it.std || 1) * 45 }); }
    if (a === 'phput' || a === 'phopen') { const ph = t.closest('[data-ph]')?.dataset.ph, lp = +pl.mine[ph]; if (!lp) return; t.disabled = true; return a === 'phput' ? X.put?.(lp) : X.open?.(lp, { ph }); }
    if (a === 'phdel') return run(() => { const ph = t.closest('[data-ph]')?.dataset.ph; return mut(H, pl, d => { const x = d.blocks.find(q => q.id === b); if (!x?.items?.some(q => q.id === ph)) return false; x.items = x.items.filter(q => q.id !== ph); }); });
    if (a === 'pradd') return prDialog(H, pl, null, null, paint);
    if (a === 'predit') { const x = pl.d.blocks.find(q => q.id === b); return prDialog(H, pl, x, x?.items?.find(q => q.id === t.closest('[data-ph]')?.dataset.ph), paint); }
    if (a === 'prgo') { const x = pl.d.blocks.find(q => q.id === b), it = x?.items?.find(q => q.id === t.closest('[data-ph]')?.dataset.ph); if (it && X.exam) X.exam({ art: it.pr.art, lb: it.pr.lb || [], b, slot: it.id }); return; }
    if (a === 'exlb') return lbDialog(H, P, pl, +t.dataset.ex, paint);
    if (a === 'add') return blockDialog(H, P, pl, null, paint);
    if (a === 'edit') return blockDialog(H, P, pl, pl.d.blocks.find(x => x.id === b), paint);
    if (a === 'off') return run(async () => { await H.api('ut_plan', { id: P.cid, plan_id: 0 }); pl.kurse = pl.kurse.filter(k => k.id !== P.cid); P.c.plan_id = null; H.toast('Der Kurs folgt keinem Jahresplan mehr – Plan und Zuordnung sind noch da.', 5000); });
  };
  // Ziehen und Ablegen (Maus, Finger, Stift): Lernzeit am Griff in einen anderen Block legen; die Auswahl daneben bleibt als zweiter Weg
  el.onkeydown = ev => { // Tastatur: Griff eines Lernbereichs mit Pfeiltasten verschieben
    const g = ev.target.closest?.('[data-jbgrip]'), pl = cur(P); if (!g || !pl || !['ArrowUp', 'ArrowDown'].includes(ev.key)) return;
    ev.preventDefault(); const id = g.closest('[data-b]').dataset.b;
    run(() => mut(H, pl, d => { const B = d.blocks, i = B.findIndex(x => x.id === id), j = i + (ev.key === 'ArrowUp' ? -1 : 1); if (i < 0 || j < 0 || j >= B.length) return false; [B[i], B[j]] = [B[j], B[i]]; }))
      .then(() => [...el.querySelectorAll('.jp-b[data-b]')].find(x => x.dataset.b === id)?.querySelector('[data-jbgrip]')?.focus());
  };
  el.addEventListener('touchstart', ev => { if (ev.target.closest('[data-jgrip], [data-jbgrip]')) ev.preventDefault(); }, { passive: false }); // iPad: am Griff nicht die Seite rollen
  el.onpointerdown = ev => {
    // Block (Lernbereich) am Griff im Kopf nach oben oder unten ziehen – die Reihenfolge gilt für alle Kurse, die dem Plan folgen
    const bg = ev.target.closest('[data-jbgrip]'), blk = bg?.closest('.jp-b[data-b]'), plan = cur(P);
    if (blk && plan?.w && !(ev.pointerType === 'mouse' && ev.button !== 0)) {
      ev.preventDefault(); const id = blk.dataset.b, r = blk.getBoundingClientRect(), dx = ev.clientX - r.left, dy = ev.clientY - r.top;
      const ghost = document.createElement('div'); ghost.className = 'jp-ghost'; ghost.style.width = Math.min(r.width, 420) + 'px'; ghost.textContent = (blk.querySelector('.jp-bh b')?.textContent || '').replace(/\s*[▸▾]\s*$/, ''); document.body.appendChild(ghost);
      $('#uPlan')?.classList.add('jp-drag'); blk.classList.add('jp-from');
      let at = null, last = ev, y = ev.clientY, raf = 0; // at = { id, after }
      const real = () => [...document.querySelectorAll('#uPlan .jp-b[data-b]')].filter(e => e.dataset.b && plan.d.blocks.some(x => x.id === e.dataset.b));
      const clear = () => document.querySelectorAll('#uPlan .jp-ins-a, #uPlan .jp-ins-b').forEach(e => e.classList.remove('jp-ins-a', 'jp-ins-b'));
      const mark = e => { const L = real(); let t = null; for (const el2 of L) { const q = el2.getBoundingClientRect(); if (e.clientY < q.top + q.height / 2) { t = { id: el2.dataset.b, after: false, el: el2 }; break; } }
        if (!t && L.length) t = { id: L[L.length - 1].dataset.b, after: true, el: L[L.length - 1] };
        clear(); at = t; if (t) t.el.classList.add(t.after ? 'jp-ins-b' : 'jp-ins-a'); };
      const place = e => { ghost.style.transform = `translate(${e.clientX - Math.min(dx, 40)}px, ${e.clientY - Math.min(dy, 20)}px)`; };
      const scroll = () => { const h = innerHeight, y0 = scrollY; if (y < 70) scrollBy(0, -10); else if (y > h - 70) scrollBy(0, 10); if (scrollY !== y0) mark(last); raf = requestAnimationFrame(scroll); };
      const move = e => { last = e; y = e.clientY; place(e); mark(e); };
      const end = async e => {
        removeEventListener('pointermove', move); removeEventListener('pointerup', end); removeEventListener('pointercancel', end); cancelAnimationFrame(raf);
        ghost.remove(); clear(); $('#uPlan')?.classList.remove('jp-drag'); blk.classList.remove('jp-from');
        if (e.type !== 'pointerup' || !at || at.id === id) return;
        const { id: to, after } = at;
        await run(() => mut(H, plan, d => { const B = d.blocks, i = B.findIndex(x => x.id === id); if (i < 0) return false; const [m] = B.splice(i, 1); let j = B.findIndex(x => x.id === to); if (j < 0) return false; if (after) j++; if (j === i) return false; B.splice(j, 0, m); }));
      };
      place(ev); mark(ev); addEventListener('pointermove', move); addEventListener('pointerup', end); addEventListener('pointercancel', end); raf = requestAnimationFrame(scroll);
      return;
    }
    const g = ev.target.closest('[data-jgrip]'), li = g?.closest('li[data-u]'), isX = /^e/.test(li?.dataset.u || ''), K = isX ? P.jp?.k?.ex : P.jp?.k?.u; if (!li || !K || (ev.pointerType === 'mouse' && ev.button !== 0)) return;
    ev.preventDefault(); const id = li.dataset.u.replace(/^e/, ''), r = li.getBoundingClientRect(), dx = ev.clientX - r.left, dy = ev.clientY - r.top;
    const ghost = li.cloneNode(true); ghost.className = 'jp-ghost'; ghost.style.width = r.width + 'px'; ghost.querySelectorAll('select, label, .btn, .linkbtn').forEach(x => x.remove()); document.body.appendChild(ghost);
    const root = $('#uPlan'); root?.classList.add('jp-drag'); li.classList.add('jp-from');
    let over = null, last = ev, y = ev.clientY, raf = 0;
    const place = e => { ghost.style.transform = `translate(${e.clientX - dx}px, ${e.clientY - dy}px)`; };
    const target = e => { ghost.style.display = 'none'; const t = document.elementFromPoint(e.clientX, e.clientY); const q = t?.closest?.('#uPlan li[data-ph]') || t?.closest?.('#uPlan .jp-b[data-b]') || null; ghost.style.display = ''; return q; }; // auf einen Planungsslot gelegt: Die Lernzeit nimmt seinen Platz ein
    const mark = e => { const t = target(e); if (t !== over) { over?.classList.remove('jp-over'); over = t; over?.classList.add('jp-over'); } };
    const scroll = () => { const h = innerHeight, y0 = scrollY; if (y < 70) scrollBy(0, -10); else if (y > h - 70) scrollBy(0, 10); if (scrollY !== y0) mark(last); raf = requestAnimationFrame(scroll); }; // beim Mitrollen wandert das Ziel unter dem Finger
    const move = e => { last = e; y = e.clientY; place(e); mark(e); };
    const end = async e => {
      removeEventListener('pointermove', move); removeEventListener('pointerup', end); removeEventListener('pointercancel', end); cancelAnimationFrame(raf);
      const t = e.type === 'pointerup' ? (over?.isConnected ? over : target(e)) : null, b = t ? t.closest('.jp-b[data-b]')?.dataset.b ?? null : null, ph = t?.dataset.ph || null; ghost.remove(); over?.classList.remove('jp-over'); $('#uPlan')?.classList.remove('jp-drag'); li.classList.remove('jp-from');
      if (b == null || (!ph && (K[id]?.b || '') === b)) return;
      const slotOk = ph && !!cur(P)?.d.blocks.find(q => q.id === b)?.items?.find(q => q.id === ph)?.pr === isX; // Prüfung nur auf eine geplante Prüfung, Lernzeit nur auf eine geplante Lernzeit
      if (isX) return void await run(async () => { exPut(K, id, b); if (slotOk && b) slotSet(P, ph, 'e' + id); await saveK(H, P); });
      await run(async () => { const u = (P.units || []).find(x => String(x.id) === id), o = K[id] || {};
        if (b) K[id] = { ...o, b, std: o.std ?? (u ? stdGuess(u) : 1) }; else { delete o.b; if (Object.keys(o).length) K[id] = o; else delete K[id]; }
        if (slotOk && b) slotSet(P, ph, id);
        await saveK(H, P); });
    };
    place(ev); addEventListener('pointermove', move); addEventListener('pointerup', end); addEventListener('pointercancel', end); raf = requestAnimationFrame(scroll);
  };
  el.onchange = ev => {
    const s = ev.target.closest('[data-ju]'), n = ev.target.closest('[data-jstd]'), K = P.jp?.k?.u; if (!K) return;
    if (s && /^e/.test(s.dataset.ju)) return run(async () => { exPut(P.jp.k.ex, s.dataset.ju.slice(1), s.value); await saveK(H, P); });
    if (s) return run(async () => { const id = s.dataset.ju, u = (P.units || []).find(x => String(x.id) === id), o = K[id] || {};
      if (s.value) K[id] = { ...o, b: s.value, std: o.std ?? (u ? stdGuess(u) : 1) }; else { delete o.b; if (Object.keys(o).length) K[id] = o; else delete K[id]; }
      await saveK(H, P); });
    if (n) return run(async () => { const id = n.dataset.jstd; if (K[id]) { K[id].std = Math.max(0, Math.min(40, Math.round(+n.value || 0))); await saveK(H, P); } });
  };
}

/** Beim Start einer Lernzeit aus einem Lernpaket: in den passenden Block legen (Lernbereich des Lernpakets), Stunden aus der geplanten Dauer */
export async function planAssign(H, P, unitId, doc, lpId = 0) {
  try {
    if (!P.c.plan_id || !unitId) return; await planLoad(H, P); const pl = cur(P); if (!pl) return;
    const m = doc?.meta || {}, b = m.lb ? pl.d.blocks.find(x => x.lb === m.lb) : null, kon = (Array.isArray(m.kon) ? m.kon : []).filter(x => typeof x === 'string').slice(0, 2);
    const SM = slotMap(P), cand = lpId ? pl.d.blocks.flatMap(x => (x.items || []).filter(it => +pl.mine[it.id] === +lpId).map(it => ({ x, it }))) : [];
    const q = cand.find(y => SM[y.it.id] !== y.x.id) || cand[0] || null, sb = q?.x || null, to = sb || b; // aus einem Planungsslot erzeugt: dorthin, auch wenn der Lernbereich im Lernpaket fehlt
    if (!to && !kon.length) return;
    if (sb && SM[q.it.id] !== sb.id) slotSet(P, q.it.id, unitId);
    P.jp.k.u[unitId] = { ...(to ? { b: to.id } : {}), std: sb ? +q.it.std || 1 : +m.min > 0 ? Math.max(1, Math.round(+m.min / 45)) : 1, ...(kon.length ? { ko: kon } : {}) };
    await saveK(H, P);
  } catch (er) { console.warn('Jahresplan (einsortieren):', er); }
}

/** Lernbereich des Lehrplans → Block */
const lbBlock = x => ({ id: bid(), lb: x.id, nr: x.nr, t: x.t, std: x.std ?? null, ...(x.g ? { opt: 'profil', g: x.g } : {}) });
export const lehrplanBlocks = async (fach, jg, G = new Set()) => { const L = fach ? (await lpl()).lernbereiche(fach, jg) : [], V = nurVarianten(L);
  return L.filter(x => !x.g || G.has(x.g)).map(x => V ? { ...lbBlock(x), opt: false } : lbBlock(x)); };
/** alle Lernbereiche gehören zu Gruppen (Zweig, Anforderungsniveau, Sprachenfolge): dann ist die Gruppe keine Zugabe, sondern die Fassung des Lehrplans – eine wählen, sie zählt normal */
const nurVarianten = L => L.length > 0 && L.every(x => x.g);
const grp = L => [...new Set(L.map(x => x.g).filter(Boolean))];
/** Auswahl der Gruppen in den Dialogen „Jahresplan anlegen“: Zugaben (Profilbereich …) als Häkchen, Varianten als Wahl */
export function gruppenHtml(H, L) {
  const { esc } = H, G = grp(L); if (!G.length) return '';
  if (nurVarianten(L)) return G.length === 1 ? `<input type="hidden" data-g="${esc(G[0])}"><p class="help">Fassung des Lehrplans: ${esc(G[0])}</p>`
    : `<fieldset class="jp-src"><legend>Welche Fassung gilt für diesen Kurs?</legend>${G.map((g, i) => `<label class="jp-r"><input type="radio" name="jpV" data-g="${esc(g)}"${i ? '' : ' checked'}> ${esc(g)}</label>`).join('')}</fieldset>`;
  return G.map(g => `<label class="jp-r"><input type="checkbox" data-g="${esc(g)}"> Auch „${esc(g)}“ aufnehmen <span class="help">(als optionale, gestrichelte Blöcke)</span></label>`).join('');
}
/** Hinweis ohne Stundenrichtwert: Der Lehrplan nennt keine (Deutsch, Sprachen, Kunst, Musik …) oder die Seite fehlt uns noch */
export const ohneStd = L => `${L.some(x => x.ko?.length) ? 'Der Lehrplan nennt hier keine Stundenrichtwerte' : 'Stundenrichtwerte sind hier noch nicht hinterlegt'} – du kannst sie je Lernbereich selbst eintragen.`;
export const gruppenWahl = el => new Set([...el.querySelectorAll('[data-g]')].filter(x => x.type === 'hidden' || x.checked).map(x => x.dataset.g));
/** Zahl der Lernbereiche und Stundenrichtwert der (gewählten) Grundfassung */
export const gruppenStand = (L, sum, G) => { const V = nurVarianten(L); return { n: L.filter(x => V ? G.has(x.g) : !x.g).length, std: V ? [...G].reduce((s, g) => s + (sum[g] || L.filter(x => x.g === g).reduce((q, x) => q + (+x.std || 0), 0)), 0) : sum[''] || 0 }; };
async function newDialog(H, P, done) {
  const { dialog, esc, toast } = H, L = await lpl(), fach = P.c.fach || '', jg0 = jgOf(P.c.name) || 9;
  const mine = (P.jp.plans || []).filter(x => !x.zu && (!fach || x.d.fach === fach));
  const d = dialog(`${ic('plus')} Jahresplan · ${esc(P.c.name)}${fach ? ' ' + esc(fach) : ''}`, `
    <div class="jp-f"><label class="f">Jahrgangsstufe<select id="jpJ">${[5, 6, 7, 8, 9, 10, 11, 12, 13].map(j => `<option${j === jg0 ? ' selected' : ''}>${j}</option>`).join('')}</select></label>
      <label class="f">Stunden pro Woche <span class="help">(freiwillig)</span><input type="number" id="jpW" min="1" max="10" step="1" placeholder="z. B. 2"></label></div>
    <fieldset class="jp-src"><legend>Woher kommt der Plan?</legend><div id="jpS"></div></fieldset>
    <div id="jpG"></div><div id="jpV" class="help"></div>
    <p class="help">Stundenrichtwerte stammen aus dem LehrplanPLUS und wurden automatisch übernommen – bitte kurz gegenlesen. Reihenfolge, Stunden und eigene Blöcke kannst du danach ändern.</p>
    <div class="err" id="err"></div><div class="btns"><button class="btn" data-close>Abbrechen</button><button class="btn pri" id="jpOk">Anlegen</button></div>`);
  const E = s => $(s, d.el), jg = () => +E('#jpJ').value;
  const draw = () => {
    const lbs = fach ? L.lernbereiche(fach, jg()) : [], same = mine.filter(x => +x.d.jg === jg());
    E('#jpG').innerHTML = gruppenHtml(H, lbs); const ST = gruppenStand(lbs, fach ? L.stundenrichtwerte(fach, jg()) : {}, gruppenWahl(d.el));
    E('#jpS').innerHTML = `<label class="jp-r"><input type="radio" name="jpS" value="" checked> Neu ${lbs.length ? `aus dem Lehrplan (<span id="jpN">${ST.n}</span> Lernbereiche)` : '– leer, mit eigenen Blöcken'}</label>
      ${same.map(x => `<label class="jp-r"><input type="radio" name="jpS" value="${x.id}"> Dem Plan „${esc(x.d.name || 'ohne Namen')}“ folgen${x.own ? '' : ` <span class="help">von ${esc(x.owner)}${x.w ? '' : ', nur lesen'}</span>`}${x.kurse.length ? ` <span class="help">(wie ${esc(x.kurse.map(k => k.name).join(', '))} – Änderungen gelten für alle)</span>` : ''}</label>`).join('')}
      ${same.length ? '<label class="jp-r" id="jpCl" hidden><input type="checkbox" id="jpC"> Als eigene Kopie <span class="help">(z. B. fürs neue Schuljahr – Änderungen wirken dann nicht auf andere Kurse und Kolleg:innen; gemerkte Lernpakete kommen mit)</span></label>' : ''}`;
    d.el.querySelectorAll('input[name="jpS"]').forEach(r => r.onchange = () => { const c = E('#jpCl'); if (c) c.hidden = !r.value; });
    info(lbs);
  };
  const info = (lbs = fach ? L.lernbereiche(fach, jg()) : []) => { const w = +E('#jpW').value, { std, n } = gruppenStand(lbs, fach ? L.stundenrichtwerte(fach, jg()) : {}, gruppenWahl(d.el)), wo = w ? ` Bei ${w} Std. pro Woche hast du etwa ${w * 37} Std. im Jahr.` : '';
    if (E('#jpN')) E('#jpN').textContent = n;
    E('#jpV').textContent = lbs.length ? `${std ? `Richtwert laut Lehrplan: ${std} Std.` : ohneStd(lbs)}${wo}` : (fach ? `Für ${fach} ${jg()} ist noch kein Lehrplan hinterlegt.` : 'Der Kurs hat kein Fach – der Plan startet leer.');
  };
  E('#jpJ').onchange = draw; E('#jpW').oninput = () => info(); E('#jpG').onchange = () => info();
  draw();
  E('#jpOk').onclick = async () => {
    try {
      const src = +(d.el.querySelector('input[name="jpS"]:checked')?.value || 0); let id = src;
      if (!src) {
        const w = +E('#jpW').value || null;
        const blocks = await lehrplanBlocks(fach, jg(), gruppenWahl(d.el));
        const plan = { v: 1, fach, jg: jg(), name: `${fach || 'Plan'} ${jg()}`, ...(w ? { wst: w } : {}), blocks };
        id = await createPlan(H, plan);
      } else if (E('#jpC')?.checked) { const x = P.jp.plans.find(q => q.id === src); id = await copyPlan(H, x, `${x.d.name || 'Plan'} – Kopie`); }
      await H.api('ut_plan', { id: P.cid, plan_id: id }); P.c.plan_id = id; await planLoad(H, P, true);
      d.close(); toast('✓ Jahresplan angelegt – sortiere jetzt deine Lernzeiten ein.', 5000); done();
    } catch (er) { E('#err').textContent = er.message; }
  };
}

/** Prüfung in einen Block legen (leer = herausnehmen); der Block, in dem sie steht, gehört anfangs zum Prüfungsstoff */
const exPut = (KX, id, b) => { if (!b) { delete KX[id]; return; } const o = KX[id] || {}; KX[id] = { ...o, b, lb: o.lb?.length ? o.lb : [b] }; };
/** Lernbereiche zum Ankreuzen */
const lbChecks = (H, pl, sel) => `<div class="jp-lbs">${pl.d.blocks.map(b => `<label class="jp-r"><input type="checkbox" data-plb="${H.esc(b.id)}"${sel.includes(b.id) ? ' checked' : ''}> <span>${H.esc(bName(b))}</span></label>`).join('')}</div>`;
const lbRead = el => [...el.querySelectorAll('[data-plb]')].filter(x => x.checked).map(x => x.dataset.plb);
/** geplante Prüfung anlegen oder ändern – gilt im Plan, also für alle, die ihm folgen */
function prDialog(H, pl, b, it, done) {
  const { dialog, esc, toast } = H, B = pl.d.blocks; if (!B.length) return toast('Lege zuerst einen Block an.');
  const at = b?.id || B[0].id, d = dialog(it ? `${ic('edit')} Geplante Prüfung` : `${ic('plus')} Prüfung vormerken`, `
    <div class="jp-f"><label class="f">Art<select id="jeA">${PART.map(a => `<option value="${a}"${(it?.pr.art || 'Kurzarbeit') === a ? ' selected' : ''}>${ART[a] || a}</option>`).join('')}</select></label>
      <label class="f">Zeitraum <span class="help">(freiwillig)</span><input type="text" id="jeW" maxlength="30" value="${esc(it?.pr.w || '')}" placeholder="z. B. Ende Januar"></label></div>
    <label class="f">Thema <span class="help">(freiwillig)</span><input type="text" id="jeT" maxlength="120" value="${esc(it?.t || '')}" placeholder="z. B. Energie und Leistung"></label>
    <label class="f">Steht am Ende von<select id="jeB">${B.map(x => `<option value="${esc(x.id)}"${x.id === at ? ' selected' : ''}>${esc(bName(x).slice(0, 70))}</option>`).join('')}</select></label>
    <fieldset class="jp-src"><legend>Was wird geprüft?</legend>${lbChecks(H, pl, it?.pr.lb || [at])}</fieldset>
    <p class="help">Der Platz steht im Jahresplan${pl.mit?.length || !pl.own ? ' und ist auch für die Kolleg:innen sichtbar, mit denen er geteilt ist' : ''}. Die Prüfung selbst legst du später im Kurs an – die sieht nur du.</p>
    <div class="err" id="err"></div><div class="btns">${it ? '<button class="btn ghost danger" id="jeDel">Entfernen</button>' : ''}<span class="sp"></span><button class="btn" data-close>Abbrechen</button><button class="btn pri" id="jeOk">Speichern</button></div>`);
  const E = q => $(q, d.el); let own = !!it;
  E('.jp-lbs').addEventListener('change', () => { own = true; });
  E('#jeB').onchange = () => { if (!own) d.el.querySelectorAll('[data-plb]').forEach(x => { x.checked = x.dataset.plb === E('#jeB').value; }); };
  const nid = it?.id || bid();
  E('#jeOk').onclick = async () => { const to = E('#jeB').value, lb = lbRead(d.el), x = { ...(it || {}), id: nid, t: E('#jeT').value.trim(), std: 0, pr: { art: E('#jeA').value, lb: lb.length ? lb : [to], ...(E('#jeW').value.trim() ? { w: E('#jeW').value.trim() } : {}) } };
    try { await mut(H, pl, dd => { const t = dd.blocks.find(q => q.id === to); if (!t) return false; const o = dd.blocks.find(q => q.items?.some(y => y.id === nid));
        if (o === t) t.items = t.items.map(y => y.id === nid ? x : y); else { if (o) o.items = o.items.filter(y => y.id !== nid); t.items = [...(t.items || []), x]; } });
      d.close(); done(); } catch (er) { E('#err').textContent = er.message; } };
  if (E('#jeDel')) E('#jeDel').onclick = async () => { try { await mut(H, pl, dd => { const o = dd.blocks.find(q => q.items?.some(y => y.id === nid)); if (!o) return false; o.items = o.items.filter(y => y.id !== nid); }); d.close(); done(); } catch (er) { E('#err').textContent = er.message; } };
}
/** Prüfungsstoff einer echten Prüfung ändern (nur in diesem Kurs) */
function lbDialog(H, P, pl, id, done) {
  const o = P.jp.k.ex[id]; if (!o) return;
  const d = H.dialog('Was wird geprüft?', `${lbChecks(H, pl, o.lb || [])}<div class="err" id="err"></div><div class="btns"><span class="sp"></span><button class="btn" data-close>Abbrechen</button><button class="btn pri" id="jlOk">Speichern</button></div>`);
  $('#jlOk', d.el).onclick = async () => { const alt = o.lb; o.lb = lbRead(d.el); try { await saveK(H, P); d.close(); done(); } catch (er) { o.lb = alt; $('#err', d.el).textContent = er.message; } };
}
/** Plan eines Kurses ohne Kursseite laden (Prüfung anlegen, KI-Dialog der Prüfung, Verbesserung); null = der Kurs folgt keinem Plan */
async function planOf(H, cid) {
  if (!cid) return null; const r = await H.api('ut_plan', { id: cid }); if (!r.plan_id) return null;
  const P = { cid, c: { id: cid, plan_id: r.plan_id, plan_enc: r.plan_enc }, units: [], jp: { k: { v: 1, u: {}, ph: {}, ex: {} }, plans: await loadPlans(H, r.plan_id), loaded: true } };
  if (r.plan_enc) P.jp.k = await openK(H, r.plan_enc); // nicht lesbar: Fehler nach oben – sonst würde beim Speichern die Zuordnung überschrieben
  return cur(P) && !cur(P).zu ? P : null;
}
/** Feld „Was wird geprüft?“ im Dialog einer Prüfung: { html, read(el), save(examId, el) } – null ohne Jahresplan */
export async function examField(H, cid, exId = 0, pre = null) {
  const P = await planOf(H, cid); if (!P) return null; const pl = cur(P), o = P.jp.k.ex[exId] || null, sel = o?.lb || pre?.lb || [];
  return { html: `<fieldset class="jp-src"><legend>Was wird geprüft? <span class="help">(aus dem Jahresplan, freiwillig)</span></legend>${lbChecks(H, pl, sel)}</fieldset>`,
    save: async (id, el) => { const lb = lbRead(el), B = pl.d.blocks.map(x => x.id), KX = P.jp.k.ex; if (!o && !lb.length && !pre?.b) return;
      const b = o?.b || pre?.b || lb.slice().sort((x, y) => B.indexOf(x) - B.indexOf(y)).pop(); // steht am Ende des letzten geprüften Lernbereichs
      if (b && B.includes(b)) KX[id] = { ...(o || {}), b, lb }; else delete KX[id];
      if (pre?.slot) slotSet(P, pre.slot, 'e' + id); await saveK(H, P); } };
}
/** Vorgaben aus dem Plan für den KI-Dialog einer Prüfung: Lernbereich, Thema, Kompetenzen und welche Einheiten des Kurses dazugehören */
export async function examKi(H, cid, exId) {
  const P = await planOf(H, cid), o = P?.jp.k.ex[exId]; if (!o?.lb?.length) return null;
  const pl = cur(P), L = await lpl(), B = pl.d.blocks.filter(b => o.lb.includes(b.id)); if (!B.length) return null;
  const all = pl.d.fach ? L.lernbereiche(pl.d.fach, +pl.d.jg) : [], lbOf = b => all.find(x => x.id === b.lb), slot = Object.entries(P.jp.k.ph).find(([, v]) => v === 'e' + exId)?.[0], it = slot && pl.d.blocks.flatMap(b => b.items || []).find(x => x.id === slot);
  const zeile = b => { const l = lbOf(b); return `- ${bName(b)}${l?.ko?.length ? ': ' + l.ko.join('; ') : ''}`; }, one = B.length === 1 ? lbOf(B[0]) : null;
  return { von: B.map(bName).join(' · '), thema: it?.t || B.map(b => b.t).join(', '), ...(+pl.d.jg ? { jg: +pl.d.jg } : {}), ...(one ? { lb: one.id, inh: one.k.slice() } : {}),
    extra: `Geprüft ${B.length === 1 ? 'wird dieser Lernbereich' : 'werden diese Lernbereiche'} (Kompetenzerwartungen als Kurzfassung):\n${B.map(zeile).join('\n')}`,
    uids: Object.entries(P.jp.k.u).filter(([, x]) => o.lb.includes(x.b) && !x.vb).map(([u]) => +u) };
}
/** kurze Zeile für die Prüfungsseite: „1.1 Mechanische Energie, 1.2 …“ */
export async function examInfo(H, cid, exId) { const P = await planOf(H, cid), o = P?.jp.k.ex[exId]; return P ? { t: o ? cur(P).d.blocks.filter(b => (o.lb || []).includes(b.id)).map(bName).join(' · ') : '' } : null; }
/** Verbesserungs-Challenge einer Prüfung hinter die Prüfung legen (zählt keine Stunden des Richtwerts) */
export async function planVerb(H, cid, exId, unitId) {
  try { const P = await planOf(H, cid), o = P?.jp.k.ex[exId]; if (!o?.b) return; P.jp.k.u[unitId] = { ...(P.jp.k.u[unitId] || {}), b: o.b, std: 0, vb: exId }; await saveK(H, P); } catch (er) { console.warn('Jahresplan (Verbesserung):', er); }
}

function blockDialog(H, P, pl, b, done) {
  const { dialog, esc, toast } = H, own = !b || !b.lb;
  const d = dialog(b ? `${ic('edit')} Block bearbeiten` : `${ic('plus')} Eigener Block`, `
    <label class="f">Titel<input type="text" id="jbT" maxlength="120" value="${esc(b?.t || '')}" placeholder="z. B. Übungsstunden, Projekt, Profilstunden"></label>
    <div class="jp-f"><label class="f">Stunden <span class="help">(freiwillig)</span><input type="number" id="jbS" min="0" max="200" step="1" value="${b?.std ?? ''}"></label></div>
    <label class="jp-r"><input type="checkbox" id="jbO"${b?.opt ? ' checked' : ''}> Optional (Profil- oder Übungsstunden): gestrichelt, zählt nicht in den Richtwert des Jahres</label>
    <div class="err" id="err"></div><div class="btns">${b && own ? '<button class="btn ghost danger" id="jbDel">Block löschen</button>' : ''}<span class="sp"></span><button class="btn" data-close>Abbrechen</button><button class="btn pri" id="jbOk">Speichern</button></div>`);
  const E = s => $(s, d.el);
  E('#jbOk').onclick = async () => {
    const t = E('#jbT').value.trim(), s = E('#jbS').value === '' ? null : Math.max(0, Math.min(200, Math.round(+E('#jbS').value || 0))), o = E('#jbO').checked;
    if (!t) { E('#err').textContent = 'Bitte einen Titel eintragen.'; return; }
    const nid = bid();
    try { await mut(H, pl, dd => { let x = b ? dd.blocks.find(q => q.id === b.id) : null; if (!x) dd.blocks.push(x = b ? { ...b } : { id: nid }); x.t = t; x.std = s; if (o) { x.opt = x.opt || 'opt'; } else { delete x.opt; delete x.g; } });
      d.close(); done(); } catch (er) { E('#err').textContent = er.message; }
  };
  if (E('#jbDel')) E('#jbDel').onclick = async () => { try { await mut(H, pl, dd => { dd.blocks = dd.blocks.filter(x => x.id !== b.id); }); d.close(); toast('Block gelöscht – seine Lernzeiten stehen wieder unter „Noch nicht einsortiert“.', 5000); done(); } catch (er) { E('#err').textContent = er.message; } };
}

/** Text für den KI-Dialog einer einzelnen Lernzeit: der rote Faden des ganzen Lernbereichs, diese Lernzeit markiert */
export function fadenText(pl, b, it, done = {}) {
  const I = lzItems(b), i = I.indexOf(it), line = (x, n) => `${n + 1}. ${x.t} (${+x.std || 1} Std.)${x.z ? ' – Ziel: ' + x.z : ''}${x.k ? ' – Kern: ' + x.k : ''}${x === it ? '  ← DIESE LERNZEIT' : done[x.id] === b.id ? '  (Lernzeit steht schon)' : ''}`;
  return `Diese Lernzeit ist Nr. ${i + 1} von ${I.length} im Lernbereich „${(b.nr ? b.nr + ' ' : '') + b.t}“.${it.z ? '\nZiel dieser Lernzeit: ' + it.z : ''}${it.k ? '\nKern (Aufgabe oder Experiment): ' + it.k : ''}${it.a ? '\nAnschluss an die nächste Lernzeit: ' + it.a : ''}
ROTER FADEN DES LERNBEREICHS (alle Lernzeiten, damit sie aufeinander aufbauen):
${I.map(line).join('\n')}
Baue auf den Lernzeiten davor auf, wiederhole deren Stoff nur kurz zum Einstieg und nimm nichts vorweg, was für spätere Lernzeiten vorgesehen ist.`;
}
/** Antwort der KI lesen: je Zeile „Titel | Stunden | Ziel | Kern | Anschluss“ (ältere Fassung: „Titel | Stunden | Stichworte“) (Aufzählungszeichen, Nummern und Tabellenstriche werden entfernt) */
export function parseLz(text, len = 2) {
  const out = [];
  for (let l of String(text || '').split(/\r?\n/)) {
    l = l.trim().replace(/^\|/, '').replace(/\|$/, '').trim(); if (!l || /^[-:| ]+$/.test(l) || /^titel\s*\|/i.test(l)) continue;
    const c = l.split(/\s*\|\s*|\t+/).map(x => x.replace(/[*_`#]/g, '').trim());
    const t = (c[0] || '').replace(/^(?:[-•–]\s*|\d{1,2}[.)]\s*|Lernzeit\s*\d+\s*[:–-]\s*)/i, '').trim(); if (!t) continue;
    const n = parseInt((c[1] || '').replace(',', '.'), 10), f = (v, m) => (v || '').replace(/^(Ziel|Kern|Anschluss)\s*:\s*/i, '').slice(0, m);
    out.push({ id: bid(), t: t.slice(0, 120), std: n >= 1 && n <= 10 ? n : len, ...(c[2] ? { z: f(c[2], 240) } : {}), ...(c[3] ? { k: f(c[3], 240) } : {}), ...(c[4] ? { a: f(c.slice(4).join(', '), 240) } : {}) });
    if (out.length >= 30) break;
  }
  return out;
}
/** Lernbereich in (noch leere) Lernzeiten einteilen: Stundenrahmen aus dem Plan; mit KI (Text kopieren, Antwort einfügen) oder ohne (aus den Lehrplaninhalten) */
async function genDialog(H, P, pl, b, done) {
  if (!b) return; const { dialog, esc, toast } = H, L = await lpl(), d0 = pl.d;
  const lb = b.lb && d0.fach ? L.lernbereiche(d0.fach, +d0.jg).find(x => x.id === b.lb) : null, kb = d0.fach ? L.kompetenzbereiche?.(d0.fach)?.p || [] : [];
  const d = dialog(`${KI} Lernzeiten planen · ${esc((b.nr ? b.nr + ' ' : '') + b.t)}`, `
    <div class="jp-f"><label class="f">Stunden für diesen Lernbereich<input type="number" id="jgS" min="1" max="200" step="1" value="${+b.std || 8}"></label>
      <label class="f">Eine Lernzeit dauert<select id="jgL"><option value="2"${(+d0.lzStd || 2) === 2 ? ' selected' : ''}>2 Stunden (Doppelstunde)</option><option value="1"${+d0.lzStd === 1 ? ' selected' : ''}>1 Stunde</option></select></label></div>
    <p class="help" id="jgN"></p>
    ${lzItems(b).length ? `<p class="warnbox">Hier wurde schon geplant – die noch leeren geplanten Lernzeiten werden ersetzt. Lernzeiten, die es im Kurs schon gibt, bleiben.</p>` : ''}
    <fieldset class="jp-src"><legend>${KI} Mit KI einteilen</legend>
      <p class="help" style="margin-top:0">1. Text kopieren und in deine KI einfügen. 2. Antwort hier einfügen. Im Text stehen nur Fach, Jahrgang und Lehrplaninhalte – nichts über deine Kinder.</p>
      <textarea id="jgP" readonly rows="5" aria-label="Text für die KI"></textarea>
      <div class="bar"><button type="button" class="btn ki" id="jgC">${KI} Text für die KI kopieren</button></div>
      <label class="f">Antwort der KI<textarea id="jgA" rows="5" placeholder="Titel | Stunden | Ziel | Kern | Anschluss"></textarea></label>
      <p class="help" id="jgV"></p></fieldset>
    <div class="err" id="err"></div>
    <div class="btns"><button class="btn" id="jgO" title="Ohne KI: gleichmäßig aus den Inhalten des Lehrplans">Ohne KI füllen</button><span class="sp"></span><button class="btn" data-close>Abbrechen</button><button class="btn pri ki" id="jgOk" disabled>${KI} Übernehmen</button></div>`);
  const E = q => $(q, d.el), std = () => Math.max(1, Math.min(200, Math.round(+E('#jgS').value || 1))), len = () => +E('#jgL').value || 2, n = () => Math.ceil(std() / len());
  const prompt = () => `Du planst Unterricht am bayerischen Gymnasium (LehrplanPLUS).
Fach: ${d0.fach || '–'} · Jahrgangsstufe: ${d0.jg || '–'}
Lernbereich: ${(b.nr ? b.nr + ' ' : '') + b.t}
Stundenrahmen: ${std()} Unterrichtsstunden (je 45 Minuten).
${lb?.k?.length ? 'Inhalte laut Lehrplan: ' + lb.k.join('; ') + '\n' : ''}${lb?.ko?.length ? 'Kompetenzerwartungen (Kurzfassung): ' + lb.ko.join('; ') + '\n' : ''}${kb.length ? 'Kompetenzbereiche des Fachs: ' + kb.join(', ') + '\n' : ''}
Teile den Lernbereich in genau ${n()} Lernzeiten zu je ${len()} ${len() === 1 ? 'Stunde' : 'Stunden'} ein (die letzte darf kürzer sein; die Summe ist ${std()}). Plane einen roten Faden: Jede Lernzeit baut auf der davor auf und bereitet die nächste vor – Einstieg, Erarbeitung, Übung und Vertiefung, am Ende Sicherung. Jede Lernzeit ist eine abgeschlossene Einheit mit einem klaren Thema. Die Lernpakete dazu entstehen später einzeln aus diesem Plan.

Antworte NUR mit ${n()} Zeilen in genau diesem Format (fünf Angaben, mit | getrennt), ohne Einleitung, ohne Nummern, ohne Tabelle:
Titel | Stunden | Ziel (was die Kinder danach können, ein Satz) | Kern (zentrale Aufgabe oder Experiment) | Anschluss (was die nächste Lernzeit daraus braucht)`;
  const sync = () => { E('#jgN').textContent = `Das ergibt ${n()} ${n() === 1 ? 'Lernzeit' : 'Lernzeiten'}. Sie stehen danach als geplant im Lernbereich und sind noch leer – das Lernpaket dazu legst du später an.`; E('#jgP').value = prompt(); };
  const read = () => { const X = parseLz(E('#jgA').value, len()), sum = X.reduce((q, x) => q + x.std, 0); E('#jgV').textContent = X.length ? `${X.length} ${X.length === 1 ? 'Lernzeit' : 'Lernzeiten'} erkannt, zusammen ${sum} Std.${sum !== std() ? ` (Rahmen: ${std()})` : ''}` : (E('#jgA').value.trim() ? 'Noch nichts erkannt – erwartet wird je Zeile: Titel | Stunden | Ziel | Kern | Anschluss' : ''); E('#jgOk').disabled = !X.length; return X; };
  E('#jgS').oninput = sync; E('#jgL').onchange = () => { sync(); read(); }; E('#jgA').oninput = read; sync();
  E('#jgC').onclick = async () => { try { await navigator.clipboard.writeText(E('#jgP').value); toast('✓ Text kopiert – jetzt in deine KI einfügen', 4000); } catch (e) { E('#jgP').select(); toast('Markiert – bitte mit „Kopieren“ übernehmen', 4000); } };
  const save = async items => { try { const S0 = std(), L0 = len(); await mut(H, pl, dd => { const x = dd.blocks.find(q => q.id === b.id); if (!x) return false; x.items = [...items, ...(x.items || []).filter(isPr)]; if (!x.std) x.std = S0; dd.lzStd = L0; }); const Z = zuGet(P); if (Z.delete(b.id)) zuSet(P, Z); d.close(); toast(`✓ ${items.length} geplante Lernzeiten angelegt`, 4000); done(); } catch (er) { E('#err').textContent = er.message; } };
  E('#jgOk').onclick = () => { const X = read(); if (X.length) save(X); };
  E('#jgO').onclick = () => { const N = n(), k = lb?.k?.length ? lb.k : [], items = []; let rest = std();
    for (let i = 0; i < N; i++) { const h = Math.min(len(), rest); rest -= h; const t = k.length ? k[Math.min(k.length - 1, Math.floor(i * k.length / N))] : `Lernzeit ${i + 1}`;
      const dup = items.filter(x => x.t0 === t).length; items.push({ id: bid(), t: dup ? `${t} (${dup + 1})` : t, t0: t, std: h }); }
    save(items.map(({ t0, ...x }) => x)); };
}

/** geteilter Plan auf dem Bildschirm: alle 40 s nachsehen, ob eine Kolleg:in ihn geändert hat (nur die Fassung; der Inhalt kommt nur bei Bedarf) */
let WT = 0;
function watch(H, P, paint, X) {
  clearInterval(WT); const pl0 = cur(P); if (!pl0 && P.jp?.loaded) return;
  WT = setInterval(async () => {
    const el = $('#uPlan'), pl = cur(P); if (!el) return clearInterval(WT); if (!pl || (pl.own && !pl.mit.length) || document.visibilityState !== 'visible' || $('.dlg, .editor, #uPlan.jp-drag') || el.contains(document.activeElement) && /INPUT|SELECT/.test(document.activeElement.tagName)) return;
    try { const r = await H.api('jp_ver', { id: pl.id }); if (cur(P) !== pl || (r.v === pl.v && !!r.w === !!pl.w)) return;
      if (!r.v) { clearInterval(WT); H.toast('Dieser Jahresplan wird nicht mehr mit dir geteilt.', 6000); return X.weg?.(); }
      const f = (await loadPlans(H, pl.id))[0]; if (f) { const neu = f.v !== pl.v && !f.by_me; Object.assign(pl, f); paint(); if (neu && r.by) H.toast(`Jahresplan aktualisiert – geändert von ${H.esc(r.by)}`, 4000); } } catch (e) { }
  }, 40000);
}
