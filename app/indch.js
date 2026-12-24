// probe – Individuelle Förderung nach einer Prüfung: je Kind eine Challenge zu den Aufgaben, die ihm schwergefallen sind
// Wer bei einer Aufgabe unter der Schwelle bleibt (Standard 50 %, g.indch.schwelle), übt sie. Die KI macht zu jeder Aufgabe, die mindestens
// ein Kind übt, genau 2 Übungen; zugeteilt wird in probe. Für die Lehrkraft ist es EINE Challenge im Kurs;
// jedes Kind sieht nur die Stationen zu seinen schwachen Aufgaben. Die Zuteilung (Kennung → Stationen) steht in doc.assign –
// mit dem Klassenschlüssel verschlüsselt, der Server kennt sie nicht. Die Übungen kommen von einer KI (Text einfügen) oder aus einer
// eigenen Challenge. Die Challenge läuft ab der Freigabe der Auswertung 7 Tage (Ende per Klick verlängerbar).
// An die KI gehen nur die Prüfungsaufgaben mit Lösungen – keine Namen, keine Antworten.
import { examText, typName } from './ki.js';
import { tip } from './pqr.js';
import { ic } from './icons.js';
import { kiBtn, kiFile, kiSteps, kiCopy } from '../vendor/pathfinder/core/pfki.js';

const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const SCHWELLE = 0.5; // Standard; die Lehrkraft wählt im Dialog (gilt für alle Kinder dieser Prüfung, gemerkt in g.indch.schwelle)
const SCHWELLEN = [0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1].map(v => [v]); // Anteil der Aufgabenpunkte
const schwelleOf = S2 => { const v = +S2.g.indch?.schwelle; return v > 0 && v <= 1 ? v : SCHWELLE; };
const schwelleTxt = v => v >= 1 ? 'nicht die volle Punktzahl' : `unter ${Math.round(v * 100)} % der Punkte`;
const CHECKS = new Set(['task', 'quiz', 'gap', 'match', 'essay', 'mark', 'sort', 'order', 'app', 'apptask']); // wie CHECK_TYPES in pftext.js
const fmt = n => String(Math.round(n * 2) / 2).replace('.', ',');
const uid = () => Math.random().toString(36).slice(2, 10);
/** Umgebung für den pathfinder-Text (wie pfpapp: ohne Editor) */
async function textEnv() {
  const T = await import('../vendor/pathfinder/core/pftext.js'), PM = await import('../vendor/pathfinder/core/pfpapp.js'), CC = new Set(T.CHECK_TYPES);
  const emptyDoc = (form = 'lernpfad') => ({ v: 2, id: uid(), form, design: { pal: 0, font: 'pixel', shape: 'eckig', hero: 'keins', heroImg: '' }, kicker: '', title: '', subtitle: '', goals: [], rank: '', anim: {}, typeLines: [],
    stations: [{ id: uid(), title: '', sub: '', check: false, blocks: [{ id: uid(), type: 'text', html: '' }] }], cert: { on: true, need: 'immer', pct: 80, text: 'hat die Challenge mit folgendem Ergebnis bearbeitet:', show: { zeit: true, tipps: true, quiz: true, xp: true } } });
  return { T, PM, env: { palettes: [{ n: 'Standard' }], figures: {}, plugins: [PM.pappPlugin], uid, emptyDoc, isCheck: b => !b.hide && CC.has(b.type), appName: 'probe', attachments: {}, files: {} } };
}
const fenced = t => { const f = String(t).includes('```') ? '~~~~' : '```'; return [f, t, f]; };
const eod = t => { const d = new Date(t * 1000); d.setHours(23, 59, 0, 0); return Math.floor(d / 1000); };
/** Freigabe der Auswertung: beim ersten Veröffentlichen gemerkt (g.indch.rel), sonst aus Ablauf − Tage geschätzt */
const releaseOf = (S2) => S2.g.indch?.rel || (S2.e.status === 'veroeffentlicht' && S2.e.expires && S2.g.days ? +S2.e.expires - S2.g.days * 86400 : null);

