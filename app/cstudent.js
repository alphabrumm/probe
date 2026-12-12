// probe – Coaching, Schülerseite: Fragebogen vor dem Coachinggespräch. Nur mit persönlichem QR-Code.
// Der Bogen läuft im PathFinder Play, Stil „Stickeralbum“ mit der animierten Eule Lumi als Kopfbild (12.12.2026).
// Name und Antworten verschlüsselt dieses Gerät mit dem öffentlichen Schlüssel der Klassleitung – nur sie kann sie lesen.
// Nichts bleibt dauerhaft auf dem Gerät: ein Entwurf liegt nur bis zum Schließen des Tabs im sessionStorage.
import './icons.js';
import * as K from './crypto.js';
import { VORLAGEN, vorlageDoc, STICKER } from './cvorlagen.js';
import { startPathFinder, LUMI_OWL } from '../vendor/pathfinder/core/pathfinder.js';
import { answersFromSvy } from '../vendor/pathfinder/core/pfsurvey.js';

const $ = (s, r = document) => r.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const screen = $('#screen');
const code = (new URLSearchParams(location.search).get('c') || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const PK = 'probe.cp.' + code, DK = 'probe.cd.' + code;
const unb64u = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)), c => c.charCodeAt(0));
function readPersonal(h) {
  const m = String(h || '').match(/[#&]p=([A-Za-z0-9_-]+)/); if (!m) return null;
  try { const o = JSON.parse(new TextDecoder().decode(unb64u(m[1]))); return o && typeof o.t === 'string' ? { v: String(o.v || ''), n: String(o.n || ''), t: o.t.slice(0, 64) } : null; } catch (e) { return null; }
}
let me = readPersonal(location.hash);
try { if (me) sessionStorage.setItem(PK, JSON.stringify(me)); else me = JSON.parse(sessionStorage.getItem(PK) || 'null'); } catch (e) { }
if (location.hash) history.replaceState(null, '', location.pathname + location.search); // Name und Schlüssel nicht in der Adresszeile stehen lassen
const card = html => { $('#app').hidden = true; screen.hidden = false; screen.innerHTML = `<div class="card"><img class="owl" src="${LUMI_OWL}" alt="">${html}</div>`; };

async function api(a, data = {}) {
  let r, j;
  for (let n = 0; ; n++) { // Server kurz ausgelastet (503 „busy“): still bis zu 2× neu versuchen – c_submit ersetzt einen früheren Bogen, doppelt schadet nicht
    try { r = await fetch('api.php', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ a, code, ...data }), cache: 'no-store' }); j = await r.json(); }
    catch (e) { throw new Error(r ? 'Der Server antwortet gerade nicht richtig. Bitte gleich noch einmal versuchen.' : 'Keine Verbindung zum Server. Prüfe das WLAN und versuche es noch einmal.'); }
    if (!(r.status === 503 && j?.busy && n < 2)) break;
    await new Promise(ok => setTimeout(ok, 700 + n * 900));
  }
  if (!j.ok) throw new Error(j.error || 'Fehler');
  return j;
}
const tidOf = async t => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode('probe-coaching|' + t)))].map(x => x.toString(16).padStart(2, '0')).join('');

async function boot() {
  if (!window.isSecureContext || !crypto?.subtle) { card('<h2>Diese Seite braucht HTTPS</h2><p>Bitte gib deiner Lehrkraft Bescheid: Die Adresse muss mit <b>https://</b> beginnen.</p>'); return; }
  if (!code || !me) { card('<h2>Persönlicher QR-Code nötig</h2><p>Scanne den QR-Code auf deinem Blatt. Er gehört nur dir – gib ihn nicht weiter.</p>'); return; }
  let info;
  try { info = await api('c_info'); } catch (e) { card(`<h2>Das hat nicht geklappt</h2><p class="err">${esc(e.message)}</p>`); return; }
  if (!info.open) { card(`<h2>Der Fragebogen ist geschlossen</h2><p>Sprich mit deiner Coaching-Lehrkraft, wenn du ihn noch ausfüllen möchtest.</p>`); return; }
  const tpl = info.spec || VORLAGEN[info.vorlage]; if (!tpl || !info.pub_key) { card('<h2>Dieser Fragebogen ist nicht eingerichtet.</h2>'); return; }
  let draft = {}; try { draft = JSON.parse(sessionStorage.getItem(DK) || '{}'); } catch (e) { }
  // eingebaute oder eigene Vorlage als Befragung für PathFinder; Fragen behalten ihre Kennungen (Antworten wie bisher je q.id)
  const doc = { ...vorlageDoc(tpl), id: 'coaching-' + code, title: `Hallo ${me.v || me.n}!`, subtitle: `${info.titel || 'Lerncoaching'} · Klasse ${info.klasse}`, kicker: tpl.label || 'Lerncoaching',
    design: { ...STICKER, hero: 'hintergrund', heroImg: LUMI_OWL } }; // Kopf: Lumi (animiert)
  doc.stations.unshift({ id: 'start', title: 'Los geht\'s', sub: '', blocks: [{ id: 'hinweis', type: 'info', kind: 'tipp', title: 'Nur für deine Coaching-Lehrkraft',
    html: '<p>🔒 Deine Antworten werden schon auf diesem Gerät verschlüsselt. Nur deine Coaching-Lehrkraft kann sie lesen.</p><p>Du musst nicht alles beantworten. Ehrliche Antworten helfen euch im Gespräch am meisten.</p>' }] });
  const cleanup = () => {
    try { sessionStorage.removeItem(DK); sessionStorage.removeItem(PK); } catch (e) { }
    try { for (const k of Object.keys(localStorage)) if (k.startsWith('probe-c.') || k === 'pathfinder.fortschritt.' + doc.id) localStorage.removeItem(k); } catch (e) { } // Reste des Players
  };
  screen.hidden = true; screen.innerHTML = ''; $('#app').hidden = false;
  startPathFinder({
    player: true, doc, storage: 'probe-c', appName: 'probe', logo: 'app/themes/gelb.svg', heroLogo: false, answers: draft,
    host: {
      onAnswer: (id, v, all) => { try { sessionStorage.setItem(DK, JSON.stringify(all)); } catch (e) { } },
      submitNote: 'Verschlüsselt an deine Coaching-Lehrkraft.',
      submit: async ({ answers }) => {
        const v = answersFromSvy(doc, answers);
        try {
          const tid = await tidOf(me.t);
          await api('c_submit', { tid, identity_enc: await K.seal(info.pub_key, { v: me.v, n: me.n, t: me.t }), answers_enc: await K.seal(info.pub_key, { vorlage: tpl.id, answers: v, at: Date.now() }) });
        } catch (e) { alert(e.message); return; }
        const name = me.v || me.n; cleanup(); me = null;
        card(`<h2>Danke, ${esc(name)}!</h2><p>Deine Antworten sind verschlüsselt bei deiner Coaching-Lehrkraft angekommen. Ihr sprecht im Coachinggespräch darüber.</p>
          <p class="help">Willst du noch etwas ändern? Scanne deinen QR-Code noch einmal und schicke den Bogen neu ab – der neue ersetzt den alten.</p><p class="help">Du kannst diese Seite jetzt schließen.</p>`);
      },
    },
  });
}
boot();
