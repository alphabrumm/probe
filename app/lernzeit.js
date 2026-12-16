// probe · Lernzeit (Modul Unterricht, Lehrkraft): eine Unterrichtsstunde mit einem Lernpaket.
// Ablauf: Eröffnung (Presi) → Eigenarbeit ohne Rückfragen (Zeit für Einzelgespräche und Notizen) → Arbeitsphase → Abschluss (Presi ab der
// ersten Abschlussfolie). Der Server kennt nur Zeiten und Kennungen (Tabelle lzeit). Die Geräte zeigen kurze Meldungen, nichts wird angehalten.
// Helfer:innen: Kinder, die abgegeben haben, melden sich freiwillig; die Lehrkraft sieht die Namen nur hier im Browser (Klassenliste).
import { ic } from './icons.js';

const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
let X = {}; // aus unterricht.js: startLp, reload, unitLp
export const lzWire = o => { X = o; };

const DAUER = [45, 60, 90];
const stillFor = d => d >= 90 ? 20 : 10; // Vorschlag: Doppelstunde 20 min, sonst 10 min
/** Standard des Kurses (zuletzt benutzt) */
export function lzDefaults(P) {
  const c = P.c?.lz_cfg || null, d = DAUER.includes(+c?.d) ? +c.d : 45;
  return { d, s: c && Number.isFinite(+c.s) ? +c.s : stillFor(d) };
}
const nowS = P => Date.now() / 1000 + (P.lzOff || 0);
const hm = t => new Date(t * 1000).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });

/** Felder „Lernzeit“ (Start-Dialog und „Neue Lernzeit“); x = Lernpaket (meta.pr: hat eine Presi) */
export function lzFields(H, P, x, { toggle = true } = {}) {
  const { d, s } = lzDefaults(P), pr = !!x?.meta?.pr;
  return `<fieldset class="prefs lz-f"><legend>Lernzeit</legend>
    ${toggle ? `<label class="pref"><input type="checkbox" id="lzOn" checked><span><b>Als Lernzeit starten</b><small>Eröffnung – Eigenarbeit – Abschluss, mit Uhr im Kurs</small></span></label>` : ''}
    <div class="lz-fs"><label class="f">Dauer<select id="lzD">${DAUER.map(v => `<option value="${v}"${v === d ? ' selected' : ''}>${v === 45 ? 'Einzelstunde · 45 min' : v === 90 ? 'Doppelstunde · 90 min' : v + ' min'}</option>`).join('')}</select></label>
      <label class="f">Eigenarbeit ohne Rückfragen<span class="lz-min"><input type="number" id="lzS" min="0" max="60" step="5" value="${s}" inputmode="numeric"> min</span></label></div>
    <p class="help" id="lzHint">${pr ? 'Die Presi des Lernpakets öffnet sich beim Start mit der Eröffnung. Schließt du sie, beginnt die Eigenarbeit.' : 'Ohne Presi beginnt die Eigenarbeit gleich mit dem Start.'} In der Eigenarbeit sehen die Kinder: „Bei Fragen hilft dir erst einmal dein Nachbar.“ Danach: „Deine Lehrkraft ist jetzt für Fragen da.“ Dauer und Eigenarbeit merkt sich probe für diesen Kurs.</p></fieldset>`;
}
/** Felder verdrahten: neue Dauer → Vorschlag für die Eigenarbeit, solange sie nicht von Hand geändert wurde */
export function lzFieldsWire(el) {
  const D = $('#lzD', el), S = $('#lzS', el); if (!D || !S) return; let own = false;
  S.addEventListener('input', () => { own = true; });
  D.addEventListener('change', () => { if (!own) S.value = stillFor(+D.value); });
  const on = $('#lzOn', el); if (on) { const upd = () => { $('.lz-fs', el).hidden = !on.checked || on.disabled; }; on.addEventListener('change', upd); upd(); }
}
/** gelesene Lernzeit oder null (ausgeschaltet) */
export function lzRead(el, x) {
  const on = $('#lzOn', el); if (on && (!on.checked || on.disabled)) return null; if (!$('#lzD', el)) return null;
  const d = +$('#lzD', el).value || 45, s = Math.max(0, Math.min(d, Math.round(+$('#lzS', el).value || 0)));
  return { dauer: d, still: s, lp: x?.id || null, presi: x?.meta?.pr ? 1 : 0 };
}

