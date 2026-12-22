// probe – Wiederherstellungscode: sichern beim Einrichten (drucken, Passwortmanager, kopieren; ein Block abtippen),
// „Später sichern“ bis zur ersten Prüfung bzw. zum ersten Coaching-Gespräch, neuer Code im eingeloggten Zustand.
// Ein neuer Code verschließt dasselbe Schlüsselpaar neu – Kurse, Prüfungen und Archive bleiben unberührt.
import { ic } from './icons.js';
import * as K from './crypto.js';

const escH = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const NTH = ['ersten', 'zweiten', 'dritten', 'vierten', 'fünften'];

/** Inhalt einer Code-Karte. opts: { code, kuerzel, title, lead, later, laterHint, okLabel, cancel } */
function cardHtml(o) {
  const blocks = o.code.split('-');
  return `<h2>${escH(o.title || 'Dein Wiederherstellungscode')}</h2>
    ${o.lead ? `<p>${o.lead}</p>` : ''}
    <p class="rc-warn">${ic('warn')}<span><b>Wichtig:</b> Vergisst du dein Passwort, öffnet <b>nur dieser Code</b> deine Prüfungen, Kurse und Coaching-Notizen wieder. Niemand kann ihn dir neu geben – auch nicht der Admin. Ohne Code sind deine Daten verloren.</span></p>
    <div class="codebox" id="rcCode" aria-live="polite">${escH(o.code)}</div>
    <p class="help rc-meta">probe · Konto <b>${escH(o.kuerzel)}</b> · erstellt am ${new Date().toLocaleDateString('de-DE')}</p>
    <div class="rc-step" id="rcS1"><h3><span class="rc-n">1</span> Sichere den Code – am besten auf zwei Wegen</h3>
      <div class="rc-save">
        <button type="button" class="btn" data-rc="print">${ic('print')} Drucken</button>
        <button type="button" class="btn" data-rc="pm">${ic('key')} Im Passwortmanager speichern</button>
        <button type="button" class="btn" data-rc="copy">${ic('copy')} Kopieren</button>
      </div>
      <p class="help" id="rcPmHelp">Ausdruck sicher aufbewahren, nicht auf dem iPad als Foto. Passwortmanager: Safari bzw. dein Browser bietet das Speichern an – wenn nicht, kopiere den Code und lege ihn dort selbst ab.</p>
      <form id="rcPm" class="rc-pm" action="#" method="post" autocomplete="on" aria-hidden="true">
        <input type="text" name="username" autocomplete="username" tabindex="-1" value="${escH(o.kuerzel)} · probe-Wiederherstellungscode">
        <input type="password" name="password" autocomplete="new-password" tabindex="-1" value="${escH(o.code)}">
        <button type="submit" tabindex="-1">ok</button></form></div>
    <div class="rc-step" id="rcS2" hidden><h3><span class="rc-n">2</span> Kontrolle: Tippe den ${NTH[o.blk]} Block ab</h3>
      <p class="help">Der Code ist jetzt ausgeblendet. Nimm deinen Ausdruck bzw. deinen Passwortmanager und tippe den <b>${NTH[o.blk]} Block</b> (${o.blk + 1}. von ${blocks.length}) ab. <button type="button" class="linkbtn" data-rc="show">Code noch einmal zeigen</button></p>
      <input type="text" id="rcIn" maxlength="6" autocapitalize="characters" autocorrect="off" spellcheck="false" autocomplete="off" placeholder="${'X'.repeat(blocks[o.blk].length)}" aria-label="${NTH[o.blk]} Block des Codes">
      <div class="err" id="rcErr"></div></div>
    <div class="btns rc-btns"><button type="button" class="btn pri" id="rcOk">${escH(o.okLabel || 'Weiter')}</button>${o.later ? '<button type="button" class="btn ghost" id="rcLater">Später sichern</button>' : ''}${o.cancel ? '<button type="button" class="btn ghost" id="rcCancel">Abbrechen</button>' : ''}</div>
    ${o.later ? `<p class="help rc-later">${o.laterHint || '„Später sichern“ geht bis zu deiner ersten Prüfung bzw. deinem ersten Coaching-Gespräch. Dann bekommst du einen neuen Code und musst ihn sichern.'}</p>` : ''}`;
}

