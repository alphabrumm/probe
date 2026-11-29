// probe – Modul „Klassen“: Klassen (8a, mit Namensliste), darin die Fachklassen der Lehrkraft (8a Physik, 8a Mathe) und Kurse ohne Klasse (Q11 Physik).
// Prüfungen und Unterrichtseinheiten gehören zu einer Fachklasse bzw. einem Kurs, Coachings zur ganzen Klasse.
// Namenslisten sind mit dem Schlüssel der Lehrkraft verschlüsselt; Fachklassen übernehmen die Liste ihrer Klasse ganz („alle“) oder eine Auswahl.
import { keepSids, loadClass } from './klassen.js';

const $ = (s, r = document) => r.querySelector(s);
const nkey = r => `${r.n}|${r.v}`.toLowerCase().replace(/\s+/g, ' ').trim();
const sortK = (a, b) => String(a).localeCompare(String(b), 'de', { numeric: true });
const KURZ = { Schulaufgabe: 'SA', Kurzarbeit: 'KA', AKL: 'AKL', 'Übungsprüfung': 'Üb' };
const ST = { entwurf: ['Entwurf', ''], offen: ['läuft', 'good'], geschlossen: ['geschlossen', 'warn'], beendet: ['Auswertung', 'warn'], veroeffentlicht: ['✓', 'good'] };
/** „8a“, „10 c“ – sonst ein Kurs (wie intern/db.php klassenname) */
export const isKlasse = n => /^\s*\d{1,2}\s*[a-zäöü]{1,3}\s*$/i.test(String(n || ''));
const short = d => d ? new Date(d + 'T12:00').toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit' }) : '';
const plural = (n, s, p) => `${n} ${n === 1 ? s : p}`;