/* ---------- Karte „Lernzeit“ im Kurs ---------- */
const who = (P, sid) => { const r = [...(P.roster || []), ...(P.selfs || [])].find(x => x.sid === sid); return r ? `${r.v} ${r.n}`.trim() : 'jemand'; };
export function lzHtml(H, P) {
  const z = P.lz; if (!z || !z.started) return '';
  const { esc } = H, u = P.units.find(x => x.id === z.unit), now = nowS(P), T = z.dauer * 60, rel = Math.max(0, now - z.started);
  const ws = z.work_at ? z.work_at - z.started : null, we = ws !== null ? ws + z.still * 60 : null, ab = z.ab_at ? z.ab_at - z.started : null;
  const S = Math.max(T, rel + 30, ab !== null ? ab + 60 : 0), pc = v => Math.max(0, Math.min(100, v / S * 100)).toFixed(2);
  const seg = (a, b, cls, label, title) => b > a ? `<span class="lz-seg ${cls}" style="left:${pc(a)}%;width:${(pc(b) - pc(a)).toFixed(2)}%" title="${esc(title)}">${(b - a) / S > .1 ? `<i>${label}</i>` : ''}</span>` : '';
  const abA = ab !== null ? ab : Math.max(T - 600, ws !== null ? we : 0), abB = ab !== null ? Math.max(T, rel) : T;
  const bar = seg(0, ws ?? rel, 'lz-op', 'Eröffnung', 'Eröffnung')
    + (ws !== null && z.still ? seg(ws, Math.min(we, abA), 'lz-st', 'Eigenarbeit', `Eigenarbeit ohne Rückfragen · ${z.still} min`) : '')
    + (ws !== null ? seg(Math.max(we, ws), abA, 'lz-wk', 'Arbeitsphase', 'Arbeitsphase – Fragen an dich erlaubt') : '')
    + seg(abA, abB, 'lz-ab' + (ab === null ? ' lz-plan' : ''), 'Abschluss', ab === null ? 'Abschluss (geplant: die letzten 10 Minuten)' : 'Abschluss');
  const left = Math.round((z.started + T - now) / 60), stillLeft = we !== null ? Math.ceil((z.started + we - now) / 60) : 0;
  const state = !z.work_at ? `Eröffnung${z.presi ? ' – schließt du die Presi, beginnt die Eigenarbeit' : ''}`
    : z.ab_at ? `Abschluss seit ${hm(z.ab_at)} Uhr – die Kinder sehen: „Deine Lernzeit endet so langsam …“`
    : stillLeft > 0 ? `<b>Eigenarbeit ohne Rückfragen</b> – noch ${stillLeft} min für Einzelgespräche und Notizen`
    : `Arbeitsphase – die Kinder dürfen dich fragen${left > 0 ? ` · noch ${left} min` : ` · ${-left} min über der Zeit`}`;
  const due = !z.ab_at && now >= z.started + T - 600;
  const H2 = P.lzHelp || [];
  return `<section class="card lz-card" aria-label="Lernzeit">
    <div class="lz-head"><span class="lz-ic">${ic('timer')}</span><div class="lz-tt"><b>Lernzeit</b> <span class="help">${esc(u?.title || '')} · ${z.dauer} min · ${hm(z.started)}–${hm(z.started + T)} Uhr</span></div><span class="sp"></span>
      ${z.presi && z.lp ? `<button type="button" class="btn sm" data-lzpresi="1" title="Präsentation zeigen: Eröffnung, Abschluss oder ab Folie …">${ic('play')} Presi</button>` : ''}
      <button type="button" class="btn sm ghost" data-lzcfg="1" title="Dauer und Eigenarbeit dieser Lernzeit ändern">${ic('sliders')}<span class="sr">Dauer ändern</span></button></div>
    <div class="lz-bar" role="img" aria-label="Zeitstrahl der Lernzeit">${bar}<span class="lz-now" style="left:${pc(rel)}%" title="jetzt ${hm(now)} Uhr"></span></div>
    <div class="lz-ticks"><span>${hm(z.started)}</span>${ws !== null && z.still ? `<span style="left:${pc(we)}%">${hm(z.started + we)}</span>` : ''}<span class="r">${hm(z.started + T)}</span></div>
    <p class="lz-state">${state}</p>
    ${H2.length ? `<p class="lz-help">${ic('hand')} <b>Helfer:innen</b> ${H2.map(s => esc(who(P, s))).join(', ')}</p>` : ''}
    <div class="btns lz-btns">${!z.work_at ? `<button type="button" class="btn sm" data-lzwork="1" title="Eröffnung vorbei: die Eigenarbeit ohne Rückfragen beginnt jetzt">${ic('play')} Eigenarbeit starten</button>` : ''}
      ${!z.ab_at ? `<button type="button" class="btn sm${due ? ' pri lz-due' : ''}" data-lzab="1" title="Die Kinder sehen: „Deine Lernzeit endet so langsam. Lass uns gemeinsam besprechen, was wir gelernt haben!“${z.presi ? ' – die Presi öffnet sich ab der ersten Abschlussfolie' : ''}">${ic('flag')} Abschluss starten</button>` : ''}
      <button type="button" class="btn sm" data-lzch="1" title="Challenge ergänzen – nur für die, die fertig sind, oder Pflicht für alle">${ic('plus')} Challenge ergänzen</button>
      <span class="sp"></span><button type="button" class="btn sm${z.ab_at ? ' pri' : ''}" data-lzend="1" title="Lernzeit beenden – der Lernpfad bleibt offen, du kannst ihn pausieren">${ic('stop')} Lernzeit beenden</button></div></section>`;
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
  playLp(H, { id: z.lp, title: u?.title || 'Präsentation' }, start, { onClose: z.work_at ? null : async () => {
    try { await H.api('ut_lz', { id: P.cid, op: 'work' }); H.toast(z.still ? `${ic('play')} Eigenarbeit läuft – ${z.still} Minuten ohne Rückfragen` : `${ic('play')} Arbeitsphase läuft`, 6000); } catch (er) { H.toast('⚠ ' + H.esc(er.message)); }
    await X.reload(H, P);
  } });
  return true;
}

