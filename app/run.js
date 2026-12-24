// probe – Durchführung (Live-Ansicht mit QR-Code) und Auswertung (Notenschlüssel, Korrektur, Veröffentlichen).
// Namen, Antworten, Lösungsschlüssel und Bewertung werden hier im Browser der Lehrkraft entschlüsselt.
import { resolvePhotos } from './pphotos.js';
import { qrSvg } from './qr.js';
import { ic } from './icons.js';
import { respState, respHtml, respSubmit } from './resp.js';
import { protokollPdf } from './protokoll.js';
import { dotHtml, glassesHtml, archiveExams } from './archiv.js';
import { showPdf } from './pdf.js';
import { matchRoster } from './names.js';
import { applyWert, counted, byWert, wertChip, wertText, noteCell, GRUENDE } from './wertung.js';
import { tokenFixed, ensureTokens, personalLink, resultCardsPdf } from './pqr.js';
import { keyMitAnpassung, docMitAnpassung, tpParts } from './anpassung.js';
import { reportHtml } from './reportview.js';
import { buildExport, parseImport, applyImport } from './ki.js';
import { indivDialog, startOnPublish } from './indch.js';
import { kiBtn, kiFile, kiSteps, kiCopy } from '../vendor/pathfinder/core/pfki.js';
import { codeAnswerHtml, highlight, langOf } from './hl.js';
import { openKorrektur } from './handkorr.js';
import { annViewHtml, annForReport, solutionHtml, solText, renderMath, mathTx, ansTx, ensureCss as hkCss } from './handview.js';

let X; // Hilfen aus probe.js: S, api, K, dialog, toast, withBusy, esc, fmtDate, fmtPts, field, main, pickFile, viewExam
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
let liveTimer = null, clockTimer = null, liveRedraw = () => { };
export const stopLive = () => { clearInterval(liveTimer); clearInterval(clockTimer); liveTimer = clockTimer = null; };
addEventListener('hashchange', stopLive);

/* ---------- Namen abgleichen (Klassenliste ↔ Anmeldungen): app/names.js ---------- */
export { matchRoster };

/* ---------- Prüfungsmodus: pathfinder der Prüflinge sperren ----------
   Nur dieser Browser kennt die Namen der Prüfungsliste und ihre Kennungen (sid) aus „Kurse“. Er meldet dem Server die Kennungen
   (keine Namen); der Server sperrt pathfinder für diese Kinder auf jedem Gerät, bis die Prüfung geschlossen wird (Sicherheitsablauf 45 min nach der Zeit).
   Je Kind kommt der persönliche Prüfungslink mit – verschlüsselt mit dem Klassenschlüssel aus „Unterricht“: pathfinder öffnet damit „Zur Prüfung“ ohne QR-Code. */
async function playSperre(e, k) {
  const say = (t, i = 'warn') => { const el = $('#playLock'); if (el) el.innerHTML = `<span class="pl-lock">${ic(i)}</span> ${X.esc(t)}`; };
  if (!e.class_id) return say('pathfinder-Sperre: Diese Prüfung gehört zu keinem Kurs – pathfinder wird nicht gesperrt.');
  let R = (e.roster || []).map(r => ({ ...r }));
  try {
    // Kennungen aus dem Kurs ergänzen: per Datei eingelesene oder ältere Listen haben keine – Zuordnung über den Namen
    let CR = []; try { CR = (await (await import('./klassen.js')).loadClass(X, e.class_id)).roster || []; } catch (er) { }
    const nk = r => `${r.n}|${r.v}`.toLowerCase().trim(), bySid = new Map(CR.map(r => [nk(r), r.sid]));
    let ch = false; for (const r of R) if (!r.sid && bySid.has(nk(r))) { r.sid = bySid.get(nk(r)); ch = true; }
    const nur = !R.length;
    if (nur && e.nach_of) return say('pathfinder-Sperre: Diese Nachholprüfung hat keine Namensliste – pathfinder wird nicht gesperrt (sonst wäre der ganze Kurs gesperrt). Trag bei der Prüfung unter „Klassenliste“ ein, wer nachschreibt.');
    if (nur) R = CR.map(r => ({ n: r.n, v: r.v, sid: r.sid })); // ohne Namensliste schreibt der ganze Kurs
    if (!R.some(r => r.sid)) return say('pathfinder-Sperre: Keiner der Namen steht in der Namensliste des Kurses – pathfinder wird nicht gesperrt.');
    if (!nur && k && e.code) ch = ensureTokens(R) || ch;
    if (!nur && ch) { await X.api('exam_roster', { id: e.id, roster_enc: await X.K.seal(X.S.keys.pub_key, R), roster_n: R.length }); e.roster = R; }
    let ck = ''; try { const c = await X.api('ut_class', { id: e.class_id }); if (c.ukey_enc) ck = (await X.K.open(X.S.priv, c.ukey_enc)).k; } catch (er) { } // ohne Klassenschlüssel: Sperre ja, aber ohne „Zur Prüfung“
    const locks = await Promise.all(R.filter(r => r.sid).map(async r => ({ sid: r.sid, ...(ck && k && e.code && r.t ? { enc: await X.K.sealExamDoc(ck, { l: personalLink(e.code, r, k) }) } : {}) })));
    const r = await X.api('exam_lock', { id: e.id, locks }), ohne = R.filter(x => !x.sid).length;
    say(`pathfinder-Sperre für ${r.n} Prüflinge – gilt, solange die Prüfung offen ist (höchstens bis 45 min nach der Prüfungszeit).`
      + (ohne ? ` Achtung: ${ohne} Namen stehen nicht in der Namensliste des Kurses und werden nicht gesperrt.` : ''), 'lock');
  } catch (er) { say('pathfinder-Sperre: ' + er.message); }
}

