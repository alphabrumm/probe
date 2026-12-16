// probe – Inhalt einer Ergebnisseite (Bericht R): gemeinsam für die Ergebnisseite der Kinder (result.js) und die Ergebnisblätter der Lehrkraft (run.js)
import { codeAnswerHtml } from './hl.js';
import { annViewHtml, solText, mathTx, renderMath, ansTx } from './handview.js';
import { tex2mml } from '../vendor/pathfinder/core/pftex.js';

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = x => String(Math.round((+x || 0) * 100) / 100).replace('.', ',');
const fmtDate = d => d ? new Date(d + 'T12:00:00').toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' }) : '';
const rm = s => renderMath(String(s ?? '')); // Text mit $…$ (escaped)
const ptsAb = (max, v) => Math.ceil(max * v / 100 * 2) / 2;

/** Notenschlüssel der Prüfung (Grenzen in Prozent; Noten 1–6 bzw. Notenpunkte 0–15), die eigene Note hervorgehoben */
function keyHtml(R) {
  const K = R.gkey; if (!Array.isArray(K) || !K.length || !R.max) return '';
  const pts = R.skala === 'punkte', own = String(R.note);
  // Zeilen von der besten zur schlechtesten: [Note, ab Prozent oder null (= darunter)]
  const rows = pts ? [...K.map((v, i) => [String(i + 1), v]).reverse(), ['0', null]] : [...K.map((v, i) => [String(5 - i), v]).reverse(), ['6', null]];
  const lo = rows[rows.length - 2][1];
  return `<details class="gk"${pts ? '' : ' open'}><summary><b>Notenschlüssel</b> <span class="help">${fmt(R.max)} Punkte erreichbar</span></summary>
    <div class="gk-t${pts ? ' np' : ''}">${rows.map(([n, v]) => `<div class="gk-c${n === own ? ' me' : ''}"${n === own ? ' aria-current="true"' : ''}><b>${pts ? n + ' NP' : 'Note ' + n}</b><span>${v == null ? `unter ${fmt(ptsAb(R.max, lo))} P.` : `ab ${fmt(ptsAb(R.max, v))} P.`}</span><small>${v == null ? `unter ${lo} %` : `ab ${v} %`}</small></div>`).join('')}</div></details>`;
}
/** eine automatisch bewertete Teilantwort: Frage/Teil, deine Antwort, bei Fehlern die richtige */
const partHtml = p => `<div class="pr ${p.ok ? 'ok' : 'no'}"><span class="pr-i" aria-label="${p.ok ? 'richtig' : 'falsch'}">${p.ok ? '✓' : '✗'}</span><div class="pr-b">
    ${p.label && p.label !== 'Antwort' ? `<div class="pr-q">${rm(p.label)}</div>` : ''}
    <div class="pr-r"><span class="pr-k">Deine Antwort</span><span class="pr-v">${p.given ? rm(p.given) : '<i>keine</i>'}</span></div>
    ${!p.ok && p.expected ? `<div class="pr-r sol"><span class="pr-k">Richtig</span><span class="pr-v">${rm(p.expected)}</span></div>` : ''}</div></div>`;
