// probe – Admin-Bereich: Übersicht, Personen, Unterricht, Betrieb, Schuljahr (22.12.2026 aus probe.js herausgelöst und neu geordnet).
// Jeder Bereich hat eine eigene Adresse (#/admin/<bereich>). Prüfungsinhalte und Schülernamen sieht der Admin nicht.
// Löschen (Schuljahr): vier getrennte Aktionen; nie gelöscht werden Lernpakete der Lehrkräfte und die anonymen Auswertungen der Schulberatung.
import { ic } from './icons.js';
import { showPdf } from './pdf.js';
import { importArchive } from './resp.js';
import { yearArchive } from './archiv.js';
import { zugangText, zugangPdf } from './zugaenge.js';

const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
let H, S, api, K, esc, dialog, toast, withBusy, field, main;
const init = h => { ({ S, api, K, esc, dialog, toast, withBusy, field, main } = h); H = { ...h, ask, askText }; };
const DEMO_TAB = () => { try { return sessionStorage.getItem('probe.demotab') === '1'; } catch (e) { return false; } };
const plural = (n, a, b) => `${(+n).toLocaleString('de-DE')} ${+n === 1 ? a : b}`;
const more = (html, t = 'Was bedeutet das?') => `<details class="adm-more"><summary>${t}</summary><div class="help">${html}</div></details>`;

/** Rückfrage im probe-Dialog. word: muss eingetippt werden. → true/false */
export function ask(title, html, { ok = 'OK', danger = false, word = '', wide = false } = {}) {
  return new Promise(res => {
    let r = false;
    const d = dialog(esc(title), `<div class="adm-ask">${html}</div>${word ? field(`Zur Bestätigung ${esc(word)} eintippen`, '<input type="text" id="aw" autocapitalize="characters" autocomplete="off" autocorrect="off" spellcheck="false">') : ''}
      <div class="btns adm-askb"><button class="btn" data-close>Abbrechen</button><button class="btn ${danger ? 'danger adm-del' : 'pri'}" id="aok"${word ? ' disabled' : ''}>${esc(ok)}</button></div>`, { wide, onClose: () => res(r) });
    const b = $('#aok', d.el), w = $('#aw', d.el), good = () => !word || w.value.trim().toLowerCase() === word.toLowerCase();
    if (w) { w.oninput = () => { b.disabled = !good(); }; w.onkeydown = e => { if (e.key === 'Enter' && good()) b.click(); }; }
    b.onclick = () => { if (!good()) return; r = true; d.close(); };
  });
}
/** Texteingabe im probe-Dialog → Text oder null */
export function askText(title, label, value = '', { text = '', ok = 'Speichern', danger = false } = {}) {
  return new Promise(res => {
    let r = null;
    const d = dialog(esc(title), `${text ? `<p>${esc(text)}</p>` : ''}${field(esc(label), `<input type="text" id="at" value="${esc(value)}" autocomplete="off">`)}<div class="btns adm-askb"><button class="btn" data-close>Abbrechen</button><button class="btn ${danger ? 'danger adm-del' : 'pri'}" id="aok">${esc(ok)}</button></div>`, { onClose: () => res(r) });
    const go = () => { r = $('#at', d.el).value; d.close(); }; $('#aok', d.el).onclick = go; $('#at', d.el).onkeydown = e => { if (e.key === 'Enter') go(); };
  });
}

/** Admin-Benachrichtigungen (Admins und Abonnent:innen ohne Admin-Rechte): was im Admin-Bereich zu tun ist, nächste Prüfungstermine – nur Anzahlen */
const ADM_T = { // Aufgabe → [Text, Bereich]
  acc_setup: [n => 'Die Bestätigung der Konten ist noch nicht eingerichtet – bis dahin bekommt jedes Konto den Lehrkräfte-Schlüssel.', 'lehrkraefte'],
  acc: [n => `${n} ${n === 1 ? 'Konto wartet' : 'Konten warten'} auf Bestätigung.`, 'lehrkraefte'],
  startpw: [n => `${n} Lehrkr${n === 1 ? 'aft hat ihr' : 'äfte haben ihr'} Startpasswort seit über 14 Tagen nicht eingelöst.`, 'lehrkraefte/startpasswort'],
  backup_none: [n => 'Es gibt noch keine Datenbank-Sicherung.', 'sicherungen'],
  backup_old: [n => `Die letzte Datenbank-Sicherung ist ${n} Tage alt.`, 'sicherungen'],
  backup_err: [n => `${n} Sicherung${n === 1 ? ' ist' : 'en sind'} fehlgeschlagen (Protokoll unter „Sicherungen“).`, 'sicherungen'],
  schoolkey: [n => 'Der Schul-Wiederherstellungsschlüssel fehlt – ohne ihn gibt es keinen Notfallweg für Prüfungsarchive.', 'schulschluessel'],
  notfall: [n => 'Ein Notfall-Reset wurde ausgeführt (Datei notfall.log) – bitte prüfen, ob das gewollt war.', 'sicherheit'],
  jahresende: [n => 'Schuljahresende: Jahresarchiv erstellen, dann Prüfungen, Coachings und Notizen des abgelaufenen Schuljahres löschen.', 'schuljahr'],
};
/** Speicherplatz auf dem Webspace: Projekt-Sicherung der Kinder je App, Datenbank, Sicherungen – nur Anzahlen und Größen */
const SP_APP = { jpad: '☕ JPad', qpad: '🗄 QPad', flowpad: '🔀 FlowPad', hyperpad: '🌐 HyperPad', weos: '🐢 wEOS' };
function spaceHtml(sp) {
  if (!sp) return '';
  const mb = n => n >= 1073741824 ? (n / 1073741824).toLocaleString('de-DE', { maximumFractionDigits: 1 }) + ' GB' : n >= 1048576 ? (n / 1048576).toLocaleString('de-DE', { maximumFractionDigits: 1 }) + ' MB' : n ? Math.max(1, Math.round(n / 1024)).toLocaleString('de-DE') + ' KB' : '0 KB';
  const n = sp.apps.reduce((a, x) => a + x.n, 0);
  return `<div class="scroll-x"><table class="t adm-sp"><tr><th>Projekt-Sicherung der Kinder</th><th class="num">Projekte</th><th class="num">Kinder</th><th class="num">Größe</th><th class="num">größtes</th></tr>
    ${sp.apps.length ? sp.apps.map(x => `<tr><td>${esc(SP_APP[x.app] || x.app)}</td><td class="num">${x.n.toLocaleString('de-DE')}</td><td class="num">${x.kids.toLocaleString('de-DE')}</td><td class="num">${mb(x.bytes)}</td><td class="num">${mb(x.big)}</td></tr>`).join('') : '<tr><td colspan="5" class="help">Noch keine gesicherten Projekte.</td></tr>'}
    ${sp.apps.length > 1 ? `<tr class="adm-sum"><td>Summe</td><td class="num">${n.toLocaleString('de-DE')}</td><td></td><td class="num">${mb(sp.bytes)}</td><td></td></tr>` : ''}</table></div>
    <ul class="adm-tasks adm-spl"><li>Datei der Projekt-Sicherung: <b>${mb(sp.file)}</b>${sp.proj_backups ? ` · ihre Sicherungskopien (die letzten 3): <b>${mb(sp.proj_backups)}</b>` : ''}</li>
      <li>Datenbank von probe: <b>${mb(sp.db)}</b> · ihre Sicherungen: <b>${mb(sp.backups)}</b></li>${sp.free != null ? `<li>Frei laut Server: <b>${mb(sp.free)}</b> <span class="help">(bei geteiltem Webspace oft nicht dein Paket)</span></li>` : ''}</ul>
    <p class="help">Eigene Projekte der Kinder aus pathfinder, verschlüsselt mit dem Kursschlüssel – höchstens ${Math.round(sp.max / 1000)} KB je Projekt, immer nur die neueste Fassung. Nur Anzahlen und Größen, keine Namen, Kennungen oder Kurse.</p>`;
}
export async function admNotify(h) {
  init(h); const { fmtDate } = h;
  try { const r = await api('adm_tasks'); if (r.adm) S.user.adm = r.adm; h.drawWho(); } catch (e) { }
  const A = S.user.adm || { tasks: [], exams: [] }, by = new Map(); for (const d of A.exams) by.set(d, (by.get(d) || 0) + 1);
  const d = dialog('Admin-Benachrichtigungen', `
    ${A.tasks.length ? `<ul class="adm-tasks">${A.tasks.map(t => `<li>${esc((ADM_T[t.k]?.[0] || (() => t.k))(t.n))}${S.user.is_admin && ADM_T[t.k] ? ` <button class="btn sm" data-admgo="${ADM_T[t.k][1]}">Öffnen ›</button>` : ''}${S.user.is_admin && t.k === 'notfall' ? ' <button class="btn sm" data-admseen>Zur Kenntnis genommen</button>' : ''}</li>`).join('')}</ul>` : '<p>✓ Im Admin-Bereich ist gerade nichts zu tun.</p>'}
    <h3 style="margin:18px 0 6px">Nächste Prüfungen der Schule</h3>
    ${A.laeuft ? `<p><span class="chip warn">läuft gerade</span> ${A.laeuft} Prüfung${A.laeuft === 1 ? '' : 'en'}</p>` : ''}
    ${by.size ? `<ul class="adm-tasks">${[...by].map(([dt, n]) => `<li><b>${esc(fmtDate(dt))}</b> · ${n} Prüfung${n === 1 ? '' : 'en'}</li>`).join('')}</ul>` : '<p class="help">In den nächsten 14 Tagen keine geplanten Prüfungen.</p>'}
    <h3 style="margin:18px 0 6px">Vergangene Prüfungen (letzte 14 Tage)</h3>
    ${(A.vergangen || []).length ? `<ul class="adm-tasks">${A.vergangen.map(x => `<li><b>${esc(fmtDate(x.datum))}</b> · ${x.n} Prüfung${x.n === 1 ? '' : 'en'}${x.nie ? ` · <span class="chip warn">${x.nie} nie gestartet</span>` : ''}</li>`).join('')}</ul>` : '<p class="help">Keine.</p>'}
    ${(A.vergangen || []).some(x => x.nie) ? '<p class="help">„Nie gestartet“: Das Datum liegt in der Vergangenheit, die Prüfung wurde aber nicht geöffnet – oft ein falsch eingetragenes Datum.</p>' : ''}
    <p class="help">Nur Termine und Anzahlen – ohne Lehrkraft, Klasse und Fach. Wichtig für Wartung und Updates: an Prüfungstagen nichts umbauen.</p>
    ${A.speicher ? `<h3 style="margin:18px 0 6px">Speicherplatz</h3>${spaceHtml(A.speicher)}` : ''}
    ${S.user.is_admin ? '' : '<p class="help">Erledigen kannst du das nur mit deinem Admin-Konto – bitte dort anmelden.</p>'}`);
  d.el.onclick = async ev => {
    const g = ev.target.closest('[data-admgo]'); if (g) { d.close(); go(g.dataset.admgo); return; }
    if (ev.target.closest('[data-admseen]')) { try { S.user.adm = (await api('adm_notfall_seen')).adm; d.close(); h.drawWho(); admNotify(h); } catch (e) { toast('⚠ ' + esc(e.message)); } }
  };
}

