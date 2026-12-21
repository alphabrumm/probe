// probe · Lernzeit (Modul Unterricht, Lehrkraft): eine Unterrichtsstunde mit einem Lernpaket.
// Ablauf: Eröffnung (Presi) → Eigenarbeit ohne Rückfragen (Zeit für Einzelgespräche und Notizen) → Arbeitsphase → Abschluss (Presi ab der
// ersten Abschlussfolie). Der Server kennt nur Zeiten und Kennungen (Tabelle lzeit). Die Geräte zeigen kurze Meldungen, nichts wird angehalten.
// Helfer:innen: Kinder, die abgegeben haben, melden sich freiwillig; die Lehrkraft sieht die Namen nur hier im Browser (Klassenliste).
import { ic } from './icons.js';
import { kcfg, kcfgFields, kcfgWire, kcfgRead } from './kcfg.js';
import * as TM from './teamsui.js';

const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
let X = {}; // aus unterricht.js: startLp, reload, unitLp
export const lzWire = o => { X = o; };

/** Vorgabe des Kurses (Erweiterte Einstellungen): Dauer, Eigenarbeit, Teams, Pflichtpause */
export function lzDefaults(P) { return kcfg(P.c); }
const nowS = P => Date.now() / 1000 + (P.lzOff || 0);
const hm = t => new Date(t * 1000).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });

/** Felder „Lernzeit“ (Start-Dialog und „Neue Lernzeit“): die Vorgaben des Kurses, änderbar nur für diese Lernzeit; x = Lernpaket (meta.pr: hat eine Presi) */
export function lzFields(H, P, x, { toggle = true } = {}) {
  const k = lzDefaults(P), pr = !!x?.meta?.pr;
  return `<fieldset class="prefs lz-f"><legend>Lernzeit</legend>
    ${toggle ? `<label class="pref"><input type="checkbox" id="lzOn" checked><span><b>Als Lernzeit starten</b><small>Eröffnung – Eigenarbeit – Abschluss, mit Uhr im Kurs</small></span></label>` : ''}
    <div class="lz-fsw">${kcfgFields(k)}</div>
    <p class="help" id="lzHint">${pr ? 'Die Presi des Lernpakets öffnet sich beim Start mit der Eröffnung. Schließt du sie, beginnt die Eigenarbeit.' : 'Ohne Presi beginnt die Eigenarbeit gleich mit dem Start.'} Eingetragen sind die Vorgaben des Kurses – was du hier änderst, gilt nur für diese Lernzeit.</p></fieldset>`;
}
/** Felder verdrahten: neue Dauer → Vorschlag für die Eigenarbeit, solange sie nicht von Hand geändert wurde */
export function lzFieldsWire(el, P) {
  if (!$('#lzD', el) || el._lzW === $('#lzD', el)) return; el._lzW = $('#lzD', el); kcfgWire($('.lz-fsw', el) || el, P ? lzDefaults(P) : null);
  const on = $('#lzOn', el); if (on) { const upd = () => { $('.lz-fsw', el).hidden = !on.checked || on.disabled; }; on.addEventListener('change', upd); upd(); }
}
/** gelesene Lernzeit oder null (ausgeschaltet) */
export function lzRead(el, x) {
  const on = $('#lzOn', el); if (on && (!on.checked || on.disabled)) return null; if (!$('#lzD', el)) return null;
  const k = kcfgRead($('.lz-fsw', el) || el);
  return { dauer: k.d, still: k.s, lp: x?.id || null, presi: x?.meta?.pr ? 1 : 0, sm: k.sm, tm: k.tm, tg: k.tg, pp: k.pp, pa: k.pa, pl: k.pl };
}
/** Lernzeit aus den Vorgaben des Kurses (ohne Dialog: „In Kurs legen“ nach dem Erstellen) */
export function lzFromDefaults(P, lpId, presi) { const k = lzDefaults(P); return { dauer: k.d, still: k.s, lp: lpId, presi: presi ? 1 : 0, sm: k.sm, tm: k.tm, tg: k.tg, pp: k.pp, pa: k.pa, pl: k.pl }; }

/* ---------- Karte „Lernzeit“ im Kurs ----------
   Kopf (Titel, Datum, Zeit, Phase) mit schmalem Zeitstrahl; darunter die Schritte Eröffnung → Lernpfad (Pflicht) mit eingerückter
   Challenge (Bonus) → „+ Challenge ergänzen“ → Abschluss. Antippen eines Teils klappt seine Tabelle auf (wie bisher die Karte der Einheit),
   Antippen des Kopfs zeigt alle Teile mit einer Zeile je Kind. Die Einheiten der Lernzeit stehen nicht noch einmal darunter. */