/* ---------- Übersicht ---------- */
export async function viewKlassen(H) {
  const { S, api, main, esc } = H;
  main.innerHTML = '<p class="help">lädt …</p>';
  let O, C; try { C = await api('catalog'); if (!S.sj) S.sj = C.schuljahr; O = await api('cl_overview', { schuljahr: S.sj }); } catch (er) { main.innerHTML = `<p class="err">${esc(er.message)}</p>`; return; }
  if (await mergeOld(H, O)) O = await api('cl_overview', { schuljahr: S.sj }); // bisherige Klassen: Namenslisten der Fachklassen zur Klasse zusammenführen
  const P = S.user.prefs || {}, onP = P.pruefungen !== false, onU = !!P.unterricht, onC = P.coaching !== false;
  const cls = O.classes, byId = new Map(cls.map(c => [c.id, c]));
  const K = cls.filter(c => c.kind === 'klasse').sort((a, b) => sortK(a.name, b.name));
  const kids = id => cls.filter(c => c.kind === 'fach' && c.parent_id === id).sort((a, b) => sortK(a.fach, b.fach));
  const kurse = cls.filter(c => c.kind === 'fach' && !c.parent_id).sort((a, b) => sortK(a.name, b.name) || sortK(a.fach, b.fach));
  const ex = id => O.exams.filter(e => e.class_id === id), un = id => O.units.filter(u => u.class_id === id);
  // Coachings gehören zur Klasse: über die gewählte Klasse (Fachklasse → ihre Klasse), sonst über den Namen
  const norm = s => String(s || '').toLowerCase().replace(/\s+/g, '');
  const coOf = new Map(), loose = [];
  for (const co of O.coachings) {
    let c = co.class_id && byId.get(co.class_id); if (c?.parent_id) c = byId.get(c.parent_id);
    if (!c) c = K.find(k => norm(k.name) === norm(co.klasse)) || kurse.find(k => norm(k.name) === norm(co.klasse));
    if (c) (coOf.get(c.id) || coOf.set(c.id, []).get(c.id)).push(co); else loose.push(co);
  }
  const coHtml = id => onC ? (coOf.get(id) || []).map(co => `<a class="chip kl-co" href="#/c/${co.id}" title="Coaching öffnen">🦉 ${esc(co.titel || 'Coaching')}</a>`).join('') : '';
  const exChip = e => `<a class="chip ${ST[e.status]?.[1] || ''}" href="#/p/${e.id}" title="${esc(`${e.art} vom ${H.fmtDate(e.datum)}${e.titel ? ' – ' + e.titel : ''}`)}">${esc(KURZ[e.art] || e.art)} ${esc(short(e.datum))}${e.status !== 'veroeffentlicht' ? ' · ' + esc(ST[e.status]?.[0] || e.status) : ' ✓'}</a>`;
  const unChip = (u, cid) => `<a class="chip${u.status === 'laeuft' ? ' good' : ''}" href="#/uk/${cid}" title="${u.status === 'laeuft' ? 'läuft' : 'beendet'}">${u.status === 'laeuft' ? '▶ ' : ''}${esc(u.title || 'Lernpfad')}</a>`;
  const fach = (c, kurs) => {
    const E = ex(c.id), U = un(c.id), Ur = U.filter(u => u.status === 'laeuft'), Ue = U.length - Ur.length;
    const names = kurs ? plural(c.roster_n, 'Schüler:in', 'Schüler:innen') : c.roster_mode === 'alle' ? `alle ${c.roster_n}` : `Auswahl: ${c.roster_n}`;
    return `<div class="kl-f"><div class="kl-fh"><b>${esc(kurs ? `${c.name}${c.fach ? ' · ' + c.fach : ''}` : c.fach || 'ohne Fach')}</b><span class="help">${esc(names)}</span><span class="sp"></span><button class="btn sm ghost" data-fed="${c.id}" title="Fach, Namen, Gewichtung">✎</button></div>
      ${onP ? `<div class="kl-line"><span class="kl-lab">Prüfungen</span>${E.map(exChip).join('')}<button class="btn sm ghost" data-fx="${c.id}">＋ Prüfung</button>${E.length ? `<a class="btn sm ghost" href="#/k/${c.id}">📊 Noten</a>` : ''}</div>` : ''}
      ${onU ? `<div class="kl-line"><span class="kl-lab">Unterricht</span>${Ur.map(u => unChip(u, c.id)).join('')}${Ue ? `<span class="help">${plural(Ue, 'Einheit beendet', 'Einheiten beendet')}</span>` : ''}<span class="help">${c.paired} gekoppelt</span><a class="btn sm ghost" href="#/uk/${c.id}">${Ur.length ? 'Live ansehen' : '＋ Lernpfad starten'}</a></div>` : ''}
    </div>`;
  };
  const row = k => { const F = kids(k.id); return `<section class="card kl-row">
    <div class="bar kl-head"><h3>${esc(k.name)}</h3><span class="help">${k.has_roster && k.roster_n ? plural(k.roster_n, 'Schüler:in', 'Schüler:innen') : '⚠ noch keine Namensliste'}</span>${coHtml(k.id)}<span class="sp"></span>
      <button class="btn sm" data-ked="${k.id}">✎ Namensliste</button><button class="btn sm" data-kf="${k.id}">＋ Fach</button>${onC && !(coOf.get(k.id) || []).length ? `<button class="btn sm ghost" data-kco="${k.id}">🦉 ＋ Coaching</button>` : ''}</div>
    ${F.length ? `<div class="kl-fs">${F.map(c => fach(c)).join('')}</div>` : `<p class="help" style="margin:4px 0 0">Noch kein Fach – über „＋ Fach“ legst du die Fachklasse an, in der du die ${esc(k.name)} unterrichtest.</p>`}
  </section>`; };
  main.innerHTML = `<h1>Klassen</h1><p class="sub">Schuljahr ${esc(S.sj)} · deine Klassen mit ihren Fachklassen, Kurse ohne Klasse – Prüfungen, Unterricht und Coaching auf einen Blick <span class="c-lock">🔒 Namen nur für dich lesbar</span></p>
    <div class="bar"><select id="sj" style="width:auto">${(C.schuljahre || [S.sj]).map(s => `<option${s === S.sj ? ' selected' : ''}>${esc(s)}</option>`).join('')}</select><span class="sp"></span><button class="btn pri" id="neuk">＋ Neue Klasse oder Kurs</button></div>
    ${K.length || kurse.length || loose.length ? `
      ${K.length ? `<h2>Meine Klassen &amp; Fachklassen</h2>${K.map(row).join('')}` : ''}
      ${kurse.length ? `<h2>Kurse</h2><section class="card kl-row"><div class="kl-fs">${kurse.map(c => `${fach(c, true)}${coHtml(c.id) ? `<div class="kl-line">${coHtml(c.id)}</div>` : ''}`).join('')}</div></section>` : ''}
      ${onC && loose.length ? `<h2>Coachings ohne Klasse</h2><div class="kl-line">${loose.map(co => `<a class="chip kl-co" href="#/c/${co.id}">🦉 ${esc(co.klasse)} · ${esc(co.titel || 'Coaching')}</a>`).join('')}</div>` : ''}`
    : `<div class="empty"><h2>Noch keine Klasse in ${esc(S.sj)}</h2><p>Lege zuerst deine Klassen an: die Klasse mit Namensliste (z. B. 8a) und die Fächer, in denen du sie unterrichtest – oder einen Kurs (z. B. Q11 Physik). Danach planst du für sie Prüfungen, Unterricht und Coachings.</p><button class="btn pri" id="neuk2">＋ Erste Klasse anlegen</button></div>`}`;
  const again = () => viewKlassen(H);
  $('#sj').onchange = e => { S.sj = e.target.value; again(); };
  $('#neuk').onclick = () => classForm(H, null, { onSaved: again });
  $('#neuk2') && ($('#neuk2').onclick = () => classForm(H, null, { onSaved: again }));
  main.onclick = async ev => {
    const t = ev.target.closest('[data-ked],[data-kf],[data-fed],[data-fx],[data-kco]'); if (!t) return;
    try {
      if (t.dataset.ked) return classForm(H, await loadClass(H, +t.dataset.ked), { onSaved: again });
      if (t.dataset.fed) return classForm(H, await loadClass(H, +t.dataset.fed), { onSaved: again });
      if (t.dataset.kf) return addFach(H, byId.get(+t.dataset.kf), kids(+t.dataset.kf), again);
      if (t.dataset.fx) { const D = await loadClass(H, +t.dataset.fx); return H.examForm(null, { ...D.c, roster: D.roster }); }
      if (t.dataset.kco) { const { coachingForm } = await import('./coaching.js'); return coachingForm(H, null, +t.dataset.kco); }
    } catch (er) { H.toast('⚠ ' + esc(er.message)); }
  };
}