/* ---------- Prüfbetrieb ---------- */
/** läuft gerade eine Prüfung, wann stehen welche an – nur Anzahlen (vor Updates und Wartung niemandem in eine Prüfung fahren) */
let pbTimer = null;
async function drawPruefbetrieb() {
  const nav = $('#admRun'), el = $('#admPb'); if (!nav && !el) { clearInterval(pbTimer); pbTimer = null; return; }
  let P; try { P = await api('adm_pruefbetrieb'); } catch (e) { if (el) el.innerHTML = `<span class="err">${esc(e.message)}</span>`; return; }
  if (nav) nav.innerHTML = P.laeuft ? `<span class="chip warn" title="Bitte jetzt kein Update und keine Wartung">● ${P.laeuft === 1 ? 'Eine Prüfung läuft' : P.laeuft + ' Prüfungen laufen'}</span>` : '<span class="chip good">✓ Keine Prüfung läuft</span>';
  if (!el) return;
  const tag = d => new Date(d + 'T12:00:00').toLocaleDateString('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit' }), heute = new Date().toLocaleDateString('sv-SE');
  el.innerHTML = `<div class="pb-row">${P.laeuft ? `<span class="chip warn pb-run">● ${P.laeuft === 1 ? 'Eine Prüfung läuft' : P.laeuft + ' Prüfungen laufen'} gerade${P.geraete ? ` · ${P.geraete} Schüler-Gerät${P.geraete === 1 ? '' : 'e'} verbunden` : ''}</span><span class="help">Bitte jetzt kein Update und keine Wartung.</span>`
      : '<span class="chip good">✓ Gerade läuft keine Prüfung</span>'}<span class="sp"></span><span class="help">Stand ${new Date(P.jetzt * 1000).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })} · aktualisiert sich jede Minute</span></div>
    <div class="pb-row"><b>Demnächst</b> ${P.demnaechst.length ? P.demnaechst.map(x => `<span class="chip${x.datum === heute ? ' warn' : ''}">${x.datum === heute ? 'heute' : tag(x.datum)}: ${x.n}</span>`).join('') : '<span class="help">in den nächsten 14 Tagen keine Prüfung geplant</span>'}</div>
    <div class="pb-row"><b>Vergangen</b> ${(P.vergangen || []).length ? P.vergangen.slice().reverse().map(x => `<span class="chip${x.nie ? ' warn' : ''}" title="${x.nie ? `${x.nie} nie gestartet (Datum prüfen)` : 'durchgeführt'}">${tag(x.datum)}: ${x.n}${x.nie ? ` (${x.nie} nie gestartet)` : ''}</span>`).join('') : '<span class="help">in den letzten 14 Tagen keine</span>'}</div>
    <p class="help" style="margin:4px 0 0">Nur Anzahlen – ohne Lehrkraft, Klasse, Fach und Titel.</p>`;
}
/* ---------- Rahmen: Bereiche in Gruppen ---------- */
const GROUPS = [['', [['uebersicht', 'Übersicht', 'bell']]],
  ['Personen', [['lehrkraefte', 'Lehrkräfte', 'user'], ['schueler', 'Schülerverzeichnis', 'users'], ['fachschaften', 'Fachschaften', 'school'], ['faecher', 'Fächer', 'book']]],
  ['Unterricht', [['apps', 'Apps', 'apps'], ['links', 'Links & Regeln', 'link'], ['bycs', 'ByCS-Anbindung', 'link2']]],
  ['Betrieb', [['statistik', 'Statistik', 'chart'], ['sicherungen', 'Sicherungen', 'db'], ['sicherheit', 'Sicherheit', 'shield']]],
  ['Schuljahr', [['schuljahr', 'Schuljahresende', 'box'], ['schulschluessel', 'Schulschlüssel', 'key']]]];
const TABS = GROUPS.flatMap(g => g[1]);
let cur = { tab: 'uebersicht', arg: '', n: 0 }; // n: laufende Nummer – späte Antworten eines verlassenen Bereichs verwerfen
const go = t => { const h = t && t !== 'uebersicht' ? '#/admin/' + t : '#/admin'; if (location.hash === h) redraw(); else location.hash = h; };
/** nach einer Änderung neu zeichnen – Scrollstelle, Suche, Filter und Auswahl bleiben */
async function redraw() { const y = scrollY; try { const r = await api('adm_tasks'); if (r.adm) { S.user.adm = r.adm; H.drawWho(); } } catch (e) { } await draw(cur.tab, cur.arg); scrollTo(scrollX, y); } // auch die Zahl der offenen Aufgaben auffrischen
export async function viewAdmin(h, tab = '', arg = '') { init(h); await draw(TABS.some(t => t[0] === tab) ? tab : 'uebersicht', arg || ''); }
async function draw(tab, arg) {
  const n = ++cur.n; cur.tab = tab; cur.arg = arg; const T = S.user.adm?.tasks || [], cnt = k => T.filter(t => (ADM_T[t.k]?.[1] || '').split('/')[0] === k).length;
  const badge = k => { const c = k === 'uebersicht' ? T.length : cnt(k); return c ? `<span class="chip warn" title="offene Aufgaben">${c}</span>` : ''; };
  main.onclick = main.onchange = main.oninput = null; main.onkeydown = null;
  if (!$('.adm', main)) main.innerHTML = `<div class="adm"><aside class="adm-side"><h1>Admin</h1><div id="admRun"></div><nav class="adm-nav" aria-label="Admin-Bereich"></nav>
      <select class="adm-sel" aria-label="Bereich wählen"></select></aside><div class="adm-main"></div></div>`;
  $('.adm-nav', main).innerHTML = GROUPS.map(([g, L]) => `${g ? `<b>${g}</b>` : ''}${L.map(([k, t, i]) => `<a href="#/admin${k === 'uebersicht' ? '' : '/' + k}"${k === tab ? ' class="on" aria-current="page"' : ''}>${ic(i)}<span>${esc(t)}</span>${badge(k)}</a>`).join('')}`).join('');
  const sel = $('.adm-sel', main);
  sel.innerHTML = GROUPS.map(([g, L]) => { const o = L.map(([k, t]) => `<option value="${k}"${k === tab ? ' selected' : ''}>${esc(t)}${cnt(k) ? ` (${cnt(k)})` : ''}</option>`).join(''); return g ? `<optgroup label="${g}">${o}</optgroup>` : o; }).join(''); sel.onchange = () => go(sel.value);
  // eigenes Element je Aufruf: Handler eines früheren Bereichs hängen so nie am neuen Inhalt
  const old = $('.adm-main', main), box = document.createElement('div'); box.className = 'adm-main';
  if (old.dataset.tab !== tab) box.innerHTML = '<p class="help">lädt …</p>', old.replaceWith(box); box.dataset.tab = tab;
  try { await VIEWS[tab](box, arg, () => cur.n === n); } catch (e) { if (cur.n === n) box.innerHTML = `<section class="card"><p class="err">${esc(e.message)}</p></section>`; }
  if (cur.n !== n) return; if (old.isConnected && old !== box) old.replaceWith(box);
  drawPruefbetrieb(); if (!pbTimer) pbTimer = setInterval(drawPruefbetrieb, 60000);
}
const act = fn => async ev => { try { await fn(ev); } catch (e) { toast('⚠ ' + esc(e.message), 6000); } };
const card = (title, html, btns = '') => `<section class="card"><div class="bar adm-h"><h2>${title}</h2><span class="sp"></span>${btns}</div>${html}</section>`;
/** eingebundene Ansicht (eigenes Modul) in eine Karte; läuft erst, wenn der Bereich sichtbar ist */
const later = (box, id, fn) => setTimeout(async () => { const b = $('#' + id, box); if (!b) return; try { await fn(b); } catch (e) { b.innerHTML = `<p class="err">${esc(e.message)}</p>`; } });

