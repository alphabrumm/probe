// probe-Apps im Modul Unterricht (Lehrkraft): welche Apps es gibt, Freigaben, „Lernpfad + App“ bauen (links die App, rechts
// der Lernpfad-Editor), eigene App per KI ergänzen (mit probe-Check), Live-Ansicht einer App-Einheit.
// Protokoll und Sandbox: vendor/pathfinder/core/pfpapp.js
import { makeSplit, makeDuo } from './split.js';
import { kiBtn, kiCopy, KI_ICON } from '../vendor/pathfinder/core/pfki.js';
import { ic } from './icons.js';
import { readManifest, urlAppHtml, withAppUrl, fileAppHtml, appFullHtml, checkApp, mountApp, appPromptRules, appBuildPrompt, appFixPrompt, appFitsFach, appFitsJg, appEditPrompt, appBlocksFixPrompt, readAppAnswer, setManifest, demoDoc, pappPlugin, appDemoTasks, themeDesign, appCheckPrompt, appExamRules } from '../vendor/pathfinder/core/pfpapp.js';
export { themeDesign }; // Design der App → doc.design (Gerüst eines App-Lernpfads)

const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const plain = s => String(s || '').replace(/<[^>]*>/g, '').trim();
const lc = s => String(s || '').trim().toLowerCase();

/** eingebaute Apps; html-Apps bringen ihren Steckbrief in der Datei mit */
export const BUILTIN = [
  { id: 'jpad', kind: 'jpad', name: 'JPad', icon: '☕', fach: 'Informatik', label: 'Als Java-Projekt realisieren', hint: 'Lernpfad und Code nebeneinander in JPad, mit Programmier-Aufgaben', beschreibung: 'Java programmieren am iPad (Online-IDE)', ready: true },
  // große Apps mit eigener Adresse (probe-App-Protokoll, ?probeapp=1): Steckbrief kommt von der App (probe-app.json), sonst aus apps/<id>.json
  { id: 'qpad', kind: 'url', label: 'Als SQL-Projekt realisieren', ready: true },
  { id: 'flowpad', kind: 'url', label: 'Als FlowPad-Projekt realisieren', ready: true, beispiel: true, alleFaecher: true }, // Standard-App für alle Fächer (Tabellenkalkulation, z. B. Mathe/Physik) – Fach aus dem Steckbrief wird übergangen
  { id: 'hyperpad', kind: 'url', label: 'Als HTML-Projekt realisieren (HyperPad)', ready: true },
  { id: 'weos', kind: 'url', label: 'Als EOS-Projekt realisieren (wEOS)', ready: true },
  // Beispiel-Apps: jede Lehrkraft sieht sie (unabhängig vom Fach), bis sie sie ausblendet (✕; Nutzermenü „Beispiel-Apps einblenden“)
  { id: 'zellaufbau', kind: 'html', file: 'apps/zellaufbau.html', ready: true, beispiel: true },
  { id: 'textwerkstatt', kind: 'html', file: 'apps/textwerkstatt.html', ready: true, beispiel: true },
  { id: 'quellenwerkbank', kind: 'html', file: 'apps/quellenwerkbank.html', ready: true, beispiel: true },
  { id: 'skillbox', kind: 'html', file: 'apps/skillbox.html', ready: true, beispiel: true },
  { id: 'sprachwerkstatt', kind: 'html', file: 'apps/sprachwerkstatt.html', ready: true, beispiel: true }, // Fremdsprachen; Vorlesen und Aufnehmen über den Player (mikrofon: true)
  { id: 'podcaststudio', kind: 'html', file: 'apps/podcaststudio.html', ready: true, beispiel: true }, // alle Fächer; Aufnahmen im Speicher des Players (speicher: true), Teilen und Abgabelink über den Player
  { id: 'samplepad', kind: 'html', file: 'apps/samplepad.html', ready: true, beispiel: true }, // alle Fächer: Sampler + Step-Sequencer; Samples im Speicher des Players (speicher: true); eigenständig über apps/samplepad/
  { id: 'chemietoolbox', kind: 'html', file: 'apps/chemietoolbox.html', ready: true, beispiel: true }, // Chemie: Periodensystem, Strukturformeln, Redox, Rechnen, Säuren und Basen (Prüfungsmodus)
  { id: 'textefolien', kind: 'html', file: 'apps/textefolien.html', ready: true, beispiel: true }, // alle Fächer: Dokumente und Präsentationen, Export .docx/.pptx/PDF über den Player (Prüfungsmodus)
  { id: 'rechenweg', kind: 'html', file: 'apps/rechenweg.html', ready: true, beispiel: true }, // MINT: Rechenwege notieren (dasselbe Werkzeug wie der Knopf „Rechenweg“ an Rechenaufgaben); erzeugt mit tools/build-rechenweg.mjs
  { id: 'inspectormusic', kind: 'html', file: 'apps/inspector-music.html', ready: true, beispiel: true },
  { id: 'farbenlehre', kind: 'html', file: 'apps/farbenlehre.html', ready: true, beispiel: true }, // Kunst 5–13: Farben mischen im Malkasten (subtraktiv) und mit Licht (additiv) // aus alphabrumm/bach: node tools/build-inspector.js → inspector/app.html
  { id: 'stromkreislabor', kind: 'html', file: 'apps/stromkreislabor.html', ready: true, beispiel: true }, // Physik 7–11: Gleich- und Wechselstromkreise mit Multimetern wie im Physiksaal (Verkabelung wird geprüft), Spulen, Transformator, Kompass
  { id: 'experiment', kind: 'html', file: 'apps/experiment.html', ready: true, beispiel: true }, // Naturwissenschaften 5–13: Experiment in 7 Schritten (Frage, Hypothese, Messreihe, Bilder/Stroboskop, Auswertung mit Modellen, Ergebnis, PDF-Protokoll); Bilder im Speicher des Players (speicher: true)
];

