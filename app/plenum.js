/* probe · Plenum: Plenumstafel für den Einstieg in die Stunde zum Lernpfad – EINE Tafel mit „Wo sind wir stehen geblieben?“,
   „Das erwartet dich heute“ und dem Ablauf (Uhrzeiten ab dem Öffnen, auf 5 Minuten gerundet), in den Designs Standard, Zeitung,
   Stickeralbum passend zum Theme des Lernpfads – bearbeitet und gezeigt in der probe-App „Texte & Folien“, nur für die Lehrkraft.
   Gespeichert am Lernpfad (lpaths.plenum_enc), verschlüsselt mit dem Schlüssel der Lehrkraft: { v: 1, vorlage, state, min, bilder? }.
   vorlage = Text im Vorlagen-Format der App (von der KI oder als Entwurf aus den Stationen), state = Stand der App, bilder = Bilder aus
   dem Lernpfad, die die Vorlage nennt („Bild: anhang:name“) – die App übernimmt sie beim ersten Öffnen, danach fallen sie weg. */
import { mountApp } from '../vendor/pathfinder/core/pfpapp.js';
import { ic } from './icons.js';
import { kiBtn, kiSteps, kiCopy } from '../vendor/pathfinder/core/pfki.js';

const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const PF = () => import('../vendor/pathfinder/core/pftext.js');
const ENV = { palettes: [], plugins: [], figures: {} };
const MINS = [20, 30, 45, 60, 90];
const plain = h => { const d = document.createElement('div'); d.innerHTML = h || ''; return (d.textContent || '').trim(); };
let APP_HTML = null;
export const appHtml = async () => APP_HTML || (APP_HTML = await fetch('apps/textefolien.html', { cache: 'no-cache' }).then(r => { if (!r.ok) throw new Error('Die App „Texte & Folien“ lässt sich nicht laden.'); return r.text(); }));

/* Schriften der pathfinder-Themes für die Tafel (die App lädt nichts nach – sie bekommt sie als data:-Adressen) */
let FONTS = null;
const FONT_FILES = { pixel: 'PixelifySans.ttf', hand: 'Caveat.ttf', body: 'AtkinsonHyperlegible-Regular.ttf' };
export async function tafelFonts() {
  if (FONTS) return FONTS; const F = {};
  await Promise.all(Object.entries(FONT_FILES).map(async ([k, f]) => { try { const b = new Uint8Array(await (await fetch('vendor/pathfinder/fonts/' + f)).arrayBuffer()); let s = ''; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000)); F[k] = 'data:font/ttf;base64,' + btoa(s); } catch (e) { } }));
  return (FONTS = F);
}
/** Design der Tafel aus dem Theme des Lernpfads */
const SIDE = ['notiz', 'zeitung', 'chat', 'album', 'forscher', 'karte', 'level'], FX = ['comic', 'bauplan', 'synth', 'aquarell', 'winter'];
let PAL = null; // Farbpaletten von pathfinder (für Comic, Bauplan, Synthwave, Aquarell, Weihnachten)
async function palFx(i) { try { PAL = PAL || (await import('../vendor/pathfinder/core/pathfinder.js')).PALETTES; return PAL[i]?.fx || ''; } catch (e) { return ''; } }
/** Design der Tafel aus dem Theme des Lernpfads (die 14 Themes von Notizbuch bis Weihnachten); sonst das Stickeralbum */
export async function tafelDesign(doc) {
  const t = doc?.design?.theme; if (SIDE.includes(t)) return t; if (t === 'grid') return 'hack'; if (t === 'lumi') return 'lumi';
  const fx = await palFx(+doc?.design?.pal || 0); return FX.includes(fx) ? fx : 'album';
}

/* ---------- Speichern ---------- */
export async function loadPlenum(H, lpId) {
  const r = await H.api('lp_plenum', { id: lpId });
  return { P: r.plenum_enc ? await H.K.open(H.S.priv, r.plenum_enc) : null, ch: r.ch || null };
}
export async function savePlenum(H, lpId, P) { await H.api('lp_plenum', { id: lpId, op: 'save', plenum_enc: await H.K.seal(H.S.keys.pub_key, P) }); }
export async function linkChallenge(H, lpId, chId) { await H.api('lp_plenum', { id: lpId, op: 'ch', ch: chId || 0 }); }

