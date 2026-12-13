// probe – Prüfungsplan am Lernplan (SOL): gemeinsam für probe (Lehrkräfte der Klasse) und pathfinder (alle Kinder lesen,
// Terminbeauftragte schreiben). Einträge { d: 'JJJJ-MM-TT', f: Fach, a: Art, t: Stoff/Notiz } sind mit dem Klassenschlüssel des Lernplans
// verschlüsselt; digitale Prüfungen aus probe (Schulaufgabe, Kurzarbeit, angesagter Test) kommen vom Server dazu („aus probe“).
// Warnungen (an einem Tag / in einer Woche zu viele Schulaufgaben, zu kurzfristig angekündigt) sperren nichts.

export const ARTS = ['Schulaufgabe', 'Kurzarbeit', 'angesagter Test', 'Test', 'Referat', 'Abgabe', 'Sonstiges'];
const ANNOUNCE = new Set(['Schulaufgabe', 'Kurzarbeit', 'angesagter Test']);
const FAECHER = ['Deutsch', 'Mathematik', 'Englisch', 'Französisch', 'Latein', 'Spanisch', 'Physik', 'Chemie', 'Biologie', 'Informatik', 'Geschichte', 'Geographie', 'Wirtschaft und Recht', 'Politik und Gesellschaft', 'Kunst', 'Musik', 'Sport', 'Religion', 'Ethik', 'NuT'];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const WD = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];
const D = s => new Date(s + 'T12:00:00');
const iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export const today = () => iso(new Date());
const monday = s => { const d = D(s); d.setDate(d.getDate() - (d.getDay() + 6) % 7); return iso(d); };
const kw = s => { const d = D(s); d.setDate(d.getDate() + 3 - (d.getDay() + 6) % 7); const y = new Date(d.getFullYear(), 0, 4); return 1 + Math.round(((d - y) / 864e5 - 3 + (y.getDay() + 6) % 7) / 7); };
const days = (a, b) => Math.round((D(b) - D(a)) / 864e5);
const fmtD = s => { const d = D(s); return `${WD[d.getDay()]} ${d.getDate()}.${d.getMonth() + 1}.`; };
const WARN = '<svg class="pp-ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3 2 21h20L12 3z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><path d="M12 10v5M12 18v.5" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';

/** Einträge entschlüsseln (Cache je id:updated) und mit den digitalen Prüfungen zusammenführen */
const CACHE = new Map();
export async function decrypt(K, k, entries = [], exams = []) {
  const out = [];
  for (const e of entries) { const key = e.id + ':' + e.updated; let x = CACHE.get(key);
    if (!x) { try { x = await K.openExamDoc(k, e.data_enc); } catch (er) { continue; } CACHE.set(key, x); }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(x.d || '')) continue;
    out.push({ id: e.id, d: x.d, f: String(x.f || ''), a: ARTS.includes(x.a) ? x.a : 'Sonstiges', t: String(x.t || ''), src: 'plan', by_sid: e.by_sid, by_user: e.by_user }); }
  for (const x of exams) if (/^\d{4}-\d{2}-\d{2}$/.test(x.d || '')) out.push({ id: 'p' + x.id, d: x.d, f: x.f || '', a: x.a, t: '', src: 'probe' });
  return out.sort((a, b) => a.d.localeCompare(b.d) || a.f.localeCompare(b.f, 'de'));
}
export const seal = (K, k, x) => K.sealExamDoc(k, { d: x.d, f: x.f, a: x.a, t: x.t });

/** Warnungen für einen (neuen oder geänderten) Eintrag */
export function warnings(list, c, rules = { tag: 1, woche: 2 }, now = today()) {
  const W = []; if (!c.d) return W; const others = list.filter(x => x.id !== c.id), big = x => x.a === 'Schulaufgabe';
  if (big(c)) { const t = others.filter(x => big(x) && x.d === c.d).length + 1, w = others.filter(x => big(x) && monday(x.d) === monday(c.d)).length + 1;
    if (t > rules.tag) W.push(`An diesem Tag wären es ${t} Schulaufgaben – erlaubt ist ${rules.tag === 1 ? 'eine' : 'höchstens ' + rules.tag}.`);
    if (w > rules.woche) W.push(`In dieser Woche wären es ${w} Schulaufgaben – die Schule erlaubt höchstens ${rules.woche}.`); }
  if (ANNOUNCE.has(c.a) && c.isNew && days(now, c.d) >= 0 && days(now, c.d) < 7) W.push(`${c.a === 'Schulaufgabe' ? 'Schulaufgaben' : 'Kurzarbeiten und angesagte Tests'} werden spätestens eine Woche vorher angekündigt.`);
  if (c.d < now) W.push('Das Datum liegt in der Vergangenheit.');
  const wd = D(c.d).getDay(); if (wd === 0 || wd === 6) W.push('Das ist ein Wochenende.');
  const same = others.filter(x => x.d === c.d && ANNOUNCE.has(x.a)); if (same.length && !big(c)) W.push('Am selben Tag steht schon: ' + same.map(x => `${x.f} (${x.a})`).join(', ') + '.');
  return W;
}

