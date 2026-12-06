/* probe · Plenum: Präsentation für den Einstieg in die Stunde zum Lernpfad (Wiederholung, „Was erwartet dich heute?“,
   Zeitplan, kurze Einführung) – bearbeitet und gezeigt in der probe-App „Texte & Folien“, nur für die Lehrkraft.
   Gespeichert am Lernpfad (lpaths.plenum_enc), verschlüsselt mit dem Schlüssel der Lehrkraft: { v: 1, vorlage, state, min, bilder? }.
   vorlage = Text im Vorlagen-Format der App (von der KI oder als Entwurf aus den Stationen), state = Stand der App, bilder = Bilder aus
   dem Lernpfad, die die Vorlage nennt („Bild: anhang:name“) – die App übernimmt sie beim ersten Öffnen, danach fallen sie weg. */
import { mountApp } from '../vendor/pathfinder/core/pfpapp.js';
import { ic } from './icons.js';

const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const PF = () => import('../vendor/pathfinder/core/pftext.js');
const ENV = { palettes: [], plugins: [], figures: {} };
const MINS = [20, 30, 45, 60, 90];
const plain = h => { const d = document.createElement('div'); d.innerHTML = h || ''; return (d.textContent || '').trim(); };
let APP_HTML = null;
const appHtml = async () => APP_HTML || (APP_HTML = await fetch('apps/textefolien.html', { cache: 'no-cache' }).then(r => { if (!r.ok) throw new Error('Die App „Texte & Folien“ lässt sich nicht laden.'); return r.text(); }));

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

/** Entwurf ohne KI: Titel, „Was erwartet dich heute?“, Zeitplan und „Los geht's!“ aus den Stationen */
export function draftVorlage(doc, { min = 45, challenge = '' } = {}) {
  const st = (doc?.stations || []).map(s => plain(s.title)).filter(Boolean), ch = doc?.form === 'challenge';
  const pl = min >= 60 ? 8 : min >= 40 ? 6 : 4, per = st.length ? Math.max(5, Math.floor((min - pl - 3) / st.length)) : 0;
  const L = ['art: präsentation', `titel: ${plain(doc?.title) || 'Unsere Stunde'}`, 'design: klar', 'animation: ja', '---',
    `# ${plain(doc?.title) || 'Unsere Stunde'} [titel]`, plain(doc?.kicker) || '', 'Notiz: Begrüßung',
    '## Das hatten wir letztes Mal [text]', '- …', 'Notiz: Kurz wiederholen, was die Klasse schon kann.',
    '## Was erwartet dich heute? [text]', ...(st.length ? st.map(t => `- ${t}`) : ['- …']), 'Notiz: Ziele der Stunde nennen.',
    '## Unser Zeitplan [text]', `- Plenum – ca. ${pl} min`, ...st.map((t, i) => `- Station ${i + 1}: ${t} – ${per} min`), ...(ch ? [] : ['- Hefteintrag sichern – 3 min']),
    ...(challenge ? [`- Schneller fertig? Dann weiter mit der Challenge „${challenge}“.`] : []), 'Notiz: Zeitplan an die Tafel?',
    "## Los geht's! [text]", `- Öffne ${ch ? 'die Challenge' : 'den Lernpfad'} auf deinem iPad`, '- Arbeite in deinem Tempo', 'Notiz: Fragen klären, dann freigeben.'];
  return L.filter(x => x !== '').join('\n');
}
/** Antwort der KI: nur der Inhalt des Codeblocks */
function cleanAnswer(t) {
  let s = String(t || '').replace(/\r/g, '').trim(); const m = s.match(/`{3,}[\w-]*\n([\s\S]*?)\n`{3,}/); if (m) s = m[1].trim();
  return s;
}