/* ---------- Live ---------- */
export async function viewLive(e, helpers) {
  X = helpers; stopLive();
  const { esc, main } = X, ids = new Map();
  let k = ''; if (e.skey_enc) try { k = await X.examKey(e); } catch (er) { X.toast('⚠ Prüfungsschlüssel nicht lesbar: ' + esc(er.message), 6000); }
  // der Prüfungsschlüssel steht hinter „#“: er geht nie an den Server, die Schüler-Geräte entschlüsseln damit die Aufgaben
  const link = new URL('s.html', location.href).href.replace(/[?#].*$/, '') + '?c=' + e.code + (k ? '#k=' + k : '');
  const progs = new Map(); // Fortschritt je Teilnehmer: nur neu entschlüsseln, wenn sich die Chiffre ändert
  // Identität und Fortschritt baut das Schüler-Gerät – verschlüsselt heißt nicht vertrauenswürdig: Namen nur als Text, Fortschritt nur als Zahlen ≥ 0
  const zahl = x => { const v = typeof x === 'number' || typeof x === 'string' ? Number(x) : NaN; return Number.isFinite(v) && v >= 0 ? v : 0; };
  const progOk = pr => pr && typeof pr === 'object' && !Array.isArray(pr) ? { a: zahl(pr.a), n: zahl(pr.n), p: zahl(pr.p), pm: zahl(pr.pm) } : null;
  const idOk = o => { const q = o && typeof o === 'object' && !Array.isArray(o) ? o : {}; return { ...q, v: String(q.v ?? '?'), n: String(q.n ?? '(unlesbar)') }; };
  const decrypt = async p => { if (!ids.has(p.id)) { try { ids.set(p.id, idOk(await X.K.open(X.S.priv, p.identity_enc))); } catch (er) { ids.set(p.id, { v: '?', n: '(unlesbar)' }); } }
    let pr = null; if (p.prog_enc) { const c = progs.get(p.id); if (c?.enc === p.prog_enc) pr = c.pr; else { try { pr = progOk(await X.K.open(X.S.priv, p.prog_enc)); } catch (er) { } progs.set(p.id, { enc: p.prog_enc, pr }); } }
    return { ...p, ...ids.get(p.id), prog: pr }; };
  /** Anteil bearbeitet (nach Punkten, ohne Punkte nach Aufgaben) – null, wenn das Gerät noch keinen Fortschritt geschickt hat (ältere Fassung) */
  const pct = pr => !pr ? null : +pr.pm > 0 ? Math.round(100 * (+pr.p || 0) / +pr.pm) : +pr.n > 0 ? Math.round(100 * (+pr.a || 0) / +pr.n) : null;
  const progBar = p => { const v = pct(p.prog); if (v == null) return '<span class="help">–</span>';
    return `<div class="xp-prog" title="${p.prog.a} von ${p.prog.n} Aufgaben beantwortet · ${String(p.prog.p).replace('.', ',')} von ${String(p.prog.pm).replace('.', ',')} Punkten"><div class="xp-bar"><i style="width:${v}%" class="${v < 50 ? 'lo' : v < 85 ? 'mid' : 'hi'}"></i></div><span>${p.prog.a}/${p.prog.n} · ${v} %</span></div>`; };
  main.innerHTML = `${X.exBack(e)}
    <h1>${esc(e.klasse)} · ${esc(e.fach)} · ${esc(e.art)}</h1><p class="sub">${esc(e.titel)} · ${esc(X.fmtDate(e.datum))} <button class="btn sm ghost" id="ansehen">👁 Prüfung ansehen</button> <button class="btn sm yel" id="sview" title="Als Testschüler mitschreiben oder die Schülersicht als Vorschau öffnen">${ic('play')} Schülersicht</button></p>
    ${e.dauer ? `<section class="card zeit" id="zeit"><div class="zt"><span class="help">Restzeit für alle</span><div class="big" id="zLeft">–</div><span class="help" id="zEnd"></span><span class="help" id="zRun" style="display:block"></span></div>
      <div class="stack"><div class="btns"><span class="help">Verlängern für alle:</span>${[1, 2, 5, 10, 15].map(m => `<button class="btn sm" data-plus="${m}">+${m} min</button>`).join('')}<span id="zSum"></span></div>
      <label class="check"><input type="checkbox" id="zAuto"> Automatisch abgeben, wenn die Zeit abgelaufen ist</label><p class="help" id="zHint"></p></div></section>` : ''}
    <div class="grid2"><section class="card live-qr${e.pqr ? ' pqr' : ''}">${e.pqr ? `<div class="pqr-hint"><div class="pqr-ic">▦</div><div class="pqr-msg">Scanne jetzt deinen persönlichen <span style="white-space:nowrap">QR-Code</span></div>
        <button class="linkbtn" id="showQr">QR-Code vergessen? Gemeinsamen QR-Code zeigen</button><div class="qrbox" id="qrAll" hidden>${qrSvg(link, { title: 'QR-Code zur Prüfung' })}</div></div>`
      : `<div class="qrbox">${qrSvg(link, { title: 'QR-Code zur Prüfung' })}</div>`}
      <div class="stack"><div><span class="help">Code</span><div class="big">${esc(e.code)}</div></div>${e.pin_on ? `<div><span class="help">PIN</span><div class="big pin">${esc(e.pin)}</div></div>` : ''}
      <div class="help link">${esc(link)}</div><button class="btn" id="beamer">⛶ Für den Beamer</button></div></section>
    <section class="card"><h2 id="state"></h2><div class="stat" id="stat"></div><div class="btns" id="acts"></div><p class="help" id="hint"></p><p class="help" id="playLock"></p></section></div>
    <div id="fokAlert"></div>
    <section class="card" style="margin-top:16px"><div class="bar"><h2 style="margin:0">Teilnehmer</h2><span class="sp"></span><label class="check" title="Ton, sobald jemand die Prüfung verlässt"><input type="checkbox" id="fokTon"${X.S?.user?.prefs?.fokus_ton_aus ? '' : ' checked'}> Ton bei Fokusverlust</label><button class="btn sm" id="imp">⤒ Abgabe aus Datei</button></div><div class="scroll-x"><table class="t" id="tab"></table></div></section>`;
  $('#beamer').onclick = () => beamer(e, link);
  $('#showQr') && ($('#showQr').onclick = () => { const q = $('#qrAll'); q.hidden = !q.hidden; $('#showQr').textContent = q.hidden ? 'QR-Code vergessen? Gemeinsamen QR-Code zeigen' : 'Gemeinsamen QR-Code ausblenden'; });
  $('#imp').onclick = () => importFile(e);
  $('#ansehen').onclick = ev => { ev.stopPropagation(); X.view(e); };
  $('#sview').onclick = () => import('./sview.js').then(m => m.studentView(X, e));
  if (['offen', 'geschlossen'].includes(e.status)) playSperre(e, k);
  /* Fokusverlust: sofort auffälliger Hinweis (bis „gesehen“) und Ton */
  const fokAck = new Map(), fokPrev = new Map(); let fokFirst = true, actx = null;
  const unlockAudio = () => { try { actx = actx || new (window.AudioContext || window.webkitAudioContext)(); if (actx.state === 'suspended') actx.resume(); } catch (x) { } };
  main.addEventListener('pointerdown', unlockAudio, { capture: true }); // Safari spielt Töne erst nach einer Berührung
  const beep = () => { if (!$('#fokTon')?.checked || !actx) return; try { [0, .22].forEach((d, i) => { const o = actx.createOscillator(), g = actx.createGain(); o.frequency.value = i ? 660 : 880; o.type = 'sine';
    g.gain.setValueAtTime(.0001, actx.currentTime + d); g.gain.exponentialRampToValueAtTime(.4, actx.currentTime + d + .02); g.gain.exponentialRampToValueAtTime(.0001, actx.currentTime + d + .18);
    o.connect(g).connect(actx.destination); o.start(actx.currentTime + d); o.stop(actx.currentTime + d + .2); }); } catch (x) { } };
  $('#fokTon').onchange = ev => { unlockAudio(); const P = X.S?.user?.prefs; if (P) { P.fokus_ton_aus = !ev.target.checked; X.api('set_prefs', { prefs: { fokus_ton_aus: P.fokus_ton_aus } }).catch(() => { }); } };
  const fokDraw = (P, now) => {
    let neu = false; for (const p of P) { const f = +p.fokus || 0; if (!fokFirst && f > (fokPrev.get(p.id) ?? 0)) { neu = true; } fokPrev.set(p.id, f); }
    if (neu) beep(); fokFirst = false;
    const A = P.filter(p => (+p.fokus || 0) > (fokAck.get(p.id) || 0)).sort((a, b) => a.n.localeCompare(b.n, 'de'));
    setHtml('#fokAlert', A.length ? `<div class="fok-banner" role="alert"><h2>⚠ ${A.length === 1 ? 'Jemand hat' : A.length + ' Personen haben'} die Prüfung verlassen</h2>${A.map(p => `<div class="fok-row"><b>${esc(p.v)} ${esc(p.n)}</b><span class="chip bad">${+p.fokus}× verlassen</span><button class="btn sm" data-fack="${p.id}">gesehen</button></div>`).join('')}</div>` : '');
    return new Set(A.map(p => p.id));
  };
  // Nachteilsausgleich aus der Namensliste des Kurses: Zuschlag automatisch (aufgerundet, anteilig bei Verlängerung für alle)
  const KM = await import('./klassen.js'), NA = await KM.ntaOf(X, e.class_id), naAuto = new Map(), naNk = r => `${r.n}|${r.v}`.toLowerCase().replace(/\s+/g, ' ').trim();
  const naOf = (p, M) => { if (!NA.n) return null; const r = M && p.m ? e.roster[p.m.idx] : null; return NA.find(r || p) || (r ? null : NA.L.find(x => naNk(x) === naNk(p))?.nta || null); };
  const naSync = (P, M) => {
    if (!NA.n || !e.dauer || e.status !== 'offen') return;
    for (const p of P) {
      const nta = naOf({ ...p, m: M?.byPerson.get(p.id) }, M); if (!nta?.z || p.status === 'abgegeben') continue;
      const soll = KM.ntaMin(e.dauer, nta.z) + KM.ntaMin(e.verlaengert || 0, nta.z), ist = +p.zuschlag || 0;
      // nie unter den Nachteilsausgleich; nach unten nur, wenn probe den Wert selbst gesetzt hat (Verlängerung zurückgenommen)
      if (ist < soll || (ist > soll && naAuto.get(p.id) === ist)) { naAuto.set(p.id, soll); p.zuschlag = soll; X.api('exam_zuschlag', { id: e.id, pid: p.id, minutes: soll }).catch(() => naAuto.delete(p.id)); }
    }
  };
  let lastP = null; // Knöpfe nur neu zeichnen, wenn sie sich ändern – sonst verschwindet der Knopf alle 4 s unter dem Finger
  const setHtml = (sel, h) => { const n = $(sel); if (n && n.dataset.h !== h) { n.dataset.h = h; n.innerHTML = h; } };
  const draw = async () => {
    let r; try { r = await X.api('exam_live', { id: e.id }); } catch (er) { $('#hint').textContent = '⚠ ' + er.message; return; }
    e = { ...e, ...r.exam }; const now = r.now;
    if (!['offen', 'geschlossen'].includes(e.status)) { stopLive(); X.viewExam(e.id); return; }
    const PA = await Promise.all(r.participants.map(decrypt)), P = PA.filter(p => !+p.removed), RM = PA.filter(p => +p.removed); lastP = P;
    const M = e.roster?.length ? matchRoster(e.roster, P, tokenFixed(e.roster, P)) : null; // persönlicher QR-Code: sichere Zuordnung
    naSync(P, M);
    const abg = P.filter(p => p.status === 'abgegeben').length, soll = e.erwartet || e.roster?.length || 0;
    $('#state').innerHTML = e.status === 'offen' ? '🟢 Prüfung läuft' : '⏸ Geschlossen – keine Abgaben';
    skew = now - Date.now() / 1000; clock();
    const PV = P.filter(p => p.status !== 'abgegeben').map(p => pct(p.prog)).filter(v => v != null), avg = PV.length ? Math.round(PV.reduce((a, b) => a + b, 0) / PV.length) : null, lo = PV.filter(v => v < 50).length;
    $('#stat').innerHTML = `<div><b>${P.length}${soll ? ` / ${soll}` : ''}</b><span>angemeldet</span></div><div><b>${abg}</b><span>abgegeben</span></div>${M ? `<div><b>${M.missing.length}</b><span>fehlen</span></div>` : ''}`
      + (avg != null ? `<div title="Durchschnitt der noch Arbeitenden: bearbeiteter Anteil der Punkte (beantwortete Aufgaben, nicht ob richtig)"><b>Ø ${avg} %</b><span>bearbeitet</span></div><div><b${lo ? ' style="color:var(--a2)"' : ''}>${lo}</b><span>unter 50 %</span></div>` : '');
    setHtml('#acts', (e.status === 'offen' ? `<button class="btn" data-st="geschlossen">⏸ Schließen</button>` : `<button class="btn pri" data-st="offen">▶ Wieder öffnen</button>`)
      + `<button class="btn" data-join>${e.join_open ? '🔒 Einlass sperren' : '🔓 Einlass öffnen'}</button><button class="btn danger" data-st="beendet">■ Beenden und auswerten</button>`);
    $('#hint').textContent = e.status === 'offen' ? (e.join_open ? (e.pqr ? 'Schüler scannen ihren persönlichen QR-Code' + (e.pin_on ? ' und geben die PIN ein' : '') + '. Wer seinen vergessen hat, meldet sich über den gemeinsamen QR-Code mit Namen an.' : 'Schüler scannen den QR-Code und melden sich mit Namen' + (e.pin_on ? ' und PIN' : '') + ' an.') : 'Einlass gesperrt: Neue Anmeldungen sind nicht möglich, angemeldete Schüler arbeiten weiter.')
      : 'Solange geschlossen ist, kann niemand speichern oder abgeben. Wieder öffnen setzt die Prüfung fort; Beenden ist endgültig.';
    const FA = fokDraw(P, now);
    const rows = P.map(p => ({ ...p, m: M?.byPerson.get(p.id) })).sort((a, b) => a.n.localeCompare(b.n, 'de') || a.v.localeCompare(b.v, 'de'));
    const ago = t => !t ? '–' : now - t < 60 ? 'gerade' : `vor ${Math.round((now - t) / 60)} min`;
    const since = p => { const j = +p.joined; if (!j || +p.imported) return '–'; const bis = p.status === 'abgegeben' ? (+p.saved || +p.last_seen || now) : now, m = Math.max(0, Math.floor((bis - j) / 60)), spaet = e.opened && j - e.opened >= 120 ? Math.round((j - e.opened) / 60) : 0; // Nachzügler: wie viel später beigetreten
      return (p.status === 'abgegeben' ? `${m} min` : `seit ${m} min`) + (spaet ? ` <span class="chip warn" title="${spaet} min nach dem Start beigetreten">+${spaet} min später</span>` : ''); };
    if (!document.activeElement?.closest?.('#tab select')) setHtml('#tab', `<tr><th>Name</th><th>Status</th><th title="beantwortete Aufgaben · Anteil der Punkte, die schon bearbeitet sind (nicht, ob richtig)">Fortschritt</th><th>seit Beitritt</th><th>gespeichert</th><th>Fokus verlassen</th><th>${e.dauer ? 'Zuschlag (nur für diesen Schüler)' : 'Zuschlag'}</th><th></th></tr>`
      + rows.map(p => `<tr${FA.has(p.id) ? ' class="fok-alarm"' : ''}><td><b>${esc(p.n)}</b>, ${esc(p.v)}${KM.ntaChips(esc, naOf(p, M))}${M ? (p.m ? (p.m.exact ? '' : ` <span class="chip warn" title="ähnlicher Name in der Klassenliste">≈ ${esc(e.roster[p.m.idx].v)} ${esc(e.roster[p.m.idx].n)}</span>`) : ' <span class="chip warn">nicht in Liste</span>') : ''}</td>
        <td>${p.status === 'abgegeben' ? `<span class="chip good">✓ abgegeben${+p.imported ? ' (Datei)' : ''}</span>` : now - p.last_seen > 75 ? `<span class="chip bad">offline ${ago(p.last_seen)}</span>` : '<span class="chip">arbeitet</span>'}</td>
        <td>${progBar(p)}</td><td>${since(p)}</td><td>${ago(p.saved)}</td><td>${+p.fokus ? `<span class="chip ${+p.fokus > 2 ? 'bad' : 'warn'}">${p.fokus}×</span>` : '–'}</td>
        <td><select data-zu="${p.id}" style="width:auto;min-height:36px">${[...new Set([0, 5, 10, 15, 20, 30, 45, +p.zuschlag || 0])].sort((a, b) => a - b).map(m => `<option value="${m}"${+p.zuschlag === m ? ' selected' : ''}>${m ? '+' + m + ' min' : '–'}</option>`).join('')}</select></td>
        <td class="act">${p.status === 'abgegeben' ? '' : `<button class="btn sm ghost" data-del="${p.id}" title="Anmeldung entfernen (z. B. doppelt) – lässt sich zurückholen" aria-label="${esc(p.v)} ${esc(p.n)} entfernen">✕</button>`}</td></tr>`).join('')
      + (M ? M.missing.map(r => `<tr style="opacity:.55"><td>${esc(r.n)}, ${esc(r.v)}${KM.ntaChips(esc, NA.find(r))}</td><td><span class="chip">fehlt</span></td><td colspan="6"></td></tr>`).join('') : '')
      + (!rows.length && !M ? '<tr><td colspan="8" class="help">Noch niemand angemeldet.</td></tr>' : '')
      + RM.map(p => `<tr class="rm-row"><td>${esc(p.n)}, ${esc(p.v)}</td><td><span class="chip">entfernt</span></td><td>${progBar(p)}</td><td colspan="4" class="help">zählt nicht – Antworten sind noch da</td><td class="act"><button class="btn sm" data-undel="${p.id}">↺ Zurückholen</button></td></tr>`).join(''));
    const bm = $('#bm'); if (bm) bm.querySelector('.cnt').textContent = `${P.length}${soll ? ' / ' + soll : ''} angemeldet · ${abg} abgegeben`;
  };
  /* Restzeit sekundengenau; Verlängerung für alle und automatische Abgabe */
  let skew = 0;
  const clock = () => {
    if (!e.dauer || !e.opened || !$('#zeit')) return;
    const end = e.opened + (e.dauer + (e.verlaengert || 0)) * 60, left = Math.round(end - (Date.now() / 1000 + skew));
    $('#zLeft').textContent = left > 0 ? `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}` : '0:00';
    $('#zLeft').classList.toggle('warn', left <= 300);
    $('#zEnd').textContent = 'Ende ' + new Date(end * 1000).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' }) + ' Uhr';
    $('#zRun').textContent = 'läuft seit ' + Math.max(0, Math.floor((Date.now() / 1000 + skew - e.opened) / 60)) + ' min';
    $('#zSum').innerHTML = e.verlaengert ? `<span class="chip warn">insgesamt +${e.verlaengert} min <button class="x" data-unplus title="Verlängerung zurücknehmen">✕</button></span>` : '';
    if (document.activeElement !== $('#zAuto')) $('#zAuto').checked = e.auto_abgabe !== false;
    $('#zHint').textContent = e.auto_abgabe === false
      ? (left > 0 ? 'Die Schüler sehen die Zeit ablaufen, arbeiten bei 0:00 aber weiter. Abgegeben wird, wenn du schließt bzw. beendest – oder wenn ein Schüler selbst abgibt.' : '⏰ Die Zeit ist abgelaufen. Die Schüler arbeiten weiter, bis du die Prüfung schließt oder beendest.')
      : 'Bei 0:00 wird automatisch abgegeben (einzelne Zuschläge unten zählen zusätzlich).';
  };
  const setExam = r => { if (r?.exam) { e = { ...e, ...r.exam }; clock(); } };
  clockTimer = setInterval(clock, 1000);
  main.onclick = async ev => {
    const t = ev.target.closest('button'); if (!t) return;
    if (t.dataset.fack) { const p = lastP?.find(x => String(x.id) === t.dataset.fack); fokAck.set(p ? p.id : t.dataset.fack, +p?.fokus || 0); draw(); return; }
    try {
      if (t.dataset.plus) { setExam(await X.api('exam_verlaengern', { id: e.id, delta: +t.dataset.plus })); X.toast(`⏱ +${t.dataset.plus} min für alle`); return; }
      if (t.dataset.unplus != null) { if (confirm(`Die Verlängerung um ${e.verlaengert} min für alle zurücknehmen?`)) setExam(await X.api('exam_verlaengern', { id: e.id, set: 0 })); return; }
      if (t.dataset.st) {
        const to = t.dataset.st;
        if (to === 'beendet') { endDialog(); return; } // eigener Dialog statt confirm(): Safari unterdrückt Dialoge mitunter, dann reagierte der Knopf nicht
        await X.api('exam_state', { id: e.id, to });
      }
      if (t.dataset.join != null) await X.api('exam_join_open', { id: e.id, open: !e.join_open });
      if (t.dataset.del) { const p = lastP.find(y => y.id === +t.dataset.del), pr = p && pct(p.prog);
        if (p && confirm(`${p.v} ${p.n} aus der Liste entfernen?${pr != null ? ` (bearbeitet: ${pr} %)` : ''}\n\nGedacht für doppelte Anmeldungen. Die Antworten bleiben gespeichert, „↺ Zurückholen“ macht es rückgängig. Entfernte zählen nicht in der Auswertung.`)) await X.api('exam_participant_delete', { id: e.id, pid: p.id }); }
      if (t.dataset.undel) await X.api('exam_participant_restore', { id: e.id, pid: +t.dataset.undel });
      draw();
    } catch (er) { X.toast('⚠ ' + esc(er.message)); }
  };
  /* Beenden und auswerten: Rückfrage im eigenen Dialog, dann mit Hinweis „wird beendet …“ zur Auswertung */
  const endDialog = () => {
    const offen = (lastP || []).filter(p => p.status !== 'abgegeben').length;
    const d = X.dialog('Prüfung beenden und auswerten', `<p>Danach kann niemand mehr abgeben. ${offen ? `<b>${offen} ${offen === 1 ? 'Arbeit ist' : 'Arbeiten sind'} noch nicht abgegeben</b> – sie zählen mit dem zuletzt gespeicherten Stand.` : 'Alle angemeldeten Schüler haben abgegeben.'}</p><p class="help">Weiter geht es mit der Auswertung.</p>
      <div class="btns" style="justify-content:flex-end"><button class="btn ghost" data-close>Abbrechen</button><button class="btn danger" data-endok>■ Beenden und auswerten</button></div>`);
    d.el.onclick = async ev => {
      const b = ev.target.closest('[data-endok]'); if (!b || b.disabled) return; b.disabled = true;
      try { await X.withBusy('Prüfung wird beendet …', () => X.api('exam_state', { id: e.id, to: 'beendet' })); d.close(); stopLive(); X.viewExam(e.id); }
      catch (er) { b.disabled = false; X.toast('⚠ ' + esc(er.message), 6000); }
    };
  };
  main.onchange = async ev => {
    if (ev.target.id === 'zAuto') {
      const on = ev.target.checked;
      if (!on && !confirm('Automatische Abgabe ausschalten? Die Schüler sehen weiter die Zeit, arbeiten bei 0:00 aber weiter, bis du die Prüfung schließt oder beendest.')) { ev.target.checked = true; return; }
      try { setExam(await X.api('exam_auto', { id: e.id, on })); X.toast(on ? 'Automatische Abgabe ist an' : 'Automatische Abgabe ist aus'); } catch (er) { ev.target.checked = !on; X.toast('⚠ ' + esc(er.message)); }
      return;
    }
    const s = ev.target.closest('[data-zu]'); if (s) { naAuto.delete(+s.dataset.zu); await X.api('exam_zuschlag', { id: e.id, pid: +s.dataset.zu, minutes: +s.value }); X.toast('Zuschlag gespeichert'); } };
  liveRedraw = draw;
  await draw();
  liveTimer = setInterval(draw, 4000);
}
function beamer(e, link) {
  const d = document.createElement('div'); d.className = 'beamer'; d.id = 'bm';
  d.innerHTML = `<button class="btn" data-x>✕ Schließen</button><div class="bq">${e.pqr ? '<div class="pqr-beamer"><div class="pqr-ic">▦</div>Scanne jetzt deinen persönlichen QR-Code</div>' : qrSvg(link)}</div><div class="bi"><div class="help">Code</div><div class="big">${X.esc(e.code)}</div>${e.pin_on ? `<div class="help">PIN</div><div class="big pin">${X.esc(e.pin)}</div>` : ''}<div class="cnt"></div><div class="help">${X.esc(link)}</div></div>`;
  document.body.appendChild(d);
  d.onclick = ev => { if (ev.target.closest('[data-x]')) { d.remove(); document.exitFullscreen?.().catch(() => { }); } };
  d.requestFullscreen?.().catch(() => { });
}
function importFile(e) {
  X.pickFile('.json,application/json', async f => {
    try {
      const j = JSON.parse(await f.text());
      if (j.probe !== 'abgabe' || j.code !== e.code) throw new Error('Diese Datei gehört nicht zu dieser Prüfung.');
      const who = await X.K.open(X.S.priv, j.identity_enc);
      if (!confirm(`Abgabe von ${who.v} ${who.n} (gesichert ${new Date(j.at).toLocaleString('de-DE')}) übernehmen? Sie ersetzt den bisher gespeicherten Stand.`)) return;
      await X.api('exam_import', { id: e.id, pid: j.pid || 0, identity_enc: j.identity_enc, answers_enc: j.answers_enc });
      X.toast('✓ Abgabe übernommen'); liveRedraw();
    } catch (er) { X.toast('⚠ ' + X.esc(er.message), 5000); }
  });
}

/* ---------- Auswertung ---------- */
/** Testschüler (Kurs-Namensliste, r.test) werden „nicht gewertet“ – zählen in keiner Statistik; eine Wertung der Lehrkraft bleibt unangetastet. true, wenn etwas dazukam */
async function testWert() {
  const e = S2.e; if (!e.class_id) return false;
  const CR = ((await (await import('./klassen.js')).loadClass(X, e.class_id)).roster || []).filter(r => r.test); if (!CR.length) return false;
  const nk = r => `${r.n}|${r.v}`.toLowerCase().trim(), T = new Set(CR.flatMap(r => [r.sid, nk(r)]));
  const g = S2.g; g.wert = g.wert || {}; let ch = false;
  for (const p of S2.people) if ((p.sid && T.has(p.sid)) || T.has(nk(p))) { if (!g.wert[p.id]) { g.wert[p.id] = { s: 'nicht', grund: 'Testschüler' }; ch = true; } }
  return ch;
}
let S2 = null; // geladene Auswertung: { e, key, people, g, comments, M, saveT }
const G0 = skala => ({ v: 1, gkey: skala === 'punkte' ? null : null, manual: {}, override: {}, feedback: {}, accept: {}, drop: [], days: 14 });
export async function viewEval(e, helpers) {
  X = helpers; stopLive();
  const { esc, main, K, S } = X;
  main.innerHTML = '<p class="help">Auswertung wird entschlüsselt …</p>';
  let D; try { D = await loadEval(e); } catch (er) { main.innerHTML = `<p class="err">${esc(er.message)}</p>`; return; }
  S2 = D.S2; buildPeople();
  let wt = false; try { wt = await testWert(); } catch (er) { } // Testschüler des Kurses: automatisch „nicht gewertet“
  try { S2.resp = await respState(S2.e, X); } catch (er) { }
  try { S2.paket = await paketOf(S2.e); } catch (er) { S2.paket = []; }
  drawEval();
  if ((!D.notes || wt) && S2.e.class_id) saveGrading(); // Noten für die Klassenübersicht nachtragen (bzw. Testschüler herausnehmen)
  appChecks().catch(er => X.toast('⚠ App-Aufgaben: ' + X.esc(er.message), 6000));
}
/** Auswertung einer Prüfung laden und entschlüsseln (ohne Anzeige) */
async function loadEval(e) {
  const { K, S } = X, M = await import('../vendor/pathfinder/core/pfsplit.js');
  const r = await X.api('exam_results', { id: e.id });
  const key = await K.open(S.priv, r.key_enc);
  const g = r.grading_enc ? await K.open(S.priv, r.grading_enc) : G0(e.skala);
  g.gkey = g.gkey || (e.skala === 'punkte' ? M.POINTS_KEY.slice() : M.GRADE_KEY.slice());
  const people = [], removed = [];
  for (const p of r.participants) {
    if (+p.removed) { let w = { v: '?', n: '(unlesbar)' }; try { w = await K.open(S.priv, p.identity_enc); } catch (er) { } removed.push({ id: p.id, v: w.v, n: w.n }); continue; } // in der Live-Ansicht entfernt (z. B. doppelt): zählt nicht, lässt sich zurückholen
    let who = { v: '?', n: '(unlesbar)', rc: '' }, ans = {};
    try { who = await K.open(S.priv, p.identity_enc); } catch (er) { }
    try { if (p.answers_enc) ans = await resolvePhotos((await K.open(S.priv, p.answers_enc)).answers || {}, p.photos, s => K.open(S.priv, s)); } catch (er) { } // Fotos liegen getrennt (pphotos)
    people.push({ id: p.id, enc: p.answers_enc || '', v: who.v, n: who.n, rc: who.rc, t: who.t || null, ans, status: p.status, imported: +p.imported, fokus: +p.fokus, saved: +p.saved || 0, rid: who.rc ? (await K.reportKeys(who.rc)).rid : '' });
  }
  const comments = [];
  for (const c of r.comments) { try { comments.push({ ...c, ...(await K.open(S.priv, c.comment_enc)) }); } catch (er) { } }
  return { S2: { e: { ...e, ...r.exam }, key: keyMitAnpassung(key, g), key0: key, raw: people, people: [], removed, g, comments, M, resp: null }, notes: !!r.notes_enc }; // key = mit nachträglicher Anpassung der Wertung (anpassung.js), key0 = wie geschrieben
}
/** Prüfung und ihre Nachholprüfung(en): gehen gemeinsam zur Respizienz (nur ausgewertete, also beendete) */
async function paketOf(e) {
  const grp = e.nach_of || e.id, L = (await X.api('exam_list', { schuljahr: e.schuljahr })).exams || [];
  const all = L.filter(x => x.id === grp || x.nach_of === grp);
  return all.length > 1 ? all.sort((a, b) => (a.id === grp ? -1 : b.id === grp ? 1 : a.datum.localeCompare(b.datum))) : [];
}
/** Kopplung oben in der Auswertung: Links zur Originalprüfung bzw. zu den Nachholprüfungen */
function paketRef() {
  const P = S2.paket || [], e = S2.e; if (!P.length) return '';
  const lk = x => `<a href="#/p/${x.id}">${x.nach_of ? 'Nachholprüfung' : 'Prüfung'} vom ${X.esc(X.fmtDate(x.datum))}</a>`, other = P.filter(x => x.id !== e.id);
  return `<p class="nachref">${LINK_SVG} ${e.nach_of ? `Nachholprüfung zu ${other.filter(x => !x.nach_of).map(lk).join(', ')}` : `Gekoppelt: ${other.map(lk).join(', ')}`} – eigene Bewertung; zur Respizienz gehen sie als Paket.</p>`;
}
const LINK_SVG = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/></svg>';
/** die übrigen Prüfungen des Pakets für die Respizienz laden (mit Namen, Antworten, Bewertung) */
async function paketLoad(P) {
  const out = [];
  for (const x of P) {
    if (x.id === S2.e.id || !['beendet', 'veroeffentlicht'].includes(x.status)) continue;
    const { exam } = await X.api('exam_get', { id: x.id });
    exam.draft = exam.draft_enc ? await X.K.open(X.S.priv, exam.draft_enc) : null;
    exam.roster = exam.roster_enc ? await X.K.open(X.S.priv, exam.roster_enc) : [];
    const D = await loadEval(exam), prev = S2;
    try { S2 = D.S2; buildPeople(); out.push(S2); } finally { S2 = prev; }
  }
  return out;
}
/** Wer hat die Prüfung nicht mitgeschrieben? Einträge der Namensliste ohne Abgabe – für eine Nachholprüfung (alle, wenn die Prüfung noch nicht lief) */
export async function absentOf(e, helpers) {
  const { K, S, api } = helpers, roster = e.roster || [];
  let r; try { r = await api('exam_results', { id: e.id }); } catch (er) { return roster.slice(); }
  if (!r.participants?.length) return roster.slice();
  const people = [];
  for (const p of r.participants) { if (+p.removed) continue; let who = { v: '?', n: '?' }; try { who = await K.open(S.priv, p.identity_enc); } catch (er) { } people.push({ id: p.id, v: who.v, n: who.n, t: who.t || null, ans: {}, fokus: 0, imported: 0, rid: '' }); }
  let g = {}; try { if (r.grading_enc) g = await K.open(S.priv, r.grading_enc); } catch (er) { }
  const prev = S2; try { S2 = { e: { ...e, roster }, key: { tasks: [] }, raw: people, people: [], g: { ...g }, comments: [] }; buildPeople(); const out = S2.missing.slice(); out.adj = g.adj || null; return out; } finally { S2 = prev; } // adj: angepasste Wertung – eine danach erstellte Nachholprüfung übernimmt sie
}
/* ---------- App-Aufgaben (probe-Apps) bewerten: die App wertet die Prüfung am Stand jedes Schülers aus ----------
 * Nur hier bei der Lehrkraft (Lösungen gelangen nie auf Schüler-Geräte). Ergebnis in g.appcheck { pid: { taskId: { ok, score, note, sig } } };
 * neu geprüft wird nur, was sich geändert hat (sig = Prüfsumme des Stands und der Prüfung). */
const sigOf = s => { let h = 5381; const t = JSON.stringify(s ?? null); for (let i = 0; i < t.length; i++) h = ((h << 5) + h + t.charCodeAt(i)) | 0; return (h >>> 0).toString(36); };
async function appChecks() {
  // App-Aufgaben bei der Lehrkraft auswerten: Prüfung der App (bei „Prüfung:“) und – für die KI-Korrektur – den Stand als Text (Protokoll v5 „text“).
  // Beides liegt verschlüsselt in der Bewertung (g.appcheck, g.apptext); neu nur, wenn sich Stand, Vorlage oder Prüfung geändert haben.
  const { key, g } = S2, T = key.tasks.filter(t => t.type === 'papp'); if (!T.length) return;
  const todo = []; g.appcheck = g.appcheck || {}; g.apptext = g.apptext || {};
  const PM = await import('../vendor/pathfinder/core/pfpapp.js'), canText = {}; // Text nur von Apps, die ihn kennen (bzw. ältere Steckbriefe von Apps mit eigener Adresse)
  for (const t of T) { const h = key.papps?.[t.app]?.html; let m = null; try { m = h && PM.readManifest(h).m; } catch (er) { } canText[t.app] = !!h && (m?.korrekturtext === true || (m?.korrekturtext !== false && !!PM.appUrlOf(h))); }
  for (const p of S2.people) for (const t of T) {
    const a = p.ans?.[t.id]; if (a?.state == null) continue;
    const sig = sigOf([a.state, t.vorlage, t.pruefung]), tsig = sigOf([a.state, t.vorlage]);
    const needC = !!t.pruefung && g.appcheck[p.id]?.[t.id]?.sig !== sig, needT = canText[t.app] && g.apptext[p.id]?.[t.id]?.sig !== tsig;
    if (needC || needT) todo.push({ p, t, a, sig, tsig, needC, needT });
  }
  if (!todo.length) return;
  const box = document.createElement('div');
  box.style.cssText = 'position:fixed;left:-4000px;top:0;width:1024px;height:768px;opacity:0;pointer-events:none'; document.body.appendChild(box);
  const nc = todo.filter(x => x.needC).length; if (nc) X.toast(`🧩 App-Aufgaben werden bewertet (${nc}) …`, 4000);
  const apps = {}, noText = {}, ready = (A, ms) => new Promise(ok => { const t0 = Date.now(), iv = setInterval(() => { if (A.ready || Date.now() - t0 > ms) { clearInterval(iv); ok(A.ready); } }, 100); });
  let n = 0, nt = 0;
  try {
    for (const x of todo) {
      if (!x.needC && noText[x.t.app]) continue; // App kann keinen Text liefern (älter) – nicht für jedes Kind neu warten
      const html = key.papps?.[x.t.app]?.html; if (!html) continue;
      let A = apps[x.t.app]; if (!A) { A = apps[x.t.app] = PM.mountApp(box, { html, readonly: true, exam: true }); await ready(A, 8000); }
      A.load(x.a.state, true); await new Promise(r => setTimeout(r, 350));
      const task = { id: x.t.id, vorlage: x.t.vorlage, pruefung: x.t.pruefung };
      if (x.needC) { const c = await A.check(task); if (c) { (g.appcheck[x.p.id] = g.appcheck[x.p.id] || {})[x.t.id] = { ok: c.ok, score: c.score, note: c.note, sig: x.sig }; n++; } }
      if (x.needT && !noText[x.t.app] && A.text) {
        const txt = await A.text(task); if (txt == null) { noText[x.t.app] = true; continue; }
        (g.apptext[x.p.id] = g.apptext[x.p.id] || {})[x.t.id] = { text: txt, sig: x.tsig }; nt++;
      }
    }
  } finally { Object.values(apps).forEach(A => A.destroy()); box.remove(); }
  if (n || nt) saveGrading();
  if (n) { drawEval(); X.toast(`✓ ${n} App-Aufgabe${n === 1 ? '' : 'n'} bewertet`); }
}
/* ---------- Namen: Klassenliste zuordnen, doppelte Anmeldungen zusammenführen ----------
 * Alles steht in der (verschlüsselten) Bewertung g und lässt sich jederzeit ändern – an den Abgaben selbst ändert sich nichts.
 *   g.link  { pid: 'Nachname|Vorname' }  von der Lehrkraft festgelegter Eintrag der Klassenliste ('' = gehört zu niemandem der Liste)
 *   g.merge { pid: pidZiel }             diese Anmeldung gehört zu pidZiel; ihre Antworten füllen dort nur Aufgaben ohne Antwort
 */
const rkey = r => r.n + '|' + r.v;
const isEmptyAns = v => v == null || v === '' || (Array.isArray(v) ? v.every(isEmptyAns) : typeof v === 'object' && Object.keys(v).length === 0);
/** Antwort der gültigen Anmeldung, Fehlendes aus der anderen: bei Quiz, Lückentext, Zuordnen und Sortieren je Frage/Lücke/Paar/Begriff,
 *  sonst nur ganze Aufgaben (Markierungen, Reihenfolgen, Texte und Code aus zwei Anmeldungen nicht vermischen) */
const PER_PART = new Set(['quiz', 'gap', 'match', 'sort']);
function fillAns(type, a, b) {
  if (isEmptyAns(a)) return b;
  if (!PER_PART.has(type) || isEmptyAns(b) || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) !== Array.isArray(b)) return a;
  const o = Array.isArray(a) ? a.slice() : { ...a };
  for (const k of Object.keys(b)) if (isEmptyAns(o[k])) o[k] = b[k];
  return o;
}
function mergeTarget(id) { const { raw, g } = S2, t = g.merge?.[id]; return t != null && t !== id && raw.some(p => p.id === t) && g.merge[t] == null ? t : null; }
function buildPeople() {
  const { raw, g, e } = S2; g.merge = g.merge || {}; g.link = g.link || {};
  const roster = e.roster || [], types = Object.fromEntries(S2.key.tasks.map(t => [t.id, t.type]));
  const people = raw.filter(p => mergeTarget(p.id) == null).map(p => {
    const parts = raw.filter(q => mergeTarget(q.id) === p.id), ans = { ...p.ans };
    for (const q of parts) for (const k of Object.keys(q.ans || {})) ans[k] = fillAns(types[k], ans[k], q.ans[k]);
    return { ...p, ans, typed: { v: p.v, n: p.n }, merged: parts, rids: [p.rid, ...parts.map(q => q.rid)].filter(Boolean),
      fokus: p.fokus + parts.reduce((s, q) => s + q.fokus, 0), imported: p.imported || parts.some(q => q.imported) ? 1 : 0, m: null };
  });
  S2.missing = [];
  if (roster.length) {
    const fixed = tokenFixed(roster, people.map(p => ({ id: p.id, t: p.t }))); // persönlicher QR-Code
    for (const p of people) if (Object.prototype.hasOwnProperty.call(g.link, p.id)) {
      const k = g.link[p.id], i = k ? roster.findIndex(r => rkey(r) === k) : -1;
      if (!k || i >= 0) fixed.set(p.id, i);
    }
    const R = matchRoster(roster, people.map(p => ({ id: p.id, v: p.typed.v, n: p.typed.n })), fixed);
    for (const p of people) {
      const m = R.byPerson.get(p.id);
      if (m) { const r = roster[m.idx]; p.v = r.v; p.n = r.n; p.sid = r.sid || null; p.m = m.manual ? 'manual' : m.exact ? 'exact' : 'approx'; }
      else p.m = fixed.get(p.id) === -1 ? 'outside' : 'none';
    }
    S2.missing = R.missing;
  }
  people.sort((a, b) => a.n.localeCompare(b.n, 'de') || a.v.localeCompare(b.v, 'de'));
  S2.people = people;
  for (const c of S2.comments) c.who = people.find(p => c.rid && p.rids.includes(c.rid));
}
const typedName = p => `${p.typed.v} ${p.typed.n}`.trim();
function nameChips(p) {
  const { esc } = X, t = esc(typedName(p));
  return ({ approx: ` <span class="chip warn" title="so eingegeben – automatisch der Klassenliste zugeordnet">≈ „${t}“</span>`, manual: p.typed.v !== p.v || p.typed.n !== p.n ? ` <span class="chip" title="von dir zugeordnet">↔ „${t}“</span>` : '',
    none: ' <span class="chip bad">nicht in der Klassenliste</span>', outside: ' <span class="chip">nicht in der Klassenliste</span>' }[p.m] || '')
    + (p.merged.length ? ` <span class="chip" title="${esc(p.merged.map(q => `${q.v} ${q.n}`).join(', '))}">＋${p.merged.length} Anmeldung${p.merged.length > 1 ? 'en' : ''}</span>` : '');
}
/** Namen-Bereich im Bewertungsdialog: Klassenliste zuordnen, mit anderer Anmeldung zusammenführen, wieder trennen */
function nameBox(p) {
  const { esc } = X, { e } = S2, roster = e.roster || [], taken = new Map(S2.people.filter(q => q.m && q.m !== 'none' && q.m !== 'outside').map(q => [rkey(q), q]));
  const linkSel = roster.length ? `<label class="help">Klassenliste <select data-link style="width:auto;min-height:36px">
      <option value="*"${!Object.prototype.hasOwnProperty.call(S2.g.link, p.id) ? ' selected' : ''}>automatisch${p.m === 'exact' || p.m === 'approx' ? ` (${esc(p.v)} ${esc(p.n)})` : ''}</option>
      ${roster.map(r => { const o = taken.get(rkey(r)); return `<option value="${esc(rkey(r))}"${S2.g.link[p.id] === rkey(r) ? ' selected' : ''}>${esc(r.n)}, ${esc(r.v)}${o && o.id !== p.id ? ` – jetzt bei „${esc(typedName(o))}“` : ''}</option>`; }).join('')}
      <option value=""${S2.g.link[p.id] === '' ? ' selected' : ''}>– gehört zu niemandem der Liste –</option></select></label>` : '';
  const others = S2.people.filter(q => q.id !== p.id);
  return `<div class="pt"><div class="help">Angemeldet als <b>${esc(typedName(p))}</b>${p.merged.map(q => ` · zusammengeführt mit <b>${esc(q.v)} ${esc(q.n)}</b> <button class="btn sm ghost" data-unmerge="${q.id}">trennen</button>`).join('')}</div>
    <div class="btns" style="margin:6px 0 0">${linkSel}${others.length ? `<label class="help">Doppelt angemeldet? <select data-mergesel style="width:auto;min-height:36px"><option value="">zusammenführen mit …</option>${others.map(q => `<option value="${q.id}">${esc(q.n)}, ${esc(q.v)}${q.typed.v !== q.v || q.typed.n !== q.n ? ` („${esc(typedName(q))}“)` : ''}</option>`).join('')}</select></label>` : ''}</div></div>`;
}
/** Namen-Aktionen im Dialog; true = erledigt (Dialog wird neu aufgebaut) */
function nameAction(ev, p, reopen) {
  const { g } = S2;
  const un = ev.target.closest?.('[data-unmerge]');
  if (un && ev.type === 'click') { delete g.merge[+un.dataset.unmerge]; saveGrading(); buildPeople(); drawEval(); reopen(); return true; }
  if (ev.type !== 'change') return false;
  if (ev.target.matches('[data-link]')) {
    const v = ev.target.value;
    if (v === '*') delete g.link[p.id];
    else { for (const k of Object.keys(g.link)) if (v && g.link[k] === v) delete g.link[k]; g.link[p.id] = v; }
    saveGrading(); buildPeople(); drawEval(); reopen(); return true;
  }
  if (ev.target.matches('[data-mergesel]') && ev.target.value) {
    const q = S2.people.find(x => x.id === +ev.target.value); if (!q) return true;
    if (!confirm(`„${typedName(q)}“ mit „${typedName(p)}“ zusammenführen?\n\nEs zählt die Anmeldung „${typedName(p)}“. Aufgaben, die dort keine Antwort haben, bekommen die Antwort aus „${typedName(q)}“. Du kannst das jederzeit wieder trennen.`)) { ev.target.value = ''; return true; }
    g.merge[q.id] = p.id; for (const x of q.merged) g.merge[x.id] = p.id;
    if (!Object.prototype.hasOwnProperty.call(g.link, p.id) && q.m === 'manual') g.link[p.id] = g.link[q.id];
    delete g.link[q.id];
    saveGrading(); buildPeople(); drawEval(); reopen(); return true;
  }
  return false;
}
/** fehlender Name der Klassenliste: eine Anmeldung auswählen, die zu ihm gehört */
function assignDialog(k) {
  const { esc } = X, r = (S2.e.roster || []).find(x => rkey(x) === k); if (!r) return;
  const list = S2.people.slice().sort((a, b) => (a.m === 'none' ? 0 : 1) - (b.m === 'none' ? 0 : 1));
  const d = X.dialog(`${esc(r.v)} ${esc(r.n)} zuordnen`, `<p class="help">Welche Anmeldung gehört zu <b>${esc(r.v)} ${esc(r.n)}</b>? Ist der Name bisher einem anderen Listeneintrag zugeordnet, wird er umgehängt.</p>
    ${list.map(p => `<button class="btn" style="display:flex;width:100%;margin:4px 0;text-align:left" data-pick="${p.id}"><span style="flex:1">„${esc(typedName(p))}“</span><span class="help">${p.m === 'none' ? 'nicht in der Liste' : p.m === 'outside' ? 'gehört zu niemandem der Liste' : `jetzt: ${esc(p.v)} ${esc(p.n)}`}</span></button>`).join('')}`);
  d.el.onclick = ev => {
    const b = ev.target.closest('[data-pick]'); if (!b) return;
    const { g } = S2; for (const x of Object.keys(g.link)) if (g.link[x] === k) delete g.link[x];
    g.link[+b.dataset.pick] = k; saveGrading(); buildPeople(); d.close(); drawEval();
  };
}
const gradeOf = (pct, g, skala, M) => skala === 'punkte' ? M.pointsFor(pct, g.gkey) : M.gradeFor(pct, g.gkey);
function results() {
  const { key, people, g, M, e } = S2;
  return applyWert(people.map(p => {
    const R = M.gradeExam(key, p.ans, { manual: g.manual[p.id], override: g.override[p.id], accept: g.accept, drop: g.drop, appCheck: g.appcheck?.[p.id] });
    return { p, R, note: gradeOf(R.pct, g, e.skala, M) };
  }), g, e.skala);
}
/**
 * Nur zur Ansicht (nicht in CSV, Protokoll oder Ergebnisseite): Pfeil neben der Note, wenn ein halber Punkt die Note ändern würde –
 * grün ↑: mit +0,5 P. die nächstbessere Note, rot ↓: mit −0,5 P. die nächstschlechtere.
 */
function noteTrend(x) {
  const { g, e, M } = S2, { total, max } = x.R; if (!max) return '';
  const at = t => gradeOf(100 * t / max, g, e.skala, M);
  const up = total + 0.5 <= max + 1e-9 && at(total + 0.5) !== x.note, down = total - 0.5 >= -1e-9 && at(total - 0.5) !== x.note;
  const unit = e.skala === 'punkte' ? 'Notenpunkte' : 'Note';
  return (up ? `<span class="trend up" title="Ein halber Punkt mehr ergibt ${unit} ${at(total + 0.5)}">▲</span>` : '')
    + (down ? `<span class="trend down" title="Ein halber Punkt weniger ergibt ${unit} ${at(total - 0.5)}">▼</span>` : '');
}
/** Notenübersicht für die Klasse (Dashboard): je Person Note und Prozent – verschlüsselt wie die Bewertung */
function notesSummary() {
  const RS = results(), { e } = S2;
  return { v: 1, skala: e.skala, art: e.art, datum: e.datum, max: RS[0]?.R.max || 0, at: Date.now(),
    rows: RS.filter(x => x.p.m !== 'outside').map(x => ({ sid: x.p.sid || null, n: x.p.n, v: x.p.v, note: x.note, pct: Math.round(x.R.pct * 10) / 10, pending: x.R.pending || 0, ...(x.w?.s === 'nicht' ? { nw: 1 } : x.w?.s === 'taeusch' ? { tt: 1 } : {}) })) }; // nw: nicht gewertet (zählt nicht), tt: Täuschungsversuch
}
function saveGrading() {
  clearTimeout(S2.saveT);
  S2.saveT = setTimeout(async () => { try { const r = await X.api('exam_grading', { id: S2.e.id, grading_enc: await X.K.seal(X.S.keys.pub_key, S2.g), notes_enc: await X.K.seal(X.S.keys.pub_key, notesSummary()), ghash: await X.K.gradingHash(S2.g) });
    if (r.exam) { S2.e = { ...S2.e, ...r.exam }; const d = document.getElementById('adot'); if (d) d.innerHTML = dotHtml(S2.e); } } catch (er) { X.toast('⚠ Bewertung nicht gespeichert: ' + X.esc(er.message), 5000); } }, 600);
}
function drawEval() {
  hkCss();
  const { esc, main, fmtPts } = X, { e, key, g, comments } = S2, RS = results(), pts = e.skala === 'punkte';
  const max = RS[0]?.R.max ?? key.tasks.reduce((s, t) => s + (g.drop.includes(t.id) ? 0 : t.pts), 0), pending = RS.reduce((s, x) => s + x.R.pending, 0);
  const unread = comments.filter(c => !+c.gelesen).length;
  const pub = e.status === 'veroeffentlicht';
  main.innerHTML = `${X.exBack(e)}
    <h1><span id="adot">${dotHtml(e)}</span>${esc(e.klasse)} · ${esc(e.fach)} · ${esc(e.art)}${e.nach_of ? ' <span class="chip">Nachholprüfung</span>' : ''}${e.resp ? ' ' + glassesHtml(e.resp) : ''}</h1><p class="sub">${esc(e.titel)} · ${esc(X.fmtDate(e.datum))} · ${RS.length} Teilnehmer · ${fmtPts(max)} Punkte <button class="btn sm ghost" id="ansehen">👁 Prüfung ansehen</button></p>${paketRef()}
    <section class="card ev-head"><div class="bar" style="margin:0"><h2 style="margin:0">${pub ? `✓ Veröffentlicht bis ${new Date(e.expires * 1000).toLocaleDateString('de-DE')}` : 'Auswertung'}</h2><span class="sp"></span>
      ${pending ? `<button class="chip warn cmt-go" data-taskgo title="Zu den Aufgaben">${pending} Freitext${pending === 1 ? '' : 'e'} noch offen ›</button>` : '<span class="chip good">alles bewertet</span>'}
      ${g.adjPub && pub ? `<span class="chip bad" title="Nach der Freigabe geändert – die Ergebnisseiten zeigen noch die alte Wertung">⚠ Wertung geändert – bitte neu veröffentlichen</span>` : ''}
      ${comments.length ? `<button class="chip ${unread ? 'bad' : ''} cmt-go" data-cmtgo title="Zu den Rückfragen der Schüler">💬 ${unread ? `${unread} neue Rückfrage${unread === 1 ? '' : 'n'}` : `${comments.length} Rückfrage${comments.length === 1 ? '' : 'n'}`} ›</button>` : ''}</div>
      <div class="ev-main"><button class="btn pri" id="pub">${pub ? '↻ Neu veröffentlichen' : '✓ Bewertung abschließen und veröffentlichen'}</button><span class="ev-hint">${pub ? 'Schüler sehen Änderungen erst danach.' : 'Jeder Schüler bekommt eine eigene Ergebnisseite (14 Tage).'}</span><span class="sp"></span>
        <div class="ev-more"><button class="btn" id="evMore" aria-haspopup="menu" aria-expanded="false">Mehr ${ic('down')}</button>
        <div class="ev-menu" id="evMenu" role="menu" hidden><button role="menuitem" id="prot">${ic('file')} Prüfungsprotokoll</button><button role="menuitem" id="csv">${ic('download')} Notenliste (CSV)</button><button role="menuitem" id="rsheets" title="Je Kind eine Seite mit dem Inhalt seiner Ergebnisseite und dem Ergebniscode – zum Austeilen auf Papier">${ic('print')} Ergebnisblätter drucken</button>${e.class_id ? `<button role="menuitem" id="postAgain" title="Hinweis auf die Ergebnisseite nochmal an pathfinder schicken – für die ganze Klasse oder einzelne Kinder (z. B. nach einer Neubewertung)">📬 Nochmal in den Briefkasten …</button>` : ''}<button role="menuitem" id="rcards" title="Je Kind ein Kärtchen mit Name, Ergebniscode und QR-Code zur Ergebnisseite – zum Ausschneiden und Austeilen">${ic('ticket')} Ergebniskärtchen drucken</button><button role="menuitem" id="pfjson" title="Die Prüfungsvorlage (Aufgaben mit Lösungen) als Datei herunterladen">${ic('download')} Prüfung laden</button><hr><button role="menuitem" id="archx" title="Prüfung mit allen Abgaben und Noten verschlüsselt archivieren">${ic('box')} Archivieren</button>${pub ? `<button role="menuitem" class="danger" id="unpub">${ic('lock')} Veröffentlichung zurückziehen</button>` : ''}</div></div></div>
      ${e.leih ? `<div class="ev-leih">${ic('lock')}<p><b>Kurs mit Leih-iPads:</b> Die Kinder haben ihren Ergebniscode nicht auf dem iPad. Teile mit der Freigabe die Ergebniskärtchen aus.</p><button class="btn sm" id="rcards2">${ic('ticket')} Ergebniskärtchen drucken</button></div>` : ''}
      <div class="ev-tools"><button class="ev-tool ki" id="kiGo"><b>${KI} KI-Korrektur</b><span>Freitexte vorbewerten lassen</span></button><button class="ev-tool" id="indCh"><b>${ic('trophy')} Individuelle Förderung</b><span>Eigene Challenge für jedes Kind</span></button></div>
      ${(k => k ? `<div class="ev-kisum">${k}</div>` : '')(kiSummary())}</section>
    ${comments.length ? `<section class="card cmts" id="cmts" style="margin-top:16px"><h2>Rückfragen der Schüler</h2>${comments.slice().sort((a, b) => (+a.gelesen - +b.gelesen) || b.created - a.created).map(c => `<div class="cmt${+c.gelesen ? '' : ' new'}"><b>${esc(c.who ? c.who.n + ', ' + c.who.v : c.name)}</b> · ${esc(c.title)} · <span class="help">${new Date(c.created * 1000).toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' })}</span><p>${esc(c.text)}</p><div class="btns">${c.who ? `<button class="btn sm pri" data-person="${c.who.id}" data-ptask="${esc(c.task || '')}">Zur Aufgabe ›</button>` : ''}${+c.gelesen ? '' : `<button class="btn sm" data-read="${c.id}">✓ gelesen</button>`}</div></div>`).join('')}</section>` : ''}
    <section class="card" id="evTasks" style="margin-top:16px"><h2>Aufgaben</h2><div class="scroll-x"><table class="t" id="tasks"></table></div></section>
    <section class="card" style="margin-top:16px"><div class="bar" style="margin:0 0 8px"><h2 style="margin:0">Ergebnisse</h2><span class="sp"></span><button class="btn sm" data-pickon title="In der Liste ankreuzen, wer in dieser Prüfung nicht gewertet wird">Diese Schüler nicht werten</button></div><div class="scroll-x"><table class="t" id="res"></table></div><div id="pickbar"></div><p class="help">Zeile antippen: Aufgaben einzeln ansehen, Punkte ändern, Rückmeldung schreiben – dort auch Namen der Klassenliste zuordnen oder doppelte Anmeldungen zusammenführen.</p><div id="miss"></div></section>
    <div class="grid2" style="margin-top:16px"><section class="card"><h2>Notenschlüssel</h2><div id="key"></div></section><section class="card"><h2>Verteilung</h2><div id="dist"></div></section></div>
    <section class="card" style="margin-top:16px"><h2>Notiz für Lehrkraft und Respizienz</h2><textarea id="lnotiz" rows="3" placeholder="z. B. Aufgabe 4 war zu lang, Schüler A hatte Attest … – sehen nur du und die Fachleitung, die Schüler nie">${esc(g.lnotiz || '')}</textarea><p class="help">Steht auch im Prüfungsprotokoll. Wird verschlüsselt gespeichert.</p></section>
    ${S2.resp ? `<section class="card" style="margin-top:16px"><h2>Respizienz</h2>${respHtml(S2.resp, S2.paket, S2.e)}</section>` : ''}
`;
  drawKey(); drawTables();
  $('#lnotiz').oninput = ev => { const t = ev.target.value.trim(); if (t) S2.g.lnotiz = t; else delete S2.g.lnotiz; saveGrading(); };
  $('#pub').onclick = publish;
  $('#resp') && ($('#resp').onclick = async () => { try { const more = S2.paket?.length ? await X.withBusy('Nachholprüfungen werden geladen …', () => paketLoad(S2.paket)) : []; if (await respSubmit(S2, S2.resp, more)) { S2.resp = await respState(S2.e, X); drawEval(); } } catch (er) { X.toast('⚠ ' + X.esc(er.message), 5000); } });
  $('#ansehen').onclick = () => X.view(e);
  $('#archx').onclick = async () => { const r = await archiveExams(X, [S2.e]); if (r?.[0]) { S2.e = { ...S2.e, ...r[0] }; drawEval(); } };
  $('#pfjson').onclick = () => { // Prüfungsvorlage als pathfinder-Projekt (wie „Prüfungsdatei für probe“ in pathfinder) – ohne Schülerdaten
    if (!e.draft) { X.toast('⚠ Kein Inhalt gespeichert'); return; }
    const d = X.dialog('⇩ Prüfung laden', `<p>Heruntergeladen wird nur die <b>Prüfungsvorlage</b>: die Aufgaben mit Lösungen, Punkten und Erwartungshorizont.</p>
      <p><b>Nicht enthalten</b> sind die Ergebnisse der Schüler – keine Namen, Antworten, Fotos, Korrekturen oder Noten.</p>
      <p class="help">Die Datei (.json) lässt sich in probe in einer neuen Prüfung über „Prüfungsdatei laden“ wieder öffnen (z. B. für eine Nachschrift) oder im Editor bearbeiten.</p>
      <div class="btns"><button class="btn pri" id="go">⇩ Herunterladen</button></div>`);
    $('#go', d.el).onclick = () => { d.close(); dl(); };
  };
  const dl = () => {
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(e.draft, null, 1)], { type: 'application/json' }));
    a.download = `${(e.titel || 'Pruefung').slice(0, 60)}_${e.klasse}_${e.datum}.probe.json`.replace(/[^\wäöüÄÖÜß.-]+/g, '_'); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  };
  { // Menü „Mehr“: schließt bei Tipp daneben, bei Auswahl und mit Esc
    const b = $('#evMore'), m = $('#evMenu');
    const close = () => { m.hidden = true; b.setAttribute('aria-expanded', 'false'); document.removeEventListener('pointerdown', off, true); document.removeEventListener('keydown', esc_); };
    const off = ev => { if (!m.contains(ev.target) && !b.contains(ev.target)) close(); };
    const esc_ = ev => { if (ev.key === 'Escape') { close(); b.focus(); } };
    b.onclick = () => { if (!m.hidden) return close(); m.hidden = false; b.setAttribute('aria-expanded', 'true'); setTimeout(() => { document.addEventListener('pointerdown', off, true); document.addEventListener('keydown', esc_); }); };
    m.addEventListener('click', ev => { if (ev.target.closest('button')) close(); });
  }
  $('#kiGo').onclick = () => kiWizard();
  $('#indCh').onclick = () => indivDialog(X, S2, results(), { save: saveGrading, redraw: drawEval });
  $('#unpub') && ($('#unpub').onclick = async () => { if (!confirm('Ergebnisseiten der Schüler sofort sperren?')) return; await X.api('exam_state', { id: e.id, to: 'beendet' }); S2.e.status = 'beendet'; drawEval(); });
  $('#prot').onclick = async () => { // Übersicht, die Prüfung mit Musterlösung, je Prüfling eine Seite; entsteht hier im Browser
    try { showPdf(await X.withBusy('Protokoll wird erstellt …', () => protokollPdf(S2, byWert(results()), X)), `Pruefungsprotokoll_${e.klasse}_${e.fach}_${e.datum}.pdf`.replace(/[^\wäöüÄÖÜß.-]+/g, '_')); }
    catch (er) { console.error(er); X.toast('⚠ Protokoll konnte nicht erstellt werden: ' + X.esc(er.message), 5000); }
  };
  const rcPrint = () => { // Ergebniskärtchen: Name, Ergebniscode, QR-Code zur Ergebnisseite (Leih-iPads: der einzige Weg, wie das Kind an seinen Code kommt)
    const L = S2.people.filter(x => x.rc).map(x => ({ v: x.v, n: x.n, rc: x.rc })).sort((a, b) => (a.n + a.v).localeCompare(b.n + b.v, 'de'));
    if (!L.length) { X.toast('Noch kein Kind mit Ergebniscode.'); return; }
    showPdf(resultCardsPdf(e, L), `Ergebniskaertchen_${e.klasse}_${e.fach}_${e.datum}.pdf`.replace(/[^\wäöüÄÖÜß.-]+/g, '_'));
    if (e.status !== 'veroeffentlicht') X.toast('Die Ergebnisseiten öffnen sich erst nach dem Veröffentlichen.', 5000);
  };
  $('#rsheets').onclick = () => printSheets();
  $('#postAgain') && ($('#postAgain').onclick = () => postAgain());
  $('#rcards').onclick = rcPrint; $('#rcards2') && ($('#rcards2').onclick = rcPrint);
  $('#csv').onclick = () => {
    const rows = [['Nachname', 'Vorname', 'Punkte', 'Max', 'Prozent', pts ? 'Notenpunkte' : 'Note', 'Wertung'], ...results().map(x => [x.p.n, x.p.v, fmtPts(x.R.total), fmtPts(x.R.max), Math.round(x.R.pct), x.note, x.w ? wertText(x, e.skala) : 'gewertet'])];
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['﻿' + rows.map(r => r.map(c => `"${String(c).replace(/"/g, '""')}"`).join(';')).join('\r\n')], { type: 'text/csv' }));
    a.download = `Noten_${e.klasse}_${e.fach}_${e.datum}.csv`.replace(/[^\wäöüÄÖÜß.-]+/g, '_'); a.click();
    X.toast('⚠ Die CSV-Datei ist <b>nicht verschlüsselt</b> (Namen und Noten). Nur dort ablegen, wo es die Schule erlaubt, und danach aus „Downloads“ löschen. Verschlüsselt sichert „Archivieren“.', 8000);
  };
  main.onclick = async ev => {
    if (ev.target.closest('[data-taskgo]')) { document.getElementById('evTasks')?.scrollIntoView({ behavior: 'smooth', block: 'start' }); return; }
    if (ev.target.closest('[data-pickon]')) { S2.pick = new Set(results().filter(x => x.w?.s === 'nicht').map(x => x.p.id)); S2.pickGrund = GRUENDE[0]; drawTables(); return; } // Auswahlmodus „nicht werten“
    if (ev.target.closest('[data-pickx]')) { S2.pick = null; drawTables(); return; }
    if (ev.target.closest('[data-pickgo]')) {
      const gr = ($('#pickGrund')?.value || '').trim(), W = S2.g.wert = S2.g.wert || {};
      for (const x of results()) { if (x.w?.s === 'taeusch') continue; if (S2.pick.has(x.p.id)) W[x.p.id] = { s: 'nicht', ...(gr ? { grund: gr } : {}) }; else if (W[x.p.id]?.s === 'nicht') delete W[x.p.id]; }
      S2.pick = null; saveGrading(); drawEval(); return;
    }
    const pk = ev.target.closest('[data-pick]');
    if (pk) { const id = +pk.dataset.pick, ck = $('.pick-ck', pk); if (ck.disabled) return; if (ev.target !== ck) ck.checked = !ck.checked; if (ck.checked) S2.pick.add(id); else S2.pick.delete(id); S2.pickGrund = $('#pickGrund')?.value; drawTables(); return; }
    if (ev.target.closest('[data-cmtgo]')) { // Rückfragen: eine neue → gleich zur Aufgabe des Kindes, sonst zur Liste
      const nu = S2.comments.filter(c => !+c.gelesen && c.who);
      if (nu.length === 1) personDialog(nu[0].who.id, null, { task: nu[0].task || null });
      else { const el = $('#cmts'); el?.scrollIntoView({ behavior: 'smooth', block: 'start' }); el?.classList.add('tp-flash'); setTimeout(() => el?.classList.remove('tp-flash'), 1600); }
      return; }
    const ud = ev.target.closest('[data-undel]');
    if (ud && S2) { X.api('exam_participant_restore', { id: S2.e.id, pid: +ud.dataset.undel }).then(() => { X.toast('↺ Anmeldung zurückgeholt'); X.viewExam(S2.e.id); }, er => X.toast('⚠ ' + X.esc(er.message))); return; }
    const wb = ev.target.closest('[data-wert]'); if (wb && S2) { wertDialog(wb.dataset.wert); return; }
    const t = ev.target.closest('[data-person],[data-task],[data-acc],[data-drop],[data-read],[data-assign]'); if (!t) return;
    if (t.dataset.assign != null) { assignDialog(t.dataset.assign); return; }
    if (t.dataset.person) personDialog(+t.dataset.person, null, { task: t.dataset.ptask || null });
    if (t.dataset.task) essayDialog(t.dataset.task);
    if (t.dataset.acc) acceptDialog(t.dataset.acc);
    if (t.dataset.drop) { const id = t.dataset.drop, d = S2.g.drop; if (d.includes(id)) d.splice(d.indexOf(id), 1); else if (confirm('Diese Aufgabe für alle aus der Wertung nehmen?')) d.push(id); saveGrading(); drawEval(); }
    if (t.dataset.read) { await X.api('comment_read', { id: e.id, cid: +t.dataset.read }); const c = S2.comments.find(x => x.id === +t.dataset.read); if (c) c.gelesen = 1; drawEval(); }
  };
}
function drawKey() {
  const { esc, fmtPts } = X, { e, g, M } = S2, pts = e.skala === 'punkte', max = results()[0]?.R.max ?? 0;
  const labels = pts ? Array.from({ length: 15 }, (_, i) => `${i + 1} P.`) : ['Note 5', 'Note 4', 'Note 3', 'Note 2', 'Note 1'];
  const box = $('#key');
  box.innerHTML = `<div class="keys">${g.gkey.map((v, i) => `<label class="kr"><span>${labels[i]} ab</span><input type="range" min="0" max="100" step="1" value="${v}" data-k="${i}"><b data-kv="${i}">${v} %</b><span class="help" data-kp="${i}">ab ${fmtPts(Math.ceil(max * v / 100 * 2) / 2)} P.</span></label>`).join('')}</div>
    <div class="btns"><button class="btn sm" id="abi">Abiturschlüssel</button><span class="help">${pts ? 'Abitur-Tabelle: ab 20 % 1 Punkt … ab 95 % 15 Punkte.' : 'Standard: ab 20 % Note 5, ab 40 % Note 4, ab 55 % Note 3, ab 70 % Note 2, ab 85 % Note 1.'}</span></div>`;
  box.oninput = ev => {
    const i = ev.target.dataset.k; if (i == null) return;
    const k = g.gkey; k[+i] = +ev.target.value;
    for (let j = +i + 1; j < k.length; j++) if (k[j] < k[j - 1]) k[j] = k[j - 1]; // aufsteigend halten
    for (let j = +i - 1; j >= 0; j--) if (k[j] > k[j + 1]) k[j] = k[j + 1];
    k.forEach((v, j) => { $(`[data-k="${j}"]`, box).value = v; $(`[data-kv="${j}"]`, box).textContent = v + ' %'; $(`[data-kp="${j}"]`, box).textContent = `ab ${fmtPts(Math.ceil(max * v / 100 * 2) / 2)} P.`; });
    drawTables(); saveGrading();
  };
  $('#abi').onclick = () => { g.gkey = (pts ? M.POINTS_KEY : M.GRADE_KEY).slice(); drawKey(); drawTables(); saveGrading(); };
}
function drawTables() {
  const { esc, fmtPts } = X, { e, key, g } = S2, ALL = byWert(results()), RS = counted(ALL), pts = e.skala === 'punkte', nNicht = ALL.length - RS.length, pick = S2.pick; // Statistik nur über gewertete; pick: Auswahlmodus „nicht werten“
  // Verteilung
  const grades = pts ? Array.from({ length: 16 }, (_, i) => 15 - i) : [1, 2, 3, 4, 5, 6];
  const cnt = Object.fromEntries(grades.map(n => [n, RS.filter(x => x.note === n).length])), top = Math.max(1, ...Object.values(cnt));
  const avg = RS.length ? RS.reduce((s, x) => s + x.note, 0) / RS.length : 0;
  const col = n => pts ? (n >= 10 ? '#2f8a5b' : n >= 5 ? '#e8961e' : '#c0392b') : ({ 1: '#2f8a5b', 2: '#5aa66f', 3: '#a3b83b', 4: '#e8b21e', 5: '#e57a2b', 6: '#c0392b' })[n];
  $('#dist').innerHTML = `<div class="dist${pts ? ' pts' : ''}">${grades.map(n => `<div class="db"><span class="dc">${cnt[n] || ''}</span><i style="height:${Math.round(100 * cnt[n] / top)}%;background:${col(n)}"></i><span class="dl">${n}</span></div>`).join('')}</div>
    <p><b>Durchschnitt: ${RS.length ? avg.toFixed(2).replace('.', ',') : '–'}</b>${pts ? ' Punkte' : ''} · ${RS.length} Teilnehmer${pts ? '' : ` · Note 5 und 6: ${(cnt[5] || 0) + (cnt[6] || 0)}`}${nNicht ? ` · ${nNicht} nicht gewertet` : ''}</p>`;
  // Ergebnisse je Schüler
  const unread = new Set(S2.comments.filter(c => !+c.gelesen && c.who).map(c => c.who.id));
  $('#res').innerHTML = `<tr><th>Name</th><th>Punkte</th><th>%</th><th>${pts ? 'Punkte (0–15)' : 'Note'}</th><th></th></tr>` + ALL.map((x, j) => { const k = kiStats(x); return `${!pick && !x.counts && (j === 0 || ALL[j - 1].counts) ? `<tr class="wert-sep"><td colspan="5"><b>Nicht gewertet (${nNicht})</b> <span class="help">– zählen in keiner Statistik</span></td></tr>` : ''}<tr ${pick ? `data-pick="${x.p.id}"` : `data-person="${x.p.id}"`} style="cursor:pointer${x.counts || pick ? '' : ';opacity:.7'}"${k.diff ? ' class="ki-diff"' : ''}><td>${pick ? `<input type="checkbox" class="pick-ck"${pick.has(x.p.id) ? ' checked' : ''}${x.w?.s === 'taeusch' ? ' disabled title="Täuschungsversuch – im Schüler-Dialog ändern"' : ''}> ` : ''}<b>${esc(x.p.n)}</b>, ${esc(x.p.v)}${nameChips(x.p)}${wertChip(x, esc)}${k.html}${x.p.imported ? ' <span class="chip">Datei</span>' : ''}${x.p.fokus ? ` <span class="chip warn" title="hat den Browser verlassen">${x.p.fokus}× Fokus</span>` : ''}</td>
    <td>${fmtPts(x.R.total)} / ${fmtPts(x.R.max)}</td><td>${Math.round(x.R.pct)}</td><td class="note-c">${noteCell(x)}${x.w?.s === 'taeusch' ? '' : noteTrend(x)}</td><td>${x.R.pending ? `<span class="chip warn">${x.R.pending} offen</span>` : ''}${unread.has(x.p.id) ? ' <span class="chip bad">💬</span>' : ''}</td></tr>`; }).join('');
  const pb = $('#pickbar'), po = $('[data-pickon]');
  if (po) po.hidden = !!pick;
  if (pb) pb.innerHTML = pick ? `<div class="pick-bar"><b>${pick.size} ausgewählt</b> – werden nicht gewertet, alle anderen zählen.<input id="pickGrund" list="pickGr" value="${esc(S2.pickGrund ?? GRUENDE[0])}" placeholder="Grund" style="flex:1;min-width:12em"><datalist id="pickGr">${GRUENDE.map(r => `<option value="${esc(r)}">`).join('')}</datalist>
    <button class="btn" data-pickx>Abbrechen</button><button class="btn pri" data-pickgo>Übernehmen</button></div>` : '';
  $('#miss').innerHTML = S2.missing?.length ? `<div class="pt"><b>Laut Klassenliste ohne Abgabe (${S2.missing.length}):</b> ${S2.missing.map(r => `<button class="btn sm ghost" data-assign="${esc(rkey(r))}" title="Anmeldung zuordnen">${esc(r.n)}, ${esc(r.v)} ↔</button>`).join(' ')}<div class="help">Hat sich jemand mit einem stark abweichenden Namen angemeldet, tippe seinen Namen an und wähle die Anmeldung.</div></div>` : '';
  if (S2.removed?.length) $('#miss').insertAdjacentHTML('beforeend', `<div class="pt help">In der Live-Ansicht entfernt (zählen nicht): ${S2.removed.map(r => `${esc(r.n)}, ${esc(r.v)} <button class="btn sm" data-undel="${r.id}">↺ Zurückholen</button>`).join(' · ')}</div>`);
  // Aufgaben
  $('#tasks').innerHTML = `<tr><th>Aufgabe</th><th>Ø Punkte</th><th></th></tr>` + key.tasks.map((t, i) => {
    const its = RS.map(x => x.R.items[i]), drop = g.drop.includes(t.id), open = ALL.filter(x => x.R.items[i].open).length; // Ø nur über gewertete, offen über alle
    const avg = its.length ? its.reduce((s, x) => s + (x.pts || 0), 0) / its.length : 0;
    const free = t.type === 'essay' || (t.type === 'task' && !t.short) || (t.type === 'app' && S2.M.appMode(t) !== 'auto'), acc = t.type === 'gap' || (t.type === 'task' && t.short);
    return `<tr${drop ? ' style="opacity:.5"' : ''}><td><b>${i + 1}. ${esc(t.title)}</b>${t.adjusted ? ` <span class="chip warn" title="${esc((g.adjLog || []).filter(l => l.tid === t.id).map(l => new Date(l.at * 1000).toLocaleDateString('de-DE') + ': ' + l.txt).join('\n'))}">angepasst</span>` : ''} <span class="help">${({ quiz: 'Quiz', gap: 'Lückentext', match: 'Zuordnen', mark: 'Markieren', sort: 'Sortieren', order: t.words ? 'Satzpuzzle' : 'Reihenfolge', essay: 'Freitext', app: S2.M.appName(t.app) + (S2.M.appMode(t) === 'auto' ? ' · automatisch' : ' · du bewertest') })[t.type] || (t.short ? 'kurze Antwort' : 'freie Antwort')}</span></td>
      <td>${drop ? 'gestrichen' : `${fmtPts(Math.round(avg * 10) / 10)} / ${fmtPts(t.pts)}`}${open ? ` <span class="chip warn">${open} offen</span>` : ''}</td>
      <td class="act">${free ? `<button class="btn sm${open ? ' pri' : ''}" data-task="${t.id}">Bewerten</button> ` : ''}${acc ? `<button class="btn sm" data-acc="${t.id}">Antworten</button> ` : ''}<button class="btn sm" data-wert="${t.id}" title="Punkte, Teilpunkte, richtige Antwort, Erwartungshorizont oder Musterlösung nachträglich ändern">Wertung</button> <button class="btn sm ghost" data-drop="${t.id}">${drop ? 'wieder werten' : 'streichen'}</button></td></tr>`;
  }).join('');
}
/** einen Schüler bewerten: alle Aufgaben, Punkte überschreiben, Rückmeldung */
/** Schüler-Dialog: Schalter „Nur offene KI-Vorschläge“ – nur da, wenn KI-Vorschläge eingelesen sind; standardmäßig an */
let kiOnly = true;
const kiOpenAt = (x, t, i) => { const k = kiOf(x.p.id, t.id), it = x.R.items[i]; return !!k && !it.dropped && k.st === 'neu' && k.pts !== it.pts; };
let ROLL = null; // { tid, sol }: Schüler-Dialog ist hochgerollt, darunter die App-Lösung dieser Aufgabe
/** Eine automatisch geprüfte Stelle: ✓/✗, was gefragt war, die Antwort und bei Fehlern das Richtige; die Prüfung der App als Liste ihrer Prüfungen */
function partRow(t, p) {
  const esc = X.esc, w = p.w != null ? `<span class="tp-w">${String(+(p.got || 0).toFixed(2)).replace('.', ',')}/${String(+(p.w).toFixed(2)).replace('.', ',')} P.</span>` : '';
  if (/^Prüfung der App/.test(p.label)) {
    const m = String(p.given || '').match(/^(\d+)\s*%(?:\s*–\s*([\s\S]*))?$/), pct = m ? +m[1] : null, C = m?.[2] ? m[2].split(/\s+·\s+/).filter(Boolean) : [];
    return `<div class="tp-app"><div class="tp-apph">${ic('apps')} <span>Prüfung der App</span>${pct != null ? `<b class="tp-pct ${pct >= 100 ? 'ok' : pct > 0 ? 'mid' : 'no'}">${pct} %</b>` : `<span class="help">${esc(p.given || '')}</span>`}${w}</div>`
      + (C.length ? `<ul class="tp-checks">${C.map(c => { const ok = /^[✓✔]/.test(c); return `<li class="${ok ? 'ok' : 'no'}"><span class="tp-ic">${ok ? '✓' : '✗'}</span><span>${esc(c.replace(/^[✓✔✗✕×]\s*/, ''))}</span></li>`; }).join('')}</ul>` : '')
      + (t.pruefung ? `<details class="tp-crit"><summary>Prüfkriterien</summary><pre>${esc(t.pruefung)}</pre></details>` : '') + '</div>';
  }
  return `<div class="tp-row ${p.ok ? 'ok' : 'no'}"><span class="tp-ic">${p.ok ? '✓' : '✗'}</span><span class="tp-l">${esc(p.label)}</span><span class="tp-g">${ansTx(p.given || '–')}${p.ok || !p.expected ? '' : `<span class="tp-e">richtig: ${ansTx(p.expected)}</span>`}</span>${w}</div>`;
}
/** Rückfragen eines Kindes (Ergebnisseite) – zu einer Aufgabe (tid) bzw. ohne passende Aufgabe (tid = null) */
function cmtBox(pid, tid, tids) {
  const L = (S2.comments || []).filter(c => c.who?.id === pid && (tid ? c.task === tid : !tids?.has(c.task)));
  return L.map(c => `<div class="tp-cmt${+c.gelesen ? '' : ' new'}" id="cmt-${c.id}"><div class="tp-cmth">💬 <b>Rückfrage</b>${tid ? '' : c.title ? ` zu „${X.esc(c.title)}“` : ''}<span class="help">${new Date(c.created * 1000).toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' })}</span><span class="sp"></span>${+c.gelesen ? '<span class="help">gelesen</span>' : `<button class="btn sm" data-cread="${c.id}">✓ gelesen</button>`}</div><p>${X.esc(c.text)}</p></div>`).join('');
}
function personDialog(pid, rolled = null, { task = null } = {}) {
  const { esc, fmtPts } = X, { key, g } = S2, x = results().find(y => y.p.id === pid); if (!x) return;
  const hasKi = !!(g.ki && Object.keys(g.ki).length), only = hasKi && kiOnly;
  const shown = key.tasks.map((t, i) => ({ t, i })).filter(({ t, i }) => !only || kiOpenAt(x, t, i));
  const kiBar = hasKi ? `<div class="ki-toggle"><label class="switch"><input type="checkbox" data-kionly${only ? ' checked' : ''}><span></span></label><b>${KI} Nur offene KI-Vorschläge</b><span class="help">${only ? `${shown.length} von ${key.tasks.length} Aufgaben` : 'alle Aufgaben'}</span></div>`
    + (only && !shown.length ? `<div class="pt help">Bei ${esc(x.p.v)} gibt es keine offenen KI-Vorschläge mehr – Schalter aus, um alle Aufgaben zu sehen.</div>` : '') : '';
  const fbk = g.feedback[pid] || {};
  const top = x.p.rc ? `<div class="help">Ergebniscode <b>${esc(x.p.rc)}</b>${S2.e.status === 'veroeffentlicht' ? ` · <a href="${esc(resultLink(x.p.rc))}" target="_blank" rel="noopener">Ergebnisseite ansehen (Vorschau)</a>` : ' · die Ergebnisseite gibt es nach dem Veröffentlichen'}</div>` : '';
  const W = g.wert?.[pid] || {}, ws = W.s || '';
  const wertBox = `<div class="pt wert-box"><div class="bar" style="margin:0;flex-wrap:wrap;gap:8px"><b>Wertung</b><select data-wert><option value=""${ws ? '' : ' selected'}>gewertet</option><option value="nicht"${ws === 'nicht' ? ' selected' : ''}>nicht gewertet (fiktive Leistung)</option><option value="taeusch"${ws === 'taeusch' ? ' selected' : ''}>Täuschungsversuch (${S2.e.skala === 'punkte' ? '0 Punkte' : 'Note 6'})</option></select>
    <input data-wgrund list="wgr" placeholder="Grund (optional)" value="${esc(W.grund || '')}"${ws === 'nicht' ? '' : ' hidden'} style="flex:1;min-width:12em"><datalist id="wgr">${GRUENDE.map(r => `<option value="${esc(r)}">`).join('')}</datalist></div>
    <div class="help">Nicht gewertet: Antworten und Punkte bleiben, der Schüler sieht „nicht gewertet – fiktive Leistung“ und zählt in keiner Statistik (auch nicht im Kurs). Täuschungsversuch zählt normal.</div></div>`;
  const tids = new Set(key.tasks.map(t => t.id)), cmtTop = cmtBox(pid, null, tids);
  const d = X.dialog(`${esc(x.p.v)} ${esc(x.p.n)} · ${fmtPts(x.R.total)} / ${fmtPts(x.R.max)} P. · ${S2.e.skala === 'punkte' ? '' : 'Note '}${x.w?.s === 'nicht' ? `(${x.note}, fiktiv)` : x.note}${x.w ? '' : noteTrend(x)}`, top + cmtTop + kiBar + nameBox(x.p) + wertBox + shown.map(({ t, i }) => {
    const it = x.R.items[i], free = !it.auto, pc = it.dropped ? 0 : Math.max(0, Math.min(100, (it.pts ?? 0) / (t.pts || 1) * 100));
    const lab = (l, h) => h ? `<div class="tp-blk"><div class="tp-lab">${l}</div>${h}</div>` : '';
    const auto = it.parts.map(p => partRow(t, p)).join('') + (it.abzug ? `<div class="help">Abzug für falsche Markierungen: −${String(+(it.abzug).toFixed(2)).replace('.', ',')} P.</div>` : '');
    const open = free || it.text != null ? ansHtml(it, pid) : '';
    const erw = t.rubric?.length ? `<ul class="tp-rub">${t.rubric.map(r => `<li>${mathTx(r.t)} <span class="help">(${fmtPts(r.p)} P.)</span></li>`).join('')}</ul>` : '';
    return `<div class="pt tp" data-tcard="${esc(t.id)}"><div class="bar tp-head"><span class="tp-num">${i + 1}</span><b>${esc(t.title)}</b><span class="sp"></span>${it.dropped ? '<span class="chip">gestrichen</span>' : `<input type="number" min="0" max="${t.pts}" step="0.5" inputmode="decimal" data-pp="${t.id}" value="${it.pts ?? ''}" placeholder="?" style="width:5.5em"> / ${fmtPts(t.pts)} P.`}</div>
      ${it.dropped || it.pts == null ? '' : `<div class="tp-bar" aria-hidden="true"><i style="width:${pc}%"></i></div>`}
      ${cmtBox(pid, t.id)}${only ? kiBox(x.p, t, it) : ''}${it.answer ? lab('Antwort', `<div class="ans">${esc(it.answer)}</div>`) : ''}
      ${lab('Automatisch geprüft', auto)}
      ${open ? lab(it.type === 'app' ? 'Abgabe' : 'Antwort', open) : ''}${erw ? lab('Erwartungshorizont', erw) : ''}${(free || it.text != null) && t.solution ? solHtml(t) : ''}${appBtn(t, it, pid)}${paperBar(t, it, pid)}
      ${it.overridden ? '<div class="help">Punkte von dir geändert (automatisch wären es anders).</div>' : ''}${only ? '' : kiBox(x.p, t, it)}
      <textarea data-fb="${t.id}" rows="2" placeholder="Rückmeldung zu dieser Aufgabe (sieht der Schüler)">${esc(fbk[t.id] || '')}</textarea></div>`;
  }).join('') + (kiStats(x).open > 1 ? `<div class="btns"><button class="btn ki" data-kiall="${pid}">${KI} Alle ${kiStats(x).open} offenen KI-Vorschläge übernehmen</button></div>` : '')
    + `<div class="pt"><b>Gesamtfeedback</b><textarea data-gfb rows="4" placeholder="Rückmeldung zur ganzen Prüfung (sieht der Schüler auf seiner Ergebnisseite)">${esc(g.gfb?.[pid] || '')}</textarea></div>` + '<button class="btn pri" data-save>Speichern</button>', { wide: true, onClose: () => { if (navigating) return; closeAppsSilent(); unrollBody(); ROLL = null; } });
  let navigating = false;
  /* Hochrollen: Öffnet die Lehrkraft eine App-Lösung, schrumpft der Dialog auf seine Kopfzeile (Name, Punkte, Note, Vorheriger/Nächster)
     und eine Zeile mit den Punkten dieser Aufgabe; die App füllt den Rest. „Nächster“ zeigt dieselbe Aufgabe beim nächsten Kind. */
  const bd = d.el.parentElement, strip = document.createElement('div'); strip.className = 'pd-strip';
  const roll = (t, sol) => {
    ROLL = { tid: t.id, sol }; const i = key.tasks.indexOf(t), src = $(`[data-pp="${CSS.escape(t.id)}"]`, d.el);
    strip.innerHTML = `<b>${i + 1}. ${esc(t.title)}</b><span class="help">${sol ? 'Musterlösung in der App' : 'Lösung in der App'}</span><span class="sp"></span>${src ? `<label class="pd-pts"><input type="number" min="0" max="${t.pts}" step="0.5" inputmode="decimal" value="${esc(src.value)}" placeholder="${esc(src.placeholder || '?')}" aria-label="Punkte für diese Aufgabe"> / ${fmtPts(t.pts)} P.</label>` : ''}<button class="btn sm" data-unroll title="App schließen und alle Aufgaben zeigen">▾ Alle Aufgaben</button>`;
    const si = $('input', strip); if (si && src) si.oninput = () => { src.value = si.value; };
    bd.classList.add('pd-rolled'); document.body.classList.add('pd-rolled');
    requestAnimationFrame(() => document.body.style.setProperty('--pd-top', Math.round(bd.getBoundingClientRect().bottom) + 'px'));
  };
  const unrollBody = () => { document.body.classList.remove('pd-rolled'); document.body.style.removeProperty('--pd-top'); };
  const unroll = () => { const tid = ROLL?.tid; ROLL = null; bd.classList.remove('pd-rolled'); unrollBody();
    const el = tid && $(`[data-pp="${CSS.escape(tid)}"]`, d.el)?.closest('.pt'); if (el) setTimeout(() => el.scrollIntoView({ block: 'center' }), 30); };
  const reopen = () => { d.close(); personDialog(pid); };
  d.el.onchange = ev => { if (ev.target.matches('[data-kionly]')) { kiOnly = ev.target.checked; reopen(); return; }
    if (ev.target.matches('[data-wert]')) { $('[data-wgrund]', d.el).hidden = ev.target.value !== 'nicht'; return; }
    if (ev.target.matches('[data-paper]') && ev.target.files?.length) { const f = ev.target.files, tid = ev.target.dataset.paper; save();
      X.withBusy('Papierlösung wird gescannt …', async () => paperSet(pid, tid, await paperImage(f)))
        .then(() => { X.toast('✓ Papierlösung ergänzt – zum Korrigieren das Foto antippen'); d.close(); drawEval(); personDialog(pid); }, er => X.toast('⚠ ' + X.esc(er.message), 6000)); return; }
    nameAction(ev, x.p, reopen); };
  d.el.onclick = ev => {
    const cr = ev.target.closest('[data-cread]');
    if (cr) { const c = S2.comments.find(y => y.id === +cr.dataset.cread); X.api('comment_read', { id: S2.e.id, cid: c.id }).then(() => { c.gelesen = 1; const b = $(`#cmt-${c.id}`, d.el); b?.classList.remove('new'); cr.outerHTML = '<span class="help">gelesen</span>'; }, er => X.toast('⚠ ' + X.esc(er.message))); return; }
    if (ev.target.closest('[data-unroll]')) { closeAppsSilent(); unroll(); return; }
    if (appView(ev, x.p, (t, sol) => { roll(t, sol); return () => unroll(); })) return;
    const pd = ev.target.closest('[data-paperdel]');
    if (pd) { if (!confirm('Papierlösung entfernen? Die Aufgabe wird dann wieder nach der digitalen Antwort bewertet; Korrekturen am Foto gehen verloren.')) return; save();
      X.withBusy('wird entfernt …', () => paperSet(pid, pd.dataset.paperdel, null)).then(() => { d.close(); drawEval(); personDialog(pid); }, er => X.toast('⚠ ' + X.esc(er.message), 6000)); return; }
    if (hkAction(ev, () => { save(); d.close(); })) return;
    if (nameAction(ev, x.p, reopen)) return;
    if (kiAction(ev, reopen)) return;
    const nav = ev.target.closest('[data-pnav]');
    if (nav) { save(); navigating = true; d.close(); drawEval(); personDialog(+nav.dataset.pnav, ROLL); return; }
    if (!ev.target.closest('[data-save]')) return;
    save(); d.close(); drawEval();
  };
  // Vorheriger / nächster Schüler (Reihenfolge wie in der Ergebnisliste); beim Wechseln wird gespeichert
  const order = byWert(results()).map(y => y.p), pos = order.findIndex(p => p.id === pid), prev = order[pos - 1], next = order[pos + 1];
  const navEl = document.createElement('span'); navEl.className = 'pnav';
  navEl.innerHTML = `<button class="btn sm" data-pnav="${prev?.id ?? ''}"${prev ? ` title="${esc(prev.v)} ${esc(prev.n)}"` : ' disabled'}>‹ Vorheriger</button><span class="help">${pos + 1}/${order.length}</span><button class="btn sm" data-pnav="${next?.id ?? ''}"${next ? ` title="${esc(next.v)} ${esc(next.n)}"` : ' disabled'}>Nächster ›</button>`;
  const hdr = $('header', d.el); hdr.insertBefore(navEl, $('[data-close]', hdr)); hdr.after(strip);
  if (task) { const el = $(`[data-tcard="${CSS.escape(task)}"]`, d.el) || $('.tp-cmt', d.el); if (el) setTimeout(() => { el.scrollIntoView({ block: 'start', behavior: 'smooth' }); el.classList.add('tp-flash'); }, 60); }
  if (rolled) { const t = key.tasks.find(y => y.id === rolled.tid);
    if (t && (rolled.sol || appHas(t, x.p))) { roll(t, rolled.sol); openAppFor(t, x.p, rolled.sol, () => unroll()); }
    else { closeAppsSilent(); unrollBody(); ROLL = null; if (t) { X.toast(`${esc(x.p.v)} hat bei „${esc(t.title)}“ nichts in der App abgegeben.`, 4000); const el = $(`[data-pp="${CSS.escape(t.id)}"]`, d.el)?.closest('.pt'); if (el) setTimeout(() => el.scrollIntoView({ block: 'center' }), 30); } } }
  function save() {
    const man = g.manual[pid] = g.manual[pid] || {}, ov = g.override[pid] = g.override[pid] || {}, fb = g.feedback[pid] = { ...(g.feedback[pid] || {}) };
    for (const inp of $$('[data-pp]', d.el)) {
      const t = key.tasks.find(y => y.id === inp.dataset.pp), it = x.R.items[key.tasks.indexOf(t)], v = inp.value.trim();
      if (!it.auto) { if (v === '') delete man[t.id]; else man[t.id] = Math.min(t.pts, Math.max(0, +v.replace(',', '.'))); }
      else { const auto = S2.M.gradeExam(S2.key, x.p.ans, { accept: g.accept, drop: g.drop, appCheck: g.appcheck?.[x.p.id] }).items[key.tasks.indexOf(t)].pts; if (v === '' || +v === auto) delete ov[t.id]; else ov[t.id] = Math.min(t.pts, Math.max(0, +v.replace(',', '.'))); }
    }
    for (const ta of $$('[data-fb]', d.el)) { if (ta.value.trim()) fb[ta.dataset.fb] = ta.value.trim(); else delete fb[ta.dataset.fb]; } // ausgeblendete Aufgaben behalten ihre Rückmeldung
    const ws = $('[data-wert]', d.el).value, wg = $('[data-wgrund]', d.el).value.trim(); g.wert = g.wert || {}; // Wertung
    if (ws) g.wert[pid] = { s: ws, ...(ws === 'nicht' && wg ? { grund: wg } : {}) }; else delete g.wert[pid];
    const gf = $('[data-gfb]', d.el).value.trim(); g.gfb = g.gfb || {}; if (gf) g.gfb[pid] = gf; else delete g.gfb[pid]; // Gesamtfeedback
    saveGrading();
  }
}
/* ---------- Programmier-Aufgaben (JPad …): Code ansehen, in der App öffnen und ausführen ---------- */
/** Handschrift: Foto der Lösung (nur data:image), antippen = groß in neuem Fenster */
const imgKB = img => { const b = String(img).split(',')[1] || ''; return Math.max(1, Math.round((b.length * 3 / 4 - (b.endsWith('==') ? 2 : b.endsWith('=') ? 1 : 0)) / 1024)); };
const handHtml = (it, pid) => { // Foto (mit Korrektur-Anmerkungen); antippen öffnet den Korrekturdialog
  const img = it.img; if (!IMG_RE.test(img || '')) return '<div class="ans">– kein Foto abgegeben –</div>';
  const ann = S2.g.hk?.[pid]?.[it.id], has = ann && (ann.s?.length || ann.st?.length);
  return `<button type="button" class="hk-open" data-hk="${X.esc(it.id)}" data-pid="${pid}" title="Korrigieren">${annViewHtml(img, ann, S2.g.hkMode?.[it.id] || 'add', { link: false })}</button>
    <div class="help hand-kb">Foto · ${imgKB(img)} KB · ${has ? '✎ korrigiert · ' : ''}antippen zum Korrigieren · Punkte von Hand (nie KI)</div>`;
};
/** Klick auf ein Foto: Korrekturdialog; danach wieder die Schüleransicht (des zuletzt korrigierten Schülers) */
function hkAction(ev, before) {
  const b = ev.target.closest('[data-hk]'); if (!b) return false;
  before?.();
  openKorrektur({ X, S2, results, saveGrading, onClose: p => { drawEval(); personDialog(p); } }, +b.dataset.pid, b.dataset.hk);
  return true;
}
const IMG_RE = /^data:image\/(png|jpeg);base64,[A-Za-z0-9+/=]+$/;
/* ---------- Papierlösung ergänzen (Kind hat auf Papier weitergearbeitet): Foto(s) → Schwarz-Weiß-Scan → in die Abgabe (answers.__paper[Aufgabe]).
   Die Aufgabe zählt dann wie eine handschriftliche (pfsplit gradeExam): Korrektur mit dem Stift, Punkte von Hand, nie KI. Erst nach dem Ende der Prüfung. */