/** je Kind: schwache Aufgaben (Nummern 1 …), dazu offene Bewertungen und Kinder ohne Kennung im Kurs */
async function analyse(X, S2, RS, thr = schwelleOf(S2)) {
  const { key, g, e } = S2, tasks = key.tasks.map((t, i) => ({ t, nr: i + 1, i })).filter(x => !g.drop.includes(x.t.id));
  let CR = []; try { CR = (await (await import('./klassen.js')).loadClass(X, e.class_id)).roster || []; } catch (er) { }
  const nk = r => `${r.n}|${r.v}`.toLowerCase().trim(), bySid = new Map(CR.map(r => [nk(r), r.sid]));
  const kids = [], ohne = [], offen = new Set();
  for (const x of RS) {
    if (x.p.m === 'outside') continue;
    const sid = x.p.sid || bySid.get(nk(x.p)) || null, weak = [];
    for (const { t, nr, i } of tasks) {
      const it = x.R.items[i], max = it?.max ?? t.pts; if (!it || !max || it.dropped) continue;
      if (it.pts == null || it.open) { offen.add(nr); continue; }
      if (it.pts < thr * max - 1e-9) weak.push(nr);
    }
    if (!weak.length) continue;
    if (!sid) { ohne.push(`${x.p.v} ${x.p.n}`); continue; }
    kids.push({ sid, name: `${x.p.v} ${x.p.n}`, weak });
  }
  const per = new Map(); for (const k of kids) for (const nr of k.weak) per.set(nr, (per.get(nr) || 0) + 1);
  return { tasks, kids, ohne, offen: [...offen].sort((a, b) => a - b), per };
}

/** Aufgaben (Nummern), zu denen die KI Übungen macht: alle, die mindestens ein Kind unter der Schwelle hat */
const chosen = (S2, A) => [...A.per.keys()].sort((a, b) => a - b);
/** probe-Apps (z. B. FlowPad) der Prüfungsaufgaben, zu denen geübt wird: Kennung → { id, name, icon, html, m (Steckbrief) } – aus der Kopie in der Prüfung */
export async function examApps(S2, nrs) {
  const { PM } = await textEnv(), out = {};
  for (const nr of nrs) { const t = S2.key.tasks[nr - 1]; if (t?.type !== 'papp' || !t.app || out[t.app]) continue;
    const P = S2.key.papps?.[t.app]; if (!P?.html) continue; let m = null; try { m = PM.readManifest(P.html).m; } catch (er) { }
    out[t.app] = { id: t.app, name: P.name || m?.name || t.app, icon: P.icon || '', html: P.html, m }; }
  return out;
}
/** Prompt für die KI: zu jeder gewählten Prüfungsaufgabe eine Station mit genau 2 sehr ähnlichen Aufgaben (keine Schwelle, keine Namen) */
export async function buildPrompt(S2, A, title, nrs0 = chosen(S2, A)) {
  const { e, key } = S2, { T, PM, env } = await textEnv(), nrs = [...nrs0].sort((a, b) => a - b);
  const sel = new Set(nrs.map(nr => key.tasks[nr - 1].id)), text = await examText(e.draft, sel, new Set(key.tasks.map(t => t.id)), [PM.pappPlugin]);
  const APPS = Object.values(await examApps(S2, nrs)), appNr = nrs.filter(nr => key.tasks[nr - 1].type === 'papp');
  const L = [`# Übungs-Challenge zur Verbesserung · ${e.fach} · ${e.klasse} · ${e.art}`, '',
    'Du hilfst einer Lehrkraft (Plattform probe). Nach einer Prüfung sollen Schülerinnen und Schüler Aufgaben üben, die ihnen schwergefallen sind. Unten stehen die Prüfungsaufgaben mit Musterlösungen. Erstelle daraus EINE Challenge im pathfinder-Textformat.', '',
    '## Deine Aufgabe', '',
    `- Lege ${nrs.length === 1 ? `zur Prüfungsaufgabe ${nrs[0]}` : `zu JEDER der Prüfungsaufgaben ${nrs.join(', ')}`} genau EINE Station an. Die Stationszeile lautet genau: „## Station: Aufgabe <Nr> – <kurzer Titel> | Übung zu Aufgabe <Nr>“ (Nummer wie in der Prüfung).`,
    '- In jede Station kommen GENAU 2 neue Aufgaben, die der Prüfungsaufgabe sehr ähnlich sind: gleicher Aufgabentyp (Quiz bleibt Quiz, Lückentext bleibt Lückentext, Freitext bleibt Freitext, Rechnung bleibt Rechnung), gleiche Anforderung und gleicher Schwierigkeitsgrad – aber mit anderen Zahlen, Beispielen, Texten oder Begriffen. Freitext-Aufgaben sind ausdrücklich erlaubt.',
    '- Jede Aufgabe bekommt eine Musterlösung („Lösung:“) und ein bis zwei gestufte Tipps („Tipp:“); bei Rechnungen mit eindeutigem Ergebnis zusätzlich „Antwort:“.',
    '- Vor den Aufgaben einer Station darf ein kurzer Merksatz oder Hinweis stehen, der beim Lösen hilft – ohne die Lösung zu verraten.',
    ...(appNr.length ? [`- Aufgabe ${appNr.join(', ')} ${appNr.length === 1 ? 'ist eine App-Aufgabe' : 'sind App-Aufgaben'}: Die Übungen dazu sind ebenfalls „### App-Aufgabe“-Abschnitte für dieselbe App. Jede bekommt die Zeile „App: <Kennung>“ (genau wie in der Prüfungsaufgabe: ${APPS.map(a => `„App: ${a.id}“`).join(' bzw. ')}), einen Arbeitsauftrag, eine neue Vorlage (\`\`\`vorlage-Block, ohne Lösung) und eine dazu passende „Prüfung:“-Zeile – Format wie in der Prüfungsaufgabe und in den Regeln der App unten. Anders als in der Prüfung sind hier „Tipp:“, „Lösung:“ und „XP:“ erwünscht, „Punkte:“ und „Erwartung:“ nicht.`] : []),
    '- Keine Namen, keine Bezüge auf einzelne Schüler, keine Noten oder Punkte.', '',
    '## Antwortformat', '',
    'Antworte mit GENAU EINEM Codeblock mit dem vollständigen pathfinder-Text (enthält er selbst ```, dann den Block mit ~~~~ einfassen), beginnend mit:', '',
    '```', `# ${title}`, 'Art: Challenge', '', `## Station: Aufgabe ${nrs[0] ?? 1} – … | Übung zu Aufgabe ${nrs[0] ?? 1}`, '…', '```', '',
    ...APPS.filter(a => a.m).flatMap(a => [`## Regeln der App „${a.name}“ (Kennung: ${a.id})`, '', PM.appPromptRules({ ...a.m, id: a.id }).trim(), '', 'Hinweis: In dieser Challenge öffnet sich die App neben der Aufgabe; jede App-Aufgabe nennt ihre App mit „App: ' + a.id + '“.', '']),
    '## Formatbeschreibung (pathfinder-Text)', '', T.formatHelp({ ...env, withApp: APPS.length > 0 }, 'challenge'), '',
    '## Die Prüfungsaufgaben (mit Lösungen)', '', ...fenced(text || '(Text der Prüfung nicht verfügbar – nutze die Übersicht unten)'), '',
    '## Aufgabenübersicht', ''];
  for (const nr of nrs) { const t = key.tasks[nr - 1]; L.push(`- Aufgabe ${nr}: „${t.title}“ – ${typName(t, key)}, ${fmt(t.pts)} P.`); }
  return L.join('\n');
}

