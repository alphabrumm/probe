// probe – Demo-Modus: „Player für Schüler:innen ansehen“
// Legt im Demo-Konto einmal die Kurse der 7d an (Physik, Englisch, Deutsch, Mathematik) mit laufenden Einheiten, Ansage, Kommentar und
// Lernplattform-Link, koppelt Anna Alm über den normalen Weg (Einmal-Geheimnis, nur der Hash geht an den Server) mit diesen Kursen und dem
// Lernplan 7d und öffnet pathfinder mit play.html#demo=… – pathfinder speichert dann nur in einem eigenen Demo-Speicher, der beim Beenden
// (und beim nächsten normalen Start) gelöscht wird. Alles im Demo-Konto verschwindet nach 4 Stunden mit dem Konto.
import { loadClass, keepSids } from './klassen.js';
import { demoDoc } from '../vendor/pathfinder/core/pfpapp.js';

const b64u = a => btoa(String.fromCharCode(...a)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const b64e = o => b64u(new TextEncoder().encode(JSON.stringify(o)));
const hex = async s => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s))), b => b.toString(16).padStart(2, '0')).join('');
const rid = () => Math.random().toString(36).slice(2, 10);
const ANNA = { v: 'Anna', n: 'Alm' };
const LP_LINK = 'https://lernplattform.mebis.bycs.de/course/view.php?id=4711';

export const PHYSIK_LP = `# Magnetismus entdecken
Untertitel: Pole, Kräfte und Feldlinien
Art: Lernpfad
Kopfzeile: Physik · 7d
Ziele:
- Ich kann erklären, wann sich Magnete anziehen oder abstoßen.
- Ich kann Feldlinien eines Stabmagneten beschreiben.

## Station: Pole und Kräfte | Was zieht sich an?
Jeder Magnet hat einen **Nordpol** und einen **Südpol**. Gleiche Pole stoßen sich ab, verschiedene Pole ziehen sich an.

### Quiz
? Zwei Nordpole werden einander genähert. Was passiert?
[x] Sie stoßen sich ab.
[ ] Sie ziehen sich an. // Nur verschiedene Pole ziehen sich an.
[ ] Nichts. // Magnete wirken auch ohne Berührung.
? Welcher Stoff wird von einem Magneten angezogen?
[x] Eisen
[ ] Kupfer // Kupfer ist nicht magnetisch.
[ ] Aluminium // Aluminium ist nicht magnetisch.
XP: 10

### Sortieren: Wird der Gegenstand angezogen?
angezogen: Eisennagel, Büroklammer, Schraube aus Stahl
nicht angezogen: Holzlineal, Kupferdraht, Glasmurmel
XP: 10

## Station: Magnetfeld | Feldlinien sichtbar machen
Mit Eisenfeilspänen wird das Magnetfeld sichtbar. Die **Feldlinien** verlaufen außerhalb des Magneten vom Nordpol zum Südpol.

### Lückentext: Feldlinien
Feldlinien verlaufen außerhalb des Magneten vom [[Nordpol]] zum [[Südpol]]. Wo die Feldlinien dicht liegen, ist das Magnetfeld [[stark]]. Feldlinien schneiden sich [[nie]].
Wortbank: ja
Extra: schwach, immer
XP: 10

### Zuordnen: Was gehört zusammen?
Kompassnadel -> zeigt mit ihrem Nordpol nach Norden
Eisenfeilspäne -> machen Feldlinien sichtbar
Elektromagnet -> lässt sich ein- und ausschalten
Erde -> hat ihren magnetischen Südpol im Norden
XP: 10

## Station: Anwendung | Kompass und Erde
[Merke] Die Kompassnadel ist ein kleiner Magnet. Ihr Nordpol zeigt nach Norden, weil dort der magnetische Südpol der Erde liegt.

### Aufgabe: Wie viele Pole?
Du brichst einen Stabmagneten in der Mitte durch. Wie viele Pole hat jedes der beiden Stücke?
Antwort: 2|zwei
Tipp: Jeder Magnet hat einen Nord- und einen Südpol – auch ein kleiner.
XP: 10
`;

