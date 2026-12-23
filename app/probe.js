// probe – Oberfläche: Einrichtung, Anmeldung, Prüfungen der Lehrkraft, Admin.
// Alles Persönliche (Schülernamen, Inhalte mit Lösungen) wird hier im Browser verschlüsselt, bevor es zum Server geht.
import { ic } from './icons.js';
import { tip, ensureTokens, keepTokens, qrSheetPdf } from './pqr.js';
import * as K from './crypto.js';
import { mountCode, renewCode, recGate, secCheck } from './wcode.js';
import { nfHdr, nfOk, nfFail, nfBad } from './netstat.js';
import { viewLive, viewEval, stopLive } from './run.js';
import { viewRespList, viewResp, viewArchiv, respChip } from './resp.js';
import { showPdf } from './pdf.js';
import { viewCoachingList, viewCoaching, viewBerater, coachingHint, tabsHtml } from './coaching.js';
import { viewSurveyList, viewSurvey } from './umfragen.js';
import { viewTalks, talksHint } from './gespraeche.js';
import { viewClass, classForm, loadClass } from './klassen.js';
import { viewUnterricht, viewUClass, menuWire } from './unterricht.js';
import { dotHtml, glassesHtml, legendHtml, archivable, archiveExams, importExams } from './archiv.js';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const main = $('#main');
const S = { user: null, csrf: '', keys: null, priv: null, catalog: null, sj: null };
/* Demo-Fenster (Demo & Tour): eigene Sitzung je Tab – sessionStorage gilt nur für diesen Tab */
const ss = (k, v) => { try { if (v === undefined) return sessionStorage.getItem(k); if (v === null) sessionStorage.removeItem(k); else sessionStorage.setItem(k, v); } catch (e) { return null; } };
const DEMO_TAB = () => ss('probe.demotab') === '1';
const PP_ARTEN = ['AKL', 'Kurzarbeit', 'Schulaufgabe']; // erscheinen im Prüfungsplan der Klasse, sobald „Termin steht“ an ist
const ARTEN = { 'Übungsprüfung': 'Übungsprüfung', AKL: 'AKL (angekündigter kleiner Leistungsnachweis)', Kurzarbeit: 'Kurzarbeit', Schulaufgabe: 'Schulaufgabe' };
const fmtDate = d => d ? new Date(d + 'T12:00:00').toLocaleDateString('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric' }) : '';
const fmtPts = x => String(Math.round((+x || 0) * 100) / 100).replace('.', ',');

/* ---------- Server ---------- */
// Datenbank kurz blockiert (503 „busy“): diese Aktionen ändern nichts bzw. lassen sich gefahrlos wiederholen – still bis zu 2× neu versuchen
const BUSY_RETRY = new Set(['login', 'status', 'unlock_check', 'exam_live', 'ut_status', 'exam_get', 'lp_list', 'exam_student']);
async function api(a, data = {}, again = false) {
  let r, j;
  for (let n = 0; ; n++) {
    const nh = nfHdr(); r = null;
    try {
      r = await fetch('api.php', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-Probe-CSRF': S.csrf || '', ...(DEMO_TAB() ? { 'X-Probe-Tab': 'demo' } : {}), ...nh }, body: JSON.stringify({ a, ...data }) });
      j = await r.json(); nfOk(nh);
    } catch (e) { if (r) nfBad(r.status); else nfFail(); throw new Error(r ? `Der Server antwortet nicht richtig (${r.status}). Bitte gleich noch einmal versuchen.` : 'Keine Verbindung zum Server.'); }
    if (!(r.status === 503 && j?.busy && BUSY_RETRY.has(a) && n < 2)) break;
    await new Promise(ok => setTimeout(ok, 700 + n * 900));
  }
  if (r.status === 401 && !['login', 'unlock_check', 'change_password'].includes(a)) { S.user = null; S.priv = null; boot(); throw new Error(j.error || 'Bitte anmelden'); }
  if (r.status === 403 && !again && S.user && /Sitzung abgelaufen/.test(j.error || '')) { // in einem anderen Tab neu angemeldet: Schutzschlüssel still abgleichen
    try { const st = await (await fetch('api.php', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ a: 'status' }) })).json();
      if (st?.ok && st.user && st.csrf && st.user.kuerzel === S.user.kuerzel) { S.csrf = st.csrf; return api(a, data, true); } } catch (e) { }
  }
  if (!j.ok) throw Object.assign(new Error(j.error || 'Fehler'), { status: r.status });
  if (S.names?.size) fillNames(j);
  return j;
}
/** Namen der Lehrkräfte aus der verschlüsselten Liste einsetzen (der Server kennt nur Kürzel; lknamen.js) */
function fillNames(o, d = 0) {
  if (!o || typeof o !== 'object' || d > 12) return; const M = S.names, g = k => typeof k === 'string' ? M.get(k.toLowerCase()) : null;
  if (Array.isArray(o)) { for (const x of o) fillNames(x, d + 1); return; }
  let n;
  if ('name' in o && (n = g(o.kuerzel)) && o.name !== n) { if (!('name_srv' in o)) o.name_srv = o.name; o.name = n; }
  if ('to_name' in o && (n = g(o.to_kuerzel))) o.to_name = n;
  for (const f of ['lehrkraft', 'signer', 'author', 'owner', 'von']) { const k = o[f + '_k']; if ((n = g(k))) o[f] = String(o[f] || '').endsWith(`(${k})`) ? `${n} (${k})` : n; }
  for (const v of Object.values(o)) if (v && typeof v === 'object') fillNames(v, d + 1);
}

/* ---------- kleine Bausteine ---------- */
function toast(msg, ms = 3200) { $$('.toast').forEach(x => x.remove()); const t = document.createElement('div'); t.className = 'toast'; t.innerHTML = msg; document.body.appendChild(t); setTimeout(() => t.remove(), ms); }
function busy(text) { const b = document.createElement('div'); b.className = 'busy'; b.innerHTML = `<span>${esc(text)}</span>`; document.body.appendChild(b); return () => b.remove(); }
function dialog(title, body, { wide = false, onClose = null } = {}) {
  const bd = document.createElement('div'); bd.className = 'dlg-bd';
  bd.innerHTML = `<div class="dlg" role="dialog" aria-modal="true"${wide ? ' style="width:min(760px,100%)"' : ''}><header><b>${title}</b><button class="btn ghost sm" data-close aria-label="Schließen">✕</button></header><div class="body">${body}</div></div>`;
  document.body.appendChild(bd);
  const close = () => { if (!bd.isConnected) return; bd.remove(); onClose?.(); };
  bd.addEventListener('click', e => { if (e.target === bd || e.target.closest('[data-close]')) close(); });
  tapDurchTastatur(bd);
  // iPad/iPhone: kein automatischer Cursor ins erste Feld – Safari verschiebt dabei die Seite unsichtbar, und die Tippflächen
  // im festen Dialog stimmen nicht mehr mit der Anzeige (Knöpfe reagieren erst nach einem Scrollen). Mit Maus/Tastatur wie bisher.
  if (!matchMedia('(pointer: coarse)').matches) setTimeout(() => $('input:not([type=checkbox]), select, textarea', bd)?.focus({ preventScroll: true }), 50);
  // nach dem Schließen der Tastatur Tippflächen neu berechnen lassen (das, was sonst erst ein Scrollen bewirkt)
  const dl = $('.dlg', bd), vv = window.visualViewport;
  const neu = () => setTimeout(() => { if (!bd.isConnected) return vv?.removeEventListener('resize', neu); const y = window.scrollY; window.scrollTo(window.scrollX, y + 1); window.scrollTo(window.scrollX, y); const t = dl.scrollTop; dl.scrollTop = t + 1; dl.scrollTop = t; }, 60);
  bd.addEventListener('focusout', neu); vv?.addEventListener('resize', neu);
  return { el: dl, close };
}
/** iPad: Steht der Cursor in einem Textfeld, schließt der erste Tipp auf einen Knopf nur die Tastatur – der Dialog rutscht,
 *  Safari verwirft den Tipp und man muss zweimal tippen. Kommt nach einem solchen Tipp kein „click“, löst ihn probe selbst aus
 *  (genau einmal; ein verspäteter echter Klick auf denselben Knopf wird dann verschluckt). */
function tapDurchTastatur(root) {
  root.addEventListener('pointerdown', e => {
    if (e.pointerType !== 'touch' && e.pointerType !== 'pen') return;
    const b = e.target.closest('button, .btn'), a = document.activeElement;
    if (!b || b.disabled || !a || a === b || !/^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) || /^(checkbox|radio|button|submit|file)$/.test(a.type)) return;
    let klick = false, hoch = false;
    const onClick = () => { klick = true; }, onUp = () => { hoch = true; };
    b.addEventListener('click', onClick, { capture: true, once: true });
    addEventListener('pointerup', onUp, { once: true });
    setTimeout(() => {
      b.removeEventListener('click', onClick, { capture: true }); removeEventListener('pointerup', onUp);
      if (klick || !hoch || !b.isConnected || b.disabled) return;
      const schlucken = ev => { ev.stopImmediatePropagation(); ev.preventDefault(); };
      b.click(); b.addEventListener('click', schlucken, { capture: true }); setTimeout(() => b.removeEventListener('click', schlucken, { capture: true }), 1000);
    }, 650);
  });
}
const field = (label, input, help = '') => `<label class="f">${label}${input}${help ? `<span class="h">${help}</span>` : ''}</label>`;
async function withBusy(text, fn) { const done = busy(text); try { return await fn(); } finally { done(); } }
function pwRules(p1, p2) { if (p1.length < 10) return 'Das Passwort braucht mindestens 10 Zeichen.'; if (p1 !== p2) return 'Die beiden Passwörter sind verschieden.'; return ''; }

