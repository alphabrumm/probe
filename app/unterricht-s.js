// pathfinder – Seite der Schüler (play.html, am besten als Symbol auf dem Home-Bildschirm).
// Einmal den QR-Code der Lehrkraft scannen: play.html#u=<Klasse>.<Geheimnis>.<Klassenschlüssel>.<Name> → das Gerät wird mit der Klasse
// gekoppelt (Geräteschlüssel). Der Teil hinter „#“ geht nie an den Server. Danach zeigt die Seite je Klasse eine Kachel; in der Klasse:
//   🟢 laufende Einheiten (der Stand geht verschlüsselt an die Lehrkraft), 🔴 beendete (nur ansehen),
//   🟡 private Kopien (die Lehrkraft sieht Änderungen nicht – „An Lehrkraft schicken“ bittet sie, die Kopie zu übernehmen),
//   Apps, die die Lehrkraft für die Klasse freigegeben hat (eigene Projekte nur auf dem iPad, „Mit Lehrkraft teilen“).
import { ic } from './icons.js';
import { kiBtn, kiCopy } from '../vendor/pathfinder/core/pfki.js';
import { startPathFinder } from '../vendor/pathfinder/core/pathfinder.js';
import * as K from './crypto.js';
import { nfHdr, nfOk, nfFail, nfBad } from './netstat.js';
import { openScanner } from './qrscan.js';
import { fachTag } from './fach.js';
import * as PS from './playstyle.js';
import * as PP from './pplan.js';

/** Namen beim Eintragen (Tafel-Code, Leih-iPads): nur Buchstaben, Bindestrich, Apostroph und Leerzeichen, höchstens 20 Zeichen je Feld */
const NAME_MAX = 20, nameClean = (s, fertig = true) => { let t = String(s || '').normalize('NFC').replace(/[^\p{L}\p{M}'’ -]/gu, '').replace(/ {2,}/g, ' ').replace(/^ /, ''); if (fertig) t = t.trim(); return t.slice(0, NAME_MAX); };
const $ = s => document.querySelector(s), home = $('#home');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const clone = x => x == null ? x : JSON.parse(JSON.stringify(x));
async function api(a, data = {}) {
  let r, j;
  if (LOCKED && a !== 'ut_lockcheck') { const er = new Error('Prüfung läuft'); er.status = 423; throw er; }
  if (data.token) { const d = await devId(); if (d) data = { ...data, dev: d }; }
  const nh = nfHdr();
  try { r = await fetch('api.php', { method: 'POST', headers: { 'Content-Type': 'application/json', ...nh }, body: JSON.stringify({ a, ...data }), cache: 'no-store' }); }
  catch (e) { nfFail(); const er = new Error('Keine Verbindung'); er.offline = true; throw er; }
  try { j = await r.json(); } catch (e) { nfBad(r.status); const er = new Error('Server antwortet nicht'); er.offline = true; throw er; }
  nfOk(nh);
  if (!j.ok && r.status === 503 && j.busy) { const er = new Error(j.error || 'Server kurz ausgelastet'); er.offline = true; er.status = 503; throw er; } // wie ein kurzer Verbindungsausfall
  if (!j.ok) { if (r.status === 423 && j.lock) playLocked(j.lock); const er = new Error(j.error || 'Fehler'); er.status = r.status; if (j.moved) er.moved = true; if (j.logout) { er.logout = j.logout; if (LEIH) leihEnd(j.error); } throw er; }
  return j;
}

/* ---------- Prüfungsmodus: pathfinder ist gesperrt, solange das Kind eine Prüfung schreibt ----------
   Der Server sperrt (die Lehrkraft hat beim Öffnen der Prüfung die Kennungen gemeldet) und antwortet auf alles mit 423.
   DEV verbindet alle Kopplungen dieses Speichers (Safari bzw. Symbol): ist eine Klasse gesperrt, ist ganz pathfinder gesperrt.
   Der Merker im Gerät (IndexedDB) zeigt die Sperre auch ohne Netz sofort, bis zum Sicherheitsablauf. */
let LOCKED = null, lockT = null;
let DEV_ = null; // Geräte-Gruppe in IndexedDB (Store „s“); die Demo hat ihren eigenen Speicher, also auch eine eigene Gruppe
const devId = async () => { if (DEV_ != null) return DEV_; try { const x = await getS('dev'); if (/^[0-9a-f]{32}$/.test(x?.v || '')) return (DEV_ = x.v);
  const d = Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, '0')).join(''); await putS({ id: 'dev', v: d }); return (DEV_ = d); } catch (e) { return (DEV_ = ''); } };
async function lockLink(L) { // persönlicher Prüfungslink (mit dem Klassenschlüssel verschlüsselt) → nur Adressen dieser probe-Instanz
  if (!L.enc) return '';
  try {
    const k = (await allK()).find(x => x.c === L.c); if (!k) return '';
    const u = new URL((await K.openExamDoc(k.k, L.enc)).l || '', location.href);
    return u.origin === location.origin && /\/s\.html$/.test(u.pathname) ? u.href : '';
  } catch (e) { return ''; }
}
async function playLocked(L) {
  const first = !LOCKED; LOCKED = L; window.pfNative?.call('web.close', { clear: true }).catch(() => { }); // iPad-App: offene Website zu putS({ id: 'playlock', L }).catch(() => { });
  if (!first) return; try { clearInterval(homeT); } catch (e) { }
  const was = (() => { try { return Object.keys(localStorage).some(x => x === 'probe.s.' + L.code); } catch (e) { return false; } })(); // auf diesem Gerät schon angefangen
  const link = await lockLink(L), go = link || (was ? new URL('s.html?c=' + encodeURIComponent(L.code), location.href).href : '');
  const what = [L.art, L.fach].filter(Boolean).join(' · ');
  document.body.innerHTML = `<div class="u-lockpg"><div class="u-lock"><div class="u-lock-ic">${ic('lock')}</div><h1>Prüfung läuft</h1>
    <p>Du schreibst gerade eine Prüfung${what ? ` (${esc(what)})` : ''}. pathfinder ist gesperrt, bis deine Lehrkraft die Prüfung schließt.</p>
    ${go ? `<a class="u-lock-go" href="${esc(go)}">Zur Prüfung</a>` : '<p class="help">Scanne den QR-Code für die Prüfung oder melde dich bei deiner Lehrkraft.</p>'}</div></div>`;
  // ab jetzt lehnt api() alles ab außer der Nachfrage, ob die Sperre noch gilt
  lockT = setInterval(lockRecheck, 20000);
}
async function lockRecheck() {
  try {
    const T = (await allK()).map(k => k.token).filter(Boolean); if (!T.length) return lockFree();
    const r = await api('ut_lockcheck', { tokens: T, dev: await devId() });
    if (r.lock) { LOCKED = r.lock; putS({ id: 'playlock', L: r.lock }).catch(() => { }); } else lockFree();
  } catch (e) { if (LOCKED && LOCKED.until * 1000 < Date.now()) lockFree(); } // ohne Netz: bis zum Sicherheitsablauf gesperrt
}
function lockFree() { delS('playlock').catch(() => { }); if (LOCKED) { LOCKED = null; clearInterval(lockT); location.reload(); } }
/** beim Start: erst der Merker (sofort, auch ohne Netz), dann der Server */
async function lockAtStart() {
  try { const L = (await getS('playlock'))?.L; if (L && L.until * 1000 > Date.now()) await playLocked(L); else if (L) await delS('playlock'); } catch (e) { }
  try {
    const T = (await allK()).map(k => k.token).filter(Boolean);
    const r = T.length ? await api('ut_lockcheck', { tokens: T, dev: await devId() }) : { lock: null };
    if (r.lock) await playLocked(r.lock); else if (LOCKED) lockFree();
  } catch (e) { }
  return !!LOCKED;
}

/* ---------- Demo aus probe („Player für Schüler:innen ansehen“): play.html#demo=<Kopplungen> ----------
   Eigener Speicher (IndexedDB probe-unterricht-demo, Lernpfad-Stände probe-u-demo, App-Speicher mit „demo:“). Er wird beim Beenden
   gelöscht und – falls der Tab einfach geschlossen wurde – beim nächsten normalen Start. Echte Kopplungen auf dem Gerät bleiben unberührt. */
const DEMO_SS = 'probe.playdemo', DEMO_LS = 'probe.playdemo.reste';
const DEMO = (() => { try { return location.hash.startsWith('#demo=') || sessionStorage.getItem(DEMO_SS) === '1'; } catch (e) { return location.hash.startsWith('#demo='); } })();
/* pathfinder-Vorschau der Lehrkraft als Testschüler (play.html?test=<Kennung>): eigener Speicher je Testschüler – mischt sich nicht mit
   anderen Testschülern oder einem echten pathfinder auf demselben Gerät */
const TEST = (() => { const t = new URLSearchParams(location.search).get('test') || ''; return !DEMO && /^[A-Za-z0-9_-]{4,40}$/.test(t) ? t : ''; })();
let DBN = DEMO ? 'probe-unterricht-demo' : TEST ? 'probe-unterricht-test-' + TEST : 'probe-unterricht', STO = DEMO ? 'probe-u-demo' : TEST ? 'probe-u-test-' + TEST : 'probe-u';
/* ---------- Leih-iPads (Kurs mit Schalter „Leih-iPads“, z. B. iPad-Wagen) ----------
   Anmeldung nur mit Tafel-QR-Code, PIN und Namen. Alles liegt in einem eigenen Speicher dieses Tabs (IndexedDB probe-unterricht-leih-<id>,
   Lernpfad-Stände probe-u-leih-<id>, App-Speicher „leih-<id>:“) und wird beim Abmelden gelöscht – nach 15 Minuten ohne Eingabe, nach
   100 Minuten, am Ende der Einheit oder mit „Fertig“. Bleibt ein Tab einfach offen liegen, räumt der nächste Start von pathfinder ihn weg.
   Der Stand liegt verschlüsselt auf dem Server: mit demselben Namen geht es auf jedem iPad weiter. */
const LEIH_SS = 'probe.leih', LEIH_LS = 'probe.leih.sitzungen', LEIH_IDLE = 15 * 60e3, LEIH_MAX = 100 * 60e3;
let LEIH_DONE = false, LEIH_ENDING = false;
let LEIH = (() => { if (DEMO || TEST) return ''; try { const x = sessionStorage.getItem(LEIH_SS) || ''; return /^[0-9a-f]{16}$/.test(x) ? x : ''; } catch (e) { return ''; } })();
function leihUse(id) { LEIH = id; DBN = 'probe-unterricht-leih-' + id; STO = 'probe-u-leih-' + id; globalThis.PF_STORE_PREFIX = 'leih-' + id + ':'; }
if (LEIH) leihUse(LEIH);
const TESTQ = TEST ? '?test=' + TEST : ''; // beim Aufräumen der Adresse die Testschüler-Kennung behalten
if (DEMO) globalThis.PF_STORE_PREFIX = 'demo:'; else if (TEST) globalThis.PF_STORE_PREFIX = 'test-' + TEST + ':';
/** Schlüssel im localStorage, die die Demo hinterlässt (Lernpfad-Fortschritt, gelesene Kommentare) – zum Aufräumen merken */
const DEMO_KEYS = new Set(); // in diesem Tab benutzte Schlüssel
function demoNote(key) { if (LEIH) return leihNote(key); if (!DEMO) return; DEMO_KEYS.add(key); try { const L = new Set(JSON.parse(localStorage.getItem(DEMO_LS) || '[]')); L.add(key); localStorage.setItem(DEMO_LS, JSON.stringify([...L])); } catch (e) { } }
/** andere Tabs mit derselben Demo anhalten (neue Demo gestartet oder beendet) – sonst schreiben sie den gelöschten Speicher wieder voll */
const DEMO_BC = (() => { try { return new BroadcastChannel('probe-playdemo'); } catch (e) { return null; } })();
function demoStopHere(text) {
  try { clearInterval(homeT); } catch (e) { } try { sessionStorage.removeItem(DEMO_SS); sessionStorage.removeItem(DEMO_SS + '.name'); } catch (e) { }
  document.body.innerHTML = `<div class="u-demoend"><h1>Demo beendet</h1><p>${esc(text)}</p></div>`;
  // diese Seite schreibt danach nichts mehr (sonst sichert der Lernpfad beim Schließen seinen Stand noch einmal)
  try { for (const k of DEMO_KEYS) localStorage.removeItem(k); Storage.prototype.setItem = () => { }; } catch (e) { }
}
if (DEMO_BC && DEMO) DEMO_BC.onmessage = ev => { if (ev.data === 'stop') demoStopHere('Die Demo wurde in einem anderen Tab beendet oder neu gestartet. Du kannst diesen Tab schließen.'); };
async function demoStopOthers() { if (!DEMO_BC) return; DEMO_BC.postMessage('stop'); await new Promise(ok => setTimeout(ok, 400)); }
async function demoClean() {
  try { const L = JSON.parse(localStorage.getItem(DEMO_LS) || '[]'); for (const k of L) localStorage.removeItem(k); } catch (e) { }
  try { for (const k of Object.keys(localStorage)) if (k.startsWith('probe-u-demo')) localStorage.removeItem(k); } catch (e) { }
  try { (await import('../vendor/pathfinder/core/pfpapp.js')).clearAppStore('demo:'); } catch (e) { }
  await new Promise(ok => { try { const r = indexedDB.deleteDatabase('probe-unterricht-demo'); r.onsuccess = () => { try { localStorage.removeItem(DEMO_LS); } catch (e) { } ok(); }; r.onerror = r.onblocked = () => ok(); } catch (e) { ok(); } });
}

/* ---------- Speicher im Gerät (IndexedDB) ---------- */
// k = Kopplungen (je Klasse) · u = eigener Stand in Einheiten, Schlüssel „Klasse:Einheit“ · p = private Kopien und eigene App-Projekte
const DB = () => new Promise((res, rej) => {
  if (LEIH_DONE) return; // Leih-iPad abgemeldet: nichts mehr lesen oder schreiben (ein Nachzügler legte den gelöschten Speicher sonst neu an)
  const q = indexedDB.open(DBN, 6);
  q.onupgradeneeded = () => { const d = q.result; for (const [n, kp] of [['k', 'c'], ['u', 'id'], ['p', 'id'], ['s', 'id'], ['n', 'id'], ['d', 'id'], ['dv', 'id'], ['a', 'id']]) if (!d.objectStoreNames.contains(n)) d.createObjectStore(n, { keyPath: kp }); };
  q.onsuccess = () => { q.result.onversionchange = () => q.result.close(); res(q.result); }; q.onerror = () => rej(q.error); // Löschen (Leih-iPad, Demo) nicht blockieren
});
async function store(mode, fn, name = 'k') { const db = await DB(); return new Promise((res, rej) => { const t = db.transaction(name, mode), s = t.objectStore(name), q = fn(s); t.oncomplete = () => { db.close(); res(q?.result); }; t.onerror = () => { db.close(); rej(t.error); }; }); } // schließen: sonst blockiert ein offenes Handle das Löschen der Demo-Datenbank
const allK = () => store('readonly', s => s.getAll()), putK = k => store('readwrite', s => s.put(k)), delK = c => store('readwrite', s => s.delete(c));
const getU = id => store('readonly', s => s.get(id), 'u'), putU = x => store('readwrite', s => s.put(x), 'u');
const getN = id => store('readonly', s => s.get(id), 'n'), putN = x => store('readwrite', s => s.put(x), 'n'); // n = Notizblätter (nur auf diesem iPad)
const getS = id => store('readonly', s => s.get(id), 's'), putS = x => store('readwrite', s => s.put(x), 's'), delS = id => store('readwrite', s => s.delete(id), 's'); // s = Einstellungen (Style Me)
/* ByCS-Start (lti.php → play.html#lti=…): Sitzung merken; beim Einlösen eines QR-Codes mitschicken, damit probe das Kind wiedererkennt */
async function ltiFromHash() { const m = location.hash.match(/^#lti=([A-Za-z0-9_-]{30,60})$/); if (!m) return false; history.replaceState(null, '', location.pathname + TESTQ); if (!DEMO) await putS({ id: 'lti', t: m[1], at: Date.now() }).catch(() => { }); return true; }
const ltiTok = async () => DEMO ? undefined : ((await getS('lti').catch(() => null))?.t || undefined);
/* d = Lernpfade der Einheiten, a = freigegebene Apps – verschlüsselt mit dem Kursschlüssel, so wie sie vom Server kommen (Inhalte der Lehrkraft);
   dv = nur die Fassungen der Lernpfade (klein, für „habe ich schon“). Der Server schickt dann nur Neues; beendete Einheiten erst beim Öffnen (ut_doc).
   Leih-iPads: liegt in der Datenbank der Sitzung und geht mit ihr. */
const getD = id => store('readonly', s => s.get(id), 'd'), putD = x => store('readwrite', s => s.put(x), 'd'), delD = id => store('readwrite', s => s.delete(id), 'd');
const allDV = () => store('readonly', s => s.getAll(), 'dv'), putDV = x => store('readwrite', s => s.put(x), 'dv'), delDV = id => store('readwrite', s => s.delete(id), 'dv');
const allA = () => store('readonly', s => s.getAll(), 'a'), putA = x => store('readwrite', s => s.put(x), 'a'), delA = id => store('readwrite', s => s.delete(id), 'a');
const allP = () => store('readonly', s => s.getAll(), 'p'), putP = x => store('readwrite', s => s.put(x), 'p'), delP = id => store('readwrite', s => s.delete(id), 'p');
if (!DEMO) try { navigator.storage?.persist?.(); } catch (e) { }
const rid = () => Array.from(crypto.getRandomValues(new Uint8Array(8)), b => b.toString(16).padStart(2, '0')).join('');
/** Prüfsumme über den Inhalt – ohne Werte, die sich von selbst ändern (Bearbeitungszeit) */
const stable = d => { const x = clone(d) || {}; if (x.prog) { delete x.prog.active; delete x.prog.start; delete x.prog.here; } if (x.sum) delete x.sum.mins; delete x.at; return x; };
async function hashOf(x) { const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(stable(x)))); return Array.from(new Uint8Array(b).slice(0, 12), v => v.toString(16).padStart(2, '0')).join(''); }
/** Projekt sichern (mit Prüfsumme: so sieht das Gerät, ob sich seit dem Schicken etwas geändert hat) */
async function saveP(p) { p.updated = Date.now(); p.hash = await hashOf(p.data); await putP(p); if (projOk(p)) projSoon(p.c); }

/* ---------- Projekt-Sicherung: eigene Projekte aus JPad, QPad, FlowPad, HyperPad und wEOS ----------
   Jedes eigene Projekt dieser Apps liegt zusätzlich verschlüsselt (Kursschlüssel) am eigenen Platz im Kurs auf dem Server – so ist es auf
   jedem Gerät des Kindes da (Symbol, Safari über ByCS, neues iPad, Leih-iPad) und geht mit einem Gerät nicht verloren. Der Server sieht
   weder Titel noch Inhalt. Immer nur die neueste Fassung; wurde auf zwei Geräten geändert, bleibt die ältere als „Kopie“ erhalten.
   Abgleich: beim Start, etwa jede Minute und nach dem Speichern. ps:<id> im Speicher „s“ merkt, welche Fassung zuletzt abgeglichen wurde. */
const PROJ_APPS = new Set(['jpad', 'qpad', 'flowpad', 'hyperpad', 'weos']);
const projOk = p => !!p && p.kind === 'own' && PROJ_APPS.has(p.app) && !DEMO && !TEST;
const projSig = p => (p.hash || '') + '|' + (p.title || '');
let PROJ_BUSY = false, PROJ_OPEN = null, PROJ_T = null; const PROJ_AT = new Map(), PSM = new Map();
function projSoon(c) { if (PROJ_T) return; PROJ_T = setTimeout(async () => { PROJ_T = null; const k = (await allK().catch(() => [])).find(x => x.c === c); if (k) projSync(k, true); }, 60e3); }
async function projGone(p) { // auf diesem Gerät gelöscht: auch aus der Sicherung (und damit von den anderen Geräten) entfernen
  const id = 'projdel:' + p.c, L = (await getS(id).catch(() => null))?.l || []; L.push(p.id); await putS({ id, l: L }); await delS('ps:' + p.id).catch(() => { });
  const k = (await allK()).find(x => x.c === p.c); if (k) await projSync(k, true);
}
async function projSync(k, force = false) {
  if (DEMO || TEST || PROJ_BUSY || LEIH_DONE || (!force && Date.now() - (PROJ_AT.get(k.c) || 0) < 60e3)) return false;
  PROJ_BUSY = true; PROJ_AT.set(k.c, Date.now()); let ch = false; const call = d => api('ut_proj', { token: k.token, ...d });
  try {
    const gone = (await getS('projdel:' + k.c).catch(() => null))?.l || [];
    for (const pid of gone) await call({ op: 'del', pid });
    if (gone.length) await delS('projdel:' + k.c);
    const r = await call({ op: 'list' }), SV = new Map(r.items.map(x => [x.pid, x])), loc = (await allP()).filter(p => p.c === k.c && projOk(p));
    for (const x of r.items) { // vom Server holen, was neuer ist oder hier fehlt
      const p = loc.find(y => y.id === x.pid), m = await getS('ps:' + x.pid).catch(() => null), dirty = !!p && (!m || m.sig !== projSig(p));
      if (x.deleted) { if (p && m && !dirty && x.pid !== PROJ_OPEN) { await delP(p.id); await delS('ps:' + p.id); ch = true; } continue; }
      if ((p && m && m.srv === x.updated) || x.pid === PROJ_OPEN || !PROJ_APPS.has(x.app)) continue;
      let d; try { const g = await call({ op: 'get', pid: x.pid }); d = await K.openExamDoc(k.k, g.data_enc); d.srv = g.updated; } catch (er) { if (er.offline) throw er; continue; }
      if (p && dirty) await putP({ ...p, id: 'p' + rid(), title: (p.title + ' (Kopie von diesem Gerät)').slice(0, 80) }); // auf beiden Geräten geändert: nichts geht verloren
      const np = { id: x.pid, c: k.c, kind: 'own', app: x.app, title: String(d.title || 'Projekt').slice(0, 80), data: d.data || {}, created: +d.created || Date.now(), updated: +d.at || Date.now() };
      np.hash = await hashOf(np.data); await putP(np); await putS({ id: 'ps:' + x.pid, srv: d.srv, sig: projSig(np) }); ch = true;
    }
    for (const p of (await allP()).filter(p => p.c === k.c && projOk(p))) { // hochladen, was sich hier geändert hat
      const m = await getS('ps:' + p.id).catch(() => null), sig = projSig(p), sv = SV.get(p.id); if (m && m.sig === sig) continue;
      if (sv && !sv.deleted && (!m || m.srv !== sv.updated)) continue; // gerade offen und woanders geändert: klärt der nächste Abgleich
      const enc = await K.sealExamDoc(k.k, { title: p.title, app: p.app, data: p.data, created: p.created, at: p.updated });
      if (enc.length > (r.max || 400000)) { await putS({ id: 'ps:' + p.id, srv: m?.srv || 0, sig, big: 1 }); ch = true; continue; }
      try { const u = await call({ op: 'put', pid: p.id, app: p.app, data_enc: enc, base: sv ? sv.updated : 0 }); if (u.updated) { await putS({ id: 'ps:' + p.id, srv: u.updated, sig }); ch = true; } }
      catch (er) { if (er.status === 413) { await putS({ id: 'ps:' + p.id, srv: m?.srv || 0, sig, big: 1, why: er.message }); ch = true; } else if (er.offline) throw er; }
    }
  } catch (er) { } finally { PROJ_BUSY = false; }
  return ch;
}
async function projSyncAll(force) { let ch = false; for (const k of await allK().catch(() => [])) if (!isSol(k) && INFO.get(k.c) && !INFO.get(k.c).error) ch = (await projSync(k, force)) || ch; return ch; }
addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden' && PROJ_T) { clearTimeout(PROJ_T); PROJ_T = null; projSyncAll(true); } });
/** Stand der Sicherung je Projekt (für die Liste „Meine Projekte“) */
async function projMeta() { PSM.clear(); for (const p of PL) if (projOk(p)) { const m = await getS('ps:' + p.id).catch(() => null); PSM.set(p.id, !m ? 'neu' : m.big ? 'big' : m.sig === projSig(p) ? 'ok' : 'neu'); } }
const projSt = p => !projOk(p) ? (LEIH ? 'nur bis zum Abmelden – wird nicht gesichert' : 'nur auf diesem iPad') : PSM.get(p.id) === 'ok' ? '☁ gesichert – auf allen deinen Geräten' : PSM.get(p.id) === 'big' ? '⚠ zu groß für die Sicherung – nur auf diesem iPad' : '☁ wird gesichert …';

/* ---------- Leih-iPads: Sitzung beginnen, beenden, aufräumen ---------- */
const leihList = () => { try { const x = JSON.parse(localStorage.getItem(LEIH_LS) || '{}'); return x && typeof x === 'object' ? x : {}; } catch (e) { return {}; } };
const leihSet = L => { try { localStorage.setItem(LEIH_LS, JSON.stringify(L)); } catch (e) { } };
function leihNote(key) { const L = leihList(), x = L[LEIH] || (L[LEIH] = { at: Date.now(), keys: [] }); if (!x.keys.includes(key)) { x.keys.push(key); leihSet(L); } }
function leihStart() {
  const id = Array.from(crypto.getRandomValues(new Uint8Array(8)), b => b.toString(16).padStart(2, '0')).join('');
  try { sessionStorage.setItem(LEIH_SS, id); } catch (e) { }
  leihUse(id); const L = leihList(); L[id] = { at: Date.now(), from: Date.now(), keys: [] }; leihSet(L);
}
/** Speicher einer Leih-Sitzung löschen (IndexedDB, Lernpfad-Stände, App-Speicher) */
async function leihWipe(id) {
  const L = leihList(), x = L[id] || { keys: [] };
  try { for (const k of x.keys || []) localStorage.removeItem(k); for (const k of Object.keys(localStorage)) if (k.startsWith('probe-u-leih-' + id)) localStorage.removeItem(k); } catch (e) { }
  try { (await import('../vendor/pathfinder/core/pfpapp.js')).clearAppStore('leih-' + id + ':'); } catch (e) { }
  // Liste erst nach dem Löschen bereinigen: hält noch etwas die Datenbank offen, erledigt das der nächste Start von pathfinder
  const L1 = leihList(); if (L1[id]) { L1[id].at = 0; leihSet(L1); }
  await new Promise(ok => { try { const r = indexedDB.deleteDatabase('probe-unterricht-leih-' + id); r.onsuccess = () => { const L2 = leihList(); delete L2[id]; leihSet(L2); ok(); }; r.onerror = r.onblocked = () => ok(); } catch (e) { ok(); } });
}
/** beim Start: liegengebliebene Leih-Sitzungen (Tab offen gelassen oder geschlossen, länger als 20 Minuten ohne Lebenszeichen) entfernen */
async function leihSweepLocal() {
  const L = leihList(); for (const [id, x] of Object.entries(L)) if (id !== LEIH && Date.now() - (+x.at || 0) > 20 * 60e3) await leihWipe(id);
}
let LACT = Date.now(), LSENT = 0, LEIH_T = null;
const leihTouch = () => { LACT = Date.now(); };
['pointerdown', 'keydown', 'input', 'wheel'].forEach(ev => addEventListener(ev, leihTouch, { capture: true, passive: true }));
/** Abmelden: Speicher löschen, nichts mehr schreiben, Hinweis zum Wiederanmelden */
async function leihEnd(text, why) {
  if (!LEIH || LEIH_DONE || LEIH_ENDING) return; LEIH_ENDING = true; clearInterval(LEIH_T); try { clearInterval(homeT); } catch (e) { }
  if (why === 'fertig') await projSyncAll(true).catch(() => { }); // eigene Projekte noch sichern
  if (why) for (const k of await allK().catch(() => [])) try { await api('ut_leave', { token: k.token, why }); } catch (er) { }
  LEIH_DONE = true;
  const id = LEIH; try { sessionStorage.removeItem(LEIH_SS); } catch (e) { }
  try { LZD.team = null; LZD.z = null; document.querySelectorAll('.u-lznote, .u-lzbox').forEach(n => n.remove()); pzHide(); pzOff(); } catch (e) { } // Team (Namen der anderen) auch aus dem Speicher
  for (const el of document.body.children) el.hidden = true; try { $('#app').innerHTML = ''; } catch (e) { } // Inhalte weg; die Gerüste bleiben (laufende Abfragen finden sie noch)
  const box = document.createElement('main'); box.className = 'u-leihend';
  box.innerHTML = `<h1>Abgemeldet</h1><p>${esc(text)}</p><p class="help">Auf diesem iPad ist nichts von dir geblieben.</p><button class="btn u-scan" id="lScan">▦ Tafel-QR-Code scannen</button>`; document.body.appendChild(box);
  try { Storage.prototype.setItem = () => { }; } catch (e) { } await leihWipe(id); // ein offener Lernpfad sichert sonst beim Schließen noch einmal
  document.getElementById('lScan').onclick = () => { try { delete Storage.prototype.setItem; } catch (e) { } scan(); };
}
/** Lebenszeichen alle 30 s; 15 Minuten ohne Eingabe oder 100 Minuten seit der Anmeldung: abmelden */
function leihWatch() {
  if (!LEIH || LEIH_T) return;
  const from = +(leihList()[LEIH]?.from || Date.now());
  const check = async () => {
    if (LEIH_DONE || LEIH_ENDING) return; const now = Date.now(), L = leihList(); if (L[LEIH]) { L[LEIH].at = now; leihSet(L); }
    if (now - LACT > LEIH_IDLE) return leihEnd('Du warst 15 Minuten nicht aktiv und wurdest abgemeldet. Deine Arbeit ist gespeichert – scanne den Tafel-QR-Code und gib deinen Namen wieder ein, dann geht es weiter.', 'inaktiv');
    if (now - from > LEIH_MAX) return leihEnd('Nach 100 Minuten wirst du von selbst abgemeldet. Deine Arbeit ist gespeichert – scanne den Tafel-QR-Code, um weiterzumachen.', 'zeit');
    const act = LACT > LSENT ? 1 : 0; LSENT = now;
    for (const k of await allK().catch(() => [])) try { await api('ut_act', { token: k.token, act }); } catch (er) { }
  };
  LEIH_T = setInterval(check, 30e3); addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') check(); });
}
const LEIH_OUT = () => LEIH ? '<div class="u-leihbar"><span>🔄 Leih-iPad · nichts bleibt auf diesem iPad</span><button class="btn alt" data-leihout>Fertig – abmelden</button></div>' : '';
/** Kennzeichen des Namens für den Server: HMAC mit dem Klassenschlüssel (der Server erkennt denselben Namen wieder, kennt ihn aber nicht) */
async function nameTag(k, v, n) {
  const norm = x => String(x || '').normalize('NFC').trim().toLowerCase().replace(/\s+/g, ' ');
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode('probe-leih|' + k), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const b = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(norm(v) + '|' + norm(n)));
  return Array.from(new Uint8Array(b), x => x.toString(16).padStart(2, '0')).join('');
}

