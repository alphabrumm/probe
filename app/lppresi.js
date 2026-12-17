// probe – Presi im Lernpaket: eine HTML-Präsentation gehört zum Lernpfad (Eröffnung und Abschluss der Stunde).
// Verschlüsselt mit dem Schlüssel der Lehrkraft in lpaths.presi_enc – geht nie mit dem Lernpfad an die Kinder.
// Absprache für Folien: <section class="folie"> je Folie, die erste Abschlussfolie mit data-teil="abschluss";
// optional stellt die Präsentation probeFolie(n) und probeAktuell() bereit (sonst springt probe zur n-ten section.folie).
import { ic } from './icons.js';
import { analyze, play } from './presi.js';
import { PRESI_THEMES, PRESI_TH0, thOk } from './presithemes.js';

const MAXMB = 25;
const atKey = id => 'probe-presi-at-' + id;
const lastAt = id => { try { return +localStorage.getItem(atKey(id)) || 0; } catch (e) { return 0; } };

/** Präsentation (HTML) verschlüsselt am Lernpaket speichern; gibt meta.pr zurück */
export async function savePresi(H, lpId, { html, name, th }) {
  const { api, K, S } = H, pr = analyze(html, name); if (pr.k) pr.th = thOk(th || PRESI_TH0);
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
/** qr: QR-Folie nach der Eröffnung (nur aus einem Kurs mit Leih-iPads, siehe play in presi.js) */
/** start: Foliennummer oder 'ab' (erste Abschlussfolie); onClose: nach dem Schließen (Lernzeit: Eigenarbeit beginnt) */
export async function playLp(H, x, start = 1, { onClose = null, qr = null } = {}) {
  let p; try { p = await H.withBusy('Präsentation wird geöffnet …', () => loadPresi(H, x.id)); } catch (e) { H.toast('⚠ ' + H.esc(e.message)); return; }
  if (!p) { H.toast('Zu diesem Lernpaket gibt es noch keine Präsentation.'); return; }
  if (start === 'ab') start = p.pr?.ab || 1;
  play({ title: p.pr?.t || x.title || 'Präsentation', html: p.html }, onClose, { qr, start, ab: p.pr?.ab || 0, n: p.pr?.n || 0, th: p.pr?.th, onAt: n => { try { localStorage.setItem(atKey(x.id), String(n)); } catch (e) { } },
    onTheme: k => setTheme(H, x, k).catch(e => H.toast('⚠ ' + H.esc(e.message))) });
}
/** Theme einer Baukasten-Presi ändern (nur meta.pr.th, die Presi selbst bleibt) */
export async function setTheme(H, x, k) {
  const r = await H.api('lp_presi', { id: x.id, op: 'th', th: thOk(k) }); x.meta = { ...(x.meta || {}), pr: r.pr }; return r.pr;
}

/** Dialog „Presi“ am Lernpaket: zeigen (Eröffnung, Abschluss, ab Folie …), hinzufügen, ersetzen, entfernen */
export function presiDialog(H, x, { onChange, qr = null } = {}) {
  const { esc, dialog, toast, api, withBusy } = H, pr = x.meta?.pr;
  const d = dialog(`${ic('board')} Presi · ${esc(x.title || 'ohne Titel')}`, `<div class="lpp">
    ${pr ? `<div class="lpp-now"><b>${esc(pr.t || 'Präsentation')}</b><span class="help">${pr.n ? `${pr.n} Folien` : 'Folien nicht erkannt'}${pr.ab ? ` · Eröffnung Folie 1–${pr.ab - 1} · Abschluss ab Folie ${pr.ab}` : ''}</span></div>
      <div class="btns lpp-play"><button type="button" class="btn pri" data-st="1">${ic('play')} Eröffnung zeigen</button>${pr.ab ? `<button type="button" class="btn" data-st="${pr.ab}">${ic('play')} Abschluss zeigen</button>` : ''}
        ${lastAt(x.id) > 1 ? `<button type="button" class="btn" data-st="${lastAt(x.id)}">Weiter ab Folie ${lastAt(x.id)}</button>` : ''}
        <span class="lpp-ab"><label>ab Folie <input type="number" id="lppN" min="1" max="${pr.n || 999}" value="1" inputmode="numeric"></label><button type="button" class="btn" id="lppGo">${ic('play')}</button></span></div>
      ${pr.k ? `<label class="f lpp-th">Stil<select id="lppTh">${PRESI_THEMES.map(([k, n]) => `<option value="${k}"${thOk(pr.th) === k ? ' selected' : ''}>${n}</option>`).join('')}</select><span class="help">Das Aussehen legt probe um die Presi – jederzeit wechselbar, auch beim Zeigen über „Stil“.</span></label>` : ''}
      ${pr.n ? '' : '<p class="help">probe hat keine Folien mit <code>&lt;section class="folie"&gt;</code> gefunden – die Präsentation läuft trotzdem, nur „ab Folie …“ und „Abschluss“ gehen dann nicht.</p>'}`
    : '<p>Zu diesem Lernpaket gehört noch keine Präsentation. Eine Presi eröffnet die Stunde und schließt sie gemeinsam ab.</p>'}
    <div class="btns lpp-src"><button type="button" class="btn${pr ? '' : ' pri'}" id="lppKi" title="Die KI schreibt eine Presi passend zu diesem Lernpaket: Themengebiet mit Rückblick, ein Bild ohne Text zum Thema, Arbeitsauftrag, Sicherung – Folien bauen sich per Tippen auf">${ic('bolt')} ${pr ? 'Neu mit KI …' : 'Mit KI erstellen …'}</button><button type="button" class="btn" id="lppFile">${ic('upload')} ${pr ? 'Andere HTML-Datei …' : 'HTML-Datei wählen …'}</button><button type="button" class="btn" id="lppLocal">${ic('folder')} Aus dem Modul Presi …</button>${pr ? `<span class="sp"></span><button type="button" class="btn ghost danger" id="lppDel">${ic('trash')} Entfernen</button>` : ''}</div>
    <p class="help">Die Präsentation liegt verschlüsselt am Lernpaket – du hast sie auf jedem Gerät, die Kinder bekommen sie nie. Folien: <code>&lt;section class="folie"&gt;</code>, die erste Folie des Abschlusses mit <code>data-teil="abschluss"</code>. Höchstens ${MAXMB} MB.</p>
    <div class="err" id="lppErr"></div></div>`, { wide: true });
  const $ = s => d.el.querySelector(s), err = m => { $('#lppErr').textContent = m; };
  const done = async (html, name) => {
    if (new Blob([html]).size > MAXMB * 1024 * 1024) return err(`Die Datei ist zu groß (höchstens ${MAXMB} MB).`);
    try { const pr2 = await withBusy('Präsentation wird verschlüsselt gespeichert …', () => savePresi(H, x.id, { html, name })); x.meta = { ...(x.meta || {}), pr: pr2 }; d.close(); toast(`✓ Presi am Lernpaket gespeichert${pr2.n ? ` – ${pr2.n} Folien${pr2.ab ? `, Abschluss ab Folie ${pr2.ab}` : ''}` : ''}`, 5000); onChange?.(); }
    catch (e) { err(e.message); }
  };
  d.el.querySelectorAll('[data-st]').forEach(b => b.onclick = () => { d.close(); playLp(H, x, +b.dataset.st, { qr }); });
  $('#lppTh') && ($('#lppTh').onchange = async e => { try { await setTheme(H, x, e.target.value); toast(`✓ Stil: ${esc(e.target.selectedOptions[0].textContent)}`); onChange?.(); } catch (er) { err(er.message); } });
  $('#lppGo') && ($('#lppGo').onclick = () => { const n = Math.max(1, Math.min(+$('#lppN').value || 1, pr?.n || 999)); d.close(); playLp(H, x, n, { qr }); });
  $('#lppKi').onclick = () => { if (pr && !confirm('Die bisherige Presi wird durch die neue ersetzt, sobald du die Antwort der KI übernimmst. Weiter?')) return; d.close(); kiPresi(H, x, { onChange }); };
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

/** zuletzt gewähltes Format der KI-Presi (16:9 oder 4:3), gemerkt in diesem Browser */
export function presiFmt(v) { try { if (v) localStorage.setItem('probe-presi-fmt', v); return localStorage.getItem('probe-presi-fmt') === '4:3' ? '4:3' : '16:9'; } catch (e) { return v || '16:9'; } }
/** Presi mit KI zu einem BESTEHENDEN Lernpaket: Vorstunde wählen (vorausgewählt nach Fach, Jahrgangsstufe und zuletzt gelaufener Einheit),
    Prompt kopieren, Antwort einfügen. An die KI gehen der Lernpfad als Text und von der Vorstunde nur Titel, Stationen und Merksätze. */
export async function kiPresi(H, x, { onChange } = {}) {
  const { esc, dialog, toast, api, K, S, withBusy } = H;
  const [{ kiBtn, kiSteps, kiCopy }, T, PL] = await Promise.all([import('../vendor/pathfinder/core/pfki.js'), import('../vendor/pathfinder/core/pftext.js'), import('./plenum.js')]);
  let doc, V; try { const { item } = await api('lp_get', { id: x.id }); doc = await K.open(S.priv, item.doc_enc); V = await PL.vorstundeHost(H, { notId: x.id }); } catch (er) { return toast('⚠ ' + esc(er.message)); }
  const fach = doc.meta?.fach || x.meta?.fach || '', jg = +(doc.meta?.jg || x.meta?.jg) || 0, low = v => String(v || '').trim().toLowerCase();
  const rank = p => (low(p.fach) === low(fach) ? 0 : 2) + (p.jg === jg ? 0 : 1), L = [...V.pakete].sort((a, b) => rank(a) - rank(b) || b.upd - a.upd);
  const d = dialog(`${ic('bolt')} Presi mit KI · ${esc(x.title || 'ohne Titel')}`, `<p class="help">Die KI schreibt zu „${esc(x.title || '')}“ eine Presi für Eröffnung und Abschluss der Lernzeit: Themengebiet mit Rückblick auf die Vorstunde in Schlagworten, ein Bild ohne Text zum Thema der Stunde (nichts wird vorweggenommen – du erzählst, so viel du willst), Arbeitsauftrag – und zum Schluss Sicherung und Fragen. Folien bauen sich per Tippen auf. Das Lernpaket selbst bleibt, wie es ist.</p>
    <label class="f">Format<select id="kpF"><option value="16:9">16:9 – Breitbild</option><option value="4:3">4:3 – Beamer im alten Format</option></select></label>
    <label class="f">Stil<select id="kpT">${PRESI_THEMES.map(([k, n]) => `<option value="${k}"${k === PRESI_TH0 ? ' selected' : ''}>${n}</option>`).join('')}</select><span class="help">Legt probe um die Presi – später jederzeit wechselbar.</span></label>
    <label class="f">Vorstunde<select id="kpV"><option value="">– keins: neues Thema –</option>${L.map(p => `<option value="${p.id}">${esc(p.title || 'ohne Titel')}${p.fach || p.jg ? ` · ${esc([p.fach, p.jg ? p.jg + '. Jgst.' : ''].filter(Boolean).join(', '))}` : ''}</option>`).join('')}</select><span class="help" id="kpVh">Vorauswahl wird gesucht …</span></label>
    ${kiSteps({ copy: kiBtn('Prompt kopieren', { attrs: 'id="kpCopy"' }) })}
    <textarea id="kpIn" rows="7" spellcheck="false" aria-label="Antwort der KI" placeholder="<!DOCTYPE html>&#10;<html lang=&quot;de&quot;> …"></textarea>
    <div class="err" id="err"></div><div class="btns"><button class="btn" data-close>Abbrechen</button><button class="btn pri" id="kpGo" disabled>Übernehmen</button></div>`, { wide: true });
  const $ = s => d.el.querySelector(s); let vorher = '', vp = null;
  $('#kpF').value = presiFmt(); $('#kpF').onchange = e => presiFmt(e.target.value);
  const recap = id => { vorher = ''; $('#kpVh').textContent = id ? 'Vorstunde wird gelesen …' : 'Ohne Vorstunde: Der Rückblick greift das Vorwissen zum Thema auf.'; if (!id) return;
    vp = V.vorherLp(+id).then(v => { if ($('#kpV').value === String(id)) { vorher = v || ''; $('#kpVh').textContent = v ? `Rückblick auf: ${v.split('\n')[0].slice(0, 140)}` : 'Die Vorstunde ließ sich nicht lesen.'; } }).finally(() => { vp = null; }); };
  V.zuletzt({ fach, jg }).catch(() => null).then(id => { const pick = id || L.find(p => low(p.fach) === low(fach) && p.jg === jg)?.id || ''; if (!$('#kpV').dataset.hand) { $('#kpV').value = pick ? String(pick) : ''; recap($('#kpV').value); } });
  $('#kpV').onchange = e => { e.target.dataset.hand = '1'; recap(e.target.value); };
  $('#kpIn').oninput = () => { $('#kpGo').disabled = !T.presiOf($('#kpIn').value); };
  $('#kpCopy').onclick = async () => { if (vp) await vp;
    const p = T.presiPrompt({ fmt: $('#kpF').value, gebiet: String(doc.meta?.lbt || '').replace(/^[\w.]*\d[\w.]*\s+/, ''), text: T.docToText(doc.design ? doc : { ...doc, design: { pal: 0, font: 'Standard' } }, { palettes: [], plugins: [], figures: {} }), art: doc.form, vorher, challenge: !!x.meta?.ch, fach, klasse: jg ? `Gymnasium in Bayern, Jahrgangsstufe ${jg}` : '', min: +doc.meta?.min || 45 });
    await kiCopy($('#kpCopy'), p, { wait: 'mit der Presi fertig ist', answer: $('#kpIn') }); };
  $('#kpGo').onclick = async () => { const html = T.presiOf($('#kpIn').value); if (!html) return; $('#kpGo').disabled = true;
    try { const pr2 = await withBusy('Presi wird verschlüsselt gespeichert …', () => savePresi(H, x.id, { html, name: 'Presi (KI).html', th: $('#kpT').value })); x.meta = { ...(x.meta || {}), pr: pr2 }; d.close();
      toast(`✓ Presi gespeichert${pr2.n ? ` – ${pr2.n} Folien${pr2.ab ? `, Abschluss ab Folie ${pr2.ab}` : ''}` : ''}`, 5000); onChange?.(); playLp(H, x, 1); }
    catch (er) { $('#err').textContent = er.message; $('#kpGo').disabled = false; } };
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