const PAPER_OK = () => ['beendet', 'veroeffentlicht'].includes(S2.e.status);
const paperBar = (t, it, pid) => !PAPER_OK() || it.dropped ? '' : `<div class="btns paper-bar"><label class="btn sm">${ic('camera')} ${it.paper ? 'Papierlösung ersetzen' : 'Papierlösung ergänzen'}<input type="file" accept="image/*" multiple hidden data-paper="${X.esc(t.id)}" data-pid="${pid}"></label>${it.paper ? `<button type="button" class="btn sm" data-paperdel="${X.esc(t.id)}" data-pid="${pid}">${ic('trash')} entfernen</button>` : ''}<span class="help">${it.paper ? 'Auf Papier ergänzt – zählt wie eine handschriftliche Lösung.' : 'Foto der Lösung auf Papier, bis zu 4 Seiten'}</span></div>${it.digital ? `<details class="help"><summary>Digitale Antwort (vorher)</summary><div class="ans">${X.esc(it.digital)}</div></details>` : ''}`;
/** bis zu 4 Fotos → Schwarz-Weiß-Scans, untereinander zu einem Bild */
async function paperImage(files) {
  const { scanPhoto } = await import('../vendor/pathfinder/core/pfscan.js');
  const pages = []; for (const f of [...files].slice(0, 4)) pages.push(await scanPhoto(f, { mode: 'bw', max: 1400 }));
  if (pages.length === 1) return pages[0].img;
  const W = Math.min(1400, Math.max(...pages.map(p => p.w))), gap = 28, hs = pages.map(p => Math.round(p.h * W / p.w)), H = hs.reduce((s, h) => s + h, 0) + gap * (pages.length - 1);
  const c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, W, H);
  let y = 0;
  for (let i = 0; i < pages.length; i++) {
    const im = await new Promise((ok, no) => { const x = new Image(); x.onload = () => ok(x); x.onerror = no; x.src = pages[i].img; });
    g.drawImage(im, 0, y, W, hs[i]); y += hs[i];
    if (i < pages.length - 1) { g.fillStyle = '#9a9a9a'; g.fillRect(0, y + gap / 2 - 1, W, 2); y += gap; }
  }
  return c.toDataURL('image/png');
}
/** Foto in die Abgabe schreiben (img) bzw. entfernen (null) – Abgabe neu verschlüsselt mit dem eigenen Schlüssel */
async function paperSet(pid, tid, img) {
  const raw = S2.raw.find(r => r.id === pid); if (!raw) throw new Error('Abgabe nicht gefunden');
  let obj = {}; if (raw.enc) { try { obj = await X.K.open(X.S.priv, raw.enc); } catch (er) { throw new Error('Die Abgabe ließ sich nicht öffnen.'); } }
  obj = obj && typeof obj === 'object' ? obj : {}; const a = obj.answers = obj.answers && typeof obj.answers === 'object' ? obj.answers : {};
  const had = !!a.__paper?.[tid], pp = { ...(a.__paper || {}) }; if (img) pp[tid] = img; else delete pp[tid];
  if (Object.keys(pp).length) a.__paper = pp; else delete a.__paper;
  const enc = await X.K.seal(X.S.keys.pub_key, obj);
  await X.api('exam_paper', { id: S2.e.id, pid, answers_enc: enc });
  raw.enc = enc; raw.ans = { ...raw.ans }; if (Object.keys(pp).length) raw.ans.__paper = pp; else delete raw.ans.__paper;
  if (S2.g.hk?.[pid]?.[tid]) delete S2.g.hk[pid][tid]; // alte Anmerkungen passen nicht zum neuen Foto
  if (!!img !== had) { if (S2.g.override?.[pid]) delete S2.g.override[pid][tid]; if (S2.g.manual?.[pid]) delete S2.g.manual[pid][tid]; } // Wechsel digital ↔ Papier: Punkte neu vergeben
  buildPeople(); saveGrading();
}
const ansHtml = (it, pid) => it.hand ? handHtml(it, pid) : `${it.type === 'app' ? (it.text ? codeAnswerHtml(it.text, S2.key.tasks.find(t => t.id === it.id)?.app) : '<div class="ans">– keine Abgabe –</div>') : `<div class="ans">${X.esc(it.text || '– keine Antwort –')}</div>`}${it.suggest != null && it.pts == null ? `<div class="help">Vorschlag nach den automatischen Prüfungen: ${X.fmtPts(it.suggest)} P.</div>` : ''}`;
const solHtml = t => t.hand ? solutionHtml(t.solution) : t.type === 'app' ? `<details class="help"><summary>Musterlösung</summary><div class="ans code hl">${highlight(t.solution, langOf(t.app))}</div></details>` : `<div class="help">Musterlösung: ${renderMath(solText(t.solution))}</div>`;
const appBtn = (t, it, pid) => t.type === 'papp' && (it.text || t.pruefung || t.loesung) ? `<div class="btns" style="margin:4px 0">${it.text ? `<button class="btn sm" data-appview="${X.esc(t.id)}" data-pid="${pid}">🧩 In der App ansehen</button>` : ''}${t.pruefung || t.loesung ? `<button class="btn sm" data-appview="${X.esc(t.id)}" data-pid="${pid}" data-sol="1">✓ Musterlösung in der App</button>` : ''}</div>` : t.type === 'app' && it.files?.length ? `<div class="btns" style="margin:4px 0"><button class="btn sm" data-appview="${X.esc(t.id)}" data-pid="${pid}">▶ In ${X.esc(S2.M.appName(t.app))} öffnen und ausführen</button></div>` : '';
let APPM = null;
/** Klick auf „In JPad öffnen“: Stand des Schülers nur ansehen (Änderungen gehen nicht zurück) */
function appView(ev, p, onOpen) {
  const b = ev.target.closest('[data-appview]'); if (!b) return false;
  const t = S2.key.tasks.find(x => x.id === b.dataset.appview), who = p || S2.people.find(x => x.id === +b.dataset.pid);
  const onClose = onOpen?.(t, !!b.dataset.sol); // Schüler-Dialog: rollt sich hoch und bekommt Bescheid, wenn die App zugeht
  openAppFor(t, who, !!b.dataset.sol, onClose);
  return true;
}
/** App-Lösung (bzw. Musterlösung) einer Aufgabe öffnen; onClose: nur wenn die Lehrkraft die App schließt */
function openAppFor(t, who, sol, onClose) {
  const a = who?.ans?.[t.id];
  if (t.type === 'papp') { pappView(t, who, a, sol, onClose); return; }
  (async () => {
    APPM = APPM || await import('../vendor/pathfinder/core/pfapp.js');
    let apps = {}; try { apps = (await X.api('cfg')).apps || {}; } catch (er) { }
    APPM.openApp({ app: t.app, url: apps[t.app], task: 'ansicht-' + t.id, title: `${t.title} · ${who.v} ${who.n}`, files: a?.files || [], readonly: true, closeLabel: 'Schließen', onClose });
  })().catch(er => X.toast('⚠ ' + X.esc(er.message)));
}
/** hat das Kind bei dieser App-Aufgabe etwas abgegeben? */
const appHas = (t, who) => { const a = who?.ans?.[t.id]; return t.type === 'papp' ? a?.state != null : !!a?.files?.length; };
/** offene App-Ansicht schließen, ohne den Schüler-Dialog zu benachrichtigen (z. B. beim Wechsel zum nächsten Schüler) */
function closeAppsSilent() { PAPP_CUR?.close(true); APPM?.closeApp?.(true); }
let PAPP_CUR = null;
/** Stand eines Schülers in der probe-App ansehen (schreibgeschützt, Prüfungsmodus) */
async function pappView(t, who, a, sol0 = false, onClose) {
  PAPP_CUR?.close(true);
  const P = S2.key.papps?.[t.app]; if (!P?.html) { X.toast('Die App ist in dieser Prüfung nicht gespeichert.'); return; }
  const PM = await import('../vendor/pathfinder/core/pfpapp.js'), w = document.createElement('div'); w.className = 'papp-author';
  const c = S2.g.appcheck?.[who.id]?.[t.id], canSol = !!(t.pruefung || t.loesung), hasAns = a?.state != null; let sol = sol0 || !hasAns;
  w.innerHTML = `<div class="pa-bar"><b>${X.esc(P.icon || '🧩')} ${X.esc(t.title)} · <span data-who></span></b><span class="help" data-info></span><span class="sp"></span>${canSol && hasAns ? '<button class="btn sm" data-tog></button>' : ''}<button class="btn sm pri" data-x>Schließen</button></div><div class="pa-split"><div class="pa-app" style="flex:1"></div></div>`;
  document.body.appendChild(w); document.body.style.overflow = 'hidden';
  // Stand des Schülers bzw. Musterlösung (Lösungsansicht der App, nur bei der Lehrkraft) – Umschalten baut die App neu auf
  let A = null;
  const show = () => {
    A?.destroy(); $('.pa-app', w).innerHTML = '';
    $('[data-who]', w).textContent = sol ? 'Musterlösung' : `${who.v} ${who.n}`;
    $('[data-info]', w).innerHTML = sol ? 'nur ansehen' : c ? `Prüfung der App: ${Math.round(c.score * 100)} %${c.note ? ' – ' + X.esc(c.note) : ''}` : 'nur ansehen';
    const tg = $('[data-tog]', w); if (tg) tg.textContent = sol ? `🧩 Stand von ${who.v}` : '✓ Musterlösung in der App';
    A = PM.mountApp($('.pa-app', w), { html: P.html, state: sol ? null : a?.state ?? null, readonly: true, exam: true,
      onReady: () => { if (sol) setTimeout(() => PM.showLoesung(A, { id: t.id, title: t.title, vorlage: t.vorlage || '', pruefung: t.pruefung || '', loesung: t.loesung || '' }, m => X.toast(X.esc(m), 6000)), 60); } });
  };
  show();
  const me = { close: silent => { A?.destroy(); w.remove(); document.body.style.overflow = ''; if (PAPP_CUR === me) PAPP_CUR = null; if (!silent) onClose?.(); } }; PAPP_CUR = me;
  w.onclick = ev => { if (ev.target.closest('[data-tog]')) { sol = !sol; show(); return; } if (ev.target.closest('[data-x]')) me.close(); };
}
/** eine Freitext-Aufgabe für alle bewerten */
function essayDialog(tid) {
  const { esc, fmtPts } = X, { key, g } = S2, i = key.tasks.findIndex(t => t.id === tid), t = key.tasks[i], RS = results();
  const d = X.dialog(`${esc(t.title)} – für alle bewerten`, `${t.rubric?.length ? `<div class="help"><b>Erwartungshorizont:</b> ${t.rubric.map(r => `${mathTx(r.t)} (${fmtPts(r.p)} P.)`).join(' · ')}</div>` : ''}${t.solution ? solHtml(t) : ''}
    ${RS.map(x => { const it = x.R.items[i]; return `<div class="pt"><div class="bar" style="margin:0"><b>${esc(x.p.n)}, ${esc(x.p.v)}</b><span class="sp"></span><input type="number" min="0" max="${t.pts}" step="0.5" inputmode="decimal" data-ep="${x.p.id}" value="${it.pts ?? ''}" placeholder="?" style="width:5.5em"> / ${fmtPts(t.pts)} P.</div>${it.parts.map(p => `<div class="ex-part ${p.ok ? 'ok' : 'no'}">${p.ok ? '✓' : '✗'} ${esc(p.label)} → ${esc(p.given || '–')}</div>`).join('')}${ansHtml(it, x.p.id)}${appBtn(t, it, x.p.id)}${kiBox(x.p, t, it)}<textarea data-ef="${x.p.id}" rows="1" placeholder="Rückmeldung (optional)">${esc(g.feedback[x.p.id]?.[t.id] || '')}</textarea></div>`; }).join('')}
    <button class="btn pri" data-save>Speichern</button>`, { wide: true });
  d.el.onclick = ev => {
    if (appView(ev, null)) return;
    if (hkAction(ev, () => d.close())) return;
    if (kiAction(ev, () => { d.close(); essayDialog(tid); })) return;
    if (!ev.target.closest('[data-save]')) return;
    for (const inp of $$('[data-ep]', d.el)) { const pid = +inp.dataset.ep, m = g.manual[pid] = g.manual[pid] || {}; if (inp.value.trim() === '') delete m[t.id]; else m[t.id] = Math.min(t.pts, Math.max(0, +inp.value.replace(',', '.'))); }
    for (const ta of $$('[data-ef]', d.el)) { const pid = +ta.dataset.ef, f = g.feedback[pid] = g.feedback[pid] || {}; if (ta.value.trim()) f[t.id] = ta.value.trim(); else delete f[t.id]; }
    saveGrading(); d.close(); drawEval();
  };
}
/** Lückentext / kurze Antwort: falsche Antworten zusätzlich als richtig akzeptieren (gilt für alle) */
/** Wertung einer Aufgabe nachträglich anpassen (auch nach der Freigabe, dann neu veröffentlichen): Punkte, Teilpunkte, richtige Antwort,
    Erwartungshorizont, Musterlösung – als g.adj (anpassung.js), der Schlüssel der Prüfung bleibt; jede Änderung steht in g.adjLog */