/* ---------- Übergabe Safari → Symbol auf dem Home-Bildschirm ----------
   iOS gibt dem Symbol einen eigenen, leeren Speicher. Deshalb trägt die Seite in Safari hinter „#“ (geht nie an den Server) je Kopplung
   ein Übergabe-Geheimnis ein (eine Stunde gültig, bei jedem Laden neu); das Symbol merkt sich diese Adresse und übernimmt beim ersten Start
   die Kopplung (ut_take: neuer Geräteschlüssel, der von Safari gilt danach nicht mehr). */
const b64e = o => btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify(o)))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const b64d = s => JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0))));
let MOVE = '';
const here = () => location.pathname + TESTQ + MOVE;
let MOVEN = -1; // für wie viele Kopplungen MOVE zuletzt vorbereitet wurde
async function prepMove() {
  if (standalone || DEMO || TEST || LEIH) return; const L = [], K = await allK(), tok = await ltiTok(); MOVEN = K.length;
  for (const k of K) try { const r = await api('ut_move', { token: k.token }); L.push({ c: k.c, s: r.secret, k: k.k, v: k.v, n: k.n }); } catch (er) { }
  // ByCS-Sitzung zieht mit ins Symbol: mit Kopplungen im Übergabe-Paket, ohne Kopplung direkt als #lti= (dann koppelt das Kind gleich im Symbol)
  MOVE = L.length ? '#m=' + b64e(tok ? [...L, { lti: tok }] : L) : tok ? '#lti=' + tok : ''; history.replaceState(history.state, '', here());
}
async function takeMove() {
  const m = location.hash.match(/^#m=([A-Za-z0-9_-]+)$/); history.replaceState(null, '', location.pathname + TESTQ); if (!m || !standalone) return '';
  let L; try { L = b64d(m[1]); } catch (e) { return ''; }
  const have = await allK(); let ok = 0, err = '';
  for (const x of Array.isArray(L) ? L : []) {
    if (x && typeof x.lti === 'string') { if (/^[A-Za-z0-9_-]{30,60}$/.test(x.lti)) await putS({ id: 'lti', t: x.lti, at: Date.now() }).catch(() => { }); continue; }
    if (!/^\d+$/.test(String(x.c)) || !/^[A-Za-z0-9_-]{22}$/.test(x.s || '') || !/^[A-Za-z0-9_-]{22}$/.test(x.k || '') || have.some(h => h.c === +x.c)) continue;
    try { const r = await api('ut_take', { class: +x.c, secret: x.s }); await putK({ c: +x.c, token: r.token, k: x.k, v: String(x.v || '').slice(0, 40), n: String(x.n || '').slice(0, 40), at: Date.now() }); ok++; }
    catch (er) { err = er.message; }
  }
  if (ok) return `<div class="u-hint">✓ Übernommen – dein Unterricht ist jetzt hier im Player.</div>`;
  return err && !(await allK()).length ? `<div class="u-hint u-err">${esc(err)}</div>` : '';
}

/* ---------- Demo starten: Kopplungen aus probe (je Kurs ein Einmal-Geheimnis wie im QR-Code) ---------- */
async function demoStart() {
  const m = location.hash.match(/^#demo=([A-Za-z0-9_-]+)$/); history.replaceState(null, '', location.pathname + TESTQ);
  let L; try { L = b64d(m[1]); } catch (e) { return '<div class="u-hint u-err">Der Demo-Link ist ungültig.</div>'; }
  await demoStopOthers(); await demoClean(); // jede Demo beginnt frisch
  try { sessionStorage.setItem(DEMO_SS, '1'); localStorage.setItem(DEMO_LS, '[]'); } catch (e) { }
  let ok = 0, err = '', who = null;
  for (const x of Array.isArray(L) ? L : []) {
    if (!/^\d+$/.test(String(x.c)) || !/^[A-Za-z0-9_-]{22}$/.test(x.s || '') || !/^[A-Za-z0-9_-]{22}$/.test(x.k || '')) continue;
    const v = String(x.v || '').slice(0, 40), n = String(x.n || '').slice(0, 40);
    try { const r = await api('ut_pair', { class: +x.c, secret: x.s }); await putK({ c: +x.c, token: r.token, k: x.k, v, n, at: Date.now() }); ok++; who = { v, n }; }
    catch (er) { err = er.message; }
  }
  try { sessionStorage.setItem(DEMO_SS + '.name', who ? `${who.v} ${who.n}`.trim() : ''); } catch (e) { }
  return ok ? `<div class="u-hint">Demo: So sieht ${esc(who.v)} ${esc(who.n)} ihren Unterricht in pathfinder. Was du hier bearbeitest, landet in deinem Demo-Konto in probe.</div>`
    : `<div class="u-hint u-err">${esc(err || 'Die Demo konnte nicht gestartet werden.')}</div>`;
}
/** Band „Demo“ (immer sichtbar) mit „Demo beenden“: löscht den Demo-Speicher auf diesem Gerät */
/** pathfinder-Vorschau: Band „Testschüler“ unten (wie die Demo, ohne Beenden – der Speicher gehört zum Testschüler und bleibt) */
async function testBand() {
  if ($('.u-demoband')) return; let nm = ''; try { const k = (await allK())[0]; if (k) nm = `${k.v || ''} ${k.n || ''}`.trim(); } catch (e) { }
  const b = document.createElement('div'); b.className = 'u-demoband u-testband'; b.setAttribute('role', 'status');
  b.innerHTML = `<b>Vorschau</b><span>als Testschüler${nm ? ' ' + esc(nm) : ''} · zählt in keiner Statistik</span>`; document.body.appendChild(b);
}
function demoBand() {
  if ($('.u-demoband')) return;
  let nm = ''; try { nm = sessionStorage.getItem(DEMO_SS + '.name') || ''; } catch (e) { }
  const b = document.createElement('div'); b.className = 'u-demoband'; b.setAttribute('role', 'status');
  b.innerHTML = `<b>Demo</b><span>${esc(nm || 'Schülersicht')} · bleibt nicht auf diesem Gerät</span><button type="button">Demo beenden</button>`;
  b.querySelector('button').onclick = async () => {
    if (!confirm('Demo beenden? Alles aus der Demo wird von diesem Gerät gelöscht.')) return;
    demoStopHere('Auf diesem Gerät ist nichts aus der Demo geblieben. Du kannst diesen Tab schließen.');
    await demoStopOthers(); await demoClean();
    try { window.close(); } catch (e) { }
  };
  document.body.appendChild(b);
}

/* ---------- QR-Code im Player scannen (Web-Clip aus dem MDM: Koppeln ohne Umweg über Safari) ---------- */
function scan() {
  openScanner({ title: 'QR-Code scannen', hint: 'Halte den QR-Code deiner Lehrkraft (oder den Tafel-QR-Code) in den Rahmen.', onText: t => {
    let u; try { u = new URL(t); } catch (e) { alert('Das ist kein QR-Code von probe.'); return true; }
    if (!/^#[ut]=/.test(u.hash) || !/\/(play|l)\.html$/.test(u.pathname)) { alert('Das ist kein QR-Code zum Koppeln.'); return true; }
    if (u.origin !== location.origin) { alert(`Dieser QR-Code gehört zu einer anderen probe (${u.host}). Öffne ihn bitte dort.`); return true; }
    history.replaceState(null, '', location.pathname + TESTQ + u.hash); location.reload(); return true;
  } });
}

/* ---------- QR-Code einlösen ---------- */
async function pairFromHash() {
  const m = location.hash.match(/^#u=(\d+)\.([A-Za-z0-9_-]{22})\.([A-Za-z0-9_-]{22})\.(.*)$/); if (!m) return null;
  history.replaceState(null, '', location.pathname + TESTQ); // Geheimnis sofort aus der Adresse entfernen
  const [, c, s, k, nm] = m; let [v, n] = ['', '']; try { [v, n = ''] = decodeURIComponent(nm).split('|'); } catch (e) { }
  try { const r = await api('ut_pair', { class: +c, secret: s, lti: await ltiTok() }); await putK({ c: +c, token: r.token, k, v, n, at: Date.now() }); return { ok: true, v }; }
  catch (er) { return { error: er.message }; }
}

/* ---------- Tafel-QR-Code: play.html#t=<Klasse>.<Geheimnis>.<Klassenschlüssel> – mit PIN und eigenem Namen eintragen ---------- */
let LJOIN = null; // Leih-iPad gerade angemeldet: Kurs, dessen laufende Einheit gleich aufgeht
async function joinFromHash() {
  const m = location.hash.match(/^#t=(\d+)\.([A-Za-z0-9_-]{22})\.([A-Za-z0-9_-]{22})$/); if (!m) return false;
  history.replaceState(null, '', location.pathname + TESTQ);
  const [, c, s, k] = m; let have = (await allK()).find(x => x.c === +c);
  if (have) return `<div class="u-hint">Dieses iPad ist mit diesem Unterricht schon gekoppelt${have.v ? ` (${esc(have.v)} ${esc(have.n)})` : ''}.</div>`;
  const lti = await ltiTok(); let I; try { I = await api('ut_tafel_info', { class: +c, secret: s, lti }); } catch (er) { return `<div class="u-hint u-err">${esc(er.message)}</div>`; }
  const leih = !!I.class.leih && !DEMO && !TEST; if (leih) I.known = false; // Leih-iPads: immer mit Namen (das iPad gehört niemandem)
  home.innerHTML = `${TITLE}
    <form class="u-cl u-join" id="join" autocomplete="off"><h2>${esc(I.class.name)}${I.class.fach ? ' · ' + esc(I.class.fach) : ''}</h2><div class="help">Lehrkraft ${esc(I.teacher)}</div>
      <label>PIN von der Tafel<input id="jPin" inputmode="numeric" pattern="[0-9]*" maxlength="6" required autofocus></label>
      ${I.known ? '<p class="help">Du bist über ByCS angemeldet und in diesem Unterricht schon bekannt – nur noch die PIN.</p>' : `<label>Vorname<input id="jV" maxlength="20" required autocapitalize="words" autocorrect="off" spellcheck="false"></label>
      <label>Nachname<input id="jN" maxlength="20" required autocapitalize="words" autocorrect="off" spellcheck="false"></label>`}
      <p class="u-err" id="jErr"></p><button class="btn" id="jGo">Eintragen</button>
      ${leih ? '<p class="help">Leih-iPad: Gib deinen Namen jedes Mal genau gleich ein – dann ist deine Arbeit wieder da. Auf dem iPad bleibt nichts.</p>' : ''}
      ${I.known ? '' : '<p class="help">Dein Name geht verschlüsselt an deine Lehrkraft – nur sie kann ihn lesen.</p>'}</form>`;
  for (const el of [$('#jV'), $('#jN')]) if (el) el.addEventListener('input', () => { const c = nameClean(el.value, false); if (c !== el.value) el.value = c; }); // schon beim Tippen
  return new Promise(res => {
    $('#join').onsubmit = async ev => {
      ev.preventDefault(); const pin = $('#jPin').value.trim(), v = I.known ? '' : nameClean($('#jV').value), n = I.known ? '' : nameClean($('#jN').value);
      if (!/^\d{4,6}$/.test(pin) || (!I.known && (!v || !n))) { $('#jErr').textContent = I.known ? 'Bitte die PIN eintragen.' : 'Bitte PIN, Vor- und Nachnamen eintragen.'; return; }
      $('#jGo').disabled = true; $('#jErr').textContent = '';
      try {
        if (leih) { if (LEIH) await leihWipe(LEIH); leihStart(); } // eigener, flüchtiger Speicher für diese Anmeldung
        const r = await api('ut_join', { class: +c, secret: s, pin, ...(leih ? { tag: await nameTag(k, v, n) } : { lti }), ...(I.known ? {} : { name_enc: await K.seal(I.pub_key, { v, n }) }) });
        await putK({ c: +c, token: r.token, k, v, n, at: Date.now() });
        if (leih && !r.known && !(await leihFirst(v, n))) { // Name falsch geschrieben: diese Anmeldung wieder entfernen, noch einmal eingeben
          try { await api('ut_leave', { token: r.token, why: 'falsch' }); } catch (er) { }
          await delK(+c); history.replaceState(null, '', location.pathname + TESTQ + `#t=${c}.${s}.${k}`); res(await joinFromHash()); return;
        }
        if (leih) { LACT = Date.now(); leihWatch(); LJOIN = +c; }
        res(`<div class="u-hint">✓ ${r.known ? (leih ? 'Willkommen zurück – deine Arbeit ist wieder da' : 'Wieder gekoppelt – deine Arbeit ist wieder da') : 'Eingetragen'}${v ? ` – hallo ${esc(v)}` : ''}!</div>`);
      } catch (er) { $('#jErr').textContent = er.message; $('#jGo').disabled = false; if (er.status === 403 && /gilt nicht mehr/.test(er.message)) $('#jGo').hidden = true; }
    };
  });
}
/** Leih-iPads: erste Anmeldung mit diesem Namen – richtig geschrieben? (sonst entstünde bei Tippfehlern ein neuer Platz ohne die bisherige Arbeit) */
function leihFirst(v, n) {
  home.innerHTML = `${TITLE}<div class="u-cl u-join"><h2>Zum ersten Mal hier?</h2><p>Du bist zum ersten Mal als <b>${esc(v)} ${esc(n)}</b> in diesem Kurs angemeldet.</p>
    <p class="help">Warst du schon einmal angemeldet? Dann hast du deinen Namen vielleicht anders geschrieben – gib ihn noch einmal genau wie beim letzten Mal ein, sonst fängst du von vorn an.</p>
    <div class="u-endbtns"><button class="btn" data-lf="1">Ja, das stimmt</button><button class="btn alt" data-lf="0">Nein, nochmal eingeben</button></div></div>`;
  return new Promise(ok => { home.querySelectorAll('[data-lf]').forEach(b => { b.onclick = () => ok(b.dataset.lf === '1'); }); });
}

/* ---------- Übersicht: Kacheln je Klasse, darin Einheiten, Apps und eigene Projekte ---------- */
const TITLE = '<div class="u-top"><h1 class="u-sr">pathfinder</h1><span class="u-zoom" role="group" aria-label="Größe"><button data-zoom="-1" aria-label="Kleiner">A−</button><button data-zoom="0" title="Normalgröße">100 %</button><button data-zoom="1" aria-label="Größer">A+</button></span><button class="u-style u-reload" data-reload title="Seite neu laden" aria-label="Seite neu laden">' + ic('refresh') + '</button><button class="u-style" data-style title="Gestalte deinen Player selbst">🎨 Style</button></div>'; // kein sichtbarer Titel – nur für Vorlesehilfen
const ICON = { lernpfad: '📘', challenge: '⚡', jpad: '☕', papp: '🧩', html: '📄', board: '📌' };
let KL = [], INFO = new Map(), DOCS = new Map(), APPD = new Map(), PL = [], REPLY = new Map(), NOTE = new Map(), homeT = null, VIEW = { c: null, j: false };
let DVER = null; const ALOAD = new Set(); // DVER: „Klasse:Einheit“ → Fassung der Lernpfade auf dem Gerät; ALOAD: Kurse, deren gespeicherte Apps schon geladen sind
async function dver() { if (!DVER) { const m = new Map(); for (const x of await allDV().catch(() => [])) m.set(x.id, x.v); DVER = DVER || m; } return DVER; }
/** Lernpfad merken (Arbeitsspeicher und Gerät) */
async function saveDoc(key, enc, v) { DOCS.set(key, { enc, v }); (await dver()).set(key, v); await putD({ id: key, enc, v }).catch(() => { }); await putDV({ id: key, v }).catch(() => { }); }
async function dropDoc(key) { DOCS.delete(key); (await dver()).delete(key); await delD(key).catch(() => { }); await delDV(key).catch(() => { }); }
/** Lernpfad einer Einheit: aus dem Arbeitsspeicher, vom Gerät oder (net) vom Server – immer in der Fassung, die die Liste nennt */
async function docOf(k, u, net = true) {
  const key = `${k.c}:${u.id}`, want = u.doc_v, fits = x => x && (want == null || x.v === want);
  let D = DOCS.get(key); if (fits(D)) return D;
  const s = await getD(key).catch(() => null); if (fits(s)) { D = { enc: s.enc, v: s.v }; DOCS.set(key, D); return D; }
  if (!net) return null;
  const r = await api('ut_doc', { token: k.token, unit: u.id }); if (!r?.doc_enc) return null;
  await saveDoc(key, r.doc_enc, r.doc_v || 0); return DOCS.get(key);
}
/** „habe ich schon“ für ut_poll: alle Lernpfade dieses Kurses auf dem Gerät mit ihrer Fassung */
async function haveOf(c) {
  const m = new Map([...(await dver())].filter(([x]) => x.startsWith(c + ':')));
  for (const [x, d] of DOCS) if (x.startsWith(c + ':')) m.set(x, d.v || 0);
  const have = [...m.keys()].map(x => +x.split(':')[1]);
  return { have, have_v: Object.fromEntries(have.map(id => [id, m.get(`${c}:${id}`) || 0])) };
}
const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone || !!window.pfNative; // iPad-App: eigener Speicher wie beim Symbol auf dem Home-Bildschirm
const LEGEND = '<p class="u-legend"><i class="u-dot d-on"></i> läuft – deine Lehrkraft sieht deinen Stand · <i class="u-dot d-pause"></i> pausiert – nur ansehen, weiter geht es später · <i class="u-dot d-end"></i> beendet – nur ansehen · <i class="u-dot d-copy"></i> private Kopie – deine Lehrkraft sieht deine Änderungen nicht</p>';
const isSol = k => INFO.get(k.c)?.class?.kind === 'sol'; // Lernplan der Klasse (SOL): steht oben, keine Kachel
/* ---------- Style Me: eigenes Aussehen des Players (nur auf diesem iPad) ---------- */
/* Style: aktueller Style (style), eigene Styles (mine, höchstens 5, je mit eigenem Bild) und Größe (zoom) – alles nur auf diesem iPad */
const MINE_MAX = 5, ZOOMS = [.85, 1, 1.15, 1.3, 1.5, 1.75];
const mineList = async () => (await getS('mine').catch(() => null))?.list || [];
const putMine = list => putS({ id: 'mine', list });
async function styleNow() { // alt (vor „Meine Styles“): style.t + stylebg.img → eigener Style
  const st = await getS('style').catch(() => null); let list = await mineList(); const old = await getS('stylebg').catch(() => null);
  if (st?.t && !st.src) { const m = { id: 'm' + Date.now(), t: st.t, img: old?.img || null }; list = [...list, m].slice(-MINE_MAX); await putMine(list); await putS({ id: 'style', t: st.t, src: m.id }); await delS('stylebg').catch(() => { }); return { t: PS.clean(st.t), src: m.id, img: m.img, list }; }
  const m = st?.src ? list.find(x => x.id === st.src) : null, pi = /^p(\d+)$/.exec(st?.src || ''), pre = pi && PS.PRESETS[+pi[1]];
  if (pre && PS.PRESETS[+pi[1]].name === st.t?.name) return { t: { ...PS.clean(pre), dim: st.t?.dim || 0 }, src: st.src, img: null, list }; // fertiger Style: immer die aktuelle Fassung (neue Bilder)
  return { t: st?.t ? PS.clean(st.t) : null, src: st?.src || null, img: m?.img || null, list };
}
const applyZoom = z => document.documentElement.style.setProperty('--ps-zoom', z || 1);
getS('zoom').then(x => applyZoom(x?.z)).catch(() => { });
styleNow().then(({ t, img }) => PS.apply(t || (img ? PS.BASE : null), img)).catch(() => { });
async function zoomStep(d) { const z = (await getS('zoom').catch(() => null))?.z || 1; let i = ZOOMS.findIndex(x => Math.abs(x - z) < .01); if (i < 0) i = 1;
  const nz = d === 0 ? 1 : ZOOMS[Math.max(0, Math.min(ZOOMS.length - 1, i + d))]; applyZoom(nz); await putS({ id: 'zoom', z: nz }).catch(() => { }); const b = $('[data-zoom="0"]'); if (b) b.textContent = Math.round(nz * 100) + ' %'; }
const zoomLabel = async () => { const z = (await getS('zoom').catch(() => null))?.z || 1, b = $('[data-zoom="0"]'); if (b) b.textContent = Math.round(z * 100) + ' %'; };
/** Style als Text zum Teilen: JSON ohne eigenes Foto, gezeichnete Bilder als <svg> dahinter (so liest PS.parse sie wieder ein) */
function styleShareText(t) {
  const { bild, girlande, ...rest } = PS.clean(t) || t, idd = (svg, id) => svg.replace(/^<svg\b(?![^>]*\bid=)/i, `<svg id="${id}"`);
  return [`pathfinder-Style „${rest.name}“ – in pathfinder unter Style einfügen und „Übernehmen“ tippen:`, JSON.stringify({ ...rest, geteilt: true }, null, 1), bild ? idd(bild, 'hintergrund') : '', girlande ? idd(girlande, 'girlande') : ''].filter(Boolean).join('\n');
}
async function copyText(txt) {
  try { await navigator.clipboard.writeText(txt); return true; } catch (e) { }
  const ta = document.createElement('textarea'); ta.value = txt; ta.style.cssText = 'position:fixed;opacity:0'; document.body.appendChild(ta); ta.select(); let ok = false; try { ok = document.execCommand('copy'); } catch (e) { } ta.remove(); return ok;
}
async function styleDialog() {
  let { t: cur, src, img, list } = await styleNow();
  const own = () => src && src.startsWith('m') ? list.find(x => x.id === src) : null;
  const box = document.createElement('div'); box.className = 'u-endbox u-solpop u-stylepop';
  const sw = (t, attr, extra = '') => `<span class="u-prew"><button class="u-pre${attr.includes(src || '§') ? ' on' : ''}" ${attr} style="background:${t.hintergrund}${t.bild ? ` url(&quot;data:image/svg+xml;charset=utf-8,${encodeURIComponent(t.bild).replace(/'/g, '%27')}&quot;) center / cover` : ''};color:${t.text}"><span style="background:${t.karte};color:${t.text};border-radius:${t.ecken === 'kantig' ? 0 : t.ecken === 'rund' ? 12 : 6}px"><i style="background:${t.akzent}"></i>${esc(t.name)}</span></button>${extra}</span>`;
  const draw = () => {
    const full = list.length >= MINE_MAX;
    box.innerHTML = `<div class="u-endin"><h2>🎨 Style</h2>
    <p>Hier gestaltest du deinen Player selbst – Startseite, Lernplan und Kopfleiste. Die Lernpfade deiner Lehrkräfte bleiben, wie sie sind. Deine Styles bleiben nur auf diesem iPad.</p>
    <h3>Fertige Styles</h3><div class="u-pres">${PS.PRESETS.map((t, i) => sw(t, `data-pre="${i}" data-k="p${i}"`)).join('')}</div>
    <h3>Meine Styles <span class="help">(${list.length}/${MINE_MAX})</span></h3>
    ${list.length ? `<div class="u-pres">${list.map(m => sw(m.t, `data-mine="${m.id}" data-k="${m.id}"`, `<button class="u-pshare" data-mshare="${m.id}" aria-label="${esc(m.t.name)} teilen" title="Teilen: als Text kopieren">${ic('share')}</button><button class="u-pdel" data-mdel="${m.id}" aria-label="${esc(m.t.name)} löschen">🗑</button>`)).join('')}</div>` : '<p class="help">Noch keiner – erstelle unten deinen eigenen.</p>'}<p class="u-err" id="psS" aria-live="polite"></p>
    <h3>Neuer Style mit einer KI</h3>
    ${full ? `<p class="u-err">Du hast schon ${MINE_MAX} eigene Styles. Lösche erst einen (🗑), dann kannst du einen neuen erstellen.</p>` : `
    <ol class="u-steps"><li>Beschreibe unten, welche Farben du magst, ob du es <b>rund</b> oder <b>flach und kantig</b> magst, welche Schrift (z. B. Handschrift oder Pixel), was auf deinem Hintergrundbild sein soll und was oben am Lernplan hängen soll (z. B. Planeten, Lianen, Wimpel …).</li>
      <li>Tippe auf <b>„Prompt kopieren“</b> und füge ihn in deine KI ein.</li><li>Kopiere die ganze Antwort der KI und füge sie ganz unten ein, dann <b>„Übernehmen“</b>. Genauso übernimmst du einen Style, den dir jemand geteilt hat. Hat die KI mehrere Teile geschrieben, füge sie nacheinander ein und tippe jedes Mal auf „Übernehmen“.</li></ol>
    <textarea id="psW" rows="3" placeholder="z. B. dunkles Lila mit Neon-Grün, Pixelschrift, im Hintergrund Planeten, oben hängen kleine Raketen"></textarea>
    <div class="u-endbtns">${kiBtn('Prompt kopieren', { cls: '', attrs: 'data-prompt' })}</div>
    <textarea id="psA" rows="4" placeholder="Antwort der KI oder geteilten Style hier einfügen"></textarea>
    <div class="u-endbtns"><button data-take class="u-go">Übernehmen</button></div>`}<p class="u-err" id="psE"></p>
    <h3>Hintergrundbild</h3><p class="help">${own() ? `Für deinen Style „${esc(own().t.name)}“: ein eigenes Bild, z. B. aus einem KI-Bildgenerator oder aus deinen Fotos. Es wird verkleinert und bleibt nur auf diesem iPad.` : full ? 'Wähle zuerst einen deiner Styles – das Bild gehört dann zu ihm.' : 'Ein eigenes Bild wird zu einem neuen eigenen Style. Es wird verkleinert und bleibt nur auf diesem iPad.'}</p>
    <div class="u-endbtns"><button data-img${!own() && full ? ' disabled' : ''}>Bild wählen …</button>${img || cur?.bild ? '<button data-noimg>Bild entfernen</button>' : ''}<input type="file" id="psF" accept="image/*" hidden></div>
    <label class="u-dim" ${img || cur?.bild ? '' : 'hidden'}>dunkler <input type="range" id="psD" min="-70" max="70" step="5" value="${Math.round((cur?.dim || 0) * 100)}"> heller</label>
    <div class="u-endbtns">${cur ? '<button data-reset>Ohne Style (Standard)</button>' : ''}<button data-e>Schließen</button></div></div>`;
    const F = $('#psF'); if (F) F.onchange = async e => { const f = e.target.files?.[0]; if (!f) return; try { const pic = await PS.shrinkImage(f);
      if (own()) { img = pic; await saveOwn({ ...own(), img }); } else { await addOwn({ ...(cur || PS.BASE), name: cur ? `${cur.name} (Bild)` : 'Mein Bild' }, pic); } await done(); } catch (er) { $('#psE').textContent = er.message; } };
    const Dm = $('#psD'); if (Dm) { Dm.oninput = e => { cur = { ...(cur || PS.BASE), dim: +e.target.value / 100 }; PS.apply(cur, img); }; Dm.onchange = async () => { if (own()) await saveOwn({ ...own(), t: cur }); await putS({ id: 'style', t: cur, src }).catch(() => { }); }; }
  };
  const saveOwn = async m => { list = list.map(x => x.id === m.id ? m : x); await putMine(list).catch(() => { $('#psE').textContent = 'Zu groß für den Speicher – nimm bitte ein kleineres Bild.'; }); };
  const addOwn = async (t, pic = null) => { if (list.length >= MINE_MAX) { $('#psE').textContent = `Du hast schon ${MINE_MAX} eigene Styles – lösche erst einen.`; return false; }
    const m = { id: 'm' + Date.now(), t, img: pic }; list = [...list, m]; await putMine(list).catch(() => { }); cur = t; src = m.id; img = pic; return true; };
  const done = async () => { PS.apply(cur || (img ? PS.BASE : null), img); if (cur) await putS({ id: 'style', t: cur, src }).catch(() => { }); else await delS('style').catch(() => { }); box.remove(); drawHome(); };
  draw(); document.body.appendChild(box);
  box.onclick = async ev => {
    if (ev.target === box || ev.target.closest('[data-e]')) { box.remove(); return; }
    const pr = ev.target.closest('[data-pre]'); if (pr) { cur = PS.clean(PS.PRESETS[+pr.dataset.pre]); src = 'p' + pr.dataset.pre; img = null; await done(); return; }
    const mi = ev.target.closest('[data-mine]'); if (mi) { const m = list.find(x => x.id === mi.dataset.mine); if (m) { cur = PS.clean(m.t); src = m.id; img = m.img || null; await done(); } return; }
    const ms = ev.target.closest('[data-mshare]'); if (ms) { const m = list.find(x => x.id === ms.dataset.mshare); if (!m) return; // Teilen per Zwischenablage (eigenes Foto bleibt hier)
      const txt = styleShareText(m.t), E = $('#psS'), ok = await copyText(txt);
      E.textContent = ok ? `„${m.t.name}“ ist kopiert – schick den Text z. B. per Nachricht. Wer ihn bekommt, fügt ihn unten ein und tippt auf „Übernehmen“.${m.img ? ' Dein eigenes Foto als Hintergrund geht nicht mit.' : ''}` : 'Kopieren hat nicht geklappt.';
      E.classList.toggle('u-ok', ok); return; }
    const md = ev.target.closest('[data-mdel]'); if (md) { const m = list.find(x => x.id === md.dataset.mdel); if (!m || !confirm(`Deinen Style „${m.t.name}“ löschen?`)) return;
      list = list.filter(x => x.id !== m.id); await putMine(list).catch(() => { }); if (src === m.id) { cur = null; src = null; img = null; PS.apply(null); await delS('style').catch(() => { }); drawHome(); } draw(); return; }
    if (ev.target.closest('[data-img]')) { $('#psF').click(); return; }
    if (ev.target.closest('[data-noimg]')) { img = null; if (cur) cur = { ...cur, bild: null }; if (own()) await saveOwn({ ...own(), t: cur, img: null }); await done(); return; }
    if (ev.target.closest('[data-prompt]')) { const t = PS.prompt($('#psW').value), b = ev.target.closest('[data-prompt]');
      await kiCopy(b, t, { kind: true, answer: $('#psA') }); return; }
    if (ev.target.closest('[data-take]')) { const v = $('#psA').value, t = PS.parse(v), m = own(), fresh = m && Date.now() - +m.id.slice(1) < 15 * 60 * 1000; // ein weiterer Teil gehört zum gerade erstellten Style
      if (!t) { const P = PS.svgParts(v), bg = P.bild && PS.cleanSvg(P.bild), gl = P.girlande && PS.cleanSvg(P.girlande); // nur Bild(er) eingefügt
        if ((bg || gl) && m) { cur = { ...cur, ...(bg ? { bild: bg } : {}), ...(gl ? { girlande: gl } : {}) }; if (bg) img = null; await saveOwn({ ...m, t: cur, img }); await done(); return; }
        if (bg || gl) { if (await addOwn({ ...(cur || PS.BASE), name: 'Mein Bild', ...(bg ? { bild: bg } : {}), ...(gl ? { girlande: gl } : {}) })) await done(); return; }
        $('#psE').textContent = 'Das hat nicht geklappt – kopiere bitte die ganze Antwort der KI (mit den geschweiften Klammern { } bzw. dem <svg …>-Bild).'; return; }
      if (/"geteilt"\s*:\s*true/.test(v)) { if (await addOwn(t)) await done(); return; } // geteilter Style: immer ein neuer eigener Style
      if (fresh && !t.bild && cur?.bild) t.bild = cur.bild; if (fresh && !t.girlande && cur?.girlande) t.girlande = cur.girlande; // Teile nacheinander: Bilder behalten
      if (fresh && (!m.t.name || m.t.name === t.name)) { cur = t; if (t.bild) img = null; await saveOwn({ ...m, t, img }); await done(); return; }
      if (await addOwn(t)) await done(); return; }
    if (ev.target.closest('[data-reset]')) { cur = null; src = null; img = null; await done(); }
  };
}

/* ---------- Mein Lernplan (SOL): Board „Neu“, „In Arbeit“, Archiv ---------- */
const PPD = new Map(); // Prüfungsplan je Lernplan (entschlüsselt)
const SOLD = new Map(), WDS = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];
const solNow = I => Date.now() + (I?.skew || 0);
const fmtDue = t => { const d = new Date(t * 1000); return `${WDS[d.getDay()]} ${d.toLocaleDateString('de-DE', { day: 'numeric', month: 'numeric' })}, ${d.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })}`; };
const fmtLate = s => s < 3600 ? `${Math.max(1, Math.round(s / 60))} min zu spät` : s < 48 * 3600 ? `${Math.round(s / 3600)} h zu spät` : `${Math.round(s / 86400)} Tage zu spät`;
/** Spalte eines Auftrags: erledigt → Archiv; fällig ohne Nachreichen → Archiv („nicht erledigt“); sonst Neu bzw. In Arbeit */
function solCol(t, now) { if (t.state === 'erledigt') return 'arch'; if (t.due * 1000 < now && !t.late_ok) return 'arch'; return t.state === 'arbeit' ? 'work' : 'new'; }
function solCard(k, t, now) {
  const d = SOLD.get(`${k.c}:${t.id}:${t.updated}`) || {}, over = t.due * 1000 < now, done = t.state === 'erledigt', lost = !done && over && !t.late_ok;
  const badge = done ? (t.at > t.due ? `<span class="u-sb late">✓ ${fmtLate(t.at - t.due)}</span>` : '<span class="u-sb ok">✓ erledigt</span>') : lost ? '<span class="u-sb bad">nicht erledigt</span>' : over ? '<span class="u-sb bad">überfällig</span>' : '';
  return `<button class="u-sc${done || lost ? ' arch' : ''}" data-sol="${k.c}:${t.id}">${fachTag(d.f)}<b>${esc(d.t || 'Auftrag')}</b>${t.unit ? `<span class="u-sb">▶ ${[...(INFO.get(k.c)?.units || []), ...(INFO.get(k.c)?.ended || [])].find(u => u.id === t.unit)?.form === 'challenge' ? 'Challenge' : 'Lernpfad'}</span>` : ''}<span class="help">${over ? 'war fällig' : 'fällig'} ${fmtDue(t.due)} · ~${t.minutes} min</span>${badge}</button>`;
}
function solBoard(k) {
  const I = INFO.get(k.c), T = I?.sol || [], now = solNow(I), col = c => T.filter(t => solCol(t, now) === c);
  const nw = col('new'), wk = col('work'), ar = col('arch').sort((a, b) => (b.at || b.due) - (a.at || a.due));
  return `<div class="u-cl u-sol"><h2>Mein Lernplan${I?.class ? ' · ' + esc(I.class.name) : ''}</h2>
    ${T.length ? `<div class="u-board"><div class="u-bc" data-col="new" data-c="${k.c}"><h3>Neu <span>${nw.length}</span></h3>${nw.map(t => solCard(k, t, now)).join('') || '<p class="help">nichts Neues</p>'}</div>
      <div class="u-bc" data-col="work" data-c="${k.c}"><h3>In Arbeit <span>${wk.length}</span></h3>${wk.map(t => solCard(k, t, now)).join('') || '<p class="help">Tippe auf einen Auftrag und dann auf „Anfangen“.</p>'}</div>
      <div class="u-bc u-arch" data-col="arch" data-c="${k.c}"><h3>Archiv <span>${ar.length}</span></h3>${ar.slice(0, 3).map(t => solCard(k, t, now)).join('') || '<p class="help">noch leer</p>'}
        ${ar.length > 3 ? `<details><summary>ältere (${ar.length - 3})</summary>${ar.slice(3).map(t => solCard(k, t, now)).join('')}</details>` : ''}</div></div>`
      : '<p class="help" style="margin:0">Noch keine Aufträge. Hier erscheinen die SOL-Aufträge aller deiner Lehrkräfte.</p>'}
    ${ppSection(k)}</div>`;
}
/** Prüfungsplan der Klasse: alle lesen, Terminbeauftragte tragen ein */
function ppSection(k) {
  const I = INFO.get(k.c), P = I?.pp; if (!P) return ''; PP.injectCss(); const L = PPD.get(k.c) || [];
  return `<div class="u-pp"><div class="u-pph"><h3>Prüfungsplan</h3>${P.role ? `<span class="u-pprole">Du bist Terminbeauftragte:r</span><button class="u-ppadd" data-ppadd="${k.c}">＋ Termin</button>` : ''}</div>
    ${PP.planHtml(L, { edit: !!P.role, rules: P.rules, weeks: 10 })}</div>`;
}
document.addEventListener('click', async ev => {
  const b = ev.target.closest?.('[data-ppadd],[data-ppedit]'); if (!b) return; ev.preventDefault();
  const sec = b.closest('.u-sol'), c = +(b.dataset.ppadd || sec?.querySelector('[data-ppadd]')?.dataset.ppadd), k = KL.find(x => x.c === c), I = INFO.get(c); if (!k || !I?.pp?.role) return;
  const L = PPD.get(c) || [], entry = b.dataset.ppedit ? L.find(x => String(x.id) === b.dataset.ppedit) : null;
  const done = async () => { await pollAll(); drawHome(); };
  PP.editDialog({ entry, list: L, rules: I.pp.rules,
    onSave: async x => { await api('ut_pp_save', { token: k.token, ...(entry ? { entry: entry.id } : {}), data_enc: await PP.seal(K, k.k, x) }); await done(); },
    onDelete: async () => { await api('ut_pp_save', { token: k.token, entry: entry.id, del: 1 }); await done(); } });
});
/* Karten ziehen: kurz gedrückt halten (Finger) bzw. ziehen (Maus) → Spalte wechseln = Anfangen / Erledigt / Zurückholen */
const solNote = t => { const n = document.createElement('div'); n.className = 'u-updnote'; n.textContent = t; document.body.appendChild(n); setTimeout(() => n.remove(), 3500); };
let DRAG = null, DRAG_CLICK = 0;
const solTask = el => { const [c, id] = (el?.dataset.sol || '').split(':').map(Number), I = INFO.get(c); return { c, I, t: I?.sol?.find(x => x.id === id) }; };
const STATE_OF = { new: 'neu', work: 'arbeit', arch: 'erledigt' };
document.addEventListener('pointerdown', ev => {
  const el = ev.target.closest?.('.u-sc[data-sol]'); if (!el || ev.button > 0) return;
  const { c, I, t } = solTask(el); if (!t) return; const now = solNow(I);
  if (t.due * 1000 < now && !t.late_ok) return; // nach der Fälligkeit ohne Nachreichen: fest
  const D = DRAG = { el, c, t, x: ev.clientX, y: ev.clientY, id: ev.pointerId, on: false, mouse: ev.pointerType === 'mouse', from: el.closest('.u-bc')?.dataset.col };
  if (!D.mouse) D.timer = setTimeout(() => { if (DRAG === D) start(D, ev.clientX, ev.clientY); }, 260);
});
function start(D, x, y) {
  D.on = true; const r = D.el.getBoundingClientRect(); D.dx = x - r.left; D.dy = y - r.top;
  const g = D.ghost = D.el.cloneNode(true); g.classList.add('u-ghost'); g.style.width = r.width + 'px'; g.style.left = r.left + 'px'; g.style.top = r.top + 'px'; document.body.appendChild(g);
  D.el.classList.add('u-dragsrc'); document.body.classList.add('u-dragging'); try { navigator.vibrate?.(15); } catch (e) { }
}
const colAt = (D, x, y) => { const e = document.elementFromPoint(x, y)?.closest?.('.u-bc[data-col]'); return e && +e.dataset.c === D.c ? e : null; };
document.addEventListener('pointermove', ev => {
  const D = DRAG; if (!D || ev.pointerId !== D.id) return;
  const moved = Math.hypot(ev.clientX - D.x, ev.clientY - D.y);
  if (!D.on) { if (D.mouse && moved > 6) start(D, ev.clientX, ev.clientY); else if (!D.mouse && moved > 10) { clearTimeout(D.timer); DRAG = null; } return; } // Finger bewegt sich vorher: scrollen
  D.ghost.style.left = ev.clientX - D.dx + 'px'; D.ghost.style.top = ev.clientY - D.dy + 'px';
  const col = colAt(D, ev.clientX, ev.clientY); document.querySelectorAll('.u-bc.u-drop').forEach(e => e !== col && e.classList.remove('u-drop')); col?.classList.add('u-drop');
});
document.addEventListener('touchmove', ev => { if (DRAG?.on) ev.preventDefault(); }, { passive: false }); // beim Ziehen nicht scrollen
const endDrag = async (ev, cancel) => {
  const D = DRAG; if (!D || (ev && ev.pointerId !== D.id)) return; DRAG = null; clearTimeout(D.timer); if (!D.on) return;
  DRAG_CLICK = Date.now(); const col = !cancel && ev ? colAt(D, ev.clientX, ev.clientY) : null;
  D.ghost.remove(); D.el.classList.remove('u-dragsrc'); document.body.classList.remove('u-dragging'); document.querySelectorAll('.u-bc.u-drop').forEach(e => e.classList.remove('u-drop'));
  const to = col?.dataset.col; if (!to || to === D.from) return;
  const t = D.t, k = KL.find(x => x.c === D.c); if (!k) return;
  if (t.unit && (to === 'arch' || D.from === 'arch')) { solNote(to === 'arch' ? 'Lernpfad-Aufträge sind erledigt, sobald du im Lernpfad auf „Abgeben“ tippst.' : 'Dieser Lernpfad ist abgegeben.'); return; }
  const prev = { state: t.state, at: t.at }; t.state = STATE_OF[to]; drawHome(); // sofort zeigen, bei Fehler zurück
  try { const r = await api('ut_sol_set', { token: k.token, task: t.id, state: STATE_OF[to] }); t.state = r.state; t.at = r.at; try { navigator.vibrate?.(to === 'arch' ? [20, 40, 20] : 20); } catch (e) { } drawHome(); }
  catch (er) { Object.assign(t, prev); drawHome(); solNote(er.message || 'Das hat nicht geklappt – bitte noch einmal.'); }
};
document.addEventListener('pointerup', ev => endDrag(ev, false));
document.addEventListener('pointercancel', ev => endDrag(ev, true));
document.addEventListener('click', ev => { if (Date.now() - DRAG_CLICK < 400 && ev.target.closest?.('.u-sc')) { ev.stopPropagation(); ev.preventDefault(); } }, true); // nach dem Ziehen nicht öffnen
document.addEventListener('contextmenu', ev => { if (ev.target.closest?.('.u-sc[data-sol]')) ev.preventDefault(); });
/** Auftrag öffnen: Arbeitsauftrag, Links, Knöpfe je nach Stand */
function solOpen(c, id) {
  const k = KL.find(x => x.c === c), I = INFO.get(c), t = I?.sol?.find(x => x.id === id); if (!k || !t) return;
  const d = SOLD.get(`${c}:${t.id}:${t.updated}`) || {}, now = solNow(I), over = t.due * 1000 < now, locked = over && !t.late_ok, done = t.state === 'erledigt';
  const box = document.createElement('div'); box.className = 'u-endbox u-solpop';
  box.innerHTML = `<div class="u-endin">${fachTag(d.f)}<h2>${esc(d.t || 'Auftrag')}</h2>
    <p class="help">${over ? 'war fällig' : 'fällig'} ${fmtDue(t.due)} · etwa ${t.minutes} Minuten${t.late_ok ? ' · Nachreichen erlaubt (zählt als „zu spät“)' : ''}</p>
    ${d.x ? `<p class="u-soltext">${esc(d.x).replace(/\n/g, '<br>')}</p>` : ''}
    ${(d.l || []).some(l => /^https?:\/\//i.test(l?.u)) ? `<div class="u-sollinks">${d.l.filter(l => /^https?:\/\//i.test(l?.u)).map(l => `<a class="btn alt" href="${esc(l.u)}" target="_blank" rel="noopener">↗ ${esc(l.t || l.u)}</a>`).join('')}</div>` : ''}
    ${done ? `<p class="u-sb ${t.at > t.due ? 'late' : 'ok'}">✓ erledigt${t.at > t.due ? ' – ' + fmtLate(t.at - t.due) : ''}</p>` : locked ? '<p class="u-sb bad">nicht erledigt – die Fälligkeit ist vorbei</p>' : ''}
    ${t.unit ? `<p class="help">${done ? 'Abgegeben – damit ist der Auftrag erledigt.' : locked ? '' : 'Bearbeite den Lernpfad und tippe am Ende auf „Abgeben“ – dann ist der Auftrag erledigt.'}</p>` : ''}
    <div class="u-endbtns">${t.unit ? `<button data-unit="${t.unit}" class="u-go">▶ ${locked || !I.units?.some(u => u.id === t.unit) ? 'Ansehen' : done ? 'Weiterarbeiten' : 'Öffnen'}</button>`
      : locked ? '' : done ? '<button data-st="arbeit" class="alt">Zurückholen</button>' : `${t.state === 'arbeit' ? '' : '<button data-st="arbeit" class="alt">Anfangen</button>'}<button data-st="erledigt">✓ Erledigt</button>`}<button data-e class="alt">Schließen</button></div></div>`;
  document.body.appendChild(box);
  box.onclick = async ev => {
    if (ev.target === box || ev.target.closest('[data-e]')) { box.remove(); return; }
    const un = ev.target.closest('[data-unit]'); if (un) { box.remove(); const id = +un.dataset.unit; openUnit(c, id, I.units?.some(u => u.id === id) ? 'live' : 'ro'); return; }
    const b = ev.target.closest('[data-st]'); if (!b) return; b.disabled = true;
    try { const r = await api('ut_sol_set', { token: k.token, task: t.id, state: b.dataset.st }); t.state = r.state; t.at = r.at; box.remove(); drawHome(); if (r.state === 'erledigt' && navigator.vibrate) try { navigator.vibrate(30); } catch (e) { } }
    catch (er) { b.disabled = false; alert(er.message); if (er.status === 409) { box.remove(); await pollAll(); drawHome(); } }
  };
}
/* Links an der Kurs-Kachel: Kurs auf der Lernplattform (von der Lehrkraft, verschlüsselt) und Cloud-Speicher der Schule – öffnen die Web-Version in Safari */
const LINKS = { course: new Map(), enc: new Map(), common: null };
function tileLinks(c, big = false) {
  const L = LINKS.course.get(c), C = LINKS.common?.cloud, lp = LINKS.common?.lp || 'Lernplattform'; let h = '';
  if (L && /^https:\/\//i.test(L)) h += `<a class="u-lk" href="${esc(L)}" target="_blank" rel="noopener noreferrer" title="Kurs auf der ${esc(lp)} öffnen" aria-label="Kurs auf der ${esc(lp)} öffnen">${ic('cap')}${big ? `<span>${esc(lp)}</span>` : ''}</a>`;
  if (C && /^https:\/\//i.test(C.url)) h += `<a class="u-lk" href="${esc(C.url)}" target="_blank" rel="noopener noreferrer" title="${esc(C.name)} öffnen" aria-label="${esc(C.name)} öffnen">${ic('cloud')}${big ? `<span>${esc(C.name)}</span>` : ''}</a>`;
  return h ? `<div class="u-tlinks${big ? ' big' : ''}">${h}</div>` : '';
}
async function drawHome(msg = '') {
  msg = CARD + msg; // Kärtchen-Hinweis bleibt stehen, bis die Verknüpfung geklappt hat
  KL = await allK(); PL = await allP().catch(() => []); await projMeta().catch(() => { }); if (!LEIH && !DEMO && !TEST) await postLoad().catch(() => { });
  if (INSTALL_ON() && KL.length !== MOVEN) await prepMove(); // neu gekoppelt (in Safari): Übergabe ans Symbol gleich mit vorbereiten
  // In Safari: Kurse, die das Symbol „pathfinder“ übernommen hat, erscheinen hier nicht mehr – nur ein Hinweis, wo sie sind
  const MV = !standalone ? KL.filter(x => INFO.get(x.c)?.moved) : []; if (MV.length) { KL = KL.filter(x => !MV.includes(x)); msg = MOVED_HINT(!KL.length) + msg; }
  if (VIEW.j) return drawJAll(msg);
  delete home.dataset.v;
  const k = VIEW.c != null && KL.find(x => x.c === VIEW.c);
  if (k && !isSol(k)) return drawClass(k, msg);
  home.innerHTML = `${TITLE}${LEIH_OUT()}${msg}${MV.length ? '' : INSTALL()}
    ${!KL.length && !MV.length ? (INBOX_OK ? `<div class="u-cl"><h2>Deine Kurse kommen von selbst</h2><p>Du bist über ByCS erkannt. Sobald sich deine Lehrkraft das nächste Mal bei probe anmeldet, erscheint ihr Kurs hier – du musst nichts weiter tun.</p>
      <p class="help">Hast du einen QR-Code für einen Kurs bekommen (persönlich oder an der Tafel)? Den kannst du wie bisher scannen.</p><button class="btn alt u-scan" data-scan>▦ QR-Code scannen</button></div>`
      : `<div class="u-cl"><h2>Noch nicht gekoppelt</h2><p>Scanne den QR-Code, den du von deiner Lehrkraft bekommen hast (oder den Tafel-QR-Code).</p><button class="btn u-scan" data-scan>▦ QR-Code scannen</button></div>`) : ''}
    <div data-postslot></div>
    ${KL.filter(isSol).map(k => solBoard(k)).join('')}
    <div class="u-tiles">${KL.filter(k => !isSol(k)).map(k => { const I = INFO.get(k.c), run = I?.units?.filter(u => !u.paused).length || 0, pz = I?.units?.filter(u => u.paused).length || 0, cp = PL.filter(p => p.c === k.c && p.kind === 'copy').length;
      return `<div class="u-tilew"><button class="u-tile" data-class="${k.c}"><span class="u-tk">${I?.class?.fach ? esc(I.class.fach) : 'Unterricht'}</span><b>${I?.class ? esc(I.class.name) : '…'}${I?.class?.fach ? ' ' + esc(I.class.fach) : ''}</b>
        <span class="help">${I?.teacher ? 'Lehrkraft ' + esc(I.teacher) : esc(k.v + ' ' + k.n)}</span>
        <span class="u-dots">${I?.error ? `<span class="u-err">⚠ ${esc(I.error)}</span>` : `${run ? `<span><i class="u-dot d-on"></i> ${run} läuft</span>` : ''}${pz ? `<span><i class="u-dot d-pause"></i> ${pz} pausiert</span>` : ''}${cp ? `<span><i class="u-dot d-copy"></i> ${cp}</span>` : ''}${I?.exam ? '<span>🔒 Prüfung</span>' : ''}${NOTE.get(k.c) ? '<span>✓ Neu</span>' : ''}`}</span></button>${tileLinks(k.c)}</div>`; }).join('')}</div>
    ${jAllBtn()}${KL.length ? '<button class="btn alt u-scan" data-scan>▦ Neuer Unterricht: QR-Code scannen</button>' : ''}`;
  const ps = home.querySelector('[data-postslot]'); if (ps) { postDraw(); ps.replaceWith(postEl); }
  zoomLabel();
}
/* In Safari (nicht als Symbol): großer Hinweis „Jetzt auf den Home-Bildschirm“ – das Symbol hat eigenen Speicher, Kopplung und ByCS-Sitzung ziehen über MOVE mit */
const SHARE_I = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v12M7.5 7.5 12 3l4.5 4.5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><path d="M8 10H6a1 1 0 0 0-1 1v9a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-9a1 1 0 0 0-1-1h-2" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';
const ADD_I = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="4" width="16" height="16" rx="3" fill="none" stroke="currentColor" stroke-width="2"/><path d="M12 8.5v7M8.5 12h7" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';
const PLAY_I = '<img src="app/pf-icon.svg?v=2" alt="" style="width:100%;height:100%;display:block">'; // Symbol der App pathfinder
const MOVED_HINT = all => `<section class="u-inst u-moved" aria-label="pathfinder auf dem Home-Bildschirm"><div class="u-inst-h"><b>${all ? 'Dein Unterricht ist' : 'Ein Teil deines Unterrichts ist'} im Symbol „pathfinder“ auf deinem Home-Bildschirm.</b></div>
  <p>Öffne pathfinder bitte dort – auch für neue Kurse. Hier in Safari ${all ? 'bleibt pathfinder leer' : 'fehlt dieser Teil'}.</p>
  <p class="help">Symbol gelöscht? Dann bitte deine Lehrkraft um einen neuen QR-Code.</p></section>`;
let STFLOW = false; // Kärtchen-Ablauf läuft (Coaching-Tag, auch geteilte iPads 5–7): kein Hinweis „auf den Home-Bildschirm“
let HASICON = false; // in Safari: das Symbol „pathfinder“ gibt es schon (zweiter Zugang über ByCS) – kein Hinweis „auf den Home-Bildschirm“
const INSTALL_ON = () => !standalone && !DEMO && !TEST && !STFLOW && !LEIH && !HASICON;
const INSTALL = () => !INSTALL_ON() ? '' : `<section class="u-inst" aria-label="pathfinder auf den Home-Bildschirm legen">
  <div class="u-inst-h">Jetzt ist der richtige Moment: <b>Lege pathfinder auf deinen Home-Bildschirm.</b></div>
  <ol class="u-inst-s">
    <li><span class="u-inst-i">${SHARE_I}</span><span>Tippe in Safari auf <b>Teilen</b><small>oben neben der Adresszeile – je nach Ansicht hinter „…“</small></span></li>
    <li><span class="u-inst-i">${ADD_I}</span><span>Wähle <b>„Zum Home-Bildschirm“</b> und tippe auf <b>Hinzufügen</b></span></li>
    <li><span class="u-inst-i">${PLAY_I}</span><span>Öffne pathfinder ab jetzt nur noch über das neue Symbol <b>pathfinder</b><small>${KL.length ? 'Deine Kopplung wird dabei übernommen (innerhalb einer Stunde).' : INBOX_OK ? 'Dort erscheinen deine Kurse von selbst, sobald sich deine Lehrkraft bei probe anmeldet.' : 'Dort scannst du dann den QR-Code deiner Lehrkraft.'}</small></span></li>
  </ol></section>`;
function drawClass(k, msg = '') {
  const I = INFO.get(k.c) || {}, run = I.units || [], ended = I.ended || [], P = PL.filter(p => p.c === k.c).sort((a, b) => b.updated - a.updated);
  const apps = [...APPD.entries()].filter(([key]) => key.startsWith(k.c + ':')).map(([, a]) => a);
  home.innerHTML = `<button class="u-back" data-home>‹ Home</button>${LEIH_OUT()}${msg}${INSTALL()}
    <h1>${I.class ? esc(I.class.name) + (I.class.fach ? ' · ' + esc(I.class.fach) : '') : 'Unterricht'}</h1>
    <div class="help">${esc(k.v)} ${esc(k.n)}${I.teacher ? ` · Lehrkraft ${esc(I.teacher)}` : ''}</div>${tileLinks(k.c, true)}
    ${NOTE.get(k.c) ? `<div class="u-hint">${NOTE.get(k.c)}</div>` : ''}${LEIH && I.noname && I.indiv ? `<div class="u-hint" role="status">${esc(NONAME)}</div>` : ''}
    ${I.error ? `<p class="u-err">${esc(I.error)}</p>${I.gone ? `<button class="btn alt" data-forget="${k.c}">Kopplung entfernen</button>` : ''}` : ''}
    <div class="u-cl"><h2>Jetzt im Unterricht</h2>
      ${I.units ? (run.length ? run.map(u => `<button class="u-un${u.paused ? ' u-paused' : ''}" data-open="${k.c}:${u.id}:live"><span class="u-st">${u.paused ? '<i class="u-dot d-pause"></i>' : '<i class="u-dot d-on"></i>'}</span><span class="u-ic">${ICON[u.form] || '📘'}</span><b>${esc(u.title || 'Lernpfad')}</b>${u.paused ? '<span class="help">pausiert</span>' : ''}${u.end_at && !u.submitted ? `<span class="help u-due">${dueTxt(u.end_at)}</span>` : ''}${u.submitted ? '<span class="ok">✓ abgegeben</span>' : ''}</button>`).join('') : '<p class="help">Gerade ist nichts gestartet.</p>') : '<p class="help">wird geladen …</p>'}</div>
    ${I.exam ? '<div class="u-cl"><h2>Apps</h2><p class="help">🔒 Während einer Prüfung in diesem Unterricht sind die Apps und deine Projekte gesperrt.</p></div>'
      : apps.length ? `<div class="u-cl"><h2>Apps</h2><div class="u-apps">${apps.map(a => `<button class="u-app" data-newp="${k.c}:${esc(a.id)}"><span class="u-ai">${esc(a.icon || '🧩')}</span><b>${esc(a.name)}</b><span class="help">＋ neues Projekt</span></button>`).join('')}</div></div>` : ''}
    ${P.length ? `<div class="u-cl"><h2>Meine Projekte</h2>${P.map(p => projRow(k, I, p)).join('')}<p class="help">☁ Projekte aus JPad, QPad, FlowPad, HyperPad und wEOS werden verschlüsselt gesichert und sind auf allen deinen Geräten da. Alles andere liegt nur auf diesem iPad. Mit 📤 schickst du ein Projekt an deine Lehrkraft.</p></div>` : ''}
    ${ended.length ? `<div class="u-cl"><details class="u-endd" data-endd="${k.c}"${ENDOPEN.has(k.c) ? ' open' : ''}><summary><h2>Beendet <span class="u-endn">${ended.length}</span></h2></summary>${ended.slice(0, 6).map(u => endedBtn(k, u)).join('')}
      ${ended.length > 6 ? `<details class="u-old"><summary>Ältere (${ended.length - 6})</summary>${ended.slice(6).map(u => endedBtn(k, u)).join('')}</details>` : ''}</details></div>` : ''}
    ${I.wish?.on && !I.exam ? `<div class="u-cl u-wishrow"><button class="u-wish" data-wish="${k.c}">${ic('shield')} Mit wem klappt es nicht?${I.wish.at ? `<span class="help">${I.wish.seen ? 'gemeldet · deine Lehrkraft hat es gesehen' : 'gemeldet'}</span>` : '<span class="help">nur für deine Lehrkraft</span>'}</button></div>` : ''}
    ${jAllBtn()}${LEGEND}`;
}
/** geplantes Ende einer Einheit: „endet heute 23:59“, „endet morgen 12:00“ oder „noch 5 Tage“ */
function dueTxt(t) {
  const d = new Date(t * 1000), now = new Date(), day = x => new Date(x.getFullYear(), x.getMonth(), x.getDate()) / 864e5, n = Math.round(day(d) - day(now));
  const hm = d.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
  return n <= 0 ? `endet heute ${hm}` : n === 1 ? `endet morgen ${hm}` : `noch ${n} Tage`;
}
/* „Beendet“ ist zugeklappt; aufgeklappt bleibt es bis zum Neuladen (das regelmäßige Neuzeichnen soll es nicht wieder schließen) */
const ENDOPEN = new Set();
home.addEventListener('toggle', ev => { const d = ev.target; if (d?.dataset?.endd) { const c = +d.dataset.endd; if (d.open) ENDOPEN.add(c); else ENDOPEN.delete(c); } }, true);
const endedBtn = (k, u) => `<button class="u-un u-ended" data-open="${k.c}:${u.id}:ro"><span class="u-st"><i class="u-dot d-end"></i></span><span class="u-ic">${ICON[u.form] || '📘'}</span><b>${esc(u.title || 'Lernpfad')}</b><span class="help">beendet ${new Date(u.ended * 1000).toLocaleDateString('de-DE')}</span></button>${u.form === 'lernpfad' || u.form === 'challenge' || u.form === 'papp' ? `<button class="u-mappe" data-mappe="${k.c}:${u.id}" title="Fahrplan, deine Notizen, Rechenwege und Nachweis als ein PDF – entsteht nur auf diesem iPad">${ic('file')} Mappe (PDF)</button>` : ''}`;
/** neueste Anfrage zu einem Projekt und was sie bedeutet */
function shareOf(I, p) { return (I.shares || []).filter(s => s.local_id === p.id && s.status !== 'ersetzt').sort((a, b) => b.id - a.id)[0] || null; }
function projRow(k, I, p) {
  const s = shareOf(I, p), changed = s && s.hash !== p.hash, cm = s ? REPLY.get(+s.id) || [] : [], lock = I.exam && p.kind !== 'copy';
  const what = p.kind === 'copy' ? '🟡' : esc(APPD.get(`${k.c}:${p.app}`)?.icon || (p.app === 'jpad' ? '☕' : '🧩'));
  const st = !s ? (p.kind === 'copy' ? 'private Kopie – deine Lehrkraft sieht Änderungen nicht' : projSt(p))
    : s.status === 'offen' ? `⏳ ${p.kind === 'copy' ? 'an die Lehrkraft geschickt' : 'mit der Lehrkraft geteilt'}${changed ? ' · seitdem geändert' : ''}`
    : s.status === 'uebernommen' ? '✓ Lehrkraft hat eine frühere Fassung übernommen'
    : s.status === 'abgelehnt' ? '✗ Lehrkraft hat abgelehnt' : `👁 Lehrkraft hat es angesehen${changed ? ' · seitdem geändert' : ''}`;
  return `<div class="u-pr"><button class="u-un" data-p="${esc(p.id)}"${lock ? ' disabled' : ''}><span class="u-st">${what}</span><b>${esc(p.title)}</b><span class="help">${esc(st)}</span></button>
    <span class="u-pb"><button class="alt" data-psend="${esc(p.id)}" title="${p.kind === 'copy' ? 'An Lehrkraft schicken (bitte übernehmen)' : 'Mit Lehrkraft teilen'}"${lock || (s && !changed && s.status === 'offen') ? ' disabled' : ''}>📤</button><button class="alt" data-pdel="${esc(p.id)}" title="Löschen">🗑</button></span>
    ${cm.length ? `<div class="u-cm">${cm.map(c => `<div>💬 ${esc(c.t)}</div>`).join('')}</div>` : ''}</div>`;
}
/* ---------- Alle meine JPad-Projekte: Code aus allen JPad-Einheiten (laufend, beendet bis 300 Tage) und eigene Projekte, alle Kurse ----------
   Nur eine Ansicht auf Vorhandenes: Stände kommen vom Gerät oder (verschlüsselt, Kursschlüssel) per ut_mine, Lernpfade erst beim Öffnen. */
const isJProj = p => (p.kind === 'copy' && p.form === 'jpad') || (p.kind === 'own' && (p.app === 'jpad' || APPD.get(`${p.c}:${p.app}`)?.kind === 'jpad'));
function jEntries() {
  const E = [];
  for (const k of KL) {
    if (isSol(k)) continue; const I = INFO.get(k.c); if (!I || I.error) continue;
    const cn = I.class ? I.class.name + (I.class.fach ? ' · ' + I.class.fach : '') : 'Unterricht';
    for (const u of I.units || []) if (u.form === 'jpad') E.push({ id: `u${k.c}:${u.id}`, k, I, cn, u, live: !u.paused, title: u.title || 'JPad', at: (u.started || u.created || 0) * 1000 || Date.now() });
    for (const u of I.ended || []) if (u.form === 'jpad') E.push({ id: `u${k.c}:${u.id}`, k, I, cn, u, ended: true, title: u.title || 'JPad', at: u.ended * 1000 });
    for (const p of PL) if (p.c === k.c && isJProj(p)) E.push({ id: 'p' + p.id, k, I, cn, p, title: p.title || 'Projekt', at: p.updated || p.created || 0 });
  }
  return E;
}
const jAllBtn = () => !VIEW.j && jEntries().length ? `<button class="btn alt u-jallb" data-jall>${ic('jpad')} Alle meine JPad-Projekte</button>` : '';
let JE = [], JSIG = '';
function drawJAll(msg = '') {
  JE = jEntries(); const sig = JE.map(e => e.id + (e.ended ? 'e' : '') + (e.p?.updated || '')).join('|') + msg;
  if (home.dataset.v === 'j' && sig === JSIG) return; // regelmäßiges Neuzeichnen: Suche und Scrollen bleiben
  JSIG = sig; const q = home.querySelector('[data-jq]')?.value || '';
  const G = new Map(); for (const e of JE) { if (!G.has(e.k.c)) G.set(e.k.c, []); G.get(e.k.c).push(e); }
  const row = e => {
    const lock = !!e.I.exam, st = e.p ? (e.p.kind === 'copy' ? 'private Kopie – nur auf diesem iPad' : projSt(e.p)) : e.ended ? 'beendet ' + new Date(e.at).toLocaleDateString('de-DE') : e.live ? 'läuft gerade' : 'pausiert';
    const dot = e.p ? `<span class="u-st">${ic(e.p.kind === 'copy' ? 'copy' : 'folder')}</span>` : `<span class="u-st"><i class="u-dot ${e.ended ? 'd-end' : e.live ? 'd-on' : 'd-pause'}"></i></span>`;
    return `<div class="u-pr u-jr" data-q="${esc((e.title + ' ' + e.cn).toLowerCase())}"><button class="u-un" data-jopen="${esc(e.id)}"${lock ? ' disabled' : ''}>${dot}<b>${esc(e.title)}</b><span class="help">${esc(lock ? 'gesperrt – in diesem Kurs läuft eine Prüfung' : st)}</span></button>
      <span class="u-pb">${e.u ? `<button class="alt" data-jgo="${esc(e.id)}" title="Als eigenes Projekt weiterarbeiten" aria-label="Als eigenes Projekt weiterarbeiten"${lock ? ' disabled' : ''}>${ic('edit')}</button>` : ''}<button class="alt" data-jdl="${esc(e.id)}" title="Herunterladen" aria-label="Herunterladen"${lock ? ' disabled' : ''}>${ic('download')}</button></span></div>`;
  };
  home.dataset.v = 'j';
  home.innerHTML = `<button class="u-back" data-home>‹ Zurück</button>${LEIH_OUT()}${msg}<h1>Alle meine JPad-Projekte</h1>
    <p class="help">Dein Code aus allen JPad-Einheiten und deine eigenen JPad-Projekte – aus allen Kursen. Antippen zum Ansehen; mit ${ic('edit')} arbeitest du als eigenes Projekt weiter (wird gesichert), mit ${ic('download')} lädst du die Projektdatei für JPad herunter.</p>
    <div class="u-jtools"><label class="u-jq">${ic('search')}<input type="search" data-jq placeholder="Suchen …" value="${esc(q)}" aria-label="Projekte durchsuchen"></label><button class="btn alt" data-jzip>${ic('download')} Alle herunterladen (ZIP)</button></div>
    ${[...G.values()].map(L => `<div class="u-cl" data-jg><h2>${esc(L[0].cn)}</h2>${L.sort((a, b) => b.at - a.at).map(row).join('')}</div>`).join('') || '<p class="help">Noch keine JPad-Projekte.</p>'}
    <p class="help" data-jnone hidden>Nichts gefunden.</p>`;
  const inp = home.querySelector('[data-jq]'); inp.oninput = jFilter; if (q) jFilter();
}
function jFilter() {
  const q = (home.querySelector('[data-jq]')?.value || '').trim().toLowerCase(); let n = 0;
  for (const g of home.querySelectorAll('[data-jg]')) { let m = 0; for (const r of g.querySelectorAll('.u-jr')) { const ok = !q || r.dataset.q.includes(q); r.hidden = !ok; if (ok) m++; } g.hidden = !m; n += m; }
  const no = home.querySelector('[data-jnone]'); if (no) no.hidden = n > 0;
}
/** Dateien eines Eintrags: eigener Stand vom Gerät oder (ohne Hinweis) vom Server; Lernpfad nur, wenn net oder schon auf dem Gerät */
async function jProject(e, net) {
  if (e.p) { const p = (await allP()).find(x => x.id === e.p.id) || e.p; return projectOf(p.title, p.data?.files || [], null); }
  const key = `${e.k.c}:${e.u.id}`, U = (await getU(key).catch(() => null)) || await restoreU(e.k, e.u.id, key, undefined, true);
  if (!U?.files?.length) return null;
  let doc = null; try { const D = await docOf(e.k, e.u, net); if (D) doc = D.doc || await K.openExamDoc(e.k.k, D.enc); } catch (er) { }
  return projectOf(e.title, U.files, doc);
}
function dlBlob(blob, name) { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); }
const jName = t => String(t || 'Projekt').replace(/[^\wÄÖÜäöüß -]+/g, '').trim().replace(/\s+/g, '-').slice(0, 60) || 'Projekt';
async function jClick(ev) {
  const b = ev.target.closest('[data-jall],[data-jopen],[data-jdl],[data-jgo],[data-jzip]'); if (!b) return false;
  const D = b.dataset, e = JE.find(x => x.id === (D.jopen || D.jdl || D.jgo));
  if (D.jall != null) { VIEW.j = true; history.pushState({ c: VIEW.c, j: 1 }, '', here()); drawHome(); scrollTo(0, 0); return true; }
  if (D.jopen && e) { if (e.p) openProject(e.p.id); else openUnit(e.k.c, e.u.id, e.ended ? 'ro' : 'live'); return true; }
  if (D.jdl && e) {
    b.disabled = true; try { const p = await jProject(e, true); if (!p) { alert('Zu dieser Einheit gibt es noch keinen eigenen Code.'); return true; } saveFile(p); }
    catch (er) { alert(er.offline ? 'Keine Verbindung – bitte später noch einmal.' : 'Herunterladen hat nicht geklappt.'); } finally { b.disabled = false; }
    return true;
  }
  if (D.jgo && e) {
    const a = [...APPD.entries()].find(([x, v]) => x.startsWith(e.k.c + ':') && v.kind === 'jpad')?.[1];
    if (!a) { alert('In diesem Kurs hat deine Lehrkraft JPad gerade nicht freigegeben. Du kannst das Projekt herunterladen oder beim Ansehen eine private Kopie anlegen.'); return true; }
    const p0 = await jProject(e, false).catch(() => null); if (!p0) { alert('Zu dieser Einheit gibt es noch keinen eigenen Code.'); return true; }
    const p = { id: 'p' + rid(), c: e.k.c, kind: 'own', app: a.id, title: String(e.title).slice(0, 80), data: { files: p0.files }, created: Date.now() };
    await saveP(p); openProject(p.id); return true;
  }
  if (D.jzip != null) {
    const L = JE.filter(x => !x.I.exam); if (!L.length) return true;
    const old = b.innerHTML; b.disabled = true; const F = [], seen = new Set(); let i = 0, miss = 0;
    try {
      for (const x of L) {
        b.textContent = `Wird gepackt … ${++i}/${L.length}`;
        const p = await jProject(x, false).catch(er => { if (er?.offline) throw er; return null; }); if (!p) { miss++; continue; }
        let n = `JPad-Projekte/${jName(x.cn)}/${jName(x.title)}`, m = n, j = 2; while (seen.has(m)) m = `${n}-${j++}`; seen.add(m);
        F.push({ name: m + '.json', data: JSON.stringify({ name: p.name, modules: (p.files || []).map((f, ix) => ({ name: String(f.name).replace(/\.java$/, '') + '.java', text: f.text || '', id: ix, isFolder: false })), ...(p.lernpfadHtml ? { lernpfadHtml: p.lernpfadHtml } : {}), ...(p.spritesheetBase64 ? { spritesheetBase64: p.spritesheetBase64 } : {}) }) });
      }
      if (!F.length) { alert('Es gibt noch keinen eigenen Code zum Herunterladen.'); return true; }
      const { zipBlob } = await import('./zip.js'); dlBlob(zipBlob(F), `JPad-Projekte-${new Date().toISOString().slice(0, 10)}.zip`);
      if (miss) alert(`${F.length} Projekte heruntergeladen. ${miss === 1 ? 'Eine Einheit hat' : miss + ' Einheiten haben'} noch keinen eigenen Code.`);
    } catch (er) { alert(er?.offline ? 'Keine Verbindung – bitte später noch einmal.' : 'Herunterladen hat nicht geklappt.'); }
    finally { b.disabled = false; b.innerHTML = old; }
    return true;
  }
  return true;
}
async function pollAll(again = false) {
  PL = await allP().catch(() => []);
  const res = await Promise.all((await allK()).map(k => pollOne(k, again))); // alle Kurse gleichzeitig
  if (res.includes(true) && !again) return pollAll(true);
}
async function pollOne(k, again) {
    try {
      if (!ALOAD.has(k.c)) { ALOAD.add(k.c); for (const a of await allA().catch(() => [])) if (a.id.startsWith(k.c + ':') && !APPD.has(a.id)) try { APPD.set(a.id, { ...(await K.openExamDoc(k.k, a.enc)), id: a.app, v: a.v }); } catch (er) { } }
      const { have, have_v } = await haveOf(k.c); // korrigiert die Lehrkraft eine Einheit, kommt die neue Fassung
      const haveApps = [...APPD.entries()].filter(([x]) => x.startsWith(k.c + ':')).map(([, a]) => `${a.id}:${a.v}`);
      const have_b = Object.fromEntries([...BOARD.entries()].filter(([x]) => x.startsWith(k.c + ':')).map(([x, b]) => [x.split(':')[1], b.v]));
      const r = await api('ut_poll', { token: k.token, lazy: 1, have, have_v, have_b, have_apps: haveApps });
      const listed = new Set();
      for (const u of [...r.units, ...(r.ended || [])]) { listed.add(`${k.c}:${u.id}`); if (u.doc_enc) { await saveDoc(`${k.c}:${u.id}`, u.doc_enc, u.doc_v || 0); delete u.doc_enc; } if (u.board_enc) BOARD.set(`${k.c}:${u.id}`, { v: u.board_v, enc: u.board_enc }); }
      for (const key of [...(await dver()).keys()]) if (key.startsWith(k.c + ':') && !listed.has(key)) await dropDoc(key); // Einheit nicht mehr in der Liste: Lernpfad vom Gerät nehmen
      // freigegebene Apps (mit dem Klassenschlüssel verschlüsselt); bei laufender Prüfung liefert der Server keine
      const ids = new Set((r.capps || []).map(a => a.id));
      for (const key of [...APPD.keys()]) if (key.startsWith(k.c + ':') && !ids.has(key.split(':')[1])) { APPD.delete(key); await delA(key).catch(() => { }); }
      for (const a of r.capps || []) if (a.doc_enc) try { APPD.set(`${k.c}:${a.id}`, { ...(await K.openExamDoc(k.k, a.doc_enc)), id: a.id, v: a.v }); await putA({ id: `${k.c}:${a.id}`, app: a.id, v: a.v, enc: a.doc_enc }).catch(() => { }); } catch (er) { }
      for (const s of r.shares || []) if (s.reply_enc && !REPLY.has(+s.id)) try { REPLY.set(+s.id, (await K.openExamDoc(k.k, s.reply_enc)).list || []); } catch (er) { }
      for (const t of r.sol || []) { const key = `${k.c}:${t.id}:${t.updated}`; if (!SOLD.has(key)) try { SOLD.set(key, await K.openExamDoc(k.k, t.data_enc)); } catch (er) { SOLD.set(key, { t: '(nicht lesbar)' }); } }
      if (r.sol) r.skew = (r.now || 0) * 1000 - Date.now(); // Uhr des iPads kann abweichen: Fälligkeit nach der Serverzeit
      if (r.pp) PPD.set(k.c, await PP.decrypt(K, k.k, r.pp.entries, r.pp.exams)); // Prüfungsplan der Klasse
      LINKS.common = r.links || LINKS.common; // Cloud-Speicher der Schule (für alle gleich), Name der Lernplattform
      if (r.class?.link_enc) { if (LINKS.enc.get(k.c) !== r.class.link_enc) try { const u = (await K.openExamDoc(k.k, r.class.link_enc)).url; if (/^https:\/\//i.test(u || '')) LINKS.course.set(k.c, u); LINKS.enc.set(k.c, r.class.link_enc); } catch (er) { } }
      else { LINKS.course.delete(k.c); LINKS.enc.delete(k.c); }
      await hideUnassigned(k, r);
      INFO.set(k.c, r);
      await mergeTaken(k, r);
    } catch (er) {
      if (er.moved && !standalone && !LEIH && !again && await relink(k)) return true;
      if (!er.offline) INFO.set(k.c, { error: er.message, gone: er.status === 401, moved: !!er.moved, units: [] });
    }
  return false;
}
/** Safari über ByCS, nachdem das Symbol „pathfinder“ die Kopplung übernommen hat: mit der ByCS-Sitzung einen eigenen, zweiten Zugang holen.
   Der Stand der Einheiten kommt vom Server (der neuere gewinnt); Notizblätter und eigene Projekte bleiben dort, wo sie angelegt wurden. */
async function relink(k) {
  const tok = await ltiTok(); if (!tok) return false;
  try { const r = await api('ut_relink', { token: k.token, lti: tok }); await putK({ ...k, token: r.token, at: Date.now() }); await putS({ id: 'hasicon', at: Date.now() }).catch(() => { }); HASICON = true;
    NOTE.set(k.c, '✓ Du kannst hier in Safari weiterarbeiten – deine Arbeit in den Einheiten und deine gesicherten Projekte sind auch hier. Notizblätter aus dem Symbol „pathfinder“ findest du nur dort.'); return true; }
  catch (er) { return false; }
}
/** Lehrkraft hat eine Kopie übernommen: ist sie seitdem unverändert, wird sie der eigene Stand der Einheit (grün bzw. rot), die Kopie verschwindet */
async function mergeTaken(k, r) {
  for (const s of r.shares || []) {
    if (s.kind !== 'copy' || s.status !== 'uebernommen') continue;
    const p = PL.find(x => x.id === s.local_id && x.c === k.c); if (!p || p.hash !== s.hash) continue;
    const key = `${k.c}:${p.unit}`, old = await getU(key).catch(() => null);
    await putU({ ...(old || {}), ...clone(p.data), id: key }); await delP(p.id); PL = PL.filter(x => x.id !== p.id);
    if (p.form !== 'jpad' && p.form !== 'papp' && p.form !== 'html') { const d = DOCS.get(key); if (d?.id) try { localStorage.removeItem('pathfinder.fortschritt.' + d.id); } catch (e) { } }
    NOTE.set(k.c, `✓ Deine Lehrkraft hat deine Kopie von „${esc(p.title.replace(/^Kopie: /, ''))}“ übernommen – sie ist jetzt dein Stand in der Einheit.`);
  }
}
home.onclick = async ev => {
  if (ev.target.closest('[data-leihout]')) { if (confirm('Fertig? Du wirst abgemeldet – deine Arbeit ist gespeichert.')) leihEnd('Du hast dich abgemeldet. Deine Arbeit ist gespeichert – beim nächsten Mal mit dem Tafel-QR-Code und demselben Namen geht es weiter.', 'fertig'); return; }
  if (ev.target.closest('[data-reload]')) { location.reload(); return; } // Neu laden (Web-App auf dem Home-Bildschirm hat keinen Knopf dafür)
  if (ev.target.closest('[data-style]')) { styleDialog(); return; }
  const zb = ev.target.closest('[data-zoom]'); if (zb) { zoomStep(+zb.dataset.zoom); return; }
  const so = ev.target.closest('[data-sol]'); if (so) { const [c, id] = so.dataset.sol.split(':'); solOpen(+c, +id); return; }
  const mp = ev.target.closest('[data-mappe]'); if (mp) { const [c, id] = mp.dataset.mappe.split(':'); mappeDialog(+c, +id, false); return; }
  if (await jClick(ev)) return;
  const t = ev.target.closest('[data-class],[data-home],[data-open],[data-forget],[data-p],[data-psend],[data-pdel],[data-newp],[data-scan]'); if (!t) return;
  const D = t.dataset;
  if (D.scan != null) { scan(); return; }
  if (D.class) { VIEW.c = +D.class; history.pushState({ c: VIEW.c }, '', here()); drawHome(); scrollTo(0, 0); return; }
  if (D.home != null) { history.back(); return; }
  if (D.forget && confirm('Diese Kopplung von diesem Gerät entfernen?')) { await delK(+D.forget); INFO.delete(+D.forget); VIEW.c = null; drawHome(); return; }
  if (D.open) { const [c, id, mode] = D.open.split(':'); openUnit(+c, +id, mode); return; }
  if (D.p) { openProject(D.p); return; }
  if (D.psend) { const p = PL.find(x => x.id === D.psend); if (p) sendProject(p); return; }
  if (D.pdel) { const p = PL.find(x => x.id === D.pdel); if (p && confirm(projOk(p) ? `„${p.title}“ löschen?\n\nDas Projekt wird auch aus der Sicherung gelöscht – auf allen deinen Geräten.` : `„${p.title}“ von diesem iPad löschen?${p.kind === 'copy' ? ' Dein Stand in der Einheit bleibt.' : ''}`)) { await delP(p.id); if (projOk(p)) await projGone(p).catch(() => { }); drawHome(); } return; }
  if (D.newp) { const [c, app] = D.newp.split(':'); newProject(+c, app); }
};
addEventListener('popstate', () => { if (cur || J || !$('#app').hidden) { location.reload(); return; } VIEW.c = history.state?.c ?? null; VIEW.j = !!history.state?.j; drawHome(); });
/** nach dem Neuladen (z. B. „Private Kopie“) gleich das Richtige öffnen bzw. in die Klasse zurück */
const goNext = x => { if (VIEW.j && x && x.p == null && x.u == null) x = { ...x, j: 1 }; try { sessionStorage.setItem('pfp-next', JSON.stringify(x)); } catch (e) { } location.hash = ''; location.reload(); };
const backHome = () => goNext({ c: VIEW.c ?? cur?.k?.c ?? J?.k?.c ?? null });

/* ---------- Einheit öffnen: live (grün), nur ansehen (rot) oder private Kopie (gelb) ---------- */
let cur = null, sendT = null, last = null, dirty = false, sending = false, subWanted = false, gen = 0; // gen: zählt Änderungen (eine während des Sendens bleibt „dirty“); subWanted: Abgabe gewünscht – geht nie verloren, auch wenn gerade gespeichert wird
/* Individuelle Challenge (z. B. „Verbesserung der 2. Schulaufgabe“): Die Zuteilung „Kennung → Stationen“ steht verschlüsselt im Lernpfad
   (doc.assign, Klassenschlüssel) – der Server kennt sie nicht. pathfinder zeigt die Challenge nur, wenn ihm Stationen zugeteilt sind, und dann nur diese. */
async function hideUnassigned(k, r) {
  r.indiv = false; // gibt es hier gerade eine individuelle Challenge (egal für wen)?
  const keep = async u => {
    if (u.form !== 'challenge') return true; const D = await docOf(k, u, false).catch(() => null); if (!D) return true;
    try { if (!D.doc) { D.doc = await K.openExamDoc(k.k, D.enc); D.id = D.doc.id; } } catch (er) { return true; }
    if (D.doc.assign && !u.ended && !u.paused) r.indiv = true;
    return !D.doc.assign || !!(D.doc.assign[r.me] || []).length;
  };
  for (const f of ['units', 'ended']) if (Array.isArray(r[f])) { const ok = await Promise.all(r[f].map(keep)); r[f] = r[f].filter((_, i) => ok[i]); }
}
/* Leih-iPads: nach der Anmeldung geht gleich die Einheit der Lernzeit auf – eine offene individuelle Challenge steht deshalb auch in der Kopfleiste.
   Wer noch nicht auf der Namensliste steht, bekommt keine Zuteilung: Hinweis, der Lehrkraft Bescheid zu sagen (nur wenn gerade eine Challenge läuft). */
const NONAME = 'Dein Name steht noch nicht auf der Kursliste. Sag deiner Lehrkraft Bescheid, damit du alle deine Aufgaben siehst.';
let nonameShown = false;
async function leihInUnit(o, r) {
  const b = $('#sbCh'); if (!LEIH || !b || !cur) return; let ch = null, indiv = false;
  for (const u of r.units || []) {
    if (u.form !== 'challenge' || u.paused) continue; const key = `${o.k.c}:${u.id}`;
    if (u.doc_enc && DOCS.get(key)?.v !== (u.doc_v || 0)) await saveDoc(key, u.doc_enc, u.doc_v || 0);
    const D = await docOf(o.k, u, false).catch(() => null); if (!D) continue; try { if (!D.doc) { D.doc = await K.openExamDoc(o.k.k, D.enc); D.id = D.doc.id; } } catch (er) { continue; }
    if (!D.doc.assign) continue; indiv = true; if (u.id !== o.u.id && !u.submitted && (D.doc.assign[r.me] || []).length) ch = ch || u;
  }
  const neu = ch && b.hidden; b.hidden = !ch; b.dataset.u = ch ? `${o.k.c}:${ch.id}` : '';
  if (neu) { b.innerHTML = `${ic('bolt')}<span class="t"> Deine Challenge</span>`; b.title = `„${ch.title}“ öffnen – dein Stand hier bleibt gespeichert`; }
  if (r.noname && indiv && !nonameShown) { nonameShown = true; lzNote(esc(NONAME), 15000); }
}
function mineOnly(doc, me) {
  if (!doc?.assign) return doc; const mine = new Set(doc.assign[me] || []);
  return { ...doc, stations: (doc.stations || []).filter(s => mine.has(s.id)) };
}
async function unitCtx(c, id) {
  const k = KL.find(x => x.c === c), I = INFO.get(c), u = I?.units?.find(x => x.id === id) || I?.ended?.find(x => x.id === id);
  if (!k || !u) return null;
  let D = null; try { D = await docOf(k, u); } catch (er) { alert(er.offline ? 'Diese Einheit ist noch nicht auf deinem iPad. Verbinde dich mit dem Internet und versuche es noch einmal.' : (er.message || 'Die Einheit lässt sich gerade nicht laden.')); return null; }
  if (!D) return null;
  try { if (!D.doc) { D.doc = await K.openExamDoc(k.k, D.enc); D.id = D.doc.id; } } catch (er) { alert('Die Einheit lässt sich mit deiner Kopplung nicht öffnen. Bitte deine Lehrkraft um einen neuen QR-Code.'); return null; }
  return { k, I, u, doc: mineOnly(D.doc, I.me) };
}
/** Stand vom Server: ohne eigenen Stand auf diesem iPad (Symbol gelöscht, neu gekoppelt, Leih-iPad) die Sicherung; mit since nur, wenn ein anderer
   Zugang derselben Person (Symbol und Safari, anderes Leih-iPad) später gesichert hat. Freitext-Antworten kommen getrennt (mine_hand). */
async function restoreU(k, uid, key, since, quiet = false) {
  try {
    const r = await api('ut_mine', { token: k.token, unit: uid, ...(since != null ? { since } : {}) }); if (!r.mine_enc) return null;
    const x = { ...(await K.openExamDoc(k.k, r.mine_enc)), id: key }; delete x.at; if (!x.prog && !x.app && !x.files) return null;
    if (r.mine_hand && x.prog) try { const h = await K.openExamDoc(k.k, r.mine_hand); if (h?.ans) x.prog = { ...x.prog, ans: h.ans }; } catch (er) { }
    await putU(x); if (r.mine_at) await putS({ id: 'srv:' + key, t: r.mine_at }).catch(() => { });
    if (quiet) return x;
    const n = document.createElement('div'); n.className = 'u-updnote'; n.textContent = since != null ? '✓ Neuerer Stand von deinem anderen Zugang geladen.' : '✓ Dein Stand wurde wiederhergestellt.'; document.body.appendChild(n); setTimeout(() => n.remove(), 5000);
    return x;
  } catch (er) { return null; }
}
/** eigener Stand einer Einheit: der auf diesem iPad – oder ein neuerer vom Server */
async function freshU(k, uid, key) {
  const loc = await getU(key).catch(() => null); if (!loc) return restoreU(k, uid, key);
  const since = (await getS('srv:' + key).catch(() => null))?.t || 0;
  return (await restoreU(k, uid, key, since)) || loc;
}
const srvMark = (key, r) => r?.saved ? putS({ id: 'srv:' + key, t: r.saved }).catch(() => { }) : null; // Zeitpunkt der eigenen Sicherung auf dem Server
const mineEnc = (k, x) => K.sealExamDoc(k.k, { ...(x || {}), at: Date.now() }).catch(() => undefined); // Sicherung für das Gerät selbst
async function openUnit(c, id, mode = 'live') {
  const x = await unitCtx(c, id); if (!x) return; const { k, I, u, doc } = x;
  const ru = I.units.find(y => y.id === id); PAUSED = mode === 'live' && !!ru?.paused; // pausiert: nur ansehen, weiter geht es, wenn die Lehrkraft fortsetzt
  if (mode === 'live' && (!ru || ru.paused)) mode = 'ro';
  if (PAUSED) pauseWatch(k, id);
  if (u.form === 'jpad') return mode === 'live' ? openJPad(k, u, doc, I) : openEnded(k, u, doc, I);
  if (u.form === 'board') return openBoard({ k, u, doc, mode });
  const key = `${c}:${id}`, U = mode === 'live' ? await freshU(k, id, key) : (await getU(key).catch(() => null)) || await restoreU(k, id, key);
  if (u.form === 'papp' || u.form === 'html') return openPapp({ k, I, u, doc, mode, data: U || {}, key });
  openLp({ k, I, u, doc, mode, data: U || {}, key });
}
/** Kopfleiste für Lernpfad und Lernpfad + App */
function bar(title, mode, extra = '') {
  clearInterval(homeT); home.hidden = true; $('#app').hidden = false; $('#sbar').hidden = false;
  const m = mode === 'ro' && PAUSED ? 'pause' : mode;
  $('#sbT').textContent = title; $('#sbSt').innerHTML = { live: '<i class="u-dot d-on"></i>', ro: '<i class="u-dot d-end"></i> nur ansehen', pause: '<i class="u-dot d-pause"></i> pausiert', copy: '<i class="u-dot d-copy"></i> private Kopie', own: '' }[m] || '';
  $('#sbSt').title = { live: 'läuft – deine Lehrkraft sieht deinen Stand', ro: 'beendet – nur ansehen', pause: 'pausiert – nur ansehen, weiter geht es, wenn deine Lehrkraft fortsetzt', copy: 'deine Lehrkraft sieht deine Änderungen nicht' }[m] || '';
  $('#sbX').innerHTML = extra; $('#sbSub').hidden = mode !== 'live'; if ($('#sbHelp')) $('#sbHelp').hidden = true; if ($('#sbTeam')) $('#sbTeam').hidden = true; if ($('#sbCh')) $('#sbCh').hidden = true; toolsUpd(); // „Hilfe“ (Lernzeit) zeigt liveCheck wieder
  history.pushState({ u: 1 }, '', here());
}
$('#sbX').onclick = ev => { const b = ev.target.closest('[data-x]'); if (b) X[b.dataset.x]?.(); };
const X = {}; // Aktionen der Kopfleiste (je nach Ansicht belegt)
/** Daten der Ansicht: live → an die Lehrkraft (gebündelt) und ins Gerät; Kopie → nur ins Gerät */
function sink(o) {
  return data => {
    if (o.mode === 'live') { leihTouch(); if (data?.sum && typeof data.sum.pct === 'number') { MYP = data.sum.pct; drawP(); subHint(data.sum); } last = data; dirty = true; gen++; putU({ ...clone(data), id: o.key }).catch(() => { }); clearTimeout(sendT); sendT = setTimeout(() => send(false), WATCH ? 800 : 3000); label('…'); }
    else if (o.mode === 'copy') { o.p.data = clone(data); saveP(o.p).catch(() => { }); label('✓ auf dem iPad'); }
  };
}
function actions(o) {
  X.copy = () => makeCopy(o);
  X.send = () => sendProject(o.p);
  return o.mode === 'ro' && !PAUSED ? '<button data-x="copy" title="Eigene Kopie zum Weiterarbeiten – deine Lehrkraft sieht sie nicht, du kannst sie ihr aber schicken">✎<span class="t"> Private Kopie</span></button>'
    : o.mode === 'copy' ? `<button data-x="send" title="${o.p.kind === 'copy' ? 'Deine Lehrkraft bitten, diese Kopie zu übernehmen' : 'Mit Lehrkraft teilen'}">📤<span class="t"> ${o.p.kind === 'copy' ? 'An Lehrkraft schicken' : 'Mit Lehrkraft teilen'}</span></button>` : '';
}
/* Lebenszeichen alle 8 s: merkt, wenn die Lehrkraft die Einheit beendet, zuschaut (Hinweis, schneller senden) oder kommentiert */
let WATCH = false, PF = null, CM = { cupd: null, list: [], key: '' }, MYP = null, STATS = null;
/** Leiste in der Kopfleiste: eigener Fortschritt, Strich für den Ø der Klasse, goldener Strich für den/die Beste (anonym, ab 3 Personen) */
function drawP(el = $('#sbP')) {
  if (!el) return; if (MYP == null) { el.hidden = true; return; } el.hidden = false;
  el.querySelector('i').style.width = MYP + '%';
  const [a, b] = el.querySelectorAll('b'); a.hidden = b.hidden = !STATS;
  if (STATS) { a.style.left = STATS.avg + '%'; b.style.left = STATS.max + '%'; }
  el.querySelector('.sb-pt').innerHTML = `${MYP} %${STATS ? `<span class="x"> · <i>Ø ${STATS.avg} %</i> · <b>🏆 ${STATS.max} %</b></span>` : ''}`;
  el.title = `Dein Fortschritt: ${MYP} %${STATS ? ` · Durchschnitt aller: ${STATS.avg} % · am weitesten: ${STATS.max} % (anonym)` : ''}`;
}
function liveCheck(o) {
  if (o.mode !== 'live') return;
  cur = { k: o.k, u: o.u, pub: o.u.pub || o.I.pub_key, mode: o.mode }; subWanted = false; CM.key = 'pfp.kommentar.gelesen.' + o.k.c + ':' + o.u.id; demoNote(CM.key); // SOL-Einheit: Stand für die Lehrkraft, die den Auftrag gestellt hat
  setWatch(!!o.I.watch); if (o.u.edit) applyCm(o.k, o.u.edit); if (o.u.anns) annShow(o.k, o.u.anns); lzUpd(o.k, o.I.lz || null, o.I.now, o.I); leihInUnit(o, o.I);
  STATS = o.u.stats || null; if (MYP == null) MYP = typeof o.data?.sum?.pct === 'number' ? o.data.sum.pct : 0; drawP();
  setInterval(async () => {
    if (document.visibilityState !== 'visible' || !cur) return;
    try {
      const key = `${o.k.c}:${o.u.id}`, D = DOCS.get(key);
      const have_b = Object.fromEntries([...BOARD.entries()].filter(([x]) => x.startsWith(o.k.c + ':')).map(([x, b]) => [x.split(':')[1], b.v]));
      const hv = await haveOf(o.k.c); if (!hv.have.includes(o.u.id)) { hv.have.push(o.u.id); hv.have_v[o.u.id] = D?.v || 0; } // alle Lernpfade auf dem Gerät nennen – sonst käme alle 8 s jede andere Einheit mit
      const r = await api('ut_poll', { token: o.k.token, lazy: 1, ...hv, have_b }), uu = r.units.find(x => x.id === o.u.id);
      for (const x of r.units) if (x.doc_enc && !(x.id === o.u.id && (o.u.form === 'lernpfad' || o.u.form === 'challenge'))) await saveDoc(`${o.k.c}:${x.id}`, x.doc_enc, x.doc_v || 0);
      let nb = false; for (const x of r.units) if (x.board_enc) { BOARD.set(`${o.k.c}:${x.id}`, { v: x.board_v, enc: x.board_enc }); nb = true; } if (nb) toolsUpd(true);
      if (!uu) { setWatch(false); ended(null, true); return; }
      if (uu.paused) { pausedNow(o.k, o.u.id); return; }
      if (uu.doc_enc && (o.u.form === 'lernpfad' || o.u.form === 'challenge')) try { // die Lehrkraft hat den Lernpfad für die Klasse korrigiert – Stand bleibt
        const nd = await K.openExamDoc(o.k.k, uu.doc_enc); await saveDoc(key, uu.doc_enc, uu.doc_v || 0); Object.assign(DOCS.get(key), { doc: nd, id: nd.id });
        PF?.replaceDoc?.(mineOnly(nd, o.I.me)); dirty = true; gen++; clearTimeout(sendT); sendT = setTimeout(() => send(false), 800); updNote();
      } catch (er) { }
      setWatch(!!r.watch); if (uu.edit) applyCm(o.k, uu.edit); if (uu.anns) annShow(o.k, uu.anns); lzUpd(o.k, r.lz || null, r.now, r); await leihInUnit(o, r); STATS = uu.stats || null; drawP();
    } catch (er) { if (er.status === 401) ended(er.message); }
  }, 8000);
}
/* ---------- Ansagen der Lehrkraft: springen von selbst auf (anders als Kommentare), jede nur einmal ---------- */
const ANN = { shown: new Set(), q: [], open: false };
async function annShow(k, list) {
  for (const a of list || []) { if (ANN.shown.has(a.id)) continue; ANN.shown.add(a.id);
    let t = ''; try { t = (await K.openExamDoc(k.k, a.text_enc)).t || ''; } catch (er) { continue; } ANN.q.push({ k, a, t }); }
  annNext();
}
function annNext() {
  if (ANN.open || !ANN.q.length) return; const { k, a, t } = ANN.q.shift(); ANN.open = true;
  const box = document.createElement('div'); box.className = 'u-endbox u-annpop'; box.setAttribute('role', 'alertdialog');
  box.innerHTML = `<div class="u-endin"><h2>📣 Ansage deiner Lehrkraft</h2><div class="u-anntext">${esc(t).replace(/\n/g, '<br>')}</div>
    <div class="help">${new Date(a.created * 1000).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })} Uhr</div><div class="u-endbtns"><button data-e="ok">OK</button></div></div>`;
  document.body.appendChild(box); if (navigator.vibrate) try { navigator.vibrate([80, 60, 80]); } catch (er) { }
  box.querySelector('[data-e]').focus();
  box.onclick = ev => { if (!ev.target.closest('[data-e]')) return; box.remove(); ANN.open = false; api('ut_ann_seen', { token: k.token, ann: a.id }).catch(() => { }); annNext(); };
}
/* ---------- Lernzeit: kurze Meldungen (nichts wird angehalten) und Helfer:innen ----------
   Zeiten kommen mit ut_poll (lz). Helfer:innen melden sich freiwillig nach der Abgabe; ihr Name („Vorname N.“) liegt mit dem Kursschlüssel
   verschlüsselt beim Server, ohne Platz – andere sehen ihn unter „Hilfe“, bis die Lernzeit endet. Gemerkt wird nur in der Sitzung. */
const LZD = { z: null, k: null, off: 0, team: null };
const lzOnce = x => { const key = `probe-lz-${LZD.z.id}-${x}`; try { if (sessionStorage.getItem(key)) return false; sessionStorage.setItem(key, '1'); } catch (e) { } return true; };
const lzMe = k => [nameClean(k.v), nameClean(k.n).slice(0, 1) + (k.n ? '.' : '')].filter(Boolean).join(' ') || 'ohne Namen';
function lzNote(html, ms, big = false) {
  document.querySelectorAll('.u-lznote').forEach(n => n.remove()); const n = document.createElement('div'); n.className = 'u-lznote' + (big ? ' big' : ''); n.setAttribute('role', 'status'); n.innerHTML = html;
  n.onclick = () => n.remove(); document.body.appendChild(n); setTimeout(() => n.remove(), ms); if (navigator.vibrate) try { navigator.vibrate(big ? [80, 60, 80] : 60); } catch (e) { }
}
/** Mein Team in der Lernzeit: eigene Zeile vom Server (Teamname und „Vorname N.“ der anderen), mit dem Kursschlüssel verschlüsselt – nur im Speicher.
 *  Sichtbar von Anfang an (Eigenarbeit im Team) bzw. erst nach der Eigenarbeit (Stillarbeit allein). */
function lzTeamLoad(k, z) {
  const src = z?.tm ? z.team || null : null; if (!src) { LZD.team = null; return; } if (LZD.team?.src === src) return;
  LZD.team = { src, t: '', m: [], wait: true };
  K.openExamDoc(k.k, src).then(d => { if (LZD.team?.src !== src) return; LZD.team = { src, t: String(d?.t || '').slice(0, 40), m: (Array.isArray(d?.m) ? d.m : []).slice(0, 8).map(x => String(x).slice(0, 40)) }; if (LZD.z && LZD.k === k) lzUpd(k, LZD.z); })
    .catch(() => { if (LZD.team?.src === src) LZD.team = null; });
}
const lzHash = s => { let h = 5381; for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) >>> 0; return h.toString(36); }; // nur zum Merken „schon angesagt“ (kein Name im Speicher)
const lzTeamOn = (z, t) => !!(LZD.team && !LZD.team.wait && LZD.team.t && (z.sm === 'team' || !z.still || z.ab_at || (z.work_at && t >= z.work_at + z.still * 60)));
const lzMates = () => { const m = LZD.team?.m || []; return m.length ? m.length === 1 ? m[0] : m.slice(0, -1).join(', ') + ' und ' + m[m.length - 1] : ''; };
function lzTeamDlg() {
  const T = LZD.team; if (!T?.t) return;
  lzBox(`<h2>${ic('users')} Team ${esc(T.t)}</h2>${T.m.length ? `<p>In dieser Lernzeit arbeitest du zusammen mit:</p><ul class="u-lzh">${T.m.map(n => `<li>${esc(n)}</li>`).join('')}</ul>` : '<p>Heute bist du allein in deinem Team.</p>'}
    <p class="help">Die Teams werden für jede Lernzeit neu ausgelost.</p><div class="u-endbtns"><button class="u-go" data-h="x">OK</button></div>`, (box, close) => { box.querySelector('[data-h="x"]').onclick = close; });
}
function lzUpd(k, z, now, R = null) {
  LZD.k = k; LZD.z = z || null; if (typeof now === 'number') LZD.off = now - Date.now() / 1000; lzTeamLoad(k, z);
  if (R) { LZD.exam = !!R.exam; LZD.spause = +R.pause || 0; } pzTick();
  { const tb = $('#sbTeam'), on = !!z && !!cur && lzTeamOn(z, Date.now() / 1000 + LZD.off); if (tb) { tb.hidden = !on; if (on) { tb.innerHTML = `${ic('users')}<span class="t"> ${esc(LZD.team.t)}</span>`; tb.title = `Dein Team: ${LZD.team.t}${lzMates() ? ' – mit ' + lzMates() : ''}`; } } }
  const b = $('#sbHelp'); if (b) { b.hidden = !z || !cur; if (z) { const n = z.helfer?.length || 0; b.innerHTML = `${ic('hand')}<span class="t"> Hilfe${n ? ` · ${n}` : ''}</span>`; b.title = n ? `${n} aus deinem Kurs ${n === 1 ? 'hilft' : 'helfen'} gerade – antippen` : 'Hilfe holen'; } }
  if (!z) return; const t = Date.now() / 1000 + LZD.off;
  if (z.ab_at) { if (t - z.ab_at < 900 && lzOnce('ab')) lzNote('<b>Deine Lernzeit endet so langsam.</b><br>Lass uns gemeinsam besprechen, was wir gelernt haben!', 15000, true); return; }
  // Team: einmal ansagen, sobald es sichtbar ist (neu ausgelost: noch einmal) – zusammen mit der Meldung zur Eigenarbeit, damit sich nichts überdeckt
  const tOn = !!cur && lzTeamOn(z, t), tNew = tOn && lzOnce('team-' + lzHash(LZD.team.t + '|' + LZD.team.m.join('|'))), tTxt = tOn ? `<b>Dein Team: ${esc(LZD.team.t)}</b>${lzMates() ? ' – mit ' + esc(lzMates()) : ''}` : '';
  if (z.work_at && z.still) { const e = z.work_at + z.still * 60;
    if (t < e) { if (lzOnce('still') || tNew) lzNote(z.tm && z.sm === 'team' ? `${tNew ? tTxt + '<br>' : ''}<b>Eigenarbeit im Team:</b> Bei Fragen hilft dir erst einmal dein Team.` : z.tm ? '<b>Eigenarbeit:</b> Arbeite erst einmal für dich. Danach geht es im Team weiter.' : '<b>Eigenarbeit:</b> Bei Fragen hilft dir erst einmal dein Nachbar.', tNew ? 14000 : 10000, tNew); return; }
    if (t - e < 600 && lzOnce('frei')) { lzNote(`${tNew ? tTxt.replace('Dein Team:', 'Weiter mit deinem Team:') + '<br>' : ''}Deine Lehrkraft ist jetzt für Fragen da.`, tNew ? 14000 : 9000, tNew); return; } }
  if (tNew) lzNote(tTxt, 12000, true);
}
/* ---------- Pflichtpause in der Lernzeit ----------
 * Nach z.pa Minuten Arbeit: Hinweis, in den nächsten 5 Minuten z.pl Minuten Pause zu machen – sonst sperrt pathfinder für die Pause.
 * Wer mindestens so lange nichts getan hat, wie die Pause dauert, hatte sie schon. Nur in einer Lernzeit mit offener Einheit –
 * NIE in Prüfungen (läuft im Kurs eine Prüfung, gibt es keine Pause und eine laufende Sperre endet sofort). Gemerkt wird nur im
 * Sitzungsspeicher; an den Server geht nur „Pause bis …“ (für die Live-Ansicht der Lehrkraft und damit ein Neustart die Sperre nicht umgeht). */
const PZ = { lz: 0, ws: 0, due: 0, lock: 0, sv: 0 }, PZ_GRACE = 300000;
// „etwas getan“ = echte Eingabe auf dieser Seite. LACT taugt dafür nicht: pathfinder speichert bis 2 Minuten nach der letzten Eingabe weiter (aktive Zeit).
// Arbeitet das Kind in einer App (eigener Rahmen, Eingaben hier unsichtbar), zählt deren gemeldete Änderung.
let PACT = Date.now();
['pointerdown', 'keydown', 'input', 'wheel', 'touchstart'].forEach(ev => addEventListener(ev, () => { PACT = Date.now(); }, { capture: true, passive: true }));
const pzAct = () => { if (document.activeElement?.tagName === 'IFRAME' && LACT > PACT) PACT = LACT; return PACT; };
const pzKey = id => `probe-lz-${id}-pz`;
const pzSave = () => { PZ.sv = Date.now(); try { sessionStorage.setItem(pzKey(PZ.lz), JSON.stringify({ ws: PZ.ws, due: PZ.due, lock: PZ.lock })); } catch (e) { } };
function pzLoad(id) {
  if (PZ.lz === id) return; Object.assign(PZ, { lz: id, ws: Date.now(), due: 0, lock: 0 });
  try { const x = JSON.parse(sessionStorage.getItem(pzKey(id)) || 'null'); if (x) Object.assign(PZ, { ws: +x.ws || Date.now(), due: +x.due || 0, lock: +x.lock || 0 }); } catch (e) { }
}
const pzOn = () => { const z = LZD.z; return !!(z && z.pp && cur && cur.mode !== 'ro' && !LZD.exam && !z.ab_at && !LEIH_DONE); };
const pzMs = ms => { const s = Math.max(0, Math.ceil(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
function pzHide() {
  document.querySelector('.u-pause')?.remove(); document.querySelectorAll('[data-pzinert]').forEach(el => { el.inert = false; el.removeAttribute('data-pzinert'); });
}
function pzOff() { const b = $('#sbPause'); if (b) b.hidden = true; document.querySelector('.u-pzask')?.remove(); }
function pzShowLock(ms, z) {
  pzOff(); let el = document.querySelector('.u-pause');
  if (!el) { el = document.createElement('div'); el.className = 'u-pause'; el.setAttribute('role', 'alertdialog'); el.setAttribute('aria-label', 'Pause'); el.tabIndex = -1;
    el.innerHTML = `<div class="u-pausein">${ic('pause')}<h2>Pause</h2><div class="u-pauset" aria-live="off"></div><p>Steh auf, streck dich, trink etwas, schau aus dem Fenster.<br>pathfinder macht danach von selbst weiter – deine Arbeit ist gespeichert.</p></div>`;
    try { document.activeElement?.blur?.(); } catch (e) { }
    for (const c of document.body.children) if (!c.inert && c !== el) { c.inert = true; c.setAttribute('data-pzinert', '1'); } // nichts dahinter ist bedienbar, auch keine offene App
    document.body.appendChild(el); try { el.focus(); } catch (e) { } }
  el.querySelector('.u-pauset').textContent = pzMs(ms);
}
function pzStart(z) {
  PZ.lock = Date.now() + z.pl * 60000; PZ.due = 0; pzSave(); pzShowLock(z.pl * 60000, z);
  if (LZD.k) api('ut_pause', { token: LZD.k.token, until: Math.round(PZ.lock / 1000 + LZD.off) }).catch(() => { });
}
function pzAsk(z) {
  if (document.querySelector('.u-pzask')) return;
  lzBox(`<h2>${ic('pause')} Zeit für eine Pause</h2><p>Du arbeitest seit ${z.pa} Minuten. Mach in den nächsten <b>5 Minuten</b> eine Pause von <b>${z.pl} ${z.pl === 1 ? 'Minute' : 'Minuten'}</b> – sonst macht pathfinder sie für dich.</p>
    <div class="u-endbtns"><button class="u-go" data-h="1">Pause jetzt beginnen</button><button data-h="0">Gleich – erst noch fertig machen</button></div>`, (box, close) => {
    box.classList.add('u-pzask'); box.querySelector('[data-h="1"]').onclick = () => { close(); if (pzOn() && !PZ.lock) pzStart(LZD.z); }; box.querySelector('[data-h="0"]').onclick = close; });
}
function pzTick() {
  if (!pzOn()) { if (PZ.lz) { pzHide(); pzOff(); } return; }
  const z = LZD.z, now = Date.now(), pl = z.pl * 60000, pa = z.pa * 60000; pzLoad(z.id);
  if (!PZ.lock && LZD.spause) { const t = (LZD.spause - LZD.off) * 1000; if (t > now + 1500) { PZ.lock = Math.min(t, now + pl); PZ.due = 0; pzSave(); } } // nach einem Neustart: die Sperre gilt weiter
  if (PZ.lock) {
    if (now < PZ.lock) return pzShowLock(PZ.lock - now, z);
    PZ.lock = 0; PZ.due = 0; PZ.ws = now; LACT = PACT = now; LZD.spause = 0; pzSave(); pzHide(); lzNote('<b>Weiter geht’s!</b> Die Pause ist vorbei.', 6000); return; }
  pzHide();
  if (now - pzAct() >= pl) { if (PZ.due) pzOff(); PZ.ws = now; PZ.due = 0; if (now - PZ.sv > 15000) pzSave(); return; } // so lange nichts getan: das war schon die Pause
  if (!PZ.due && now - PZ.ws >= pa) { PZ.due = now; pzSave(); pzAsk(z); }
  if (PZ.due) { const left = PZ.due + PZ_GRACE - now; if (left <= 0) return pzStart(z);
    const b = $('#sbPause'); if (b) { b.hidden = false; b.innerHTML = `${ic('pause')}<span class="t"> Pause in ${pzMs(left)}</span>`; } }
}
setInterval(pzTick, 1000);

/* ---------- „Mit wem klappt es nicht?“ (ab Jgst. 8, wenn die Lehrkraft in Teams arbeiten lässt) ----------
 * Die Namensliste (nur „Vorname N.“, Kursschlüssel) holt das Gerät erst für diesen Dialog und behält sie nicht. Der Wunsch geht nur für die
 * Lehrkraft verschlüsselt an den Server (auf feste Länge aufgefüllt – die Zahl der Genannten ist nicht ablesbar) und gilt erst, wenn sie ihn übernimmt. */
async function wishDlg(c) {
  const k = (await allK().catch(() => [])).find(x => x.c === c), I = INFO.get(c); if (!k || !I?.pub_key) return;
  let r, L; try { r = await api('ut_wish', { token: k.token, op: 'names' }); L = ((await K.openExamDoc(k.k, r.names_enc))?.l || []).map(x => ({ s: String(x.s), n: String(x.n || '').slice(0, 40) })); } catch (er) { alert(er.message || 'Das geht gerade nicht.'); return; }
  const max = Math.max(1, Math.ceil(L.length * 0.1)), others = L.filter(x => x.s !== r.me), sel = new Set(); let w = r.wish;
  const day = t => new Date(t * 1000).toLocaleDateString('de-DE', { day: 'numeric', month: 'long' });
  lzBox(`<h2>${ic('shield')} Mit wem klappt es nicht?</h2><p>Gibt es jemanden in deinem Kurs, mit dem die Zusammenarbeit im Team <b>gar nicht</b> klappt? Dann wähle hier höchstens <b>${max}</b> aus.</p>
    <p class="help">Das sieht nur deine Lehrkraft${I.teacher ? ' (' + esc(I.teacher) + ')' : ''} – niemand aus dem Kurs. Sie entscheidet, ob sie es beim Auslosen der Teams berücksichtigt.</p>
    <div class="u-wst" id="wSt"></div><div class="u-wpick" id="wP" role="group" aria-label="Mitschüler:innen"></div>
    <div class="u-endbtns"><button class="u-go" id="wOk" disabled>Abschicken</button><button id="wDel" hidden>Meldung zurückziehen</button><button data-h="x">Schließen</button></div>`, (box, close) => {
    const q = s => box.querySelector(s), draw = () => {
      q('#wSt').innerHTML = w ? `<b>Du hast am ${day(w.at)} etwas gemeldet.</b> ${w.seen ? 'Deine Lehrkraft hat es gesehen.' : 'Deine Lehrkraft hat es noch nicht gesehen.'}<br><span class="help">Was du gemeldet hast, kann nur sie lesen. Eine neue Auswahl ersetzt die alte.</span>` : '';
      q('#wP').innerHTML = others.map(x => `<button type="button" class="u-wk${sel.has(x.s) ? ' sel' : ''}" data-s="${esc(x.s)}" aria-pressed="${sel.has(x.s)}">${esc(x.n)}</button>`).join('');
      q('#wOk').disabled = !sel.size; q('#wOk').textContent = sel.size ? `Abschicken (${sel.size} von ${max})` : 'Abschicken'; q('#wDel').hidden = !w; };
    const upd = x => { w = x.wish; const J = INFO.get(c); if (J) J.wish = { on: 1, at: w ? w.at : 0, seen: w ? !!w.seen : false }; };
    q('#wP').onclick = ev => { const b = ev.target.closest('[data-s]'); if (!b) return; const s = b.dataset.s; if (sel.has(s)) sel.delete(s); else if (sel.size < max) sel.add(s); else lzNote(`Höchstens ${max}.`, 3000); draw(); };
    q('#wOk').onclick = async () => { if (!sel.size) return; q('#wOk').disabled = true;
      try { const o = { v: 1, w: [...sel], p: '' }; o.p = ' '.repeat(Math.max(0, 400 - JSON.stringify(o).length)); // feste Länge
        upd(await api('ut_wish', { token: k.token, op: 'put', data_enc: await K.seal(I.pub_key, o) })); close(); lzNote('<b>Abgeschickt.</b> Das sieht nur deine Lehrkraft.', 7000); if (VIEW.c === c && !cur) drawHome(); }
      catch (er) { alert(er.message); draw(); } };
    q('#wDel').onclick = async () => { if (!confirm('Deine Meldung zurückziehen?')) return; try { upd(await api('ut_wish', { token: k.token, op: 'del' })); sel.clear(); draw(); lzNote('Zurückgezogen.', 5000); if (VIEW.c === c && !cur) drawHome(); } catch (er) { alert(er.message); } };
    q('[data-h="x"]').onclick = close; draw(); });
}
document.addEventListener('click', ev => { const b = ev.target.closest?.('[data-wish]'); if (b) { ev.preventDefault(); wishDlg(+b.dataset.wish); } const pb = ev.target.closest?.('#sbPause'); if (pb && pzOn() && PZ.due && !PZ.lock) pzStart(LZD.z); });

/** freiwillig helfen (on) oder austragen */
async function lzSet(on) {
  const z = LZD.z, k = LZD.k; if (!z || !k) return false;
  try { const ne = on ? await K.sealExamDoc(k.k, { n: lzMe(k) }) : null; await api('ut_help', { token: k.token, lz: z.id, on: on ? 1 : 0, ...(ne ? { name_enc: ne } : {}) });
    if (on && !z.ich) z.helfer = [...(z.helfer || []), ne]; if (!on && z.ich) z.helfer = (z.helfer || []).slice(0, -1); // bis zum nächsten Abgleich (Reihenfolge egal: nur die Anzahl zählt)
    z.ich = !!on; lzUpd(k, z); return true; }
  catch (er) { alert(er.message); return false; }
}
function lzBox(html, wire) {
  const box = document.createElement('div'); box.className = 'u-endbox u-lzbox'; box.setAttribute('role', 'dialog'); box.innerHTML = `<div class="u-endin">${html}</div>`;
  document.body.appendChild(box); const close = () => box.remove(); box.onclick = ev => { if (ev.target === box) close(); }; wire(box, close); box.querySelector('button')?.focus();
}
/** nach der Abgabe des Lernpfads der Lernzeit: „Magst du anderen helfen?“ */
function lzOffer() {
  const z = LZD.z, k = LZD.k; if (!z || !k || z.ich || z.ab_at || cur?.u?.id !== z.unit) return;
  lzBox(`<h2>${ic('hand')} Super, du bist fertig!</h2><p>Magst du anderen helfen? Dann sehen die anderen aus deinem Kurs unter „Hilfe“ deinen Namen <b>${esc(lzMe(k))}</b> – bis die Lernzeit endet. Austragen kannst du dich jederzeit.</p>
    <div class="u-endbtns"><button class="u-go" data-h="1">Ja, ich helfe gern</button><button data-h="0">Nein, danke</button></div>`, (box, close) => {
    box.querySelector('[data-h="1"]').onclick = async () => { if (await lzSet(true)) { close(); lzNote('Danke! Wer Hilfe braucht, sieht jetzt deinen Namen.', 6000); } };
    box.querySelector('[data-h="0"]').onclick = close; });
}
/** „Hilfe“: wer gerade hilft (nur Namen, geht hin) */
async function lzHelpDlg() {
  const z = LZD.z, k = LZD.k; if (!z || !k) return; const names = [];
  for (const e of z.helfer || []) try { const n = String((await K.openExamDoc(k.k, e))?.n || '').trim().slice(0, 40); if (n) names.push(n); } catch (er) { }
  const t = Date.now() / 1000 + LZD.off, still = z.work_at && z.still && t < z.work_at + z.still * 60, done = cur?.u?.id === z.unit && !!cur.u.submitted, teamOn = lzTeamOn(z, t);
  lzBox(`<h2>${ic('hand')} Hilfe holen</h2>${names.length ? `<p>Diese Mitschüler:innen sind fertig und helfen gern – geh einfach hin:</p><ul class="u-lzh">${names.map(n => `<li>${esc(n)}</li>`).join('')}</ul>`
      : `<p>Gerade hat sich noch niemand als Helfer:in gemeldet. Frag ${teamOn ? 'dein Team' : 'deinen Nachbarn'}${still ? '' : ' – oder deine Lehrkraft'}.</p>`}
    ${still ? `<p class="help">Gerade ist Eigenarbeit: ${z.tm && z.sm !== 'team' ? 'Arbeite erst einmal für dich.' : `Bei Fragen hilft dir erst einmal ${teamOn ? 'dein Team' : 'dein Nachbar'}.`}</p>` : ''}
    ${z.ich ? '<p class="help">Du bist als Helfer:in eingetragen.</p>' : ''}
    <div class="u-endbtns">${z.ich ? '<button data-h="0">Nicht mehr helfen</button>' : done ? '<button data-h="1">Ich helfe auch</button>' : ''}<button class="u-go" data-h="x">OK</button></div>`, (box, close) => {
    box.querySelector('[data-h="x"]').onclick = close;
    box.querySelector('[data-h="0"]')?.addEventListener('click', async () => { if (await lzSet(false)) close(); });
    box.querySelector('[data-h="1"]')?.addEventListener('click', async () => { if (await lzSet(true)) close(); }); });
}
$('#sbHelp') && ($('#sbHelp').onclick = () => lzHelpDlg());
$('#sbTeam') && ($('#sbTeam').onclick = () => lzTeamDlg());
/** kurzer Hinweis: der Lernpfad wurde von der Lehrkraft korrigiert */
function updNote() { const n = document.createElement('div'); n.className = 'u-updnote'; n.textContent = '✎ Deine Lehrkraft hat den Lernpfad aktualisiert – dein Stand bleibt.'; document.body.appendChild(n); setTimeout(() => n.remove(), 6000); }
function setWatch(on) { WATCH = on; $('#sbW').hidden = !on; if (on && dirty) { clearTimeout(sendT); sendT = setTimeout(() => send(false), 300); } }
/** Kommentare der Lehrkraft (mit dem Klassenschlüssel verschlüsselt): grüner Punkt blinkt, bis sie geöffnet wurden */
const seenCm = () => { try { return new Set(JSON.parse(localStorage.getItem(CM.key) || '[]')); } catch (e) { return new Set(); } };
async function applyCm(k, e) {
  if (e.cupd === CM.cupd) return; CM.cupd = e.cupd;
  try { CM.list = e.comments_enc ? (await K.openExamDoc(k.k, e.comments_enc)).list || [] : []; } catch (er) { CM.list = []; }
  drawCm();
  if (CM.list.some(c => !seenCm().has(c.id)) && navigator.vibrate) try { navigator.vibrate(60); } catch (er) { }
}
function drawCm() {
  const b = $('#sbC'), S = seenCm(), n = CM.list.filter(c => !S.has(c.id)).length;
  b.hidden = !CM.list.length; b.classList.toggle('blink', n > 0); b.dataset.n = n > 9 ? '9+' : String(n); b.title = n ? `${n} neue${n === 1 ? 'r' : ''} Kommentar${n === 1 ? '' : 'e'} deiner Lehrkraft` : 'Kommentare deiner Lehrkraft';
}
$('#sbC').onclick = () => {
  const box = document.createElement('div'); box.className = 'u-endbox u-cmpop'; const S = seenCm();
  box.innerHTML = `<div class="u-endin"><h2>💬 Kommentare deiner Lehrkraft</h2>${[...CM.list].reverse().map(c => `<div class="u-cmi${S.has(c.id) ? '' : ' neu'}"><div>${esc(c.t)}</div>
      <div class="help">${new Date(c.at).toLocaleString('de-DE', { weekday: 'short', hour: '2-digit', minute: '2-digit' })}${c.st ? ` · <button class="linkbtn" data-go="${esc(c.st)}">→ ${esc(c.stt || 'zur Station')}</button>` : ''}</div></div>`).join('')}
    <div class="u-endbtns"><button data-e="ok">OK</button></div></div>`;
  document.body.appendChild(box);
  try { localStorage.setItem(CM.key, JSON.stringify(CM.list.map(c => c.id))); } catch (e) { } drawCm();
  box.onclick = ev => { const g = ev.target.closest('[data-go]'); if (g) { PF?.goStation(g.dataset.go); box.remove(); return; } if (ev.target === box || ev.target.closest('[data-e]')) box.remove(); };
};
async function openLp(o) {
  const { u, doc, mode } = o, data = mode === 'copy' ? o.p.data || {} : o.data, d = mode === 'copy' ? { ...doc, id: doc.id + '~' + o.p.id } : doc;
  TOOLS = u && o.k && mode !== 'copy' ? { k: o.k, u, title: u.title || plainT(doc.title) || 'Lernpfad' } : null;
  bar(mode === 'copy' ? o.p.title : u.title || 'Lernpfad', mode, actions(o)); $('#sbSub').hidden = mode !== 'live' || !!u.submitted;
  demoNote('pathfinder.fortschritt.' + d.id);
  const D = { ...(clone(data) || {}) }, push = () => sink(o)(clone(D)); // D.apps: Stand der Apps, die App-Aufgaben neben dem Lernpfad öffnen
  const host = { onProgress: (sum, prog) => { D.sum = sum; D.prog = prog; push(); }, ...(mode === 'live' ? { lpSubmit: askSubmit, lpSubmitted: () => !!cur?.u?.submitted } : {}) };
  let plugins = [];
  if (d.stations?.some(st => st.blocks?.some(b => b.type === 'apptask'))) { const PP = await import('../vendor/pathfinder/core/pfpapp.js'); plugins = [PP.pappPlugin]; Object.assign(host, sideApps(PP, d, D, push, mode)); }
  // Programmier-Aufgaben (JPad) in Lernpfad/Challenge: „In JPad lösen“ öffnet JPad im eigenen Fenster (pathfinder prüft jeden Lauf)
  if (d.stations?.some(st => st.blocks?.some(b => b.type === 'jtask'))) { const JP = await import('../vendor/pathfinder/core/pfjpad.js'); plugins = [...plugins, JP.jpadPlugin]; }
  PF = startPathFinder({ player: true, doc: d, plugins, storage: STO, appName: 'probe', logo: 'app/themes/gelb.svg', heroLogo: false, readonly: mode === 'ro', fach: o.I?.class?.fach || '', // Fach des Kurses: Rechenweg-Werkzeug in MINT-Fächern
    ...(o.I?.apps?.jpad ? { apps: { jpad: o.I.apps.jpad } } : {}), // JPad-Aufgaben im eigenen Fenster
    ...(data.prog || LEIH ? { progress: data.prog || {} } : {}), host }); // Leih-iPad: nie einen Stand aus dem Speicher des Browsers (vom Kind davor)
  liveCheck(o);
}
/** App-Aufgaben im normalen Lernpfad: „App öffnen“ blendet die App neben dem Lernpfad ein (Standard rechts, doc.appSide = 'links'; ⇄ tauscht für dieses Gerät), bis „Erledigt“.
 *  Mit „Daneben:“ (b.app2) öffnen sich zwei Apps nebeneinander; der Lernpfad wird ausgeblendet und der Auftrag steht als einklappbare Karte über den Apps.
 *  Gelöst wird die Aufgabe nur über die erste App; die zweite bekommt ihre Vorlage (b.vorlage2) und speichert ihren Stand wie jede App (D.apps[Kennung]). */
function sideApps(PP, d, D, push, mode) {
  const ah = PP.createAppHost({ events: [], name: 'App' }); let S = null; // S: { key, id, id2, panel, app, app2, sp, duo, card }
  const close = async () => { if (!S) return; const x = S; S = null; try { await x.app.flush(); } catch (e) { } try { await x.app2?.flush(); } catch (e) { }
    if (D.appOpen || D.appOpen2) { delete D.appOpen; delete D.appOpen2; push(); } /* Live-Ansicht der Lehrkraft: keine App mehr offen */
    x.card?.destroy(); x.sp?.destroy(); x.app.destroy(); x.app2?.destroy(); x.duo?.destroy(); x.panel.remove(); $('#app').classList.remove('u-split'); window.dispatchEvent(new Event('resize')); };
  const open = async (b, how) => { // how.view: gelöste Aufgabe ansehen – App mit dem Stand des Kindes, Vorlage nicht neu laden
    const a = d.apps?.[b.app]; if (!a?.html) { alert('Diese App ist im Lernpfad nicht enthalten – bitte deiner Lehrkraft Bescheid geben.'); return; }
    const a2 = b.app2 && b.app2 !== b.app && d.apps?.[b.app2]?.html ? d.apps[b.app2] : null; // zweite App daneben
    // Rechenweg-App: hält je Aufgabe ein eigenes Blatt – immer sagen, welche Aufgabe (auch beim Ansehen einer gelösten), sonst zeigt sie das Blatt der zuletzt geöffneten
    const own = b.app === 'rechenweg', t = (own || b.vorlage || (!how?.view && b.pruefung)) ?   // mit Vorlage: auch beim Ansehen die Aufgabe nennen (die App zeigt dann den Tisch dieser Aufgabe)
      { id: b.id, title: b.title || '', vorlage: b.vorlage || '', pruefung: b.pruefung || '' } : null;
    const t2 = a2 && (b.vorlage2 || b.app2 === 'rechenweg') ? { id: b.id + '~2', title: b.title || '', vorlage: b.vorlage2 || '', pruefung: '' } : null; // zweite App: nur Vorlage, keine Prüfung
    const key = b.app + (a2 ? '+' + b.app2 : '');
    if (S && S.key === key) { if (t) S.app.ready ? S.app.task(t) : (S.pend = t); if (t2) S.app2.ready ? S.app2.task(t2) : (S.pend2 = t2);
      if (S.duo) { S.sp?.hide('lp'); S.card?.set({ title: b.title, html: b.html }); } else S.sp?.show('app'); return; }
    await close();
    const SP = await import('./split.js');
    const A = $('#app'), right = d.appSide !== 'links', panel = document.createElement('div'); panel.className = 'u-papp u-side';
    const tag = x => `<span class="u-sideic">${esc(x.icon || '')}</span><b>${esc(x.name || 'App')}</b>`;
    panel.innerHTML = `<div class="u-sidehd">${tag(a)}${a2 ? '<span class="u-sideplus">+</span>' + tag(a2) : ''}<span class="sp"></span><button type="button" class="u-sidedone">✓ Erledigt</button></div><div class="u-sidebody"></div>`;
    if (right) A.append(panel); else A.prepend(panel); A.classList.add('u-split');
    const x = S = { key, id: b.app, id2: a2 ? b.app2 : null, panel, pend: t, pend2: t2 }; D.appOpen = b.app; if (a2) D.appOpen2 = b.app2; else delete D.appOpen2; push(); /* Live-Ansicht der Lehrkraft zeigt diese App(s) */
    const body = panel.querySelector('.u-sidebody');
    if (a2) x.duo = SP.makeDuo(body, { names: [a.name || 'App 1', a2.name || 'App 2'], key: 'probe-duo' });
    const mount = (el, id, pk, first) => PP.mountApp(el, { html: d.apps[id].html, state: D.apps?.[id]?.state ?? null, readonly: mode === 'ro',
      onReady: () => { if (x[pk]) setTimeout(() => { if (x[pk]) { (first ? x.app : x.app2).task(x[pk]); x[pk] = null; } }, 0); }, // erst nach „load“ (sonst überschreibt der Stand die Vorlage)
      onState: (state, summary) => { D.apps = { ...(D.apps || {}), [id]: { state, summary } }; push(); },
      onEvent: n => ah.event(n, id), onSolved: tid => { if (first) ah.solved(tid); }, onError: msg => console.warn('App:', msg) }); // gelöst nur über die erste App
    x.app = mount(x.duo ? x.duo.cells[0] : body, b.app, 'pend', true);
    if (a2) x.app2 = mount(x.duo.cells[1], b.app2, 'pend2', false);
    x.sp = SP.makeSplit(A, panel, $('.lpwrap', A), { key: 'probe-split-side', appName: a2 ? `${a.name || 'App'} + ${a2.name || 'App'}` : a.name || 'App', appRight: right, swapKey: 'probe-app-seite' });
    if (a2) { x.sp.hide('lp'); x.card = SP.auftragKarte(panel, panel.querySelector('.u-sidehd'), { title: b.title, html: b.html, anchor: x.duo.cells[0].parentElement }); } // zwei Apps brauchen den Platz: Lernpfad weg, Auftrag als Karte
    panel.querySelector('.u-sidedone').onclick = close;
  };
  const rwState = b => b.app === 'rechenweg' && d.apps?.rechenweg ? D.apps?.rechenweg?.state?.aufg?.[b.id] ?? null : undefined; // Rechenwege fürs Heft (PDF am Ende)
  return Object.assign(ah, { task: open, lpApps: null, rwState, appSide: () => S?.sp && S.sp.hidden !== 'app' ? (S.sp.right ? 'rechts' : 'links') : null,
    rwTakeSide: close }); // Rechenweg-Werkzeug: schließt die offene App (wie „Erledigt“) und nimmt ihren Platz ein – der Lernpfad bleibt stehen
}
/** Lernpfad + App: App rechts (bzw. links, lernpfad.appSide; die Person kann mit ⇄ tauschen), daneben der Lernpfad; Ereignisse der App lösen App-Aufgaben */
async function openPapp(o) {
  const { u, mode } = o, PP = await import('../vendor/pathfinder/core/pfpapp.js'), html = (o.u?.form || o.p?.form) === 'html';
  TOOLS = u && o.k && mode !== 'copy' ? { k: o.k, u, title: u.title || 'App' } : null;
  const data = clone(mode === 'copy' ? o.p.data || {} : o.data) || {};
  // fremde HTML-Seite: läuft wie eine App ohne Lernpfad; ohne eigene probe-Anbindung mit Brücke (fremdrt.js, Stand aus localStorage eingebacken)
  const doc = html ? (await import('./fremdrt.js')).asAppDoc(o.doc, data.app?.state) : o.doc, m = doc.app?.m || {};
  bar(mode === 'copy' ? o.p.title : u.title || m.name || 'App', mode, actions(o)); $('#sbSub').hidden = mode !== 'live' || !!u.submitted;
  const A = $('#app'); A.classList.add('u-split'); const left = document.createElement('div'); left.className = 'u-papp'; A.prepend(left);
  const push = sink(o), ah = PP.createAppHost({ events: m.events || [], name: m.name || 'App', vorlagen: m.vorlagen || '', icon: m.icon || '' });
  const app = PP.mountApp(left, { html: doc.app?.html || '', state: data.app?.state ?? null, readonly: mode === 'ro',
    onState: (state, summary) => { data.app = { state, summary };
      if (html && summary) data.sum = { pct: summary.pct, mins: Math.round((Date.now() - (data.t0 || Date.now())) / 60000), st: [], total: 0, solved: 0 }; // Fortschritt der angebundenen Seite: wie bei Lernpfaden (Leiste, Ø der Klasse)
      push(clone(data)); }, onEvent: n => ah.event(n), onSolved: id => ah.solved(id), onError: msg => console.warn('App:', msg) });
  if (html && mode === 'live' && !data.t0) { data.t0 = Date.now(); push(clone(data)); } // Lehrkraft sieht „geöffnet“, auch wenn die Seite nichts meldet
  if (doc.lernpfad) {
    const SP = await import('./split.js'), sp = SP.makeSplit(A, left, $('.lpwrap', A), { key: 'probe-split', appName: m.name || 'App', appRight: doc.lernpfad.appSide !== 'links', swapKey: 'probe-app-seite' });
    ah.link(t => { sp.show('app'); app.task(t); }); // App-Aufgaben mit Vorlage: „In der App öffnen“ zeigt die App und lädt die Vorlage
    ah.onStation = info => sp.station(info); // der Lernpfad blendet die App je Station aus/ein
    const lp = { ...doc.lernpfad, id: (doc.id || 'u') + '.lp' + (mode === 'copy' ? '~' + o.p.id : '') };
    demoNote('pathfinder.fortschritt.' + lp.id);
    PF = startPathFinder({ player: true, doc: lp, plugins: [PP.pappPlugin], storage: STO, appName: 'probe', logo: 'app/themes/gelb.svg', heroLogo: false, readonly: mode === 'ro', fach: o.I?.class?.fach || '', ...(data.prog || LEIH ? { progress: data.prog || {} } : {}),
      host: Object.assign(ah, { rwState: b => (doc.app?.id === 'rechenweg' || m.id === 'rechenweg') && (!b.app || b.app === 'rechenweg') ? data.app?.state?.aufg?.[b.id] ?? null : undefined, appSide: () => sp.hidden === 'app' ? null : (sp.right ? 'rechts' : 'links'), rwTakeSide: () => sp.hide('app'), rwGiveBack: () => sp.show('app'), /* Rechenweg statt der App, danach kommt sie zurück */ onProgress: (sum, prog) => { data.sum = sum; data.prog = prog; push(clone(data)); }, ...(mode === 'live' ? { lpSubmit: askSubmit, lpSubmitted: () => !!cur?.u?.submitted } : {}) }) });
  } else { ah.link(app); A.classList.add('u-only'); }
  liveCheck(o);
}
/* ---------- KollaBoard: gemeinsame Pinnwand der Klasse ----------
   Die Seite apps/kollaboard.html läuft abgeschottet (sandbox, Ursprung „null“) und kennt weder Schlüssel noch Server. pathfinder verschließt
   jedes Kärtchen mit dem Klassenschlüssel, schickt es ab und holt alle 2,5 s nur Neues (seit „seq“). Der Name auf dem Kärtchen ist der
   Name dieser Kopplung (Vorname + Anfangsbuchstabe); die Lehrkraft sieht zusätzlich den Namen laut Klassenliste. */
async function openBoard({ k, u, doc, mode }) {
  bar(u.title || 'KollaBoard', mode); $('#sbSub').hidden = true;
  const A = $('#app'); A.innerHTML = ''; A.classList.add('u-kb');
  const f = document.createElement('iframe'); f.src = 'apps/kollaboard.html'; f.setAttribute('sandbox', 'allow-scripts allow-modals'); f.title = 'KollaBoard'; A.appendChild(f);
  const me = [String(k.v || '').trim(), String(k.n || '').trim().slice(0, 1) + (k.n ? '.' : '')].filter(Boolean).join(' ') || 'ohne Namen';
  let since = 0, status = mode === 'live' ? 'laeuft' : 'beendet', ready = false, busy = false, dead = false;
  const post = m => f.contentWindow?.postMessage({ type: 'probe-collab', ...m }, '*');
  const conv = L => Promise.all(L.map(async x => ({ iid: x.iid, mine: !!x.mine, deleted: x.deleted, data: x.data_enc ? await K.openExamDoc(k.k, x.data_enc).catch(() => null) : null })));
  const sync = async (extra = {}, full = false) => {
    if (dead || busy && !extra.put && !extra.del && !full) return; busy = true;
    try { const r = await api('ut_bd', { token: k.token, unit: u.id, since: full ? 0 : since, ...extra });
      for (const x of r.items) since = Math.max(since, x.seq); status = r.status;
      post({ action: 'items', items: await conv(r.items), status, full });
    } catch (er) { if (er.status === 404 || er.status === 401) dead = true; if (!er.offline) post({ action: 'error', text: er.message }); if (!dead && (extra.put || extra.del)) { busy = false; return sync({}, true); } } // abgelehnt: Stand vom Server neu holen
    finally { busy = false; }
  };
  addEventListener('message', async e => {
    if (e.source !== f.contentWindow || e.data?.type !== 'probe-collab') return; const m = e.data;
    if (m.action === 'ready') { post({ action: 'init', role: 'student', title: u.title || 'KollaBoard', cols: doc.cols || [], hint: doc.hint || '', me: { name: me }, status }); ready = true; await sync({}, true); }
    else if (m.action === 'put' && m.data && typeof m.iid === 'string') {
      const d = { col: String(m.data.col || ''), text: String(m.data.text || '').slice(0, 500), color: (m.data.color | 0) % 5, by: me, t0: +m.data.t0 || Date.now() };
      await sync({ put: { iid: m.iid, data_enc: await K.sealExamDoc(k.k, d) } });
    } else if (m.action === 'del' && typeof m.iid === 'string') await sync({ del: m.iid });
  });
  setInterval(() => { if (ready && document.visibilityState === 'visible') sync(); }, 2500);
}
/** beendete Einheit → private Kopie (gelb) mit dem eigenen Stand; danach gleich öffnen */
async function makeCopy(o) {
  const data = o.form === 'jpad' ? { files: o.files || [], run: null } : clone(o.data) || {};
  const p = { id: 'k' + rid(), c: o.k.c, kind: 'copy', unit: o.u.id, form: o.u.form, title: 'Kopie: ' + (o.u.title || 'Lernpfad'), data, created: Date.now() };
  await saveP(p);
  alert('✎ Private Kopie angelegt. Sie liegt nur auf diesem iPad – deine Lehrkraft sieht deine Änderungen nicht.\n\nMit „📤 An Lehrkraft schicken“ kannst du sie bitten, die Kopie zu übernehmen (z. B. zum Nachreichen).');
  goNext({ c: o.k.c, p: p.id });
}
/** Projekt (Kopie oder eigenes App-Projekt) öffnen */
async function openProject(id) {
  const p = (await allP()).find(x => x.id === id); if (!p) return;
  const k = KL.find(x => x.c === p.c), I = INFO.get(p.c); if (!k || !I) return;
  if (p.kind === 'copy') {
    const x = await unitCtx(p.c, p.unit); if (!x) { alert('Die Einheit zu dieser Kopie gibt es nicht mehr. Du kannst die Kopie löschen.'); return; }
    const o = { k, I, u: x.u, doc: x.doc, mode: 'copy', p, key: `${p.c}:${p.unit}` };
    if (p.form === 'jpad') return openJCopy(o); if (p.form === 'papp' || p.form === 'html') return openPapp(o); return openLp(o);
  }
  if (I.exam) { alert('🔒 Während einer Prüfung sind die Apps gesperrt.'); return; }
  PROJ_OPEN = p.id; // offenes Projekt: der Abgleich ersetzt es nicht unter den Händen
  const a = APPD.get(`${p.c}:${p.app}`); if (!a) { alert('Deine Lehrkraft hat diese App gerade nicht freigegeben.'); return; }
  const o = { k, I, mode: 'copy', p, a };
  if (a.kind === 'jpad') return openJCopy(o);
  const PP = await import('../vendor/pathfinder/core/pfpapp.js');
  bar(p.title, 'own', actions(o)); $('#app').classList.add('u-split', 'u-only');
  const left = document.createElement('div'); left.className = 'u-papp'; $('#app').prepend(left);
  PP.mountApp(left, { html: a.html || '', state: p.data?.state ?? null, onState: (state, summary) => { p.data = { state, summary }; saveP(p).catch(() => { }); label(projOk(p) ? '✓ gespeichert · ☁ wird gesichert' : '✓ auf dem iPad'); } });
}
async function newProject(c, appId) {
  const a = APPD.get(`${c}:${appId}`); if (!a) return;
  const n = PL.filter(p => p.c === c && p.app === appId).length + 1, title = prompt(`Name für dein ${a.name}-Projekt:`, `${a.name} ${n}`); if (title == null) return;
  const p = { id: 'p' + rid(), c, kind: 'own', app: appId, title: title.trim().slice(0, 80) || `${a.name} ${n}`, data: a.kind === 'jpad' ? { files: [] } : { state: null }, created: Date.now() };
  await saveP(p); openProject(p.id);
}
/** an die Lehrkraft: Kopie (bitte übernehmen) bzw. eigenes Projekt (teilen) – verschlüsselt, nur für sie lesbar */
async function sendProject(p) {
  p = (await allP()).find(x => x.id === p.id) || p;
  const k = KL.find(x => x.c === p.c), I = INFO.get(p.c); if (!k || !I?.pub_key) { alert('Keine Verbindung zu deinem Unterricht – bitte später noch einmal.'); return; }
  const copy = p.kind === 'copy';
  if (!confirm(copy ? `„${p.title}“ an deine Lehrkraft schicken?\n\nSie kann die Kopie übernehmen – dann zählt sie als dein Stand in der Einheit.` : `„${p.title}“ mit deiner Lehrkraft teilen? Sie sieht das Projekt so, wie es jetzt ist, und kann dir einen Kommentar schreiben.`)) return;
  const d = clone(p.data) || {};
  if (copy && p.form === 'jpad') d.sum = { files: (d.files || []).length, lines: (d.files || []).reduce((a, f) => a + (f.text ? f.text.split('\n').length : 0), 0) };
  try {
    const data_enc = await K.seal(I.pub_key, copy ? { ...d, at: Date.now() } : { app: p.app, title: p.title, ...d, at: Date.now() });
    await api('ut_share', { token: k.token, kind: copy ? 'copy' : 'share', unit: p.unit || 0, title: '', app: p.app || p.form || '', local_id: p.id, hash: p.hash || '', data_enc });
    p.sent = Date.now(); await putP(p);
    alert(copy ? '📤 Geschickt. Deine Lehrkraft entscheidet, ob sie die Kopie übernimmt.' : '📤 Geteilt.');
    await pollAll(); if (!home.hidden) drawHome();
  } catch (er) { alert('⚠ ' + er.message); }
}

/* ---------- JPad-Einheit: JPad (Lernmodus) im Vollbild-Fenster; eigener Stand im Gerät, verschlüsselt an die Lehrkraft ---------- */
let J = null;
const LOCK_TEXT = 'Deine Lehrkraft bearbeitet gerade deinen Code – du bekommst ihn gleich zurück.';
async function openJPad(k, u, doc, I) {
  clearInterval(homeT);
  const A = await import('../vendor/pathfinder/core/pfapp.js');
  const key = `${k.c}:${u.id}`, saved = await freshU(k, u.id, key), e0 = u.edit || null;
  J = { k, u, A, pub: I.pub_key, key, last: saved || null, dirty: false, t: null, sending: false, watch: !!I.watch, locked: !!e0?.lock, ev: saved?.ev || 0, ef: null, cupd: null };
  let comments = []; try { if (e0?.comments_enc) comments = (await K.openExamDoc(k.k, e0.comments_enc)).list || []; J.cupd = e0?.cupd ?? null; } catch (er) { }
  A.openApp({ app: 'jpad', url: I.apps?.jpad, mode: 'unterricht', task: 'u' + u.id, title: '🟢 ' + (u.title || 'JPad'), files: saved?.files || [], readonly: J.locked, closeLabel: '‹ zum Kurs',
    extra: { comments, ...(J.locked ? { lockText: LOCK_TEXT } : {}), ...(doc.jcode ? { jcode: doc.jcode } : {}), ...(doc.project ? { project: doc.project, projectKey: 'u' + u.id } : {}) },
    onState: st => { if (J.locked) return; if (st.progress && typeof st.progress.pct === 'number') { MYP = st.progress.pct; drawP(J.pw); }
      J.last = { id: key, ev: J.ev, files: st.files, run: st.run || J.last?.run || null, lp: st.progress || J.last?.lp || null }; J.dirty = true; leihTouch(); putU(J.last).catch(() => { }); clearTimeout(J.t); J.t = setTimeout(sendJ, J.watch ? 1200 : 3000); },
    onClose: async () => { clearTimeout(J?.pt); await sendJ(); const c = J?.k?.c; J = null; MYP = null; STATS = null; goNext({ c }); } });
  // Hinweis in der Kopfleiste, solange die Lehrkraft zuschaut
  const bar = A.appBar(); let w = bar?.querySelector('.u-watch');
  if (bar && !w) { w = document.createElement('span'); w.className = 'u-watch'; w.textContent = '👁 Deine Lehrkraft schaut gerade zu'; bar.insertBefore(w, bar.querySelector('[data-close]')); }
  // Fortschritt im Lernpfad (meldet JPad, sobald das Projekt einen Lernpfad hat): Leiste wie bei Lernpfaden, mit Ø und Bestem der Klasse
  let pw = bar?.querySelector('.sb-p');
  if (bar && !pw) { pw = document.createElement('span'); pw.className = 'sb-p'; pw.hidden = true; pw.innerHTML = '<span class="u-pbar"><i></i><b class="avg" hidden></b><b class="best" hidden></b></span><span class="sb-pt"></span>'; bar.insertBefore(pw, w || bar.querySelector('[data-close]')); }
  J.pw = pw; STATS = u.stats || null; MYP = typeof saved?.lp?.pct === 'number' ? saved.lp.pct : null; drawP(pw);
  const badge = () => { if (w) { w.hidden = !J?.watch && !J?.locked; w.textContent = J?.locked ? '✎ Deine Lehrkraft bearbeitet deinen Code' : '👁 Deine Lehrkraft schaut gerade zu'; } };
  badge();
  if (e0) applyEdit(e0).then(badge);
  const tick = async () => { // Lebenszeichen (alle 8 s, beim Zuschauen bzw. Bearbeiten alle 3 s): Zuschauen, Sperre, Kommentare, Ende der Einheit
    if (!J) return;
    if (document.visibilityState === 'visible') try {
      const r = await api('ut_poll', { token: k.token, have: [u.id] });
      J.watch = !!r.watch;
      const uu = r.units.find(x => x.id === u.id);
      if (uu) { STATS = uu.stats || null; drawP(J.pw); }
      if (!uu) { await A.flushApp(800); const j = J; J = null; endedDialog(j, doc, I); return; } // Server nimmt nichts mehr an; der letzte Stand liegt im Gerät
      await applyEdit(uu.edit); badge(); if (uu.anns) annShow(k, uu.anns);
    } catch (er) { if (er.status === 401) { alert(er.message); return; } }
    if (J) J.pt = setTimeout(tick, J.watch || J.locked ? 3000 : 8000);
  };
  J.pt = setTimeout(tick, 3000);
}
/** Sperre, Stand der Lehrkraft und Kommentare übernehmen (Inhalte mit dem Klassenschlüssel verschlüsselt) */
async function applyEdit(e) {
  if (!J || !e) return; const { A, k } = J;
  if (e.cupd !== J.cupd) { J.cupd = e.cupd; let list = []; try { if (e.comments_enc) list = (await K.openExamDoc(k.k, e.comments_enc)).list || []; } catch (er) { } A.appComments(list); }
  if (e.lock) {
    if (!J.locked) { // erst den eigenen Stand sichern, dann sperren und der Lehrkraft bestätigen
      await A.flushApp(800); J.locked = true; J.ev = e.v; A.setAppReadonly(true, LOCK_TEXT);
      await sendJ(e.v);
    } else if (J.ev !== e.v) { J.ev = e.v; await sendJ(e.v); }
    if (e.files_enc && e.files_enc !== J.ef) { J.ef = e.files_enc; try { const f = (await K.openExamDoc(k.k, e.files_enc)).files; if (f?.length) A.updateApp(f); } catch (er) { } }
  } else if (J.locked || e.v > J.ev) { // zurückgegeben (mit dem Stand der Lehrkraft) bzw. verworfen
    const was = J.locked; J.ev = e.v; J.ef = null;
    if (e.files_enc) try {
      const f = (await K.openExamDoc(k.k, e.files_enc)).files;
      if (f?.length) { if (!was) A.setAppReadonly(true); A.updateApp(f); J.last = { id: J.key, ev: J.ev, files: f, run: J.last?.run || null }; J.dirty = true; }
    } catch (er) { }
    if (J.last) { J.last.ev = J.ev; putU(J.last).catch(() => { }); }
    J.locked = false; A.setAppReadonly(false);
    if (was) alert(e.files_enc ? 'Deine Lehrkraft hat dir deinen Code zurückgegeben – mit ihren Änderungen. Du kannst weiterarbeiten.' : 'Du kannst weiterarbeiten.');
    sendJ();
  }
}
/* ---------- Beendete JPad-Einheit: ansehen (schreibgeschützt), private Kopie, in JPad weiterarbeiten oder als Datei sichern ---------- */
/** eigener Stand als JPad-Projekt: Code, dazu Lernpfad und Sprites aus dem Material bzw. der JCode (JPad lädt ihn selbst) */
function projectOf(title, files, doc) {
  return { name: title || 'Projekt aus probe', files: files || [], ...(doc?.jcode ? { jcode: doc.jcode } : {}),
    ...(doc?.project?.lernpfadHtml ? { lernpfadHtml: doc.project.lernpfadHtml } : {}), ...(doc?.project?.spritesheetBase64 ? { spritesheetBase64: doc.project.spritesheetBase64 } : {}) };
}
/** „In JPad weiterarbeiten“: JPad im neuen Tab (?von=probe) holt das Projekt per Nachricht ab und legt es als eigenes Projekt an */
function toJPad(url, p) {
  if (!url) { alert('JPad ist hier nicht eingerichtet.'); return; }
  const w = window.open(url + (url.includes('?') ? '&' : '?') + 'von=probe', '_blank'), origin = new URL(url, location.href).origin;
  if (!w) { alert('Das neue Fenster wurde blockiert. Sichere das Projekt stattdessen als Datei und öffne es in JPad.'); return; }
  let done = false;
  const on = ev => { if (ev.source !== w || ev.origin !== origin || ev.data?.type !== 'jpad-import-ready' || done) return; done = true; removeEventListener('message', on); w.postMessage({ type: 'jpad-import', project: p }, origin); };
  addEventListener('message', on);
  setTimeout(() => { if (!done) { removeEventListener('message', on); alert('JPad hat sich nicht gemeldet. Sichere das Projekt stattdessen als Datei („⇩ Als Datei“) und öffne die Datei in JPad.'); } }, 20000);
}
/** Projektdatei im Format von JPad / Online-IDE herunterladen */
function saveFile(p) {
  const data = { name: p.name, modules: (p.files || []).map((f, i) => ({ name: String(f.name).replace(/\.java$/, '') + '.java', text: f.text || '', id: i, isFolder: false })),
    ...(p.lernpfadHtml ? { lernpfadHtml: p.lernpfadHtml } : {}), ...(p.spritesheetBase64 ? { spritesheetBase64: p.spritesheetBase64 } : {}) };
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(data)], { type: 'application/json' }));
  a.download = `JPad-${String(p.name).replace(/[^\wÄÖÜäöüß -]+/g, '').trim().replace(/\s+/g, '-') || 'Projekt'}.json`; document.body.appendChild(a); a.click(); a.remove();
}
/** Knöpfe in der Kopfleiste von JPad (beendet: Kopie, JPad, Datei; Kopie/eigenes Projekt: schicken bzw. teilen) */
function jButtons(A, html, on) {
  const bar = A.appBar(); if (!bar) return; bar.querySelector('.u-watch')?.setAttribute('hidden', '');
  let box = bar.querySelector('.u-jb'); if (!box) { box = document.createElement('span'); box.className = 'u-jb'; bar.insertBefore(box, bar.querySelector('[data-close]')); }
  box.innerHTML = html; box.onclick = e => { const x = e.target.closest('[data-x]')?.dataset.x; if (x) on(x); };
}
function endedButtons(A, url, p, o) {
  jButtons(A, '<button class="alt" data-x="copy" title="Eigene Kopie zum Weiterarbeiten – deine Lehrkraft sieht sie nicht, du kannst sie ihr aber schicken">✎ Private Kopie</button><button class="alt" data-x="jpad">☕ In JPad</button><button class="alt" data-x="file">⇩ Datei</button>',
    x => { if (x === 'jpad') toJPad(url, p); if (x === 'file') saveFile(p); if (x === 'copy') makeCopy({ ...o, form: 'jpad', files: p.files }); });
}
/** Die Lehrkraft hat die Einheit gerade beendet: was jetzt? */
function endedDialog(j, doc, I) {
  const A = j.A, files = j.last?.files || [], p = projectOf(j.u.title, files, doc), ov = document.querySelector('.pfapp-ov'), o = { k: j.k, I, u: j.u };
  A.setAppReadonly(true, 'Die Einheit ist beendet – nur ansehen.');
  A.appStatus(PAUSED ? '⏸ pausiert – nur ansehen' : '🔴 beendet – nur ansehen');
  endedButtons(A, I.apps?.jpad, p, o);
  if (!ov) return;
  const box = document.createElement('div'); box.className = 'u-endbox';
  box.innerHTML = `<div class="u-endin"><h2>Deine Lehrkraft hat die Einheit beendet</h2><p>Dein Stand ist gespeichert – deine Lehrkraft sieht ihn so, wie er jetzt ist.</p>
    <p>Du kannst dein Projekt hier weiter <b>ansehen</b> (ausführen geht, ändern nicht), als <b>private Kopie</b> weiterbauen (die kannst du deiner Lehrkraft später schicken) oder als <b>eigenes Projekt in JPad</b> weiterbauen.</p>
    <div class="u-endbtns"><button data-e="view">👁 Ansehen</button><button data-e="copy">✎ Private Kopie</button><button data-e="jpad">☕ In JPad weiterarbeiten</button><button data-e="file">⇩ Als Datei sichern</button><button data-e="home">‹ Zur Übersicht</button></div></div>`;
  ov.appendChild(box);
  box.onclick = e => {
    const x = e.target.closest('[data-e]')?.dataset.e; if (!x) return;
    if (x === 'jpad') toJPad(I.apps?.jpad, p); else if (x === 'file') saveFile(p);
    else if (x === 'copy') { makeCopy({ ...o, form: 'jpad', files }); return; }
    else if (x === 'home') { A.closeApp(true); goNext({ c: j.k.c }); return; }
    box.remove();
  };
}
/** Beendete JPad-Einheit aus der Übersicht öffnen: eigener Stand aus dem Gerät, schreibgeschützt */
async function openEnded(k, u, doc, I) {
  const saved = (await getU(`${k.c}:${u.id}`).catch(() => null)) || await restoreU(k, u.id, `${k.c}:${u.id}`);
  if (!saved?.files?.length && !confirm('Auf diesem iPad ist kein eigener Stand gespeichert. Trotzdem den Startcode ansehen?')) return;
  clearInterval(homeT);
  const A = await import('../vendor/pathfinder/core/pfapp.js'), p = projectOf(u.title, saved?.files || [], doc);
  A.openApp({ app: 'jpad', url: I.apps?.jpad, mode: 'unterricht', task: 'u' + u.id, title: '🔴 ' + (u.title || 'JPad'), files: saved?.files || [], readonly: true, closeLabel: '‹ zum Kurs',
    extra: { ...(doc.jcode ? { jcode: doc.jcode } : {}), ...(doc.project ? { project: doc.project, projectKey: 'u' + u.id } : {}) },
    onClose: () => goNext({ c: k.c }) });
  A.appStatus('beendet – nur ansehen');
  endedButtons(A, I.apps?.jpad, p, { k, I, u });
}
/** private Kopie einer JPad-Einheit bzw. eigenes JPad-Projekt: alles nur im Gerät */
async function openJCopy(o) {
  clearInterval(homeT);
  const { k, I, p } = o, doc = o.doc, A = await import('../vendor/pathfinder/core/pfapp.js'), copy = p.kind === 'copy';
  A.openApp({ app: 'jpad', url: I.apps?.jpad, mode: 'unterricht', task: p.id, title: (copy ? '🟡 ' : '☕ ') + p.title, files: p.data?.files || [], closeLabel: '‹ zum Kurs',
    extra: { ...(doc?.jcode ? { jcode: doc.jcode } : {}), ...(doc?.project ? { project: doc.project, projectKey: p.id } : {}) },
    onState: st => { p.data = { files: st.files, run: st.run || p.data?.run || null }; saveP(p).catch(() => { }); },
    onClose: async () => { await A.flushApp(600).catch(() => { }); goNext({ c: k.c }); } });
  A.appStatus(copy ? 'private Kopie – deine Lehrkraft sieht Änderungen nicht' : projOk(p) ? '☁ wird verschlüsselt gesichert – auf allen deinen Geräten' : 'nur auf diesem iPad');
  jButtons(A, `<button class="alt" data-x="send">📤 ${copy ? 'An Lehrkraft schicken' : 'Mit Lehrkraft teilen'}</button>`, async () => { await A.flushApp(600).catch(() => { }); sendProject(p); });
}
async function sendJ(ack) {
  if (!J || (!J.dirty && ack == null) || J.sending) return; J.sending = true; clearTimeout(J.t);
  const L = J.last || { files: [] }, lines = (L.files || []).reduce((a, f) => a + (f.text ? f.text.split('\n').length : 0), 0);
  try {
    const lp = L.lp && typeof L.lp.pct === 'number' ? { pct: L.lp.pct, solved: L.lp.solved || 0, total: L.lp.total || 0, mins: L.lp.mins || 0, st: Array.isArray(L.lp.st) ? L.lp.st : [] } : {};
    const data_enc = await K.seal(J.pub, { files: L.files, run: L.run, sum: { files: (L.files || []).length, lines, ...lp }, at: Date.now() });
    const r = await api('ut_save', { token: J.k.token, unit: J.u.id, data_enc, ...(J.last?.files ? { mine_enc: await mineEnc(J.k, J.last) } : {}), ...(ack != null ? { ack } : {}) }); J.dirty = false;
    if (J.last?.files) srvMark(`${J.k.c}:${J.u.id}`, r);
  } catch (er) { if (er.offline) J.t = setTimeout(() => sendJ(ack), 15000); }
  finally { if (J) J.sending = false; }
}
addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden' && J?.dirty) { J.A.flushApp(600).then(() => sendJ()); } });
addEventListener('pagehide', () => { if (J?.dirty) sendJ(); });

/* ---------- Stand senden (Lernpfad, Lernpfad + App) ---------- */
function label(t) { $('#sbSave').textContent = t; }
async function send(submit) {
  if (submit) subWanted = true;
  if (!cur || (!dirty && !subWanted) || sending) return; // läuft gerade eine Speicherung, holt sie die Abgabe danach nach (finally)
  sending = true; clearTimeout(sendT); const sub = subWanted, g = gen;
  try {
    // Freitext/Handschrift (prog.ans, Fotos): getrennt und nur bei Änderungen senden – der Stand selbst bleibt klein (geht alle paar Sekunden)
    const ans = last?.prog?.ans, base = ans ? { ...last, prog: { ...last.prog } } : last; if (ans) delete base.prog.ans;
    const hs = ans ? JSON.stringify(ans) : '', hand = hs && hs !== cur.handSent ? await K.seal(cur.pub, { ans, at: Date.now() }) : null;
    const data_enc = await K.seal(cur.pub, { ...(base || {}), at: Date.now() });
    const mine = base && (base.prog || base.app) ? await mineEnc(cur.k, base) : null, mh = hand ? await K.sealExamDoc(cur.k.k, { ans, at: Date.now() }).catch(() => null) : null;
    const r = await api('ut_save', { token: cur.k.token, unit: cur.u.id, data_enc, ...(mine ? { mine_enc: mine } : {}), ...(hand ? { hand_enc: hand } : {}), ...(mh ? { mine_hand: mh } : {}), submit: sub ? 1 : 0 });
    if (mine) srvMark(`${cur.k.c}:${cur.u.id}`, r);
    if (hand) cur.handSent = hs;
    if (gen === g) dirty = false; label('✓ gespeichert');
    if (sub) { subWanted = false; cur.u.submitted = 1; $('#sbSub').hidden = true; $('#sbSub').classList.remove('pulse'); PF?.refresh?.(); alert('✓ Abgegeben. Du kannst trotzdem weiterarbeiten – deine Lehrkraft sieht dann den neuesten Stand.'); lzOffer(); }
  } catch (er) { label(er.offline ? (sub ? '⚠ offline – Abgabe wird nachgeholt' : '⚠ offline – wird nachgeholt') : '⚠ ' + er.message); if (er.status === 409) { subWanted = false; ended(null, true); } else if (er.status === 423 && cur && !LOCKED && /pausiert/.test(er.message)) { label('⏸ pausiert'); pausedNow(cur.k, cur.u.id); } /* 423 mit Sperre = Prüfung läuft (Sperrbildschirm), nicht pausiert */ else if (er.offline) sendT = setTimeout(() => send(false), 15000); /* holt auch eine gewünschte Abgabe nach */ else if (sub) { subWanted = false; alert('⚠ Abgeben hat nicht geklappt: ' + er.message + '\nBitte nochmal versuchen.'); } }
  finally { sending = false; if (cur && ((subWanted && !sub) || (dirty && gen !== g))) { clearTimeout(sendT); sendT = setTimeout(() => send(false), subWanted ? 0 : 1500); } } // Abgabe kam während dieser Speicherung: gleich hinterher
}
/** alles gelöst, aber noch nicht abgegeben: Knopf „Abgeben“ in der Statusleiste hervorheben */
function subHint(sum) { const b = $('#sbSub'); if (!b || b.hidden) return; b.classList.toggle('pulse', !cur?.u?.submitted && sum.total > 0 && sum.solved >= sum.total); }
/** Abgeben (Statusleiste oder Knopf am Ziel des Lernpfads) */
function askSubmit() { if (!cur || cur.u.submitted) return; if (confirm('Bearbeitung jetzt abgeben?\n\nDeine Lehrkraft sieht dann, dass du fertig bist. Weiterarbeiten kannst du trotzdem.')) { dirty = true; send(true); } }
function ended(msg, mappe = false) {
  if (mappe && cur && TOOLS && !TOOLS.mappe) { TOOLS.mappe = true; const t = TOOLS; setTimeout(() => mappeAuto(t.k.c, t.u.id), 300); } // Mappe gleich anbieten
  const e = $('#uEnd'); e.hidden = false; e.textContent = msg || 'Deine Lehrkraft hat diese Einheit beendet. Dein letzter Stand ist gespeichert – über die Übersicht kannst du ihn ansehen oder als private Kopie weiterbearbeiten.';
  $('#sbSub').hidden = true; $('#sbSt').textContent = '🔴 beendet'; cur = null;
}
$('#sbSub').onclick = askSubmit;
$('#sbCh') && ($('#sbCh').onclick = () => { const [c, u] = ($('#sbCh').dataset.u || '').split(':').map(Number); if (!u) return; if (dirty) send(false); setTimeout(() => goNext({ c, u }), dirty ? 800 : 0); });
$('#sbBack').onclick = () => { if (dirty) send(false); setTimeout(backHome, dirty ? 800 : 0); };
addEventListener('pagehide', () => { if (dirty && cur) send(false); });
addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden' && dirty && cur) send(false); });
/* iPad-App pathfinder (Brücke pfNative, Repo probeapps): Sie meldet das Verlassen selbst – erst nach 3 Sekunden im Hintergrund, und zuverlässig,
   weil iPadOS die Webseite dort sofort anhält. Die App bekommt dafür nur den fertigen Aufruf. NFOK: Die App hat übernommen, die Seite meldet nicht doppelt.
   Ohne laufende Einheit (beendet, pausiert, Prüfungssperre): keine Meldung und keine offene Website mehr. */
let NFOK = false, NFU = '';
async function nfSync() {
  const N = window.pfNative; if (!N?.call) return; const c = cur || J, on = !!(c?.k?.token && c?.u?.id) && !DEMO && !LOCKED, key = on ? c.k.token + ':' + c.u.id : '';
  if (key === NFU) return; const was = NFU; NFU = key;
  if (!on) { NFOK = false; N.call('focus.clear').catch(() => { }); if (was || LOCKED) N.call('web.close', { clear: true }).catch(() => { }); return; }
  try { const dev = await devId(); if (NFU !== key) return; await N.call('focus.watch', { url: 'api.php', body: { a: 'ut_fokus', token: c.k.token, unit: c.u.id, ...(dev ? { dev } : {}) } }); NFOK = NFU === key; } catch (e) { NFOK = false; } // ältere App: die Seite meldet wie im Browser
}
if (window.pfNative) setInterval(nfSync, 1000);
/** Website aus dem Lernpfad in einem neuen Tab geöffnet (Safari): gewollt, zählt nicht als Verlassen */
const webOpen = () => { const t = +document.documentElement.getAttribute('data-pf-web') || 0; return t && Date.now() - t < 2000; };
/* Lernpfad verlassen (Seite verborgen): die Lehrkraft sieht es im Dashboard – Kamera für handschriftliche Aufgaben zählt nicht */
const camOpen = () => { const t = +document.documentElement.getAttribute('data-pf-camera') || 0; return t && Date.now() - t < 5 * 60e3; };
addEventListener('visibilitychange', async () => {
  const c = cur || J; if (document.visibilityState !== 'hidden' || !c?.k?.token || !c?.u?.id || camOpen() || webOpen() || NFOK || DEMO || LOCKED) return;
  try { const dev = await devId(); fetch('api.php', { method: 'POST', keepalive: true, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ a: 'ut_fokus', token: c.k.token, unit: c.u.id, ...(dev ? { dev } : {}) }) }).catch(() => { }); } catch (e) { }
});

/* ---------- Pausiert: die Lehrkraft hält die Einheit an (z. B. bis zur nächsten Stunde) – ansehen ja, weiterarbeiten nein ---------- */
let PAUSED = false, pauseT = null;
function pausedNow(k, uid) {
  if (!cur || cur.u.id !== uid) return; setWatch(false); const I = INFO.get(k.c), x = I?.units?.find(y => y.id === uid); if (x) x.paused = 1;
  cur = null; const n = document.createElement('div'); n.className = 'u-updnote'; n.textContent = '⏸ Deine Lehrkraft hat die Einheit pausiert. Du kannst sie ansehen – weiter geht es, wenn sie fortsetzt.'; document.body.appendChild(n); setTimeout(() => n.remove(), 7000);
  openUnit(k.c, uid, 'live');
}
/** pausierte Einheit offen: alle 15 s nachfragen – geht es weiter, wieder zum Bearbeiten öffnen */
function pauseWatch(k, uid) {
  clearInterval(pauseT); pauseT = setInterval(async () => {
    if (!PAUSED || document.visibilityState !== 'visible' || home.hidden === false) { if (!PAUSED || home.hidden === false) clearInterval(pauseT); return; }
    try { const r = await api('ut_poll', { token: k.token, have: [uid], have_v: {}, have_b: {} }), uu = r.units.find(x => x.id === uid); const I = INFO.get(k.c);
      if (!uu) { clearInterval(pauseT); if (I) I.units = (I.units || []).filter(y => y.id !== uid); PAUSED = false; return; }
      if (!uu.paused) { clearInterval(pauseT); const x = I?.units?.find(y => y.id === uid); if (x) delete x.paused; PAUSED = false;
        const n = document.createElement('div'); n.className = 'u-updnote'; n.textContent = '▶ Weiter geht\'s – du kannst wieder bearbeiten.'; document.body.appendChild(n); setTimeout(() => n.remove(), 5000); openUnit(k.c, uid, 'live'); }
    } catch (er) { }
  }, 15000);
}

/* ---------- Fahrplan, Notizen und Mappe (Statusleiste oben links) ----------
   Fahrplan: öffnet die Lehrkraft ihn in der laufenden Einheit, kommt er (Klassenschlüssel) mit dem Abgleich; Uhrzeiten ab diesem Moment.
   Notizen: nur auf diesem iPad (Speicher „n“), je Lerneinheit ein Notizblatt – eine Challenge für Schnellere schreibt ins Blatt ihres Lernpfads.
   Mappe: am Ende der Lerneinheit ein PDF aus Fahrplan, Notizen, Rechenwegen und Nachweisen (Lernpfad und Challenge) – entsteht nur hier. */
const BOARD = new Map(); // „Klasse:Einheit“ → { v, enc, b }
let TOOLS = null; // { k, u, title } der geöffneten Einheit
const plainT = h => { const d = document.createElement('div'); d.innerHTML = h || ''; return (d.textContent || '').trim(); };
const notesKey = (c, u) => `${c}:${u.after || u.id}`;
async function boardOf(k, u) {
  for (const id of [u.id, u.after].filter(Boolean)) { const B = BOARD.get(`${k.c}:${id}`); if (!B) continue;
    if (!B.b) try { B.b = await K.openExamDoc(k.k, B.enc); } catch (er) { continue; } if (B.b?.tf) return B.b; }
  return null;
}
async function toolsUpd(fresh = false) {
  const f = $('#sbF'), n = $('#sbN'); if (!f || !n) return;
  n.hidden = !TOOLS; f.hidden = true; if (!TOOLS) return;
  const B = await boardOf(TOOLS.k, TOOLS.u); f.hidden = !B;
  if (B && fresh) { f.classList.remove('blink'); void f.offsetWidth; f.classList.add('blink'); setTimeout(() => f.classList.remove('blink'), 6000); }
}
async function showBoard() {
  if (!TOOLS) return; const B = await boardOf(TOOLS.k, TOOLS.u); if (!B) return;
  const w = document.createElement('div'); w.className = 'u-board'; w.innerHTML = `<div class="u-boardin"></div><button class="u-boardx" title="Fahrplan schließen">${ic('x')} Schließen</button>`;
  document.body.appendChild(w); let A = null;
  const close = () => { try { A?.destroy?.(); } catch (e) { } w.remove(); removeEventListener('keydown', key); };
  const key = ev => { if (ev.key === 'Escape') close(); }; addEventListener('keydown', key);
  w.querySelector('.u-boardx').onclick = close;
  try { A = await (await import('./plenum.js')).mountBoard(w.querySelector('.u-boardin'), B); } catch (er) { close(); alert('Der Fahrplan lässt sich gerade nicht zeigen.'); }
}
async function showNotes() {
  if (!TOOLS) return; const key = notesKey(TOOLS.k.c, TOOLS.u);
  (await import('./pnotiz.js')).openNotes({ key, title: TOOLS.title, load: () => getN(key), save: N => putN({ ...N, id: key }) });
}
$('#sbF').onclick = showBoard; $('#sbN').onclick = showNotes;
/** Rechenwege und Nachweis einer Einheit (unsichtbare Seite mappe.html mit dem eigenen Stand) */
async function teileOf(doc, progress, name, fach) {
  const f = document.createElement('iframe'); f.setAttribute('aria-hidden', 'true'); f.style.cssText = 'position:fixed;left:-10000px;top:0;width:900px;height:700px;border:0;visibility:hidden'; f.src = 'mappe.html';
  const ready = new Promise((ok, no) => { const t = setTimeout(() => { removeEventListener('message', h); no(new Error('Zeitüberschreitung')); }, 20000);
    const h = ev => { if (ev.source === f.contentWindow && ev.data?.probeMappe === 'ready') { clearTimeout(t); removeEventListener('message', h); ok(); } }; addEventListener('message', h); });
  document.body.appendChild(f);
  try { await ready; return await f.contentWindow.mappeTeile({ doc, progress, name, fach }); } catch (er) { console.error(er); return {}; } finally { f.remove(); }
}
async function makeMappe(c, uid) {
  const k = KL.find(x => x.c === c), I = INFO.get(c); if (!k || !I) throw new Error('Die Klasse ist auf diesem iPad nicht gekoppelt.');
  const all = [...(I.units || []), ...(I.ended || [])], u0 = all.find(x => x.id === uid); if (!u0) throw new Error('Die Einheit gibt es nicht mehr.');
  const root = (u0.after && all.find(x => x.id === u0.after)) || u0, list = [root, ...all.filter(x => x.after === root.id && x.id !== root.id)];
  const name = `${k.v || ''} ${k.n || ''}`.trim(), parts = [];
  for (const u of list) {
    if (u.form !== 'lernpfad' && u.form !== 'challenge') continue;
    const x = await unitCtx(c, u.id); if (!x) continue; const U = await getU(`${c}:${u.id}`).catch(() => null);
    const T = await teileOf(x.doc, U?.prog || {}, name, I.class?.fach || ''); if (T.rw) parts.push(T.rw); if (T.cert) parts.push(T.cert);
  }
  const M = await import('./mappe.js'), notes = await getN(notesKey(c, root)).catch(() => null), board = await boardOf(k, root);
  const pdf = await M.buildMappe({ title: root.title || 'Lerneinheit', board, notes, parts });
  return pdf ? { pdf, file: `Mappe-${(root.title || 'Lerneinheit').replace(/[^\wäöüÄÖÜß -]+/g, '').trim().replace(/\s+/g, '-').slice(0, 50)}-${new Date().toISOString().slice(0, 10)}.pdf` } : null;
}
/** Mappe erstellen und anbieten (auto: gleich nach dem Ende der Einheit) */
async function mappeDialog(c, uid, auto) {
  const box = document.createElement('div'); box.className = 'u-endbox'; box.setAttribute('role', 'dialog');
  box.innerHTML = `<div class="u-endin"><h2>${ic('file')} Deine Mappe</h2><p>${auto ? 'Die Lerneinheit ist zu Ende. ' : ''}Fahrplan, deine Notizen, deine Rechenwege und dein Nachweis werden zu einem PDF zusammengestellt …</p><div class="u-endbtns"><button data-e="x">Schließen</button></div></div>`;
  document.body.appendChild(box); box.onclick = ev => { if (ev.target.closest('[data-e="x"]')) box.remove(); };
  let R; try { R = await makeMappe(c, uid); } catch (er) { box.querySelector('p').textContent = '⚠ ' + er.message; return; }
  if (!box.isConnected) return;
  if (!R) { box.querySelector('p').textContent = 'Für diese Lerneinheit gibt es noch nichts für die Mappe (kein Fahrplan, keine Notizen, keine Rechenwege, kein Nachweis).'; return; }
  const blob = new Blob([R.pdf], { type: 'application/pdf' }), file = new File([blob], R.file, { type: 'application/pdf' }), canShare = !!navigator.canShare?.({ files: [file] });
  box.querySelector('.u-endin').innerHTML = `<h2>${ic('file')} Deine Mappe ist fertig</h2><p>${auto ? 'Die Lerneinheit ist zu Ende. ' : ''}Sichere das PDF in „Dateien“ und übernimm Fahrplan und Notizen in dein Schulheft.</p>
    <div class="u-endbtns">${canShare ? `<button data-e="share">${ic('share')} Teilen / In Dateien sichern</button>` : ''}<button data-e="open">${ic('download')} PDF öffnen</button><button data-e="x">Schließen</button></div>`;
  box.onclick = async ev => { const e = ev.target.closest('[data-e]')?.dataset.e; if (!e) return;
    if (e === 'x') { box.remove(); return; }
    if (e === 'share') { try { await navigator.share({ files: [file], title: R.file }); } catch (er) { } return; }
    if (e === 'open') { const url = URL.createObjectURL(blob), a = document.createElement('a'); a.href = url; a.download = R.file; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 60000); } };
}
function mappeAuto(c, uid) { const I = INFO.get(c), u = [...(I?.units || []), ...(I?.ended || [])].find(x => x.id === uid); if (!u || u.form === 'jpad' || u.form === 'html' || u.form === 'app') return; mappeDialog(c, uid, true); }

/* ---------- Persönliches Kärtchen aus dem Schülerverzeichnis: Kärtchen scannen → „Weiter mit ByCS“ → verknüpft ----------
   Das Kärtchen trägt play.html#st=<Schüler-ID>.<Geheimnis>. pathfinder merkt es sich kurz (2 Stunden) und schickt es zusammen mit der
   ByCS-Sitzung an probe; probe speichert nur „ByCS-Konto (HMAC) = Schüler-ID“. Auf dem Gerät bleibt danach nichts zurück. */
async function stCardFromHash() {
  const m = location.hash.match(/^#st=([0-9a-f]{16})\.([A-Za-z0-9_-]{16,40})$/); history.replaceState(null, '', location.pathname + TESTQ);
  if (m && !DEMO) await putS({ id: 'stcard', sid: m[1], sec: m[2], at: Date.now() }).catch(() => { });
}
let CARD = '', CARDWAIT = false; // Kärtchen-Ablauf: angezeigte Karte; wartet noch auf die ByCS-Anmeldung
async function stCardFlow() {
  CARDWAIT = false; if (DEMO) return ''; const c = await getS('stcard').catch(() => null); if (!c) return '';
  if (Date.now() - c.at > 2 * 3600e3) { await delS('stcard').catch(() => { }); return ''; }
  const tok = await ltiTok();
  if (!tok) { // noch keine ByCS-Sitzung: zuerst über ByCS starten
    let url = ''; try { url = (await api('st_pub')).bycs || ''; } catch (e) { }
    CARDWAIT = true;
    return `<section class="u-card"><div class="u-card-h">Fast geschafft!</div><p>Dein Kärtchen ist erkannt. Melde dich jetzt einmal über ByCS an – dann weiß probe, dass das wirklich du bist.</p>
      ${/^https:\/\//.test(url) ? `<a class="u-card-b" href="${esc(url)}">Weiter mit ByCS</a>` : '<p><b>Öffne jetzt den Kurs „probe plattform“ in ByCS und tippe dort auf pathfinder.</b></p>'}
      <p class="u-card-n"><b>Falls ein Popup erlaubt werden muss, dann erlaube es.</b></p><p class="u-card-n">Dieser Hinweis bleibt stehen, bis die Anmeldung geklappt hat.</p></section>`;
  }
  try {
    const r = await api('st_link', { sid: c.sid, sec: c.sec, lti: tok }); await delS('stcard').catch(() => { });
    return stCardOk(r.klasse);
  } catch (er) {
    if (/ungültig|benutzt|verknüpft/.test(er.message || '')) await delS('stcard').catch(() => { });
    return `<section class="u-card err"><div class="u-card-h">Das hat nicht geklappt</div><p>${esc(er.message || 'Fehler')}</p></section>`;
  }
}
const stCardOk = kl => `<section class="u-card ok"><div class="u-card-h">✓ Verknüpft</div><p>Du bist jetzt mit deinem ByCS-Konto erkannt${kl ? ` (Klasse ${esc(kl)})` : ''}. Das Kärtchen brauchst du nicht mehr – gib es deiner Lehrkraft zurück.</p>
  ${/^0?[5-7](\D|$)/.test(String(kl || '').trim()) ? '<p class="u-card-n">In deinen Kurs kommst du wie bisher mit dem QR-Code deiner Lehrkraft.</p>' : '<p class="u-card-n">Deine Kurse erscheinen hier von selbst, sobald sich deine Lehrkraft das nächste Mal bei probe anmeldet. QR-Codes für Kurse kannst du weiterhin scannen.</p>'}</section>`;
/* Wartet die Karte auf ByCS, schaut pathfinder alle 3 s und beim Zurückkommen nach: Die ByCS-Anmeldung öffnet probe oft in einem neuen
   Fenster; dort wird verknüpft. Dieses Fenster zeigt dann ebenfalls „Verknüpft“, statt den Hinweis still verschwinden zu lassen. */
async function stCardCheck() {
  if (!CARDWAIT || DEMO) return;
  const c = await getS('stcard').catch(() => null), tok = await ltiTok();
  if (!c) { CARDWAIT = false; CARD = tok ? stCardOk('') : ''; if (home.hidden === false) drawHome(); return; } // im anderen Fenster schon erledigt
  if (!tok) return;
  CARD = await stCardFlow(); if (home.hidden === false) drawHome();
}
setInterval(() => { if (document.visibilityState === 'visible') stCardCheck(); }, 3000);
addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') stCardCheck(); });

/* ---------- Inbox: Kurse ohne Scan (nur für Kinder, die per Kärtchen mit ByCS verknüpft sind; nicht Jahrgang 5–7) ----------
   pathfinder erzeugt je Gerät ein Schlüsselpaar (privater Teil nicht auslesbar, bleibt in IndexedDB), hinterlegt den öffentlichen Teil an der
   Schüler-ID und holt Päckchen ab, die der Browser einer Lehrkraft dafür verschlossen hat. TRENNUNG: Ein Päckchen darf nur ein
   Kopplungs-Code für einen Unterrichtskurs sein (t === 'kurs', wie ein persönlicher QR-Code) – alles andere wird verworfen.
   Prüfungen und Coaching kommen nie über diesen Weg. */
let INBOX_AT = 0, INBOX_OK = false; // INBOX_OK: über ByCS mit dem Schülerverzeichnis verknüpft, Kurse kommen über die Inbox (nicht Jahrgang 5–7)
async function inboxRun(force = false) {
  if (DEMO || TEST || LEIH || (!force && Date.now() - INBOX_AT < 60e3)) return 0; INBOX_AT = Date.now();
  const tok = await ltiTok(); if (!tok) return 0;
  try {
    let dk = await getS('devkey').catch(() => null), r = await api('st_dev', { lti: tok, ...(dk ? { kid: dk.kid } : {}) });
    const ok = !!(r.linked && r.allowed && !r.revoked); if (ok !== INBOX_OK) { INBOX_OK = ok; putS({ id: 'inboxok', on: ok }).catch(() => { }); }
    if (!ok) return 0;
    if (r.vapid) POST.push = { vapid: r.vapid, on: !!r.push };
    if (!dk) { // privater Schlüssel: nicht exportierbar
      const kp = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, false, ['deriveKey']);
      dk = { id: 'devkey', kid: K.b64(crypto.getRandomValues(new Uint8Array(15))).replace(/\+/g, '-').replace(/\//g, '_'), pub: K.b64(await crypto.subtle.exportKey('spki', kp.publicKey)), priv: kp.privateKey, at: Date.now() }; await putS(dk);
    }
    if (!r.known) r = await api('st_dev', { lti: tok, kid: dk.kid, pub: dk.pub });
    let n = 0; const done = [];
    for (const it of r.items || []) {
      let x = null; try { x = await K.open(dk.priv, it.box); } catch (er) { }
      const ok = x && x.t === 'kurs' && Number.isInteger(x.c) && /^[A-Za-z0-9_-]{22}$/.test(x.s || '') && /^[A-Za-z0-9_-]{22}$/.test(x.k || ''); // nur Unterrichtskurse
      const aw = postFields(x) || msgFields(x); // Auswertung (Titel, Datum, Code, Ablauf) oder Mitteilung (Kürzel, Text, Zeit, Ablauf)
      if (aw) await postAdd(aw, it.box);
      if (ok && !(await allK()).some(k => k.c === x.c)) {
        try { const p = await api('ut_pair', { class: x.c, secret: x.s, lti: tok }); await putK({ c: x.c, token: p.token, k: x.k, v: String(x.v || '').slice(0, 40), n: String(x.n || '').slice(0, 40), at: Date.now(), inbox: 1 }); n++; }
        catch (er) { if (er.offline) continue; } // verbrauchter Code: Päckchen ist erledigt
      }
      done.push(it.id);
    }
    if (done.length) await api('st_dev_ack', { lti: tok, kid: dk.kid, ids: done });
    return n;
  } catch (er) { return 0; }
}

/* ---------- Briefkasten: Post, die die Lehrkraft über die Inbox geschickt hat ----------
   Auswertungen (Titel, Datum, Ergebniscode, Ablauf) und Mitteilungen (Kürzel, Text, Zeitpunkt, Ablauf) – nur auf diesem Gerät (IndexedDB), so
   verschlossen, wie sie ankommen (Geräteschlüssel). Keine eigene PIN (Entscheidung 15.12.2026: der Gerätecode des iPads schützt).
   Weg nach Ablauf: Auswertungen mit der Veröffentlichungsdauer der Prüfung, Mitteilungen spätestens nach 14 Tagen. Push: nur „pathfinder hat Post!“ (play-sw.js). */
const POST = { L: [], open: [], err: '', push: null };
const MSG_MAX = 14 * 86400;
const RC_OK = rc => /^[2-9A-HJKMNP-Z]{4}-[2-9A-HJKMNP-Z]{4}-[2-9A-HJKMNP-Z]{4}$/.test(rc || '');
const postEl = document.createElement('section'); postEl.className = 'u-post'; postEl.setAttribute('aria-label', 'Briefkasten');
async function postLoad() {
  const o = await getS('post').catch(() => null), now = Date.now() / 1000;
  if (await getS('postk').catch(() => null)) await delS('postk').catch(() => { }); // frühere Briefkasten-PIN (14./15.12.2026) wird nicht mehr gebraucht
  const all = o?.v === 2 ? o.L : [], L = all.filter(e => e.p && e.bis > now); // mit der früheren PIN verschlossene Briefe gehen nicht mehr auf
  if (L.length !== all.length && o) await putS({ id: 'post', v: 2, L }).catch(() => { });
  const prev = new Map(POST.open.map(x => [x.h, x])), dk = L.some(e => !prev.has(e.h)) ? await getS('devkey').catch(() => null) : null, O = [];
  for (const e of L) {
    let f = prev.get(e.h); if (!f && dk) try { const x = await K.open(dk.priv, e.p), g = postFields(x) || msgFields(x); if (g) f = { ...g, sent: g.at }; } catch (er) { }
    if (f && f.bis > now) O.push({ ...f, h: e.h, neu: e.neu, at: e.at });
  }
  POST.L = L; POST.open = O;
}
const postSave = () => putS({ id: 'post', v: 2, L: POST.L });
const postHash = async rc => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode('pf-post|' + rc))).slice(0, 8), x => x.toString(16).padStart(2, '0')).join('');
/** aus der Inbox: p = geprüfte Felder, box = das Päckchen (für den Geräteschlüssel verschlossen, so bleibt es liegen) */
async function postAdd(p, box) {
  await postLoad(); const h = await postHash(p.rc || 'm:' + p.id), old = POST.L.find(q => q.h === h);
  if (old) { // nochmal zugestellt (z. B. neu bewertet): wieder als neu zeigen
    old.neu = 1; old.at = Date.now(); old.bis = Math.max(old.bis, p.bis); await postSave();
    const o = POST.open.find(q => q.h === h); if (o) { o.neu = 1; o.at = old.at; o.bis = old.bis; }
    return;
  }
  const e = { h, bis: p.bis, neu: 1, at: Date.now(), p: box };
  POST.L.push(e); await postSave(); POST.open.push({ ...p, sent: p.at, h, neu: 1, at: e.at });
}
/** Mitteilung einer Lehrkraft (seit 15.12.2026): nur Kurs-Nr., Kürzel, Text, Kennung, Zeitpunkt, Ablauf (höchstens 14 Tage) */
const msgFields = x => (x && x.t === 'msg' && Number.isInteger(x.c) && /^[0-9a-f]{16}$/.test(x.id || '') && typeof x.tx === 'string' && x.tx.trim() && Number.isInteger(x.at) && Number.isInteger(x.bis))
  ? { c: x.c, kz: String(x.kz || '').slice(0, 12), tx: x.tx.slice(0, 1000), id: x.id, at: x.at, bis: Math.min(x.bis, x.at + MSG_MAX) } : null;
const postFields = x => (x && x.t === 'ausw' && Number.isInteger(x.c) && RC_OK(x.rc) && Number.isInteger(x.bis))
  ? { c: x.c, ti: String(x.ti || '').slice(0, 80), d: /^\d{4}-\d\d-\d\d$/.test(x.d || '') ? x.d : '', rc: x.rc, bis: x.bis } : null;
const MAILBOX = neu => `<svg viewBox="0 0 64 64" aria-hidden="true"><path d="M14 24a12 12 0 0 1 24 0v20H14z" fill="var(--post-box2)"/><path d="M26 12h18a12 12 0 0 1 12 12v20H38V24a12 12 0 0 0-12-12z" fill="var(--post-box)"/><rect x="14" y="44" width="42" height="5" rx="1.5" fill="var(--post-box)"/><rect x="31" y="49" width="6" height="11" fill="var(--post-pole)"/>${neu ? '<rect x="17" y="17" width="18" height="12" rx="1.5" fill="#fff" stroke="var(--post-line)" stroke-width="1.6" transform="rotate(-12 26 23)"/><path d="M18.5 19.5 26 24l8-5.6" fill="none" stroke="var(--post-line)" stroke-width="1.6" transform="rotate(-12 26 23)"/><path d="M50 6v16" stroke="var(--post-pole)" stroke-width="3" stroke-linecap="round"/><path d="M50 6h9v7h-9z" fill="var(--post-flag)"/>' : '<path d="M50 30v14" stroke="var(--post-pole)" stroke-width="3" stroke-linecap="round"/><path d="M50 37h9v7h-9z" fill="var(--post-flag)" opacity=".55"/>'}</svg>`;
const postDate = d => d ? new Date(d + 'T12:00').toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit' }) : '';
const kursOf = c => { const I = INFO.get(c); return I?.class ? I.class.name + (I.class.fach ? ' ' + I.class.fach : '') : ''; };
const dtOf = t => new Date(t * 1000).toLocaleString('de-DE', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
/** eine Zeile im geöffneten Briefkasten: Auswertung (öffnet die Ergebnisseite) oder Mitteilung (öffnet den Text) */
const postRow = p => p.rc
  ? `<button class="u-post-r" data-postrc="${esc(p.rc)}">${p.neu ? '<i class="u-post-dot" aria-label="neu"></i>' : ''}<span class="u-post-k" aria-hidden="true">📄</span><span class="u-post-t"><b>${esc(p.ti || 'Auswertung')}</b><span class="help">${['Auswertung', kursOf(p.c), postDate(p.d), 'ansehen bis ' + new Date(p.bis * 1000).toLocaleDateString('de-DE')].filter(Boolean).map(esc).join(' · ')}</span></span><span class="u-post-go">Öffnen ›</span></button>`
  : `<button class="u-post-r" data-postmsg="${esc(p.id)}">${p.neu ? '<i class="u-post-dot" aria-label="neu"></i>' : ''}<span class="u-post-k" aria-hidden="true">✉️</span><span class="u-post-t"><b>Mitteilung${p.kz ? ' von ' + esc(p.kz) : ''}</b><span class="u-post-pv">${esc(p.tx.replace(/\s+/g, ' ').slice(0, 90))}${p.tx.length > 90 ? ' …' : ''}</span><span class="help">${[kursOf(p.c), dtOf(p.sent)].filter(Boolean).map(esc).join(' · ')}</span></span><span class="u-post-go">Lesen ›</span></button>`;
const pushAvail = () => !!(POST.push?.vapid && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window && !LEIH && !DEMO && !TEST);
function pushRow() {
  if (!pushAvail()) return '';
  if (POST.push.on && Notification.permission === 'granted') return `<p class="u-post-push help">🔔 Du bekommst eine Mitteilung, wenn Post kommt. <button class="linkbtn" data-pushoff>Ausschalten</button></p>`;
  if (Notification.permission === 'denied') return `<p class="u-post-push help">🔕 Mitteilungen sind für pathfinder ausgeschaltet – ändern kannst du das in den Einstellungen unter „Mitteilungen“.</p>`;
  return `<p class="u-post-push"><button class="btn alt" data-pushon>🔔 Mitteilung, wenn Post kommt</button></p>`;
}
/** Inhalt des Briefkastens (nur, wenn Post da ist) */
function postDraw() {
  const n = POST.open.length, neu = POST.open.filter(p => p.neu).length, err = POST.err ? `<p class="u-post-err" role="alert">${esc(POST.err)}</p>` : '';
  if (!n) { postEl.hidden = true; postEl.innerHTML = ''; return; }
  postEl.hidden = false; postEl.classList.toggle('neu', !!neu);
  postEl.innerHTML = `<div class="u-post-i">${MAILBOX(neu)}</div><div class="u-post-b"><h2>${neu ? (neu === 1 ? 'Post für dich: ein neuer Brief' : `Post für dich: ${neu} neue Briefe`) : 'Dein Briefkasten'}</h2>${err}
    ${POST.open.slice().sort((a, b) => b.neu - a.neu || b.at - a.at).map(postRow).join('')}${pushRow()}</div>`;
}
postEl.addEventListener('click', async ev => {
  const r = ev.target.closest('[data-postrc]'); if (r) { postOpen(r.dataset.postrc); return; }
  const mg = ev.target.closest('[data-postmsg]'); if (mg) { postMsg(mg.dataset.postmsg); return; }
  const on = ev.target.closest('[data-pushon]'), off = ev.target.closest('[data-pushoff]');
  if (on || off) { (on || off).disabled = true; try { await (on ? pushOn() : pushOff()); POST.err = ''; } catch (er) { POST.err = er.message || 'Mitteilungen gehen gerade nicht.'; } postDraw(); }
});
const postSeen = async p => { const e = POST.L.find(x => x.h === p.h); if (e?.neu) { e.neu = 0; p.neu = 0; await postSave(); } try { if (!POST.open.some(x => x.neu)) navigator.clearAppBadge?.(); } catch (er) { } };
/** Ergebnisseite über dem pathfinder öffnen (gleiche Domain); „Schließen“ führt zurück */
async function postOpen(rc) {
  const p = POST.open.find(x => x.rc === rc); if (!p) return; await postSeen(p);
  const w = document.createElement('div'); w.className = 'u-postov'; w.setAttribute('role', 'dialog'); w.setAttribute('aria-label', 'Deine Auswertung');
  w.innerHTML = `<div class="u-postov-bar"><b>Deine Auswertung</b><button class="btn alt" data-postx>Schließen</button></div><iframe src="e.html#${encodeURIComponent(rc)}" title="Deine Auswertung"></iframe>`;
  document.body.appendChild(w); w.querySelector('[data-postx]').onclick = () => { w.remove(); postDraw(); };
}
/** Mitteilung lesen (Text über dem pathfinder) */
async function postMsg(id) {
  const p = POST.open.find(x => x.id === id); if (!p) return; await postSeen(p);
  const w = document.createElement('div'); w.className = 'u-postov u-postmsg'; w.setAttribute('role', 'dialog'); w.setAttribute('aria-label', 'Mitteilung');
  w.innerHTML = `<div class="u-postov-bar"><b>✉️ Mitteilung${p.kz ? ' von ' + esc(p.kz) : ''}</b><button class="btn alt" data-postx>Schließen</button></div>
    <div class="u-postmsg-b"><article class="u-postmsg-c"><p class="help">${[kursOf(p.c), dtOf(p.sent)].filter(Boolean).map(esc).join(' · ')}</p><div class="u-postmsg-t">${esc(p.tx)}</div>
    <p class="help">Diese Mitteilung bleibt bis ${new Date(p.bis * 1000).toLocaleDateString('de-DE')} in deinem Briefkasten. Antworten geht hier nicht – frag deine Lehrkraft in der Stunde.</p></article></div>`;
  document.body.appendChild(w); w.querySelector('[data-postx]').onclick = () => { w.remove(); postDraw(); };
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') document.querySelector('.u-postov')?.remove(); });
/* Push: nur „pathfinder hat Post!“ – Anmeldung beim Push-Dienst des Geräts (Apple), Adresse an den Geräteschlüssel */
const unb64u = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - s.length % 4) % 4)), c => c.charCodeAt(0));
async function swReady(reg) {
  const w = reg.active || reg.waiting || reg.installing; if (reg.active) return reg;
  await new Promise((ok, no) => { const t = setTimeout(() => no(new Error('Mitteilungen: Dienst startet nicht.')), 10e3); w.addEventListener('statechange', () => { if (w.state === 'activated') { clearTimeout(t); ok(); } }); });
  return reg;
}
async function pushOn() {
  const perm = await Notification.requestPermission(); // direkt nach dem Tippen (verlangt iPadOS)
  if (perm !== 'granted') throw new Error('Mitteilungen nicht erlaubt. Ändern kannst du das in den Einstellungen unter „Mitteilungen“ › pathfinder.');
  const reg = await swReady(await navigator.serviceWorker.register('play-sw.js', { scope: './play' }));
  let sub = await reg.pushManager.getSubscription();
  if (!sub) try { sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: unb64u(POST.push.vapid) }); } catch (er) { throw new Error('Mitteilungen gehen auf diesem Gerät gerade nicht. Öffne pathfinder über das Symbol auf dem Home-Bildschirm und versuche es noch einmal.'); }
  const j = sub.toJSON(), tok = await ltiTok(), dk = await getS('devkey').catch(() => null); if (!tok || !dk) throw new Error('Bitte pathfinder über ByCS starten.');
  await api('st_push', { lti: tok, kid: dk.kid, ep: j.endpoint, p256dh: j.keys.p256dh, auth: j.keys.auth }); POST.push.on = true;
}
async function pushOff() {
  try { const reg = await navigator.serviceWorker.getRegistration('./play'); const sub = await reg?.pushManager.getSubscription(); await sub?.unsubscribe(); } catch (e) { }
  const tok = await ltiTok(), dk = await getS('devkey').catch(() => null); if (tok && dk) await api('st_push', { lti: tok, kid: dk.kid, off: 1 }); POST.push.on = false;
}
try { navigator.serviceWorker?.addEventListener('message', ev => { if (ev.data?.t === 'post' && !LEIH && !DEMO && !TEST) inboxRun(true).then(() => drawHome()); }); } catch (e) { }

/* ---------- Start ---------- */
/* Programmdateien zwischenspeichern (play-sw.js): Zurück zur Übersicht lädt die Seite neu – ohne Nachfragen beim Server für jede Datei */
try { if ('serviceWorker' in navigator && isSecureContext) addEventListener('load', () => navigator.serviceWorker.register('play-sw.js', { scope: './play' }).catch(() => { })); } catch (e) { }
(async () => {
  let msg = '', next = null;
  try { next = JSON.parse(sessionStorage.getItem('pfp-next') || 'null'); sessionStorage.removeItem('pfp-next'); } catch (e) { }
  if (location.hash.startsWith('#demo=')) msg = await demoStart();
  else if (!DEMO) { try { if (localStorage.getItem(DEMO_LS) || (await indexedDB.databases?.())?.some(d => d.name === 'probe-unterricht-demo')) await demoClean(); } catch (e) { } }
  if (DEMO) demoBand();
  if (!DEMO && !TEST) { await leihSweepLocal().catch(() => { }); HASICON = !standalone && !!(await getS('hasicon').catch(() => null)); INBOX_OK = !!(await getS('inboxok').catch(() => null))?.on; }
  if (LEIH) { if ((await allK()).length) leihWatch(); else { await leihWipe(LEIH).catch(() => { }); try { sessionStorage.removeItem(LEIH_SS); } catch (e) { } location.reload(); return; } } // Leih-Sitzung ohne Anmeldung: weg damit
  if (location.hash.startsWith('#st=')) await stCardFromHash();
  if (location.hash.startsWith('#lti=') && await ltiFromHash() && !(await allK()).length) msg = standalone ? '<div class="u-hint">Willkommen! Scanne jetzt den QR-Code, den deine Lehrkraft zeigt – dann ist dein Unterricht hier.</div>' : '';
  if (location.hash.startsWith('#t=')) msg = (await joinFromHash()) || '';
  else if (location.hash.startsWith('#u=')) { const p = await pairFromHash(); msg = p?.ok ? `<div class="u-hint">✓ Gekoppelt${p.v ? ` – hallo ${esc(p.v)}!` : ''}</div>` : `<div class="u-hint u-err">${esc(p?.error || 'QR-Code ungültig')}</div>`; }
  else if (location.hash.startsWith('#m=')) msg = await takeMove();
  else if (location.hash) history.replaceState(null, '', location.pathname + TESTQ);
  { CARD = await stCardFlow(); if (CARD) STFLOW = true; } // persönliches Kärtchen (Schülerverzeichnis) mit dem ByCS-Konto verknüpfen
  { const n = await inboxRun(true); if (n) msg += `<div class="u-hint">✓ ${n === 1 ? 'Ein neuer Kurs ist' : n + ' neue Kurse sind'} dazugekommen.</div>`; } // Inbox: Kurse ohne Scan
  if (TEST) await testBand(); // nach dem Koppeln: Name des Testschülers ist dann bekannt
  if (await lockAtStart()) return;
  await prepMove();
  if (next?.c != null) { VIEW.c = next.c; history.replaceState(null, '', here()); history.pushState({ c: next.c }, '', here()); }
  else if ((await allK()).length === 1 && !isSol((await allK())[0])) { /* eine Klasse: gleich hinein */ VIEW.c = (await allK())[0].c; history.replaceState(null, '', here()); history.pushState({ c: VIEW.c }, '', here()); }
  if (next?.j) { VIEW.j = true; history.pushState({ c: VIEW.c, j: 1 }, '', here()); } // zurück aus „Alle meine JPad-Projekte“
  await drawHome(msg); await pollAll(); await drawHome(msg); startPoll();
  projSyncAll(true).then(ch => { if (ch && !home.hidden) drawHome(msg); }).catch(() => { }); // Projekt-Sicherung: auf diesem Gerät fehlende Projekte holen
  if (next?.p) openProject(next.p);
  else if (next?.u && INFO.get(next.c)?.units?.some(u => u.id === next.u)) openUnit(next.c, next.u, 'live'); // aus der Kopfleiste: „Deine Challenge“
  // Leih-iPad: nach der Anmeldung gleich in die Einheit der laufenden Lernzeit, ohne Lernzeit in die einzige offene (sonst wählt das Kind selbst)
  if (LJOIN && !home.hidden && !cur && !J) { const I = INFO.get(LJOIN), L = (I?.units || []).filter(u => !u.paused && !u.submitted && !u.after), u = I?.lz ? L.find(x => x.id === +I.lz.unit) : L.length === 1 ? L[0] : null; if (u) openUnit(LJOIN, u.id, 'live'); }
})();
function startPoll() {
  homeT = setInterval(async () => { if (document.visibilityState === 'visible' && home.hidden === false) { const n = await inboxRun(); await pollAll(); await projSyncAll(false).catch(() => { }); drawHome(n ? `<div class="u-hint">✓ ${n === 1 ? 'Ein neuer Kurs ist' : n + ' neue Kurse sind'} dazugekommen.</div>` : ''); } }, 10000);
}