const PHYSIK_CH = `# Magnet-Profi
Untertitel: Kurze Fragen zum Wiederholen
Art: Challenge
Kopfzeile: Physik · 7d

## Station: Runde 1 | Pole
### Quiz
? Was passiert mit einem Nordpol und einem Südpol?
[x] Sie ziehen sich an.
[ ] Sie stoßen sich ab.
? Wohin zeigt der Nordpol einer Kompassnadel?
[x] nach Norden
[ ] nach Süden
XP: 10

## Station: Runde 2 | Stoffe
### Sortieren: Magnetisch oder nicht?
magnetisch: Eisen, Nickel, Kobalt
nicht magnetisch: Kupfer, Holz, Kunststoff
XP: 10
`;

const MATHE_CH = `# Bruchrechnen-Sprint
Untertitel: Kürzen, erweitern, addieren
Art: Challenge
Kopfzeile: Mathematik · 7d

## Station: Kürzen | Gib den Zähler an
### Aufgabe: 6/8 kürzen
Kürze $\\frac{6}{8}$ so weit wie möglich. Wie heißt der Zähler?
Antwort: 3
XP: 5

### Aufgabe: 12/18 kürzen
Kürze $\\frac{12}{18}$ so weit wie möglich. Wie heißt der Nenner?
Antwort: 3
XP: 5

## Station: Addieren | Gleichnamig machen
### Lückentext: Schritt für Schritt
$\\frac{1}{2} + \\frac{1}{3}$ = [[3]]/6 + [[2]]/6 = [[5]]/6
Wortbank: ja
Extra: 4, 1
XP: 10

### Quiz
? Welcher Bruch ist größer?
[x] 3/4
[ ] 2/3 // 2/3 = 8/12, 3/4 = 9/12
XP: 5

## Station: Gleichungen | Mit dem Rechenweg
Tippe bei einer Rechenaufgabe auf **Rechenweg**: Dort formst du die Gleichung Schritt für Schritt um, statt sie jedes Mal neu zu schreiben.

### Aufgabe: Zieh die Zahl hinüber
Löse $3x + 5 = 11$. Zieh im Rechenweg zuerst die 5, dann die 3 mit dem Finger auf die andere Seite.
Antwort: 2
Rechenweg: geteilt, geführt
Rechenweg-Start: 3x + 5 = 11
Rechenweg-Gesucht: x
XP: 10

### Aufgabe: Jetzt ziehst du selbst
Löse $4x - 7 = 13$. Wähle unten die Rechenart und zieh eine Kugel über das Gleichheitszeichen – Einfaches wie 13 + 7 rechnet die App nach dem Loslassen aus.
Antwort: 5
Rechenweg: geteilt, halb
Rechenweg-Start: 4x - 7 = 13
XP: 10

### Aufgabe: Rechteck
Ein Rechteck hat den Flächeninhalt 84 cm² und ist 7 cm breit. Wie lang ist es (in cm)?
Antwort: 12
Rechenweg: geteilt, geführt
Rechenweg-Gesucht: a in cm
Rechenweg-Formel: Rechteck :: A = a*b
Tipp: Trage zuerst ein, was gegeben ist, wähle die Formel und zieh b auf die andere Seite.
XP: 15
`;

async function parse(text) { const r = await demoDoc({ lernpfadText: text }); if (!r.doc) throw new Error('Demo-Lernpfad: ' + r.errors.join('; ')); return r.doc; }

