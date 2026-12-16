// probe – Presi im Lernpaket: eine HTML-Präsentation gehört zum Lernpfad (Eröffnung und Abschluss der Stunde).
// Verschlüsselt mit dem Schlüssel der Lehrkraft in lpaths.presi_enc – geht nie mit dem Lernpfad an die Kinder.
// Absprache für Folien: <section class="folie"> je Folie, die erste Abschlussfolie mit data-teil="abschluss";
// optional stellt die Präsentation probeFolie(n) und probeAktuell() bereit (sonst springt probe zur n-ten section.folie).
import { ic } from './icons.js';
import { analyze, play } from './presi.js';

const MAXMB = 25;
const atKey = id => 'probe-presi-at-' + id;
const lastAt = id => { try { return +localStorage.getItem(atKey(id)) || 0; } catch (e) { return 0; } };

/** Präsentation (HTML) verschlüsselt am Lernpaket speichern; gibt meta.pr zurück */
export async function savePresi(H, lpId, { html, name }) {
  const { api, K, S } = H, pr = analyze(html, name);
  const presi_enc = await K.seal(S.keys.pub_key, { v: 1, name: name || '', html });
  return (await api('lp_presi', { id: lpId, op: 'save', presi_enc, pr })).pr;
}
/** Präsentation des Lernpakets laden (entschlüsselt) */
export async function loadPresi(H, lpId) {
  const { api, K, S } = H, r = await api('lp_presi', { id: lpId, op: 'get' });
  if (!r.presi_enc) return null;
  const d = await K.open(S.priv, r.presi_enc);
  return { ...d, pr: r.pr || analyze(d.html, d.name) };
}
/** abspielen ab Folie start (merkt sich die letzte Folie auf diesem Gerät) */
/** start: Foliennummer oder 'ab' (erste Abschlussfolie); onClose: nach dem Schließen (Lernzeit: Eigenarbeit beginnt) */
export async function playLp(H, x, start = 1, { onClose = null } = {}) {
  let p; try { p = await H.withBusy('Präsentation wird geöffnet …', () => loadPresi(H, x.id)); } catch (e) { H.toast('⚠ ' + H.esc(e.message)); return; }
  if (!p) { H.toast('Zu diesem Lernpaket gibt es noch keine Präsentation.'); return; }
  if (start === 'ab') start = p.pr?.ab || 1;
  play({ title: p.pr?.t || x.title || 'Präsentation', html: p.html }, onClose, { start, ab: p.pr?.ab || 0, n: p.pr?.n || 0, onAt: n => { try { localStorage.setItem(atKey(x.id), String(n)); } catch (e) { } } });
}

/** Dialog „Presi“ am Lernpaket: zeigen (Eröffnung, Abschluss, ab Folie …), hinzufügen, ersetzen, entfernen */
export function presiDialog(H, x, { onChange } = {}) {
  const { esc, dialog, toast, api, withBusy } = H, pr = x.meta?.pr;
  const d = dialog(`${ic('board')} Presi · ${esc(x.title || 'ohne Titel')}`, `<div class="lpp">
    ${pr ? `<div class="lpp-now"><b>${esc(pr.t || 'Präsentation')}</b><span class="help">${pr.n ? `${pr.n} Folien` : 'Folien nicht erkannt'}${pr.ab ? ` · Eröffnung Folie 1–${pr.ab - 1} · Abschluss ab Folie ${pr.ab}` : ''}</span></div>
      <div class="btns lpp-play"><button type="button" class="btn pri" data-st="1">${ic('play')} Eröffnung zeigen</button>${pr.ab ? `<button type="button" class="btn" data-st="${pr.ab}">${ic('play')} Abschluss zeigen</button>` : ''}
        ${lastAt(x.id) > 1 ? `<button type="button" class="btn" data-st="${lastAt(x.id)}">Weiter ab Folie ${lastAt(x.id)}</button>` : ''}
        <span class="lpp-ab"><label>ab Folie <input type="number" id="lppN" min="1" max="${pr.n || 999}" value="1" inputmode="numeric"></label><button type="button" class="btn" id="lppGo">${ic('play')}</button></span></div>
      ${pr.n ? '' : '<p class="help">probe hat keine Folien mit <code>&lt;section class="folie"&gt;</code> gefunden – die Präsentation läuft trotzdem, nur „ab Folie …“ und „Abschluss“ gehen dann nicht.</p>'}`
    : '<p>Zu diesem Lernpaket gehört noch keine Präsentation. Eine Presi eröffnet die Stunde und schließt sie gemeinsam ab.</p>'}
    <div class="btns lpp-src"><button type="button" class="btn" id="lppFile">${ic('upload')} ${pr ? 'Andere HTML-Datei …' : 'HTML-Datei wählen …'}</button><button type="button" class="btn" id="lppLocal">${ic('folder')} Aus dem Modul Presi …</button>${pr ? `<span class="sp"></span><button type="button" class="btn ghost danger" id="lppDel">${ic('trash')} Entfernen</button>` : ''}</div>
    <p class="help">Die Präsentation liegt verschlüsselt am Lernpaket – du hast sie auf jedem Gerät, die Kinder bekommen sie nie. Folien: <code>&lt;section class="folie"&gt;</code>, die erste Folie des Abschlusses mit <code>data-teil="abschluss"</code>. Höchstens ${MAXMB} MB.</p>
    <div class="err" id="lppErr"></div></div>`, { wide: true });
  const $ = s => d.el.querySelector(s), err = m => { $('#lppErr').textContent = m; };
  const done = async (html, name) => {
    if (new Blob([html]).size > MAXMB * 1024 * 1024) return err(`Die Datei ist zu groß (höchstens ${MAXMB} MB).`);
    try { const pr2 = await withBusy('Präsentation wird verschlüsselt gespeichert …', () => savePresi(H, x.id, { html, name })); x.meta = { ...(x.meta || {}), pr: pr2 }; d.close(); toast(`✓ Presi am Lernpaket gespeichert${pr2.n ? ` – ${pr2.n} Folien${pr2.ab ? `, Abschluss ab Folie ${pr2.ab}` : ''}` : ''}`, 5000); onChange?.(); }
    catch (e) { err(e.message); }
  };
  d.el.querySelectorAll('[data-st]').forEach(b => b.onclick = () => { d.close(); playLp(H, x, +b.dataset.st); });
  $('#lppGo') && ($('#lppGo').onclick = () => { const n = Math.max(1, Math.min(+$('#lppN').value || 1, pr?.n || 999)); d.close(); playLp(H, x, n); });
  $('#lppFile').onclick = () => H.pickFile('.html,.htm,text/html', async f => { if (!/\.html?$/i.test(f.name) && f.type !== 'text/html') return err('Bitte eine HTML-Datei wählen (.html).'); done(await f.text(), f.name); });
  $('#lppLocal').onclick = async () => {
    let L = []; try { L = await (await import('./presi.js')).localList(H.S.user.id); } catch (e) { }
    if (!L.length) return err('Im Modul Presi liegt auf diesem Gerät noch keine Präsentation.');
    $('.lpp-src').insertAdjacentHTML('afterend', `<div class="lpp-loc">${L.map((p, i) => `<button type="button" class="btn" data-loc="${i}">${esc(p.title)} <span class="help">${esc(p.name)}</span></button>`).join('')}</div>`);
    d.el.querySelectorAll('[data-loc]').forEach(b => b.onclick = () => { const p = L[+b.dataset.loc]; done(p.html, p.name); });
    $('#lppLocal').disabled = true;
  };
  $('#lppDel') && ($('#lppDel').onclick = async () => {
    if (!confirm('Präsentation von diesem Lernpaket entfernen? Im Modul Presi bleibt sie, falls sie dort liegt.')) return;
    try { await api('lp_presi', { id: x.id, op: 'del' }); delete x.meta.pr; d.close(); toast('Presi entfernt'); onChange?.(); } catch (e) { err(e.message); }
  });
}

