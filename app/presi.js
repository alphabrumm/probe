// probe · Presi: HTML-Präsentationen (und beliebige HTML-Seiten) laden und im Vollbild abspielen.
// Die Dateien bleiben nur in diesem Browser (IndexedDB „probe-presi“, je Konto getrennt) – nichts geht an den Server.
// Gezeigt wird in einem abgeschotteten Rahmen (sandbox ohne allow-same-origin): die Präsentation kommt nicht an
// probe, die Anmeldung oder andere gespeicherte Daten heran.
import { ic } from './icons.js';
import { PRESI_THEMES, thOk, themeable, themeVars, withTheme } from './presithemes.js';
const DB = 'probe-presi', STORE = 'presis', MAX = 5, MAXMB = 40;
let dbp = null;
const open = () => dbp || (dbp = new Promise((res, rej) => {
  const r = indexedDB.open(DB, 1);
  r.onupgradeneeded = () => r.result.createObjectStore(STORE, { keyPath: 'id' });
  r.onsuccess = () => res(r.result); r.onerror = () => { dbp = null; rej(r.error); };
}));
async function tx(mode, fn) {
  const d = await open();
  return new Promise((res, rej) => { const t = d.transaction(STORE, mode), q = fn(t.objectStore(STORE)); t.oncomplete = () => res(q?.result); t.onerror = t.onabort = () => rej(t.error); });
}
const put = v => tx('readwrite', s => s.put(v)), del = id => tx('readwrite', s => s.delete(id)), all = () => tx('readonly', s => s.getAll());
const $ = (s, r = document) => r.querySelector(s);