const who = (P, sid) => { const r = [...(P.roster || []), ...(P.selfs || [])].find(x => x.sid === sid); return r ? `${r.v} ${r.n}`.trim() : 'jemand'; };
const dauerT = d => d === 45 ? 'Einzelstunde' : d === 90 ? 'Doppelstunde' : `${d} Min.`;
/** Einheiten der laufenden Lernzeit: Pflicht (Lernpfad + in der Stunde ergänzte Pflicht-Challenges), Bonus (Challenge für Schnellere) */
export function lzUnits(P) {
  const z = P.lz; if (!z?.started) return null; const live = u => u.status === 'laeuft' || u.status === 'pausiert';
  const main = P.units.find(u => u.id === z.unit); if (!main) return null;
  const pflicht = [main, ...P.units.filter(u => +u.with_id === main.id && live(u))], ids = new Set(pflicht.map(u => u.id));
  return { main, pflicht, bonus: P.units.filter(u => ids.has(+u.after_id) && live(u)) };
}
function phase(P) { return lzPhase(P.lz, nowS(P)); }
/** Phase einer laufenden Lernzeit: [Kürzel, Text] (auch für die Übersicht im Modul Unterricht) */
export function lzPhase(z, now) {
  const T = z.dauer * 60, left = Math.round((z.started + T - now) / 60), still = z.work_at && z.still ? Math.ceil((z.work_at + z.still * 60 - now) / 60) : 0;
  if (z.ab_at) return ['ab', 'Abschluss'];
  if (!z.work_at) return ['op', 'Eröffnung'];
  if (still > 0) return ['st', `Eigenarbeit · noch ${still} Min.`];
  return [left <= 10 ? 'due' : 'wk', left > 0 ? `Arbeitsphase · noch ${left} Min.` : `${-left} Min. über der Zeit`];
}
function slimBar(H, P) {
  const z = P.lz, now = nowS(P), T = z.dauer * 60, rel = Math.max(0, now - z.started);
  const ws = z.work_at ? z.work_at - z.started : null, we = ws !== null ? ws + z.still * 60 : null, ab = z.ab_at ? z.ab_at - z.started : null;
  const S = Math.max(T, rel + 30, ab !== null ? ab + 60 : 0), pc = v => Math.max(0, Math.min(100, v / S * 100)).toFixed(2);
  const seg = (a, b, cls, title) => b > a ? `<span class="lz-seg ${cls}" style="left:${pc(a)}%;width:${(pc(b) - pc(a)).toFixed(2)}%" title="${H.esc(title)}"></span>` : '';
  const abA = ab !== null ? ab : Math.max(T - 600, ws !== null ? we : 0), abB = ab !== null ? Math.max(T, rel) : T;
  return `<div class="lz-bar" role="img" aria-label="Zeitstrahl: ${H.esc(phase(P)[1])}">${seg(0, ws ?? rel, 'lz-op', 'Eröffnung')}${ws !== null && z.still ? seg(ws, Math.min(we, abA), 'lz-st', `Eigenarbeit ohne Rückfragen · ${z.still} Min.`) : ''}${ws !== null ? seg(Math.max(we, ws), abA, 'lz-wk', 'Arbeitsphase') : ''}${seg(abA, abB, 'lz-ab' + (ab === null ? ' lz-plan' : ''), ab === null ? 'Abschluss (geplant)' : 'Abschluss')}<span class="lz-now" style="left:${pc(rel)}%"></span></div>
    <div class="lz-ticks"><span>${hm(z.started)}</span>${ws !== null && z.still ? `<span style="left:${pc(we)}%">${hm(z.started + we)}</span>` : ''}<span class="r">${hm(z.started + T)}</span></div>`;
}
/** ein Teil der Lernzeit: Zeile (antippen = Tabelle auf/zu), Balken, aufgeklappt Knöpfe und Tabelle der Einheit */
function partRow(H, P, u, kind) {
  const { esc } = H, pt = X.unitParts(H, P, u), bonus = kind === 'bonus', lpc = u.form === 'lernpfad' || u.form === 'challenge', s = lpc ? X.uStat(P, u) : null;
  const [icon, lab0] = FORMS[u.form] || ['flow', 'Einheit'], lab = u.form === 'challenge' && bonus ? 'Challenge für Schnellere' : lab0;
  const pct = s?.n ? Math.round((bonus ? s.on : s.sub) / s.n * 100) : 0;
  const txt = !s ? '' : bonus ? `${s.on} dabei${s.sub ? ` · ${s.sub} fertig` : ''}` : `${s.sub} von ${s.n} fertig`, ready = u.status === 'bereit';
  return `<div class="lz-part${bonus ? ' lz-bonus' : ''}${pt.open ? ' open' : ''}">
    <div class="lz-pr" data-utog="${u.id}" role="button" tabindex="0" aria-expanded="${pt.open}" title="${pt.open ? 'Tabelle zuklappen' : 'Antippen: jede Station, jedes Kind'}">
      <span class="lz-pi">${ic(icon)}</span><b class="lz-pt">${esc(lab)}${u.form === 'challenge' && bonus ? '' : ': ' + esc(u.title || '')}</b>${bonus ? `<span class="help lz-pn">${esc(u.title || '')}</span>` : ''}
      <span class="lz-sp"></span>${!ready && (lpc || u.form === 'papp') ? `<button type="button" class="lz-sol" data-usol="${u.id}" title="Musterlösung: alle Aufgaben gelöst ansehen – nur ansehen">${ic('check')}<span>Lösungen</span></button>` : ''}${u.status === 'pausiert' ? '<span class="lz-badge lz-pause">pausiert</span>' : ''}${lpc ? `<span class="lz-badge ${bonus ? 'lz-bo' : 'lz-pf'}">${bonus ? 'Bonus' : 'Pflicht'}</span>` : ''}</div>
    ${ready ? '' : s ? `<div class="lz-prog"><span class="lz-track"><i style="width:${pct}%"></i></span><span class="help">${txt}</span></div>` : pt.info ? `<div class="lz-prog"><span class="help">${pt.info}</span></div>` : ''}
    <span class="lz-chev" data-utog="${u.id}" aria-hidden="true">${ic(pt.open ? 'up' : 'down')}</span>
    ${pt.open ? `<div class="lz-ubtns u-btns">${pt.btns}</div>${pt.body}` : ''}</div>`;
}
/** Teile einer Karte: jeder Lernpfad mit seinen ergänzten Pflicht-Challenges, darunter eingerückt die Challenge für Schnellere, die an ihm hängt */
function partRows(H, P, pflicht, bonus) {
  const ids = new Set(pflicht.map(u => u.id)), used = new Set(), kids = L => L.length ? `<div class="lz-kids">${L.map(u => partRow(H, P, u, 'bonus')).join('')}</div>` : '';
  const roots = pflicht.filter(u => !(+u.with_id && ids.has(+u.with_id)));
  const one = u => { const B = bonus.filter(x => +x.after_id === u.id); B.forEach(x => used.add(x.id)); return partRow(H, P, u, 'pf') + kids(B); }; // jede Pflicht-Einheit mit ihrer Challenge für Schnellere direkt darunter
  let h = roots.map(r => [r, ...pflicht.filter(u => +u.with_id === r.id)].map(one).join('')).join('');
  const rest = pflicht.filter(u => !roots.includes(u) && !roots.some(r => +u.with_id === r.id)); h += rest.map(one).join('');
  return h + kids(bonus.filter(u => !used.has(u.id)));
}
const FORMS = { lernpfad: ['flow', 'Lernpfad'], challenge: ['bolt', 'Challenge'], jpad: ['jpad', 'JPad'], board: ['pin', 'Board'], html: ['file', 'Seite'], papp: ['apps', 'App'] };
const dayK = t => { const d = new Date(t * 1000); return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`; };
const dayT = t => new Date(t * 1000).toLocaleDateString('de-DE', { weekday: 'short', day: 'numeric', month: 'numeric', year: 'numeric' });
/** Einheiten außerhalb der laufenden Lernzeit zu Karten bündeln (nur Anzeige, die Einheiten bleiben einzeln):
    eine Challenge „danach“ bzw. eine in der Stunde ergänzte Pflicht-Challenge hängt an ihrem Lernpfad; die übrigen Einheiten eines Tages
    (Tag = Start des Lernpfads bzw. geplanter Start) kommen auf eine Karte, sortiert nach Startzeit.
    perRoot: jede Lernzeit (Lernpfad mit seinen Challenges) auf eine eigene Karte – für Vorbereitetes, damit jede Stunde ihr eigenes „Starten“ hat. */
export function lzGroups(L, when, { perRoot = false } = {}) {
  const ids = new Set(L.map(u => u.id)), up = x => +x.after_id || +x.with_id || 0, isRoot = u => !(up(u) && ids.has(up(u)));
  const top = u => { let x = u, n = 0; while (up(x) && ids.has(up(x)) && n++ < 9) x = L.find(y => y.id === up(x)); return x; };
  const G = new Map();
  for (const r of L.filter(isRoot).sort((a, b) => when(a) - when(b) || a.id - b.id)) { const k = perRoot || +r.solo ? 'r' + r.id : dayK(when(r)); if (!G.has(k)) G.set(k, { t: when(r), roots: [] }); G.get(k).roots.push(r); }
  return [...G.values()].map(g => {
    const mine = u => g.roots.includes(top(u)), pflicht = [], bonus = [];
    for (const r of g.roots) { pflicht.push(r); pflicht.push(...L.filter(x => +x.with_id === r.id).sort((a, b) => a.started - b.started)); }
    bonus.push(...L.filter(x => +x.after_id && ids.has(+x.after_id) && mine(x)).sort((a, b) => a.started - b.started));
    const units = [...pflicht, ...bonus];
    return { t: g.t, pflicht, bonus, units, last: Math.max(...units.map(u => +u.ended || +u.started || 0)) };
  });
}
/** Karte im Lernzeit-Look für vorbereitete, laufende (ohne Lernzeit) und beendete Einheiten */
export function lzGroupHtml(H, P, g, mode) {
  const { esc } = H, main = g.pflicht.find(u => u.form === 'lernpfad') || g.pflicht[0] || g.units[0];
  const LP = g.pflicht.filter(u => !+u.with_id), title = [...new Set(LP.map(u => u.title || 'ohne Titel'))].join(' · ') || main.title || 'Lernzeit';
  const planned = mode === 'ready' && g.units.find(u => u.start_at), paused = mode === 'run' && !g.units.some(u => u.status === 'laeuft');
  const [pc, pt] = mode === 'ready' ? ['rd', planned ? 'Geplant' : 'Startklar'] : mode === 'run' ? [paused ? 'ps' : 'run', paused ? 'Pausiert' : 'Läuft'] : ['end', 'Beendet'];
  const t0 = Math.min(...g.units.map(u => +u.started || Infinity)), endD = mode === 'done' && g.last && dayK(g.last) !== dayK(t0) ? ` · beendet ${new Date(g.last * 1000).toLocaleDateString('de-DE', { day: 'numeric', month: 'numeric' })}` : '';
  const when = mode === 'ready' ? (planned ? `geplant ab ${X.schedT(planned.start_at)}` : `vorbereitet ${dayT(t0)}`) : `${dayT(g.t)} · ${hm(g.t)} Uhr${endD}`;
  const pr = (P.lzPresi || []).find(x => x.unit === main.id) || (P.lzPresi || []).find(x => g.units.some(u => u.id === x.unit && !+u.with_id));
  // was in der Stunde gebraucht wird, steht im Kopf: Starten (vorbereitet) bzw. Fortsetzen (pausiert) – der Rest beim aufgeklappten Teil
  const st0 = g.pflicht.find(u => u.status === 'bereit'), ps0 = g.pflicht.find(u => u.status === 'pausiert');
  const act = mode === 'ready' && st0 ? `<button class="btn sm pri" data-ustart="${st0.id}" title="Jetzt starten: erscheint auf den iPads${g.bonus.length ? ' – die Challenge für Schnellere nach der Abgabe' : ''}">${ic('play')} ${planned ? 'Jetzt' : 'Starten'}</button>`
    : mode === 'run' && paused && ps0 ? `<button class="btn sm pri" data-uresume="${ps0.id}" title="Weiter geht's: die Kinder arbeiten mit ihrem Stand weiter">${ic('play')} Fortsetzen</button>` : '';
  return `<section class="card lz-card lz-g lz-g-${mode}" aria-label="Lernzeit ${esc(main.title || '')}">
    <div class="lz-head"><div class="lz-tt"><b>${esc(title)}</b><span class="help">${esc(when)}</span></div><span class="lz-phase lz-ph-${pc}">${esc(pt)}</span>${act}</div>
    <div class="lz-gparts">
      ${pr ? `<div class="lz-row lz-gpr"><span class="lz-pi">${ic('board')}</span><b>Presi</b><span class="lz-sp"></span><button type="button" class="btn sm" data-lzpp="${pr.lp}|${esc(main.title || '')}" title="Präsentation dieser Lernzeit zeigen">${ic('play')}<span class="sr">Presi</span></button></div>` : ''}
      ${partRows(H, P, g.pflicht, g.bonus)}
    </div></section>`;
}
/** Variante B: alle Teile, eine Zeile je Kind */
function overview(H, P, U) {
  const { esc } = H, parts = [...U.pflicht.map(u => [u, 'pf']), ...U.bonus.map(u => [u, 'bo'])], z = P.lz, left = (z.started + z.dauer * 60 - nowS(P)) / 60;
  const R = X.rosterOf(P, U.main).filter(r => X.forSid(U.main, r.sid) || (P.prog.get(U.main.id) || new Map()).has(r.sid));
  const cell = (u, sid) => { const x = (P.prog.get(u.id) || new Map()).get(sid), s = x?.sum;
    return x?.submitted ? '<td><i class="lz-sq ok"></i> fertig</td>' : s ? `<td><i class="lz-sq half"></i> ${s.total ? `${s.solved} von ${s.total}` : s.pct + ' %'}</td>` : '<td><i class="lz-sq"></i> –</td>'; };
  const rows = R.map(r => { const xs = U.pflicht.map(u => (P.prog.get(u.id) || new Map()).get(r.sid)), done = xs.every(x => x?.submitted), pct = xs.reduce((a, x) => a + (x?.submitted ? 100 : x?.sum?.pct || 0), 0) / xs.length;
    const st = done ? '<td class="lz-ok">Pflicht ✓</td>' : left <= 15 && pct < 60 ? '<td class="lz-bad">knapp</td>' : xs.some(x => x) ? '<td>dran</td>' : '<td class="help">noch nicht dabei</td>';
    const on = done && U.bonus[0] ? U.bonus[0] : U.pflicht.find((u, i) => !xs[i]?.submitted) || U.main;
    return { k: done ? 2 : left <= 15 && pct < 60 ? 0 : 1, html: `<tr><td><button type="button" class="linkbtn" data-pwatch="${on.id}|${esc(r.sid)}" title="Live ansehen">${esc(r.v)} ${esc(String(r.n || '').slice(0, 1))}.</button></td>${parts.map(([u]) => cell(u, r.sid)).join('')}${st}</tr>` }; });
  rows.sort((a, b) => a.k - b.k);
  return `<div class="scroll-x lz-ov"><table class="t"><tr><th>Name</th>${parts.map(([u, k]) => `<th>${esc(u.form === 'challenge' ? 'Challenge' : 'Lernpfad')}<small>${k === 'bo' ? 'Bonus' : 'Pflicht'}</small></th>`).join('')}<th>Stand</th></tr>${rows.map(x => x.html).join('')}</table></div>
    <p class="help">Überblick für den Abschluss: Wer ist mit der Pflicht durch? Antippen eines Namens zeigt sein iPad live.</p>`;
}
export function lzHtml(H, P) {
  const U = lzUnits(P); if (!U) return '';
  const { esc } = H, z = P.lz, now = nowS(P), T = z.dauer * 60, [pc, pt] = phase(P), pr = P.lzPr?.lp === z.lp ? P.lzPr : null;
  if (z.presi && z.lp && P.lzPr?.lp !== z.lp && !P.lzPrBusy) { P.lzPrBusy = true; H.api('lp_list').then(r => { const x = r.items.find(y => y.id === z.lp), m = typeof x?.meta === 'string' ? JSON.parse(x.meta || 'null') || {} : x?.meta || {}; P.lzPr = { lp: z.lp, ...(m.pr || {}) }; }).catch(() => { P.lzPr = { lp: z.lp }; }).finally(() => { P.lzPrBusy = false; X.redraw?.(H, P); }); }
  const opDone = !!z.work_at, opMin = opDone ? Math.max(1, Math.round((z.work_at - z.started) / 60)) : 0;
  const H2 = P.lzHelp || [], mo = !!P.lzMore;
  const menu = `<div class="ev-more lz-more"><button type="button" class="btn sm ghost" data-lzmore="1" aria-haspopup="menu" aria-expanded="${mo}" aria-label="Weitere Aktionen der Lernzeit">${ic('dots')}</button>${mo ? `<div class="ev-menu" role="menu">
    <button type="button" role="menuitem" data-lzcfg="1">${ic('sliders')} Dauer und Eigenarbeit</button>${z.tm ? '' : `<button type="button" role="menuitem" data-tmstart="1">${ic('users')} Teams auslosen</button>`}<button type="button" role="menuitem" data-lzend="1">${ic('stop')} Lernzeit beenden</button></div>` : ''}</div>`;
  return `<section class="card lz-card" aria-label="Lernzeit">
    <div class="lz-head"><div class="lz-tt" data-lzall="1" role="button" tabindex="0" aria-expanded="${!!P.lzAll}" title="${P.lzAll ? 'Überblick zuklappen' : 'Antippen: alle Teile, eine Zeile je Kind'}"><b>${esc(U.main.title || 'Lernzeit')}</b><span class="help">${esc(new Date(z.started * 1000).toLocaleDateString('de-DE', { weekday: 'short', day: 'numeric', month: 'numeric' }))} · ${hm(z.started)}–${hm(z.started + T)} · ${dauerT(z.dauer)}</span></div>
      <span class="lz-phase lz-ph-${pc}">${esc(pt)}</span>${menu}</div>
    ${slimBar(H, P)}
    ${P.lzAll ? overview(H, P, U) : ''}
    <ol class="lz-steps">
      <li class="lz-s${opDone ? ' done' : ' now'}"><span class="lz-dot">${ic(opDone ? 'check' : 'play')}</span><div class="lz-sb"><div class="lz-row"><span class="lz-pi">${ic('board')}</span><b>Eröffnung</b><span class="lz-sp"></span>
        <span class="help">${pr?.ab > 1 ? `Folie 1–${pr.ab - 1}` : z.presi ? 'Presi' : 'ohne Presi'}${opDone ? ` · ${opMin} Min.` : ''}</span>${z.presi && z.lp ? `<button type="button" class="btn sm" data-lzpresi="1" title="Präsentation zeigen: Eröffnung, Abschluss oder ab Folie …">${ic('play')}<span class="sr">Presi</span></button>` : ''}${P.c.leih ? `<button type="button" class="btn sm" data-lztafel="1" title="Tafel-QR-Code zeigen – zum Anmelden, auch für Nachzügler">${ic('qr')} QR-Code</button>` : ''}</div>
        ${!opDone ? `<div class="lz-row"><span class="help">${z.presi ? 'Schließt du die Presi, beginnt die Eigenarbeit.' : ''}</span><span class="lz-sp"></span><button type="button" class="btn sm" data-lzwork="1" title="Die Eigenarbeit ohne Rückfragen beginnt jetzt">${ic('play')} Eigenarbeit starten</button></div>` : ''}</div></li>
      ${z.tm ? `<li class="lz-s lz-s-tm${TM.teamsOn(P) ? ' done' : ''}"><span class="lz-dot">${ic(TM.teamsOn(P) ? 'check' : 'users')}</span><div class="lz-sb">${TM.teamsRow(H, P)}</div></li>` : ''}
      <li class="lz-s${opDone && !z.ab_at ? ' now' : z.ab_at ? ' done' : ''}"><span class="lz-dot">${ic(z.ab_at ? 'check' : 'play')}</span><div class="lz-sb">
        ${partRows(H, P, U.pflicht, U.bonus)}
        ${z.work_at && z.still && !z.ab_at && now < z.work_at + z.still * 60 ? `<p class="help lz-still">${ic('hand')} Eigenarbeit ${z.sm === 'team' ? 'im Team' : 'allein'}, ohne Rückfragen bis ${hm(z.work_at + z.still * 60)} Uhr – Zeit für Einzelgespräche und Notizen.</p>` : ''}
        ${H2.length ? `<p class="lz-help">${ic('hand')} <b>Helfer:innen</b> ${H2.map(s => esc(who(P, s))).join(', ')}</p>` : ''}
        <button type="button" class="lz-add" data-lzch="1">${ic('plus')} Challenge ergänzen</button></div></li>
      <li class="lz-s${z.ab_at ? ' now' : ''}"><span class="lz-dot">${ic('flag')}</span><div class="lz-sb"><div class="lz-row"><span class="lz-pi">${ic('board')}</span><b>Abschluss</b><span class="lz-sp"></span>
        ${z.ab_at ? `<button type="button" class="btn sm pri" data-lzend="1" title="Lernzeit beenden – der Lernpfad bleibt offen, du kannst ihn pausieren">${ic('stop')} Lernzeit beenden</button>` : `<button type="button" class="btn sm${!z.ab_at && now >= z.started + T - 600 ? ' pri lz-due' : ''}" data-lzab="1" title="Die Kinder sehen: „Deine Lernzeit endet so langsam. Lass uns gemeinsam besprechen, was wir gelernt haben!“">Abschluss starten</button>`}</div>
        <p class="help lz-sub">${z.ab_at ? `seit ${hm(z.ab_at)} Uhr · die iPads haben das Ende angekündigt${z.presi ? ' · Presi über ▶ bei der Eröffnung' : ''}` : `${pr?.ab ? `Ab Folie ${pr.ab} · ` : ''}kündigt das Ende auf den iPads an`}</p></div></li>
    </ol></section>`;
}
/** nach jedem Abgleich: Erinnerung 10 Minuten vor Schluss, Hinweis zum Ende der Eigenarbeit (nur auf diesem Gerät, je Lernzeit einmal) */
export function lzTick(H, P) {
  const z = P.lz; if (!z || !z.started) return; const now = nowS(P), once = k => { const key = `probe-lz-${z.id}-${k}`; try { if (sessionStorage.getItem(key)) return false; sessionStorage.setItem(key, '1'); } catch (e) { } return true; };
  if (!z.ab_at && now >= z.started + z.dauer * 60 - 600 && now < z.started + z.dauer * 60 + 1800 && once('rem')) H.toast(`${ic('alarm')} Noch 10 Minuten – Zeit für den Abschluss. Tippe in der Lernzeit auf „Abschluss starten“.`, 12000);
  if (z.work_at && z.still && !z.ab_at && now >= z.work_at + z.still * 60 && now < z.work_at + z.still * 60 + 600 && once('still')) H.toast('Die Eigenarbeit ist vorbei – die Kinder sehen jetzt: „Deine Lehrkraft ist jetzt für Fragen da.“', 8000);
}

/** Presi der Lernzeit zeigen; erste Eröffnung: beim Schließen beginnt die Eigenarbeit */
export async function lzOpenPresi(H, P, start = 1) {
  const z = P.lz; if (!z?.presi || !z.lp) return false; const u = P.units.find(x => x.id === z.unit);
  const { playLp } = await import('./lppresi.js');
  playLp(H, { id: z.lp, title: u?.title || 'Präsentation' }, start, { qr: X.qrSlide(H, P, { unit: u, done: z.work_at ? '' : z.still ? 'Eigenarbeit starten' : 'Arbeitsphase starten' }), onClose: z.work_at ? null : async () => {
    try { await H.api('ut_lz', { id: P.cid, op: 'work' }); H.toast(z.still ? `${ic('play')} Eigenarbeit läuft – ${z.still} Minuten ohne Rückfragen` : `${ic('play')} Arbeitsphase läuft`, 6000); } catch (er) { H.toast('⚠ ' + H.esc(er.message)); }
    await X.reload(H, P);
  } });
  return true;
}

/** Klicks auf der Karte und am „⋯“ einer Einheit („Neue Lernzeit“) – true, wenn erledigt */
export async function lzClick(H, P, ev) {
  if (P.lzMore && !ev.target.closest('.lz-more')) { P.lzMore = false; X.redraw?.(H, P); }
  if (ev.target.closest('[data-tmstart]')) { P.lzMore = false; TM.teamsStart(H, P); X.redraw?.(H, P); return true; }
  if (await TM.teamsClick(H, P, ev)) return true;
  const pp = ev.target.closest('[data-lzpp]');
  if (pp) { const [lp, ...t] = pp.dataset.lzpp.split('|'); const { presiDialog } = await import('./lppresi.js'); const r = await H.api('lp_list').catch(() => ({ items: [] })), x = r.items.find(y => y.id === +lp);
    if (!x) { H.toast('Das Lernpaket mit der Presi gibt es nicht mehr.'); return true; }
    presiDialog(H, { ...x, title: x.title || t.join('|'), meta: typeof x.meta === 'string' ? JSON.parse(x.meta || 'null') || {} : x.meta || {} }, { qr: X.qrSlide(H, P, {}) }); return true; }
  const b = ev.target.closest('[data-lzpresi],[data-lztafel],[data-lzcfg],[data-lzwork],[data-lzab],[data-lzch],[data-lzend],[data-ulz],[data-lzall],[data-lzmore]'); if (!b) return false;
  if (b.dataset.lzall) { P.lzAll = !P.lzAll; X.redraw?.(H, P); return true; }
  if (b.dataset.lzmore) { P.lzMore = !P.lzMore; X.redraw?.(H, P); return true; }
  if (P.lzMore) { P.lzMore = false; X.redraw?.(H, P); }
  const { api, esc, toast } = H, z = P.lz, op = async (o, extra = {}) => { b.disabled = true; try { const r = await api('ut_lz', { id: P.cid, op: o, ...extra }); P.lz = r.lz; return true; } catch (er) { toast('⚠ ' + esc(er.message)); b.disabled = false; return false; } };
  if (b.dataset.lztafel) { X.tafel(H, P); return true; }
  if (b.dataset.ulz) { newDialog(H, P, +b.dataset.ulz); return true; }
  if (!z) return true;
  if (b.dataset.lzpresi) { let L = []; try { L = (await api('lp_list')).items; } catch (er) { } const x = L.find(y => y.id === z.lp);
    if (!x) { lzOpenPresi(H, P); return true; } x.meta = typeof x.meta === 'string' ? JSON.parse(x.meta || 'null') || {} : x.meta || {};
    (await import('./lppresi.js')).presiDialog(H, x, { qr: X.qrSlide(H, P, { unit: P.units.find(y => y.id === z.unit) }) }); return true; }
  if (b.dataset.lzwork) { if (await op('work')) { toast(z.still ? `Eigenarbeit läuft – ${z.still} Minuten ohne Rückfragen` : 'Arbeitsphase läuft', 5000); await X.reload(H, P); } return true; }
  if (b.dataset.lzab) { if (await op('ab')) { toast('Die Kinder sehen jetzt: „Deine Lernzeit endet so langsam. Lass uns gemeinsam besprechen, was wir gelernt haben!“', 7000); await X.reload(H, P); if (z.presi) lzOpenPresi(H, P, 'ab'); } return true; }
  if (b.dataset.lzend) { endDialog(H, P); return true; }
  if (b.dataset.lzcfg) { cfgDialog(H, P); return true; }
  if (b.dataset.lzch) { challengeDialog(H, P); return true; }
  return true;
}
function endDialog(H, P) {
  const { dialog, api, toast, esc } = H, u = P.units.find(x => x.id === P.lz.unit);
  const d = dialog(`${ic('stop')} Lernzeit beenden`, `<p>Die Uhr im Kurs verschwindet, die Liste der Helfer:innen wird gelöscht. „${esc(u?.title || 'Der Lernpfad')}“ bleibt offen – beenden kannst du ihn wie bisher an seiner Karte.</p>
    <div class="err" id="err"></div><div class="btns"><button class="btn" id="lzP" title="Die Kinder sehen den Lernpfad, können aber erst in der nächsten Lernzeit weiterarbeiten">${ic('pause')} Beenden und pausieren</button><button class="btn pri" id="lzE">Beenden – Lernpfad bleibt offen</button></div>`);
  const go = async pause => { try { await api('ut_lz', { id: P.cid, op: 'end', ...(pause ? { pause: 1 } : {}) }); d.close(); toast(pause ? 'Lernzeit beendet – der Lernpfad ist bis zur nächsten Lernzeit pausiert' : 'Lernzeit beendet – der Lernpfad bleibt offen', 5000); await X.reload(H, P); } catch (er) { $('#err', d.el).textContent = er.message; } };
  $('#lzE', d.el).onclick = () => go(false); $('#lzP', d.el).onclick = () => go(true);
}
function cfgDialog(H, P) {
  const { dialog, api, toast } = H, z = P.lz, k = { d: z.dauer, s: z.still, sAuto: false, sm: z.sm, tm: !!z.tm, tg: z.tg || 2, pp: !!z.pp, pa: z.pa || 30, pl: z.pl || 2 };
  const d = dialog(`${ic('sliders')} Lernzeit anpassen`, `<div class="lz-fsw">${kcfgFields(k)}</div>
    <p class="help">Gilt ab jetzt für diese Lernzeit. Die Vorgaben des Kurses bleiben, wie sie sind. Teams lost du an der Karte der Lernzeit aus.</p><div class="err" id="err"></div><div class="btns"><button class="btn pri" id="lzOk">Übernehmen</button></div>`);
  kcfgWire(d.el, k); $('#kcTm', d.el).closest('.kc-g').hidden = true; // Teams: an der Karte (Auslosen, Tauschen, „heute ohne Teams“)
  $('#lzOk', d.el).onclick = async () => { const r0 = kcfgRead(d.el, { k0: k });
    try { const r = await api('ut_lz', { id: P.cid, op: 'cfg', dauer: r0.d, still: r0.s, sm: r0.sm, pp: r0.pp, pa: r0.pa, pl: r0.pl }); P.lz = r.lz; d.close(); toast('Lernzeit angepasst'); await X.reload(H, P); } catch (er) { $('#err', d.el).textContent = er.message; } };
}
async function challengeDialog(H, P) {
  const { dialog, api, toast, esc, withBusy } = H, z = P.lz, u = P.units.find(x => x.id === z.unit);
  let L = []; try { L = (await api('lp_list')).items.map(x => ({ ...x, meta: typeof x.meta === 'string' ? JSON.parse(x.meta || 'null') || {} : x.meta || {} })).filter(x => x.form === 'challenge' && !x.meta.arch && !x.meta.ki && !x.meta.leer); } catch (er) { toast('⚠ ' + esc(er.message)); return; }
  const d = dialog(`${ic('plus')} Challenge ergänzen`, L.length ? `<label class="f">Challenge<select id="lzChS">${L.map(x => `<option value="${x.id}">${esc(x.title || 'ohne Titel')}${x.meta.fach ? ' · ' + esc(x.meta.fach) : ''}</option>`).join('')}</select></label>
    <fieldset class="prefs"><legend>Für wen?</legend>
      <label class="pref"><input type="radio" name="lzm" value="after" checked><span><b>Nur wer fertig ist</b><small>erscheint bei jedem Kind, sobald es „${esc(u?.title || 'den Lernpfad')}“ abgegeben hat</small></span></label>
      <label class="pref"><input type="radio" name="lzm" value="all"><span><b>Pflicht für alle</b><small>erscheint gleich auf allen iPads</small></span></label></fieldset>
    <div class="err" id="err"></div><div class="btns"><button class="btn pri" id="lzChGo">${ic('play')} Ergänzen</button></div>`
    : '<p>Du hast noch keine Challenge unter „Lernpakete“. Lege dort eine an (Lernpaket › Challenge).</p>');
  if (!L.length) return;
  $('#lzChGo', d.el).onclick = async () => {
    const after = $('[name=lzm]:checked', d.el).value === 'after', sel = u?.targets ? JSON.parse(u.targets) || null : null; $('#lzChGo', d.el).disabled = true;
    try { await withBusy('Challenge wird gestartet …', () => X.startLp(H, P, +$('#lzChS', d.el).value, { sel, after: after ? z.unit : 0, with: after ? 0 : z.unit })); d.close();
      toast(after ? 'Ergänzt – die Challenge erscheint bei jedem Kind nach der Abgabe' : '▶ Ergänzt – die Challenge erscheint jetzt auf allen iPads', 5000); await X.reload(H, P); }
    catch (er) { $('#err', d.el).textContent = er.message; $('#lzChGo', d.el).disabled = false; }
  };
}
/** „Neue Lernzeit“ an einem laufenden (oder pausierten) Lernpfad – z. B. in der nächsten Stunde */
async function newDialog(H, P, uid) {
  const { dialog, api, toast, esc, withBusy } = H, u = P.units.find(x => x.id === uid); if (!u) return;
  let lp = null, x = null; try { lp = await X.unitLp(H, P, uid); } catch (er) { }
  if (lp) try { x = (await api('lp_list')).items.find(y => y.id === lp) || null; if (x) x.meta = typeof x.meta === 'string' ? JSON.parse(x.meta || 'null') || {} : x.meta || {}; } catch (er) { }
  const d = dialog(`${ic('timer')} Neue Lernzeit · ${esc(u.title || '')}`, `${lzFields(H, P, x, { toggle: false })}${P.lz ? '<p class="help">Die laufende Lernzeit endet damit.</p>' : ''}${u.status === 'pausiert' ? '<p class="help">Der pausierte Lernpfad geht damit weiter.</p>' : ''}
    <div class="err" id="err"></div><div class="btns"><button class="btn pri" id="lzGo">${ic('play')} Lernzeit starten</button></div>`);
  lzFieldsWire(d.el, P);
  $('#lzGo', d.el).onclick = async () => { const lz = lzRead(d.el, x); $('#lzGo', d.el).disabled = true;
    try { await withBusy('Lernzeit startet …', async () => { P.lz = (await api('ut_lz', { id: P.cid, op: 'new', unit: uid, lz })).lz; }); d.close(); toast(`${ic('play')} Lernzeit gestartet`, 4000); await X.reload(H, P); lzOpenPresi(H, P); }
    catch (er) { $('#err', d.el).textContent = er.message; $('#lzGo', d.el).disabled = false; } };
}