/** Kurse der 7d mit Einheiten anlegen (nur einmal je Demo-Konto) */
export async function seed(H) { // auch für die Demo-Tour (Bereich Unterricht)
  const { api, K, S } = H, cat = await api('catalog'), sj = cat.schuljahr, F = cat.alle_faecher || [];
  const fid = name => +(F.find(f => f.name.toLowerCase() === name.toLowerCase())?.id || 0);
  const list = async () => (await api('cl_list', { schuljahr: sj })).classes.filter(c => c.name.toLowerCase() === '7d');
  let L = await list(), phy = L.find(c => (c.fach || '').toLowerCase() === 'physik');
  let roster = phy ? (await loadClass(H, phy.id)).roster : [];
  if (!roster.length) roster = keepSids([], (await import('./demo.js')).DEMO_KLASSE || [ANNA]);
  const keys = new Map();
  const want = [['Physik', null], ['Englisch', LP_LINK], ['Deutsch', null], ['Mathematik', null]];
  for (const [fach, link] of want) {
    const have = L.find(c => (c.fach || '').toLowerCase() === fach.toLowerCase());
    if (have) { // vorhandener Kurs (Physik aus den Beispielprüfungen): Klassenschlüssel ergänzen
      let enc = have.ukey_enc; if (!enc) enc = (await api('ut_key', { id: have.id, ukey_enc: await K.seal(S.keys.pub_key, { k: K.newExamKey() }) })).ukey_enc;
      keys.set(fach, { id: have.id, k: (await K.open(S.priv, enc)).k });
      continue;
    }
    const k = K.newExamKey();
    const r = await api('cl_save', { name: '7d', fach_id: fid(fach), schuljahr: sj, gewicht: 2, roster_enc: await K.seal(S.keys.pub_key, roster), roster_n: roster.length,
      ukey_enc: await K.seal(S.keys.pub_key, { k }), ...(link ? { link_enc: await K.sealExamDoc(k, { url: link }) } : {}) });
    keys.set(fach, { id: r.class.id, k });
  }
  const PA = await import('./papps.js'), C = await PA.loadApps(H), app = id => C.apps.find(a => a.id === id);
  const units = [
    ['Physik', 'lernpfad', await parse(PHYSIK_LP)], ['Mathematik', 'challenge', await parse(MATHE_CH)],
  ];
  for (const [fach, id] of [['Englisch', 'sprachwerkstatt'], ['Deutsch', 'podcaststudio']]) {
    const a = app(id); if (!a) continue;
    units.push([fach, 'papp', PA.material(a, await PA.builtinLernpfad(a))]);
  }
  const anna = roster.find(r => r.v === ANNA.v && r.n === ANNA.n) || roster[0], made = [];
  for (const [fach, form, d] of units) {
    const c = keys.get(fach); if (!c) continue;
    const doc = { ...d, id: 'u-' + rid() + rid() }; if (form !== 'papp') doc.form = form;
    const title = String(doc.title || '').replace(/<[^>]+>/g, '') || 'Lernpfad';
    const { id } = await api('ut_start', { id: c.id, title, form, doc_enc: await K.sealExamDoc(c.k, doc) });
    made.push({ fach, form, id, c });
    try { await api('ut_stats', { unit: id, avg: 38 + made.length * 7, max: 100, n: roster.length }); } catch (e) { }
  }
  const lp = made.find(x => x.fach === 'Physik' && x.form === 'lernpfad');
  if (lp) {
    try { await api('ut_ann', { unit: lp.id, text_enc: await K.sealExamDoc(lp.c.k, { t: 'Heute bis Station 2 – Station 3 ist Hausaufgabe bis Donnerstag.' }), targets: null }); } catch (e) { }
    try { await api('ut_edit', { unit: lp.id, sid: anna.sid, op: 'comments', comments_enc: await K.sealExamDoc(lp.c.k, { list: [
      { id: rid(), t: 'Starke Sortierung in Station 1! Schau dir bei den Feldlinien noch einmal an, in welche Richtung sie außerhalb des Magneten laufen.', at: Date.now() - 3600e3 }] }) }); } catch (e) { }
  }
  try { await solTask(H, sj, keys.get('Physik')?.id); } catch (e) { console.warn('SOL-Auftrag mit Challenge:', e); }
  try { await (await import('./lzdemo.js')).seedLzPakete(H); } catch (e) { console.warn('Demo-Lernzeit (Lernpakete):', e); } // Folgestunde „Der Elektromagnet“ mit Presi
  return true;
}