/** Bisherige Klassen (vor dem Modul „Klassen“): Die Klasse darüber hat noch keine Namensliste → aus den Listen ihrer Fachklassen zusammenführen.
 *  Fachklassen, deren Liste genau der gemeinsamen entspricht, übernehmen künftig „alle“ Namen, die anderen behalten ihre Auswahl. */
async function mergeOld(H, O) {
  const { S, api, K } = H, todo = O.classes.filter(k => k.kind === 'klasse' && !k.has_roster && O.classes.some(c => c.parent_id === k.id && c.has_roster));
  if (!todo.length) return false;
  for (const k of todo) {
    try {
      const F = O.classes.filter(c => c.parent_id === k.id && c.has_roster), L = [];
      for (const c of F) L.push({ c, R: (await loadClass(H, c.id)).roster });
      const seen = new Set(), U = [];
      for (const { R } of L) for (const r of R) if (!seen.has(nkey(r))) { seen.add(nkey(r)); U.push(r); }
      U.sort((a, b) => a.n.localeCompare(b.n, 'de') || a.v.localeCompare(b.v, 'de'));
      await api('cl_save', { id: k.id, name: k.name, roster_enc: await K.seal(S.keys.pub_key, U), roster_n: U.length });
      for (const { c, R } of L) {
        const same = R.length === U.length && R.every(r => seen.has(nkey(r)));
        await api('cl_save', { id: c.id, name: c.name, fach_id: c.fach_id || 0, gewicht: c.gewicht, roster_mode: same ? 'alle' : 'auswahl' });
      }
      for (const c of O.classes.filter(c => c.parent_id === k.id && !c.has_roster)) // Fachklasse ohne Namen: alle Namen der Klasse
        await api('cl_save', { id: c.id, name: c.name, fach_id: c.fach_id || 0, gewicht: c.gewicht, roster_mode: 'alle', roster_enc: await K.seal(S.keys.pub_key, U), roster_n: U.length });
    } catch (er) { }
  }
  return true;
}