const VIEWS = {
  async uebersicht(box) {
    try { const r = await api('adm_tasks'); if (r.adm) S.user.adm = r.adm; H.drawWho(); } catch (e) { }
    const T = S.user.adm?.tasks || []; const b = $('.adm-nav .on .chip', main); if (b) b.textContent = T.length; if (b && !T.length) b.remove();
    box.innerHTML = card('Zu erledigen', T.length ? `<ul class="adm-list">${T.map(t => `<li>${ic('warn')}<span>${esc((ADM_T[t.k]?.[0] || (() => t.k))(t.n))}</span><span class="btns">${t.k === 'notfall' ? '<button class="btn sm" data-seen>Zur Kenntnis genommen</button>' : ''}${ADM_T[t.k] ? `<a class="btn sm" href="#/admin/${ADM_T[t.k][1]}">Öffnen ›</a>` : ''}</span></li>`).join('')}</ul>` : '<p><span class="chip good">✓ Gerade ist nichts zu tun</span></p>')
      + `<section class="card"><h2>Prüfbetrieb</h2><div class="adm-pb" id="admPb" aria-live="polite"><span class="help">wird geladen …</span></div></section>`;
    box.onclick = act(async ev => { if (ev.target.closest('[data-seen]')) { S.user.adm = (await api('adm_notfall_seen')).adm; redraw(); } });
  },
  lehrkraefte: viewLk,
  async schueler(box) {
    box.innerHTML = card('Schülerverzeichnis', '<div id="stbox">lädt …</div>');
    later(box, 'stbox', async b => { const m = await import('./stamm.js'); if (!document.getElementById('stcss')) { const st = document.createElement('style'); st.id = 'stcss'; st.textContent = m.stammCss; document.head.append(st); } await m.adminStamm(H, b); });
  },
  async fachschaften(box) {
    const D = await api('admin_list');
    box.innerHTML = card('Fachschaften', D.fachschaften.length ? `<table class="t"><tr><th>Fachschaft</th><th>Fächer</th><th>Fachleitung</th><th></th></tr>${D.fachschaften.map(f => `<tr><td><b>${esc(f.name)}</b></td><td><span class="fl">${D.faecher.filter(x => +x.fachschaft_id === +f.id).map(x => `<span class="chip">${esc(x.name)}</span>`).join('') || '<span class="help">keine</span>'}</span></td><td>${D.users.filter(u => u.fachleitung.includes(+f.id)).map(u => esc(u.kuerzel) + (u.off_at ? ' <span class="chip warn">stillgelegt</span>' : '')).join(', ') || '<span class="help">keine</span>'}</td><td class="act"><button class="btn sm" data-fsedit="${f.id}">Bearbeiten</button> <button class="btn sm danger" data-fsdel="${f.id}">Löschen</button></td></tr>`).join('')}</table>`
      : '<p class="help">Noch keine Fachschaft. Eine Fachschaft (z. B. „Physik“ oder „Naturwissenschaften“) bündelt Fächer; ihre Fachleitung bekommt die Prüfungen zur Respizienz.</p>', '<button class="btn" data-fsauto>Für alle Fächer anlegen</button><button class="btn pri" data-fsadd>＋ Fachschaft</button>');
    box.onclick = act(async ev => {
      const d = ev.target.closest('button')?.dataset; if (!d) return;
      if (d.fsadd != null || d.fsedit) return fsForm(D, d.fsedit ? D.fachschaften.find(f => f.id === +d.fsedit) : null);
      if (d.fsauto != null) { // je angebotenem Fach ohne Fachschaft eine Fachschaft gleichen Namens
        const todo = D.faecher.filter(f => +f.aktiv && !f.fachschaft_id);
        if (!todo.length) { toast('Alle angebotenen Fächer gehören schon zu einer Fachschaft.'); return; }
        if (!await ask(`Für ${plural(todo.length, 'Fach', 'Fächer')} je eine Fachschaft anlegen?`, `<p><b>${todo.map(f => esc(f.name)).join(', ')}</b></p><p class="help">Grundlage sind die unter „Fächer“ angebotenen Fächer, die noch zu keiner Fachschaft gehören. Gibt es schon eine Fachschaft mit dem Namen des Fachs, kommt das Fach dorthin.</p>`, { ok: 'Anlegen' })) return;
        const r = await api('fachschaften_auto'); toast(`✓ ${plural(r.created, 'Fachschaft', 'Fachschaften')} angelegt${r.assigned > r.created ? `, ${plural(r.assigned - r.created, 'Fach', 'Fächer')} zugeordnet` : ''}`); return redraw();
      }
      if (d.fsdel) { const f = D.fachschaften.find(x => x.id === +d.fsdel); if (!await ask(`Fachschaft ${f.name} löschen?`, '<p>Die Fächer bleiben. Die Fachleitung dieser Fachschaft entfällt.</p>', { ok: 'Löschen', danger: true })) return; await api('fachschaft_delete', { id: f.id }); return redraw(); }
    });
  },
  async faecher(box) {
    const D = await api('admin_list'), FS = Object.fromEntries(D.fachschaften.map(f => [f.id, f]));
    box.innerHTML = card('Fächer', `<p class="help">Vorbelegt nach LehrplanPLUS Gymnasium Bayern. Nicht angebotene Fächer stehen beim Anlegen einer Prüfung nicht zur Wahl.</p>
      <table class="t"><tr><th>Fach</th><th>Fachschaft</th><th>angeboten</th><th></th></tr>${D.faecher.map(f => `<tr><td><b>${esc(f.name)}</b></td><td>${esc(FS[f.fachschaft_id]?.name || '–')}</td><td><label class="ck"><input type="checkbox" data-faakt="${f.id}" aria-label="${esc(f.name)} anbieten"${+f.aktiv ? ' checked' : ''}></label></td><td class="act"><button class="btn sm" data-faren="${f.id}">Umbenennen</button></td></tr>`).join('')}</table>`, '<button class="btn pri" data-faadd>＋ Fach</button>');
    box.onclick = act(async ev => { const d = ev.target.closest('button')?.dataset; if (!d || (d.faadd == null && !d.faren)) return;
      const f = d.faren ? D.faecher.find(x => x.id === +d.faren) : null, n = await askText(f ? 'Fach umbenennen' : 'Neues Fach', 'Name', f?.name || '', { ok: f ? 'Umbenennen' : 'Anlegen' }); if (!n?.trim()) return;
      await api('fach_save', { id: f?.id, name: n.trim(), aktiv: f ? +f.aktiv : 1 }); return redraw(); });
    box.onchange = async ev => { const t = ev.target; if (!t.dataset.faakt) return; const f = D.faecher.find(x => x.id === +t.dataset.faakt);
      try { await api('fach_save', { id: f.id, name: f.name, aktiv: t.checked ? 1 : 0 }); f.aktiv = t.checked ? 1 : 0; S.catalog = null; } catch (e) { t.checked = !t.checked; toast('⚠ ' + esc(e.message)); } };
  },
  async apps(box) {
    const D = await api('admin_list');
    box.innerHTML = card('Apps im Unterricht', `<p class="help">Welche Lehrkräfte die probe-Apps nutzen dürfen.</p>${more('Die Freigabe gilt im Modul Unterricht, im KI-Dialog und in App-Aufgaben. Neue Lehrkräfte bekommen automatisch die Beispiel-Apps für alle Fächer; Informatik-Apps und eigene Apps gibst du hier frei. Mehrere Apps auf einmal: unter „Lehrkräfte“ ankreuzen und „Apps freigeben“. Admins sehen immer alle Apps.')}<div id="apbox">lädt …</div>`);
    later(box, 'apbox', () => adminApps(D));
  },
  async links(box) {
    box.innerHTML = card('Links und Regeln', '<p class="help">Cloud-Speicher und Lernplattform sehen alle: Lehrkräfte oben in probe, Schüler:innen in pathfinder an jeder Kurs-Kachel.</p>' + more('Ein Tipp öffnet die Web-Version, angemeldet wird dort wie gewohnt. Die Angaben sind nicht geheim und liegen deshalb unverschlüsselt in der Datenbank.') + '<div id="lnbox">lädt …</div>');
    later(box, 'lnbox', () => adminLinks());
  },
  async bycs(box) {
    const L = await api('adm_links');
    box.innerHTML = card('ByCS-Anbindung', `<p>probe lässt sich als LTI-Tool in ByCS-Kurse einbinden: Schüler starten darüber pathfinder, Lehrkräfte legen ihr Konto an oder setzen ihr Passwort zurück.</p>
      <div class="btns"><a class="btn pri" href="lti.php?a=setup" target="_blank" rel="noopener">ByCS-Anbindung einrichten</a></div>
      ${more('Auf der Einrichtungsseite findest du die Adressen für <b>Mehr → LTI-Tools → Tool hinzufügen</b> in ByCS, den Knopf <b>„Plattform beim nächsten Start übernehmen“</b> (danach innerhalb von 10 Minuten die probe-Aktivität im Kurs öffnen) und je Plattform die Einstellungen <b>Schülerkurs/Kollegiumskurs</b> und <b>aktiv/Probelauf</b>.', 'So geht das Einrichten')}
      <h3 class="adm-h3">Adresse der probe-Aktivität für Schüler</h3><p class="help">Der Link zur probe-Aktivität im Kurs „probe plattform“. pathfinder zeigt ihn als Knopf „Weiter mit ByCS“, wenn ein Kind sein persönliches Kärtchen scannt.</p>
      ${field('Adresse', `<input id="bycsurl" type="url" maxlength="300" inputmode="url" autocapitalize="off" placeholder="https://lernplattform.bycs.de/mod/lti/view.php?id=…" value="${esc(L.bycs_play || '')}">`)}
      <div class="err" id="bycserr"></div><div class="btns"><button class="btn" id="bycssave">Speichern</button></div>`);
    $('#bycssave', box).onclick = async () => { $('#bycserr').textContent = ''; try { await api('adm_links', { bycs_play: $('#bycsurl').value.trim() }); toast('✓ Gespeichert'); } catch (er) { $('#bycserr').textContent = er.message; } };
  },
  async statistik(box) {
    box.innerHTML = card('Statistik', '<p class="help">Betrieb von probe je Tag: wie viel los war, wie nah der Server an seiner Grenze lief und wie oft Anfragen gescheitert sind. Nur Anzahlen.</p><div id="btbox">lädt …</div>');
    later(box, 'btbox', async b => (await import('./betrieb.js')).betrieb(H, b));
  },
  async sicherungen(box) {
    box.innerHTML = card('Datenbank-Sicherungen', `<p class="help">Vollständige Kopien der Datenbank auf dem Webspace. Heruntergeladene Dateien bitte sicher aufbewahren und nach Gebrauch löschen – jeder Download wird protokolliert.</p>
      ${more('Die Kopien liegen im gesperrten Datenordner unter <code>sicherungen/</code>. probe sichert außerdem automatisch: bevor ein Update die Datenbank umbaut, vor jedem Löschen unter „Schuljahresende“ und einmal am Tag, wenn sich ein Admin anmeldet (nie während einer Prüfung). Inhalte (Prüfungen, Namenslisten, Noten, Coaching, Notizen) sind darin genauso verschlüsselt wie in probe; lesbar sind Kürzel, Klassen- und Fachnamen und Termine. Eine Sicherung zurückspielen geht nur per FTP auf dem Webspace.')}<div id="bk">wird geladen …</div>`, '<button class="btn pri" data-bknew>Jetzt sichern</button>')
      + card('Speicherplatz', '<div id="spbox">wird geladen …</div>');
    later(box, 'bk', () => backups());
    box.onclick = act(async ev => {
      const d = ev.target.closest('button')?.dataset; if (!d) return;
      if (d.bknew != null) { await withBusy('wird gesichert …', () => api('bk_create')); toast('✓ Sicherung angelegt'); return backups(); }
      if (d.bkget) {
        const r = await withBusy('wird geladen …', () => fetch('api.php', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-Probe-CSRF': S.csrf || '', ...(DEMO_TAB() ? { 'X-Probe-Tab': 'demo' } : {}) }, body: JSON.stringify({ a: 'bk_download', name: d.bkget }) }));
        if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || 'Download fehlgeschlagen');
        const url = URL.createObjectURL(await r.blob()), a = document.createElement('a'); a.href = url; a.download = d.bkget; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 30000); backups();
      }
    });
  },
  async sicherheit(box) { box.innerHTML = card('Sicherheit', '<div id="sec">wird geprüft …</div>'); later(box, 'sec', () => securityCheck()); },
  schuljahr: viewJahr,
  async schulschluessel(box) { box.innerHTML = card('Schul-Wiederherstellungsschlüssel', '<div id="skbox">lädt …</div>'); later(box, 'skbox', async b => (await import('./schulschluessel.js')).schoolKeyTab(b, { ...H, showPdf })); },
};

