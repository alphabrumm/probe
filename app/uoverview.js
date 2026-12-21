// probe · Modul Unterricht, Übersicht (17.12.2026): je Kurs eine waagerechte Leiste mit Zeitstrahl wie bei „Meine Prüfungen“
// (neueste links: geplant/startklar – „heute“ – Vergangenes nach rechts), jede Kachel eine kompakte Lernzeit.
// Oben die große Ansicht: die laufende Lernzeit (volle Karte – die Stunde lässt sich von hier aus halten), sonst die nächste startklare.
// Kachel antippen: ihr Kurs rückt ganz nach oben, die große Ansicht klappt darunter auf (Zeiger auf die Kachel), die laufende Lernzeit
// wird zum Band. Schließen (✕, Kachel erneut, „Zurück zur Übersicht“): Kurse wieder sortiert, der Kurs blinkt kurz auf.
// Der Server liefert für die Leisten nur Zahlen (fertig/dabei je Einheit), keine Namen; die große Ansicht lädt den Kurs wie die Kursansicht.
import { ic } from './icons.js';
import * as LZ from './lernzeit.js';

const $ = (s, r = document) => r.querySelector(s);
let X = {}; // aus unterricht.js: makeCourse, pull, onClick, startDialog, setPoll
export const ovWire = o => { X = o; };
const OV = { sel: null, top: null, Pm: new Map(), data: null, flash: 0, busy: false, tick: 0, order: null };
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
  return `<div class="tile et ut-${st}${on ? ' ov-on' : ''}${sel ? ' ov-sel' : ''}" role="button" tabindex="0" data-ovsel="${x.c.id}|${g.key}" aria-pressed="${on}" title="${sel ? 'Schließen' : is(OV.top) ? 'Steht oben groß' : 'Hier aufklappen'}">
    <span class="et-pill">${esc(lab)}</span><span class="t" title="${esc(title)}">${esc(title)}</span><span class="m">${esc(m)}${presi ? ` <span class="ovpr" title="mit Presi">${ic('board')}</span>` : ''}</span>
    <span class="ovps">${partsHtml(H, x, g)}</span></div>`;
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
function courseHtml(H, x, extra = '') {
  const det = OV.sel && OV.sel.cid === x.c.id ? `<div id="ovSel" class="ov-big ov-det">${bigInner(H, OV.sel)}</div>` : '';
  const { esc } = H, n = x.units.length, L = (x.g.lz ? 1 : 0) + x.g.ready.length + x.g.past.length;
  return `<section class="card klasse-card ov-c${OV.flash === x.c.id ? ' ov-flash' : ''}${extra}" data-ovc="${x.c.id}"><div class="klasse"><h2><a href="#/uk/${x.c.id}">${esc(x.c.name)}${x.c.fach ? ' ' + esc(x.c.fach) : ''}</a></h2>
    <span class="help">${+x.c.roster_n} Schüler:innen · ${+x.c.paired} gekoppelt · ${L} ${L === 1 ? 'Lernzeit' : 'Lernzeiten'}${n ? ` · ${n} ${n === 1 ? 'Einheit' : 'Einheiten'}` : ''}</span><span class="sp"></span>
    <a class="btn sm ghost" href="#/uk/${x.c.id}" title="Kursansicht: Kopplung, Bearbeitungsstatistik, Tafel-Code">${ic('fwd')} Kurs öffnen</a></div>${stripHtml(H, x)}${det}</section>`;
}