/* ---------- Übernahme aus dem KI-Dialog von PathFinder: Challenge für Schnellere und Präsentation ---------- */
export async function applyKiExtras(H, lpId, x, saveLp) {
  if (!lpId || !x) return;
  try {
    let chTitle = '';
    if (x.challenge) { const chId = await saveLp(H, null, x.challenge); await linkChallenge(H, lpId, chId); chTitle = plain(x.challenge.title); }
    if (x.plenum) await savePlenum(H, lpId, { v: 1, vorlage: x.plenum, state: null, min: +x.min || 45, ...(x.bilder?.length ? { bilder: x.bilder } : {}) });
    H.toast(`✓ ${x.plenum ? 'Präsentation fürs Plenum' : ''}${x.plenum && chTitle ? ' und ' : ''}${chTitle ? `Challenge für Schnellere „${H.esc(chTitle)}“` : ''} angelegt`, 5000);
  } catch (er) { H.toast('⚠ Plenum: ' + H.esc(er.message), 6000); }
}

/* ---------- Präsentation öffnen: bearbeiten oder gleich präsentieren ----------
   present: gleich im Vollbild zeigen; onRelease: auf der letzten Folie „Lernpfad freigeben“ (startet die Einheit) */
export function openPlenum(H, lpId, { P, doc, present = false, onRelease = null, releaseLabel = 'Lernpfad freigeben', onClose = null } = {}) {
  const { esc, toast } = H;
  const w = document.createElement('div'); w.className = 'plenum-w' + (present ? ' pl-pres' : '');
  w.innerHTML = `<div class="pl-bar"><b>${ic('board')} Plenum · ${esc(plain(doc?.title) || 'Präsentation')}</b><span class="help">Präsentation für den Einstieg – nur für dich, die Schüler bekommen sie nicht.</span><span class="sp"></span>
      <button class="btn sm" data-pl="full" title="Vollbild (z. B. am Beamer)">${ic('full')} Vollbild</button><button class="btn sm pri" data-pl="show">${ic('play')} Präsentieren</button><button class="btn sm" data-pl="x">Schließen</button></div>
    <div class="pl-app"><p class="help" style="padding:20px">„Texte & Folien“ wird geladen …</p></div>
    ${onRelease ? `<button class="btn pri pl-rel" data-pl="rel" hidden>${ic('play')} ${esc(releaseLabel)}</button>` : ''}`;
  document.body.appendChild(w); document.body.style.overflow = 'hidden';
  if (present) { try { (w.requestFullscreen || w.webkitRequestFullscreen)?.call(w)?.catch?.(() => { }); } catch (e) { } } // nur direkt nach dem Tippen erlaubt
  let A = null, t = null, saving = Promise.resolve(), dirty = false, released = false;
  const flush = () => { clearTimeout(t); if (!dirty) return saving; dirty = false; const snap = JSON.parse(JSON.stringify(P)); saving = saving.then(() => savePlenum(H, lpId, snap)).catch(er => toast('⚠ Speichern fehlgeschlagen: ' + esc(er.message), 5000)); return saving; };
  const close = async () => {
    try { if (A) await A.flush?.(); } catch (e) { }
    await flush(); A?.destroy?.(); try { if (document.fullscreenElement) await document.exitFullscreen(); } catch (e) { }
    w.remove(); document.body.style.overflow = ''; removeEventListener('hashchange', close); onClose?.({ released });
  };
  addEventListener('hashchange', close);
  const task = async show => ({ id: 'plenum', title: plain(doc?.title) || 'Plenum', vorlage: P.vorlage || '', animiert: true, praesentieren: !!show, bilder: [...(P.bilder || []), ...(await bilderOf(doc))] });
  const start = async () => {
    $('.pl-bar b', w).innerHTML = `${ic('board')} Plenum · ${esc(plain(doc?.title) || 'Präsentation')}`;
    let html; try { html = await appHtml(); } catch (er) { toast('⚠ ' + esc(er.message), 6000); return close(); }
    const box = $('.pl-app', w); box.innerHTML = '';
    A = mountApp(box, { html, state: P.state || null, maxState: 8e6,
      onState: st => { P.state = st; if (P.bilder) delete P.bilder; dirty = true; clearTimeout(t); t = setTimeout(flush, 1200); },
      onEvent: n => {
        if (n === 'letzte-folie' && onRelease && !released) { const b = $('[data-pl="rel"]', w); if (b) b.hidden = false; }
        if (n === 'praesentation-zu') { if (present) close(); else w.classList.remove('pl-pres'); }
      },
      onError: m => toast('⚠ Texte & Folien: ' + esc(m), 6000),
      onReady: async () => A.task(await task(present)) });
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
  const d = dialog(`${ic('board')} Präsentation fürs Plenum`, `<p class="help">Die KI schreibt zu „${esc(plain(doc.title))}“ eine kurze Präsentation für den Einstieg: Wiederholung, „Was erwartet dich heute?“, Zeitplan, kurze Einführung. Der Lernpfad bleibt, wie er ist.</p>
    <div class="row"><label class="f">Wiederholung aus dem Kurs<select id="plK">${opt('', '– kein Kurs: Vorwissen zum Thema –', '')}${C.map(c => opt(c.id, c.name + (c.fach ? ' ' + c.fach : ''), '')).join('')}</select></label>
      <label class="f">Zeitfenster<select id="plM">${MINS.map(m => opt(m, m + ' Minuten', min0)).join('')}</select></label></div>
    <label class="f">Challenge für Schnellere<select id="plC">${opt('', '– keine –', ch0)}${L.map(x => opt(x.id, plain(x.title) || 'ohne Titel', ch0)).join('')}</select></label>
    <span class="help" id="plVh"></span>
    <div class="btns"><button class="btn" id="plCopy">${ic('copy')} Prompt kopieren</button></div>
    <label class="f">Antwort der KI hier einfügen<textarea id="plIn" rows="7" spellcheck="false" placeholder="art: präsentation&#10;titel: …&#10;---&#10;# …"></textarea></label>
    <div class="err" id="err"></div><div class="btns"><button class="btn" data-close>Abbrechen</button><button class="btn pri" id="go" disabled>Übernehmen und öffnen</button></div>`, { wide: true });
  let vorher = '';
  $('#plK', d.el).onchange = async e => { vorher = ''; $('#plVh', d.el).textContent = e.target.value ? 'Letzte Einheit wird gelesen …' : ''; if (!e.target.value) return; vorher = await vorherOf(H, e.target.value, doc.title); $('#plVh', d.el).textContent = vorher ? `Wiederholung aus: ${vorher.split('\n')[0].slice(0, 140)}` : 'In diesem Kurs gibt es noch keine frühere Einheit – die KI nimmt das Vorwissen zum Thema.'; };
  $('#plIn', d.el).oninput = () => { $('#go', d.el).disabled = !/^\s*art\s*:/im.test(cleanAnswer($('#plIn', d.el).value)) && !/^#\s/m.test(cleanAnswer($('#plIn', d.el).value)); };
  $('#plCopy', d.el).onclick = async () => {
    const T = await PF(), chT = L.find(x => String(x.id) === $('#plC', d.el).value);
    const p = T.plenumPrompt({ text: T.docToText(doc, ENV), min: +$('#plM', d.el).value, vorher, challenge: chT ? plain(chT.title) : '', fach: doc.meta?.fach || '', klasse: doc.meta?.jg ? `Gymnasium in Bayern, Jahrgangsstufe ${doc.meta.jg}` : '' });
    try { await navigator.clipboard.writeText(p); toast('✓ Prompt kopiert – in deiner KI einfügen, die Antwort hier unten einsetzen', 5000); }
    catch (e) { const ta = $('#plIn', d.el); ta.value = p; ta.focus(); ta.select(); toast('Markiert – jetzt kopieren (⌘C), danach das Feld leeren und die Antwort einfügen', 6000); }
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

/* ---------- Knopf „Plenum“ an der Kachel unter „Lernpfade“ ---------- */
export async function tileMenu(H, x, { onChange } = {}) {
  const { api, esc, toast, dialog, S, K } = H;
  let doc, R; try { const { item } = await api('lp_get', { id: x.id }); doc = await K.open(S.priv, item.doc_enc); R = await loadPlenum(H, x.id); } catch (er) { return toast('⚠ ' + esc(er.message)); }
  const ch = doc.form === 'challenge';
  if (!R.P && ch) { const P = { v: 1, vorlage: draftVorlage(doc), state: null, min: 30 }; await savePlenum(H, x.id, P); onChange?.(); return openPlenum(H, x.id, { P, doc }); }
  let L = []; try { L = (await api('lp_list')).items.filter(y => y.form === 'challenge' && !y.meta?.ki && !y.meta?.leer && y.id !== x.id); } catch (e) { }
  const chT = L.find(y => y.id === R.ch);
  const d = dialog(`${ic('board')} Plenum · ${esc(plain(doc.title))}`, R.P ? `<p class="help">Präsentation für den Einstieg in die Stunde – nur für dich. In einem Kurs startest du sie mit „▶ Unterricht starten“ und gibst auf der letzten Folie den Lernpfad frei.</p>
      <div class="btns" style="justify-content:flex-start"><button class="btn pri" data-m="show">${ic('play')} Präsentieren</button><button class="btn" data-m="edit">${ic('edit')} Bearbeiten</button>${ch ? '' : `<button class="btn" data-m="ki">${ic('refresh')} Neu mit KI …</button>`}</div>
      ${ch ? '' : `<label class="f">Challenge für Schnellere<select id="mC"><option value="">– keine –</option>${L.map(y => `<option value="${y.id}"${y.id === R.ch ? ' selected' : ''}>${esc(plain(y.title) || 'ohne Titel')}</option>`).join('')}</select><span class="help">Sie erscheint bei jedem Kind, sobald es den Lernpfad abgegeben hat.</span></label>`}
      <div class="btns"><button class="btn ghost danger" data-m="del">Präsentation entfernen</button><span class="sp"></span><button class="btn" data-close>Schließen</button></div>`
    : `<p class="help">Zu diesem Lernpfad gibt es noch keine Präsentation fürs Plenum.</p>
      <div class="btns" style="justify-content:flex-start;flex-wrap:wrap"><button class="btn pri" data-m="ki">${ic('bolt')} Mit KI erzeugen …</button><button class="btn" data-m="draft">${ic('edit')} Entwurf aus den Stationen</button></div>
      <p class="help">Mit KI: passend zum Lernpfad, mit Wiederholung aus deinem Kurs, Zeitplan und Einführung. Der Entwurf enthält Titel, Ziele und Zeitplan – den Rest ergänzt du selbst.</p>
      <div class="btns"><button class="btn" data-close>Schließen</button></div>`);
  const mC = $('#mC', d.el); if (mC) mC.onchange = async () => { try { await linkChallenge(H, x.id, +mC.value || 0); toast('✓ Gespeichert'); onChange?.(); } catch (er) { toast('⚠ ' + esc(er.message)); } };
  d.el.addEventListener('click', async ev => {
    const b = ev.target.closest('[data-m]'); if (!b) return; const m = b.dataset.m;
    if (m === 'show') { d.close(); return openPlenum(H, x.id, { P: R.P, doc, present: true }); }
    if (m === 'edit') { d.close(); return openPlenum(H, x.id, { P: R.P, doc }); }
    if (m === 'ki') { if (R.P && !confirm('Die bisherige Präsentation wird durch die neue ersetzt. Weiter?')) return; d.close(); return kiDialog(H, x, doc, { onDone: onChange }); }
    if (m === 'draft') { const P = { v: 1, vorlage: draftVorlage(doc, { challenge: chT ? plain(chT.title) : '' }), state: null, min: 45 }; await savePlenum(H, x.id, P); d.close(); onChange?.(); return openPlenum(H, x.id, { P, doc }); }
    if (m === 'del' && confirm('Präsentation fürs Plenum entfernen?')) { await api('lp_plenum', { id: x.id, op: 'del' }); d.close(); toast('Präsentation entfernt'); onChange?.(); }
  });
}