let CACHE = null;
/** Prüfwert (20 Hex-Zeichen) – erkennt eine neue mitgelieferte Fassung einer eingebauten App */
const sha20 = async s => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))].map(b => b.toString(16).padStart(2, '0')).join('').slice(0, 20);
/** Steckbrief einer App als Text (wie er in der Datei steht) */
export const rawManifest = html => ((String(html || '').match(/<script[^>]*id=["']probe-app["'][^>]*>([\s\S]*?)<\/script>/i) || [])[1] || '').trim();
/** alle Apps, die es für diese Lehrkraft gibt (eingebaute + eigene), mit Steckbrief, HTML und Freigabe */
export async function loadApps(H, force = false) {
  if (CACHE && !force && CACHE.uid === H.S.user?.id) return CACHE; // nach Ab- und Anmelden ohne Neuladen nicht die Liste der vorigen Lehrkraft zeigen
  const [R, L] = await Promise.all([H.api('papp_rules'), H.api('lp_list')]);
  const out = [], drafts = [];
  for (const b of BUILTIN) {
    let a = { ...b, builtin: true };
    if (b.kind === 'url') { // Adresse von probe (Test- bzw. Live-Fassung der App), Steckbrief möglichst frisch von der App
      const url = L.apps?.[b.id]; if (!url) continue;
      let raw = null;
      try { const r = await fetch(url + 'probe-app.json', { cache: 'no-cache' }); if (r.ok) raw = await r.json(); } catch (e) { }
      if (!raw) try { raw = await (await fetch(`apps/${b.id}.json`, { cache: 'no-cache' })).json(); } catch (e) { continue; }
      const ov = R.overrides?.[b.id], origHash = await sha20(JSON.stringify(raw)); // ein Admin hat den Steckbrief für alle geändert (Demo, Design, Regeln)
      let man = raw; if (ov?.kind === 'url') try { man = JSON.parse(ov.manifest); } catch (e) { }
      try { const html = urlAppHtml(url, man), { m } = readManifest(html); if (!m) continue; out.push({ ...a, kind: 'html', url, name: m.name, icon: m.icon, beschreibung: m.beschreibung, fach: b.alleFaecher ? '' : m.fach, jg: m.jg, m, html,
        origHash, ...(ov ? { override: ov, newBase: !!ov.base_hash && ov.base_hash !== origHash } : {}) }); } catch (e) { }
      continue;
    }
    if (b.file) {
      // in Lernpfade und Prüfungen kommt nur ein Verweis auf die Datei (appfile.php: die von einem Admin geänderte Fassung, sonst die mitgelieferte) –
      // große Apps wie Inspector Music (6 MB) sprengen sonst die Upload-Grenze
      try { const full = await (await fetch(b.file, { cache: 'no-cache' })).text(), ov = R.overrides?.[b.id], raw = ov?.kind === 'file' ? ov.manifest : rawManifest(full), { m } = readManifest(`<script type="application/json" id="probe-app">${raw}</script>`);
        if (m && raw) a = { ...a, name: m.name, icon: m.icon, beschreibung: m.beschreibung, fach: m.fach, jg: m.jg, m, html: fileAppHtml(`appfile.php?id=${b.id}`, raw), origHash: await sha20(full),
          ...(ov ? { override: ov, newBase: !!ov.base_hash && ov.base_hash !== await sha20(full) } : {}) }; else continue; }
      catch (e) { continue; }
    }
    out.push(a);
  }
  const OWN = (L.items || []).filter(x => x.form === 'app');
  let MINE = []; if (OWN.length) try { MINE = (await H.api('lps_mine')).items.filter(s => s.form === 'app'); } catch (e) { }
  for (const x of OWN) {
    try { const { item } = await H.api('lp_get', { id: x.id }); let d = await H.K.open(H.S.priv, item.doc_enc), by = '';
      if (d?.draft) { drafts.push({ lpid: x.id, kind: d.draft, target: d.target || '', name: d.info?.name || d.title || 'Neue App', beschreibung: d.info?.beschreibung || d.wish || '', at: d.at || 0, doc: d }); continue; } // Entwurf („In Bearbeitung“): noch keine nutzbare App
      // ein App-Admin hat die geteilte App geändert → in die eigene Fassung übernehmen (die bisherige bleibt unter „Versionen“)
      const s = MINE.filter(s => +s.lp_id === x.id && s.updated_by && +s.updated_by !== +R.me && +s.updated > +x.updated).sort((p, q) => q.updated - p.updated)[0];
      if (s) try { const { item: si } = await H.api('lps_doc', { id: s.id }), { k } = await H.K.open(H.S.priv, si.owner_key), sd = await H.K.openExamDoc(k, si.doc_enc);
        if (sd?.html && sd.html !== d.html) {
          const om = readManifest(d.html).m || {}, nm = readManifest(sd.html).m || {};
          d = { ...d, title: sd.title || nm.name || d.title, html: sd.html, versions: [{ html: d.html, at: Date.now(), v: om.version, note: 'vor der Änderung von ' + (s.by_kuerzel || 'App-Admin') }, ...(d.versions || [])].slice(0, 5) };
          await H.api('lp_save', { id: x.id, title: plain(d.title), form: 'app', meta: x.meta || {}, doc_enc: await H.K.seal(H.S.keys.pub_key, d) }); by = s.by_kuerzel || 'App-Admin';
        } } catch (e) { }
      const { m } = readManifest(d.html); if (m) out.push({ id: 'own' + x.id, lpid: x.id, lp: x.id, kind: 'html', own: true, name: m.name, icon: m.icon, beschreibung: m.beschreibung, fach: m.fach, jg: m.jg, m, html: d.html, ready: true, ...(by ? { editedBy: by } : {}) }); }
    catch (e) { }
  }
  // mit mir geteilte Apps: nur nutzbar (Lernpfade damit bauen, Demo) – bearbeiten nur App-Admins (von der Besitzerin ernannt); Änderungen kommen automatisch
  try {
    const I = await H.api('lps_inbox');
    const seen = new Set(); // dieselbe App über mehrere Freigaben (z. B. persönlich und an alle) nur einmal
    for (const x of (I.items || []).filter(x => x.form === 'app')) {
      if (x.lp_id && seen.has(+x.lp_id)) continue; if (x.lp_id) seen.add(+x.lp_id);
      try { const { item } = await H.api('lps_get', { id: x.id }), { k } = await H.K.open(H.S.priv, item.key_enc), d = await H.K.openExamDoc(k, item.doc_enc), { m } = readManifest(d.html);
        if (m) out.push({ id: 'sh' + x.id, sid: x.id, ...(x.lp_id ? { lp: +x.lp_id } : {}), kind: 'html', shared: true, from: x.kuerzel + (x.name ? ` (${x.name})` : ''), name: m.name, icon: m.icon, beschreibung: m.beschreibung, fach: m.fach, jg: m.jg, m, html: d.html,
          ...(+x.app_admin ? { appAdmin: true, appLp: +x.lp_id, appKey: k, appDoc: d } : {}) }); }
      catch (e) { }
    }
  } catch (e) { }
  for (const a of out) a.rule = R.rules?.[a.id] || null;
  CACHE = { local: Array.isArray(L.apps_lokal) ? L.apps_lokal : [], admin: !!R.admin, grants: Array.isArray(R.grants) ? R.grants : null, apps: out, hidden: H.S.user?.prefs?.apps_aus || [], drafts: drafts.sort((a, b) => b.at - a.at), faecher: R.faecher || [], meine: R.meine || [], me: R.me, uid: H.S.user?.id };
  return CACHE;
}
export function dropCache() { CACHE = null; }
export const fullHtml = html => appFullHtml(html); // eingebaute Datei-App: ganze Datei (für den Export)
/** vom Admin freigegeben? (null = alle: Admin, Demo); eigene und geteilte Apps über „eigene“ */
export const granted = (C, a) => !C.grants || C.grants.includes(a.own || a.shared ? 'eigene' : a.id);
/** darf die Lehrkraft eigene probe-Apps bauen und geteilte nutzen? */
export const canOwn = C => !C.grants || C.grants.includes('eigene');
/** hat die Lehrkraft überhaupt Apps? (sonst keine Kategorie Apps und keine App-Angebote im KI-Dialog) */
export const anyApps = C => canOwn(C) || C.apps.some(a => allowed(C, a));
/** darf die Lehrkraft die App (für dieses Fach) nutzen? Freigabe je Lehrkraft durch den Admin; in einem Fach nur passende Apps */
export function allowed(C, a, fach) {
  if (!granted(C, a)) return false;
  if (a.own || a.shared) return true;
  if ((C.hidden || []).includes(a.id)) return false; // ausgeblendete Beispiel-App (auch in der KI-Auswahl)
  if (fach) return appFitsFach(a, fach);
  return true;
}
/** Fächer, für die die App gilt (für den KI-Dialog: „fach“ als Liste) */
const fachList = a => a.fach || ''; // Fach aus dem Steckbrief (wer die App nutzt, legt der Admin je Lehrkraft fest)
/** Liste für den KI-Dialog (Schritt 2, „Umsetzung als App“) */
export async function kiApps(H) {
  const C = await loadApps(H);
  return C.apps.filter(a => allowed(C, a)) // nur Apps, die die Lehrkraft sieht – keine, dann bietet der KI-Dialog keine App-Umsetzung an
    .map(a => ({ id: a.id, name: a.name, icon: a.icon, fach: a.own ? (a.fach || '') : fachList(a), jg: a.jg || '', ready: a.ready !== false, label: a.label || `Mit der App „${a.name}“`,
      hint: a.hint || a.beschreibung || '', loesungsansicht: !!a.m?.loesungsansicht, loesung: a.m?.loesung || '', rules: a.m ? appPromptRules(a.m) : '', rulesBlock: a.m ? appPromptRules(a.m, { block: true, id: a.id }) : '', ...(a.m?.theme ? { theme: a.m.theme } : {}) }));
}

/** Apps für Prüfungen: nur mit Prüfungsmodus (keine Rückmeldung in der Prüfung, Bewertung per „check“ bei der Lehrkraft) */
export async function examApps(H) {
  const C = await loadApps(H);
  // Apps mit Kopie in probe (flowpad/): Prüfungen laden diese – fremde Domains sperrt das MDM in Prüfungen (und das iPad meldet sonst „Fokus verlassen“)
  const ex = a => a.builtin && C.local.includes(a.id) ? withAppUrl(a.html, new URL(a.id + '/', location.href).href) : a.html;
  return C.apps.filter(a => a.html && a.m?.pruefungsmodus && allowed(C, a)).map(a => ({ id: a.id, name: a.name, icon: a.icon || '🧩', html: ex(a), fach: a.own || a.beispiel ? (a.fach || '') : fachList(a), jg: a.jg || '',
    vorlagen: a.m.vorlagen || '', pruefung: a.m.pruefung || '', loesungsansicht: !!a.m.loesungsansicht, loesung: a.m.loesung || '', events: (a.m.events || []).map(e => e.name), label: `Mit der App „${a.name}“`, hint: a.beschreibung || '', rules: appExamRules({ ...a.m, id: a.id }) }));
}

/* ---------- Material „Lernpfad + App“ ---------- */
/** Steckbrief ohne eingebauten Lernpfad (der steckt im Material) */
const slim = m => { const { lernpfad, lernpfadText, ...rest } = m || {}; return m ? { ...rest, demoTasks: m.demoTasks ?? appDemoTasks(m) } : rest; }; // Demo-Beispiele bleiben für die KI
export function material(a, lernpfad) {
  return { form: 'papp', title: plain(lernpfad?.title) || a.name, app: { id: a.id, m: slim(a.m), html: a.html }, lernpfad: lernpfad || null, meta: lernpfad?.meta || (a.fach ? { fach: String(a.fach).split(',')[0].trim() } : {}) };
}
/* ---------- App-Fassungen im Lernpaket ----------
   Ein Lernpaket hält die Fassung der Apps seiner App-Aufgaben fest: doc.apps[id] = { id, name, icon, m, v, h, lp, at } – h ist das Kennzeichen der Fassung.
   Die App selbst liegt einmal je Lehrkraft und Fassung in der Ablage (Tabelle lp_appsnaps, gepackt und mit ihrem Schlüssel verschlüsselt) – so bleibt
   das Lernpaket klein (Speichern im Editor lädt sie nicht jedes Mal mit hoch), startet aber in Jahren noch genau so. Neue Fassungen übernimmt es nur über
   „Apps aktualisieren“ (mit Prüfung). Geteilte Lernpakete tragen die App gepackt in sich (gz), gestartete Einheiten und Dateien offen (html). */
const isFileApp = html => /<meta\s+name=["']probe-app-file["']/i.test(String(html || '').slice(0, 600));
const b64e = u8 => { let t = ''; for (let i = 0; i < u8.length; i += 0x8000) t += String.fromCharCode(...u8.subarray(i, i + 0x8000)); return btoa(t); };
const b64d = t => Uint8Array.from(atob(t), c => c.charCodeAt(0));
async function gzPack(text) { if (typeof CompressionStream === 'undefined') return null; try { return b64e(new Uint8Array(await new Response(new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer())); } catch (e) { return null; } }
async function gzUnpack(t) { return new Response(new Blob([b64d(t)]).stream().pipeThrough(new DecompressionStream('gzip'))).text(); }
/** Kennzeichen einer Fassung (die ersten 16 Zeichen des SHA-256 über das HTML) */
export async function appHash(html) { return b64e(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(String(html || ''))))).slice(0, 16); }
const SNAPS = new Map(), HAVE = new Set(); // in dieser Sitzung: Kennzeichen → HTML; Kennzeichen, die in meiner Ablage liegen
/** Fassung in meine Ablage legen (falls noch nicht da) */
async function storeSnap(H, h, html) {
  SNAPS.set(h, html); if (HAVE.has(h)) return;
  const r = await H.api('snap_has', { hs: [h] }); if ((r.has || []).includes(h)) { HAVE.add(h); return; }
  const z = await gzPack(html); await H.api('snap_put', { h, enc: await H.K.seal(H.S.keys.pub_key, z ? { gz: z } : { html }) }); HAVE.add(h);
}
/** HTML einer festgehaltenen bzw. mitgelieferten App: offen, gepackt oder aus meiner Ablage */
export async function snapHtml(e, H) {
  if (!e) return ''; if (typeof e.html === 'string' && e.html) return e.html;
  if (e.gz) try { return await gzUnpack(e.gz); } catch (err) { }
  if (e.h && SNAPS.has(e.h)) return SNAPS.get(e.h);
  if (e.h && H) try { const enc = (await H.api('snap_get', { hs: [e.h] })).snaps?.[e.h]; if (enc) { const o = await H.K.open(H.S.priv, enc), html = o?.html || (o?.gz ? await gzUnpack(o.gz) : ''); if (html) { SNAPS.set(e.h, html); HAVE.add(e.h); return html; } } } catch (err) { }
  return '';
}
const light = e => { const { html, gz, ...r } = e || {}; return r; };
/** Kennungen der Apps, die App-Aufgaben öffnen (auch die zweite App daneben) */
export const usedAppIds = doc => [...new Set((doc?.stations || []).flatMap(s => s.blocks || []).filter(b => b.type === 'apptask' && b.app).flatMap(b => [String(b.app), ...(b.app2 && b.app2 !== b.app ? [String(b.app2)] : [])]))];
/** App-Fassung festhalten: in die Ablage, im Lernpaket nur der Verweis */
async function pinOf(H, a, html = a.html) {
  if (isFileApp(html)) html = await appFullHtml(html); // eingebaute App (Datei auf dem Server): die ganze Datei, nicht den Verweis
  const h = await appHash(html); await storeSnap(H, h, html);
  return { id: a.id, name: a.name, icon: a.icon || '', m: slim(a.m), v: String(a.m?.version ?? ''), h, ...(a.lp ? { lp: a.lp } : {}), at: Date.now() };
}
/** Lernpaket speichern: jede genutzte App festhalten – vorhandene Fassungen bleiben, neu genutzte kommen in der aktuellen Fassung dazu; mitgelieferte (geteilt, Datei, alte Stände) wandern in die Ablage */
export async function pinApps(H, doc) {
  const ids = usedAppIds(doc); if (!ids.length) { delete doc.apps; return { miss: [], neu: [] }; }
  let C = null; const out = {}, miss = [], neu = [];
  for (const id of ids) {
    const e = doc.apps?.[id];
    if (e && (e.html || e.gz)) { let html = e.html ? e.html : await gzUnpack(e.gz); if (isFileApp(html)) html = await appFullHtml(html).catch(() => html);
      const h = await appHash(html); await storeSnap(H, h, html); out[id] = { ...light(e), v: e.v ?? String(e.m?.version ?? ''), h, at: e.at || Date.now() }; continue; }
    if (e?.h) { out[id] = light(e); continue; }
    C = C || await loadApps(H); const a = C.apps.find(x => x.id === id && x.html); if (!a) { miss.push(id); continue; }
    out[id] = await pinOf(H, a); neu.push(id);
  }
  doc.apps = out; return { miss, neu };
}
/** zum Teilen: die festgehaltenen Apps gepackt ins Lernpaket legen (die Empfänger haben meine Ablage nicht) */
export async function inlineApps(H, doc) {
  for (const id of usedAppIds(doc)) { const e = doc.apps?.[id]; if (!e || e.gz) continue; const html = await snapHtml(e, H); if (!html) continue; const z = await gzPack(html); doc.apps[id] = { ...light(e), ...(z ? { gz: z } : { html }) }; }
}
/** normaler Lernpfad/Challenge zum Starten, als Datei oder zum Korrigieren: Apps offen (html) mitgeben – die festgehaltene Fassung, sonst die aktuelle; fehlende Kennungen zurück */
export async function bundleApps(H, doc) {
  const ids = usedAppIds(doc);
  if (!ids.length) { delete doc.apps; return []; }
  let C = null; const out = {}, miss = [];
  for (const id of ids) {
    const e = doc.apps?.[id], html = await snapHtml(e, H);
    if (html) { out[id] = { ...light(e), html }; continue; }
    C = C || await loadApps(H); const a = C.apps.find(x => x.id === id && x.html); if (!a) { miss.push(id); continue; }
    out[id] = { id, name: a.name, icon: a.icon || '', m: slim(a.m), v: String(a.m?.version ?? ''), ...(a.lp ? { lp: a.lp } : {}), html: a.html };
  }
  doc.apps = out; return miss;
}
/** übernommenes Lernpaket: App-Aufgaben auf die eigene Kennung derselben App umstellen (geteilte Apps heißen bei jeder Lehrkraft anders) – die Fassung bleibt */
export async function remapApps(H, doc) {
  const ids = usedAppIds(doc); if (!ids.length || !doc.apps) return 0;
  const C = await loadApps(H), map = {};
  for (const id of ids) { if (C.apps.some(a => a.id === id)) continue; const lp = doc.apps[id]?.lp; const a = lp && C.apps.find(x => x.lp === lp); if (a && !doc.apps[a.id]) map[id] = a.id; }
  for (const [o, n] of Object.entries(map)) { doc.apps[n] = { ...doc.apps[o], id: n }; delete doc.apps[o]; }
  if (Object.keys(map).length) for (const s of doc.stations || []) for (const b of s.blocks || []) if (b.type === 'apptask') { if (map[b.app]) b.app = map[b.app]; if (map[b.app2]) b.app2 = map[b.app2]; }
  return Object.keys(map).length;
}
/** Apps des Lernpakets mit neuerer Fassung in der App-Liste → [{ id, alt, a }] */
export async function appUpdates(H, doc) {
  const out = []; if (!doc?.apps) return out; const C = await loadApps(H);
  for (const id of usedAppIds(doc)) { const e = doc.apps[id], a = C.apps.find(x => x.id === id && x.html); if (!e || !a) continue;
    const same = isFileApp(a.html) ? (e.v || '') === String(a.m?.version ?? '') : (e.h || '') === await appHash(a.html);   // eingebaute Datei-Apps: Versionsnummer im Steckbrief (ohne die ganze Datei zu laden)
    if (!same) out.push({ id, alt: e, a }); }
  return out;
}
/** passt die neue Fassung zu den App-Aufgaben? → Liste der Probleme (leer = passt) */
export async function checkUpdate(doc, id, a) {
  const P = [], T = (doc.stations || []).flatMap(s => s.blocks || []).filter(b => b.type === 'apptask' && (b.app === id || b.app2 === id)), ev = (a.m?.events || []).map(e => e.name);
  for (const b of T) if (b.app === id && b.event && !ev.includes(b.event)) P.push(`„${plain(b.title) || 'App-Aufgabe'}“: das Ereignis „${b.event}“ gibt es in der neuen Fassung nicht mehr`);
  const html = isFileApp(a.html) ? await appFullHtml(a.html) : a.html;
  const r = await checkApp(html).catch(er => ({ ok: false, errors: [er.message] })); if (!r.ok) P.push('Der probe-Check meldet Fehler: ' + (r.errors || []).slice(0, 2).join(' · '));
  const V = T.map(b => b.app === id ? { id: b.id, title: plain(b.title) || 'App-Aufgabe', vorlage: b.vorlage || '', pruefung: b.pruefung || '' } : { id: b.id + '~2', title: plain(b.title) || 'App-Aufgabe', vorlage: b.vorlage2 || '', pruefung: '' }).filter(t => t.vorlage || t.pruefung);
  if (r.ok && V.length) P.push(...await probeVorlagen(html, V));
  return P;
}
/** neue Fassung unsichtbar laden und jede Vorlage der Aufgaben schicken – Fehlermeldungen der App sammeln */
function probeVorlagen(html, V) {
  return new Promise(res => {
    const box = document.createElement('div'); box.style.cssText = 'position:fixed;left:-10000px;top:0;width:800px;height:600px;opacity:0;pointer-events:none'; box.setAttribute('aria-hidden', 'true'); document.body.appendChild(box);
    const errs = []; let cur = null, app = null, done = false;
    const end = () => { if (done) return; done = true; clearTimeout(tt); try { app?.destroy(); } catch (e) { } box.remove(); res([...new Set(errs)]); };
    const tt = setTimeout(() => { if (!app?.ready) errs.push('Die neue Fassung startet nicht.'); end(); }, 12000);
    app = mountApp(box, { html, state: null, onError: msg => errs.push(`${cur ? '„' + cur.title + '“: ' : ''}die App meldet einen Fehler (${String(msg).slice(0, 120)})`),
      onReady: async () => { for (const t of V) { cur = t; try { app.task(t); } catch (e) { errs.push(`„${t.title}“: ${e.message}`); } await new Promise(r => setTimeout(r, 900)); } end(); } });
  });
}
/** Apps eines Lernpakets auf neue Fassungen umstellen (nur die übergebenen Kennungen) */
export async function takeUpdates(H, doc, list) { for (const u of list) doc.apps[u.id] = await pinOf(H, u.a); }
/** eingelesene Datei: mitgebrachte Apps (doc.apps) wie eigene Apps prüfen – was den probe-Check nicht besteht, fliegt raus; Namen zurück */
export async function checkBundled(doc) {
  const out = []; for (const [id, a] of Object.entries(doc?.apps || {})) { const ok = typeof a?.html === 'string' && readManifest(a.html).m && (await checkApp(a.html).catch(() => ({ ok: false }))).ok; if (!ok) { delete doc.apps[id]; out.push(a?.name || id); } }
  return out;
}
/** Datei „Lernpfad + App“ einlesen (z. B. ein fertiger App-Lernpfad zum Herunterladen): App wird wie eine eigene App geprüft */
export async function importMaterial(d) {
  const html = typeof d?.app?.html === 'string' ? d.app.html : '', { m } = html ? readManifest(html) : {};
  if (!m) throw new Error('In dieser Datei steckt keine gültige probe-App (Steckbrief fehlt).');
  const res = await checkApp(html).catch(er => ({ ok: false, errors: [er.message] }));
  if (!res.ok) throw new Error('Die App in dieser Datei besteht den probe-Check nicht: ' + (res.errors || []).slice(0, 2).join(' · '));
  let lp = d.lernpfad; if (!Array.isArray(lp?.stations)) lp = await builtinLernpfad({ m }); // ohne Lernpfad: der Demo-Lernpfad der App
  if (!Array.isArray(lp?.stations)) throw new Error('In dieser Datei steckt kein Lernpfad.');
  if (!['lernpfad', 'challenge'].includes(lp.form)) lp.form = 'lernpfad'; delete lp.exam;
  const id = String(d.app.id || m.name || 'app').replace(/[^\w-]/g, '').slice(0, 40) || 'app';
  return { ...material({ id, m, html }, lp), ...(d.meta && typeof d.meta === 'object' ? { meta: d.meta } : {}) };
}
/** eingebauter Lernpfad der App (Steckbrief: lernpfad oder lernpfadText) als pathfinder-Dokument */
export async function builtinLernpfad(a) {
  if (a.m?.lernpfad) return JSON.parse(JSON.stringify(a.m.lernpfad));
  if (!a.m?.lernpfadText) return null;
  return (await demoDoc(a.m)).doc; // Demo im pathfinder-Textformat, im Design der App
}

/* ---------- Bauen: links die App (zum Ausprobieren), rechts der Lernpfad-Editor mit „App-Aufgaben“ ---------- */
/** save(id, mat) → id; onDone() nach dem Schließen */
/** Lernpfad mit fester App → normaler Lernpfad: jede App-Aufgabe öffnet die App (b.app), die App reist in doc.apps mit */
export function unfixDoc(mat, d) {
  const doc = JSON.parse(JSON.stringify(d || mat.lernpfad || {})), a = mat.app || {};
  (doc.stations || []).forEach(s => { delete s.appView; (s.blocks || []).forEach(b => { if (b.type === 'apptask') b.app = a.id; }); });
  doc.apps = { [a.id]: { id: a.id, name: a.m?.name || a.id, icon: a.m?.icon || '', m: a.m, html: a.html } };
  if (!['lernpfad', 'challenge'].includes(doc.form)) doc.form = 'lernpfad'; if (mat.meta) doc.meta = mat.meta; doc.title = doc.title || mat.title;
  return doc;
}
export function authorPapp(H, { id = null, mat, ki = false, save, onDone, unfix }) {
  const { esc, toast } = H;
  const w = document.createElement('div'); w.className = 'papp-author';
  w.innerHTML = `<div class="pa-bar"><b>${esc(mat.app.m?.icon || '🧩')} ${esc(mat.app.m?.name || 'App')}</b><span class="help">App ausprobieren · daneben der Lernpfad (Seite der App: ⚙ Allgemein): mit „KI“ oben im Editor erweitern, App-Aufgaben über ＋ Baustein → App-Aufgabe; in der Vorschau lösen die Ereignisse der App sie</span><span class="sp"></span><span class="help" id="paSaved"></span></div>
    <div class="pa-split"><div class="pa-app" id="paApp"></div><div class="pa-lp"><iframe src="editor.html" title="Lernpfad bearbeiten"></iframe></div></div>`;
  document.body.appendChild(w); document.body.style.overflow = 'hidden';
  const fr = $('iframe', w); let timer = null, pending = null, saving = Promise.resolve();
  const flush = () => { clearTimeout(timer); if (!pending) return saving; mat.lernpfad = pending; mat.title = plain(pending.title) || mat.title; if (pending.meta) mat.meta = pending.meta; pending = null;
    const snap = JSON.parse(JSON.stringify(mat)); saving = saving.then(async () => { id = await save(id, snap); const s = $('#paSaved', w); if (s) s.textContent = '✓ gespeichert'; }).catch(er => toast('⚠ Speichern fehlgeschlagen: ' + esc(er.message), 5000)); return saving; };
  const app = mountApp($('#paApp', w), { html: mat.app.html, onEvent: n => { try { fr.contentWindow.pappEvent?.(n); } catch (e) { } },
    onSolved: id => { try { fr.contentWindow.pappSolved?.(id); } catch (e) { } }, onError: m => toast('⚠ App: ' + esc(m), 5000) });
  const sp = makeSplit($('.pa-split', w), $('#paApp', w), $('.pa-lp', w), { key: 'probe-split-bau', appName: mat.app.m?.name || 'App', appRight: mat.lernpfad?.appSide !== 'links', swap: true });
  window.pappTask = (t, o) => { sp.show('app'); if (o?.loesung) app.loesung(t).then(r => r?.ok || toast(r ? 'Die App konnte die Musterlösung nicht zeigen' + (r.note ? ': ' + esc(r.note) : '.') : 'Diese App zeigt keine Musterlösung an (sie kennt die Lösungsansicht noch nicht).', 6000)); else app.task(t); }; // „In der App öffnen“ im Editor bzw. in der Vorschau; o.loesung: Lösungsansicht
  const close = async () => { removeEventListener('hashchange', close); await flush(); app.destroy(); sp.destroy(); window.pappTask = null; w.remove(); document.body.style.overflow = ''; H.cleanLocal?.(); onDone?.(id); };
  addEventListener('hashchange', close); // Ansicht gewechselt: speichern und schließen
  const onMsg = ev => {
    if (ev.source !== fr.contentWindow || ev.data?.probeEditor !== 'ready') return; removeEventListener('message', onMsg);
    fr.contentWindow.probeEdit({ doc: mat.lernpfad || undefined, startDialog: ki ? 'ki' : !mat.lernpfad, forms: ['lernpfad', 'challenge'], papp: { events: mat.app.m?.events || [], name: mat.app.m?.name, icon: mat.app.m?.icon, vorlagen: mat.app.m?.vorlagen || '' },
      ...(ki && typeof ki === 'object' ? { kiPreset: ki } : {}),
      kiApp: (() => { const m = (mat.app.html && readManifest(mat.app.html).m) || mat.app.m; return { id: mat.app.id, name: m?.name || mat.app.m?.name, rules: m ? appPromptRules(m) : '', ...(m?.theme ? { theme: m.theme } : {}) }; })(), // jeder KI-Prompt im Editor kennt die App – und ihr Design
      ...(unfix ? { appFix: { off: async d => { pending = null; clearTimeout(timer); await saving; removeEventListener('hashchange', close); app.destroy(); sp.destroy(); window.pappTask = null; w.remove(); document.body.style.overflow = ''; removeEventListener('message', onMsg); unfix(id, d); } } } : {}),
      host: { onStation: (info, o) => o?.editing ? false : sp.station(info), saved: d => { sp.side(d?.appSide !== 'links'); pending = d; const s = $('#paSaved', w); if (s) s.textContent = '…'; clearTimeout(timer); timer = setTimeout(flush, 1500); }, done: d => { pending = d; close(); }, doneLabel: 'Fertig – zurück zu probe', doneTitle: 'Speichern und zurück' } });
  };
  addEventListener('message', onMsg);
  if (!id) { pending = mat.lernpfad || null; if (pending) flush(); else saving = saving.then(async () => { id = await save(null, mat); }); } // neu: gleich anlegen
}

/* ---------- „Demo“: links die App, rechts ihr kleiner Demo-Lernpfad zum Ausprobieren – nichts wird gespeichert ---------- */
export async function demoPapp(H, a, { onBuild } = {}) {
  const { esc, toast } = H;
  let doc = null; try { doc = await builtinLernpfad(a); } catch (e) { }
  const w = document.createElement('div'); w.className = 'papp-author';
  w.innerHTML = `<div class="pa-bar"><b>${esc(a.icon || '🧩')} ${esc(a.name)} – Demo</b><span class="help">zum Ausprobieren – nichts wird gespeichert</span><span class="sp"></span>
      ${onBuild ? '<button class="btn sm" data-b="neu" title="Die Demo als eigenen Lernpfad übernehmen oder einen neuen Lernpfad bzw. eine Challenge mit dieser App erstellen">＋ Lernpfad oder Challenge mit dieser App</button>' : ''}<button class="btn sm pri" data-x>Schließen</button></div>
    <div class="pa-split"><div class="pa-app" id="paApp"${doc ? '' : ' style="flex:1"'}></div>${doc ? '<div class="pa-lp"><iframe src="lv.html" title="Demo-Lernpfad"></iframe></div>' : ''}</div>`;
  document.body.appendChild(w); document.body.style.overflow = 'hidden';
  if (!doc) toast('Diese App bringt keinen Demo-Lernpfad mit – du siehst nur die App.', 5000);
  const fr = $('iframe', w), html = a.html || (a.src ? await fetch(a.src).then(r => r.text()).catch(() => '') : '');
  const app = mountApp($('#paApp', w), { html, onEvent: n => { try { fr?.contentWindow.lvEvent?.(n); } catch (e) { } },
    onSolved: id => { try { fr?.contentWindow.lvSolved?.(id); } catch (e) { } }, onError: m => toast('⚠ App: ' + esc(m), 5000) });
  const sp = doc ? makeSplit($('.pa-split', w), $('#paApp', w), $('.pa-lp', w), { key: 'probe-split', appName: a.name, appRight: doc.appSide !== 'links', swap: true }) : null;
  window.pappTask = (t, o) => { sp?.show('app'); if (o?.loesung) app.loesung(t).then(r => r?.ok || toast(r ? 'Die App konnte die Musterlösung nicht zeigen' + (r.note ? ': ' + esc(r.note) : '.') : 'Diese App zeigt keine Musterlösung an (sie kennt die Lösungsansicht noch nicht).', 6000)); else app.task(t); }; window.pappStation = info => sp ? sp.station(info) : false;
  const onMsg = ev => { if (!fr || ev.source !== fr.contentWindow || ev.data?.probeLv !== 'ready') return; removeEventListener('message', onMsg);
    fr.contentWindow.lvStart({ doc, demo: true, progress: {}, events: a.m?.events || [], name: a.name, icon: a.icon || a.m?.icon, vorlagen: a.m?.vorlagen || '' }); };
  addEventListener('message', onMsg);
  const close = () => { removeEventListener('message', onMsg); app.destroy(); sp?.destroy(); window.pappTask = window.pappStation = null; w.remove(); document.body.style.overflow = ''; try { for (const k of Object.keys(localStorage)) if (k.startsWith('probe-demo')) localStorage.removeItem(k); } catch (e) { } };
  w.onclick = ev => { if (ev.target.closest('[data-x]')) return close(); const b = ev.target.closest('[data-b]'); if (b) { close(); onBuild(b.dataset.b); } };
}

/* ---------- ✎ App anpassen: mit KI (Prompt mit dem VOLLSTÄNDIGEN Code, Antwort als Änderungsblöcke), Steckbrief, Demo, Versionen ----------
   Eigene App: load() → { id, doc }, gespeichert mit den letzten 5 Fassungen. Eingebaute App: wird als eigene Kopie gespeichert –
   außer für Admins (global): Sie ändern die eingebaute App für alle Lehrkräfte (Datei-Apps ganz, Apps mit eigener Adresse nur Steckbrief und Demo). */
export async function editAppDialog(H, a, { faecher = [], load, save, lernpfade, saveLernpfad, onDone, draft = null, drafts = null, global = null }) {
  const { dialog, esc, toast, pickFile } = H, copy = !a.own && !global && !a.appAdmin, urlApp = !!global && !!a.url;
  let src = null; if (!copy && !global) { try { src = await load(); } catch (er) { toast('⚠ ' + esc(er.message)); return; } }
  if (copy || (global && !urlApp)) try { a = { ...a, html: await appFullHtml(a.html) }; } catch (er) { toast('⚠ ' + esc(er.message)); return; } // eingebaute App: ganze Datei holen (die für alle geänderte Fassung)
  let gver = []; if (global) try { gver = await global.versions(); } catch (e) { }
  const orig = copy || global ? a.html : src.doc.html, oldM = readManifest(orig).m || a.m || { events: [] }, versions = copy || global ? [] : (src.doc.versions || []);
  let cur = copy ? setManifest(orig, { name: `${oldM.name} (eigene)`.slice(0, 60) }) : orig; // die aktuelle Fassung (geprüft oder Ausgang)
  if (global) drafts = null; // Änderungen für alle: ohne Entwurf
  let promptBase = cur, res = null, changed = copy, note = copy ? 'eigene Kopie' : '';
  let draftId = draft?.lpid || null, dTimer = null, curRes = null, restoring = false, fin = false; // Entwurf der Änderung (siehe dsave)
  const kb = h => Math.round(new Blob([h]).size / 1024);
  const when = t => new Date(t).toLocaleString('de-DE', { dateStyle: 'medium', timeStyle: 'short' });
  const d = dialog(`✎ ${esc(oldM.icon || '🧩')} ${esc(oldM.name)} ${copy ? '– als eigene Kopie anpassen' : global ? '– für alle Lehrkräfte ändern' : 'anpassen'}`, `<div class="pa-steps">
    ${copy ? '<p class="help">Eingebaute Apps bleiben für alle unverändert – du passt eine <b>eigene Kopie</b> an, die nur du siehst.</p>' : ''}
    ${a.appAdmin ? `<p class="help">${ic('shield')} Du bist <b>App-Admin</b>: Deine Änderung erreicht alle, mit denen ${esc(a.from || 'die Besitzerin')} die App geteilt hat, und ihre eigene Fassung.</p>` : ''}
    ${global ? `<div class="pa-global"><p class="help">${ic('shield')} Als Admin änderst du die eingebaute App <b>für alle Lehrkräfte</b>${urlApp ? ' – bei dieser App mit eigener Adresse den <b>Steckbrief</b> und den <b>Demo-Lernpfad</b> (den Code ändert ihr Repository)' : ''}. Lernpfade, Einheiten und Prüfungen nutzen beim nächsten Öffnen die neue Fassung.
      ${a.override ? `<br>Zuletzt geändert ${when(a.override.updated * 1000)}${a.override.by ? ' von ' + esc(a.override.by) : ''}.` : ''}</p>
      ${a.newBase ? `<p class="warn" id="enew">${ic('new')} Es gibt eine <b>neue mitgelieferte Fassung</b> der App. Du kannst sie übernehmen (deine Änderungen bleiben unter „Versionen“) oder deine Fassung behalten.
        <span class="btns" style="justify-content:flex-start"><button class="btn sm pri" id="eneu">Neue Fassung übernehmen</button><button class="btn sm" id="ekeep">Meine Fassung behalten</button></span></p>` : ''}
      <div class="btns" style="justify-content:flex-start">${a.override ? '<button class="btn sm ghost danger" id="ereset" title="Die geänderte Fassung verwerfen – alle nutzen wieder die mitgelieferte (deine bleibt unter „Versionen“)">↶ Auf Original zurücksetzen</button>' : ''}<button class="btn sm ghost" id="eown" title="Eine Kopie nur für dich – die App bleibt für alle unverändert">Stattdessen eigene Kopie anpassen</button></div></div>` : ''}
    <div class="ed-tabs" role="tablist">${urlApp ? '' : '<button class="btn sm" data-tab="ki" aria-pressed="true">' + KI_ICON + ' Mit KI ändern</button>'}<button class="btn sm" data-tab="st"${urlApp ? ' aria-pressed="true"' : ''}>${ic('note')} Steckbrief</button><button class="btn sm" data-tab="demo">${ic('play')} Demo-Lernpfad</button>${versions.length || gver.length ? `<button class="btn sm" data-tab="ver">${ic('undo')} Versionen (${versions.length || gver.length})</button>` : ''}</div>
    <div data-p="ki"${urlApp ? ' hidden' : ''}>
      <label class="f">Was soll sich ändern?<textarea id="ew" rows="3" placeholder="z. B. Die Karten sollen größer sein, und nach jeder richtigen Karte erscheint ein kurzer Satz, wozu der Teil da ist."></textarea></label>
      <div class="btns" style="justify-content:flex-start">${kiBtn('Prompt kopieren', { attrs: 'id="ecopy"' })}${kiBtn('Prüf-Prompt kopieren', { attrs: 'id="echeck" title="Die KI gleicht die ganze App mit allen Regeln von probe ab und passt nur an, was nicht passt – z. B. für Apps, die vor neuen Regeln gebaut wurden"' })}<span class="help" id="esize"></span></div>
      <p class="help" id="edraft"></p>
      <p class="help">Der Prompt enthält den <b>vollständigen Code</b> der App. Die KI ändert nur die nötigen Stellen und antwortet mit kurzen <b>Änderungsblöcken</b> statt mit der ganzen Datei – das geht schneller und kostet weniger. probe setzt die Blöcke in den Code ein.</p>
      <label class="f">Antwort der KI<textarea id="eh" rows="6" class="mono" spellcheck="false" placeholder="&lt;&lt;&lt;&lt;&lt;&lt;&lt; SUCHEN … ======= … &gt;&gt;&gt;&gt;&gt;&gt;&gt; ERSETZEN   – oder die komplette HTML-Datei"></textarea></label>
      <div class="btns" style="justify-content:flex-start"><button class="btn" id="efile">⤒ HTML-Datei wählen</button><button class="btn" id="eapply">Übernehmen und prüfen</button></div>
    </div>
    <div data-p="st"${urlApp ? '' : ' hidden'}>
      <div class="row pa-row"><label class="f">Name<input type="text" id="sn" maxlength="60"></label><label class="f">Symbol<input type="text" id="si" maxlength="8"><span class="h">ein Emoji</span></label><label class="f">Jahrgangsstufe<input type="text" id="sj" maxlength="12" placeholder="z. B. 5-7"><span class="h">leer = alle</span></label></div>
      <div class="pa-fl" role="group" aria-labelledby="sfL" style="margin-bottom:12px"><b id="sfL" style="font-size:14px">Fächer <span class="help">– mehrere möglich</span></b>${fachBoxes(esc, 'sf', faecher)}</div>
      <label class="f">Beschreibung<textarea id="sb" rows="2" maxlength="600"></textarea></label>
      <label class="f"><span>Regeln für die KI <span class="h">(eine pro Zeile – kommen in jeden KI-Prompt für Lernpfade mit dieser App)</span></span><textarea id="sr" rows="4" maxlength="4000" placeholder="z. B. Zuerst immer die Tierzelle, dann die Pflanzenzelle."></textarea></label>
      <div class="btns" style="justify-content:flex-start"><button class="btn" id="sapply">Übernehmen und prüfen</button></div>
    </div>
    <div data-p="demo" hidden><p class="help">Der Demo-Lernpfad stellt die App vor („▶ Demo“). Du bearbeitest ihn wie einen Lernpfad: links die App, rechts der Editor.</p>
      <div class="btns" style="justify-content:flex-start"><button class="btn" id="edemo">✎ Demo-Lernpfad bearbeiten</button></div></div>
    <div data-p="ver" hidden>${versions.map((v, i) => `<div class="pa-ver"><span>${when(v.at)}${v.v ? ` · Version ${esc(v.v)}` : ''}${v.note ? ` · ${esc(v.note)}` : ''}</span><button class="btn sm" data-ver="${i}">↶ wiederherstellen</button></div>`).join('')}
      ${gver.map(v => `<div class="pa-ver"><span>${when(v.at * 1000)}${v.by_kuerzel ? ' · ' + esc(v.by_kuerzel) : ''}</span><button class="btn sm" data-sver="${v.id}">↶ für alle wiederherstellen</button></div>`).join('')}
      <p class="help">Beim Speichern bleiben die letzten 5 Fassungen erhalten.</p></div>
    <div id="eres"></div><div class="err" id="err"></div>
    <div class="btns"><button class="btn ghost danger" id="edel" hidden>🗑 Entwurf verwerfen</button><span style="flex:1"></span><button class="btn" id="ecmp" disabled>👁 Vorher / Nachher</button><button class="btn pri" id="go" disabled>Speichern</button></div></div>`, { wide: true,
    onClose: async () => { if (fin) return; if (dTimer) await dsave(); if (draftId) onDone?.(); } });
  const E = s => $(s, d.el);
  const fillSt = () => { const m = readManifest(cur).m || {}; E('#sn').value = m.name || ''; E('#si').value = m.icon || ''; fachSet(d.el, 'sf', m.fach, esc); /* auch „Natur und Technik, Biologie“ */ E('#sj').value = m.jg || ''; E('#sb').value = m.beschreibung || ''; E('#sr').value = m.regeln || ''; };
  const size = () => { E('#esize').textContent = `Prompt mit dem ganzen Code (${kb(cur)} KB)`; };
  fillSt(); size();
  d.el.addEventListener('click', ev => { const t = ev.target.closest('[data-tab]'); if (!t) return; $$('[data-tab]', d.el).forEach(b => b.setAttribute('aria-pressed', b === t)); $$('[data-p]', d.el).forEach(p => { p.hidden = p.dataset.p !== t.dataset.tab; }); });
  const copyText = (btn, p, hint = '') => kiCopy(btn, p, { wait: 'fertig ist', hint, answer: E('#eh') }); // einheitlicher KI-Baustein
  /* Entwurf der Änderung (eigene Ablage, form 'app', draft 'aenderung'): Wunsch, eingefügte Antwort, geprüfte Fassung – bis zum Speichern.
     Die bisherige Fassung der App bleibt so lange unverändert nutzbar. */
  const dsave = async () => {
    if (!drafts || fin) return; clearTimeout(dTimer); dTimer = null;
    const doc = { form: 'app', draft: 'aenderung', target: a.id, title: `${oldM.name} – Änderung`, at: Date.now(), wish: E('#ew').value, answer: E('#eh').value,
      cur: cur === orig ? null : cur, base: promptBase === orig ? null : promptBase === cur ? '=cur' : promptBase, note };
    try { draftId = await drafts.save(draftId, doc); dropCache(); E('#edraft').textContent = '💾 Entwurf gespeichert ' + new Date().toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' }) + ' – die bisherige Fassung bleibt nutzbar, bis du speicherst. Weiter geht es später mit „✎ Bearbeiten“.'; E('#edel').hidden = false; }
    catch (er) { E('#edraft').textContent = '⚠ Entwurf nicht gespeichert: ' + er.message; }
  };
  E('#ew').addEventListener('input', () => { if (draftId) { clearTimeout(dTimer); dTimer = setTimeout(dsave, 2500); } });
  E('#eh').addEventListener('input', () => { if (draftId) { clearTimeout(dTimer); dTimer = setTimeout(dsave, 2500); } });
  E('#edel').onclick = async () => { if (!confirm('Entwurf verwerfen? Änderungswunsch, eingefügte Antwort und ungespeicherte Änderungen sind dann weg.')) return; clearTimeout(dTimer); fin = true; try { if (draftId) await drafts.del(draftId); } catch (e) { } dropCache(); d.close(); onDone?.(); };
  E('#ecopy').onclick = () => { if (!E('#ew').value.trim()) { E('#ew').focus(); toast('Beschreibe zuerst, was sich ändern soll.'); return; } promptBase = cur; copyText(E('#ecopy'), appEditPrompt(cur, E('#ew').value), 'Die Antwort kommt unten in „Antwort der KI“, dann „Übernehmen und prüfen“.'); dsave(); };
  // Prüf-Prompt: das vollständige Regelwerk, das Ergebnis des probe-Checks und der Code (der Check läuft beim Öffnen im Hintergrund)
  const bgCheck = () => { const h = cur; checkApp(h).then(r => { if (cur === h) curRes = r; }).catch(() => { }); };
  E('#echeck').onclick = () => { promptBase = cur; copyText(E('#echeck'), appCheckPrompt(cur, curRes), 'Die Antwort kommt unten in „Antwort der KI“, dann „Übernehmen und prüfen“.'); dsave(); };
  /** neue Fassung prüfen und anzeigen */
  const take = async (html, what, file = '') => {
    E('#eres').innerHTML = busyHtml(`${file ? file + ' · ' : ''}prüfe die App (probe-Check)`); E('#go').disabled = E('#ecmp').disabled = true; E('#err').textContent = '';
    E('#eapply').disabled = E('#efile').disabled = true; await paint();
    let r; try { r = urlApp ? { ...readManifest(html), ok: !!readManifest(html).m && !readManifest(html).errors.length } : await checkApp(html); } finally { E('#eapply').disabled = E('#efile').disabled = false; } cur = html; changed = true; note = what; res = curRes = r; size(); if (drafts && !restoring) dsave(); // auch eine geprüfte, noch nicht gespeicherte Fassung bleibt im Entwurf
    const gone = oldM.events.map(e => e.name).filter(n => !r.m?.events.some(e => e.name === n));
    E('#eres').innerHTML = `<p class="${r.ok ? 'good' : 'bad'}">${r.ok ? '✓' : '✕'} ${esc(what)} – probe-Check ${r.ok ? 'bestanden' : 'nicht bestanden'}${r.m ? ` · Version ${esc(r.m.version)} · ${r.m.events.length} Ereignisse` : ''}</p>
      ${r.errors.length ? `<ul class="bad">${r.errors.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}${r.warnings.length || gone.length ? `<ul class="warn">${gone.length ? `<li>Diese Ereignisse gibt es nicht mehr: ${gone.map(esc).join(', ')} – Lernpfade, die sie benutzen, können solche App-Aufgaben nicht mehr lösen.</li>` : ''}${r.warnings.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}
      ${r.errors.length || r.warnings.length ? '<div class="btns" style="justify-content:flex-start">' + kiBtn('Korrektur-Prompt kopieren', { attrs: 'id="efix"' }) + '</div>' : ''}`;
    const fx = E('#efix'); if (fx) fx.onclick = () => { promptBase = cur; copyText(fx, appFixPrompt(r), 'Füge ihn in <b>derselben</b> KI-Unterhaltung ein; die Antwort kommt wieder oben in „Antwort der KI“.'); dsave(); };
    E('#go').disabled = !r.ok; E('#ecmp').disabled = false; fillSt();
  };
  const answer = (text, file = '') => {
    const r = readAppAnswer(text ?? E('#eh').value, promptBase);
    if (r.errors.length) {
      E('#eres').innerHTML = `<ul class="bad">${r.errors.map(x => `<li>${esc(x)}</li>`).join('')}</ul>${r.kind === 'bloecke' && r.n ? '<p class="help">Es wurde nichts übernommen.</p><div class="btns" style="justify-content:flex-start"><button class="btn" id="eblk">📋 Rückfrage an die KI kopieren</button></div>' : ''}`;
      const b = E('#eblk'); if (b) b.onclick = () => copyText(appBlocksFixPrompt(r.errors), '📋 Rückfrage kopiert'); return;
    }
    E('#eh').value = ''; take(r.html, r.kind === 'bloecke' ? `${r.n} ${r.n === 1 ? 'Stelle' : 'Stellen'} geändert` : 'neue Datei', file);
  };
  E('#eapply').onclick = async () => { const n = E('#eh').value.length; if (n > BIG) { E('#eres').innerHTML = busyHtml(`verarbeite die Antwort (${mbs(n)})`); await paint(); } answer(); };
  // große Datei direkt verarbeiten (nicht erst ins Textfeld – das macht Safari bei mehreren MB sehr langsam)
  E('#efile').onclick = () => pickFile('.html,.htm,text/html', async f => {
    const what = `verarbeite „${esc(f.name)}“ (${mbs(f.size)})`;
    E('#efile').disabled = E('#eapply').disabled = true; E('#eres').innerHTML = busyHtml(`${what} · lese Datei`); await paint();
    let text; try { text = await f.text(); } catch (er) { E('#eres').innerHTML = `<p class="bad">Die Datei ließ sich nicht lesen: ${esc(er.message)}</p>`; E('#efile').disabled = E('#eapply').disabled = false; return; }
    finally { E('#efile').disabled = E('#eapply').disabled = false; }
    answer(text, what);
  });
  E('#sapply').onclick = () => {
    const v = k => E(k).value.trim();
    if (!v('#sn')) { E('#sn').focus(); return; }
    try { take(setManifest(cur, { name: v('#sn'), icon: v('#si') || '🧩', fach: fachGet(d.el, 'sf') || undefined, jg: v('#sj') || undefined, beschreibung: v('#sb'), regeln: v('#sr') || undefined }), 'Steckbrief geändert'); }
    catch (er) { E('#err').textContent = 'Der Steckbrief lässt sich nicht lesen: ' + er.message; }
  };
  E('#edemo').onclick = async () => {
    const m = readManifest(cur).m; if (!m) { E('#err').textContent = 'Der Steckbrief lässt sich nicht lesen.'; return; }
    let doc = null; try { doc = (await demoDoc(m)).doc; } catch (e) { }
    const bd = d.el.parentElement; bd.hidden = true; let last = null;
    authorPapp(H, { mat: material({ id: a.id, m, html: cur, name: m.name }, doc), save: async (id, mat) => { last = mat.lernpfad; return id || 1; },
      onDone: async () => { bd.hidden = false; if (!last) return;
        const T = await import('../vendor/pathfinder/core/pftext.js'), out = {};
        const txt = T.docToText(last, { palettes: [{ n: 'Standard' }], plugins: [pappPlugin], figures: {} }, out);
        // gespeichert wird das Dokument selbst (mit Design, Farben, Bildern – das Textformat kennt eigene Farben nicht und die Demo bekäme sonst wieder das Design der App);
        // der Text bleibt dazu für die KI-Prompts (Beispiel-Aufgaben der App)
        take(setManifest(cur, { lernpfad: last, demo: txt.length <= 60000 ? txt : undefined, lernpfadText: undefined }), 'Demo-Lernpfad geändert'); } });
  };
  d.el.addEventListener('click', ev => { const b = ev.target.closest('[data-ver]'); if (b) { const v = versions[+b.dataset.ver]; take(v.html, 'Fassung vom ' + new Date(v.at).toLocaleString('de-DE', { dateStyle: 'medium', timeStyle: 'short' })); } });
  E('#ecmp').onclick = () => compareApps(H, orig, cur);
  if (global) { // Admin: Original wiederherstellen, frühere Fassung für alle, neue mitgelieferte Fassung
    const done = msg => { fin = true; dropCache(); d.close(); toast(msg); onDone?.(); };
    const act = async (p, msg, ask) => { if (ask && !confirm(ask)) return; try { await global.act(p); done(msg); } catch (er) { E('#err').textContent = er.message; } };
    if (E('#ereset')) E('#ereset').onclick = () => act({ reset: true }, '↶ Wieder die mitgelieferte Fassung – für alle', 'Für alle Lehrkräfte wieder die mitgelieferte Fassung verwenden? Deine Fassung bleibt unter „Versionen“.');
    if (E('#eneu')) E('#eneu').onclick = () => act({ reset: true }, '✓ Neue mitgelieferte Fassung übernommen', 'Die neue mitgelieferte Fassung für alle übernehmen? Deine bisherigen Änderungen bleiben unter „Versionen“ und lassen sich wiederherstellen.');
    if (E('#ekeep')) E('#ekeep').onclick = () => act({ ack: true, base_hash: a.origHash }, '✓ Deine Fassung bleibt');
    E('#eown').onclick = () => { fin = true; d.close(); global.ownCopy(); };
    d.el.addEventListener('click', ev => { const b = ev.target.closest('[data-sver]'); if (b) act({ restore: +b.dataset.sver }, '↶ Frühere Fassung gilt wieder für alle', 'Diese Fassung für alle Lehrkräfte wiederherstellen?'); });
  }
  // Entwurf wiederherstellen
  if (draft) {
    const D = draft.doc; E('#ew').value = D.wish || ''; E('#eh').value = D.answer || '';
    E('#edraft').textContent = '💾 Entwurf vom ' + new Date(draft.at || Date.now()).toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' }) + ' – die bisherige Fassung bleibt nutzbar, bis du speicherst.'; E('#edel').hidden = false;
    if (D.cur) { restoring = true; await take(D.cur, D.note || 'Entwurf'); restoring = false; }
    promptBase = D.base === '=cur' ? cur : D.base || orig;
  }
  // Beim Öffnen: probe-Check mit den aktuellen Regeln – ältere Apps kennen neue Regeln (z. B. Prüfungsmodus, hell/dunkel) noch nicht
  if (!curRes && !urlApp) { const h = cur; checkApp(h).then(r => { if (cur !== h) return; curRes = r; if (!r.errors.length && !r.warnings.length) return; if (E('#eres').innerHTML.trim()) return;
    E('#eres').innerHTML = `<div class="pa-oldcheck"><p class="${r.errors.length ? 'bad' : 'warn'}">ℹ probe-Check mit den aktuellen Regeln für probe-Apps: ${r.errors.length ? `${r.errors.length} Fehler` : ''}${r.errors.length && r.warnings.length ? ', ' : ''}${r.warnings.length ? `${r.warnings.length} Hinweis${r.warnings.length === 1 ? '' : 'e'}` : ''} – vermutlich ist die App älter als die neuen Regeln.${r.m && !r.m.pruefungsmodus ? ' Ohne Prüfungsmodus lässt sie sich nicht in Prüfungen verwenden.' : ''}</p>
      ${r.errors.length ? `<ul class="bad">${r.errors.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}${r.warnings.length ? `<ul class="warn">${r.warnings.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}
      <div class="btns" style="justify-content:flex-start">${kiBtn('Korrektur-Prompt kopieren', { attrs: 'id="eold"' })}</div></div>`;
    E('#eold').onclick = () => { promptBase = cur; copyText(E('#eold'), appCheckPrompt(cur, r), 'Der Prompt enthält alle Regeln und den ganzen Code. Die Antwort kommt oben in „Antwort der KI“, dann „Übernehmen und prüfen“.'); dsave(); };
  }).catch(() => { }); }
  E('#go').onclick = async () => {
    if (!res?.ok || !changed) return; E('#go').disabled = true; E('#eres').insertAdjacentHTML('beforeend', busyHtml('speichere')); await paint();
    const m = res.m, gone = oldM.events.map(e => e.name).filter(n => !m.events.some(e => e.name === n));
    if (gone.length && !confirm(`Diese Ereignisse gibt es in der neuen Fassung nicht mehr: ${gone.join(', ')}.\nLernpfade, die sie benutzen, können diese App-Aufgaben dann nicht mehr lösen. Trotzdem speichern?`)) { E('#go').disabled = false; return; }
    const meta = m.fach ? { fach: m.fach.split(',')[0].trim() } : {};
    if (global && !confirm(`„${m.name}“ für alle Lehrkräfte ändern?`)) { E('#go').disabled = false; E('.pa-busy')?.remove(); return; }
    try {
      if (global) await global.save({ html: urlApp ? undefined : cur, manifest: rawManifest(cur), base_hash: a.origHash, note });
      else if (copy) await save(null, { form: 'app', title: m.name, html: cur, meta });
      else { // die letzten 5 Fassungen – aber zusammen höchstens etwa 24 MB, damit das Speichern auch bei großen Apps sicher klappt
        let V = [{ html: orig, at: Date.now(), v: oldM.version, note: '' }, ...versions].slice(0, 5), sum = cur.length;
        V = V.filter(v => (sum += v.html.length) <= 24e6);
        await save(src.id, { ...src.doc, form: 'app', title: m.name, html: cur, meta, versions: V });
      }
    } catch (er) { E('#err').textContent = er.message; E('#go').disabled = false; E('.pa-busy')?.remove(); return; }
    clearTimeout(dTimer); fin = true; if (draftId) try { await drafts.del(draftId); } catch (e) { }
    dropCache(); d.close(); toast(global ? `✓ „${esc(m.name)}“ für alle geändert` : `✓ „${esc(m.name)}“ gespeichert`);
    if (!copy && !global && lernpfade) relink(H, { appId: a.id, html: cur, m, gone, lernpfade, saveLernpfad });
    onDone?.();
  };
}
/** nach dem Ändern: Lernpfade mit dieser App auf die neue Fassung umstellen (laufende Einheiten behalten ihre Kopie) */
async function relink(H, { appId, html, m, gone, lernpfade, saveLernpfad }) {
  const { dialog, esc, toast } = H; let L = [];
  try { L = await lernpfade(appId); } catch (e) { return; }
  if (!L.length) return;
  const uses = x => gone.filter(n => x.doc.lernpfad?.stations?.some(s => s.blocks.some(b => b.type === 'apptask' && b.event === n)));
  const d = dialog('Lernpfade umstellen?', `<p>Diese Lernpfade benutzen die App. Sollen sie die <b>neue Fassung</b> verwenden?</p>
    <div class="stack" style="gap:6px">${L.map((x, i) => `<label class="pref"><input type="checkbox" data-i="${i}" checked><span>${esc(x.title)}${uses(x).length ? ` <span class="warn">– benutzt weggefallene Ereignisse: ${uses(x).map(esc).join(', ')}</span>` : ''}</span></label>`).join('')}</div>
    <p class="help">Einheiten, die schon laufen oder beendet sind, behalten ihre Fassung.</p>
    <div class="btns"><button class="btn" data-close>Nein</button><button class="btn pri" id="go">Umstellen</button></div>`);
  $('#go', d.el).onclick = async () => {
    const sel = $$('[data-i]', d.el).filter(c => c.checked).map(c => L[+c.dataset.i]); $('#go', d.el).disabled = true;
    for (const x of sel) { x.doc.app = { ...x.doc.app, m: slim(m), html }; await saveLernpfad(x.id, x.doc); }
    d.close(); toast(`✓ ${sel.length} Lernpfad${sel.length === 1 ? '' : 'e'} umgestellt`);
  };
}
/** Vorher / Nachher nebeneinander; „Stand übernehmen“ lädt den Stand der alten Fassung in die neue (passen gespeicherte Stände noch?) */
function compareApps(H, before, after) {
  const { toast } = H, w = document.createElement('div'); w.className = 'papp-author papp-cmp';
  w.innerHTML = `<div class="pa-bar"><b>👁 Vorher / Nachher</b><span class="help">links ausprobieren, dann den Stand nach rechts übernehmen – so siehst du, ob gespeicherte Stände der Schüler noch passen</span><span class="sp"></span>
      <button class="btn sm" data-st>Stand von links übernehmen →</button><button class="btn sm pri" data-x>Schließen</button></div>
    <div class="pa-split"><div class="pa-app"><div class="pa-lab">Vorher</div><div id="cA" class="pa-app-in"></div></div><div class="pa-app"><div class="pa-lab">Nachher</div><div id="cB" class="pa-app-in"></div></div></div>`;
  document.body.appendChild(w);
  const A = mountApp($('#cA', w), { html: before }), B = mountApp($('#cB', w), { html: after, onError: m => toast('⚠ Neue Fassung: ' + H.esc(m), 6000) });
  w.onclick = async ev => {
    if (ev.target.closest('[data-x]')) { A.destroy(); B.destroy(); w.remove(); return; }
    if (ev.target.closest('[data-st]')) { const r = await A.flush(), st = r?.state ?? A.state; if (st == null) { toast('Links gibt es noch keinen Stand – erst etwas ausprobieren.'); return; } B.load(st, false); toast('Stand übernommen – sieht rechts alles richtig aus?'); }
  };
}

/* ---------- Live-Ansicht einer App-Einheit: App schreibgeschützt mit dem Stand der Person ---------- */
export function watchPapp(H, { title, html, get, onClose }) {
  const { esc } = H, w = document.createElement('div'); w.className = 'papp-author';
  w.innerHTML = `<div class="pa-bar"><b>${esc(title)}</b><span class="help" id="paSum"></span><span class="sp"></span><button class="btn sm" data-x>Schließen</button></div><div class="pa-app pa-full" id="paApp"></div>`;
  document.body.appendChild(w); document.body.style.overflow = 'hidden';
  const x0 = get(); let last = x0?.updated || 0;
  const app = mountApp($('#paApp', w), { html, state: x0?.app?.state ?? null, readonly: true });
  const line = () => { const x = get(); $('#paSum', w).textContent = x ? `${x.app?.summary?.text || ''}${x.sum ? ` · Lernpfad ${x.sum.pct} %` : ''} · zuletzt ${new Date(x.updated * 1000).toLocaleTimeString('de-DE')}` : 'noch nichts gemacht'; };
  line();
  const iv = setInterval(() => { const x = get(); if (x && x.updated !== last) { last = x.updated; app.load(x.app?.state ?? null, true); } line(); }, 1500);
  $('[data-x]', w).onclick = () => { clearInterval(iv); app.destroy(); w.remove(); document.body.style.overflow = ''; onClose?.(); };
}

/* ---------- Eigene probe-App ergänzen: beschreiben → Prompt für eine andere KI → HTML einfügen → probe-Check → speichern ---------- */
/* Wartehinweis beim Einlesen großer App-Dateien (mehrere MB): Sanduhr und Schritt; paint() lässt den Browser ihn zeichnen, bevor die Arbeit beginnt */
const busyHtml = t => `<p class="help pa-busy" role="status"><span class="pa-hg" aria-hidden="true">⏳</span> ${t}<span class="pa-dots" aria-hidden="true"></span></p>`;
const paint = () => new Promise(r => requestAnimationFrame(() => setTimeout(r, 30)));
const mbs = n => (n / 1048576).toLocaleString('de-DE', { maximumFractionDigits: 1 }) + ' MB', BIG = 1048576;
/** Fächer einer App als Checkboxen (mehrere möglich; keines = alle Fächer) – Wert im Steckbrief: „Kunst, Physik“ */
/* Fächer als Chips (13.12.2026): vorne der eigene Chip „Alle Fächer“ (Standard, schließt die anderen aus), dann die Fächer der Lehrkraft
   (CACHE.meine), die übrigen angebotenen Fächer der Schule (Admin → Fächer „angeboten“) hinter „+ weitere Fächer“ */
const fachBoxes = (esc, key, faecher) => {
  const mine = (CACHE?.meine || []).map(x => String(x).toLowerCase()), isMine = f => mine.includes(String(f).toLowerCase());
  const own = faecher.filter(isMine), rest = faecher.filter(f => !isMine(f)), fold = own.length > 0 && rest.length > 2;
  const chip = (f, hide) => `<label class="pa-fb${hide ? ' pa-fx' : ''}"${hide ? ' hidden' : ''}><input type="checkbox" value="${esc(f)}"><span>${esc(f)}</span></label>`;
  return `<div class="pa-faecher" data-fb="${key}"><label class="pa-fb pa-fall"><input type="checkbox" value="" data-fall checked><span>Alle Fächer</span></label>${own.map(f => chip(f, false)).join('')}${rest.map(f => chip(f, fold)).join('')}${fold ? `<button type="button" class="pa-fmore" data-fmore>+ weitere Fächer (${rest.length})</button>` : ''}</div>`;
};
addEventListener('click', ev => { const b = ev.target.closest?.('[data-fmore]'); if (!b) return; b.parentElement.querySelectorAll('.pa-fx').forEach(x => { x.hidden = false; }); b.remove(); });
/* „Alle Fächer“ und einzelne Fächer schließen sich aus; ist kein Fach mehr gewählt, gilt wieder „Alle Fächer“ */
addEventListener('change', ev => {
  const i = ev.target, box = i.closest?.('.pa-faecher'); if (!box || i.type !== 'checkbox') return;
  const all = box.querySelector('[data-fall]'), subs = [...box.querySelectorAll('input:not([data-fall])')];
  if (i === all) { if (all.checked) subs.forEach(x => { x.checked = false; }); else if (!subs.some(x => x.checked)) all.checked = true; }
  else all.checked = !subs.some(x => x.checked);
});
const fachGet = (el, key) => [...el.querySelectorAll(`[data-fb="${key}"] input:checked:not([data-fall])`)].map(x => x.value).join(', ');
function fachSet(el, key, val, esc) {
  const box = el.querySelector(`[data-fb="${key}"]`), want = String(val || '').split(',').map(x => x.trim()).filter(Boolean);
  for (const f of want) if (![...box.querySelectorAll('input:not([data-fall])')].some(x => x.value.toLowerCase() === f.toLowerCase())) { const c = `<label class="pa-fb"><input type="checkbox" value="${esc(f)}"><span>${esc(f)}</span></label>`, m = box.querySelector('[data-fmore]'); if (m) m.insertAdjacentHTML('beforebegin', c); else box.insertAdjacentHTML('beforeend', c); } // z. B. ein Fach, das nicht mehr angeboten wird
  box.querySelectorAll('input:not([data-fall])').forEach(x => { x.checked = want.some(f => f.toLowerCase() === x.value.toLowerCase()); if (x.checked) x.closest('label').hidden = false; }); // gewählte Fächer immer sichtbar
  box.querySelector('[data-fall]').checked = !want.length;
  const mb = box.querySelector('[data-fmore]'), n = box.querySelectorAll('.pa-fx[hidden]').length; if (mb) { if (n) mb.textContent = `+ weitere Fächer (${n})`; else mb.remove(); } // Zahl der noch verborgenen
}
export function ownAppDialog(H, { faecher = [], save, onDone, draft = null, drafts = null }) {
  const { dialog, esc, toast, pickFile } = H; let html = '', res = null, draftId = draft?.lpid || null, dTimer = null, fin = false, big = null; // big: große Datei (über 1 MB) – steht nicht im Textfeld
  const d = dialog('＋ Eigene probe-App', `<div class="pa-steps pa-own">
    <p class="help pa-intro">Eine <b>probe-App</b> ist eine kleine interaktive Lern-App (eine HTML-Seite), die im Unterricht <b>neben einem Lernpfad oder einer Challenge</b> läuft – z. B. die <b>Textwerkstatt</b> in Deutsch, in der die Schüler einen Text markieren und gliedern, oder das <b>Podcast-Studio</b>, in dem sie eine eigene Folge aufnehmen. Die App meldet, was die Schüler tun („Textstelle markiert“, „Jingle eingesetzt“), und <b>App-Aufgaben</b> im Lernpfad sind damit gelöst. Den Lernpfad dazu baust du danach wie gewohnt (auch mit KI).</p>
    <section class="pa-sec2"><h3><span class="pa-no">1</span>Beschreibe deine App</h3>
    <div class="pa-2"><label class="f">Name<input type="text" id="an" maxlength="60" placeholder="z. B. Textwerkstatt"><span class="h">so heißt die App im Unterricht</span></label>
      <label class="f">Jahrgangsstufe<input type="text" id="aj" maxlength="10" placeholder="z. B. 5-7" inputmode="numeric"><span class="h">leer = alle</span></label></div>
    <div class="pa-fl" role="group" aria-labelledby="afL"><b id="afL">Fächer <span class="h">– mehrere möglich</span></b>${fachBoxes(esc, 'af', faecher)}</div>
    <label class="f">Was sollen die Schüler in der App tun?<textarea id="ab" rows="4" placeholder="z. B. Einen Text auf einem Sepia-Blatt mit Zeilennummern bearbeiten: Stellen nach Kategorien farbig markieren (These, Argument, Stilmittel), den Text in Sinnabschnitte mit Überschriften gliedern, mit Zeilenangabe zitieren und Randnotizen schreiben."></textarea></label>
    <label class="f"><span>Weitere Hinweise für die KI <span class="h">(optional)</span></span><textarea id="ai" rows="2" placeholder="z. B. wie ein kleines Podcast-Studio aufgebaut: großer roter Aufnahmeknopf, Spuren untereinander, alles mit dem Finger bedienbar"></textarea></label>
    <label class="pa-exam"><input type="checkbox" id="apr" checked><span><b>Auch in Prüfungen einsetzbar</b><span class="h">Die KI baut den Prüfungsmodus ein: In Prüfungen zeigt die App den Schülern nicht, ob etwas richtig ist, und bewertet erst nach der Abgabe bei dir. Nur abwählen, wenn die App nie in Prüfungen vorkommen soll.</span></span></label></section>
    <section class="pa-sec2"><h3><span class="pa-no">2</span>Prompt kopieren und in einer KI einfügen</h3>
    <p class="help">Zum Beispiel in ByLKI, Claude oder ChatGPT. Die KI antwortet mit einer kompletten HTML-Datei. Das kann dauern – probe legt die App
      dafür als <b>Entwurf</b> ab („In Bearbeitung“ unter „Deine Apps“). Mit „Weiter bauen“ ist dieser Dialog später wieder ausgefüllt da, auch nach dem Abmelden.</p>
    <div class="btns" style="justify-content:flex-start">${kiBtn('Prompt kopieren', { attrs: 'id="acopy"' })}<span class="help" id="adraft"></span></div></section>
    <section class="pa-sec2"><h3><span class="pa-no">3</span>Antwort der KI einfügen und prüfen</h3>
    <textarea id="ah" rows="6" class="mono" placeholder="&lt;!doctype html&gt; … (die ganze Antwort der KI)" spellcheck="false" aria-label="Antwort der KI"></textarea>
    <div class="btns" style="justify-content:flex-start"><button class="btn" id="afile">⤒ HTML-Datei wählen</button><button class="btn" id="acheck">🔎 probe-Check</button></div>
    <div id="ares"></div></section>
    <div class="err" id="err"></div><div class="btns"><button class="btn ghost danger" id="adel" hidden>🗑 Entwurf verwerfen</button><span style="flex:1"></span><button class="btn pri" id="go" disabled>Speichern</button></div></div>`, { wide: true,
    onClose: async () => { if (fin) return; if (dTimer) await dsave(); if (draftId) onDone?.(); } }); // beim Schließen: Entwurf sichern, Liste zeigt „In Bearbeitung“
  const prompt = () => appBuildPrompt({ name: $('#an', d.el).value.trim(), fach: fachGet(d.el, 'af'), jg: $('#aj', d.el).value.trim(), beschreibung: $('#ab', d.el).value.trim(), ideen: $('#ai', d.el).value.trim(), pruefung: $('#apr', d.el).checked });
  // Entwurf: verschlüsselt wie jede eigene App, aber noch nicht nutzbar (form 'app', draft 'neu')
  const v = s => $(s, d.el).value;
  const dsave = async () => {
    if (!drafts || fin) return; clearTimeout(dTimer); dTimer = null;
    const doc = { form: 'app', draft: 'neu', title: v('#an').trim() || 'Neue App', at: Date.now(), info: { name: v('#an').trim(), fach: fachGet(d.el, 'af'), jg: v('#aj').trim(), beschreibung: v('#ab').trim(), ideen: v('#ai').trim(), pr: $('#apr', d.el).checked }, answer: big ? big.html : v('#ah') };
    try { draftId = await drafts.save(draftId, doc); dropCache(); $('#adraft', d.el).textContent = '💾 Entwurf gespeichert ' + new Date().toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' }); $('#adel', d.el).hidden = false; }
    catch (er) { $('#adraft', d.el).textContent = '⚠ Entwurf nicht gespeichert: ' + er.message; }
  };
  d.el.addEventListener('input', ev => { if (ev.target.id === 'ah' && big) big = null; /* etwas anderes eingefügt: das gilt */ if (draftId) { clearTimeout(dTimer); dTimer = setTimeout(dsave, 2500); } });
  /** große Dateien nicht ins Textfeld (Safari wird mit mehreren MB darin sehr langsam) – nur ein Hinweis, geprüft und gespeichert wird der ganze Code */
  const setAnswer = (text, name = '') => {
    const ta = $('#ah', d.el);
    if (text.length > BIG) { big = { html: text }; ta.value = `– ${name ? `Datei „${name}“` : 'App'} (${mbs(text.length)}) eingelesen: Der ganze Code wird geprüft und gespeichert. Zum Ersetzen hier die neue Antwort einfügen oder eine andere Datei wählen. –`; }
    else { big = null; ta.value = text; }
  };
  $('#ah', d.el).addEventListener('focus', ev => { if (big) ev.target.select(); }); // Hinweis markieren: Einfügen ersetzt ihn
  if (draft) { const I = draft.doc.info || {}; $('#an', d.el).value = I.name || ''; fachSet(d.el, 'af', I.fach, esc); $('#aj', d.el).value = I.jg || ''; $('#ab', d.el).value = I.beschreibung || ''; $('#ai', d.el).value = I.ideen || ''; $('#apr', d.el).checked = I.pr !== false; setAnswer(draft.doc.answer || '');
    $('#adraft', d.el).textContent = '💾 Entwurf vom ' + new Date(draft.at || Date.now()).toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' }); }
  $('#adel', d.el).hidden = !draftId;
  $('#adel', d.el).onclick = async () => { if (!confirm('Entwurf verwerfen? Die Angaben und die eingefügte Antwort sind dann weg.')) return; clearTimeout(dTimer); fin = true; try { if (draftId) await drafts.del(draftId); } catch (e) { } dropCache(); d.close(); onDone?.(); };
  $('#acopy', d.el).onclick = async () => { if (!v('#ab').trim()) { $('#ab', d.el).focus(); toast('Beschreibe zuerst, was die Schüler in der App tun sollen.'); return; } const p = prompt(); dsave(); await kiCopy($('#acopy', d.el), p, { wait: 'die App geschrieben hat', hint: 'Die KI antwortet mit einer kompletten HTML-Datei – füge sie unten in Schritt 3 ein.', answer: $('#ah', d.el) }); };
  const lock = on => { $('#go', d.el).disabled = true; $('#acheck', d.el).disabled = $('#afile', d.el).disabled = on; };
  $('#afile', d.el).onclick = () => pickFile('.html,.htm,text/html', async f => {
    const what = `verarbeite „${esc(f.name)}“ (${mbs(f.size)})`;
    lock(true); $('#ares', d.el).innerHTML = busyHtml(`${what} · lese Datei`); await paint();
    try { setAnswer(await f.text(), f.name); } catch (er) { lock(false); $('#ares', d.el).innerHTML = `<p class="bad">Die Datei ließ sich nicht lesen: ${esc(er.message)}</p>`; return; }
    run(what);
  });
  const run = async (what = '') => {
    html = (big ? big.html : $('#ah', d.el).value).replace(/^\s*```[a-z]*\s*\n?/i, '').replace(/\n?```\s*$/, '').trim();
    lock(true); $('#ares', d.el).innerHTML = busyHtml(`${what ? what + ' · ' : ''}prüfe die App (probe-Check)`); await paint();
    try { res = await checkApp(html); } finally { lock(false); }
    // gewünscht „auch in Prüfungen“, die App kann es aber nicht: Hinweis – der Korrektur-Prompt bittet die KI, den Prüfungsmodus nachzurüsten
    if (res.ok && $('#apr', d.el).checked && !res.m?.pruefungsmodus) res.warnings = [...(res.warnings || []), 'Die App soll auch in Prüfungen einsetzbar sein, hat aber keinen Prüfungsmodus (Steckbrief „pruefungsmodus“: true mit „pruefung“ und Antwort auf „check“, Regel 12). Bitte nachrüsten – oder oben „Auch in Prüfungen einsetzbar“ abwählen.'];
    $('#ares', d.el).innerHTML = `${res.ok ? `<p class="good">✓ probe-Check bestanden: „${esc(res.m?.name || '')}“ ${esc(res.m?.icon || '')} · ${res.m?.events.length || 0} Ereignisse${res.m?.vorlagen ? ' · Vorlagen' : ''}${res.m?.pruefung ? ' · Prüfungen' : ''}${res.m?.fach ? ' · ' + esc(res.m.fach) : ''}</p>` : '<p class="bad">✗ Die App besteht den probe-Check noch nicht.</p>'}
      ${res.errors.length ? `<ul class="bad">${res.errors.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}${res.warnings.length ? `<ul class="warn">${res.warnings.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}${res.infos?.length ? `<p class="help">${res.infos.map(esc).join(' ')}</p>` : ''}
      ${res.errors.length || res.warnings.length ? `<div class="btns" style="justify-content:flex-start">${kiBtn('Korrektur-Prompt kopieren', { attrs: 'id="afix"' })}</div>` : ''}`;
    if (draftId) dsave(); // eingefügte Antwort im Entwurf merken
    const fx = $('#afix', d.el); if (fx) fx.onclick = () => kiCopy(fx, appFixPrompt(res), { wait: 'die App korrigiert hat', hint: 'Füge ihn in <b>derselben</b> KI-Unterhaltung ein, dann die neue Antwort in Schritt 3 einfügen und erneut prüfen.', answer: $('#ah', d.el) });
    $('#go', d.el).disabled = !res.ok;
  };
  $('#acheck', d.el).onclick = () => run();
  if (draft?.doc.answer?.trim()) run(); // Entwurf mit eingefügter Antwort: gleich wieder prüfen
  $('#go', d.el).onclick = async () => {
    if (!res?.ok) return; lock(true);
    clearTimeout(dTimer); fin = true; $('#ares', d.el).insertAdjacentHTML('beforeend', busyHtml('speichere')); await paint();
    try { await save({ form: 'app', title: res.m.name, html, meta: res.m.fach ? { fach: res.m.fach.split(',')[0].trim() } : {} }, draftId); dropCache(); /* aus dem Entwurf wird die App (dieselbe Ablage) */ d.close(); toast(`✓ „${esc(res.m.name)}“ gespeichert – jetzt einen Lernpfad dazu bauen`); onDone?.(); }
    catch (er) { fin = false; $('#err', d.el).textContent = er.message; lock(false); $('#go', d.el).disabled = false; $('.pa-busy', d.el)?.remove(); }
  };
}
export { appFitsFach, appFitsJg };

/* ---------- Live-Ansicht für Lernpfad, Challenge und Lernpfad + App ---------- */
/** links die App (falls vorhanden), rechts der Lernpfad (lv.html, schreibgeschützt) mit dem Stand der Person; 📍 = mitgehen zur Station,
 *  in der die Person gerade ist; 💬 = Kommentar (onComment). get() liefert den neuesten Stand { app, sum, prog, updated }. */
export function watchLive(H, { title, live, app, apps, lernpfad, get, comments, onComment, onClose }) {
  // apps: normaler Lernpfad mit App-Aufgaben – links die App, die die Person gerade geöffnet hat (x.appOpen), sonst ein Hinweis
  const side = !app && apps && Object.keys(apps).length ? apps : null;
  const { esc, dialog, toast } = H, w = document.createElement('div'); w.className = 'papp-author';
  w.innerHTML = `<div class="pa-bar"><b>${esc(title)}</b><span class="help" id="paSum"></span><span class="sp"></span>
      ${live && lernpfad ? '<button class="btn sm" data-go title="Zur Station springen, in der die Person gerade arbeitet (beim Öffnen geschieht das einmal von selbst)">📍 Zur Station</button>' : ''}
      ${onComment ? '<button class="btn sm" data-cm>💬 Kommentar</button>' : ''}<button class="btn sm" data-x>Schließen</button></div>
    <div class="pa-split">${app || side ? '<div class="pa-app" id="paApp"></div>' : ''}${lernpfad ? `<div class="pa-lp"${app || side ? '' : ' style="flex:1"'}><iframe src="lv.html" title="Lernpfad (Live-Ansicht)"></iframe></div>` : ''}</div>`;
  document.body.appendChild(w); document.body.style.overflow = 'hidden';
  const x0 = get(), fr = $('iframe', w); let last = x0?.updated || 0, ready = false; // gesprungen wird nur beim Öffnen (und auf „📍 Zur Station“)
  let A = app ? mountApp($('#paApp', w), { html: app.html || '', state: x0?.app?.state ?? null, readonly: true }) : null, A2 = null, duo = null, sideId = null;
  const showSide = x => { if (!side) return; // zwei Apps nebeneinander (App-Aufgabe mit „Daneben:“): beide mit dem Stand der Person
    const id1 = x?.appOpen && side[x.appOpen]?.html ? x.appOpen : null, id2 = id1 && x?.appOpen2 && x.appOpen2 !== id1 && side[x.appOpen2]?.html ? x.appOpen2 : null, id = id1 ? id1 + (id2 ? '+' + id2 : '') : null;
    if (id === sideId && (A || !id)) { if (A && id1) A.load(x?.apps?.[id1]?.state ?? null, true); if (A2 && id2) A2.load(x?.apps?.[id2]?.state ?? null, true); return; }
    A?.destroy(); A2?.destroy(); duo?.destroy(); A = A2 = duo = null; sideId = id; const el = $('#paApp', w); el.innerHTML = '';
    if (!id1) { el.innerHTML = '<p class="help" style="padding:16px">Gerade ist keine App geöffnet – sobald die Person eine App-Aufgabe öffnet, erscheint die App hier.</p>'; return; }
    if (id2) duo = makeDuo(el, { names: [side[id1].name || 'App 1', side[id2].name || 'App 2'], key: 'probe-duo-live' });
    A = mountApp(duo ? duo.cells[0] : el, { html: side[id1].html, state: x?.apps?.[id1]?.state ?? null, readonly: true });
    if (id2) A2 = mountApp(duo.cells[1], { html: side[id2].html, state: x?.apps?.[id2]?.state ?? null, readonly: true }); };
  showSide(x0);
  const sp = (app || side) && lernpfad ? makeSplit($('.pa-split', w), $('#paApp', w), $('.pa-lp', w), { key: 'probe-split-live', appName: app?.m?.name || 'App', appRight: lernpfad?.appSide !== 'links', swap: true }) : null;
  const onMsg = ev => { if (!fr || ev.source !== fr.contentWindow || ev.data?.probeLv !== 'ready') return; removeEventListener('message', onMsg); ready = true;
    const x = get(); fr.contentWindow.lvStart({ doc: lernpfad, progress: x?.prog || {}, events: app?.m?.events || [], name: app?.m?.name, icon: app?.m?.icon, follow: true }); };
  addEventListener('message', onMsg);
  const stName = id => plain(lernpfad?.stations?.find(s => s.id === id)?.title) || '';
  const line = () => { const x = get(); $('#paSum', w).textContent = x ? [x.app?.summary?.text || (side && x.appOpen ? (side[x.appOpen]?.name || 'App') + (x.apps?.[x.appOpen]?.summary?.text ? ': ' + x.apps[x.appOpen].summary.text : ' offen') + (x.appOpen2 && side[x.appOpen2] ? ` + ${side[x.appOpen2].name || 'App'}${x.apps?.[x.appOpen2]?.summary?.text ? ': ' + x.apps[x.appOpen2].summary.text : ''}` : '') : ''), x.sum ? `Lernpfad ${x.sum.pct} %` : '', x.prog?.here && stName(x.prog.here) ? `📍 ${stName(x.prog.here)}` : '', `zuletzt ${new Date(x.updated * 1000).toLocaleTimeString('de-DE')}`].filter(Boolean).join(' · ') : 'noch nichts gemacht'; };
  line();
  const iv = setInterval(() => { const x = get(); if (x && x.updated !== last) { last = x.updated; if (side) showSide(x); else A?.load(x.app?.state ?? null, true); if (ready) try { fr.contentWindow.lvSet(x.prog || {}, false); } catch (e) { } } line(); }, 1500);
  w.onclick = async ev => {
    if (ev.target.closest('[data-x]')) { clearInterval(iv); removeEventListener('message', onMsg); A?.destroy(); A2?.destroy(); duo?.destroy(); sp?.destroy(); w.remove(); document.body.style.overflow = ''; onClose?.(); return; }
    if (ev.target.closest('[data-go]')) { try { fr.contentWindow.lvGo(); } catch (e) { } return; }
    if (!ev.target.closest('[data-cm]')) return;
    const here = get()?.prog?.here, L = (await comments?.()) || [];
    const d = dialog('💬 Kommentar', `${L.length ? `<div class="pa-cms">${L.map(c => `<div>💬 ${esc(c.t)}${c.stt ? ` <span class="help">· ${esc(c.stt)}</span>` : ''} <span class="help">${new Date(c.at).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })}${c.seen ? ' · gelesen' : ''}</span></div>`).join('')}</div>` : ''}
      <label class="f">Neuer Kommentar<textarea id="cmT" rows="3" maxlength="600" placeholder="z. B. Schau dir bei Aufgabe 2 noch einmal den Tipp an."></textarea></label>
      ${here && stName(here) ? `<label class="pref"><input type="checkbox" id="cmSt" checked><span>zur Station „${esc(stName(here))}“ (die Person kann hinspringen)</span></label>` : ''}
      <p class="help">Auf dem iPad blinkt oben ein grüner Punkt; der Kommentar geht verschlüsselt (Klassenschlüssel) an die Person.</p>
      <div class="err" id="err"></div><div class="btns"><button class="btn pri" id="go">Senden</button></div>`);
    $('#go', d.el).onclick = async () => {
      const t = $('#cmT', d.el).value.trim(); if (!t) return; $('#go', d.el).disabled = true;
      const st = $('#cmSt', d.el)?.checked ? here : null;
      try { await onComment({ t, st, stt: st ? stName(st) : '' }); d.close(); toast('💬 gesendet'); } catch (er) { $('#err', d.el).textContent = er.message; $('#go', d.el).disabled = false; }
    };
  };
}
export const appRules = (m, o) => appPromptRules(m, o); // Regeln einer App für den KI-Prompt (auch für Apps, die nur in einem Lernpaket stecken)
/** Namen einer App im Steckbrief ändern (z. B. „… (Kopie)“) – sonst bleibt alles gleich */
export function renameApp(html, name) {
  return String(html || '').replace(/(<script[^>]*id=["']probe-app["'][^>]*>)([\s\S]*?)(<\/script>)/i, (all, a, j, b) => { try { const m = JSON.parse(j); m.name = name; return a + JSON.stringify(m, null, 1).replace(/<\//g, '<\\/') + b; } catch (e) { return all; } });
}