/** Namensliste einer Klasse auf ihre Fachklassen übertragen: „alle“ übernehmen sie (Kennungen bleiben), bei einer Auswahl fragen */
async function syncKids(H, k, R, oldR, alle = false) {
  const { S, api, K, dialog, esc, toast } = H;
  const cl = (await api('cl_list', { schuljahr: k.schuljahr })).classes.filter(c => c.parent_id === k.id);
  if (alle) { for (const c of cl.filter(c => c.roster_mode === 'alle')) {
    const D = await loadClass(H, c.id), N = keepSids(D.roster, R);
    await api('cl_save', { id: c.id, name: c.name, fach_id: c.fach_id || 0, gewicht: c.gewicht, roster_mode: 'alle', roster_enc: await K.seal(S.keys.pub_key, N), roster_n: N.length });
  } return; }
  const was = new Set((oldR || []).map(nkey)), neu = R.filter(r => !was.has(nkey(r))), sel = cl.filter(c => c.roster_mode !== 'alle');
  if (!neu.length || !sel.length || !oldR?.length) return;
  await new Promise(done => {
    const d = dialog('Neue Namen auch in den Fachklassen?', `<p>${plural(neu.length, 'neue Person', 'neue Personen')} in der ${esc(k.name)}: <b>${neu.map(r => esc(`${r.v} ${r.n}`)).join(', ')}</b>.</p>
      <p class="help">Diese Fachklassen haben eine eigene Auswahl. Wo sollen die neuen Namen dazukommen?</p>
      ${sel.map(c => `<label class="ck"><input type="checkbox" data-c="${c.id}" checked>${esc(c.name)} ${esc(c.fach || 'ohne Fach')}</label>`).join('')}
      <div class="btns"><button class="btn" data-close>Nirgends</button><button class="btn pri" id="go">Aufnehmen</button></div>`, { onClose: done });
    $('#go', d.el).onclick = async () => {
      for (const b of d.el.querySelectorAll('[data-c]:checked')) {
        const c = sel.find(x => x.id === +b.dataset.c), D = await loadClass(H, c.id), N = keepSids(D.roster, [...D.roster, ...neu.filter(r => !D.roster.some(x => nkey(x) === nkey(r)))]);
        await api('cl_save', { id: c.id, name: c.name, fach_id: c.fach_id || 0, gewicht: c.gewicht, roster_mode: 'auswahl', roster_enc: await K.seal(S.keys.pub_key, N), roster_n: N.length });
      }
      toast('✓ übernommen'); d.close();
    };
  });
}

/* ---------- Anlegen und Bearbeiten ----------
 * classForm(H, null, preset)  neue Klasse (mit Fächern) oder neuer Kurs; preset: { name, fach_id, fach, roster, kind, onSaved(class) }
 * classForm(H, D, { onSaved }) bearbeiten – je nach Art: Klasse (Name, Namensliste), Fachklasse (Fach, alle/Auswahl, Gewichtung), Kurs */