/** Plan als HTML: kommende Wochen (KW), vergangene eingeklappt */
export function planHtml(list, { edit = false, rules = { tag: 1, woche: 2 }, now = today(), weeks = 0, who = null } = {}) {
  const up = list.filter(x => x.d >= now), past = list.filter(x => x.d < now && days(x.d, now) <= 30).reverse();
  const groups = new Map(); for (const x of up) { const m = monday(x.d); if (weeks && days(monday(now), m) > weeks * 7) continue; if (!groups.has(m)) groups.set(m, []); groups.get(m).push(x); }
  const row = x => `<li class="pp-it${x.a === 'Schulaufgabe' ? ' pp-big' : ''}"><span class="pp-d">${fmtD(x.d)}</span><span class="pp-a">${esc(x.a)}</span><b class="pp-f">${esc(x.f || '–')}</b>
    ${x.src === 'probe' ? '<span class="pp-src" title="digitale Prüfung in probe – ändern nur über die Prüfung">aus probe</span>' : ''}${who && x.src === 'plan' ? `<span class="pp-who" title="zuletzt eingetragen von">${esc(who(x))}</span>` : ''}
    ${edit && x.src === 'plan' ? `<button type="button" class="pp-ed" data-ppedit="${x.id}" aria-label="Termin ändern">ändern</button>` : ''}${x.t ? `<span class="pp-t">${esc(x.t)}</span>` : ''}</li>`;
  let h = '';
  for (const [m, L] of groups) { const n = L.filter(x => x.a === 'Schulaufgabe').length, end = D(m); end.setDate(end.getDate() + 4);
    const perDay = new Map(); L.filter(x => x.a === 'Schulaufgabe').forEach(x => perDay.set(x.d, (perDay.get(x.d) || 0) + 1));
    const warn = n > rules.woche || [...perDay.values()].some(v => v > rules.tag);
    h += `<div class="pp-wk"><h4>KW ${kw(m)} <span>${D(m).getDate()}.${D(m).getMonth() + 1}.–${end.getDate()}.${end.getMonth() + 1}.</span>${n ? ` <span class="pp-n${warn ? ' warn' : ''}">${warn ? WARN : ''}${n} Schulaufgabe${n > 1 ? 'n' : ''}</span>` : ''}</h4><ul>${L.map(row).join('')}</ul></div>`; }
  if (!h) h = '<p class="pp-empty">Keine Termine in nächster Zeit.</p>';
  if (past.length) h += `<details class="pp-past"><summary>Vergangene Termine (${past.length})</summary><ul>${past.map(row).join('')}</ul></details>`;
  return `<div class="pp">${h}</div>`;
}

/** Eintragen bzw. ändern (eigenes Fenster, funktioniert in probe und in pathfinder): onSave(x) / onDelete() → Promise */
export function editDialog({ entry = null, list = [], rules, onSave, onDelete }) {
  injectCss();
  const x = entry ? { ...entry } : { d: '', f: '', a: 'Schulaufgabe', t: '' }, fs = [...new Set([...list.map(y => y.f).filter(Boolean), ...FAECHER])];
  const bd = document.createElement('div'); bd.className = 'pp-bd';
  bd.innerHTML = `<form class="pp-dlg" role="dialog" aria-label="Termin"><h3>${entry ? 'Termin ändern' : 'Neuer Termin'}</h3>
    <label>Datum<input type="date" name="d" required value="${esc(x.d)}"></label>
    <label>Fach<input name="f" list="pp-fl" required maxlength="40" value="${esc(x.f)}" autocomplete="off"><datalist id="pp-fl">${fs.map(f => `<option value="${esc(f)}">`).join('')}</datalist></label>
    <label>Art<select name="a">${ARTS.map(a => `<option${a === x.a ? ' selected' : ''}>${a}</option>`).join('')}</select></label>
    <label>Stoff oder Notiz <small>(optional)</small><textarea name="t" rows="2" maxlength="300">${esc(x.t)}</textarea></label>
    <div class="pp-warn" aria-live="polite"></div><p class="pp-err"></p>
    <div class="pp-btns">${entry ? '<button type="button" class="pp-del">Löschen</button>' : ''}<span style="flex:1"></span><button type="button" class="pp-x">Abbrechen</button><button type="submit" class="pp-ok">Speichern</button></div></form>`;
  document.body.appendChild(bd); const f = bd.querySelector('form'), val = () => ({ ...x, d: f.d.value, f: f.f.value.trim(), a: f.a.value, t: f.t.value.trim(), isNew: !entry || entry.d !== f.d.value });
  const upd = () => { const W = warnings(list, val(), rules); bd.querySelector('.pp-warn').innerHTML = W.map(w => `<p>${WARN}${esc(w)}</p>`).join(''); };
  f.addEventListener('input', upd); upd(); setTimeout(() => f.d.focus(), 30);
  const close = () => bd.remove(), busy = on => bd.querySelectorAll('button').forEach(b => { b.disabled = on; });
  bd.querySelector('.pp-x').onclick = close; bd.addEventListener('click', e => { if (e.target === bd) close(); });
  f.onsubmit = async e => { e.preventDefault(); const v = val(); if (!v.d || !v.f) return; busy(true);
    try { await onSave(v); close(); } catch (er) { bd.querySelector('.pp-err').textContent = er.message; busy(false); } };
  const del = bd.querySelector('.pp-del'); if (del) del.onclick = async () => { if (!confirm(`Termin ${entry.f} (${entry.a}) am ${fmtD(entry.d)} löschen?`)) return; busy(true);
    try { await onDelete(); close(); } catch (er) { bd.querySelector('.pp-err').textContent = er.message; busy(false); } };
}

