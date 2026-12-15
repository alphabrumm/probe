// probe – Schüler-Seite: Einlass mit Namen (und PIN), Prüfung im pathfinder-Abspieler, Zwischenstände, Abgabe, Ergebniscode.
// Antworten und Name gehen nur verschlüsselt an den Server (mit dem öffentlichen Schlüssel der Lehrkraft).
import './icons.js';
import { startPathFinder } from '../vendor/pathfinder/core/pathfinder.js';
import * as K from './crypto.js';
import { nfHdr, nfOk, nfFail, nfBad } from './netstat.js';
import { qrSvg } from './qr.js';
import { readPersonal } from './pqr.js';

const $ = (s, r = document) => r.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const code = (new URLSearchParams(location.search).get('c') || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const SK = 'probe.s.' + code;
/* Schülersicht-Vorschau der Lehrkraft (s.html?vorschau=1, aus probe geöffnet): Prüfung kommt per postMessage vom öffnenden Tab,
   nichts geht an den Server, nichts wird auf dem Gerät gespeichert */
const PREVIEW = new URLSearchParams(location.search).get('vorschau') === '1';
let PDL = null; // Vorschau: Ende der Bearbeitungszeit (Sekunden)
/* Persönlicher QR-Code (#p=…): Name und Schlüssel nur im Browser – gleich aus der Adresszeile nehmen, für Neuladen in der Sitzung merken */
const PK = 'probe.p.' + code;
let personal = readPersonal(location.hash);
try { if (personal) sessionStorage.setItem(PK, JSON.stringify(personal)); else personal = JSON.parse(sessionStorage.getItem(PK) || 'null'); } catch (e) { }
/* Prüfungsschlüssel (#k=… im gemeinsamen QR-Code oder im persönlichen): entschlüsselt die Aufgaben; der Server kennt ihn nicht */
const KK = 'probe.k.' + code;
let ekey = (String(location.hash).match(/[#&]k=([A-Za-z0-9_-]{22})/) || [])[1] || personal?.k || '';
try { if (ekey) sessionStorage.setItem(KK, ekey); else ekey = sessionStorage.getItem(KK) || ''; } catch (e) { }
if (location.hash) history.replaceState(null, '', location.pathname + location.search);
const screen = $('#screen');
let st = load(), info = null, ctx = null, skew = 0, deadline = null, auto = true, dirty = false, timer = null, sending = false, finished = false, lastOk = 0;

/* Lokaler Zwischenstand (für Neuladen und WLAN-Ausfall während der Prüfung). Nach der Abgabe bleibt nur das Nötigste:
   Vorname und Ergebniscode, 30 Tage – Antworten, Prüfung und Anmeldetoken werden gelöscht.
   Kurse mit Leih-iPads (geteilte Geräte): nur „abgegeben“, kein Code, kein Name – den Code bekommt das Kind auf dem Ergebniskärtchen. */
const DAY = 864e5;
// nach der Abgabe: Leih-iPad nichts; mit persönlichem QR-Code (enthält den Ergebniscode) auch kein Code – das Blatt führt zur Ergebnisseite
const slim = s => s.leih ? { done: true, leih: true, ts: s.ts || Date.now() } : { done: true, rc: personal?.r ? null : (s.rc || null), v: s.v || '', ts: s.ts || Date.now() };
function load() { if (PREVIEW) return {}; sweep(); try { return JSON.parse(localStorage.getItem(SK)) || {}; } catch (e) { return {}; } }
function keep() { if (PREVIEW) return; st.ts = Date.now(); if (st.done) { if (st.doc?.id) try { localStorage.removeItem('pathfinder.fortschritt.' + st.doc.id); } catch (e) { } st = slim(st); papps.del(); }
  try { localStorage.setItem(SK, JSON.stringify(st.doc?.papps ? { ...st, doc: { ...st.doc, papps: undefined } } : st)); } catch (e) { } } // Apps der Prüfung (bis 12 MB) nicht im localStorage, sondern in IndexedDB
/** probe-Apps einer Prüfung auf dem Gerät (IndexedDB – zu groß für localStorage), damit die Prüfung auch offline weiterläuft */
/** Apps der Prüfung mit Dateiverweis (große eingebaute Apps) vollständig holen – damit die Prüfung auch offline weiterläuft */
async function inlinePapps(P) {
  const M = await import('../vendor/pathfinder/core/pfpapp.js');
  for (const k of Object.keys(P || {})) { const x = P[k]; if (x?.html && M.appFileOf(x.html)) try { x.html = await M.appFullHtml(x.html); } catch (e) { } }
  return P;
}
const papps = {
  db: () => new Promise((ok, no) => { const r = indexedDB.open('probe-s', 1); r.onupgradeneeded = () => r.result.createObjectStore('papps'); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); }),
  async put(v) { try { const db = await this.db(); await new Promise(ok => { const t = db.transaction('papps', 'readwrite'); t.objectStore('papps').put(v, SK); t.oncomplete = t.onerror = ok; }); } catch (e) { } },
  async get() { try { const db = await this.db(); return await new Promise(ok => { const q = db.transaction('papps').objectStore('papps').get(SK); q.onsuccess = () => ok(q.result || null); q.onerror = () => ok(null); }); } catch (e) { return null; } },
  async del() { try { const db = await this.db(); db.transaction('papps', 'readwrite').objectStore('papps').delete(SK); } catch (e) { } },
};
/** alte Stände aufräumen: abgegebene nach 30 Tagen, liegengebliebene (nie abgegebene) nach 7 Tagen; Abgegebene auf das Nötigste kürzen */
function sweep() {
  try {
    for (const k of Object.keys(localStorage)) {
      if (!k.startsWith('probe.s.')) continue;
      let o; try { o = JSON.parse(localStorage.getItem(k)) || {}; } catch (e) { localStorage.removeItem(k); continue; }
      const age = Date.now() - (o.ts || 0);
      if (o.done) { if (o.ts && age > 30 * DAY) localStorage.removeItem(k); else if (Object.keys(o).some(x => !['done', 'rc', 'v', 'ts', 'leih'].includes(x)) || (o.leih && (o.rc || o.v))) localStorage.setItem(k, JSON.stringify(slim(o))); }
      else if (o.ts && age > 7 * DAY) localStorage.removeItem(k);
    }
    // Fortschritt des Prüfungs-Players (enthält Antworten): nur behalten, solange eine Prüfung auf diesem Gerät läuft
    const running = Object.keys(localStorage).some(k => { if (!k.startsWith('probe.s.')) return false; try { return !JSON.parse(localStorage.getItem(k)).done; } catch (e) { return false; } });
    if (!running) for (const k of Object.keys(localStorage)) if (k.startsWith('pathfinder.fortschritt.')) localStorage.removeItem(k);
  } catch (e) { }
}
/** Prüfungsmodus: pathfinder-Kopplungen dieses Browsers (gleiche Adresse) – der Server sperrt sie mit, solange die Prüfung offen ist */
async function playTokens() {
  try {
    return await Promise.race([new Promise(ok => setTimeout(() => ok([]), 800)), new Promise(ok => {
      const q = indexedDB.open('probe-unterricht');
      q.onsuccess = () => { const db = q.result; if (!db.objectStoreNames.contains('k')) { db.close(); return ok([]); }
        const g = db.transaction('k').objectStore('k').getAll(); g.onsuccess = () => { db.close(); ok((g.result || []).map(k => k.token).filter(t => /^[0-9a-f]{48}$/.test(t || ''))); }; g.onerror = () => ok([]); };
      q.onerror = q.onblocked = () => ok([]);
    })]);
  } catch (e) { return []; }
}
class Offline extends Error { }
async function api(a, data = {}) {
  if (PREVIEW) return { ok: true, saved: true, pid: 0, status: a === 'p_save' && data.final ? 'abgegeben' : 'aktiv', exam_status: 'offen', deadline: PDL, auto: true, now: Date.now() / 1000 };
  let r, j; const nh = nfHdr();
  try { r = await fetch('api.php', { method: 'POST', headers: { 'Content-Type': 'application/json', ...nh }, body: JSON.stringify({ a, code, ...data }), cache: 'no-store' }); }
  catch (e) { nfFail(); throw new Offline('Keine Verbindung'); }
  try { j = await r.json(); } catch (e) { nfBad(r.status); throw new Offline('Server antwortet nicht'); }
  nfOk(nh);
  if (!j.ok && r.status === 503 && j.busy) throw new Offline('Server kurz ausgelastet'); // wie ein kurzer Verbindungsausfall: Antworten bleiben auf dem Gerät, probe sendet erneut
  if (!j.ok) { const er = new Error(j.error || 'Fehler'); er.status = r.status; throw er; }
  return j;
}
class NoKey extends Error { }
/** Aufgaben entschlüsseln (alte Prüfungen kommen noch unverschlüsselt) */
async function docOf(r) {
  if (!r.doc_enc) return r;
  const k = ekey || st.k; if (!k) throw new NoKey('Der Link ist unvollständig.');
  try { r.doc = await K.openExamDoc(k, r.doc_enc); } catch (e) { throw new NoKey('Die Aufgaben lassen sich mit diesem QR-Code nicht öffnen.'); }
  delete r.doc_enc; st.k = k; return r;
}
const noKey = msg => show(`<img class="ic" src="app/themes/gelb.svg" alt=""><h2>Bitte den QR-Code neu scannen</h2><p class="err">${esc(msg)}</p><p class="help">Scanne den QR-Code deiner Lehrkraft (oder deinen persönlichen QR-Code) mit der Kamera – nicht den Link abtippen.</p>`);
const show = html => { screen.hidden = false; screen.className = 'screen'; screen.innerHTML = `<div class="card">${html}</div>`; };
const resultLink = () => new URL('e.html', location.href).href.replace(/[?#].*$/, '') + '#' + st.rc;

/* ---------- Start ---------- */
async function boot() {
  if (PREVIEW) return previewBoot();
  if (!code) { show('<h2>Kein Prüfungscode</h2><p class="help">Scanne den QR-Code deiner Lehrkraft.</p>'); return; }
  if (st.done) { done('', true); return; }
  try {
    if (st.token) {
      const r = await api('p_resume', { token: st.token });
      if ('leih' in r) st.leih = !!r.leih;
      if (r.status === 'abgegeben' || ['beendet', 'veroeffentlicht'].includes(r.exam_status)) { st.done = true; keep(); done('', true); return; }
      return run(await docOf(r));
    }
    info = await api('p_info');
    if (info.exam.enc && !ekey && info.exam.status === 'offen') { noKey('Der Link ist unvollständig.'); return; }
    if (info.doc_enc) { await docOf({ doc_enc: info.doc_enc }); delete info.doc_enc; } // passt der Schlüssel? (sonst NoKey vor der Anmeldung)
    joinForm();
  } catch (e) {
    if (e instanceof NoKey) { noKey(e.message); return; }
    if (e instanceof Offline && st.token && st.doc) return run({ doc: { ...st.doc, ...(await papps.get().then(p => p ? { papps: p } : {})) }, pub_key: st.pub, deadline: st.deadline, auto: st.auto !== false, now: Math.round(Date.now() / 1000), exam_status: 'offen', status: 'aktiv' }, true);
    show(`<img class="ic" src="app/themes/gelb.svg" alt=""><h2>Prüfung nicht erreichbar</h2><p class="err">${esc(e.message)}</p><button class="btn alt" onclick="location.reload()">Nochmal versuchen</button>`);
  }
}
function joinForm() {
  const x = info.exam;
  const me = personal ? `<div class="me">👤 <b>${esc(personal.v)} ${esc(personal.n)}</b></div>` : '';
  if (personal?.r && x.status === 'veroeffentlicht') { location.replace(new URL('e.html', location.href).href.replace(/[?#].*$/, '') + '#' + personal.r); return; } // persönlicher QR-Code nach der Freigabe: führt direkt zum eigenen Ergebnis
  if (x.status !== 'offen' || !x.join_open) { show(`<img class="ic" src="app/themes/gelb.svg" alt="">${me}<h2>${x.status === 'offen' ? 'Einlass geschlossen' : x.status === 'entwurf' || x.status === 'geschlossen' ? 'Die Prüfung ist nicht geöffnet' : 'Die Prüfung ist beendet'}</h2><p class="meta">${esc(x.klasse)} · ${esc(x.fach)} · ${esc(x.art)}</p><p class="help">${personal && x.status === 'entwurf' ? 'Deine Lehrkraft startet die Prüfung gleich. Tippe dann auf „Nochmal versuchen“ – du musst nicht neu scannen.' : 'Bitte melde dich bei deiner Lehrkraft.'}</p><button class="btn alt" onclick="location.reload()">Nochmal versuchen</button>`); return; }
  show(`<img class="ic" src="app/themes/gelb.svg" alt=""><h1>${esc(x.titel || 'Prüfung')}</h1><p class="meta">${esc(x.klasse)} · ${esc(x.fach)} · ${esc(x.art)}${x.dauer ? ` · ${x.dauer} Minuten` : ''}</p>
    <form id="f" style="display:contents">${personal ? `${me}<p class="help">Du meldest dich mit deinem persönlichen QR-Code an. Nicht du? Bitte melde dich bei deiner Lehrkraft.</p>` : `<label>Vorname<input id="v" autocomplete="given-name" autocapitalize="words" required></label>
    <label>Nachname<input id="n" autocomplete="family-name" autocapitalize="words" required></label>`}
    ${x.pin_on ? '<label>PIN (steht an der Tafel)<input id="pin" class="pin" inputmode="numeric" pattern="[0-9]*" maxlength="4" autocomplete="off" required></label>' : ''}
    ${personal ? '' : '<p class="help">Gib deinen richtigen Namen ein – so ordnet deine Lehrkraft deine Arbeit zu.</p>'}
    <div class="err" id="err"></div><button class="btn">Prüfung beginnen</button></form>`);
  ($('#v') || $('#pin'))?.focus();
  $('#f').onsubmit = async ev => {
    ev.preventDefault(); const b = $('#f .btn'); b.disabled = true; $('#err').textContent = '';
    const v = personal ? personal.v : $('#v').value.trim(), n = personal ? personal.n : $('#n').value.trim();
    try {
      const rc = personal?.r || K.resultCode(), identity_enc = await K.seal(info.pub_key, personal ? { v, n, rc, t: personal.t } : { v, n, rc });
      const r = await docOf(await api('p_join', { pin: $('#pin')?.value || '', identity_enc, play: await playTokens() }));
      st = { k: st.k || ekey, token: r.token, pid: r.pid, rc, v, n, pub: r.pub_key, identity_enc, answers: {}, fokus: 0, doc: r.doc, deadline: r.deadline, auto: r.auto !== false, leih: !!(r.leih ?? info.exam.leih) };
      keep(); run(r);
    } catch (e) { $('#err').textContent = e.message; b.disabled = false; }
  };
}

/* ---------- Prüfung ---------- */
function run(r, offline = false) {
  st.doc = r.doc; st.pub = r.pub_key; keep(); if (r.doc?.papps && !offline && !PREVIEW) inlinePapps(r.doc.papps).then(p => papps.put(p)); // eingebaute Apps (Verweis) für offline vollständig ablegen
  skew = (r.now || Date.now() / 1000) - Date.now() / 1000;
  setDeadline(r.deadline, r.auto);
  screen.hidden = true; $('#app').hidden = false; $('#sbar').hidden = false;
  const D = r.doc; $('#sbT').textContent = [D.kicker, D.title].filter(Boolean).map(s => s.replace(/<[^>]*>/g, '')).join(' · ') || 'Prüfung';
  if (r.apps) { st.apps = r.apps; keep(); }
  ctx = startPathFinder({
    player: true, doc: D, storage: 'probe-s', appName: 'probe', logo: 'app/themes/gelb.svg', heroLogo: false, answers: st.answers || {}, apps: st.apps || undefined,
    host: {
      onAnswer: (id, v, all) => { st.answers = all; keep(); dirty = true; clearTimeout(timer); timer = setTimeout(() => send(false), 3000); saveLabel(); },
      submit: async () => { await send(true); },
      studentName: () => `${st.v} ${st.n}`, examToken: () => String(st.token || '').slice(0, 16),
    }
  });
  if (offline) saveLabel(true);
  // alle 20 s speichern bzw. nachfragen; in den letzten 2 Minuten alle 5 s, damit eine Verlängerung rechtzeitig ankommt
  let n = 0; setInterval(() => { n++; const near = deadline && deadline - (Date.now() / 1000 + skew) < 120; if (n % 4 && !near) return; if (dirty) send(false); else ping(); }, 5000);
  setInterval(tick, 1000); tick();
  fullscreenScroll();
  status(r);
}
/* Fotos handschriftlicher Lösungen: einzeln und nur einmal hochladen (p_photo), in den Antworten steht nur „ref:<h>“.
   h = Hash über Token und Bild – gleiches Bild, gleicher Verweis; über Teilnehmer hinweg nicht vergleichbar. st.phOk: schon angekommene Fotos. */
const PHOTO_RE = /^data:image\/(png|jpeg);base64,/, phCache = new Map();
async function phHash(img) {
  let h = phCache.get(img); if (h) return h;
  const d = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(st.token + '|' + img)));
  h = [...d.slice(0, 16)].map(b => b.toString(16).padStart(2, '0')).join(''); phCache.set(img, h); return h;
}
async function splitAnswers(all) {
  const out = {}, refs = [], ups = [], ok = new Set(st.phOk || []);
  for (const [k, v] of Object.entries(all || {})) {
    if (v && typeof v === 'object' && !Array.isArray(v) && typeof v.img === 'string' && PHOTO_RE.test(v.img)) {
      const h = await phHash(v.img); out[k] = { ...v, img: 'ref:' + h }; if (!refs.includes(h)) refs.push(h); if (!ok.has(h) && !ups.some(u => u.h === h)) ups.push({ h, img: v.img });
    } else out[k] = v;
  }
  return { out, refs, ups };
}
async function send(final) {
  if (sending && !final) return; sending = true; clearTimeout(timer);
  // Programmier-Aufgaben (JPad …): bei der Abgabe den letzten Stand aus der App holen
  if (final) { try { await ctx?.flushApp?.(); await ctx?.closeApp?.(); } catch (e) { } }
  if (PREVIEW) { const r = await api('p_save', { final }); dirty = false; lastOk = Date.now(); saveLabel(); status(r, final); sending = false; return; }
  try {
    let r;
    for (let tries = 0; tries < 3; tries++) {
      const { out, refs, ups } = await splitAnswers(st.answers);
      for (const u of ups) { // neue Fotos zuerst – der Server nimmt keine Antworten an, die auf ein fehlendes Foto zeigen
        const q = await api('p_photo', { token: st.token, h: u.h, enc: await K.seal(st.pub, { img: u.img }), fokus: st.fokus || 0 });
        if (!q.saved) { saveLabel(); status(q, final); return; }
        st.phOk = [...new Set([...(st.phOk || []), u.h])]; keep();
      }
      const answers_enc = await K.seal(st.pub, { answers: out, at: Date.now() });
      let prog_enc; try { const pr = ctx?.examProgress?.(); if (pr) prog_enc = await K.seal(st.pub, pr); } catch (e) { } // Fortschritt fürs Dashboard der Lehrkraft (nur sie kann ihn lesen)
      r = await api('p_save', { token: st.token, answers_enc, refs, ...(prog_enc ? { prog_enc } : {}), final: final ? 1 : 0, fokus: st.fokus || 0 });
      if (!r.missing?.length) { st.phOk = refs; keep(); break; } // angekommen: nur noch diese Fotos liegen auf dem Server
      st.phOk = (st.phOk || []).filter(h => !r.missing.includes(h)); keep(); // Foto fehlt auf dem Server: noch einmal hochladen
    }
    if (r.saved) { dirty = false; lastOk = Date.now(); }
    saveLabel(); status(r, final);
  } catch (e) {
    if (e instanceof Offline) { saveLabel(true); if (final) { st.pendingFinal = true; keep(); offlineFinal(); } }
    else if (e.status === 409) { st.done = true; keep(); done(); }
    else saveLabel(true, e.message);
  } finally { sending = false; }
}
async function ping() {
  if (st.pendingFinal) return send(true);
  try { const r = await api('p_ping', { token: st.token, fokus: st.fokus || 0 }); lastOk = Date.now(); saveLabel(); status(r); } catch (e) { if (e instanceof Offline) saveLabel(true); }
}
function status(r, final = false) {
  if (r.deadline !== undefined) setDeadline(r.deadline, r.auto);
  if (r.now) skew = r.now - Date.now() / 1000;
  if (final && r.saved || r.status === 'abgegeben' || ['beendet', 'veroeffentlicht'].includes(r.exam_status)) { st.done = true; st.pendingFinal = false; keep(); done(r.late ? 'Die Zeit war abgelaufen – dein letzter gespeicherter Stand wurde abgegeben.' : ''); return; }
  if (r.exam_status === 'geschlossen') { screen.hidden = false; screen.className = 'screen over'; screen.innerHTML = '<div class="card"><h2>⏸ Prüfung angehalten</h2><p>Deine Lehrkraft hat die Prüfung kurz geschlossen. Deine Antworten sind gespeichert. Bitte warte.</p></div>'; }
  else if (!finished && !screen.innerHTML.includes('offline')) screen.hidden = true;
}
function setDeadline(d, a) {
  const old = deadline; deadline = d || null; $('#sbTime').hidden = !deadline;
  if (a !== undefined) { auto = a !== false; if (st.auto !== auto || st.deadline !== deadline) { st.auto = auto; st.deadline = deadline; keep(); } }
  if (old && deadline && deadline - old >= 60 && !finished) note(`⏱ Die Zeit wurde um ${Math.round((deadline - old) / 60)} min verlängert.`);
}
let checking = false;
function tick() {
  if (!deadline || finished) return;
  const left = Math.round(deadline - (Date.now() / 1000 + skew)), t = $('#sbTime');
  t.textContent = left > 0 ? `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}` : '0:00';
  t.classList.toggle('warn', left <= 300);
  t.title = auto ? 'Bei 0:00 wird automatisch abgegeben.' : 'Bei 0:00 arbeitest du weiter, bis deine Lehrkraft die Prüfung beendet.';
  for (const c of document.querySelectorAll('[data-pf-clock]')) { c.hidden = false; c.textContent = t.textContent; c.title = t.title; c.classList.toggle('warn', left <= 300); } // Restzeit auch in App-Fenstern (FlowPad, JPad …)
  if (left > 0 || st.autoDone || checking) return;
  if (!auto) { if (!st.zeroNoted) { st.zeroNoted = true; keep(); if (dirty) send(false); note('⏰ Die Zeit ist um. Arbeite weiter, bis deine Lehrkraft die Prüfung beendet.', 8000); } return; }
  // vor der automatischen Abgabe kurz nachfragen: Vielleicht wurde gerade verlängert oder die automatische Abgabe ausgeschaltet
  checking = true;
  api('p_ping', { token: st.token, fokus: st.fokus || 0 }).then(r => { lastOk = Date.now(); status(r); }).catch(() => { }).finally(() => {
    checking = false;
    if (finished || !auto || Math.round(deadline - (Date.now() / 1000 + skew)) > 0) return;
    st.autoDone = true; keep(); send(true);
  });
}
function note(msg, ms = 6000) {
  let el = $('#sNote'); if (!el) { el = document.createElement('div'); el.id = 'sNote'; el.className = 's-note'; document.body.appendChild(el); }
  el.textContent = msg; el.hidden = false; clearTimeout(note.t); note.t = setTimeout(() => { el.hidden = true; }, ms);
}
function saveLabel(off = false, msg = '') {
  const el = $('#sbSave');
  if (PREVIEW) { el.className = 'sb-save'; el.textContent = 'Vorschau – nichts wird gespeichert'; return; }
  if (off) { el.className = 'sb-save off'; el.textContent = msg || 'offline – wird nachgereicht'; return; }
  el.className = 'sb-save'; el.textContent = dirty ? 'wird gespeichert …' : lastOk ? '✓ gespeichert ' + new Date(lastOk).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' }) : '';
}
function offlineFinal() {
  show(`<h2>Keine Verbindung</h2><p>Deine Abgabe wird gesendet, sobald das Internet wieder da ist. Lass diese Seite offen.</p>
    <p class="help">Zur Sicherheit: Speichere ${st.leih ? 'die Abgabe' : 'das Protokoll oder die Abgabe'} als Datei und gib sie deiner Lehrkraft (z. B. per AirDrop).</p>
    ${st.leih ? '' : '<button class="btn alt" id="p1">📄 Protokoll (PDF)</button>'}<button class="btn alt" id="p2">⇩ Abgabe als Datei</button><span hidden>offline</span>`);
  $('#p1') && ($('#p1').onclick = () => ctx?.examProtocol()); $('#p2').onclick = exportFile; // Leih-iPad: kein Klartext-Protokoll (bliebe in „Dateien“); die Abgabe-Datei ist für die Lehrkraft verschlüsselt
  const t = setInterval(async () => { if (!st.pendingFinal) { clearInterval(t); return; } await send(true); }, 10000);
}

/* ---------- Schülersicht-Vorschau ---------- */
function previewBoot() {
  show('<img class="ic" src="app/themes/gelb.svg" alt=""><h2>Schülersicht wird geladen …</h2><p class="help">Diese Seite wurde aus probe geöffnet und bekommt die Prüfung von dort.</p>');
  const band = document.createElement('div'); band.className = 's-preview'; band.textContent = 'Vorschau der Lehrkraft – nichts wird gespeichert oder gesendet'; document.body.appendChild(band);
  addEventListener('message', ev => {
    const m = ev.data; if (ev.origin !== location.origin || m?.type !== 'probe-vorschau' || !m.doc || ctx) return;
    document.title = 'Vorschau · ' + (m.titel || 'Prüfung');
    PDL = m.dauer ? Math.round(Date.now() / 1000) + m.dauer * 60 : null;
    st = { v: 'Vorschau', n: '', answers: {}, fokus: 0 };
    run({ doc: m.doc, pub_key: null, deadline: PDL, auto: true, now: Date.now() / 1000 });
  });
  const ask = () => { try { window.opener?.postMessage({ type: 'probe-vorschau', ready: true }, location.origin); } catch (e) { } };
  ask(); const t = setInterval(() => { if (ctx) clearInterval(t); else ask(); }, 700);
  setTimeout(() => { if (!ctx && !window.opener) show('<img class="ic" src="app/themes/gelb.svg" alt=""><h2>Vorschau nicht verfügbar</h2><p class="help">Öffne die Schülersicht in probe über den Knopf „▶ Schülersicht“ bei der Prüfung.</p>'); }, 2500);
}

/* ---------- Nach der Abgabe ---------- */
function done(note = '', later = false) {
  finished = true; $('#app').hidden = true; $('#sbar').hidden = true; ctx?.closeApp?.();
  if (PREVIEW) { show(`<img class="ic" src="app/themes/gelb.svg" alt=""><h1>Vorschau beendet</h1><p>In der echten Prüfung wäre jetzt abgegeben. Kinder mit persönlichem QR-Code sehen dann nur „Abgegeben“ (das Blatt führt nach der Freigabe zur Ergebnisseite), die anderen ihren Ergebniscode zum Aufschreiben.</p>
      <p class="help">Es wurde nichts gespeichert oder gesendet.</p><div class="btns"><button class="btn" id="again">Nochmal von vorn</button></div>`); $('#again').onclick = () => location.reload(); return; }
  if (st.leih) { // Leih-iPad: kein Code, kein QR, kein Screenshot – auf dem geteilten Gerät bleibt nichts, was zur Ergebnisseite führt
    show(`<img class="ic" src="app/themes/gelb.svg" alt=""><h1>✓ Abgegeben</h1>${note ? `<p class="help">${esc(note)}</p>` : ''}
      <p>${later ? 'Diese Prüfung wurde auf diesem iPad abgegeben.' : 'Danke! Deine Prüfung ist abgegeben.'}</p>
      <div class="shot leih">Deinen <b>Ergebniscode</b> bekommst du von deiner Lehrkraft auf einem Kärtchen.</div>
      <p class="help">Auf diesem iPad bleibt nichts gespeichert – weder dein Name noch deine Antworten. Du kannst es jetzt zurückgeben.</p>`);
    return;
  }
  if (personal?.r) { // persönlicher QR-Code: kein Code auf dem Gerät, kein Screenshot – das Blatt (und ggf. der Briefkasten in pathfinder) führt zur Ergebnisseite
    show(`<img class="ic" src="app/themes/gelb.svg" alt=""><h1>✓ Abgegeben</h1>${note ? `<p class="help">${esc(note)}</p>` : ''}
      <p>${later ? 'Diese Prüfung wurde auf diesem Gerät abgegeben.' : `${st.v ? `Danke, ${esc(st.v)}! ` : 'Danke! '}Deine Prüfung ist abgegeben.`}</p>
      <div class="shot leih">Deine Ergebnisse siehst du nach der Korrektur mit deinem <b>persönlichen QR-Code</b> – dem Blatt, mit dem du in die Prüfung gekommen bist. Heb es gut auf.</div>
      <p class="help">Ist dein Kärtchen mit ByCS verknüpft, kommt die Auswertung zusätzlich in deinen Briefkasten in pathfinder.</p>`);
    return;
  }
  const link = resultLink();
  if (later && st.rc) { // erneuter Aufruf (vielleicht durch eine andere Person am selben iPad): Code erst auf Tipp zeigen
    show(`<img class="ic" src="app/themes/gelb.svg" alt=""><h1>✓ Abgegeben</h1><p>${st.v ? `Diese Prüfung hat <b>${esc(st.v)}</b> auf diesem Gerät abgegeben.` : 'Diese Prüfung wurde auf diesem Gerät abgegeben.'}</p>
      <div class="btns" style="display:grid;gap:10px"><button class="btn" id="showRc">${st.v ? `Ich bin ${esc(st.v)}: ` : ''}Ergebniscode anzeigen</button><button class="btn alt" id="other">${st.v ? `Nicht ${esc(st.v)}? ` : ''}Neu anmelden</button></div>`);
    $('#showRc').onclick = () => done('', false);
    $('#other').onclick = () => { try { localStorage.removeItem(SK); sessionStorage.removeItem(PK); } catch (e) { } location.reload(); };
    return;
  }
  show(`<img class="ic" src="app/themes/gelb.svg" alt=""><h1>✓ Abgegeben</h1>${note ? `<p class="help">${esc(note)}</p>` : ''}
    <p>${st.v ? `Danke, ${esc(st.v)}! ` : ''}Mit diesem <b>Ergebniscode</b> siehst du später deine Ergebnisse:</p>
    <div class="code">${esc(st.rc || '–')}</div>
    <div class="qr">${st.rc ? qrSvg(link) : ''}</div><div class="link">${esc(link)}</div>
    <div class="shot">✏️ Schreib dir den Code auf. Vergessen? Deine Lehrkraft kann ihn dir auf einem Kärtchen geben.</div>
    <p class="help">Der Code bleibt 30 Tage auf diesem Gerät gespeichert, deine Antworten nicht. Ohne den Code kann niemand deine Ergebnisseite öffnen.</p>`);
}

/* ---------- Notfall: Abgabe als Datei, Vollbild ---------- */
async function exportFile() {
  try {
    const f = { probe: 'abgabe', v: 1, code, pid: st.pid, identity_enc: st.identity_enc, answers_enc: await K.seal(st.pub, { answers: st.answers || {}, at: Date.now() }), at: new Date().toISOString() };
    const url = URL.createObjectURL(new Blob([JSON.stringify(f)], { type: 'application/json' }));
    const a = document.createElement('a'); a.href = url; a.download = st.leih ? `Abgabe_${code}_${st.pid || ''}.json` /* Leih-iPad: kein Name im Dateinamen (bliebe in „Dateien“) */ : `Abgabe_${(st.n || 'Schueler').replace(/[^\wäöüÄÖÜß-]+/g, '_')}_${(st.v || '').replace(/[^\wäöüÄÖÜß-]+/g, '_')}.json`;
    document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(url); a.remove(); }, 4000);
  } catch (e) { alert('Das hat nicht geklappt: ' + e.message); }
}
$('#sbProt').onclick = () => ctx?.examProtocol();
$('#sbExp').onclick = exportFile;
$('#sbFull').onclick = () => {
  const d = document, el = d.documentElement;
  if (d.fullscreenElement || d.webkitFullscreenElement) (d.exitFullscreen || d.webkitExitFullscreen).call(d);
  else (el.requestFullscreen || el.webkitRequestFullscreen)?.call(el);
};
/** Im Vollbild: der innere Bereich steht nie ganz oben oder unten – sonst beendet die Wischgeste in Safari das Vollbild */
function fullscreenScroll() {
  const sc = $('#scroll');
  const nudge = () => { if (!(document.fullscreenElement || document.webkitFullscreenElement)) return; const max = sc.scrollHeight - sc.clientHeight; if (max < 4) return; if (sc.scrollTop < 1) sc.scrollTop = 1; else if (sc.scrollTop > max - 1) sc.scrollTop = max - 1; };
  sc.addEventListener('scroll', () => { clearTimeout(sc._n); sc._n = setTimeout(nudge, 80); }, { passive: true });
  document.addEventListener('fullscreenchange', nudge); document.addEventListener('webkitfullscreenchange', nudge);
}
// Fokusverlust: Verlässt der Schüler den Browser, sieht es die Lehrkraft
// Kamera für eine handschriftliche Aufgabe (pathfinder setzt data-pf-camera beim Öffnen): kein Fokuswechsel
const camOpen = () => { const t = +document.documentElement.getAttribute('data-pf-camera') || 0; return t && Date.now() - t < 5 * 60e3; };
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden' && st.token && !st.done && !camOpen()) { st.fokus = (st.fokus || 0) + 1; keep(); dirty = true; send(false); }
  if (document.visibilityState === 'visible' && camOpen()) setTimeout(() => document.documentElement.removeAttribute('data-pf-camera'), 1500); });
addEventListener('online', () => { if (st.token && !st.done) send(!!st.pendingFinal); });

boot();