/** Text (KI-Antwort) → Challenge; Station „Aufgabe N …“ → Prüfungsaufgabe N */
export async function parseChallenge(src, nrMax, apps = {}) {
  const { T, env } = await textEnv();
  // Antwort der KI: ab der ersten Titelzeile („# …“) bzw. Station bis zur letzten Zaunzeile (``` oder ~~~~) – Code in Aufgaben darf eigene Zäune haben
  let L = String(src || '').replace(/\r/g, '').split('\n'), a = L.findIndex(l => /^#\s/.test(l)); if (a < 0) a = L.findIndex(l => /^##\s*Station/i.test(l)); if (a < 0) a = 0;
  const opened = a > 0 && /^(```|~~~~)[a-z]*\s*$/i.test(L[a - 1].trim()); // eingefasst: der Block endet an der letzten Zaunzeile
  L = L.slice(a); const z = opened ? L.map(l => /^(```|~~~~)\s*$/.test(l.trim())).lastIndexOf(true) : -1; if (z > 0) L = L.slice(0, z);
  let t = L.join('\n').trim();
  if (!/^#\s/m.test(t)) t = '# Verbesserung\nArt: Challenge\n\n' + t;
  const r = T.parseText(t, env); const doc = r.doc; if (!doc) return { err: 'Der Text ließ sich nicht lesen.' };
  doc.form = 'challenge';
  const nr = {}; for (const st of doc.stations || []) { const m = String(st.title || '').match(/Aufgabe\s*(\d+)/i); if (m && +m[1] >= 1 && +m[1] <= nrMax) nr[st.id] = +m[1]; }
  const errors = (r.errors || []).map(x => `Zeile ${x.n}: ${x.m}`);
  appFix(doc, apps, errors);
  return { doc, nr, errors, warnings: (r.warnings || []).length };
}

/** App-Aufgaben der Challenge: Kennung der App prüfen (Kennung oder Name aus der Prüfung; fehlt sie und gibt es nur eine App, diese) */
function appFix(doc, apps, errors) {
  const L = Object.values(apps), find = v => { const k = String(v || '').trim().toLowerCase(); return L.find(a => a.id.toLowerCase() === k || String(a.name || '').toLowerCase() === k); };
  for (const st of doc.stations || []) for (const b of st.blocks || []) if (b.type === 'apptask') {
    const a = find(b.app) || (!b.app && L.length === 1 ? L[0] : null);
    if (a) b.app = a.id; else errors.push(`App-Aufgabe „${b.title || ''}“: ${b.app ? `Die App „${b.app}“ kommt in der Prüfung nicht vor` : 'Die Zeile „App: …“ fehlt'}${L.length ? ` (möglich: ${L.map(x => x.id).join(', ')})` : ' – in dieser Prüfung gibt es keine App-Aufgaben'}.`);
  }
}
/** Dialog in der Auswertung */
export async function indivDialog(X, S2, RS, { save, redraw }) {
  const { esc } = X, { e, key, g } = S2;
  if (!e.class_id) { X.toast('Diese Prüfung gehört zu keinem Kurs – die Challenge braucht den Unterrichtskurs.', 6000); return; }
  let A = await X.withBusy('Ergebnisse werden ausgewertet …', () => analyse(X, S2, RS));
  const title0 = `Deine Challenge zur Prüfung „${e.titel || e.art}“`;
  if (g.indch?.title === `Verbesserung: ${e.titel || e.art}`) delete g.indch.title; // alter Standardtitel → neuer
  let step = 1, prompt = '', promptFor = '', pasted = '', src = 'ki', lib = [], made = null; // made = { doc, nr }; promptFor: Auswahl, zu der der KI-Text passt
  let APPS = await examApps(S2, chosen(S2, A)); // probe-Apps der gewählten Aufgaben (kommen mit in die Challenge)
  const d = X.dialog(`🏆 Individuelle Förderung`, '<div data-isteps></div><div data-ibody></div>', { wide: true });
  const STEPS = ['Wer übt was?', 'Übungen holen', 'Prüfen und austeilen'];
  const rel = releaseOf(S2), pub = e.status === 'veroeffentlicht';
  const when = () => pub ? `Die Challenge startet sofort und läuft bis ${new Date(eod((rel || Date.now() / 1000) + 7 * 86400) * 1000).toLocaleDateString('de-DE', { weekday: 'short', day: 'numeric', month: 'numeric' })}, 23:59 (7 Tage ab der Freigabe der Auswertung).`
    : 'Die Challenge liegt startklar im Kurs und startet von selbst, sobald du die Bewertung veröffentlichst – dann 7 Tage lang.';
  const HELP = { // „Was bedeutet das?“ – alle Erklärungen an einer Stelle
    1: `<p><b>Eine Challenge, für jedes Kind anders:</b> Im Kurs entsteht eine Challenge mit einer Station je Prüfungsaufgabe. Jedes Kind sieht darin nur die Stationen der Aufgaben, bei denen es unter der Schwelle geblieben ist. Wer überall darüber liegt, sieht nichts.</p>
      <p><b>Schwelle:</b> gilt für alle Kinder dieser Prüfung. Zu jeder Aufgabe, die mindestens ein Kind übt, macht die KI 2 Übungen. Änderst du die Schwelle später, brauchst du einen neuen KI-Text.</p>
      <p><b>Ablauf:</b> ${esc(when())} Die Kinder sehen sie in pathfinder, sobald sie mit dem Kurs gekoppelt sind – auf Leih-iPads, sobald sie sich mit Tafel-QR-Code und Namen angemeldet haben.</p>`,
    2: `<p><b>KI:</b> probe gibt der KI nur die Prüfungsaufgaben, die jemand üben muss, mit Musterlösungen – keine Namen, keine Antworten, keine Punkte. Die KI macht zu jeder Aufgabe eine Station mit genau 2 sehr ähnlichen Übungen.</p>
      <p><b>Eigene Challenge:</b> aus deinen Lernpaketen; danach ordnest du jeder Station eine Prüfungsaufgabe zu.</p>`,
    3: `<p>Jede Station gehört zu einer Prüfungsaufgabe. Ein Kind bekommt die Station, wenn es bei dieser Aufgabe unter der Schwelle geblieben ist. Stationen ohne Aufgabe sieht niemand.</p><p>${esc(when())}</p>` };
  const help = `<button class="qh ich-help" type="button" data-ihelp aria-label="Was bedeutet das?" title="Was bedeutet das?">${ic('info')}</button>`;
  const draw = () => {
    $('[data-isteps]', d.el).innerHTML = `<p class="ich-lead">Jedes Kind bekommt eine eigene Challenge – mit Übungen genau zu den Aufgaben, die ihm schwergefallen sind. ${help}</p>
      <div class="ki-steps">${STEPS.map((n, k) => `<button class="ki-step${step === k + 1 ? ' on' : ''}${k + 1 < step ? ' done' : ''}" data-istep="${k + 1}"${k === 2 && !made ? ' disabled' : ''}><b>${k + 1}</b>${n}</button>`).join('')}</div>`;
    const B = $('[data-ibody]', d.el);
    if (step === 1) {
      const thr = schwelleOf(S2), nrs = chosen(S2, A), K = [...A.kids].sort((a, b) => a.name.localeCompare(b.name, 'de'));
      const warn = [A.offen.length ? `Aufgabe ${A.offen.join(', ')} noch nicht bewertet` : '', A.ohne.length ? `nicht in der Namensliste des Kurses, bekommen nichts: ${esc(A.ohne.join(', '))}` : ''].filter(Boolean);
      B.innerHTML = `<div class="ich-thr">Üben, wer unter <select id="icS" aria-label="Schwelle">${SCHWELLEN.map(([v]) => `<option value="${v}"${Math.abs(v - thr) < 1e-6 ? ' selected' : ''}>${v >= 1 ? '100 %' : Math.round(v * 100) + ' %'}</option>`).join('')}</select> der Punkte einer Aufgabe hat</div>
        ${K.length ? `<div class="scroll-x"><table class="t ich-t"><tr><th>Kind</th><th>übt</th></tr>${K.map(k => `<tr><td>${esc(k.name)}</td><td>${k.weak.map(nr => `Aufgabe ${nr}`).join(', ')}</td></tr>`).join('')}</table></div>`
          : '<p class="ich-warn">Bei dieser Schwelle muss niemand etwas üben.</p>'}
        ${warn.length ? `<p class="ich-warn">⚠ ${warn.join(' · ')}</p>` : ''}
        <div class="btns"><span class="ich-sum"><b>${K.length}</b> ${K.length === 1 ? 'Kind' : 'Kinder'} · <b>${nrs.length}</b> ${nrs.length === 1 ? 'Aufgabe' : 'Aufgaben'} · <b>${nrs.length * 2}</b> Übungen</span><span class="sp"></span><button class="btn pri" data-istep="2"${K.length ? '' : ' disabled'}>Weiter ›</button></div>`;
    } else if (step === 2) {
      B.innerHTML = `<div class="ich-src" role="radiogroup" aria-label="Woher kommen die Übungen?">${[['ki', 'KI erstellt die Übungen', 'je Aufgabe 2'], ['lib', 'Eigene Challenge', 'aus deinen Lernpaketen']].map(([k, t, u]) => `<button class="ich-tile${src === k ? ' on' : ''}" data-isrcb="${k}" role="radio" aria-checked="${src === k}"><i class="ich-rd" aria-hidden="true"></i><b>${t}</b><span>${u}</span></button>`).join('')}</div>
        <div data-isrc></div>`;
      drawSrc();
    } else {
      const nrs = made.doc.stations.map(st => made.nr[st.id]), miss = [...A.per.keys()].filter(nr => !nrs.includes(nr)).sort((a, b) => a - b);
      B.innerHTML = `<label class="f">Titel<input type="text" id="icT" maxlength="120" value="${esc(g.indch?.title || title0)}"></label>
        <div class="scroll-x"><table class="t ich-t"><tr><th>Station</th><th>gehört zu</th><th>bekommen</th></tr>${made.doc.stations.map(st => {
          const n = A.kids.filter(k => k.weak.includes(made.nr[st.id])).length;
          return `<tr><td>${esc(st.title || 'ohne Titel')}</td><td><select data-inr="${esc(st.id)}"><option value="">– niemand –</option>${A.tasks.map(x => x.nr).map(nr => `<option value="${nr}"${made.nr[st.id] === nr ? ' selected' : ''}>Aufgabe ${nr}</option>`).join('')}</select></td><td>${made.nr[st.id] ? `${n} ${n === 1 ? 'Kind' : 'Kinder'}` : '<span class="help">–</span>'}</td></tr>`; }).join('')}</table></div>
        ${miss.length ? `<p class="ich-warn">⚠ Keine Station für Aufgabe ${miss.join(', ')} – wer nur dort übt, bekommt nichts.</p>` : ''}
        <div class="err" id="iErr"></div>
        <div class="btns"><button class="btn" data-istep="2">‹ Zurück</button><span class="ich-sum">${pub ? 'startet sofort, 7 Tage' : 'startet mit der Veröffentlichung, 7 Tage'}${made.own ? '' : ' · Kopie unter „Lernpakete“'}</span><span class="sp"></span><button class="btn pri" data-igo>🏆 Austeilen</button></div>`;
    }
  };
  const drawSrc = () => {
    const box = $('[data-isrc]', d.el);
    if (src === 'ki') box.innerHTML = `${kiSteps({ copy: kiBtn('Prompt kopieren', { attrs: 'data-icp' }), file: kiFile('data-idl') })}
      <textarea id="iT" rows="7" placeholder="Antwort der KI hier einfügen …"></textarea><div class="err" id="iErr"></div>
      <div class="btns"><button class="btn" data-istep="1">‹ Zurück</button><button class="btn" data-ifile>Datei wählen</button><span class="sp"></span><button class="btn pri" data-iread>Einlesen ›</button></div>`;
    else box.innerHTML = `<label class="f">Challenge<select id="iLib">${lib.length ? lib.map(x => `<option value="${x.id}">${esc(x.title || 'ohne Titel')}</option>`).join('') : '<option value="">wird geladen …</option>'}</select></label><div class="err" id="iErr"></div>
      <div class="btns"><button class="btn" data-istep="1">‹ Zurück</button><span class="sp"></span><button class="btn pri" data-ilib>Übernehmen ›</button></div>`;
    const ta = $('#iT', d.el); if (ta) { ta.value = pasted; ta.oninput = ev => { pasted = ev.target.value; }; }
    if (src === 'lib' && !lib.length) X.api('lp_list').then(r => { lib = (r.items || []).filter(x => x.form === 'challenge'); if (!lib.length) lib = [{ id: '', title: '– keine Challenges in deinen Lernpaketen –' }]; drawSrc(); }).catch(er => { $('#iErr', d.el).textContent = er.message; });
  };
  const title = () => ($('#icT', d.el)?.value || g.indch?.title || title0).trim() || title0;
  d.el.onchange = async ev => {
    if (ev.target.id === 'icS') { // Schwelle für alle Kinder: nur die Zuteilung ändert sich (der KI-Text hängt nur an der Auswahl)
      g.indch = { ...(g.indch || {}), schwelle: +ev.target.value, title: title() };
      A = await analyse(X, S2, RS); APPS = await examApps(S2, chosen(S2, A)); save(); draw(); return; }
    if (ev.target.name === 'isrc') { src = ev.target.value; drawSrc(); }
    const s = ev.target.closest('[data-inr]'); if (s) { if (s.value) made.nr[s.dataset.inr] = +s.value; else delete made.nr[s.dataset.inr]; draw(); }
  };
  d.el.addEventListener('input', ev => { if (ev.target.id === 'icT') { g.indch = { ...(g.indch || {}), title: ev.target.value }; } });
  d.el.onclick = async ev => {
    const hb = ev.target.closest('[data-ihelp]'); if (hb) { tip(hb, HELP[step]); return; }
    const sb = ev.target.closest('[data-isrcb]'); if (sb) { src = sb.dataset.isrcb; draw(); return; }
    const st = ev.target.closest('[data-istep]'); if (st && !st.disabled) { if (step === 3) g.indch = { ...(g.indch || {}), title: title() }; step = +st.dataset.istep; draw(); return; }
    if (ev.target.closest('[data-icp],[data-idl]')) {
      const want = chosen(S2, A).join(','); if (prompt && promptFor !== want) prompt = ''; promptFor = want;
      prompt = prompt || await X.withBusy('Text wird erstellt …', () => buildPrompt(S2, A, g.indch?.title || title0));
      if (ev.target.closest('[data-idl]')) { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([prompt], { type: 'text/markdown' })); a.download = `Verbesserung_${e.klasse}_${e.fach}_${e.datum}.md`.replace(/[^\wäöüÄÖÜß.-]+/g, '_'); a.click(); return; }
      await kiCopy(ev.target.closest('[data-icp]'), prompt, { wait: 'mit den Übungen fertig ist', answer: $('#iT', d.el), file: () => $('[data-idl]', d.el).click() }); return;
    }
    if (ev.target.closest('[data-ifile]')) { X.pickFile('.txt,.md,text/plain', async f => { pasted = await f.text(); $('#iT', d.el).value = pasted; }); return; }
    if (ev.target.closest('[data-iread]')) {
      const r = await parseChallenge($('#iT', d.el).value, key.tasks.length, APPS);
      if (r.err || !r.doc.stations?.length) { $('#iErr', d.el).textContent = r.err || 'Keine Stationen gefunden. Hast du die ganze Antwort der KI eingefügt?'; return; }
      if (r.errors.length) { $('#iErr', d.el).innerHTML = `Der Text hat Fehler – bitte die KI um eine korrigierte Fassung bitten:<br>${r.errors.slice(0, 6).map(esc).join('<br>')}`; return; }
      made = { doc: r.doc, nr: r.nr }; step = 3; draw(); return;
    }
    if (ev.target.closest('[data-ilib]')) {
      const id = +$('#iLib', d.el).value; if (!id) return;
      try { const { item } = await X.api('lp_get', { id }), doc = await X.K.open(X.S.priv, item.doc_enc); delete doc.versions;
        const nr = {}; for (const s of doc.stations || []) { const m = String(s.title || '').match(/Aufgabe\s*(\d+)/i); if (m && +m[1] <= key.tasks.length) nr[s.id] = +m[1]; }
        made = { doc: { ...doc, form: 'challenge' }, nr, own: true }; step = 3; draw();
      } catch (er) { $('#iErr', d.el).textContent = er.message; } return;
    }
    if (ev.target.closest('[data-igo]')) {
      const b = ev.target.closest('[data-igo]'); b.disabled = true;
      try { const r = await X.withBusy('Challenge wird ausgeteilt …', () => austeilen(X, S2, A, made, g.indch?.title || title0));
        save(); d.close(); redraw();
        X.toast((r.started ? `🏆 Ausgeteilt an ${r.n} Kinder – läuft bis ${new Date(r.end * 1000).toLocaleDateString('de-DE')}` : `🏆 Startklar für ${r.n} Kinder – startet mit der Veröffentlichung`)
          + (r.kopie ? '<br>Kopie mit allen Stationen unter „Lernpakete“ – „Förder-Challenge · …“' : '')
          + (r.ohnePlay && r.leih ? `<br>Leih-iPads: Öffne den Kurs unter „Unterricht“ und zeig den Tafel-QR-Code. Die Kinder melden sich mit ihrem Namen an, dann erscheint die Challenge.` : r.ohnePlay ? `<br>⚠ ${r.ohnePlay === r.n ? 'Noch kein Kind' : r.ohnePlay + ' davon noch nicht'} in pathfinder mit dem Kurs gekoppelt – unter „Unterricht“ QR-Codes austeilen, dann erscheint die Challenge.` : ''), r.ohnePlay ? 12000 : 7000);
      } catch (er) { $('#iErr', d.el).textContent = er.message; b.disabled = false; }
    }
  };
  draw();
}

