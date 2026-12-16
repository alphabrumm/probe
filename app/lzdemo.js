// probe – Demo „Lernzeit“: Folgestunde zum Demo-Lernpfad „Magnetismus entdecken“ (Physik 7d).
// Beim Demo-Start legt seedLzPakete() drei Lernpakete an: „Magnetismus entdecken“ (die Vorstunde), „Der Elektromagnet“ mit Presi, Fahrplan
// und Challenge für Schnellere („Elektromagnet-Profi“). Öffnet die Lehrkraft den Kurs Physik 7d zum ersten Mal, startet ensureLzDemo() die
// Lernzeit (60 Minuten, 20 Minuten Eigenarbeit), als liefe sie schon seit 15 Minuten – also mitten in der Eigenarbeit: die Demo-Kinder
// sind gekoppelt, stecken unterschiedlich weit im Lernpfad, einige sind schon in der Challenge, drei bieten Hilfe an. Anna Alm bleibt frei
// (ihr pathfinder öffnet die Pille „Player für Schüler:innen ansehen“). Alles liegt im Demo-Konto und verschwindet mit ihm.
import { loadClass } from './klassen.js';
import { demoDoc } from '../vendor/pathfinder/core/pfpapp.js';

const rid = () => Math.random().toString(36).slice(2, 10);
const hex = async s => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s))), b => b.toString(16).padStart(2, '0')).join('');
const b64u = a => btoa(String.fromCharCode(...a)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const TITEL = 'Der Elektromagnet', CH_TITEL = 'Elektromagnet-Profi', VOR_TITEL = 'Magnetismus entdecken';
const META = { fach: 'Physik', jg: 7, min: 60 };

const LP = `# Der Elektromagnet
Untertitel: Magnetismus zum Ein- und Ausschalten
Art: Lernpfad
Kopfzeile: Physik · 7d
Ziele:
- Ich kann zeigen, dass ein elektrischer Strom ein Magnetfeld erzeugt.
- Ich kann erklären, wie man einen Elektromagneten stärker macht.
- Ich kenne Geräte, in denen ein Elektromagnet arbeitet.

## Station: Strom macht Magnetismus | Die Kompassnadel zuckt
Legt man einen Draht über eine Kompassnadel und schaltet den Strom ein, dreht sich die Nadel. Schaltet man aus, dreht sie zurück.
[Merke] Ein elektrischer Strom erzeugt um den Draht ein Magnetfeld.

### Quiz
? Was zeigt die Kompassnadel, wenn Strom durch den Draht fließt?
[x] Um den Draht gibt es ein Magnetfeld.
[ ] Der Draht ist aus Eisen. // Auch ein Kupferdraht lenkt die Nadel ab – es liegt am Strom.
[ ] Die Nadel wird warm. // Die Nadel dreht sich, weil sie ein Magnetfeld spürt.
? Was passiert, wenn man den Strom ausschaltet?
[x] Das Magnetfeld verschwindet, die Nadel dreht zurück.
[ ] Das Magnetfeld bleibt bestehen. // Ohne Strom kein Magnetfeld.
XP: 10

## Station: Die Spule | Viele Windungen, ein Magnet
Wickelt man den Draht zu einer **Spule**, verstärken sich die Magnetfelder der einzelnen Windungen.
[Merke] Eine Spule, durch die Strom fließt, wirkt wie ein Stabmagnet mit Nord- und Südpol.

### Lückentext: Die Spule
Eine Spule, durch die Strom fließt, hat wie ein Stabmagnet einen [[Nordpol]] und einen [[Südpol]]. Steckt in der Spule ein [[Eisenkern]], wird das Magnetfeld viel stärker. Ohne [[Strom]] ist die Spule kein Magnet.
Wortbank: ja
Extra: Kupferkern, Holzstab
XP: 10

## Station: Stärker machen | Der Kran soll mehr heben
Ein Schrottkran soll schwerere Teile heben. Was hilft?

### Sortieren: Was macht den Elektromagneten stärker?
stärker: mehr Windungen, größere Stromstärke, Eisenkern in der Spule
schwächer: weniger Windungen, kleinere Stromstärke, Spule ohne Kern
XP: 10

### Aufgabe: Doppelt so viele Windungen
Eine Spule hat 200 Windungen. Du wickelst noch einmal so viele dazu. Wie viele Windungen hat die Spule dann?
Antwort: 400
Tipp: „Noch einmal so viele“ heißt: 200 kommen dazu.
XP: 10

## Station: Anwendungen | Wo steckt ein Elektromagnet?
[Merke] Elektromagnete lassen sich ein- und ausschalten – deshalb stecken sie in Kränen, Klingeln, Lautsprechern und Relais.

### Zuordnen: Was macht der Elektromagnet hier?
Schrottkran -> hebt Eisenteile und lässt sie beim Ausschalten fallen
Türklingel -> zieht im Takt einen Klöppel an die Glocke
Lautsprecher -> bewegt die Membran und macht so Schall
Relais -> schaltet mit kleinem Strom einen großen Stromkreis
XP: 10
`;

const CH = `# Elektromagnet-Profi
Untertitel: Für alle, die schon fertig sind
Art: Challenge
Kopfzeile: Physik · 7d

## Station: Runde 1 | Richtig oder falsch?
### Quiz
? Ein Elektromagnet ohne Strom …
[x] … zieht keine Eisenteile an.
[ ] … zieht Eisen stärker an. // Ohne Strom kein Magnetfeld.
? Was passiert mit den Polen einer Spule, wenn der Strom andersherum fließt?
[x] Nord- und Südpol tauschen die Plätze.
[ ] Die Pole verschwinden. // Die Spule bleibt ein Magnet – nur andersherum.
XP: 10

## Station: Runde 2 | Knobelei
### Aufgabe: Der starke Kran
Ein Kran hebt mit 2 A ein Teil. Damit er schwerere Teile heben kann, verdoppelt der Kranführer die Stromstärke. Wie groß ist sie dann (in A)?
Antwort: 4
Tipp: Verdoppeln heißt mal 2.
XP: 15

### Sortieren: Dauermagnet oder Elektromagnet?
Dauermagnet: Kühlschrankmagnet, Kompassnadel
Elektromagnet: Schrottkran, Türklingel
XP: 10
`;

const FAHRPLAN = `art: tafel
titel: Der Elektromagnet
---
## Wo sind wir stehen geblieben?
- Gleiche Pole stoßen sich ab
- Feldlinien: vom Nord- zum Südpol
- Kompassnadel ist ein kleiner Magnet
## Das erwartet dich heute
- Du entdeckst: Strom macht Magnetismus
- Du machst einen Magneten stärker
- Du findest Elektromagnete im Alltag
## Ablauf
- 5 | Plenum
- 10 | Station 1: Strom macht Magnetismus
- 10 | Station 2: Die Spule
- 12 | Station 3: Stärker machen
- 10 | Station 4: Anwendungen
- 8 | Abschluss
- 5 | Hefteintrag sichern
## Schneller fertig?
- ${CH_TITEL}`;

/* Presi (16:9): Eröffnung mit Einstieg (Kran), Rückblick auf „Magnetismus entdecken“, Heute, Arbeitsauftrag; Abschluss mit Sicherung,
   Fragen und Ausblick. Folien bauen sich mit class="schritt" per Tippen auf; Animationen nur beim Einblenden, aus bei „Bewegung reduzieren“. */
const PRESI = `<!DOCTYPE html>
<html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="probe-presi" content="16:9"><title>Der Elektromagnet</title>
<style>
:root{--bg:#0f1b3d;--ink:#f4f6ff;--mut:#a9b6e8;--gelb:#ffd23f;--rot:#ff5a5f;--blau:#4ea8ff;--gruen:#3ddc97}
*{box-sizing:border-box}html,body{margin:0;background:var(--bg);color:var(--ink);font-family:system-ui,-apple-system,sans-serif}
.folie{width:100vw;height:100vh;padding:7vh 7vw;display:flex;flex-direction:column;justify-content:center;gap:3.5vh;position:relative;overflow:hidden;
  background:radial-gradient(120vh 80vh at 85% 10%,#21357a 0,transparent 60%),var(--bg)}
.kicker{font-size:2.6vh;letter-spacing:.18em;text-transform:uppercase;color:var(--gelb);font-weight:700}
h1{font-size:8vh;line-height:1.05;margin:0}h2{font-size:6.5vh;line-height:1.1;margin:0}
p,li{font-size:4vh;line-height:1.3;margin:0}ul{margin:0;padding:0;list-style:none;display:grid;gap:2.2vh}
li{padding-left:5vh;position:relative}li::before{content:"";position:absolute;left:0;top:1.2vh;width:2.4vh;height:2.4vh;border-radius:50%;background:var(--gelb)}
.zwei{display:grid;grid-template-columns:1.1fr 1fr;gap:5vw;align-items:center}
.box{background:rgba(255,255,255,.07);border:.3vh solid rgba(255,255,255,.18);border-radius:3vh;padding:3.5vh 4vh}
.gross{font-size:5.4vh;font-weight:800;color:var(--gelb)}.mut{color:var(--mut)}
.schritt{opacity:0;transform:translateY(2vh);transition:opacity .5s ease,transform .5s ease}.schritt.sichtbar{opacity:1;transform:none}
.antwort{border-left:1.2vh solid var(--gruen);padding-left:3vh}
svg{width:100%;height:auto;display:block}
/* Kran: der Magnet senkt sich, das Auto hebt sich, sobald die Antwort erscheint */
.seil{transform-origin:50% 0;transform:scaleY(.55)}.folie.probe-an .seil{animation:ab 1.6s ease-out .3s forwards}
.auto{transition:transform 1.2s ease}.folie .schritt.sichtbar ~ .bild .auto,.folie.hebt .auto{transform:translateY(-38px)}
@keyframes ab{to{transform:scaleY(1)}}
/* Kompassnadel dreht sich, wenn der Strom „an“ ist */
.nadel{transform-origin:150px 110px;transition:transform 1s cubic-bezier(.3,1.6,.5,1)}.an .nadel{transform:rotate(68deg)}
.strom{stroke-dasharray:10 12;opacity:.25}.an .strom{opacity:1;animation:fluss .8s linear infinite}
@keyframes fluss{to{stroke-dashoffset:-44}}
@media (prefers-reduced-motion:reduce){*,*::before{animation:none!important;transition:none!important}.folie.probe-an .seil{transform:none}}
</style></head><body>

<section class="folie">
  <div class="zwei">
    <div><div class="kicker">Physik · 7d</div><h1>Wie hebt ein Kran ein ganzes Auto – und lässt es auf Knopfdruck fallen?</h1>
      <p class="schritt antwort gross" style="margin-top:4vh">Mit einem Magneten, den man ausschalten kann!</p></div>
    <div class="bild"><svg viewBox="0 0 300 260" aria-label="Kran mit Magnet über einem Auto">
      <rect x="20" y="10" width="14" height="240" fill="#ffd23f"/><rect x="20" y="10" width="250" height="14" fill="#ffd23f"/>
      <g class="seil"><line x1="210" y1="24" x2="210" y2="120" stroke="#cfd6f5" stroke-width="3"/><rect x="180" y="120" width="60" height="18" rx="4" fill="#ff5a5f"/></g>
      <g class="auto"><rect x="160" y="200" width="100" height="30" rx="8" fill="#4ea8ff"/><rect x="180" y="182" width="58" height="24" rx="6" fill="#4ea8ff"/>
        <circle cx="182" cy="232" r="11" fill="#1b2650"/><circle cx="240" cy="232" r="11" fill="#1b2650"/></g>
      <line x1="10" y1="246" x2="290" y2="246" stroke="#3b4a86" stroke-width="3"/></svg></div>
  </div>
</section>

<section class="folie">
  <div class="kicker">Letzte Stunde · Magnetismus entdecken</div>
  <h2>Was wissen wir schon?</h2>
  <ul><li class="schritt">Gleiche Pole stoßen sich ab, verschiedene ziehen sich an.</li>
    <li class="schritt">Feldlinien laufen außen vom Nordpol zum Südpol.</li>
    <li class="schritt">Die Kompassnadel ist ein kleiner Magnet.</li></ul>
  <p class="schritt box">Aber: Einen Dauermagneten kann man <b>nicht ausschalten</b>. Geht das auch anders?</p>
</section>

<section class="folie">
  <div class="zwei">
    <div><div class="kicker">Heute</div><h2>Du findest heraus …</h2>
      <ul style="margin-top:3vh"><li class="schritt">… wie ein Strom Magnetismus erzeugt,</li><li class="schritt">… wie man einen Elektromagneten stärker macht,</li><li class="schritt">… wo Elektromagnete im Alltag arbeiten.</li></ul></div>
    <div class="box" id="oersted"><svg viewBox="0 0 300 220" aria-label="Kompassnadel unter einem Draht">
      <line class="strom" x1="10" y1="40" x2="290" y2="40" stroke="#ffd23f" stroke-width="6"/>
      <circle cx="150" cy="110" r="70" fill="none" stroke="#a9b6e8" stroke-width="4"/>
      <g class="nadel"><polygon points="150,48 160,110 140,110" fill="#ff5a5f"/><polygon points="150,172 160,110 140,110" fill="#f4f6ff"/></g>
      <text x="150" y="212" text-anchor="middle" fill="#a9b6e8" font-size="18">Draht über einer Kompassnadel</text></svg>
      <p class="schritt mut" style="font-size:3vh;margin-top:1vh">Strom an – die Nadel dreht sich!</p></div>
  </div>
</section>

<section class="folie">
  <div class="kicker">Arbeitsauftrag</div>
  <h2>Lernpfad „Der Elektromagnet“ am iPad</h2>
  <ul><li class="schritt">Zuerst <b>Eigenarbeit</b>: Bei Fragen hilft dir erst einmal dein Nachbar.</li>
    <li class="schritt">Danach ist deine Lehrkraft für Fragen da.</li>
    <li class="schritt">Schneller fertig? Die Challenge <b>„Elektromagnet-Profi“</b> wartet auf dich.</li></ul>
</section>

<section class="folie" data-teil="abschluss">
  <div class="kicker">Sicherung</div>
  <h2>Das nehmen wir mit</h2>
  <ul><li class="schritt">Ein elektrischer Strom erzeugt ein Magnetfeld.</li>
    <li class="schritt">Eine Spule mit Strom wirkt wie ein Stabmagnet.</li>
    <li class="schritt">Stärker wird er mit mehr Windungen, größerer Stromstärke und Eisenkern.</li>
    <li class="schritt">Elektromagnete lassen sich ein- und ausschalten.</li></ul>
</section>

<section class="folie">
  <div class="kicker">Gemeinsam besprechen</div>
  <div class="box"><p><b>Warum schaltet der Kranführer den Strom aus, um das Auto abzusetzen?</b></p>
    <p class="schritt antwort" style="margin-top:2vh">Ohne Strom kein Magnetfeld – der Magnet lässt das Auto los.</p></div>
  <div class="box"><p><b>Dein Elektromagnet ist zu schwach. Nenne zwei Möglichkeiten.</b></p>
    <p class="schritt antwort" style="margin-top:2vh">Mehr Windungen, größere Stromstärke – oder einen Eisenkern einsetzen.</p></div>
</section>

<section class="folie">
  <div class="kicker">Ausblick</div>
  <h1>Nächste Stunde: Wir bauen einen Lautsprecher.</h1>
  <p class="schritt mut">Elektromagnet trifft Dauermagnet – und plötzlich hörst du Musik.</p>
</section>

<script>
// Kompass: mit dem letzten Schritt auf Folie 3 („Strom an“) dreht sich die Nadel (Klasse an)
new MutationObserver(function(){var o=document.getElementById('oersted');if(o)o.classList.toggle('an',!!o.querySelector('.schritt.sichtbar'))}).observe(document.body,{subtree:true,attributes:true,attributeFilter:['class']});
// Kran: mit der Antwort hebt sich das Auto
new MutationObserver(function(){var f=document.querySelector('.folie');if(f)f.classList.toggle('hebt',!!f.querySelector('.schritt.sichtbar'))}).observe(document.body,{subtree:true,attributes:true,attributeFilter:['class']});
</script>
</body></html>`;

const parse = async text => { const r = await demoDoc({ lernpfadText: text }); if (!r.doc) throw new Error('Demo-Lernpfad: ' + r.errors.join('; ')); return r.doc; };
const meta = x => typeof x.meta === 'string' ? JSON.parse(x.meta || 'null') || {} : x.meta || {};

/** Lernpakete für die Demo-Lernzeit (einmal je Demo-Konto): Vorstunde, Lernpfad mit Presi, Fahrplan und Challenge für Schnellere */
export async function seedLzPakete(H) {
  const { api, K, S } = H;
  const L = (await api('lp_list')).items; if (L.some(x => x.title === TITEL)) return;
  const save = async (text, form, m) => { const d = { ...(await parse(text)), form, meta: m };
    return (await api('lp_save', { id: 0, title: d.title.replace(/<[^>]+>/g, ''), form, meta: m, doc_enc: await K.seal(S.keys.pub_key, d) })).id; };
  const { PHYSIK_LP } = await import('./playdemo.js');
  if (!L.some(x => x.title === VOR_TITEL)) await save(PHYSIK_LP, 'lernpfad', { fach: 'Physik', jg: 7, min: 45 });
  const ch = await save(CH, 'challenge', { fach: 'Physik', jg: 7 });
  const lp = await save(LP, 'lernpfad', META);
  const PL = await import('./plenum.js');
  await PL.linkChallenge(H, lp, ch);
  await PL.savePlenum(H, lp, { v: 1, vorlage: FAHRPLAN, state: null, min: 60 });
  await (await import('./lppresi.js')).savePresi(H, lp, { html: PRESI, name: 'Der Elektromagnet (Presi).html' });
}

/* Stand eines Demo-Kindes: so weit ist es im Lernpfad (Anteil 0…1), dazu Abgabe, Challenge und Hilfe */
const PLAN = { // Anna Alm fehlt mit Absicht: sie ist das Kind in der pathfinder-Vorschau
  Berti: { lp: 1, ab: 1, ch: .5, hilft: 1 }, Chiara: { lp: .75 }, Dennis: { lp: .25, tips: 2 }, Emma: { lp: 1, ab: 1, ch: .25, hilft: 1 },
  Felix: { lp: .5 }, Greta: { lp: 1, ab: 1, ch: .75 }, Hannes: { lp: .4, tips: 1 }, Ida: { lp: .6 }, Jonas: { lp: .15, tips: 3 },
  Klara: { lp: 1, ab: 1, ch: .25, hilft: 1 }, Lukas: { lp: .5 }, Mia: { lp: .9 }, Noah: null, Olivia: { lp: .35 }
};
const TASK = b => !['text', 'info', 'html', 'img', 'image', 'video', 'web'].includes(b.type);
/** Bearbeitungsstand wie ihn pathfinder schickt: Anteil, gelöste Aufgaben, Stationen */
function stand(doc, anteil, mins, tips = 0) {
  const S = (doc.stations || []).map((s, i) => ({ id: String(s.id || 's' + (i + 1)), t: String(s.title || '').replace(/<[^>]+>/g, ''), of: (s.blocks || []).filter(TASK).length || 1 }));
  const total = S.reduce((a, s) => a + s.of, 0); let left = Math.round(total * anteil);
  const st = S.map((s, i) => { const n = Math.min(s.of, left); left -= n; return { ...s, n, tips: i === 0 ? tips : 0, sols: 0, v: n > 0 || (i > 0 && S[i - 1] && n === 0 && left === 0 && anteil > 0 && false) }; });
  const solved = st.reduce((a, s) => a + s.n, 0); st.forEach((s, i) => { if (s.n > 0 || (i > 0 && st[i - 1].n === st[i - 1].of && solved < total)) s.v = true; });
  return { sum: { pct: Math.round(solved / total * 100), solved, total, mins, st }, at: Date.now() };
}

/** Lernzeit im Kurs Physik 7d starten, als liefe sie seit 15 Minuten (einmal je Demo-Konto) – true, wenn etwas angelegt wurde.
    Aufruf beim ersten Öffnen des Kurses (cid) und vor der pathfinder-Vorschau als Anna Alm (ohne cid: Kurs Physik 7d wird gesucht). */
export async function ensureLzDemo(H, cid = 0) {
  const { api, K, S } = H; if (!S.user?.is_demo) return false;
  if (!cid) { const sj = (await api('catalog')).schuljahr; cid = (await api('cl_list', { schuljahr: sj })).classes.find(c => String(c.name).toLowerCase() === '7d' && String(c.fach || '').toLowerCase() === 'physik')?.id || 0; }
  if (!cid) return false;
  const P = { cid, ...(await api('ut_class', { id: cid })) }; P.c = P.class;
  if (P.c?.kind === 'sol' || String(P.c?.name || '').toLowerCase() !== '7d' || String(P.c?.fach || '').toLowerCase() !== 'physik' || !P.ukey_enc) return false;
  if ((P.units || []).some(u => u.title === TITEL)) return false;
  if (LOCK.has(cid)) return LOCK.get(cid); // Kurs und Vorschau gleichzeitig: nur einmal anlegen
  const run = make(H, P); LOCK.set(cid, run); try { return await run; } finally { LOCK.delete(cid); }
}
const LOCK = new Map();
async function make(H, P) {
  const { api, K, S } = H;
  await seedLzPakete(H).catch(() => { });
  const L = (await api('lp_list')).items.map(x => ({ ...x, meta: meta(x) })), lpx = L.find(x => x.title === TITEL), chx = L.find(x => x.title === CH_TITEL); if (!lpx) return false;
  const open = async x => K.open(S.priv, (await api('lp_get', { id: x.id })).item.doc_enc);
  const ck = (await K.open(S.priv, P.ukey_enc)).k;
  const lpDoc = { ...(await open(lpx)), id: 'u-' + rid() + rid(), srcLp: lpx.id }, chDoc = chx ? { ...(await open(chx)), form: 'challenge', id: 'u-' + rid() + rid(), srcLp: chx.id } : null;
  const uid = (await api('ut_start', { id: P.cid, title: TITEL, form: 'lernpfad', doc_enc: await K.sealExamDoc(ck, lpDoc), lz: { dauer: 60, still: 20, lp: lpx.id, presi: 1, ago: 15 * 60, work: 5 * 60 } })).id;
  const cid = chDoc ? (await api('ut_start', { id: P.cid, title: CH_TITEL, form: 'challenge', doc_enc: await K.sealExamDoc(ck, chDoc), after_id: uid })).id : 0;
  // Demo-Kinder koppeln (wie mit dem QR-Code) und ihren Stand schicken – für die Lehrkraft verschlüsselt, wie pathfinder es tut
  const roster = (await loadClass(H, P.cid)).roster, kids = roster.filter(r => r.v in PLAN && PLAN[r.v]), sec = new Map();
  for (const r of kids) sec.set(r.sid, b64u(crypto.getRandomValues(new Uint8Array(16))));
  await api('ut_qr', { id: P.cid, items: await Promise.all(kids.map(async r => ({ sid: r.sid, qr_hash: await hex(sec.get(r.sid)) }))) });
  const pub = S.keys.pub_key, mins = [3, 4, 5, 6, 7, 8, 9];
  for (const r of kids) {
    const p = PLAN[r.v]; let tok; try { tok = (await api('ut_pair', { class: P.cid, secret: sec.get(r.sid) })).token; } catch (e) { continue; }
    try {
      await api('ut_save', { token: tok, unit: uid, data_enc: await K.seal(pub, stand(lpDoc, p.lp, 6 + Math.round(p.lp * 8), p.tips || 0)), submit: p.ab ? 1 : 0 });
      if (p.ch && cid) await api('ut_save', { token: tok, unit: cid, data_enc: await K.seal(pub, stand(chDoc, p.ch, mins[r.v.length % mins.length] - 2)) });
      if (p.hilft) { const z = (await api('ut_poll', { token: tok, have: [] }).catch(() => null))?.lz;
        if (z) await api('ut_help', { token: tok, lz: z.id, on: 1, name_enc: await K.sealExamDoc(ck, { n: `${r.v} ${String(r.n || '').slice(0, 1)}.` }) }); }
    } catch (e) { console.warn('Demo-Lernzeit:', r.v, e); }
  }
  return true;
}