export async function classForm(H, D, preset = {}) {
  const c = D?.c;
  if (!c) return newForm(H, preset);
  if (c.kind === 'klasse') return klasseForm(H, D, preset);
  if (c.parent_id) return fachForm(H, D, preset);
  return kursForm(H, D, preset);
}
const gwSel = (v = 2) => `<select id="gw">${[[1, '1 : 1'], [2, '2 : 1 (üblich)'], [3, '3 : 1']].map(([x, t]) => `<option value="${x}"${v === x ? ' selected' : ''}>große : kleine Leistungsnachweise = ${t}</option>`).join('')}</select>`;
const gwHelp = 'Groß: Schulaufgaben. Klein: Kurzarbeiten und AKL. Übungsprüfungen zählen nicht.';
function namesUI(H, d) { // Textfeld + CSV einlesen
  const { pickFile, parseNames, toast } = H;
  $('#csv', d.el).onclick = () => pickFile('.csv,.txt,text/csv,text/plain', async f => { const L = parseNames(await f.text()); if (!L.length) { $('#err', d.el).textContent = 'In der Datei wurden keine Namen erkannt.'; return; } $('#cl', d.el).value = L.map(r => `${r.n}, ${r.v}`).join('\n'); toast(`✓ ${L.length} Namen eingelesen`); });
}
const namesField = (H, names, help) => `${H.field('Schüler:innen', `<textarea id="cl" rows="8" placeholder="Nachname, Vorname – je Zeile, oder CSV einfügen">${H.esc(names)}</textarea>`, help)}
  <div class="btns" style="margin:-4px 0 10px"><button class="btn sm" id="csv">⤒ Klassenliste einlesen</button><span class="help">CSV oder Text aus der Schulverwaltung (z. B. ASV) oder aus Moodle</span></div>`;
const done = (H, r, preset, msg) => { H.toast(msg, 5000); if (preset.onSaved) preset.onSaved(r.class); else if (location.hash === '#/klassen') viewKlassen(H); else location.hash = '#/klassen'; };

async function newForm(H, preset) {
  const { S, api, K, dialog, esc, field, withBusy, parseNames } = H;
  const C = await api('catalog'), F = [...(C.faecher || [])];
  if (preset.fach_id && !F.some(f => +f.id === +preset.fach_id)) F.push({ id: preset.fach_id, name: preset.fach || '?' });
  let kind = preset.kind || (preset.name ? (isKlasse(preset.name) ? 'klasse' : 'kurs') : 'klasse'), manual = !!preset.kind;
  const names = (preset.roster || []).map(r => `${r.n}, ${r.v}`).join('\n');
  const d = dialog('Neue Klasse oder Kurs', `
    <div class="seg kl-kind" role="radiogroup"><button type="button" data-kind="klasse">Klasse <span class="help">z. B. 8a</span></button><button type="button" data-kind="kurs">Kurs <span class="help">z. B. Q11 Physik, Ethik 8</span></button></div>
    ${field('Name', `<input type="text" id="cn" value="${esc(preset.name || '')}" placeholder="z. B. 8a" maxlength="20" autocapitalize="off">`)}
    <div data-for="klasse">${field('Deine Fächer in dieser Klasse', `<div class="kl-checks">${F.map(f => `<label class="ck"><input type="checkbox" data-f="${f.id}"${+f.id === +preset.fach_id || (F.length === 1) ? ' checked' : ''}>${esc(f.name)}</label>`).join('') || '<span class="help">Lege über deinen Namen oben rechts → Meine Fächer fest, was du unterrichtest.</span>'}</div>`, 'Für jedes Fach entsteht eine Fachklasse (z. B. 8a Physik) mit allen Namen der Klasse – dort planst du Prüfungen und Unterricht.')}</div>
    <div data-for="kurs"><div class="row">${field('Fach', `<select id="cf"><option value="">– ohne Fach –</option>${F.map(f => `<option value="${f.id}"${+f.id === +preset.fach_id ? ' selected' : ''}>${esc(f.name)}</option>`).join('')}</select>`)}${field('Gewichtung für den Durchschnitt', gwSel(), gwHelp)}</div></div>
    ${namesField(H, names, 'Wird verschlüsselt gespeichert. Prüfungen, Unterricht und Coachings übernehmen die Liste.')}
    <div class="err" id="err"></div><button class="btn pri" id="go">Anlegen</button>`, { wide: true });
  const setKind = k => { kind = k; d.el.querySelectorAll('[data-kind]').forEach(b => b.setAttribute('aria-pressed', b.dataset.kind === k)); d.el.querySelectorAll('[data-for]').forEach(x => { x.hidden = x.dataset.for !== k; }); $('#cn', d.el).placeholder = k === 'klasse' ? 'z. B. 8a' : 'z. B. Q11 Physik'; $('#go', d.el).textContent = k === 'klasse' ? 'Klasse anlegen' : 'Kurs anlegen'; };
  setKind(kind); namesUI(H, d);
  d.el.querySelectorAll('[data-kind]').forEach(b => b.onclick = () => { manual = true; setKind(b.dataset.kind); });
  $('#cn', d.el).oninput = e => { if (!manual && e.target.value.trim()) setKind(isKlasse(e.target.value) ? 'klasse' : 'kurs'); };
  $('#go', d.el).onclick = async () => {
    const name = $('#cn', d.el).value.trim(); if (!name) { $('#err', d.el).textContent = 'Bitte einen Namen eintragen.'; return; }
    const R = keepSids([], parseNames($('#cl', d.el).value)), faecher = [...d.el.querySelectorAll('[data-f]:checked')].map(b => +b.dataset.f);
    try {
      const r = await withBusy('verschlüsselt …', async () => api('cl_save', kind === 'klasse'
        ? { kind: 'klasse', name, faecher, schuljahr: preset.schuljahr || S.sj, roster_enc: R.length ? await K.seal(S.keys.pub_key, R) : undefined, roster_n: R.length }
        : { kind: 'fach', name, fach_id: +$('#cf', d.el).value || 0, gewicht: +$('#gw', d.el).value, schuljahr: preset.schuljahr || S.sj, roster_enc: await K.seal(S.keys.pub_key, R), roster_n: R.length }));
      d.close(); done(H, r, preset, kind === 'klasse' ? `✓ Klasse ${esc(name)} angelegt${faecher.length ? ` mit ${plural(faecher.length, 'Fachklasse', 'Fachklassen')}` : ''}` : `✓ Kurs ${esc(name)} angelegt`);
    } catch (er) { $('#err', d.el).textContent = er.message; }
  };
}

