// probe · Modul Unterricht, Übersicht (23.12.2026 verschlankt): je Kurs EINE Zeile – Kursname (führt in den Kurs), Stand (Stundenbalken des
// Jahresplans, sonst ein kleiner Zeitstrahl aus Punkten), „Als Nächstes“ und Knöpfe. Oben „Jetzt“ für laufende Lernzeiten. Nichts klappt auf:
// Live-Ansicht, Lösungen und die Chronologie mit Karten liegen im Kurs (Bereich „Lernzeiten“, kursStrip).
// Der Server liefert nur Zahlen (fertig/dabei je Einheit), keine Namen. Der Jahresplan wird im Browser entschlüsselt (persönlicher Schlüssel).
import { ic } from './icons.js';
import { loadPlans } from './jplan.js';
import * as LZ from './lernzeit.js';

const $ = (s, r = document) => r.querySelector(s);
let X = {}; // aus unterricht.js: makeCourse, pull, onClick, startDialog, setPoll
export const ovWire = o => { X = o; };
const OV = { sel: null, top: null, Pm: new Map(), data: null, flash: 0, busy: false, tick: 0, order: null };
let SORT = 'dran', SLIM = false; // Zeitstrahl in der Kursseite: Kacheln ohne Zahlen, Antippen springt zur Lernzeit darunter
const ACT = u => u.status === 'laeuft' || u.status === 'pausiert';
const MON = ['Jan', 'Feb', 'März', 'Apr', 'Mai', 'Juni', 'Juli', 'Aug', 'Sep', 'Okt', 'Nov', 'Dez'];
const dk = t => { const d = new Date(t * 1000); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const dm = t => new Date(t * 1000).toLocaleDateString('de-DE', { day: 'numeric', month: 'numeric' });
const wd = t => new Date(t * 1000).toLocaleDateString('de-DE', { weekday: 'short', day: 'numeric', month: 'numeric' });
const hm = t => new Date(t * 1000).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
const nowS = () => Date.now() / 1000 + (OV.off || 0);
const sortK = (a, b) => String(a).localeCompare(String(b), 'de', { numeric: true, sensitivity: 'base' });

/** Lernzeiten eines Kurses (wie in der Kursansicht): laufende Lernzeit, vorbereitet, laufend ohne Lernzeit, beendet */
export function courseGroups(units, lz) {
  const main = lz ? units.find(u => u.id === lz.unit) : null, live = u => ACT(u);
  const LZG = main ? (() => { const pflicht = [main, ...units.filter(u => +u.with_id === main.id && live(u))], pid = new Set(pflicht.map(u => u.id)), bonus = units.filter(u => pid.has(+u.after_id) && live(u));
    return { key: 'lz', mode: 'lz', t: lz.started, pflicht, bonus, units: [...pflicht, ...bonus], last: lz.started }; })() : null;
  const inLz = new Set(LZG ? LZG.units.map(u => u.id) : []);
  const ready = units.filter(u => u.status === 'bereit'), rest = units.filter(u => u.status !== 'bereit' && !inLz.has(u.id));
  const key = g => String(g.units[0].id);
  const R = LZ.lzGroups(ready, u => +u.start_at || +u.started, { perRoot: true }).map(g => ({ ...g, key: key(g), mode: 'ready', plan: +(g.units.find(u => u.start_at)?.start_at || 0) }));
  const G = LZ.lzGroups(rest, u => +u.started).map(g => ({ ...g, key: key(g), mode: g.units.some(ACT) ? 'run' : 'done' }));
  return { lz: LZG, ready: R, past: G };
}
const findGroup = (CG, key) => key === 'lz' ? CG.lz : [...CG.ready, ...CG.past].find(g => g.key === key || g.units.some(u => String(u.id) === key));

/* ---------- Daten ---------- */
async function load(H) {
  const r = await H.api('ut_overview', { schuljahr: H.S.sj });
  OV.off = r.now - Date.now() / 1000;
  const byC = new Map(r.classes.map(c => [+c.id, { c, units: [] }]));
  for (const u of r.units) byC.get(+u.class_id)?.units.push(u);
  for (const [cid, x] of byC) x.g = courseGroups(x.units, r.lz[cid] || null);
  // ausgeblendete Kurse (Modul Kurse, z. B. Testklasse) nicht zeigen – außer solange dort gerade eine Lernzeit läuft
  // (laufende oder pausierte Einheiten allein reichen nicht: in einer Testklasse bleiben sie oft liegen)
  const hidden = []; for (const [cid, x] of byC) if (+x.c.hidden && !x.g.lz) { hidden.push(x.c); byC.delete(cid); }
  return { ...r, byC, hidden };
}
/** Demo: wie beim Öffnen des Kurses – die vorbereitete Lernzeit „Der Elektromagnet“ in Physik 7d */
async function demoHook(H, D) {
  if (!H.S.user?.is_demo) return false;
  const c = D.classes.find(x => /^7d$/i.test(x.name || '') && /^physik$/i.test(x.fach || ''));
  if (!c || D.units.some(u => +u.class_id === +c.id && u.title === 'Der Elektromagnet')) return false;
  try { return !!(await H.withBusy('Demo-Stunde wird vorbereitet …', async () => (await import('./lzdemo.js')).ensureLzDemo(H, +c.id))); } catch (er) { console.warn('Demo-Lernzeit:', er); return false; }
}

/* ---------- Kachel ---------- */
function partsHtml(H, x, g) {
  const n = u => { try { const t = u.targets ? JSON.parse(u.targets) : null; return t?.length || +x.c.roster_n || 0; } catch (e) { return +x.c.roster_n || 0; } };
  const row = (u, bonus) => { const k = OV.data.counts[u.id] || { on: 0, sub: 0 }, lp = u.form === 'lernpfad' || u.form === 'challenge', N = n(u);
    const pct = lp && N ? Math.round((bonus ? k.on : k.sub) / N * 100) : 0;
    return `<span class="ovp${bonus ? ' ovb' : ''}">${ic(u.form === 'challenge' ? 'bolt' : u.form === 'lernpfad' ? 'flow' : u.form === 'jpad' ? 'jpad' : 'apps')}<i class="ovt"><b style="width:${Math.min(100, pct)}%"></b></i><span>${lp && !bonus ? `${k.sub}/${N}` : `${k.on} dabei`}</span></span>`; };
  return g.pflicht.slice(0, 3).map(u => row(u, false)).join('') + g.bonus.slice(0, 2).map(u => row(u, true)).join('');
}
function tileHtml(H, x, g) {
  const { esc } = H, z = g.mode === 'lz' ? OV.data.lz[x.c.id] : null, paused = g.mode === 'run' && !g.units.some(u => u.status === 'laeuft');
  const [st, lab] = g.mode === 'lz' ? ['run', 'Läuft'] : g.mode === 'run' ? [paused ? 'ps' : 'run', paused ? 'Pausiert' : 'Läuft'] : g.mode === 'ready' ? [g.plan ? 'plan' : 'ready', g.plan ? 'Geplant' : 'Startklar'] : ['done', 'Beendet'];
  const LP = g.pflicht.filter(u => !+u.with_id), title = [...new Set(LP.map(u => u.title || 'ohne Titel'))].join(' · ');
  const m = z ? LZ.lzPhase(z, nowS())[1] : g.mode === 'ready' ? (g.plan ? `${wd(g.plan)} · ${hm(g.plan)} Uhr` : 'jederzeit startbar') : g.mode === 'run' ? `seit ${wd(g.t)}` : `${wd(g.t)} · ${hm(g.t)} Uhr`;
  const presi = (z && z.presi) || OV.data.lz_presi.some(p => g.units.some(u => u.id === p.unit));
  const is = b => b && b.cid === x.c.id && b.key === g.key, on = is(OV.top) || is(OV.sel), sel = is(OV.sel);
  return `<div class="tile et ut-${st}${on ? ' ov-on' : ''}${sel ? ' ov-sel' : ''}" role="button" tabindex="0" data-ovsel="${x.c.id}|${g.key}" ${SLIM ? '' : `aria-pressed="${on}" `}title="${SLIM ? 'Zu dieser Lernzeit springen' : sel ? 'Schließen' : is(OV.top) ? 'Steht oben groß' : 'Hier aufklappen'}">
    <span class="et-pill">${esc(lab)}</span><span class="t" title="${esc(title)}">${esc(title)}</span><span class="m">${esc(m)}${presi ? ` <span class="ovpr" title="mit Presi">${ic('board')}</span>` : ''}</span>
    ${SLIM ? '' : `<span class="ovps">${partsHtml(H, x, g)}</span>`}</div>`;
}
/** Leiste eines Kurses: ＋, geplant/startklar, heute, laufend und beendet (neueste links) */
function stripHtml(H, x) {
  const { g } = x, C = [], col = (a, b, cls = '') => C.push(`<div class="es-t ${cls}">${a}</div><div class="es-l ${cls}">${b}</div>`);
  const add = `<button type="button" class="tile et et-add" data-ovadd="${x.c.id}" title="Neue Lernzeit – neu mit KI, aus deinen Lernpaketen oder selbst; liegt danach startklar hier">${ic('plus')}<span> Lernzeit</span></button>`;
  const fut = [...g.ready].sort((a, b) => (b.plan || 0) - (a.plan || 0) || b.t - a.t), past = [...(g.lz ? [g.lz] : []), ...g.past].sort((a, b) => b.t - a.t);
  if (!fut.length && !past.length) return `<div class="es-empty">${add}<p class="help">Noch keine Lernzeit in diesem Kurs.</p></div>`;
  // Standard wie ein Zeitstrahl: links die Vergangenheit, rechts heute, Vorbereitetes und ＋ (Konto-Menü „Neueste links“, prefs.zeit_links: umgekehrt)
  if (!H.S?.user?.prefs?.zeit_links) {
    const today = dk(nowS()); let mon = null, first = true, tod = false;
    for (const y of past.slice().reverse()) {
      const d = dk(y.t), mm = d.slice(0, 7);
      if (mm !== mon) { const [yy, mo] = mm.split('-'); col('', `<span class="es-ml">${MON[+mo - 1]}${mo === '01' || first ? ' ' + yy.slice(2) : ''}</span>`, 'es-mon'); mon = mm; first = false; }
      if (d === today) tod = true;
      const st = y.mode === 'lz' || y.mode === 'run' ? 'run' : 'done';
      col(tileHtml(H, x, y), `<i class="es-dot ut-${st}" aria-hidden="true"></i><span class="es-d${d === today ? ' es-nowl' : ''}">${d === today ? 'heute' : dm(y.t)}</span>`);
    }
    if (!tod) col('<i class="es-now" aria-hidden="true"></i>', '<span class="es-nowl">heute</span>', 'es-today');
    for (const y of fut.slice().reverse()) col(tileHtml(H, x, y), `<i class="es-dot ut-${y.plan ? 'plan' : 'ready'}" aria-hidden="true"></i><span class="es-d">${y.plan ? dm(y.plan) : 'startklar'}</span>`);
    col(add, '', 'es-add');
    return `<div class="es-wrap es-r" data-ovrow="${x.c.id}"><div class="es" aria-label="Lernzeiten, älteste zuerst – rechts heute und Vorbereitetes">${C.join('')}</div></div>`;
  }
  col(add, '', 'es-add');
  for (const y of fut) col(tileHtml(H, x, y), `<i class="es-dot ut-${y.plan ? 'plan' : 'ready'}" aria-hidden="true"></i><span class="es-d">${y.plan ? dm(y.plan) : 'startklar'}</span>`);
  const today = dk(nowS()); let mon = null, first = true, tod = false;
  for (const y of past) {
    const d = dk(y.t);
    if (!tod && d <= today) { if (d !== today) col('<i class="es-now" aria-hidden="true"></i>', '<span class="es-nowl">heute</span>', 'es-today'); tod = true; }
    const mm = d.slice(0, 7); if (mm !== mon) { const [yy, mo] = mm.split('-'); col('', `<span class="es-ml">${MON[+mo - 1]}${mo === '01' || first ? ' ' + yy.slice(2) : ''}</span>`, 'es-mon'); mon = mm; first = false; }
    const st = y.mode === 'lz' || y.mode === 'run' ? 'run' : 'done';
    col(tileHtml(H, x, y), `<i class="es-dot ut-${st}" aria-hidden="true"></i><span class="es-d${d === today ? ' es-nowl' : ''}">${d === today ? 'heute' : dm(y.t)}</span>`);
  }
  if (!tod) col('<i class="es-now" aria-hidden="true"></i>', '<span class="es-nowl">heute</span>', 'es-today');
  return `<div class="es-wrap" data-ovrow="${x.c.id}"><div class="es" aria-label="Lernzeiten, neueste zuerst">${C.join('')}</div></div>`;
}
/** Kartenchronologie eines Kurses für die Kursseite (Bereich „Lernzeiten“) */
export function kursStrip(H, P) {
  const keep = [OV.data, OV.top, OV.sel, OV.off];
  OV.data = { counts: {}, lz: P.lz ? { [P.cid]: P.lz } : {}, lz_presi: P.lzPresi || [] }; OV.top = OV.sel = null; OV.off = P.lzOff || 0; SLIM = true;
  try { return stripHtml(H, { c: { id: P.cid, roster_n: 0 }, units: P.units, g: courseGroups(P.units, P.lz) }); } finally { [OV.data, OV.top, OV.sel, OV.off] = keep; SLIM = false; }
}

/* ---------- Jahresplan je Kurs: Stunden gehalten / Richtwert (nur im Browser) ---------- */
const JPC = { plans: null, enc: new Map() };
async function planStand(H, D) {
  const C = D.classes.filter(c => +c.plan_id); if (!C.length) return;
  if (!JPC.plans || C.some(c => !JPC.plans.has(+c.plan_id))) { JPC.plans = new Map(); try { for (const x of await loadPlans(H)) if (!x.zu) JPC.plans.set(+x.id, x.d); } catch (e) { return; } }
  for (const c of C) { const pl = JPC.plans.get(+c.plan_id), x = D.byC.get(+c.id); if (!pl || !x || !Array.isArray(pl.blocks)) continue;
    let k = {}; if (c.plan_enc) { if (!JPC.enc.has(c.plan_enc)) try { JPC.enc.set(c.plan_enc, (await H.K.open(H.S.priv, c.plan_enc))?.u || {}); } catch (e) { JPC.enc.set(c.plan_enc, {}); } k = JPC.enc.get(c.plan_enc); }
    const B = new Set(pl.blocks.filter(b => !b.opt).map(b => b.id)), soll = pl.blocks.filter(b => !b.opt).reduce((s, b) => s + (+b.std || 0), 0);
    const ist = x.units.reduce((s, u) => s + (B.has(k[u.id]?.b) ? +k[u.id].std || 0 : 0), 0);
    if (soll) x.jp = { ist, soll }; }
}

/* ---------- schlanke Übersicht ---------- */
/** Titel einer Lernzeit für die Zeile: der erste, weitere nur als Anzahl */
const titleOf = g => { const T = [...new Set(g.pflicht.filter(u => !+u.with_id).map(u => u.title || 'ohne Titel'))]; return T.length ? [T[0], T.length - 1] : ['ohne Titel', 0]; };
const titleHtml = (H, g) => { const [t, n] = titleOf(g); return `<b>${H.esc(t)}</b>${n ? ` <span class="help">+ ${n} weitere</span>` : ''}`; };
/** läuft heute (Lernzeit oder heute gestartete Einheit) – ältere, nie beendete Einheiten sind nur „noch offen“ */
const fresh = g => g.mode === 'run' && dk(g.t) === dk(nowS());
const liveOf = x => x.g.lz || x.g.past.find(fresh) || null;
const stale = x => x.g.past.filter(g => g.mode === 'run' && !fresh(g)).length;
const kname = (H, c) => `${H.esc(c.name)}${c.fach ? ' ' + H.esc(c.fach) : ''}`;
/** kleiner Zeitstrahl: beendete Lernzeiten als Punkte (höchstens die letzten 16), laufende hervorgehoben, „heute“, Vorbereitetes als Umriss */
function dotsHtml(x) {
  const past = [...x.g.past].sort((a, b) => a.t - b.t), done = past.filter(g => !fresh(g)), run = liveOf(x) ? 1 : 0, more = Math.max(0, done.length - 16);
  return `<div class="ovs-dots" role="img" aria-label="${done.length} bisher${run ? ', eine läuft' : ''}, ${x.g.ready.length} vorbereitet">${more ? `<span class="ovs-more">+${more}</span>` : ''}${done.slice(-16).map(() => '<i></i>').join('')}${run ? '<i class="run"></i>' : ''}<b></b>${x.g.ready.map(() => '<i class="plan"></i>').join('')}</div>`;
}
function standHtml(x) {
  if (x.jp) return `<div class="ovs-jp"><div class="ovs-bar" role="img" aria-label="${x.jp.ist} von ${x.jp.soll} Stunden"><i style="width:${Math.min(100, Math.round(x.jp.ist / x.jp.soll * 100))}%"></i></div><span class="help">${x.jp.ist} von ${x.jp.soll} Std. im Jahresplan</span></div>`;
  return dotsHtml(x);
}
function nextHtml(H, x) {
  const { esc } = H, R = [...x.g.ready].sort((a, b) => (a.plan || nowS()) - (b.plan || nowS()) || a.t - b.t), live = liveOf(x), n = stale(x);
  const open = n ? ` <span class="help ovs-open" title="Im Kurs unter „Lernzeiten“ beenden">· ${n} ${n === 1 ? 'Lernzeit' : 'Lernzeiten'} nicht beendet</span>` : '';
  if (live) return `<span class="ovs-live">läuft:</span> ${titleHtml(H, live)}${open}`;
  if (R.length) return `<span class="help">Als Nächstes:</span> ${titleHtml(H, R[0])} · ${R[0].plan ? esc(wd(R[0].plan)) : 'startklar'}${open}`;
  const last = [...x.g.past].sort((a, b) => b.t - a.t)[0];
  return last ? `<span class="help">Nichts geplant · zuletzt</span> ${titleHtml(H, last)} · ${esc(dm(last.t))}${open}` : '<span class="help">Noch keine Lernzeit.</span>';
}
/** Zeile eines Kurses: als Ganzes antippbar (führt in den Kurs); rechts nur, was jetzt zu tun ist */
function rowHtml(H, x) {
  const live = liveOf(x), go = live ? `<a class="btn pri" href="#/uk/${x.c.id}" data-kgo="lernzeiten">${ic('live')} Live ansehen</a>` : x.g.ready.length ? `<a class="btn pri" href="#/uk/${x.c.id}" data-kgo="lernzeiten" title="Im Kurs starten">${ic('play')} Starten</a>` : '';
  return `<article class="card ovs-row${live ? ' ovs-on' : ''}" data-ovc="${x.c.id}" data-ovgo="${x.c.id}"><div class="ovs-k"><a href="#/uk/${x.c.id}" class="ovs-name">${kname(H, x.c)} ›</a><span class="help">${+x.c.roster_n} Kinder · ${+x.c.paired} gekoppelt</span></div>
    ${standHtml(x)}<div class="ovs-next">${nextHtml(H, x)}</div>${go ? `<div class="ovs-btn">${go}</div>` : ''}</article>`;
}
function nowHtml(H, x) {
  const z = OV.data.lz[x.c.id], k = OV.data.counts[x.g.lz.pflicht[0]?.id] || { on: 0 };
  return `<section class="ovs-now" aria-label="Läuft gerade"><span class="ovs-nowl"><i></i>Jetzt</span><div class="ovs-nowt"><span class="ovs-nowh">${kname(H, x.c)} – ${titleHtml(H, x.g.lz)}</span><span>${H.esc(z ? LZ.lzPhase(z, nowS())[1] : '')}${k.on ? ` · ${k.on} dabei` : ''}</span></div>
    <a class="btn pri" href="#/uk/${x.c.id}" data-kgo="lernzeiten">${ic('live')} Live ansehen</a></section>`;
}
function sorted() {
  try { SORT = localStorage.getItem('probe-uovsort') || 'dran'; } catch (e) { } if (!['dran', 'az', 'za'].includes(SORT)) SORT = 'dran';
  const prio = x => x.g.lz ? 0 : liveOf(x) ? 1 : x.g.ready.length ? 2 : 3;
  const byName = (a, b) => sortK(a.c.name || '', b.c.name || '') || sortK(a.c.fach || '', b.c.fach || ''), dir = SORT === 'za' ? -1 : 1;
  return [...OV.data.byC.values()].sort((a, b) => SORT === 'dran' ? prio(a) - prio(b) || byName(a, b) : dir * byName(a, b));
}
function draw(H) {
  const el = $('#uOv'); if (!el || !OV.data) return;
  const L = sorted();
  if (!L.length) { el.innerHTML = '<div class="card"><p>Du musst unter <b>„Kurse“</b> erst einen Kurs anlegen – dann kannst du dort Unterricht starten.</p><div class="btns"><a class="btn pri" href="#/klassen">Zu den Kursen</a></div></div>'; return; }
  const sortBar = L.length > 1 ? `<div class="e-sort" role="radiogroup" aria-label="Kurse sortieren">${[['dran', `${ic('alarm')}<span>Als Nächstes</span>`, 'Was als Nächstes dran ist: laufende Lernzeit, laufende Einheiten, Vorbereitetes'], ['az', 'Kurse A→Z', 'Nach Kursen von A nach Z'], ['za', 'Kurse Z→A', 'Nach Kursen von Z nach A']].map(([k, t, h]) => `<button type="button" role="radio" aria-checked="${SORT === k}" data-uovsort="${k}" title="${h}">${t}</button>`).join('')}</div>` : '';
  const hid = OV.data.hidden || [], now = L.filter(x => x.g.lz);
  el.innerHTML = `${now.map(x => nowHtml(H, x)).join('')}<div class="bar ov-head"><h2>Kurse</h2><span class="sp"></span>${sortBar}</div><div class="ovs">${L.map(x => rowHtml(H, x)).join('')}</div>
    <p class="help ovs-leg"><i class="d"></i> bisherige Lernzeit <b></b> heute <i class="d plan"></i> vorbereitet · Mit Jahresplan steht der Stundenbalken. Die Lernzeiten selbst findest du im Kurs.</p>
    ${hid.length ? `<p class="help e-hid">${ic('eyeoff')} ausgeblendet: ${hid.map(c => H.esc(c.name + (c.fach ? ' ' + c.fach : ''))).join(', ')} · <a href="#/klassen">in „Kurse“ einblenden</a></p>` : ''}`;
}
async function refresh(H) { try { const D = await load(H); await planStand(H, D); OV.data = D; draw(H); } catch (e) { } }

/** in die Startseite des Moduls Unterricht einhängen (Platzhalter #uOv) */
export async function ovMount(H) {
  const el = $('#uOv'); if (!el) return;
  OV.sel = null; OV.top = null; OV.Pm = new Map(); OV.tick = 0; JPC.plans = null;
  try { let D = await load(H); if (await demoHook(H, D)) D = await load(H); await planStand(H, D); OV.data = D; } catch (er) { el.innerHTML = `<p class="err">${H.esc(er.message)}</p>`; return; }
  draw(H);
  el.addEventListener('click', async ev => {
    const s = ev.target.closest('[data-uovsort]'); if (s) { ev.stopPropagation(); try { localStorage.setItem('probe-uovsort', s.dataset.uovsort); } catch (e) { } draw(H); return; }
    const g = ev.target.closest('[data-kgo]'); if (g) { try { sessionStorage.setItem('probe-ktab', `${g.getAttribute('href').split('/').pop()}|${g.dataset.kgo}`); } catch (e) { } return; }
    const r = ev.target.closest('[data-ovgo]'); if (r && !ev.target.closest('a, button')) { location.hash = `#/uk/${r.dataset.ovgo}`; return; } // ganze Zeile: in den Kurs
  });
  // Zahlen alle 30 s neu holen; endet, wenn die Übersicht weg ist
  const iv = setInterval(async () => {
    if (!el.isConnected) { clearInterval(iv); return; }
    if (document.visibilityState !== 'visible' || OV.busy || $('.dlg')) return;
    OV.busy = true;
    try { const D = await load(H); if (JSON.stringify([D.units, D.counts, D.lz, D.classes]) !== JSON.stringify([OV.data.units, OV.data.counts, OV.data.lz, OV.data.classes])) { await planStand(H, D); OV.data = D; draw(H); } } catch (e) { } finally { OV.busy = false; }
  }, 30000);
  X.setPoll?.(iv);
}