/** aus dem Modul Presi: eine Präsentation an ein Lernpaket hängen */
export async function toLernpaket(H, p) {
  const { esc, dialog, toast, api } = H;
  let L = []; try { L = (await api('lp_list')).items.map(x => ({ ...x, meta: typeof x.meta === 'string' ? JSON.parse(x.meta || 'null') || {} : x.meta || {} })); } catch (e) { toast('⚠ ' + esc(e.message)); return; }
  L = L.filter(x => ['lernpfad', 'challenge'].includes(x.form) && !x.meta.arch && !x.meta.ki && !x.meta.leer);
  const d = dialog(`${ic('board')} „${esc(p.title)}“ an ein Lernpaket hängen`, L.length ? `<p class="help">Die Präsentation wird verschlüsselt am Lernpaket gespeichert – dann hast du sie auf jedem Gerät. Hat das Lernpaket schon eine, wird sie ersetzt.</p>
    <input type="search" id="tlpQ" placeholder="Lernpaket suchen" aria-label="Lernpaket suchen"><div class="lpp-pick">${L.map(x => `<button type="button" class="btn" data-lp="${x.id}" data-q="${esc((x.title + ' ' + (x.meta.fach || '') + ' ' + (x.meta.lbt || '')).toLowerCase())}"><b>${esc(x.title || 'ohne Titel')}</b> <span class="help">${esc([x.meta.fach, x.meta.jg ? x.meta.jg + '. Jgst.' : ''].filter(Boolean).join(' · '))}${x.meta.pr ? ' · hat schon eine Presi' : ''}</span></button>`).join('')}</div><div class="err" id="tlpErr"></div>`
    : '<p>Du hast noch kein Lernpaket mit Lernpfad oder Challenge (Modul Unterricht).</p>', { wide: true });
  const q = d.el.querySelector('#tlpQ'); if (q) q.oninput = () => d.el.querySelectorAll('[data-lp]').forEach(b => { b.hidden = !b.dataset.q.includes(q.value.trim().toLowerCase()); });
  d.el.querySelectorAll('[data-lp]').forEach(b => b.onclick = async () => {
    const x = L.find(y => y.id === +b.dataset.lp); if (x.meta.pr && !confirm(`„${x.title}“ hat schon eine Präsentation. Ersetzen?`)) return;
    try { const pr = await H.withBusy('Präsentation wird verschlüsselt gespeichert …', () => savePresi(H, x.id, { html: p.html, name: p.name })); d.close(); toast(`✓ An „${esc(x.title)}“ gehängt${pr.n ? ` – ${pr.n} Folien` : ''}`, 5000); }
    catch (e) { d.el.querySelector('#tlpErr').textContent = e.message; }
  });
}
