// Prüfungen eines Kurses als Zeitstrahl (gleiche Kacheln in der Übersicht „Prüfungen“ und auf der Kursseite) und die Liste „Jetzt dran“.
import { ic } from './icons.js';
import { archivable, glassesHtml } from './archiv.js';
import { respChip } from './resp.js';

const isoD = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const today = () => isoD(new Date());
export const daysTo = d => Math.round((new Date(d + 'T12:00:00') - new Date(today() + 'T12:00:00')) / 864e5);
const MON = ['Jan', 'Feb', 'März', 'Apr', 'Mai', 'Juni', 'Juli', 'Aug', 'Sep', 'Okt', 'Nov', 'Dez'];
const dm = d => `${d.slice(8, 10)}.${d.slice(5, 7)}.`;
/** Zustand einer Prüfung: [Farbe, Schildchen] */
export function exState(e) {
  if (e.status === 'offen') return ['run', `läuft${e.teilnehmer ? ` · ${e.teilnehmer} dabei` : ''}`];
  if (e.status === 'geschlossen') return ['run', 'angehalten'];
  if (e.status === 'beendet') return ['todo', 'auswerten'];
  if (e.status === 'veroeffentlicht') return ['pub', 'veröffentlicht'];
  const d = daysTo(e.datum), when = d === 0 ? 'heute' : d === 1 ? 'morgen' : d > 1 && d <= 14 ? `in ${d} Tagen` : '', w = when ? when + ' · ' : '';
  return !e.has_draft ? ['warn', w + 'Inhalt fehlt'] : e.fertig ? ['ready', w + 'startklar'] : ['draft', w + 'Entwurf'];
}
/** Was als Nächstes zu tun ist (Knopf) */
export const exTodo = e => e.status === 'offen' || e.status === 'geschlossen' ? 'Zur Prüfung' : e.status === 'beendet' ? 'Auswerten' : e.status === 'veroeffentlicht' ? 'Ergebnisse' : !e.has_draft ? 'Inhalt bauen' : e.fertig ? 'Öffnen' : 'Fertigstellen';
const emenu = (H, e) => `<div class="ev-more e-more"><button type="button" class="btn sm ghost" data-emore="${e.id}" aria-haspopup="menu" aria-expanded="false" aria-label="Aktionen für „${H.esc(e.titel || 'Prüfung')}“" title="Aktionen">${ic('dots')}</button><div class="ev-menu" role="menu" hidden>${e.has_draft ? `<button type="button" role="menuitem" data-tdup="${e.id}" title="Dieselbe Prüfung für einen anderen Kurs oder Tag – gleiche Aufgaben und Lösungen (ohne Abgaben und Bewertungen)">${ic('copy')} Duplizieren</button>` : ''}${e.has_draft && !e.nach_of ? `<button type="button" role="menuitem" data-tnach="${e.id}" title="Neue, gleichwertige Aufgaben zu denselben Themen für alle, die gefehlt haben – gekoppelt an diese Prüfung">${ic('link')} Nachholprüfung bauen</button>` : ''}<button type="button" role="menuitem" class="danger" data-tdel="${e.id}">${ic('trash')} Löschen</button></div></div>`;
const archChip = e => !archivable(e) ? '' : e.archived_ok ? '<span class="chip">archiviert</span>' : e.archived ? '<span class="chip" title="Seit dem Archivieren geändert – beim nächsten Archivieren kommt die neue Fassung ins Archiv">seit Archiv geändert</span>' : '';
const tile = (H, e) => { const { esc, fmtPts } = H, [st, lab] = exState(e), info = e.status === 'entwurf' ? (e.has_draft ? `${e.aufgaben} Aufgaben · ${fmtPts(e.punkte)} P.` : '') : e.teilnehmer ? `${e.teilnehmer} Teilnehmer` : e.erwartet ? `${e.erwartet} erwartet` : '';
  return `<a class="tile et et-${st}${e.nach_of ? ' tnach' : ''}" href="#/p/${e.id}"><span class="et-pill">${esc(lab)}</span><span class="t">${esc(e.titel || 'ohne Titel')}</span>
      <span class="m">${esc(e.art)}${e.dauer ? ` · ${e.dauer} min` : ''}${e.nach_of ? ' · <b class="tnk">Nachholprüfung</b>' : ''}</span>${info ? `<span class="m">${info}</span>` : ''}
      <span class="s">${archChip(e)}${e.resp ? glassesHtml(e.resp) + respChip(e.resp) : ''}<span class="sp"></span>${emenu(H, e)}</span></a>`; };