async function klasseForm(H, D, preset) {
  const { S, api, K, dialog, esc, field, withBusy, parseNames } = H, c = D.c;
  const d = dialog(`Klasse ${esc(c.name)} bearbeiten`, `
    ${field('Name', `<input type="text" id="cn" value="${esc(c.name)}" maxlength="20" autocapitalize="off">`, 'Die Fachklassen heißen mit.')}
    ${namesField(H, D.roster.map(r => `${r.n}, ${r.v}`).join('\n'), 'Wird verschlüsselt gespeichert. Fachklassen mit „alle Namen“ übernehmen Änderungen sofort; bei einer Auswahl fragt probe nach.')}
    <div class="err" id="err"></div><div class="btns"><button class="btn ghost danger" id="del">🗑 Klasse löschen</button><span class="sp"></span><button class="btn pri" id="go">Speichern</button></div>`, { wide: true });
  namesUI(H, d);
  $('#go', d.el).onclick = async () => {
    const name = $('#cn', d.el).value.trim(); if (!name) { $('#err', d.el).textContent = 'Bitte einen Namen eintragen.'; return; }
    const R = keepSids(D.roster, parseNames($('#cl', d.el).value));
    try {
      const r = await withBusy('verschlüsselt …', async () => api('cl_save', { id: c.id, name, roster_enc: await K.seal(S.keys.pub_key, R), roster_n: R.length }));
      d.close(); await withBusy('Fachklassen werden angepasst …', () => syncKids(H, { ...c, name }, R, D.roster, true)); await syncKids(H, { ...c, name }, R, D.roster); done(H, r, preset, '✓ gespeichert');
    } catch (er) { $('#err', d.el).textContent = er.message; }
  };
  $('#del', d.el).onclick = async () => {
    if (!confirm(`Klasse ${c.name} löschen? Die Namensliste wird gelöscht.`)) return;
    try { await api('cl_delete', { id: c.id }); d.close(); done(H, { class: c }, preset, '🗑 Klasse gelöscht'); } catch (er) { $('#err', d.el).textContent = er.message; }
  };
}