let CSS = false;
export function injectCss() {
  if (CSS) return; CSS = true; const st = document.createElement('style');
  st.textContent = `.pp-wk{margin:10px 0}.pp-wk h4{margin:0 0 4px;font-size:14px;display:flex;gap:8px;align-items:center;flex-wrap:wrap}.pp-wk h4>span{font-weight:400;opacity:.7}
  .pp ul{list-style:none;margin:0;padding:0}.pp-it{display:flex;flex-wrap:wrap;gap:4px 10px;align-items:baseline;padding:7px 10px;border-radius:10px;background:rgba(127,127,127,.09);margin:4px 0}
  .pp-it.pp-big{box-shadow:inset 4px 0 0 #d9480f}.pp-d{min-width:72px;font-variant-numeric:tabular-nums}.pp-a{font-size:12px;font-weight:700;padding:1px 8px;border-radius:999px;background:rgba(127,127,127,.18)}
  .pp-it.pp-big .pp-a{background:#d9480f;color:#fff}.pp-t{flex-basis:100%;font-size:13px;opacity:.8;padding-left:82px}.pp-src,.pp-who{font-size:11px;opacity:.7;border:1px solid currentColor;border-radius:999px;padding:0 6px}
  .pp-ed{margin-left:auto;min-height:36px;padding:0 12px;border-radius:10px;border:1px solid rgba(127,127,127,.4);background:transparent;color:inherit;font:inherit;font-size:13px;cursor:pointer}
  .pp-n{font-size:12px;font-weight:700;opacity:1!important}.pp-n.warn{color:#c2410c}.pp-ic{width:15px;height:15px;vertical-align:-2px;margin-right:3px}.pp-empty{opacity:.7;margin:6px 0}
  .pp-past{margin-top:8px}.pp-past summary{cursor:pointer;min-height:32px;opacity:.8}
  .pp-bd{position:fixed;inset:0;z-index:3000;background:rgba(10,14,24,.45);display:flex;align-items:center;justify-content:center;padding:14px}
  .pp-dlg{background:#fff;color:#18203a;border-radius:16px;box-shadow:0 12px 40px rgba(0,0,0,.35);padding:18px;width:min(460px,100%);display:flex;flex-direction:column;gap:10px;font:15px/1.4 system-ui,sans-serif}
  .pp-dlg h3{margin:0 0 4px}.pp-dlg label{display:flex;flex-direction:column;gap:4px;font-weight:600}.pp-dlg small{font-weight:400;opacity:.7}
  .pp-dlg input,.pp-dlg select,.pp-dlg textarea{font:inherit;min-height:44px;padding:6px 10px;border-radius:10px;border:1.5px solid #cfd5e3;background:#fff;color:inherit}
  .pp-warn p{margin:0 0 4px;color:#9a3412;font-size:14px}.pp-err{color:#b91c1c;margin:0;min-height:0}.pp-btns{display:flex;gap:8px}
  .pp-btns button{min-height:44px;padding:0 16px;border-radius:12px;border:1.5px solid #cfd5e3;background:#eef0f7;color:#18203a;font:600 15px system-ui,sans-serif;cursor:pointer}
  .pp-btns .pp-ok{background:#2b46b5;border-color:#2b46b5;color:#fff}.pp-btns .pp-del{color:#b91c1c}`;
  document.head.appendChild(st);
}
