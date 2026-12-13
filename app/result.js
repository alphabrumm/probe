// probe – Ergebnisseite für Schüler: e.html#ERGEBNISCODE
// Aus dem Code entstehen Bericht-ID und Schlüssel; der Server kennt weder Namen noch Noten. Kommentare gehen verschlüsselt an die Lehrkraft.
import './icons.js';
import * as K from './crypto.js';
import { ensureCss } from './handview.js';
import { reportHtml } from './reportview.js';

const $ = (s, r = document) => r.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const main = $('#main');
const fmt = x => String(Math.round((+x || 0) * 100) / 100).replace('.', ',');
const fmtDate = d => d ? new Date(d + 'T12:00:00').toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' }) : '';

async function api(a, data) {
  let r, j;
  try { r = await fetch('api.php', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ a, ...data }), cache: 'no-store' }); j = await r.json(); }
  catch (e) { throw new Error('Keine Verbindung zum Server.'); }
  if (!j.ok) throw new Error(j.error || 'Fehler');
  return j;
}

function ask(msg = '') {
  main.innerHTML = `<div class="center"><form class="card narrow stack" id="f"><img class="hero-ic" src="app/themes/gelb.svg" alt=""><h1 class="tc">Mein Ergebnis</h1>
    <p class="help tc">Gib deinen Ergebniscode ein – vom Kärtchen deiner Lehrkraft oder von deinem Screenshot.</p>
    <label class="f">Ergebniscode<input type="text" id="c" autocapitalize="characters" autocomplete="off" spellcheck="false" placeholder="XXXX-XXXX-XXXX"></label>
    <div class="err">${esc(msg)}</div><button class="btn pri">Ergebnis öffnen</button></form></div>`;
  $('#c').focus();
  $('#f').onsubmit = ev => { ev.preventDefault(); location.hash = K.normResult($('#c').value).match(/.{1,4}/g)?.join('-') || ''; };
}

async function show() {
  ensureCss();
  const code = decodeURIComponent(location.hash.slice(1));
  // Code nicht in der Adresse lassen: sonst steht er im Verlauf von Safari (geteiltes iPad: das nächste Kind könnte die Seite wieder öffnen)
  if (location.hash) history.replaceState(null, '', location.pathname + location.search);
  if (!K.normResult(code)) return ask();
  main.innerHTML = '<div class="center">Ergebnis wird geladen …</div>';
  let R, rid, key;
  try {
    ({ rid, key } = await K.reportKeys(code));
    const r = await api('r_get', { rid });
    R = await K.openSym(key, r.report_enc); R.expires = r.expires;
  } catch (e) { return ask(e.message); }
  main.innerHTML = `<div class="card stack">${reportHtml(R, { comments: true, actions: `<div class="btns no-print">${R.dk ? '<button class="btn pri" id="look">👁 Prüfung ansehen</button>' : ''}${R.leih ? '' : '<button class="btn" id="pr">🖨 Als PDF sichern</button>'}<button class="btn" id="fertig" title="Ergebnis vom Bildschirm nehmen">✓ Fertig – schließen</button><span class="help">Diese Seite ist nur bis ${new Date(R.expires * 1000).toLocaleDateString('de-DE')} abrufbar.</span></div>` })}</div>`;
  $('#pr') && ($('#pr').onclick = () => print());
  // „Fertig“ und nach 10 Minuten ohne Eingabe: Ergebnis vom Bildschirm nehmen (geteilte iPads: das nächste Kind sieht nichts)
  const wipe = () => { clearTimeout(idleT); ['pointerdown', 'keydown', 'scroll'].forEach(t => removeEventListener(t, bump, true)); main.innerHTML = ''; ask(); };
  let idleT = 0; const bump = () => { clearTimeout(idleT); idleT = setTimeout(wipe, 10 * 60e3); };
  ['pointerdown', 'keydown', 'scroll'].forEach(t => addEventListener(t, bump, true)); bump();
  $('#fertig').onclick = wipe;
  $('#look') && ($('#look').onclick = async ev => {
    const b = ev.currentTarget; b.disabled = true;
    try { const r = await api('r_doc', { rid }); look(await K.openExamDoc(R.dk, r.doc_enc)); }
    catch (e) { alert(e.message); } finally { b.disabled = false; }
  });
  main.onclick = async ev => {
    const b = ev.target.closest('[data-send]'); if (!b) return;
    const box = b.closest('.cm'), t = R.items[+box.dataset.i], text = $('textarea', box).value.trim(); if (!text) return;
    b.disabled = true;
    try { await api('r_comment', { rid, comment_enc: await K.seal(R.pub, { task: t.id, title: t.title, text, name: R.name, at: Date.now() }) }); $('.st', box).innerHTML = '<span class="sent">✓ gesendet</span>'; $('textarea', box).value = ''; }
    catch (e) { $('.st', box).textContent = e.message; }
    finally { b.disabled = false; }
  };
}
/** Prüfung mit Musterlösung: pathfinder schreibgeschützt (Ansicht mit Lösungen + Vorschau zum Ausprobieren), ohne Export */
function look(doc) {
  const wrap = document.createElement('div'); wrap.className = 'editor';
  wrap.innerHTML = '<iframe src="editor.html" title="Prüfung mit Musterlösung"></iframe>';
  document.body.appendChild(wrap); document.body.style.overflow = 'hidden';
  const fr = wrap.querySelector('iframe');
  const close = () => { wrap.remove(); document.body.style.overflow = ''; clean(); };
  const onMsg = ev => {
    if (ev.source !== fr.contentWindow || ev.data?.probeEditor !== 'ready') return; removeEventListener('message', onMsg);
    fr.contentWindow.probeEdit({ doc, readOnly: true, readOnlyLabel: 'Prüfung mit Musterlösung', readOnlyTitle: '„Mit Lösungen“ zeigt die Musterlösung, „Vorschau“ lässt dich die Aufgaben noch einmal selbst lösen.',
      host: { done: close, doneLabel: 'Schließen', doneTitle: 'Zurück zu meinem Ergebnis' } });
  };
  addEventListener('message', onMsg);
}
/** pathfinder legt im Browser Kopien an – nach dem Ansehen wieder entfernen */
function clean() { try { for (const k of Object.keys(localStorage)) if (/^probe\.(doc\.|docs$|cur$)|^pathfinder\.vorschau\./.test(k)) localStorage.removeItem(k); } catch (e) { } }
addEventListener('hashchange', show);
show();