function wertDialog(tid) {
  const { esc, fmtPts } = X, { g, e } = S2, t0 = S2.key0.tasks.find(x => x.id === tid), t = S2.key.tasks.find(x => x.id === tid); if (!t0 || !t) return;
  const strip = s => String(s || '').replace(/<[^>]*>/g, '').trim(), P = tpParts(t0, strip), pub = e.status === 'veroeffentlicht';
  const W = P.length ? S2.M.tpResolve(t.tp, P.length, t.pts) : [];
  const kiN = S2.people.filter(p => g.ki?.[p.id]?.[tid]).length, kiOk = S2.people.filter(p => g.ki?.[p.id]?.[tid]?.st === 'ok').length;
  const handN = S2.people.filter(p => g.override?.[p.id]?.[tid] != null || (g.manual?.[p.id]?.[tid] != null && S2.M.TP_TYPES.has(t.type))).length;
  const manN = S2.people.filter(p => g.manual?.[p.id]?.[tid] != null).length;
  const hasRub = (t.rubric || []).length || t.type === 'essay' || (t.type === 'task' && !t.short), hasSol = t.solution != null && (t.type === 'essay' || t.type === 'task' || t.type === 'app' || t.type === 'papp');
  const warn = [pub ? '<b>Schon veröffentlicht:</b> Nach dem Speichern musst du „Neu veröffentlichen“ – vorher sehen die Kinder die alte Wertung.' : '',
    kiN ? `<b>KI-Bewertungen:</b> ${kiN} KI-Vorschl${kiN === 1 ? 'ag' : 'äge'} zu dieser Aufgabe (${kiOk} übernommen) beruh${kiN === 1 ? 't' : 'en'} auf der bisherigen Wertung. Übernommene Punkte bleiben stehen – prüfe sie danach.` : '',
    manN || handN ? `<b>Von Hand vergeben:</b> Bei ${Math.max(manN, handN)} Kind${Math.max(manN, handN) === 1 ? '' : 'ern'} stehen Punkte von dir. Sie bleiben (höchstens die neue Punktzahl), außer du setzt sie unten zurück.` : ''].filter(Boolean);
  const ansHtml = t.type === 'gap' ? `<div class="wd-sec"><b>Richtige Antworten</b> <span class="help">mehrere mit | trennen</span>${t.gaps.map((alts, i) => `<label class="wd-row"><span>${t.lab ? 'Feld' : 'Lücke'} ${i + 1}</span><input type="text" data-gap="${i}" value="${esc(alts.join('|'))}"></label>`).join('')}</div>`
    : t.type === 'task' && t.short ? `<div class="wd-sec"><label class="wd-row"><span>Richtige Antwort</span><input type="text" data-ans value="${esc(t.answer)}"></label><p class="help">mehrere mit | trennen</p></div>`
    : t.type === 'quiz' ? `<div class="wd-sec"><b>Richtige Antworten</b>${t.qs.map((q, qi) => `<div class="wd-q"><div class="help">${esc(strip(q.q) || 'Frage ' + (qi + 1))}</div>${q.opts.map(o => `<label class="ck"><input type="checkbox" data-ok="${qi}" value="${esc(o.k)}"${q.ok.includes(o.k) ? ' checked' : ''}> ${esc(strip(o.t))}</label>`).join('')}</div>`).join('')}</div>` : '';
  const rubRow = r => `<div class="wd-rub"><input type="text" data-rt value="${esc(r.t)}" placeholder="Kriterium"><input data-rp type="number" min="0" step="0.5" value="${r.p}" style="width:5em"><button type="button" class="btn sm ghost" data-rdel aria-label="Kriterium löschen">✕</button></div>`;
  const html = `${warn.length ? `<div class="wd-warn">${warn.map(w => `<p>${ic('info')} <span>${w}</span></p>`).join('')}</div>` : ''}
    <div class="wd-sec"><label class="wd-row"><span><b>Punkte der Aufgabe</b></span><input id="wdPts" type="number" min="0" step="0.5" value="${t.pts}" style="width:6em"></label>${t.pts !== t0.pts ? `<p class="help">ursprünglich ${fmtPts(t0.pts)} P.</p>` : ''}</div>
    ${P.length ? `<div class="wd-sec"><b>Teilpunkte</b> <span class="help" id="wdSum"></span><button type="button" class="btn sm" data-even>gleichmäßig verteilen</button>${P.map((l, i) => `<label class="wd-row"><span>${esc(l)}</span><input data-tp="${i}" type="number" min="0" step="0.5" value="${Math.round(W[i] * 100) / 100}" style="width:6em"></label>`).join('')}</div>` : ''}
    ${ansHtml}
    ${hasRub ? `<div class="wd-sec"><b>Erwartungshorizont</b> <span class="help" id="wdRsum"></span><div id="wdRub">${(t.rubric || []).map(rubRow).join('')}</div><button type="button" class="btn sm" data-radd>+ Kriterium</button></div>` : ''}
    ${hasSol ? `<div class="wd-sec"><b>Musterlösung</b><textarea id="wdSol" rows="4">${esc(t.solution || '')}</textarea></div>` : ''}
    ${manN || handN ? `<label class="ck"><input type="checkbox" id="wdReset"> Von Hand vergebene Punkte dieser Aufgabe zurücksetzen (${Math.max(manN, handN)} Kind${Math.max(manN, handN) === 1 ? '' : 'er'})</label>` : ''}
    <div class="wd-prev" id="wdPrev"></div>
    <div class="btns">${t.adjusted ? '<button class="btn" data-orig>Wie geschrieben</button>' : ''}<span class="sp"></span><button class="btn" data-x>Abbrechen</button><button class="btn pri" data-save>Speichern</button></div>`;
  const d = X.dialog(`Wertung anpassen – ${esc(t.title)}`, html, { wide: true });
  const read = () => { // Eingaben → Anpassung (nur was vom Original abweicht)
    const a = {}, pts = Math.max(0, Math.round((+$('#wdPts', d.el).value || 0) * 2) / 2);
    if (pts !== t0.pts) a.pts = pts;
    if (P.length) { const tp = $$('[data-tp]', d.el).map(i => Math.max(0, +i.value || 0)), W0 = S2.M.tpResolve(t0.tp, P.length, t0.pts); if (tp.some((v, i) => Math.abs(v - W0[i]) > 1e-9) || a.pts != null) a.tp = tp; }
    if (t.type === 'gap') { const G = $$('[data-gap]', d.el).map(i => i.value.split('|').map(x => x.trim()).filter(Boolean)); if (G.some((v, i) => v.length && v.join('|') !== t0.gaps[i].join('|'))) a.gaps = G; }
    if (t.type === 'task' && t.short) { const v = $('[data-ans]', d.el).value.trim(); if (v && v !== t0.answer) a.answer = v; }
    if (t.type === 'quiz') { const ok = {}; t.qs.forEach((q, qi) => { ok[qi] = $$(`[data-ok="${qi}"]`, d.el).filter(c => c.checked).map(c => c.value); }); if (t0.qs.some((q, qi) => ok[qi].length && ok[qi].slice().sort().join() !== q.ok.slice().sort().join())) a.ok = ok; }
    if (hasRub) { const R = $$('.wd-rub', d.el).map(r => ({ t: $('[data-rt]', r).value.trim(), p: Math.max(0, +$('[data-rp]', r).value || 0) })).filter(r => r.t); if (JSON.stringify(R) !== JSON.stringify((t0.rubric || []).map(r => ({ t: r.t, p: r.p })))) a.rubric = R; }
    if (hasSol) { const v = $('#wdSol', d.el).value; if (v !== (t0.solution || '')) a.solution = v; }
    return a;
  };
  const sim = a => { const prevKey = S2.key, prevG = S2.g; try { // wie sähe die Auswertung mit dieser Anpassung aus?
    const g2 = { ...g, adj: { ...(g.adj || {}) } }; if (Object.keys(a).length) g2.adj[tid] = a; else delete g2.adj[tid];
    if ($('#wdReset', d.el)?.checked) { g2.manual = Object.fromEntries(Object.entries(g.manual || {}).map(([k, v]) => [k, Object.fromEntries(Object.entries(v || {}).filter(([x]) => x !== tid))])); g2.override = Object.fromEntries(Object.entries(g.override || {}).map(([k, v]) => [k, Object.fromEntries(Object.entries(v || {}).filter(([x]) => x !== tid))])); }
    S2.g = g2; S2.key = keyMitAnpassung(S2.key0, g2); return { RS: results(), g2 }; } finally { S2.key = prevKey; S2.g = prevG; } };
  const upd = () => {
    const pts = +$('#wdPts', d.el).value || 0;
    if (P.length) { const s = $$('[data-tp]', d.el).reduce((x, i) => x + (+i.value || 0), 0), ok = Math.abs(s - pts) < 1e-9; $('#wdSum', d.el).innerHTML = `Summe ${fmtPts(s)} / ${fmtPts(pts)} P.${ok ? '' : ' <b class="bad-t">– passt nicht</b>'}`; }
    if (hasRub) { const s = $$('[data-rp]', d.el).reduce((x, i) => x + (+i.value || 0), 0); $('#wdRsum', d.el).textContent = `Summe ${fmtPts(s)} P.`; }
    const now = results(), { RS } = sim(read()), by = new Map(now.map(x => [x.p.id, x]));
    let up = 0, down = 0, nc = 0; for (const x of RS) { const o = by.get(x.p.id); if (!o) continue; if (x.R.total > o.R.total) up++; else if (x.R.total < o.R.total) down++; if (x.note !== o.note) nc++; }
    $('#wdPrev', d.el).innerHTML = up || down || nc ? `<b>Vorschau:</b> ${up} Kind${up === 1 ? '' : 'er'} mehr Punkte, ${down} weniger · Note ändert sich bei ${nc}` : '<span class="help">Vorschau: an Punkten und Noten ändert sich nichts.</span>';
  };
  d.el.addEventListener('input', ev => { // neue Punktzahl: Teilpunkte im gleichen Verhältnis mitziehen (halbe Punkte, Rest auf den letzten Teil)
    if (ev.target.id === 'wdPts' && P.length) { const I = $$('[data-tp]', d.el), old = I.reduce((x, i) => x + (+i.value || 0), 0), pts = Math.max(0, +ev.target.value || 0);
      if (old > 0) { let rest = pts; I.forEach((i, k) => { const v = k === I.length - 1 ? Math.max(0, rest) : Math.round((+i.value || 0) / old * pts * 2) / 2; i.value = v; rest -= v; }); } }
    upd(); });
  d.el.addEventListener('change', () => upd());
  d.el.onclick = ev => {
    if (ev.target.closest('[data-x]')) return d.close();
    if (ev.target.closest('[data-even]')) { const pts = +$('#wdPts', d.el).value || 0, H = S2.M.tpHalves ? S2.M.tpHalves(pts, P.length) : P.map(() => pts / P.length); $$('[data-tp]', d.el).forEach((i, k) => { i.value = H[k]; }); return upd(); }
    if (ev.target.closest('[data-radd]')) { $('#wdRub', d.el).insertAdjacentHTML('beforeend', rubRow({ t: '', p: 1 })); return upd(); }
    const rd = ev.target.closest('[data-rdel]'); if (rd) { rd.closest('.wd-rub').remove(); return upd(); }
    const orig = !!ev.target.closest('[data-orig]'); if (!orig && !ev.target.closest('[data-save]')) return;
    const a = orig ? {} : read();
    if (!orig && P.length) { const s = (a.tp || $$('[data-tp]', d.el).map(i => +i.value || 0)).reduce((x, v) => x + v, 0), pts = a.pts ?? t0.pts; if (Math.abs(s - pts) > 1e-9) return X.toast(`⚠ Die Teilpunkte ergeben ${fmtPts(s)} P., die Aufgabe hat ${fmtPts(pts)} P.`, 5000); }
    const { g2 } = sim(a), txt = orig ? 'wieder wie geschrieben' : [a.pts != null ? `${fmtPts(t0.pts)} → ${fmtPts(a.pts)} P.` : '', a.tp ? `Teilpunkte ${a.tp.map(fmtPts).join(' / ')}` : '', a.gaps || a.answer || a.ok ? 'richtige Antwort geändert' : '', a.rubric ? 'Erwartungshorizont geändert' : '', a.solution != null ? 'Musterlösung geändert' : '', $('#wdReset', d.el)?.checked ? 'Handpunkte zurückgesetzt' : ''].filter(Boolean).join(', ');
    if (!orig && !txt) return d.close();
    g.adj = g2.adj; g.manual = g2.manual; g.override = g2.override; if (!Object.keys(g.adj).length) delete g.adj;
    (g.adjLog = g.adjLog || []).push({ at: Math.floor(Date.now() / 1000), tid, txt });
    if (pub) g.adjPub = true;
    S2.key = keyMitAnpassung(S2.key0, g); saveGrading(); d.close(); drawEval();
    X.toast(pub ? '✓ Wertung angepasst – jetzt „Neu veröffentlichen“' : '✓ Wertung angepasst – die Auswertung ist neu berechnet', 5000);
  };
  upd();
}
function acceptDialog(tid) {
  const { esc } = X, { key, g, people } = S2, t = key.tasks.find(x => x.id === tid);
  const slots = t.type === 'gap' ? t.gaps.map((alts, i) => ({ i, label: `Lücke ${i + 1}`, exp: alts.join(' oder ') })) : [{ i: 0, label: 'Antwort', exp: String(t.answer).split('|').join(' oder ') }];
  const acc = g.accept[tid] = g.accept[tid] || {};
  const html = slots.map(s => {
    const okGap = (i, v) => v != null && String(v).trim() !== '' && (t.bank ? t.gaps[i].some(x => S2.M.normAns(x) === S2.M.normAns(v)) : S2.M.isAnswer(t.gaps[i].join('|'), v));
    const given = {}; for (const p of people) {
      const a = p.ans?.[tid], v = t.type === 'gap' ? a?.[s.i] : a; if (v == null || String(v).trim() === '') continue;
      if (t.type === 'gap' ? (S2.M.gapOks ? S2.M.gapOks(t.html, t.gaps.length, a, okGap)[s.i] : okGap(s.i, v)) : S2.M.isAnswer(t.answer, v)) continue; // richtig (auch „9 = 3x“ statt „3x = 9“)
      const k = String(v).trim(); given[k] = (given[k] || 0) + 1;
    }
    const wrong = Object.entries(given);
    return `<div class="pt"><b>${esc(s.label)}</b> <span class="help">richtig: ${esc(s.exp)}</span>${wrong.length ? wrong.map(([v, n]) => `<label class="ck"><input type="checkbox" data-a="${s.i}" value="${esc(v)}"${(acc[s.i] || []).includes(v) ? ' checked' : ''}>„${esc(v)}“ <span class="help">${n}×</span></label>`).join('') : '<div class="help">keine abweichenden Antworten</div>'}</div>`;
  }).join('');
  const d = X.dialog(`${esc(t.title)} – Antworten`, `<p class="help">Angekreuzte Antworten gelten für alle Schüler als richtig.</p>${html}<button class="btn pri" data-save>Speichern</button>`, { wide: true });
  d.el.onclick = ev => {
    if (!ev.target.closest('[data-save]')) return;
    const n = {}; for (const c of $$('[data-a]', d.el)) if (c.checked) (n[c.dataset.a] = n[c.dataset.a] || []).push(c.value);
    g.accept[tid] = n; saveGrading(); d.close(); drawEval();
  };
}
/** KI-Symbol (Funkelsterne) wie in pathfinder */
const KI = '<svg class="ki-ico" viewBox="0 0 24 24" width="1.1em" height="1.1em" aria-hidden="true"><path fill="currentColor" d="M10 2.5l1.7 5.3a3 3 0 0 0 1.9 1.9L19 11.5l-5.4 1.8a3 3 0 0 0-1.9 1.9L10 20.5l-1.7-5.3a3 3 0 0 0-1.9-1.9L1 11.5l5.4-1.8a3 3 0 0 0 1.9-1.9z"/><path fill="currentColor" d="M19 1.5l.8 2.2a1.4 1.4 0 0 0 .8.8l2.2.8-2.2.8a1.4 1.4 0 0 0-.8.8l-.8 2.2-.8-2.2a1.4 1.4 0 0 0-.8-.8l-2.2-.8 2.2-.8a1.4 1.4 0 0 0 .8-.8z"/></svg>';
/* ---------- KI-gestützte Korrektur (app/ki.js): Export ohne Namen, Vorschläge einlesen, je Aufgabe übernehmen oder ablehnen ---------- */
const kiOf = (pid, tid) => S2.key.tasks.find(t => t.id === tid)?.hand || S2.people.find(p => p.id === pid)?.ans?.__paper?.[tid] ? null : S2.g.ki?.[pid]?.[tid] || null; // Handschrift und Papierlösungen: nie KI-Vorschläge
/** offen = noch nicht entschieden und anders als die jetzige Bewertung; diff = davon weicht von bereits vergebenen Punkten ab */
function kiStats(x) {
  let open = 0, diff = 0, any = 0;
  S2.key.tasks.forEach((t, i) => {
    const k = kiOf(x.p.id, t.id), it = x.R.items[i]; if (!k || it.dropped) return; any++;
    if (k.st === 'neu' && k.pts !== it.pts) { open++; if (it.pts != null) diff++; }
  });
  const html = !any ? '' : open ? ` <span class="chip ki" title="KI-Vorschläge, die du noch nicht übernommen oder abgelehnt hast">${KI} KI: ${diff ? `${diff} abweichend` : `${open} Vorschlag${open > 1 ? 'e' : ''}`}${diff && open > diff ? ` · ${open - diff} offen` : ''}</span>` : ` <span class="chip ki soft" title="KI-Vorschläge stimmen mit deiner Bewertung überein oder sind entschieden">${KI} KI ✓</span>`;
  return { open, diff, any, html };
}
function kiSummary() {
  if (!S2.g.ki || !Object.keys(S2.g.ki).length) return '';
  const RS = results(), st = RS.map(kiStats), diffP = st.filter(k => k.diff).length, open = st.reduce((s, k) => s + k.open, 0);
  return `<span class="chip ki">${KI} ${open ? `${open} ${open === 1 ? 'offener Vorschlag' : 'offene Vorschläge'} · ${diffP} Schüler mit abweichender Bewertung` : 'alle KI-Vorschläge entschieden'}</span>`;
}
function kiBox(p, t, it) {
  const k = kiOf(p.id, t.id); if (!k || it.dropped) return '';
  const { esc, fmtPts } = X, same = k.pts === it.pts, ref = `${p.id}|${esc(t.id)}`;
  const head = `<b>${KI} KI-Vorschlag: ${fmtPts(k.pts)} / ${fmtPts(t.pts)} P.</b> <span class="help">${it.pts == null ? '(noch nicht bewertet)' : same ? '– stimmt mit der Bewertung überein' : `(jetzt ${fmtPts(it.pts)} P.)`}</span>`;
  const why = k.why ? `<div class="ki-why">${esc(k.why)}</div>` : '';
  if (k.st === 'ok' || k.st === 'nein' || same) return `<div class="ki-box soft">${head} ${k.st === 'ok' ? '<span class="chip ki soft">übernommen</span>' : k.st === 'nein' ? '<span class="chip">abgelehnt</span>' : ''}${why}${k.st !== 'neu' ? `<button class="btn sm ghost" data-kireset="${ref}">Entscheidung zurücknehmen</button>` : ''}</div>`;
  return `<div class="ki-box">${head}${why}<div class="btns" style="margin:6px 0 0"><button class="btn sm ki" data-kiok="${ref}">✓ Übernehmen</button><button class="btn sm" data-kino="${ref}">✗ Ablehnen</button></div></div>`;
}
/** Punkte eines Vorschlags eintragen: automatisch bewertete Aufgaben als Neubewertung, sonst als Punkte der Lehrkraft */
function kiTake(pid, tid) {
  const { key, g, M } = S2, k = kiOf(pid, tid), p = S2.people.find(x => x.id === pid), i = key.tasks.findIndex(t => t.id === tid);
  if (!k || !p || i < 0) return;
  const it = M.gradeExam(key, p.ans, { accept: g.accept, drop: g.drop, manual: g.manual[pid], appCheck: g.appcheck?.[pid] }).items[i];
  if (it.auto) { const ov = g.override[pid] = g.override[pid] || {}; if (k.pts === it.pts) delete ov[tid]; else ov[tid] = k.pts; }
  else { (g.manual[pid] = g.manual[pid] || {})[tid] = k.pts; if (g.override[pid]) delete g.override[pid][tid]; }
  k.st = 'ok';
  // Begründung der KI wird Rückmeldung an den Schüler (sonst weiß er nicht, warum ein Punkt fehlt); eigene Rückmeldung bleibt davor stehen
  const why = String(k.why || '').trim();
  if (why) { const fb = g.feedback[pid] = g.feedback[pid] || {}, cur = String(fb[tid] || '').trim(); if (!cur.includes(why)) fb[tid] = cur ? cur + '\n' + why : why; }
}
/** Entscheidung zurücknehmen: die übernommene KI-Begründung wieder aus der Rückmeldung nehmen (Ergänzungen der Lehrkraft bleiben) */
function kiUndoFb(pid, tid, k) {
  const why = String(k?.why || '').trim(), fb = S2.g.feedback[pid]; if (!why || !fb?.[tid]) return;
  const rest = String(fb[tid]).replace(why, '').replace(/\n{2,}/g, '\n').trim(); if (rest) fb[tid] = rest; else delete fb[tid];
}
/** noch nicht gespeicherte Rückmeldungen aus dem offenen Dialog übernehmen, bevor er neu aufgebaut wird */
function syncFb(dl, pid, tid) {
  if (!dl) return; const set = (p, t, v) => { const f = S2.g.feedback[p] = S2.g.feedback[p] || {}; v = v.trim(); if (v) f[t] = v; else delete f[t]; };
  for (const ta of dl.querySelectorAll('[data-fb]')) set(pid, ta.dataset.fb, ta.value);
  if (tid) for (const ta of dl.querySelectorAll('[data-ef]')) set(+ta.dataset.ef, tid, ta.value);
}
function kiAction(ev, reopen) {
  const b = ev.target.closest?.('[data-kiok],[data-kino],[data-kireset],[data-kiall]'); if (!b) return false;
  const [pid, tid] = (b.dataset.kiok || b.dataset.kino || b.dataset.kireset || '').split('|');
  syncFb(b.closest('.dlg'), +(pid || b.dataset.kiall), tid);
  if (b.dataset.kiok) kiTake(+pid, tid);
  if (b.dataset.kino) { const k = kiOf(+pid, tid); if (k) k.st = 'nein'; }
  if (b.dataset.kireset) { const k = kiOf(+pid, tid); if (k) { if (k.st === 'ok') kiUndoFb(+pid, tid, k); k.st = 'neu'; } }
  if (b.dataset.kiall) { const x = results().find(y => y.p.id === +b.dataset.kiall); S2.key.tasks.forEach((t, i) => { const k = kiOf(x.p.id, t.id); if (k && k.st === 'neu' && k.pts !== x.R.items[i].pts && !x.R.items[i].dropped) kiTake(x.p.id, t.id); }); }
  saveGrading(); drawEval(); reopen(); return true;
}
/** Export für die KI: zuerst die Aufgaben wählen (gemerkt in g.kiSel), dann nur diese samt Musterlösung exportieren */
/**
 * Was die KI sinnvoll prüfen kann: 'rec' empfohlen (offen oder getippt – Freitext, Programmieren, kurze Antwort, Lückentext ohne
 * Wortbank), 'opt' wählbar (Satzpuzzle, Reihenfolge – es kann weitere richtige Reihenfolgen geben), 'fix' eindeutig automatisch
 * bewertet (Quiz, Zuordnen, Sortieren, Markieren, Lückentext mit Wortbank – nur ausgewählt bzw. gezogen, die KI bringt nichts).
 */
