// probe – Laufzeit für fremde HTML-Einheiten (z. B. ein Lernpfad, den eine andere KI als HTML-Seite gebaut hat).
// Die Seite läuft wie eine probe-App im abgeschotteten Rahmen (pfpapp.js: sandbox="allow-scripts" ohne eigenen Ursprung,
// Content-Security-Policy ohne Netz). Sie kommt dort weder an Kopplung noch an Schlüssel oder IndexedDB von pathfinder.
//
// Spricht die Seite das probe-Protokoll selbst („angebunden“), läuft sie unverändert. Sonst setzt probe eine kleine Brücke davor:
//  - localStorage/sessionStorage gibt es im Rahmen nicht (Fehler „SecurityError“ würde viele Seiten lahmlegen) – die Brücke stellt
//    einen Ersatz bereit. Was die Seite in localStorage ablegt, wird als Stand gemeldet (state = { ls }) und so von pathfinder verschlüsselt
//    gespeichert. Beim nächsten Öffnen steckt der Stand schon in der Seite, bevor ihre Skripte laufen.
//  - alert/confirm/prompt blockieren nicht, sondern zeigen eine kleine Meldung in der Seite.
// Ein Fortschritt in Prozent kommt nur von angebundenen Seiten (summary.pct).

/** spricht die Seite das probe-Protokoll selbst? */
export const speaksProbe = html => /["']probe-app["']/.test(String(html || '').replace(/<script[^>]*id=["']probe-app["'][\s\S]*?<\/script>/i, ''));

const jsonIn = v => JSON.stringify(v ?? {}).replace(/</g, '\\u003c').replace(/[\u2028\u2029]/g, c => '\\u' + c.charCodeAt(0).toString(16));

/** Brücke als Skript; ls = gespeicherter Stand (wird eingebacken, damit die Seite ihn schon beim Start findet) */
function shim(ls) {
  return `<script>(function(){var mem=${jsonIn(ls)},ses={},ro=false,loaded=false,tm=0,last=JSON.stringify(mem),own=Object.prototype.hasOwnProperty;
function mk(st,p){var a={getItem:function(k){k=String(k);return own.call(st,k)?st[k]:null},setItem:function(k,v){st[String(k)]=String(v);if(p)ch()},removeItem:function(k){delete st[String(k)];if(p)ch()},clear:function(){for(var k in st)if(own.call(st,k))delete st[k];if(p)ch()},key:function(i){return Object.keys(st)[i]||null}};
try{Object.defineProperty(a,'length',{get:function(){return Object.keys(st).length}})}catch(e){}return a}
var LS=mk(mem,true),SS=mk(ses,false);
try{Object.defineProperty(window,'localStorage',{configurable:true,get:function(){return LS}})}catch(e){}
try{Object.defineProperty(window,'sessionStorage',{configurable:true,get:function(){return SS}})}catch(e){}
function snap(){return JSON.stringify(mem)}
function post(m){m.type='probe-app';try{parent.postMessage(m,'*')}catch(e){}}
function send(req){last=snap();post({action:'state',state:{ls:JSON.parse(last)},req:req})}
function ch(){if(ro||!loaded)return;clearTimeout(tm);tm=setTimeout(function(){if(snap()!==last)send()},400)}
addEventListener('message',function(e){var m=e.data;if(e.source!==parent||!m||m.type!=='probe-app')return;
if(m.action==='load'){loaded=true;clearInterval(iv);ro=!!m.readonly;var st=(m.state&&m.state.ls)||{};if(JSON.stringify(st)!==snap()){for(var k in mem)if(own.call(mem,k))delete mem[k];for(var j in st)if(own.call(st,j))mem[j]=String(st[j])}last=snap()}
else if(m.action==='flush'){send(m.req)}});
var iv=setInterval(function(){post({action:'ready',v:1})},300);post({action:'ready',v:1});
function note(t){try{var d=document.createElement('div');d.setAttribute('role','status');d.textContent=String(t==null?'':t);
d.style.cssText='position:fixed;left:50%;top:16px;transform:translateX(-50%);z-index:2147483647;max-width:min(520px,90vw);background:#18203a;color:#fff;font:15px/1.4 system-ui,sans-serif;padding:12px 16px;border-radius:12px;box-shadow:0 8px 30px rgba(0,0,0,.35);white-space:pre-wrap';
(document.body||document.documentElement).appendChild(d);d.onclick=function(){d.remove()};setTimeout(function(){d.remove()},Math.min(12000,2500+String(t).length*60))}catch(e){}}
window.alert=function(t){note(t)};window.confirm=function(t){note(t);return true};window.prompt=function(t,v){note(t);return v==null?'':String(v)};
})();</script>`;
}

/** HTML für den Rahmen: angebundene Seiten unverändert, sonst mit Brücke (state = gespeicherter Stand der Brücke) */
export function runtimeHtml(html, state = null) {
  const h = String(html || '');
  if (speaksProbe(h)) return h;
  const s = shim(state && typeof state === 'object' && state.ls && typeof state.ls === 'object' ? state.ls : {});
  if (/<head[^>]*>/i.test(h)) return h.replace(/<head[^>]*>/i, m => m + s);
  if (/<html[^>]*>/i.test(h)) return h.replace(/<html[^>]*>/i, m => m + '<head>' + s + '</head>');
  return '<!doctype html><html><head>' + s + '</head><body>' + h + '</body></html>';
}

/** Dokument einer HTML-Einheit → Form wie „Lernpfad + App“ ohne Lernpfad (nur die App) */
export function asAppDoc(doc, state = null) {
  const a = doc?.app || {};
  return { ...doc, lernpfad: null, app: { ...a, html: runtimeHtml(a.html || '', state), m: { name: doc?.title || 'HTML-Seite', icon: '', events: [], ...(a.m || {}) } } };
}