async function fachForm(H, D, preset) {
  const { S, api, K, dialog, esc, field, withBusy } = H, c = D.c;
  const C = await api('catalog'), F = [...(C.faecher || [])]; if (c.fach_id && !F.some(f => +f.id === +c.fach_id)) F.push({ id: c.fach_id, name: c.fach });
  const P = await loadClass(H, c.parent_id), mine = new Set(D.roster.map(nkey));
  const d = dialog(`${esc(c.name)} ${esc(c.fach || '')} bearbeiten`, `
    <div class="row">${field('Fach', `<select id="cf"><option value="">– ohne Fach –</option>${F.map(f => `<option value="${f.id}"${+f.id === +c.fach_id ? ' selected' : ''}>${esc(f.name)}</option>`).join('')}</select>`)}${field('Gewichtung für den Durchschnitt', gwSel(c.gewicht || 2), gwHelp)}</div>
    <div class="f"><span>Schüler:innen</span>
      <label class="ck"><input type="radio" name="rm" value="alle"${c.roster_mode === 'alle' ? ' checked' : ''}>alle ${P.roster.length} der Klasse ${esc(c.name)} – Änderungen an der Klasse kommen automatisch</label>
      <label class="ck"><input type="radio" name="rm" value="auswahl"${c.roster_mode !== 'alle' ? ' checked' : ''}>nur eine Auswahl (z. B. eine Gruppe)</label></div>
    <div class="kl-pick" id="pick">${P.roster.map((r, i) => `<label class="ck"><input type="checkbox" data-i="${i}"${c.roster_mode === 'alle' || mine.has(nkey(r)) ? ' checked' : ''}>${esc(r.n)}, ${esc(r.v)}</label>`).join('') || '<p class="help">Die Klasse hat noch keine Namensliste.</p>'}</div>
    ${D.roster.some(r => !P.roster.some(x => nkey(x) === nkey(r))) ? `<p class="help">Nicht (mehr) in der Klasse, bleiben in der Fachklasse: ${D.roster.filter(r => !P.roster.some(x => nkey(x) === nkey(r))).map(r => esc(`${r.v} ${r.n}`)).join(', ')}</p>` : ''}
    <div class="err" id="err"></div><div class="btns"><button class="btn ghost danger" id="del">🗑 Fachklasse löschen</button><span class="sp"></span><button class="btn pri" id="go">Speichern</button></div>`, { wide: true });
  const sync = () => { const all = $('input[name=rm]:checked', d.el).value === 'alle'; $('#pick', d.el).hidden = all; };
  d.el.querySelectorAll('input[name=rm]').forEach(b => b.onchange = sync); sync();
  $('#go', d.el).onclick = async () => {
    const mode = $('input[name=rm]:checked', d.el).value;
    const extra = D.roster.filter(r => !P.roster.some(x => nkey(x) === nkey(r)));
    const L = mode === 'alle' ? P.roster : [...P.roster.filter((r, i) => d.el.querySelector(`[data-i="${i}"]`)?.checked), ...extra];
    const R = keepSids(D.roster, L);
    try {
      const r = await withBusy('verschlüsselt …', async () => api('cl_save', { id: c.id, name: c.name, fach_id: +$('#cf', d.el).value || 0, gewicht: +$('#gw', d.el).value, roster_mode: mode, roster_enc: await K.seal(S.keys.pub_key, R), roster_n: R.length }));
      d.close(); done(H, r, preset, '✓ gespeichert');
    } catch (er) { $('#err', d.el).textContent = er.message; }
  };
  $('#del', d.el).onclick = () => delFach(H, D, d, preset);
}