// probe-App-Aufgaben (FlowPad …): empfohlen, wenn die Lehrkraft ohnehin selbst bewertet (Erwartungshorizont oder keine Prüfung der App), sonst wählbar
const kiKind = t => t.type === 'essay' || t.type === 'app' || t.type === 'task' || (t.type === 'gap' && !t.bank) ? 'rec'
  : t.type === 'papp' ? ((t.rubric || []).length || !t.pruefung ? 'rec' : 'opt') : t.type === 'order' ? 'opt' : 'fix';
const kiFree = t => kiKind(t) === 'rec';
/**
 * KI-Korrektur als Assistent in drei Schritten: 1 Aufgaben wählen und Export erstellen, 2 an die KI geben (Datei oder Text),
 * 3 Antwort der KI einfügen. Schritt 3 geht jederzeit direkt – zwischen Export und Antwort liegen oft Stunden.
 */
function kiWizard(start = 1) {
  const { esc, fmtPts } = X, { e, key, g } = S2, RS = results();
  const tasks = key.tasks.map((t, i) => ({ t, i })).filter(x => !g.drop.includes(x.t.id) && !x.t.hand); // Handschrift bewertest du immer selbst
  const pre = new Set((Array.isArray(g.kiSel) && g.kiSel.some(id => tasks.some(x => x.t.id === id)) ? g.kiSel : tasks.filter(x => kiFree(x.t)).map(x => x.t.id))
    .filter(id => kiKind(key.tasks.find(t => t.id === id) || {}) !== 'fix'));
  const typ = t => ({ quiz: 'Quiz', gap: 'Lückentext', match: 'Zuordnen', mark: 'Markieren', sort: 'Sortieren', order: t.words ? 'Satzpuzzle' : 'Reihenfolge', essay: 'Freitext', app: S2.M.appName(t.app), papp: `App ${S2.key.papps?.[t.app]?.name || t.app}` })[t.type] || (t.short ? 'kurze Antwort' : 'Freitext');
  const row = ({ t, i }) => {
    const its = RS.map(x => x.R.items[i]), open = its.filter(x => x.pts == null).length, notFull = its.filter(x => x.pts != null && x.pts < t.pts).length;
    const fix = kiKind(t) === 'fix', why = fix ? ' · eindeutig automatisch bewertet' : kiKind(t) === 'opt' ? (t.type === 'papp' ? ' · die App prüft schon automatisch' : ' · falls es weitere richtige Reihenfolgen gibt') : '';
    return `<label class="ck ki-pick${fix ? ' off' : ''}"${fix ? ' title="Hier wird nur ausgewählt oder gezogen – probe bewertet eindeutig, die KI bringt nichts dazu."' : ''}><input type="checkbox" data-kisel="${esc(t.id)}"${pre.has(t.id) ? ' checked' : ''}${fix ? ' disabled' : ''}><span><b>${i + 1}. ${esc(t.title)}</b> <span class="help">${esc(typ(t))}${t.type === 'gap' ? (t.bank ? ' mit Wortbank' : ' zum Eintippen') : ''} · ${fmtPts(t.pts)} P.${open ? ` · ${open} noch nicht bewertet` : ''}${notFull ? ` · ${notFull}× nicht volle Punkte` : ''}${why}</span></span></label>`;
  };
  let step = start, txt = '', pasted = '';
  const d = X.dialog(`${KI} KI-Korrektur`, '<div data-kisteps></div><div data-kibody></div>', { wide: true });
  const STEPS = ['Aufgaben wählen', 'An die KI geben', 'Antwort einfügen'];
  const draw = () => {
    $('[data-kisteps]', d.el).innerHTML = `<div class="ki-steps">${STEPS.map((n, k) => `<button class="ki-step${step === k + 1 ? ' on' : ''}${k + 1 < step ? ' done' : ''}" data-kistep="${k + 1}"${k === 1 && !txt ? ' disabled' : ''}><b>${k + 1}</b>${n}</button>`).join('')}</div>`;
    const B = $('[data-kibody]', d.el);
    if (step === 1) {
      B.innerHTML = `<p class="help">Welche Aufgaben soll die KI korrigieren? Sinnvoll ist das überall, wo Schüler:innen etwas selbst schreiben oder tippen – reine Auswahlaufgaben bewertet probe eindeutig, sie sind deshalb ausgegraut. In den Export kommen nur die gewählten Aufgaben (mit Musterlösung, Erwartungshorizont und dem Material davor) und die Antworten aller Schüler dazu – <b>ohne Namen</b>.</p>
        <div class="btns" style="margin:0 0 6px"><button class="btn sm" data-kiq="free">empfohlene</button><button class="btn sm" data-kiq="all">alle wählbaren</button><button class="btn sm" data-kiq="none">keine</button></div>
        <div class="ki-list">${tasks.map(row).join('')}</div>
        <div class="btns"><button class="btn pri ki" data-kigo>${KI} Export erstellen</button><span class="help" data-kicount></span><span class="sp"></span><button class="linkbtn" data-kistep="3">Antwort der KI schon da? Direkt zu Schritt 3 ›</button></div>`;
      count();
    } else if (step === 2) {
      B.innerHTML = `<p class="help" style="margin:0 0 8px"><b>Export fertig:</b> ${(txt.length / 1024).toFixed(0)} KB · etwa ${Math.max(1, Math.round(txt.length / 3.5 / 1000))}k Tokens · ${(g.kiSel || []).length} Aufgabe${(g.kiSel || []).length === 1 ? '' : 'n'} · ${RS.length} Schüler</p>
        ${kiSteps({ copy: kiBtn('Prompt kopieren', { attrs: 'data-cp' }), file: kiFile('data-dl'), answer: 'Die ganze Antwort der KI im nächsten Schritt einfügen.' })}
        <p class="help">In der Datei stehen keine Namen; schreibt ein Schüler seinen Namen in eine Antwort, steht dort [Name]. Prüfe trotzdem, ob die Antworten persönliche Angaben enthalten, und beachte die Vorgaben deiner Schule zum Einsatz von KI.</p>
        <div class="btns"><button class="btn" data-kistep="1">‹ Zurück</button><span class="sp"></span><button class="btn pri ki" data-kistep="3">Weiter: Antwort einfügen ›</button></div>`;
    } else {
      const has = g.ki && Object.keys(g.ki).length;
      B.innerHTML = `<p class="help">Füge hier die <b>ganze Antwort der KI</b> ein – auch wenn sie aus vielen einzelnen Schnipseln mit Text dazwischen besteht; probe sammelt alle Bewertungen heraus. Teil-Antworten kannst du nacheinander einlesen. Die Vorschläge erscheinen danach pink mit ${KI} bei jedem Schüler – an deiner Bewertung ändert sich erst etwas, wenn du einen Vorschlag übernimmst.</p>
        <textarea id="kiT" rows="10" placeholder="Antwort der KI hier einfügen …"></textarea><div class="err" id="kiErr"></div>
        <div class="btns"><button class="btn" data-kistep="${txt ? 2 : 1}">‹ Zurück</button><button class="btn" data-file>Datei wählen</button><span class="sp"></span>${has ? '<button class="btn danger sm" data-clear>Alle KI-Vorschläge entfernen</button>' : ''}<button class="btn pri ki" data-go>${KI} Einlesen</button></div>`;
      $('#kiT', d.el).value = pasted; $('#kiT', d.el).oninput = ev => { pasted = ev.target.value; };
      setTimeout(() => $('#kiT', d.el)?.focus(), 50);
    }
  };
  const sel = () => $$('[data-kisel]', d.el).filter(c => c.checked).map(c => c.dataset.kisel);
  function count() { const n = sel().length; $('[data-kicount]', d.el).textContent = n ? `${n} Aufgabe${n > 1 ? 'n' : ''} · ${RS.length} Schüler` : 'Bitte mindestens eine Aufgabe wählen.'; $('[data-kigo]', d.el).disabled = !n; }
  d.el.onchange = ev => { const c = ev.target.closest('[data-kisel]'); if (c) { c.checked ? pre.add(c.dataset.kisel) : pre.delete(c.dataset.kisel); count(); } };
  d.el.onclick = async ev => {
    const st = ev.target.closest('[data-kistep]'); if (st && !st.disabled) { step = +st.dataset.kistep; draw(); return; }
    const q = ev.target.closest('[data-kiq]');
    if (q) { $$('[data-kisel]', d.el).forEach(c => { if (c.disabled) return; const t = key.tasks.find(x => x.id === c.dataset.kisel); c.checked = q.dataset.kiq === 'all' || (q.dataset.kiq === 'free' && kiFree(t)); c.checked ? pre.add(c.dataset.kisel) : pre.delete(c.dataset.kisel); }); count(); return; }
    if (ev.target.closest('[data-kigo]')) {
      const ids = sel(); if (!ids.length) return;
      g.kiSel = ids; saveGrading();
      const miss = key.tasks.filter(t => t.type === 'papp' && ids.includes(t.id)).reduce((m, t) => m + S2.people.filter(p => p.ans?.[t.id]?.state != null && !g.apptext?.[p.id]?.[t.id]?.text).length, 0);
      if (miss) X.toast(`Bei ${miss} App-Abgabe${miss === 1 ? '' : 'n'} fehlt noch der Text der App – die KI sieht dort nur eine Zusammenfassung. Auswertung kurz geöffnet lassen und den Export neu erstellen.`, 8000);
      try { txt = await X.withBusy('Export wird erstellt …', async () => buildExport(S2, RS, ids)); } catch (er) { X.toast('⚠ ' + esc(er.message), 5000); return; }
      step = 2; draw(); return;
    }
    if (ev.target.closest('[data-dl]')) { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([txt], { type: 'text/markdown' })); a.download = `KI-Korrektur_${e.klasse}_${e.fach}_${e.datum}.md`.replace(/[^\wäöüÄÖÜß.-]+/g, '_'); a.click(); return; }
    if (ev.target.closest('[data-cp]')) { await kiCopy(ev.target.closest('[data-cp]'), txt, { wait: 'mit der Korrektur fertig ist', hint: 'Die Anleitung für die KI steht schon im Text. Bei großen Exporten lieber die Datei hochladen („als Datei“). Schreibt die KI „Fortsetzung folgt“, hol den Rest mit „weiter“.', file: () => $('[data-dl]', d.el).click() }); return; }
    if (ev.target.closest('[data-file]')) { X.pickFile('.json,.txt,.md,application/json,text/plain', async f => { pasted = await f.text(); $('#kiT', d.el).value = pasted; }); return; }
    if (ev.target.closest('[data-clear]')) { if (!confirm('Alle KI-Vorschläge entfernen? Bereits übernommene Punkte bleiben.')) return; delete g.ki; saveGrading(); d.close(); drawEval(); return; }
    if (!ev.target.closest('[data-go]')) return;
    const P = parseImport($('#kiT', d.el).value);
    if (!P.rows.length) { $('#kiErr', d.el).textContent = 'Keine Bewertungen gefunden. Hast du die ganze Antwort der KI kopiert? Darin muss ein Block mit „bewertungen“ stehen.'; return; }
    const r = await applyImport(S2, P);
    if (r.wrongExam && !r.ok) { $('#kiErr', d.el).textContent = 'Diese Vorschläge gehören zu einer anderen Prüfung.'; return; }
    saveGrading(); d.close(); drawEval();
    X.toast(`${KI} ${r.ok} Vorschläge eingelesen${r.unknown.size ? ` · ${r.unknown.size} unbekannte Kennung${r.unknown.size > 1 ? 'en' : ''}` : ''}${r.bad ? ` · ${r.bad} ungültig` : ''}${r.wrongExam ? ' · ⚠ Prüfungscode passt nicht' : ''}`, 6000);
  };
  draw();
}
/** Bericht eines Kindes, genau wie auf seiner Ergebnisseite (ohne Grund bei „nicht gewertet“, ohne Fokus, ohne Notizen) – für Veröffentlichen und Ergebnisblätter */
/** Lückentext für die Ergebnisseite: nur Text (ohne HTML), Lücken als Marken \u0001n\u0002 – die Einträge stehen in den Teilen „Lücke n“ */
function gapText(html) {
  const d = new DOMParser().parseFromString(`<div>${html || ''}</div>`, 'text/html');
  d.querySelectorAll('.pf-tex[data-tex]').forEach(n => n.replaceWith(`$${n.getAttribute('data-tex')}$`)); // Formel (auch mit Lücken ⟦…⟧) als $…$ – die Ergebnisseite zeichnet sie
  let i = 0;
  const w = d.createTreeWalker(d.body, 4); for (let n; (n = w.nextNode());) n.textContent = n.textContent.replace(/\[\[(.+?)\]\]|\u27e6[^\u27e7]*\u27e7/g, () => `\u0001${i++}\u0002`);
  d.querySelectorAll('br').forEach(n => n.replaceWith('\n')); d.querySelectorAll('p, div, li, h1, h2, h3, h4, tr').forEach(n => n.append('\n'));
  return d.body.textContent.replace(/\n{3,}/g, '\n\n').trim().slice(0, 8000);
}
function reportOf(x, extra = {}) {
  const { e, key, g } = S2;
  const fb = g.feedback[x.p.id] || {};
  return { v: 1, exam: { titel: e.titel, fach: e.fach, klasse: e.klasse, art: e.art, datum: e.datum }, leih: !!e.leih, name: `${x.p.v} ${x.p.n}`, skala: e.skala, note: x.note,
          ...(x.w ? { wert: x.w.s } : {}), ...(g.gfb?.[x.p.id] ? { gfb: g.gfb[x.p.id] } : {}), // Wertung (ohne Grund) und Gesamtfeedback
          punkte: x.R.total, max: x.R.max, pct: x.R.pct, gkey: (g.gkey || []).slice(), ...extra, // gkey: Notenschlüssel (Grenzen in %) für die Ergebnisseite
          items: x.R.items.map((it, i) => ({ id: it.id, title: it.title, pts: it.pts || 0, max: key.tasks[i].pts, dropped: !!it.dropped, parts: it.parts.map(({ w, got, tg, ti, wrong, ...q }) => q), ...(it.answer ? { answer: it.answer } : {}), ...(it.hand ? { hand: true, img: it.img || '', ann: annForReport(g.hk?.[x.p.id]?.[it.id], g.hkMode?.[it.id] || 'add') } : {}), ...(key.tasks[i].solution ? { solution: String(key.tasks[i].solution) } : {}), ...(key.tasks[i].type === 'gap' && !it.paper ? (key.tasks[i].lab ? (String(key.tasks[i].lab.img || '').length < 600000 ? { lab: key.tasks[i].lab } : {}) : { gtext: gapText(key.tasks[i].html) }) : {}), /* Bild beschriften: Bild mit Feldern (sehr große Bilder nur als Liste) */ text: it.text != null ? it.text : it.auto ? undefined : '', ...(it.type === 'app' ? { code: true, app: key.tasks[i].app } : {}), rubric: key.tasks[i].rubric || [], feedback: fb[it.id] || '' })) };
}
/** „Nochmal in den Briefkasten“: Hinweis auf die Ergebnisseite erneut an die Geräte verknüpfter Kinder (ganze Klasse oder Auswahl) – mit Mitteilung */
async function postAgain() {
  const { esc } = X, e = S2.e, RS = results(); if (!e.class_id) return;
  if (e.status !== 'veroeffentlicht' || !e.expires) { X.toast('Erst veröffentlichen – vorher gibt es keine Ergebnisseite.', 5000); return; }
  const M = await import('./inbox.js'); let reach;
  try { reach = await X.withBusy('Briefkästen werden gesucht …', () => M.inboxReach(X, e.class_id)); } catch (er) { X.toast('⚠ ' + esc(er.message), 5000); return; }
  const nk = p => String(p.n || '').trim().toLowerCase() + '|' + String(p.v || '').trim().toLowerCase();
  const L = RS.filter(x => x.p.rc).map(x => x.p).sort((a, b) => (a.n + a.v).localeCompare(b.n + b.v, 'de')), ok = L.filter(p => reach.has(nk(p)));
  if (!ok.length) { X.toast('Kein Kind dieser Prüfung hat einen Briefkasten in pathfinder (Kärtchen mit ByCS verknüpft, Kurs mit dem Schülerverzeichnis verbunden, ab Jahrgang 8).', 8000); return; }
  const d = X.dialog('📬 Nochmal in den Briefkasten', `<p>Das Kind bekommt in pathfinder wieder einen neuen Brief zu seiner Ergebnisseite – und, wenn eingeschaltet, die Mitteilung „pathfinder hat Post!“.</p>
    <p class="pa-hint">${ic('info')}<span>Etwas geändert? Erst <b>„Neu veröffentlichen“</b>, sonst zeigt die Ergebnisseite noch den alten Stand.</span></p>
    <div class="pa-mode" role="radiogroup"><label><input type="radio" name="paM" value="all" checked> Ganze Klasse <span class="help">(${ok.length} ${ok.length === 1 ? 'Kind' : 'Kinder'} mit Briefkasten)</span></label><label><input type="radio" name="paM" value="sel"> Einzelne Schüler:innen</label></div>
    <div class="pa-list" hidden>${L.map(p => reach.has(nk(p)) ? `<label><input type="checkbox" value="${esc(p.id)}"> ${esc(p.n)}, ${esc(p.v)}</label>` : `<label class="off" title="Kein Briefkasten in pathfinder"><input type="checkbox" disabled> ${esc(p.n)}, ${esc(p.v)} <span class="help">– kein Briefkasten</span></label>`).join('')}</div>
    <div class="btns" style="justify-content:flex-end"><button class="btn ghost" data-close>Abbrechen</button><button class="btn pri" data-pago>📬 Schicken</button></div>`);
  const list = d.el.querySelector('.pa-list'), go = d.el.querySelector('[data-pago]');
  const sel = () => d.el.querySelector('[name=paM]:checked').value === 'sel' ? ok.filter(p => list.querySelector(`input[value="${CSS.escape(String(p.id))}"]`)?.checked) : ok;
  const upd = () => { const s = d.el.querySelector('[name=paM]:checked').value === 'sel'; list.hidden = !s; const n = sel().length; go.disabled = !n; go.textContent = `📬 ${n === ok.length && !s ? 'An alle schicken' : n === 1 ? 'An 1 Kind schicken' : `An ${n} Kinder schicken`}`; };
  d.el.onchange = upd; upd();
  go.onclick = async () => {
    const P = sel(); if (!P.length) return; go.disabled = true;
    try {
      const r = await X.withBusy('Wird zugestellt …', () => M.inboxAuswertung(X, e.class_id, { ti: e.titel || `${e.fach} – ${e.art}`, d: e.datum, bis: e.expires }, P.map(p => ({ v: p.v, n: p.n, rc: p.rc })), { again: true }));
      d.close(); X.toast(r.sent ? `📬 ${r.kids === 1 ? '1 Kind' : r.kids + ' Kinder'} ${r.kids === 1 ? 'hat' : 'haben'} wieder Post (${r.sent} ${r.sent === 1 ? 'Gerät' : 'Geräte'})` : 'Niemand erreicht – die Geräte sind gesperrt oder gehören zu Jahrgang 5–7.', 6000);
    } catch (er) { go.disabled = false; X.toast('⚠ ' + esc(er.message), 6000); }
  };
}
/** Ergebnisblätter: je Kind eine Seite mit dem Inhalt seiner Ergebnisseite und dem Ergebniscode samt QR-Code.
    Entsteht nur im Browser der Lehrkraft (Druckansicht über der Seite, gedruckt wird nur sie); nichts geht an den Server. */