/* ---------- Lehrkräfte ---------- */
const LK = { q: '', fach: '', sel: new Set() }; // Suche und Auswahl bleiben beim Neuzeichnen, der Filter steht in der Adresse
const NEU = u => +u.via_lti && Date.now() / 1000 - (+u.created || 0) < 14 * 86400;
async function viewLk(box, arg, live) {
  const D = await api('admin_list'), LN = await import('./lknamen.js'), A = await LN.accState(H, D); if (!live()) return;
  const FS = Object.fromEntries(D.fachschaften.map(f => [f.id, f])), OPEN = new Set(A.T ? A.open.map(u => u.id) : []), lc = s => String(s || '').toLowerCase();
  const F = [['', 'Aktiv', u => !u.off_at], ['unbestaetigt', 'Unbestätigt', u => OPEN.has(u.id)], ['startpasswort', 'Startpasswort', u => !u.off_at && +u.must_setup], ['neu', 'Neu über ByCS', u => !u.off_at && NEU(u)], ['stillgelegt', 'Stillgelegt', u => u.off_at]];
  let f = F.some(x => x[0] === arg) ? arg : '';
  for (const id of [...LK.sel]) if (!D.users.some(u => u.id === id && !u.off_at)) LK.sel.delete(id);
  const status = u => u.off_at ? `<span class="chip warn">stillgelegt seit ${new Date(u.off_at * 1000).toLocaleDateString('de-DE')}</span>`
    : [OPEN.has(u.id) ? '<span class="chip warn">nicht bestätigt</span>' : '', +u.must_setup ? `<span class="chip warn" title="hat sich noch nicht mit einem eigenen Passwort angemeldet">Startpasswort seit ${new Date((+u.start_at || +u.created) * 1000).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit' })}</span>` : '',
      +u.via_lti ? `<span class="chip" title="selbst angelegt über den ByCS-Kurs „probe Kollegium“">über ByCS${NEU(u) ? ' · neu' : ''}</span>` : '', +u.pw_lti ? `<span class="chip" title="Passwort selbst über ByCS zurückgesetzt">Passwort neu ${new Date(u.pw_lti * 1000).toLocaleDateString('de-DE')}</span>` : ''].filter(Boolean).join(' ') || '<span class="help">eingerichtet</span>';
  const roles = u => [+u.is_admin ? 'Admin' : '', +u.is_berater ? 'Schulberatung' : '', +u.admin_notify ? 'Admin-Hinweise' : '', ...u.fachleitung.map(x => 'Fachleitung ' + (FS[x]?.name || ''))].filter(Boolean).map(t => `<span class="chip">${esc(t)}</span>`).join('');
  const mi = (k, id, i, t, cls = '') => `<button role="menuitem" data-act="${k}" data-id="${id}"${cls ? ` class="${cls}"` : ''}>${ic(i)}${t}</button>`;
  const menu = u => { const me = u.id === S.user.id; return mi('edit', u.id, 'edit', 'Bearbeiten', 'adm-phone') + (u.off_at
    ? mi('on', u.id, 'unlock', 'Wieder aktivieren') + '<hr>' + mi('del', u.id, 'trash', 'Endgültig löschen …', 'danger')
    : (+u.is_admin ? '' : mi('apps', u.id, 'apps', 'Apps freigeben …')) + (me ? '' : mi('reset', u.id, 'key', 'Neues Startpasswort …') + '<hr>' + (u.has_keys && +u.has_keys ? mi('off', u.id, 'lock', 'Konto stilllegen …') : mi('del', u.id, 'trash', 'Konto löschen …', 'danger')))); };
  const list = () => { const q = lc(LK.q).trim(), t = F.find(x => x[0] === f)[2]; return D.users.filter(u => t(u) && (!q || lc(u.kuerzel).includes(q) || lc(u.name).includes(q)) && (!LK.fach || u.faecher.includes(+LK.fach))); };
  box.innerHTML = `<div id="accBox"></div>
    <section class="card"><div class="bar adm-h"><h2>Lehrkräfte</h2><span class="sp"></span><button class="btn pri" data-uadd>＋ Lehrkraft</button></div>
      <div class="adm-tools"><label class="adm-q">${ic('search')}<input type="search" id="lkq" placeholder="Kürzel oder Name" aria-label="Lehrkraft suchen" autocapitalize="off" autocorrect="off" spellcheck="false" value="${esc(LK.q)}"></label>
        <select id="lkf" aria-label="Nach Fach filtern"><option value="">alle Fächer</option>${D.faecher.filter(x => D.users.some(u => u.faecher.includes(+x.id))).map(x => `<option value="${x.id}"${LK.fach === String(x.id) ? ' selected' : ''}>${esc(x.name)}</option>`).join('')}</select></div>
      <div class="adm-fl" role="group" aria-label="Filter">${F.map(([k, t, fn]) => { const n = D.users.filter(fn).length; return n || !k || k === f ? `<button type="button" data-f="${k}" aria-pressed="${k === f}">${t} <i>${n}</i></button>` : ''; }).join('')}</div>
      <div id="lkt"></div><div class="pick-bar adm-bulk" id="lkb" hidden></div></section>
    <div id="namBox"></div>`;
  LN.accCard(H, A, $('#accBox', box), redraw); LN.namesCard(H, D, A, $('#namBox', box), redraw, askText);
  const bulk = () => { const n = LK.sel.size, b = $('#lkb', box); b.hidden = !n; if (n) b.innerHTML = `<b>${plural(n, 'Lehrkraft', 'Lehrkräfte')} ausgewählt</b><span class="sp"></span><button class="btn sm" data-bulk="apps">${ic('apps')} Apps freigeben</button><button class="btn sm" data-bulk="reset">${ic('key')} Neue Startpasswörter</button><button class="btn sm ghost" data-bulk="x">Auswahl aufheben</button>`; };
  const allCk = L => { const a = $('#uall', box); if (!a) return; const S1 = L.filter(u => !u.off_at && u.id !== S.user.id), n = S1.filter(u => LK.sel.has(u.id)).length; a.checked = !!n && n === S1.length; a.indeterminate = !!n && n < S1.length; };
  const table = () => { const L = list();
    $('#lkt', box).innerHTML = L.length ? `<table class="t adm-lk"><tr><th class="c0">${f === 'stillgelegt' ? '' : '<input type="checkbox" id="uall" aria-label="alle angezeigten auswählen" title="alle angezeigten auswählen">'}</th><th>Lehrkraft</th><th class="cf">Fächer</th><th class="ca">Apps</th><th>Status</th><th></th></tr>
      ${L.map(u => `<tr><td class="c0">${u.id === S.user.id || u.off_at ? '' : `<input type="checkbox" data-usel="${u.id}" aria-label="${esc(u.kuerzel)} auswählen"${LK.sel.has(u.id) ? ' checked' : ''}>`}</td>
        <td><b>${esc(u.kuerzel)}</b>${u.id === S.user.id ? ' <span class="help">(du)</span>' : ''}<div class="help">${esc(u.name)}</div>${roles(u) ? `<div class="fl">${roles(u)}</div>` : ''}</td>
        <td class="help cf">${D.faecher.filter(x => u.faecher.includes(+x.id)).map(x => esc(x.name)).join(', ') || '–'}</td><td class="ca help">${+u.is_admin ? 'alle' : u.apps.length || 'keine'}</td><td><span class="fl">${status(u)}</span></td>
        <td class="act"><button class="btn sm" data-act="edit" data-id="${u.id}">Bearbeiten</button><span class="adm-mw${+u.is_admin && u.id === S.user.id ? ' solo' : ''}"><button class="btn sm ghost" data-menu aria-haspopup="menu" aria-expanded="false" aria-label="Mehr zu ${esc(u.kuerzel)}">${ic('dots')}</button><div class="ev-menu" role="menu" hidden>${menu(u)}</div></span></td></tr>`).join('')}</table>`
      : `<p class="help adm-none">Keine Lehrkraft passt zu dieser Suche.</p>`;
    allCk(L); bulk(); };
  table();
  const shut = keep => $$('.adm-mw .ev-menu:not([hidden])', box).forEach(m => { if (m !== keep) { m.hidden = true; m.previousElementSibling.setAttribute('aria-expanded', 'false'); } });
  main.onkeydown = ev => { if (ev.key === 'Escape') shut(); }; main.onclick = ev => { if (!ev.target.closest('.adm-mw')) shut(); };
  $('#lkq', box).oninput = ev => { LK.q = ev.target.value; table(); };
  box.onchange = ev => { const t = ev.target;
    if (t.id === 'lkf') { LK.fach = t.value; table(); }
    else if (t.id === 'uall') { for (const u of list()) if (!u.off_at && u.id !== S.user.id) t.checked ? LK.sel.add(u.id) : LK.sel.delete(u.id); table(); }
    else if (t.dataset.usel) { t.checked ? LK.sel.add(+t.dataset.usel) : LK.sel.delete(+t.dataset.usel); allCk(list()); bulk(); } };
  box.onclick = act(async ev => {
    const b = ev.target.closest('button'); if (!b) return; const d = b.dataset;
    if (d.f != null) { f = d.f; cur.arg = f; history.replaceState(null, '', '#/admin/lehrkraefte' + (f ? '/' + f : '')); $$('[data-f]', box).forEach(x => x.setAttribute('aria-pressed', String(x.dataset.f === f))); table(); return; }
    if (d.menu != null) { const m = b.nextElementSibling, open = m.hidden; shut(m); m.hidden = !open; b.setAttribute('aria-expanded', String(open)); m.classList.remove('up'); if (open && m.getBoundingClientRect().bottom > innerHeight - 8) m.classList.add('up'); return; }
    if (d.uadd != null) return userForm(D, null);
    if (d.bulk === 'x') { LK.sel.clear(); table(); return; }
    if (d.bulk === 'apps') return appsForTeachers(D, [...LK.sel]);
    if (d.bulk === 'reset') return resetMany(D, [...LK.sel]);
    const u = d.act && D.users.find(x => x.id === +d.id); if (!u) return; shut();
    if (d.act === 'edit') return userForm(D, u);
    if (d.act === 'apps') return appsForTeachers(D, [u.id], true);
    if (d.act === 'reset') { if (!await ask(`Neues Startpasswort für ${u.kuerzel}?`, '<p>Das bisherige Passwort gilt dann nicht mehr. Ihre Prüfungen öffnet die Lehrkraft danach mit ihrem Wiederherstellungscode.</p>', { ok: 'Startpasswort erzeugen' })) return;
      const pw = K.startPassword(), salt = K.randomSalt(), { auth } = await withBusy('Startpasswort …', () => K.fromPassword(pw, salt)); await api('user_reset', { id: u.id, salt, auth }); showStartPw(u.kuerzel, pw); return redraw(); }
    if (d.act === 'off') { if (!await ask(`Konto ${u.kuerzel} stilllegen?`, `<p>${esc(u.name || u.kuerzel)} kann sich danach nicht mehr anmelden und bekommt nichts mehr geteilt. <b>Alles bleibt erhalten</b> – Lernpakete, Kurse, Prüfungen und Coachings –, und du kannst das Konto jederzeit wieder aktivieren.</p>${u.fachleitung.length ? `<p class="warnbox">Das Konto ist Fachleitung (${u.fachleitung.map(x => esc(FS[x]?.name)).join(', ')}). Neue Prüfungen zur Respizienz gehen dann nicht mehr dorthin – trage bei Bedarf eine andere Fachleitung ein.</p>` : ''}`, { ok: 'Stilllegen' })) return;
      await api('user_off', { id: u.id, off: 1 }); toast(`✓ ${esc(u.kuerzel)} ist stillgelegt`); return redraw(); }
    if (d.act === 'on') { await api('user_off', { id: u.id, off: 0 }); toast(`✓ ${esc(u.kuerzel)} ist wieder aktiv`); return redraw(); }
    if (d.act === 'del') { const X = await api('user_data', { id: u.id }), rows = [[X.lernpakete, 'Lernpaket', 'Lernpakete'], [X.geteilt, 'Freigabe an Kolleg:innen', 'Freigaben an Kolleg:innen'], [X.kurse, 'Kurs', 'Kurse'], [X.sol, 'SOL-Lernplan', 'SOL-Lernpläne'], [X.pruefungen, 'Prüfung', 'Prüfungen'], [X.coachings, 'Coaching', 'Coachings'], [X.notizen, 'Gesprächsnotiz', 'Gesprächsnotizen'], [X.umfragen, 'Umfrage', 'Umfragen']].filter(x => x[0]);
      if (!await ask(`Konto ${u.kuerzel} endgültig löschen?`, rows.length ? `${X.lernpakete ? `<p class="warnbox"><b>Achtung: Auch ${X.lernpakete === 1 ? 'das Lernpaket' : `alle ${X.lernpakete} Lernpakete`} dieser Lehrkraft ${X.lernpakete === 1 ? 'geht' : 'gehen'} verloren.</b> Wenn du sie behalten willst, lass das Konto stillgelegt.</p>` : ''}<p>Mit dem Konto gelöscht:</p><ul>${rows.map(r => `<li>${plural(...r)}</li>`).join('')}</ul><p class="help">Eingereichte anonyme Auswertungen der Schulberatung bleiben. ${SICH}</p>` : '<p>An diesem Konto hängen keine Daten.</p>', { ok: 'Endgültig löschen', danger: true, word: u.kuerzel })) return;
      await withBusy('Konto wird gelöscht …', () => api('user_delete', { id: u.id, confirm: u.kuerzel })); toast(`✓ Konto ${esc(u.kuerzel)} gelöscht`); return redraw(); }
  });
}