/** Lückentext: Text mit deinen Einträgen in den Lücken (richtig grün, falsch durchgestrichen mit Lösung) */
function gapHtml(t) {
  const P = t.parts || [];
  const gp = x => { const p = P[+x]; if (!p) return '<span class="gp">…</span>';
    return p.ok ? `<span class="gp ok" title="richtig">${ansTx(p.given)}</span>` : `<span class="gp no"><s title="deine Antwort">${p.given ? ansTx(p.given) : '___'}</s> <b title="richtig">${ansTx(p.expected)}</b></span>`; };
  const txt = s => s.split(/\u0001(\d+)\u0002/).map((x, k) => k % 2 ? gp(x) : renderMath(x)).join('');
  // Formeln mit Lücken ($\frac{⟦0⟧}{v}$): als Formel zeichnen, die Lücken darin mit deinen Einträgen
  const body = String(t.gtext).split(/(\$[^$\n]*\u0001\d+\u0002[^$\n]*\$)/).map((x, k) => k % 2
    ? `<span class="pf-tex">${tex2mml(x.slice(1, -1).replace(/\u0001(\d+)\u0002/g, '[[G$1G]]')).replace(/<mtext class="pf-tgap">\[\[\$G(\d+)G\$\]\]<\/mtext>/g, (m, n) => `<mtext>${gp(n)}</mtext>`)}</span>`
    : txt(x)).join('');
  return `<div class="t-blk"><div class="t-lab">Dein Lückentext</div><div class="gap-t">${body}</div><p class="help gap-l"><span class="gp ok">richtig</span> <span class="gp no"><s>falsch</s> <b>Lösung</b></span></p></div>`;
}
/** Bild beschriften: das Bild mit deinen Einträgen in den Feldern (richtig grün, falsch durchgestrichen mit Lösung) */
function labHtml(t) {
  const P = t.parts || [], Z = t.lab?.z || [], src = String(t.lab?.img || '');
  if (!/^data:image\/|^https:\/\//.test(src) || src.includes('"')) return '';
  const gp = i => { const p = P[i]; if (!p) return '<span class="gp">…</span>'; return p.ok ? `<span class="gp ok">${ansTx(p.given)}</span>` : `<span class="gp no"><s>${p.given ? ansTx(p.given) : '___'}</s> <b>${ansTx(p.expected)}</b></span>`; };
  const ln = Z.map(z => z.px != null ? `<line x1="${+z.x}" y1="${+z.y}" x2="${+z.px}" y2="${+z.py}" vector-effect="non-scaling-stroke"/>` : '').join('');
  return `<div class="t-blk"><div class="t-lab">Dein Bild</div><div class="r-lab"><img src="${src}" alt=""><svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">${ln}</svg>${Z.map((z, i) => `${z.px != null ? `<i class="r-lab-pt" style="left:${+z.px}%;top:${+z.py}%"></i>` : ''}<div class="r-lab-z" style="left:${+z.x}%;top:${+z.y}%"><b>${i + 1}</b>${gp(i)}</div>`).join('')}</div><p class="help gap-l"><span class="gp ok">richtig</span> <span class="gp no"><s>falsch</s> <b>Lösung</b></span></p></div>`;
}
const blk = (lab, html, cls = '') => `<div class="t-blk${cls ? ' ' + cls : ''}"><div class="t-lab">${lab}</div>${html}</div>`;

function taskHtml(t, i, comments) {
  const pc = t.dropped || !t.max ? null : t.pts / t.max, lvl = pc == null ? '' : pc >= 0.999 ? 'full' : pc >= 0.5 ? 'mid' : 'low';
  const own = t.hand ? (annViewHtml(t.img, t.ann, 'add') || '<div class="ans none">kein Foto abgegeben</div>')
    : t.text != null ? (t.code && t.text ? codeAnswerHtml(t.text, t.app || 'jpad') : `<div class="ans${t.text ? '' : ' none'}">${t.text ? esc(t.text) : 'keine Antwort'}</div>`) : '';
  const sol = t.solution ? (t.code ? codeAnswerHtml(t.solution, t.app || 'jpad') : `<div class="sol-b">${renderMath(solText(t.solution))}</div>`) : '';
  return `<section class="task">
    <header class="t-h"><span class="t-nr">${i + 1}</span><h3>${esc(t.title)}</h3><span class="t-p ${lvl}">${t.dropped ? 'nicht gewertet' : `${fmt(t.pts)} / ${fmt(t.max)} P.`}</span></header>
    ${pc != null ? `<div class="t-bar ${lvl}" aria-hidden="true"><i style="width:${Math.round(pc * 100)}%"></i></div>` : ''}
    ${t.lab ? labHtml(t) || `<div class="t-parts">${(t.parts || []).map(partHtml).join('')}</div>` : t.gtext ? gapHtml(t) : t.parts?.length ? `<div class="t-parts">${t.parts.map(partHtml).join('')}</div>` : ''}
    ${t.answer ? blk('Deine Reihenfolge', `<div class="ans">${esc(t.answer)}</div>`) : ''}
    ${own ? blk(t.hand ? 'Deine Lösung' : 'Deine Antwort', own) : ''}
    ${sol ? blk('Musterlösung', sol, 'sol') : ''}
    ${t.rubric?.length ? blk('Erwartungshorizont', `<ul class="rub">${t.rubric.map(r => `<li><span>${mathTx(r.t)}</span><b>${fmt(r.p)} P.</b></li>`).join('')}</ul>`) : ''}
    ${t.feedback ? `<div class="fb"><b>Rückmeldung deiner Lehrkraft</b><div>${esc(t.feedback).replace(/\n/g, '<br>')}</div></div>` : ''}
    ${comments ? `<div class="cm no-print" data-i="${i}"><details><summary class="help">Frage oder Anmerkung zu dieser Aufgabe</summary><textarea placeholder="Was möchtest du deiner Lehrkraft zu dieser Aufgabe sagen?"></textarea><div class="btns" style="margin-top:6px"><button class="btn sm" data-send>Senden</button><span class="st"></span></div></details></div>` : ''}
  </section>`;
}

/** actions: HTML der Knopfzeile (nur Ergebnisseite); comments: Kommentarfelder je Aufgabe (nur Ergebnisseite) */
export function reportHtml(R, { actions = '', comments = false } = {}) {
  const x = R.exam;
  return `    <div class="res-head"><div><div class="help">${esc(x.fach)} · ${esc(x.klasse)} · ${esc(x.art)} · ${esc(fmtDate(x.datum))}</div><h1>${esc(x.titel || 'Prüfung')}</h1><p><b>${esc(R.name)}</b></p></div>
      <div class="res-note${R.wert === 'nicht' ? ' fikt' : ''}"><b>${R.wert === 'nicht' ? `(${esc(R.note)})` : esc(R.note)}</b><span>${R.wert === 'nicht' ? 'fiktive Leistung' : R.skala === 'punkte' ? 'Notenpunkte' : 'Note'}</span></div></div>
    <p><b>${fmt(R.punkte)} von ${fmt(R.max)} Punkten</b> (${Math.round(R.pct)} %)</p>
    ${R.wert === 'nicht' ? `<div class="fb wert"><b>Nicht gewertet:</b> Diese Prüfung zählt für dich nicht. Deine fiktive Leistung wäre ${R.skala === 'punkte' ? `${esc(R.note)} Notenpunkte` : `die Note ${esc(R.note)}`}.</div>` : ''}
    ${R.wert === 'taeusch' ? '<div class="fb wert bad"><b>Täuschungsversuch</b> – die Prüfung wird mit der schlechtesten Note bewertet.</div>' : ''}
    ${keyHtml(R)}
    ${R.gfb ? `<div class="fb gfb"><b>Gesamtfeedback</b><div>${esc(R.gfb).replace(/\n/g, '<br>')}</div></div>` : ''}
    ${actions}
    ${R.items.map((t, i) => taskHtml(t, i, comments)).join('')}`;
}