async function printSheets() {
  const { esc } = X, e = S2.e, RS = results().slice().sort((a, b) => (a.p.n + a.p.v).localeCompare(b.p.n + b.p.v, 'de'));
  if (!RS.length) { X.toast('Noch keine Abgaben.'); return; }
  if (!document.querySelector('link[href$="result.css"]')) { const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = 'app/result.css'; document.head.appendChild(l); }
  hkCss();
  const pub = e.status === 'veroeffentlicht', bis = pub && e.expires ? new Date(e.expires * 1000).toLocaleDateString('de-DE') : '';
  const sheet = x => { const R = reportOf(x), link = x.p.rc ? resultLink(x.p.rc) : '';
    return `<section class="rs-sheet card stack">${reportHtml(R)}${x.p.rc ? `<div class="rs-code"><div class="rs-qr">${qrSvg(link)}</div><div><span class="help">Dein Ergebniscode</span><b>${esc(x.p.rc)}</b><span class="help">${pub ? `Online abrufbar bis ${esc(bis)}: QR-Code scannen oder den Code eingeben.` : 'Online abrufbar, sobald deine Lehrkraft die Ergebnisse veröffentlicht.'} Gut aufbewahren – ohne den Code kann niemand deine Ergebnisse öffnen.</span></div></div>` : ''}</section>`; };
  const w = document.createElement('div'); w.id = 'rsPrint';
  w.innerHTML = `<div class="rs-bar no-print"><b>Ergebnisblätter · ${esc(e.klasse)} ${esc(e.fach)} · ${RS.length} Kinder</b><span class="help">Je Kind eine Seite, wie seine Ergebnisseite – ohne deine Notizen, Fokus-Verluste und den Grund bei „nicht gewertet“.</span><span class="sp"></span><button class="btn pri" data-rsp>${ic('print')} Drucken</button><button class="btn" data-rsx>Schließen</button></div>
    <div class="rs-pages">${RS.map(sheet).join('')}</div>`;
  document.body.appendChild(w); document.body.classList.add('rs-printing');
  w.onclick = ev => { if (ev.target.closest('[data-rsp]')) print(); if (ev.target.closest('[data-rsx]')) { w.remove(); document.body.classList.remove('rs-printing'); } };
}
/** Quittieren: für jeden Schüler einen Bericht, verschlüsselt mit seinem Ergebniscode */
async function publish() {
  const { esc } = X, { e, key, g } = S2, RS = results(), pend = RS.reduce((s, x) => s + x.R.pending, 0);
  const days = prompt(`${pend ? `Achtung: ${pend} Freitext-Antwort${pend === 1 ? ' ist' : 'en sind'} noch nicht bewertet (zählen mit 0 Punkten).\n\n` : ''}Wie viele Tage sollen die Schüler ihre Ergebnisseite abrufen können?`, String(g.days || 14));
  if (days == null) return; g.days = Math.max(1, Math.min(90, parseInt(days) || 14));
  try {
    await X.withBusy('Ergebnisseiten werden verschlüsselt …', async () => {
      const reports = [];
      // Prüfung mit Musterlösung für „Prüfung ansehen“ auf der Ergebnisseite: einmal verschlüsselt, der Schlüssel steht in jedem Bericht
      const dk = e.draft ? X.K.newExamKey() : '', doc_enc = dk ? await X.K.sealExamDoc(dk, docMitAnpassung(e.draft, g)) : null; // mit angepasster Wertung
      delete g.adjPub; // wird gleich mitgespeichert: die Ergebnisseiten zeigen die angepasste Wertung
      for (const x of RS) {
        if (!x.p.rc) continue;
        const rep = reportOf(x, { pub: X.S.keys.pub_key, ...(dk ? { dk } : {}) });
        for (const rc of [x.p.rc, ...x.p.merged.map(q => q.rc)].filter(Boolean)) { // doppelt angemeldet: unter jedem Ergebniscode dieselbe Seite
          const { rid, key: k } = await X.K.reportKeys(rc);
          reports.push({ rid, report_enc: await X.K.sealSym(k, rep) });
        }
      }
      const r = await X.api('exam_publish', { id: e.id, reports, days: g.days, doc_enc });
      S2.e = { ...S2.e, ...r.exam };
      const rg = await X.api('exam_grading', { id: e.id, grading_enc: await X.K.seal(X.S.keys.pub_key, g), ghash: await X.K.gradingHash(g) }); if (rg.exam) S2.e = { ...S2.e, ...rg.exam };
    });
    const ic2 = await startOnPublish(X, S2).catch(() => null); if (ic2 && ic2 !== 'schon') saveGrading(); // vorbereitete individuelle Challenge startet mit der Freigabe
    // Briefkasten in pathfinder: an die Geräte verknüpfter Kinder (Kurs mit dem Schülerverzeichnis verbunden, ab Jahrgang 8) – über die Inbox, nur Titel, Datum, Code, Ablauf
    let post = null; if (e.class_id && S2.e.expires) try { post = await (await import('./inbox.js')).inboxAuswertung(X, e.class_id, { ti: e.titel || `${e.fach} – ${e.art}`, d: e.datum, bis: S2.e.expires }, RS.filter(x => x.p.rc).map(x => ({ v: x.p.v, n: x.p.n, rc: x.p.rc }))); } catch (er) { }
    X.toast(`✓ ${RS.filter(x => x.p.rc).length} Ergebnisseiten veröffentlicht${post?.sent ? ` · 📬 ${post.sent === 1 ? 'eine Auswertung' : post.sent + ' Auswertungen'} in den Briefkasten von pathfinder` : ''}${ic2 && ic2 !== 'schon' ? ` · 🏆 Challenge läuft bis ${new Date(ic2 * 1000).toLocaleDateString('de-DE')}` : ''}`, 6000); drawEval();
  } catch (er) { X.toast('⚠ ' + esc(er.message), 5000); }
}
/** Vorschau: Ergebnisseite eines Schülers öffnen (nur nach dem Veröffentlichen) */
export const resultLink = rc => new URL('e.html', location.href).href.replace(/[?#].*$/, '') + '#' + rc;