/* ---------- Schuljahresende: Jahresarchiv und vier getrennte Löschaktionen ---------- */
const SICH = 'Vorher sichert probe die Datenbank. Diese Sicherung enthält die Daten noch (verschlüsselt wie in probe) und verschwindet nach 30 Tagen; auch ältere Sicherungen enthalten sie, bis neuere sie ersetzen.';
const BLEIBT = 'Lernpakete, Jahrespläne und eigene Apps der Lehrkräfte';
const PURGE = [
  { k: 'pruefungen', t: 'Prüfungen', n: x => plural(x.pruefungen, 'Prüfung', 'Prüfungen'), c: x => x.pruefungen,
    weg: x => [`${plural(x.pruefungen, 'Prüfung', 'Prüfungen')} mit Namenslisten, Abgaben, Korrekturen und Ergebnisseiten`, 'die eingereichten Prüfungen in der Respizienz'],
    bleibt: () => [BLEIBT, 'Kurse mit den dort eingetragenen eigenen Noten', 'Coachings und Gesprächsnotizen'],
    warn: x => [x.beendet > x.archiviert && `<b>${x.beendet - x.archiviert} von ${x.beendet}</b> beendeten Prüfungen haben die Lehrkräfte noch nicht archiviert.`, 'Noten aus diesen Prüfungen erscheinen danach nicht mehr in den Kursen.'] },
  { k: 'coachings', t: 'Coachings', n: x => plural(x.coachings, 'Coaching', 'Coachings') + (x.uebergaben ? ` · ${plural(x.uebergaben, 'offene Übergabe', 'offene Übergaben')}` : ''), c: x => x.coachings + x.uebergaben,
    weg: x => [`${plural(x.coachings, 'Coaching', 'Coachings')} mit Klassenlisten, Fragebögen und Coaching-Notizen`, x.uebergaben && `${plural(x.uebergaben, 'Coaching-Übergabe, die', 'Coaching-Übergaben, die')} noch niemand übernommen hat`],
    bleibt: x => [`<b>die anonymen Auswertungen der Schulberatung</b> (${x.auswertungen} eingereicht)`, 'Gesprächsnotizen aus dem Modul Notizen', BLEIBT],
    warn: x => [x.ohne_auswertung && `Zu <b>${plural(x.ohne_auswertung, 'Coaching', 'Coachings')}</b> hat die Lehrkraft noch keine Auswertung eingereicht. Diese Zahlen fehlen der Schulberatung danach endgültig.`] },
  { k: 'notizen', t: 'Gesprächsnotizen', n: x => plural(x.notizen, 'Notiz', 'Notizen'), c: x => x.notizen,
    weg: x => [`${plural(x.notizen, 'Gesprächsnotiz', 'Gesprächsnotizen')} aus dem Modul Notizen`], bleibt: () => ['Coachings und ihre Notizen', 'die anonymen Auswertungen der Schulberatung', BLEIBT], warn: () => [] },
  { k: 'kurse', t: 'Kurse', n: x => plural(x.kurse, 'Kurs', 'Kurse') + (x.sol ? ` · ${plural(x.sol, 'SOL-Lernplan', 'SOL-Lernpläne')}` : ''), c: x => x.kurse + x.sol,
    weg: x => [`${plural(x.kurse, 'Kurs', 'Kurse')} mit Namenslisten, eigenen Noten und Kopplungen der iPads`, `${x.lernzeiten ? plural(x.lernzeiten, 'Lernzeit', 'Lernzeiten') + ' samt ihrer' : 'alle Lerneinheiten in den Kursen samt ihrer'} Reihenfolge, dazu Stände und Ergebnisse der Kinder`, 'die gesicherten eigenen Projekte der Kinder (JPad, QPad …)', x.sol && `${plural(x.sol, 'SOL-Lernplan', 'SOL-Lernpläne')} mit allen Aufträgen`],
    bleibt: () => [`<b>${BLEIBT}</b>`, 'Prüfungen und Coachings (sie gehören danach zu keinem Kurs mehr)', 'das Schülerverzeichnis'],
    warn: x => [x.laufend && `<b>${plural(x.laufend, 'Lerneinheit läuft', 'Lerneinheiten laufen')}</b> gerade noch.`, 'Alle Kinder müssen sich für neue Kurse neu koppeln.'] },
];
let JAHR = '';
async function viewJahr(box) {
  const I = await api('adm_purge_info'), J = I.jahre; if (!J.some(x => x.schuljahr === JAHR)) JAHR = '';
  const E = J.filter(x => x.beendet), opt = L => L.map(x => `<option value="${esc(x.schuljahr)}"${x.schuljahr === JAHR ? ' selected' : ''}>${esc(x.schuljahr)}${x.schuljahr === I.aktuell ? ' (laufend)' : ''}</option>`).join('');
  box.innerHTML = card('1 · Jahresarchiv', `<p>Alle beendeten Prüfungen eines Schuljahres als ZIP-Datei, ein Ordner je Fachschaft.</p>${more('Im Dateinamen stehen Klasse, Fach, Art, Datum und Nutzername der Lehrkraft. Die Prüfungen bleiben verschlüsselt: Öffnen kann sie nur die Lehrkraft (über „Prüfung einlesen“) und im Notfall die Schulleitung mit der Schul-Passphrase (Bereich „Schulschlüssel“).')}
      ${E.length ? `<div class="adm-tools"><select id="aj" aria-label="Schuljahr für das Jahresarchiv">${opt(E)}</select><button class="btn pri" data-yarch>📦 Jahresarchiv erstellen</button></div>` : '<p class="help">Es gibt noch keine beendeten Prüfungen.</p>'}
      <p class="help">Ein Archiv einer Fachleitung ansehen: <button class="btn sm ghost" data-arch>📂 Respizienz-Archiv öffnen</button></p>`)
    + card('2 · Daten eines Schuljahres löschen', `<p>Vier getrennte Aktionen für alle Lehrkräfte. Vor jeder siehst du, was gelöscht wird und was bleibt.</p>
      <p class="adm-keep">${ic('shield')}<span><b>Nie gelöscht</b> werden hier die Lernpakete der Lehrkräfte und die anonymen Auswertungen der Schulberatung.</span></p>
      ${J.length ? `<div class="adm-tools"><select id="pj" aria-label="Schuljahr zum Löschen"><option value="">Schuljahr wählen …</option>${opt(J)}</select></div><div id="pgl"></div>` : '<p class="help">Es sind keine Daten gespeichert.</p>'}${more(SICH + ' Zurückspielen lässt sie sich nur per FTP auf dem Webspace. Während einer laufenden Prüfung ist das Löschen gesperrt. Umfragen, Konten und das Schülerverzeichnis bleiben.', 'Sicherung und Sperre')}`);
  const rows = () => { const el = $('#pgl', box); if (!el) return; const x = J.find(y => y.schuljahr === JAHR);
    el.innerHTML = !x ? '' : (I.laeuft ? `<p class="warnbox">Gerade läuft eine Prüfung – löschen geht erst danach.</p>` : '') + `<table class="t"><tr><th>Bereich</th><th>${esc(JAHR)}</th><th></th></tr>${PURGE.map(p => `<tr><td><b>${p.t}</b></td><td>${p.c(x) ? p.n(x) : '<span class="help">nichts gespeichert</span>'}</td><td class="act"><button class="btn sm danger" data-purge="${p.k}" aria-label="Alle ${p.t} ${esc(JAHR)} löschen"${p.c(x) && !I.laeuft ? '' : ' disabled'}>Alle löschen …</button></td></tr>`).join('')}</table>`; };
  rows(); if ($('#pj', box)) $('#pj', box).onchange = ev => { JAHR = ev.target.value; rows(); };
  box.onclick = act(async ev => {
    const d = ev.target.closest('button')?.dataset; if (!d) return;
    if (d.arch != null) return importArchive(H);
    if (d.yarch != null) return yearArchive(H, $('#aj', box).value);
    const p = PURGE.find(y => y.k === d.purge), x = J.find(y => y.schuljahr === JAHR); if (!p || !x) return;
    const li = L => `<ul>${L.filter(Boolean).map(t => `<li>${t}</li>`).join('')}</ul>`, W = p.warn(x).filter(Boolean);
    if (JAHR === I.aktuell) W.unshift(`<b>${esc(JAHR)} ist das laufende Schuljahr.</b>`);
    if (!await ask(`Alle ${p.t} ${JAHR} löschen?`, `${W.length ? `<div class="warnbox">${W.map(t => `<div>${t}</div>`).join('')}</div>` : ''}<div class="adm-2"><div><h3>Wird gelöscht</h3>${li(p.weg(x))}</div><div><h3>Bleibt</h3>${li(p.bleibt(x))}</div></div><p class="help">Betrifft alle Lehrkräfte. ${SICH}</p>`, { ok: `${p.t} löschen`, danger: true, word: 'LÖSCHEN', wide: true })) return;
    const r = await withBusy('wird gesichert und gelöscht …', () => api('adm_purge', { what: p.k, schuljahr: JAHR, confirm: 'LÖSCHEN' })); S.catalog = null; toast(`✓ ${JAHR}: ${plural(r.deleted, 'Eintrag', 'Einträge')} gelöscht (${p.t})`, 5000); return redraw();
  });
}