/* ---------- Start ---------- */
async function boot() {
  if (!window.isSecureContext || !crypto?.subtle) { main.innerHTML = `<div class="center"><div class="card narrow"><h2>probe braucht HTTPS</h2><p>Die Verschlüsselung funktioniert im Browser nur auf sicheren Seiten. Rufe probe mit <b>https://</b> auf${location.protocol === 'http:' ? ` – also <a href="${location.href.replace(/^http:/, 'https:')}">${location.href.replace(/^http:/, 'https:').replace(/[?#].*$/, '')}</a>` : ''}. Falls das nicht geht: beim Hoster für diese (Sub-)Domain ein SSL-Zertifikat einschalten.</p></div></div>`; return; }
  const dm = location.hash.match(/^#demo=([cpus]{0,4})$/); // aus „Demo & Tour“: neues Fenster mit eigenem Demo-Konto (eigene Sitzung)
  if (dm) { ss('probe.demotab', '1'); history.replaceState(null, '', location.pathname + location.search); document.title = 'probe · Demo'; }
  let st;
  try { st = await api('status'); } catch (e) { main.innerHTML = `<div class="center"><div class="card narrow"><h2>probe ist nicht erreichbar</h2><p class="err">${esc(e.message)}</p></div></div>`; return; }
  S.csrf = st.csrf || ''; S.user = st.user; S.keys = st.keys; S.respOpen = st.resp_open || 0; S.cReq = st.c_req || 0; S.cHo = st.c_ho || 0; S.solReq = st.sol_req || 0;
  drawWho();
  if (st.setup) return viewSetup();
  if (dm) return startDemo(dm[1] || 'c');
  const hk = location.hash.match(/^#k=([^&]{1,40})(?:&r=([A-Za-z0-9_-]{30,60}))?$/), hr = location.hash.match(/^#reg=([A-Za-z0-9_-]{30,60})$/); // Start aus ByCS (Kurs „probe Kollegium“)
  if (hk || hr) history.replaceState(null, '', location.pathname + location.search);
  if (!S.user && hr) return viewRegister(hr[1]);
  if (!S.user) { S.cHint = false; S.cDemo = false; S.uDemo = false; S.tDemo = false; return viewLogin(hk ? decodeURIComponent(hk[1]) : '', '', hk?.[2] || ''); }
  if (S.user.must_setup) return viewKeySetup();
  if (!S.priv) return viewUnlock();
  route();
}
/** Menüband (23.12.2026): links (#topnav) die Module aller Lehrkräfte, Coaching mit Eule Lumi immer zuletzt; rechts (#who) nur, was nicht alle haben –
    Respizienz, Schulberatung, Admin –, dann das Menü „ByCS“ (Lernplattform, Drive; Adressen im Admin-Bereich) und die Glocke direkt neben dem Namen. Passt das linke Menü nicht mehr daneben, rutscht es als eigene Zeile darunter (fitNav). */
/* ---------- Farbschemata: app/themes/<k>.css (nur Farben) und <k>.svg (Symbol); '' = Standard ---------- */
const THEMES = [['gelb', 'Gelb (Standard)'], ['blau', 'Blau'], ['nacht', 'Nachtblau'], ['weiss', 'Weiß'], ['gold', 'Nachtblau und Gold'], ['sepia', 'Sepia'], ['bunt', 'Bunt']];
const themeIcon = k => k === 'bunt' ? 'app/icon.svg' : `app/themes/${k}.svg`;
const curTheme = () => document.documentElement.dataset.theme || 'gelb';
function applyTheme(k) {
  if (!THEMES.some(t => t[0] === k)) k = 'gelb';
  let l = document.getElementById('themecss');
  if (k === 'bunt') l?.remove(); else { if (!l) { l = document.createElement('link'); l.rel = 'stylesheet'; l.id = 'themecss'; document.head.append(l); } l.href = `app/themes/${k}.css`; }
  document.documentElement.dataset.theme = k;
  document.querySelectorAll('.brand img, img.hero-ic').forEach(i => i.src = themeIcon(k));
  const f = document.querySelector('link[rel=icon][type="image/svg+xml"]'); if (f) f.href = themeIcon(k);
  try { localStorage.setItem('probe.theme', k); } catch (e) { } // nur der Name des Schemas
}
function drawNav() {
  if (S.user && (S.user.prefs?.theme || 'gelb') !== curTheme()) applyTheme(S.user.prefs?.theme || 'gelb');
  document.querySelectorAll('.brand img').forEach(i => { const s = themeIcon(curTheme()); if (!i.src.endsWith(s)) i.src = s; });
  const n = $('#topnav'); if (!n) return;
  if (!S.user || !S.priv) { n.innerHTML = ''; fitNav(); return; }
  const h = location.hash.replace(/^#/, '') || '/';
  const on = /^\/(unterricht|uk\/)/.test(h) ? 't' : /^\/(klassen|k\/)/.test(h) ? 'k' : /^\/sol/.test(h) ? 's' : /^\/resp/.test(h) ? 'r' : /^\/(notizen|gespraeche)/.test(h) ? 'g' : /^\/(umfragen|u\/)/.test(h) ? 'u' : /^\/(coaching|c\/)/.test(h) ? 'c' : /^\/berater/.test(h) ? 'b' : /^\/presi/.test(h) ? 'x' : /^\/admin/.test(h) ? 'a' : 'p';
  const a = (k, href, t, extra = '') => `<a href="${href}"${on === k ? ' class="on" aria-current="page"' : ''}>${t}${extra}</a>`;
  const P = S.user.prefs || {}; // Module: nur, wenn im Konto-Menü eingeschaltet (Respizienz und Schulberatung gehören zur Rolle, nicht abwählbar)
  const L = [
    (P.pruefungen !== false || P.unterricht || (P.coaching !== false && !P.start_c) || on === 'k') && a('k', '#/klassen', 'Kurse'),
    (P.sol !== false || on === 's') && a('s', '#/sol', 'SOL', S.solReq ? ` <span class="chip warn" title="Lehrkräfte haben sich in einen Lernplan eingetragen, in dem du Klassleitung bist">${S.solReq}</span>` : ''),
    (P.unterricht || on === 't') && a('t', '#/unterricht', 'Unterricht'), (P.pruefungen !== false || on === 'p') && a('p', '#/', 'Prüfungen'),
    (P.notizen || on === 'g') && a('g', '#/notizen', 'Notizen'), (P.umfragen || on === 'u') && a('u', '#/umfragen', 'Umfragen'), (P.presi || on === 'x') && a('x', '#/presi', 'Presi'),
    (P.coaching !== false || on === 'c') && a('c', '#/coaching', 'Coaching', '<img class="lumi" src="app/lumi.gif" alt="">' + (S.cReq ? ` <span class="chip warn" title="Kolleg:innen möchten Kinder übernehmen („Mir zuteilen“)">📨 ${S.cReq}</span>` : '') + (S.cHo ? ` <span class="chip warn" title="Eine Kollegin bzw. ein Kollege hat dir eine Coaching-Übergabe geschickt">↪ ${S.cHo}</span>` : ''))];
  const R = [S.user.fachleitung?.length && a('r', '#/resp', 'Respizienz', S.respOpen ? ` <span class="chip warn" title="neu eingereicht">${S.respOpen}</span>` : ''), (S.user.is_berater || S.user.is_demo) && a('b', '#/berater', 'Schulberatung'), S.user.is_admin && a('a', '#/admin', 'Admin')];
  const phone = innerWidth <= 700; navPhone = phone; // Handy: Respizienz, Schulberatung und Admin hinten im wischbaren Menü, sonst würde der Kopf dreizeilig
  const lk = S.user.links || {}, kurz = t => String(t || '').replace(/^ByCS[\s–-]*/i, ''); // im Menü „ByCS“ steht „ByCS-Drive“ nur als „Drive“
  const BY = [['cap', kurz(lk.lp) || 'Lernplattform', lk.lp_url], ['cloud', kurz(lk.cloud?.name) || 'Drive', lk.cloud?.url]].filter(x => /^https:\/\//i.test(x[2] || ''))
    .map(([i, t, u]) => `<a href="${esc(u)}" target="_blank" rel="noopener noreferrer" title="${esc(t)} öffnen (neuer Tab)">${ic(i)} ${esc(t)}</a>`);
  n.innerHTML = [...L, ...(phone ? [...R, ...BY] : [])].filter(Boolean).join('');
  const r = $('#rnav'), T = S.user.adm?.tasks?.length || 0;
  if (r) {
    r.innerHTML = [...(phone ? [] : R), !phone && BY.length && `<span class="nav-dd"><button type="button" class="nav-ddb" aria-expanded="false" aria-controls="byMenu">ByCS ▾</button><span class="nav-menu" id="byMenu" hidden>${BY.join('')}</span></span>`,
      S.user.adm && `<button type="button" class="adm-bell" data-admbell title="Admin-Benachrichtigungen" aria-label="Admin-Benachrichtigungen${T ? `, ${T} offen` : ''}">${ic('bell')}${T ? `<span class="chip warn">${T}</span>` : ''}</button>`].filter(Boolean).join('');
    navMenu($('.nav-ddb', r), $('.nav-menu', r));
    const bell = $('[data-admbell]', r); if (bell) bell.onclick = () => import('./admin.js').then(M => M.admNotify(helpers())).catch(e => toast('⚠ ' + esc(e.message)));
  }
  fitNav();
}
/** Aufklappmenü im Kopf: schließt bei Auswahl, Tipp daneben und mit Esc */
function navMenu(b, m) {
  if (!b || !m) return;
  const zu = () => { m.hidden = true; b.setAttribute('aria-expanded', 'false'); document.removeEventListener('pointerdown', off, true); document.removeEventListener('keydown', key); };
  const off = ev => { if (!m.contains(ev.target) && !b.contains(ev.target)) zu(); }, key = ev => { if (ev.key === 'Escape') { zu(); b.focus(); } };
  b.onclick = () => { if (!m.hidden) return zu(); m.hidden = false; b.setAttribute('aria-expanded', 'true'); document.addEventListener('pointerdown', off, true); document.addEventListener('keydown', key); };
  m.onclick = ev => { if (ev.target.closest('a')) setTimeout(zu); };
}
/** Platz prüfen: neben den rechten Bereich – oder als eigene Zeile darunter; --top-h = Höhe des Kopfs (für mitlaufende Seitenmenüs) */
let navW = 0, navPhone = false;
function fitNav() {
  const t = $('header.top'), n = $('#topnav'); if (!t || !n) return;
  t.classList.remove('nav2'); if (n.innerHTML && n.scrollWidth > n.clientWidth + 1) t.classList.add('nav2');
  document.documentElement.style.setProperty('--top-h', t.offsetHeight + 'px'); navW = t.clientWidth;
  const cur = $('a.on', n); if (cur && n.scrollWidth > n.clientWidth) n.scrollLeft = cur.offsetLeft - (n.clientWidth - cur.offsetWidth) / 2; // iPhone: aktiven Bereich zeigen
}
addEventListener('resize', () => { if ($('header.top')?.clientWidth !== navW) (innerWidth <= 700) !== navPhone ? drawNav() : fitNav(); });
document.fonts?.ready?.then(fitNav);
/** Hinweis oben auf der Startseite: offene „Mir zuteilen“-Anfragen an mich */
const cReqHint = () => S.cReq ? `<div class="c-hint c-reqhint">📨 <b>${S.cReq === 1 ? 'Eine Anfrage' : S.cReq + ' Anfragen'} im Coaching:</b> Kolleg:innen möchten Kinder übernehmen, die du coachst – du entscheidest, ob deine Gesprächsnotizen mitgehen. <a class="btn sm" href="#/coaching">Ansehen ›</a></div>` : '';
/** Demo-Konto: schwebende Pille unten rechts – öffnet pathfinder als Schülerin Anna Alm (app/playdemo.js) */
function playPill() {
  let p = $('#playPill'); const on = !!(S.user?.is_demo && S.priv && S.user.prefs?.unterricht !== false); // nur wenn in der Demo „Unterricht“ gewählt ist
  if (!on) { p?.remove(); return; } if (p) return;
  p = document.createElement('button'); p.id = 'playPill'; p.type = 'button'; p.className = 'play-pill';
  p.innerHTML = `${ic('phone')}<span>Player für Schüler:innen ansehen</span>`; p.title = 'pathfinder als Anna Alm (7d) öffnen – mit ihren Kursen und dem Lernplan';
  p.onclick = async () => { const win = window.open('', '_blank'); // sofort öffnen (iPad: Fenster nur direkt nach dem Tippen)
    try { win?.document.write('<p style="font:16px system-ui;padding:24px">pathfinder wird vorbereitet …</p>'); } catch (e) { }
    (await import('./playdemo.js')).openPlayDemo(helpers(), win); };
  document.body.appendChild(p);
}
/** Admin-Konten: fester Hinweis über allen Bereichen außerhalb des Admin-Bereichs (nicht ausblendbar, 22.12.2026) */
function adminBanner() {
  let b = $('#admBan'); const on = !!(S.user?.is_admin && !S.user.is_demo && S.priv && !/^#\/admin/.test(location.hash));
  if (!on) { b?.remove(); return; } if (b) return;
  b = document.createElement('div'); b.id = 'admBan'; b.className = 'adm-ban'; b.setAttribute('role', 'note');
  b.innerHTML = `${ic('shield')}<span><b>Du bist mit einem Admin-Konto angemeldet.</b> Es ist nur für die Verwaltung von probe gedacht, nicht für den täglichen Einsatz im Schulbetrieb. Melde dich für Unterricht, Prüfungen und Coaching mit deinem Lehrkraft-Konto an.</span><a class="btn sm" href="#/admin">Zum Admin-Bereich</a>`;
  $('header.top').after(b);
}
function drawWho() {
  const w = $('#who');
  if (!S.user || !S.priv) w.innerHTML = '';
  adminBanner();
  playPill();
  if (!S.user || !S.priv) return drawNav();
  w.innerHTML = `<span class="btns">${S.user.is_demo ? '<span class="chip warn" title="Alles wird nach ein paar Stunden gelöscht">Demo</span><button class="btn sm" id="bDemoEnd">Demo beenden</button>' : ''}<span id="rnav" role="navigation" aria-label="Weitere Bereiche"></span><button class="btn sm" id="bMe">${esc(S.user.kuerzel)} ▾${S.user.rec_ok || S.user.is_demo ? '' : '<i class="rc-dot" title="Wiederherstellungscode noch nicht gesichert"></i>'}</button></span>`;
  drawNav();
  $('#bDemoEnd') && ($('#bDemoEnd').onclick = endDemo);
  $('#bMe').onclick = () => {
    const d = dialog(esc(S.user.name || S.user.kuerzel), `<div class="help">Angemeldet als <b>${esc(S.user.kuerzel)}</b>${S.user.is_admin ? ' · Admin' : ''}${S.user.fachleitung.length ? ' · Fachleitung ' + S.user.fachleitung.map(f => esc(f.name)).join(', ') : ''}</div>
      ${S.user.rec_ok || S.user.is_demo ? '' : `<p class="rc-warn">${ic('warn')}<span>Dein <b>Wiederherstellungscode</b> ist noch nicht gesichert. Ohne ihn sind deine Daten verloren, wenn du dein Passwort vergisst. <button type="button" class="btn sm pri" data-rc>Jetzt sichern</button></span></p>`}
      <fieldset class="prefs"><legend>Farbe</legend><div class="themes">${THEMES.map(([k, t]) => `<button type="button" data-theme="${k}" aria-pressed="${(S.user.prefs?.theme || 'gelb') === k}" title="${t}" aria-label="Farbschema ${t}"><img src="${themeIcon(k)}" alt=""></button>`).join('')}</div></fieldset>
      <fieldset class="prefs mods"><legend>Module</legend>
        <p class="help" style="margin:2px 0 4px">Bereiche im oberen Menü – ein- oder ausschalten (Daten bleiben erhalten).</p>
        ${[['pruefungen', 'Prüfungen', 'digitale Prüfungen schreiben, auswerten und archivieren; Klassen mit Notenübersicht'], ['sol', 'SOL', 'Lernpläne der Klassen: Aufträge aller Lehrkräfte für selbst organisiertes Lernen (für Klassleitungen und alle, die in einer Klasse unterrichten)'], ['unterricht', 'Unterricht', 'Lernpfade und Challenges im Kurs starten und live sehen, wie weit die Schüler sind (Schüler koppeln ihr iPad einmal per QR-Code)'], ['notizen', 'Notizen', 'eigene verschlüsselte Notizen, z. B. zu Gesprächen'], ['umfragen', 'Umfragen', 'anonyme Umfragen in der Klasse, Ergebnisse an der Tafel'], ['presi', 'Presi', 'HTML-Präsentationen und -Seiten im Vollbild zeigen (bleiben nur in diesem Browser)'],
          ['coaching', 'Coaching', 'verschlüsselte Coaching-Gespräche und Fragebögen zu einzelnen Schülern']]
          .map(([k, t, h]) => `<label class="pref"><input type="checkbox" data-pref="${k}"${S.user.prefs?.[k] ? ' checked' : ''}><span><b>${t}</b><small>${h}</small></span></label>`).join('')}
        ${S.user.fachleitung?.length ? `<label class="pref fixed"><input type="checkbox" checked disabled><span><b>Respizienz</b><small>gehört zur Fachleitung (${S.user.fachleitung.map(f => esc(f.name)).join(', ')}) – immer an</small></span></label>` : ''}
        ${S.user.is_berater ? '<label class="pref fixed"><input type="checkbox" checked disabled><span><b>Schulberatung</b><small>gehört zur Rolle Beratung – immer an</small></span></label>' : ''}
      </fieldset>
      <fieldset class="prefs"><legend>Zeitleiste (Prüfungen und Unterricht)</legend><div class="e-sort zl-pick" role="radiogroup" aria-label="Zeitleiste in Prüfungen und Unterricht">
        <button type="button" role="radio" data-zl="1" aria-checked="${!S.user.prefs?.zeit_links}" title="Wie ein Zeitstrahl: links die Vergangenheit, rechts heute, das Kommende und ＋">Neueste rechts</button>
        <button type="button" role="radio" data-zl="0" aria-checked="${!!S.user.prefs?.zeit_links}" title="Links die neueste Prüfung und ＋, nach rechts in die Vergangenheit">Neueste links</button></div></fieldset>
      <div class="pp-toggle"><label class="switch" title="PlanPad-Kopplung ein/aus"><input type="checkbox" data-pref="planpad"${S.user.prefs?.planpad ? ' checked' : ''} aria-label="PlanPad-Kopplung"><span></span></label>
        <span><b>PlanPad-Kopplung</b><small>Noten aus PlanPad (Sitzplan- und Unterrichtsmanager) automatisch in die Klassen von probe übernehmen – verschlüsselt, nur in eine Richtung</small></span></div>
      <div class="btns"><button class="btn" data-fa>Meine Fächer</button>${S.user.is_demo ? '' : '<button class="btn" data-pw>Passwort ändern</button>'}${S.user.is_demo || !S.user.rec_ok ? '' : '<button class="btn" data-rc title="Neuen Wiederherstellungscode erzeugen – dein Schlüsselpaar und alle Daten bleiben">Neuer Wiederherstellungscode</button>'}${S.user.is_demo ? '' : '<button class="btn" data-sec title="Code prüfen, Archive und Coaching-Exporte nachsehen">Sicherheits-Check</button>'}${S.user.is_demo ? '<button class="btn" data-tourgo>Tour starten</button>' : '<button class="btn" data-tour>Demo &amp; Tour</button>'}${S.user.prefs?.unterricht ? `<button class="btn" data-bspapps${(S.user.prefs.apps_aus || []).length ? '' : ' disabled title="Es sind keine Beispiel-Apps ausgeblendet."'}>Beispiel-Apps einblenden</button>` : ''}<button class="btn" data-out>Abmelden</button></div>`);
    d.el.querySelectorAll('[data-theme]').forEach(b => b.onclick = async () => {
      const k = b.dataset.theme, old = S.user.prefs?.theme || 'gelb'; applyTheme(k); d.el.querySelectorAll('[data-theme]').forEach(x => x.setAttribute('aria-pressed', String(x === b)));
      try { S.user.prefs = (await api('set_prefs', { prefs: { theme: k } })).prefs; } catch (er) { applyTheme(old); toast('⚠ ' + esc(er.message)); }
    });
    d.el.querySelectorAll('[data-zl]').forEach(b => b.onclick = async () => { // Zeitleiste: neueste rechts wie ein Zeitstrahl (Standard) oder links
      const links = b.dataset.zl === '0'; d.el.querySelectorAll('[data-zl]').forEach(x => x.setAttribute('aria-checked', String(x === b)));
      try { S.user.prefs = (await api('set_prefs', { prefs: { zeit_links: links } })).prefs; if ($('.e-head')) viewDashboard(); else if ($('.ov-head')) route(); /* Prüfungen bzw. Unterricht ist offen: gleich neu zeichnen */ } catch (er) { toast('⚠ ' + esc(er.message)); }
    });
    d.el.querySelectorAll('[data-pref]').forEach(c => c.onchange = async () => {
      try { S.user.prefs = (await api('set_prefs', { prefs: { [c.dataset.pref]: c.checked } })).prefs; drawNav(); if (c.dataset.pref === 'planpad' && /^#\/k\//.test(location.hash)) route(); }
      catch (er) { c.checked = !c.checked; toast('⚠ ' + esc(er.message)); }
    });
    d.el.onclick = async e => {
      if (e.target.closest('[data-out]')) { await api('logout').catch(() => { }); S.user = null; S.priv = null; S.csrf = ''; d.close(); location.hash = '#/'; boot(); }
      if (e.target.closest('[data-pw]')) { d.close(); changePassword(); }
      if (e.target.closest('[data-sec]')) { d.close(); secCheck(helpers(), { force: true }); return; }
      if (e.target.closest('[data-rc]')) { d.close(); renewCode(helpers()).then(ok => { if (ok) drawWho(); }); return; }
      if (e.target.closest('[data-tour]')) { d.close(); tourAsk(true); return; }
      if (e.target.closest('[data-tourgo]')) { d.close(); import('./tour.js').then(M => M.startTour(ss('probe.demomods') || 'cpu')); return; }
      if (e.target.closest('[data-bspapps]')) { try { S.user.prefs = (await api('set_prefs', { prefs: { apps_aus: [] } })).prefs; (await import('./papps.js')).dropCache(); d.close(); toast('✓ Alle Beispiel-Apps sind wieder da (Modul Unterricht → probe-Apps).'); if (/^#\/unterricht/.test(location.hash)) route(); } catch (er) { toast('⚠ ' + esc(er.message)); } }
      if (e.target.closest('[data-fa]')) { d.close(); myFaecher(); }
    };
  };
}
addEventListener('hashchange', () => { if (S.user && S.priv) { drawNav(); route(); } });
// Inbox: beim Arbeiten in probe im Hintergrund die Geräte verbundener Kinder versorgen (neues Gerät, geleerter Safari-Speicher) – höchstens alle 10 Minuten
setInterval(() => { if (S.user && S.priv && document.visibilityState === 'visible') import('./inbox.js').then(M => M.inboxAll(helpers())).catch(() => { }); }, 10000); // Inbox: wenige Sekunden nach der Anmeldung, danach alle 5 Minuten (Takt in inboxAll)
/** Sicherheits-Check, wenn fällig – einmal je Sitzung, nicht über einen anderen Dialog */
function secMaybe() {
  const u = S.user; if (!u || u.is_demo || !S.priv || S.secFor === u.id || !u.sec_due || Date.now() / 1000 < u.sec_due) return;
  S.secFor = u.id; const go = () => { if (S.user?.id !== u.id) return; if (document.querySelector('.dlg-bd')) return void setTimeout(go, 1500); secCheck(helpers()).catch(() => { }); };
  setTimeout(go, 2500);
}
function route() {
  secMaybe();
  if (S.user && S.priv && !S.user.is_demo && S.namesFor !== S.user.id) { // nach dem Anmelden: verschlüsselte Namen der Kolleg:innen einmal öffnen, dann anzeigen
    S.namesFor = S.user.id; S.names = null;
    import('./lknamen.js').then(M => Promise.race([M.load(helpers()), new Promise(r => setTimeout(r, 5000))])).catch(e => console.warn('Namen', e)).finally(() => route());
    return;
  }
  drawWho();
  const h = location.hash.replace(/^#/, '') || '/';
  let m;
  if (!S.cHint) { import('./sol.js').then(M => M.keyTick(helpers())).catch(() => { }); } // SOL: Lehrkräfte-Schlüssel an neue Kolleg:innen weitergeben
  if (!S.cHint) { S.cHint = true; cleanLocal(); coachingHint(helpers()).then(() => talksHint(helpers())); } // nach der Anmeldung: Editor-Reste (Klartext mit Lösungen) entfernen, Coaching-Hinweise und -Zwischenstände // Coaching: ab 15. Juli bei jeder Anmeldung an Export/Löschen erinnern
  if (!S.user.is_demo) tourAsk(); // erstes Anmelden: „Demo & Tour“ (eigenes Fenster) statt Beispielprüfungen im eigenen Konto (3.12.2026)
  if ((m = h.match(/^\/admin(?:\/([a-z]+)(?:\/([a-z]+))?)?$/)) && S.user.is_admin) { stopLive(); return import('./admin.js').then(M => M.viewAdmin(helpers(), m[1], m[2])).catch(e => { main.innerHTML = `<p class="err">${esc(e.message)}</p>`; }); }
  if (h === '/coaching') { stopLive(); return viewCoachingList(helpers()); }
  if ((m = h.match(/^\/c\/(\d+)$/))) { stopLive(); return viewCoaching(helpers(), +m[1]); }
  if (h === '/berater' && (S.user.is_berater || S.user.is_demo)) { stopLive(); return viewBerater(helpers()); }
  if ((m = h.match(/^\/k\/(\d+)$/))) { stopLive(); return viewClass(helpers(), +m[1]); }
  if (h === '/sol') { stopLive(); return import('./sol.js').then(M => M.viewSol(helpers())); }
  if ((m = h.match(/^\/sol\/(\d+)$/))) { stopLive(); return import('./sol.js').then(M => M.viewPlan(helpers(), +m[1])); }
  if (h === '/klassen') { stopLive(); return import('./kmodul.js').then(M => M.viewKlassen(helpers())); }
  if (h === '/notizen' || h === '/gespraeche') { stopLive(); return viewTalks(helpers()); }
  if (h === '/umfragen') { stopLive(); return viewSurveyList(helpers()); }
  if (h === '/presi') { stopLive(); return import('./presi.js').then(M => M.viewPresi(helpers())); }
  if (/^\/unterricht(\/(plaene(\/\d+)?|pakete|apps))?$/.test(h)) { stopLive(); return viewUnterricht(helpers()); }
  if ((m = h.match(/^\/uk\/(\d+)$/))) { stopLive(); return viewUClass(helpers(), +m[1]); }
  if ((m = h.match(/^\/u\/(\d+)$/))) { stopLive(); return viewSurvey(helpers(), +m[1]); }
  if ((m = h.match(/^\/p\/(\d+)$/))) return viewExam(+m[1]);
  if (h === '/archiv' || (m = h.match(/^\/archiv\/(\d+)$/))) { stopLive(); return viewArchiv(m ? +m[1] : null, helpers()); }
  if (S.user.fachleitung?.length && h === '/resp') { stopLive(); return viewRespList(helpers()); }
  if (S.user.fachleitung?.length && (m = h.match(/^\/resp\/(\d+)$/))) { stopLive(); return viewResp(+m[1], helpers()); }
  const P = S.user.prefs || {};
  if (P.pruefungen === false) { // Modul Prüfungen aus: Start ist das erste eingeschaltete Modul
    const to = [[P.unterricht, '#/unterricht'], [P.coaching !== false, '#/coaching'], [P.notizen, '#/notizen'], [P.umfragen, '#/umfragen'], [P.presi, '#/presi'], [S.user.fachleitung?.length, '#/resp'], [S.user.is_berater, '#/berater']].find(x => x[0]);
    if (to && h === '/') { location.replace(to[1]); return; }
  }
  return viewDashboard();
}
/** Hilfen für die Ansichten in run.js und resp.js */
function helpers() { return { S, api, K, examKey, drawWho, recGate: w => recGate(helpers(), w), cReqHint, route, dialog, toast, withBusy, esc, fmtDate, fmtPts, field, main, pickFile, parseNames, viewExam, cleanLocal, examForm, statusChip, view: x => x.draft ? openEditor(x, x.draft, true) : toast('⚠ Kein Inhalt gespeichert') }; }

/* ---------- Einrichtung, Anmeldung, Schlüssel ---------- */
function viewSetup() {
  main.innerHTML = `<div class="center"><div class="card narrow stack"><img class="hero-ic" src="${themeIcon(curTheme())}" alt=""><h1 class="tc">probe einrichten</h1>
    <p class="help tc">Das erste Konto ist das Admin-Konto. Damit legst du danach Lehrkräfte, Fachschaften und Fächer an.</p>
    ${field('Nutzername', '<input type="text" id="k" autocapitalize="off" autocorrect="off" spellcheck="false" autocomplete="username">', 'Damit meldest du dich an, z. B. dein Lehrerkürzel.')}
    ${field('Name (optional)', '<input type="text" id="n" autocomplete="name">')}
    ${field('Passwort', '<input type="password" id="p1" autocomplete="new-password">', 'Mindestens 10 Zeichen.')}
    ${field('Passwort wiederholen', '<input type="password" id="p2" autocomplete="new-password">')}
    <div class="err" id="err"></div><button class="btn pri" id="go">Einrichten</button></div></div>`;
  $('#go').onclick = async () => {
    const k = $('#k').value.trim(), p1 = $('#p1').value, p2 = $('#p2').value, e = pwRules(p1, p2);
    if (!k) { $('#err').textContent = 'Bitte einen Nutzernamen eintragen.'; return; }
    if (e) { $('#err').textContent = e; return; }
    try {
      await withBusy('Schlüssel werden erzeugt …', async () => {
        const salt = K.randomSalt(), { auth, key } = await K.fromPassword(p1, salt), kp = await K.newKeyPair();
        const code = K.newRecoveryCode(), rec_salt = K.randomSalt();
        const r = await api('setup_admin', { kuerzel: k, name: $('#n').value.trim(), salt, auth, pub_key: kp.pub, priv_pw: await K.wrapPriv(kp.priv, key), rec_salt, priv_rec: await K.wrapPriv(kp.priv, await K.fromRecovery(code, rec_salt)) });
        S.user = r.user; S.csrf = r.csrf; S.keys = r.keys; S.priv = kp.priv;
        showRecovery(code, () => { location.hash = '#/admin'; route(); });
      });
    } catch (er) { $('#err').textContent = er.message; }
  };
}
/** Selbstregistrierung einer Lehrkraft (Link aus dem ByCS-Kurs „probe Kollegium“, 30 Minuten gültig) */
async function viewRegister(reg) {
  let RI; try { RI = await api('lti_reg_info', { reg }); } catch (e) { main.innerHTML = `<div class="center"><div class="card narrow stack"><h2>Link abgelaufen</h2><p class="err">${esc(e.message)}</p><button class="btn" id="li">Zur Anmeldung</button></div></div>`; $('#li').onclick = () => viewLogin(); return; }
  main.innerHTML = `<div class="center"><div class="card narrow stack"><img class="hero-ic" src="${themeIcon(curTheme())}" alt=""><h1 class="tc">Willkommen bei probe</h1>
    <p class="help tc">Du kommst aus dem ByCS-Kurs „probe Kollegium“. Hier legst du dein eigenes probe-Konto an.</p>
    ${field('Kürzel', '<input type="text" id="k" autocapitalize="off" autocorrect="off" spellcheck="false" autocomplete="username">', 'Damit meldest du dich an – am besten dein Lehrerkürzel.')}
    ${field('Name (optional)', '<input type="text" id="n" autocomplete="name">')}
    ${field('Passwort', '<input type="password" id="p1" autocomplete="new-password">', 'Mindestens 10 Zeichen. Es verschlüsselt deine Prüfungen und verlässt dieses Gerät nie.')}
    ${field('Passwort wiederholen', '<input type="password" id="p2" autocomplete="new-password">')}
    <div class="err" id="err"></div><button class="btn pri" id="go">Konto anlegen</button>
    <p class="help tc"><button type="button" class="btn ghost sm" id="have">Ich habe schon ein probe-Konto</button></p></div></div>`;
  setTimeout(() => $('#k').focus(), 50);
  $('#have').onclick = () => viewLogin('', reg);
  $('#go').onclick = async () => {
    const k = $('#k').value.trim(), p1 = $('#p1').value, p2 = $('#p2').value, e = pwRules(p1, p2);
    if (!k) { $('#err').textContent = 'Bitte dein Kürzel eintragen.'; return; }
    if (e) { $('#err').textContent = e; return; }
    try {
      await withBusy('Dein Konto und deine Schlüssel werden angelegt …', async () => {
        const salt = K.randomSalt(), { auth, key } = await K.fromPassword(p1, salt), kp = await K.newKeyPair();
        const code = K.newRecoveryCode(), rec_salt = K.randomSalt();
        const nm = $('#n').value.trim(), name_enc = nm && RI?.npub ? await K.seal(RI.npub, { k, n: nm }) : null; // Name nur verschlüsselt (lesen können ihn Kolleg:innen mit dem Lehrkräfte-Schlüssel)
        const r = await api('lti_register', { reg, kuerzel: k, name: RI?.names_enc ? '' : nm, name_enc, salt, auth, pub_key: kp.pub, priv_pw: await K.wrapPriv(kp.priv, key), rec_salt, priv_rec: await K.wrapPriv(kp.priv, await K.fromRecovery(code, rec_salt)) });
        S.user = r.user; S.csrf = r.csrf; S.keys = r.keys; S.priv = kp.priv; if (nm && !S.user.name) S.user.name = nm; drawWho();
        showRecovery(code, () => { location.hash = ''; route(); fachFrage(true); }); // danach: Welche Fächer unterrichtest du?
      });
    } catch (er) { $('#err').textContent = er.message; }
  };
}
/** Passwort vergessen – nur mit Ausweis aus dem ByCS-Kurs „probe Kollegium“ (Konto mit ByCS verknüpft) */
async function viewReset(rt) {
  let I; try { I = await api('lti_reset_info', { reg: rt }); } catch (e) { main.innerHTML = `<div class="center"><div class="card narrow stack"><h2>Link abgelaufen</h2><p class="err">${esc(e.message)}</p><button class="btn" id="li">Zur Anmeldung</button></div></div>`; $('#li').onclick = () => viewLogin(); return; }
  main.innerHTML = `<div class="center"><div class="card narrow stack"><img class="hero-ic" src="${themeIcon(curTheme())}" alt=""><h2 class="tc">Neues Passwort für ${esc(I.kuerzel)}</h2>
    <p class="help tc">Du hast dich über ByCS ausgewiesen. Mit deinem Wiederherstellungscode bleiben alle deine Prüfungen lesbar.</p>
    ${I.has_keys ? field('Wiederherstellungscode', '<input type="text" id="rc" autocapitalize="characters" autocorrect="off" spellcheck="false" autocomplete="off" placeholder="XXXX-XXXX-XXXX-XXXX-XXXX">', 'Steht auf dem Ausdruck, den du beim Einrichten bekommen hast.') : ''}
    ${field('Neues Passwort', '<input type="password" id="p1" autocomplete="new-password">', 'Mindestens 10 Zeichen.')}
    ${field('Neues Passwort wiederholen', '<input type="password" id="p2" autocomplete="new-password">')}
    ${I.has_keys ? '<label class="ck"><input type="checkbox" id="fresh">Ich habe keinen Code mehr – neu beginnen. Meine bisherigen Prüfungen werden gelöscht.</label>' : ''}
    <div class="err" id="err"></div><div class="btns"><button class="btn pri" id="go">Passwort setzen</button><button class="btn ghost" id="back">Zurück</button></div></div></div>`;
  $('#back').onclick = () => viewLogin(I.kuerzel, '', rt);
  const fr = $('#fresh'); if (fr) fr.onchange = () => { $('#rc').disabled = fr.checked; };
  $('#go').onclick = async () => {
    const p1 = $('#p1').value, p2 = $('#p2').value, e = pwRules(p1, p2); $('#err').textContent = '';
    if (e) { $('#err').textContent = e; return; }
    const fresh = !I.has_keys || fr?.checked;
    if (fresh && I.has_keys && !confirm('Wirklich neu beginnen? Deine bisherigen Prüfungen und verschlüsselten Daten sind danach nicht mehr lesbar.')) return;
    try {
      await withBusy('Neues Passwort wird eingerichtet …', async () => {
        const salt = K.randomSalt(), { auth, key } = await K.fromPassword(p1, salt);
        if (!fresh) {
          let priv; try { priv = await K.unwrapPriv(I.priv_rec, await K.fromRecovery($('#rc').value, I.rec_salt)); } catch (x) { throw new Error('Der Wiederherstellungscode passt nicht.'); }
          const r = await api('lti_reset', { reg: rt, keep: 1, salt, auth, priv_pw: await K.wrapPriv(priv, key) });
          S.user = r.user; S.csrf = r.csrf; S.keys = r.keys; S.priv = priv; drawWho(); toast('✓ Neues Passwort gespeichert'); location.hash = ''; route(); return;
        }
        const kp = await K.newKeyPair(), code = K.newRecoveryCode(), rec_salt = K.randomSalt();
        const r = await api('lti_reset', { reg: rt, salt, auth, pub_key: kp.pub, priv_pw: await K.wrapPriv(kp.priv, key), rec_salt, priv_rec: await K.wrapPriv(kp.priv, await K.fromRecovery(code, rec_salt)) });
        S.user = r.user; S.csrf = r.csrf; S.keys = r.keys; S.priv = kp.priv; drawWho();
        showRecovery(code, () => { location.hash = ''; route(); });
      });
    } catch (er) { $('#err').textContent = er.message; }
  };
}
function viewLogin(pre = '', reg = '', rt = '') {
  main.innerHTML = `<div class="center"><form class="card narrow stack" id="f"><img class="hero-ic" src="${themeIcon(curTheme())}" alt=""><h1 class="tc wm hero-wm" aria-label="probe">probe</h1><p class="help tc">Digitale Prüfungen – Anmeldung für Lehrkräfte</p>
    ${field('Nutzername', '<input type="text" id="k" autocapitalize="off" autocorrect="off" spellcheck="false" autocomplete="username" required>')}
    ${field('Passwort', '<input type="password" id="p" autocomplete="current-password" required>')}
    <div class="err" id="err"></div><button class="btn pri">Anmelden</button>
    <p class="help tc">Passwort vergessen? Der Admin setzt ein neues Startpasswort. Deine Prüfungen öffnest du danach mit deinem Wiederherstellungscode.</p></form>
    <div class="card narrow demo-card"><button type="button" class="demo-btn" id="demo"><img src="${themeIcon(curTheme())}" alt=""><span><b>Demo-Modus starten</b><small>ohne Konto ausprobieren</small></span><i aria-hidden="true">›</i></button>
    <p class="help tc">Eine Prüfung zum Auswerten und eine startklare, die du mit einem Schüler-iPad per QR-Code ausprobieren kannst. Jede Demo ist für sich – nach 4 Stunden wird alles gelöscht.</p></div></div>`;
  $('#demo').onclick = startDemo;
  if (pre) $('#k').value = pre;
  if (rt) { const h = $('#f .help.tc:last-of-type'); if (h) h.innerHTML = '<button type="button" class="btn ghost sm" id="forgot">Passwort vergessen?</button>'; $('#forgot').onclick = () => viewReset(rt); }
  if (reg) $('#f .help.tc:not(:first-of-type)')?.insertAdjacentHTML('beforebegin', '<p class="help tc">Nach der Anmeldung ist dein Konto mit deinem ByCS-Zugang verknüpft – beim nächsten Start aus ByCS steht dein Kürzel schon da.</p>');
  setTimeout(() => $(pre ? '#p' : '#k')?.focus(), 50);
  $('#f').onsubmit = async ev => {
    ev.preventDefault(); $('#err').textContent = '';
    const k = $('#k').value.trim(), p = $('#p').value;
    try {
      await withBusy('Anmelden …', async () => {
        const { salt } = await api('prelogin', { kuerzel: k });
        const { auth, key } = await K.fromPassword(p, salt);
        const r = await api('login', { kuerzel: k, auth, ...(reg ? { reg } : {}) });
        S.user = r.user; S.csrf = r.csrf; S.keys = r.keys;
        if (S.user.must_setup) { S.startPw = p; viewKeySetup(); return; }
        S.priv = await K.unwrapPriv(S.keys.priv_pw, key);
        if (S.user.is_admin && !S.user.is_demo && !/^#\/admin/.test(location.hash)) location.hash = '#/admin'; // Admin landet nach der Anmeldung immer im Admin-Bereich
        route(); fachFrage();
      });
    } catch (er) { $('#err').textContent = er.message; }
  };
}
function viewUnlock() {
  main.innerHTML = `<div class="center"><form class="card narrow stack" id="f"><img class="hero-ic" src="${themeIcon(curTheme())}" alt=""><h2 class="tc">Willkommen zurück, ${esc(S.user.kuerzel)}</h2>
    <p class="help tc">Zum Entschlüsseln deiner Prüfungen brauchen wir noch einmal dein Passwort. Es verlässt dieses Gerät nicht.</p>
    ${field('Passwort', '<input type="password" id="p" autocomplete="current-password" required>')}
    <div class="err" id="err"></div><div class="btns"><button class="btn pri">Entsperren</button><button type="button" class="btn ghost" id="out">Abmelden</button></div></form></div>`;
  setTimeout(() => $('#p').focus(), 50);
  $('#out').onclick = async () => { await api('logout').catch(() => { }); S.user = null; boot(); };
  const dm = S.user.is_demo && demoCreds(); // Demo nach dem Neuladen: ohne Passwort weiter
  if (dm && dm.k === S.user.kuerzel) setTimeout(() => { $('#p').value = dm.pw; $('#f').requestSubmit(); }, 0);
  $('#f').onsubmit = async ev => {
    ev.preventDefault();
    try {
      await withBusy('Entsperren …', async () => {
        const { salt } = await api('prelogin', { kuerzel: S.user.kuerzel });
        const { auth, key } = await K.fromPassword($('#p').value, salt);
        await api('unlock_check', { auth });
        S.priv = await K.unwrapPriv(S.keys.priv_pw, key);
        route();
      });
    } catch (er) { $('#err').textContent = er.message; }
  };
}
/* ---------- Demo-Modus: vorübergehendes Konto, eigene Schlüssel, Beispielprüfungen ---------- */
const DEMO_KEY = 'probe.demo';
const demoCreds = () => { try { return JSON.parse(sessionStorage.getItem(DEMO_KEY)); } catch (e) { return null; } };
/** Demo-Konto (4 Stunden) mit Beispielen nur für die gewählten Bereiche (c Coaching, p Prüfungen, u Unterricht, s SOL), danach die Tour */
async function startDemo(mods = 'cpu') {
  if (typeof mods !== 'string') mods = 'cpu'; ss('probe.demomods', mods);
  try {
    await withBusy('Demo wird vorbereitet …', async () => {
      const pw = K.startPassword(), salt = K.randomSalt(), { auth, key } = await K.fromPassword(pw, salt), kp = await K.newKeyPair();
      const r = await api('demo_start', { salt, auth, pub_key: kp.pub, priv_pw: await K.wrapPriv(kp.priv, key) });
      S.user = r.user; S.csrf = r.csrf; S.keys = r.keys; S.priv = kp.priv; S.demoTried = true;
      try { sessionStorage.setItem(DEMO_KEY, JSON.stringify({ k: r.user.kuerzel, pw })); } catch (e) { }
      try { S.user.prefs = (await api('set_prefs', { prefs: { pruefungen: mods.includes('p'), unterricht: mods.includes('u'), coaching: mods.includes('c'), sol: mods.includes('s'), notizen: false, umfragen: false, planpad: false, willkommen: true } })).prefs; } catch (e) { }
      if (mods.includes('p')) try { await (await import('./demo.js')).seedDemos({ api, K, S }); S.user.demo = true; } catch (e) { }
      // SOL vor Unterricht: der Unterricht hängt seine Challenge als SOL-Auftrag an den Lernplan 7d (wenn es ihn gibt)
      if (mods.includes('s')) try { await (await import('./sol.js')).seedSolDemo(helpers()); } catch (e) { console.warn('SOL-Demo:', e); } // Lernpläne 7d (du bist Klassleitung), 7a, 7b, 8c
      if (mods.includes('u')) try { await (await import('./playdemo.js')).seed(helpers()); } catch (e) { }
    });
    location.hash = mods.includes('p') ? '#/' : mods.includes('u') ? '#/unterricht' : mods.includes('s') ? '#/sol' : '#/coaching'; drawWho(); route();
    setTimeout(() => import('./tour.js').then(M => M.startTour(mods)), 700);
  } catch (er) { toast('⚠ ' + esc(er.message), 5000); }
}
/** „Demo & Tour“: beim ersten Anmelden und über das Nutzermenü – öffnet ein eigenes Fenster mit Demo-Konto */
function tourAsk(force = false) {
  if (!force && (S.wkShown || S.user.prefs?.willkommen || S.user.is_demo)) return; S.wkShown = true;
  const seen = async () => { if (S.user.prefs?.willkommen) return; try { S.user.prefs = (await api('set_prefs', { prefs: { willkommen: true } })).prefs; } catch (e) { } };
  const d = dialog('Willkommen bei probe', `<p>Möchtest du in einem <b>separaten Fenster</b> durch eine Demo von probe geführt werden? Dein eigenes Konto bleibt dabei unberührt.</p>
    <p><b>Welche Bereiche möchtest du kennenlernen?</b></p>
    <label class="ck tour-ck"><input type="checkbox" data-m="c" checked> Coaching</label>
    <label class="ck tour-ck"><input type="checkbox" data-m="p"> Digitale Prüfungen</label>
    <label class="ck tour-ck"><input type="checkbox" data-m="u"> Unterricht mit digitalen Lernpfaden</label>
    <label class="ck tour-ck"><input type="checkbox" data-m="s"> Selbstorganisiertes Lernen (SOL)</label>
    <p class="help">Die Demo ist ein eigenes Konto mit Beispielen – nach 4 Stunden wird alles gelöscht. Du findest diese Auswahl jederzeit wieder über deinen Namen oben rechts → „Demo &amp; Tour“.</p>
    <div class="btns"><button class="btn pri" id="tgo">Demo starten</button><button class="btn ghost" id="tno">Jetzt nicht</button></div>`);
  $('#tno', d.el).onclick = () => { seen(); d.close(); };
  $('#tgo', d.el).onclick = () => {
    const m = [...d.el.querySelectorAll('[data-m]')].filter(c => c.checked).map(c => c.dataset.m).join('');
    if (!m) { toast('Bitte mindestens einen Bereich wählen.'); return; }
    const w = window.open(location.href.replace(/[?#].*$/, '') + '#demo=' + m, '_blank');
    if (!w) toast('⚠ Das Fenster wurde blockiert – bitte Pop-ups für probe erlauben.', 6000);
    seen(); d.close();
  };
}
async function endDemo() {
  if (!confirm('Demo beenden? Alle Demo-Prüfungen werden sofort gelöscht.')) return;
  await api('demo_end').catch(() => { });
  try { sessionStorage.removeItem(DEMO_KEY); } catch (e) { }
  if (DEMO_TAB()) { ss('probe.demotab', null); ss('probe.demomods', null); window.close(); } // eigenes Demo-Fenster schließen (wenn der Browser es zulässt)
  S.user = null; S.priv = null; S.csrf = ''; location.hash = '#/'; boot();
}

/** erstes Anmelden (oder nach neuem Startpasswort): eigenes Passwort, Schlüssel neu oder per Wiederherstellungscode behalten */
function viewKeySetup() {
  const had = S.user.has_keys;
  main.innerHTML = `<div class="center"><div class="card narrow stack"><img class="hero-ic" src="${themeIcon(curTheme())}" alt=""><h2 class="tc">${had ? 'Neues Passwort festlegen' : `Willkommen bei probe, ${esc(S.user.name || S.user.kuerzel)}!`}</h2>
    <p class="help tc">${had ? 'Der Admin hat dir ein neues Startpasswort gegeben. Mit deinem Wiederherstellungscode bleiben deine Prüfungen lesbar.' : 'Lege jetzt dein eigenes Passwort fest. Damit werden deine Prüfungen verschlüsselt – nicht einmal der Admin kann sie lesen.'}</p>
    ${field('Neues Passwort', '<input type="password" id="p1" autocomplete="new-password">', 'Mindestens 10 Zeichen.')}
    ${field('Passwort wiederholen', '<input type="password" id="p2" autocomplete="new-password">')}
    ${had ? `${field('Wiederherstellungscode', '<input type="text" id="rc" autocapitalize="characters" autocomplete="off" spellcheck="false" placeholder="XXXX-XXXX-XXXX-XXXX-XXXX">')}
      <label class="ck"><input type="checkbox" id="fresh">Ich habe keinen Code mehr – neu beginnen. Meine bisherigen Prüfungen werden gelöscht.</label>` : ''}
    <div class="err" id="err"></div><div class="btns"><button class="btn pri" id="go">Weiter</button><button class="btn ghost" id="out">Abmelden</button></div></div></div>`;
  $('#out').onclick = async () => { await api('logout').catch(() => { }); S.user = null; boot(); };
  $('#go').onclick = async () => {
    const p1 = $('#p1').value, p2 = $('#p2').value, e = pwRules(p1, p2);
    if (e) { $('#err').textContent = e; return; }
    const fresh = !had || $('#fresh').checked;
    try {
      await withBusy('Schlüssel werden eingerichtet …', async () => {
        const salt = K.randomSalt(), { auth, key } = await K.fromPassword(p1, salt);
        if (!fresh) {
          let priv; try { priv = await K.unwrapPriv(S.keys.priv_rec, await K.fromRecovery($('#rc').value, S.keys.rec_salt)); } catch (x) { throw new Error('Der Wiederherstellungscode passt nicht.'); }
          const r = await api('setup_keys', { keep: 1, salt, auth, priv_pw: await K.wrapPriv(priv, key) });
          S.user = r.user; S.keys = r.keys; S.priv = priv; toast('✓ Neues Passwort gespeichert'); route(); return;
        }
        const kp = await K.newKeyPair(), code = K.newRecoveryCode(), rec_salt = K.randomSalt();
        const r = await api('setup_keys', { salt, auth, pub_key: kp.pub, priv_pw: await K.wrapPriv(kp.priv, key), rec_salt, priv_rec: await K.wrapPriv(kp.priv, await K.fromRecovery(code, rec_salt)) });
        S.user = r.user; S.keys = r.keys; S.priv = kp.priv;
        showRecovery(code, () => route());
      });
    } catch (er) { $('#err').textContent = er.message; }
  };
}
function showRecovery(code, next) { // beim Einrichten: Code sichern (zwei Wege, ein Block abtippen) – oder „Später sichern“
  main.innerHTML = '<div class="center"><div class="card narrow stack printme rc-card" id="rcCard"></div></div>';
  mountCode($('#rcCard'), { code, kuerzel: S.user.kuerzel, later: true, toast, okLabel: 'Weiter', okLabel2: 'Gesichert – weiter zu probe',
    onOk: async () => { try { S.user = (await api('rec_confirm')).user; } catch (e) { } next(); },
    onLater: () => { toast('Denk daran: Vor deiner ersten Prüfung bzw. deinem ersten Coaching-Gespräch sicherst du deinen Code (roter Punkt an deinem Kürzel).', 7000); next(); } });
}
/** Konto ohne Fächer (selbst über ByCS registriert): direkt nach dem Anlegen fragen; wer überspringt, sieht die Frage bei der nächsten Anmeldung noch einmal */
function fachFrage(neu = false) {
  const u = S.user; if (!u || u.is_demo || u.is_admin || (u.prefs?.start_c && u.prefs?.pruefungen === false) || (u.faecher || []).length) return; // Coaching-Start: keine Fächerfrage
  const key = 'probe-fachfrage-' + u.id; let n = 0; try { n = +localStorage.getItem(key) || 0; } catch (e) { }
  if (!neu && n >= 2) return; try { localStorage.setItem(key, String(n + 1)); } catch (e) { }
  // nicht über einen anderen Dialog legen (beim ersten Anmelden fragt probe zuerst nach „Demo & Tour“)
  const go = () => { if (S.user?.id !== u.id || (S.user.faecher || []).length) return; if (document.querySelector('.dlg-bd')) return void setTimeout(go, 500); myFaecher(true).catch(() => { }); };
  setTimeout(go, 1200);
}
async function myFaecher(frage = false) {
  const C = await catalog(), mine = new Set(S.user.faecher || []);
  const d = dialog(frage ? 'Welche Fächer unterrichtest du?' : 'Meine Fächer', `<p class="help">${frage ? 'Beim Anlegen einer Prüfung stehen dann nur deine Fächer zur Wahl, und du gehörst zu deinen Fachschaften (z. B. beim Teilen von Lernpfaden). Ändern kannst du das jederzeit über dein Kürzel oben rechts → Meine Fächer.' : 'Beim Anlegen einer Prüfung stehen nur deine Fächer zur Wahl, und über sie gehörst du zu deinen Fachschaften. Hier kannst du sie jederzeit ändern.'}</p>
    <div class="row" style="gap:0 12px">${C.alle_faecher.map(f => `<label class="ck"><input type="checkbox" data-f="${f.id}"${mine.has(+f.id) ? ' checked' : ''}>${esc(f.name)}</label>`).join('')}</div>
    <div class="err" id="err"></div><div class="btns"><button class="btn pri" id="go">Speichern</button>${frage ? '<button class="btn" id="spaeter">Später</button>' : ''}</div>`, { wide: true });
  if (frage) $('#spaeter', d.el).onclick = () => d.close();
  $('#go', d.el).onclick = async () => {
    if (frage && !$$('[data-f]', d.el).some(x => x.checked)) { $('#err', d.el).textContent = 'Kreuze mindestens ein Fach an – oder tippe auf „Später“.'; return; }
    try { const r = await api('my_faecher', { faecher: $$('[data-f]', d.el).filter(x => x.checked).map(x => +x.dataset.f) }); S.user = r.user; S.catalog = null; try { (await import('./papps.js')).dropCache(); } catch (e) { } /* Apps hängen an den Fächern */ d.close(); toast('✓ Fächer gespeichert'); route(); }
    catch (er) { $('#err', d.el).textContent = er.message; }
  };
}
function changePassword() {
  const d = dialog('Passwort ändern', `${field('Bisheriges Passwort', '<input type="password" id="po" autocomplete="current-password">')}${field('Neues Passwort', '<input type="password" id="p1" autocomplete="new-password">', 'Mindestens 10 Zeichen.')}${field('Neues Passwort wiederholen', '<input type="password" id="p2" autocomplete="new-password">')}<div class="err" id="err"></div><button class="btn pri" id="go">Ändern</button>`);
  $('#go', d.el).onclick = async () => {
    const e = pwRules($('#p1', d.el).value, $('#p2', d.el).value); if (e) { $('#err', d.el).textContent = e; return; }
    try {
      await withBusy('Passwort wird geändert …', async () => {
        const { salt: oldSalt } = await api('prelogin', { kuerzel: S.user.kuerzel });
        const old = await K.fromPassword($('#po', d.el).value, oldSalt);
        const salt = K.randomSalt(), nu = await K.fromPassword($('#p1', d.el).value, salt);
        await api('change_password', { old_auth: old.auth, salt, auth: nu.auth, priv_pw: await K.wrapPriv(S.priv, nu.key) });
        const st = await api('status'); S.keys = st.keys;
      });
      d.close(); toast('✓ Passwort geändert');
    } catch (er) { $('#err', d.el).textContent = er.message; }
  };
}

/* ---------- Prüfungen: Übersicht ---------- */
async function catalog() { if (!S.catalog) S.catalog = await api('catalog'); if (!S.sj) S.sj = S.catalog.schuljahr; return S.catalog; }
const STATUS = { offen: ['🟢 läuft', 'good'], geschlossen: ['⏸ geschlossen', 'warn'], beendet: ['Auswertung', 'warn'], veroeffentlicht: ['✓ veröffentlicht', 'good'] };
const statusChip = e => e.status !== 'entwurf' ? `<span class="chip ${STATUS[e.status]?.[1] || ''}">${STATUS[e.status]?.[0] || esc(e.status)}${e.teilnehmer ? ` · ${e.teilnehmer} Teilnehmer` : ''}</span>`
  : !e.has_draft ? '<span class="chip warn">Inhalt fehlt</span>'
  : e.fertig ? `<span class="chip good">✓ bereit · ${e.aufgaben} Aufgaben · ${fmtPts(e.punkte)} P.</span>` : `<span class="chip warn">Entwurf · ${e.aufgaben} Aufgaben</span>`;
async function viewDashboard() {
  main.innerHTML = '<p class="help">lädt …</p>';
  let C, L, CL;
  try { C = await catalog(); [L, CL] = await Promise.all([api('exam_list', { schuljahr: S.sj }).then(r => r.exams), api('cl_list', { schuljahr: S.sj }).then(r => r.classes)]); } catch (e) { main.innerHTML = `<p class="err">${esc(e.message)}</p>`; return; }
  // Prüfungen nach Klassen: angelegte Klassen zuerst (mit Noten), dann Prüfungen ohne Klasse nach Klassenname
  const inC = new Map(CL.map(c => [c.id, []])), loose = {};
  const gk = e => `${e.klasse}\u0000${e.fach}`; // ohne Klasse: nach Klassenname und Fach
  for (const e of L) if (e.class_id && inC.has(e.class_id)) inC.get(e.class_id).push(e); else (loose[gk(e)] = loose[gk(e)] || []).push(e);
  // ausgeblendete Kurse (Modul Kurse, z. B. Testklasse) nicht zeigen – außer solange eine ihrer Prüfungen läuft
  const HID = CL.filter(c => c.hidden && !inC.get(c.id).some(e => e.status === 'offen' || e.status === 'geschlossen')); CL = CL.filter(c => !HID.includes(c));
  const sortK = (a, b) => a.localeCompare(b, 'de', { numeric: true });
  // Je Kurs eine waagerechte Reihe gleicher Kacheln wie ein Zeitstrahl: links die Vergangenheit, rechts heute, Kommendes und ＋ (die Reihe steht anfangs ganz rechts);
  // darunter Monatsstriche und „heute“. Konto-Menü „Neueste links“ (prefs.zeit_links): umgekehrt, links die neueste und ＋, nach rechts in die Vergangenheit
  // mit Monatsstrichen und „heute“ (gleichmäßige Abstände, nicht maßstabsgetreu). Der Zustand steckt in Farbkante und Schildchen.
  const iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`, today = iso(new Date());
  const days = d => Math.round((new Date(d + 'T12:00:00') - new Date(today + 'T12:00:00')) / 864e5);
  const stOf = e => {
    if (e.status === 'offen') return ['run', `läuft${e.teilnehmer ? ` · ${e.teilnehmer} dabei` : ''}`];
    if (e.status === 'geschlossen') return ['run', 'angehalten'];
    if (e.status === 'beendet') return ['todo', 'auswerten'];
    if (e.status === 'veroeffentlicht') return ['pub', 'veröffentlicht'];
    const d = days(e.datum), when = d === 0 ? 'heute' : d === 1 ? 'morgen' : d > 1 && d <= 14 ? `in ${d} Tagen` : '', w = when ? when + ' · ' : '';
    return !e.has_draft ? ['warn', w + 'Inhalt fehlt'] : e.fertig ? ['ready', w + 'startklar'] : ['draft', w + 'Entwurf'];
  };
  // Reihenfolge der Kurse: läuft › auswerten › steht in 14 Tagen an › Rest (dann nach Name)
  const prio = list => Math.min(3, ...list.map(e => e.status === 'offen' || e.status === 'geschlossen' ? 0 : e.status === 'beendet' ? 1 : e.status === 'entwurf' && days(e.datum) >= 0 && days(e.datum) <= 14 ? 2 : 3));
  const emenu = e => `<div class="ev-more e-more"><button type="button" class="btn sm ghost" data-emore="${e.id}" aria-haspopup="menu" aria-expanded="false" aria-label="Aktionen für „${esc(e.titel || 'Prüfung')}“" title="Aktionen">${ic('dots')}</button><div class="ev-menu" role="menu" hidden>${e.has_draft ? `<button type="button" role="menuitem" data-tdup="${e.id}" title="Dieselbe Prüfung für einen anderen Kurs oder Tag – gleiche Aufgaben und Lösungen (ohne Abgaben und Bewertungen)">${ic('copy')} Duplizieren</button>` : ''}${e.has_draft && !e.nach_of ? `<button type="button" role="menuitem" data-tnach="${e.id}" title="Neue, gleichwertige Aufgaben zu denselben Themen für alle, die gefehlt haben – gekoppelt an diese Prüfung">${ic('link')} Nachholprüfung bauen</button>` : ''}<button type="button" role="menuitem" class="danger" data-tdel="${e.id}">${ic('trash')} Löschen</button></div></div>`;
  const archChip = e => !archivable(e) ? '' : e.archived_ok ? '<span class="chip">archiviert</span>' : e.archived ? '<span class="chip" title="Seit dem Archivieren geändert – beim nächsten Archivieren kommt die neue Fassung ins Archiv">seit Archiv geändert</span>' : '';
  const tile = e => { const [st, lab] = stOf(e), info = e.status === 'entwurf' ? (e.has_draft ? `${e.aufgaben} Aufgaben · ${fmtPts(e.punkte)} P.` : '') : e.teilnehmer ? `${e.teilnehmer} Teilnehmer` : e.erwartet ? `${e.erwartet} erwartet` : '';
    return `<a class="tile et et-${st}${e.nach_of ? ' tnach' : ''}" href="#/p/${e.id}"><span class="et-pill">${esc(lab)}</span><span class="t">${esc(e.titel || 'ohne Titel')}</span>
      <span class="m">${esc(e.art)}${e.dauer ? ` · ${e.dauer} min` : ''}${e.nach_of ? ' · <b class="tnk">Nachholprüfung</b>' : ''}</span>${info ? `<span class="m">${info}</span>` : ''}
      <span class="s">${archChip(e)}${e.resp ? glassesHtml(e.resp) + respChip(e.resp) : ''}<span class="sp"></span>${emenu(e)}</span></a>`; };
  const MON = ['Jan', 'Feb', 'März', 'Apr', 'Mai', 'Juni', 'Juli', 'Aug', 'Sep', 'Okt', 'Nov', 'Dez'];
  const dm = d => `${d.slice(8, 10)}.${d.slice(5, 7)}.`;
  const strip = (list, cid) => {
    const ids = new Set(list.map(x => x.id)), kids = x => list.filter(y => y.nach_of === x.id);
    const R = !S.user.prefs?.zeit_links, top = list.filter(x => !(x.nach_of && ids.has(x.nach_of))).sort((a, b) => (R ? -1 : 1) * (b.datum.localeCompare(a.datum) || b.id - a.id));
    const C = []; let mon = null, tod = false, first = true; const col = (a, b, cls = '') => C.push(`<div class="es-t ${cls}">${a}</div><div class="es-l ${cls}">${b}</div>`);
    const add = cid ? `<button type="button" class="tile et et-add" data-cx="${cid}" title="Neue Prüfung in diesem Kurs">${ic('plus')}<span> Prüfung</span></button>` : '';
    if (!list.length) return `<div class="es-empty">${add}<p class="help">Noch keine Prüfung in diesem Kurs.</p></div>`;
    if (cid && !R) col(add, '', 'es-add');
    if (top.some(x => x.datum === today)) tod = true; // Prüfung heute: ihr Punkt trägt „heute“, kein eigener Strich
    const todayCol = () => { col('<i class="es-now" aria-hidden="true"></i>', '<span class="es-nowl">heute</span>', 'es-today'); tod = true; };
    for (const x of top) {
      if (!tod && (R ? x.datum > today : x.datum < today)) todayCol();
      const m = x.datum.slice(0, 7);
      if (m !== mon) { const [y, mm] = m.split('-'); col('', `<span class="es-ml">${MON[+mm - 1]}${mm === '01' || first ? ' ' + y.slice(2) : ''}</span>`, 'es-mon'); mon = m; first = false; }
      const k = kids(x), [st] = stOf(x);
      col(k.length ? `<div class="tgrp">${tile(x)}${k.map(y => `<span class="tlink" title="gekoppelt: Nachholprüfung" aria-hidden="true">${ic('link')}</span>${tile(y)}`).join('')}</div>` : tile(x),
        `<i class="es-dot et-${st}" aria-hidden="true"></i><span class="es-d${x.datum === today ? ' es-nowl' : ''}">${x.datum === today ? 'heute' : dm(x.datum)}</span>`);
    }
    if (!tod) todayCol();
    if (cid && R) col(add, '', 'es-add');
    return `<div class="es-wrap${R ? ' es-r' : ''}"><div class="es" aria-label="${R ? 'Prüfungen, älteste zuerst – rechts die neueste' : 'Prüfungen, neueste zuerst'}">${C.join('')}</div></div>`;
  };
  const n = k => `${k} Prüfung${k === 1 ? '' : 'en'}`;
  // Sortierung oben: „Als Nächstes“ (läuft › auswerten › steht an › Rest) oder nach Kursen A→Z / Z→A – gemerkt in diesem Browser
  let SORT = 'dran'; try { SORT = localStorage.getItem('probe-esort') || 'dran'; } catch (e) { } if (!['dran', 'az', 'za'].includes(SORT)) SORT = 'dran';
  const byName = (a, b) => sortK(a.name || '', b.name || '') || sortK(a.fach || '', b.fach || ''), dir = SORT === 'za' ? -1 : 1;
  const cls = CL.slice().sort((a, b) => SORT === 'dran' ? prio(inC.get(a.id)) - prio(inC.get(b.id)) || byName(a, b) : dir * byName(a, b)).map(c => `<section class="card klasse-card"><div class="klasse"><h2><a href="#/k/${c.id}">${esc(c.name)}${c.fach ? ' ' + esc(c.fach) : ''}</a></h2><span class="help">${c.roster_n} Schüler:innen · ${n(inC.get(c.id).length)}</span><span class="sp"></span><a class="btn sm ghost" href="#/k/${c.id}">${ic('chart')} Noten</a></div>
    ${strip(inC.get(c.id), c.id)}</section>`).join('');
  const lk = Object.keys(loose).sort((a, b) => SORT === 'dran' ? prio(loose[a]) - prio(loose[b]) || sortK(a, b) : (SORT === 'za' ? -1 : 1) * sortK(a, b));
  const rest = lk.map((k, ki) => `<section class="card klasse-card"><div class="klasse"><h2>${esc(k.replace('\u0000', ' '))}</h2><span class="help">${n(loose[k].length)} · ohne Kurs</span><span class="sp"></span><button class="btn sm" data-mk="${ki}" title="Kurs mit Klasse, Fach und der Namensliste der jüngsten Prüfung anlegen">${ic('plus')} Als Kurs anlegen</button></div>${strip(loose[k])}</section>`).join('');
  const nArch = L.filter(e => archivable(e) && !e.archived_ok).length;
  main.innerHTML = `${tabsHtml('p', S)}${cReqHint()}<div class="bar e-head"><h1>Meine Prüfungen</h1><select id="sj" aria-label="Schuljahr">${C.schuljahre.map(s => `<option${s === S.sj ? ' selected' : ''}>${esc(s)}</option>`).join('')}</select>${CL.length + lk.length > 1 ? `<div class="e-sort" role="radiogroup" aria-label="Sortieren">${[['dran', `${ic('alarm')}<span>Als Nächstes</span>`, 'Was als Nächstes dran ist: laufende, auszuwertende und bald anstehende Prüfungen zuerst'], ['az', `<span>Kurse A→Z</span>`, 'Kurse aufsteigend sortieren'], ['za', `<span>Kurse Z→A</span>`, 'Kurse absteigend sortieren']].map(([k, l, t]) => `<button type="button" role="radio" aria-checked="${SORT === k}" data-esort="${k}" title="${t}">${l}</button>`).join('')}</div>` : ''}<span class="sp"></span><button class="btn pri" id="neu">${ic('plus')} Neue Prüfung</button>
      <div class="ev-more"><button class="btn" id="eMore" aria-haspopup="menu" aria-expanded="false" aria-label="Weitere Aktionen: Prüfung einlesen, Schuljahr archivieren" title="Weitere Aktionen">${ic('dots')}</button><div class="ev-menu" id="eMenu" role="menu" hidden><button role="menuitem" id="einl" title="Prüfung aus einer Archiv-Datei wieder in probe öffnen">${ic('folder')} Prüfung einlesen</button>${L.some(archivable) ? `<button role="menuitem" id="arch" title="Alle beendeten Prüfungen dieses Schuljahres als Archiv">${ic('box')} Schuljahr archivieren${nArch ? ` (${nArch} offen)` : ''}</button>` : ''}</div></div></div>
    ${CL.length || lk.length || HID.length ? `${cls}${rest}${HID.length ? `<p class="help e-hid">${ic('eyeoff')} ausgeblendet: ${HID.map(c => esc(c.name + (c.fach ? ' ' + c.fach : ''))).join(', ')} · <a href="#/klassen">in „Kurse“ einblenden</a></p>` : ''}`
      : `<div class="empty"><img src="${themeIcon(curTheme())}" alt=""><h2>Noch kein Kurs und keine Prüfung in ${esc(S.sj)}</h2><p>Lege unter <a href="#/klassen">„Kurse“</a> zuerst deine Kurse an (Klasse, Fach und Namensliste) – ihre Prüfungen übernehmen die Namen, und unter „Noten“ siehst du alle Ergebnisse.</p></div>`}`;
  menuWire($('#eMore'), $('#eMenu'));
  main.querySelectorAll('.es-wrap.es-r').forEach(w => { w.scrollLeft = w.scrollWidth; }); // „Neueste rechts“: anfangs ganz rechts (heute, Kommendes, ＋)
  $('#sj').onchange = e => { S.sj = e.target.value; viewDashboard(); };
  main.querySelectorAll('[data-esort]').forEach(b => b.onclick = () => { try { localStorage.setItem('probe-esort', b.dataset.esort); } catch (e) { } viewDashboard(); });
  $('#einl').onclick = () => importExams(helpers(), () => viewDashboard());
  $('#arch') && ($('#arch').onclick = async () => { if (await archiveExams(helpers(), L.filter(archivable), { label: `aus dem Schuljahr ${S.sj}` })) viewDashboard(); });
  $('#neu').onclick = () => examForm(null);
  $('#neuk') && ($('#neuk').onclick = () => { location.hash = '#/klassen'; });
  const eClose = keep => main.querySelectorAll('.e-more .ev-menu:not([hidden])').forEach(m => { if (m !== keep) { m.hidden = true; m.previousElementSibling?.setAttribute('aria-expanded', 'false'); } });
  main.onkeydown = ev => { if (ev.key === 'Escape') { const m = main.querySelector('.e-more .ev-menu:not([hidden])'); if (m) { eClose(); m.previousElementSibling?.focus(); } } };
  main.onclick = async ev => {
    const em = ev.target.closest('[data-emore]'); // „⋯“ einer Prüfung (liegt im Link der Kachel: nicht navigieren)
    if (em) { ev.preventDefault(); ev.stopPropagation(); const m = em.nextElementSibling, o = m.hidden; eClose(m); m.hidden = !o; em.setAttribute('aria-expanded', String(o)); if (o) m.querySelector('[role=menuitem]')?.focus(); return; }
    if (ev.target.closest('.e-more .ev-menu') && !ev.target.closest('[role=menuitem]')) { ev.preventDefault(); return; }
    eClose(); 
    const cx = ev.target.closest('[data-cx]');
    if (cx) { try { const D = await loadClass(helpers(), +cx.dataset.cx); examForm(null, { ...D.c, roster: D.roster }); } catch (er) { toast('⚠ ' + esc(er.message)); } return; }
    const mk = ev.target.closest('[data-mk]');
    if (mk) { // Klasse aus vorhandenen Prüfungen: Namensliste der jüngsten Prüfung mit Liste übernehmen
      const G = loose[lk[+mk.dataset.mk]] || [], src = G.filter(e => e.roster_n).sort((a, b) => b.datum.localeCompare(a.datum))[0];
      let roster = []; if (src) { try { roster = (await loadExam(src.id)).roster.map(r => ({ n: r.n, v: r.v })); } catch (er) { } }
      const fids = [...new Set(G.map(e => e.fach_id))];
      classForm(helpers(), null, { name: G[0]?.klasse || '', fach_id: fids.length === 1 ? fids[0] : '', fach: fids.length === 1 ? G[0].fach : '', roster, onSaved: () => viewDashboard() }); return;
    }
    const du = ev.target.closest('[data-tdup]');
    if (du) { ev.preventDefault(); ev.stopPropagation(); const e = L.find(x => x.id === +du.dataset.tdup); if (e) duplicateExam(e, CL); return; }
    const nh = ev.target.closest('[data-tnach]');
    if (nh) { ev.preventDefault(); ev.stopPropagation(); const e = L.find(x => x.id === +nh.dataset.tnach); if (e) nachholExam(e); return; }
    const b = ev.target.closest('[data-tdel]'); if (!b) return;
    ev.preventDefault(); ev.stopPropagation();
    const e = L.find(x => x.id === +b.dataset.tdel);
    if (e && await deleteExam(e)) viewDashboard();
  };
}
/** Prüfung duplizieren: neue Prüfung mit demselben Inhalt (Aufgaben, Lösungen, Punkte), Art, Dauer, Bewertung und Einlass-PIN –
    ohne Termin im Prüfungsplan, Codes, Abgaben, Bewertungen, Kommentare, Respizienz und Protokoll. War das Original fertig, ist die Kopie gleich bereit. */
async function duplicateExam(e, CL) {
  if (!CL) { try { CL = (await api('cl_list', { schuljahr: S.sj })).classes; } catch (er) { CL = []; } }
  const sortK = (a, b) => a.localeCompare(b, 'de', { numeric: true }), C = CL.slice().sort((a, b) => sortK(a.name, b.name) || sortK(a.fach || '', b.fach || ''));
  const pre = C.some(c => c.id === e.class_id) ? e.class_id : C[0]?.id;
  const d = dialog('Prüfung duplizieren', `<p class="help">${esc(e.klasse)} · ${esc(e.fach)} · ${esc(e.art)}${e.titel ? ` – ${esc(e.titel)}` : ''}<br>Die Kopie übernimmt Aufgaben, Lösungen und Punkte, Art, Bearbeitungszeit, Bewertung und Einlass-PIN. Abgaben, Bewertungen, Kommentare, Respizienz und Protokoll kommen nicht mit.</p>
    ${C.length ? field('Für den Kurs', `<select id="dk">${C.map(c => `<option value="${c.id}"${c.id === pre ? ' selected' : ''}>${esc(c.name)}${c.fach ? ' · ' + esc(c.fach) : ''} (${c.roster_n})</option>`).join('')}</select>`, 'Die Namensliste kommt aus dem Kurs (z. B. Parallelklasse oder Nachschreibtermin).') : ''}
    ${field('Tag der Prüfung', `<input type="date" id="dd" value="${esc(e.datum)}">`)}
    <div class="err" id="err"></div><div class="btns"><button class="btn" data-close>Abbrechen</button><button class="btn pri" id="go">${ic('copy')} Kopie anlegen</button></div>`);
  $('#go', d.el).onclick = async () => {
    const datum = $('#dd', d.el).value, c = C.find(x => x.id === +($('#dk', d.el)?.value || 0));
    if (!/^\d{4}-\d{2}-\d{2}$/.test(datum)) { $('#err', d.el).textContent = 'Bitte ein Datum wählen.'; return; }
    $('#go', d.el).disabled = true;
    try {
      const id = await withBusy('Kopie wird angelegt und verschlüsselt …', async () => {
        const src = await loadExam(e.id);
        const r = await api('exam_save', { class_id: c?.id || 0, klasse: c ? c.name : src.klasse, fach_id: c?.fach_id || src.fach_id, datum, art: src.art, erwartet: 0, dauer: src.dauer, pin_on: src.pin_on, pp_on: false, skala: src.skala });
        if (src.draft) {
          const doc = JSON.parse(JSON.stringify(src.draft)); doc.id = 'pf' + Math.random().toString(36).slice(2, 10); // eigener Fortschritt auf den Schüler-Geräten
          let fertig = !!src.fertig, EA = [];
          if (fertig) try { EA = await (await import('./papps.js')).examApps(helpers()); } catch (er) { }
          try { await saveDraft(r.exam, doc, fertig, EA); } catch (er) { if (!fertig) throw er; await saveDraft(r.exam, doc, false); toast('Die Kopie ist als Entwurf gespeichert – bitte im Editor einmal „Fertig“ tippen.', 6000); }
        }
        return r.exam.id;
      });
      d.close(); S.catalog = null; toast('✓ Kopie angelegt'); location.hash = '#/p/' + id;
    } catch (er) { $('#err', d.el).textContent = er.message; $('#go', d.el).disabled = false; }
  };
}
/** Nachholprüfung aus einer Prüfung bauen: gleicher Kurs, gleiche Rahmenbedingungen, Namensliste = wer nachschreibt (die Lehrkraft kreuzt an, nichts vorausgewählt; ohne Abgabe ist markiert);
    danach öffnet sich der KI-Dialog mit den Eingaben von damals und der alten Prüfung als Text im Prompt. Gekoppelt über nach_of. */
async function nachholExam(e) {
  let src, absent = [], kiOld = null;
  try { await withBusy('Prüfung wird entschlüsselt …', async () => {
    src = await loadExam(e.id);
    absent = await (await import('./run.js')).absentOf(src, helpers());
    if (src.ki_enc) try { kiOld = await K.open(S.priv, src.ki_enc); } catch (er) { }
  }); } catch (er) { toast('⚠ ' + esc(er.message)); return; }
  if (!src.draft) { toast('Diese Prüfung hat noch keine Aufgaben – daraus lässt sich keine Nachholprüfung bauen.'); return; }
  // ohne Namensliste der alten Prüfung: Kinder aus dem Kurs zum Ankreuzen – sonst würde die Nachholprüfung den ganzen Kurs (auch für pathfinder) sperren
  let R = src.roster || [], kurs = false;
  if (!R.length && src.class_id) try { R = ((await (await import('./klassen.js')).loadClass(helpers(), src.class_id)).roster || []).map(r => ({ n: r.n, v: r.v, ...(r.sid ? { sid: r.sid } : {}) })); kurs = R.length > 0; } catch (er) { }
  const ak = new Set(absent.map(r => `${r.n}\u0000${r.v}`)), t0 = new Date(); t0.setDate(t0.getDate() + 7);
  const d = dialog('Nachholprüfung bauen', `<p class="help">Zu <b>${esc(e.klasse)} · ${esc(e.fach)} · ${esc(e.art)}${e.titel ? ` – ${esc(e.titel)}` : ''}</b> vom ${esc(fmtDate(e.datum))}. Kurs, Art, Bearbeitungszeit, Bewertung und Einlass-PIN kommen von dort.</p>
    <div class="ed-note nachinfo">${ic('info')} <span>Die <b>alte Prüfung</b> – Aufgaben, Lösungen und Punkte – wird für die Generierung der neuen Aufgaben <b>mit in den KI-Prompt</b> gegeben. Die KI schreibt daraus eine neue, gleichwertige Prüfung zu denselben Themen. ${kiOld?.info ? 'Deine Eingaben im KI-Dialog von damals (auch die Bemerkungen für die KI) stehen gleich wieder drin – du kannst sie vor dem Erstellen anpassen.' : 'Eingaben aus dem KI-Dialog von damals sind nicht gespeichert (ältere Prüfung) – die Themen ergeben sich aus der alten Prüfung.'} An die KI geht nur der Inhalt, keine Namen und keine Antworten.</span></div>
    ${field('Tag der Nachholprüfung', `<input type="date" id="nd" value="${t0.toISOString().slice(0, 10)}">`)}
    ${R.length ? `<label class="f">Wer schreibt nach? <span class="help">(meist 1–3 Kinder – bitte ankreuzen${kurs ? '; die alte Prüfung hatte keine Namensliste, die Namen kommen aus dem Kurs – nur die Angekreuzten werden für pathfinder gesperrt' : ''}${absent.length && absent.length < R.length ? `; ohne Abgabe: ${absent.length} von ${R.length}, markiert` : ''})</span></label><div class="nachlist">${R.map((r, i) => `<label class="ck"><input type="checkbox" data-ni="${i}"> ${esc(r.n)}, ${esc(r.v)}${absent.length < R.length && ak.has(`${r.n}\u0000${r.v}`) ? ' <span class="chip">ohne Abgabe</span>' : ''}${r.nta?.z ? ` <span class="chip">NA +${r.nta.z} %</span>` : ''}</label>`).join('')}</div>` : '<p class="help">Die Prüfung hat keine Namensliste – die Nachholprüfung bekommt die Namensliste des Kurses.</p>'}
    <div class="err" id="err"></div><div class="btns"><button class="btn" data-close>Abbrechen</button><button class="btn pri" id="go">${ic('link')} Anlegen und KI-Dialog öffnen</button></div>`);
  $('#go', d.el).onclick = async () => {
    const datum = $('#nd', d.el).value, pick = R.filter((r, i) => $(`[data-ni="${i}"]`, d.el)?.checked);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(datum)) { $('#err', d.el).textContent = 'Bitte ein Datum wählen.'; return; }
    if (R.length && !pick.length) { $('#err', d.el).textContent = 'Bitte mindestens eine Person ankreuzen.'; return; }
    $('#go', d.el).disabled = true;
    try {
      const ex = await withBusy('Nachholprüfung wird angelegt …', async () => {
        const r = await api('exam_save', { class_id: src.class_id || 0, klasse: src.klasse, fach_id: src.fach_id, datum, art: src.art, erwartet: pick.length || 0, dauer: src.dauer, pin_on: src.pin_on, pp_on: false, skala: src.skala, nach_of: src.id });
        if (R.length) { const L = pick.map(x => { const y = { ...x }; delete y.t; delete y.r; return y; }); // eigene QR-Codes und Ergebniscodes für die Nachholprüfung
          await api('exam_roster', { id: r.exam.id, roster_enc: await K.seal(S.keys.pub_key, L), roster_n: L.length }); }
        return r.exam;
      });
      d.close(); S.catalog = null; location.hash = '#/p/' + ex.id;
      const jg = +((String(src.klasse).match(/\b(5|6|7|8|9|1[0-3])/) || [])[1] || 0);
      openEditor(ex, null, false, { kiPreset: { art: 'pruefung', ...(kiOld?.info ? { info: kiOld.info } : { fresh: true, fach: src.fach, ...(jg ? { jg } : {}) }), ...(src.dauer ? { min: src.dauer } : {}), nach: { title: src.titel || `${src.fach} · ${src.art}`, doc: absent.adj ? (await import('./anpassung.js')).docMitAnpassung(src.draft, { adj: absent.adj }) : src.draft } } }); // nachträglich angepasste Wertung des Originals gilt für die neue Nachholprüfung mit
    } catch (er) { $('#err', d.el).textContent = er.message; $('#go', d.el).disabled = false; }
  };
}
/** Prüfung endgültig löschen – mit doppelter Nachfrage. Laufende Prüfungen erst beenden. */
async function deleteExam(e) {
  const name = `${e.klasse} · ${e.fach} · ${e.art} vom ${fmtDate(e.datum)}${e.titel ? ` („${e.titel}“)` : ''}`;
  if (['offen', 'geschlossen'].includes(e.status)) { alert(`Die Prüfung ${name} läuft noch. Beende sie zuerst, dann kannst du sie löschen.`); return false; }
  if (!confirm(`Prüfung ${name} löschen?`)) return false;
  if (!confirm(`Bist du sicher?\n\nDie Prüfung wird endgültig vom Server gelöscht – mit Inhalt, Lösungen, Klassenliste, allen Abgaben und Bewertungen sowie den Ergebnisseiten der Schüler. Das lässt sich nicht rückgängig machen.${e.resp ? '\n\nDie bei der Fachleitung eingereichte Fassung (Respizienz) bleibt dort erhalten.' : ''}`)) return false;
  try { await api('exam_delete', { id: e.id }); S.catalog = null; toast('🗑 Prüfung gelöscht'); return true; }
  catch (er) { toast('⚠ ' + esc(er.message), 5000); return false; }
}

/* ---------- Prüfung anlegen und Rahmenbedingungen ---------- */
async function examForm(e, cls = null) {
  const C = await catalog();
  // Klasse aus „Klassen“ wählen (angelegt wird sie nur dort); Fach und Notenpunkte (Oberstufenkurs) kommen aus ihr
  const sj = e?.schuljahr || S.sj, CLs = (await api('cl_list', { schuljahr: sj }).catch(() => ({ classes: [] }))).classes.sort((a, b) => a.name.localeCompare(b.name, 'de', { numeric: true }) || (a.fach || '').localeCompare(b.fach || '', 'de'));
  if (!e && !CLs.length) { const { needClass } = await import('./kmodul.js'); needClass(helpers(), 'eine Prüfung'); return; }
  const F = [...C.faecher]; if (e?.fach_id && !F.some(f => +f.id === +e.fach_id)) F.push({ id: e.fach_id, name: e.fach });
  if (cls?.fach_id && !F.some(f => +f.id === +cls.fach_id)) F.push({ id: cls.fach_id, name: cls.fach });
  const v = e || { class_id: cls?.id || CLs[0]?.id, klasse: cls?.name || '', fach_id: cls?.fach_id || F[0]?.id, datum: new Date().toISOString().slice(0, 10), art: 'AKL', erwartet: 0, dauer: 20, pin_on: true, pp_on: false, skala: 'noten' };
  const d = dialog(e ? 'Rahmenbedingungen' : cls ? `Neue Prüfung · ${esc(cls.name)}` : 'Neue Prüfung', `
    ${cls ? `<p class="help">Die Namensliste der Klasse (${cls.roster?.length || 0} Schüler:innen) wird übernommen.</p>` : ''}
    <div class="row">${field('Kurs', `<select id="kc">${e && !e.class_id ? `<option value="">${esc(e.klasse)} (ohne Klasse)</option>` : ''}${CLs.map(c => `<option value="${c.id}"${+c.id === +(v.class_id || 0) ? ' selected' : ''}>${esc(c.name)}${c.fach ? ' · ' + esc(c.fach) : ''}${c.oberstufe ? ' (Oberstufe)' : ''}</option>`).join('')}</select>`, e || cls ? '' : 'Neue Klassen legst du unter „Klassen“ an.')}
    <span id="faW">${field('Fach', `<select id="fa">${F.map(f => `<option value="${f.id}"${+f.id === +v.fach_id ? ' selected' : ''}>${esc(f.name)}</option>`).join('')}</select>`, C.eigene ? 'Deine Fächer – weitere über deinen Namen oben rechts → Meine Fächer.' : 'Lege über deinen Namen oben rechts → Meine Fächer fest, welche Fächer du unterrichtest.')}</span></div>
    <div class="row">${field('Tag der Prüfung', `<input type="date" id="da" value="${esc(v.datum)}">`)}${field('Art', `<select id="ar">${Object.entries(ARTEN).map(([k, n]) => `<option value="${esc(k)}"${k === v.art ? ' selected' : ''}>${esc(n)}</option>`).join('')}</select>`)}</div>
    <div class="row">${field('Bearbeitungszeit (Minuten)', `<input type="number" id="du" min="0" max="600" inputmode="numeric" value="${v.dauer || ''}" placeholder="20">`, 'Leer = ohne Countdown.')}
    ${field('Erwartete Teilnehmer', `<input type="number" id="er" min="0" max="200" inputmode="numeric" value="${v.erwartet || ''}" placeholder="z. B. 28">`, 'Mit Klassenliste automatisch.')}</div>
    ${field('Bewertung', `<select id="sk"><option value="noten"${v.skala !== 'punkte' ? ' selected' : ''}>Noten 1–6</option><option value="punkte"${v.skala === 'punkte' ? ' selected' : ''}>Punkte 0–15 (Oberstufe)</option></select>`)}
    <label class="ck"><input type="checkbox" id="pin"${v.pin_on ? ' checked' : ''}>Einlass-PIN: Schüler geben zusätzlich zum QR-Code eine PIN ein, die nur am Beamer steht.</label>
    <label class="ck" id="ppW"><input type="checkbox" id="ppo"${v.pp_on ? ' checked' : ''}>Termin steht – in den Prüfungsplan der Klasse eintragen (Schüler:innen sehen dann Datum, Art und Fach).</label>
    <div class="err" id="err"></div><div class="btns"><button class="btn pri" id="go">${e ? 'Speichern' : 'Prüfung anlegen'}</button></div>`);
  const kc = $('#kc', d.el), clOf = () => CLs.find(c => c.id === +kc.value);
  const syncC = first => { const c = clOf(); $('#faW', d.el).hidden = !!c?.fach_id; if (c?.fach_id) $('#fa', d.el).value = String(c.fach_id); if (!e && !first) $('#sk', d.el).value = c?.oberstufe ? 'punkte' : 'noten'; };
  kc.onchange = () => syncC(false); syncC(true); if (!e && clOf()?.oberstufe) $('#sk', d.el).value = 'punkte';
  const syncPP = () => { $('#ppW', d.el).hidden = !PP_ARTEN.includes($('#ar', d.el).value); }; $('#ar', d.el).addEventListener('change', syncPP); syncPP();
  $('#go', d.el).onclick = async () => {
    const c = clOf();
    const data = { id: e?.id, class_id: c?.id || 0, klasse: c ? c.name : (e?.klasse || ''), fach_id: c?.fach_id || +$('#fa', d.el).value, datum: $('#da', d.el).value, art: $('#ar', d.el).value, dauer: +$('#du', d.el).value || 0, erwartet: +$('#er', d.el).value || 0, skala: $('#sk', d.el).value, pin_on: $('#pin', d.el).checked, pp_on: $('#ppo', d.el).checked };
    if (!data.klasse) { $('#err', d.el).textContent = 'Bitte die Klasse eintragen.'; return; }
    try {
      const r = await api('exam_save', data); d.close(); S.catalog = null;
      if (e) { toast('✓ gespeichert'); viewExam(e.id); }
      else {
        S.sj = r.exam.schuljahr; location.hash = '#/p/' + r.exam.id; toast('✓ Prüfung angelegt – jetzt die Inhalte bauen'); // erst die Übersicht der Prüfung; „Prüfungsinhalte bauen“ pulsiert
      }
    } catch (er) { $('#err', d.el).textContent = er.message; }
  };
}

/* ---------- Eine Prüfung ---------- */
/** Prüfungsschlüssel (für die Schülerfassung): einmal je Prüfung erzeugt, für die Lehrkraft verschlüsselt auf dem Server */
const EKEYS = new Map();
async function examKey(e) {
  if (EKEYS.has(e.id)) return EKEYS.get(e.id);
  let enc = e.skey_enc;
  if (!enc) { const r = await api('exam_skey', { id: e.id, skey_enc: await K.seal(S.keys.pub_key, { k: K.newExamKey() }) }); enc = r.exam.skey_enc; e.skey_enc = enc; }
  const { k } = await K.open(S.priv, enc); EKEYS.set(e.id, k); return k;
}
/** Warnung: Die Prüfung lädt bzw. verlinkt fremde Domains (im Prüfungsmodus gibt das MDM nur probe frei) – fremdadressen.js */
async function fremdLocal(list) { if (!list.some(f => f.kind === 'App')) return []; try { return (await api('lp_list')).apps_lokal || []; } catch (er) { return []; } }
async function fremdDialog(list) {
  const F = await import('./fremdadressen.js'), html = F.foreignHtml(list, esc, await fremdLocal(list)).replace(/^<section class="card fremd-card" role="alert"><h2>[\s\S]*?<\/h2>/, '<div class="fremd-card fremd-in">').replace(/<\/section>$/, '</div>');
  const d = dialog('Fremde Adressen in dieser Prüfung', html + '<div class="btns"><button class="btn pri" data-ok>Verstanden</button></div>', { wide: true });
  d.el.querySelector('[data-ok]').onclick = () => d.close();
}
async function fremdCard(e) {
  try {
    const r = await api('exam_student', { id: e.id }), doc = await K.openExamDoc(await examKey(e), r.student_enc);
    const F = await import('./fremdadressen.js'), list = F.foreignRefs(doc); if (!list.length) return;
    const html = F.foreignHtml(list, esc, await fremdLocal(list)), col = main.querySelector('#fremdSlot') || main.querySelector('.grid2 .cards'); if (!col || col.querySelector('.fremd-card')) return;
    col.insertAdjacentHTML('afterbegin', html);
  } catch (er) { }
}
async function loadExam(id) {
  const { exam } = await api('exam_get', { id });
  exam.draft = exam.draft_enc ? await K.open(S.priv, exam.draft_enc) : null;
  exam.roster = exam.roster_enc ? await K.open(S.priv, exam.roster_enc) : [];
  return exam;
}
async function viewExam(id) {
  main.innerHTML = '<p class="help">lädt …</p>';
  stopLive();
  let e; try { e = await loadExam(id); } catch (er) { main.innerHTML = `<a class="back" href="#/">‹ Meine Prüfungen</a><p class="err">${esc(er.message)}</p>`; return; }
  const H = helpers();
  if (e.status === 'entwurf' && e.legacy_doc && e.draft) { // alte, unverschlüsselte Schülerfassung: jetzt verschlüsselt neu fertigstellen
    try { await withBusy('Prüfung wird verschlüsselt …', () => saveDraft(e, e.draft, true)); e = await loadExam(id);
      if (e.pqr) toast('🔐 Die Aufgaben sind jetzt verschlüsselt. Persönliche QR-Codes bitte neu drucken – alte Blätter funktionieren nicht mehr.', 9000); }
    catch (er) { toast('⚠ ' + esc(er.message), 5000); }
  }
  if (['offen', 'geschlossen'].includes(e.status)) return viewLive(e, H);
  if (['beendet', 'veroeffentlicht'].includes(e.status)) return viewEval(e, H);
  const R = e.roster || [], RCL = (await (await import('./kmodul.js')).otherClasses(helpers(), 0)).filter(c => c.id !== e.class_id);
  const KM = await import('./klassen.js'), NA = await KM.ntaOf(helpers(), e.class_id);
  const NAL = (R.length ? R.map(r => ({ ...r, nta: NA.find(r) })).filter(r => r.nta) : NA.L).sort((a, b) => a.n.localeCompare(b.n, 'de'));
  const naCard = NAL.length ? `<section class="card nta-card"><h2>Nachteilsausgleich</h2><table class="t"><tr><th>Name</th><th>Zeitzuschlag</th><th>Sehbehinderung</th><th>Notiz</th></tr>${NAL.map(r => `<tr><td><b>${esc(r.n)}</b>, ${esc(r.v)}</td>
      <td>${r.nta.z ? `+${r.nta.z} %${e.dauer ? ` = <b>+${KM.ntaMin(e.dauer, r.nta.z)} min</b>` : ''}` : '–'}</td><td>${r.nta.seh ? 'ja' : '–'}</td><td>${esc(r.nta.notiz || '–')}</td></tr>`).join('')}</table>
      <p class="help">Aus der Namensliste des Kurses (ändern unter <a href="#/k/${e.class_id}">Kurse</a> › Kurs bearbeiten). Den Zeitzuschlag trägt probe beim Start automatisch ein, sobald sich das Kind anmeldet; verlängerst du für alle, bekommt es anteilig mehr (immer auf volle Minuten aufgerundet). Dafür muss die Live-Ansicht der Prüfung geöffnet sein.</p></section>` : '';
  // Prüfungsvorbereitung: Startleiste mit „Prüfung starten“ als Hauptknopf, Startklar-Liste, Rahmenbedingungen als eine Zeile; Klassenliste einklappbar
  const st = !e.draft ? ['warn', 'Inhalt fehlt'] : e.fertig ? ['good', '✓ startklar'] : ['warn', 'Entwurf'];
  const qrN = R.filter(r => r.t).length, ok = (on, html) => `<li class="${on ? 'ok' : 'todo'}">${on ? ic('check') : '<span class="ex-o" aria-hidden="true"></span>'}<span>${html}</span></li>`;
  const ready = [
    ok(!!e.draft && e.fertig, !e.draft ? 'Noch kein Inhalt' : e.fertig ? `Inhalt fertig · ${e.aufgaben} Aufgaben · ${fmtPts(e.punkte)} Punkte` : 'Inhalt noch Entwurf – im Editor „✓ Fertig – zurück zu probe“ tippen'),
    R.length ? ok(true, `Klassenliste: ${R.length} Schüler${e.class_id ? ' aus dem Kurs' : ''}`) : `<li class="opt"><span class="ex-o" aria-hidden="true"></span><span>Keine Klassenliste (optional – damit siehst du, wer fehlt)</span></li>`,
    PP_ARTEN.includes(e.art) ? ok(e.pp_on, e.pp_on ? 'Im Prüfungsplan eingetragen' : 'Nicht im Prüfungsplan (Termin steht noch nicht)') : '',
    e.pqr ? ok(R.length && qrN >= R.length, `Persönliche QR-Codes: ${qrN} von ${R.length} erzeugt${R.length && qrN < R.length ? ' · <button type="button" class="linkbtn" data-qrgo="1">jetzt erzeugen</button>' : ''}`) : ok(true, `Einlass mit Klassen-QR-Code${e.pin_on ? ' und PIN' : ''}`),
    NAL.length ? ok(true, `Nachteilsausgleich: ${NAL.length} ${NAL.length === 1 ? 'Kind' : 'Kinder'} (siehe unten)`) : ''].join('');
  const metaLn = [esc(fmtDate(e.datum)), e.dauer ? `${e.dauer} min` : 'ohne Countdown', e.erwartet ? `${e.erwartet} Teilnehmer` : '', `Einlass-PIN ${e.pin_on ? 'an' : 'aus'}`, e.skala === 'punkte' ? 'Punkte 0–15' : 'Noten 1–6', `Schuljahr ${esc(e.schuljahr)}`].filter(Boolean).join(' · ');
  const rOpen = !R.length;
  main.innerHTML = `<a class="back" href="#/">‹ Meine Prüfungen</a>
    <h1>${esc(e.klasse)} · ${esc(e.fach)} · ${esc(e.art)}${e.nach_of ? ' <span class="chip">Nachholprüfung</span>' : ''}</h1>
    ${e.draft ? `<p class="ex-title">${esc(e.titel || 'ohne Titel')}</p>` : ''}
    <p class="sub ex-meta">${metaLn} <button type="button" class="btn sm ghost" id="meta" title="Klasse, Fach, Datum, Art, Bearbeitungszeit, Einlass-PIN, Bewertung ändern">${ic('edit')} ändern</button></p><div id="nachInfo"></div>
    <div id="fremdSlot"></div>
    <section class="card ex-start"><div class="bar ex-sbar"><span class="chip ${st[0]}">${st[1]}</span>${e.draft ? `<span class="help">${e.fertig ? 'übernommen' : 'zwischengespeichert'} ${new Date(e.updated * 1000).toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' })}</span>` : ''}<span class="sp"></span>
      <button class="btn" id="sview"${e.fertig ? '' : ' disabled'} title="Die Prüfung in einem neuen Tab so ansehen, wie sie auf dem iPad der Schüler erscheint – nichts wird gespeichert">${ic('eye')} Schülersicht</button>
      <button class="btn${e.fertig ? '' : ' pri'}${e.draft ? '' : ' pulse'}" id="edit">${ic('edit')} ${e.draft ? 'Bearbeiten' : 'Prüfungsinhalte bauen'}</button>
      <button class="btn pri" id="start"${e.fertig ? '' : ' disabled'}>${ic('play')} Prüfung starten</button>
      <div class="ev-more"><button class="btn" id="xMore" aria-haspopup="menu" aria-expanded="false" aria-label="Weitere Aktionen: Duplizieren, Nachholprüfung, Löschen" title="Weitere Aktionen">${ic('dots')}</button><div class="ev-menu" id="xMenu" role="menu" hidden>${e.draft ? `<button role="menuitem" id="dup" title="Dieselbe Prüfung für einen anderen Kurs oder Tag – gleiche Aufgaben und Lösungen">${ic('copy')} Duplizieren</button>${e.nach_of ? '' : `<button role="menuitem" id="nach" title="Neue, gleichwertige Aufgaben zu denselben Themen für alle, die gefehlt haben – gekoppelt an diese Prüfung">${ic('link')} Nachholprüfung bauen</button>`}<hr>` : ''}<button role="menuitem" class="danger" id="del" title="Löscht die Prüfung mit Inhalt und Klassenliste endgültig">${ic('trash')} Prüfung löschen</button></div></div></div>
      <ul class="ex-ready">${ready}</ul>
      <p class="help" style="margin:8px 0 0">${e.fertig ? (e.pqr ? 'Beim Start scannen die Schüler:innen ihren persönlichen QR-Code' + (e.pin_on ? ' und geben die PIN ein' : '') : 'Beim Start bekommt die Prüfung einen QR-Code' + (e.pin_on ? ' und eine PIN' : '')) + '. Danach lässt sich der Inhalt nicht mehr ändern.' : 'Erst den Inhalt fertigstellen (im Editor „✓ Fertig – zurück zu probe“).'} <button class="linkbtn chk-link" id="chk">${ic('checkbox')} Checkliste für den Prüfungstag</button></p></section>
    ${naCard}
    <details class="card ex-roster" data-exsec="roster"${rOpen ? ' open' : ''}><summary><h2>Klassenliste</h2><span class="help">${R.length ? `${R.length} Schüler${e.class_id ? ' · aus dem Kurs' : ''}` : 'keine'}</span>${e.class_id ? `<a class="help" href="#/k/${e.class_id}">zum Kurs ›</a>` : ''}</summary>
        ${R.length ? `<p>${R.length} Schüler · während der Prüfung siehst du, wer fehlt.</p><ul class="names">${R.map(s2 => `<li>${esc(s2.n)}, ${esc(s2.v)}${KM.ntaChips(esc, NA.find(s2))}</li>`).join('')}</ul>` : '<p class="help">Optional: Mit einer Liste der Vor- und Nachnamen erkennt probe, wer bei der Prüfung fehlt. Die Namen werden verschlüsselt gespeichert.</p>'}
        <div class="btns" style="margin-top:10px"><button class="btn" id="csv">${ic('upload')} Klassenliste einlesen</button><button class="btn" id="paste">Namen einfügen</button>${RCL.length ? `<select id="rfrom" style="width:auto" aria-label="Namen aus anderen Klassen übernehmen"><option value="">Namen aus anderen Klassen …</option>${RCL.map(c => `<option value="${c.id}">${esc(c.name)}${c.fach ? ' ' + esc(c.fach) : ''} · ${esc(c.schuljahr)} (${c.roster_n})</option>`).join('')}</select>` : ''}${e.class_id ? `<button class="btn" id="fromcl">${ic('refresh')} aus dem Kurs übernehmen</button>` : ''}${R.length ? '<button class="btn danger" id="rdel">Liste entfernen</button>' : ''}</div>
        <button class="linkbtn" data-tip="klasse">Woher bekomme ich die?</button></details>
    <section class="card"><h2>Durchführung</h2>
        <div class="pqr-row"><label class="switch"><input type="checkbox" id="pqr"${e.pqr ? ' checked' : ''}${!R.length && !e.pqr ? ' disabled' : ''}><span></span></label><b>Persönliche QR-Codes</b><button class="linkbtn" data-tip="pqr">Was bedeutet das?</button></div>
        ${!R.length ? `<p class="help">${e.pqr ? '⚠ ' : ''}Dafür zuerst die Klassenliste einlesen.</p>` : ''}
        ${e.pqr && R.length ? `<div class="btns" style="margin:4px 0 8px"><button class="btn" id="qrgen">${ic('qr')} QR-Codes generieren</button><span class="help">${qrN ? `für ${qrN} von ${R.length} Schüler:innen erzeugt` : ''}</span></div>` : ''}</section>`;
  menuWire($('#xMore'), $('#xMenu'));
  main.querySelector('[data-qrgo]')?.addEventListener('click', () => $('#qrgen')?.click());
  if (e.fertig) fremdCard(e); // fremde Domains (MDM) – Warnkarte oben
  $('#edit').onclick = () => openEditor(e, e.draft);
  // Kopplung Prüfung ↔ Nachholprüfung(en): gegenseitig verlinken
  api('exam_list', { schuljahr: e.schuljahr }).then(r => { const L = r.exams || [], el = $('#nachInfo'); if (!el) return;
    const lk = x => `<a href="#/p/${x.id}">${esc(x.klasse)} · ${esc(x.art)} vom ${esc(fmtDate(x.datum))}</a>`;
    const orig = e.nach_of ? L.find(x => x.id === e.nach_of) : null, kids = L.filter(x => x.nach_of === e.id);
    if (orig) el.innerHTML = `<p class="nachref">${ic('link')} Nachholprüfung zu ${lk(orig)} – eigene Bewertung; zur Respizienz geht sie zusammen mit der Originalprüfung.</p>`;
    else if (kids.length) el.innerHTML = `<p class="nachref">${ic('link')} Gekoppelte Nachholprüfung${kids.length > 1 ? 'en' : ''}: ${kids.map(lk).join(', ')} – zur Respizienz gehen sie zusammen mit dieser Prüfung.</p>`;
  }).catch(() => { });
  $('#sview').onclick = () => import('./sview.js').then(m => m.studentView(helpers(), e));
  $('#start').onclick = async () => {
    if (!confirm(`Prüfung ${e.klasse} · ${e.fach} jetzt starten? Schüler können sich dann per QR-Code anmelden.`)) return;
    if (!await recGate(helpers(), 'deiner ersten Prüfung')) return;
    try { await api('exam_state', { id: e.id, to: 'offen' }); viewExam(e.id); } catch (er) { toast('⚠ ' + esc(er.message), 5000); }
  };
  $('#meta').onclick = () => examForm(e);
  main.querySelectorAll('[data-tip]').forEach(b => b.onclick = () => tip(b, TIPS[b.dataset.tip]));
  $('#pqr').onchange = async ev => {
    try { await api('exam_pqr', { id: e.id, on: ev.target.checked }); viewExam(e.id); } catch (er) { ev.target.checked = !ev.target.checked; toast('⚠ ' + esc(er.message)); }
  };
  $('#qrgen') && ($('#qrgen').onclick = () => qrCodes(e));
  $('#chk').onclick = () => checklist(e, $('#chk'));
  // Namen ergänzen (Mischklassen: mehrere Listen nacheinander) – alle oder ausgewählte
  const nk = r => `${r.n}|${r.v}`.toLowerCase().replace(/\s+/g, ' ').trim();
  const addR = async (L, from, direkt = false) => { const { pickNames } = await import('./kmodul.js'), N = direkt ? L.filter(r => !R.some(x => nk(x) === nk(r))) : await pickNames(helpers(), L, R, from); if (N?.length) saveRoster(e, [...R.map(x => ({ ...x })), ...N]); else if (direkt) toast(L.length ? 'Diese Namen stehen schon in der Liste.' : '⚠ Keine Namen erkannt'); };
  $('#csv').onclick = () => pickFile('.csv,.txt,text/csv,text/plain', async f => addR(parseNames(await f.text()), f.name));
  $('#rfrom') && ($('#rfrom').onchange = async ev => { const id = +ev.target.value; ev.target.value = ''; if (!id) return; try { const D = await loadClass(helpers(), id); addR(D.roster.map(x => ({ n: x.n, v: x.v })), `${D.c.name} ${D.c.fach || ''}`.trim()); } catch (er) { toast('⚠ ' + esc(er.message)); } });
  $('#paste').onclick = () => {
    const d = dialog('Namen einfügen', `${field('Eine Zeile pro Schüler', '<textarea id="t" rows="10" placeholder="Muster;Max&#10;Beispiel;Erika&#10;oder: Max Muster"></textarea>', 'Aus Excel oder der Schulverwaltung kopieren: Nachname und Vorname in zwei Spalten, oder „Nachname, Vorname“, oder „Vorname Nachname“.')}<button class="btn pri" id="go">Übernehmen</button>`);
    $('#go', d.el).onclick = () => { const L = parseNames($('#t', d.el).value); d.close(); addR(L, '', true); };
  };
  $('#fromcl') && ($('#fromcl').onclick = async () => { try { const D = await loadClass(helpers(), e.class_id); saveRoster(e, D.roster.map(x => ({ n: x.n, v: x.v, sid: x.sid }))); } catch (er) { toast('⚠ ' + esc(er.message)); } });
  $('#rdel') && ($('#rdel').onclick = async () => { if (!confirm('Klassenliste entfernen?')) return; await api('exam_roster', { id: e.id, roster_enc: null, roster_n: 0 }); viewExam(e.id); });
  $('#del').onclick = async () => { if (await deleteExam(e)) location.hash = '#/'; };
  $('#dup') && ($('#dup').onclick = () => duplicateExam(e));
  $('#nach') && ($('#nach').onclick = () => nachholExam(e));
}
function pickFile(accept, fn) { const i = document.createElement('input'); i.type = 'file'; i.accept = accept; i.onchange = () => i.files[0] && fn(i.files[0]); i.click(); }

/** Namensliste lesen: CSV/Tabelle mit Vor- und Nachname, „Nachname, Vorname“ oder „Vorname Nachname“ */
export function parseNames(text) {
  const lines = String(text || '').replace(/^﻿/, '').split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  if (!lines.length) return [];
  const sep = [';', '\t', ','].find(s => lines.slice(0, 5).every(l => l.includes(s)));
  let rows = lines.map(l => sep ? l.split(sep).map(x => x.trim().replace(/^"|"$/g, '')) : [l]);
  let iv = -1, inn = -1;
  const h = rows[0].map(x => x.toLowerCase());
  if (h.some(x => /vorname|nachname|name|schüler/.test(x))) { iv = h.findIndex(x => /vorname|rufname/.test(x)); inn = h.findIndex(x => /nachname|familienname/.test(x) || (x === 'name')); rows = rows.slice(1); }
  const out = [];
  for (const r of rows) {
    let v = '', n = '';
    if (iv >= 0 && inn >= 0) { v = r[iv] || ''; n = r[inn] || ''; }
    else if (r.length >= 2 && r[1]) { n = r[0]; v = r[1]; } // zwei Spalten: Nachname, Vorname (Schulverwaltung)
    else { const t = r[0]; if (t.includes(',')) { [n, v] = t.split(',').map(x => x.trim()); } else { const p = t.split(/\s+/); n = p.pop(); v = p.join(' '); } }
    if (v || n) out.push({ v: v.trim(), n: n.trim() });
  }
  return out.sort((a, b) => a.n.localeCompare(b.n, 'de') || a.v.localeCompare(b.v, 'de'));
}
const TIPS = {
  klasse: 'Klassenliste mit Schüler:innen aus einer Schulverwaltung (z. B. Infoportal) exportieren und hier einlesen.',
  pqr: '<p>Wird dieser Schalter aktiviert, so wählen sich die Schüler:innen mit einem <b>individuellen QR-Code</b> ein.</p><p>Wenn deaktiviert, wählen sich die Schüler:innen über einen <b>gemeinsamen</b>, an der Tafel projizierten QR-Code ein und geben anschließend ihren Namen ein.</p>',
};
/** Checkliste vor dem Start – Häkchen je Prüfung auf diesem Gerät gemerkt (nur zur Erinnerung) */
const CHECKS = e => [
  ['vorschau', 'Prüfung einmal selbst im Vorschau-Modus durchgearbeitet'],
  ...(e.pqr ? [['qr', 'Persönliche QR-Codes sind aktiviert: Sind sie bereits ausgedruckt?']] : []),
  ['notizen', 'Sind handschriftliche Notizen erlaubt?'],
  ['sicht', 'Trennwände/Sichtschutz organisiert?'],
  ['teacher', 'Teacher App: Klasse wählen und Vorlage „Digitale Prüfung mit probe“ starten'],
  [null, 'Achtung: Startest du in der Teacher App die Vorlage für digitale Prüfungen, dann ist für die Schüler:innen nur noch die Website probe.pandapy.de, die Safari-App und die Kamera-App freigeschaltet.'],
  ['classroom', 'Apple Classroom starten und Klasse wählen: Alle Schülergeräte sichtbar?'],
  ['ersatz', '1–3 Ersatz-iPads aus dem Tabletwagen mitbringen. Diese können auch als Powerbank dienen, wenn der Akku eines Schülergeräts schwach wird.'],
];
function checklist(e, anchor) {
  const KEY = 'probe.check.' + e.id; let done = {}; try { done = JSON.parse(localStorage.getItem(KEY)) || {}; } catch (er) { }
  const t = tip(anchor, `<b class="chk-h">Daran musst du denken</b><ul class="chk">${CHECKS(e).map(([k, txt]) => k
    ? `<li><label><input type="checkbox" data-ck="${k}"${done[k] ? ' checked' : ''}><span>${esc(txt)}</span></label></li>`
    : `<li class="chk-warn">⚠ ${esc(txt)}</li>`).join('')}</ul>`);
  t.classList.add('wide');
  t.onchange = ev => { const c = ev.target.closest('[data-ck]'); if (!c) return; done[c.dataset.ck] = c.checked; try { localStorage.setItem(KEY, JSON.stringify(done)); } catch (er) { } };
}
/** Persönliche QR-Codes: fehlende Schlüssel ergänzen (verschlüsselt in der Klassenliste), Druckbogen als PDF */
async function qrCodes(e) {
  const R = (e.roster || []).map(r => ({ ...r }));
  if (!R.length || !e.code) { toast('⚠ Erst die Klassenliste einlesen'); return; }
  try {
    if (ensureTokens(R)) await withBusy('QR-Codes werden erzeugt …', async () => api('exam_roster', { id: e.id, roster_enc: await K.seal(S.keys.pub_key, R), roster_n: R.length }));
    e.roster = R;
  } catch (er) { toast('⚠ ' + esc(er.message), 5000); return; }
  await viewExam(e.id); // zeigt „für n von m erzeugt“ – vor dem Dialog, sonst schließt der Neuaufbau ihn
  const d = dialog('▦ Persönliche QR-Codes', `<p>Individuelle QR-Codes für deine Schüler:innen wurden generiert. Drucke sie aus und teile sie am Prüfungstermin deinen Schüler:innen aus.</p>
    <p class="help">Ein A4-Blatt je Schüler:in (${R.length} Seiten): oben Name, Prüfung, Datum, QR-Code und der Zugangscode zur persönlichen Auswertung, darunter Karopapier als Schmierblatt für die Prüfung. Kommen später Namen dazu, einfach erneut generieren – schon gedruckte Blätter bleiben gültig.</p>
    <div class="btns"><button class="btn pri" id="go">⇩ Datei laden</button></div>`);
  let k = ''; try { k = await examKey(e); } catch (er) { toast('⚠ ' + esc(er.message), 5000); return; }
  $('#go', d.el).onclick = () => { try { showPdf(qrSheetPdf(e, R, k), `QR-Codes_${e.klasse}_${e.fach}_${e.datum}.pdf`.replace(/[^\wäöüÄÖÜß.-]+/g, '_')); } catch (er) { toast('⚠ ' + esc(er.message), 5000); } };
}
async function saveRoster(e, L) {
  if (!L.length) { toast('⚠ Keine Namen erkannt'); return; }
  L = keepTokens(e.roster, L); // schon gedruckte persönliche QR-Codes bleiben für gleiche Namen gültig
  await withBusy('Klassenliste wird verschlüsselt …', async () => api('exam_roster', { id: e.id, roster_enc: await K.seal(S.keys.pub_key, L), roster_n: L.length }));
  toast(`✓ ${L.length} Namen übernommen`); viewExam(e.id);
}

/* ---------- Inhalt: pathfinder eingebettet ---------- */
const EXAM_TYPES = new Set(['task', 'quiz', 'gap', 'match', 'essay', 'mark', 'sort', 'order', 'app', 'apptask']);
const countTasks = d => { const t = (d.stations || []).filter(s => !s.hide).flatMap(s => s.blocks || []).filter(b => !b.hide && EXAM_TYPES.has(b.type)); /* ausgeblendet zählt nicht */ return { aufgaben: t.length, punkte: t.reduce((a, b) => a + Math.max(0, +(b.pts ?? 1) || 0), 0) }; };
let lastFremd = [];
async function saveDraft(e, d, fertig = false, EA = []) {
  if (fertig) (await import('./operatoren.js')).pfadiOperatoren(d, e); // Jgst. 5–10: „Pfadi sagt“ mit den Operatoren der Aufgaben oben in der Prüfung
  const data = { id: e.id, draft_enc: await K.seal(S.keys.pub_key, d), titel: (d.title || '').replace(/<[^>]*>/g, '').trim(), ...countTasks(d) };
  if (fertig) {
    const { splitExam } = await import('../vendor/pathfinder/core/pfsplit.js');
    const { student, key } = splitExam(d);
    // probe-Apps der App-Aufgaben: in die Schülerfassung (läuft offline) und in den Schlüssel (Bewertung mit genau dieser Fassung)
    const used = [...new Set(key.tasks.filter(t => t.type === 'papp').map(t => t.app))];
    if (used.length) { student.papps = {}; key.papps = {}; for (const id of used) { const a = EA.find(x => x.id === id || (x.name || '').toLowerCase() === String(id || '').trim().toLowerCase()); if (!a) throw new Error(`Die App zu einer App-Aufgabe ist nicht verfügbar (${id || 'keine gewählt'}) – im Editor eine App wählen.`); student.papps[id] = key.papps[id] = { name: a.name, icon: a.icon, html: a.html }; } }
    try { lastFremd = (await import('./fremdadressen.js')).foreignRefs(student); } catch (er) { lastFremd = []; } // fremde Domains: Warnung nach „Fertig“
    Object.assign(data, { fertig: 1, key_enc: await K.seal(S.keys.pub_key, key), student_enc: await K.sealExamDoc(await examKey(e), student) });
  }
  return api('exam_draft', data);
}
/** pathfinder im Overlay. ro: schreibgeschützt ansehen (nach dem Start der Prüfung) – nichts wird gespeichert */
/** KI-Dialog einer Prüfung: hat sie schon einen KI-Auftrag, genau dessen Eingaben; sonst leer beginnen (nichts von einer anderen Prüfung),
    Lernbereich, Inhalte und Thema aus dem Lernpaket, das zuletzt im Kurs gelaufen ist (Modul Unterricht) */
async function kiCtxFor(e) {
  if (e.ki_enc) try { const o = await K.open(S.priv, e.ki_enc); if (o?.info && typeof o.info === 'object') return { info: o.info }; } catch (er) { }
  const ctx = { fresh: true }; if (!e.class_id) return ctx;
  const pl = s => String(s || '').replace(/<[^>]*>/g, '').trim().toLowerCase();
  const [ov, LL] = await Promise.all([api('ut_overview', { schuljahr: S.sj }), api('lp_list')]);
  const u = (ov.units || []).filter(x => +x.class_id === +e.class_id && x.status !== 'bereit' && +x.started).sort((a, b) => b.started - a.started)[0];
  if (!u) return ctx;
  const lp = (LL.items || []).filter(y => pl(y.title) === pl(u.title) && !y.meta?.ki && !y.meta?.leer).sort((a, b) => (b.updated || 0) - (a.updated || 0))[0];
  const title = String(u.title || lp?.title || '').replace(/<[^>]*>/g, '').trim(), when = new Date(u.started * 1000).toLocaleDateString('de-DE', { day: 'numeric', month: 'numeric' });
  ctx.von = `„${title}“ (${when})`; ctx.thema = title;
  if (lp) { if (lp.meta?.lb) ctx.lb = lp.meta.lb;
    try { const { item } = await api('lp_get', { id: lp.id }), d = await K.open(S.priv, item.doc_enc); if (d?.kiCtx?.thema) ctx.thema = String(d.kiCtx.thema); if (ctx.lb && Array.isArray(d?.kiCtx?.inh)) ctx.inh = d.kiCtx.inh.map(String); } catch (er) { } }
  return ctx;
}
async function openEditor(e, doc, ro = false, { kiPreset = null } = {}) {
  if (document.querySelector('.editor')) return; // schon offen – ein zweiter Tipp (z. B. während pathfinder lädt) öffnet keinen zweiten Editor
  // Apps mit Prüfungsmodus für App-Aufgaben: parallel zum Laden von pathfinder holen, nicht vorher (sonst wirkt der erste Tipp wie tot)
  const eaP = import('./papps.js').then(m => m.examApps(helpers())).catch(() => []);
  const ctxP = ro || kiPreset ? Promise.resolve(null) : kiCtxFor(e).catch(() => null); // KI-Dialog: Eingaben dieser Prüfung bzw. leer mit Vorbelegung aus dem letzten Lernpaket
  const wrap = document.createElement('div'); wrap.className = 'editor';
  // Vorgaben für den KI-Dialog in pathfinder: Fach, Jahrgangsstufe (aus der Klasse), Umfang (Bearbeitungszeit), Kopfzeile
  const q = new URLSearchParams({ fach: e.fach, klasse: e.klasse, kopf: `${e.fach} · ${e.klasse} · ${e.art}` }); if (e.dauer) q.set('min', e.dauer);
  wrap.innerHTML = `<div class="editor-wait">Editor wird geladen …</div><iframe src="editor.html?${esc(q.toString())}" title="${ro ? 'Prüfung ansehen' : 'Prüfung bearbeiten'}"></iframe>`; // Hinweis scheint durch, bis pathfinder gezeichnet hat
  document.body.appendChild(wrap); document.body.style.overflow = 'hidden';
  const fr = $('iframe', wrap);
  let timer = null, pending = null, saving = Promise.resolve();
  const flush = () => { clearTimeout(timer); timer = null; if (!pending) return saving; const d = pending; pending = null; saving = saving.then(() => saveDraft(e, d)).catch(er => toast('⚠ Speichern fehlgeschlagen: ' + esc(er.message), 5000)); return saving; };
  const close = () => { wrap.remove(); document.body.style.overflow = ''; cleanLocal(); viewExam(e.id); };
  const start = async () => {
    const EA = await eaP;
    if (ro) return fr.contentWindow.probeEdit({
      doc, readOnly: true, examApps: EA, readOnlyLabel: 'Nur ansehen – die Prüfung ist gestartet',
      host: { done: () => { wrap.remove(); document.body.style.overflow = ''; cleanLocal(); }, doneLabel: 'Schließen', doneTitle: 'Zurück zur Prüfung' },
    });
    let opsPfadi = null; try { if ((await import('./operatoren.js')).braucht(e)) opsPfadi = { fach: e.fach || '' }; } catch (er) { } // Jgst. 5–10: „Pfadi sagt“ gleich beim Öffnen/Generieren
    const kiCtx = await ctxP;
    fr.contentWindow.probeEdit({
      // Startdialog auch, wenn bisher nur eine leere Prüfung gespeichert ist (z. B. Dialog abgebrochen)
      doc: doc || undefined, opsPfadi, startDialog: kiPreset ? 'ki' : !doc || (!countTasks(doc).aufgaben && !String(doc.title || '').trim()), examApps: EA, ...(kiPreset ? { kiPreset } : {}), ...(kiCtx ? { kiCtx } : {}),
      host: {
        // Eingaben des KI-Dialogs (Fach, Thema, Aufgabenstile, „Weitere Bemerkungen“ …) an der Prüfung merken – verschlüsselt, für eine spätere Nachholprüfung
        kiStarted: async x => { if (x?.art && x.art !== 'pruefung') return; try { await api('exam_ki', { id: e.id, ki_enc: await K.seal(S.keys.pub_key, { info: x.info || {}, at: Date.now() }) }); } catch (er) { } },
        saved: d => { pending = d; clearTimeout(timer); timer = setTimeout(flush, 1500); },
        done: async d => {
          clearTimeout(timer); pending = null;
          try { lastFremd = []; await saving; await withBusy('Prüfung wird fertiggestellt …', () => saveDraft(e, d, true, EA)); toast('✓ Prüfung gespeichert und bereit'); close(); if (lastFremd.length) fremdDialog(lastFremd); }
          catch (er) { toast('⚠ ' + esc(er.message), 5000); }
        },
        doneLabel: 'Fertig – zurück zu probe', doneTitle: 'Prüfung speichern und zurück zur Übersicht',
      }
    });
  };
  const onMsg = ev => { if (ev.source === fr.contentWindow && ev.data?.probeEditor === 'ready') { removeEventListener('message', onMsg); start(); } };
  addEventListener('message', onMsg);
  // falls jemand die Seite verlässt: letzten Stand noch senden
  addEventListener('pagehide', flush, { once: true });
}
/** pathfinder legt im Browser Kopien an (storage „probe“) – nach dem Bearbeiten wieder entfernen */
function cleanLocal() { try { for (const k of Object.keys(localStorage)) if (/^probe\.(doc\.|docs$|cur$)/.test(k)) localStorage.removeItem(k); } catch (e) { } }

boot();