/** Code-Karte in root einsetzen und verdrahten; onOk() erst nach richtig abgetipptem Block */
export function mountCode(root, o) {
  const blocks = o.code.split('-'); o.blk = 1 + Math.floor(Math.random() * (blocks.length - 1)); // nicht den ersten (der steht oft schon im Kopf)
  root.innerHTML = cardHtml(o);
  const $ = s => root.querySelector(s), used = new Set();
  let step = 1;
  const toStep2 = () => { if (step === 2) return; step = 2; $('#rcS2').hidden = false; $('#rcCode').textContent = blocks.map(b => '•'.repeat(b.length)).join('-'); $('#rcCode').classList.add('hid'); $('#rcOk').textContent = o.okLabel2 || 'Gesichert – weiter'; setTimeout(() => $('#rcIn')?.focus(), 50); };
  const help0 = $('#rcPmHelp').innerHTML;
  const mark = (k, ok = true) => { $('#rcPmHelp').innerHTML = help0; const b = root.querySelector(`[data-rc="${k}"]`); if (b && ok) { b.classList.add('done'); b.insertAdjacentHTML('beforeend', ' <span class="rc-ok">✓</span>'); used.add(k); } };
  root.addEventListener('click', async e => {
    const b = e.target.closest('[data-rc]'); if (!b) return;
    const k = b.dataset.rc;
    if (k === 'print') { $('#rcCode').textContent = o.code; print(); if (step === 2) $('#rcCode').textContent = blocks.map(x => '•'.repeat(x.length)).join('-'); if (!used.has(k)) mark(k); }
    if (k === 'copy') { try { await navigator.clipboard.writeText(o.code); if (!used.has(k)) mark(k); o.toast?.('✓ Code kopiert – jetzt im Passwortmanager oder einer sicheren Notiz einfügen'); } catch (er) { o.toast?.('⚠ Kopieren ging nicht – bitte abschreiben'); } }
    if (k === 'pm') { // verstecktes Anmeldeformular absenden: Safari/Chrome bieten dann das Speichern im Passwortmanager an
      const f = $('#rcPm'); try { f.requestSubmit ? f.requestSubmit() : f.submit(); } catch (er) { }
      if (!used.has(k)) mark(k);
    }
    if (k === 'show') { $('#rcCode').textContent = o.code; $('#rcCode').classList.remove('hid'); setTimeout(() => { if (step === 2) { $('#rcCode').textContent = blocks.map(x => '•'.repeat(x.length)).join('-'); $('#rcCode').classList.add('hid'); } }, 8000); }
  });
  $('#rcPm').addEventListener('submit', e => { e.preventDefault(); const f = e.target, p = f.parentNode, n = f.nextSibling; f.remove(); setTimeout(() => p.insertBefore(f, n), 400); }); // ohne Seitenwechsel; Entfernen gilt Browsern als „abgeschickt“
  $('#rcOk').onclick = () => {
    if (step === 1) { if (!used.size) { $('#rcPmHelp').innerHTML = '<span class="err">Sichere den Code zuerst – drucken, im Passwortmanager speichern oder kopieren.</span>'; return; } toStep2(); return; }
    if (K.normCode($('#rcIn').value) !== K.normCode(blocks[o.blk])) { $('#rcErr').textContent = 'Der Block stimmt nicht. Schau auf deinem Ausdruck bzw. im Passwortmanager nach – oder lass dir den Code noch einmal zeigen.'; return; }
    o.onOk?.();
  };
  $('#rcIn').addEventListener('input', () => { $('#rcErr').textContent = ''; });
  $('#rcIn').addEventListener('keydown', e => { if (e.key === 'Enter') $('#rcOk').click(); });
  if ($('#rcLater')) $('#rcLater').onclick = () => o.onLater?.();
  if ($('#rcCancel')) $('#rcCancel').onclick = () => o.onCancel?.();
}

