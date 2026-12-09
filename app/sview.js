// probe – Prüfung aus Schülersicht ansehen
//   vor dem Start: s.html?vorschau=1 im neuen Tab – die fertige Schülerfassung kommt per postMessage aus diesem Tab, nichts geht an den Server
//   während die Prüfung läuft: zusätzlich als Testschüler mitschreiben (persönlicher Link; Testschüler werden automatisch „nicht gewertet“)
import { ic } from './icons.js';
import { personalLink } from './pqr.js';

/** Vorschau öffnen – window.open muss direkt im Klick passieren (sonst blockt der Browser den neuen Tab) */
export async function studentPreview(H, e, w = null) {
  w = w || window.open('s.html?vorschau=1', '_blank');
  if (!w) { H.toast('Der neue Tab wurde blockiert – bitte Pop-ups für probe erlauben.', 6000); return; }
  let msg = null;
  const onMsg = ev => { if (ev.source === w && ev.data?.type === 'probe-vorschau' && ev.data.ready && msg) w.postMessage(msg, location.origin); };
  addEventListener('message', onMsg); setTimeout(() => removeEventListener('message', onMsg), 15 * 60 * 1000);
  try {
    const r = await H.api('exam_student', { id: e.id });
    const doc = await H.K.openExamDoc(await H.examKey(e), r.student_enc);
    msg = { type: 'probe-vorschau', doc, dauer: +e.dauer || 0, titel: e.titel || `${e.fach} · ${e.art}` };
    w.postMessage(msg, location.origin);
  } catch (er) { removeEventListener('message', onMsg); try { w.close(); } catch (x) { } H.toast('⚠ ' + H.esc(er.message), 6000); }
}

const nk = r => `${r.n}|${r.v}`.toLowerCase().replace(/\s+/g, ' ').trim();
/** Testschüler der Prüfung: Einträge der Namensliste, die im Kurs als Testschüler markiert sind */
async function testsOf(H, e) {
  if (!e.class_id || !e.roster?.length) return [];
  let CR = []; try { CR = ((await (await import('./klassen.js')).loadClass(H, e.class_id)).roster || []).filter(r => r.test); } catch (er) { return []; }
  const sids = new Set(CR.map(r => r.sid).filter(Boolean)), names = new Set(CR.map(nk));
  return e.roster.filter(r => (r.sid && sids.has(r.sid)) || names.has(nk(r)));
}

/** Knopf „Schülersicht“: vor dem Start gleich die Vorschau; läuft die Prüfung, Auswahl Testschüler oder Vorschau */
export async function studentView(H, e) {
  const running = ['offen', 'geschlossen'].includes(e.status);
  if (!running) return studentPreview(H, e);
  const T = await testsOf(H, e), { esc } = H;
  let k = ''; try { k = await H.examKey(e); } catch (er) { }
  const shared = new URL('s.html', location.href).href.replace(/[?#].*$/, '') + '?c=' + e.code + (k ? '#k=' + k : '');
  const d = H.dialog('Schülersicht', `<p>Die Prüfung läuft. Du kannst als <b>Testschüler</b> echt mitschreiben – er erscheint im Live-Dashboard und in der Auswertung, zählt aber als „nicht gewertet“ –
      oder dir nur die <b>Vorschau</b> ansehen, ohne Teilnahme.</p>
    ${T.length ? `<div class="sv-list">${T.map((r, i) => `<button class="btn yel" data-sv="${i}">${ic('play')} Als ${esc(r.v)} ${esc(r.n)} mitschreiben</button>`).join('')}</div>`
      : '<p class="help">In der Namensliste dieser Prüfung steht kein Testschüler. Einen legst du im Kurs an (Namensliste → Testschüler); er kommt mit der nächsten Prüfung des Kurses in die Namensliste.</p>'}
    <div class="btns"><button class="btn" data-close>Abbrechen</button><button class="btn" id="svPrev">${ic('play')} Nur Vorschau</button></div>`);
  d.el.addEventListener('click', ev => {
    const b = ev.target.closest('[data-sv]'); if (!b) return;
    const r = T[+b.dataset.sv];
    // persönlicher Link (mit Token) meldet direkt als diese Person an; ohne persönlichen QR-Code: gemeinsamer Link, Name selbst eintippen
    window.open(r.t ? personalLink(e.code, r, k) : shared, '_blank'); d.close();
    if (!r.t) H.toast(`Melde dich im neuen Tab mit „${esc(r.v)} ${esc(r.n)}“ an${e.pin_on ? ' (PIN steht im Live-Dashboard)' : ''}.`, 7000);
  });
  $('#svPrev', d.el).onclick = () => { const w = window.open('s.html?vorschau=1', '_blank'); d.close(); studentPreview(H, e, w); };
}
const $ = (s, r = document) => r.querySelector(s);
