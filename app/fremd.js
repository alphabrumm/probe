// probe – fremde HTML-Lernpfade (Lehrkraft): eine HTML-Seite, die z. B. eine andere KI gebaut hat, als Unterrichtseinheit nutzen.
// Material „html“ (unter „Lernpfade“, Label „HTML · fremd“): { form: 'html', title, meta, app: { html, m }, lernpfad: null, fremd: { name, size, at, scan }, conv?, prev? }
//  - läuft in Play wie eine probe-App ohne Lernpfad, abgeschottet und ohne Netz (fremdrt.js)
//  - „Konvertieren“: Prompt für eine fremde KI → (a) Lernpfad im PathFinder-Format (Import-Dialog von PathFinder) oder
//    (b) dieselbe Seite mit probe-Anbindung (Fortschritt, Stand). Eine offene Umwandlung bleibt an der Kachel („Umwandlung offen“, doc.conv),
//    auch nach Neuladen oder auf einem anderen Gerät – sie liegt verschlüsselt beim Lernpfad.
// Nie für Prüfungen: fremdes JavaScript lässt sich nicht verlässlich bewerten.
import { checkApp, readManifest, readAppAnswer, mountApp } from '../vendor/pathfinder/core/pfpapp.js';
import { speaksProbe, runtimeHtml } from './fremdrt.js';
import { ic } from './icons.js';

const $ = (s, r = document) => r.querySelector(s);
const plain = s => String(s || '').replace(/<[^>]*>/g, '').trim();
const MAX = 12e6; // wie probe-Apps
const kb = n => n >= 1e6 ? (Math.round(n / 1e5) / 10).toString().replace('.', ',') + ' MB' : Math.max(1, Math.round(n / 1000)) + ' KB';

/** HTML-Seite, die kein aus PathFinder exportierter Lernpfad ist? */
export const isForeign = t => /<(html|body|head|div|script|main|section)\b/i.test(String(t || '').slice(0, 200000)) && !/id="pf-doc"/.test(t);

export function titleOf(html, fname = '') {
  const t = (String(html).match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1] || (String(html).match(/<h1[^>]*>([\s\S]*?)<\/h1>/i) || [])[1] || '';
  const x = plain(t).replace(/&amp;/g, '&').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
  return (x || String(fname).replace(/\.html?$/i, '').replace(/[_-]+/g, ' ').trim() || 'HTML-Seite').slice(0, 120);
}