/** neuen Code erzeugen (eingeloggt). must = Grund, warum er jetzt Pflicht ist („deine erste Prüfung“). Ergebnis: true, wenn gesichert */
export function renewCode(H, { must = '' } = {}) {
  const { S, api, dialog, toast } = H;
  return new Promise(resolve => {
    if (!S.priv || !S.user || S.user.is_demo) return resolve(false);
    const fresh = !S.user.rec_ok;
    const intro = must ? `Vor ${must} muss dein Wiederherstellungscode gesichert sein. Du hast ihn beim Einrichten auf später verschoben – hier ist ein neuer Code.`
      : fresh ? 'Du hast deinen Code beim Einrichten auf später verschoben. Hier ist ein neuer Code – sichere ihn jetzt.'
        : 'Dein bisheriger Code gilt danach nicht mehr. Deine Kurse, Prüfungen und Archive bleiben lesbar – sie hängen an deinem Schlüssel, nicht am Code.';
    let done = false;
    const d = dialog(must ? 'Erst den Wiederherstellungscode sichern' : fresh ? 'Wiederherstellungscode sichern' : 'Neuer Wiederherstellungscode', '<div class="rc-dlg printme" id="rcDlg"></div>', { wide: true, onClose: () => { if (!done) resolve(false); } });
    const box = d.el.querySelector('#rcDlg');
    let auth = ''; // Passwort-Nachweis: Einen schon gesicherten Code ersetzt nur, wer das Passwort kennt (Audit N3)
    const start = async () => {
      let code, rec_salt, priv_rec;
      try {
        code = K.newRecoveryCode(); rec_salt = K.randomSalt(); priv_rec = await K.wrapPriv(S.priv, await K.fromRecovery(code, rec_salt));
        await K.unwrapPriv(priv_rec, await K.fromRecovery(code, rec_salt)); // Probe: öffnet der neue Code den Schlüssel wirklich?
      } catch (er) { box.innerHTML = `<p class="err">Der neue Code ließ sich nicht erzeugen: ${H.esc(er.message)}</p>`; return; }
      mountCode(box, {
        code, kuerzel: S.user.kuerzel, title: 'Dein neuer Wiederherstellungscode', lead: intro, cancel: true, toast, okLabel: 'Weiter', okLabel2: 'Gesichert – Code übernehmen',
        onCancel: () => d.close(),
        onOk: async () => {
          try { const r = await api('rec_renew', { rec_salt, priv_rec, ...(auth ? { auth } : {}) }); S.user = r.user; S.keys = r.keys; done = true; d.close(); H.drawWho?.(); toast(fresh ? '✓ Wiederherstellungscode gesichert' : '✓ Neuer Wiederherstellungscode gilt ab jetzt – der alte nicht mehr'); resolve(true); }
          catch (er) { box.querySelector('#rcErr').textContent = 'Nicht gespeichert: ' + er.message + ' – dein bisheriger Code gilt weiter.'; }
        }
      });
    };
    if (fresh || must) return void start();
    box.innerHTML = `<p>${intro}</p>
      <p class="rc-warn">${ic('warn')}<span>Exportdateien, die du <b>ohne probe</b> mit dem Code öffnest (z. B. Prüfungsarchive, Coaching-Exporte), brauchen weiterhin den <b>alten</b> Code. Angemeldet in probe öffnest du sie wie bisher. Wichtige Exporte am besten danach neu erstellen.</span></p>
      <label class="f">Dein Passwort<input type="password" id="rcPw" autocomplete="current-password"><span class="h">Zur Sicherheit: Nur du kannst deinen Code ersetzen.</span></label>
      <div class="err" id="rcPwErr"></div>
      <div class="btns"><button type="button" class="btn pri" id="rcGo">Neuen Code erzeugen</button><button type="button" class="btn ghost" id="rcNo">Abbrechen</button></div>`;
    const go = box.querySelector('#rcGo'), pw = box.querySelector('#rcPw'), perr = box.querySelector('#rcPwErr');
    go.onclick = async () => {
      if (!pw.value) { perr.textContent = 'Bitte gib dein Passwort ein.'; pw.focus(); return; }
      go.disabled = true; perr.textContent = '';
      try {
        const { salt } = await api('prelogin', { kuerzel: S.user.kuerzel }); const a = (await K.fromPassword(pw.value, salt)).auth;
        await api('unlock_check', { auth: a }); auth = a;
      } catch (er) { perr.textContent = er.message; go.disabled = false; pw.select(); return; }
      start();
    };
    pw.addEventListener('keydown', e => { if (e.key === 'Enter') go.click(); });
    box.querySelector('#rcNo').onclick = () => d.close();
  });
}

/** vor der ersten Prüfung bzw. dem ersten Coaching-Gespräch: Code muss gesichert sein. true = weiter */
export async function recGate(H, what) {
  const u = H.S.user; if (!u || u.is_demo || u.rec_ok) return true;
  return renewCode(H, { must: what });
}

/** Sicherheits-Check (1 Woche nach dem Anlegen, 2 Wochen später, dann alle 2 Monate): Code prüfen bzw. erneuern,
 *  nicht archivierte Prüfungen, Coaching-Notizen seit dem letzten Export. „Später“ fragt beim nächsten Anmelden wieder. */