/** SOL-Auftrag im Lernplan 7d mit angehängter Challenge (Physik): zeigt, dass Aufträge digitale Aufgaben mit Abgabe tragen können */
async function solTask(H, sj, kursId) {
  const { api, K } = H; if (!kursId) return;
  const P = (await api('sol_list', { schuljahr: sj })).items.find(p => p.name.toLowerCase() === '7d'); if (!P) return;
  let G = await api('sol_get', { id: P.id }), l = G.members.find(m => m.self)?.links.find(x => x.kurs_id === kursId);
  if (!l) { await api('sol_join', { id: P.id, kurs_id: kursId, fach: '', sids: null }); G = await api('sol_get', { id: P.id }); l = G.members.find(m => m.self)?.links.find(x => x.kurs_id === kursId); }
  if (!l) return;
  const tk = await (await import('./sol.js')).teacherKey(H); if (!tk) return;
  const k = (await K.openExamDoc(tk, G.sol_key_tk)).k, sids = (await loadClass(H, P.id)).roster.map(r => r.sid);
  const doc = { ...(await parse(PHYSIK_CH)), id: 'u-' + rid() + rid() }, x = new Date(); x.setDate(x.getDate() + 2); x.setHours(8, 0, 0, 0);
  await api('sol_task_save', { id: P.id, link_id: l.id, targets: sids, due: Math.round(x.getTime() / 1000), minutes: 15, late_ok: false,
    unit: { title: 'Magnet-Profi', form: 'challenge', doc_enc: await K.sealExamDoc(k, doc) },
    data_enc: await K.sealExamDoc(k, { t: 'Magnet-Profi: Wiederholung', x: 'Bearbeite die Challenge „Magnet-Profi“ und gib sie ab – sie bereitet dich auf die Kurzarbeit vor.', f: 'Physik', l: [] }) });
  // Prüfungsplan: ein paar Termine, Anna ist Terminbeauftragte
  const PP = await import('./pplan.js'), day = n => { const x = new Date(); x.setDate(x.getDate() + n); while (x.getDay() === 0 || x.getDay() === 6) x.setDate(x.getDate() + 1); return x.toISOString().slice(0, 10); };
  for (const e of [{ d: day(6), f: 'Deutsch', a: 'Referat', t: 'Buchvorstellung „Das fliegende Klassenzimmer“' }, { d: day(9), f: 'Mathematik', a: 'Schulaufgabe', t: 'Terme und Gleichungen' }, { d: day(13), f: 'Englisch', a: 'Kurzarbeit', t: 'Unit 4: simple past' }])
    try { await api('pp_save', { id: P.id, data_enc: await PP.seal(K, k, e) }); } catch (er) { }
  const anna = (await loadClass(H, P.id)).roster.find(r => r.v === ANNA.v && r.n === ANNA.n); if (anna) try { await api('pp_role', { id: P.id, sid: anna.sid, on: 1 }); } catch (er) { }
}

/** Einmal-Kopplung für Anna in einer Klasse bzw. einem Lernplan (wie der QR-Code der Lehrkraft) */
async function couple(H, id) {
  const { api, K, S } = H, [D, R] = await Promise.all([loadClass(H, id), api('ut_class', { id })]);
  const a = D.roster.find(r => r.v === ANNA.v && r.n === ANNA.n); if (!a) return null;
  let enc = R.ukey_enc; if (!enc) enc = (await api('ut_key', { id, ukey_enc: await K.seal(S.keys.pub_key, { k: K.newExamKey() }) })).ukey_enc;
  const k = (await K.open(S.priv, enc)).k, s = b64u(crypto.getRandomValues(new Uint8Array(16)));
  await api('ut_qr', { id, items: [{ sid: a.sid, qr_hash: await hex(s) }] });
  return { c: id, s, k, v: a.v, n: a.n };
}

/** Pille unten rechts (nur Demo-Konten): öffnet pathfinder als Anna Alm */
export async function openPlayDemo(H, win) {
  const { api, withBusy, toast, esc } = H;
  try {
    const L = await withBusy('pathfinder wird für Anna Alm vorbereitet …', async () => {
      const sj = (await api('catalog')).schuljahr;
      let C = (await api('cl_list', { schuljahr: sj })).classes.filter(c => c.name.toLowerCase() === '7d');
      const ready = ['englisch', 'deutsch', 'mathematik'].every(f => C.some(c => (c.fach || '').toLowerCase() === f));
      if (!ready) { await seed(H); C = (await api('cl_list', { schuljahr: sj })).classes.filter(c => c.name.toLowerCase() === '7d'); }
      try { await (await import('./lzdemo.js')).ensureLzDemo(H); } catch (e) { console.warn('Demo-Lernzeit:', e); } // laufende Lernzeit „Der Elektromagnet“ – Anna sieht sie in pathfinder
      const ids = C.map(c => c.id);
      try { const P = (await api('sol_list', { schuljahr: sj })).items.find(p => p.name.toLowerCase() === '7d'); if (P) ids.push(P.id); } catch (e) { }
      const out = []; for (const id of ids) { try { const x = await couple(H, id); if (x) out.push(x); } catch (e) { } }
      return out;
    });
    if (!L.length) throw new Error('Keine Kurse für Anna Alm gefunden.');
    const url = new URL('play.html', location.href).href.replace(/[?#].*$/, '') + '#demo=' + b64e(L);
    if (win && !win.closed) win.location.href = url; else window.open(url, '_blank');
  } catch (er) { try { win?.close(); } catch (e) { } toast('⚠ ' + esc(er.message), 6000); }
}