async function kursForm(H, D, preset) {
  const { S, api, K, dialog, esc, field, withBusy, parseNames } = H, c = D.c;
  const C = await api('catalog'), F = [...(C.faecher || [])]; if (c.fach_id && !F.some(f => +f.id === +c.fach_id)) F.push({ id: c.fach_id, name: c.fach });
  const d = dialog(`${esc(c.name)} bearbeiten`, `
    <div class="row">${field('Name', `<input type="text" id="cn" value="${esc(c.name)}" maxlength="20" autocapitalize="off">`)}${field('Fach', `<select id="cf"><option value="">– ohne Fach –</option>${F.map(f => `<option value="${f.id}"${+f.id === +c.fach_id ? ' selected' : ''}>${esc(f.name)}</option>`).join('')}</select>`)}</div>
    ${namesField(H, D.roster.map(r => `${r.n}, ${r.v}`).join('\n'), 'Wird verschlüsselt gespeichert. Neue Prüfungen, Unterricht und Coachings übernehmen die Liste.')}
    ${field('Gewichtung für den Durchschnitt', gwSel(c.gewicht || 2), gwHelp)}
    <div class="err" id="err"></div><div class="btns"><button class="btn ghost danger" id="del">🗑 Löschen</button><span class="sp"></span><button class="btn pri" id="go">Speichern</button></div>`, { wide: true });
  namesUI(H, d);
  $('#go', d.el).onclick = async () => {
    const name = $('#cn', d.el).value.trim(); if (!name) { $('#err', d.el).textContent = 'Bitte einen Namen eintragen.'; return; }
    const R = keepSids(D.roster, parseNames($('#cl', d.el).value));
    try {
      const r = await withBusy('verschlüsselt …', async () => api('cl_save', { id: c.id, name, fach_id: +$('#cf', d.el).value || 0, gewicht: +$('#gw', d.el).value, roster_enc: await K.seal(S.keys.pub_key, R), roster_n: R.length }));
      d.close(); done(H, r, preset, '✓ gespeichert');
    } catch (er) { $('#err', d.el).textContent = er.message; }
  };
  $('#del', d.el).onclick = () => delFach(H, D, d, preset);
}
async function delFach(H, D, d, preset) {
  const { api, esc } = H, c = D.c;
  if (D.exams.length) { $('#err', d.el).textContent = `Hier gibt es noch ${plural(D.exams.length, 'Prüfung', 'Prüfungen')} – lösche sie zuerst oder ordne sie einer anderen Klasse zu.`; return; }
  if (!confirm(`${c.name} ${c.fach || ''} löschen? Namensliste, eigene Noten und Unterrichtseinheiten dieser Fachklasse werden gelöscht.`)) return;
  try { await api('cl_delete', { id: c.id }); d.close(); done(H, { class: c }, preset, `🗑 ${esc(c.name)} ${esc(c.fach || '')} gelöscht`); } catch (er) { $('#err', d.el).textContent = er.message; }
}

/** ＋ Fach: weitere Fachklasse in einer Klasse (alle Namen) */
async function addFach(H, k, have, onSaved) {
  const { api, dialog, esc, field, toast } = H;
  const C = await api('catalog'), F = (C.faecher || []).filter(f => !have.some(c => +c.fach_id === +f.id));
  if (!F.length) { toast(C.faecher?.length ? `Du hast die ${esc(k.name)} schon in allen deinen Fächern – weitere Fächer über deinen Namen oben rechts → Meine Fächer.` : 'Lege zuerst über deinen Namen oben rechts → Meine Fächer fest, was du unterrichtest.', 6000); return; }
  const d = dialog(`Fach in der ${esc(k.name)}`, `${field('Fach', `<select id="cf">${F.map(f => `<option value="${f.id}">${esc(f.name)}</option>`).join('')}</select>`, `Die Fachklasse übernimmt alle Namen der ${esc(k.name)}; eine Auswahl stellst du danach über ✎ ein.`)}
    <div class="err" id="err"></div><button class="btn pri" id="go">Fachklasse anlegen</button>`);
  $('#go', d.el).onclick = async () => {
    try { await api('cl_save', { kind: 'klasse', name: k.name, schuljahr: k.schuljahr, faecher: [+$('#cf', d.el).value] }); d.close(); toast('✓ Fachklasse angelegt'); onSaved?.(); }
    catch (er) { $('#err', d.el).textContent = er.message; }
  };
}
