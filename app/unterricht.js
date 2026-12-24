// probe – Modul Unterricht (Variante Lernpfad/Challenge), Seite der Lehrkraft.
// Ebenen: Lernpfad (Material, „Lernpakete“) → Klasse (dieselbe wie bei Prüfungen; trägt die QR-Kopplung) → Unterrichtseinheit
// (ein Lernpfad, in der Klasse gestartet; läuft über mehrere Stunden, bis die Lehrkraft sie beendet).
// Verschlüsselung: Lernpfade für die Lehrkraft; gestartete Einheiten mit dem Klassenschlüssel, den die Schüler-Geräte nur aus dem
// QR-Code kennen; Bearbeitungsstände der Schüler für die Lehrkraft. Der Server kennt keine Namen, nur feste Kennungen (sid).
import { loadClass, rosterN, classForm, notenMount } from './klassen.js';
import * as PLI from './pliste.js';
import { qrMatrix, qrSvg } from './qr.js';
import { Pdf, PAGE_W, PAGE_H, fit, wrap } from './pdf.js';
import { unzip, zipBlob } from './zip.js';
import * as PA from './papps.js';
import * as FR from './fremd.js';
import { speaksProbe } from './fremdrt.js';
import { ic } from './icons.js';
import { kiBtn, kiCopy } from '../vendor/pathfinder/core/pfki.js';
import { inboxSync, inboxMark, inboxMarkAllOk, inboxMitteilung, darfMitteilen } from './inbox.js';
import * as PL from './plenum.js';
import * as LZ from './lernzeit.js';
import * as OVM from './uoverview.js';
import * as TM from './teamsui.js';
import * as JP from './jplan.js';

/** Modul Unterricht (mit Seitenleiste: Kurse, Jahrespläne, Lernpakete, Apps) ist offen */
const onU = () => /^#\/unterricht(\/|$)/.test(location.hash);

/** selbst eingetragene Namen (Tafel-Code): der Server kann sie nicht prüfen (verschlüsselt) – hier wie beim Eintragen säubern, höchstens 20 Zeichen je Teil */
const nameCut = s => { const a = String(s || '').normalize('NFC'), t = a.replace(/[^\p{L}\p{M}'’ -]/gu, '').replace(/ {2,}/g, ' ').trim(); return (t || a.replace(/[\p{C}\s]+/gu, ' ').trim()).slice(0, 20); };
const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const b64u = u8 => btoa(String.fromCharCode(...u8)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const sha256hex = async s => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))].map(x => x.toString(16).padStart(2, '0')).join('');
const plain = s => String(s || '').replace(/<[^>]*>/g, '').trim();
const FORM = { lernpfad: 'Lernpfad', challenge: 'Challenge', jpad: '☕ JPad', papp: 'Lernpfad mit App', html: 'HTML-Seite (fremd)', board: 'KollaBoard' };
/** läuft in pathfinder als App: Lernpfad + App, fremde HTML-Seite */
const appForm = f => f === 'papp' || f === 'html';
const makeCourse = async (H, cid) => { const [D, R] = await Promise.all([loadClass(H, cid), H.api('ut_class', { id: cid })]); return makeP(H, cid, D, R); };
OVM.ovWire({ makeCourse, pull: (H, P) => pull(H, P), onClick: (H, P, ev) => onClick(H, P, ev), startDialog: (H, P) => startDialog(H, P), newFromCourse: (H, P) => lzNew(H, P), setPoll: iv => { clearInterval(POLL); POLL = iv; } });
TM.teamsWire({ classKey: (H, P) => classKey(H, P), rosterOf: (P, u) => rosterOf(P, u), forSid: (u, sid) => forSid(u, sid), isTest: (P, sid) => isTest(P, sid), redraw: (H, P) => drawLive(H, P) }); // Teams der Lernzeit (app/teamsui.js)
LZ.lzWire({ qrSlide: (H, P, o) => qrSlide(H, P, o), tafel: (H, P) => tafelOn(P)?.pin ? showBoard(H, P) : openTafel(H, P), startLp, reload, schedT: t => schedT(t), redraw: (H, P) => drawLive(H, P), unitParts: (H, P, u) => unitCard(H, P, u, { parts: true }), uStat, rosterOf: (P, u) => rosterOf(P, u), forSid: (u, sid) => forSid(u, sid), unitLp: async (H, P, uid) => (await H.K.openExamDoc(await classKey(H, P), (await H.api('ut_unit', { unit: uid, op: 'doc' })).doc_enc))?.srcLp || null }); // Lernzeit (app/lernzeit.js)
const PULSE = new Set(); // eben angelegte Lernpfade (z. B. „Demo als Lernpfad anlegen“): Kachel pulsiert bis zum ersten Antippen – nur in dieser Sitzung
/** Einordnung als kurze Zeile: „Physik · 8. Jgst. · 2 Optik“ */
const metaLine = m => [m?.fach, m?.jg ? `${m.jg}. Jgst.` : '', m?.lbt, +m?.min > 0 ? `ca. ${+m.min} min` : ''].filter(Boolean).join(' · ');
/** Jahrgangsstufe aus dem Klassennamen („8b“ → 8, „Q11“ → 11) */
const jgOf = name => { const n = +(String(name || '').match(/\d{1,2}/) || [])[0]; return n >= 5 && n <= 13 ? n : 0; };
let LPF = { fach: '', jg: '', art: '', app: '', ko: '', q: '', arch: false }; // Filter in „Lernpakete“ (arch: Archiv statt der aktiven Pakete)
let UAPPS = {}; // Adressen der Apps im Unterricht (JPad …), kommen mit lp_list
/** Name in den Tabellen; über den Tafel-QR-Code selbst eingetragene sind markiert */
const nameCell = (esc, r) => `<b>${esc(r.n)}</b>, ${esc(r.v)}${r.test ? ' <span class="chip u-test" title="Testschüler: zählt in keiner Statistik und nicht zur Größe des Kurses">🧪 Test</span>' : ''}${r.self ? ` <span class="chip warn" title="über den Tafel-QR-Code selbst eingetragen – noch keinem Namen der Klasse zugeordnet">selbst eingetragen</span> <button type="button" class="btn sm ghost danger" data-selfdel="${esc(r.sid)}" title="Versehentlich eingetragen? Aus dem Kurs entfernen (iPad abmelden)" aria-label="Selbst eingetragene Person entfernen">✕</button>` : ''}`;
/** Testschüler (Kurs-Namensliste, r.test): nehmen teil, zählen aber in keiner Statistik */
const TESTS = new WeakMap(); const isTest = (P, sid) => { let T = TESTS.get(P.base); if (!T) { T = new Set((P.base || []).filter(r => r.test).map(r => r.sid)); TESTS.set(P.base, T); } return T.has(sid); };
const TAFEL = new Map(); // offener Tafel-Code je Klasse (Geheimnis und PIN nur hier im Browser): cid → { s, pin, until (ms) }
let POLL = null, GEN = 0; // Abfrage des Dashboards (endet von selbst, wenn die Seite gewechselt wird); GEN: nur die zuletzt aufgebaute Ansicht fragt ab
/* Zurück im Tab bzw. in der App (iPad: Safari hält Abfragen im Hintergrund an): Dashboard und Live-Ansichten holen sofort neu */
const RESUME = new Set();
const resumeAll = () => { if (document.visibilityState === 'visible') for (const f of [...RESUME]) try { f(); } catch (er) { } };
addEventListener('visibilitychange', resumeAll); addEventListener('pageshow', e => { if (e.persisted) resumeAll(); }); addEventListener('online', resumeAll);
const withTimeout = (pr, ms) => Promise.race([pr, new Promise((_, no) => setTimeout(() => no(new Error('Zeitüberschreitung')), ms))]);

/* ---------- Lernpakete: oben „In Arbeit“ (Entwürfe und zuletzt bearbeitete, höchstens 6), darunter alle als Liste nach Fach und Jahrgang ---------- */
const LPART = { lernpfad: 'Lernpfad', challenge: 'Challenge', jpad: 'JPad', papp: 'Lernpfad mit App', html: 'HTML (fremd)' };
const LPOPEN = new Map(), LPMORE = new Set(), LP_ROWS = 8; // auf-/zugeklappte Gruppen, „weitere anzeigen“ (nur in dieser Sitzung)
const lpDraft = x => !!(x.meta?.ki || x.meta?.leer || x.meta?.conv);
/** Kennungen der Apps eines Lernpakets (App-Aufgaben, dauerhaft eingeblendete App, JPad) – kommen als meta.apps in die Liste */
const appIdsOf = d => { const o = new Set(Object.keys(d?.apps || {})); if (d?.app?.id) o.add(d.app.id); if (d?.form === 'jpad') o.add('jpad');
  (d?.stations || []).forEach(st => (st.blocks || []).forEach(b => { if (b?.app && typeof b.app === 'string') o.add(b.app); }));
  return [...o].filter(id => /^[a-z0-9-]{1,40}$/.test(id)).slice(0, 50); };
let PAC = null, LPL = null; // App-Liste (Namen, Symbole) und Lernpakete der Übersicht – für die Spalte „Apps“, den App-Filter und die Leiste „Deine Apps“
const appById = id => PAC?.apps.find(a => a.id === id) || null;
const appChips = (H, x) => (x.meta?.apps || []).map(id => { const a = appById(id); return `<span class="pa-chip" title="${H.esc(a?.name || 'App')}">${H.esc(a?.icon || '🧩')}</span>`; }).join('');
/** Kompetenz-Schwerpunkte eines Lernpakets (meta.kon aus pathfinder: Namen der Kompetenzbereiche des Fachs, höchstens 2) */
const koOf = x => (Array.isArray(x?.meta?.kon) ? x.meta.kon : []).filter(k => typeof k === 'string' && k.length <= 80).slice(0, 2);
const koChips = (H, x) => koOf(x).map(k => `<button type="button" class="chip lp-ko${LPF.ko === k ? ' on' : ''}" aria-pressed="${LPF.ko === k}" data-kofilt="${H.esc(k)}" title="Kompetenz-Schwerpunkt – antippen zum Filtern">${H.esc(k)}</button>`).join(' ');
const lpFilterOn = () => !!(LPF.fach || LPF.jg || LPF.art || LPF.app || LPF.ko || (LPF.q || '').trim());
function lpMatch(x) {
  if (LPF.fach && x.meta?.fach !== LPF.fach) return false; if (LPF.jg && +x.meta?.jg !== +LPF.jg) return false; if (LPF.art && x.form !== LPF.art) return false; if (LPF.app && !(x.meta?.apps || []).includes(LPF.app)) return false; if (LPF.ko && !koOf(x).includes(LPF.ko)) return false;
  const q = (LPF.q || '').trim().toLowerCase(); return !q || [x.title, x.meta?.lbt, x.meta?.fach, ...koOf(x)].some(v => String(v || '').toLowerCase().includes(q));
}
/** Aktionen eines Pakets für das „⋯“ (Liste und Kärtchen) */
function lpMenu(H, x) {
  const { esc } = H, mi = (attr, icon, label, title = '', cls = '') => `<button type="button" role="menuitem" ${attr}${cls ? ` class="${cls}"` : ''}${title ? ` title="${esc(title)}"` : ''}>${ic(icon)} ${label}</button>`;
  const arch = mi(`data-arch="${x.id}"`, 'box', x.meta?.arch ? 'Aus dem Archiv holen' : 'Archivieren', x.meta?.arch ? 'Wieder unter den Lernpaketen anzeigen' : 'Aus der Liste nehmen – bleibt unter „Archiv anzeigen“ erhalten'), del = mi(`data-del="${x.id}"`, 'trash', 'Löschen', 'Löschen – schon gestartete Einheiten bleiben erhalten', 'danger');
  if (x.meta?.ki || x.meta?.leer) return mi(`data-ed="${x.id}"`, 'edit', 'Weiter bearbeiten') + `<hr>${del}`;
  if (x.form === 'html') return mi(`data-inkurs="${x.id}"`, 'plus', 'In Kurs legen …', 'Als Lernzeit in einen deiner Kurse legen') + mi(`data-frview="${x.id}"`, 'eye', 'Ansehen', 'Ansehen, wie die Schüler die Seite sehen (abgeschottet, nichts wird gespeichert)') + mi(`data-frconv="${x.id}"`, 'swap', x.meta?.conv ? 'Antwort der KI einsetzen' : 'Konvertieren', 'Mit einer KI in einen probe-Lernpfad umwandeln oder an probe anbinden – das Original bleibt') + mi(`data-ed="${x.id}"`, 'info', 'Infos, Titel, Einordnung') + mi(`data-share="${x.id}"`, 'share', 'Teilen') + `<hr>${arch}${del}`;
  return mi(`data-ed="${x.id}"`, 'edit', 'Bearbeiten') + mi(`data-inkurs="${x.id}"`, 'plus', 'In Kurs legen …', 'Als Lernzeit in einen deiner Kurse legen – startklar, geplant oder gleich gestartet') + (x.form === 'lernpfad' || x.form === 'challenge' ? mi(`data-plenum="${x.id}"`, 'board', `Fahrplan${x.meta?.pl ? ' ✓' : ''}`, x.meta?.pl ? 'Plenumstafel ansehen und bearbeiten' : 'Plenumstafel (Einstieg in die Stunde) anlegen') + mi(`data-presi="${x.id}"`, 'play', `Presi${x.meta?.pr ? ' ✓' : ''}`, x.meta?.pr ? 'Präsentation zeigen (Eröffnung, Abschluss, ab Folie …) oder ersetzen' : 'HTML-Präsentation für Eröffnung und Abschluss der Stunde anhängen') : '')
    + ((x.form === 'lernpfad' || x.form === 'challenge') && x.meta?.apps?.length ? mi(`data-appupd="${x.id}"`, 'refresh', 'Apps aktualisieren …', 'Das Lernpaket läuft mit der Fassung seiner Apps, mit der es gebaut wurde – hier auf neue Fassungen umstellen (mit Prüfung)') : '')
    + mi(`data-share="${x.id}"`, 'share', 'Teilen', 'Mit einer Lehrkraft, der Fachschaft oder allen teilen') + mi(`data-dl="${x.id}"`, 'download', 'Als Datei sichern', 'Als Datei sichern (.probe.json) – mit Fach, Jahrgangsstufe und Apps; über „Datei einlesen“ wieder einlesbar') + `<hr>${arch}${del}`;
}
const lpMoreBtn = (H, x, cls = 'btn sm ghost') => `<div class="ev-more lp-more"><button type="button" class="${cls}" data-lmore="${x.id}" aria-haspopup="menu" aria-expanded="false" aria-label="Aktionen für „${H.esc(x.title || 'ohne Titel')}“" title="Aktionen">${ic('dots')}</button><div class="ev-menu" role="menu" hidden>${lpMenu(H, x)}</div></div>`;
/** Kärtchen für „In Arbeit“: Entwürfe wie bisher, sonst kompakt mit „Bearbeiten“ und „⋯“ */
/** Tooltip des Presi-Chips: „Präsentation: Titel · 12 Folien“ */
const presiTip = (esc, x) => `Präsentation: ${esc(x.meta?.pr?.t || '')}${x.meta?.pr?.n ? ` · ${x.meta.pr.n} Folien` : ''}`;
function lpWorkTile(H, x) {
  const { esc, fmtDate } = H;
  if (x.meta?.ki) return kiDraftTile(H, x); if (x.meta?.leer) return leerTile(H, x); if (x.form === 'html') return FR.tile(H, x, { pulse: PULSE.has(x.id) });
  return `<div class="tile lp-t lp-w${PULSE.has(x.id) ? ' lp-puls' : ''}" data-lp="${x.id}"><span class="k">${esc(LPART[x.form] || 'Lernpfad')}${metaLine(x.meta) ? ' · ' + esc(metaLine(x.meta)) : ''}</span><span class="t">${esc(x.title || 'ohne Titel')}</span>
    <span class="m">geändert ${esc(fmtDate(new Date(x.updated * 1000).toISOString().slice(0, 10)))}</span><span class="s"><button class="btn sm" data-ed="${x.id}">${ic('edit')} Bearbeiten</button>${x.meta?.pr ? `<button type="button" class="btn sm lp-presi" data-presi="${x.id}" title="${presiTip(esc, x)}">${ic('play')} Presi</button>` : ''}${lpMoreBtn(H, x, 'btn sm')}</span></div>`;
}
function lpBody(H, L) {
  const { esc, fmtDate } = H, on = lpFilterOn();
  const all = L.items.filter(x => !!LPF.arch === !!x.meta?.arch), F = all.filter(lpMatch), nArch = L.items.filter(x => x.meta?.arch).length;
  let out = '';
  if (!LPF.arch && !on) { const dr = F.filter(lpDraft), rec = F.filter(x => !lpDraft(x)).sort((a, b) => b.updated - a.updated).slice(0, Math.max(0, 6 - dr.length));
    if (dr.length + rec.length) out += `<h3 class="lp-h">In Arbeit <span class="help">· Entwürfe und zuletzt bearbeitet</span></h3><div class="tiles lp-work">${[...dr, ...rec].map(x => lpWorkTile(H, x)).join('')}</div>`; }
  const list = F.filter(x => LPF.arch || on || !lpDraft(x)), by = new Map();
  for (const x of list) { const f = x.meta?.fach || '', j = +x.meta?.jg || 0; if (!by.has(f)) by.set(f, new Map()); const J = by.get(f); if (!J.has(j)) J.set(j, []); J.get(j).push(x); }
  const fs = [...by.keys()].sort((a, b) => (a === '') - (b === '') || a.localeCompare(b, 'de'));
  const row = x => `<tr data-lp="${x.id}"${PULSE.has(x.id) ? ' class="lp-puls"' : ''}><td><button type="button" class="linkbtn lp-tt" ${x.form === 'html' ? `data-frview="${x.id}"` : `data-ed="${x.id}"`} title="${x.form === 'html' ? 'Ansehen' : 'Bearbeiten'}">${esc(x.title || 'ohne Titel')}</button></td>
    <td><span class="chip lp-art lp-a-${esc(x.form)}">${esc(LPART[x.form] || x.form)}</span>${x.meta?.pr ? ` <button type="button" class="chip lp-presi" data-presi="${x.id}" title="${presiTip(esc, x)}">${ic('play')} Presi</button>` : ''}${x.meta?.ki || x.meta?.leer ? ' <span class="chip warn">Entwurf</span>' : x.meta?.conv ? ' <span class="chip warn">Umwandlung offen</span>' : ''}</td><td class="lp-apps">${appChips(H, x)}</td><td class="help lp-th">${esc(x.meta?.lbt || '')}${koOf(x).length ? `<span class="lp-kos">${koChips(H, x)}</span>` : ''}</td>
    <td class="help nowrap">${esc(fmtDate(new Date(x.updated * 1000).toISOString().slice(0, 10)))}</td><td class="lp-act">${lpMoreBtn(H, x)}</td></tr>`;
  const grp = (k, def, cls, head, body) => { const o = on || (LPOPEN.has(k) ? LPOPEN.get(k) : def); return `<details class="lp-g ${cls}" data-lpg="${esc(k)}"${o ? ' open' : ''}><summary>${head}</summary>${body}</details>`; };
  const n = list.length;
  out += `<h3 class="lp-h">${LPF.arch ? 'Archiv' : on ? 'Gefunden' : 'Alle Lernpakete'} <span class="help">· ${n}${LPF.arch ? ' · <button type="button" class="linkbtn" data-archoff="1">zurück zu den Lernpaketen</button>' : ''}</span></h3>`;
  out += n ? `<section class="card lp-list">${fs.map(f => { const J = by.get(f), js = [...J.keys()].sort((a, b) => (a === 0) - (b === 0) || a - b), cnt = js.reduce((s2, j) => s2 + J.get(j).length, 0);
      return grp('f:' + f, fs.length <= 2, 'lp-gf', `<b>${esc(f || 'ohne Fach')}</b><span class="help">${cnt}</span>`, js.map(j => { const X = J.get(j).sort((a, b) => b.updated - a.updated), key = `j:${f}|${j}`, more = LPMORE.has(key) || on, shown = more ? X : X.slice(0, LP_ROWS);
        return grp(key, js.length === 1, 'lp-gj', `<b>${j ? `${j}. Jahrgangsstufe` : 'ohne Jahrgang'}</b><span class="help">${X.length}</span>`, `<div class="scroll-x"><table class="t lp-tab"><tr><th>Titel</th><th>Art</th><th>Apps</th><th>Thema</th><th>geändert</th><th><span class="sr">Aktionen</span></th></tr>${shown.map(row).join('')}</table></div>${X.length > shown.length ? `<button type="button" class="linkbtn lp-morerows" data-lpmore="${esc(key)}">${X.length - shown.length} weitere anzeigen</button>` : ''}`); }).join('')); }).join('')}</section>`
    : `<p class="help">${on ? 'Nichts gefunden – Suche oder Filter ändern.' : LPF.arch ? 'Im Archiv liegt nichts.' : 'Alle Lernpakete stehen oben unter „In Arbeit“.'}</p>`;
  if (!LPF.arch && nArch) out += `<p><button type="button" class="linkbtn" data-archon="1">Archiv anzeigen (${nArch})</button></p>`;
  return out;
}
/* ---------- Übersicht: Klassen + Lernpakete ---------- */
const UTABS = [['', 'Kurse', 'users'], ['plaene', 'Jahrespläne', 'timer'], ['pakete', 'Lernpakete', 'box'], ['apps', 'Apps', 'apps']];
/** Rahmen mit Seitenleiste; der Bereich steckt in der Adresse (#/unterricht/<bereich>) */
function uFrame(H, tab) {
  const { main } = H; main.onclick = main.onchange = main.oninput = main.onkeydown = null;
  main.innerHTML = `<div class="kn"><nav class="kn-nav" aria-label="Bereiche in Unterricht">${UTABS.map(([k, t, i]) => `<a href="#/unterricht${k ? '/' + k : ''}" data-ut="${k}"${k === tab ? ' class="on" aria-current="page"' : ''}>${ic(i)}<span>${t}</span></a>`).join('')}</nav><div class="kn-main" data-utab="${tab || 'kurse'}"><p class="help">lädt …</p></div></div>`;
  H.api('jp_new').then(r => { for (const [k, n] of [['plaene', r.plaene], ['pakete', r.pakete]]) if (n) $(`.kn-nav [data-ut="${k}"]`)?.insertAdjacentHTML('beforeend', `<span class="chip good" title="neu mit dir geteilt">${+n} neu</span>`); }).catch(() => { });
  return $('.kn-main', main);
}
export async function viewUnterricht(H) {
  const { main, api, esc, S, fmtDate } = H, [, tab = '', pid] = location.hash.match(/^#\/unterricht\/(plaene|pakete|apps)(?:\/(\d+))?$/) || [];
  const box = uFrame(H, tab);
  if (tab === 'plaene') { const M = await import('./jplaene.js'); return pid ? M.viewOne(H, box, +pid, { neu: (P, o) => newFromPlan(H, P, o), open: (P, lp, slot) => openFromPlan(H, P, lp, slot) }) : M.viewList(H, box); }
  if (!tab) { box.innerHTML = `${H.cReqHint?.() || ''}<h1>Unterricht</h1><p class="sub">Schuljahr ${esc(S.sj || (y => `${y}/${String(y + 1).slice(2)}`)(new Date().getFullYear() - (new Date().getMonth() < 7 ? 1 : 0)))}</p><div id="uOv" class="ov"><h2>Kurse</h2><p class="help">lädt …</p></div>`; OVM.ovMount(H); return; }
  let L; try { L = await api('lp_list'); } catch (er) { box.innerHTML = `<p class="err">${esc(er.message)}</p>`; return; }
  if (!box.isConnected) return;
  UAPPS = L.apps || UAPPS; LPL = L;
  L.items = L.items.filter(x => x.form !== 'app'); // eigene probe-Apps stehen unten unter „probe-Apps“
  box.innerHTML = `<div class="bar lp-head"><h1>Lernpakete</h1><span class="sp"></span><button class="btn" id="lpImp" title="Mit probe gesicherte Einheit (.probe.json bzw. ZIP aus „Alle sichern“), aus pathfinder exportierter Lernpfad (HTML-Datei, SCORM-Paket .zip oder .json), JPad-Projektdatei (.json) oder eine fremde HTML-Seite (z. B. von einer anderen KI gebaut)">${ic('upload')} Datei einlesen</button><button class="btn pri" id="lpNew" aria-haspopup="menu" title="Neues Lernpaket: Lernpfad oder Challenge – einfach oder mit einer App">${ic('plus')} Lernpaket ${ic('down')}</button>
      <div class="ev-more"><button class="btn" id="lpMore" aria-haspopup="menu" aria-expanded="false" aria-label="Weitere Aktionen: alle sichern, Archiv" title="Weitere Aktionen">${ic('dots')}</button><div class="ev-menu" id="lpMenu" role="menu" hidden>${L.items.length ? `<button role="menuitem" id="lpAll" title="Alle Lernpfade, Challenges und Einheiten als ZIP-Datei sichern – je Einheit eine .probe.json mit Fach, Jahrgangsstufe und Apps">${ic('download')} Alle sichern (ZIP)</button>` : ''}<button role="menuitem" id="lpArchT">${ic('box')} ${LPF.arch ? 'Archiv ausblenden' : 'Archiv anzeigen'}</button></div></div></div>
    <div id="lpIn"></div>
    ${L.items.length ? `<div class="bar lp-filter"><label class="lp-q"><span class="sr">Suchen</span><input type="search" id="lfQ" placeholder="Titel oder Thema suchen …" value="${esc(LPF.q || '')}"></label>
      <select id="lfF" aria-label="Fach"><option value="">alle Fächer</option>${[...new Set(L.items.map(x => x.meta?.fach).filter(Boolean))].sort().map(f => `<option${LPF.fach === f ? ' selected' : ''}>${esc(f)}</option>`).join('')}</select>
      <select id="lfJ" aria-label="Jahrgangsstufe"><option value="">alle Jahrgänge</option>${[...new Set(L.items.map(x => x.meta?.jg).filter(Boolean))].sort((a, b) => a - b).map(j => `<option value="${j}"${+LPF.jg === j ? ' selected' : ''}>${j}. Jahrgangsstufe</option>`).join('')}</select>
      <select id="lfA" aria-label="Art"><option value="">alle Arten</option>${[...new Set(L.items.map(x => x.form))].map(f => `<option value="${f}"${LPF.art === f ? ' selected' : ''}>${esc(LPART[f] || f)}</option>`).join('')}</select>
      <select id="lfP" aria-label="App" hidden><option value="">alle Apps</option></select>
      ${(kos => kos.length || LPF.ko ? `<select id="lfK" aria-label="Kompetenz-Schwerpunkt"><option value="">alle Kompetenzen</option>${[...new Set([...kos, ...(LPF.ko ? [LPF.ko] : [])])].sort((a, b) => a.localeCompare(b, 'de')).map(k => `<option${LPF.ko === k ? ' selected' : ''}>${esc(k)}</option>`).join('')}</select>` : '')(L.items.flatMap(koOf))}</div>
    <div id="lpBody">${lpBody(H, L)}</div>`
      : '<p class="help">Noch keine Lernpakete. Erstelle eins über „＋ Lernpaket“ (mit KI oder selbst – Apps wählst du dabei aus) oder lies einen aus pathfinder exportierten Lernpfad ein (HTML-Datei, SCORM-Paket oder .json) – gespeichert wird nur der Lernpfad selbst, ohne den Player.</p>'}
    <p class="help">Lernpakete liegen verschlüsselt auf dem Server und sind auf all deinen Geräten gleich. In einen Kurs kommt ein Lernpaket als Lernzeit: „In Kurs legen …“ an der Kachel oder „＋ Lernzeit“ im Kurs.</p>
    <section id="paSec" class="pa-sec" aria-labelledby="paH" hidden><div class="bar pa-head"><h1 id="paH">Deine Apps</h1><span class="help">aus deinen Lernpaketen und angeheftet</span><span class="sp"></span>
      <button class="btn" id="paOwn" title="Eine eigene kleine Lern-App mit KI bauen lassen">＋ Eigene probe-App</button></div>
    <p class="help" id="paOwnHint" hidden>Eigene probe-Apps bauen: Das gibt dir der Admin frei (Admin-Bereich → Lehrkräfte → „Apps für ausgewählte“, Eintrag „Eigene Apps“).</p>
    <div id="paList"><p class="help">lädt …</p></div></section>`;
  drawAppList(H); if (tab === 'pakete') { drawInbox(H); syncShares(H); backfillApps(H, L); }
  $('#lpNew').onclick = ev => { ev.stopPropagation(); newMenu(H, ev.currentTarget); };
  const drawLp = () => { const b = $('#lpBody'); if (b) b.innerHTML = lpBody(H, L); };
  main.onchange = ev => { if (ev.target.id === 'lfP') LPF.app = ev.target.value; else if (ev.target.id === 'lfF') LPF.fach = ev.target.value; else if (ev.target.id === 'lfJ') LPF.jg = ev.target.value; else if (ev.target.id === 'lfA') LPF.art = ev.target.value; else if (ev.target.id === 'lfK') LPF.ko = ev.target.value; else return; drawLp(); };
  let qT = 0; main.oninput = ev => { if (ev.target.id !== 'lfQ') return; clearTimeout(qT); qT = setTimeout(() => { LPF.q = ev.target.value; drawLp(); }, 200); };
  menuWire($('#lpMore'), $('#lpMenu'));
  const lpCloseMenus = keep => main.querySelectorAll('.lp-more .ev-menu:not([hidden])').forEach(m => { if (m !== keep) { m.hidden = true; m.previousElementSibling?.setAttribute('aria-expanded', 'false'); } });
  main.onkeydown = ev => { if (ev.key === 'Escape') { const m = main.querySelector('.lp-more .ev-menu:not([hidden])'); if (m) { lpCloseMenus(); m.previousElementSibling?.focus(); } } };
  $('#lpArchT') && ($('#lpArchT').onclick = () => { LPF.arch = !LPF.arch; viewUnterricht(H); });
  $('#lpImp').onclick = () => H.pickFile('.json,.html,.htm,.zip,application/json,text/html,application/zip', async f => {
    if (/\.html?$/i.test(f.name) || f.type === 'text/html') { const t = await f.text(); if (FR.isForeign(t)) return htmlUpload(H, f.name, t); }
    try { const r = await readLp(f), all = Array.isArray(r) ? r : [r], warn = [];
      for (const d of all) { if (d._drop?.length) warn.push(...d._drop); delete d._drop; const pz = d._presi; const nid = await saveLp(H, null, d); if (pz && nid) { try { await (await import('./lppresi.js')).savePresi(H, nid, pz); } catch (e) { warn.push('Presi'); } } }
      H.toast(all.length === 1 ? `✓ „${esc(plain(all[0].title) || (all[0].form === 'jpad' ? 'JPad-Projekt' : 'Lernpfad'))}“ eingelesen` : `✓ ${all.length} Einheiten eingelesen`, 4000);
      if (warn.length) H.toast(`⚠ Nicht übernommen (besteht den probe-Check nicht): App ${esc([...new Set(warn)].join(', '))}`, 7000);
      viewUnterricht(H); } catch (er) { H.toast('⚠ ' + esc(er.message), 6000); }
  });
  const lpAll = $('#lpAll'); if (lpAll) lpAll.onclick = () => saveAllLp(H, L.items, lpAll);
  main.onclick = async ev => {
    const lm = ev.target.closest('[data-lmore]'); // „⋯“ eines Lernpakets
    if (lm) { const m = lm.nextElementSibling, o = m.hidden; lpCloseMenus(m); m.hidden = !o; lm.setAttribute('aria-expanded', String(o)); if (o) m.querySelector('[role=menuitem]')?.focus(); return; }
    lpCloseMenus(ev.target.closest('.lp-more .ev-menu')); if (ev.target.closest('.lp-more [role=menuitem]')) lpCloseMenus();
    const gs = ev.target.closest('summary'), g = gs?.parentElement?.matches?.('details[data-lpg]') ? gs.parentElement : null;
    if (g) { ev.preventDefault(); g.open = !g.open; LPOPEN.set(g.dataset.lpg, g.open); return; }
    const lmr = ev.target.closest('[data-lpmore]'); if (lmr) { LPMORE.add(lmr.dataset.lpmore); return drawLp(); }
    if (ev.target.closest('[data-archon]')) { LPF.arch = true; return viewUnterricht(H); }
    if (ev.target.closest('[data-archoff]')) { LPF.arch = false; return viewUnterricht(H); }
    const ar = ev.target.closest('[data-arch]'); if (ar) { const x = L.items.find(y => y.id === +ar.dataset.arch); if (!x) return; const on = !x.meta?.arch;
      try { await api('lp_arch', { id: x.id, on: on ? 1 : 0 }); H.toast(on ? `„${esc(x.title || 'ohne Titel')}“ liegt jetzt im Archiv` : `„${esc(x.title || 'ohne Titel')}“ ist wieder unter den Lernpaketen`, 4000); } catch (er) { H.toast('⚠ ' + esc(er.message)); } return viewUnterricht(H); }
    const au = ev.target.closest('[data-appupd]'); if (au) { const x = L.items.find(y => y.id === +au.dataset.appupd); if (x) appUpdateDialog(H, x); return; }
    const dl = ev.target.closest('[data-dl]'); if (dl) { const x = L.items.find(y => y.id === +dl.dataset.dl); if (x) { dl.disabled = true; try { const f = await lpFile(H, x); dlFile(new Blob([f.data], { type: 'application/json' }), f.name); H.toast('⤓ ' + esc(f.name) + ' gespeichert'); } catch (er) { H.toast('⚠ ' + esc(er.message), 6000); } dl.disabled = false; } return; }
    const lt = ev.target.closest('[data-lp]'); if (lt && PULSE.delete(+lt.dataset.lp)) lt.classList.remove('lp-puls');
    const ed = ev.target.closest('[data-ed]'), del = ev.target.closest('[data-del]'), kp = ev.target.closest('[data-kiprompt]');
    if (kp) return kiPromptDialog(H, +kp.dataset.kiprompt);
    const fc = ev.target.closest('[data-frconv]'), fv = ev.target.closest('[data-frview]');
    if (fc) return htmlConvert(H, +fc.dataset.frconv);
    if (fv) { try { const { item } = await api('lp_get', { id: +fv.dataset.frview }); FR.preview(H, await H.K.open(S.priv, item.doc_enc)); } catch (er) { H.toast('⚠ ' + esc(er.message)); } return; }
    if (ed) { try { const { item } = await api('lp_get', { id: +ed.dataset.ed }), d = await H.K.open(S.priv, item.doc_enc); if (d?.form === 'jpad') { if (d.jcode || !d.project) jpadDialog(H, item.id, d); else authorJPad(H, item.id, d); } else if (d?.form === 'papp') authorApp(H, item.id, d); else if (d?.form === 'html') FR.infoDialog(H, item.id, d, { save: (i, x) => saveLp(H, i, x), onDone: () => viewUnterricht(H) }); else editLp(H, item.id, d); } catch (er) { H.toast('⚠ ' + esc(er.message)); } }
    const pz = ev.target.closest('[data-presi]'); if (pz) { const x = L.items.find(y => y.id === +pz.dataset.presi); if (x) (await import('./lppresi.js')).presiDialog(H, x, { onChange: () => viewUnterricht(H) }); return; }
    const pl = ev.target.closest('[data-plenum]'); if (pl) { const x = L.items.find(y => y.id === +pl.dataset.plenum); if (x) PL.tileMenu(H, x, { onChange: () => viewUnterricht(H) }); return; }
    const pa = ev.target.closest('[data-pa]'); if (pa) return appAction(H, pa.dataset.pa, pa.dataset.app);
    const pat = ev.target.closest('[data-pat]'); if (pat) { PA_OPEN = PA_OPEN === pat.dataset.pat ? null : pat.dataset.pat; return drawAppList(H, { focus: pat.dataset.pat }); }
    if (ev.target.closest('[data-paall]')) { PA_ALL = !PA_ALL; if (!PA_ALL && PA_OPEN && !paInDock(appById(PA_OPEN))) PA_OPEN = null; return drawAppList(H); }
    const ppin = ev.target.closest('[data-papin]'); if (ppin) return paPin(H, ppin.dataset.papin);
    const kfl = ev.target.closest('[data-kofilt]'); if (kfl) { LPF.ko = LPF.ko === kfl.dataset.kofilt ? '' : kfl.dataset.kofilt; const sel = $('#lfK'); if (sel) sel.value = LPF.ko; drawLp(); return; }
    const pfl = ev.target.closest('[data-pafilt]'); if (pfl) { LPF.app = pfl.dataset.pafilt; LPF.arch = false; if (tab === 'apps') { location.hash = '#/unterricht/pakete'; return; } drawLp(); appSelect(H); $('#lpBody')?.scrollIntoView({ block: 'start', behavior: 'smooth' }); return; }
    const pd = ev.target.closest('[data-pad]'); if (pd) return draftAction(H, pd.dataset.pad, +pd.dataset.id);
    const sh = ev.target.closest('[data-share]'); if (sh) return shareLp(H, +sh.dataset.share);
    const tk = ev.target.closest('[data-take]'), hd = ev.target.closest('[data-hide]'); if (tk) return takeShare(H, +tk.dataset.take); if (hd) { await api('lps_state', { id: +hd.dataset.hide, state: 'ausgeblendet' }); return drawInbox(H); }
    if (del) return delLp(H, +del.dataset.del);
    const ik = ev.target.closest('[data-inkurs]'); if (ik) return lpToKurs(H, +ik.dataset.inkurs);
  };
}
/** Lernpaket löschen; liegt davon noch etwas startklar in einem Kurs (vorbereitete Lernzeit), fragen, ob es dort mit weg soll – gestartete Einheiten bleiben immer */
async function delLp(H, id) {
  const { api, esc, toast, dialog } = H, done = () => viewUnterricht(H);
  let R = []; try { R = (await api('lp_ready', { id })).ready || []; } catch { }
  if (!R.length) { if (confirm('Dieses Lernpaket löschen? Schon gestartete Einheiten bleiben erhalten.')) { await api('lp_del', { id }); done(); } return; }
  const d = dialog('Lernpaket löschen', `<p>Davon liegt noch etwas <b>startklar</b> in deinen Kursen:</p>
    <ul class="u-lpready">${R.map(r => `<li><b>${esc(r.kurs)}</b> · „${esc(r.title || 'ohne Titel')}“</li>`).join('')}</ul>
    ${R.some(r => r.presi) ? '<p class="help">Bleibt die Lernzeit im Kurs, fehlt ihr danach die Einstiegs-Presi – sie gehört zum Lernpaket.</p>' : ''}
    <p class="help">Schon gestartete oder beendete Einheiten bleiben in jedem Fall erhalten – mit allen Ständen der Schüler.</p>
    <div style="display:flex;gap:8px;flex-wrap:wrap;justify-content:flex-end;margin-top:12px"><button class="btn ghost" data-close>Abbrechen</button><button class="btn" data-lpd="lp">Nur das Lernpaket</button><button class="btn danger" data-lpd="all">Auch aus ${R.length === 1 ? 'dem Kurs' : 'den Kursen'} entfernen</button></div>`);
  d.el.addEventListener('click', async ev => { const b = ev.target.closest('[data-lpd]'); if (!b) return; d.el.querySelectorAll('button').forEach(x => x.disabled = true);
    try { if (b.dataset.lpd === 'all') for (const r of R) await api('ut_unit', { unit: r.unit, op: 'del' }); await api('lp_del', { id }); toast(b.dataset.lpd === 'all' ? `🗑 Lernpaket gelöscht, ${R.length === 1 ? 'auch die startklare Lernzeit' : `auch ${R.length} startklare Lernzeiten`}` : '🗑 Lernpaket gelöscht'); }
    catch (er) { toast('⚠ ' + esc(er.message)); } d.close(); done(); });
}
/* ---------- Lernpfade teilen: eine Kopie, mit eigenem Schlüssel verschlüsselt; der Schlüssel je Empfänger mit dessen öffentlichem Schlüssel.
   Der Server sieht nur Titel, Art und wer mit wem teilt. Lehrkräfte sehen voneinander nur Kürzel und Namen. ---------- */
const shWho = x => x.scope === 'lk' ? `mit ${x.to_kuerzel || '?'}${x.to_name ? ` (${x.to_name})` : ''}` : x.scope === 'fs' ? `mit der Fachschaft ${x.fs_name || ''}` : 'mit allen Lehrkräften';
async function shareLp(H, id, { app = false } = {}) {
  const { api, esc, toast, dialog, S, K, withBusy } = H;
  let T, M, item, d;
  try { [T, M, { item }] = await Promise.all([api('lps_targets'), api('lps_mine'), api('lp_get', { id })]); d = await K.open(S.priv, item.doc_enc); } catch (er) { toast('⚠ ' + esc(er.message), 6000); return; }
  const mine = M.items.filter(x => +x.lp_id === id), F = T.fachschaften, U = T.users;
  // eine App hat für alle Freigaben denselben Schlüssel – so können App-Admins alle Freigaben auf einmal neu verschlüsseln
  const appShares = app ? mine.filter(x => x.form === 'app').sort((p, q) => p.created - q.created || p.id - q.id) : [];
  let ADM = []; if (app) try { ADM = (await api('lps_admins', { lp_id: id })).admins; } catch (e) { }
  // Lernpaket mit App-Aufgaben: Apps reisen als Kopie mit; eigene Apps zusätzlich teilen (dann stehen sie auch in der App-Liste der anderen)
  let OWN = [], OTH = []; if (!app && !['papp', 'jpad', 'html', 'app'].includes(d.form)) try { const C = await PA.loadApps(H); for (const aid of PA.usedAppIds(d)) { const a = C.apps.find(x => x.id === aid); if (a?.own) OWN.push(a); else if (a?.shared || !a) OTH.push(a?.name || d.apps?.[aid]?.name || aid); } } catch (e) { }
  const dl = dialog(`„${esc(item.title || 'ohne Titel')}“ teilen`, (app ? `<p class="help">Die anderen können die App <b>nutzen</b> – Lernpfade und Challenges damit bauen, die Demo ansehen –, aber <b>nicht bearbeiten</b> (außer App-Admins, siehe unten).
      Speicherst du eine neue Fassung, bekommen sie sie automatisch. Verschlüsselt – nur die Empfänger können die App öffnen.</p>` : `<p class="help">Geteilt wird eine <b>Kopie</b>: Die anderen übernehmen sie in ihre Lernpfade und können sie dort ändern, ohne dass sich deiner ändert.
      Verschlüsselt – nur die Empfänger können den Lernpfad öffnen. Änderst du ihn später, teilst du ihn einfach noch einmal (die Kopie wird ersetzt).</p>`) + `
    <div class="sh-opts">
      <label class="sh-o"><input type="radio" name="sc" value="lk"${U.length ? ' checked' : ' disabled'}><span><b>${ic('user')} Mit Lehrkraft teilen</b>
        ${U.length ? `<select id="shU" aria-label="Lehrkraft">${U.map(u => `<option value="${u.id}">${esc(u.kuerzel)}${u.name ? ' – ' + esc(u.name) : ''}</option>`).join('')}</select>` : '<span class="help">Es gibt noch keine weiteren Lehrkräfte mit eingerichtetem Konto.</span>'}</span></label>
      <label class="sh-o"><input type="radio" name="sc" value="fs"${F.length ? (U.length ? '' : ' checked') : ' disabled'}><span><b>${ic('users')} Mit Fachschaft teilen</b>
        ${F.length ? `<select id="shF" aria-label="Fachschaft">${F.map(f => `<option value="${f.id}">${esc(f.name)} · ${f.members.length} Lehrkr${f.members.length === 1 ? 'aft' : 'äfte'}</option>`).join('')}</select>` : '<span class="help">Du gehörst noch keiner Fachschaft an – das richtet die Schulleitung bzw. der Admin über deine Fächer ein.</span>'}</span></label>
      <label class="sh-o"><input type="radio" name="sc" value="alle"${U.length ? '' : ' disabled'}><span><b>${ic('school')} Für alle teilen</b><span class="help">${U.length === 1 ? 'die eine weitere Lehrkraft' : `alle ${U.length} Lehrkräfte`} mit Konto – wer später dazukommt, bekommt ${app ? 'sie' : 'ihn'} auch</span></span></label>
      <label class="sh-o"><input type="radio" name="sc" value="datei"${U.length || F.length ? '' : ' checked'}><span><b>${ic('download')} Als Datei exportieren</b><span class="help">${app ? 'die HTML-Datei der App samt Steckbrief – zum Weitergeben, Sichern oder Hochladen in einer anderen probe-Instanz (unverschlüsselt)' : 'als .probe.json – zum Sichern oder Weitergeben (unverschlüsselt); einlesen mit „Datei einlesen“'}</span></span></label>
    </div>
    ${OWN.length || OTH.length ? `<div class="sh-apps" id="shApps"><h3 style="margin:14px 0 4px">Apps in diesem Lernpaket</h3><p class="help" style="margin:0 0 6px">Die Apps reisen in der Fassung des Lernpakets mit – es läuft bei den anderen genau wie bei dir.</p>
      ${OWN.map(a => `<label class="pref"><input type="checkbox" data-shapp="${a.lpid}" checked><span>Die App „${esc(a.name)}“ auch teilen – die anderen können sie dann für eigene Lernpakete nutzen (nicht bearbeiten) und bekommen deine Änderungen</span></label>`).join('')}
      ${OTH.length ? `<p class="help" style="margin:4px 0 0">${OTH.map(n => '„' + esc(n) + '“').join(', ')} ${OTH.length === 1 ? 'reist' : 'reisen'} nur im Lernpaket mit – weiterteilen kann nur, wem die App gehört.</p>` : ''}</div>` : ''}
    ${mine.length ? `<h3 style="margin:16px 0 6px">Schon geteilt</h3>${mine.map(x => `<div class="sh-row"><span>${esc(shWho(x))} · ${app ? `${+x.n} Lehrkr${+x.n === 1 ? 'aft' : 'äfte'}` : `${+x.taken} von ${+x.n} übernommen`} · ${esc(new Date(x.updated * 1000).toLocaleDateString('de-DE'))}</span><button class="btn sm ghost danger" data-unshare="${x.id}">zurückziehen</button></div>`).join('')}` : ''}
    ${app && U.length ? `<details class="sh-adm"${ADM.length ? ' open' : ''}><summary><b>${ic('shield')} App-Admins</b> (${ADM.length}) – dürfen Code, Steckbrief, Demo und Design für alle ändern</summary>
      <p class="help">App-Admins bekommen die App geteilt (falls noch nicht) und sehen bei ihr „✎ Bearbeiten“. Ihre Änderungen erreichen alle Empfänger und kommen auch in deine Fassung (deine bisherige bleibt unter „Versionen“). Teilen und App-Admins ernennen kannst nur du.</p>
      <div class="stack" style="gap:4px">${U.map(u => `<label class="pref"><input type="checkbox" data-adm="${u.id}"${ADM.includes(+u.id) ? ' checked' : ''}><span>${esc(u.kuerzel)}${u.name ? ' – ' + esc(u.name) : ''}</span></label>`).join('')}</div>
      <div class="btns" style="justify-content:flex-start"><button class="btn" id="admGo">App-Admins speichern</button></div></details>` : ''}
    <div class="err" id="err"></div><div class="btns"><button class="btn" data-close>Abbrechen</button><button class="btn pri" id="go"${U.length || !F.length ? '' : ' disabled'}>${U.length || F.length ? 'Teilen' : 'Herunterladen'}</button></div>`);
  const E = s => $(s, dl.el);
  const goTxt = () => { const f = E('[name=sc]:checked')?.value === 'datei'; E('#go').textContent = f ? 'Herunterladen' : 'Teilen'; E('#go').disabled = !f && !U.length; };
  dl.el.addEventListener('change', ev => { if (ev.target.id === 'shU') E('[value=lk]').checked = true; if (ev.target.id === 'shF') E('[value=fs]').checked = true; goTxt(); });
  dl.el.addEventListener('click', async ev => {
    const un = ev.target.closest('[data-unshare]'); if (!un) return;
    if (!confirm(app ? 'Diese Freigabe zurückziehen? Die App verschwindet bei den anderen; Lernpfade, die sie damit gebaut haben, funktionieren weiter.' : 'Diese Freigabe zurückziehen? Wer den Lernpfad schon übernommen hat, behält seine Kopie.')) return;
    await api('lps_delete', { id: +un.dataset.unshare }); dl.close(); shareLp(H, id);
  });
  E('#go').onclick = async () => {
    const sc = E('[name=sc]:checked')?.value; let rec = [], target = null, f = null;
    if (sc === 'datei') { E('#err').textContent = ''; // Export: nur die aktuelle Fassung, im Browser erzeugt – nichts geht an den Server
      try { let meta; try { meta = item.meta ? JSON.parse(item.meta) : undefined; } catch (e) { }
        const x = app ? null : await lpFile(H, { id, title: item.title, form: item.form, meta });
        const name = app ? (fileSafe(item.title || readManifestName(d.html) || 'App') + '.html') : x.name;
        dlFile(app ? new Blob([String(d.html || '')], { type: 'text/html' }) : new Blob([x.data], { type: 'application/json' }), name);
        dl.close(); toast('⤓ ' + esc(name) + ' gespeichert');
      } catch (er) { E('#err').textContent = er.message; } return; }
    if (sc === 'lk') { target = +E('#shU').value; rec = U.filter(u => +u.id === target); }
    else if (sc === 'fs') { f = F.find(x => +x.id === +E('#shF').value); target = f?.id; rec = f?.members || []; }
    else if (sc === 'alle') rec = U;
    if (!rec.length) { E('#err').textContent = 'Niemand zum Teilen gefunden.'; return; }
    E('#go').disabled = true; E('#err').textContent = '';
    try {
      const dd = { ...d }; delete dd.versions; if (dd.lernpfad) { dd.lernpfad = { ...dd.lernpfad }; delete dd.lernpfad.versions; } // geteilt wird nur die aktuelle Fassung
      if (!app && !['papp', 'jpad', 'html', 'app'].includes(dd.form)) { const { miss } = await PA.pinApps(H, dd); if (miss.length) throw new Error(`Diese Apps fehlen in deiner App-Liste und im Lernpaket: ${miss.join(', ')}`); await PA.inlineApps(H, dd); } // Apps reisen gepackt mit (die Empfänger haben meine Ablage nicht)
      const k = appShares.length ? (await K.open(S.priv, appShares[0].owner_key)).k : K.newExamKey(), doc_enc = await K.sealExamDoc(k, dd);
      const keys = await Promise.all(rec.map(async u => ({ user_id: +u.id, key_enc: await K.seal(u.pub_key, { k }) })));
      let meta; try { meta = item.meta ? JSON.parse(item.meta) : undefined; } catch (e) { }
      const r = await api('lps_save', { lp_id: id, scope: sc, target, title: item.title, form: item.form, meta, doc_enc, owner_key: await K.seal(S.keys.pub_key, { k }), keys });
      const apps = [...dl.el.querySelectorAll('[data-shapp]')].filter(c => c.checked).map(c => +c.dataset.shapp); let nA = 0;
      for (const lpid of apps) try { await shareAppTo(H, lpid, sc, target, rec); nA++; } catch (er) { toast('⚠ Die App ließ sich nicht teilen: ' + esc(er.message), 6000); }
      if (nA) PA.dropCache();
      dl.close(); toast(`✓ Geteilt ${esc(sc === 'lk' ? 'mit ' + rec[0].kuerzel : sc === 'fs' ? 'mit der Fachschaft ' + f.name : 'mit allen')} (${r.n} Lehrkr${r.n === 1 ? 'aft' : 'äfte'})${nA ? ` – samt ${nA === 1 ? 'App' : nA + ' Apps'}` : ''}`);
    } catch (er) { E('#err').textContent = er.message; E('#go').disabled = false; }
  };
  if (E('#admGo')) E('#admGo').onclick = async () => {
    const want = [...dl.el.querySelectorAll('[data-adm]')].filter(c => c.checked).map(c => +c.dataset.adm); E('#admGo').disabled = true; E('#err').textContent = '';
    try { await withBusy('App-Admins werden eingerichtet …', () => setAppAdmins(H, id, item, d, want, U)); dl.close(); toast(want.length ? `✓ ${want.length} App-Admin${want.length === 1 ? '' : 's'}` : '✓ Keine App-Admins mehr'); }
    catch (er) { E('#err').textContent = er.message; E('#admGo').disabled = false; }
  };
}
/** eigene App mit denselben Empfängern teilen wie ein Lernpaket (gleicher Schlüssel wie ihre übrigen Freigaben) */
async function shareAppTo(H, lpid, sc, target, rec) {
  const { api, S, K } = H, [{ item }, M] = await Promise.all([api('lp_get', { id: lpid }), api('lps_mine')]), d = await K.open(S.priv, item.doc_enc);
  const sh = M.items.filter(x => +x.lp_id === lpid && x.form === 'app').sort((p, q) => p.created - q.created || p.id - q.id);
  const k = sh.length ? (await K.open(S.priv, sh[0].owner_key)).k : K.newExamKey(), dd = { ...d }; delete dd.versions;
  let meta; try { meta = item.meta ? (typeof item.meta === 'string' ? JSON.parse(item.meta) : item.meta) : undefined; } catch (e) { }
  const keys = await Promise.all(rec.map(async u => ({ user_id: +u.id, key_enc: await K.seal(u.pub_key, { k }) })));
  await api('lps_save', { lp_id: lpid, scope: sc, target, title: item.title, form: 'app', meta, doc_enc: await K.sealExamDoc(k, dd), owner_key: await K.seal(S.keys.pub_key, { k }), keys });
}
/** „Apps aktualisieren“: neue Fassungen der Apps eines Lernpakets prüfen und übernehmen – was nicht passt, bleibt bei der alten Fassung */
async function appUpdateDialog(H, x) {
  const { api, esc, toast, dialog, S, K } = H;
  let item, d; try { ({ item } = await api('lp_get', { id: x.id })); d = await K.open(S.priv, item.doc_enc); await pinLp(H, item, d); } catch (er) { return toast('⚠ ' + esc(er.message), 6000); }
  const L = await PA.appUpdates(H, d).catch(() => []), dat = t => t ? new Date(t).toLocaleDateString('de-DE') : '';
  const used = PA.usedAppIds(d).map(aid => d.apps?.[aid]).filter(Boolean);
  const dl = dialog(`Apps in „${esc(x.title || 'ohne Titel')}“`, `<p class="help">Das Lernpaket läuft mit der Fassung seiner Apps, mit der es gebaut wurde – auch wenn die App später geändert wird. So startet es in Jahren noch genauso.</p>
    <div class="stack" style="gap:6px">${used.map(e => { const u = L.find(y => y.id === e.id); return `<div class="sh-row" style="flex-direction:column;align-items:stretch;gap:2px"><span>${esc(e.icon || '')} <b>${esc(e.name || e.id)}</b> · Fassung ${esc(e.v || '–')}${e.at ? ' vom ' + dat(e.at) : ''}${u ? '' : ' · <span class="help">aktuell</span>'}</span>${u ? `<label class="pref" style="margin:0"><input type="checkbox" data-up="${esc(e.id)}" checked><span>Neue Fassung ${esc(String(u.a.m?.version ?? ''))} übernehmen</span></label>` : ''}</div>`; }).join('')}</div>
    <div id="upOut" class="stack" style="gap:4px;margin-top:8px"></div><div class="err" id="err"></div>
    <div class="btns"><button class="btn" data-close>Schließen</button>${L.length ? '<button class="btn pri" id="upGo">Prüfen und umstellen</button>' : ''}</div>`);
  const E = q => dl.el.querySelector(q);
  if (E('#upGo')) E('#upGo').onclick = async () => {
    const want = L.filter(u => dl.el.querySelector(`[data-up="${CSS.escape(u.id)}"]`)?.checked); if (!want.length) return dl.close();
    E('#upGo').disabled = true; E('#err').textContent = ''; const ok = [], out = E('#upOut'); out.innerHTML = '';
    for (const u of want) { out.insertAdjacentHTML('beforeend', `<p class="help" data-st="${esc(u.id)}">⏳ „${esc(u.a.name)}“ wird geprüft …</p>`);
      const P = await PA.checkUpdate(d, u.id, u.a).catch(er => [er.message]), row = out.querySelector(`[data-st="${CSS.escape(u.id)}"]`);
      if (P.length) row.innerHTML = `⚠ „${esc(u.a.name)}“ bleibt bei der alten Fassung:<br>${P.map(p => '· ' + esc(p)).join('<br>')}`; else { ok.push(u); row.textContent = `✓ „${u.a.name}“ passt`; } }
    if (ok.length) { try { await PA.takeUpdates(H, d, ok); await saveLp(H, x.id, d); toast(`✓ ${ok.length === 1 ? 'Eine App' : ok.length + ' Apps'} umgestellt – ab dem nächsten Start im Kurs`); } catch (er) { E('#err').textContent = er.message; } }
    E('#upGo').remove();
  };
}
/** App-Admins festlegen: wer die App noch nicht hat, bekommt sie geteilt; Freigaben mit eigenem Schlüssel (von früher) werden auf den gemeinsamen umgeschlüsselt */
async function setAppAdmins(H, lpid, item, d, want, U) {
  const { api, S, K } = H, dd = { ...d }; delete dd.versions;
  let L = await api('lps_admins', { lp_id: lpid });
  const kA = L.shares.length ? (await K.open(S.priv, L.shares[0].owner_key)).k : K.newExamKey();
  const has = new Set(L.shares.flatMap(s => s.keys.map(k => +k.user_id)));
  let meta; try { meta = item.meta ? JSON.parse(item.meta) : undefined; } catch (e) { }
  for (const uid of want.filter(u => !has.has(u))) { const u = U.find(x => +x.id === uid); if (!u) continue; // noch nicht geteilt → mit dieser Lehrkraft teilen
    await api('lps_save', { lp_id: lpid, scope: 'lk', target: uid, title: item.title, form: 'app', meta, doc_enc: await K.sealExamDoc(kA, dd), owner_key: await K.seal(S.keys.pub_key, { k: kA }), keys: [{ user_id: uid, key_enc: await K.seal(u.pub_key, { k: kA }) }] }); }
  L = await api('lps_admins', { lp_id: lpid }); const rekey = [];
  for (const s of L.shares) { const { k } = await K.open(S.priv, s.owner_key); if (k === kA) continue;
    rekey.push({ id: s.id, doc_enc: await K.sealExamDoc(kA, dd), owner_key: await K.seal(S.keys.pub_key, { k: kA }), keys: await Promise.all(s.keys.map(async x => ({ user_id: +x.user_id, key_enc: await K.seal(x.pub_key, { k: kA }) }))) }); }
  await api('lps_admins_set', { lp_id: lpid, users: want, rekey });
  PA.dropCache();
}
/** „Mit dir geteilt“ über den eigenen Lernpfaden */
async function drawInbox(H) {
  const { api, esc } = H, el = $('#lpIn'); if (!el) return;
  let L; try { L = await api('lps_inbox'); } catch (e) { return; }
  L.items = L.items.filter(x => x.form !== 'app'); // geteilte Apps stehen direkt unten bei den Apps
  if (!L.items.length) { el.innerHTML = ''; return; }
  el.innerHTML = `<div class="card sh-in"><h3 style="margin:0 0 6px">📥 Mit dir geteilt</h3>${L.items.map(x => `<div class="sh-row"><span><span class="chip">${esc(FORM[x.form] || 'Lernpfad')}</span> <b>${esc(x.title || 'ohne Titel')}</b>
      <span class="help">von ${esc(x.kuerzel)}${x.name ? ` (${esc(x.name)})` : ''}${x.scope === 'fs' ? ` · an die Fachschaft ${esc(x.fs_name || '')}` : x.scope === 'alle' ? ' · an alle' : ''} · ${esc(new Date(x.updated * 1000).toLocaleDateString('de-DE'))}</span>${x.state === 'neu' ? ' <span class="chip good">neu</span>' : ' <span class="chip">übernommen</span>'}</span>
      <span><button class="btn sm${x.state === 'neu' ? ' pri' : ''}" data-take="${x.id}">⤓ ${x.state === 'neu' ? 'Übernehmen' : 'Noch einmal übernehmen'}</button><button class="btn sm ghost" data-hide="${x.id}" title="Ausblenden">✕</button></span></div>`).join('')}
    <p class="help" style="margin:6px 0 0">„Übernehmen“ legt eine eigene Kopie unter deinen Lernpaketen an.</p></div>`;
}
async function takeShare(H, sid) {
  const { api, esc, toast, S, K } = H;
  try {
    const { item } = await api('lps_get', { id: sid }), { k } = await K.open(S.priv, item.key_enc), d = await K.openExamDoc(k, item.doc_enc);
    if (!['papp', 'jpad', 'html', 'app'].includes(d.form)) { PA.dropCache(); await PA.remapApps(H, d).catch(() => 0); } // geteilte Apps heißen bei mir anders – Fassung aus dem Lernpaket bleibt
    await saveLp(H, null, d); await api('lps_state', { id: sid, state: 'uebernommen' });
    toast(`✓ „${esc(item.title || 'Lernpfad')}“ liegt jetzt unter deinen Lernpaketen`); viewUnterricht(H);
  } catch (er) { toast('⚠ ' + esc(er.message), 6000); }
}
/** eigene App neu gespeichert: Freigaben bekommen die neue Fassung (Apps werden nur zum Nutzen geteilt, nicht als Kopie) */
async function updateAppShares(H, lpid, d) {
  try {
    const M = await H.api('lps_mine');
    for (const x of M.items.filter(x => +x.lp_id === +lpid)) { const { k } = await H.K.open(H.S.priv, x.owner_key); await H.api('lps_update', { id: x.id, title: plain(d.title), doc_enc: await H.K.sealExamDoc(k, d) }); }
  } catch (e) { H.toast('⚠ Die Freigaben konnten nicht aktualisiert werden: ' + H.esc(e.message), 6000); }
}
/** Freigaben an Fachschaft bzw. alle: neu hinzugekommenen Lehrkräften den Schlüssel nachreichen (einmal je Sitzung) */
let SHSYNC = 0;
async function syncShares(H) {
  if (SHSYNC === H.S.user?.id) return; SHSYNC = H.S.user?.id;
  try {
    const M = await H.api('lps_mine');
    for (const x of M.items.filter(x => x.missing?.length)) {
      const { k } = await H.K.open(H.S.priv, x.owner_key);
      await H.api('lps_addkeys', { id: x.id, keys: await Promise.all(x.missing.map(async u => ({ user_id: u.id, key_enc: await H.K.seal(u.pub_key, { k }) }))) });
    }
  } catch (e) { }
}
/* ---------- Einheiten sichern (⤓, „Alle sichern“) und wieder einlesen: { probe: 'unterricht', v: 1, title, form, meta, doc } ---------- */
const dlFile = (blob, name) => { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 120000); };
const readManifestName = h => { try { return JSON.parse(PA.rawManifest(h) || '{}').name || ''; } catch (e) { return ''; } };
const fileSafe = s => String(s ?? '').replace(/[^\wäöüÄÖÜß.-]+/g, '_').replace(/_+/g, '_').replace(/^_|_$/g, '').slice(0, 80) || 'Einheit';
/** eine Einheit als Datei: vollständiges Dokument (Lernpfade/Challenges mit ihren Apps), Fach und Jahrgangsstufe aus der Kachel */
async function lpFile(H, x) {
  const { item } = await H.api('lp_get', { id: x.id }), d = await H.K.open(H.S.priv, item.doc_enc);
  if (!d || typeof d !== 'object') throw new Error('„' + (x.title || 'Einheit') + '“ ließ sich nicht entschlüsseln.');
  if (!d.draft && !['papp', 'jpad', 'html'].includes(d.form)) await PA.bundleApps(H, d).catch(() => { }); // Apps der App-Aufgaben mitnehmen
  const { pr, ...meta } = x.meta || d.meta || {};
  let presi = null; if (pr) { try { const p = await (await import('./lppresi.js')).loadPresi(H, x.id); if (p) presi = { name: p.name || '', html: p.html }; } catch (e) { } } // Presi des Lernpakets mitnehmen (wie der Lernpfad unverschlüsselt in der Datei)
  return { name: fileSafe(x.title || plain(d.title)) + '.probe.json', data: JSON.stringify({ probe: 'unterricht', v: 1, saved: new Date().toISOString(), title: x.title || plain(d.title) || '', form: x.form || d.form || 'lernpfad', meta, doc: { ...d, meta }, ...(presi ? { presi } : {}) }) };
}
async function saveAllLp(H, items, btn) {
  btn.disabled = true; const t0 = btn.textContent, files = [], names = new Set(), bad = [];
  for (const [i, x] of items.entries()) { btn.textContent = `⤓ ${i + 1}/${items.length} …`; try { const f = await lpFile(H, x); let n = f.name, k = 2; while (names.has(n)) n = f.name.replace(/\.probe\.json$/, `_${k++}.probe.json`); names.add(n); files.push({ name: n, data: f.data }); } catch (e) { bad.push(x.title || 'ohne Titel'); } }
  btn.textContent = t0; btn.disabled = false; if (!files.length) { H.toast('⚠ Nichts zu sichern.'); return; }
  const name = `probe-Unterricht_${fileSafe(H.S.user?.kuerzel || '')}_${new Date().toISOString().slice(0, 10)}.zip`;
  dlFile(zipBlob(files), name); H.toast(`⤓ ${files.length} Einheit${files.length === 1 ? '' : 'en'} in ${H.esc(name)}${bad.length ? ` – ⚠ nicht gesichert: ${H.esc(bad.join(', '))}` : ''}`, 6000);
}
/** gesicherte Einheit → Dokument zum Speichern (Apps werden wie eigene geprüft) */
async function fromUnitFile(u) { // mit Presi: nach dem Speichern ans neue Lernpaket hängen (_presi, nicht aufzählbar – kommt nicht in den Lernpfad)
  const r = await fromUnitFile0(u); if (u?.presi?.html && typeof u.presi.html === 'string') Object.defineProperty(r, '_presi', { value: { name: String(u.presi.name || ''), html: u.presi.html }, enumerable: false }); return r;
}
async function fromUnitFile0(u) {
  const d = u?.doc; if (!d || typeof d !== 'object') throw new Error('In der Datei steckt keine Einheit.');
  const { pr, ...meta } = u.meta && typeof u.meta === 'object' ? u.meta : d.meta || {};
  if (d.form === 'papp') return { ...(await PA.importMaterial(d)), meta };
  if (d.form === 'jpad') { if (!d.jcode && !Array.isArray(d.project?.modules)) throw new Error('JPad-Einheit ohne Projekt.'); return { ...d, meta, title: d.title || u.title }; }
  if (d.form === 'html') return { ...d, meta, title: d.title || u.title }; // fremde HTML-Seite: wie gespeichert
  if (d.draft) return { ...d, meta, title: d.title || u.title }; // Entwurf (KI-Angaben)
  if (!Array.isArray(d.stations)) throw new Error('In der Datei steckt kein Lernpfad.');
  if (!['lernpfad', 'challenge'].includes(d.form)) d.form = 'lernpfad'; delete d.exam;
  const drop = await PA.checkBundled(d); return { ...d, meta, title: d.title || u.title, ...(drop.length ? { _drop: drop } : {}) };
}
/** Lernpfad aus einer Datei: pathfinder-JSON, aus pathfinder exportierte HTML-Datei (auch im Originaldesign) oder SCORM-/ZIP-Paket.
    Aus HTML wird nur das eingebettete pathfinder-Dokument übernommen – der Player bleibt draußen. */
async function readLp(f) {
  const fromHtml = html => {
    const m = html.match(/<script type="application\/json" id="pf-doc">([\s\S]*?)<\/script>/);
    if (!m) throw new Error('In dieser HTML-Datei steckt kein pathfinder-Lernpfad (nur Lernpfade, die mit pathfinder exportiert wurden, lassen sich einlesen; ältere bitte erst in pathfinder öffnen).');
    return JSON.parse(m[1]);
  };
  let d;
  if (/\.json$/i.test(f.name) || f.type === 'application/json') { // JPad- bzw. Online-IDE-Projektdatei?
    let j = null; try { j = JSON.parse(await f.text()); } catch (e) { }
    const p = Array.isArray(j) ? j[0] : j;
    if (p && Array.isArray(p.modules)) return jpadFromProject(p, f.name);
  }
  if (/\.zip$/i.test(f.name) || f.type === 'application/zip') {
    const Z0 = await unzip(await f.arrayBuffer()), U = Z0.filter(z => /\.probe\.json$/i.test(z.name));
    if (U.length) { const out = []; for (const z of U) { try { out.push(await fromUnitFile(JSON.parse(await z.text()))); } catch (e) { } } if (!out.length) throw new Error('Keine der Einheiten im ZIP ließ sich einlesen.'); return out; } // „Alle sichern“
    const Z = Z0, h = Z.filter(z => /\.html?$/i.test(z.name)).sort((a, b) => (/index\.html?$/i.test(b.name) ? 1 : 0) - (/index\.html?$/i.test(a.name) ? 1 : 0));
    if (!h.length) throw new Error('Im ZIP-Paket ist keine HTML-Datei.');
    let err; for (const z of h) { try { d = fromHtml(await z.text()); break; } catch (e) { err = e; } } if (!d) throw err;
  } else {
    const t = await f.text();
    d = /^\s*[{[]/.test(t) ? JSON.parse(t) : fromHtml(t);
  }
  if (d?.probe === 'unterricht') return fromUnitFile(d); // mit „⤓“ gesicherte Einheit
  if (d?.form === 'papp') return PA.importMaterial(d); // Lernpfad + App (z. B. fertiger App-Lernpfad als Datei)
  if (!Array.isArray(d?.stations)) throw new Error('Keine pathfinder-Datei');
  if (!['lernpfad', 'challenge'].includes(d.form)) d.form = 'lernpfad';
  delete d.exam; return d;
}
/** JPad-Projektdatei (Format der Online-IDE, ggf. mit eingebettetem Lernpfad) → Material „JPad“ */
function jpadFromProject(p, fname = '') {
  const files = p.modules.filter(m => !m.isFolder && typeof m.name === 'string');
  if (!files.length) throw new Error('Die Projektdatei enthält keine Java-Dateien.');
  const keep = { name: String(p.name || ''), modules: files.map(m => ({ name: m.name, text: String(m.text || '') })) };
  if (typeof p.lernpfadHtml === 'string' && p.lernpfadHtml.trim()) keep.lernpfadHtml = p.lernpfadHtml;
  if (typeof p.spritesheetBase64 === 'string' && p.spritesheetBase64) keep.spritesheetBase64 = p.spritesheetBase64;
  return { form: 'jpad', title: String(p.name || fname.replace(/\.json$/i, '').replace(/^JPad-/, '') || 'JPad-Projekt').slice(0, 120), project: keep };
}
/** JPad-Lernumgebung bauen bzw. bearbeiten: JPad (Modus „autor“) mit Startcode und Lernpfad nebeneinander; der Lernpfad-Editor
    (pathfinder mit Programmier-Aufgaben) läuft in JPad. Jeder Stand – Code, Lernpfad (HTML), Titel – wird verschlüsselt gespeichert. */
/** after(id): nach dem Schließen (gespeichert) – z. B. Presi/Challenge aus der KI-Antwort anlegen und startklar in den Kurs legen (＋ Lernzeit) */
async function authorJPad(H, id, m, lernpfadDoc = null, after = null) {
  const { esc, toast } = H, A = await import('../vendor/pathfinder/core/pfapp.js');
  let t = null, saving = Promise.resolve(), dirty = !id; // neu: sofort speichern
  const save = () => { clearTimeout(t); if (!dirty) return saving; dirty = false; const snap = JSON.parse(JSON.stringify(m)); saving = saving.then(async () => { id = await saveLp(H, id, snap); }).catch(er => { dirty = true; toast('⚠ Speichern fehlgeschlagen: ' + esc(er.message), 5000); }); return saving; };
  if (!id) save();
  const files = (m.project?.modules || []).map(x => ({ name: String(x.name).replace(/\.java$/, ''), text: x.text || '' }));
  A.openApp({ app: 'jpad', url: UAPPS.jpad, mode: 'autor', task: 'a' + (id || 'neu'), title: m.title || 'JPad-Lernumgebung', files, closeLabel: '✓ Fertig – zurück zu probe', flushMs: 5000,
    extra: { project: m.project, projectKey: 'a' + Date.now(), ...(lernpfadDoc ? { lernpfadDoc } : {}) },
    onState: st => {
      m.project = { ...(m.project || {}), modules: st.files.map(f => ({ name: f.name + '.java', text: f.text })) };
      if (typeof st.lernpfadHtml === 'string') { if (st.lernpfadHtml) m.project.lernpfadHtml = st.lernpfadHtml; else delete m.project.lernpfadHtml; }
      if (st.lernpfadTitle && plain(st.lernpfadTitle)) m.title = m.project.name = plain(st.lernpfadTitle).slice(0, 120);
      dirty = true; clearTimeout(t); t = setTimeout(save, 2000);
    },
    onClose: async () => { await save(); toast(`✓ „${esc(m.title || 'JPad-Lernumgebung')}“ gespeichert`); if (after && id) { const f = after; after = null; try { await f(id); } catch (er) { toast('⚠ ' + esc(er.message), 6000); } } if (onU()) viewUnterricht(H); } });
  A.appStatus('wird automatisch gespeichert');
}
/** Material „JPad“: Projekt über einen JCode (JPad lädt es selbst), aus einer Projektdatei oder leer */
function jpadDialog(H, id, doc) {
  const { dialog, esc, toast, withBusy, pickFile } = H; let proj = doc?.project || null;
  const src0 = doc?.jcode ? 'jcode' : proj ? 'datei' : doc ? 'leer' : 'jcode';
  const d = dialog(id ? '☕ JPad-Projekt bearbeiten' : '☕ JPad-Projekt', `<label class="f">Titel<input id="jt" maxlength="120" value="${esc(doc?.title || '')}" placeholder="z. B. Schafe zählen mit Arrays"></label>
    <fieldset class="prefs"><legend>Startcode und Lernpfad</legend>
      <label class="pref"><input type="radio" name="js" value="jcode"${src0 === 'jcode' ? ' checked' : ''}><span><b>JCode</b><small>Projekt aus JPad, z. B. U67CU – mit Lernpfad, falls es einen hat</small></span></label>
      <input id="jc" maxlength="7" value="${esc(doc?.jcode || '')}" placeholder="5 Zeichen" style="max-width:160px;text-transform:uppercase;letter-spacing:.15em">
      <label class="pref"><input type="radio" name="js" value="datei"${src0 === 'datei' ? ' checked' : ''}><span><b>Projektdatei</b><small>in JPad über ⋯ → Datei sichern bzw. Export gespeichert (.json)</small></span></label>
      <div><button class="btn sm" id="jf">⤒ Datei wählen</button> <span class="help" id="jfn">${proj ? esc(`${proj.modules.length} Datei${proj.modules.length === 1 ? '' : 'en'}${proj.lernpfadHtml ? ' + Lernpfad' : ''}`) : ''}</span></div>
      <label class="pref"><input type="radio" name="js" value="leer"${src0 === 'leer' ? ' checked' : ''}><span><b>Leeres Projekt</b><small>die Schüler beginnen mit dem Hauptprogramm</small></span></label></fieldset>
    <p class="help">Gestartet wird das Projekt in einem Kurs („▶ Unterricht starten“). Die Schüler arbeiten in JPad im pathfinder; du siehst live ihren Code.</p>
    <div class="err" id="err"></div><div class="btns"><button class="btn pri" id="go">Speichern</button></div>`);
  $('#jf', d.el).onclick = () => pickFile('.json,application/json', async f => {
    try { let j = JSON.parse(await f.text()); if (Array.isArray(j)) j = j[0]; if (!j || !Array.isArray(j.modules)) throw new Error('Das ist keine JPad-Projektdatei.');
      const m = jpadFromProject(j, f.name); proj = m.project; $('#jfn', d.el).textContent = `${f.name}: ${proj.modules.length} Datei${proj.modules.length === 1 ? '' : 'en'}${proj.lernpfadHtml ? ' + Lernpfad' : ''}`;
      if (!$('#jt', d.el).value.trim()) $('#jt', d.el).value = m.title; $('[name=js][value=datei]', d.el).checked = true; $('#err', d.el).textContent = ''; }
    catch (er) { $('#err', d.el).textContent = er.message; }
  });
  $('#go', d.el).onclick = async () => {
    const src = $('[name=js]:checked', d.el).value, t = $('#jt', d.el).value.trim(), code = $('#jc', d.el).value.toUpperCase().replace(/[\s\-_.]/g, '');
    if (src === 'jcode' && !/^[2-9A-HJ-NP-Z]{5}$/.test(code)) { $('#err', d.el).textContent = 'Ein JCode hat genau 5 Zeichen (ohne 0, O, 1 und I).'; return; }
    if (src === 'datei' && !proj) { $('#err', d.el).textContent = 'Bitte eine Projektdatei wählen.'; return; }
    const m = { form: 'jpad', title: t || (src === 'jcode' ? 'JCode ' + code : proj?.name || 'JPad-Projekt'), ...(src === 'jcode' ? { jcode: code } : {}), ...(src === 'datei' ? { project: proj } : {}), meta: doc?.meta || { fach: 'Informatik' } };
    try { await withBusy('wird verschlüsselt …', () => saveLp(H, id, m)); d.close(); toast('✓ Gespeichert'); viewUnterricht(H); } catch (er) { $('#err', d.el).textContent = er.message; }
  };
}
/* ---------- Deine Apps: Leiste mit den Apps aus den eigenen Lernpaketen und angehefteten, darunter „Alle Apps“ (13.12.2026) ----------
   In der Leiste steht eine App, wenn ein Lernpaket sie nutzt (meta.apps) und sie nicht herausgenommen ist (prefs.apps_weg), oder wenn sie angeheftet ist (prefs.apps_pin).
   Antippen öffnet den Steckbrief (immer nur einer). „in 3 Lernpaketen“ filtert die Lernpaket-Liste. */
let PA_OPEN = null, PA_ALL = false;
const paUsed = () => { const n = {}; for (const x of LPL?.items || []) if (!x.meta?.arch) for (const id of x.meta?.apps || []) n[id] = (n[id] || 0) + 1; return n; };
let PAPREF = { pin: [], weg: [] };
function paInDock(a, U = paUsed()) { if (!a) return false; const { pin, weg } = PAPREF; return pin.includes(a.id) || (!!U[a.id] && !weg.includes(a.id)); }
async function paPin(H, id) {
  const a = appById(id); if (!a) return; const on = paInDock(a), U = paUsed();
  let pin = PAPREF.pin.filter(x => x !== id), weg = PAPREF.weg.filter(x => x !== id);
  if (on) { if (U[id]) weg.push(id); PA_ALL = true; } else pin.push(id); // herausgenommen: steht dann unter „Alle Apps“ (aufgeklappt, Steckbrief bleibt offen)
  PAPREF = { pin, weg }; if (H.S.user) H.S.user.prefs = { ...(H.S.user.prefs || {}), apps_pin: pin, apps_weg: weg }; drawAppList(H, { focus: id });
  try { H.S.user.prefs = (await H.api('set_prefs', { prefs: { apps_pin: pin, apps_weg: weg } })).prefs; } catch (er) { H.toast('⚠ ' + H.esc(er.message)); }
}
/** Auswahl „alle Apps“ in der Filterleiste: nur Apps, die in Lernpaketen vorkommen */
function appSelect(H) {
  const el = $('#lfP'); if (!el) return; const U = paUsed(), ids = Object.keys(U);
  if (LPF.app && !ids.includes(LPF.app)) ids.push(LPF.app);
  el.hidden = !ids.length && !LPF.app;
  const nm = id => appById(id)?.name || id;
  el.innerHTML = `<option value="">alle Apps</option>` + ids.sort((p, q) => nm(p).localeCompare(nm(q), 'de')).map(id => `<option value="${H.esc(id)}"${LPF.app === id ? ' selected' : ''}>${H.esc(nm(id))}</option>`).join('');
}
async function drawAppList(H, { focus = null } = {}) {
  const { esc } = H, el = $('#paList'); if (!el) return;
  let C; try { C = await PA.loadApps(H); } catch (er) { el.innerHTML = `<p class="err">${esc(er.message)}</p>`; return; }
  const first = !PAC; PAC = C; PAPREF = { pin: H.S.user?.prefs?.apps_pin || PAPREF.pin, weg: H.S.user?.prefs?.apps_weg || PAPREF.weg };
  if (first) { const b = $('#lpBody'); if (b && LPL) b.innerHTML = lpBody(H, LPL); } // Symbole in der Spalte „Apps“
  appSelect(H);
  const sec = $('#paSec'); if (sec) sec.hidden = !PA.anyApps(C); if (!PA.anyApps(C)) { if (sec && /apps$/.test(location.hash)) { sec.hidden = false; sec.innerHTML = '<h1>Apps</h1><p class="help">Für dich sind noch keine Apps freigegeben – das macht der Admin (Admin-Bereich → Apps).</p>'; } return; } // keine Apps freigegeben (Admin): Bereich ganz weg
  if ($('#paOwn')) $('#paOwn').hidden = !PA.canOwn(C); if ($('#paOwnHint')) $('#paOwnHint').hidden = PA.canOwn(C);
  const A = C.apps.filter(a => PA.allowed(C, a)), DR = PA.canOwn(C) ? (C.drafts || []) : [], ch = a => DR.some(x => x.kind === 'aenderung' && x.target === a.id);
  const dname = x => x.kind === 'aenderung' ? (C.apps.find(a => a.id === x.target)?.name || x.name) : x.name;
  const U = paUsed(), dock = A.filter(a => paInDock(a, U)), rest = A.filter(a => !paInDock(a, U));
  if (PA_OPEN && !A.some(a => a.id === PA_OPEN)) PA_OPEN = null;
  const nUse = n => `in ${n} Lernpaket${n === 1 ? '' : 'en'}`;
  const kindOf = a => a.own ? 'eigene App' : a.shared ? 'geteilt von ' + a.from : a.kind === 'jpad' ? 'App' : 'probe-App';
  const meta = a => [a.fach, a.jg ? `Jgst. ${a.jg}` : ''].filter(Boolean).join(' · ');
  const sym = (a, cls = '') => `<span class="pa-sym${cls}" aria-hidden="true">${esc(a.icon || '🧩')}</span>`;
  const btns = a => a.ready === false ? '<span class="chip">in Vorbereitung</span>'
    : `${ch(a) ? '<span class="chip warn" title="Mit „✎ Bearbeiten“ geht es weiter; bis zum Speichern gilt die bisherige Fassung">✎ Änderung in Bearbeitung</span>' : ''}<button class="btn sm" data-pa="demo" data-app="${esc(a.id)}" title="Die App mit einem kleinen Lernpfad ausprobieren, der zeigt, was sie kann (nichts wird gespeichert)">▶ Demo</button>${a.kind !== 'jpad' ? `<button class="btn sm pri" data-pa="build" data-app="${esc(a.id)}" title="Lernpfad oder Challenge mit dieser App – die App ist im KI-Dialog schon gewählt">＋ Lernpaket mit dieser App</button>` : ''}${((a.kind === 'html' || a.own || a.file) && !a.shared) || a.appAdmin ? `<button class="btn sm" data-pa="edit" data-app="${esc(a.id)}" title="${a.own ? 'App anpassen' : a.appAdmin ? 'Als App-Admin für alle ändern, mit denen die App geteilt ist' : a.builtin && C.admin ? 'Admin: die App für alle Lehrkräfte ändern (oder eine eigene Kopie)' : 'Als eigene Kopie anpassen'}">✎ Bearbeiten</button>${a.editedBy ? `<span class="chip" title="Ein App-Admin hat die App geändert – deine vorige Fassung steht unter „✎ Bearbeiten → Versionen“">✎ geändert von ${esc(a.editedBy)}</span>` : ''}${a.builtin && C.admin && a.newBase ? '<span class="chip warn" title="Mitgeliefert wurde eine neue Fassung – unter „✎ Bearbeiten“ übernehmen oder deine behalten">🆕 neue Original-Fassung</span>' : ''}` : ''}${a.builtin && C.admin && !a.url && a.html ? `<button class="btn sm" data-pa="dl" data-app="${esc(a.id)}" title="Admin: die App als HTML-Datei herunterladen (mit Steckbrief, in der für alle geltenden Fassung)">⇩ Als Datei</button>` : ''}${a.shared ? `<button class="btn sm" data-pa="kopie" data-app="${esc(a.id)}" title="Eine eigene Kopie anlegen, die du bearbeiten kannst – Änderungen der Besitzerin kommen dort nicht mehr an">${ic('copy')} Als eigene App kopieren</button>` : ''}${a.own ? `<button class="btn sm" data-pa="share" data-app="${esc(a.id)}" title="Die App Kolleg:innen zum Nutzen freigeben (sie können sie nicht bearbeiten)">📤 Teilen</button><button class="btn sm ghost danger" data-pa="del" data-app="${esc(a.id)}" title="App löschen" aria-label="App löschen">🗑</button>` : ''}`;
  const det = a => { const n = U[a.id] || 0, inD = paInDock(a, U);
    return `<div class="pa-det" role="region" aria-label="Steckbrief ${esc(a.name)}">${sym(a, ' lg')}<div class="pa-det-t"><div class="pa-det-k"><b>${esc(a.name)}</b><span class="help">${esc(kindOf(a))}${meta(a) ? ' · ' + esc(meta(a)) : ''}</span></div>
      ${a.beschreibung ? `<p class="help">${esc(a.beschreibung)}</p>` : ''}${n ? `<button type="button" class="linkbtn" data-pafilt="${esc(a.id)}">${nUse(n)} – in der Liste zeigen ↑</button>` : ''}</div>
      <div class="pa-det-b">${btns(a)}<button class="btn sm" data-papin="${esc(a.id)}" title="${inD ? 'Aus der Leiste nehmen – die App bleibt unter „Alle Apps“' : 'In die Leiste „Deine Apps“ holen'}">${inD ? 'Aus der Leiste nehmen' : 'In die Leiste'}</button>${a.shared ? `<button class="btn sm ghost" data-pa="hide" data-app="${esc(a.id)}" title="Diese geteilte App ausblenden" aria-label="Geteilte App ausblenden">✕</button>` : ''}${a.beispiel ? `<button class="btn sm ghost" data-pa="aus" data-app="${esc(a.id)}" title="Beispiel-App ganz ausblenden (zurückholen: Nutzermenü → Beispiel-Apps einblenden)" aria-label="Beispiel-App ausblenden">✕</button>` : ''}</div></div>`; };
  const mini = a => `${a.ready === false ? ' <span class="chip pa-mini">in Vorbereitung</span>' : ''}${ch(a) ? ' <span class="chip warn pa-mini" title="Änderung in Bearbeitung">✎</span>' : ''}${a.builtin && C.admin && a.newBase ? ' <span class="chip warn pa-mini" title="Neue Original-Fassung">neu</span>' : ''}`;
  const openIn = list => PA_OPEN && list.some(a => a.id === PA_OPEN) ? det(list.find(a => a.id === PA_OPEN)) : '';
  const drafts = DR.filter(x => x.kind === 'neu' || !C.apps.some(a => a.id === x.target));
  el.innerHTML = `${drafts.length ? `<div class="tiles pa-drafts">${drafts.map(x => `<div class="tile pa-t pa-draft"><span class="k">🚧 eigene App · Entwurf vom ${new Date(x.at || Date.now()).toLocaleDateString('de-DE')}</span><span class="t">${esc(dname(x))}</span>
    <span class="m">${esc(String(x.beschreibung || '').slice(0, 160))}</span><span class="s"><span class="chip warn">In Bearbeitung</span><button class="btn sm pri" data-pad="go" data-id="${x.lpid}" title="Den Dialog ausgefüllt wieder öffnen – dann die Antwort der KI einfügen">Weiter bauen</button><button class="btn sm ghost danger" data-pad="del" data-id="${x.lpid}" title="Entwurf löschen">🗑 Entwurf löschen</button></span></div>`).join('')}</div>` : ''}
    ${dock.length ? `<div class="pa-dock">${dock.map(a => { const n = U[a.id] || 0; return `<button type="button" class="pa-ic${PA_OPEN === a.id ? ' open' : ''}" data-pat="${esc(a.id)}" aria-expanded="${PA_OPEN === a.id}" aria-label="${esc(a.name)}, ${n ? nUse(n) : 'angeheftet'}">${sym(a)}<span class="pa-n">${esc(a.name)}</span><span class="pa-u">${n ? `in ${n} Paket${n === 1 ? '' : 'en'}` : 'angeheftet'}${mini(a)}</span></button>`; }).join('')}</div>`
      : `<p class="help">Noch keine App in deinen Lernpaketen. Unter „Alle Apps“ kannst du jede App ausprobieren (▶ Demo) und in die Leiste holen.</p>`}
    ${openIn(dock)}
    ${rest.length ? `<div class="bar pa-allbar"><button type="button" class="btn sm" data-paall aria-expanded="${PA_ALL}">${PA_ALL ? 'Alle Apps zuklappen' : `Alle Apps (${rest.length}) ›`}</button></div>` : ''}
    ${PA_ALL && rest.length ? `<div class="pa-grid">${rest.map(a => `<button type="button" class="pa-gi${PA_OPEN === a.id ? ' open' : ''}" data-pat="${esc(a.id)}" aria-expanded="${PA_OPEN === a.id}">${sym(a, ' sm')}<span class="pa-gi-t"><b>${esc(a.name)}</b><span class="help">${esc(meta(a) || kindOf(a))}${mini(a)}</span></span></button>`).join('')}</div>${openIn(rest)}` : ''}`;
  if (focus) el.querySelector(`[data-pat="${CSS.escape(focus)}"]`)?.focus({ preventScroll: true });
  const ownNew = () => PA.ownAppDialog(H, { faecher: C.faecher, save: (d, id) => saveLp(H, id || null, d), drafts: draftApi(H), onDone: () => drawAppList(H) });
  if ($('#paOwn')) $('#paOwn').onclick = () => { // offener Entwurf: lieber fortsetzen als einen zweiten anlegen
    const open = DR.filter(x => x.kind === 'neu'); if (!open.length) return ownNew();
    const d = H.dialog('＋ Eigene probe-App', `<p>Du hast noch ${open.length === 1 ? `einen Entwurf: <b>${esc(dname(open[0]))}</b>` : `${open.length} Entwürfe`}. Wartest du dort auf die Antwort der KI, setze ihn fort – dann musst du nichts neu eingeben.</p>
      <div class="btns">${open.length === 1 ? `<button class="btn pri" data-o="weiter">Entwurf fortsetzen</button>` : ''}<button class="btn" data-o="neu">Neue App beginnen</button></div>`);
    d.el.onclick = ev => { const o = ev.target.closest('[data-o]')?.dataset.o; if (!o) return; d.close(); if (o === 'neu') ownNew(); else draftAction(H, 'go', open[0].lpid); }; };
}
/** ältere Lernpakete ohne meta.apps: einmal öffnen und die App-Kennungen nachtragen (im Hintergrund, eins nach dem anderen) */
const BF = new Set();
async function backfillApps(H, L) {
  const todo = L.items.filter(x => !Array.isArray(x.meta?.apps) && !['app', 'html'].includes(x.form) && !BF.has(x.id)); if (!todo.length) return;
  let changed = false;
  for (const x of todo) { BF.add(x.id);
    try { const { item } = await H.api('lp_get', { id: x.id }), d = await H.K.open(H.S.priv, item.doc_enc), apps = appIdsOf(d);
      await H.api('lp_apps', { id: x.id, apps }); x.meta = { ...(x.meta || {}), apps }; if (apps.length) changed = true; } catch (e) { }
    if (LPL !== L) return; } // Ansicht gewechselt
  if (changed) { const b = $('#lpBody'); if (b) b.innerHTML = lpBody(H, L); drawAppList(H); }
}
/** Entwürfe von Apps (neu oder Änderung): verschlüsselt in den eigenen Lernpfaden (form 'app', nur ohne Steckbrief-HTML) */
const draftApi = H => ({ save: (id, d) => saveLp(H, id, d), del: id => H.api('lp_del', { id }) });
async function draftAction(H, what, id) {
  const C = await PA.loadApps(H), x = (C.drafts || []).find(y => y.lpid === id); if (!x) return drawAppList(H);
  if (what === 'del') { if (!confirm(`Entwurf „${x.name}“ löschen?`)) return; await H.api('lp_del', { id }); PA.dropCache(); return drawAppList(H); }
  if (x.kind === 'neu') return PA.ownAppDialog(H, { faecher: C.faecher, save: (d, i) => saveLp(H, i || null, d), drafts: draftApi(H), draft: x, onDone: () => drawAppList(H) });
  if (!C.apps.some(a => a.id === x.target)) { H.toast('Die App zu diesem Entwurf gibt es nicht mehr – lösche den Entwurf.', 5000); return; }
  return appAction(H, 'edit', x.target); // Änderung einer App: ✎ Bearbeiten öffnet den Entwurf
}
/** „＋ Lernpaket ▾“: einfacher Lernpfad bzw. Challenge, darunter je nutzbarer App „…-Lernpfad“ und „…-Challenge“ */
async function newMenu(H, btn) {
  const { esc } = H; document.querySelector('.u-menu')?.remove();
  let C = { apps: [] }; try { C = await PA.loadApps(H); } catch (e) { }
  // probe-Apps wählt man im KI-Dialog (Reiter 2, auch „App dauerhaft einblenden“) oder im Editor; eigene Menüeinträge nur noch für JPad (eigene Lernumgebung)
  const A = C.apps.filter(a => a.ready !== false && a.kind === 'jpad' && PA.allowed(C, a)), anyApp = C.apps.some(a => a.ready !== false && a.kind !== 'pfapp' && a.kind !== 'jpad' && PA.allowed(C, a));
  const m = document.createElement('div'); m.className = 'u-menu'; m.setAttribute('role', 'menu');
  m.innerHTML = `<button role="menuitem" data-nu="lernpfad">＋ Lernpfad</button><button role="menuitem" data-nu="challenge">＋ Challenge</button>
    ${anyApp ? '<div class="u-menu-h" style="text-transform:none;font-weight:400">Apps wählst du beim Erstellen mit KI (Schritt „Aufgaben“) oder in der Demo einer App.</div>' : ''}
    ${A.length ? `<div class="u-menu-h">JPad</div>${A.map(a => `<button role="menuitem" data-nu="lernpfad" data-app="${esc(a.id)}">＋ ${esc(a.name)}-Lernpfad <span class="u-menu-i">${esc(a.icon || '')}</span></button><button role="menuitem" data-nu="challenge" data-app="${esc(a.id)}">＋ ${esc(a.name)}-Challenge <span class="u-menu-i">${esc(a.icon || '')}</span></button>`).join('')}` : ''}`;
  document.body.appendChild(m);
  const r = btn.getBoundingClientRect(); m.style.top = (r.bottom + scrollY + 6) + 'px'; m.style.left = Math.max(8, Math.min(r.right + scrollX - m.offsetWidth, innerWidth - m.offsetWidth - 8)) + 'px';
  const off = ev => { if (!m.contains(ev.target)) { m.remove(); removeEventListener('click', off, true); } };
  setTimeout(() => addEventListener('click', off, true), 0);
  m.onclick = ev => {
    const b = ev.target.closest('[data-nu]'); if (!b) return; m.remove(); removeEventListener('click', off, true);
    const art = b.dataset.nu, app = b.dataset.app;
    if (!app) return editLp(H, null, null, { art });
    if (app === 'jpad') return jpadNew(H, art);
    appAction(H, 'new', app, art);
  };
}
/** JPad-Lernpfad bzw. -Challenge: mit KI (Lernpfad und Startcode) oder als JPad-Projekt (JCode, Projektdatei, leer) */
function jpadNew(H, art) {
  const ch = art === 'challenge', d = H.dialog(`☕ JPad-${ch ? 'Challenge' : 'Lernpfad'}`, `<p class="help">In JPad stehen ${ch ? 'die Challenge' : 'der Lernpfad'} und der Code-Editor nebeneinander; Programmier-Aufgaben prüft JPad nach dem Programmlauf selbst.</p>
    <div class="stack" style="gap:10px">
      <button class="btn pri" data-j="ki">✨ Mit KI erstellen</button><p class="help" style="margin:-4px 0 6px">Fach Informatik und JPad sind schon gewählt – die KI kennt die Java-Regeln von JPad.</p>
      <button class="btn" data-j="proj">☕ Aus JCode, Projektdatei oder leer</button><p class="help" style="margin:-4px 0 0">Ein JPad-Projekt als Material – ${ch ? 'die Aufgaben schreibst du' : 'den Lernpfad baust du'} danach in JPad.</p>
    </div>`);
  d.el.onclick = ev => { const j = ev.target.closest('[data-j]')?.dataset.j; if (!j) return; d.close();
    if (j === 'ki') editLp(H, null, null, { art, ki: { art, proj: 'jpad', fach: 'Informatik' } }); else jpadDialog(H, null, null); };
}
/** Lernpfade der Lehrkraft, die mit dieser App gebaut sind (zum Umstellen auf eine neue Fassung) */
async function appLernpfade(H, appId) {
  const L = await H.api('lp_list'), out = [];
  for (const x of (L.items || []).filter(x => x.form === 'papp')) {
    try { const { item } = await H.api('lp_get', { id: x.id }), d = await H.K.open(H.S.priv, item.doc_enc); if (d.app?.id === appId) out.push({ id: x.id, title: plain(d.title) || x.title, doc: d }); } catch (e) { }
  }
  return out;
}
async function appAction(H, what, appId, art = 'lernpfad') {
  const { esc, toast } = H;
  const C = await PA.loadApps(H), a = C.apps.find(x => x.id === appId); if (!a) return;
  if (what === 'share') return shareLp(H, a.lpid, { app: true });
  if (what === 'kopie') { // geteilte App als eigene App: bearbeitbar, bekommt aber keine Änderungen der Besitzerin mehr
    if (!confirm(`„${a.name}“ als eigene App kopieren?\n\nDie Kopie kannst du bearbeiten. Änderungen von ${a.from || 'der Besitzerin'} kommen bei ihr nicht mehr an – die geteilte App bleibt daneben bestehen.`)) return;
    try { const nm = `${a.name} (Kopie)`, html = PA.renameApp(a.html, nm); await H.api('lp_save', { id: 0, title: nm, form: 'app', meta: a.fach ? { fach: String(a.fach).split(',')[0].trim() } : {}, doc_enc: await H.K.seal(H.S.keys.pub_key, { form: 'app', title: nm, html, meta: a.fach ? { fach: String(a.fach).split(',')[0].trim() } : {} }) }); }
    catch (er) { toast('⚠ ' + esc(er.message), 6000); return; }
    PA.dropCache(); toast(`✓ „${esc(a.name)} (Kopie)“ steht jetzt unter deinen Apps`); return drawAppList(H);
  }
  if (what === 'dl') { // Admin: eingebaute App als HTML-Datei (die für alle geltende Fassung)
    try { const html = await PA.fullHtml(a.html), name = fileSafe(a.name || a.id) + '.html'; dlFile(new Blob([html], { type: 'text/html' }), name); toast('⤓ ' + esc(name) + ' gespeichert'); } catch (er) { toast('⚠ ' + esc(er.message), 6000); } return;
  }
  if (what === 'build') return appBuildDialog(H, a, C);
  if (what === 'aus') { // Beispiel-App ausblenden – fürs ganze Konto
    if (!confirm(`Beispiel-App „${a.name}“ ausblenden? Zurückholen kannst du sie im Nutzermenü mit „Beispiel-Apps einblenden“. Lernpfade damit funktionieren weiter.`)) return;
    try { H.S.user.prefs = (await H.api('set_prefs', { prefs: { apps_aus: [...(H.S.user.prefs?.apps_aus || []), a.id] } })).prefs; } catch (er) { toast('⚠ ' + esc(er.message)); return; }
    PA.dropCache(); toast('Ausgeblendet – im Nutzermenü holst du Beispiel-Apps wieder zurück.'); return drawAppList(H);
  }
  if (what === 'hide') { if (!confirm(`„${a.name}“ ausblenden? Lernpfade, die du damit gebaut hast, funktionieren weiter.`)) return; await H.api('lps_state', { id: a.sid, state: 'ausgeblendet' }); PA.dropCache(); return drawAppList(H); }
  if (what === 'edit' && a.builtin && C.admin && a.kind === 'html' && !a.ownCopy) // Admin: eingebaute App für alle ändern (oder doch eine eigene Kopie)
    return PA.editAppDialog(H, a, { faecher: C.faecher, onDone: () => drawAppList(H), global: {
      versions: async () => (await H.api('adm_papp_versions', { app: a.id })).items,
      save: p => H.api('adm_papp_override', { app: a.id, kind: a.url ? 'url' : 'file', ...p }),
      act: p => H.api('adm_papp_override', { app: a.id, ...p }),
      ownCopy: () => PA.editAppDialog(H, a, { faecher: C.faecher, onDone: () => drawAppList(H), save: (id, d) => saveLp(H, id, d) }) } });
  if (what === 'edit' && a.appAdmin) // App-Admin einer geteilten App: ändert sie für alle Empfänger (und die Besitzerin)
    return PA.editAppDialog(H, a, { faecher: C.faecher, onDone: () => drawAppList(H), load: async () => ({ id: a.appLp, doc: a.appDoc }), lernpfade: id => appLernpfade(H, id), saveLernpfad: (id, d) => saveLp(H, id, d),
      save: async (id, d) => { const dd = { ...d }; delete dd.versions; await H.api('lps_admin_update', { lp_id: a.appLp, title: plain(d.title), doc_enc: await H.K.sealExamDoc(a.appKey, dd) }); return id; } });
  if (what === 'edit') return PA.editAppDialog(H, a, { faecher: C.faecher, drafts: draftApi(H), draft: (C.drafts || []).find(x => x.kind === 'aenderung' && x.target === a.id) || null,
    load: async () => { const { item } = await H.api('lp_get', { id: a.lpid }); return { id: a.lpid, doc: await H.K.open(H.S.priv, item.doc_enc) }; },
    save: async (id, d) => { const r = await saveLp(H, id, d); if (id) await updateAppShares(H, id, d); return r; }, lernpfade: id => appLernpfade(H, id), saveLernpfad: (id, d) => saveLp(H, id, d), onDone: () => drawAppList(H) });
  if (what === 'demo') { if (a.kind === 'jpad') { if (UAPPS.jpad) window.open(UAPPS.jpad, '_blank'); else toast('JPad ist hier nicht eingerichtet.'); return; } return PA.demoPapp(H, a, { onBuild: () => appBuildDialog(H, a, C) }); }
  if (what === 'del') { if (!confirm(`App „${a.name}“ löschen? Schon gebaute Lernpfade mit dieser App behalten ihre Kopie.`)) return; await H.api('lp_del', { id: a.lpid }); PA.dropCache(); drawAppList(H); return; }
  if (what === 'new') { // App-Lernpfad bzw. -Challenge: mit KI (Art und Fach vorgewählt) oder selbst (Gerüst aus den Ereignissen der App)
    const ch = art === 'challenge', L = String(a.fach || '').split(',').map(s => s.trim()).filter(Boolean);
    const fach = L.find(f => C.meine.some(m => m.toLowerCase() === f.toLowerCase())) || L[0] || '';
    const demoOk = !ch && !!(a.m?.lernpfad || a.m?.lernpfadText);
    const d = H.dialog(`${esc(a.icon || '🧩')} ${esc(a.name)}-${ch ? 'Challenge' : 'Lernpfad'}`, `<p class="help">Links läuft die App, rechts ${ch ? 'die Challenge' : 'der Lernpfad'}. <b>App-Aufgaben</b> sind gelöst, sobald die App das passende Ereignis meldet oder ihre Prüfung erfüllt ist. ${ch ? 'Eine Challenge trainiert Bekanntes in drei Schwierigkeitsstufen.' : 'Ein Lernpfad führt ein neues Thema Schritt für Schritt ein.'}</p>
      <div class="stack" style="gap:10px">
        <button class="btn pri" data-st="ki">✨ Mit KI erstellen</button><p class="help" style="margin:-4px 0 6px">Der KI-Dialog kennt die App, ihre Ereignisse und Regeln${fach ? ` – Fach „${esc(fach)}“ ist schon gewählt` : ''}.</p>
        <button class="btn" data-st="leer">＋ Selbst bauen</button><p class="help" style="margin:-4px 0 ${demoOk ? '6px' : '0'}">Ein Gerüst mit einigen App-Aufgaben; weitere über „＋ Baustein → App-Aufgabe“.</p>
        ${demoOk ? '<button class="btn" data-st="demo">Demo-Lernpfad übernehmen</button><p class="help" style="margin:-4px 0 0">Der kleine Lernpfad, der die App vorstellt – als eigener App-Lernpfad zum Anpassen.</p>' : ''}
      </div>`);
    d.el.onclick = async ev => {
      const st = ev.target.closest('[data-st]')?.dataset.st; if (!st) return; d.close();
      if (st === 'demo') { let doc = null; try { doc = await PA.builtinLernpfad(a); } catch (e) { }
        if (!doc) { toast('Diese App bringt keinen lesbaren Demo-Lernpfad mit.', 5000); return; }
        doc.id = Math.random().toString(36).slice(2, 10) + Math.random().toString(36).slice(2, 6); doc.form = 'lernpfad'; // eigene Kennung: Fortschritt nicht mit der Demo teilen
        authorApp(H, null, PA.material(a, doc)); return; }
      if (st === 'ki') authorApp(H, null, PA.material(a, null), { art, ...(fach ? { fach } : {}) });
      else { const sk = skeletonDoc(a); sk.form = ch ? 'challenge' : 'lernpfad'; authorApp(H, null, PA.material(a, sk)); }
    };
  }
}
/** Aus der Demo einer App: Demo als Lernpfad übernehmen, oder neuer Lernpfad bzw. neue Challenge mit der App (KI-Dialog, App schon gewählt) */
function appBuildDialog(H, a, C) {
  const { esc, toast } = H, L = String(a.fach || '').split(',').map(s => s.trim()).filter(Boolean);
  const fach = L.find(f => C.meine.some(m => m.toLowerCase() === f.toLowerCase())) || L[0] || '';
  const demoOk = !!(a.m?.lernpfad || a.m?.lernpfadText);
  const d = H.dialog(`Lernpfad oder Challenge mit „${esc(a.name)}“`, `<div class="stack" style="gap:10px">
      ${demoOk ? `<button class="btn pri" data-st="demo">Diese Demo als Lernpfad anlegen</button><p class="help" style="margin:-4px 0 6px">Damit lernen die Schüler die App kennen. Die App ist dabei dauerhaft eingeblendet; Bausteine kannst du entfernen oder ergänzen. Der Lernpfad erscheint unter deinen Lernpfaden als „Demo ${esc(a.name)}“.</p>` : ''}
      <button class="btn${demoOk ? '' : ' pri'}" data-st="lernpfad">Neuer Lernpfad mit dieser App</button><p class="help" style="margin:-4px 0 6px">Der KI-Dialog öffnet sich mit „${esc(a.name)}“ schon gewählt${fach ? ` und Fach „${esc(fach)}“` : ''}. Dort entscheidest du, ob die App dauerhaft eingeblendet ist oder sich nur bei einzelnen Aufgaben öffnet.</p>
      <button class="btn" data-st="challenge">Neue Challenge mit dieser App</button><p class="help" style="margin:-4px 0 0">Übungsaufgaben mit der App – ebenfalls über den KI-Dialog, die App ist schon gewählt.</p>
    </div>`);
  d.el.onclick = async ev => {
    const st = ev.target.closest('[data-st]')?.dataset.st; if (!st) return; d.close();
    if (st !== 'demo') return editLp(H, null, null, { art: st, ki: { art: st, projs: [a.id], ...(fach ? { fach } : {}) } });
    let doc = null; try { doc = await PA.builtinLernpfad(a); } catch (e) { }
    if (!doc) { toast('Diese App bringt keinen lesbaren Demo-Lernpfad mit.', 5000); return; }
    doc.id = Math.random().toString(36).slice(2, 10) + Math.random().toString(36).slice(2, 6); doc.form = 'lernpfad'; // eigene Kennung: Fortschritt nicht mit der Demo teilen
    doc.title = esc('Demo ' + a.name);
    const mat = PA.material(a, doc); mat.title = 'Demo ' + a.name;
    try { const id = await saveLp(H, null, mat); PULSE.add(id); await viewUnterricht(H);
      document.querySelector(`[data-lp="${id}"]`)?.scrollIntoView({ block: 'center', behavior: 'smooth' });
      toast(`„Demo ${esc(a.name)}“ liegt jetzt bei deinen Lernpaketen.`); } catch (er) { toast('⚠ ' + esc(er.message), 5000); }
  };
}
/** Gerüst eines Lernpfads zu einer App: eine Station mit einer App-Aufgabe je Ereignis (höchstens 3) */
function skeletonDoc(a) {
  const id = () => Math.random().toString(36).slice(2, 10), ev = (a.m?.events || []).slice(0, 3);
  return { v: 2, id: id(), form: 'lernpfad', design: { pal: 0, font: 'pixel', shape: 'eckig', hero: 'logo', heroImg: '', ...(PA.themeDesign(a.m?.theme) || {}) }, kicker: a.fach ? String(a.fach).split(',')[0] : '', title: a.name, subtitle: a.beschreibung || '', goals: [], rank: '', anim: {}, typeLines: [],
    stations: [{ id: id(), title: 'Los geht\'s', sub: a.name, check: false, blocks: [{ id: id(), type: 'text', html: `Links siehst du die App <b>${a.name}</b>.` }, ...ev.map(e => ({ id: id(), type: 'apptask', title: e.text || e.name, html: '', event: e.name, count: 1, xp: 10, tips: [], solution: '', solHide: true, img: '' }))] }],
    cert: { on: true, need: 'immer', pct: 80, text: 'hat den Lernpfad mit folgendem Ergebnis bearbeitet:', show: { zeit: true, tipps: true, quiz: true, xp: true } } };
}
function authorApp(H, id, mat, ki = false) {
  PA.authorPapp(H, { id, mat, ki, save: (i, m) => saveLp(H, i, m), onDone: () => { if (onU()) viewUnterricht(H); },
    // ⚙ „App dauerhaft einblenden“ abgewählt: normaler Lernpfad, die App-Aufgaben öffnen die App nur bis „Erledigt“
    unfix: async (i, d) => { const doc = PA.unfixDoc(mat, d); await saveLp(H, i, doc); editLp(H, i, doc); } });
}
/** normaler Lernpfad → Lernpfad mit dauerhaft eingeblendeter App (Material „papp“); die App aus doc.apps oder der App-Liste */
async function fixApp(H, appId, d) {
  const C = await PA.loadApps(H), a = C.apps.find(x => x.id === appId && x.html) || (d.apps?.[appId]?.html ? { id: appId, name: d.apps[appId].name, m: d.apps[appId].m, html: d.apps[appId].html } : null);
  if (!a) { H.toast('Die App zu diesem Lernpfad gibt es nicht mehr.', 5000); return null; }
  const lp = JSON.parse(JSON.stringify(d)); delete lp.apps; // appSide bleibt: die Seite der dauerhaft eingeblendeten App
  lp.stations.forEach(s => s.blocks.forEach(b => { if (b.type === 'apptask') delete b.app; }));
  return PA.material(a, lp);
}
async function saveLp(H, id, d) {
  if (!d.draft && !['papp', 'jpad', 'html', 'app'].includes(d.form)) await PA.pinApps(H, d).catch(e => console.warn('Apps festhalten:', e)); // Lernpaket hält die Fassung seiner Apps fest
  const meta = d.form === 'app' ? (d.meta || {}) : { ...(d.meta || {}), apps: appIdsOf(d) }; // Apps des Pakets für Leiste und Filter (eigene App-Entwürfe: keine)
  return (await H.api('lp_save', { id: id || 0, title: plain(d.title), form: ['challenge', 'jpad', 'papp', 'app', 'html'].includes(d.form) ? d.form : 'lernpfad', meta, doc_enc: await H.K.seal(H.S.keys.pub_key, d) })).id;
}
/* ---------- fremde HTML-Seiten (fremd.js): einlesen, konvertieren ---------- */
function htmlUpload(H, name, text) {
  FR.uploadDialog(H, name, text, { save: d => saveLp(H, null, d), onSaved: async id => { PULSE.add(id); await viewUnterricht(H); document.querySelector(`[data-lp="${id}"]`)?.scrollIntoView({ block: 'center', behavior: 'smooth' }); }, convert: id => htmlConvert(H, id) });
}
/** „Konvertieren“ bzw. „Antwort einsetzen“: in einen Lernpfad (Import-Dialog von pathfinder) oder nur anbinden; die offene Umwandlung steht in doc.conv */
async function htmlConvert(H, id) {
  const { api, esc, toast, S, K } = H;
  let d; try { const { item } = await api('lp_get', { id }); d = await K.open(S.priv, item.doc_enc); } catch (er) { return toast('⚠ ' + esc(er.message)); }
  const refresh = () => { if (onU()) viewUnterricht(H); };
  FR.convertDialog(H, id, d, { save: (i, x) => saveLp(H, i, x), onDone: refresh,
    toLernpfad: conv => {
      const file = new File([FR.slimHtml(d.app?.html || '').html], // eingebettete Bibliotheken und große Bilder braucht die KI nicht
         /\.html?$/i.test(d.fremd?.name || '') ? d.fremd.name : 'seite.html', { type: 'text/html' });
      const preset = { file, fixed: true, art: conv?.art || 'lernpfad', fach: conv?.fach ?? d.meta?.fach ?? '', jg: conv?.jg ?? d.meta?.jg ?? '', extra: conv?.extra || '', ...(conv ? { step: 3 } : {}) };
      editLp(H, null, null, { art: preset.art, imp: { preset,
        started: async x => { d.conv = { kind: 'lp', at: Date.now(), art: x.art, fach: x.fach, jg: x.jg, extra: x.extra }; d.meta = { ...(d.meta || {}), conv: 'lp' };
          try { await saveLp(H, id, d); } catch (er) { toast('⚠ ' + esc(er.message)); } },
        done: async () => { delete d.conv; if (d.meta) delete d.meta.conv; try { await saveLp(H, id, d); } catch (er) { } } } });
    } });
}
const blankDoc = d => !plain(d?.title) && !(d?.stations || []).some(s => plain(s.title) || (s.blocks || []).some(b => b.type !== 'text' || plain(b.html)));
let KIAPPS = []; // Apps für den KI-Dialog (Schritt 2), vor dem Öffnen des Editors geladen
/** HTML einer App (Vorschau im Editor: App-Aufgaben öffnen ihre App neben dem Lernpfad) */
const appHtmlFor = H => async id => { const C = await PA.loadApps(H), a = C.apps.find(x => x.id === id); return a ? (a.html || '') : ''; };
/* ---------- ＋ in der Kursleiste (Übersicht): neues Lernpaket mit „Bisher in diesem Kurs“, danach startklar im Kurs ---------- */
/** die letzten Lernzeiten eines Kurses als Stichpunkte für die KI – nur Inhalte der Lernpakete (Titel, Themengebiet, Stationen, Merksätze), nichts von den Kindern */
async function courseVerlauf(H, P, n = 5, only = null) {
  const T = await import('../vendor/pathfinder/core/pftext.js'), key = await classKey(H, P);
  const CG = OVM.courseGroups(P.units, P.lz), G = [...(CG.lz ? [CG.lz] : []), ...CG.past].sort((a, b) => b.t - a.t);
  const lpc = u => u.form === 'lernpfad' || u.form === 'challenge', out = [];
  for (const g of G.filter(g => g.units.some(lpc) && (!only || g.units.some(u => only.has(u.id)))).slice(0, n)) {
    const parts = await Promise.all(g.units.filter(lpc).map(async u => { try { const d = await H.K.openExamDoc(key, (await H.api('ut_unit', { unit: u.id, op: 'doc' })).doc_enc);
      return { u, d, r: T.recapOf(d) }; } catch (e) { return { u, d: null, r: `„${plain(u.title) || 'ohne Titel'}“` }; } }));
    const gebiet = parts.map(x => String(x.d?.meta?.lbt || '').replace(/^[\d.]+\s+/, '')).find(Boolean) || '';
    const dl = new Date(g.t * 1000).toLocaleDateString('de-DE', { weekday: 'short', day: 'numeric', month: 'numeric' });
    const lines = parts.map(x => `  - ${+x.u.after_id ? 'Challenge für Schnellere' : x.u.form === 'challenge' ? 'Challenge' : 'Lernpfad'} ${x.r.replace(/\n/g, '\n    ')}`);
    if (!out.lb) out.lb = parts.map(x => x.d?.meta?.lb).find(Boolean) || ''; // Lernbereich der jüngsten Lernzeit: im KI-Dialog vorbelegt
    out.push({ id: g.key, d: dl, title: [...new Set(parts.map(x => plain(x.u.title) || 'ohne Titel'))].join(' + '), text: `${dl}${gebiet ? ` · Themengebiet „${gebiet}“` : ''}:\n${lines.join('\n')}`.slice(0, 1400) });
  }
  return out;
}
/** Prüfungsstoff: die gehaltenen Lernzeiten der geprüften Lernbereiche (Einheiten uids), für den KI-Dialog einer Prüfung – nur Inhalte, nichts von den Kindern */
export async function examVerlauf(H, cid, uids) {
  if (!uids?.length) return null; const P = await makeCourse(H, cid), L = await courseVerlauf(H, P, 14, new Set(uids));
  return { kurs: `${P.c.name}${P.c.fach ? ' ' + P.c.fach : ''}`, items: [...L] };
}
/** ＋ Lernzeit (Zeitstrahl und Kursansicht, derselbe Dialog): neu mit KI, aus den Lernpaketen oder selbst – danach liegt sie startklar im Kurs */
const LPOK = x => x.form !== 'app' && !x.meta?.ki && !x.meta?.leer; // Lernpakete, die sich in einen Kurs legen lassen (keine Entwürfe)
async function lzNew(H, P) {
  const { esc, dialog } = H, k = `${P.c.name}${P.c.fach ? ' ' + P.c.fach : ''}`;
  let n = 0; try { n = (await H.api('lp_list')).items.filter(LPOK).length; } catch (e) { }
  const o = (w, icon, t, sub, off = false) => `<button type="button" class="lzn-o" data-lzn="${w}"${off ? ' disabled' : ''}><span class="lzn-ic">${ic(icon)}</span><span><b>${t}</b><small>${sub}</small></span></button>`;
  const d = dialog(`Neue Lernzeit · ${esc(k)}`, `<div class="lzn">${o('ki', 'bolt', 'Neu mit KI', `Presi, Lernpfad und Challenge für Schnellere – die KI knüpft an die letzten Lernzeiten in ${esc(k)} an`)}
    ${o('lp', 'box', 'Aus meinen Lernpaketen', n ? `${n} ${n === 1 ? 'Lernpaket' : 'Lernpakete'} – passende zuerst; mit Dauer, Challenge für Schnellere, Zielgruppe und Termin` : 'Noch keine Lernpakete – erstelle eins neu', !n)}
    ${o('self', 'edit', 'Selbst erstellen', 'Leerer Lernpfad im Editor')}</div>
    <p class="help">Danach liegt die Lernzeit startklar im Kurs. Die Kinder sehen sie erst, wenn du sie an der Karte mit „▶ Starten“ losschickst.</p>`);
  d.el.addEventListener('click', ev => { const b = ev.target.closest('[data-lzn]'); if (!b || b.disabled) return; d.close();
    const w = b.dataset.lzn; if (w === 'ki') newFromCourse(H, P); else if (w === 'lp') startDialog(H, P); else editLp(H, null, null, { art: 'lernpfad', kurs: { P } }); });
}
/** „In Kurs legen …“ (Kachel eines Lernpakets, Rückfrage nach „Fertig“): Kurs wählen, dann dieselben Optionen wie bei ＋ Lernzeit */
async function lpToKurs(H, lpId, { ask = false } = {}) {
  const { esc, dialog, toast, api } = H;
  let x, C; try { [x, C] = await Promise.all([api('lp_list').then(r => r.items.find(y => y.id === lpId)), api('ut_classes', { schuljahr: H.S.sj }).then(r => (r.items || []).filter(c => c.kind !== 'sol'))]); } catch (er) { return toast('⚠ ' + esc(er.message)); }
  if (!x || !LPOK(x)) return; if (!C.length) { if (!ask) toast('Noch keine Kurse – lege unter „Kurse“ einen an.', 6000); return; }
  const m = x.meta || {}, fit = c => (m.fach && c.fach && m.fach.toLowerCase() === String(c.fach).toLowerCase() ? 2 : 0) + (m.jg && jgOf(c.name) === +m.jg ? 1 : 0);
  const L = [...C].sort((a, b) => fit(b) - fit(a) || String(a.name).localeCompare(String(b.name), 'de', { numeric: true }));
  const d = dialog(ask ? 'In einen Kurs legen?' : 'In Kurs legen', `<p class="help" style="margin-top:0">„${esc(plain(x.title) || 'ohne Titel')}“ als Lernzeit in einen Kurs legen – startklar, geplant oder gleich gestartet.</p>
    <div class="lzn lzn-k">${L.map(c => `<button type="button" class="lzn-o" data-lzk="${c.id}"><span class="lzn-ic">${ic('users')}</span><span><b>${esc(c.name)}${c.fach ? ' ' + esc(c.fach) : ''}</b>${fit(c) === 3 ? '<small>passt (Fach und Jahrgangsstufe)</small>' : ''}</span></button>`).join('')}</div>
    <div class="btns"><button class="btn" data-close>${ask ? 'Nur in der Sammlung lassen' : 'Abbrechen'}</button></div>`);
  d.el.addEventListener('click', async ev => { const b = ev.target.closest('[data-lzk]'); if (!b) return; d.close();
    try { const P = await H.withBusy('Kurs wird geladen …', () => makeCourse(H, +b.dataset.lzk)); P.ov = () => { }; // außerhalb des Kurses: nichts neu zeichnen
      await startDialog(H, P, lpId, () => { if (onU()) viewUnterricht(H); }); } catch (er) { toast('⚠ ' + esc(er.message)); } });
}
/** ＋ in der Kursleiste: KI-Dialog mit Fach, Jahrgangsstufe, Dauer des Kurses und „Bisher in diesem Kurs“ */
async function newFromCourse(H, P) {
  let verlauf = []; try { verlauf = await H.withBusy('Rückblick auf die letzten Lernzeiten …', () => courseVerlauf(H, P)); } catch (e) { }
  const jg = jgOf(P.c.name), z = LZ.lzDefaults(P);
  return editLp(H, null, null, { art: 'lernpfad', ki: { art: 'lernpfad', ...(P.c.fach ? { fach: P.c.fach } : {}), ...(jg ? { jg } : {}), min: z.d }, kurs: { P, lb: verlauf.lb || '', verlauf: { kurs: `${P.c.name}${P.c.fach ? ' ' + P.c.fach : ''}`, items: verlauf } } });
}
/** aus einer geplanten Lernzeit des Jahresplans: KI-Dialog mit Thema, Dauer, Lernbereich und dem roten Faden des Lernbereichs (als „Weitere Wünsche“) */
async function newFromPlan(H, P, o) {
  const ki = min => ({ art: 'lernpfad', ...(P.c.fach ? { fach: P.c.fach } : {}), ...(o.jg || jgOf(P.c.name) ? { jg: o.jg || jgOf(P.c.name) } : {}), min, info: { art: 'lernpfad', thema: o.thema || '', extra: o.extra || '' } });
  if (!P.cid) return editLp(H, null, null, { art: 'lernpfad', ki: ki(o.min || 45), plan: { P, slot: o.slot, lb: o.lb || '' } }); // Seite „Jahrespläne“: ohne Kurs
  let verlauf = []; try { verlauf = await H.withBusy('Rückblick auf die letzten Lernzeiten …', () => courseVerlauf(H, P)); } catch (e) { }
  return editLp(H, null, null, { art: 'lernpfad', ki: ki(o.min || LZ.lzDefaults(P).d),
    kurs: { P, ...(o.slot ? { slot: o.slot } : {}), lb: o.lb || verlauf.lb || '', verlauf: { kurs: `${P.c.name}${P.c.fach ? ' ' + P.c.fach : ''}`, items: verlauf } } });
}
/** gemerktes Lernpaket einer geplanten Lernzeit öffnen (Entwurf: Antwort der KI einfügen – aus dem Kurs heraus liegt es danach gleich startklar darin) */
async function openFromPlan(H, P, lpId, slot) {
  try { const { item } = await H.api('lp_get', { id: lpId }), d = await H.K.open(H.S.priv, item.doc_enc);
    if (['jpad', 'papp', 'html'].includes(d?.form)) { H.toast('Dieses Lernpaket öffnest du unter „Lernpakete“.', 4000); location.hash = '#/unterricht/pakete'; return; }
    return editLp(H, item.id, d, P.cid ? (d.draft === 'ki' ? { kurs: { P, slot, lb: '', verlauf: { kurs: P.c.name, items: [] } } } : {}) : { plan: { P, slot, lb: '' } });
  } catch (er) { H.toast('⚠ ' + H.esc(er.message), 6000); }
}
/** fertiges Lernpaket startklar in den Kurs legen (als Lernzeit mit dem Standard des Kurses; Challenge für Schnellere danach) */
async function prepInKurs(H, P, lpId) {
  try {
    const x = ((await H.api('lp_list')).items || []).find(y => y.id === lpId); if (!x) return;
    const m = typeof x.meta === 'string' ? JSON.parse(x.meta || 'null') || {} : x.meta || {};
    const uid = await startLp(H, P, lpId, { prepare: true, lz: LZ.lzFromDefaults(P, lpId, m.pr) });
    if (m.ch) await startLp(H, P, +m.ch, { after: uid, prepare: true });
    H.toast(`✓ „${H.esc(plain(x.title) || 'Lernpaket')}“ liegt startklar in ${H.esc(P.c.name)}${P.c.fach ? ' ' + H.esc(P.c.fach) : ''}${m.ch ? ' – mit Challenge für Schnellere' : ''}`, 6000);
    if (location.hash === `#/uk/${P.cid}`) await reload(H, P); // Kursseite steht noch dahinter: neue Lernzeit und Jahresplan gleich zeigen
  } catch (er) { H.toast('⚠ Nicht in den Kurs gelegt: ' + H.esc(er.message), 6000); }
}
/** pathfinder-Editor im Overlay (Formen Lernpfad und Challenge); speichert laufend verschlüsselt */
async function editLp(H, id, doc, start = {}) {
  const wasNew = (!id || doc?.draft === 'ki') && !start.kurs && !start.plan && !start.imp; // neues Lernpaket in der Sammlung: nach „Fertig“ fragen, ob es gleich in einen Kurs soll
  try { KIAPPS = await PA.kiApps(H); } catch (e) { KIAPPS = []; }
  { const U = paUsed(), pin = H.S.user?.prefs?.apps_pin || PAPREF.pin, weg = H.S.user?.prefs?.apps_weg || PAPREF.weg; // KI-Dialog (Lernpfad): zuerst die Apps aus „Deine Apps“, der Rest hinter „Mehr Apps …“
    KIAPPS = KIAPPS.map(a => ({ ...a, dock: pin.includes(a.id) || (!!U[a.id] && !weg.includes(a.id)) })); }
  let PINS = doc?.apps || null; // festgehaltene App-Fassungen des Lernpakets – bleiben beim Speichern, auch wenn der Editor sie nicht zurückgibt
  { const have = new Set(KIAPPS.map(a => a.id)); for (const [aid, e] of Object.entries(PINS || {})) if (!have.has(aid) && e?.m) KIAPPS.push({ id: aid, name: e.name || aid, icon: e.icon || '', fach: '', jg: '', ready: true, label: `Mit der App „${e.name || aid}“`, hint: e.m?.beschreibung || '', loesungsansicht: !!e.m?.loesungsansicht, loesung: e.m?.loesung || '', rules: PA.appRules(e.m), rulesBlock: PA.appRules(e.m, { block: true, id: aid }), m: e.m, dock: false, ausPaket: true }); } // App nur im Lernpaket (z. B. übernommen, aber nicht geteilt): Editor kennt sie trotzdem
  { const cur = appHtmlFor(H); window.probeAppHtml = async aid => (PINS?.[aid] ? await PA.snapHtml(PINS[aid], H) : '') || await cur(aid); } // Vorschau: die Fassung, mit der das Lernpaket läuft
  if (id && PINS) PA.appUpdates(H, { ...doc, apps: PINS }).then(L => { if (L.length) toast(`Neue Fassung von ${L.map(u => '„' + esc(u.a.name) + '“').join(', ')} – dieses Lernpaket bleibt bei seiner. Umstellen: ⋯ → „Apps aktualisieren“`, 9000); }).catch(() => { });
  let isDraft = false; // Entwurf „wartet auf die KI-Antwort“: KI-Dialog bei „Antwort einfügen“ fortsetzen; überschrieben erst vom echten Lernpfad
  let kiPrompt = '', kiNow = null, kiT = null; // KI-Dialog: letzter Stand der Eingaben (auch ohne Prompt) → Kachel „In Bearbeitung“
  if (doc?.draft === 'ki') { isDraft = true; kiPrompt = doc.prompt || ''; start = { art: doc.form, ki: { art: doc.form, info: doc.kiInfo || {}, step: doc.prompt ? 4 : Math.min(3, Math.max(1, +doc.kiStep || 1)) }, ...(start.kurs ? { kurs: start.kurs } : {}), ...(start.plan ? { plan: start.plan } : {}) }; doc = null; }
  // erst laden, dann den Rahmen anlegen: sonst kann seine Meldung „ready“ kommen, bevor jemand zuhört (der Editor bliebe ohne probe)
  let kurse = []; try { kurse = ((await H.api('ut_classes', { schuljahr: H.S.sj })).items || []).map(c => ({ id: c.id, name: c.name + (c.fach ? ' ' + c.fach : '') })); } catch (e) { }
  let VST = {}; try { VST = await PL.vorstundeHost(H, { notId: id || 0 }); } catch (e) { }
  let PFMT = () => '16:9'; try { PFMT = (await import('./lppresi.js')).presiFmt; } catch (e) { } // Format der Presi (16:9 / 4:3), zuletzt gewählt
  const keepAlive = setInterval(() => H.api('status').catch(() => { }), 10 * 60 * 1000); // angemeldet bleiben, solange der Editor offen ist (z. B. beim Warten auf die KI)
  const { esc, toast } = H, w = document.createElement('div'); w.className = 'editor';
  w.innerHTML = '<iframe src="editor.html" title="Lernpfad bearbeiten"></iframe>'; document.body.appendChild(w); document.body.style.overflow = 'hidden';
  const fr = $('iframe', w); let timer = null, pending = null, saving = Promise.resolve();
  let blankD = null; // leerer neuer Lernpfad („Leerer Lernpfad“ bzw. Startdialog): bei „Fertig“ trotzdem als Kachel „In Bearbeitung“ anlegen
  let extras = null; // KI-Dialog: Challenge für Schnellere und Präsentation fürs Plenum – werden angelegt, sobald der Lernpfad gespeichert ist
  const leerMark = d => { const { leer, ...m } = d.meta || {}; return { ...d, meta: blankDoc(d) ? { ...m, leer: 1 } : m }; };
  let lastSaved = null; // zuletzt gespeicherter Stand (＋ in der Kursleiste: danach startklar in den Kurs)
  const flush = () => { clearTimeout(timer); if (!pending) return saving; const d = leerMark(pending); pending = null; lastSaved = d; saving = saving.then(async () => { if (PINS) d.apps = { ...PINS, ...(d.apps || {}) }; id = await saveLp(H, id, d); if (d.apps) PINS = d.apps;
    if (extras && !isDraft && d.form === 'lernpfad') { const x = extras; extras = null; await PL.applyKiExtras(H, id, x, saveLp); } }).catch(er => toast('⚠ Speichern fehlgeschlagen: ' + esc(er.message), 5000)); return saving; };
  /** Eingaben des KI-Dialogs als Entwurf sichern (nur neuer Unterricht bzw. Entwurf; ein echter Lernpfad wird nie überschrieben) */
  const kiDraft = () => { clearTimeout(kiT); const x = kiNow; if (!x) return saving; kiNow = null;
    saving = saving.then(async () => { if (id && !isDraft) return; const d = { draft: 'ki', form: x.art, title: x.title || (x.art === 'challenge' ? 'Neue Challenge' : 'Neuer Lernpfad'), kiInfo: x.info, kiStep: x.step || 1, ...(kiPrompt ? { prompt: kiPrompt } : {}), at: Date.now(),
      meta: { ...(x.fach ? { fach: x.fach } : {}), ...(x.jg ? { jg: x.jg } : {}), ki: 1, ...(kiPrompt ? {} : { kiNeu: 1 }) } };
      id = await saveLp(H, id, d); isDraft = true; }).catch(er => toast('⚠ Speichern fehlgeschlagen: ' + esc(er.message), 5000));
    return saving; };
  const kiStop = () => { clearTimeout(kiT); kiNow = null; }; // weiter in JPad bzw. als App-Lernpfad: kein Entwurf mehr
  const close = async () => { removeEventListener('hashchange', close); clearInterval(keepAlive); if (!pending) await kiDraft(); else kiStop(); await saving;
    if (!id && !pending && !start.imp) pending = blankD || { form: start.art === 'challenge' ? 'challenge' : 'lernpfad', title: '', stations: [] }; // nichts gespeichert: trotzdem Kachel „In Bearbeitung“
    await flush(); w.remove(); document.body.style.overflow = ''; H.cleanLocal();
    const real = id && !isDraft && lastSaved && !blankDoc(lastSaved) && ['lernpfad', 'challenge'].includes(lastSaved.form);
    const ps = start.kurs?.slot ? start.kurs : start.plan; if (id && ps) await JP.planLink(H, ps.P, id, ps.slot); // aus dem Jahresplan: auch ein Entwurf weiß, zu welchem Slot er gehört
    if (start.kurs && real) await prepInKurs(H, start.kurs.P, id);
    if (onU()) viewUnterricht(H); else if (start.kurs?.slot && !real && location.hash === `#/uk/${start.kurs.P.cid}`) draw(H, start.kurs.P); // Slot zeigt jetzt „Antwort einfügen“
    if (wasNew && real) lpToKurs(H, id, { ask: true }); };
  addEventListener('hashchange', close); // Ansicht gewechselt (z. B. Zurück-Geste): Editor speichern und schließen, statt die Seite zu überdecken
  const onMsg = ev => {
    if (ev.source !== fr.contentWindow || ev.data?.probeEditor !== 'ready') return; removeEventListener('message', onMsg);
    fr.contentWindow.probeEdit({ doc: doc || undefined, startDialog: doc ? false : start.imp ? 'import' : start.ki ? 'ki' : true, forms: ['lernpfad', 'challenge'],
      ...(start.art ? { newArt: start.art } : {}), ...(start.ki ? { kiPreset: start.ki } : {}), ...(start.imp ? { importPreset: start.imp.preset } : {}),
      // „JPad-Lernumgebung“ (Informatik): weiter in JPad – Startcode und Lernpfad nebeneinander
      kiApps: KIAPPS,
      // Präsentation fürs Plenum und Challenge für Schnellere (KI-Dialog, nur Lernpfade); Wiederholung aus der letzten Einheit eines Kurses
      plenum: { kurse, vorher: cid => PL.vorherOf(H, cid), presi: true, presiFmt: PFMT(), setFmt: v => PFMT(v), ...VST, ...(start.kurs ? { verlauf: start.kurs.verlauf } : {}) }, // Presi (Etappe 4), Vorstunde aus den Lernpaketen bzw. „Bisher in diesem Kurs“ (＋ in der Kursleiste)
      ...(start.kurs || start.plan ? { kiCtx: { fresh: true, ...((start.kurs || start.plan).lb ? { lb: (start.kurs || start.plan).lb } : {}) } } : {}), // neue Lernzeit aus einem Kurs: Thema usw. nicht vom letzten Mal, Lernbereich der jüngsten Lernzeit
      // ⚙ „App dauerhaft einblenden“: denselben Lernpfad (gleiche Kachel) als Lernpfad mit fester App weiterbauen
      appFix: { on: async (appId, d) => { pending = null; clearTimeout(timer); kiStop(); await saving; const mat = await fixApp(H, appId, d); if (!mat) return;
        removeEventListener('hashchange', close); clearInterval(keepAlive); w.remove(); document.body.style.overflow = ''; removeEventListener('message', onMsg);
        const nid = await saveLp(H, id, mat); authorApp(H, nid, mat); } },
      appCreate: async (appId, d) => { pending = null; clearTimeout(timer); kiStop(); await saving; if (id) H.api('lp_del', { id }).catch(() => { }); removeEventListener('hashchange', close); clearInterval(keepAlive); w.remove(); document.body.style.overflow = ''; removeEventListener('message', onMsg);
        const mat = await fixApp(H, appId, d); if (mat) authorApp(H, null, mat); },
      jpad: { create: async d => { pending = null; clearTimeout(timer); kiStop(); await saving; if (id) H.api('lp_del', { id }).catch(() => { }); removeEventListener('hashchange', close); clearInterval(keepAlive); w.remove(); document.body.style.overflow = ''; removeEventListener('message', onMsg);
        const x = extras, K = start.kurs; extras = null; // Presi/Challenge aus der KI-Antwort und ＋ Lernzeit: erst nach „Fertig“ in JPad (dann steht der fertige Stand fest)
        authorJPad(H, null, { form: 'jpad', title: plain(d?.title) || 'JPad-Lernumgebung', meta: d?.meta || { fach: 'Informatik' }, project: { name: plain(d?.title) || 'JPad-Lernumgebung', modules: [{ name: 'Hauptprogramm.java', text: '' }] } }, d || { form: 'lernpfad', title: 'Neuer JPad-Lernpfad', stations: [] },
          x || K || start.plan || wasNew ? async lpId => { if (x) await PL.applyKiExtras(H, lpId, x, saveLp); { const ps = K?.slot ? K : start.plan; if (ps) await JP.planLink(H, ps.P, lpId, ps.slot); } if (K) await prepInKurs(H, K.P, lpId); else if (wasNew) lpToKurs(H, lpId, { ask: true }); } : null); } },
      host: { saved: d => { if ((!id || isDraft) && blankDoc(d)) { if (!id) blankD = d; return; } isDraft = false; pending = d; clearTimeout(timer); timer = setTimeout(flush, 1500); }, /* leerer Entwurf (z. B. Startdialog abgebrochen): nicht speichern */
        done: d => { if (!((isDraft || !id) && blankDoc(d))) pending = d; else if (!id) blankD = d; close(); }, // leer und nie gespeichert: Kachel „In Bearbeitung“ (außer beim Konvertieren einer HTML-Einheit)
        // Prompt erstellt: gleich eine Kachel „wartet auf die KI-Antwort“ anlegen – geht beim Abmelden oder Gerätewechsel nicht verloren
        kiExtras: x => { extras = x; },
        kiStarted: async x => { if (x.info?.proj === 'jpad' || !['lernpfad', 'challenge'].includes(x.art) || (id && !isDraft)) return; // auch mit gewählter probe-App: die Wahl steckt in kiInfo und gilt beim Einfügen der Antwort
          const d = { draft: 'ki', form: x.art, title: x.title || (x.art === 'challenge' ? 'Neue Challenge' : 'Neuer Lernpfad'), kiInfo: x.info, prompt: x.prompt, at: Date.now(), meta: { ...(x.fach ? { fach: x.fach } : {}), ...(x.jg ? { jg: x.jg } : {}), ki: 1 } };
          kiStop(); kiPrompt = x.prompt || ''; await flush(); await saving; try { id = await saveLp(H, id, d); isDraft = true; { const ps = start.kurs?.slot ? start.kurs : start.plan; if (ps) await JP.planLink(H, ps.P, id, ps.slot); } } catch (er) { toast('⚠ ' + esc(er.message)); } },
        // Eingaben im KI-Dialog (Jahrgangsstufe, Fach, Thema, Aufgabenstile …): laufend als Entwurf sichern, spätestens beim Schließen – auch ohne Prompt
        kiInput: x => { if ((id && !isDraft) || !['lernpfad', 'challenge'].includes(x.art)) return; // auch mit JPad: sonst bliebe ein älterer Entwurf ohne „JPad“ stehen, und „Antwort einfügen“ an der Kachel öffnete die Challenge ohne JPad
          kiNow = x; clearTimeout(kiT); if (x.changed) kiT = setTimeout(kiDraft, 2000); },
        // „Konvertieren“ einer HTML-Einheit: Prompt erstellt → offene Umwandlung an der Kachel merken; Antwort übernommen → erledigt
        ...(start.imp ? { importStarted: x => start.imp.started(x), importDone: x => start.imp.done(x) } : {}), doneLabel: 'Fertig – zurück zu probe', doneTitle: 'Lernpfad speichern und zurück' } });
  };
  addEventListener('message', onMsg); addEventListener('pagehide', () => { kiDraft(); flush(); }, { once: true });
}

/* ---------- Ansagen an die Klasse (springen auf den Geräten von selbst auf) ---------- */
const rosterOf = (P, u) => u?.sol ? P.solRoster?.get(u.sol.plan) || [] : P.roster; // SOL-Einheit: Kinder aus dem Lernplan der Klasse
const ukeyOf = async (H, P, u) => u?.sol ? P.solKey?.get(u.sol.plan) : classKey(H, P);
const unitRows = (P, u) => { const M = P.prog.get(u.id) || new Map(); return rosterOf(P, u).filter(r => forSid(u, r.sid) || M.has(r.sid)); };
/** gesendete Ansagen einer Einheit: Uhrzeit, an wen, gesehen x/y */
function annList(H, P, u) {
  const A = (P.anns || []).filter(a => a.unit_id === u.id); if (!A.length) return '';
  const { esc } = H, all = unitRows(P, u).map(r => r.sid);
  return `<div class="u-anns">${A.map(a => { const to = a.targets || all, seen = a.seen.filter(s => to.includes(s)).length, t = P.annT?.get(a.id) || '';
    return `<div class="u-ann"><span class="u-annic">📣</span><span class="u-annt">${esc(t.length > 140 ? t.slice(0, 139) + '…' : t)}</span><span class="help">${new Date(a.created * 1000).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })} · ${a.targets ? `an ${a.targets.length}` : 'an alle'} · gesehen ${seen}/${to.length}</span></div>`; }).join('')}</div>`;
}
async function annDialog(H, P, uid) {
  const { api, esc, toast, dialog, K } = H, u = P.units.find(x => x.id === uid); if (!u) return;
  const M = P.prog.get(u.id) || new Map(), R = unitRows(P, u), pctOf = r => { const x = M.get(r.sid); return u.form === 'jpad' && typeof x?.sum?.pct !== 'number' ? (x ? 1 : -1) : x ? x.sum?.pct ?? 0 : -1; };
  const lpPct = r => u.form !== 'jpad' || typeof M.get(r.sid)?.sum?.pct === 'number';
  const sel = new Set(); let srt = { k: 'name', d: 1 };
  const rows = () => [...R].sort((a, b) => (srt.k === 'pct' ? pctOf(a) - pctOf(b) : `${a.n} ${a.v}`.localeCompare(`${b.n} ${b.v}`, 'de')) * srt.d || `${a.n} ${a.v}`.localeCompare(`${b.n} ${b.v}`, 'de'));
  const th = (k, l) => `<th class="u-sort${srt.k === k ? ' on' : ''}" data-asort="${k}" role="button" tabindex="0">${l}<i class="u-arr" aria-hidden="true">${srt.k === k ? (srt.d > 0 ? '▲' : '▼') : '↕'}</i></th>`;
  const tab = () => `<table class="t u-tab"><tr><th></th>${th('name', 'Name')}${th('pct', 'Fortschritt')}</tr>${rows().map(r => { const p = pctOf(r);
    return `<tr><td><input type="checkbox" data-asid="${esc(r.sid)}"${sel.has(r.sid) ? ' checked' : ''} aria-label="${esc(r.v + ' ' + r.n)}"></td><td>${esc(r.n)}, ${esc(r.v)}</td><td>${p < 0 ? '<span class="help">noch nicht begonnen</span>' : lpPct(r) ? p + ' %' : 'begonnen'}</td></tr>`; }).join('')}</table>`;
  const d = dialog(`📣 Ansage – ${esc(u.title || 'Einheit')}`, `<label>Ansage<textarea id="at" rows="3" maxlength="1000" placeholder="z. B. In Station 2 muss es 5 kg heißen."></textarea></label>
    <div class="stack" style="gap:4px;margin:10px 0"><label class="pref"><input type="radio" name="aw" value="all" checked><span>An alle Schüler:innen</span></label><label class="pref"><input type="radio" name="aw" value="some"><span>Nur an einzelne</span></label></div>
    <div id="asome" hidden><div class="btns" style="justify-content:flex-start"><button class="btn sm" data-aall="1">alle anhaken</button><button class="btn sm" data-aall="0">keine</button><span class="help" id="an"></span></div><div class="scroll-x" id="atab" style="max-height:320px;overflow:auto"></div></div>
    <p class="help">Die Ansage springt auf den iPads beim nächsten Abgleich von selbst auf – wer die Einheit gerade nicht offen hat, sieht sie beim nächsten Öffnen.</p>
    <div class="err" id="err"></div><div class="btns"><button class="btn" data-close>Abbrechen</button><button class="btn pri" id="go" disabled>📣 Senden</button></div>`);
  const E = s => d.el.querySelector(s), some = () => E('[name=aw][value=some]').checked;
  const upd = () => { E('#asome').hidden = !some(); E('#an').textContent = `${sel.size} ausgewählt`; E('#go').disabled = !E('#at').value.trim() || (some() && !sel.size); };
  const draw = () => { E('#atab').innerHTML = tab(); upd(); };
  draw(); E('#at').focus();
  d.el.addEventListener('input', upd); d.el.addEventListener('change', ev => { const c = ev.target.closest('[data-asid]'); if (c) { if (c.checked) sel.add(c.dataset.asid); else sel.delete(c.dataset.asid); } upd(); });
  d.el.addEventListener('click', async ev => {
    const s = ev.target.closest('[data-asort]'); if (s) { const k = s.dataset.asort; srt = srt.k === k ? { k, d: -srt.d } : { k, d: 1 }; draw(); return; }
    const a = ev.target.closest('[data-aall]'); if (a) { sel.clear(); if (a.dataset.aall === '1') R.forEach(r => sel.add(r.sid)); draw(); return; }
    if (ev.target.closest('#go')) { const t = E('#at').value.trim(); if (!t) return; E('#go').disabled = true;
      try { await api('ut_ann', { unit: u.id, text_enc: await K.sealExamDoc(await ukeyOf(H, P, u), { t }), targets: some() ? [...sel] : null }); d.close(); toast(`📣 Ansage gesendet${some() ? ` an ${sel.size}` : ' an alle'}`); P.annSig = ''; await pull(H, P); drawLive(H, P); }
      catch (er) { E('#err').textContent = er.message; upd(); } }
  });
}
/* ---------- laufende Einheit für die Klasse korrigieren (nur Lernpfad/Challenge, nie Prüfungen) ---------- */
async function fixUnit(H, P, uid) {
  const { api, esc, toast, K } = H, u = P.units.find(x => x.id === uid); if (!u) return;
  let ck, old; try { ck = await ukeyOf(H, P, u); old = await K.openExamDoc(ck, (await api('ut_unit', { unit: uid, op: 'doc' })).doc_enc); } catch (er) { return toast('⚠ ' + esc(er.message)); }
  const edit = start => editUnitDoc(H, start, async d => { if (d) await confirmFix(H, P, u, ck, old, d, edit); });
  edit(JSON.parse(JSON.stringify(old)));
}
/** pathfinder wie gewohnt, aber ohne laufendes Speichern: erst „Fertig“ zeigt, was sich ändert */
async function editUnitDoc(H, doc, onDone) {
  // App-Aufgaben auch beim Korrigieren: ohne die App-Liste lädt der Editor die App-Erweiterung nicht („Braucht own4“, App-Aufgaben aus KI-Antworten abgelehnt)
  let kiApps = []; try { kiApps = await PA.kiApps(H); } catch (e) { }
  { const cur = appHtmlFor(H); window.probeAppHtml = async aid => (doc?.apps?.[aid] ? await PA.snapHtml(doc.apps[aid], H) : '') || await cur(aid); } // Vorschau: die Fassung der laufenden Einheit
  const w = document.createElement('div'); w.className = 'editor';
  w.innerHTML = '<iframe src="editor.html" title="Lernpfad für die Klasse korrigieren"></iframe>'; document.body.appendChild(w); document.body.style.overflow = 'hidden';
  const fr = $('iframe', w), keepAlive = setInterval(() => H.api('status').catch(() => { }), 10 * 60 * 1000); let last = doc;
  const onMsg = ev => {
    if (ev.source !== fr.contentWindow || ev.data?.probeEditor !== 'ready') return; removeEventListener('message', onMsg);
    fr.contentWindow.probeEdit({ doc, startDialog: false, forms: [doc.form === 'challenge' ? 'challenge' : 'lernpfad'], kiApps,
      host: { saved: d => { last = d; }, done: d => { last = d || last; clearInterval(keepAlive); w.remove(); document.body.style.overflow = ''; onDone(last); },
        doneLabel: 'Fertig – Änderungen prüfen', doneTitle: 'Zeigt, was sich für die Klasse ändert – erst danach bekommen die Kinder die neue Fassung' } });
  };
  addEventListener('message', onMsg);
}
const blocksOf = d => new Map((d?.stations || []).flatMap(s => (s.blocks || []).map(b => [b.id, JSON.stringify(b)])));
/** Zusammenfassung, dann für die Klasse übernehmen (und auf Wunsch auch unter „Lernpakete“) */
async function confirmFix(H, P, u, ck, old, d, edit) {
  const { api, esc, toast, dialog, K, S } = H, A = blocksOf(old), B = blocksOf(d);
  const ch = [...B].filter(([id, j]) => A.has(id) && A.get(id) !== j).length, neu = [...B.keys()].filter(id => !A.has(id)).length, weg = [...A.keys()].filter(id => !B.has(id));
  const other = JSON.stringify({ ...old, stations: [] }) !== JSON.stringify({ ...d, stations: [] }) || JSON.stringify(old.stations.map(s => [s.id, s.title, !!s.hide])) !== JSON.stringify(d.stations.map(s => [s.id, s.title, !!s.hide])); // auch eine Station aus- oder eingeblendet
  const M = P.prog.get(u.id) || new Map(), hit = weg.length ? [...M.values()].filter(x => weg.some(id => x.prog?.solved?.[id])).length : 0;
  // gleicher Lernpfad unter „Lernpakete“ (gleiche Kennung des Dokuments)
  let lp = null; try { // Herkunft (srcLp), bei älteren Einheiten derselbe Titel
    const L = (await api('lp_list')).items.filter(x => x.form === u.form && !x.meta?.ki && !x.meta?.leer), x = L.find(y => y.id === old.srcLp) || (!old.srcLp ? L.find(y => plain(y.title) === plain(old.title)) : null);
    if (x) { const { item } = await api('lp_get', { id: x.id }); lp = { id: x.id, doc: await K.open(S.priv, item.doc_enc) }; } } catch (er) { }
  if (!ch && !neu && !weg.length && !other) { toast('Keine Änderungen – die Klasse behält ihre Fassung.'); return; }
  const dl = dialog(`✎ „${esc(plain(d.title) || u.title)}“ für die Klasse übernehmen?`, `<ul class="help" style="margin:0 0 8px 18px">
      ${ch ? `<li><b>${ch}</b> Baustein${ch === 1 ? '' : 'e'} geändert</li>` : ''}${neu ? `<li><b>${neu}</b> neu</li>` : ''}${weg.length ? `<li><b>${weg.length}</b> gelöscht${hit ? ` – <b>${hit}</b> Kind${hit === 1 ? ' hatte ihn' : 'er hatten sie'} schon gelöst (zählt nicht mehr)` : ''}</li>` : ''}${other ? '<li>Titel, Stationen oder Gestaltung geändert</li>' : ''}</ul>
    <p class="help">Die Kinder bekommen die neue Fassung beim nächsten Abgleich (wenige Sekunden) – ihr Stand bleibt: Gelöstes bleibt gelöst, auch wenn sich eine Lösung geändert hat. Die vorige Fassung lässt sich mit „↶ Vorige Fassung“ wiederherstellen.</p>
    ${lp ? '<label class="pref"><input type="checkbox" id="fxLp" checked><span>Auch unter „Lernpakete“ übernehmen (beim nächsten Start schon korrigiert)</span></label>' : ''}
    <div class="err" id="err"></div><div class="btns"><button class="btn ghost danger" id="fxNo">Verwerfen</button><button class="btn" id="fxMore">Weiter bearbeiten</button><button class="btn pri" id="go">Für die Klasse übernehmen</button></div>`);
  const E = s => dl.el.querySelector(s);
  E('#fxNo').onclick = () => { if (confirm('Deine Änderungen verwerfen? Die Klasse behält ihre Fassung.')) dl.close(); };
  E('#fxMore').onclick = () => { dl.close(); edit(d); };
  E('#go').onclick = async () => { E('#go').disabled = true;
    try {
      if (d.form !== 'papp' && d.form !== 'jpad' && d.form !== 'html') await PA.bundleApps(H, d).catch(() => { }); // neue App-Aufgaben: ihre Apps mitliefern
      await api('ut_unit', { unit: u.id, op: 'docupd', doc_enc: await K.sealExamDoc(ck, d), title: plain(d.title) || u.title });
      if (lp && E('#fxLp')?.checked) { const nd = { ...lp.doc, ...d, id: lp.doc.id, meta: lp.doc.meta || d.meta }; delete nd.srcLp; delete nd.apps;
        if (d.assign) { delete nd.assign; delete nd.verb; nd.title = lp.doc.title; } // Förderchallenge: die Kopie unter „Lernpakete“ bleibt ohne Zuteilung und behält ihren Titel
        await saveLp(H, lp.id, nd); }
      DOCC.delete(u.id); dl.close(); toast('✓ Für die Klasse übernommen – die Kinder bekommen die neue Fassung gleich'); reload(H, P);
    } catch (er) { E('#err').textContent = er.message; E('#go').disabled = false; }
  };
}
/** Kachel eines neuen, noch leeren Lernpfads („Leerer Lernpfad“, dann „Fertig – zurück zu probe“) */
function leerTile(H, x) {
  const { esc } = H, ch = x.form === 'challenge';
  return `<div class="tile lp-t lp-kidraft"><span class="k">${esc(FORM[x.form] || 'Lernpfad')}${metaLine(x.meta) ? ' · ' + esc(metaLine(x.meta)) : ''}</span><span class="t">${esc(x.title || (ch ? 'Neue Challenge' : 'Neuer Lernpfad'))}</span>
    <span class="m"><span class="chip warn">🚧 In Bearbeitung</span> seit ${new Date(x.updated * 1000).toLocaleDateString('de-DE')} – noch ohne Inhalt</span>
    <span class="s"><button class="btn sm pri" data-ed="${x.id}" title="Im Editor weiterbauen">✎ Weiter bearbeiten</button><button class="btn sm ghost danger" data-del="${x.id}" title="Entwurf verwerfen">🗑</button></span></div>`;
}
/** Kachel eines KI-Entwurfs: Angaben gemerkt (meta.kiNeu, noch kein Prompt) bzw. Prompt erstellt, die Antwort der KI fehlt noch */
function kiDraftTile(H, x) {
  const { esc } = H;
  return `<div class="tile lp-t lp-kidraft"><span class="k">${esc(FORM[x.form] || 'Lernpfad')}${metaLine(x.meta) ? ' · ' + esc(metaLine(x.meta)) : ''}</span><span class="t">${esc(x.title || 'ohne Titel')}</span>
    ${x.meta?.kiNeu ? `<span class="m"><span class="chip warn">🚧 In Bearbeitung</span> seit ${new Date(x.updated * 1000).toLocaleDateString('de-DE')} – Angaben gemerkt, noch kein Lernpfad</span>
    <span class="s"><button class="btn sm pri" data-ed="${x.id}" title="KI-Dialog mit allen Angaben von vorher wieder öffnen">✎ Weiter bearbeiten</button>` : `<span class="m"><span class="chip warn">⏳ wartet auf die KI-Antwort</span> seit ${new Date(x.updated * 1000).toLocaleDateString('de-DE')}</span>
    <span class="s"><button class="btn sm pri" data-ed="${x.id}" title="KI-Dialog bei „Antwort einfügen“ fortsetzen – mit allen Angaben von vorher">✎ Antwort einfügen</button>${kiBtn('Prompt kopieren', { cls: 'btn sm', attrs: `data-kiprompt="${x.id}"` })}`}<button class="btn sm ghost danger" data-del="${x.id}" title="Entwurf verwerfen">🗑</button></span></div>`;
}
/** den gemerkten Prompt nochmal kopieren (eigener Knopf: Kopieren braucht ein Antippen) */
async function kiPromptDialog(H, id) {
  const { api, esc, toast, dialog, S, K } = H;
  let d; try { const { item } = await api('lp_get', { id }); d = await K.open(S.priv, item.doc_enc); } catch (er) { return toast('⚠ ' + esc(er.message)); }
  if (!d?.prompt) return toast('Für diesen Entwurf ist kein Prompt gespeichert – öffne ihn mit „Antwort einfügen“ und erstelle ihn dort neu.');
  const dl = dialog(`Prompt für „${esc(d.title || 'Lernpfad')}“`, `<p>Der gespeicherte Prompt zu diesem Entwurf. Die Antwort der KI fügst du danach auf der Kachel mit <b>„✎ Antwort einfügen“</b> ein.</p>
    <div class="btns">${kiBtn('Prompt kopieren', { attrs: 'id="go"' })}</div>
    <div class="btns"><span class="sp" style="flex:1"></span><button class="btn" data-close>Schließen</button></div>`);
  dl.el.querySelector('#go').onclick = () => kiCopy(dl.el.querySelector('#go'), d.prompt, { hint: 'Danach hier schließen und auf der Kachel „✎ Antwort einfügen“ tippen.' });
}

/** SOL-Einheiten im Kurs: Klassenschlüssel und Namensliste der Lernpläne (mit dem Lehrkräfte-Schlüssel) */
async function solPlans(H, L) {
  const solKey = new Map(), solRoster = new Map(), solName = new Map(); if (!L.length) return { solKey, solRoster, solName };
  let tk = null; try { tk = await (await import('./sol.js')).teacherKey(H); } catch (e) { }
  for (const p of L) { solName.set(p.id, p.name); if (!tk) continue; try { solKey.set(p.id, (await H.K.openExamDoc(tk, p.sol_key_tk)).k); solRoster.set(p.id, await H.K.openExamDoc(tk, p.sol_roster_tk)); } catch (e) { } }
  return { solKey, solRoster, solName };
}
/* ---------- Klasse: laufende Einheiten (live), beendete, Bearbeitungsstatistik, Kopplung ---------- */
export async function viewUClass(H, cid, keep = false) {
  const { main, api, esc, S, K } = H;
  clearInterval(POLL); const gen = ++GEN; main.innerHTML = '<p class="help">entschlüsselt …</p>';
  let D, R;
  try { [D, R] = await Promise.all([loadClass(H, cid), api('ut_class', { id: cid })]); } catch (er) { main.innerHTML = `<a class="back" href="#/unterricht">‹ Unterricht</a><p class="err">${esc(er.message)}</p>`; return; }
  // Demo: Kurs Physik 7d zum ersten Mal geöffnet → vorbereitete Lernzeit „Der Elektromagnet“ starten (mitten in der Eigenarbeit, app/lzdemo.js)
  if (S.user?.is_demo && /^7d$/i.test(R.class?.name || '') && /^physik$/i.test(R.class?.fach || '') && !(R.units || []).some(u => u.title === 'Der Elektromagnet'))
    try { if (await H.withBusy('Demo-Stunde wird vorbereitet …', async () => (await import('./lzdemo.js')).ensureLzDemo(H, cid))) R = await api('ut_class', { id: cid }); } catch (er) { console.warn('Demo-Lernzeit:', er); }
  if (gen !== GEN) return;
  const P = await makeP(H, cid, D, R);
  await Promise.all([pull(H, P), loadShares(H, P)]); pubStats(H, P);
  inboxRefresh(H, P); // Inbox im Hintergrund
  if (gen !== GEN) return; // inzwischen neu geöffnet: die neuere Ansicht zeichnet
  if (!keep) try { localStorage.removeItem(UOPEN_KEY); } catch (e) { } // frisch geöffnet: alle Einheiten zugeklappt
  draw(H, P);
  // Abfrage: nie zwei gleichzeitig, hängende Anfragen brechen nach 15 s ab; nach Tab-/App-Wechsel sofort neu holen,
  // klappt das nicht oder war die Verbindung lange weg, baut sich die Ansicht von selbst neu auf (wie Verlassen und wieder Hineingehen)
  let busy = false, fails = 0; P.okAt = Date.now();
  const here = () => location.hash === `#/uk/${cid}`;
  const tick = async (resume = false) => {
    if (gen !== GEN) { stop(); return; } // eine neuere Ansicht hat übernommen (z. B. zweimal schnell geöffnet): diese alte nicht weiter zeichnen lassen – sonst wechselt die Anzeige zwischen altem und neuem Stand
    if (!here()) { stop(); $('.u-board')?.remove(); return; }
    if (document.visibilityState !== 'visible' || busy) return;
    if (!resume && $('.dlg')) return;
    if (resume && Date.now() - P.okAt > 60000) return reinit(); // lange weg: frisch einsteigen
    busy = true;
    try {
      const ch = await withTimeout(pull(H, P), 15000); P.okAt = Date.now(); fails = 0;
      if (!(++P.tick % 3)) loadShares(H, P); if (ch) pubStats(H, P); if (!(P.tick % 12)) inboxRefresh(H, P);
      if ([...P.dev].some(([s, d]) => s[0] === 'T' && d.paired && !P.roster.some(r => r.sid === s))) { await reload(H, P); boardCount(P); } // neu über den Tafel-Code
      else if (ch) drawLive(H, P); else drawSeen(H, P);
    } catch (er) { if (++fails >= 3 || resume) { busy = false; return reinit(); } }
    finally { busy = false; }
  };
  const reinit = () => { if (!here() || $('.dlg') || $('.papp-author')) return; stop(); const y = scrollY; viewUClass(H, cid, true).then(() => scrollTo(0, y)).catch(() => { }); };
  const stop = () => { clearInterval(iv); if (POLL === iv) POLL = null; RESUME.delete(onBack); };
  const onBack = () => tick(true);
  if (gen !== GEN) return; // während des Aufbaus wurde die Ansicht schon neu geöffnet
  RESUME.add(onBack);
  clearInterval(POLL); const iv = POLL = setInterval(() => tick(), 5000);
}
/** Zustand eines Kurses (Klassenliste entschlüsselt, Selbst-Eingetragene zugeordnet) – für die Kursansicht und die große Ansicht der Übersicht */
async function makeP(H, cid, D, R) {
  const SOLP = await solPlans(H, R.sol_plans || []);
  const P = { ...SOLP, cid, c: R.class, apps: R.apps || {}, D, base: D.roster, roster: D.roster, selfs: [], couplings: R.couplings, units: R.units, lz: R.lz || null, lzHelp: R.lz_help || [], lzPresi: R.lz_presi || [], lzOff: R.now - Date.now() / 1000, prog: new Map(), dev: new Map(), since: 0, ukey: R.ukey_enc, now: R.now, k: null, showOld: false, tick: 0, shares: [] };
  try { const t = JSON.parse(sessionStorage.getItem('probe-tafel-' + cid) || 'null'); if (t && t.until > Date.now() && R.class.tafel_until) TAFEL.set(cid, t); } catch (er) { }
  await loadSelfs(H, P, R); CURP.set(cid, P);
  await TM.wishSync(H, P).catch(() => { }); { const n = TM.wishNew(P); if (n) H.toast(`${n === 1 ? 'Ein Kind hat' : n + ' Kinder haben'} gemeldet, mit wem es nicht klappt – Mehr › Separationen`, 8000); }
  return P;
}
/** über den Tafel-QR-Code selbst eingetragene: Namen entschlüsseln; genaue Treffer in der Namensliste ordnet probe von selbst zu */
async function loadSelfs(H, P, R, auto = true) {
  const S = [], seen = new Set();
  for (const k of R.couplings) {
    if (!k.name_enc || k.sid[0] !== 'T' || seen.has(k.sid) || P.base.some(r => r.sid === k.sid)) continue; seen.add(k.sid);
    if (R.couplings.filter(x => x.sid === k.sid).every(x => +x.revoked && !x.out_reason)) continue; // abgemeldet (von der Lehrkraft; Leih-iPads: nach dem Abmelden bleibt die Person)
    try { const x = await H.K.open(H.S.priv, k.name_enc); S.push({ sid: k.sid, v: nameCut(x?.v), n: nameCut(x?.n), self: true, at: +k.paired || 0 }); } catch (er) { }
  }
  if (auto && S.length && P.base.length) {
    const { matchRoster } = await import('./names.js'), M = matchRoster(P.base, S.map((x, i) => ({ id: i, v: x.v, n: x.n })));
    const ex = [...M.byPerson].filter(([, m]) => m.exact);
    if (ex.length) {
      for (const [i, m] of ex) await H.api('ut_merge', { id: P.cid, from: S[i].sid, to: P.base[m.idx].sid });
      H.toast(ex.length === 1 ? `⇄ ${H.esc(S[ex[0][0]].v)} ${H.esc(S[ex[0][0]].n)} der Namensliste zugeordnet` : `⇄ ${ex.length} selbst eingetragene Namen der Namensliste zugeordnet`, 4000);
      const R2 = await H.api('ut_class', { id: P.cid }); Object.assign(P, { couplings: R2.couplings, units: R2.units, now: R2.now, c: R2.class });
      return loadSelfs(H, P, R2, false);
    }
  }
  S.sort((a, b) => `${a.n} ${a.v}`.localeCompare(`${b.n} ${b.v}`, 'de'));
  P.selfs = S; P.roster = [...P.base, ...S];
}
/* Leih-iPads: wer abgemeldet wurde (15 Minuten ohne Eingabe, nach 100 Minuten) und sich noch nicht wieder angemeldet hat;
   zweite Zugänge (Safari über ByCS neben dem Symbol „pathfinder“) – bis die Lehrkraft sie gesehen hat */
/** Mehrere gleichartige Meldungen: eine Zeile mit Zusammenfassung und Sammelknopf, die einzelnen Zeilen aufklappbar (ab 2) */
const foldRows = (P, key, rows, sum, allBtn) => rows.length < 2 ? rows.join('') : `<div class="u-inbrow u-inbsum"><span>${sum}</span><span class="sp"></span>${allBtn}</div>
    <details class="u-inbd"${P.fold?.[key] ? ' open' : ''}><summary data-fold="${key}">Einzeln ansehen</summary>${rows.join('')}</details>`;
const LEIH_SEEN = cid => { try { return new Set(JSON.parse(sessionStorage.getItem('probe-leihseen-' + cid) || '[]')); } catch (e) { return new Set(); } };
function leihHtml(H, P) {
  const { esc } = H, nm = sid => { const r = P.roster.find(x => x.sid === sid); return r ? `${r.v} ${r.n}` : 'Jemand'; }, seen = LEIH_SEEN(P.cid);
  const hm = t => new Date(t * 1000).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
  const O = (P.outs || []).filter(o => !P.dev.get(o.sid)?.paired && !seen.has(o.sid + ':' + o.out_at)), N = P.notes || [];
  if (!O.length && !N.length) return '';
  return `${O.length ? `<div class="u-inb u-leihout"><div class="u-inbh"><b>Abgemeldet</b><span class="sp"></span>${tafelOn(P) ? '' : '<button class="btn sm" data-ltafel="1">▣ Tafel-QR-Code zeigen</button>'}</div>
    ${(() => { const rows = O.map(o => `<div class="u-inbrow"><span><b>${esc(nm(o.sid))}</b> ${o.out_reason === 'zeit' ? `wurde nach 100 Minuten abgemeldet (${hm(+o.out_at)})` : `war 15 Minuten inaktiv und wurde abgemeldet (${hm(+o.out_at)})`} – muss den Tafel-QR-Code erneut scannen.</span><button class="btn sm ghost" data-lseen="${esc(o.sid + ':' + o.out_at)}" title="Ausblenden" aria-label="Ausblenden">✕</button></div>`);
      const ts = O.map(o => +o.out_at), a = hm(Math.min(...ts)), z = hm(Math.max(...ts)), zeit = O.every(o => o.out_reason === 'zeit'), inak = O.every(o => o.out_reason !== 'zeit');
      return foldRows(P, 'out', rows, `<b>${O.length} Kinder abgemeldet</b> – ${inak ? '15 Minuten inaktiv' : zeit ? 'nach 100 Minuten' : 'inaktiv oder nach 100 Minuten'} (${a === z ? a : a + '–' + z}); sie scannen den Tafel-QR-Code erneut.`, '<button class="btn sm" data-lseenall="1">Alle ausblenden</button>'); })()}</div>` : ''}
    ${N.length ? `<div class="u-inb"><div class="u-inbh"><b>Neu seit deinem letzten Besuch</b></div>
    ${foldRows(P, 'notes', N.map(x => `<div class="u-inbrow"><span><b>${esc(nm(x.sid))}</b> nutzt pathfinder jetzt zusätzlich in Safari (über ByCS angemeldet, ${new Date(+x.paired * 1000).toLocaleString('de-DE', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}).</span>
      <button class="btn sm" data-lnote="ok" data-k="${+x.id}">In Ordnung</button><button class="btn sm ghost danger" data-lnote="off" data-k="${+x.id}" title="Nur diesen Zugang in Safari abmelden – pathfinder im Symbol bleibt gekoppelt">Safari abmelden</button></div>`), `<b>${N.length} Kinder</b> nutzen pathfinder jetzt zusätzlich in Safari (über ByCS angemeldet).`, '<button class="btn sm" data-lnoteall="1">Alle in Ordnung</button>')}</div>` : ''}`;
}
/** neue Bearbeitungsstände holen und entschlüsseln; true, wenn sich etwas geändert hat */
/* Inbox: Geräte der mit dem Schülerverzeichnis verbundenen Kinder mit dem Kursschlüssel versorgen (inbox.js) – beim Öffnen des Kurses und
   danach etwa jede Minute. Weitere Geräte eines Kindes stehen oben im Kurs, bis du sie gesehen hast („Neu seit deinem letzten Besuch“). */
async function inboxRefresh(H, P) {
  if (P.c.kind === 'sol' || P.inboxBusy) return; P.inboxBusy = true;
  try { const r = await inboxSync(H, P.cid, { D: P.D, ukey: P.ukey }), sig = JSON.stringify([r.neu, r.held, r.n, r.jung]); if (sig !== P.inboxSig) { P.inbox = r; P.inboxSig = sig; const el = $('#uInbox'); if (el) el.innerHTML = inboxHtml(H, P); } }
  catch (er) { } finally { P.inboxBusy = false; }
}
/** Textmitteilung in den Briefkasten (pathfinder): ganze Klasse oder einzelne Kinder mit Briefkasten (verbunden, versorgtes Gerät) */
function msgDialog(H, P) {
  const { esc, dialog, toast } = H, R = (P.D?.roster || []).filter(r => r.st && !r.test).sort((a, b) => (a.n + a.v).localeCompare(b.n + b.v, 'de'));
  const has = r => r.dev?.some(d => !d.x), ok = R.filter(has);
  if (!ok.length) { toast('In diesem Kurs hat noch kein Kind einen Briefkasten in pathfinder (Kärtchen mit ByCS verknüpft, Kurs mit dem Schülerverzeichnis verbunden, ab Jahrgang 8, pathfinder einmal über ByCS geöffnet).', 9000); return; }
  const d = dialog('✉ Mitteilung in den Briefkasten', `<p class="help">Die Mitteilung landet im Briefkasten von pathfinder und verschwindet dort nach 14 Tagen. Lesen kann sie, wer das iPad des Kindes entsperrt in der Hand hat – also nichts Vertrauliches hineinschreiben. Wer Mitteilungen eingeschaltet hat, bekommt „pathfinder hat Post!“. Absender: dein Kürzel. Antworten können die Kinder nicht.</p>
    <label class="f">Text<textarea id="mTx" rows="5" maxlength="1000" placeholder="z. B. Bringt morgen bitte euer Geodreieck mit."></textarea></label><p class="help" id="mN" style="text-align:right;margin:2px 0 0">0 / 1000</p>
    <div class="pa-mode" role="radiogroup"><label><input type="radio" name="mM" value="all" checked> Ganze Klasse <span class="help">(${ok.length} ${ok.length === 1 ? 'Kind' : 'Kinder'} mit Briefkasten)</span></label><label><input type="radio" name="mM" value="sel"> Einzelne Schüler:innen</label></div>
    <div class="pa-list" hidden>${R.map(r => has(r) ? `<label><input type="checkbox" value="${esc(r.sid)}"> ${esc(r.n)}, ${esc(r.v)}</label>` : `<label class="off" title="Kein Briefkasten in pathfinder"><input type="checkbox" disabled> ${esc(r.n)}, ${esc(r.v)} <span class="help">– kein Briefkasten</span></label>`).join('')}</div>
    <div class="btns" style="justify-content:flex-end"><button class="btn ghost" data-close>Abbrechen</button><button class="btn pri" data-mgo>✉ Schicken</button></div>`);
  const tx = d.el.querySelector('#mTx'), list = d.el.querySelector('.pa-list'), go = d.el.querySelector('[data-mgo]');
  const sel = () => d.el.querySelector('[name=mM]:checked').value === 'sel' ? [...list.querySelectorAll('input:checked')].map(i => i.value) : null;
  const upd = () => { const s = sel(), n = s ? s.length : ok.length; list.hidden = !s; d.el.querySelector('#mN').textContent = `${tx.value.length} / 1000`;
    go.disabled = !tx.value.trim() || !n; go.textContent = `✉ ${!s ? 'An alle schicken' : n === 1 ? 'An 1 Kind schicken' : `An ${n} Kinder schicken`}`; };
  d.el.oninput = upd; d.el.onchange = upd; upd(); setTimeout(() => tx.focus(), 50);
  go.onclick = async () => {
    go.disabled = true;
    try { const r = await H.withBusy('Wird zugestellt …', () => inboxMitteilung(H, P.cid, tx.value, sel()));
      if (r.nokey) { toast('Dafür fehlt dir noch der Lehrkräfte-Schlüssel der Schule.', 6000); go.disabled = false; return; }
      d.close(); toast(r.sent ? `✉ ${r.kids === 1 ? '1 Kind hat' : r.kids + ' Kinder haben'} Post (${r.sent} ${r.sent === 1 ? 'Gerät' : 'Geräte'})` : 'Niemand erreicht – die Geräte sind gesperrt oder gehören zu Jahrgang 5–7.', 6000);
    } catch (er) { go.disabled = false; toast('⚠ ' + esc(er.message), 6000); }
  };
}
function inboxHtml(H, P) {
  const { esc } = H, I = P.inbox; if (!I) return '';
  const jung = I.jung?.length ? `<p class="help u-inbjung">${ic('info')} ${I.jung.length === 1 ? `${esc(I.jung[0])} steht` : `${I.jung.length} verbundene Kinder stehen`} im Schülerverzeichnis in Jahrgang 5–7: Dort sind die iPads geteilt, deshalb kommt der Kurs nicht von selbst – ${I.jung.length === 1 ? 'es koppelt' : 'sie koppeln'} sich per QR-Code.${I.jung.length > 1 ? ` <span title="${esc(I.jung.join(', '))}">(wer?)</span>` : ''}</p>` : '';
  if (!I.neu.length && !I.held?.length) return jung;
  const N = I.neu.filter(x => !x.sus), A = I.neu.filter(x => x.sus); // A: auffällig viele neue Geräte – schon versorgt, nur Warnung (nie gesammelt „gesehen“)
  const row = x => `<div class="u-inbrow${x.sus ? ' u-inbsus' : ''}"><span>${ic(x.sus ? 'warn' : 'phone')} <b>${esc(x.name)}</b> – ${x.sus ? `auffällig viele neue Geräte (${x.sus} in 7 Tagen) – dieses ist schon im Kurs. Gehört es nicht dem Kind, sperre es.` : x.first ? 'neu gekoppelt' : 'weiteres Gerät'} <span class="help">(${esc(schedT(x.at))})</span></span><span class="sp"></span>
    <button class="btn sm" data-ib="ok" data-sid="${esc(x.sid)}" data-k="${x.k}">Gesehen</button><button class="btn sm ghost danger" data-ib="sperren" data-sid="${esc(x.sid)}" data-k="${x.k}" title="Dieses Gerät bekommt keine Kurse mehr; alle Geräte des Kindes werden in diesem Kurs abgemeldet (neu koppeln mit QR-Code)">Gerät sperren</button></div>`;
  const hrow = x => `<div class="u-inbrow u-inbsus"><span>${ic('warn')} <b>${esc(x.name)}</b> – auffällig viele neue Geräte, dieses ist noch nicht versorgt <span class="help">(${esc(schedT(x.at))})</span></span><span class="sp"></span>
    <button class="btn sm" data-ib="frei" data-sid="${esc(x.sid)}" data-k="${x.k}">Freigeben</button><button class="btn sm ghost danger" data-ib="ablehnen" data-sid="${esc(x.sid)}" data-k="${x.k}" title="Dieses Gerät bekommt keine Kurse über die Inbox">Ablehnen</button></div>`;
  return `<div class="u-inb"><b>Neu seit deinem letzten Besuch</b><span class="help"> – über das Schülerverzeichnis ohne Scan in den Kurs gekommen${A.length || I.held?.length ? '' : ', nichts zu tun'}</span>${(I.held || []).map(hrow).join('')}${A.map(row).join('')}${N.length ? foldRows(P, 'neu', N.map(row), `${ic('phone')} <b>${N.length} ${N.every(x => x.first) ? 'neu gekoppelt' : 'Geräte neu im Kurs'}</b> (${esc(N.slice(0, 3).map(x => x.name).join(', '))}${N.length > 3 ? ' …' : ''})`, '<button class="btn sm" data-iball="1">Alle gesehen</button>') : ''}</div>${jung}`;
}
/** Individuelle Challenges: Zuteilung „Kennung → Stationen“ aus dem verschlüsselten Lernpfad (nur hier im Browser), je Einheit und Fassung einmal laden */
async function loadAssign(H, P) {
  P.asg = P.asg || new Map(); let ck = null;
  for (const u of P.units.filter((x, i) => x.form === 'challenge' && (x.status !== 'beendet' || P.showOld || i < 40))) {
    const c = P.asg.get(u.id); if (c && c.v === +u.doc_v) continue;
    try { ck = ck || await classKey(H, P); const d = await H.K.openExamDoc(ck, (await H.api('ut_unit', { unit: u.id, op: 'doc' })).doc_enc);
      P.asg.set(u.id, { v: +u.doc_v, a: d.assign || null, t: Object.fromEntries((d.stations || []).map(st => [st.id, d.verb?.nr?.[st.id] ? 'A' + d.verb.nr[st.id] : st.title])) });
    } catch (er) { P.asg.set(u.id, { v: +u.doc_v, a: null }); }
  }
}
const asgOf = (P, u) => P.asg?.get(u.id)?.a || null;
/** Der Lernstand kommt vom Schüler-Gerät (für die Lehrkraft verschlüsselt, vom Server nicht prüfbar) – verschlüsselt heißt nicht vertrauenswürdig:
 *  Die Zusammenfassung `sum` geht an vielen Stellen als Zahl ins HTML, deshalb hier Zahlen erzwingen und Kennungen/Titel auf Text kürzen. */
const sumZahl = x => typeof x === 'number' && Number.isFinite(x) ? x : 0;
export function sumOk(m) {
  if (!m || typeof m !== 'object' || Array.isArray(m)) return undefined;
  const o = {}; if (typeof m.pct === 'number' && Number.isFinite(m.pct)) o.pct = m.pct;
  for (const k of ['mins', 'total', 'solved', 'files', 'lines']) if (k in m) o[k] = sumZahl(m[k]);
  if (Array.isArray(m.st)) o.st = m.st.slice(0, 300).filter(y => y && typeof y === 'object').map(y => ({ id: String(y.id ?? '').slice(0, 80), t: String(y.t ?? '').slice(0, 300), n: sumZahl(y.n), of: sumZahl(y.of), tips: sumZahl(y.tips), sols: sumZahl(y.sols), v: !!y.v }));
  else if ('pct' in o) o.st = [];
  if ('pct' in o) { o.total = o.total || 0; o.solved = o.solved || 0; o.mins = o.mins || 0; }
  return o;
}
const standOk = d => { const q = d && typeof d === 'object' && !Array.isArray(d) ? d : {}; if ('sum' in q) { const m = sumOk(q.sum); if (m) q.sum = m; else delete q.sum; } return q; };
async function pull(H, P) {
  await loadAssign(H, P);
  const r = await H.api('ut_status', { id: P.cid, since: P.since }); P.now = r.now; let ch = false;
  P.lz = r.lz || null; P.lzHelp = r.lz_help || []; P.lzOff = r.now - Date.now() / 1000; // Lernzeit: Karte zeichnet drawLive bei jedem Abgleich neu (Abspielkopf)
  P.dev = new Map(r.devices.map(d => [d.sid, { seen: +d.seen || 0, paired: !!+d.paired, pause: +d.pause || 0 }]));
  // neu über den Tafel-Code bzw. ein Leih-iPad angemeldet: Namen entschlüsseln und genaue Treffer der Namensliste zuordnen (loadSelfs) – in jeder Ansicht,
  // die abfragt (Kurs, Übersicht, Live-Ansicht); sonst sah ein Kind seine Zuteilung erst, wenn die Lehrkraft zufällig die Kursansicht öffnete
  { const neu = P.roster && !P.selfBusy ? [...P.dev].filter(([s, d]) => s[0] === 'T' && d.paired && !P.roster.some(x => x.sid === s) && !(P.selfTried || (P.selfTried = new Set())).has(s)).map(([s]) => s) : [];
    if (neu.length) { P.selfBusy = true; neu.forEach(s => P.selfTried.add(s)); // nur neue Kennungen, ohne Neuzeichnen (das macht die jeweilige Ansicht)
      try { const R = await H.api('ut_class', { id: P.cid }); Object.assign(P, { couplings: R.couplings, units: R.units }); await loadSelfs(H, P, R); ch = true; } catch (er) { } finally { P.selfBusy = false; } } }
  P.outs = r.outs || []; P.notes = r.notes || []; { const h = leihHtml(H, P); if (h !== P.leihH) { P.leihH = h; const el = $('#uLeih'); if (el) el.innerHTML = h; } } // auch: wieder angemeldet → Zeile weg
  for (const x of r.progress) {
    let d = null; try { d = standOk(await H.K.open(H.S.priv, x.data_enc)); } catch (er) { continue; }
    const hk = x.unit_id + ':' + x.sid; P.hand = P.hand || new Map(); // Freitext/Handschrift (Fotos) kommen nur, wenn sie neu sind
    if (x.hand_enc) try { P.hand.set(hk, (await H.K.open(H.S.priv, x.hand_enc)).ans || {}); } catch (er) { }
    if (P.hand.has(hk) && d.prog) d.prog = { ...d.prog, ans: P.hand.get(hk) };
    if (!P.prog.has(+x.unit_id)) P.prog.set(+x.unit_id, new Map());
    P.prog.get(+x.unit_id).set(x.sid, { ...d, updated: +x.updated, submitted: x.submitted ? +x.submitted : null }); ch = true;
  }
  const fs = JSON.stringify(r.fokus || []); if (fs !== P.fokSig) { P.fokSig = fs; ch = true; P.fok = new Map(); // Fokus verlassen: je Einheit und Kennung Anzahl, zuletzt, Zeitpunkte der letzten Stunde
    for (const f of r.fokus || []) { if (!P.fok.has(+f.unit_id)) P.fok.set(+f.unit_id, new Map()); P.fok.get(+f.unit_id).set(f.sid, { n: +f.n, last: +f.last, recent: String(f.recent || '').split(',').filter(Boolean).map(Number).sort((a, b) => a - b) }); } }
  const sig = JSON.stringify((r.anns || []).map(a => [a.id, a.seen.length]));
  if (sig !== P.annSig) { P.annSig = sig; ch = true; P.anns = r.anns || []; P.annT = P.annT || new Map();
    for (const a of P.anns) if (!P.annT.has(a.id)) try { P.annT.set(a.id, (await H.K.openExamDoc(await ukeyOf(H, P, P.units.find(u => u.id === a.unit_id)), a.text_enc)).t || ''); } catch (er) { P.annT.set(a.id, '…'); } }
  { const tv = P.teams?.v; await TM.teamsSync(H, P); if (P.teams?.v !== tv) ch = true; } // Teams der Lernzeit: holen bzw. beim Start einmal auslosen
  P.since = r.now - 1; return ch;
}
const ago = (now, t) => !t ? '–' : now - t < 75 ? 'gerade aktiv' : now - t < 3600 ? `vor ${Math.round((now - t) / 60)} min` : now - t < 86400 ? `vor ${Math.round((now - t) / 3600)} h` : new Date(t * 1000).toLocaleDateString('de-DE');
const forSid = (u, sid) => !u.targets || (JSON.parse(u.targets) || []).includes(sid);
/* ---------- Tabellen sortieren (Live-Ansicht, beendete Einheit, Bearbeitungsstatistik): Überschrift antippen, nochmal = andersherum; auf dem Gerät gemerkt ---------- */
let USORT = (() => { try { return JSON.parse(localStorage.getItem('probe.usort') || '{}') || {}; } catch (e) { return {}; } })(); // { live: {k, d}, stat: {k, d} }
const usortSet = (tab, k) => { const c = USORT[tab]; USORT[tab] = c?.k === k ? { k, d: -c.d } : { k, d: 1 }; try { localStorage.setItem('probe.usort', JSON.stringify(USORT)); } catch (e) { } };
const rName = r => `${r.n || ''} ${r.v || ''}`.toLowerCase();
/** sortiert nach val(r) (Zahl oder Text); ohne Wert (null: noch nicht begonnen) immer unten, nach Namen */
function usorted(R, tab, val) {
  const c = USORT[tab]; if (!c?.k) return R;
  const has = [], none = []; for (const r of R) { const v = c.k === 'name' ? rName(r) : val(r, c.k); (v == null ? none : has).push([r, v]); }
  has.sort((a, b) => (typeof a[1] === 'string' ? a[1].localeCompare(b[1], 'de') : a[1] - b[1]) * c.d || rName(a[0]).localeCompare(rName(b[0]), 'de'));
  return [...has, ...none.sort((a, b) => rName(a[0]).localeCompare(rName(b[0]), 'de'))].map(x => x[0]);
}
/** antippbare Überschrift mit ▲/▼ */
const escA = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); // Spaltenschlüssel können Stations-Kennungen vom Schüler-Gerät enthalten
const sth = (tab, k, label, attrs = '', cls = '') => { const c = USORT[tab], on = c?.k === k;
  return `<th${attrs} class="u-sort${cls ? ' ' + cls : ''}${on ? ' on' : ''}" data-usort="${escA(tab)}|${escA(k)}" role="button" tabindex="0" aria-sort="${on ? (c.d > 0 ? 'ascending' : 'descending') : 'none'}"${/title=/.test(attrs) ? '' : ' title="Sortieren"'}>${label}<i class="u-arr" aria-hidden="true">${on ? (c.d > 0 ? '▲' : '▼') : '↕'}</i></th>`; };
/* ---------- Kursansicht: Menü „Mehr“, einklappbare Abschnitte (Stand je Kursansicht in P.sec) ---------- */
/** Menü wie in der Auswertung: schließt bei Tipp daneben, bei Auswahl und mit Esc */
export function menuWire(b, m) {
  if (!b || !m) return;
  const close = () => { m.hidden = true; b.setAttribute('aria-expanded', 'false'); document.removeEventListener('pointerdown', off, true); document.removeEventListener('keydown', esc_); };
  const off = ev => { if (!m.contains(ev.target) && !b.contains(ev.target)) close(); };
  const esc_ = ev => { if (ev.key === 'Escape') { close(); b.focus(); } };
  b.onclick = () => { if (!m.hidden) return close(); m.hidden = false; b.setAttribute('aria-expanded', 'true'); setTimeout(() => { document.addEventListener('pointerdown', off, true); document.addEventListener('keydown', esc_); }); };
  m.addEventListener('click', ev => { if (ev.target.closest('button')) close(); });
}
/** offen oder zu: Kopplung offen, solange noch niemand gekoppelt ist; Vorbereitet immer offen; Beendet und Statistik zu */
function secOpen(P, k) {
  if (P.sec && k in P.sec) return P.sec[k];
  if (k === 'cpl') return P.c.kind === 'sol' || !P.roster.some(r => P.dev.get(r.sid)?.paired && !isTest(P, r.sid)); // beim SOL-Lernplan ist die Kopplung der ganze Inhalt
  if (k === 'ready') return true; // steht ganz oben und ist das, was als Nächstes startet – immer offen (zuklappen bleibt möglich)
  return false;
}
const pairedN = P => P.roster.filter(r => P.dev.get(r.sid)?.paired && !isTest(P, r.sid)).length; // ohne Testschüler, wie die Größe des Kurses
const cplSum = P => `${pairedN(P)} von ${rosterN(P.base)} ${P.c.leih ? 'angemeldet' : 'gekoppelt'}`;
/** Kopf der Statistik: Zahl der Einheiten und Ø über ihre Klassen-Ø */
function statSum(P) {
  const U = P.units.filter(u => !u.sol && u.status !== 'bereit' && u.form !== 'board' && !asgOf(P, u)), A = U.map(u => agg(P, u)).filter(Boolean);
  return `${U.length} ${U.length === 1 ? 'Einheit' : 'Einheiten'}${A.length ? ` · Ø ${Math.round(A.reduce((a, x) => a + x.avg, 0) / A.length)} %` : ''}`;
}
/** Persönliche QR-Codes und Tafel-QR-Code (im Abschnitt Kopplung; beim SOL-Lernplan oben) */
const qrBtns = (P, open) => `${P.c.leih ? '' : `<button class="btn" id="uQr">${ic('qr')} Persönliche QR-Codes drucken${open ? ` (${open} offen)` : ''}</button>`}<span class="u-tafelbtn"><button class="btn" id="uTafel">${ic('qr')} Tafel-QR-Code</button><button class="linkbtn" id="uWhat" aria-expanded="false">Was ist das?</button>
      <span class="u-tip" id="uTip" role="tooltip" hidden>Mit dem <b>Tafel-QR-Code</b> und der <b>PIN</b> kommen Schüler in die Klasse, die keinen persönlichen QR-Code bekommen haben – z. B. in der ersten Stunde, wenn noch keine Codes gedruckt sind. Sie scannen den Code an der Tafel, geben die PIN und ihren Namen ein und sind gekoppelt. Code und PIN gelten 15 Minuten. Die Namen ordnest du danach der Namensliste zu (gleiche Namen von selbst).</span></span>`;
/* ---------- Seitenmenü des Kurses: Überblick · Lernzeiten · Prüfungen · Noten · Kinder (Prüfungen und Noten seit 24.12.2026 hier; ohne Modul Unterricht: app/klassen.js viewClass) ---------- */
const KTAB = new Map(); // gewählter Bereich je Kurs (nur in dieser Sitzung)
const KTABS = [['ueberblick', 'Überblick', 'chart'], ['lernzeiten', 'Lernzeiten', 'book'], ['pruefungen', 'Prüfungen', 'checkbox'], ['noten', 'Noten', 'trophy'], ['kinder', 'Kinder', 'users']];
/** Inhalt der Kursseite in ein Raster mit Seitenmenü legen – die Abschnitte bleiben dieselben Elemente, das Menü blendet nur ein und aus */
function kursNav(H, P) {
  const { main, esc } = H;
  try { const [c, t] = (sessionStorage.getItem('probe-ktab') || '').split('|'); if (+c === P.cid && KTABS.some(x => x[0] === t)) { KTAB.set(P.cid, t); sessionStorage.removeItem('probe-ktab'); } } catch (e) { } // aus der Übersicht: gleich in den Bereich „Lernzeiten“
  const TABS = KTABS.filter(x => x[0] !== 'pruefungen' || H.S.user.prefs?.pruefungen !== false), t0 = KTAB.get(P.cid), tab = TABS.some(x => x[0] === t0) ? t0 : 'ueberblick'; H.S.exFrom = P.cid;
  const box = document.createElement('div'), body = document.createElement('div'), nav = document.createElement('nav');
  box.className = 'kn'; body.className = 'kn-main'; body.dataset.ktab = tab; nav.className = 'kn-nav'; nav.setAttribute('aria-label', 'Bereiche des Kurses');
  while (main.firstChild) body.appendChild(main.firstChild);
  nav.innerHTML = TABS.map(([k, t, i]) => `<button type="button" data-ktab="${k}"${k === tab ? ' class="on" aria-current="page"' : ''}>${ic(i)}<span>${t}</span></button>`).join('');
  nav.onclick = ev => { const b = ev.target.closest('button[data-ktab]'); if (!b) return; const k = b.dataset.ktab; KTAB.set(P.cid, k); body.dataset.ktab = k;
    nav.querySelectorAll('button').forEach(x => { const on = x === b; x.classList.toggle('on', on); if (on) x.setAttribute('aria-current', 'page'); else x.removeAttribute('aria-current'); });
    if (k === 'kinder') { P.sec = P.sec || {}; P.sec.cpl = true; const f = $('#uCplSec'); if (f) f.open = true; }
    scrollTo({ top: 0 }); };
  if (tab === 'kinder') { const f = $('#uCplSec', body); if (f) f.open = true; }
  // Chronologie mit Karten (bis 23.12.2026 in der Übersicht aller Kurse): steht im Bereich „Lernzeiten“ über der Liste; Antippen springt zur Lernzeit
  const strip = document.createElement('div'); strip.id = 'uStrip'; strip.innerHTML = OVM.kursStrip(H, P);
  const at = $('#uReady', body); if (at) body.insertBefore(strip, at);
  const w = $('.es-wrap', strip); if (w) w.addEventListener('scroll', () => { if (w.clientWidth) P.stripX = w.scrollLeft; }, { passive: true });
  const place = () => { if (w?.clientWidth) w.scrollLeft = P.stripX ?? (w.classList.contains('es-r') ? w.scrollWidth : 0); }; // erst, wenn die Leiste sichtbar im Dokument steht – vorher hat sie keine Breite und bliebe links stehen
  strip.addEventListener('click', ev => {
    if (ev.target.closest('[data-ovadd]')) { ev.stopPropagation(); $('#uStart')?.click(); return; }
    const t = ev.target.closest('[data-ovsel]'); if (!t) return; ev.stopPropagation();
    const key = t.dataset.ovsel.split('|')[1], CG = OVM.courseGroups(P.units, P.lz), g = key === 'lz' ? CG.lz : [...CG.ready, ...CG.past].find(x => x.key === key);
    const to = key === 'lz' ? $('#uLz') : g ? g.units.map(u => document.querySelector(`#uReady [data-utog="${u.id}"], #uRun [data-utog="${u.id}"]`)).find(Boolean) : null;
    const card = to?.closest?.('.u-unit, .card') || to; if (!card) return;
    scrollTo({ top: Math.max(0, card.getBoundingClientRect().top + scrollY - 90), behavior: 'smooth' }); card.classList.remove('ov-flash'); void card.offsetWidth; card.classList.add('ov-flash');
  });
  strip.addEventListener('keydown', ev => { if ((ev.key === 'Enter' || ev.key === ' ') && ev.target.matches?.('[data-ovsel]')) { ev.preventDefault(); ev.target.click(); } });
  box.append(nav, body); main.appendChild(box); place(); nav.addEventListener('click', place); kursEx(H, P, nav);
}
/** Bereiche „Prüfungen“ (Zeitstrahl) und „Noten“ der Kursseite */
function kursEx(H, P, nav) {
  const el = $('#kPr'), no = $('#kNo'), L = P.D.exams || [], end = () => PLI.stripEnd(el); if (!el || !no) return;
  const n = L.filter(e => ['beendet', 'offen', 'geschlossen'].includes(e.status)).length, b = nav.querySelector('[data-ktab="pruefungen"]'); if (b && n) b.insertAdjacentHTML('beforeend', `<span class="chip warn" title="läuft oder ist auszuwerten">${n}</span>`);
  el.innerHTML = `<section class="card"><div class="bar"><h2 style="margin:0">Prüfungen</h2><span class="help">${PLI.exSum(L)}</span><span class="sp"></span><button type="button" class="btn sm pri" data-cx="${P.cid}">${ic('plus')} Prüfung</button></div>${PLI.exStrip(H, L)}</section>`;
  const again = async () => { P.D = await loadClass(H, P.cid); draw(H, P); };
  el.onclick = ev => { PLI.exClick(H, el, ev, { list: L, neu: () => H.exNeu(P.cid), redo: () => again().catch(er => H.toast('⚠ ' + H.esc(er.message))) }).then(d => { if (d) ev.stopPropagation(); }); };
  nav.addEventListener('click', end); end(); P.D.el = no; notenMount(H, P.D, no);
}
/** Kurs bearbeiten (Name, Fach, Namensliste, Nachteilsausgleich) bzw. löschen – im Menü „Mehr“ der Kursseite */
async function kursEdit(H, P) { const D = await loadClass(H, P.cid); classForm(H, D, { onSaved: () => viewUClass(H, P.cid) }); }
function kursDel(H, P) {
  const { esc } = H, n = (P.D.exams || []).length; if (n) return H.toast(`Der Kurs enthält noch ${n} Prüfung${n === 1 ? '' : 'en'}. Lösche sie zuerst oder ordne sie einem anderen Kurs zu.`, 6000);
  const d = H.dialog('Kurs löschen?', `<p><b>${esc(P.c.name)}${P.c.fach ? ' ' + esc(P.c.fach) : ''}</b> wird endgültig gelöscht: Namensliste, eigene Noten, alle Lernzeiten mit den Ständen der Kinder und die Kopplung der iPads.</p><p>Deine Lernpakete und Jahrespläne bleiben.</p><div class="err" id="err"></div><div class="btns"><span class="sp"></span><button class="btn" data-close>Abbrechen</button><button class="btn danger" id="kdGo">Endgültig löschen</button></div>`);
  $('#kdGo', d.el).onclick = async () => { try { await H.api('cl_delete', { id: P.cid }); d.close(); H.toast('Kurs gelöscht'); location.hash = '#/unterricht'; } catch (er) { $('#err', d.el).textContent = er.message; } };
}
function draw(H, P) {
  if (P.ov) return P.ov(false); // große Ansicht in der Übersicht des Moduls Unterricht
  const { main, esc } = H;
  const paired = P.roster.filter(r => P.dev.get(r.sid)?.paired).length, open = P.base.filter(r => !P.dev.get(r.sid)?.paired).length, T = tafelOn(P);
  const SOL = P.c.kind === 'sol'; // Lernplan einer Klasse (Modul SOL): hier nur die Kopplung der Kinder
  main.innerHTML = `${SOL ? `<a class="back" href="#/sol/${P.cid}">‹ Lernplan ${esc(P.c.name)}</a>
    <h1>Lernplan ${esc(P.c.name)} · Kinder koppeln</h1><p class="sub">Schuljahr ${esc(P.c.schuljahr)} · ${rosterN(P.base)} Kinder${P.selfs.length ? ` · ${P.selfs.length} selbst eingetragen` : ''} · ${paired} gekoppelt <span class="c-lock">🔒 verschlüsselt</span></p>` : `<a class="back" href="#/unterricht">‹ Unterricht</a>
    <h1>${esc(P.c.name)}${P.c.fach ? ' ' + esc(P.c.fach) : ''}</h1><p class="sub">Schuljahr ${esc(P.c.schuljahr)} · ${rosterN(P.base)} Schüler:innen${P.base.length > rosterN(P.base) ? ` · ${P.base.length - rosterN(P.base)} Testschüler` : ''}${P.selfs.length ? ` · ${P.selfs.length} selbst eingetragen` : ''} · ${paired} ${P.c.leih ? 'angemeldet · <span class="chip" title="Anmeldung jede Stunde mit dem Tafel-QR-Code und Namen; auf den iPads bleibt nichts">🔄 Leih-iPads</span>' : 'gekoppelt'} <span class="c-lock">🔒 Namen und Stände nur für dich lesbar</span></p>`}
    ${SOL ? `<div class="bar u-bar2">${qrBtns(P, open)}</div>` : `<div class="bar u-bar1"><button class="btn pri" id="uStart" title="Neue Lernzeit: neu mit KI, aus deinen Lernpaketen oder selbst – in der Stunde startest du sie mit „▶ Starten“">${ic('plus')} Lernzeit</button><button class="btn" id="uPlay" title="pathfinder als Testschüler in einem neuen Tab öffnen – so, wie die Kinder den Kurs sehen">${ic('play')} pathfinder-Vorschau</button>${P.c.leih ? `<button class="btn" data-mtafel="1" title="Leih-iPads: Die Kinder melden sich jede Stunde mit diesem Code, der PIN und ihrem Namen an">${ic('qr')} Tafel-QR-Code</button>` : ''}
      <div class="ev-more u-more"><button class="btn" id="uMore" aria-haspopup="menu" aria-expanded="false">Mehr${SOL ? '' : ` <span class="chip warn u-wnew" title="Kinder haben gemeldet, mit wem es nicht klappt – unter „Separationen“"${TM.wishNew(P) ? '' : ' hidden'}>${TM.wishNew(P) || ''} neu</span>`} ${ic('down')}</button>
      <div class="ev-menu u-menu" id="uMenu" role="menu" hidden>${darfMitteilen(H) ? `<button role="menuitem" id="uMsg" title="Kurze Textmitteilung in den Briefkasten von pathfinder – an alle Kinder des Kurses oder an einzelne (vorerst nur für Lehrkräfte mit Admin-Benachrichtigungen)">${ic('mail')} Mitteilung in den Briefkasten …</button>` : ''}<button role="menuitem" id="uSol" title="SOL-Auftrag für den Lernplan der Klasse – geht an die Kinder dieses Kurses">${ic('plus')} SOL-Auftrag</button><button role="menuitem" id="uApps" title="Apps, die die Schüler dieses Kurses im pathfinder frei nutzen dürfen">${ic('apps')} Apps für diesen Kurs${(P.c.apps || []).length ? ` (${P.c.apps.length})` : ''}</button><button role="menuitem" id="uReq" title="Kopien zum Übernehmen und mit dir geteilte Projekte">${ic('inbox')} Anfragen und geteilte Projekte</button><hr><button role="menuitem" id="uKcfg" title="Vorgaben für neue Lernzeiten in diesem Kurs: Dauer, Eigenarbeit, Teams, Pflichtpause">${ic('sliders')} Vorgaben für Lernzeiten …</button><button role="menuitem" id="uSepM" title="Kinder, die auf keinen Fall zusammenarbeiten sollen – beim Auslosen der Teams">${ic('shield')} Separationen …${TM.wishNew(P) ? ` <span class="chip warn u-wnew">${TM.wishNew(P)} neu</span>` : ''}</button>${P.c.leih ? '' : `<hr><button role="menuitem" data-mtafel="1">${ic('qr')} Tafel-QR-Code</button><button role="menuitem" data-mqr="1">${ic('qr')} Persönliche QR-Codes drucken${open ? ` (${open} offen)` : ''}</button>`}<hr><button role="menuitem" id="uKed" title="Name, Fach, Namensliste und Nachteilsausgleich">${ic('edit')} Kurs bearbeiten …</button><button role="menuitem" class="danger" id="uKdel">${ic('trash')} Kurs löschen …</button></div></div>
      <span class="sp"></span><button class="btn u-reqtop" id="uReqTop" title="Kopien zum Übernehmen und mit dir geteilte Projekte"${shareN(P) ? '' : ' hidden'}>${ic('inbox')} Anfragen${shareBadge(P)}</button></div>`}
    ${T ? `<div class="u-tafel-on">▣ Tafel-Code aktiv – noch <b data-tleft>${Math.max(1, Math.ceil((T.until - Date.now()) / 60000))} min</b>${T.pin ? ` · PIN <b>${esc(T.pin)}</b>` : ''}<span class="sp"></span>${T.pin ? '<button class="btn sm" data-tshow="1">Anzeigen</button>' : ''}<button class="btn sm ghost danger" data-tend="1">Beenden</button></div>` : ''}
    ${P.selfs.length ? `<div class="u-selfs">✎ <b>${P.selfs.length}</b> ${P.selfs.length === 1 ? 'Person hat sich' : 'Personen haben sich'} über den Tafel-QR-Code selbst eingetragen${P.base.length ? ' und ' + (P.selfs.length === 1 ? 'ist' : 'sind') + ' noch keinem Namen der Klasse zugeordnet' : ''}.<span class="sp"></span><button class="btn sm pri" id="uMerge">⇄ Namen zuordnen</button></div>` : ''}
    ${P.c.leih ? '<style>#uQr, [data-uqr] { display: none !important; }</style><p class="help u-leihinfo">🔄 Leih-iPads: Die Kinder melden sich jede Stunde mit dem <b>Tafel-QR-Code</b>, der PIN und ihrem Namen an – persönliche QR-Codes gibt es hier nicht. Abgemeldet wird nach 15 Minuten ohne Eingabe, nach 100 Minuten, am Ende der Einheit oder mit „Fertig“.</p>' : ''}
    ${SOL ? '' : '<div id="kPr"></div><div id="kNo"></div>'}<div id="uLeih">${leihHtml(H, P)}</div><div id="uInbox">${inboxHtml(H, P)}</div>${SOL ? '' : '<div id="uPlan"></div>'}
    ${SOL ? '' : `<div id="uReady">${runHtml(H, P, 'ready')}</div><div id="uLz">${LZ.lzHtml(H, P)}</div><div id="uRun">${runHtml(H, P)}</div>
    ${P.units.length ? `<details class="card u-fold" data-usec="stat"${secOpen(P, 'stat') ? ' open' : ''}><summary><h2>Bearbeitungsstatistik</h2><span class="help" id="uStatSum">${statSum(P)}</span></summary><div id="uStat">${statHtml(H, P)}</div></details>` : ''}`}
    ${SOL ? '' : '<div id="uSolStat"></div>'}
    <details class="card u-fold" id="uCplSec" data-usec="cpl"${secOpen(P, 'cpl') ? ' open' : ''}><summary><h2>${P.c.leih ? 'Anmeldung' : 'Kopplung'}</h2><span class="help" id="uCplSum">${cplSum(P)}</span></summary>
      ${SOL ? '' : `<div class="bar u-cplbar">${qrBtns(P, open)}</div>`}
      ${P.c.leih ? '' : `<p class="help">Jede Schülerin, jeder Schüler scannt einmal den eigenen QR-Code – danach ist das iPad mit ${SOL ? 'dem Lernplan der Klasse' : 'diesem Kurs'} gekoppelt (Symbol „pathfinder“ auf dem Home-Bildschirm). Ein QR-Code gilt nur einmal; für ein neues oder zweites Gerät am Namen einen neuen erzeugen.</p>`}
      <div id="uCpl">${couplingHtml(H, P)}</div></details>`;
  if (!SOL) { kursNav(H, P); JP.planMount(H, P, () => P.sec && 'plan' in P.sec ? P.sec.plan : true, { neu: o => newFromPlan(H, P, o), put: lp => prepInKurs(H, P, lp), open: (lp, slot) => openFromPlan(H, P, lp, slot), weg: () => { P.jp = null; reload(H, P).catch(() => { }); }, exam: o => H.exNeu(P.cid, o) }); } // Seitenmenü des Kurses; Jahresplan (freiwillig) im Überblick, dort aufgeklappt
  if (!SOL) $('#uSol').onclick = () => import('./sol.js').then(M => M.taskFromKurs(H, P.cid));
  if ($('#uMsg')) $('#uMsg').onclick = () => msgDialog(H, P);
  if (!SOL) import('./sol.js').then(M => M.kursSolStat(H, P.cid, $('#uSolStat'))).catch(() => { });
  // KollaBoard-Knopf ausgeblendet (12.12.2026, Wunsch des Nutzers): soll später als probe-App mit gemeinsamem Kanal wiederkommen.
  // Bestehende Boards lassen sich weiter öffnen und beenden; boardDialog bleibt dafür im Code.
  if (!SOL && $('#uBoard')) $('#uBoard').onclick = () => boardDialog(H, P);
  if (!SOL) { $('#uKcfg').onclick = () => TM.kcfgDialog(H, P); $('#uSepM').onclick = () => TM.sepDialog(H, P, () => { const n = TM.wishNew(P); document.querySelectorAll('.u-wnew').forEach(e => { e.hidden = !n; e.textContent = n ? `${n} neu` : ''; }); }); $('#uStart').onclick = () => lzNew(H, P); $('#uApps').onclick = () => classApps(H, P); $('#uKed').onclick = () => kursEdit(H, P).catch(er => H.toast('⚠ ' + H.esc(er.message))); $('#uKdel').onclick = () => kursDel(H, P); $('#uReq').onclick = () => sharesDialog(H, P); $('#uReqTop').onclick = () => sharesDialog(H, P); menuWire($('#uMore'), $('#uMenu')); }
  $('#uQr') && ($('#uQr').onclick = () => qrDialog(H, P, P.base.filter(r => !P.dev.get(r.sid)?.paired).map(r => r.sid)));
  $('#uPlay') && ($('#uPlay').onclick = () => playPreview(H, P));
  $('#uTafel').onclick = () => tafelOn(P)?.pin ? showBoard(H, P) : openTafel(H, P);
  $('#uWhat').onclick = () => { const t = $('#uTip'), o = t.hidden; t.hidden = !o; $('#uWhat').setAttribute('aria-expanded', String(o)); };
  $('#uMerge') && ($('#uMerge').onclick = () => mergeDialog(H, P));
  main.onclick = ev => onClick(H, P, ev);
  main.onkeydown = ev => { if ((ev.key === 'Enter' || ev.key === ' ') && ev.target.matches?.('th[data-usort]')) { ev.preventDefault(); ev.target.click(); }
    if ((ev.key === 'Enter' || ev.key === ' ') && ev.target.matches?.('[role=button][data-utog],[role=button][data-lzall]')) { ev.preventDefault(); ev.target.click(); }
    if (ev.key === 'Escape' && P.umore) { const id = P.umore; P.umore = 0; drawLive(H, P); $(`[data-umore="${id}"]`)?.focus(); } };
}
/** offen/zu je Einheit (nur auf diesem Gerät); Standard: laufende offen, beendete zu – eine Challenge für Schnellere bleibt zu, solange ihr Lernpfad läuft */
const UOPEN_KEY = 'probe.uopen', uOpenMap = () => { try { return JSON.parse(localStorage.getItem(UOPEN_KEY) || '{}'); } catch (e) { return {}; } };
const ACTIVE = u => u.status === 'laeuft' || u.status === 'pausiert';
const uIsOpen = (u, P) => !!uOpenMap()[u.id]; // beim Öffnen der Kursansicht alles zugeklappt; aufgeklappt bleibt, solange man in der Ansicht ist
function uToggle(u, P) { const m = uOpenMap(); m[u.id] = uIsOpen(u, P) ? 0 : 1; try { localStorage.setItem(UOPEN_KEY, JSON.stringify(m)); } catch (e) { } }
const UDONE_MAX = 10; // beendete Einheiten ohne „Ältere anzeigen“
/** Kurzinfo für die Kopfzeile: Abgaben und Ø-Fortschritt bzw. bei JPad Code und Läufe */
function unitInfo(P, u) {
  const M = P.prog.get(u.id) || new Map();
  if (u.form === 'jpad') return `${M.size} mit Code · ${[...M.values()].filter(x => x.run).length} ausgeführt`;
  const AS = asgOf(P, u), n = AS ? Object.values(AS).filter(x => x.length).length : rosterOf(P, u).filter(r => forSid(u, r.sid)).length || M.size, sub = [...M.values()].filter(x => x.submitted).length, A = agg(P, u);
  return `${sub}/${n} abgegeben${A ? ` · Ø ${A.avg} %` : ''}`;
}
const dShort = t => new Date(t * 1000).toLocaleDateString('de-DE', { day: 'numeric', month: 'numeric' });
/** Karte einer Einheit; parts: nur Knöpfe und aufgeklappter Inhalt (für die Karte „Lernzeit“) */
/** „An andere Lernzeit hängen …“: Ziel wählen; die Einheit kommt als Pflicht dazu, ihre Challenge für Schnellere wandert mit */
function moveDialog(H, P, u) {
  const { esc, api, toast, dialog } = H, T = moveTargets(P, u).sort((a, b) => (+b.start_at || +b.started) - (+a.start_at || +a.started));
  const day = x => new Date((+x.start_at || +x.started) * 1000).toLocaleDateString('de-DE', { weekday: 'short', day: 'numeric', month: 'numeric' });
  const kids = P.units.filter(x => +x.with_id === u.id || +x.after_id === u.id || P.units.some(y => +y.with_id === u.id && +x.after_id === y.id));
  const d = dialog(`An andere Lernzeit hängen`, `<p class="help" style="margin-top:0">„${esc(u.title || 'Einheit')}“ kommt als <b>Pflicht</b> in die gewählte Lernzeit${kids.length ? ` – mit ${kids.map(x => `„${esc(x.title || '')}“`).join(', ')}` : ''}. ${u.status === 'bereit' ? 'Sie startet dann mit dieser Lernzeit.' : 'Bei beendeten Einheiten ändert sich nur, wie sie zusammen angezeigt werden.'}</p>
    <div class="u-mvl">${T.map(x => `<button type="button" class="u-mvt" data-to="${x.id}"><b>${esc(x.title || 'ohne Titel')}</b><span class="help">${esc(day(x))}${P.units.filter(y => +y.with_id === x.id).length ? ` · mit ${P.units.filter(y => +y.with_id === x.id).length} weiteren` : ''}</span></button>`).join('')}</div><p class="err" id="mvErr"></p>
    <div class="btns"><button class="btn" data-close>Abbrechen</button></div>`);
  d.el.addEventListener('click', async ev => { const b = ev.target.closest('[data-to]'); if (!b) return;
    try { await api('ut_unit', { unit: u.id, op: 'attach', to: +b.dataset.to }); d.close(); toast(`✓ „${esc(u.title || 'Einheit')}“ hängt jetzt an „${esc(T.find(x => x.id === +b.dataset.to)?.title || '')}“`, 5000); await reload(H, P); }
    catch (er) { d.el.querySelector('#mvErr').textContent = er.message; } });
}
async function soloUnit(H, P, u) {
  try { await H.api('ut_unit', { unit: u.id, op: 'solo', ...(u.status === 'bereit' && (u.form === 'lernpfad' || u.form === 'challenge') ? { lz: LZ.lzFromDefaults(P, null, 0) } : {}) });
    H.toast(`✓ „${H.esc(u.title || 'Einheit')}“ ist jetzt eine eigene Lernzeit`, 5000); await reload(H, P); } catch (er) { H.toast(er.message, 6000); }
}
/** Lernzeiten, an die sich u hängen lässt: gleiche Art (vorbereitet bzw. beendet), nicht u selbst und nichts, was an u hängt */
function moveTargets(P, u) {
  const g = x => x.status === 'bereit' ? 'r' : x.status === 'beendet' ? 'e' : '', top = x => { let y = x, n = 0; while (+y.with_id && n++ < 9) { const z = P.units.find(v => v.id === +y.with_id); if (!z) break; y = z; } return y; };
  const me = top(u).id === u.id ? u.id : 0;
  return P.units.filter(x => !+x.with_id && !+x.after_id && !x.sol && x.id !== u.id && x.id !== top(u).id && g(x) && g(x) === g(u) && x.id !== me);
}
function unitCard(H, P, u, { parts = false } = {}) {
  const { esc } = H, st = u.status === 'bereit' ? 'bereit' : u.status === 'pausiert' ? 'pausiert' : u.status === 'laeuft' ? 'laeuft' : 'beendet', live = st === 'laeuft' || st === 'pausiert', ready = st === 'bereit';
  const grpOf = x => x.status === 'bereit' ? 0 : ACTIVE(x) ? 1 : 2, open = uIsOpen(u, P), child = !!u.after_id && P.units.some(x => x.id === +u.after_id && grpOf(x) === grpOf(u));
  const day = t => new Date(t * 1000).toLocaleDateString('de-DE', { weekday: 'short', day: 'numeric', month: 'numeric' });
  const planned = ready && !!u.start_at, endAt = live && u.end_at ? +u.end_at : 0;
  const when = planned ? `geplant ab ${schedT(u.start_at)}${u.end_at ? ` bis ${schedT(u.end_at)}` : ''}` : ready ? `vorbereitet ${day(u.started)}` : live ? `seit ${day(u.started)}${endAt ? ` · <b>läuft bis ${schedT(endAt)}</b>` : ''}` : `${dShort(u.started)}–${u.ended ? dShort(u.ended) : ''}`;
  const ST = { bereit: planned ? 'Geplant' : 'Startklar', laeuft: 'Läuft', pausiert: 'Pausiert', beendet: 'Beendet' };
  // sichtbar bleiben nur die Knöpfe für die Stunde; alles andere im „⋯“ der Einheit (Menü wie „Mehr“ oben)
  const mi = (attr, icon, label, title = '', cls = '') => `<button type="button" role="menuitem" ${attr}${cls ? ` class="${cls}"` : ''}${title ? ` title="${esc(title)}"` : ''}>${ic(icon)} ${label}</button>`;
  const schM = u.after_id ? '' : mi(`data-usched="${u.id}"`, 'alarm', ready ? 'Zeitplan' : st === 'beendet' ? 'Verlängern' : endAt ? 'Ende ändern' : 'Ende planen', ready ? 'Start und Ende festlegen – die Einheit startet und endet dann von selbst' : st === 'beendet' ? 'Mit neuem Ende wieder öffnen' : 'Ende festlegen oder verlängern – die Einheit endet dann von selbst')
    + (endAt ? mi(`data-uext="${u.id}"`, 'redo', 'Ende +1 Tag', `Ende um einen Tag verschieben (${schedT(endAt + 86400)})`) : '');
  const vwM = u.form === 'board' ? '' : mi(`data-uview="${u.id}"`, 'eye', 'Vorlage ansehen', u.form === 'html' ? 'Die Seite so ansehen, wie die Schüler sie bekommen haben' : 'Die Fassung ansehen, die die Schüler bearbeiten – mit allen Lösungen, Tipps und Musterantworten (nur ansehen)');
  // Musterlösung schnell: Lernpfad bzw. Challenge mit „Alles gelöst“ (nur ansehen) – immer sichtbar, solange die Einheit läuft oder pausiert
  // (in der Lernzeit-Karte steht „Lösungen“ in der Zeile selbst)
  const solB = !parts && !ready && ['lernpfad', 'challenge', 'papp'].includes(u.form) ? `<button class="btn sm" data-usol="${u.id}" title="Musterlösung: die Fassung der Klasse mit allen Aufgaben gelöst ansehen – nur ansehen">${ic('check')} Lösungen</button>` : '';
  const vwB = u.form === 'board' ? `<button class="btn sm pri" data-uboard="${u.id}" title="Board ansehen, selbst Kärtchen anheften, Kärtchen entfernen, sperren">${ic('pin')} Board öffnen</button>` : '';
  const nT = u.targets ? (JSON.parse(u.targets) || []).length : 0, tgM = u.after_id || st === 'beendet' ? '' : mi(`data-utg="${u.id}"`, 'users', `Für wen: ${nT ? `${nT} von ${P.roster.length}` : 'ganze Klasse'}`, 'Schüler:innen ergänzen oder entfernen – Entfernte behalten ihren Stand');
  // Förderchallenge nach einer Prüfung (Zuteilung je Kind): statt „Für wen“ Kinder mit eigenen Stationen dazunehmen; Kopie aller Stationen unter „Lernpakete“
  const indiv = !!asgOf(P, u), addM = indiv && st !== 'beendet' ? mi(`data-uadd="${u.id}"`, 'users', 'Kind dazunehmen', 'Kinder ohne Stationen (z. B. bei der Prüfung gefehlt) bekommen Stationen dieser Challenge') : '';
  const cpyM = indiv ? mi(`data-ucopy="${u.id}"`, 'copy', 'Kopie unter „Lernpakete“', 'Die ganze Challenge mit allen Stationen, ohne Zuteilung, unter „Lernpakete“ ablegen') : '';
  const fixM = live && (u.form === 'lernpfad' || u.form === 'challenge') ? mi(`data-ufix="${u.id}"`, 'edit', 'Für die Klasse korrigieren', 'Die Kopie der Klasse im Editor korrigieren – die Kinder bekommen die neue Fassung, ihr Stand bleibt') + (+u.has_prev ? mi(`data-uundo="${u.id}"`, 'undo', 'Vorige Fassung', 'Die vorige Fassung wiederherstellen') : '') : '';
  const delM = ready || st === 'beendet' ? `<hr>${mi(`data-udel="${u.id}"`, 'trash', 'Einheit löschen', ready ? 'Vorbereitete Einheit löschen' : 'Einheit mit allen Bearbeitungsständen löschen – verschwindet auch aus der Statistik', 'danger')}` : '';
  const annB = `<button class="btn sm" data-uann="${u.id}" title="Ansage an die Klasse (alle oder einzelne) – springt auf den iPads von selbst auf">${ic('megaphone')} Ansage</button>`;
  const endB = `<button class="btn sm" data-uend="${u.id}" title="Einheit beenden: Stand einfrieren, Abgaben einsammeln">${ic('stop')} Beenden</button>`;
  const withParent = ready && (+u.after_id || +u.with_id) && P.units.some(x => x.id === (+u.after_id || +u.with_id) && x.status === 'bereit'); // startet mit ihrer Lernzeit
  const vis = ready ? `${withParent ? `<span class="help">${u.with_id ? 'startet mit der Lernzeit' : 'startet mit dem Lernpfad'}</span>` : `<button class="btn sm pri" data-ustart="${u.id}" title="Jetzt starten: der Lernpfad erscheint auf den iPads${u.after_id ? '' : ' – eine angehängte Challenge startet mit'}">${ic('play')} ${planned ? 'Jetzt' : 'Starten'}</button>`}${vwB}`
    : st === 'pausiert' ? `<button class="btn sm pri" data-uresume="${u.id}" title="Weiter geht's: die Kinder arbeiten mit ihrem Stand weiter${u.after_id ? '' : ' (die angehängte Challenge auch)'}">${ic('play')} Fortsetzen</button>${vwB}${solB}${annB}${endB}`
    : live ? `${vwB}${solB}${u.form === 'lernpfad' && !u.after_id ? `<button class="btn sm" data-uplenum="${u.id}" title="Plenumstafel zu diesem Lernpfad zeigen – Uhrzeiten ab jetzt">${ic('board')} Fahrplan</button>` : ''}${annB}${u.after_id && P.units.some(x => x.id === +u.after_id && x.status === 'laeuft') ? '' : `<button class="btn sm" data-upause="${u.id}" title="Pausieren, z. B. bis zur nächsten Stunde: die Kinder sehen die Einheit, können aber nicht weiterarbeiten${u.after_id ? '' : ' (die angehängte Challenge pausiert mit)'}">${ic('pause')} Pausieren</button>`}${endB}`
    : `${vwB}${solB}<button type="button" class="btn sm" data-ureopen="${u.id}" title="Die Einheit läuft wieder – die Schüler arbeiten mit ihrem bisherigen Stand weiter">${ic('play')} Wieder aufnehmen</button>`;
  const lzM = ACTIVE(u) && !u.after_id && !u.with_id && !u.sol && (u.form === 'lernpfad' || u.form === 'challenge') && P.lz?.unit !== u.id ? mi(`data-ulz="${u.id}"`, 'timer', 'Neue Lernzeit', 'Lernzeit für diese Stunde starten: Eröffnung mit der Presi, Eigenarbeit ohne Rückfragen, Abschluss – der Lernpfad läuft weiter') : '';
  const tg2 = indiv ? addM + cpyM : tgM;
  // umhängen: nur vorbereitete und beendete Pflicht-Einheiten; die Challenge für Schnellere wandert mit ihrem Lernpfad
  const canMove = (ready || st === 'beendet') && !+u.after_id && !u.sol && moveTargets(P, u).length;
  const mvM = (canMove ? mi(`data-umove="${u.id}"`, 'link', 'An andere Lernzeit hängen …', 'Als Pflicht in eine andere Lernzeit – was an dieser Einheit hängt, kommt mit') : '')
    + ((ready || st === 'beendet') && +u.with_id && !+u.after_id ? mi(`data-usolo="${u.id}"`, 'swap', 'Als eigene Lernzeit herauslösen', 'Eigene Karte mit eigenem „Starten“ – die Challenge für Schnellere kommt mit') : '');
  const menu = (ready ? (+u.with_id ? '' : schM) + vwM + tg2 + mvM : live ? lzM + schM + vwM + tg2 + fixM : vwM + schM + cpyM + mvM) + delM, mo = P.umore === u.id;
  const btns = vis + (menu ? `<div class="ev-more u-umore"><button type="button" class="btn sm" data-umore="${u.id}" aria-haspopup="menu" aria-expanded="${mo}" aria-label="Weitere Aktionen für „${esc(u.title || 'Einheit')}“" title="Weitere Aktionen">${ic('dots')}</button>${mo ? `<div class="ev-menu u-umenu" role="menu">${menu}</div>` : ''}</div>` : '');
  const body = open ? ready ? (planned ? `<p class="help" style="margin:12px 0 0 40px">Geplant – startet ${esc(schedT(u.start_at))} von selbst auf den iPads${u.end_at ? ` und endet ${esc(schedT(u.end_at))}` : ''}. „▶ Jetzt“ startet sofort.</p>` : '<p class="help" style="margin:12px 0 0 40px">Startklar – die Kinder sehen noch nichts. „▶ Starten“ schickt es auf die iPads.</p>') : u.form === 'board' ? `${annList(H, P, u)}<p class="help" style="margin:12px 0 0 40px">KollaBoard – „📌 Board öffnen“ zeigt alle Kärtchen mit dem Namen laut Klassenliste. Dort entfernst du Kärtchen; „⏸ Pausieren“ sperrt das Board.</p>` : `${annList(H, P, u)}${liveTable(H, P, u, st === 'beendet')}` : '';
  if (parts) return { btns, body, open, st, info: ready || u.form === 'board' ? '' : unitInfo(P, u) };
  return `<section class="card u-unit u-st-${st}${live ? ' u-live' : ready ? '' : ' u-done'}${open ? '' : ' u-closed'}${child ? ' u-child' : ''}"><div class="bar u-uhead" data-utog="${u.id}">
    <button type="button" class="u-chev" data-utog="${u.id}" aria-expanded="${open}" aria-label="${open ? 'Zuklappen' : 'Aufklappen'}">▾</button>
    <h2><i class="u-dot" aria-hidden="true"></i>${esc(u.title || 'ohne Titel')}</h2><span class="u-stc">${ST[st]}</span>${u.after_id ? `<span class="chip" title="Erscheint bei jedem Kind erst, wenn es diesen Lernpfad abgegeben hat">für Schnellere · nach „${esc(P.units.find(x => x.id === +u.after_id)?.title || 'Lernpfad')}“</span>` : ''}${u.form === 'html' ? `<button type="button" class="chip fr-chip fr-info" data-frinfo="${u.id}" title="Was ein fremder Lernpfad kann und was nicht – antippen">Fremder Lernpfad ${ic('info')}</button>` : ''}${u.sol ? `<span class="chip sol-chip" title="SOL-Auftrag im Lernplan ${esc(P.solName?.get(u.sol.plan) || '')}${u.sol.late_ok ? ' – Nachreichen erlaubt' : ''}">SOL · fällig ${esc(new Date(u.sol.due * 1000).toLocaleString('de-DE', { weekday: 'short', day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' }))}</span>` : ''}<span class="help">${esc(FORM[u.form] || '')} · ${when}${u.targets ? ` · für ${JSON.parse(u.targets).length} Schüler` : ''}${ready || u.form === 'board' ? '' : ` · <b>${unitInfo(P, u)}</b>`}</span></div>
    <div class="u-btns">${btns}</div>
    ${body}</section>`;
}
/** Zahlen einer Einheit für die Karte „Lernzeit“: n = Kinder, sub = abgegeben, on = mit Stand (ohne Testschüler) */
function uStat(P, u) {
  const M = P.prog.get(u.id) || new Map(), AS = asgOf(P, u), R = rosterOf(P, u).filter(r => !isTest(P, r.sid) && (AS ? (AS[r.sid] || []).length : forSid(u, r.sid)));
  const V = [...M].filter(([sid]) => !isTest(P, sid)).map(([, x]) => x);
  return { n: R.length || V.length, sub: V.filter(x => x.submitted).length, on: V.length };
}
/** part 'ready': nur „Vorbereitet“ (steht ganz oben, über der laufenden Lernzeit); sonst Laufendes und Beendet */
function runHtml(H, P, part = '') {
  const LZU = LZ.lzUnits(P), inLz = LZU ? new Set([...LZU.pflicht, ...LZU.bonus].map(u => u.id)) : new Set(); // stehen in der Karte „Lernzeit“
  // alles außerhalb der laufenden Lernzeit im Lernzeit-Look: Vorbereitetes je Lernzeit eine Karte, sonst eine Karte je Tag (Tag = Start des Lernpfads); Challenges hängen an ihrem Lernpfad
  const ready = P.units.filter(u => u.status === 'bereit'), rest = P.units.filter(u => u.status !== 'bereit' && !inLz.has(u.id));
  const RG = LZ.lzGroups(ready, u => +u.start_at || +u.started, { perRoot: true }).sort((a, b) => a.t - b.t), G = LZ.lzGroups(rest, u => +u.started);
  const run = G.filter(g => g.units.some(ACTIVE)).sort((a, b) => b.t - a.t), done = G.filter(g => !g.units.some(ACTIVE)).sort((a, b) => b.last - a.last);
  const shown = P.showOld ? done : done.slice(0, UDONE_MAX), cards = (L, mode) => L.map(g => LZ.lzGroupHtml(H, P, g, mode)).join('');
  const fold = (k, title, n, sum, body) => `<details class="u-fold u-secfold" data-usec="${k}"${secOpen(P, k) ? ' open' : ''}><summary><h2 class="u-sec">${title}</h2><span class="help">${n}${sum ? ' · ' + sum : ''}</span></summary>${body}</details>`;
  const nextPlan = ready.filter(u => u.start_at).sort((a, b) => a.start_at - b.start_at)[0], nU = L => L.reduce((a, g) => a + g.units.length, 0);
  const readyH = RG.length ? fold('ready', ready.some(u => u.start_at) ? 'Vorbereitet und geplant' : 'Vorbereitet', `${RG.length} ${RG.length === 1 ? 'Lernzeit' : 'Lernzeiten'}`, nextPlan ? `„${H.esc(nextPlan.title || 'ohne Titel')}“ startet ${H.esc(schedT(nextPlan.start_at))}` : '', cards(RG, 'ready')) : '';
  if (part === 'ready') return readyH;
  return ('' )
    + (run.length ? cards(run, 'run') : LZU ? '' : `<section class="card"><p class="help" style="margin:0">Gerade läuft nichts. ${ready.length ? '„▶ Starten“ an einer vorbereiteten Lernzeit schickt sie auf die gekoppelten iPads.' : '„＋ Lernzeit“ legt eine Lernzeit an (neu mit KI, aus deinen Lernpaketen oder selbst); in der Stunde startest du sie mit „▶ Starten“ – sie erscheint dann auf den gekoppelten iPads von selbst.'}</p></section>`)
    + (done.length ? fold('done', 'Beendet', `${done.length} ${done.length === 1 ? 'Lernzeit' : 'Lernzeiten'} · ${nU(done)} ${nU(done) === 1 ? 'Einheit' : 'Einheiten'}`, '', `${cards(shown, 'done')}
      ${done.length > UDONE_MAX ? `<button class="btn sm ghost" data-uold="1">${P.showOld ? 'Nur die neuesten anzeigen' : `Ältere anzeigen (${done.length - UDONE_MAX})`}</button>` : ''}`) : '');
}
/** Einheitenarten mit eigenen Spalten in der gemeinsamen Live-Tabelle (alles andere – Name, Fokus, zuletzt, Fortschritt, Abgabe,
 *  Sortieren, Testschüler, 👁 – kommt für alle gleich aus liveTable). Je Spalte: k (Sortierschlüssel), label, title, val(x) zum Sortieren
 *  (null = ohne Wert, unten), cell(x) als HTML; dazu optional head (Zahlenzeile oben), watch (Live-Ansicht) und pct (Fortschritt nur, wenn gemeldet). */
const LIVE_COLS = {
  jpad: (H, P, u, M) => {
    const { esc } = H, tm = t => t ? new Date(t).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' }) : '';
    const out = x => String(x.run.output || '').trim().split('\n').slice(-6).join('\n');
    return {
      pct: false, // Fortschritt nur, wenn das Projekt einen Lernpfad hat (meldet JPad dann selbst)
      head: RN => `${[...M.keys()].filter(sid => RN.some(r => r.sid === sid)).length} von ${RN.length} haben Code geschrieben · ${[...M].filter(([sid, x]) => x.run && RN.some(r => r.sid === sid)).length} haben ihr Programm ausgeführt`,
      watch: { attr: 'data-uwatch', title: 'Code live ansehen (die Schülerin, der Schüler sieht einen Hinweis)' },
      cols: [
        { k: 'x:code', label: 'Code', title: 'nach Zeilen sortieren', val: x => x?.sum?.lines ?? null,
          cell: x => x?.sum?.files != null ? `${x.sum.files} Datei${x.sum.files === 1 ? '' : 'en'} · ${x.sum.lines} Zeilen` : '<span class="help">noch nichts geändert</span>' },
        { k: 'x:run', label: 'letzter Lauf', title: 'nach Zeitpunkt sortieren', val: x => x?.run?.at ?? null,
          cell: x => x?.run ? `<span class="chip ${x.run.error ? 'warn' : 'good'}" title="${esc(out(x) || '(keine Ausgabe)')}">${x.run.error ? '⚠ Fehler' : '▶ lief'}</span> <span class="help">${esc(tm(x.run.at))}</span>` : '<span class="help">–</span>' }]
    };
  }
};
/** Live-Ansicht des JPad-Codes einer Person: JPad schreibgeschützt, neuer Stand alle 3 Sekunden.
    ✎ Bearbeiten: das Gerät sperrt seinen Editor und bestätigt (ack) – erst dann ist der Code frei für die Lehrkraft; ↩ Zurückgeben
    schickt ihren Stand an das Gerät, ✕ Verwerfen gibt ohne Änderung frei. 💬 Kommentar: grüner Kreis an der Zeile beim Schüler. */
/* ---------- Apps der Klasse und Anfragen der Schüler (Kopien übernehmen, geteilte Projekte) ---------- */
const shareN = P => (P.shares || []).filter(s => s.status === 'offen').length;
const shareBadge = P => { const n = shareN(P); return n ? ` <span class="chip warn">${n}</span>` : ''; };
async function loadShares(H, P) {
  try { P.shares = (await H.api('ut_shares', { id: P.cid })).items; } catch (er) { P.shares = P.shares || []; }
  const b = $('#uReqTop'); if (b) { b.innerHTML = `${ic('inbox')} Anfragen${shareBadge(P)}`; b.hidden = !shareN(P); } // oben nur, wenn etwas offen ist; sonst im Menü „Mehr“
}
async function classApps(H, P) {
  const { dialog, esc, toast, K } = H; let C; try { C = await PA.loadApps(H, true); } catch (er) { toast('⚠ ' + esc(er.message)); return; }
  const A = C.apps.filter(a => a.ready !== false && a.kind !== 'pfapp' && PA.allowed(C, a, P.c.fach)), on = new Set(P.c.apps || []);
  const d = dialog('🧩 Apps für ' + esc(P.c.name), `<p class="help">Diese Apps sehen die Schüler der Klasse im pathfinder unter „Apps“ und können damit <b>eigene Projekte</b> anlegen. Projekte aus JPad, QPad, FlowPad, HyperPad und wEOS werden zusätzlich verschlüsselt gesichert (mit dem Kursschlüssel, höchstens 400 KB je Projekt) – so sind sie auf jedem Gerät des Kindes da und gehen mit einem iPad nicht verloren; alle anderen liegen nur auf dem iPad. Du siehst ein Projekt erst, wenn ein Kind es mit „📤 Mit Lehrkraft teilen“ schickt (unter „📥 Anfragen“). Während einer Prüfung in dieser Klasse sind die Apps gesperrt.</p>
    ${A.length ? `<div class="u-appsel">${A.map(a => `<label><input type="checkbox" value="${esc(a.id)}"${on.has(a.id) ? ' checked' : ''}><span class="ai">${esc(a.icon || '🧩')}</span><span class="at"><b>${esc(a.name)}</b>${a.beschreibung ? `<span class="help">${esc(a.beschreibung)}</span>` : ''}</span></label>`).join('')}</div>` : '<p class="help">Für dieses Fach ist noch keine App freigegeben.</p>'}
    <div class="err" id="err"></div><div class="btns"><button class="btn pri" id="go">Speichern</button></div>`);
  $('#go', d.el).onclick = async () => {
    const ids = $$('input:checked', d.el).map(x => x.value); $('#go', d.el).disabled = true;
    try {
      const ck = await classKey(H, P), docs = {};
      for (const id of ids) { const a = A.find(x => x.id === id); if (!a || (on.has(id) && a.kind === 'jpad')) continue;
        docs[id] = await K.sealExamDoc(ck, a.kind === 'jpad' ? { kind: 'jpad', name: 'JPad', icon: '☕' } : { kind: 'html', name: a.name, icon: a.icon, m: { ...a.m, lernpfad: undefined, lernpfadText: undefined }, html: a.html }); }
      P.c.apps = (await H.api('ut_class_apps', { id: P.cid, apps: ids, docs })).apps; d.close(); toast('✓ Apps gespeichert'); draw(H, P);
    } catch (er) { $('#err', d.el).textContent = er.message; $('#go', d.el).disabled = false; }
  };
}
async function sharesDialog(H, P) {
  const { dialog, esc, toast, K, S, api } = H; await loadShares(H, P);
  const L = P.shares || [], ck = await classKey(H, P), name = sid => { const r = P.roster.find(x => x.sid === sid); return r ? `${esc(r.n)}, ${esc(r.v)}` : '<span class="help">unbekannt</span>'; };
  const unitT = id => esc(P.units.find(u => u.id === +id)?.title || 'Einheit');
  const ST = { offen: '<span class="chip warn">offen</span>', uebernommen: '<span class="chip good">übernommen</span>', abgelehnt: '<span class="chip">abgelehnt</span>', gesehen: '<span class="chip">gesehen</span>', ersetzt: '<span class="chip">ersetzt</span>' };
  const rows = L.filter(s => s.status !== 'ersetzt');
  const d = dialog('📥 Anfragen und geteilte Projekte', `<p class="help"><b>Kopie</b>: Ein Schüler hat nach dem Ende einer Einheit (oder privat) weitergearbeitet und bittet dich, seine Kopie zu übernehmen – dann wird sie sein Stand in der Einheit (z. B. nachgereicht). <b>Geteilt</b>: ein eigenes App-Projekt zum Ansehen und Kommentieren.</p>
    ${rows.length ? `<div class="scroll-x"><table class="t"><tr><th>Name</th><th>Was</th><th>Wann</th><th>Status</th><th></th></tr>${rows.map(s => `<tr><td>${name(s.sid)}</td>
      <td>${s.kind === 'copy' ? `🟡 Kopie · ${unitT(s.unit_id)}` : `📤 <span data-stt="${s.id}">${esc(s.title || 'Projekt')}</span>`} <span class="help">${esc(s.app || '')}</span><div class="help" data-sum="${s.id}"></div></td>
      <td class="help">${new Date(s.created * 1000).toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' })}</td><td>${ST[s.status] || esc(s.status)}</td>
      <td class="nowrap"><button class="btn sm" data-sv="${s.id}">👁</button>${s.kind === 'copy' && s.status === 'offen' ? `<button class="btn sm pri" data-sok="${s.id}">Übernehmen</button><button class="btn sm" data-sno="${s.id}">Ablehnen</button>` : ''}<button class="btn sm" data-scm="${s.id}" title="Kommentar schreiben">💬</button></td></tr>`).join('')}</table></div>`
      : '<p class="help">Gerade keine Anfragen.</p>'}`, { wide: true });
  const data = new Map(), get = async s => { if (!data.has(s.id)) data.set(s.id, standOk(await K.open(S.priv, s.data_enc))); const x = data.get(s.id); if (!s.title && x?.title) s.title = String(x.title); return x; }; // Titel steht nur verschlüsselt im Paket
  for (const s of rows) get(s).then(x => { const t = $(`[data-stt="${s.id}"]`, d.el); if (t && s.title) t.textContent = s.title; const e = $(`[data-sum="${s.id}"]`, d.el); if (e) e.textContent = x.sum?.pct != null ? `Lernpfad ${x.sum.pct} %` : x.files ? `${x.files.length} Datei(en)` : x.summary?.text || x.app?.summary?.text || ''; }).catch(() => { });
  const comment = async (s, t) => { let list = []; try { if (s.reply_enc) list = (await K.openExamDoc(ck, s.reply_enc)).list || []; } catch (er) { } list.push({ t, at: Date.now() }); return K.sealExamDoc(ck, { list }); };
  const decide = async (s, op, t) => { await api('ut_share_decide', { share: s.id, op, ...(t ? { reply_enc: await comment(s, t) } : {}), ...(op === 'uebernehmen' ? { mine_enc: await K.sealExamDoc(ck, { ...(await get(s)), at: Date.now() }) } : {}) }); }; // übernommen: auch Sicherung fürs Gerät
  d.el.onclick = async ev => {
    const b = ev.target.closest('[data-sv],[data-sok],[data-sno],[data-scm]'); if (!b) return;
    const s = rows.find(x => x.id === +(b.dataset.sv || b.dataset.sok || b.dataset.sno || b.dataset.scm)); if (!s) return;
    try {
      if (b.dataset.sv) { d.close(); return viewShare(H, P, s, await get(s)); }
      if (b.dataset.sok) { if (!confirm('Diese Kopie als Stand in der Einheit übernehmen? Der bisherige Stand wird ersetzt.')) return; await decide(s, 'uebernehmen'); toast('✓ übernommen'); P.since = 0; await pull(H, P); }
      if (b.dataset.sno) { const t = prompt('Ablehnen – Kommentar für den Schüler (optional):', ''); if (t == null) return; await decide(s, 'ablehnen', t.trim()); toast('abgelehnt'); }
      if (b.dataset.scm) { const t = prompt('Kommentar für den Schüler:', ''); if (!t?.trim()) return; await decide(s, s.kind === 'share' ? 'gesehen' : 'kommentar', t.trim()); toast('💬 gesendet'); }
      d.close(); sharesDialog(H, P); draw(H, P);
    } catch (er) { toast('⚠ ' + esc(er.message), 5000); }
  };
}
/** Anfrage ansehen: JPad schreibgeschützt bzw. App mit dem Stand des Schülers */
async function viewShare(H, P, s, x) {
  const { api, esc, toast, K } = H, ck = await classKey(H, P), r = P.roster.find(y => y.sid === s.sid), who = r ? `${r.v} ${r.n}` : '';
  if (s.kind === 'share' && s.status === 'offen') api('ut_share_decide', { share: s.id, op: 'gesehen' }).then(() => loadShares(H, P)).catch(() => { });
  let doc = null; if (s.unit_id) try { doc = await K.openExamDoc(ck, (await api('ut_unit', { unit: +s.unit_id, op: 'doc' })).doc_enc); } catch (er) { }
  if (x.files) {
    const A = await import('../vendor/pathfinder/core/pfapp.js');
    A.openApp({ app: 'jpad', url: UAPPS.jpad, mode: 'unterricht', task: 's' + s.id, title: `👁 ${who} · ${s.title || ''}`, files: x.files, readonly: true, closeLabel: 'Schließen',
      extra: { ...(doc?.jcode ? { jcode: doc.jcode } : {}), ...(doc?.project ? { project: doc.project, projectKey: 's' + s.id } : {}) } });
    A.appStatus(s.kind === 'copy' ? 'Kopie des Schülers – nur ansehen' : 'geteiltes Projekt – nur ansehen'); return;
  }
  let html = doc?.app?.html || '';
  if (!html) { const C = await PA.loadApps(H), a = C.apps.find(y => y.id === s.app); html = a?.html || ''; }
  if (!html) { toast(x.sum ? `Lernpfad: ${x.sum.pct} % (${x.sum.solved}/${x.sum.total})` : 'Zu diesem Stand gibt es keine Ansicht.', 5000); return; }
  const st = x.app ? x.app : { state: x.state, summary: x.summary };
  PA.watchPapp(H, { title: `👁 ${who} · ${s.title || ''}`, html, get: () => ({ app: st, sum: x.sum, updated: Math.round((x.at || Date.now()) / 1000) }) });
}
async function watchJPad(H, P, uid, sid) {
  const { api, esc, toast, K } = H, u = P.units.find(x => x.id === uid), r = P.roster.find(x => x.sid === sid); if (!u || !r) return;
  let doc, E, ck; try { ck = await classKey(H, P); [doc, E] = await Promise.all([api('ut_unit', { unit: uid, op: 'doc' }).then(x => K.openExamDoc(ck, x.doc_enc)), api('ut_edit', { unit: uid, sid, op: 'state' })]); } catch (er) { toast('⚠ ' + esc(er.message)); return; }
  const A = await import('../vendor/pathfinder/core/pfapp.js');
  const cur = () => P.prog.get(uid)?.get(sid), live = u.status === 'laeuft';
  let comments = []; try { comments = E.comments_enc ? (await K.openExamDoc(ck, E.comments_enc)).list || [] : []; } catch (er) { }
  const S = { mode: E.lock ? 'edit' : 'watch', v: E.v, files: null, t: null, last: cur()?.updated || 0, iv: null, pings: 0, closed: false };
  if (E.lock && E.files_enc) try { S.files = (await K.openExamDoc(ck, E.files_enc)).files; } catch (er) { }
  const line = () => {
    if (S.mode === 'wait') return A.appStatus('⏳ warte, bis das iPad gesperrt ist …');
    if (S.mode === 'edit') return A.appStatus('✎ Du bearbeitest – das iPad ist gesperrt');
    const x = cur(); A.appStatus(x ? `zuletzt geändert ${new Date(x.updated * 1000).toLocaleTimeString('de-DE')}${x.run ? ` · letzter Lauf ${x.run.error ? '⚠ Fehler' : '▶ ok'}` : ''}` : 'noch nichts geändert');
  };
  const sendFiles = () => { clearTimeout(S.t); S.t = setTimeout(async () => { if (S.mode === 'edit' && S.files) try { await api('ut_edit', { unit: uid, sid, op: 'files', files_enc: await K.sealExamDoc(ck, { files: S.files }) }); } catch (er) { } }, 1500); };
  const buttons = () => {
    const bar = A.appBar(); if (!bar) return; let box = bar.querySelector('.u-jbtns');
    if (!box) { box = document.createElement('span'); box.className = 'u-jbtns'; bar.insertBefore(box, bar.querySelector('[data-close]')); box.onclick = onBtn; }
    box.innerHTML = !live ? `<button class="alt" data-j="cm">💬 Kommentare (${comments.length})</button>`
      : S.mode === 'edit' ? `<button class="alt" data-j="cm">💬 Kommentar${comments.length ? ` (${comments.length})` : ''}</button><button class="alt" data-j="cancel" title="Änderungen verwerfen, das iPad wieder freigeben">✕ Verwerfen</button><button data-j="release" title="Deinen Stand an das iPad geben und es wieder freigeben">↩ Zurückgeben</button>`
      : S.mode === 'wait' ? `<button class="alt" data-j="cancel">Abbrechen</button>`
      : `<button class="alt" data-j="cm">💬 Kommentar${comments.length ? ` (${comments.length})` : ''}</button><button class="alt" data-j="edit" title="Das iPad sperren und selbst im Code arbeiten">✎ Bearbeiten</button>`;
    line();
  };
  const toEdit = async () => { // Gerät hat gesperrt: neuesten Stand holen, dann frei für die Lehrkraft
    try { await pull(H, P); } catch (er) { }
    S.files = S.files || cur()?.files || null; if (S.files) A.updateApp(S.files);
    S.mode = 'edit'; A.setAppReadonly(false); buttons();
  };
  const backToWatch = () => { S.mode = 'watch'; S.files = null; A.setAppReadonly(true); const x = cur(); if (x?.files) A.updateApp(x.files); buttons(); };
  async function onBtn(ev) {
    const j = ev.target.closest('[data-j]')?.dataset.j; if (!j) return;
    try {
      if (j === 'edit') { const e = await api('ut_edit', { unit: uid, sid, op: 'lock' }); S.v = e.v; S.mode = 'wait'; S.since = Date.now(); buttons(); }
      else if (j === 'cancel') { await api('ut_edit', { unit: uid, sid, op: 'cancel' }); backToWatch(); toast('Das iPad ist wieder frei – ohne Änderungen.'); }
      else if (j === 'release') {
        await A.flushApp(800); clearTimeout(S.t);
        await api('ut_edit', { unit: uid, sid, op: 'release', files_enc: await K.sealExamDoc(ck, { files: S.files || [] }) });
        backToWatch(); toast(`↩ Zurückgegeben – ${esc(r.v)} arbeitet mit deinem Stand weiter.`, 4000);
      } else if (j === 'cm') commentBox();
    } catch (er) { toast('⚠ ' + esc(er.message)); }
  }
  const saveComments = async () => { await api('ut_edit', { unit: uid, sid, op: 'comments', comments_enc: comments.length ? await K.sealExamDoc(ck, { list: comments }) : null }); A.appComments(comments); buttons(); };
  async function commentBox() { // kleines Fenster über JPad: Kommentar zur Cursorzeile, Liste mit Löschen
    const c = await A.appCursor(), ov = document.querySelector('.pfapp-ov'); if (!ov) return;
    ov.querySelector('.u-cbox')?.remove();
    const box = document.createElement('div'); box.className = 'u-cbox';
    const draw = () => {
      box.innerHTML = `<div class="u-cin"><b>💬 Kommentare für ${esc(r.v)}</b>
        ${comments.length ? `<ul>${comments.map((x, i) => `<li><span class="help">${esc(x.file)}, Zeile ${x.line}</span> ${esc(x.text)} <button class="linkbtn" data-cdel="${i}">entfernen</button></li>`).join('')}</ul>` : ''}
        ${live && c?.file ? `<label>Neu zu <b>${esc(c.file)}, Zeile ${c.line}</b>${c.text?.trim() ? ` <code>${esc(c.text.trim().slice(0, 60))}</code>` : ''}<textarea id="ctext" rows="3" placeholder="z. B. Hier fehlt die Abbruchbedingung – wann endet die Schleife?"></textarea></label>
          <p class="help">Tipp: Erst in JPad in die Zeile tippen, dann auf „💬 Kommentar“.</p>` : live ? '<p class="help">Tippe in JPad in die Zeile, zu der der Kommentar gehört, und öffne dieses Fenster dann erneut.</p>' : ''}
        <div class="btns"><button class="btn" data-cx>Schließen</button>${live && c?.file ? '<button class="btn pri" data-cadd>Kommentar setzen</button>' : ''}</div></div>`;
    };
    draw(); ov.appendChild(box); box.querySelector('#ctext')?.focus();
    box.onclick = async e => {
      if (e.target === box || e.target.closest('[data-cx]')) { box.remove(); return; }
      const d = e.target.closest('[data-cdel]'); if (d) { comments.splice(+d.dataset.cdel, 1); try { await saveComments(); } catch (er) { toast('⚠ ' + esc(er.message)); } draw(); return; }
      if (e.target.closest('[data-cadd]')) {
        const t = box.querySelector('#ctext').value.trim(); if (!t) return;
        comments.push({ id: Math.random().toString(36).slice(2, 10), file: c.file, line: c.line, snip: String(c.text || '').trim().slice(0, 200), text: t.slice(0, 2000), at: Date.now() });
        try { await saveComments(); box.remove(); toast('💬 Kommentar gesetzt – erscheint gleich auf dem iPad.'); } catch (er) { comments.pop(); toast('⚠ ' + esc(er.message)); }
      }
    };
  }
  const stop = async () => {
    S.closed = true; clearInterval(S.iv); if (!live) return;
    if (S.mode === 'edit') { try { await api('ut_edit', { unit: uid, sid, op: 'release', files_enc: await K.sealExamDoc(ck, { files: S.files || [] }) }); toast('↩ Beim Schließen zurückgegeben – das iPad ist wieder frei.', 4000); } catch (er) { } }
    else if (S.mode === 'wait') api('ut_edit', { unit: uid, sid, op: 'cancel' }).catch(() => { });
    api('ut_watch', { id: P.cid, sid, off: 1 }).catch(() => { });
  };
  A.openApp({ app: 'jpad', url: P.apps.jpad, mode: 'unterricht', task: `w${uid}-${sid}`, title: `👁 ${r.v} ${r.n} · ${u.title || ''}`, files: S.files || cur()?.files || [], readonly: S.mode !== 'edit', closeLabel: 'Schließen',
    extra: { observe: S.mode !== 'edit', comments, ...(doc.jcode ? { jcode: doc.jcode } : {}), ...(doc.project ? { project: doc.project, projectKey: 'u' + uid } : {}) },
    onState: st => { if (S.mode !== 'edit') return; S.files = st.files; sendFiles(); }, onClose: stop });
  buttons();
  if (!live) return;
  api('ut_watch', { id: P.cid, sid }).catch(() => { });
  S.iv = setInterval(async () => {
    if (S.closed || !document.querySelector('.pfapp-ov:not([hidden])')) return;
    try {
      if (++S.pings % 4 === 0) api('ut_watch', { id: P.cid, sid }).catch(() => { });
      if (S.mode === 'wait') { const e = await api('ut_edit', { unit: uid, sid, op: 'state' }); if (e.ack >= S.v) await toEdit(); else if (Date.now() - S.since > 30000) A.appStatus('⏳ das iPad meldet sich nicht – ist es online? (Abbrechen gibt es wieder frei)'); return; }
      if (S.mode === 'edit') return;
      await pull(H, P);
    } catch (er) { return; }
    const x = cur(); if (x && x.updated !== S.last) { S.last = x.updated; if (x.files) A.updateApp(x.files); } line();
  }, 3000);
}
/** Live-Ansicht (Lernpfad, Challenge, Lernpfad + App): der Stand der Person, schreibgeschützt; läuft die Einheit, alle 2 s neu.
 *  Das Gerät zeigt solange „Deine Lehrkraft schaut zu“ und sendet schneller (ut_watch). */
const DOCC = new Map(); // entschlüsselte Einheiten (nur im Speicher)
async function watchApp(H, P, uid, sid) {
  const { api, esc, toast, K } = H, u = P.units.find(x => x.id === uid), r = rosterOf(P, u).find(x => x.sid === sid); if (!u || !r) return;
  if (DOCC.uid !== H.S.user?.id) { DOCC.clear(); DOCC.uid = H.S.user?.id; } // nie Inhalte der vorigen Lehrkraft (Ab- und Anmelden ohne Neuladen)
  let doc = DOCC.get(uid); if (!doc) try { doc = await K.openExamDoc(await ukeyOf(H, P, u), (await api('ut_unit', { unit: uid, op: 'doc' })).doc_enc); DOCC.set(uid, doc); } catch (er) { toast('⚠ ' + esc(er.message)); return; }
  const live = u.status === 'laeuft', wcid = u.sol ? u.sol.plan : P.cid, ping = () => api('ut_watch', { id: wcid, sid }).catch(() => { });
  if (live) ping();
  const iv = live ? setInterval(() => pull(H, P).catch(() => { }), 2000) : null, iw = live ? setInterval(ping, 15000) : null;
  const back = () => { ping(); pull(H, P).catch(() => { }); }; if (live) RESUME.add(back); // zurück im Tab: Gerät sofort wieder auf „Lehrkraft schaut zu“
  const papp = appForm(u.form), lp = papp ? doc.lernpfad : doc;
  if (u.form === 'html') doc = (await import('./fremdrt.js')).asAppDoc(doc, P.prog.get(uid)?.get(sid)?.app?.state); // fremde Seite: Stand beim Öffnen eingebacken
  // Kommentare wie bei JPad (uedit.comments_enc, Klassenschlüssel); „gelesen“ meldet das Gerät nicht – es zeigt den Punkt nur, bis die Person sie geöffnet hat
  const ck = await ukeyOf(H, P, u), loadCm = async () => { try { const E = await api('ut_edit', { unit: uid, sid, op: 'state' }); return E.comments_enc ? (await K.openExamDoc(ck, E.comments_enc)).list || [] : []; } catch (er) { return []; } };
  PA.watchLive(H, { title: `👁 ${r.v} ${r.n} · ${u.form === 'papp' ? (doc.app?.m?.icon || '🧩') + ' ' : ''}${u.title || ''}${u.form === 'html' && !doc.bridged ? ' (Stand beim Öffnen)' : ''}`, live, app: papp ? doc.app : null, apps: papp ? null : doc.apps || null, lernpfad: lp,
    get: () => P.prog.get(uid)?.get(sid), comments: loadCm,
    onComment: live ? async c => { const L = await loadCm(); L.push({ id: Math.random().toString(36).slice(2, 10), ...c, at: Date.now() }); await api('ut_edit', { unit: uid, sid, op: 'comments', comments_enc: await K.sealExamDoc(ck, { list: L.slice(-50) }) }); } : null,
    onClose: () => { clearInterval(iv); clearInterval(iw); RESUME.delete(back); if (live) api('ut_watch', { id: wcid, sid, off: 1 }).catch(() => { }); } });
}
/** Kennzahlen einer Einheit über alle, die begonnen haben: Ø und bester Fortschritt, Ø Bearbeitungszeit */
function agg(P, u) {
  const L = [...(P.prog.get(u.id) || new Map())].filter(([sid, x]) => x.sum && typeof x.sum.pct === 'number' && !isTest(P, sid)).map(([, x]) => x); if (!L.length) return null; // ohne Testschüler
  const pc = L.map(x => x.sum.pct), mi = L.map(x => x.sum.mins || 0);
  return { avg: Math.round(pc.reduce((a, b) => a + b, 0) / L.length), max: Math.max(...pc), n: L.length, mins: Math.round(mi.reduce((a, b) => a + b, 0) / L.length) };
}
/** Fortschrittsleiste wie in der Statusleiste der Schüler: eigener Stand, Strich für Ø, Strich für den/die Beste */
const pbar = (pct, A) => `<span class="u-pbar" title="${pct} %${A ? ` · Ø ${A.avg} % · Beste:r ${A.max} %` : ''}"><i style="width:${pct}%"></i>${A && A.n >= 2 ? `<b class="avg" style="left:${A.avg}%"></b><b class="best" style="left:${A.max}%"></b>` : ''}</span>`;
/** Zeile pastellrot bzw. pastellgrün: mehr als 20 % hinter bzw. vor dem Ø (relativ, erst ab Ø 10 % und 3 Personen) */
const rowCls = (A, pct) => !A || A.n < 3 || A.avg < 10 ? '' : pct < A.avg * .8 ? ' class="u-slow"' : pct > A.avg * 1.2 ? ' class="u-fast"' : '';
/** Bearbeitungszeit relativ zum Ø: +12 % = länger als der Durchschnitt */
const tdev = (mins, A) => { if (!A || A.n < 2 || A.mins < 1) return ''; const d = Math.round((mins / A.mins - 1) * 100); return ` <span class="u-dt" title="Bearbeitungszeit im Vergleich zum Ø der Klasse">${d > 0 ? '+' : d < 0 ? '−' : '±'}${Math.abs(d)} %</span>`; };
/** Kennzahlen für die Leiste der Schüler veröffentlichen (nur Zahlen, ohne Personenbezug), wenn sie sich geändert haben */
async function pubStats(H, P) {
  P.pub = P.pub || {};
  for (const u of P.units.filter(u => u.status === 'laeuft')) { // JPad: nur mit Lernpfad (sonst kein Fortschritt, agg → null)
    const A = agg(P, u); if (!A) continue; const k = `${A.avg}/${A.max}/${A.n}`; if (P.pub[u.id] === k) continue;
    try { await H.api('ut_stats', { unit: u.id, avg: A.avg, max: A.max, n: A.n }); P.pub[u.id] = k; } catch (er) { }
  }
}
/** Fokus-Alarm: mehr als 3-mal Lernpfad verlassen innerhalb von 5 Minuten (nach dem letzten „gesehen“, in den letzten 30 Minuten) */
const FOK_N = 4, FOK_WIN = 300;
function fokAlarm(P, u, sid) {
  if (u.status !== 'laeuft') return false; const f = P.fok?.get(u.id)?.get(sid); if (!f) return false;
  const ack = P.fack?.get(`${u.id}|${sid}`) || 0, E = f.recent.filter(t => t > ack && P.now - t < 1800);
  for (let i = 0; i + FOK_N - 1 < E.length; i++) if (E[i + FOK_N - 1] - E[i] <= FOK_WIN) return true;
  return false;
}
function fokCell(H, P, u, sid) {
  const f = P.fok?.get(u.id)?.get(sid); if (!f) return '<td></td>'; const al = fokAlarm(P, u, sid);
  return `<td class="nowrap"><span class="chip ${al ? 'bad' : f.n > 2 ? 'warn' : ''}" title="Lernpfad ${f.n}-mal verlassen, zuletzt ${new Date(f.last * 1000).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })} Uhr">${f.n}×</span>${al ? ` <button class="btn sm" data-fack="${u.id}|${H.esc(sid)}" title="Alarm ausschalten – die Person rutscht wieder an ihren Platz">gesehen</button>` : ''}</td>`;
}
/** fremde HTML-Einheit: spricht die gestartete Fassung das probe-Protokoll? (Dokument einmal entschlüsseln, dann neu zeichnen) */
function htmlBridged(H, P, u) {
  const d = DOCC.uid === H.S.user?.id ? DOCC.get(u.id) : null; if (d) return !!d.bridged || speaksProbe(d.app?.html || '');
  P.brLoad = P.brLoad || new Set(); if (P.brLoad.has(u.id)) return null; P.brLoad.add(u.id);
  unitDoc(H, P, u).then(() => drawLive(H, P)).catch(() => { });
  return null;
}
/** Fassung der Einheit, die die Klasse bekommen hat (mit dem Klassenschlüssel; nur im Speicher) */
async function unitDoc(H, P, u) {
  if (DOCC.uid !== H.S.user?.id) { DOCC.clear(); DOCC.uid = H.S.user?.id; }
  let d = DOCC.get(u.id); if (d) return d;
  d = await H.K.openExamDoc(await ukeyOf(H, P, u), (await H.api('ut_unit', { unit: u.id, op: 'doc' })).doc_enc); DOCC.set(u.id, d); return d;
}
/** „Vorlage ansehen“: die Fassung der Klasse, schreibgeschützt – Lernpfad und Challenge in pathfinder mit Lösungen; mit App links die App;
    fremde HTML-Seite als Vorschau; JPad mit Startcode und Lernpfad (nichts wird gespeichert) */
async function viewUnit(H, P, uid, { solved = false } = {}) {
  const { esc, toast } = H, u = P.units.find(x => x.id === uid); if (!u) return;
  let d; try { d = await unitDoc(H, P, u); } catch (er) { return toast('⚠ ' + esc(er.message)); }
  if (u.form === 'html') return FR.preview(H, d);
  if (u.form === 'jpad') { const A = await import('../vendor/pathfinder/core/pfapp.js'), files = (d.project?.modules || []).map(x => ({ name: String(x.name).replace(/\.java$/, ''), text: x.text || '' }));
    if (!UAPPS.jpad) return toast('JPad ist hier nicht eingerichtet.');
    A.openApp({ app: 'jpad', url: UAPPS.jpad, mode: 'autor', task: 'v' + uid + '-' + Date.now(), title: u.title || 'JPad', files, closeLabel: 'Schließen', flushMs: 60000, extra: { project: d.project, projectKey: 'v' + Date.now() }, onState: () => { }, onClose: () => { } });
    A.appStatus('Vorlage der Klasse – nur ansehen, Änderungen werden nicht gespeichert'); return; }
  const papp = u.form === 'papp', lp = papp ? d.lernpfad : d;
  if (!lp) { if (papp) return FR.preview(H, { title: u.title, app: d.app }); return; }
  const label = `Vorlage der Klasse ${P.c?.name || ''}`.trim(), w = document.createElement('div'); w.className = papp ? 'papp-author' : 'editor';
  w.innerHTML = papp ? `<div class="pa-bar"><b>${ic('eye')} ${esc(u.title || 'Vorlage')}</b><span class="help">App und Lernpfad mit allen Lösungen – nur ansehen</span><span class="sp"></span><button class="btn sm" data-x>Schließen</button></div>
      <div class="pa-split"><div class="pa-app" id="paApp"></div><div class="pa-lp"><iframe src="editor.html" title="Vorlage ansehen"></iframe></div></div>`
    : '<iframe src="editor.html" title="Vorlage ansehen"></iframe>';
  document.body.appendChild(w); document.body.style.overflow = 'hidden';
  const fr = $('iframe', w); let app = null, sp = null;
  if (papp) { const PP = await import('../vendor/pathfinder/core/pfpapp.js'), SP = await import('./split.js');
    app = PP.mountApp($('#paApp', w), { html: d.app?.html || '', onEvent: n => { try { fr.contentWindow.pappEvent?.(n); } catch (e) { } }, onSolved: id => { try { fr.contentWindow.pappSolved?.(id); } catch (e) { } } });
    sp = SP.makeSplit($('.pa-split', w), $('#paApp', w), $('.pa-lp', w), { key: 'probe-split-bau', appName: d.app?.m?.name || 'App', appRight: lp.appSide !== 'links', swap: true }); window.pappTask = (t, o) => { sp.show('app'); if (o?.loesung) app.loesung(t).then(r => r?.ok || H.toast(r ? 'Die App konnte die Musterlösung nicht zeigen' + (r.note ? ': ' + H.esc(r.note) : '.') : 'Diese App zeigt keine Musterlösung an (sie kennt die Lösungsansicht noch nicht).', 6000)); else app.task(t); }; }
  const prevHtml = window.probeAppHtml; window.probeAppHtml = async id => d.apps?.[id]?.html || (prevHtml ? await prevHtml(id) : ''); // App-Aufgaben: die mitgelieferte App der Einheit
  const close = () => { removeEventListener('hashchange', close); removeEventListener('message', onMsg); app?.destroy(); sp?.destroy(); if (papp) window.pappTask = null; window.probeAppHtml = prevHtml; w.remove(); document.body.style.overflow = ''; H.cleanLocal?.(); };
  addEventListener('hashchange', close); w.addEventListener('click', ev => { if (ev.target.closest('[data-x]')) close(); });
  const onMsg = ev => {
    if (ev.source !== fr.contentWindow || ev.data?.probeEditor !== 'ready') return; removeEventListener('message', onMsg);
    const apps = Object.entries(d.apps || {}).map(([id, a]) => ({ id, name: a.name || 'App', icon: a.icon || '', ready: true }));
    fr.contentWindow.probeEdit({ doc: JSON.parse(JSON.stringify(lp)), readOnly: true, roExport: true, ...(solved ? { startSolved: true } : {}), forms: [lp.form === 'challenge' ? 'challenge' : 'lernpfad'], readOnlyLabel: label,
      readOnlyTitle: '„Ansicht“ zeigt alles mit Lösungen, Tipps und Musterantworten, „Vorschau“ lässt dich die Aufgaben selbst lösen. Ändern: „Für die Klasse korrigieren“.',
      ...(papp ? { papp: { events: d.app?.m?.events || [], name: d.app?.m?.name, icon: d.app?.m?.icon, vorlagen: d.app?.m?.vorlagen || '' } } : apps.length ? { kiApps: apps } : {}),
      host: papp ? { onStation: (info, o) => o?.editing ? false : sp.station(info), done: close, doneLabel: 'Schließen', doneTitle: 'Zurück zur Klasse' } : { done: close, doneLabel: 'Schließen', doneTitle: 'Zurück zur Klasse' } });
  };
  addEventListener('message', onMsg);
}
function liveTable(H, P, u, frozen = false) {
  const AS = asgOf(P, u); // individuelle Challenge: nur die zugeteilten Kinder, je Kind andere Stationen
  const { esc } = H, M = P.prog.get(u.id) || new Map(), R = rosterOf(P, u).filter(r => AS ? (AS[r.sid] || []).length : forSid(u, r.sid) || M.has(r.sid));
  const br = u.form === 'html' ? htmlBridged(H, P, u) : null; // fremde Seite: angebunden (true), nicht (false), noch unbekannt (null)
  const eye = x => u.form !== 'html' || br === true || !!x?.app?.summary; // ohne Anbindung gibt es keine Live-Ansicht
  const st = AS ? [] : [...M.values()].find(x => x.sum?.st)?.sum.st || [];
  const ueb = sid => (AS?.[sid] || []).map(id => P.asg.get(u.id).t[id] || '?').join(', ');
  const RN = R.filter(r => !isTest(P, r.sid)), sub = [...M].filter(([sid, x]) => x.submitted && !isTest(P, sid)).length, act = RN.filter(r => P.now - (P.dev.get(r.sid)?.seen || 0) < 120).length, A = agg(P, u); // Zahlen ohne Testschüler
  // ohne Stand und ohne gekoppeltes Gerät: nicht als eigene Zeile, sondern zusammengefasst (Hinweis unter der Tabelle)
  const RS = R.filter(r => M.has(r.sid) || (!frozen && P.dev.get(r.sid)?.paired) || P.fok?.get(u.id)?.get(r.sid)), RX = R.filter(r => !RS.includes(r) && !isTest(P, r.sid));
  const XC = LIVE_COLS[u.form]?.(H, P, u, M) || null, XX = XC?.cols || [], cPct = XC?.pct === false ? !!A : true; // eigene Spalten der Einheitenart (JPad: Code, letzter Lauf)
  const sOf = x => typeof x?.sum?.pct === 'number' ? x.sum : null; // Fortschritt nur, wenn er gemeldet wird
  const cTeam = TM.teamsOn(P) && (u.id === P.lz.unit || +u.with_id === P.lz.unit || +u.after_id === P.lz.unit); // Teams der laufenden Lernzeit
  // Spalten nur, wenn es dafür etwas gibt
  const V = [...M.values()], cFok = R.some(r => P.fok?.get(u.id)?.get(r.sid)), cTips = V.some(x => x.sum?.st?.some(z => z.tips)), cMins = V.some(x => x.sum?.mins), cSub = V.some(x => x.submitted || (x.sum && x.sum.total > 0 && x.sum.solved >= x.sum.total));
  return `<p class="help" style="margin:6px 0">${frozen ? '' : `${act} gerade aktiv · `}${XC?.head ? XC.head(RN) : `${[...M.keys()].filter(sid => !isTest(P, sid)).length} von ${RN.length} haben begonnen · ${sub} abgegeben`}${A ? ` · Ø Fortschritt <b>${A.avg} %</b> · Beste:r ${A.max} % · Ø Zeit ${A.mins} min` : ''}</p>
    ${br === false ? `<p class="help u-frhint">${ic('info')} Diese HTML-Seite ist nicht an probe angebunden: Du siehst, wer sie geöffnet hat, Fokus-Wechsel und Abgaben – aber keinen Fortschritt und keine Live-Ansicht. Das geht mit „Konvertieren → HTML behalten, nur an probe anbinden“ unter Unterricht → Lernpfade (gilt für neu gestartete Einheiten).</p>` : ''}
    ${A ? `<p class="help u-leg"><span class="u-pbar"><i style="width:60%"></i><b class="avg" style="left:45%"></b><b class="best" style="left:85%"></b></span> eigener Stand · <span class="u-tick avg"></span> Ø der Klasse · <span class="u-tick best"></span> Beste:r (so sehen es die Schüler, anonym) · <span class="u-key slow"></span> mehr als 20 % hinter dem Ø · <span class="u-key fast"></span> mehr als 20 % vor dem Ø</p>` : ''}
    ${RS.length ? `<div class="scroll-x"><table class="t u-tab"><tr>${sth('live', 'name', 'Name')}${cTeam ? sth('live', 'team', 'Team', ' title="Team dieser Lernzeit – sortieren: Teams stehen beieinander"') : ''}${cFok ? sth('live', 'fok', 'Fokus', ' title="Wie oft der Lernpfad verlassen wurde – sortieren"') : ''}${frozen ? '' : sth('live', 'seen', 'zuletzt')}${cPct ? sth('live', 'pct', 'Fortschritt') : ''}${XX.map(c => sth('live', c.k, c.label, ` title="${c.title}"`)).join('')}${appForm(u.form) || [...(P.prog.get(u.id) || new Map()).values()].some(x => x?.apps) ? sth('live', 'app', u.form === 'html' ? 'Seite' : 'App') : ''}${st.map((s, i) => sth('live', 'st:' + s.id, String(i + 1), ` title="${esc(s.t)} – sortieren"`, 'u-st')).join('')}${cTips ? sth('live', 'tips', 'Tipps') : ''}${cMins ? sth('live', 'mins', 'Zeit') : ''}${cSub ? sth('live', 'sub', 'Abgabe') : ''}</tr>
    ${usorted(RS, 'live', (r, k) => { const x = M.get(r.sid), s = sOf(x), seen = P.dev.get(r.sid)?.seen;
      if (k === 'fok') return P.fok?.get(u.id)?.get(r.sid)?.n ?? null;
      if (k === 'team') return cTeam ? TM.teamOf(P, r.sid) : null;
      if (k.startsWith('x:')) { const c = XX.find(c => c.k === k); return c ? c.val(x) : null; }
      if (k === 'seen') return seen ? P.now - seen : null; if (!x) return null;
      if (k === 'pct') return s ? s.pct : XC?.pct === false ? null : 0; if (k === 'app') return x.app?.summary?.pct ?? null; if (k === 'tips') return s ? s.st.reduce((a, z) => a + (z.tips || 0), 0) : 0;
      if (k === 'mins') return s?.mins ?? 0; if (k === 'sub') return x.submitted ? 0 : s && s.total > 0 && s.solved >= s.total ? 1 : 2; // abgegeben, dann fertig (🏁), dann der Rest
      if (k.startsWith('st:')) { const y = s?.st?.find(z => z.id === k.slice(3)); return !y ? 0 : y.of ? y.n / y.of + (y.v ? .001 : 0) : y.v ? 1 : 0; }
      return null; }).sort((a, b) => fokAlarm(P, u, b.sid) - fokAlarm(P, u, a.sid)).map(r => { const x = M.get(r.sid), s = sOf(x), seen = P.dev.get(r.sid)?.seen, al = fokAlarm(P, u, r.sid);
      return `<tr class="${s ? rowCls(A, s.pct).replace(/^ class="|"$/g, '') : ''}${al ? ' u-fokalarm' : ''}${forSid(u, r.sid) ? '' : ' u-gone'}"><td>${nameCell(esc, r)}${(P.dev.get(r.sid)?.pause || 0) > P.now ? ` <span class="chip u-pausechip" title="macht gerade Pflichtpause (pathfinder ist so lange gesperrt)">${ic('pause')} Pause</span>` : ''}${AS ? ` <span class="chip" title="Übt die Stationen zu diesen Prüfungsaufgaben">übt ${esc(ueb(r.sid))}</span>` : ''}${forSid(u, r.sid) ? '' : ' <span class="chip" title="Aus der Einheit entfernt – der Stand bleibt; mit 👥 wieder ergänzen">entfernt</span>'} ${XC?.watch ? `<button class="btn sm ghost u-eye" ${XC.watch.attr}="${u.id}|${esc(r.sid)}" title="${XC.watch.title}"${x || P.dev.get(r.sid)?.paired ? '' : ' disabled'}>👁</button>` : eye(x) ? `<button class="btn sm ghost u-eye" data-pwatch="${u.id}|${esc(r.sid)}" title="${frozen ? 'Stand ansehen' : u.form === 'html' ? 'Seite mit dem Stand der Person ansehen' : 'Live ansehen: Lernpfad' + (u.form === 'papp' ? ' und App' : '') + ' so, wie die Person ihn gerade sieht'}"${x ? '' : ' disabled'}>👁</button>` : ''}</td>${cTeam ? `<td class="u-team">${esc(TM.teamOf(P, r.sid) || '')}</td>` : ''}${cFok ? fokCell(H, P, u, r.sid) : ''}${frozen ? '' : `<td class="help${P.now - (seen || 0) < 120 ? ' u-on' : ''}">${P.dev.get(r.sid)?.paired ? esc(ago(P.now, seen)) : '<span title="noch nicht gekoppelt">nicht gekoppelt</span>'}</td>`}
        ${cPct ? `<td class="nowrap">${s ? `${pbar(s.pct, A)} ${s.pct} %${s.total ? ` <span class="help">(${s.solved}/${s.total})</span>` : ''}` : (x && u.form === 'html' ? '<span class="help" title="Die Seite meldet keinen Fortschritt – mit „Konvertieren → nur anbinden“ geht das">geöffnet</span>' : '<span class="help">nicht begonnen</span>')}</td>` : ''}
        ${XX.map(c => `<td${c.k === 'x:run' ? ' class="nowrap"' : ''}>${c.cell(x)}</td>`).join('')}
        ${appForm(u.form) ? `<td class="help" title="meldet die ${u.form === 'html' ? 'Seite' : 'App'} selbst">${x?.app?.summary ? esc(x.app.summary.text || x.app.summary.pct + ' %') : ''}</td>` : [...(P.prog.get(u.id) || new Map()).values()].some(y => y?.apps) ? (() => { const S = x?.appOpen ? x.apps?.[x.appOpen]?.summary : null; // normaler Lernpfad: die gerade geöffnete App
          return `<td class="help" title="die gerade geöffnete App meldet das selbst">${x?.appOpen ? 'offen' + (S ? ': ' + esc(S.text || S.pct + ' %') : '') : ''}</td>`; })() : ''}
        ${st.map(t => { const y = s?.st?.find(z => z.id === t.id); return `<td class="u-st ${!y ? '' : y.of ? (y.n === y.of ? 'ok' : y.n ? 'half' : y.v ? 'seen' : '') : y.v ? 'ok' : ''}" title="${esc(t.t)}${y ? `: ${y.of ? `${y.n}/${y.of} gelöst` : y.v ? 'angesehen' : ''}${y.tips ? `, ${y.tips} Tipp${y.tips === 1 ? '' : 's'}` : ''}${y.sols ? `, ${y.sols} Lösung${y.sols === 1 ? '' : 'en'}` : ''}` : ''}">${y ? (y.of ? (y.n === y.of ? '✓' : y.n ? `${y.n}/${y.of}` : y.v ? '·' : '') : y.v ? '✓' : '') : ''}</td>`; }).join('')}
        ${cTips ? `<td>${s ? s.st.reduce((a, z) => a + (z.tips || 0), 0) || '' : ''}</td>` : ''}${cMins ? `<td class="help nowrap">${s ? `${s.mins} min${tdev(s.mins, A)}` : ''}</td>` : ''}${cSub ? `<td>${x?.submitted ? `<span class="chip good" title="${esc(new Date(x.submitted * 1000).toLocaleString('de-DE'))}">✓</span>` : s && s.total > 0 && s.solved >= s.total ? '<span class="chip" title="fertig, nicht abgegeben – alle Aufgaben gelöst">🏁</span>' : ''}</td>` : ''}</tr>`; }).join('')}</table></div>` : ''}
    ${RX.length ? (() => { const np = RX.filter(r => !P.dev.get(r.sid)?.paired).length, rest = RX.length - np, nm = RX.slice(0, 6).map(r => esc(`${r.v || ''} ${(r.n || '').slice(0, 1)}.`.trim())).join(', ') + (RX.length > 6 ? ' …' : '');
      return `<p class="u-rest">${frozen ? `${RX.length} ohne Bearbeitung` : np ? `<a href="#" data-gocpl="1">${np} noch nicht ${P.c.leih ? 'angemeldet' : 'gekoppelt'}${rest ? `, ${rest} noch nicht begonnen` : ''} – zur ${P.c.leih ? 'Anmeldung' : 'Kopplung'} ›</a>` : `${rest} noch nicht begonnen`} <span class="help">${nm}</span></p>`; })() : ''}`;
}
function drawLive(H, P) { if (P.ov) return P.ov(true); const z = $('#uLz'); if (z) { z.innerHTML = LZ.lzHtml(H, P); LZ.lzTick(H, P); } const rd = $('#uReady'); if (rd) rd.innerHTML = runHtml(H, P, 'ready'); const el = $('#uRun'); if (el) el.innerHTML = runHtml(H, P); const s = $('#uStat'); if (s) s.innerHTML = statHtml(H, P); const c = $('#uCpl'); if (c) c.innerHTML = couplingHtml(H, P);
  const ss = $('#uStatSum'); if (ss) ss.textContent = statSum(P); const cs = $('#uCplSum'); if (cs) cs.textContent = cplSum(P); }
function drawSeen(H, P) { drawLive(H, P); }
/** beendete Einheit: wieder aufnehmen (falls versehentlich beendet) oder löschen (verschwindet auch aus der Statistik) */
const ASK_REOPEN = 'Einheit wieder aufnehmen?\n\nDie Einheit läuft wieder. Die Schüler sehen sie grün und können weiterarbeiten, ihr bisheriger Stand bleibt.';
const ASK_DEL = 'Einheit mit allen Bearbeitungsständen löschen?\n\nSie verschwindet auch aus der Statistik. Das lässt sich nicht rückgängig machen.';
/** Ø der Abweichungen der Bearbeitungszeit vom Klassen-Ø über alle Einheiten einer Person */
function zeitDev(P, U, r) {
  const d = U.filter(u => u.form !== 'jpad' && forSid(u, r.sid)).map(u => { const x = P.prog.get(u.id)?.get(r.sid), A = agg(P, u); return x?.sum && A && A.n >= 2 && A.mins >= 1 ? (x.sum.mins || 0) / A.mins - 1 : null; }).filter(x => x != null);
  if (!d.length) return ''; const m = Math.round(100 * d.reduce((a, b) => a + b, 0) / d.length);
  return ` <span class="u-dt" title="Bearbeitungszeit im Schnitt im Vergleich zum Ø der Klasse">⏱ ${m > 0 ? '+' : m < 0 ? '−' : '±'}${Math.abs(m)} %</span>`;
}
function statHtml(H, P) {
  const { esc } = H, U = P.units.filter(u => !u.sol && u.status !== 'bereit' && u.form !== 'board' && !asgOf(P, u)).slice().reverse();
  const jpLp = (u, r) => typeof P.prog.get(u.id)?.get(r.sid)?.sum?.pct === 'number'; // JPad-Einheit, deren Lernpfad Fortschritt meldet
  const pctOf = (u, r) => { if (!forSid(u, r.sid)) return null; const x = P.prog.get(u.id)?.get(r.sid); return u.form === 'jpad' && !jpLp(u, r) ? (x ? (x.run ? 2 : 1) : null) : x ? x.sum?.pct ?? 0 : null; };
  const avgOf = r => { const v = U.filter(u => (u.form !== 'jpad' || jpLp(u, r)) && forSid(u, r.sid)).map(u => P.prog.get(u.id)?.get(r.sid)?.sum?.pct ?? 0); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null; };
  const RS = usorted(P.roster, 'stat', (r, k) => k === 'avg' ? avgOf(r) : k.startsWith('u:') ? pctOf(U.find(u => u.id === +k.slice(2)) || {}, r) : null);
  return `<div class="scroll-x"><table class="t u-tab"><tr>${sth('stat', 'name', 'Name')}${U.map(u => `<th class="k-ex u-sort${USORT.stat?.k === 'u:' + u.id ? ' on' : ''}" data-usort="stat|u:${u.id}" role="button" tabindex="0" title="${esc(u.title)} – sortieren">${esc((u.title || '–').slice(0, 14))}${(u.title || '').length > 14 ? '…' : ''}<br><span class="help">${new Date(u.started * 1000).toLocaleDateString('de-DE', { day: 'numeric', month: 'numeric' })}</span>${u.status === 'beendet' ? ` <button type="button" class="btn sm ghost danger u-sdel" data-udel="${u.id}" title="Einheit „${esc(u.title || '')}“ löschen – mit allen Bearbeitungsständen" aria-label="Einheit löschen">🗑</button>` : ''}<i class="u-arr" aria-hidden="true">${USORT.stat?.k === 'u:' + u.id ? (USORT.stat.d > 0 ? '▲' : '▼') : '↕'}</i></th>`).join('')}${sth('stat', 'avg', 'Ø')}</tr>
    ${RS.map(r => { const v = U.filter(u => (u.form !== 'jpad' || jpLp(u, r)) && forSid(u, r.sid)).map(u => P.prog.get(u.id)?.get(r.sid)?.sum?.pct ?? 0);
      return `<tr><td>${nameCell(esc, r)}</td>${U.map(u => { if (!forSid(u, r.sid)) return '<td class="help">–</td>'; const x = P.prog.get(u.id)?.get(r.sid);
        if (u.form !== 'jpad' && x?.sum) { const A = agg(P, u); return `<td class="nowrap${rowCls(A, x.sum.pct) ? ' ' + rowCls(A, x.sum.pct).slice(8, -1) : ''}">${x.sum.pct} %${x.submitted ? ' ✓' : ''}${tdev(x.sum.mins || 0, A)}</td>`; }
        if (u.form === 'jpad' && jpLp(u, r)) { const A = agg(P, u); return `<td class="nowrap${rowCls(A, x.sum.pct) ? ' ' + rowCls(A, x.sum.pct).slice(8, -1) : ''}">${x.sum.pct} %${x.run ? (x.run.error ? ' <span title="letzter Lauf mit Fehler">⚠</span>' : ' <span title="Programm ausgeführt">▶</span>') : ''}${tdev(x.sum.mins || 0, A)}</td>`; }
        if (u.form === 'jpad') return `<td>${x ? (x.run ? (x.run.error ? '<span title="letzter Lauf mit Fehler">⚠</span>' : '<span title="Programm ausgeführt">▶</span>') : '<span title="Code geschrieben">✎</span>') : '<span class="help">–</span>'}</td>`; return `<td>${x ? `${x.sum?.pct ?? 0} %${x.submitted ? ' ✓' : ''}` : '<span class="help">0 %</span>'}</td>`; }).join('')}<td class="nowrap"><b>${v.length ? Math.round(v.reduce((a, b) => a + b, 0) / v.length) + ' %' : ''}</b>${zeitDev(P, U, r)}</td></tr>`; }).join('')}</table></div>
    <p class="help">Prozent = gelöste Aufgaben des Lernpfads (ohne Aufgaben: angesehene Stationen) · +/− % = Bearbeitungszeit im Vergleich zum Ø der Klasse (+ = länger) · rot/grün = mehr als 20 % hinter bzw. vor dem Ø-Fortschritt · ✓ abgegeben · – nicht für diese Person gestartet${P.units.some(u => u.form === 'jpad') ? ' · JPad: ✎ Code geschrieben, ▶ ausgeführt, ⚠ letzter Lauf mit Fehler' : ''}. Das ist keine Note.</p>`;
}
function couplingHtml(H, P) {
  const { esc } = H;
  const st = r => { const C = P.couplings.filter(k => k.sid === r.sid), d = P.dev.get(r.sid);
    if (C.some(k => +k.revoked) && !d?.paired) return '<span class="chip warn">abgemeldet</span>';
    if (d?.paired) return `<span class="chip good">gekoppelt</span> <span class="help">${esc(ago(P.now, d.seen))}</span>`;
    if (C.some(k => +k.open)) return '<span class="chip">QR-Code erstellt, noch nicht gescannt</span>';
    return '<span class="help">nicht gekoppelt</span>'; };
  return `<div class="scroll-x"><table class="t"><tr><th>Name</th><th>Status</th><th></th></tr>${P.roster.map(r => `<tr><td>${nameCell(esc, r)}</td><td>${st(r)}</td>
    <td style="white-space:nowrap"><button class="btn sm ghost" data-uqr="${esc(r.sid)}" title="Neuen QR-Code erzeugen (z. B. für ein neues oder zweites Gerät)" aria-label="Neuer QR-Code für ${esc(r.v)} ${esc(r.n)}">${ic('qr')}</button>${P.dev.get(r.sid)?.paired ? ` <button class="btn sm ghost danger" data-urev="${esc(r.sid)}" title="Alle Geräte dieser Person abmelden">Abmelden</button>` : ''}</td></tr>`).join('')}</table></div>`;
}
async function onClick(H, P, ev) {
  const sm = ev.target.closest('summary'), fold = sm?.parentElement?.matches?.('details[data-usec]') ? sm.parentElement : null; // einklappbare Abschnitte: Stand merken, weil Teile neu gezeichnet werden
  if (fold) { ev.preventDefault(); const k = fold.dataset.usec; P.sec = P.sec || {}; P.sec[k] = !fold.open; fold.open = P.sec[k]; return; }
  if (ev.target.closest('[data-mtafel]')) return $('#uTafel')?.click();
  if (ev.target.closest('[data-mqr]')) return $('#uQr')?.click();
  const gc = ev.target.closest('[data-gocpl]'); if (gc) { ev.preventDefault(); P.sec = P.sec || {}; P.sec.cpl = true; const d = $('#uCplSec'); if (d) { d.open = true; d.scrollIntoView({ behavior: 'smooth', block: 'start' }); } return; }
  const mv = ev.target.closest('[data-umove],[data-usolo]');
  if (mv) { const u = P.units.find(x => x.id === +(mv.dataset.umove || mv.dataset.usolo)); if (u) { P.umore = 0; drawLive(H, P); (mv.dataset.umove ? moveDialog : soloUnit)(H, P, u); } return; }
  const um = ev.target.closest('[data-umore]'); // „⋯“ einer Einheit: bleibt offen, auch wenn die Live-Ansicht neu zeichnet
  if (um) { P.umore = P.umore === +um.dataset.umore ? 0 : +um.dataset.umore; drawLive(H, P); if (P.umore) $('.u-umenu [role=menuitem]')?.focus(); return; }
  if (P.umore && !ev.target.closest('.u-umenu')) { P.umore = 0; drawLive(H, P); if (!ev.target.closest('button,a,summary')) return; }
  if (ev.target.closest('.u-umenu [role=menuitem]')) { P.umore = 0; drawLive(H, P); }
  if (await LZ.lzClick(H, P, ev)) return; // Lernzeit: Karte und „Neue Lernzeit“
  const fi = ev.target.closest('[data-frinfo]'); if (fi) { const u = P.units.find(x => x.id === +fi.dataset.frinfo); if (u) FR.aboutDialog(H, htmlBridged(H, P, u)); return; }
  const fk = ev.target.closest('[data-fack]'); if (fk) { P.fack = P.fack || new Map(); P.fack.set(fk.dataset.fack, P.now || Math.floor(Date.now() / 1000)); drawLive(H, P); return; }
  const upl = ev.target.closest('[data-uplenum]'); if (upl) return unitPlenum(H, P, +upl.dataset.uplenum);
  if (!ev.target.closest('#uWhat,#uTip') && $('#uTip') && !$('#uTip').hidden) { $('#uTip').hidden = true; $('#uWhat').setAttribute('aria-expanded', 'false'); }
  const tg = ev.target.closest('[data-utog],[data-uold]');
  if (tg && !ev.target.closest('.u-uhead .btn, .lz-sol')) { if (tg.dataset.uold) P.showOld = !P.showOld; else { const u = P.units.find(x => x.id === +tg.dataset.utog); if (u) uToggle(u, P); } drawLive(H, P); return; }
  const { api, esc, toast, dialog } = H, b = ev.target.closest('[data-ustart],[data-upause],[data-uresume],[data-uend],[data-uqr],[data-urev],[data-ureopen],[data-udel],[data-usort],[data-uann],[data-uview],[data-usol],[data-ufix],[data-uundo],[data-tshow],[data-tend],[data-uwatch],[data-pwatch],[data-utg],[data-selfdel],[data-uboard],[data-usched],[data-uext],[data-ib],[data-lseen],[data-ltafel],[data-lnote],[data-fold],[data-lseenall],[data-lnoteall],[data-iball]'); if (!b) return;
  if (b.dataset.fold) { P.fold = P.fold || {}; P.fold[b.dataset.fold] = !b.parentElement.open; return; } // Auf-/Zuklappen merken (übersteht das Neuzeichnen)
  if (b.dataset.lseenall) { const S2 = LEIH_SEEN(P.cid); (P.outs || []).forEach(o => S2.add(o.sid + ':' + o.out_at)); try { sessionStorage.setItem('probe-leihseen-' + P.cid, JSON.stringify([...S2])); } catch (er) { } $('#uLeih').innerHTML = P.leihH = leihHtml(H, P); return; }
  if (b.dataset.lnoteall) { b.disabled = true; let n = 0; for (const x of [...(P.notes || [])]) { try { await api('ut_note', { id: P.cid, coupling: +x.id, op: 'ok' }); P.notes = P.notes.filter(y => +y.id !== +x.id); n++; } catch (er) { toast('⚠ ' + esc(er.message)); break; } } $('#uLeih').innerHTML = P.leihH = leihHtml(H, P); if (n) toast(`✓ ${n} gesehen`); return; }
  if (b.dataset.iball) { b.disabled = true; let n = 0; try { n = await inboxMarkAllOk(H, P.cid, P.D, (P.inbox?.neu || []).filter(x => !x.sus).map(x => ({ sid: x.sid, k: +x.k }))); } catch (er) { toast('⚠ ' + esc(er.message)); b.disabled = false; return; } P.inboxSig = ''; await inboxRefresh(H, P); if (n) toast(`✓ ${n} ${n === 1 ? 'Gerät' : 'Geräte'} in Ordnung`); return; }
  if (b.dataset.lseen) { const S2 = LEIH_SEEN(P.cid); S2.add(b.dataset.lseen); try { sessionStorage.setItem('probe-leihseen-' + P.cid, JSON.stringify([...S2])); } catch (er) { } $('#uLeih').innerHTML = P.leihH = leihHtml(H, P); return; }
  if (b.dataset.ltafel) { $('#uTafel')?.click(); return; }
  if (b.dataset.lnote) { b.disabled = true; try { await api('ut_note', { id: P.cid, coupling: +b.dataset.k, op: b.dataset.lnote }); P.notes = (P.notes || []).filter(x => +x.id !== +b.dataset.k); $('#uLeih').innerHTML = P.leihH = leihHtml(H, P); toast(b.dataset.lnote === 'off' ? 'Zugang in Safari abgemeldet' : '✓ gesehen'); } catch (er) { b.disabled = false; toast('⚠ ' + esc(er.message)); } return; }
  if (b.dataset.ib) { const was = b.dataset.ib; if (was === 'sperren' && !confirm('Gerät sperren?\n\nEs bekommt keine Kurse mehr über die Inbox. Alle Geräte dieses Kindes werden in diesem Kurs abgemeldet – das Kind koppelt sich danach neu mit einem QR-Code.')) return; b.disabled = true;
    try { await inboxMark(H, P.cid, P.D, b.dataset.sid, +b.dataset.k, was); P.inboxSig = ''; await inboxRefresh(H, P); if (was === 'sperren') { toast('Gerät gesperrt'); await reload(H, P); } else if (was === 'ablehnen') toast('Gerät abgelehnt'); } catch (er) { toast('⚠ ' + esc(er.message)); b.disabled = false; } return; }
  if (b.dataset.uboard) return boardView(H, P, +b.dataset.uboard);
  if (b.dataset.usched) return schedDialog(H, P, +b.dataset.usched);
  if (b.dataset.uext) { const u = P.units.find(x => x.id === +b.dataset.uext); if (!u?.end_at) return; b.disabled = true;
    try { await api('ut_unit', { unit: u.id, op: 'sched', end_at: +u.end_at + 86400 }); toast(`Verlängert – läuft jetzt bis ${schedT(+u.end_at + 86400)}`, 4000); await reload(H, P); } catch (er) { toast('⚠ ' + esc(er.message)); b.disabled = false; } return; }
  if (b.dataset.ustart || b.dataset.upause || b.dataset.uresume) { // vorbereitet → läuft ⇄ pausiert (die angehängte Challenge macht mit)
    const id = +(b.dataset.ustart || b.dataset.upause || b.dataset.uresume), op = b.dataset.ustart ? 'start' : b.dataset.upause ? 'pause' : 'resume', u = P.units.find(x => x.id === id);
    if (op === 'pause' && !confirm('Einheit pausieren?\n\nDie Kinder sehen sie weiter, können aber nicht weiterarbeiten, bis du sie fortsetzt. Abgaben werden erst beim Beenden eingesammelt.')) return;
    b.disabled = true;
    try { await api('ut_unit', { unit: id, op });
      toast(op === 'start' ? '▶ Gestartet – erscheint jetzt auf den iPads' : op === 'pause' ? '⏸ Pausiert' : '▶ Geht weiter', 4000); await reload(H, P);
      if (op === 'start' && !u?.after_id && P.lz?.unit === id && await LZ.lzOpenPresi(H, P)) { } // Lernzeit mit Presi: Eröffnung zeigen
      else if (op === 'start' && u?.form === 'lernpfad' && !u.after_id) unitPlenum(H, P, id, { quiet: true }); // Fahrplan gleich zeigen, wenn es einen gibt – Uhrzeiten ab jetzt
    } catch (er) { b.disabled = false; toast('⚠ ' + esc(er.message)); }
    return; }
  if (b.dataset.uann) return annDialog(H, P, +b.dataset.uann);
  if (b.dataset.utg) return targetsDialog(H, P, +b.dataset.utg);
  if (b.dataset.uadd) return addKidsDialog(H, P, +b.dataset.uadd);
  if (b.dataset.ucopy) return foerderCopy(H, P, +b.dataset.ucopy);
  if (b.dataset.selfdel) { const x = P.selfs.find(y => y.sid === b.dataset.selfdel); if (!x || !confirm(`„${x.v} ${x.n}“ aus dem Kurs entfernen?\n\nDie Person hat sich über den Tafel-QR-Code selbst eingetragen. Ihre iPads werden abgemeldet; ihr Stand verschwindet aus der Übersicht.`)) return;
    try { await api('ut_revoke', { id: P.cid, sid: x.sid }); toast(`✕ ${esc(x.v)} ${esc(x.n)} entfernt`); return reload(H, P); } catch (er) { return toast('⚠ ' + esc(er.message)); } }
  if (b.dataset.uview) return viewUnit(H, P, +b.dataset.uview);
  if (b.dataset.usol) return viewUnit(H, P, +b.dataset.usol, { solved: true });
  if (b.dataset.ufix) return fixUnit(H, P, +b.dataset.ufix);
  if (b.dataset.uundo) { if (!confirm('Die vorige Fassung für die Klasse wiederherstellen?\n\nDie Kinder bekommen sie beim nächsten Abgleich, ihr Stand bleibt.')) return;
    try { await api('ut_unit', { unit: +b.dataset.uundo, op: 'docundo' }); DOCC.delete(+b.dataset.uundo); toast('↶ Vorige Fassung gilt wieder'); return reload(H, P); } catch (er) { return toast('⚠ ' + esc(er.message)); } }
  if (b.dataset.usort) { const [tab, k] = b.dataset.usort.split('|'); usortSet(tab, k); return drawLive(H, P); }
  if (b.dataset.ureopen || b.dataset.udel) { const del = !!b.dataset.udel; if (!confirm(del ? ASK_DEL : ASK_REOPEN)) return;
    try { await api('ut_unit', { unit: +(b.dataset.udel || b.dataset.ureopen), op: del ? 'del' : 'reopen' }); toast(del ? '🗑 Einheit gelöscht' : '▶ Einheit läuft wieder'); return reload(H, P); } catch (er) { return toast('⚠ ' + esc(er.message)); } }
  if (b.dataset.uwatch) { const [uid, sid] = b.dataset.uwatch.split('|'); return watchJPad(H, P, +uid, sid); }
  if (b.dataset.pwatch) { const [uid, sid] = b.dataset.pwatch.split('|'); return watchApp(H, P, +uid, sid); }
  if (b.dataset.tshow) return showBoard(H, P);
  if (b.dataset.tend) return endTafel(H, P);
  if (b.dataset.uend && confirm(P.units.find(x => x.id === +b.dataset.uend)?.form === 'jpad' ? 'Einheit beenden? Der Stand wird für dich eingefroren (wieder öffnen ist möglich). Die Schüler können ihr Projekt danach ansehen oder als eigenes Projekt in JPad weiterbauen – das siehst du dann nicht mehr.' : 'Einheit beenden? Der Stand wird eingefroren, die Schüler können nicht mehr weiterarbeiten (wieder öffnen ist möglich).')) { await api('ut_unit', { unit: +b.dataset.uend, op: 'end' }); return reload(H, P); }
  if (b.dataset.uqr) return qrDialog(H, P, [b.dataset.uqr]);
  if (b.dataset.urev && confirm('Alle Geräte dieser Person abmelden? Sie braucht danach einen neuen QR-Code.')) { await api('ut_revoke', { id: P.cid, sid: b.dataset.urev }); return reload(H, P); }
}
async function reload(H, P) { const R = await H.api('ut_class', { id: P.cid }); Object.assign(P, { couplings: R.couplings, units: R.units, now: R.now, c: R.class, lz: R.lz || null, lzHelp: R.lz_help || [], lzPresi: R.lz_presi || [], lzOff: R.now - Date.now() / 1000 }, await solPlans(H, R.sol_plans || [])); if (!R.class.tafel_until) TAFEL.delete(P.cid); await loadSelfs(H, P, R); await TM.wishSync(H, P).catch(() => { }); await pull(H, P); draw(H, P); }

/* ---------- Tafel-QR-Code: gemeinsamer Code mit PIN (15 Minuten) für Schüler ohne persönlichen QR-Code ---------- */
function tafelOn(P) {
  const t = TAFEL.get(P.cid); if (t && t.until > Date.now()) return t;
  if (t) { TAFEL.delete(P.cid); sessionStorage.removeItem('probe-tafel-' + P.cid); }
  return P.c.tafel_until && P.c.tafel_until > P.now ? { until: Date.now() + (P.c.tafel_until - P.now) * 1000 } : null; // auf einem anderen Gerät geöffnet: PIN unbekannt
}
const tafelKeep = (P, t) => { TAFEL.set(P.cid, t); try { sessionStorage.setItem('probe-tafel-' + P.cid, JSON.stringify(t)); } catch (er) { } return t; };
/** neuen Tafel-Code anlegen (der alte gilt damit nicht mehr) */
async function newTafel(H, P) {
  const s = b64u(crypto.getRandomValues(new Uint8Array(16))), pin = String(crypto.getRandomValues(new Uint32Array(1))[0] % 10000).padStart(4, '0');
  const r = await H.api('ut_tafel', { id: P.cid, hash: await sha256hex(s), pin_hash: await sha256hex(s + '|' + pin) });
  P.c.tafel_until = r.until; P.now = r.now; return tafelKeep(P, { s, pin, until: Date.now() + (r.until - r.now) * 1000, from: r.now });
}
/** laufenden Code weiterverwenden und wieder auf 15 Minuten verlängern (QR-Code und PIN bleiben gleich), sonst einen neuen anlegen */
async function moreTafel(H, P) {
  const t = TAFEL.get(P.cid); if (!t?.s || !t.pin) return newTafel(H, P);
  try { const r = await H.api('ut_tafel', { id: P.cid, op: 'more', hash: await sha256hex(t.s) }); P.c.tafel_until = r.until; P.now = r.now; return tafelKeep(P, { ...t, until: Date.now() + (r.until - r.now) * 1000 }); }
  catch (er) { if (er.status === 409) return newTafel(H, P); throw er; }
}
async function openTafel(H, P) {
  try { await newTafel(H, P); await classKey(H, P); draw(H, P); showBoard(H, P); } catch (er) { H.toast('⚠ ' + H.esc(er.message)); }
}
const tafelLink = async (H, P, t) => `${new URL('play.html', location.href).href.replace(/[?#].*$/, '')}#t=${P.cid}.${t.s}.${await classKey(H, P)}`;
const CURP = new Map(); // zuletzt aufgebauter Stand je Kurs: die QR-Folie zählt auch weiter, wenn sich die Kursansicht dahinter neu aufbaut
/** QR-Folie nach der letzten Eröffnungsfolie einer Presi – nur in Kursen mit Leih-iPads und nur, wenn etwas läuft (sonst null).
    done: Beschriftung des Knopfs, der die Presi schließt (Lernzeit: damit beginnt die Eigenarbeit) */
function qrSlide(H, P, { unit = null, done = '' } = {}) {
  if (!P.c.leih || !P.units.some(u => u.status === 'laeuft')) return null;
  const { esc } = H;
  return (box, { back, close }) => {
    let off = false, busy = false, t = null, retry = 0; const p = () => CURP.get(P.cid) || P;
    box.innerHTML = `<div class="pq-head"><span class="pq-k">${esc(P.c.name)}${P.c.fach ? ' · ' + esc(P.c.fach) : ''}</span><h1>Jetzt seid ihr dran!</h1>${unit?.title ? `<p>${esc(unit.title)}</p>` : ''}</div>
      <div class="pq-main"><div class="pq-qr" data-qr><span>QR-Code wird erstellt …</span></div>
        <div class="pq-side"><div class="pq-l">PIN</div><div class="pq-pin" data-pin>····</div>
          <ol><li>QR-Code mit der Kamera scannen</li><li>PIN eingeben</li><li>Vor- und Nachnamen eingeben – immer gleich geschrieben</li></ol>
          <div class="pq-n" data-n aria-live="polite"></div></div></div>
      <div class="pq-foot"><button type="button" data-qb>${ic('back')} Zurück</button><button type="button" class="pq-go" data-qx>${ic(done ? 'play' : 'check')} ${esc(done || 'Presi schließen')}</button></div>`;
    $('[data-qb]', box).onclick = back; $('[data-qx]', box).onclick = close;
    const load = async () => {
      if (busy || off) return; busy = true;
      try { const old = t?.s; t = await moreTafel(H, p()); const link = await tafelLink(H, p(), t); if (off) return;
        if (t.s !== old) { $('[data-qr]', box).innerHTML = qrSvg(link, { title: 'Tafel-QR-Code' }); $('[data-pin]', box).textContent = t.pin; } }
      catch (er) { retry = Date.now() + 10000; if (!off && (!t || t.until <= Date.now())) { t = null; $('[data-pin]', box).textContent = '····'; $('[data-qr]', box).innerHTML = `<span>${esc(er.message)}<br>Neuer Versuch in 10 Sekunden …</span>`; } }
      finally { busy = false; }
    };
    const tick = () => { $('[data-n]', box).textContent = cplSum(p()); if ((!t || t.until - Date.now() < 5 * 60000) && Date.now() > retry) load(); };
    const iv = setInterval(tick, 1000); tick();
    return () => { off = true; clearInterval(iv); };
  };
}
async function endTafel(H, P) {
  try { await H.api('ut_tafel', { id: P.cid, op: 'end' }); } catch (er) { H.toast('⚠ ' + H.esc(er.message)); return; }
  TAFEL.delete(P.cid); sessionStorage.removeItem('probe-tafel-' + P.cid); P.c.tafel_until = null; $('.u-board')?.remove(); draw(H, P); H.toast('Tafel-Code beendet');
}
function boardCount(P) {
  const el = $('.u-board [data-tn]'), t = TAFEL.get(P.cid); if (!el || !t) return;
  const n = P.couplings.filter(k => k.sid[0] === 'T' && +k.paired >= (t.from || 0)).length;
  el.textContent = n ? `${n} ${n === 1 ? 'hat' : 'haben'} sich eingetragen` : '';
}
/** Vollbild für Beamer oder Tafel: großer QR-Code, PIN, Restzeit */
async function showBoard(H, P) {
  const { esc } = H, t = tafelOn(P); if (!t?.pin) return;
  const link = await tafelLink(H, P, t);
  $('.u-board')?.remove();
  const el = document.createElement('div'); el.className = 'u-board'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', 'Tafel-QR-Code');
  el.innerHTML = `<div class="ub-top"><b>${esc(P.c.name)}${P.c.fach ? ' · ' + esc(P.c.fach) : ''}</b> · pathfinder<span class="sp"></span><button class="btn" data-bclose>Schließen</button><button class="btn ghost danger" data-bend>Tafel-Code beenden</button></div>
    <div class="ub-main"><div class="ub-qr">${qrSvg(link, { title: 'Tafel-QR-Code' })}</div>
      <div class="ub-side"><div class="ub-l">PIN</div><div class="ub-pin">${esc(t.pin)}</div>
        <ol><li>QR-Code mit der Kamera scannen</li><li>PIN eingeben</li><li>Vor- und Nachnamen eintragen</li></ol>
        <div class="ub-left" data-bleft></div><div class="ub-n" data-tn></div></div></div>`;
  document.body.appendChild(el); boardCount(P);
  const tick = () => { const ms = t.until - Date.now(), x = $('[data-bleft]', el); if (!x) { clearInterval(iv); return; }
    if (ms <= 0) { clearInterval(iv); x.innerHTML = 'abgelaufen – <button class="btn pri" data-bnew>Neuer Tafel-Code</button>'; $('.ub-qr', el).classList.add('off'); $('.ub-pin', el).classList.add('off'); return; }
    x.textContent = `gilt noch ${Math.floor(ms / 60000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')} min`; const m = $('[data-tleft]'); if (m) m.textContent = `${Math.max(1, Math.ceil(ms / 60000))} min`; };
  const iv = setInterval(tick, 1000); tick();
  const close = () => { clearInterval(iv); el.remove(); removeEventListener('keydown', key); draw(H, P); };
  const key = e => { if (e.key === 'Escape') close(); }; addEventListener('keydown', key);
  el.onclick = async e => {
    if (e.target.closest('[data-bclose]')) close();
    if (e.target.closest('[data-bend]')) { clearInterval(iv); removeEventListener('keydown', key); await endTafel(H, P); }
    if (e.target.closest('[data-bnew]')) { clearInterval(iv); removeEventListener('keydown', key); el.remove(); openTafel(H, P); }
  };
}
/** selbst eingetragene Namen der Namensliste zuordnen (Vorschläge wie bei den Prüfungen) oder in die Namensliste aufnehmen */
async function mergeDialog(H, P) {
  const { dialog, esc, api, K, S, toast, withBusy } = H, { matchRoster } = await import('./names.js');
  const L = P.selfs, M = matchRoster(P.base, L.map((x, i) => ({ id: i, v: x.v, n: x.n })));
  const pre = i => { const m = M.byPerson.get(i); return m ? P.base[m.idx].sid : P.base.length ? '' : '+'; };
  const d = dialog('⇄ Namen zuordnen', `<p class="help">Links, was die Schüler selbst eingetippt haben; rechts der Name in der Klasse. Fortschritt und Abgaben wandern mit. Gelb = ähnlicher Name, bitte prüfen.</p>
    <div class="m-list">${L.map((x, i) => { const m = M.byPerson.get(i), v = pre(i); return `<label class="m-row${m ? ' fuzzy' : ''}"><span><b>${esc(x.n)}</b>, ${esc(x.v)}${x.at ? ` <small class="help">${new Date(x.at * 1000).toLocaleDateString('de-DE')}</small>` : ''}${m ? '<br><span class="chip warn">ähnlicher Name – bitte prüfen</span>' : ''}</span>
      <select data-i="${i}"><option value=""${v === '' ? ' selected' : ''}>– später zuordnen –</option><option value="+"${v === '+' ? ' selected' : ''}>＋ in die Namensliste aufnehmen</option><option value="-">✕ entfernen (versehentlich eingetragen)</option>
      ${P.base.length ? `<optgroup label="Namensliste">${P.base.map(r => `<option value="${esc(r.sid)}"${r.sid === v ? ' selected' : ''}>${esc(r.n)}, ${esc(r.v)}</option>`).join('')}</optgroup>` : ''}
      ${L.length > 1 ? `<optgroup label="Gleiche Person (z. B. Tippfehler)">${L.filter(y => y.sid !== x.sid).map(y => `<option value="${esc(y.sid)}">→ ${esc(y.n)}, ${esc(y.v)}</option>`).join('')}</optgroup>` : ''}</select></label>`; }).join('')}</div>
    <div class="err" id="err"></div><button class="btn pri" id="go">Zuordnung speichern</button>`, { wide: true });
  $('#go', d.el).onclick = async () => {
    const sel = $$('select[data-i]', d.el).map(s => [L[+s.dataset.i], s.value]).filter(([, v]) => v);
    if (!sel.length) { d.close(); return; }
    $('#go', d.el).disabled = true;
    try {
      await withBusy('wird zugeordnet …', async () => {
        const add = sel.filter(([, v]) => v === '+').map(([x]) => ({ sid: x.sid, v: x.v, n: x.n }));
        if (add.length) { // erst die Namensliste (für dich verschlüsselt), dann die Kopplungen
          const c = P.D.c, roster = [...P.base, ...add].sort((a, b) => `${a.n} ${a.v}`.localeCompare(`${b.n} ${b.v}`, 'de'));
          await api('cl_save', { id: c.id, name: c.name, fach_id: c.fach_id || 0, gewicht: c.gewicht, roster_enc: await K.seal(S.keys.pub_key, roster), roster_n: rosterN(roster) });
          P.base = P.D.roster = roster;
        }
        for (const [x, v] of sel) { if (v === '-') await api('ut_revoke', { id: P.cid, sid: x.sid }); else await api('ut_merge', { id: P.cid, from: x.sid, to: v === '+' ? x.sid : v }); } // entfernen: alle iPads der Person abmelden
      });
      d.close(); toast(`✓ ${sel.length} ${sel.length === 1 ? 'Name' : 'Namen'} zugeordnet`); reload(H, P);
    } catch (er) { $('#err', d.el).textContent = er.message; $('#go', d.el).disabled = false; }
  };
}

/** Klassenschlüssel (einmal je Klasse; steckt in den QR-Codes) */
/* ---------- pathfinder-Vorschau als Testschüler: eigener pathfinder-Speicher je Testschüler (play.html?test=<Kennung>), einmal gekoppelt ---------- */
/** ist dieser Testschüler im pathfinder-Speicher dieses Browsers schon mit dem Kurs gekoppelt? */
const testCoupled = (sid, cid) => new Promise(ok => {
  try { const q = indexedDB.open('probe-unterricht-test-' + sid);
    q.onsuccess = () => { const db = q.result; if (!db.objectStoreNames.contains('k')) { db.close(); return ok(false); }
      const g = db.transaction('k').objectStore('k').get(+cid); g.onsuccess = () => { db.close(); ok(!!g.result?.token); }; g.onerror = () => { db.close(); ok(false); }; };
    q.onerror = q.onblocked = () => ok(false);
  } catch (e) { ok(false); }
});
async function playPreview(H, P) {
  const { esc, toast, dialog } = H;
  const open = async (r, w) => {
    try {
      let url = new URL('play.html', location.href).href.replace(/[?#].*$/, '') + '?test=' + encodeURIComponent(r.sid);
      if (!(await testCoupled(r.sid, P.cid))) { // erstes Mal: einmaliger Kopplungscode wie auf dem QR-Code (gilt nur für diesen Testschüler)
        const k = await classKey(H, P), sec = b64u(crypto.getRandomValues(new Uint8Array(16)));
        await H.api('ut_qr', { id: P.cid, items: [{ sid: r.sid, qr_hash: await sha256hex(sec) }] });
        url += `#u=${P.cid}.${sec}.${k}.${encodeURIComponent(`${r.v}|${r.n}`.slice(0, 40))}`;
      }
      w.location.href = url;
    } catch (er) { try { w.close(); } catch (x) { } toast('⚠ ' + esc(er.message), 6000); }
  };
  let T = P.base.filter(r => r.test);
  if (T.length > 1) {
    const d = dialog('▶ pathfinder-Vorschau', `<p>Als welcher Testschüler möchtest du pathfinder öffnen? Jeder hat in diesem Browser seinen eigenen pathfinder-Speicher.</p>
      <div class="sv-list">${T.map((r, i) => `<button class="btn yel" data-pv="${i}">${ic('play')} ${esc(r.v)} ${esc(r.n)}</button>`).join('')}</div><div class="btns"><button class="btn" data-close>Abbrechen</button></div>`);
    d.el.addEventListener('click', ev => { const b = ev.target.closest('[data-pv]'); if (!b) return; const w = window.open('about:blank', '_blank'); d.close(); if (w) open(T[+b.dataset.pv], w); else toast('Der neue Tab wurde blockiert – bitte Pop-ups für probe erlauben.', 6000); });
    return;
  }
  const w = window.open('about:blank', '_blank'); if (!w) { toast('Der neue Tab wurde blockiert – bitte Pop-ups für probe erlauben.', 6000); return; }
  if (!T.length) { // noch kein Testschüler: einen anlegen (zählt in keiner Statistik und nicht zur Kursgröße)
    try {
      const D = await loadClass(H, P.cid), R = [...(D.roster || [])], { newSid } = await import('./klassen.js');
      const x = { n: 'Test', v: 'Schüler', sid: newSid(), test: true }; R.push(x);
      await H.api('cl_roster', { id: P.cid, roster_enc: await H.K.seal(H.S.keys.pub_key, R), roster_n: rosterN(R) });
      toast('🧪 Testschüler „Schüler Test“ angelegt – er zählt in keiner Statistik.', 6000);
      P.base = [...P.base, x]; if (P.D) P.D.roster = P.base; await reload(H, P); T = [x];
    } catch (er) { try { w.close(); } catch (e) { } toast('⚠ Testschüler ließ sich nicht anlegen: ' + esc(er.message), 6000); return; }
  }
  open(T[0], w);
}
async function classKey(H, P) {
  if (P.k) return P.k;
  let enc = P.ukey;
  if (!enc) { enc = (await H.api('ut_key', { id: P.cid, ukey_enc: await H.K.seal(H.S.keys.pub_key, { k: H.K.newExamKey() }) })).ukey_enc; P.ukey = enc; }
  P.k = (await H.K.open(H.S.priv, enc)).k; return P.k;
}

/** laufende Einheit: Plenumstafel ihres Lernpfads zeigen (Uhrzeiten ab jetzt, auf 5 Minuten gerundet) */
async function unitPlenum(H, P, uid, { quiet = false } = {}) {
  const { esc, toast } = H, u = P.units.find(x => x.id === uid); if (!u) return;
  if (quiet) { try { const d = await unitDoc(H, P, u); if (!d?.srcLp || !(await PL.loadPlenum(H, d.srcLp)).P) return; } catch (er) { return; } } // nach „Starten“: nur wenn es einen Fahrplan gibt
  const t0 = PL.round5(Date.now()), kurs = P.c.name || '', fach = P.c.fach || '';
  // Fahrplan auch auf den Schülergeräten (Statusleiste in pathfinder): Uhrzeiten ab jetzt, mit dem Klassenschlüssel verschlüsselt
  const onBoard = async (tf, design) => { try { await H.api('ut_unit', { unit: u.id, op: 'board', board_enc: await H.K.sealExamDoc(await ukeyOf(H, P, u), { tf, t0, kurs, fach, design }) }); } catch (er) { toast('⚠ Fahrplan für die Kinder: ' + esc(er.message), 5000); } };
  const h = PL.openPlenum(H, 0, { P: null, doc: null, present: true, kurs, fach, t0, onBoard });
  try {
    const d = await unitDoc(H, P, u); if (!d?.srcLp) throw new Error('Zu dieser Einheit ist kein Lernpfad unter „Lernpakete“ bekannt.');
    const R = await PL.loadPlenum(H, d.srcLp); if (!R.P) throw new Error('Zu diesem Lernpfad gibt es noch keine Plenumstafel (Unterricht › Lernpakete › Fahrplan).');
    h.load(R.P, d, d.srcLp);
  } catch (er) { h.close(); toast('⚠ ' + esc(er.message), 6000); }
}

/** Empfänger einer Einheit ändern: ganze Klasse oder ausgewählte Schüler:innen (auch während sie läuft) */
/** Förderchallenge: Kinder ohne Stationen (z. B. bei der Prüfung gefehlt) dazunehmen – neue Fassung der Einheit mit erweiterter Zuteilung.
   Die Zuteilung steht weiter nur verschlüsselt (Kursschlüssel) im Lernpfad; der Server sieht nur eine neue Fassung. */
async function addKidsDialog(H, P, uid) {
  const { api, esc, dialog, toast, K } = H, u = P.units.find(x => x.id === uid); if (!u) return;
  let ck, doc; try { ck = await ukeyOf(H, P, u); doc = await K.openExamDoc(ck, (await api('ut_unit', { unit: uid, op: 'doc' })).doc_enc); } catch (er) { return toast('⚠ ' + esc(er.message)); }
  if (!doc.assign) return toast('Das ist keine Förderchallenge mit Zuteilung – nimm „Für wen“.');
  const AS = doc.assign, nrOf = doc.verb?.nr || {};
  const ST = (doc.stations || []).filter(s => !s.hide).map(s => ({ id: s.id, t: nrOf[s.id] ? `Aufgabe ${nrOf[s.id]}${s.title && !/^\s*Aufgabe\s*\d+\s*$/i.test(s.title) ? ' – ' + s.title.replace(/^\s*Aufgabe\s*\d+\s*[–:-]?\s*/i, '') : ''}` : (s.title || 'ohne Titel') }));
  const R = [...rosterOf(P, u)].sort((a, b) => `${a.n} ${a.v}`.localeCompare(`${b.n} ${b.v}`, 'de')), frei = R.filter(r => !(AS[r.sid] || []).length), hat = R.length - frei.length;
  if (!frei.length) return toast('Alle Kinder der Namensliste haben schon Stationen.');
  const d = dialog(`👥 Kind dazunehmen – ${esc(u.title || 'Challenge')}`, `<p class="help" style="margin:0 0 8px">Für Kinder, die keine Stationen haben – etwa weil sie bei der Prüfung gefehlt haben. ${hat} Kind${hat === 1 ? ' hat' : 'er haben'} schon ${hat === 1 ? 'seine' : 'ihre'} Stationen, daran ändert sich nichts.</p>
    <fieldset class="prefs"><legend>Wer?</legend><div class="u-sel" id="akK">${frei.map(r => `<label><input type="checkbox" value="${esc(r.sid)}"> ${esc(r.n)}, ${esc(r.v)}</label>`).join('')}</div></fieldset>
    <fieldset class="prefs"><legend>Welche Stationen?</legend><div class="btns" style="justify-content:flex-start;margin:0 0 6px"><button type="button" class="btn sm" data-akall="1">alle</button><button type="button" class="btn sm" data-akall="0">keine</button></div>
      <div class="u-sel" id="akS">${ST.map(s => `<label><input type="checkbox" value="${esc(s.id)}" checked> ${esc(s.t)}</label>`).join('')}</div></fieldset>
    <p class="help">Die Kinder sehen die Challenge beim nächsten Abgleich (wenige Sekunden) – mit genau diesen Stationen.</p>
    <div class="err" id="err"></div><div class="btns"><button class="btn" data-close>Abbrechen</button><button class="btn pri" id="go">Dazunehmen</button></div>`);
  const E = s => d.el.querySelector(s), on = id => [...d.el.querySelectorAll(`#${id} input:checked`)].map(b => b.value);
  const upd = () => { const k = on('akK').length, n = on('akS').length; E('#go').textContent = k ? `${k} Kind${k === 1 ? '' : 'er'} dazunehmen` : 'Dazunehmen'; E('#go').disabled = !k || !n; };
  upd(); d.el.addEventListener('change', upd);
  d.el.addEventListener('click', async ev => {
    const a = ev.target.closest('[data-akall]'); if (a) { d.el.querySelectorAll('#akS input').forEach(b => { b.checked = a.dataset.akall === '1'; }); upd(); return; }
    if (!ev.target.closest('#go')) return;
    const kids = on('akK'), sts = on('akS'); if (!kids.length || !sts.length) return;
    E('#go').disabled = true;
    try { // frisch laden: zwischendurch kann jemand korrigiert haben
      const cur = await K.openExamDoc(ck, (await api('ut_unit', { unit: uid, op: 'doc' })).doc_enc), nd = { ...cur, assign: { ...(cur.assign || {}) } };
      for (const sid of kids) if (!(nd.assign[sid] || []).length) nd.assign[sid] = sts.filter(id => (cur.stations || []).some(s => s.id === id));
      await api('ut_unit', { unit: uid, op: 'docupd', doc_enc: await K.sealExamDoc(ck, nd), title: u.title });
      DOCC.delete(uid); P.asg?.delete(uid); d.close(); toast(`👥 ${kids.length} Kind${kids.length === 1 ? '' : 'er'} dazugenommen – ${sts.length} Station${sts.length === 1 ? '' : 'en'}`, 4000); await reload(H, P);
    } catch (er) { E('#err').textContent = er.message; upd(); }
  });
}
/** Förderchallenge als Kopie (alle Stationen, ohne Zuteilung) unter „Lernpakete“ ablegen – für ältere Challenges und weitere Kopien */
async function foerderCopy(H, P, uid) {
  const { api, esc, toast, K, withBusy } = H, u = P.units.find(x => x.id === uid); if (!u) return;
  try {
    const doc = await K.openExamDoc(await ukeyOf(H, P, u), (await api('ut_unit', { unit: uid, op: 'doc' })).doc_enc);
    const IC = await import('./indch.js'); let e = null; if (doc.verb?.exam) try { e = (await api('exam_get', { id: doc.verb.exam })).exam; } catch (er) { }
    const title = e ? IC.foerderTitel(e, H.fmtDate) : `Förder-Challenge · ${plain(u.title || doc.title || '')} · ${P.c?.name || ''}`.slice(0, 200);
    let have = null; try { have = (await api('lp_list')).items.find(x => x.form === 'challenge' && (x.id === doc.srcLp || plain(x.title) === title)); } catch (er) { }
    if (have && !confirm(`Unter „Lernpakete“ gibt es schon „${plain(have.title)}“.\n\nTrotzdem noch eine Kopie anlegen?`)) return;
    const run = () => IC.foerderKopie(H, doc, title, e?.fach || P.c?.fach || '');
    await (withBusy ? withBusy('wird kopiert …', run) : run());
    toast(`✓ Kopie unter „Lernpakete“: ${esc(title)}`, 6000);
  } catch (er) { toast('⚠ ' + esc(er.message)); }
}
function targetsDialog(H, P, uid) {
  const { api, esc, dialog, toast } = H, u = P.units.find(x => x.id === uid); if (!u) return;
  const cur = u.targets ? new Set(JSON.parse(u.targets) || []) : null, M = P.prog.get(u.id) || new Map(), ch = P.units.find(x => +x.after_id === u.id);
  const R = [...P.roster].sort((a, b) => `${a.n} ${a.v}`.localeCompare(`${b.n} ${b.v}`, 'de'));
  const d = dialog(`👥 Schüler:innen – ${esc(u.title || 'Einheit')}`, `<fieldset class="prefs"><legend>Für wen?</legend><label class="pref"><input type="radio" name="tg" value="all"${cur ? '' : ' checked'}><span><b>ganze Klasse</b><small>auch Kinder, die später dazukommen</small></span></label>
      <label class="pref"><input type="radio" name="tg" value="sel"${cur ? ' checked' : ''}><span><b>nur ausgewählte Schüler</b></span></label>
      <div id="tgl" class="u-sel"${cur ? '' : ' hidden'}><div class="btns" style="justify-content:flex-start;margin:0 0 6px"><button type="button" class="btn sm" data-tall="1">alle anhaken</button><button type="button" class="btn sm" data-tall="0">keine</button><span class="help" id="tgn"></span></div>
        ${R.map(r => `<label><input type="checkbox" value="${esc(r.sid)}"${!cur || cur.has(r.sid) ? ' checked' : ''}> ${esc(r.n)}, ${esc(r.v)}${M.has(r.sid) ? ' <span class="help">(hat begonnen)</span>' : ''}</label>`).join('')}</div></fieldset>
    <p class="help">Neu Ausgewählte bekommen die Einheit beim nächsten Abgleich auf ihr iPad. Entfernte sehen sie nicht mehr – ihr Stand bleibt gespeichert, und wenn du sie wieder ergänzt, arbeiten sie dort weiter.${ch ? ' Die Challenge für Schnellere übernimmt dieselbe Auswahl.' : ''}</p>
    <div class="err" id="err"></div><div class="btns"><button class="btn" data-close>Abbrechen</button><button class="btn pri" id="go">Übernehmen</button></div>`);
  const E = s => d.el.querySelector(s), boxes = () => [...d.el.querySelectorAll('#tgl input[type=checkbox]')], some = () => E('[name=tg]:checked').value === 'sel';
  const upd = () => { E('#tgl').hidden = !some(); E('#tgn').textContent = `${boxes().filter(b => b.checked).length} von ${R.length} ausgewählt`; };
  upd(); d.el.addEventListener('change', upd);
  d.el.addEventListener('click', async ev => {
    const a = ev.target.closest('[data-tall]'); if (a) { boxes().forEach(b => { b.checked = a.dataset.tall === '1'; }); upd(); return; }
    if (!ev.target.closest('#go')) return;
    const sel = some() ? boxes().filter(b => b.checked).map(b => b.value) : null; if (sel && !sel.length) { E('#err').textContent = 'Bitte mindestens eine Person auswählen.'; return; }
    const gone = cur ? [...cur].filter(s => !sel || !sel.includes(s)).length : sel ? R.length - sel.length : 0, added = sel ? sel.filter(s => !cur || !cur.has(s)).length : cur ? R.filter(r => !cur.has(r.sid)).length : 0;
    E('#go').disabled = true;
    try { await api('ut_unit', { unit: u.id, op: 'targets', targets: sel }); d.close(); toast(`👥 ${sel ? `${sel.length} von ${R.length}` : 'Ganze Klasse'}${added ? ` · ${added} ergänzt` : ''}${gone && sel ? ` · ${gone} entfernt` : ''}`, 4000); await reload(H, P); }
    catch (er) { E('#err').textContent = er.message; E('#go').disabled = false; }
  });
}
/* ---------- Lernpfad starten ---------- */
/* ---------- Geplante Einheiten: startet/endet von selbst (Server prüft die Uhrzeit bei jeder Anfrage) ---------- */
const schedT = t => new Date(t * 1000).toLocaleString('de-DE', { weekday: 'short', day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' }).replaceAll(',', '');
const dtLocal = t => { const d = new Date(t * 1000), z = n => String(n).padStart(2, '0'); return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}T${z(d.getHours())}:${z(d.getMinutes())}`; };
const fromLocal = v => { if (!v) return null; const t = new Date(v).getTime(); return Number.isFinite(t) ? Math.round(t / 1000) : null; };
/** Felder „startet“ und „endet“ (optional); start = false blendet den Start aus (laufende Einheit) */
function schedFields(H, { start = true, s = null, e = null } = {}) {
  const now = Math.floor(Date.now() / 1000), eve = t => { const d = new Date(t * 1000); d.setHours(23, 59, 0, 0); return Math.floor(d / 1000); };
  return `<fieldset class="prefs u-sched"><legend>Zeitplan <span class="help">(optional)</span></legend>
    ${start ? `<label class="f">Startet von selbst<input type="datetime-local" id="scS" value="${s ? dtLocal(s) : ''}"><span class="help">leer = mit „▶ Starten“</span></label>` : ''}
    <label class="f">Endet von selbst<input type="datetime-local" id="scE" value="${e ? dtLocal(e) : ''}"><span class="help">leer = wenn du beendest</span></label>
    <div class="u-schq">${[['+1 Tag', 1], ['+3 Tage', 3], ['+1 Woche', 7], ['+2 Wochen', 14]].map(([l, n]) => `<button type="button" class="btn sm" data-scq="${n}">${l}</button>`).join('')}<button type="button" class="btn sm ghost" data-scq="0">Kein Ende</button></div></fieldset>`;
}
function schedWire(el) { // Schnellwahl: Ende = (Start oder jetzt bzw. bisheriges Ende) + n Tage, 23:59
  el.querySelectorAll('[data-scq]').forEach(b => b.onclick = () => { const n = +b.dataset.scq, E = el.querySelector('#scE'); if (!n) { E.value = ''; return; }
    const base = fromLocal(E.value) || fromLocal(el.querySelector('#scS')?.value) || Math.floor(Date.now() / 1000), d = new Date((base + n * 86400) * 1000); d.setHours(23, 59, 0, 0); E.value = dtLocal(Math.floor(d / 1000)); E.dispatchEvent(new Event('input', { bubbles: true })); });
}
function schedRead(el) { // → { start_at, end_at } (null = nicht gesetzt) oder wirft mit verständlichem Text
  const S = el.querySelector('#scS'), s = S ? fromLocal(S.value) : undefined, e = fromLocal(el.querySelector('#scE')?.value), now = Date.now() / 1000;
  if (e && e <= now) throw new Error('Das Ende liegt in der Vergangenheit.');
  if (e && s && e <= s) throw new Error('Das Ende muss nach dem Start liegen.');
  return { ...(S ? { start_at: s && s > now + 30 ? s : null } : {}), end_at: e || null };
}
async function schedDialog(H, P, id) {
  const { api, esc, dialog, toast } = H, u = P.units.find(x => x.id === id); if (!u) return;
  const ready = u.status === 'bereit', done = u.status === 'beendet';
  const d = dialog(`${esc(u.title || 'Einheit')}: ${ready ? 'Zeitplan' : done ? 'Verlängern' : 'Ende planen'}`, `${done ? '<p class="help">Mit einem neuen Ende läuft die Einheit wieder – die Kinder arbeiten mit ihrem Stand weiter.</p>' : ''}${schedFields(H, { start: ready, s: u.start_at, e: done ? null : u.end_at })}
    <p class="help">${ready ? 'Mit Startzeit erscheint die Einheit zu diesem Zeitpunkt von selbst auf den iPads – du musst dafür nicht online sein.' : 'Zum Ende wird die Einheit von selbst beendet: Stand eingefroren, Abgaben eingesammelt – wie mit „■ Beenden“.'}</p>
    <div class="err" id="err"></div><div class="btns"><button class="btn" id="scX">Abbrechen</button><button class="btn pri" id="scOk">Speichern</button></div>`);
  schedWire(d.el); $('#scX', d.el).onclick = () => d.close();
  $('#scOk', d.el).onclick = async () => {
    let v; try { v = schedRead(d.el); if (done && !v.end_at) throw new Error('Bitte ein neues Ende angeben.'); } catch (er) { $('#err', d.el).textContent = er.message; return; }
    $('#scOk', d.el).disabled = true;
    try { await api('ut_unit', { unit: id, op: 'sched', ...v }); d.close(); toast(ready && v.start_at ? `Geplant – startet ${schedT(v.start_at)}` : v.end_at ? `Endet ${schedT(v.end_at)}` : 'Zeitplan entfernt', 4500); await reload(H, P); }
    catch (er) { $('#err', d.el).textContent = er.message; $('#scOk', d.el).disabled = false; }
  };
}
async function startDialog(H, P, preId = 0, after = null) {
  const { api, esc, dialog, toast, S, K, withBusy } = H;
  let L; try { L = (await api('lp_list')).items.filter(LPOK); } catch (er) { toast('⚠ ' + esc(er.message)); return; }
  if (!L.length) { toast('Noch keine Lernpakete – lege unter „Unterricht“ → „Lernpakete“ eins an.', 6000); return; }
  // passende zuerst: gleiches Fach und gleiche Jahrgangsstufe wie die Klasse
  const jg = jgOf(P.c.name), fit2 = x => (x.meta?.fach && P.c.fach && x.meta.fach.toLowerCase() === P.c.fach.toLowerCase() ? 2 : 0) + (jg && +x.meta?.jg === jg ? 1 : 0);
  const best = L.filter(x => fit2(x) === 3), rest = L.filter(x => fit2(x) !== 3).sort((a, b) => fit2(b) - fit2(a));
  const opt = x => `<option value="${x.id}"${x.id === preId ? ' selected' : ''}>${esc(x.title || 'ohne Titel')} (${esc(FORM[x.form] || 'Lernpfad')}${metaLine(x.meta) ? ' · ' + esc(metaLine(x.meta)) : ''})</option>`;
  const d = dialog(`Lernzeit · ${esc(P.c.name)}${P.c.fach ? ' ' + esc(P.c.fach) : ''}`, `<label class="f">Lernpaket<select id="lp">${best.length ? `<optgroup label="Passend für ${esc(P.c.name)}${P.c.fach ? ' ' + esc(P.c.fach) : ''}">${best.map(opt).join('')}</optgroup><optgroup label="Weitere">${rest.map(opt).join('')}</optgroup>` : L.map(opt).join('')}</select></label>
    <fieldset class="prefs"><legend>Für wen?</legend><label class="pref"><input type="radio" name="tg" value="all" checked><span><b>ganze Klasse</b></span></label>
      <label class="pref"><input type="radio" name="tg" value="sel"><span><b>nur ausgewählte Schüler</b><small>z. B. zum Nachholen oder als Zusatzaufgabe</small></span></label>
      <div id="tgl" hidden class="u-sel">${P.roster.map(r => `<label><input type="checkbox" value="${esc(r.sid)}"> ${esc(r.n)}, ${esc(r.v)}</label>`).join('')}</div></fieldset>
    <div id="plOpt"></div><div id="lzOpt"></div>${schedFields(H)}
    <p class="help">„Vorbereiten“ legt das Lernpaket startklar in die Klasse – die Kinder sehen noch nichts. In der Stunde tippst du an der Karte auf „▶ Starten“: dann erscheint es auf den gekoppelten iPads und bleibt offen, bis du es beendest – pausieren bis zur nächsten Stunde geht auch.</p>
    <div class="err" id="err"></div><div class="btns"><button class="btn" id="goNow" title="Ohne Vorbereiten: sofort an die Klasse schicken">▶ Gleich starten</button><button class="btn pri" id="go">Vorbereiten</button></div>`);
  // Plenum: Challenge für Schnellere mitstarten (erscheint nach der Abgabe); die Plenumstafel öffnest du danach an der laufenden Einheit
  const CH = L.filter(x => x.form === 'challenge');
  const plOpt = () => { const x = L.find(y => y.id === +$('#lp', d.el).value), box = $('#plOpt', d.el); if (!x || x.form !== 'lernpfad') { box.innerHTML = ''; return; }
    box.innerHTML = `<fieldset class="prefs"><legend>Plenum</legend><p class="help" style="margin:0 0 6px">${x.meta?.pl ? 'Der Fahrplan öffnet sich beim Starten von selbst (später an der laufenden Einheit mit „Fahrplan“).' : 'Dieser Lernpfad hat noch keine Plenumstafel (Unterricht › Lernpakete › Fahrplan).'}</p>
      <label class="f">Challenge für Schnellere<select id="plCh"><option value="">– keine –</option>${CH.map(c => `<option value="${c.id}"${c.id === x.meta?.ch ? ' selected' : ''}>${esc(c.title || 'ohne Titel')}</option>`).join('')}</select><span class="help">Erscheint bei jedem Kind, sobald es den Lernpfad abgegeben hat.</span></label></fieldset>`; };
  // Lernzeit (Lernpfad/Challenge): Dauer und Eigenarbeit, Standard des Kurses; geplante Einheiten ohne Lernzeit
  const lzOpt = () => { const x = L.find(y => y.id === +$('#lp', d.el).value), box = $('#lzOpt', d.el); box.innerHTML = x && (x.form === 'lernpfad' || x.form === 'challenge') ? LZ.lzFields(H, P, x) : ''; LZ.lzFieldsWire(d.el, P); planLbl?.(); };
  plOpt(); lzOpt(); $('#lp', d.el).addEventListener('change', plOpt); $('#lp', d.el).addEventListener('change', lzOpt);
  d.el.onchange = () => { $('#tgl', d.el).hidden = $('[name=tg]:checked', d.el).value !== 'sel'; };
  schedWire(d.el); var planLbl = () => { const pl = !!fromLocal($('#scS', d.el).value); $('#goNow', d.el).hidden = pl; $('#go', d.el).textContent = pl ? 'Planen' : 'Vorbereiten';
    const on = $('#lzOn', d.el); if (on) { on.disabled = pl; $('.lz-fsw', d.el).hidden = pl || !on.checked; $('#lzOn', d.el).closest('.pref').title = pl ? 'Geplante Einheiten starten ohne Lernzeit – starte sie in der Stunde an der Karte mit „Neue Lernzeit“' : ''; } };
  d.el.addEventListener('input', planLbl); d.el.addEventListener('change', planLbl);
  const run = async now => {
    let sch; try { sch = schedRead(d.el); } catch (er) { $('#err', d.el).textContent = er.message; return; }
    const sel = $('[name=tg]:checked', d.el).value === 'sel' ? $$('#tgl input:checked', d.el).map(x => x.value) : null;
    if (sel && !sel.length) { $('#err', d.el).textContent = 'Bitte mindestens eine Person auswählen.'; return; }
    const lpId = +$('#lp', d.el).value, chId = +($('#plCh', d.el)?.value || 0), lz = sch.start_at ? null : LZ.lzRead(d.el, L.find(y => y.id === lpId));
    let uid = 0; const prepare = !now;
    const go = async () => { await withBusy(prepare ? 'Lernpaket wird vorbereitet …' : 'Lernpfad wird gestartet …', async () => { uid = await startLp(H, P, lpId, { sel, prepare, sch, lz }); if (chId) await startLp(H, P, chId, { sel, after: uid, prepare: prepare || !!sch.start_at, sch: { end_at: sch.end_at } }); });
      toast(sch.start_at ? `Geplant – startet ${schedT(sch.start_at)} von selbst` : prepare ? `Startklar – in der Stunde mit „▶ Starten“ an der Karte losschicken${lz ? ' (die Lernzeit beginnt dann)' : ''}` : lz ? '▶ Lernzeit gestartet' : chId ? '▶ Gestartet – die Challenge erscheint nach der Abgabe des Lernpfads' : '▶ Gestartet', 5000); await reload(H, P);
      if (!prepare && !sch.start_at && !(lz && await LZ.lzOpenPresi(H, P)) && P.units.find(x => x.id === uid)?.form === 'lernpfad') unitPlenum(H, P, uid, { quiet: true }); }; // mit Lernzeit und Presi: Eröffnung statt Fahrplan
    $('#go', d.el).disabled = $('#goNow', d.el).disabled = true;
    try { await go(); d.close(); after?.(); } catch (er) { $('#err', d.el).textContent = er.message; $('#go', d.el).disabled = $('#goNow', d.el).disabled = false; }
  };
  $('#go', d.el).onclick = () => run(false); $('#goNow', d.el).onclick = () => run(true);
}
/* ---------- KollaBoard: gemeinsame Pinnwand (Einheit der Form „board“) ----------
   Spalten und Hinweis liegen mit dem Klassenschlüssel verschlüsselt in der Einheit; die Kärtchen in ub_items (je Kärtchen verschlüsselt,
   Platz sid pseudonym). Die Lehrkraft sieht sie über ut_bd_t, entschlüsselt sie hier und setzt den Namen laut Klassenliste dazu. */
async function boardDialog(H, P) {
  const { api, esc, dialog, toast, withBusy, K } = H;
  const d = dialog('📌 KollaBoard', `<label class="f">Titel<input type="text" id="bdT" maxlength="120" value="KollaBoard"></label>
    <label class="f">Spalten <span class="help">(eine je Zeile, höchstens 8)</span><textarea id="bdC" rows="4">Ideen\nFragen\nWas wir schon wissen</textarea></label>
    <label class="f">Hinweis für die Kinder <span class="help">(optional)</span><input type="text" id="bdH" maxlength="300" placeholder="z. B. Heftet je eine Idee pro Kärtchen an."></label>
    <p class="help">Alle Kinder des Kurses sehen alle Kärtchen – mit Namen (Vorname und Anfangsbuchstabe). Du siehst zusätzlich den Namen laut Klassenliste, entfernst Kärtchen und sperrst das Board mit „⏸ Pausieren“. Inhalt verschlüsselt mit dem Klassenschlüssel, der Server kann ihn nicht lesen.</p>
    <div class="err" id="err"></div><div class="btns"><button class="btn" id="bdPrep">Vorbereiten</button><button class="btn pri" id="bdGo">▶ Gleich starten</button></div>`);
  const run = async prepare => {
    const title = $('#bdT', d.el).value.trim() || 'KollaBoard', names = $('#bdC', d.el).value.split('\n').map(x => x.trim()).filter(Boolean).slice(0, 8);
    if (!names.length) { $('#err', d.el).textContent = 'Bitte mindestens eine Spalte angeben.'; return; }
    const doc = { v: 1, form: 'board', id: 'u-' + b64u(crypto.getRandomValues(new Uint8Array(9))), title, hint: $('#bdH', d.el).value.trim(), cols: names.map((n, i) => ({ id: 'c' + i, name: n.slice(0, 60) })) };
    $('#bdGo', d.el).disabled = $('#bdPrep', d.el).disabled = true;
    try { let id = 0; await withBusy('KollaBoard wird angelegt …', async () => { id = (await api('ut_start', { id: P.cid, title, form: 'board', doc_enc: await K.sealExamDoc(await classKey(H, P), doc), ...(prepare ? { prepare: 1 } : {}) })).id; });
      d.close(); toast(prepare ? 'Startklar – in der Stunde mit „▶ Starten“ losschicken' : '▶ Das Board erscheint jetzt auf den iPads', 5000); await reload(H, P); if (!prepare) boardView(H, P, id);
    } catch (er) { $('#err', d.el).textContent = er.message; $('#bdGo', d.el).disabled = $('#bdPrep', d.el).disabled = false; }
  };
  $('#bdGo', d.el).onclick = () => run(false); $('#bdPrep', d.el).onclick = () => run(true);
}
async function boardView(H, P, uid) {
  const { api, esc, toast, K } = H, u = P.units.find(x => x.id === uid); if (!u) return;
  let doc; const ck = await classKey(H, P);
  try { doc = await K.openExamDoc(ck, (await api('ut_unit', { unit: uid, op: 'doc' })).doc_enc); } catch (er) { toast('⚠ ' + esc(er.message)); return; }
  const who = new Map([...(P.roster || []), ...(P.selfs || [])].map(r => [r.sid, r])), short = r => [r.v, r.n ? String(r.n).trim()[0] + '.' : ''].filter(Boolean).join(' ');
  const ov = document.createElement('div'); ov.className = 'u-bdov'; ov.setAttribute('role', 'dialog'); ov.setAttribute('aria-label', 'KollaBoard');
  ov.innerHTML = `<div class="u-bdbar"><b>📌 ${esc(u.title || 'KollaBoard')}</b><span class="help" id="bdN"></span><span class="sp"></span><button class="btn sm" id="bdLock"></button><button class="btn sm" id="bdX">Schließen</button></div><iframe sandbox="allow-scripts allow-modals" title="KollaBoard" src="apps/kollaboard.html"></iframe>`;
  document.body.appendChild(ov); const f = $('iframe', ov);
  let since = 0, status = u.status, busy = false, closed = false; const N = new Map();
  const post = m => f.contentWindow?.postMessage({ type: 'probe-collab', ...m }, '*');
  const lockBtn = () => { const b = $('#bdLock', ov); b.hidden = status === 'beendet' || status === 'bereit'; b.textContent = status === 'pausiert' ? '🔓 Entsperren' : '🔒 Sperren'; };
  const sync = async (extra = {}, full = false) => {
    if (closed || busy && !extra.put && !extra.del && !full) return; busy = true;
    try { const r = await api('ut_bd_t', { unit: uid, since: full ? 0 : since, ...extra }); status = r.status; lockBtn();
      const items = await Promise.all(r.items.map(async x => { since = Math.max(since, x.seq); const data = x.data_enc ? await K.openExamDoc(ck, x.data_enc).catch(() => null) : null, rr = who.get(x.sid);
        const real = x.sid === 'L' ? 'Lehrkraft' : rr ? `${rr.v} ${rr.n}` : 'unbekannt'; if (x.deleted) N.delete(x.iid); else N.set(x.iid, x.sid);
        return { iid: x.iid, deleted: x.deleted, data, mine: x.sid === 'L', real, realOk: x.sid === 'L' || !!rr && data?.by === short(rr) }; }));
      $('#bdN', ov).textContent = `${N.size} Kärtchen von ${new Set([...N.values()].filter(s => s !== 'L')).size} Kindern`;
      post({ action: 'items', items, status, full });
    } catch (er) { post({ action: 'error', text: er.message }); if (extra.put || extra.del) { busy = false; return sync({}, true); } }
    finally { busy = false; }
  };
  const onMsg = async e => {
    if (e.source !== f.contentWindow || e.data?.type !== 'probe-collab') return; const m = e.data;
    if (m.action === 'ready') { post({ action: 'init', role: 'teacher', title: u.title || 'KollaBoard', cols: doc.cols || [], hint: doc.hint || '', me: { name: 'Lehrkraft' }, status }); await sync({}, true); }
    else if (m.action === 'put' && m.data && typeof m.iid === 'string') { const d = { col: String(m.data.col || ''), text: String(m.data.text || '').slice(0, 500), color: (m.data.color | 0) % 5, by: 'Lehrkraft', t0: +m.data.t0 || Date.now() }; await sync({ put: { iid: m.iid, data_enc: await K.sealExamDoc(ck, d) } }); }
    else if (m.action === 'del' && typeof m.iid === 'string') await sync({ del: m.iid });
  };
  addEventListener('message', onMsg);
  const T = setInterval(() => { if (document.visibilityState === 'visible') sync(); }, 2500);
  const close = () => { closed = true; clearInterval(T); removeEventListener('message', onMsg); ov.remove(); reload(H, P); };
  $('#bdX', ov).onclick = close; lockBtn();
  $('#bdLock', ov).onclick = async () => { const op = status === 'pausiert' ? 'resume' : 'pause';
    try { await api('ut_unit', { unit: uid, op }); toast(op === 'pause' ? '🔒 Gesperrt – die Kinder sehen das Board, können aber nichts ändern' : '🔓 Die Kinder können wieder anheften', 4000); await sync(); } catch (er) { toast('⚠ ' + esc(er.message)); } };
}
/** Lernpaket (Lernpfad/Challenge) ohne festgehaltene App-Fassungen: festhalten und speichern – Titel, Art und Angaben der Kachel bleiben */
async function pinLp(H, item, doc) {
  if (doc.draft || ['papp', 'jpad', 'html', 'app'].includes(doc.form) || !PA.usedAppIds(doc).length) return false;
  if (PA.usedAppIds(doc).every(aid => doc.apps?.[aid]?.h && !doc.apps[aid].html && !doc.apps[aid].gz)) return false; // schon festgehalten (Verweis auf die Ablage)
  await PA.pinApps(H, doc);
  let meta; try { meta = typeof item.meta === 'string' ? JSON.parse(item.meta || 'null') : item.meta; } catch (e) { }
  await H.api('lp_save', { id: item.id, title: item.title, form: item.form, meta: { ...(meta || {}), apps: PA.usedAppIds(doc) }, doc_enc: await H.K.seal(H.S.keys.pub_key, doc) });
  return true;
}
/** Lernpfad bzw. Challenge der Lehrkraft im Kurs starten (after: Einheit, nach deren Abgabe sie erscheint) → Kennung der Einheit */
async function startLp(H, P, lpId, { sel = null, after = 0, prepare = false, sch = null, lz = null, with: withId = 0 } = {}) {
  const { api, esc, toast, S, K } = H;
  const { item } = await api('lp_get', { id: lpId }), doc = await K.open(S.priv, item.doc_enc);
  await pinLp(H, item, doc); // ältere Lernpakete: Fassung der Apps jetzt festhalten – ab dann startet es immer so
  doc.id = 'u-' + b64u(crypto.getRandomValues(new Uint8Array(9))); // eigener Fortschritt je Einheit auf den Schüler-Geräten
  doc.srcLp = item.id; // Herkunft unter „Lernpakete“ (Korrektur für die Klasse auch dort übernehmen)
  delete doc.versions; if (doc.lernpfad) delete doc.lernpfad.versions; // ältere Fassungen (vor KI-Anpassungen) bleiben bei der Lehrkraft
  if (doc.form !== 'papp' && doc.form !== 'jpad' && doc.form !== 'html') { const miss = await PA.bundleApps(H, doc); if (miss.length) toast(`⚠ ${miss.length === 1 ? 'Eine App fehlt' : miss.length + ' Apps fehlen'} in deiner App-Liste (${esc(miss.join(', '))}) – die zugehörigen App-Aufgaben lassen sich nicht öffnen.`, 7000); } // Apps der App-Aufgaben mit einpacken
  const uid = (await api('ut_start', { id: P.cid, title: plain(doc.title) || item.title, form: item.form, doc_enc: await K.sealExamDoc(await classKey(H, P), doc), ...(sel ? { targets: sel } : {}), ...(after ? { after_id: after } : {}), ...(prepare ? { prepare: 1 } : {}), ...(sch?.start_at ? { start_at: sch.start_at } : {}), ...(sch?.end_at ? { end_at: sch.end_at } : {}), ...(lz ? { lz } : {}), ...(withId ? { with_id: withId } : {}) })).id;
  await JP.planAssign(H, P, uid, doc, item.id); // folgt der Kurs einem Jahresplan: in den Block des Lernbereichs legen
  return uid;
}

/* ---------- Persönliche QR-Codes zum Koppeln (je Person ein Einmal-Code; Inhalt nur im Teil hinter „#“) ---------- */
async function qrDialog(H, P, sids) {
  const { api, esc, dialog, toast, withBusy, S } = H;
  const R = P.roster.filter(r => sids.includes(r.sid));
  if (!R.length) { toast('Alle sind schon gekoppelt. Für ein neues Gerät: „▦ Neuer QR-Code“ bei der Person.', 5000); return; }
  const d = dialog('▦ Persönliche QR-Codes', `<p>${R.length === 1 ? `Neuer QR-Code für <b>${esc(R[0].v)} ${esc(R[0].n)}</b>.` : `QR-Codes für <b>${R.length}</b> Schüler:innen, die noch nicht gekoppelt sind.`}
    Jeder Code gilt <b>einmal</b>: Beim Scannen wird das iPad mit dieser Klasse gekoppelt. Noch nicht gescannte ältere Codes derselben Person werden ungültig.</p>
    <p class="help">Das PDF enthält Namen und einen geheimen Schlüssel – nach dem Austeilen am besten nicht herumliegen lassen.</p>
    <div class="err" id="err"></div><div class="btns"><button class="btn pri" id="go">⇩ QR-Codes als PDF</button></div>`);
  $('#go', d.el).onclick = async () => {
    $('#go', d.el).disabled = true;
    try {
      const bytes = await withBusy('QR-Codes werden erstellt …', async () => {
        const k = await classKey(H, P), base = new URL('play.html', location.href).href.replace(/[?#].*$/, ''), items = [], cards = [];
        for (const r of R) {
          const s = b64u(crypto.getRandomValues(new Uint8Array(16)));
          items.push({ sid: r.sid, qr_hash: await sha256hex(s) });
          // kurz halten (QR-Code bis 213 Zeichen): Klasse.Geheimnis.Klassenschlüssel.Name – Klasse, Fach und Lehrkraft liefert der Server nach dem Koppeln
          cards.push({ r, link: `${base}#u=${P.cid}.${s}.${k}.${encodeURIComponent(`${r.v}|${r.n}`.slice(0, 40))}` });
        }
        await api('ut_qr', { id: P.cid, items });
        return qrPdf(P, cards);
      });
      const { showPdf } = await import('./pdf.js'); showPdf(bytes, `QR-Kopplung_${P.c.name}_${P.c.fach || ''}.pdf`.replace(/\s+/g, '_'));
      d.close(); reload(H, P);
    } catch (er) { $('#err', d.el).textContent = er.message; $('#go', d.el).disabled = false; }
  };
}
function qrPdf(P, cards) {
  const pdf = new Pdf(`QR-Codes ${P.c.name} ${P.c.fach || ''}`), MM = 72 / 25.4, M = 14 * MM, W = (PAGE_W - 2 * M) / 2, Hh = (PAGE_H - 2 * M) / 2, Q = 52 * MM;
  cards.forEach(({ r, link }, i) => {
    if (i && i % 4 === 0) pdf.addPage();
    const x0 = M + (i % 2) * W, y0 = M + (Math.floor(i / 2) % 2) * Hh;
    pdf.line(x0 + 4, y0 + 4, x0 + W - 4, y0 + 4, '#dddddd', 0.4); // Schnittlinien angedeutet
    let y = y0 + 30;
    pdf.text(fit(`${r.v} ${r.n}`, 17, true, W - 24), x0 + 12, y, 17, { bold: true }); y += 17;
    pdf.text(fit(`${P.c.name}${P.c.fach ? ' · ' + P.c.fach : ''} · pathfinder`, 10.5, false, W - 24), x0 + 12, y, 10.5, { col: '#555555' }); y += 12;
    const QM = qrMatrix(link), c = Q / QM.length, qx = x0 + (W - Q) / 2, qy = y + 4;
    pdf.color('#000000');
    QM.forEach((row, yy) => { let s0 = -1; for (let xx = 0; xx <= row.length; xx++) { const on = xx < row.length && row[xx]; if (on && s0 < 0) s0 = xx; if (!on && s0 >= 0) { pdf.ops.push(`${(qx + s0 * c).toFixed(2)} ${(PAGE_H - qy - (yy + 1) * c).toFixed(2)} ${((xx - s0) * c).toFixed(2)} ${c.toFixed(2)} re f`); s0 = -1; } } });
    y = qy + Q + 16;
    for (const l of wrap('1. Mit der Kamera scannen und den Link öffnen. 2. In Safari: Teilen → „Zum Home-Bildschirm“. 3. Ab jetzt über das Symbol „pathfinder“ starten. Der Code gilt nur einmal.', 8.5, false, W - 24)) { pdf.text(l, x0 + 12, y, 8.5, { col: '#555555' }); y += 11; }
  });
  return pdf.bytes();
}