/* ---------- große Ansicht (oben) und aufgeklappte Lernzeit (unter ihrem Kurs) ---------- */
/** oben groß: die laufende Lernzeit, sonst die nächste startklare bzw. geplante */
function pickTop() {
  const D = OV.data, lzs = [...D.byC.values()].filter(x => x.g.lz).sort((a, b) => b.g.lz.t - a.g.lz.t);
  if (lzs.length) return { cid: lzs[0].c.id, key: 'lz' };
  const R = [...D.byC.values()].flatMap(x => x.g.ready.map(g => ({ x, g }))).sort((a, b) => (a.g.plan || nowS()) - (b.g.plan || nowS()) || a.g.t - b.g.t);
  return R.length ? { cid: R[0].x.c.id, key: R[0].g.key, next: true } : null;
}
async function ensureP(H, cid) {
  if (OV.Pm.has(cid)) return OV.Pm.get(cid);
  const P = await X.makeCourse(H, cid); await X.pull(H, P);
  P.ov = live => { drawBig(H); if (!live) refresh(H); };
  OV.Pm.set(cid, P); return P;
}
function bigInner(H, b) {
  const P = b && OV.Pm.get(b.cid); if (!P) return '<p class="help">lädt …</p>';
  const { esc } = H, det = b === OV.sel;
  let card = '';
  if (b.key === 'lz') card = LZ.lzHtml(H, P);
  else { const CG = courseGroups(P.units, P.lz), g = findGroup(CG, b.key); if (g) card = LZ.lzGroupHtml(H, P, g, g.mode === 'lz' ? 'run' : g.mode); }
  if (!card) return '<p class="help">Diese Lernzeit gibt es nicht mehr.</p>';
  if (det) return card; // aufgeklappt: ✕ steht im Kopf der Karte (postBig)
  return `<div class="ov-bar"><span class="help">${b.next ? 'Als Nächstes · ' : 'Gerade im Unterricht · '}<b>${esc(P.c.name)}${P.c.fach ? ' ' + esc(P.c.fach) : ''}</b></span><span class="sp"></span>
    <a class="btn sm ghost" href="#/uk/${P.cid}">${ic('fwd')} Kurs öffnen</a></div>${card}`;
}
function drawBig(H) { const t = $('#ovBig'), d = $('#ovSel'); if (t) t.innerHTML = bigInner(H, OV.top); if (d) d.innerHTML = bigInner(H, OV.sel); notch(); }
/** ✕ in den Kopf der aufgeklappten Karte */
function postBig() {
  const h = $('#ovSel .lz-head'); if (!h || h.querySelector('[data-ovclose]')) return;
  h.insertAdjacentHTML('beforeend', `<button type="button" class="btn sm ghost ov-x" data-ovclose="1" aria-label="Lernzeit zuklappen" title="Zuklappen">${ic('x')}</button>`);
}
/** Zeiger der aufgeklappten Lernzeit auf ihre Kachel */
function notch() {
  postBig(); const d = $('#ovSel'), t = $('.ov-sel'); if (!d) return;
  if (!t) { d.classList.remove('ov-pt'); return; }
  const x = t.getBoundingClientRect(), y = d.getBoundingClientRect(); d.style.setProperty('--nx', `${Math.max(16, Math.min(y.width - 32, x.left - y.left + x.width / 2 - 9))}px`); d.classList.add('ov-pt');
}