/** Titel der Kopie unter „Lernpakete“: „Förder-Challenge · Kurzarbeit „Titel“ · 9a Informatik · 14.12.2026“ */
export const foerderTitel = (e, fmtDate) => ['Förder-Challenge', [e.art, e.titel ? `„${e.titel}“` : ''].filter(Boolean).join(' '), [e.klasse, e.fach].filter(Boolean).join(' '), e.datum ? (fmtDate ? fmtDate(e.datum) : e.datum) : '']
  .filter(Boolean).join(' · ').slice(0, 200);
/** Kopie der ganzen Förderchallenge unter „Meine Lernpakete“: ohne Zuteilung (alle Stationen), mit dem eigenen Schlüssel verschlüsselt – Kennung zurück.
   So lässt sie sich später wie jede Challenge starten, z. B. über „Für wen“ nur für einzelne Kinder. */
export async function foerderKopie(H, doc, title, fach) {
  const c = JSON.parse(JSON.stringify(doc)); delete c.assign; delete c.verb; delete c.srcLp; delete c.versions;
  Object.assign(c, { id: uid() + uid(), title, form: 'challenge' });
  const PA = await import('./papps.js'); await PA.pinApps(H, c).catch(er => console.warn('Apps festhalten:', er)); // die App-Fassung aus der Prüfung bleibt erhalten
  const r = await H.api('lp_save', { id: 0, title, form: 'challenge', meta: { ...(fach ? { fach: String(fach).slice(0, 60) } : {}), apps: PA.usedAppIds(c) }, doc_enc: await H.K.seal(H.S.keys.pub_key, c) });
  return +r.id || null;
}