/* ---------- Links & Regeln, Apps, Sicherungen, Sicherheit, Formulare ---------- */
const NEU_MODS = [['coaching', 'Coaching'], ['pruefungen', 'Prüfungen'], ['unterricht', 'Unterricht'], ['sol', 'SOL'], ['notizen', 'Notizen'], ['umfragen', 'Umfragen'], ['presi', 'Presi']];
/** Admin: Menü „ByCS“ (Lernplattform und Cloud-Speicher: Name, allgemeine Adresse), Standard-Module, Prüfungsplan */
async function adminLinks() {
  const box = $('#lnbox'); let L; try { L = await api('adm_links'); } catch (e) { box.innerHTML = `<p class="err">${esc(e.message)}</p>`; return; }
  box.innerHTML = `<h3 style="margin:0 0 4px">Menü „ByCS“</h3><p class="help">Steht bei allen Lehrkräften oben rechts neben der Glocke und öffnet Lernplattform und Drive in einem neuen Tab. Ein Eintrag ohne Adresse erscheint nicht. Nur allgemeine Startadressen, keine Freigabelinks – probe lehnt Adressen mit Zugangsschlüssel ab.</p>
    <div class="row">${field('Lernplattform: Adresse (https)', `<input id="lpu" type="url" maxlength="300" placeholder="https://lernplattform.bycs.de" value="${esc(L.lp_url || '')}" autocapitalize="off" spellcheck="false">`)}${field('Lernplattform: Name', `<input id="lpn" maxlength="40" placeholder="z. B. ByCS-Lernplattform" value="${esc(L.lp_name)}">`, 'Erscheint auch auf dem Knopf an der Kurs-Kachel. Den Link zum jeweiligen Kurs trägt jede Lehrkraft beim Kurs ein (verschlüsselt).')}</div>
    <div class="row">${field('Drive: Adresse (https)', `<input id="lcu" type="url" maxlength="300" placeholder="https://…" value="${esc(L.cloud_url)}" autocapitalize="off" spellcheck="false">`, 'Diesen Link sehen auch die Kinder in pathfinder.')}${field('Drive: Name', `<input id="lcn" maxlength="40" placeholder="z. B. ByCS-Drive" value="${esc(L.cloud_name)}">`)}</div>
    <h3 style="margin:18px 0 4px">Standard für neue Lehrkräfte</h3><p class="help">Diese Module sind bei neuen Konten zunächst eingeschaltet (Registrierung über den ByCS-Kollegiumskurs oder von dir angelegt). Die Lehrkraft landet im ersten davon und kann im Menü unter ihrem Namen jederzeit weitere dazuschalten. Ist nur Coaching an, entfallen Fächerfrage und Kurse-Menü.</p>
    <div class="nm-mods">${NEU_MODS.map(([k, t]) => `<label class="ck"><input type="checkbox" data-nm="${k}"${(L.neu_module || L.module_std).includes(k) ? ' checked' : ''}> ${t}</label>`).join('')}</div>
    <div class="row">${field('Gilt für neue Konten bis einschließlich', `<input id="nmb" type="date" value="${esc(L.neu_module_bis || '')}">`, L.neu_module_bis && L.neu_module_bis < new Date().toLocaleDateString('sv-SE') ? 'Abgelaufen – neue Konten starten wieder mit dem Standard.' : 'Leer = dauerhaft. Danach gilt wieder der Standard (Prüfungen, Unterricht, Coaching).')}</div>
    <p class="help" id="nmst">${L.neu_module ? 'Eigene Auswahl aktiv.' : 'Zurzeit: Standard.'} <button type="button" class="btn sm" id="nmstd"${L.neu_module ? '' : ' hidden'}>Auf Standard zurücksetzen</button></p>
    <h3 style="margin:18px 0 4px">Prüfungsplan der Klassen</h3><p class="help">probe warnt beim Eintragen, wenn mehr Schulaufgaben anstehen als erlaubt (GSO: an einem Tag höchstens eine; pro Woche schulintern festlegen). Es sperrt nichts.</p>
    <div class="row">${field('Schulaufgaben pro Tag höchstens', `<input id="ppt" type="number" min="1" max="5" value="${L.tag}">`)}${field('Schulaufgaben pro Kalenderwoche höchstens', `<input id="ppw" type="number" min="1" max="10" value="${L.woche}">`)}</div>
    <div class="err" id="lnerr"></div><div class="btns"><button class="btn pri" id="lnsave">Speichern</button></div>`;
  let nmStd = false; // „Auf Standard zurücksetzen“ gewählt
  $('#nmstd').onclick = () => { nmStd = true; for (const x of $$('[data-nm]', box)) x.checked = L.module_std.includes(x.dataset.nm); $('#nmb').value = ''; $('#nmst').textContent = 'Wird beim Speichern auf den Standard zurückgesetzt.'; };
  for (const x of $$('[data-nm]', box)) x.onchange = () => { nmStd = false; };
  $('#lnsave').onclick = async () => { $('#lnerr').textContent = '';
    if (!nmStd && !$$('[data-nm]', box).some(x => x.checked)) { $('#lnerr').textContent = 'Für neue Lehrkräfte mindestens ein Modul auswählen.'; return; }
    try { await api('adm_links', { save: 1, cloud_name: $('#lcn').value, cloud_url: $('#lcu').value, lp_name: $('#lpn').value, lp_url: $('#lpu').value, neu_module: nmStd ? null : $$('[data-nm]', box).filter(x => x.checked).map(x => x.dataset.nm), neu_module_bis: nmStd ? '' : $('#nmb').value, pp_tag: +$('#ppt').value || 1, pp_woche: +$('#ppw').value || 2 }); const r = await api('adm_links'); S.user.links = { cloud: r.cloud_url ? { name: r.cloud_name || 'Cloud-Speicher', url: r.cloud_url } : null, lp: r.lp_name || 'Lernplattform', lp_url: r.lp_url || null }; H.drawWho(); toast('✓ Gespeichert'); adminLinks(); }
    catch (e) { $('#lnerr').textContent = e.message; } };
}
const shortTxt = t => { t = String(t || '').split(/(?<=[^\s(]{3}\.)\s/)[0].replace(/:$/, ''); return t.length > 90 ? t.slice(0, 88).replace(/\s+\S*$/, '') + ' …' : t; };
/** eingebaute probe-Apps mit Namen (für die Freigaben des Admins), dazu „eigene“ */
async function adminAppList() {
  const PA = await import('./papps.js'), apps = [];
  for (const b of PA.BUILTIN) {
    let a = { ...b };
    if (b.file) try { const { readManifest } = await import('../vendor/pathfinder/core/pfpapp.js'), { m } = readManifest(await (await fetch(b.file, { cache: 'no-cache' })).text()); if (!m) continue; a = { ...a, name: m.name, icon: m.icon, fach: m.fach, beschreibung: m.beschreibung }; } catch (e) { continue; }
    else if (b.kind === 'url') try { const m = await (await fetch(`apps/${b.id}.json`, { cache: 'no-cache' })).json(); a = { ...a, name: m.name || b.id, icon: m.icon, fach: m.fach, beschreibung: m.beschreibung }; } catch (e) { a = { ...a, name: b.id }; }
    apps.push(a);
  }
  apps.push({ id: 'eigene', name: 'Eigene Apps', icon: '', beschreibung: 'eigene probe-Apps mit KI bauen und von Kolleg:innen geteilte Apps nutzen' });
  return apps;
}
/** Admin: Apps für eine oder mehrere Lehrkräfte freigeben bzw. entziehen */
async function appsForTeachers(D, ids, single = false) {
  const us = D.users.filter(u => ids.includes(u.id) && !+u.is_admin); if (!us.length) { toast('Admins sehen ohnehin alle Apps.'); return; }
  let apps; try { apps = await withBusy('Apps werden geladen …', adminAppList); } catch (e) { toast('⚠ ' + esc(e.message)); return; }
  const one = single && us.length === 1 ? us[0] : null, cnt = id => us.filter(u => u.apps.includes(id)).length;
  const row = a => { const n = cnt(a.id); return `<label class="pref" style="align-items:flex-start"><input type="checkbox" data-gapp value="${esc(a.id)}"${one && one.apps.includes(a.id) ? ' checked' : ''}><span><b>${esc((a.icon ? a.icon + ' ' : '') + a.name)}</b>${a.fach ? ` <span class="help">${esc(a.fach)}</span>` : ''}${!one && n ? ` <span class="chip">${n === us.length ? 'alle haben sie' : `${n} von ${us.length}`}</span>` : ''}<br><span class="help">${esc(shortTxt(a.beschreibung))}</span></span></label>`; };
  const d = dialog(one ? `Apps für ${esc(one.kuerzel)}${one.name ? ' (' + esc(one.name) + ')' : ''}` : `Apps für ${us.length} Lehrkräfte`,
    `${one ? '<p class="help">Angekreuzte Apps sieht die Lehrkraft im Modul Unterricht, im KI-Dialog und bei App-Aufgaben. Laufender Unterricht mit einer App läuft weiter, auch wenn du sie entziehst.</p>'
      : `<p class="help">${us.map(u => esc(u.kuerzel)).join(', ')}</p><p class="help">Kreuze die Apps an und wähle dann „freigeben“ oder „entziehen“. Andere Apps dieser Lehrkräfte bleiben, wie sie sind.</p>`}
    <div class="btns" style="margin:0 0 8px"><button class="btn sm ghost" id="gAll">alle ankreuzen</button><button class="btn sm ghost" id="gNone">keine</button></div>
    <div class="u-sel" style="max-height:min(420px,55vh)">${apps.map(row).join('')}</div>
    <div class="err" id="err"></div><div class="btns">${one ? '<button class="btn pri" id="gSet">Speichern</button>' : '<button class="btn" id="gDel">Entziehen</button><button class="btn pri" id="gAdd">Freigeben</button>'}</div>`, { wide: true });
  const sel = () => $$('[data-gapp]:checked', d.el).map(x => x.value);
  $('#gAll', d.el).onclick = () => $$('[data-gapp]', d.el).forEach(x => { x.checked = true; }); $('#gNone', d.el).onclick = () => $$('[data-gapp]', d.el).forEach(x => { x.checked = false; });
  const go = async mode => { const A = sel(); if (mode !== 'set' && !A.length) { $('#err', d.el).textContent = 'Bitte mindestens eine App ankreuzen.'; return; }
    try { await api('adm_papp_grant', { mode, users: us.map(u => u.id), apps: A }); d.close(); toast(mode === 'remove' ? '✓ Apps entzogen' : '✓ Apps freigegeben'); redraw(); } catch (e) { $('#err', d.el).textContent = e.message; } };
  if (one) $('#gSet', d.el).onclick = () => go('set'); else { $('#gAdd', d.el).onclick = () => go('add'); $('#gDel', d.el).onclick = () => go('remove'); }
}
/** Admin: Übersicht je App – wer sie nutzen darf; „Ändern“ wählt die Lehrkräfte */
async function adminApps(D) {
  const box = $('#apbox'); let apps;
  try { apps = await adminAppList(); } catch (e) { box.innerHTML = `<p class="err">${esc(e.message)}</p>`; return; }
  const T = D.users.filter(u => !+u.is_admin && !u.off_at), who = a => T.filter(u => u.apps.includes(a.id));
  box.innerHTML = `<table class="t"><tr><th>App</th><th>freigegeben für</th><th></th></tr>${apps.map(a => { const W = who(a); return `<tr><td>${a.icon ? esc(a.icon) + ' ' : ''}<b>${esc(a.name)}</b>${a.ready === false ? ' <span class="chip">in Vorbereitung</span>' : ''}<div class="help">${esc(shortTxt(a.beschreibung))}</div></td>
    <td>${!W.length ? '<span class="help">niemand</span>' : W.length === T.length ? 'alle Lehrkräfte' : W.length > 8 ? `${W.length} Lehrkräfte` : W.map(u => esc(u.kuerzel)).join(', ')}</td><td class="act"><button class="btn sm" data-apedit="${esc(a.id)}">Ändern</button></td></tr>`; }).join('')}</table>`;
  box.onclick = async ev => {
    const e = ev.target.closest('[data-apedit]'); if (!e) return; const a = apps.find(x => x.id === e.dataset.apedit), before = new Set(who(a).map(u => u.id));
    const d = dialog(`${a.icon ? esc(a.icon) + ' ' : ''}${esc(a.name)} – Freigabe`, `<div class="btns" style="margin:0 0 8px"><select id="apF" aria-label="Lehrkräfte mit diesem Fach ankreuzen"><option value="">Ankreuzen nach Fach …</option>${D.faecher.filter(f => T.some(u => u.faecher.includes(+f.id))).map(f => `<option value="${f.id}">${esc(f.name)}</option>`).join('')}</select><button class="btn sm ghost" id="apAll">alle</button><button class="btn sm ghost" id="apNone">keine</button></div>
      <div class="u-sel" style="max-height:min(420px,55vh)">${T.map(t => `<label><input type="checkbox" data-apl value="${t.id}"${before.has(t.id) ? ' checked' : ''}> <b>${esc(t.kuerzel)}</b> ${esc(t.name || '')}</label>`).join('')}</div>
      <div class="err" id="err"></div><div class="btns"><button class="btn pri" id="go">Speichern</button></div>`, { wide: true });
    const L = () => $$('[data-apl]', d.el);
    $('#apAll', d.el).onclick = () => L().forEach(x => { x.checked = true; }); $('#apNone', d.el).onclick = () => L().forEach(x => { x.checked = false; });
    $('#apF', d.el).onchange = ev2 => { const f = +ev2.target.value; if (!f) return; L().forEach(x => { if (T.find(u => u.id === +x.value)?.faecher.includes(f)) x.checked = true; }); ev2.target.value = ''; };
    $('#go', d.el).onclick = async () => {
      const now = new Set(L().filter(x => x.checked).map(x => +x.value)), add = [...now].filter(i => !before.has(i)), del = [...before].filter(i => !now.has(i));
      try { if (add.length) await api('adm_papp_grant', { mode: 'add', users: add, apps: [a.id] }); if (del.length) await api('adm_papp_grant', { mode: 'remove', users: del, apps: [a.id] }); d.close(); redraw(); }
      catch (er) { $('#err', d.el).textContent = er.message; }
    };
  };
}
async function backups() {
  api('adm_space').then(r => { const b = $('#spbox'); if (b) b.innerHTML = spaceHtml(r.speicher); }).catch(e => { const b = $('#spbox'); if (b) b.innerHTML = `<p class="err">${esc(e.message)}</p>`; });
  const box = $('#bk'); if (!box) return; let r;
  try { r = await api('bk_list'); } catch (e) { box.innerHTML = `<p class="err">${esc(e.message)}</p>`; return; }
  const kb = n => n > 1048576 ? (n / 1048576).toLocaleString('de-DE', { maximumFractionDigits: 1 }) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB';
  const why = n => /-vor-v/.test(n) ? 'automatisch vor Update' : /-manuell/.test(n) ? 'von Hand' : /-auto-/.test(n) ? 'täglich' : /-loeschen-/.test(n) ? 'vor dem Löschen (30 Tage)' : '';
  box.innerHTML = (r.backups.length ? `<div class="scroll-x"><table class="t"><tr><th>Zeitpunkt</th><th>Anlass</th><th>Größe</th><th></th></tr>
    ${r.backups.map(b => `<tr><td>${esc(new Date(b.time * 1000).toLocaleString('de-DE'))}</td><td>${esc(why(b.name))}</td><td>${kb(b.size)}</td><td><button class="btn sm" data-bkget="${esc(b.name)}">⤓ Herunterladen</button></td></tr>`).join('')}</table></div>
    <p class="help">Es bleiben die letzten ${r.keep} Sicherungen vor Updates bzw. von Hand und die letzten 7 täglichen; Sicherungen vor dem Löschen verschwinden nach 30 Tagen.</p>` : '<p class="help">Noch keine Sicherung.</p>')
    + (r.log.length ? `<details><summary>Protokoll</summary><pre class="help" style="white-space:pre-wrap">${esc(r.log.join('\n'))}</pre></details>` : '');
}
async function securityCheck() {
  const box = $('#sec'); let r, direct = 0;
  try { r = await api('security_check'); } catch (e) { box.innerHTML = `<p class="err">${esc(e.message)}</p>`; return; }
  // Audit N1: jede feste Datei des Datenordners mit GET probieren (der Hoster liefert statische Dateien ohne die .htaccess aus). Nur die Antwortzeile zählt, der Inhalt wird nicht geladen.
  const base = (r.web || 'data').replace(/\/+$/, ''), files = r.files?.length ? r.files : ['probe.sqlite'], open = [];
  await Promise.all(files.map(async f => {
    const ac = new AbortController();
    try { const x = await fetch(`${base}/${f}`, { cache: 'no-store', signal: ac.signal }); if (x.status === 200) open.push(f); if (f === 'probe.sqlite') direct = x.status; } catch (e) { }
    try { ac.abort(); } catch (e) { }
  }));
  open.sort();
  const okDb = !open.length;
  box.innerHTML = `<table class="t">
    <tr><td>Datenordner von außen abrufbar?</td><td>${okDb ? `<span class="chip good">nein ✓</span> <span class="help">${files.length} ${files.length === 1 ? 'Datei' : 'Dateien'} geprüft (Datenbank, Schlüssel, Sicherung, Protokolle)</span>` : `<span class="chip bad">JA – sofort beheben!</span> <span class="help">abrufbar: ${open.map(esc).join(', ')}</span>`}</td></tr>
    <tr><td>Datenordner</td><td>${r.inside_web ? '<span class="chip warn">im Web-Verzeichnis (per .htaccess gesperrt)</span>' : '<span class="chip good">außerhalb des Web-Verzeichnisses ✓</span>'}</td></tr>
    <tr><td>Verschlüsselte Verbindung (HTTPS)</td><td>${r.https ? '<span class="chip good">ja ✓</span>' : '<span class="chip bad">nein – nur mit HTTPS verwenden</span>'}</td></tr>
    <tr><td>PHP</td><td>${esc(r.php)}</td></tr></table>
    ${!okDb ? '<p class="err">Der Webserver liefert Dateien aus dem Datenordner aus. Lege den Datenordner außerhalb des Web-Verzeichnisses (config.local.php) oder sperre ihn in der Server-Konfiguration.</p>' : ''}
    ${r.inside_web ? '<p class="help">Besser: Datenordner außerhalb des Web-Verzeichnisses. Dazu auf dem Webspace eine Datei config.local.php neben api.php anlegen: <code>&lt;?php return [\'data\' =&gt; \'/pfad/ausserhalb/probe-daten\'];</code></p>' : ''}`;
}
/** mehrere Lehrkräfte: neue Startpasswörter (im Browser erzeugt), dann Liste zum Kopieren und PDF zum Ausschneiden */
async function resetMany(D, ids) {
  const us = D.users.filter(u => ids.includes(u.id) && u.id !== S.user.id);
  if (!us.length) return;
  if (!await ask(`Neue Startpasswörter für ${us.length} ${us.length === 1 ? 'Lehrkraft' : 'Lehrkräfte'}?`, `<p><b>${us.map(u => esc(u.kuerzel)).join(', ')}</b></p><p>Die bisherigen Passwörter gelten dann nicht mehr. Wer schon eingerichtet war, öffnet seine Prüfungen danach mit seinem Wiederherstellungscode.</p>`, { ok: 'Startpasswörter erzeugen' })) return;
  const items = [];
  try {
    await withBusy(`Startpasswörter werden erzeugt … 0 / ${us.length}`, async () => {
      for (const u of us) {
        const pw = K.startPassword(), salt = K.randomSalt(), { auth } = await K.fromPassword(pw, salt);
        items.push({ u, pw, salt, auth }); const b = $('.busy span'); if (b) b.textContent = `Startpasswörter werden erzeugt … ${items.length} / ${us.length}`;
      }
      await api('user_reset_many', { items: items.map(x => ({ id: x.u.id, salt: x.salt, auth: x.auth })) });
    });
  } catch (e) { toast('⚠ ' + esc(e.message), 5000); return; }
  const url = location.origin + location.pathname, list = items.map(x => ({ kuerzel: x.u.kuerzel, name: x.u.name, pw: x.pw, had: !!+x.u.has_keys })), text = zugangText(list, url);
  redraw();
  const d = dialog(`${list.length} neue Startpasswörter`, `<p>Nur jetzt sichtbar – bitte kopieren oder als PDF sichern, bevor du das Fenster schließt.</p>
    <textarea readonly rows="${Math.min(14, list.length + 6)}" style="width:100%;font-family:ui-monospace,Menlo,monospace;font-size:13px;white-space:pre" id="zl">${esc(text)}</textarea>
    <p class="help">Das PDF enthält für jede Lehrkraft einen Zettel zum Ausschneiden (vier je Seite) mit Adresse, QR-Code, Nutzername und Startpasswort.</p>
    <div class="btns"><button class="btn" data-copy>📋 Liste kopieren</button><button class="btn" data-pdf>📄 PDF mit Zetteln</button><button class="btn pri" data-done>Fertig</button></div>`, { wide: true });
  $('[data-copy]', d.el).onclick = async () => { try { await navigator.clipboard.writeText(text); toast('✓ Liste kopiert'); } catch (e) { const ta = $('#zl', d.el); ta.focus(); ta.select(); toast('Text ist markiert – jetzt kopieren'); } };
  $('[data-pdf]', d.el).onclick = () => showPdf(zugangPdf(list, url), `Probe_Startpasswoerter_${new Date().toISOString().slice(0, 10)}.pdf`);
  $('[data-done]', d.el).onclick = async () => { if (await ask('Fenster schließen?', '<p>Die Startpasswörter lassen sich danach nicht mehr anzeigen.</p>', { ok: 'Schließen' })) d.close(); };
}
function showStartPw(kuerzel, pw) {
  const d = dialog('Startpasswort', `<div class="printme stack"><p>Startpasswort für <b>${esc(kuerzel)}</b> – nur jetzt sichtbar:</p><div class="codebox">${esc(pw)}</div>
    <p class="help">Gib es der Lehrkraft persönlich. Beim ersten Anmelden legt sie ein eigenes Passwort fest und bekommt ihren Wiederherstellungscode. Anmeldung: ${esc(location.origin + location.pathname)}</p></div>
    <div class="btns"><button class="btn" data-pr>🖨 Drucken</button><button class="btn pri" data-close>Fertig</button></div>`);
  $('[data-pr]', d.el).onclick = () => print();
}
function userForm(D, u) {
  const d = dialog(u ? `Lehrkraft ${esc(u.kuerzel)}` : 'Neue Lehrkraft', `
    <div class="row">${field('Nutzername', `<input type="text" id="k" value="${esc(u?.kuerzel || '')}" autocapitalize="off" autocorrect="off" spellcheck="false" autocomplete="off">`, 'Damit meldet sich die Lehrkraft an, z. B. ihr Kürzel.')}${field('Name', `<input type="text" id="n" value="${esc(u?.name || '')}" placeholder="optional">`)}</div>
    <div><b>Unterrichtet</b><div class="row" style="gap:0 12px">${D.faecher.filter(f => +f.aktiv || u?.faecher.includes(+f.id)).map(f => `<label class="ck"><input type="checkbox" data-uf="${f.id}"${u?.faecher.includes(+f.id) ? ' checked' : ''}>${esc(f.name)}</label>`).join('')}</div><span class="help">Nur diese Fächer stehen der Lehrkraft beim Anlegen einer Prüfung zur Wahl; weitere kann sie selbst ergänzen.</span></div>
    <label class="ck"><input type="checkbox" id="ad"${+u?.is_admin ? ' checked' : ''}>Admin (verwaltet Lehrkräfte, Fachschaften und Fächer)</label>
    <label class="ck"><input type="checkbox" id="be"${+u?.is_berater ? ' checked' : ''}>Schulberatung (erhält anonymisierte Coaching-Auswertungen der Klassleitungen)</label>
    <label class="ck"><input type="checkbox" id="an"${+u?.admin_notify ? ' checked' : ''}>Admin-Benachrichtigungen (Hinweis in der Menüleiste, ohne Admin-Rechte – z. B. für das normale Konto eines Admins)</label>
    <div><b>Fachleitung für</b>${D.fachschaften.length ? D.fachschaften.map(f => `<label class="ck"><input type="checkbox" data-fl="${f.id}"${u?.fachleitung.includes(+f.id) ? ' checked' : ''}>${esc(f.name)}</label>`).join('') : '<p class="help">Noch keine Fachschaften angelegt.</p>'}</div>
    ${u ? '' : '<p class="help">probe erzeugt ein Startpasswort, das du der Lehrkraft gibst.</p>'}
    <div class="err" id="err"></div><button class="btn pri" id="go">${u ? 'Speichern' : 'Anlegen'}</button>`);
  $('#go', d.el).onclick = async () => {
    const data = { id: u?.id, kuerzel: $('#k', d.el).value.trim(), name: $('#n', d.el).value.trim(), is_admin: $('#ad', d.el).checked, is_berater: $('#be', d.el).checked, admin_notify: $('#an', d.el).checked, fachleitung: $$('[data-fl]', d.el).filter(x => x.checked).map(x => +x.dataset.fl), faecher: $$('[data-uf]', d.el).filter(x => x.checked).map(x => +x.dataset.uf) };
    try {
      let pw = null;
      if (!u) { pw = K.startPassword(); const salt = K.randomSalt(), { auth } = await withBusy('Startpasswort …', () => K.fromPassword(pw, salt)); Object.assign(data, { salt, auth }); }
      if (data.name) { // Name verschlüsselt ablegen (Namens-Schlüssel); im Klartext nur, solange die Schule noch nicht umgestellt hat
        try { await (await import('./sol.js')).teacherKey(H); } catch (e) { }
        if (S.solMeta?.npub) data.name_enc = await K.seal(S.solMeta.npub, { k: data.kuerzel, n: data.name });
        else if (D.names_enc) throw new Error('Den Namen kannst du erst eintragen, wenn du den Lehrkräfte-Schlüssel hast. Speichere vorerst ohne Namen.');
      }
      await api('user_save', data); d.close(); if (pw) showStartPw(data.kuerzel, pw); else toast('✓ gespeichert'); redraw();
    } catch (er) { $('#err', d.el).textContent = er.message; }
  };
}
function fsForm(D, f) {
  const d = dialog(f ? `Fachschaft ${esc(f.name)}` : 'Neue Fachschaft', `${field('Name', `<input type="text" id="n" value="${esc(f?.name || '')}" placeholder="z. B. Physik oder Naturwissenschaften">`)}
    <div><b>Fächer dieser Fachschaft</b><div class="row" style="gap:0 12px">${D.faecher.map(x => `<label class="ck"><input type="checkbox" data-fa="${x.id}"${f && +x.fachschaft_id === +f.id ? ' checked' : ''}>${esc(x.name)}${x.fachschaft_id && (!f || +x.fachschaft_id !== +f.id) ? ` <span class="help">(${esc(D.fachschaften.find(y => +y.id === +x.fachschaft_id)?.name)})</span>` : ''}</label>`).join('')}</div></div>
    <p class="help">Ein Fach gehört zu genau einer Fachschaft. Die Fachleitung legst du bei der Lehrkraft fest.</p><div class="err" id="err"></div><button class="btn pri" id="go">Speichern</button>`, { wide: true });
  $('#go', d.el).onclick = async () => {
    try { await api('fachschaft_save', { id: f?.id, name: $('#n', d.el).value.trim(), faecher: $$('[data-fa]', d.el).filter(x => x.checked).map(x => +x.dataset.fa) }); d.close(); redraw(); }
    catch (er) { $('#err', d.el).textContent = er.message; }
  };
}