/* ---------- Zeichnen ---------- */
let SORT = 'dran';
function sorted() {
  try { SORT = localStorage.getItem('probe-uovsort') || 'dran'; } catch (e) { } if (!['dran', 'az', 'za'].includes(SORT)) SORT = 'dran';
  const all = [...OV.data.byC.values()];
  if (OV.sel && OV.order) return [...OV.order.map(id => OV.data.byC.get(id)).filter(Boolean), ...all.filter(x => !OV.order.includes(x.c.id))]; // aufgeklappt: nichts sortiert sich um
  const prio = x => x.g.lz ? 0 : x.g.past.some(g => g.mode === 'run') ? 1 : x.g.ready.length ? 2 : 3;
  const byName = (a, b) => sortK(a.c.name || '', b.c.name || '') || sortK(a.c.fach || '', b.c.fach || ''), dir = SORT === 'za' ? -1 : 1;
  const L = all.sort((a, b) => SORT === 'dran' ? prio(a) - prio(b) || byName(a, b) : dir * byName(a, b)); OV.order = L.map(x => x.c.id); return L;
}
function draw(H, anchor = null) {
  const el = $('#uOv'); if (!el || !OV.data) return;
  const keep = new Map([...el.querySelectorAll('[data-ovrow]')].map(r => [r.dataset.ovrow, r.scrollLeft]));
  const y0 = anchor ? $(anchor)?.getBoundingClientRect().top : null;
  OV.top = pickTop(); if (OV.sel && !OV.data.byC.get(OV.sel.cid)) OV.sel = null;
  const L = sorted();
  if (!L.length) { el.innerHTML = '<div class="card"><p>Du musst unter <b>„Kurse“</b> erst einen Kurs anlegen – dann kannst du dort Unterricht starten.</p><div class="btns"><a class="btn pri" href="#/klassen">Zu den Kursen</a></div></div>'; return; }
  const sortBar = L.length > 1 ? `<div class="e-sort" role="radiogroup" aria-label="Kurse sortieren">${[['dran', `${ic('alarm')}<span>Als Nächstes</span>`, 'Was als Nächstes dran ist: laufende Lernzeit, laufende Einheiten, Vorbereitetes'], ['az', 'Kurse A→Z', 'Nach Kursen von A nach Z'], ['za', 'Kurse Z→A', 'Nach Kursen von Z nach A']].map(([k, t, tt]) => `<button type="button" role="radio" aria-checked="${SORT === k}" data-uovsort="${k}" title="${tt}">${t}</button>`).join('')}</div>` : '';
  const top = OV.top ? `<div class="ov-top"><div id="ovBig" class="ov-big${OV.top.next ? ' ov-next' : ''}">${bigInner(H, OV.top)}</div></div>` : '';
  const hid = OV.data.hidden || [];
  el.innerHTML = `<div class="bar ov-head"><h2>Kurse</h2><span class="sp"></span>${sortBar}</div>${top}${L.map(x => courseHtml(H, x)).join('')}${hid.length ? `<p class="help e-hid">${ic('eyeoff')} ausgeblendet: ${hid.map(c => H.esc(c.name + (c.fach ? ' ' + c.fach : ''))).join(', ')} · <a href="#/klassen">in „Kurse“ einblenden</a></p>` : ''}`;
  for (const [k, v] of keep) { const r = el.querySelector(`[data-ovrow="${k}"]`); if (r) r.scrollLeft = v; }
  for (const w of el.querySelectorAll('.es-wrap.es-r')) if (!keep.has(w.dataset.ovrow)) w.scrollLeft = w.scrollWidth; // Zeitstrahl: anfangs ganz rechts (heute, Vorbereitetes, ＋)
  for (const on of el.querySelectorAll('.ov-on')) { const w = on.closest('.es-wrap'); if (w && !keep.has(w.dataset.ovrow)) { const a = on.getBoundingClientRect(), r = w.getBoundingClientRect(); if (a.left < r.left || a.right > r.right) w.scrollLeft += a.left - r.left - (r.width - a.width) / 2; } }
  if (anchor && y0 != null) { const y1 = $(anchor)?.getBoundingClientRect().top; if (y1 != null && Math.abs(y1 - y0) > 1) scrollBy(0, y1 - y0); } // angetippte Kachel bleibt unter dem Finger
  notch();
}
/** Zahlen der Leisten neu holen */
async function refresh(H) { try { OV.data = await load(H); draw(H); } catch (e) { } }