/** Klicks auf der Karte und am „⋯“ einer Einheit („Neue Lernzeit“) – true, wenn erledigt */
export async function lzClick(H, P, ev) {
  const b = ev.target.closest('[data-lzpresi],[data-lzcfg],[data-lzwork],[data-lzab],[data-lzch],[data-lzend],[data-ulz]'); if (!b) return false;
  const { api, esc, toast } = H, z = P.lz, op = async (o, extra = {}) => { b.disabled = true; try { const r = await api('ut_lz', { id: P.cid, op: o, ...extra }); P.lz = r.lz; return true; } catch (er) { toast('⚠ ' + esc(er.message)); b.disabled = false; return false; } };
  if (b.dataset.ulz) { newDialog(H, P, +b.dataset.ulz); return true; }
  if (!z) return true;
  if (b.dataset.lzpresi) { let L = []; try { L = (await api('lp_list')).items; } catch (er) { } const x = L.find(y => y.id === z.lp);
    if (!x) { lzOpenPresi(H, P); return true; } x.meta = typeof x.meta === 'string' ? JSON.parse(x.meta || 'null') || {} : x.meta || {};
    (await import('./lppresi.js')).presiDialog(H, x); return true; }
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
  const { dialog, api, toast } = H, z = P.lz;
  const d = dialog(`${ic('sliders')} Lernzeit anpassen`, `<div class="lz-fs"><label class="f">Dauer<select id="lzD">${[...new Set([...DAUER, z.dauer])].sort((a, b) => a - b).map(v => `<option value="${v}"${v === z.dauer ? ' selected' : ''}>${v === 45 ? 'Einzelstunde · 45 min' : v === 90 ? 'Doppelstunde · 90 min' : v + ' min'}</option>`).join('')}</select></label>
    <label class="f">Eigenarbeit ohne Rückfragen<span class="lz-min"><input type="number" id="lzS" min="0" max="60" step="5" value="${z.still}" inputmode="numeric"> min</span></label></div>
    <p class="help">Gilt ab jetzt für diese Lernzeit und als Standard für diesen Kurs.</p><div class="err" id="err"></div><div class="btns"><button class="btn pri" id="lzOk">Übernehmen</button></div>`);
  $('#lzOk', d.el).onclick = async () => { try { const r = await api('ut_lz', { id: P.cid, op: 'cfg', dauer: +$('#lzD', d.el).value, still: +$('#lzS', d.el).value || 0 }); P.lz = r.lz; P.c.lz_cfg = { d: r.lz?.dauer, s: r.lz?.still }; d.close(); toast('Lernzeit angepasst'); await X.reload(H, P); } catch (er) { $('#err', d.el).textContent = er.message; } };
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
    try { await withBusy('Challenge wird gestartet …', () => X.startLp(H, P, +$('#lzChS', d.el).value, { sel, after: after ? z.unit : 0 })); d.close();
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
  lzFieldsWire(d.el);
  $('#lzGo', d.el).onclick = async () => { const lz = lzRead(d.el, x); $('#lzGo', d.el).disabled = true;
    try { await withBusy('Lernzeit startet …', async () => { P.lz = (await api('ut_lz', { id: P.cid, op: 'new', unit: uid, lz })).lz; }); d.close(); toast(`${ic('play')} Lernzeit gestartet`, 4000); await X.reload(H, P); lzOpenPresi(H, P); }
    catch (er) { $('#err', d.el).textContent = er.message; $('#lzGo', d.el).disabled = false; } };
}