/** Challenge im Kurs anlegen: Zuteilung verschlüsselt im Lernpfad, Empfänger für den Server „ganze Klasse“ */
async function austeilen(X, S2, A, made, title) {
  const { e, g } = S2, c = await X.api('ut_class', { id: e.class_id });
  // Kurs noch nie im Unterricht benutzt: Klassenschlüssel jetzt anlegen (wie beim ersten Öffnen unter „Unterricht“)
  const ukey = c.ukey_enc || (await X.api('ut_key', { id: e.class_id, ukey_enc: await X.K.seal(X.S.keys.pub_key, { k: X.K.newExamKey() }) })).ukey_enc;
  const ck = (await X.K.open(X.S.priv, ukey)).k;
  const byNr = new Map(); for (const [stId, nr] of Object.entries(made.nr)) { if (!byNr.has(nr)) byNr.set(nr, []); byNr.get(nr).push(stId); }
  const assign = {}; for (const k of A.kids) { const st = k.weak.flatMap(nr => byNr.get(nr) || []); if (st.length) assign[k.sid] = st; }
  const n = Object.keys(assign).length; if (!n) throw new Error('Keinem Kind ist eine Station zugeordnet.');
  const doc = { ...made.doc, id: 'u-' + uid() + uid(), title, form: 'challenge', assign, verb: { exam: e.id, nr: made.nr } };
  // probe-Apps der App-Aufgaben mitgeben (wie beim Starten eines Lernpfads): eigene Challenge → aus der App-Liste der Lehrkraft, sonst die Kopie aus der Prüfung
  const used = [...new Set((doc.stations || []).flatMap(st => st.blocks || []).filter(b => b.type === 'apptask' && b.app).map(b => String(b.app)))];
  if (used.length) {
    const EA = await examApps(S2, [...new Set([...chosen(S2, A), ...A.per.keys()])]); doc.apps = { ...(made.own ? doc.apps || {} : {}) };
    for (const id of used) if (!doc.apps[id] && EA[id]) { const { lernpfad, lernpfadText, ...m } = EA[id].m || {}; doc.apps[id] = { id, name: EA[id].name, icon: EA[id].icon, m, html: EA[id].html }; }
    if (made.own) { const miss = await (await import('./papps.js')).bundleApps(X, doc); if (miss.length) throw new Error(`Diese Apps fehlen in deiner App-Liste: ${miss.join(', ')}`); }
    else { const miss = used.filter(id => !doc.apps[id]); if (miss.length) throw new Error(`Die App „${miss.join(', ')}“ ist in der Prüfung nicht gespeichert.`); }
  } else delete doc.apps;
  // Kopie ohne Zuteilung unter „Meine Lernpakete“ (nicht bei einer eigenen Challenge – die liegt dort schon); Korrekturen bieten an, sie mitzuziehen (srcLp)
  let kopie = null; if (!made.own) try { kopie = await foerderKopie(X, doc, foerderTitel(e, X.fmtDate), e.fach); if (kopie) doc.srcLp = kopie; } catch (er) { console.warn('Kopie unter Lernpakete:', er); }
  const rel = releaseOf(S2), pub = e.status === 'veroeffentlicht', end = eod((rel || Date.now() / 1000) + 7 * 86400);
  const r = await X.api('ut_start', { id: e.class_id, title, form: 'challenge', doc_enc: await X.K.sealExamDoc(ck, doc), ...(pub && end > Date.now() / 1000 ? { end_at: end } : { prepare: 1 }) });
  import('./jplan.js').then(M => M.planVerb(X, e.class_id, e.id, r.id)).catch(() => { }); // im Jahresplan steht die Verbesserung direkt hinter der Prüfung
  g.indch = { ...(g.indch || {}), title, unit: r.id, n, ...(pub ? { rel: rel || Math.floor(Date.now() / 1000) } : {}) };
  const gek = new Set((c.couplings || []).filter(k => k.paired && !+k.revoked).map(k => k.sid)); // wer pathfinder schon mit dem Kurs gekoppelt hat
  return { n, kopie: !!kopie, started: pub, end, ohnePlay: Object.keys(assign).filter(sid => !gek.has(sid)).length, leih: !!c.class?.leih };
}

/** Nach dem Veröffentlichen: vorbereitete Challenge starten, Ende = Tag der Freigabe + 7, 23:59 */
export async function startOnPublish(X, S2) {
  const g = S2.g; if (!g.indch?.unit) return null;
  if (!g.indch.rel) g.indch.rel = Math.floor(Date.now() / 1000);
  const end = eod(g.indch.rel + 7 * 86400);
  try { await X.api('ut_unit', { unit: g.indch.unit, op: 'start' }); } catch (er) { if (!/schon gestartet/.test(er.message)) return null; return 'schon'; }
  try { await X.api('ut_unit', { unit: g.indch.unit, op: 'sched', end_at: end }); } catch (er) { }
  return end;
}