function toTop() { const t = $('#ovBig'); if (!t) return; scrollTo({ top: Math.max(0, t.getBoundingClientRect().top + scrollY - 80), behavior: 'smooth' }); t.classList.remove('ov-flash'); void t.offsetWidth; t.classList.add('ov-flash'); }
async function select(H, cid, key) {
  const sk = `[data-ovsel="${cid}|${key}"]`;
  if (OV.sel && OV.sel.cid === cid && OV.sel.key === key) return close(H); // dieselbe Kachel noch einmal: zuklappen
  if (OV.top && OV.top.cid === cid && OV.top.key === key) { if (OV.sel) close(H); return toTop(); } // steht schon oben groß
  OV.sel = { cid, key }; draw(H, sk);
  try { await ensureP(H, cid); drawBig(H); } catch (er) { H.toast('⚠ ' + H.esc(er.message)); }
}
function close(H) { const s = OV.sel; OV.sel = null; draw(H, s ? `[data-ovsel="${s.cid}|${s.key}"]` : null); }

/** in die Startseite des Moduls Unterricht einhängen (Platzhalter #uOv) */
export async function ovMount(H) {
  const el = $('#uOv'); if (!el) return;
  OV.sel = null; OV.Pm = new Map(); OV.tick = 0; OV.order = null;
  try { let D = await load(H); if (await demoHook(H, D)) D = await load(H); OV.data = D; } catch (er) { el.innerHTML = `<p class="err">${H.esc(er.message)}</p>`; return; }
  draw(H);
  if (OV.top) ensureP(H, OV.top.cid).then(() => drawBig(H)).catch(er => { const b = $('#ovBig'); if (b) b.innerHTML = `<p class="err">${H.esc(er.message)}</p>`; });
  const Pof = t => { const b = t.closest('#ovSel') ? OV.sel : t.closest('#ovBig') ? OV.top : null; return b && OV.Pm.get(b.cid); };
  el.addEventListener('click', async ev => {
    const s = ev.target.closest('[data-uovsort]'); if (s) { ev.stopPropagation(); try { localStorage.setItem('probe-uovsort', s.dataset.uovsort); } catch (e) { } OV.order = null; OV.sel = null; draw(H); return; }
    const c = ev.target.closest('[data-ovclose]'); if (c) { ev.stopPropagation(); close(H); return; }
    const a = ev.target.closest('[data-ovadd]'); if (a) { ev.stopPropagation(); try { const P = await ensureP(H, +a.dataset.ovadd); await X.newFromCourse(H, P); } catch (er) { H.toast('⚠ ' + H.esc(er.message)); } return; }
    const t = ev.target.closest('[data-ovsel]'); if (t) { ev.stopPropagation(); const [cid, key] = t.dataset.ovsel.split('|'); select(H, +cid, key); return; }
    const P = Pof(ev.target); if (P) { ev.stopPropagation(); await X.onClick(H, P, ev); }
  });
  el.addEventListener('keydown', ev => { if ((ev.key === 'Enter' || ev.key === ' ') && ev.target.matches?.('[data-ovsel],[role=button][data-utog],[role=button][data-lzall]')) { ev.preventDefault(); ev.target.click(); }
    if (ev.key === 'Escape' && OV.sel) close(H); });
  addEventListener('resize', notch);
  // Abfrage: große Ansichten alle 5 s (wie die Kursansicht), Leisten alle 30 s; endet, wenn die Übersicht weg ist
  const iv = setInterval(async () => {
    if (!el.isConnected) { clearInterval(iv); removeEventListener('resize', notch); return; }
    if (document.visibilityState !== 'visible' || OV.busy || $('.dlg')) return;
    OV.busy = true;
    try {
      let ch = false;
      for (const b of [OV.top, OV.sel]) { const P = b && OV.Pm.get(b.cid); if (P && (P.lz || P.units.some(ACT)) && await X.pull(H, P)) ch = true; }
      if (ch) drawBig(H);
      if (!(++OV.tick % 6)) { const D = await load(H); if (JSON.stringify([D.units, D.counts, D.lz]) !== JSON.stringify([OV.data.units, OV.data.counts, OV.data.lz])) { OV.data = D; draw(H); } else OV.data = D; }
    } catch (e) { } finally { OV.busy = false; }
  }, 5000);
  X.setPoll?.(iv);
}