/** Waagerechte Reihe wie ein Zeitstrahl: links die Vergangenheit, rechts heute, Kommendes und ＋ (Konto-Menü „Neueste links“: umgekehrt).
    Gleichmäßige Abstände, nicht maßstabsgetreu. cid = Kurs (mit ＋), sonst ohne */
export function exStrip(H, list, cid = 0) {
    const ids = new Set(list.map(x => x.id)), kids = x => list.filter(y => y.nach_of === x.id), T = today();
    const R = !H.S.user.prefs?.zeit_links, top = list.filter(x => !(x.nach_of && ids.has(x.nach_of))).sort((a, b) => (R ? -1 : 1) * (b.datum.localeCompare(a.datum) || b.id - a.id));
    const C = []; let mon = null, tod = false, first = true; const col = (a, b, cls = '') => C.push(`<div class="es-t ${cls}">${a}</div><div class="es-l ${cls}">${b}</div>`);
    const add = cid ? `<button type="button" class="tile et et-add" data-cx="${cid}" title="Neue Prüfung in diesem Kurs">${ic('plus')}<span> Prüfung</span></button>` : '';
    if (!list.length) return `<div class="es-empty">${add}<p class="help">Noch keine Prüfung in diesem Kurs.</p></div>`;
    if (cid && !R) col(add, '', 'es-add');
    if (top.some(x => x.datum === T)) tod = true; // Prüfung heute: ihr Punkt trägt „heute“, kein eigener Strich
    const todayCol = () => { col('<i class="es-now" aria-hidden="true"></i>', '<span class="es-nowl">heute</span>', 'es-today'); tod = true; };
    for (const x of top) {
      if (!tod && (R ? x.datum > T : x.datum < T)) todayCol();
      const m = x.datum.slice(0, 7);
      if (m !== mon) { const [y, mm] = m.split('-'); col('', `<span class="es-ml">${MON[+mm - 1]}${mm === '01' || first ? ' ' + y.slice(2) : ''}</span>`, 'es-mon'); mon = m; first = false; }
      const k = kids(x), [st] = exState(x);
      col(k.length ? `<div class="tgrp">${tile(H, x)}${k.map(y => `<span class="tlink" title="gekoppelt: Nachholprüfung" aria-hidden="true">${ic('link')}</span>${tile(H, y)}`).join('')}</div>` : tile(H, x),
        `<i class="es-dot et-${st}" aria-hidden="true"></i><span class="es-d${x.datum === T ? ' es-nowl' : ''}">${x.datum === T ? 'heute' : dm(x.datum)}</span>`);
    }
    if (!tod) todayCol();
    if (cid && R) col(add, '', 'es-add');
    return `<div class="es-wrap${R ? ' es-r' : ''}"><div class="es" aria-label="${R ? 'Prüfungen, älteste zuerst – rechts die neueste' : 'Prüfungen, neueste zuerst'}">${C.join('')}</div></div>`;
}
/** nach dem Einsetzen (bzw. wenn die Reihe sichtbar wird): ganz nach rechts, wo heute, Kommendes und ＋ stehen */
export const stripEnd = root => root.querySelectorAll('.es-wrap.es-r').forEach(w => { if (w.clientWidth) w.scrollLeft = w.scrollWidth; });
/** Klicks in der Reihe: ＋ Prüfung, Menü ⋯ mit Duplizieren, Nachholprüfung, Löschen. true = erledigt */
export function exClose(root, keep) { root.querySelectorAll('.e-more .ev-menu:not([hidden])').forEach(m => { if (m !== keep) { m.hidden = true; m.previousElementSibling?.setAttribute('aria-expanded', 'false'); } }); }
export async function exClick(H, root, ev, { list, neu, redo, CL = null }) {
  const em = ev.target.closest('[data-emore]'); // „⋯“ einer Prüfung (liegt im Link der Kachel: nicht navigieren)
  if (em) { ev.preventDefault(); ev.stopPropagation(); const m = em.nextElementSibling, o = m.hidden; exClose(root, m); m.hidden = !o; em.setAttribute('aria-expanded', String(o)); if (o) m.querySelector('[role=menuitem]')?.focus(); return true; }
  if (ev.target.closest('.e-more .ev-menu') && !ev.target.closest('[role=menuitem]')) { ev.preventDefault(); return true; }
  exClose(root);
  const cx = ev.target.closest('[data-cx]'); if (cx) { ev.stopPropagation(); await neu(+cx.dataset.cx); return true; }
  const b = ev.target.closest('[data-tdup],[data-tnach],[data-tdel]'); if (!b) return false;
  ev.preventDefault(); ev.stopPropagation();
  const e = list.find(x => x.id === +(b.dataset.tdup || b.dataset.tnach || b.dataset.tdel)); if (!e) return true;
  if (b.dataset.tdup) H.duplicateExam(e, CL); else if (b.dataset.tnach) H.nachholExam(e); else if (await H.deleteExam(e)) redo(e);
  return true;
}
/** „Jetzt dran“ über alle Kurse: läuft › auswerten (älteste zuerst) › steht an (nach Datum, 4 Wochen; auch ein verpasster Termin der letzten 14 Tage) */
export function dranList(L) {
  const run = L.filter(e => e.status === 'offen' || e.status === 'geschlossen'), todo = L.filter(e => e.status === 'beendet').sort((a, b) => a.datum.localeCompare(b.datum));
  const soon = L.filter(e => e.status === 'entwurf' && daysTo(e.datum) >= -14 && daysTo(e.datum) <= 28).sort((a, b) => a.datum.localeCompare(b.datum) || a.id - b.id);
  return [...run, ...todo, ...soon];
}
export const dranRow = (H, e, kurs) => { const { esc } = H, [st, lab] = exState(e), d = daysTo(e.datum), late = e.status === 'entwurf' && d < 0;
  const sub = [`${e.art} ${e.status === 'entwurf' && d > 0 ? 'am' : 'vom'} ${dm(e.datum)}`, late ? 'Termin vorbei' : e.status === 'beendet' ? `${e.teilnehmer} ${e.teilnehmer === 1 ? 'Abgabe' : 'Abgaben'}` : lab].filter(Boolean).join(' · ');
  return `<li><a class="ex-dr" href="#/p/${e.id}"><i class="ex-dot et-${late ? 'warn' : st}" aria-hidden="true"></i><span class="ex-dt"><b>${esc(kurs)} · ${esc(e.titel || 'ohne Titel')}</b><span class="help">${esc(sub)}</span></span><span class="btn sm${['run', 'todo'].includes(st) ? ' pri' : ''}">${exTodo(e)}</span></a></li>`; };
/** Punkte je Prüfung für die kompakte Kurszeile */
export const exDots = list => `<span class="ex-dots" aria-hidden="true">${list.slice().sort((a, b) => a.datum.localeCompare(b.datum)).slice(-12).map(e => `<i class="ex-dot et-${exState(e)[0]}"></i>`).join('')}</span>`;
export const exSum = list => { const g = list.filter(e => e.status !== 'entwurf').length, p = list.length - g; return list.length ? [g ? `${g} geschrieben` : '', p ? `${p} geplant` : ''].filter(Boolean).join(' · ') : 'noch keine Prüfung'; };