/** Was läuft in probe nicht (abgeschotteter Rahmen ohne Netz)? → { ext: [{ url, kind }], net, idb, storage, dialogs, frames, bridge, size } */
export function scanHtml(html) {
  const h = String(html || ''), ext = [], seen = new Set();
  const add = (url, kind) => { url = url.replace(/&amp;/g, '&'); if (url.startsWith('//')) url = 'https:' + url; if (!/^https?:\/\//i.test(url) || seen.has(url)) return; seen.add(url); ext.push({ url, kind }); };
  for (const m of h.matchAll(/<script\b[^>]*\bsrc\s*=\s*["']([^"']+)["']/gi)) add(m[1], 'script');
  for (const m of h.matchAll(/<link\b[^>]*>/gi)) { const href = (m[0].match(/\bhref\s*=\s*["']([^"']+)["']/i) || [])[1]; if (!href) continue; const rel = (m[0].match(/\brel\s*=\s*["']([^"']+)["']/i) || [])[1] || '';
    if (/stylesheet/i.test(rel)) add(href, 'css'); else if (/preload|modulepreload/i.test(rel)) add(href, /\.css(\?|$)/i.test(href) ? 'css' : 'other'); }
  for (const m of h.matchAll(/<(img|audio|video|source)\b[^>]*\bsrc\s*=\s*["']([^"']+)["']/gi)) add(m[2], 'media');
  for (const m of h.matchAll(/@import\s+(?:url\()?\s*["']?(https?:[^"')\s]+)/gi)) add(m[1], 'css');
  for (const m of h.matchAll(/url\(\s*["']?((?:https?:)?\/\/[^"')]+)["']?\s*\)/gi)) add(m[1], 'media');
  for (const m of h.matchAll(/\bimport\s+(?:[\w*{}\s,]+from\s+)?["'](https?:\/\/[^"']+)["']/g)) add(m[1], 'module');
  const frames = [...h.matchAll(/<iframe\b[^>]*\bsrc\s*=\s*["']([^"']+)["']/gi)].map(m => m[1]).filter(u => /^(https?:)?\/\//i.test(u));
  return { ext, frames, size: h.length, bridge: speaksProbe(h),
    net: /\bfetch\s*\(|XMLHttpRequest|new\s+WebSocket|navigator\.sendBeacon|new\s+EventSource/.test(h),
    idb: /indexedDB|document\.cookie/.test(h), storage: /localStorage|sessionStorage/.test(h), dialogs: /\b(alert|confirm|prompt)\s*\(/.test(h) };
}

/** Bericht für die Lehrkraft: was geht, was nicht */
export function scanList(esc, s) {
  const L = [];
  if (s.bridge) L.push(['good', 'Spricht das probe-Protokoll: Stand und Fortschritt erscheinen im Dashboard.']);
  else {
    L.push(['', 'Ohne probe-Anbindung: Du siehst im Dashboard, wer die Seite offen hat, Fokus-Wechsel und Abgaben – aber keinen Fortschritt in Prozent.']);
    if (s.storage) L.push(['good', 'Speichert ihren Stand im Browser (localStorage) – probe übernimmt das und sichert ihn verschlüsselt.']);
  }
  if (s.ext.length) L.push(['bad', `Lädt ${s.ext.length} Datei${s.ext.length === 1 ? '' : 'en'} aus dem Internet (z. B. ${esc(new URL(s.ext[0].url).host)}). Das ist in probe gesperrt – ohne Einbetten fehlen Gestaltung oder Funktionen.`]);
  if (s.frames.length) L.push(['bad', `Bindet ${s.frames.length} fremde Seite${s.frames.length === 1 ? '' : 'n'} ein (z. B. Videos) – die bleiben leer.`]);
  if (s.net) L.push(['bad', 'Verbindet sich selbst mit dem Internet (fetch o. Ä.) – das ist gesperrt.']);
  if (s.idb) L.push(['warn', 'Nutzt IndexedDB oder Cookies – das gibt es im abgeschotteten Rahmen nicht.']);
  if (s.dialogs) L.push(['', 'Meldungen mit alert/confirm erscheinen als kleiner Hinweis in der Seite.']);
  return `<ul class="fr-scan">${L.map(([c, t]) => `<li class="${c}">${t}</li>`).join('')}</ul>`;
}

/* ---------- Externe Dateien einbetten (einmalig im Browser der Lehrkraft; die Schüler-Geräte verbinden sich nie mit fremden Servern) ---------- */
const b64 = async blob => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = () => no(r.error); r.readAsDataURL(blob); });
async function get(url, as = 'text') {
  const r = await fetch(url, { mode: 'cors', credentials: 'omit', referrerPolicy: 'no-referrer' }); if (!r.ok) throw new Error('HTTP ' + r.status);
  return as === 'blob' ? r.blob() : r.text();
}
/** url(...) in CSS auflösen und als data: einbetten (Schriften, Bilder; je höchstens 3 MB) */
async function inlineCss(css, base, failed, depth = 0) {
  let out = css;
  if (depth < 2) for (const m of [...css.matchAll(/@import\s+(?:url\()?\s*["']?([^"')\s;]+)["']?\s*\)?[^;]*;/gi)]) {
    try { const u = new URL(m[1], base).href; out = out.replace(m[0], await inlineCss(await get(u), u, failed, depth + 1)); } catch (e) { failed.push(m[1]); } }
  for (const m of [...new Set([...out.matchAll(/url\(\s*["']?([^"')]+)["']?\s*\)/gi)].map(x => x[1]))]) {
    if (/^(data:|blob:|#)/i.test(m)) continue;
    try { const u = new URL(m, base).href, b = await get(u, 'blob'); if (b.size > 3e6) throw new Error('zu groß'); const d = await b64(b); out = out.split(m).join(d); } catch (e) { failed.push(m); }
  }
  return out;
}
/** Skripte, Stylesheets, Bilder und Schriften aus dem Internet in die Seite holen → { html, done, failed } */
export async function embedExternal(html, onStep = () => { }) {
  let h = String(html), done = 0; const failed = [];
  const tags = [...h.matchAll(/<script\b[^>]*\bsrc\s*=\s*["']((?:https?:)?\/\/[^"']+)["'][^>]*>\s*<\/script>/gi), ...h.matchAll(/<link\b[^>]*>/gi), ...h.matchAll(/<(img|audio|video|source)\b[^>]*\bsrc\s*=\s*["']((?:https?:)?\/\/[^"']+)["'][^>]*>/gi)];
  let i = 0;
  for (const m of tags) {
    const tag = m[0]; onStep(++i, tags.length);
    try {
      if (/^<script/i.test(tag)) {
        const u = new URL(m[1].startsWith('//') ? 'https:' + m[1] : m[1]).href, js = await get(u);
        const attrs = tag.replace(/^<script\b|>[\s\S]*$/gi, '').replace(/\s(src|integrity|crossorigin|async|defer|referrerpolicy)(\s*=\s*["'][^"']*["'])?/gi, '');
        h = h.replace(tag, `<script${attrs}>/* eingebettet aus ${u.replace(/\*\//g, '')} */\n${js.replace(/<\/script/gi, '<\\/script')}\n</script>`); done++;
      } else if (/^<link/i.test(tag)) {
        const href = (tag.match(/\bhref\s*=\s*["']([^"']+)["']/i) || [])[1], rel = (tag.match(/\brel\s*=\s*["']([^"']+)["']/i) || [])[1] || '';
        if (!href || !/^(https?:)?\/\//i.test(href)) continue;
        if (!/stylesheet/i.test(rel)) { if (/preconnect|dns-prefetch|preload|modulepreload/i.test(rel)) h = h.replace(tag, ''); continue; }
        const u = new URL(href.startsWith('//') ? 'https:' + href : href).href, css = await inlineCss(await get(u), u, failed);
        h = h.replace(tag, `<style>/* eingebettet aus ${u.replace(/\*\//g, '')} */\n${css.replace(/<\/style/gi, '<\\/style')}\n</style>`); done++;
      } else {
        const u = new URL(m[2].startsWith('//') ? 'https:' + m[2] : m[2]).href, b = await get(u, 'blob'); if (b.size > 5e6) throw new Error('zu groß');
        h = h.replace(tag, tag.replace(m[2], await b64(b))); done++;
      }
    } catch (e) { failed.push(m[1] || m[2] || (tag.match(/href\s*=\s*["']([^"']+)/i) || [])[1] || tag.slice(0, 60)); }
  }
  // url(http…) und @import direkt im <style> der Seite
  for (const m of [...h.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)]) {
    if (!/(url\(\s*["']?(https?:)?\/\/|@import)/i.test(m[1])) continue;
    const c = await inlineCss(m[1], location.href, failed); if (c !== m[1]) { h = h.replace(m[1], c); done++; }
  }
  return { html: h, done, failed: [...new Set(failed)] };
}

/** Material aus einer HTML-Datei */
export function material(name, html) {
  const title = titleOf(html, name);
  return { form: 'html', title, meta: {}, app: { html, m: { name: title, icon: '', events: [] } }, lernpfad: null, fremd: { name: String(name || 'seite.html').slice(0, 120), size: html.length, at: Date.now(), scan: scanHtml(html) } };
}

/** Datei ist eine fremde HTML-Seite: Bericht, ggf. einbetten, dann speichern (und auf Wunsch gleich umwandeln) */
export function uploadDialog(H, fname, html, { save, onSaved, convert }) {
  const { esc, dialog, toast, withBusy } = H;
  if (html.length > MAX) { toast(`Die Seite ist zu groß (${kb(html.length)}, höchstens 12 MB).`, 6000); return; }
  let cur = html, s = scanHtml(cur);
  const d = dialog(`${ic('file')} Fremde HTML-Seite einlesen`, `<p class="help">„${esc(fname)}“ ist kein PathFinder-Lernpfad, sondern eine eigene HTML-Seite (z. B. von einer anderen KI gebaut). probe kann sie als <b>HTML-Einheit</b> im Unterricht starten – abgeschottet und ohne Internet, ohne Zugriff auf probe.</p>
    <div id="frRep"></div>
    <label class="f">Titel<input type="text" id="frT" value="${esc(titleOf(cur, fname))}" maxlength="120"></label>
    <div class="err" id="err"></div>
    <div class="btns"><button class="btn" id="frEmb" hidden title="Lädt die Dateien jetzt einmal in deinem Browser und baut sie in die Seite ein">${ic('download')} Dateien aus dem Internet einbetten</button><span class="sp"></span>
      <button class="btn" id="frConv" title="Speichern und gleich mit einer KI in einen probe-Lernpfad umwandeln (das Original bleibt)">${ic('swap')} Speichern + konvertieren</button><button class="btn pri" id="go">${ic('check')} Speichern</button></div>`);
  const E = q => $(q, d.el);
  const draw = () => { E('#frRep').innerHTML = `<p class="help" style="margin:0 0 4px">${kb(cur.length)}</p>${scanList(esc, s)}`; E('#frEmb').hidden = !s.ext.length; };
  draw();
  E('#frEmb').onclick = async () => {
    if (!confirm(`Dein Browser lädt jetzt einmalig ${s.ext.length} Datei${s.ext.length === 1 ? '' : 'en'} von ${[...new Set(s.ext.map(x => new URL(x.url).host))].slice(0, 4).join(', ')} und baut sie in die Seite ein. Die Schüler-Geräte verbinden sich nie mit diesen Servern. Weiter?`)) return;
    try { const r = await withBusy('Dateien werden eingebettet …', () => embedExternal(cur));
      cur = r.html; s = scanHtml(cur); draw();
      toast(r.failed.length ? `${r.done} eingebettet, ${r.failed.length} ging${r.failed.length === 1 ? '' : 'en'} nicht (Server erlaubt es nicht oder Modul-Skript) – dann hilft „Konvertieren“.` : `${ic('check')} ${r.done} Datei${r.done === 1 ? '' : 'en'} eingebettet`, 7000);
    } catch (er) { E('#err').textContent = er.message; }
  };
  const store = async conv => {
    const m = material(fname, cur); m.title = E('#frT').value.trim() || m.title; m.app.m.name = m.title;
    E('#go').disabled = E('#frConv').disabled = true;
    try { const id = await save(m); d.close(); toast(`${ic('check')} „${esc(m.title)}“ liegt jetzt bei deinen Lernpfaden`); await onSaved?.(id); if (conv) convert(id); }
    catch (er) { E('#err').textContent = er.message; E('#go').disabled = E('#frConv').disabled = false; }
  };
  E('#go').onclick = () => store(false); E('#frConv').onclick = () => store(true);
}

/** Kachel unter „Lernpfade“ */
export function tile(H, x, { pulse = false } = {}) {
  const { esc, fmtDate } = H, conv = x.meta?.conv;
  const meta = [x.meta?.fach, x.meta?.jg ? `${x.meta.jg}. Jgst.` : ''].filter(Boolean).join(' · ');
  return `<div class="tile lp-t fr-t${pulse ? ' lp-puls' : ''}" data-lp="${x.id}"><span class="k"><span class="chip fr-chip" title="Eigene HTML-Seite, nicht in PathFinder gebaut – läuft abgeschottet ohne Internet">HTML · fremd</span>${meta ? ' ' + esc(meta) : ''}</span><span class="t">${esc(x.title || 'ohne Titel')}</span>
    <span class="m">${conv ? `<span class="chip warn" title="Der Prompt ist erstellt – die Antwort der KI fehlt noch">${ic('hourglass')} Umwandlung offen</span> seit ${new Date(x.updated * 1000).toLocaleDateString('de-DE')}` : `geändert ${esc(fmtDate(new Date(x.updated * 1000).toISOString().slice(0, 10)))}`}</span>
    <span class="s">${conv ? `<button class="btn sm pri" data-frconv="${x.id}" title="Den Dialog dort fortsetzen, wo du warst – Antwort der KI als Text oder Datei einsetzen">${ic('edit')} Antwort einsetzen</button>`
      : `<button class="btn sm" data-frconv="${x.id}" title="Mit einer KI in einen probe-Lernpfad umwandeln oder an probe anbinden – das Original bleibt">${ic('swap')} Konvertieren</button>`}<button class="btn sm" data-frview="${x.id}" title="Ansehen, wie die Schüler die Seite sehen (abgeschottet, nichts wird gespeichert)">${ic('eye')}</button><button class="btn sm" data-ed="${x.id}" title="Infos, Titel, Einordnung">${ic('info')}</button><button class="btn sm" data-share="${x.id}" title="Mit einer Lehrkraft, der Fachschaft oder allen teilen">${ic('share')}</button><button class="btn sm ghost danger" data-del="${x.id}" title="Löschen">${ic('trash')}</button></span></div>`;
}

/** Vorschau: so sehen die Schüler die Seite (abgeschottet, nichts wird gespeichert) */
export function preview(H, d) {
  const { esc } = H, w = document.createElement('div'); w.className = 'papp-author';
  w.innerHTML = `<div class="pa-bar"><b>${ic('eye')} ${esc(d.title || 'HTML-Seite')}</b><span class="help">Vorschau wie auf den Schüler-Geräten – ohne Internet, nichts wird gespeichert</span><span class="sp"></span><button class="btn sm" data-x>Schließen</button></div><div class="pa-split"><div class="pa-app" style="flex:1"></div></div>`;
  document.body.appendChild(w); document.body.style.overflow = 'hidden';
  const A = mountApp($('.pa-app', w), { html: runtimeHtml(d.app?.html || ''), readonly: false, onError: m => console.warn('HTML-Seite:', m) });
  w.onclick = ev => { if (!ev.target.closest('[data-x]')) return; A.destroy(); w.remove(); document.body.style.overflow = ''; };
}

/** Infos, Titel und Einordnung einer HTML-Einheit; vorige Fassung (vor dem Anbinden) zurückholen */
export function infoDialog(H, id, d, { save, onDone }) {
  const { esc, dialog, toast } = H, s = scanHtml(d.app?.html || '');
  const dl = dialog(`${ic('info')} HTML-Einheit`, `<p class="help">Aus „${esc(d.fremd?.name || 'Datei')}“, eingelesen am ${new Date(d.fremd?.at || Date.now()).toLocaleDateString('de-DE')} · ${kb(s.size)}${d.bridged ? ' · an probe angebunden' : ''}</p>
    ${scanList(esc, s)}
    <label class="f">Titel<input type="text" id="frT" value="${esc(d.title || '')}" maxlength="120"></label>
    <div class="row" style="display:flex;gap:10px;flex-wrap:wrap"><label class="f" style="flex:1">Fach<input type="text" id="frF" value="${esc(d.meta?.fach || '')}" placeholder="z. B. Physik"></label>
      <label class="f" style="flex:1">Jahrgangsstufe<select id="frJ"><option value="">–</option>${[5, 6, 7, 8, 9, 10, 11, 12, 13].map(j => `<option value="${j}"${+d.meta?.jg === j ? ' selected' : ''}>${j}</option>`).join('')}</select></label></div>
    <div class="err" id="err"></div>
    <div class="btns">${d.prev ? `<button class="btn ghost" id="frPrev" title="Die Fassung vor dem Anbinden wiederherstellen">${ic('undo')} Vorige Fassung</button>` : ''}<span class="sp"></span><button class="btn" id="frDl" title="Die Seite als Datei speichern">${ic('download')} Datei</button><button class="btn pri" id="go">Speichern</button></div>`);
  const E = q => $(q, dl.el);
  E('#frDl').onclick = () => { const a = document.createElement('a'), u = URL.createObjectURL(new Blob([d.app?.html || ''], { type: 'text/html' })); a.href = u; a.download = (d.fremd?.name || plain(d.title) || 'seite').replace(/\.html?$/i, '') + '.html'; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 30000); };
  if (E('#frPrev')) E('#frPrev').onclick = async () => { if (!confirm('Die Fassung vor dem Anbinden wiederherstellen? Die angebundene Fassung wird verworfen.')) return;
    const nd = { ...d, app: { ...d.app, html: d.prev }, bridged: false }; delete nd.prev; nd.fremd = { ...nd.fremd, scan: scanHtml(nd.app.html) };
    try { await save(id, nd); dl.close(); toast('Vorige Fassung wiederhergestellt'); onDone?.(); } catch (er) { E('#err').textContent = er.message; } };
  E('#go').onclick = async () => {
    const t = E('#frT').value.trim() || d.title, f = E('#frF').value.trim(), j = +E('#frJ').value || 0;
    const nd = { ...d, title: t, meta: { ...(d.meta || {}), ...(f ? { fach: f } : { fach: undefined }), ...(j ? { jg: j } : { jg: undefined }) }, app: { ...d.app, m: { ...(d.app?.m || {}), name: t } } };
    try { await save(id, nd); dl.close(); onDone?.(); } catch (er) { E('#err').textContent = er.message; }
  };
}

/* ---------- Konvertieren ---------- */
/** Prompt für eine fremde KI: dieselbe Seite behalten, nur an probe anbinden (Antwort: Änderungsblöcke oder die ganze Datei) */
export function bridgePrompt(html, { fach = '', jg = '', extra = '' } = {}) {
  const fence = '`'.repeat(Math.max(4, ...[...String(html).matchAll(/`{3,}/g)].map(x => x[0].length + 1)));
  return `Du bindest eine bestehende Lern-Webseite (EINE HTML-Datei) an die Unterrichtsplattform probe an. Die Schüler arbeiten am iPad.
probe zeigt die Seite in einem abgeschotteten Rahmen (iframe sandbox="allow-scripts", kein eigener Ursprung, kein Internet) und spricht mit ihr
nur über postMessage. Die Seite soll für die Schüler GENAU SO aussehen und funktionieren wie bisher – ändere NUR, was für die Anbindung nötig ist.
${fach || jg ? `Einordnung: ${[fach, jg ? jg + '. Jahrgangsstufe' : ''].filter(Boolean).join(', ')}\n` : ''}${String(extra).trim() ? `Hinweise der Lehrkraft: ${String(extra).trim()}\n` : ''}
1. PROTOKOLL (alle Nachrichten haben type: 'probe-app'; senden mit parent.postMessage(nachricht, '*'), empfangen mit addEventListener('message', …), nur Nachrichten mit event.source === parent annehmen)
   - Beim Start: { type:'probe-app', action:'ready', v:1 } – alle 300 ms wiederholen, bis „load“ kommt.
   - probe → Seite: { action:'load', state, readonly }. state = zuletzt gespeicherter Stand (null = neu): Stand vollständig wiederherstellen
     (Antworten, gelöste Aufgaben, aktuelle Seite/Station). readonly: true = die Lehrkraft schaut nur zu – nichts verändern, nichts senden.
   - Seite → probe nach jeder Änderung (gebündelt, höchstens alle 500 ms): { action:'state', state, summary:{ pct, text } }.
     state = kleines JSON (höchstens 200 kB) mit allem, was zum Wiederherstellen nötig ist. pct = Fortschritt 0–100 (z. B. gelöste Aufgaben
     geteilt durch alle Aufgaben), text = kurze Zeile für die Lehrkraft, z. B. „Station 3 von 5 · 7/12 Aufgaben“.
   - probe → Seite: { action:'flush', req } – sofort { action:'state', state, summary, req } mit derselben req antworten.
2. SPEICHER: localStorage, sessionStorage, IndexedDB und Cookies gibt es im Rahmen nicht. Ersetze sie durch den Stand („state“) aus Punkt 1.
3. INTERNET: Nichts darf von außen geladen werden (Skripte, CDNs, Webfonts, Bilder, Videos, iframes, fetch). Was die Seite braucht,
   steckt in der Datei: kleine Bibliotheken direkt einbauen oder durch eigenen Code ersetzen, Schriften durch Systemschriften
   (system-ui, Georgia …), Bilder als SVG oder data:-URL. Videos und eingebettete fremde Seiten weglassen (stattdessen ein kurzer Hinweis).
4. VERBOTEN: alert(), confirm(), prompt(), window.open, target="_blank", eval/new Function, Namen oder andere persönliche Daten abfragen.
   Meldungen zeigt die Seite selbst an.
5. Ein kleiner Knopf „Neu beginnen“ (mit Rückfrage in der Seite) setzt den Stand zurück.

ANTWORTFORMAT – nur Änderungsblöcke, NICHT die ganze Datei:
<<<<<<< SUCHEN
(zusammenhängende Zeilen, exakt aus dem Code unten kopiert – mit denselben Einrückungen, so viele, dass die Stelle eindeutig ist)
=======
(die neuen Zeilen an ihrer Stelle)
>>>>>>> ERSETZEN
- So viele Blöcke wie nötig, jeder ändert genau eine Stelle; der SUCHEN-Teil kommt im Code genau einmal vor.
- Alle Blöcke zusammen in EINEM Codeblock; davor höchstens ein Satz, was du geändert hast.
- Nur wenn sich mehr als etwa die Hälfte der Datei ändern müsste: stattdessen die komplette Datei in einem Codeblock (oder als Datei „seite.html“).

DIE SEITE (vollständig):
${fence}html
${html}
${fence}`;
}

const saveTxt = (text, name) => { const a = document.createElement('a'), u = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' })); a.href = u; a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 30000); };
const fname = (d, pre) => pre + (plain(d.title) || 'Seite').replace(/[^\wäöüÄÖÜß-]+/g, '-').slice(0, 40) + '.txt';

/** Wahl: in Lernpfad umwandeln oder nur anbinden; eine offene Umwandlung geht direkt weiter */
export function convertDialog(H, id, d, { save, toLernpfad, onDone }) {
  const { esc, dialog } = H;
  if (d.conv?.kind === 'lp') return toLernpfad(d.conv);
  if (d.conv?.kind === 'app') return bridgeDialog(H, id, d, { save, onDone, step: 2 });
  const dl = dialog(`${ic('swap')} „${esc(d.title || 'HTML-Seite')}“ konvertieren`, `<p class="help">Eine KI deiner Wahl (z. B. ByLKI oder Claude) baut die Seite um. Du kopierst einen Prompt, setzt die Antwort hier ein – das Original bleibt erhalten.
    Du kannst zwischendurch in probe weiterarbeiten: Die offene Umwandlung bleibt an der Kachel („Umwandlung offen“).</p>
    <div class="stack" style="gap:10px">
      <button class="btn pri" data-cv="lp">${ic('book')} In einen probe-Lernpfad umwandeln</button><p class="help" style="margin:-4px 0 6px">Ergebnis: ein neuer Lernpfad oder eine Challenge im PathFinder-Format – mit Fortschritt je Station, Rechenweg, Live-Ansicht, Korrektur für die Klasse. Interaktive Teile, die es in PathFinder nicht gibt (z. B. Simulationen), listet die KI auf.</p>
      <button class="btn" data-cv="app">${ic('link')} HTML behalten, nur an probe anbinden</button><p class="help" style="margin:-4px 0 0">Die Seite bleibt, wie sie ist, und meldet probe ihren Stand und Fortschritt in Prozent. Die bisherige Fassung kannst du zurückholen.</p>
    </div>`);
  dl.el.onclick = ev => { const c = ev.target.closest('[data-cv]')?.dataset.cv; if (!c) return; dl.close();
    if (c === 'lp') toLernpfad(null); else bridgeDialog(H, id, d, { save, onDone, step: 1 }); };
}

/** Anbinden: Prompt (kopieren oder als Datei), Antwort einsetzen (Text oder Datei), probe-Check, übernehmen */
function bridgeDialog(H, id, d, { save, onDone, step = 1 }) {
  const { esc, dialog, toast, withBusy } = H; let res = null, html2 = '';
  const base = d.app?.html || '', p = () => bridgePrompt(base, { fach: d.meta?.fach || '', jg: d.meta?.jg || '', extra: $('#bgX', dl.el)?.value || d.conv?.extra || '' });
  const dl = dialog(`${ic('link')} „${esc(d.title || 'HTML-Seite')}“ an probe anbinden`, `<div class="fr-steps"><button type="button" class="fr-step" data-st="1"><b>1</b> Prompt</button><button type="button" class="fr-step" data-st="2"><b>2</b> Antwort einsetzen</button></div>
    <div data-pg="1"><p class="help">Der Prompt enthält die komplette Seite. Füge ihn in deiner KI ein (oder lade ihn dort als Datei hoch, wenn er zu lang ist) und warte auf die Antwort.</p>
      <label class="f">Hinweise für die KI <span class="help">(optional)</span><textarea id="bgX" rows="2" placeholder="z. B. Fortschritt = gelöste Quizfragen">${esc(d.conv?.extra || '')}</textarea></label>
      <div class="btns"><button class="btn" id="bgF">${ic('download')} Prompt als Datei</button><button class="btn pri" id="bgC">${ic('copy')} Prompt kopieren</button></div></div>
    <div data-pg="2" hidden><p class="help">Füge die komplette Antwort der KI ein – Änderungsblöcke oder die ganze Datei – oder lade ihre Datei.</p>
      <textarea id="bgIn" rows="9" spellcheck="false" style="width:100%;font:12px/1.4 ui-monospace,monospace" placeholder="<<<<<<< SUCHEN …"></textarea>
      <div class="btns" style="justify-content:flex-start"><label class="btn" style="cursor:pointer">${ic('upload')} Datei der KI laden<input type="file" id="bgFile" accept=".html,.htm,.txt,.md" hidden></label><button class="btn" id="bgChk">${ic('check')} Prüfen</button></div>
      <div id="bgRes"></div>
      <div class="err" id="err"></div>
      <div class="btns"><button class="btn ghost danger" id="bgDrop" title="Die offene Umwandlung verwerfen – die Seite bleibt unverändert">Umwandlung verwerfen</button><span class="sp"></span><button class="btn" id="bgFix" hidden>${ic('copy')} Korrektur-Prompt kopieren</button><button class="btn pri" id="go" disabled>Übernehmen</button></div></div>`, { wide: true });
  const E = q => $(q, dl.el);
  const go = n => { dl.el.querySelectorAll('[data-pg]').forEach(x => x.hidden = +x.dataset.pg !== n); dl.el.querySelectorAll('[data-st]').forEach(x => x.classList.toggle('on', +x.dataset.st === n)); };
  go(step);
  const started = async () => { if (d.conv?.kind === 'app') { d.conv.extra = E('#bgX').value; return; } d.conv = { kind: 'app', at: Date.now(), extra: E('#bgX').value }; d.meta = { ...(d.meta || {}), conv: 'app' };
    try { await save(id, d); onDone?.(); } catch (er) { toast('⚠ ' + esc(er.message)); } };
  dl.el.querySelectorAll('[data-st]').forEach(b => b.onclick = () => go(+b.dataset.st));
  E('#bgC').onclick = async () => { const t = p(); let ok = false; try { await navigator.clipboard.writeText(t); ok = true; } catch (e) { }
    await started(); if (ok) { toast('Prompt kopiert – in deiner KI einfügen und abschicken. Danach hier die Antwort einsetzen.', 6000); go(2); } else { saveTxt(t, fname(d, 'Prompt-Anbindung-')); toast('Kopieren ging nicht – der Prompt wurde als Datei gespeichert.', 6000); go(2); } };
  E('#bgF').onclick = async () => { saveTxt(p(), fname(d, 'Prompt-Anbindung-')); await started(); toast('Prompt gespeichert – lade die Datei in deiner KI hoch.', 6000); go(2); };
  E('#bgFile').onchange = async ev => { const f = ev.target.files[0]; if (!f) return; E('#bgIn').value = await f.text(); ev.target.value = ''; check(); };
  E('#bgChk').onclick = () => check();
  const filt = (errs, h) => { const M = new Set(readManifest(h).errors); return errs.filter(e => !M.has(e) && !/Steckbrief|Demo-Lernpfad|„events“|„pruefung“/.test(e)); };
  async function check() {
    const t = E('#bgIn').value; E('#err').textContent = ''; E('#go').disabled = true; E('#bgFix').hidden = true; res = null;
    if (!t.trim()) { E('#bgRes').innerHTML = ''; return; }
    const a = readAppAnswer(t, base);
    if (a.errors.length) { E('#bgRes').innerHTML = `<div class="fr-bad">${a.errors.map(esc).join('<br>')}</div>`; res = { errors: a.errors, warnings: [] }; E('#bgFix').hidden = false; return; }
    html2 = a.html;
    const r = await withBusy('probe prüft die Seite …', () => checkApp(html2, { timeout: 6000 }));
    res = { errors: filt(r.errors, html2), warnings: r.warnings.filter(w => !/Steckbrief|„theme“|Demo/.test(w)) };
    const s = scanHtml(html2);
    E('#bgRes').innerHTML = (res.errors.length ? `<div class="fr-bad"><b>${res.errors.length} Fehler:</b><ul>${res.errors.map(e => `<li>${esc(e)}</li>`).join('')}</ul></div>` : `<div class="fr-good">${ic('check')} Die Seite meldet sich bei probe und gibt ihren Stand zurück${a.kind === 'bloecke' ? ` (${a.n} Änderung${a.n === 1 ? '' : 'en'})` : ''}.</div>`)
      + (res.warnings.length ? `<div class="help"><b>Hinweise:</b><ul>${res.warnings.map(e => `<li>${esc(e)}</li>`).join('')}</ul></div>` : '') + scanList(esc, s);
    E('#go').disabled = !!res.errors.length; E('#bgFix').hidden = !res.errors.length && !res.warnings.length;
  }
  E('#bgFix').onclick = async () => { if (!res) return;
    const t = `probe hat deine angebundene Seite geprüft. Korrigiere GENAU diese Punkte und ändere sonst nichts:\n${[...res.errors.map(e => '- FEHLER: ' + e), ...res.warnings.map(e => '- Hinweis: ' + e)].join('\n')}\nBeziehe dich auf die Seite aus meiner ersten Nachricht und gib ALLE Änderungsblöcke noch einmal aus (gleiches Antwortformat wie dort).`;
    try { await navigator.clipboard.writeText(t); toast('Korrektur-Prompt kopiert – in derselben KI-Unterhaltung einfügen.', 5000); } catch (e) { saveTxt(t, fname(d, 'Korrektur-')); } };
  E('#bgDrop').onclick = async () => { if (!confirm('Die offene Umwandlung verwerfen? Die Seite bleibt, wie sie ist.')) return;
    const nd = { ...d, meta: { ...(d.meta || {}) } }; delete nd.conv; delete nd.meta.conv; try { await save(id, nd); dl.close(); onDone?.(); } catch (er) { E('#err').textContent = er.message; } };
  E('#go').onclick = async () => { if (!html2 || res?.errors?.length) return; E('#go').disabled = true;
    const nd = { ...d, prev: base, bridged: true, app: { ...d.app, html: html2 }, meta: { ...(d.meta || {}) } }; delete nd.conv; delete nd.meta.conv; nd.fremd = { ...(nd.fremd || {}), size: html2.length, scan: scanHtml(html2) };
    try { await save(id, nd); dl.close(); toast(`${ic('check')} Angebunden – neue Einheiten melden jetzt Stand und Fortschritt. Laufende Einheiten behalten ihre Fassung.`, 6000); onDone?.(); }
    catch (er) { E('#err').textContent = er.message; E('#go').disabled = false; } };
}