export async function secCheck(H, { force = false } = {}) {
  const { S, api, dialog, toast, esc } = H, u = S.user;
  if (!u || u.is_demo || !S.priv || !S.keys?.priv_rec) return;
  if (!force && (!u.sec_due || Date.now() / 1000 < u.sec_due)) return;
  const sk = 'probe-sec-later-' + u.id; try { if (!force && sessionStorage.getItem(sk)) return; } catch (e) { }
  let I = { exams_open: 0, coach_open: 0 }; try { I = await api('sec_info'); } catch (e) { }
  const next = (u.sec_n || 0) === 0 ? 'in 2 Wochen' : 'in 2 Monaten';
  let codeOk = false;
  const d = dialog(`${ic('shield')} Sicherheits-Check`, `<div class="sec-chk">
      <p class="help">Damit deine Daten sicher bleiben, schauen wir ab und zu gemeinsam nach. Dauert eine Minute.</p>
      <section class="sec-it" id="secCode"><h3><span class="sec-st" id="secCodeSt">1</span> Wiederherstellungscode</h3>
        ${u.rec_ok ? `<p>Hast du deinen Code noch? Tippe ihn ab – probe prüft hier im Browser, ob er passt.</p>
        <div class="sec-row"><input type="text" id="secIn" autocapitalize="characters" autocorrect="off" spellcheck="false" autocomplete="off" placeholder="XXXX-XXXX-XXXX-XXXX-XXXX" aria-label="Wiederherstellungscode"><button type="button" class="btn" id="secTry">Prüfen</button></div>
        <div class="err" id="secErr"></div>
        <p class="help"><button type="button" class="linkbtn" id="secNew">Ich finde ihn nicht – neuen Code erzeugen</button></p>`
        : `<p class="rc-warn">${ic('warn')}<span>Dein Code ist noch <b>nicht gesichert</b>. <button type="button" class="btn sm pri" id="secNew">Jetzt sichern</button></span></p>`}</section>
      <section class="sec-it"><h3><span class="sec-st ${I.exams_open ? 'no' : 'ok'}">${I.exams_open ? '2' : '✓'}</span> Prüfungen archiviert</h3>
        <p>${I.exams_open ? `<b>${I.exams_open}</b> beendete Prüfung${I.exams_open === 1 ? ' ist' : 'en sind'} noch nicht archiviert (oder seit dem Archivieren geändert). Ein Archiv sichert Aufgaben, Antworten und Noten als Datei. <a href="#/" data-secgo>Zu den Prüfungen</a> – dort zeigt ein roter Punkt, was fehlt.` : 'Alle beendeten Prüfungen sind archiviert.'}</p></section>
      <section class="sec-it"><h3><span class="sec-st ${I.coach_open ? 'no' : 'ok'}">${I.coach_open ? '3' : '✓'}</span> Coaching exportiert</h3>
        <p>${I.coach_open ? `In <b>${I.coach_open}</b> Coaching${I.coach_open === 1 ? '' : 's'} gibt es Gesprächsnotizen seit dem letzten Export. <a href="#/coaching" data-secgo>Zum Coaching</a> – dort „Exportieren“.` : 'Keine neuen Gesprächsnotizen seit dem letzten Export.'}</p></section>
      <div class="btns"><button type="button" class="btn pri" id="secDone">Erledigt – nächster Check ${next}</button><button type="button" class="btn ghost" id="secLater">Später</button></div>
      <p class="help" id="secHint"></p></div>`, { wide: true });
  const $ = s => d.el.querySelector(s);
  const okCode = () => { codeOk = true; $('#secCodeSt').textContent = '✓'; $('#secCodeSt').className = 'sec-st ok'; const r = $('#secCode .sec-row'); if (r) r.outerHTML = '<p class="good">✓ Der Code passt. Bewahre ihn weiter sicher auf.</p>'; $('#secErr') && ($('#secErr').textContent = ''); $('#secHint').textContent = ''; };
  $('#secTry')?.addEventListener('click', async () => {
    const b = $('#secTry'); b.disabled = true; $('#secErr').textContent = '';
    try { await K.unwrapPriv(S.keys.priv_rec, await K.fromRecovery($('#secIn').value, S.keys.rec_salt)); okCode(); }
    catch (e) { $('#secErr').textContent = 'Der Code passt nicht. Schau noch einmal nach – oder erzeuge einen neuen.'; }
    b.disabled = false;
  });
  $('#secIn')?.addEventListener('keydown', e => { if (e.key === 'Enter') $('#secTry').click(); });
  $('#secNew').onclick = async () => { d.el.style.visibility = 'hidden'; const ok = await renewCode(H); d.el.style.visibility = ''; if (ok) okCode(); };
  d.el.querySelectorAll('[data-secgo]').forEach(a => a.addEventListener('click', () => { try { sessionStorage.setItem(sk, '1'); } catch (e) { } d.close(); }));
  $('#secLater').onclick = () => { try { sessionStorage.setItem(sk, '1'); } catch (e) { } d.close(); };
  $('#secDone').onclick = async () => {
    if (!codeOk) { $('#secHint').innerHTML = '<span class="err">Prüf zuerst deinen Code (Punkt 1) – oder erzeuge einen neuen.</span>'; return; }
    try { S.user = (await api('sec_done')).user; d.close(); H.drawWho?.(); toast(`✓ Sicherheits-Check erledigt – der nächste kommt ${next}`); } catch (e) { toast('⚠ ' + esc(e.message)); }
  };
}
