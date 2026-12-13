// probe – Inhalt einer Ergebnisseite (Bericht R): gemeinsam für die Ergebnisseite der Kinder (result.js) und die Ergebnisblätter der Lehrkraft (run.js)
import { codeAnswerHtml } from './hl.js';
import { annViewHtml, solutionHtml } from './handview.js';

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = x => String(Math.round((+x || 0) * 100) / 100).replace('.', ',');
const fmtDate = d => d ? new Date(d + 'T12:00:00').toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' }) : '';

/** actions: HTML der Knopfzeile (nur Ergebnisseite); comments: Kommentarfelder je Aufgabe (nur Ergebnisseite) */
export function reportHtml(R, { actions = '', comments = false } = {}) {
  const x = R.exam;
  return `    <div class="res-head"><div><div class="help">${esc(x.fach)} · ${esc(x.klasse)} · ${esc(x.art)} · ${esc(fmtDate(x.datum))}</div><h1>${esc(x.titel || 'Prüfung')}</h1><p><b>${esc(R.name)}</b></p></div>
      <div class="res-note${R.wert === 'nicht' ? ' fikt' : ''}"><b>${R.wert === 'nicht' ? `(${esc(R.note)})` : esc(R.note)}</b><span>${R.wert === 'nicht' ? 'fiktive Leistung' : R.skala === 'punkte' ? 'Notenpunkte' : 'Note'}</span></div></div>
    <p><b>${fmt(R.punkte)} von ${fmt(R.max)} Punkten</b> (${Math.round(R.pct)} %)</p>
    ${R.wert === 'nicht' ? `<div class="fb wert"><b>Nicht gewertet:</b> Diese Prüfung zählt für dich nicht. Deine fiktive Leistung wäre ${R.skala === 'punkte' ? `${esc(R.note)} Notenpunkte` : `die Note ${esc(R.note)}`}.</div>` : ''}
    ${R.wert === 'taeusch' ? '<div class="fb wert bad"><b>Täuschungsversuch</b> – die Prüfung wird mit der schlechtesten Note bewertet.</div>' : ''}
    ${R.gfb ? `<div class="fb gfb"><b>Gesamtfeedback</b><div>${esc(R.gfb).replace(/\n/g, '<br>')}</div></div>` : ''}
    ${actions}
    ${R.items.map((t, i) => `<section class="task"><h3><span>Aufgabe ${i + 1}: ${esc(t.title)}</span><span>${t.dropped ? 'nicht gewertet' : `${fmt(t.pts)} / ${fmt(t.max)} P.`}</span></h3>
      ${t.answer ? `<div class="ans">Deine Antwort: ${esc(t.answer)}</div>` : ''}${t.parts.map(p => `<div class="part ${p.ok ? 'ok' : 'no'}">${esc(p.label)}${/[?:.!]$/.test(p.label) ? '' : ':'} <b>${esc(p.given || '–')}</b>${p.ok || !p.expected ? '' : ` <span class="exp">richtig: ${esc(p.expected)}</span>`}</div>`).join('')}
      ${t.hand ? ((annViewHtml(t.img, t.ann, 'add') || '<div class="ans">– kein Foto abgegeben –</div>') + solutionHtml(t.solution)) : t.text != null ? (t.code && t.text ? codeAnswerHtml(t.text, t.app || 'jpad') : `<div class="ans">${esc(t.text || '– keine Antwort –')}</div>`) : ''}
      ${t.rubric?.length ? `<div class="help">Erwartet: ${t.rubric.map(r => `${esc(r.t)} (${fmt(r.p)} P.)`).join(' · ')}</div>` : ''}
      ${t.feedback ? `<div class="fb"><b>Rückmeldung:</b> ${esc(t.feedback)}</div>` : ''}
      ${comments ? `<div class="cm no-print" data-i="${i}"><details><summary class="help">Frage oder Anmerkung zu dieser Aufgabe</summary><textarea placeholder="Was möchtest du deiner Lehrkraft zu dieser Aufgabe sagen?"></textarea><div class="btns" style="margin-top:6px"><button class="btn sm" data-send>Senden</button><span class="st"></span></div></details></div>` : ''}
    </section>`).join('')}`;
}