/** Bilder eines Lernpfads mit den Namen, die auch im Text für die KI stehen (anhang:bild1 …) */
export async function bilderOf(doc) {
  if (!doc) return [];
  try {
    const T = await PF(), o = {}, text = T.docToText(doc, ENV, o), at = text.search(/^## Anhang\s*$/m);
    const A = { ...(at >= 0 ? T.readAttachments(text.slice(at)) : {}) };
    for (const [k, v] of Object.entries(o.attachments || {})) A[String(k).toLowerCase()] = v;
    return Object.entries(A).filter(([, src]) => typeof src === 'string' && /^data:image\//.test(src)).map(([name, src]) => ({ name: String(name).toLowerCase(), label: name, src }));
  } catch (e) { return []; }
}
/** Wiederholung: Kurzfassung der letzten Lernpfad- bzw. Challenge-Einheit im Kurs (nicht der Lernpfad selbst) */
export async function vorherOf(H, cid, notTitle = '') {
  try {
    const R = await H.api('ut_class', { id: +cid }); if (!R.ukey_enc) return '';
    const U = (R.units || []).filter(u => ['lernpfad', 'challenge'].includes(u.form) && (!notTitle || plain(u.title) !== plain(notTitle))).sort((a, b) => b.started - a.started)[0];
    if (!U) return '';
    const k = (await H.K.open(H.S.priv, R.ukey_enc)).k, { doc_enc } = await H.api('ut_unit', { unit: U.id, op: 'doc' });
    return (await PF()).recapOf(await H.K.openExamDoc(k, doc_enc));
  } catch (e) { return ''; }
}

/** KI-Dialog: Vorstunde für den Rückblick (Fahrplan, Presi) aus den eigenen Lernpaketen. Vorauswahl: das Lernpaket, das zuletzt in einem Kurs
    mit gleichem Fach und gleicher Jahrgangsstufe lief (Titel der letzten Einheit = Titel des Lernpakets); an die KI gehen nur Titel, Stationen, Merksätze. */
export async function vorstundeHost(H, { notId = 0 } = {}) {
  const meta = x => typeof x.meta === 'string' ? JSON.parse(x.meta || 'null') || {} : x.meta || {};
  let L = [], C = [];
  try { L = (await H.api('lp_list')).items.map(x => ({ ...x, meta: meta(x) })).filter(x => ['lernpfad', 'challenge'].includes(x.form) && x.id !== notId && !x.meta.ki && !x.meta.leer && !x.meta.arch && !x.meta.kiNeu); } catch (e) { }
  try { C = (await H.api('ut_classes', { schuljahr: H.S.sj })).items || []; } catch (e) { }
  const pakete = L.map(x => ({ id: x.id, title: plain(x.title), fach: x.meta.fach || '', jg: +x.meta.jg || 0, upd: +x.updated || 0 }));
  const low = v => String(v || '').trim().toLowerCase(), jgOf = c => +(String(c.name || '').match(/\d{1,2}/) || [0])[0];
  return {
    pakete,
    zuletzt: async ({ fach, jg }) => { // letzte Einheit in passenden Kursen → Lernpaket mit gleichem Titel
      const K = C.filter(c => (!fach || low(c.fach) === low(fach)) && (!jg || jgOf(c) === +jg)); let best = null;
      for (const c of K.slice(0, 6)) { try { const R = await H.api('ut_class', { id: c.id });
        for (const u of (R.units || []).filter(u => ['lernpfad', 'challenge'].includes(u.form) && !u.after_id && !u.with_id)) { const p = pakete.find(x => low(x.title) === low(plain(u.title))); if (p && (!best || u.started > best.t)) best = { id: p.id, t: u.started }; } } catch (e) { } }
      return best?.id || null; },
    vorherLp: async id => { try { const { item } = await H.api('lp_get', { id }); return (await PF()).recapOf(await H.K.open(H.S.priv, item.doc_enc)); } catch (e) { return ''; } }
  };
}

/** Entwurf ohne KI: Tafel mit Ablauf aus den Stationen – Wiederholung und Ausblick ergänzt die Lehrkraft */
export function draftVorlage(doc, { min = 45, challenge = '' } = {}) {
  const st = (doc?.stations || []).filter(s => !s.hide).map(s => plain(s.title)).filter(Boolean), ch = doc?.form === 'challenge';
  const pl = ch ? 5 : min >= 60 ? 10 : min >= 40 ? 7 : 5, rest = min - pl - (ch ? 0 : 3), per = st.length ? Math.max(5, Math.round(rest / st.length)) : rest;
  return ['art: tafel', `titel: ${plain(doc?.title) || 'Unsere Stunde'}`, '---',
    '## Wo sind wir stehen geblieben?', '- …', '## Das erwartet dich heute', '- Du lernst …', '- Du kannst danach …',
    '## Ablauf', `- ${pl} | Plenum`, ...st.map((t, i) => `- ${per} | Station ${i + 1}: ${t}`), ...(ch ? [] : ['- 3 | Hefteintrag sichern']),
    ...(challenge ? ['## Schneller fertig?', `- ${challenge}`] : [])].join('\n');
}
/** Antwort der KI: nur der Inhalt des Codeblocks */
function cleanAnswer(t) {
  let s = String(t || '').replace(/\r/g, '').trim(); const m = s.match(/`{3,}[\w-]*\n([\s\S]*?)\n`{3,}/); if (m) s = m[1].trim();
  return s;
}

/* ---------- Übernahme aus dem KI-Dialog von pathfinder: Challenge für Schnellere und Präsentation ---------- */
export async function applyKiExtras(H, lpId, x, saveLp) {
  if (!lpId || !x) return;
  try {
    let chTitle = '';
    if (x.challenge) { const chId = await saveLp(H, null, x.challenge); await linkChallenge(H, lpId, chId); chTitle = plain(x.challenge.title); }
    if (x.plenum) await savePlenum(H, lpId, { v: 1, vorlage: x.plenum, state: null, min: +x.min || 45, ...(x.bilder?.length ? { bilder: x.bilder } : {}) });
    if (x.presi) await (await import('./lppresi.js')).savePresi(H, lpId, { html: x.presi, name: 'Presi (KI).html' }); // Presi für Eröffnung und Abschluss der Lernzeit
    const was = [x.presi ? 'Presi' : '', x.plenum ? 'Fahrplan' : '', chTitle ? `Challenge für Schnellere „${H.esc(chTitle)}“` : ''].filter(Boolean);
    H.toast(`✓ ${was.length > 1 ? was.slice(0, -1).join(', ') + ' und ' + was.at(-1) : was[0] || ''} angelegt`, 5000);
  } catch (er) { H.toast('⚠ Plenum: ' + H.esc(er.message), 6000); }
}

/* ---------- Präsentation öffnen: bearbeiten oder gleich präsentieren ----------
   present: gleich im Vollbild zeigen; onRelease: auf der letzten Folie „Lernpfad freigeben“ (startet die Einheit) */
/** Tafel als Vorlage für „Texte & Folien“ (Fahrplan auf den Schülergeräten) */
export function tafelVorlage(tf) {
  const L = a => (a || []).map(x => '- ' + String(x).replace(/\n/g, ' ')).join('\n');
  return `art: tafel\ntitel: ${String(tf.titel || '').replace(/\n/g, ' ')}\n---\n## Wo sind wir stehen geblieben?\n${L(tf.war)}\n## Das erwartet dich heute\n${L(tf.heute)}\n## Ablauf\n${(tf.ablauf || []).map(a => `- ${+a.m || 5} | ${String(a.t || '').replace(/\n/g, ' ')}`).join('\n')}\n${tf.ch ? `## Schneller fertig?\n- ${tf.ch}\n` : ''}`;
}
/** Fahrplan in pathfinder: die Tafel still (alles sichtbar, Uhrzeiten ab t0) in box zeigen; B = { tf, t0, kurs, fach, design } */
export async function mountBoard(box, B) {
  const html = await appHtml(), fonts = await tafelFonts();
  const A = mountApp(box, { html, state: null, maxState: 8e6, onState: () => { }, onEvent: () => { },
    onReady: () => setTimeout(() => A.task({ id: 'fahrplan', title: plain(B.tf?.titel) || 'Fahrplan', vorlage: tafelVorlage(B.tf || {}), praesentieren: true, tafel: { kurs: B.kurs || '', fach: B.fach || '', design: B.design || 'album', fonts, t0: +B.t0 || 0, still: true } }), 0) }); // erst nach „load“ an die App
  return A;
}
/** Inhalt der Tafel aus dem Stand von „Texte & Folien“ (Titel, Stichpunkte, Ablauf, Challenge, Design) */
export function tafelOf(st) { const id = st?.aufg?.plenum, d = id && st?.docs?.[id], s = d?.sl?.find(x => x.lay === 'tafel'); return s?.tf ? JSON.parse(JSON.stringify(s.tf)) : null; }
export const round5 = t => Math.round(t / 300000) * 300000;
/* t0: Startzeit des Ablaufs (auf 5 Minuten gerundet); onBoard(tf, design): Tafel geöffnet oder geändert – für den Fahrplan auf den Schülergeräten */
export function openPlenum(H, lpId, { P, doc, present = false, kurs = '', fach = '', t0 = 0, onBoard = null, onRelease = null, releaseLabel = 'Lernpfad freigeben', onClose = null } = {}) {
  const { esc, toast } = H;
  const w = document.createElement('div'); w.className = 'plenum-w' + (present ? ' pl-pres' : '');
  w.innerHTML = `<div class="pl-bar"><b>${ic('board')} Fahrplan · ${esc(plain(doc?.title) || '')}</b><span class="help">${onBoard ? 'Tafel für den Einstieg – die Kinder sehen sie jetzt auch in pathfinder (Statusleiste oben links).' : 'Tafel für den Einstieg – die Kinder sehen sie, sobald du sie in der laufenden Einheit öffnest.'}</span><span class="sp"></span>
      <button class="btn sm" data-pl="full" title="Vollbild (z. B. am Beamer)">${ic('full')} Vollbild</button><button class="btn sm pri" data-pl="show">${ic('play')} Tafel zeigen</button><button class="btn sm" data-pl="x">Schließen</button></div>
    <div class="pl-app"><p class="help" style="padding:20px">„Texte & Folien“ wird geladen …</p></div>
    ${onRelease ? `<button class="btn pri pl-rel" data-pl="rel" hidden>${ic('play')} ${esc(releaseLabel)}</button>` : ''}`;
  document.body.appendChild(w); document.body.style.overflow = 'hidden';
  if (present) { try { (w.requestFullscreen || w.webkitRequestFullscreen)?.call(w)?.catch?.(() => { }); } catch (e) { } } // nur direkt nach dem Tippen erlaubt
  let A = null, t = null, saving = Promise.resolve(), dirty = false, released = false, bT = null, bLast = '';
  const board = async () => { if (!onBoard || !P) return; const tf = tafelOf(P.state); if (!tf) return; const ds = tf.design || await tafelDesign(doc), k = JSON.stringify([tf, ds]); if (k === bLast) return; bLast = k; onBoard(tf, ds); };
  const flush = () => { clearTimeout(t); if (!dirty) return saving; dirty = false; const snap = JSON.parse(JSON.stringify(P)); saving = saving.then(() => savePlenum(H, lpId, snap)).catch(er => toast('⚠ Speichern fehlgeschlagen: ' + esc(er.message), 5000)); return saving; };
  const close = async () => {
    try { if (A) await A.flush?.(); } catch (e) { }
    await flush(); A?.destroy?.(); try { if (document.fullscreenElement) await document.exitFullscreen(); } catch (e) { }
    w.remove(); document.body.style.overflow = ''; removeEventListener('hashchange', close); onClose?.({ released });
  };
  addEventListener('hashchange', close);
  const task = async show => ({ id: 'plenum', title: plain(doc?.title) || 'Plenum', vorlage: P.vorlage || '', animiert: true, praesentieren: !!show, bilder: [...(P.bilder || []), ...(await bilderOf(doc))],
    tafel: { kurs, fach: fach || doc?.meta?.fach || '', design: await tafelDesign(doc), fonts: await tafelFonts(), ...(t0 ? { t0 } : {}) } });
  const start = async () => {
    $('.pl-bar b', w).innerHTML = `${ic('board')} Fahrplan · ${esc(plain(doc?.title) || '')}`;
    let html; try { html = await appHtml(); } catch (er) { toast('⚠ ' + esc(er.message), 6000); return close(); }
    const box = $('.pl-app', w); box.innerHTML = '';
    A = mountApp(box, { html, state: P.state || null, maxState: 8e6,
      onState: st => { P.state = st; if (P.bilder) delete P.bilder; dirty = true; clearTimeout(t); t = setTimeout(flush, 1200); clearTimeout(bT); bT = setTimeout(board, 800); },
      onEvent: n => {
        if (n === 'letzte-folie' && onRelease && !released) { const b = $('[data-pl="rel"]', w); if (b) b.hidden = false; }
        if (n === 'praesentation-zu') { if (present) close(); else w.classList.remove('pl-pres'); }
      },
      onError: m => toast('⚠ Texte & Folien: ' + esc(m), 6000),
      onReady: async () => { A.task(await task(present)); board(); } });
  };
  if (P) start();
  w.addEventListener('click', async ev => {
    const b = ev.target.closest('[data-pl]'); if (!b) return; const k = b.dataset.pl;
    if (k === 'x') return close();
    if (k === 'full') { try { if (document.fullscreenElement) await document.exitFullscreen(); else await (w.requestFullscreen || w.webkitRequestFullscreen).call(w); } catch (e) { toast('Vollbild geht in diesem Browser nicht – am iPad: Seite zum Home-Bildschirm hinzufügen.'); } return; }
    if (k === 'show') { w.classList.add('pl-pres'); A?.task(await task(true)); return; }
    if (k === 'rel' && onRelease && !released) { b.disabled = true; try { await onRelease(); released = true; b.hidden = true; toast('▶ Freigegeben', 4000); setTimeout(close, 700); } catch (er) { b.disabled = false; toast('⚠ ' + esc(er.message), 6000); } }
  });
  /** Präsentation nachreichen (geöffnet schon beim Tippen – Vollbild ist nur dann erlaubt) */
  return { close, load: (p, d, id) => { P = p; doc = d; if (id) lpId = id; start(); } };
}

/* ---------- Präsentation mit KI erzeugen: Prompt kopieren, Antwort einfügen (zum BESTEHENDEN Lernpfad) ---------- */
export async function kiDialog(H, item, doc, { onDone } = {}) {
  const { api, esc, toast, dialog, S } = H;
  let C = []; try { C = (await api('ut_classes', { schuljahr: S.sj })).items || []; } catch (e) { }
  let L = []; try { L = (await api('lp_list')).items.filter(x => x.form === 'challenge' && !x.meta?.ki && !x.meta?.leer && x.id !== item.id); } catch (e) { }
  const ch0 = item.meta?.ch || '', min0 = 45, opt = (v, t, sel) => `<option value="${esc(v)}"${String(sel) === String(v) ? ' selected' : ''}>${esc(t)}</option>`;
  const d = dialog(`${ic('board')} Plenumstafel`, `<p class="help">Die KI schreibt zu „${esc(plain(doc.title))}“ die Tafel für den Einstieg: „Wo sind wir stehen geblieben?“, „Das erwartet dich heute“ und den Ablauf im Zeitfenster. Der Lernpfad bleibt, wie er ist.</p>
    <div class="row"><label class="f">Wiederholung aus dem Kurs<select id="plK">${opt('', '– kein Kurs: Vorwissen zum Thema –', '')}${C.map(c => opt(c.id, c.name + (c.fach ? ' ' + c.fach : ''), '')).join('')}</select></label>
      <label class="f">Zeitfenster<select id="plM">${MINS.map(m => opt(m, m + ' Minuten', min0)).join('')}</select></label></div>
    <label class="f">Challenge für Schnellere<select id="plC">${opt('', '– keine –', ch0)}${L.map(x => opt(x.id, plain(x.title) || 'ohne Titel', ch0)).join('')}</select></label>
    <span class="help" id="plVh"></span>
    ${kiSteps({ copy: kiBtn('Prompt kopieren', { attrs: 'id="plCopy"' }) })}
    <textarea id="plIn" rows="7" spellcheck="false" aria-label="Antwort der KI" placeholder="art: tafel&#10;titel: …&#10;---&#10;## Wo sind wir stehen geblieben?"></textarea>
    <div class="err" id="err"></div><div class="btns"><button class="btn" data-close>Abbrechen</button><button class="btn pri" id="go" disabled>Übernehmen und öffnen</button></div>`, { wide: true });
  let vorher = '';
  $('#plK', d.el).onchange = async e => { vorher = ''; $('#plVh', d.el).textContent = e.target.value ? 'Letzte Einheit wird gelesen …' : ''; if (!e.target.value) return; vorher = await vorherOf(H, e.target.value, doc.title); $('#plVh', d.el).textContent = vorher ? `Wiederholung aus: ${vorher.split('\n')[0].slice(0, 140)}` : 'In diesem Kurs gibt es noch keine frühere Einheit – die KI nimmt das Vorwissen zum Thema.'; };
  $('#plIn', d.el).oninput = () => { $('#go', d.el).disabled = !/^\s*art\s*:/im.test(cleanAnswer($('#plIn', d.el).value)) && !/^#\s/m.test(cleanAnswer($('#plIn', d.el).value)); };
  $('#plCopy', d.el).onclick = async () => {
    const T = await PF(), chT = L.find(x => String(x.id) === $('#plC', d.el).value);
    const p = T.plenumPrompt({ text: T.docToText(doc, ENV), min: +$('#plM', d.el).value, vorher, challenge: chT ? plain(chT.title) : '', fach: doc.meta?.fach || '', klasse: doc.meta?.jg ? `Gymnasium in Bayern, Jahrgangsstufe ${doc.meta.jg}` : '' });
    await kiCopy($('#plCopy', d.el), p, { wait: 'mit der Tafel fertig ist', answer: $('#plIn', d.el) });
  };
  $('#go', d.el).onclick = async () => {
    const v = cleanAnswer($('#plIn', d.el).value); if (!v) return;
    $('#go', d.el).disabled = true;
    try {
      const want = new Set([...v.matchAll(/^\s*bild\s*:\s*anhang:\s*(\S+)/gim)].map(m => m[1].toLowerCase()));
      const B = (await bilderOf(doc)).filter(b => want.has(b.name)).map(({ name, src }) => ({ name, src }));
      const P = { v: 1, vorlage: v, state: null, min: +$('#plM', d.el).value, ...(B.length ? { bilder: B } : {}) };
      await savePlenum(H, item.id, P); await linkChallenge(H, item.id, +$('#plC', d.el).value || 0);
      d.close(); onDone?.(); openPlenum(H, item.id, { P, doc });
    } catch (er) { $('#err', d.el).textContent = er.message; $('#go', d.el).disabled = false; }
  };
}

/* ---------- Knopf „Fahrplan“ an der Kachel unter „Lernpakete“ ---------- */
export async function tileMenu(H, x, { onChange } = {}) {
  const { api, esc, toast, dialog, S, K } = H;
  let doc, R; try { const { item } = await api('lp_get', { id: x.id }); doc = await K.open(S.priv, item.doc_enc); R = await loadPlenum(H, x.id); } catch (er) { return toast('⚠ ' + esc(er.message)); }
  const ch = doc.form === 'challenge';
  if (!R.P && ch) { const P = { v: 1, vorlage: draftVorlage(doc), state: null, min: 30 }; await savePlenum(H, x.id, P); onChange?.(); return openPlenum(H, x.id, { P, doc }); }
  let L = []; try { L = (await api('lp_list')).items.filter(y => y.form === 'challenge' && !y.meta?.ki && !y.meta?.leer && y.id !== x.id); } catch (e) { }
  const chT = L.find(y => y.id === R.ch);
  const d = dialog(`${ic('board')} Fahrplan · ${esc(plain(doc.title))}`, R.P ? `<p class="help">Tafel für den Einstieg in die Stunde. Im Kurs öffnest du sie an der laufenden Einheit mit „Fahrplan“; die Uhrzeiten rechnet sie dann ab dem Öffnen aus. Ab diesem Moment sehen die Kinder sie auch in pathfinder (Statusleiste oben links) und bekommen sie am Ende als erste Seite ihrer Mappe.</p>
      <div class="btns" style="justify-content:flex-start"><button class="btn pri" data-m="show">${ic('play')} Vorschau</button><button class="btn" data-m="edit">${ic('edit')} Bearbeiten</button>${ch ? '' : `<button class="btn" data-m="ki">${ic('refresh')} Neu mit KI …</button>`}</div>
      ${ch ? '' : `<label class="f">Challenge für Schnellere<select id="mC"><option value="">– keine –</option>${L.map(y => `<option value="${y.id}"${y.id === R.ch ? ' selected' : ''}>${esc(plain(y.title) || 'ohne Titel')}</option>`).join('')}</select><span class="help">Sie erscheint bei jedem Kind, sobald es den Lernpfad abgegeben hat.</span></label>`}
      <div class="btns"><button class="btn ghost danger" data-m="del">Tafel entfernen</button><span class="sp"></span><button class="btn" data-close>Schließen</button></div>`
    : `<p class="help">Zu diesem Lernpfad gibt es noch keine Plenumstafel.</p>
      <div class="btns" style="justify-content:flex-start;flex-wrap:wrap"><button class="btn pri" data-m="ki">${ic('bolt')} Mit KI erzeugen …</button><button class="btn" data-m="draft">${ic('edit')} Entwurf aus den Stationen</button></div>
      <p class="help">Mit KI: passend zum Lernpfad, mit Wiederholung aus deinem Kurs und Ablauf. Der Entwurf enthält Thema und Ablauf aus den Stationen – Wiederholung und Ausblick ergänzt du selbst.</p>
      <div class="btns"><button class="btn" data-close>Schließen</button></div>`);
  const mC = $('#mC', d.el); if (mC) mC.onchange = async () => { try { await linkChallenge(H, x.id, +mC.value || 0); toast('✓ Gespeichert'); onChange?.(); } catch (er) { toast('⚠ ' + esc(er.message)); } };
  d.el.addEventListener('click', async ev => {
    const b = ev.target.closest('[data-m]'); if (!b) return; const m = b.dataset.m;
    if (m === 'show') { d.close(); return openPlenum(H, x.id, { P: R.P, doc, present: true }); }
    if (m === 'edit') { d.close(); return openPlenum(H, x.id, { P: R.P, doc }); }
    if (m === 'ki') { if (R.P && !confirm('Die bisherige Tafel wird durch die neue ersetzt. Weiter?')) return; d.close(); return kiDialog(H, x, doc, { onDone: onChange }); }
    if (m === 'draft') { const P = { v: 1, vorlage: draftVorlage(doc, { challenge: chT ? plain(chT.title) : '' }), state: null, min: 45 }; await savePlenum(H, x.id, P); d.close(); onChange?.(); return openPlenum(H, x.id, { P, doc }); }
    if (m === 'del' && confirm('Plenumstafel entfernen?')) { await api('lp_plenum', { id: x.id, op: 'del' }); d.close(); toast('Tafel entfernt'); onChange?.(); }
  });
}