/** Titel aus <title> der Seite, sonst Dateiname */
function titleOf(html, name) {
  const m = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i), d = document.createElement('textarea');
  d.innerHTML = (m?.[1] || '').trim(); return d.value.replace(/\s+/g, ' ').slice(0, 120) || name.replace(/\.html?$/i, '');
}
/** Folien einer Präsentation (Absprache: <section class="folie">, erste Abschlussfolie mit data-teil="abschluss"); ohne Skripte geparst */
/** Format einer KI-Presi aus <meta name="probe-presi" content="4:3|16:9"> – sonst '' (frei) */
export const fmtOf = html => { const m = String(html || '').match(/<meta[^>]+name=["']probe-presi["'][^>]*content=["']\s*(4:3|16:9)/i) || String(html || '').match(/<meta[^>]+content=["']\s*(4:3|16:9)\s*["'][^>]*name=["']probe-presi["']/i); return m ? m[1] : ''; };
export function analyze(html, name = '') {
  let n = 0, ab = 0;
  try {
    const d = new DOMParser().parseFromString(html, 'text/html'), F = [...d.querySelectorAll('section.folie, .folie')].filter((x, i, a) => !a.some(y => y !== x && y.contains(x)));
    n = F.length; const i = F.findIndex(f => f.matches('[data-teil="abschluss"]') || f.querySelector('[data-teil="abschluss"]')); ab = i >= 0 ? i + 1 : 0;
  } catch (e) { }
  const f = fmtOf(html); return { t: titleOf(html, name || 'Präsentation'), n, ab, ...(f ? { f } : {}), ...(themeable(html) ? { k: 1 } : {}) };
}
/* Brücke in die Präsentation: springt zu Folie n (eigene Funktion probeFolie(n) der Präsentation, sonst zur n-ten section.folie)
   und meldet die sichtbare Folie (probeAktuell() der Präsentation, sonst „aktiv“-Klasse bzw. Bildschirmmitte). Läuft im abgeschotteten Rahmen.
   Präsentationen mit <meta name="probe-presi"> (KI-Presi, Etappe 4) blättert probe selbst: immer genau eine Folie (Klasse probe-an),
   Elemente mit class="schritt" erscheinen nacheinander (Klasse sichtbar) – weiter mit Leiste, Pfeiltasten, Leertaste oder Tippen auf die Folie. */
/* gate: nach der letzten Eröffnungsfolie (Nummer) nicht weiterblättern, sondern melden – probe zeigt dann die QR-Folie (Leih-iPads) */
const BRIDGE = (start, gate = 0) => `<style>.folie.probe-aus{display:none!important}:where(html[data-probe-paged]) .schritt{opacity:0;transform:translateY(.6em);transition:opacity .45s ease,transform .45s ease}:where(html[data-probe-paged]) .schritt.sichtbar{opacity:1;transform:none}@media (prefers-reduced-motion:reduce){:where(html[data-probe-paged]) .schritt{transition:none;transform:none}}</style><script>(function(){var S=${Math.max(1, +start || 1)},G=${+gate || 0},last=0,lastK='',C=1;
function F(){var a=[].slice.call(document.querySelectorAll('section.folie,.folie'));return a.filter(function(x){return!a.some(function(y){return y!==x&&y.contains(x)})})}
function paged(){return!!document.querySelector('meta[name="probe-presi"]')&&typeof window.probeFolie!=='function'}
function steps(f){return f?[].slice.call(f.querySelectorAll('.schritt')):[]}
function show(n,all){var L=F();if(!L.length)return;n=Math.max(1,Math.min(L.length,n));C=n;L.forEach(function(f,i){var on=i===n-1;f.classList.toggle('probe-an',on);f.classList.toggle('probe-aus',!on)});steps(L[n-1]).forEach(function(s){s.classList.toggle('sichtbar',!!all)});try{scrollTo(0,0)}catch(e){}tell()}
function go(n){if(typeof window.probeFolie==='function'){try{window.probeFolie(n);return}catch(e){}}if(paged()){show(n);return}var f=F()[n-1];if(f)f.scrollIntoView({block:'start'})}
function next(){if(!paged()){go((cur()||1)+1);return}var h=steps(F()[C-1]).filter(function(s){return!s.classList.contains('sichtbar')});if(h.length){h[0].classList.add('sichtbar');tell();return}if(G&&C===G){try{parent.postMessage({probePresi:'gate'},'*')}catch(e){}return}if(C<F().length)show(C+1)}
function prev(){if(!paged()){go(Math.max(1,(cur()||1)-1));return}var v=steps(F()[C-1]).filter(function(s){return s.classList.contains('sichtbar')});if(v.length){v[v.length-1].classList.remove('sichtbar');tell();return}if(C>1)show(C-1,true)}
function cur(){if(typeof window.probeAktuell==='function'){try{return+window.probeAktuell()||0}catch(e){}}if(paged())return C;var L=F(),h=innerHeight;for(var i=0;i<L.length;i++){var c=L[i].className||'';if(/(^|\\s)(aktiv|active|current|present)(\\s|$)/.test(c)||L[i].getAttribute('aria-current'))return i+1}
for(i=0;i<L.length;i++){var r=L[i].getBoundingClientRect(),st=getComputedStyle(L[i]);if(st.display==='none'||st.visibility==='hidden'||!r.height)continue;if(r.top<=h/2&&r.bottom>=h/2)return i+1}return 0}
function tell(){var n=cur(),f=F()[n-1],st=steps(f),k=n+':'+st.filter(function(s){return s.classList.contains('sichtbar')}).length;if(!n||k===lastK)return;lastK=k;last=n;try{parent.postMessage({probePresi:'at',n:n,of:F().length,paged:paged(),st:st.length,sv:st.filter(function(s){return s.classList.contains('sichtbar')}).length},'*')}catch(e){}}
addEventListener('message',function(e){var d=e.data;if(!d)return;if(d.probePresi==='goto')go(+d.n);if(d.probePresi==='next')next();if(d.probePresi==='prev')prev()});
addEventListener('keydown',function(e){if(e.key==='Escape'){try{parent.postMessage({probePresi:'esc'},'*')}catch(x){}return}if(!paged())return;
if(['ArrowRight','ArrowDown','PageDown',' ','Enter'].indexOf(e.key)>=0){e.preventDefault();next()}else if(['ArrowLeft','ArrowUp','PageUp','Backspace'].indexOf(e.key)>=0){e.preventDefault();prev()}},true);
addEventListener('click',function(e){if(!paged()||e.target.closest('a,button,input,textarea,select,label,summary,[data-kein-weiter]'))return;next()});
addEventListener('DOMContentLoaded',function(){if(paged()){document.documentElement.setAttribute('data-probe-paged','');show(S)}});
addEventListener('load',function(){if(!paged()&&S>1)setTimeout(function(){go(S)},60)});
setInterval(tell,600)})();<\/script>`;
const withBridge = (html, start, gate) => /<head[^>]*>/i.test(html) ? html.replace(/<head[^>]*>/i, m => m + BRIDGE(start, gate)) : BRIDGE(start, gate) + html;
const mine = async uid => (await all()).filter(p => p.uid === uid).sort((a, b) => b.last - a.last);
export const localList = uid => mine(uid); // für „Presi am Lernpaket“ (app/lppresi.js)

export async function viewPresi(H) {
  const { S, main, esc, toast } = H, uid = S.user.id;
  let L = []; try { L = await mine(uid); } catch (e) { }
  const when = t => new Date(t).toLocaleString('de-DE', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' });
  main.innerHTML = `<h1>Presi</h1><p class="sub">HTML-Präsentationen und HTML-Seiten im Vollbild zeigen. Die Dateien bleiben nur in diesem Browser – nichts geht an den Server.</p>
    <label class="presi-drop" id="pdrop"><input type="file" id="pfile" accept=".html,.htm,text/html" hidden>
      <b>🎞 HTML-Datei öffnen</b><span>antippen oder hierher ziehen</span></label>
    ${L.length ? `<h2 style="margin:22px 0 8px">Zuletzt gezeigt</h2><div class="presi-list">${L.map(p => `<div class="presi-it">
      <button class="presi-go" data-play="${esc(p.id)}"><span class="ic">▶</span><span><b>${esc(p.title)}</b><small>${esc(p.name)} · ${(p.size / 1024 / 1024).toFixed(1).replace('.', ',')} MB · ${when(p.last)}</small></span></button>
      ${H.S.user.prefs?.unterricht !== false && !H.S.user.is_demo ? `<button class="btn" data-tolp="${esc(p.id)}" title="An ein Lernpaket hängen – dann liegt die Präsentation verschlüsselt bei probe und ist auf jedem Gerät da">An Lernpaket</button>` : ''}<button class="btn" data-del="${esc(p.id)}" title="Aus der Liste entfernen" aria-label="Entfernen">🗑</button></div>`).join('')}</div>
      <p class="help">Es bleiben die letzten ${MAX} Präsentationen gespeichert.</p>` : '<p class="help" style="margin-top:14px">Noch nichts geöffnet. Die letzten fünf Präsentationen erscheinen hier und lassen sich auch ohne Datei wieder abspielen.</p>'}`;
  const add = async f => {
    if (!f) return;
    if (!/\.html?$/i.test(f.name) && f.type !== 'text/html') return toast('⚠ Bitte eine HTML-Datei wählen (.html)');
    if (f.size > MAXMB * 1024 * 1024) return toast(`⚠ Datei zu groß (höchstens ${MAXMB} MB)`);
    const html = await f.text(), old = L.find(p => p.name === f.name && p.size === f.size);
    const p = { id: old?.id || crypto.randomUUID(), uid, name: f.name, size: f.size, title: titleOf(html, f.name), html, last: Date.now() };
    try { await put(p); for (const x of (await mine(uid)).slice(MAX)) await del(x.id); }
    catch (e) { toast('⚠ Konnte nicht gespeichert werden – wird trotzdem gezeigt'); }
    play(p, () => viewPresi(H));
  };
  $('#pfile', main).onchange = e => add(e.target.files[0]);
  const dz = $('#pdrop', main);
  dz.ondragover = e => { e.preventDefault(); dz.classList.add('over'); };
  dz.ondragleave = () => dz.classList.remove('over');
  dz.ondrop = e => { e.preventDefault(); dz.classList.remove('over'); add(e.dataTransfer.files[0]); };
  main.querySelectorAll('[data-play]').forEach(b => b.onclick = async () => {
    const p = L.find(x => x.id === b.dataset.play); if (!p) return;
    p.last = Date.now(); try { await put(p); } catch (e) { }
    play(p, () => viewPresi(H));
  });
  main.querySelectorAll('[data-tolp]').forEach(b => b.onclick = async () => { const p = L.find(x => x.id === b.dataset.tolp); if (p) (await import('./lppresi.js')).toLernpaket(H, p); });
  main.querySelectorAll('[data-del]').forEach(b => b.onclick = async () => { try { await del(b.dataset.del); } catch (e) { } viewPresi(H); });
}

/** Spieler: Vollbild-Ebene mit abgeschottetem Rahmen; Leiste blendet sich aus und kommt bei Bewegung am oberen Rand zurück */
/** qr(box, { back, close }): zeichnet die QR-Folie (Leih-iPads) und gibt eine Funktion zum Aufräumen zurück. Sie liegt außerhalb des Rahmens –
    die Präsentation bekommt den Code (mit dem Kursschlüssel) nie zu sehen, und er steht in keiner Datei. */
/** th: Theme einer Baukasten-Presi (Stickeralbum …), onTheme(k): Wahl der Lehrkraft speichern */
export function play(p, onClose, { start = 1, ab = 0, n = 0, onAt = null, th = '', onTheme = null, qr = null } = {}) {
  const el = document.createElement('div'), F = fmtOf(p.html); el.className = 'presi-play' + (F === '4:3' ? ' fmt-43' : F === '16:9' ? ' fmt-169' : '');
  el.innerHTML = `<iframe title="${p.title.replace(/"/g, '&quot;')}" sandbox="allow-scripts allow-forms allow-modals allow-popups allow-popups-to-escape-sandbox" allow="fullscreen; autoplay"></iframe>
    <div class="presi-bar"><span class="t"></span><span class="presi-at" hidden></span><button type="button" data-nav="prev" title="Zurück (Pfeil links)" aria-label="Zurück">${ic('back')}</button><button type="button" data-nav="next" title="Weiter: nächster Schritt bzw. nächste Folie (Pfeil rechts, Leertaste)" aria-label="Weiter">${ic('fwd')}</button>${ab > 1 ? '<button type="button" data-go="1" title="Zur ersten Folie (Eröffnung)">Eröffnung</button><button type="button" data-go="ab" title="Zur ersten Folie des Abschlusses">Abschluss</button>' : ''}${qr ? `<button type="button" data-qrs title="Tafel-QR-Code zum Anmelden zeigen (Leih-iPads)">${ic('qr')} QR-Code</button>` : ''}${themeable(p.html) ? `<span class="presi-thw"><button type="button" data-thm title="Aussehen der Presi wechseln" aria-haspopup="true">${ic('palette')} Stil</button><span class="presi-thm" hidden>${PRESI_THEMES.map(([k, nm]) => `<button type="button" data-th="${k}">${nm}</button>`).join('')}</span></span>` : ''}<button type="button" data-fs title="Vollbild">⛶ Vollbild</button><button type="button" data-x title="Schließen">${ic('x')} Schließen</button></div>
    <div class="presi-peek" aria-hidden="true"></div><button type="button" class="presi-hdl" data-hdl title="Leiste zeigen (Schließen, Vollbild …)" aria-label="Leiste zeigen">${ic('dots')}</button>`;
  $('.t', el).textContent = p.title;
  const fr = $('iframe', el); let TH = thOk(th);
  const render = async st => { fr.srcdoc = withBridge(await withTheme(p.html, TH), st, qr ? (ab > 1 ? ab - 1 : n) : 0); };
  const thMark = () => el.querySelectorAll('[data-th]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.th === TH)));
  render(start); thMark();
  let qrBox = null, qrStop = null;
  const qrStyle = () => { if (qrBox) qrBox.setAttribute('style', themeable(p.html) ? themeVars(TH) : ''); };
  const qrHide = () => { if (!qrBox) return; qrStop?.(); qrBox.remove(); qrBox = qrStop = null; fr.inert = false; setTimeout(() => fr.focus(), 50); };
  const qrShow = () => { if (!qr || qrBox) return; qrBox = document.createElement('div'); qrBox.className = 'presi-qr'; qrBox.tabIndex = -1; qrBox.setAttribute('role', 'region'); qrBox.setAttribute('aria-label', 'Anmelden mit dem Tafel-QR-Code'); qrStyle();
    fr.inert = true; fr.after(qrBox); qrStop = qr(qrBox, { back: qrHide, close: () => close() }); qrBox.focus(); };
  let atN = 0; const at = $('.presi-at', el);
  const onMsg = e => { if (e.source !== fr.contentWindow) return; if (e.data?.probePresi === 'esc') { if (!isFs()) close(); return; } if (e.data?.probePresi === 'gate') { qrShow(); return; } if (e.data?.probePresi !== 'at') return; atN = +e.data.n || 0; const of = +e.data.of || n; at.hidden = !atN; at.textContent = `Folie ${atN}${of ? ' / ' + of : ''}${ab && atN >= ab ? ' · Abschluss' : ''}${e.data.st ? ` · Schritt ${+e.data.sv || 0}/${+e.data.st}` : ''}`; onAt?.(atN); };
  addEventListener('message', onMsg);
  el.querySelectorAll('[data-nav]').forEach(b => b.onclick = () => { if (qrBox) { if (b.dataset.nav === 'prev') qrHide(); return; } fr.contentWindow?.postMessage({ probePresi: b.dataset.nav }, '*'); setTimeout(() => fr.focus(), 50); });
  const thm = $('.presi-thm', el);
  $('[data-thm]', el) && ($('[data-thm]', el).onclick = () => { thm.hidden = !thm.hidden; show(); });
  el.querySelectorAll('[data-th]').forEach(b => b.onclick = () => { thm.hidden = true; if (b.dataset.th === TH) return; TH = b.dataset.th; thMark(); qrStyle(); render(atN || start); onTheme?.(TH); setTimeout(() => fr.focus(), 300); });
  el.querySelectorAll('[data-go]').forEach(b => b.onclick = () => { qrHide(); const k = b.dataset.go === 'ab' ? ab : +b.dataset.go; fr.contentWindow?.postMessage({ probePresi: 'goto', n: k }, '*'); setTimeout(() => fr.focus(), 50); });
  $('[data-qrs]', el) && ($('[data-qrs]', el).onclick = () => qrBox ? qrHide() : qrShow());
  document.body.append(el); document.body.style.overflow = 'hidden';
  fr.onload = () => { try { fr.focus(); } catch (e) { } };
  let hide = null; const bar = $('.presi-bar', el);
  const hdl = $('.presi-hdl', el);
  const show = () => { bar.classList.add('on'); hdl.classList.add('off'); clearTimeout(hide); hide = setTimeout(() => { if (thm && !thm.hidden) return show(); bar.classList.remove('on'); hdl.classList.remove('off'); }, 4000); };
  show(); $('.presi-peek', el).onpointerdown = $('.presi-peek', el).onpointermove = show; bar.onpointermove = bar.onpointerdown = show; hdl.onclick = show;
  const isFs = () => document.fullscreenElement || document.webkitFullscreenElement;
  const fs = () => { if (isFs()) (document.exitFullscreen || document.webkitExitFullscreen).call(document); else { const r = el.requestFullscreen || el.webkitRequestFullscreen; r && r.call(el).catch?.(() => { }); } setTimeout(() => fr.focus(), 300); };
  const close = () => { if (isFs()) (document.exitFullscreen || document.webkitExitFullscreen).call(document); clearTimeout(hide); qrStop?.(); qrStop = null; removeEventListener('keydown', key); removeEventListener('message', onMsg); el.remove(); document.body.style.overflow = ''; onClose && onClose(); };
  const key = e => { if (e.key === 'Escape' && !isFs()) close(); else if (qrBox && !e.target.closest?.('button') && ['ArrowLeft', 'ArrowUp', 'PageUp', 'Backspace'].includes(e.key)) { e.preventDefault(); qrHide(); } };
  addEventListener('keydown', key);
  $('[data-fs]', el).onclick = fs; $('[data-x]', el).onclick = close;
  if (!(el.requestFullscreen || el.webkitRequestFullscreen)) $('[data-fs]', el).hidden = true; // iPhone: kein Vollbild für Elemente
}
