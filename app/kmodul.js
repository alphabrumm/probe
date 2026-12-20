// probe – Modul „Kurse“ (früher „Klassen“): Kurse der Lehrkraft (Name + Fach + Namensliste), gruppiert nach Namen (8a Physik und 8a Mathe in einer Zeile),
// Oberstufenkurse als eigene Rubrik. Prüfungen, Unterrichtseinheiten und Coachings auf einen Blick. Klassen entstehen nur hier.
// Namenslisten sind mit dem Schlüssel der Lehrkraft verschlüsselt. Namen einlesen (Datei oder andere Klasse) ergänzt die Liste – alle oder ausgewählte.
import { kcfg, kcfgFields, kcfgWire, kcfgRead, kcfgLine, teamsDefault } from './kcfg.js';
import { keepSids, loadClass, ntaClean, NTA_Z, rosterN, newSid } from './klassen.js';
import { stKlassen, stKinder, stMatch, stKey } from './stammkurs.js';
import { ic } from './icons.js';
import { tip } from './pqr.js';

const $ = (s, r = document) => r.querySelector(s);
const nkey = r => `${r.n}|${r.v}`.toLowerCase().replace(/\s+/g, ' ').trim();
const norm = s => String(s || '').toLowerCase().replace(/\s+/g, '');
const sortK = (a, b) => String(a).localeCompare(String(b), 'de', { numeric: true });
const KURZ = { Schulaufgabe: 'SA', Kurzarbeit: 'KA', AKL: 'AKL', 'Übungsprüfung': 'Üb' };
const ST = { entwurf: ['Entwurf', ''], offen: ['läuft', 'good'], geschlossen: ['geschlossen', 'warn'], beendet: ['Auswertung', 'warn'], veroeffentlicht: ['✓', 'good'] };
const short = d => d ? new Date(d + 'T12:00').toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit' }) : '';
const plural = (n, s, p) => `${n} ${n === 1 ? s : p}`;
export const classLabel = c => `${c.name}${c.fach ? ' ' + c.fach : ''}`;

/* ---------- Übersicht ---------- */
export async function viewKlassen(H) {
  const { S, api, main, esc } = H;
  main.innerHTML = '<p class="help">lädt …</p>';
  let O, C; try { C = await api('catalog'); if (!S.sj) S.sj = C.schuljahr; O = await api('cl_overview', { schuljahr: S.sj }); } catch (er) { main.innerHTML = `<p class="err">${esc(er.message)}</p>`; return; }
  const P = S.user.prefs || {}, onP = P.pruefungen !== false, onU = !!P.unterricht, onC = P.coaching !== false;
  const cls = O.classes, byId = new Map(cls.map(c => [c.id, c]));
  const groups = new Map(); // Klassen gleichen Namens in einer Zeile
  for (const c of cls.filter(c => !c.oberstufe).sort((a, b) => sortK(a.name, b.name) || sortK(a.fach, b.fach))) (groups.get(norm(c.name)) || groups.set(norm(c.name), []).get(norm(c.name))).push(c);
  const kurse = cls.filter(c => c.oberstufe).sort((a, b) => sortK(a.name, b.name) || sortK(a.fach, b.fach));
  const ex = id => O.exams.filter(e => e.class_id === id), un = id => O.units.filter(u => u.class_id === id);
  // Coachings gehören zur ganzen Klasse: in die Zeile ihres Namens (bzw. zum Kurs)
  const coOf = new Map(), loose = [], put = (k, co) => (coOf.get(k) || coOf.set(k, []).get(k)).push(co);
  for (const co of O.coachings) {
    const c = co.class_id && byId.get(co.class_id);
    if (c?.oberstufe) put('k' + c.id, co); else if (c && groups.has(norm(c.name))) put('n' + norm(c.name), co);
    else if (groups.has(norm(co.klasse))) put('n' + norm(co.klasse), co);
    else { const k = kurse.find(x => norm(x.name) === norm(co.klasse)); if (k) put('k' + k.id, co); else loose.push(co); }
  }
  const coHtml = key => onC ? (coOf.get(key) || []).map(co => `<a class="chip kl-co" href="#/c/${co.id}" title="Coaching öffnen">🦉 ${esc(co.titel || 'Coaching')}</a>`).join('') : '';
  const exChip = e => `<a class="chip ${ST[e.status]?.[1] || ''}" href="#/p/${e.id}" title="${esc(`${e.art} vom ${H.fmtDate(e.datum)}${e.titel ? ' – ' + e.titel : ''}`)}">${esc(KURZ[e.art] || e.art)} ${esc(short(e.datum))}${e.status !== 'veroeffentlicht' ? ' · ' + esc(ST[e.status]?.[0] || e.status) : ' ✓'}</a>`;
  const unChip = (u, cid) => `<a class="chip${u.status === 'laeuft' ? ' good' : ''}" href="#/uk/${cid}">${u.status === 'laeuft' ? '▶ ' : ''}${esc(u.title || 'Lernpfad')}</a>`;
  const card = (c, kurs) => {
    const E = ex(c.id), U = un(c.id), Ur = U.filter(u => u.status === 'laeuft'), Ue = U.length - Ur.length;
    // letzte bewertete Prüfung und die, die gerade vorbereitet wird bzw. läuft
    const done = E.filter(e => ['beendet', 'veroeffentlicht'].includes(e.status)).sort((a, b) => (b.datum || '').localeCompare(a.datum || '') || b.id - a.id)[0];
    const prep = E.filter(e => ['entwurf', 'offen', 'geschlossen'].includes(e.status)).sort((a, b) => (a.datum || '').localeCompare(b.datum || '') || a.id - b.id);
    const Eshow = [done, ...prep].filter(Boolean);
    return `<div class="kl-f${c.hidden ? ' kl-hid' : ''}"><div class="kl-fh"><b>${esc(kurs ? classLabel(c) : c.fach || 'ohne Fach')}</b>${c.hidden ? `<span class="chip kl-hidchip" title="Erscheint nicht in den Übersichten „Prüfungen“ und „Unterricht“ (außer solange dort etwas läuft)">${ic('eyeoff')} ausgeblendet</span>` : ''}<span class="help">${c.has_roster && c.roster_n ? plural(c.roster_n, 'Schüler:in', 'Schüler:innen') : '⚠ noch keine Namen'}</span>${c.sol ? `<span class="chip sol-chip" title="Laufender SOL-Auftrag aus diesem Kurs (fällig ${new Date(c.sol.due * 1000).toLocaleDateString('de-DE')}): ${c.sol.done} von ${c.sol.n} Kindern erledigt">SOL ${c.sol.done}/${c.sol.n}</span>` : ''}<span class="sp"></span>${c.link_enc ? `<a class="chip kl-lp" data-lplink="${c.id}" target="_blank" rel="noopener noreferrer" hidden>${ic('cap')} ${esc(S.user.links?.lp || 'Lernplattform')}</a>` : ''}<button class="btn sm ghost" data-chide="${c.id}" aria-pressed="${c.hidden ? 'true' : 'false'}" title="${c.hidden ? 'Wieder einblenden – erscheint dann wieder bei Prüfungen und Unterricht' : 'Ausblenden – erscheint dann nicht mehr bei Prüfungen und Unterricht (z. B. eine Testklasse)'}" aria-label="${c.hidden ? 'Einblenden' : 'Ausblenden'}">${ic(c.hidden ? 'eye' : 'eyeoff')}</button><button class="btn sm ghost" data-ced="${c.id}" title="Name, Fach, Namensliste, Lernplattform">✎</button></div>
      ${onP ? `<div class="kl-line"><span class="kl-lab">Prüfungen</span>${Eshow.length ? Eshow.map(exChip).join('') : '<span class="help">–</span>'}${E.some(e => ['beendet', 'veroeffentlicht'].includes(e.status)) ? `<a class="btn sm ghost" href="#/k/${c.id}">📊 Noten</a>` : ''}</div>` : ''}
      ${onU ? `<div class="kl-line"><span class="kl-lab">Unterricht</span>${Ur.length ? Ur.map(u => unChip(u, c.id)).join('') : `<a class="help" href="#/uk/${c.id}">${Ue ? plural(Ue, 'Einheit beendet', 'Einheiten beendet') : 'noch keine Einheit'}</a>`}<span class="help">· ${c.paired} gekoppelt</span></div>` : ''}
      ${kurs && coHtml('k' + c.id) ? `<div class="kl-line">${coHtml('k' + c.id)}</div>` : ''}
    </div>`;
  };
  const row = ([k, L]) => `<section class="card kl-row">
    <div class="bar kl-head"><h3>${esc(L[0].name)}</h3>${coHtml('n' + k)}<span class="sp"></span><button class="btn sm" data-kf="${L[0].id}" title="Die ${esc(L[0].name)} in einem weiteren Fach">＋ Fach</button></div>
    <div class="kl-fs">${L.map(c => card(c)).join('')}</div></section>`;
  main.innerHTML = `<h1>Kurse</h1><p class="sub">Schuljahr ${esc(S.sj)} · deine Kurse mit Prüfungen, Unterricht und Coaching auf einen Blick <span class="c-lock">🔒 Namen nur für dich lesbar</span></p>
    <div class="bar"><select id="sj" style="width:auto">${(C.schuljahre || [S.sj]).map(s => `<option${s === S.sj ? ' selected' : ''}>${esc(s)}</option>`).join('')}</select><span class="sp"></span><button class="btn pri" id="neuk">＋ Neuer Kurs</button></div>
    ${groups.size || kurse.length || loose.length ? `
      ${groups.size ? `<h2>Meine Kurse</h2>${[...groups].map(row).join('')}` : ''}
      ${kurse.length ? `<h2>Oberstufenkurse</h2><section class="card kl-row"><div class="kl-fs">${kurse.map(c => card(c, true)).join('')}</div></section>` : ''}
      ${onC && loose.length ? `<h2>Coachings ohne Klasse</h2><div class="kl-line">${loose.map(co => `<a class="chip kl-co" href="#/c/${co.id}">🦉 ${esc(co.klasse)} · ${esc(co.titel || 'Coaching')}</a>`).join('')}</div>` : ''}`
    : `<div class="empty"><h2>Noch kein Kurs in ${esc(S.sj)}</h2><p>Lege zuerst deine Kurse an – Klasse, Fach und Namensliste (z. B. 8a Physik). Unterrichtest du eine Klasse in zwei Fächern, legst du zwei Kurse an (die Namen übernimmst du dabei aus dem ersten). Danach planst du für sie Prüfungen, Unterricht und Coachings.</p><button class="btn pri" id="neuk2">＋ Ersten Kurs anlegen</button></div>`}`;
  const again = () => viewKlassen(H);
  for (const a of main.querySelectorAll('[data-lplink]')) { const c = byId.get(+a.dataset.lplink); courseLink(H, c).then(u => { if (u) { a.href = u; a.hidden = false; a.title = u; } }).catch(() => { }); }
  $('#sj').onchange = e => { S.sj = e.target.value; again(); };
  $('#neuk').onclick = () => classForm(H, null, { onSaved: again });
  $('#neuk2') && ($('#neuk2').onclick = () => classForm(H, null, { onSaved: again }));
  main.onclick = async ev => {
    const t = ev.target.closest('[data-ced],[data-kf],[data-chide]'); if (!t) return;
    try {
      if (t.dataset.chide) { const c = byId.get(+t.dataset.chide), h = !c.hidden; await api('cl_hide', { id: c.id, hidden: h }); H.toast(h ? `${esc(classLabel(c))} ausgeblendet – nicht mehr bei Prüfungen und Unterricht` : `${esc(classLabel(c))} wird wieder angezeigt`); return again(); }
      if (t.dataset.ced) return classForm(H, await loadClass(H, +t.dataset.ced), { onSaved: again });
      if (t.dataset.kf) { const c = byId.get(+t.dataset.kf); return classForm(H, null, { name: c.name, from: c.id, onSaved: again }); }
    } catch (er) { H.toast('⚠ ' + esc(er.message)); }
  };
}

/* ---------- Namen einlesen: aus einer Datei oder einer anderen Klasse – alle oder ausgewählte, ergänzend ---------- */
/** Auswahl: alle übernehmen oder einzeln anhaken; Namen, die schon in der Liste stehen, werden übersprungen. → Promise<neue Namen | null> */
export function pickNames(H, L, have = [], from = '') {
  const { dialog, esc } = H, H0 = new Set(have.map(nkey)), seen = new Set(), N = L.filter(r => { const k = nkey(r); if (H0.has(k) || seen.has(k)) return false; seen.add(k); return true; });
  return new Promise(res => {
    let out = null;
    if (!N.length) { H.toast(L.length ? 'Alle diese Namen stehen schon in der Liste.' : '⚠ Keine Namen erkannt', 4000); res(null); return; }
    const d = dialog(`${plural(N.length, 'Name', 'Namen')}${from ? ' aus ' + esc(from) : ''}`, `<p>${L.length - N.length ? `${plural(L.length - N.length, 'Name steht', 'Namen stehen')} schon in der Liste. ` : ''}Welche Schüler:innen sollen dazukommen?</p>
      <div class="btns" id="nmA"><button class="btn pri" data-n="alle">Alle ${N.length} übernehmen</button><button class="btn" data-n="wahl">Auswählen …</button></div>
      <div id="nmW" hidden><div class="kl-pick">${N.map((r, i) => `<label class="ck"><input type="checkbox" data-i="${i}">${esc(r.n)}, ${esc(r.v)}</label>`).join('')}</div>
        <div class="btns"><span class="help" id="nmC">0 ausgewählt</span><span class="sp" style="flex:1"></span><button class="btn pri" data-n="ok">Übernehmen</button></div></div>`, { wide: true, onClose: () => res(out) });
    d.el.addEventListener('change', () => { $('#nmC', d.el).textContent = `${d.el.querySelectorAll('[data-i]:checked').length} ausgewählt`; });
    d.el.addEventListener('click', e => {
      const b = e.target.closest('[data-n]'); if (!b) return;
      if (b.dataset.n === 'alle') { out = N; d.close(); }
      if (b.dataset.n === 'wahl') { $('#nmA', d.el).hidden = true; $('#nmW', d.el).hidden = false; }
      if (b.dataset.n === 'ok') { out = N.filter((r, i) => d.el.querySelector(`[data-i="${i}"]`).checked); d.close(); }
    });
  });
}
/** andere Klassen der Lehrkraft (alle Schuljahre) für „Namen aus anderen Klassen übernehmen“ */
export async function otherClasses(H, exclude = 0) {
  try { return (await H.api('cl_list')).classes.filter(c => c.id !== exclude && c.roster_n).sort((a, b) => sortK(b.schuljahr, a.schuljahr) || sortK(a.name, b.name) || sortK(a.fach, b.fach)); } catch (e) { return []; }
}
export const namesToolsHtml = (H, CL, { q = true } = {}) => `<div class="nm-tools">${CL.length ? `<select class="nm-from" aria-label="Namen aus anderen Klassen übernehmen"><option value="">Namen aus anderen Klassen …</option>${CL.map(c => `<option value="${c.id}">${H.esc(classLabel(c))} · ${H.esc(c.schuljahr)} (${c.roster_n})</option>`).join('')}</select>` : ''}<button class="btn sm nm-csv" type="button">⤒ Klassenliste einlesen</button>${q ? qh('csv') : ''}</div>`;
/** „Was bedeutet das?“: kleines ⓘ, das die Erklärung als Tooltipp-Fenster öffnet (statt Kleingedrucktem im Dialog) */
/** Beschriftung mit „Was bedeutet das?“ in einer Zeile */
export const lq = (text, k) => `<span class="lq">${text}${qh(k)}</span>`;
export const qh = k => `<button class="qh" type="button" data-qh="${k}" aria-label="Was bedeutet das?" title="Was bedeutet das?">${ic('info')}</button>`;
export function qhBind(root, MAP) { root.addEventListener('click', ev => { const b = ev.target.closest('[data-qh]'); if (b && MAP[b.dataset.qh]) { ev.preventDefault(); tip(b, MAP[b.dataset.qh]); } }); }
const NM_HELP = { csv: '<p><b>Klassenliste einlesen:</b> eine CSV-Liste aus der Schulverwaltung (z. B. aus dem Infoportal) wählen. Du suchst dann aus, wen du übernimmst.</p><p>Für Mischklassen liest du mehrere Listen nacheinander ein – die Namen kommen jeweils dazu.</p>' };
/** Werkzeuge an einen Dialog binden: Namen kommen zu denen im Textfeld (ta) dazu bzw. gehen an add(L) */
export function namesTools(H, root, { ta, add, have, onNta }) {
  const cur = () => ta ? H.parseNames(ta.value) : (have?.() || []);
  const put = L => { if (!L?.length) return; if (ta) { ta.value = [...cur(), ...L].map(r => `${r.n}, ${r.v}`).join('\n'); ta.dispatchEvent(new Event('input', { bubbles: true })); H.toast(`✓ ${plural(L.length, 'Name', 'Namen')} ergänzt`); } else add(L); };
  const sel = $('.nm-from', root);
  if (sel) sel.onchange = async () => { const id = +sel.value; sel.value = ''; if (!id) return;
    try { const D = await loadClass(H, id), L = await pickNames(H, D.roster.map(r => ({ n: r.n, v: r.v })), cur(), classLabel(D.c)); put(L);
      if (L?.length && onNta) { const m = new Map(D.roster.filter(r => r.nta).map(r => [nkey(r), r.nta])); L.forEach(r => m.has(nkey(r)) && onNta(r, m.get(nkey(r)))); } } catch (er) { H.toast('⚠ ' + H.esc(er.message)); } };
  qhBind(root, NM_HELP);
  $('.nm-csv', root).onclick = () => H.pickFile('.csv,.txt,text/csv,text/plain', async f => put(await pickNames(H, H.parseNames(await f.text()), cur(), f.name)));
}

/* ---------- Anlegen und Bearbeiten (nur hier) ----------
 * classForm(H, null, preset) neue Klasse; preset: { name, fach_id, fach, roster, oberstufe, from (Klasse, deren Namen angeboten werden), onSaved }
 * classForm(H, D, { onSaved }) bearbeiten */
const KL_HELP = {
  ob: '<p>Oberstufenkurse stehen in der Kursliste unter „Oberstufenkurse“.</p><p>Neue Prüfungen in diesem Kurs werden mit Notenpunkten (0–15) bewertet statt mit Noten.</p>',
  fach: '<p>Ein Kurs ist eine Klasse in einem Fach, z. B. „8a Physik“.</p><p>Unterrichtest du eine Klasse in zwei Fächern, legst du zwei Kurse an. Die Namen übernimmst du beim zweiten Kurs aus dem ersten.</p>',
  gw: '<p>So rechnet probe den Notendurchschnitt im Kurs.</p><p><b>Groß</b> sind Schulaufgaben, <b>klein</b> sind Kurzarbeiten, Stegreifaufgaben und andere kleine Leistungsnachweise.</p><p>Bei 2 : 1 zählt der Schnitt der großen doppelt so viel wie der Schnitt der kleinen.</p>',
  namen: '<p>Eine Zeile je Kind: <b>Nachname, Vorname</b>. Du kannst die Namen auch aus einem anderen Kurs übernehmen oder eine CSV-Klassenliste der Schulverwaltung (z. B. aus dem Infoportal) einlesen – bei Mischklassen mehrere nacheinander.</p><p>Die Liste wird in deinem Browser verschlüsselt, bevor sie gespeichert wird. Prüfungen, Unterricht und Coachings in diesem Kurs übernehmen sie.</p>',
  st: '<p>Das <b>Schülerverzeichnis</b> der Schule kennt jedes Kind mit einer festen Kennung.</p><p><b>Aus Klasse …</b> verbindet Namen, die schon im Kurs stehen, mit dieser Klasse und bietet die übrigen Kinder der Klasse zum Übernehmen an – alle oder eine Auswahl. <b>Verbinden</b> sucht die Namen, die schon im Feld stehen, im ganzen Verzeichnis.</p><p>Verbundene Kinder können den Kurs ohne QR-Code auf ihr eigenes Gerät bekommen. Bestehende Kopplungen und Prüfungen bleiben gültig.</p>',
  test: '<p>Testschüler sind für dich selbst oder zum Ausprobieren, z. B. auf einem zweiten iPad.</p><p>Sie nehmen an Unterricht und Prüfungen teil, zählen aber in keiner Noten- oder Gesamtstatistik und nicht zur Größe des Kurses. Prüfungen werten sie automatisch als „nicht gewertet“.</p>',
  nta: '<p>Trage nur <b>Maßnahmen</b> ein, keine Diagnosen – z. B. Zeitzuschlag, größere Schrift, Einzelplatz.</p><p>Die Angaben werden mit der Namensliste verschlüsselt. Prüfungen dieses Kurses übernehmen den Zeitzuschlag automatisch (in Minuten, aufgerundet) und zeigen alles in der Prüfungsvorbereitung.</p>',
  link: '<p>Die Adresse deines Kurses auf der Lernplattform, z. B. in ByCS.</p><p>Die Kinder sehen dann in pathfinder an der Kurs-Kachel einen Knopf, der den Kurs öffnet. Der Link wird verschlüsselt gespeichert: Lesen können ihn nur du und die gekoppelten Geräte.</p>',
  leih: '<p>Für iPad-Wagen und geteilte iPads. Die Kinder melden sich jede Stunde mit dem Tafel-QR-Code und ihrem Namen an.</p><p><b>Prüfungen:</b> Nach der Abgabe bleibt kein Ergebniscode auf dem iPad, kein Screenshot. Die Kinder bekommen ihren Code auf einem Ergebniskärtchen (in der Auswertung unter „Mehr“).</p><p>Auf dem iPad bleibt nichts. Abgemeldet wird nach 15 Minuten ohne Eingabe, nach 100 Minuten, am Ende der Einheit oder mit „Fertig“.</p><p>Mit demselben Namen geht die Arbeit auf jedem iPad weiter.</p>',
};
const leihGuess = name => /^0?[5-7](\D|$)/.test(String(name).trim()); // Jahrgang 5–7: meist geteilte iPads
export async function classForm(H, D, preset = {}) {
  const { S, api, K, dialog, esc, field, withBusy, parseNames } = H, c = D?.c;
  const [C, CL] = await Promise.all([api('catalog'), otherClasses(H, c?.id)]), F = [...(C.faecher || [])];
  const fid = c?.fach_id ?? preset.fach_id ?? ''; if (fid && !F.some(f => +f.id === +fid)) F.push({ id: fid, name: c?.fach || preset.fach || '?' });
  const names = (D?.roster || preset.roster || []).filter(r => !r.test).map(r => `${r.n}, ${r.v}`).join('\n'), ob = c ? c.oberstufe : !!preset.oberstufe;
  const lp = esc(S.user.links?.lp || 'Lernplattform');
  const K0 = kcfg({ name: c?.name || preset.name || '', oberstufe: ob, lz_cfg: c?.lz_cfg || null }); // Vorgaben für Lernzeiten (zugeklappt – wer nichts ändert, bekommt die passenden)
  const d = dialog(c ? `${esc(classLabel(c))} bearbeiten` : 'Neuer Kurs', `
    <section class="kl-sec"><div class="kl-h">Kurs</div>
      <div class="kl-g3">${field('Name', `<input type="text" id="cn" value="${esc(c?.name || preset.name || '')}" placeholder="z. B. 8a oder Q11 Ph1" maxlength="20" autocapitalize="off">`)}
        ${field(lq('Fach', 'fach'), `<select id="cf"><option value="">– ohne Fach –</option>${F.map(f => `<option value="${f.id}"${+f.id === +fid ? ' selected' : ''}>${esc(f.name)}</option>`).join('')}</select>`)}
        ${field(lq('Gewichtung', 'gw'), `<select id="gw">${[[1, '1 : 1'], [2, '2 : 1 (üblich)'], [3, '3 : 1']].map(([v, t]) => `<option value="${v}"${(c?.gewicht || 2) === v ? ' selected' : ''}>große : kleine = ${t}</option>`).join('')}</select>`)}</div>
      <div class="kl-sw"><div class="kl-chip"><label class="ck"><input type="checkbox" id="ob"${ob ? ' checked' : ''}><b>Oberstufenkurs</b></label>${qh('ob')}</div>
        <div class="kl-chip"><label class="ck"><input type="checkbox" id="leih"${(c ? c.leih : leihGuess(preset.name || '')) ? ' checked' : ''}><b>Leih-iPads</b><span class="help">(iPad-Wagen)</span></label>${qh('leih')}</div></div>
      <div class="kl-warn" id="leihWarn" role="alert" hidden>${ic('warn')}<div><b>Achtung Datenschutz:</b> Ohne „Leih-iPads“ dürfen in diesem Kurs <b>keine Prüfungen auf geteilten iPads</b> geschrieben werden. Ergebniscode und Name blieben sonst auf dem iPad (Screenshot in den Fotos, Browser) – wer das iPad danach benutzt, könnte fremde Ergebnisse öffnen. Entferne den Haken nur, wenn jedes Kind ein eigenes iPad hat.</div></div></section>
    <section class="kl-sec"><div class="kl-h">Schüler:innen ${qh('namen')}<span class="sp"></span><span class="help" id="clN"></span></div>
      <div class="kl-names"><textarea id="cl" rows="7" aria-label="Namensliste" placeholder="Nachname, Vorname – je Zeile">${esc(names)}</textarea>
        <div class="kl-nt">${namesToolsHtml(H, CL, { q: false })}
          <div class="st-link" id="stl" hidden>${lq('<b>Schülerverzeichnis</b>', 'st')}<div class="nm-tools"><select id="stFrom" aria-label="Kinder aus dem Schülerverzeichnis übernehmen"><option value="">Aus Klasse …</option></select><button class="btn sm" type="button" id="stGo" title="Sucht die Namen dieses Kurses im Schülerverzeichnis der Schule">Verbinden</button></div>
            <p class="help" id="stInfo"></p></div>
          <div class="tst-f">${lq('<b>Testschüler</b>', 'test')}<div id="tst"></div><button class="linkbtn" type="button" id="tstAdd">＋ Testschüler hinzufügen</button></div></div></div></section>
    <section class="kl-sec nta-f"><div class="kl-h">Nachteilsausgleich ${qh('nta')}</div><div id="nta"></div><button class="linkbtn" type="button" id="ntaAdd">＋ Kind</button></section>
    <section class="kl-sec"><div class="kl-h">Lernplattform <span class="kl-opt">optional</span> ${qh('link')}</div>
      <input type="url" id="lk" aria-label="Adresse des Kurses auf der Lernplattform" placeholder="https://… (Adresse deines ${lp}-Kurses)" inputmode="url" autocapitalize="off" autocorrect="off" spellcheck="false" maxlength="500"></section>
    <details class="kl-sec kl-adv" id="adv"><summary><span class="kl-h">Erweiterte Einstellungen</span><span class="kl-opt">Lernzeit · Teams · Pause</span><span class="help kl-advl" id="advL"></span></summary>${kcfgFields(K0, { kurs: true, wish: true })}</details>
    <div class="err" id="err"></div><div class="btns">${c ? '<button class="btn ghost danger" id="del">🗑 Löschen</button>' : ''}<span class="sp" style="flex:1"></span><button class="btn pri" id="go">${c ? 'Speichern' : 'Kurs anlegen'}</button></div>`, { wide: true });
  { // Erweiterte Einstellungen: Zeile mit dem, was gilt; „Teams“ folgt Jahrgangsstufe/Oberstufe, solange niemand den Haken selbst gesetzt hat
    const adv = $('#adv', d.el), W = kcfgWire(adv, K0); let tmOwn = !K0.tmAuto; adv._own = W.own; adv._tmOwn = () => tmOwn;
    const cNow = () => ({ name: $('#cn', d.el).value, oberstufe: $('#ob', d.el).checked });
    const line = () => { const r = kcfgRead(adv, { k0: K0 }); $('#advL', d.el).textContent = kcfgLine(r); };
    $('#kcTm', adv).addEventListener('change', () => { tmOwn = true; });
    const auto = () => { if (!tmOwn) { $('#kcTm', adv).checked = teamsDefault(cNow()); $('#kcTm', adv).dispatchEvent(new Event('input', { bubbles: true })); } line(); };
    $('#cn', d.el).addEventListener('input', auto); $('#ob', d.el).addEventListener('change', auto); adv.addEventListener('input', line); adv.addEventListener('change', line); line();
  }
  const clN = () => { const n = parseNames($('#cl', d.el).value).length; $('#clN', d.el).textContent = n ? `${n} ${n === 1 ? 'Name' : 'Namen'}` : ''; };
  $('#cl', d.el).addEventListener('input', clN); clN();
  { // Haken „Leih-iPads“ entfernt (war gesetzt oder ist für 5–7 vorgeschlagen): deutlicher Datenschutz-Hinweis
    const lb = $('#leih', d.el), was = lb.checked, w = $('#leihWarn', d.el);
    lb.addEventListener('change', () => { w.hidden = lb.checked || !(was || leihGuess($('#cn', d.el).value)); if (!w.hidden) w.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); });
  }
  // Schülerverzeichnis: Kinder einer Stammklasse übernehmen bzw. die Namen des Kurses verbinden. STM: Name → Schüler-ID, kommt beim Speichern
  // in die verschlüsselte Namensliste (r.st). Die Kennung im Kurs (sid) bleibt – QR-Codes, Kopplungen und Prüfungen gelten weiter.
  const STM = new Map((D?.roster || []).filter(r => r.st && !r.test).map(r => [stKey(r), r.st])), sjK = c?.schuljahr || preset.schuljahr || S.sj;
  const stInfo = (extra = '') => { const L = parseNames($('#cl', d.el).value), n = L.filter(r => STM.has(stKey(r))).length;
    $('#stInfo', d.el).innerHTML = (L.length ? `${n} von ${L.length} mit dem Schülerverzeichnis verbunden${n < L.length && !extra ? ' – „Verbinden“ sucht die übrigen.' : '.'}` : '') + (extra ? `<br>${extra}` : ''); };
  stKlassen(H, sjK).then(KL => { if (!KL.length || !d.el.isConnected) return; $('#stl', d.el).hidden = false;
    $('#stFrom', d.el).insertAdjacentHTML('beforeend', KL.map(k => `<option value="${k.id}">${esc(k.name)} (${k.n})</option>`).join('')); stInfo();
    $('#stFrom', d.el).onchange = async ev => { const k = KL.find(x => x.id === +ev.target.value); ev.target.value = ''; if (!k) return;
      try { const all = await withBusy(`Klasse ${k.name} wird entschlüsselt …`, () => stKinder(H, k)), m = new Map(all.map(p => [stKey(p), p.st]));
        // Namen, die schon im Kurs stehen, werden gleich mit dieser Klasse verbunden (der Kurs gab es vor dem Schülerverzeichnis)
        const have = parseNames($('#cl', d.el).value); let neu = 0; for (const r of have) { const key = stKey(r); if (m.has(key) && STM.get(key) !== m.get(key)) { STM.set(key, m.get(key)); neu++; } }
        const da = new Set(have.map(stKey)), rest = all.filter(p => !da.has(stKey(p)));
        if (neu) stInfo(`${plural(neu, 'Kind', 'Kinder')} aus diesem Kurs in Klasse ${esc(k.name)} gefunden und verbunden. Mit „Speichern“ wird die Verbindung übernommen.`);
        if (!rest.length) { H.toast(neu ? `✓ ${plural(neu, 'Kind', 'Kinder')} mit Klasse ${esc(k.name)} verbunden – jetzt „Speichern“` : `Alle Kinder der Klasse ${esc(k.name)} stehen schon im Kurs und sind verbunden.`, 5000); return; }
        const L = await pickNames(H, rest.map(p => ({ n: p.n, v: p.v })), have, `Klasse ${k.name}`);
        if (!L?.length) return; L.forEach(r => m.has(stKey(r)) && STM.set(stKey(r), m.get(stKey(r))));
        const ta = $('#cl', d.el); ta.value = [...parseNames(ta.value), ...L].map(r => `${r.n}, ${r.v}`).join('\n'); ta.dispatchEvent(new Event('input', { bubbles: true })); stInfo(); H.toast(`✓ ${plural(L.length, 'Kind', 'Kinder')} aus ${esc(k.name)} übernommen`);
      } catch (er) { H.toast('⚠ ' + esc(er.message), 6000); } };
    $('#stGo', d.el).onclick = async () => { const L = parseNames($('#cl', d.el).value); if (!L.length) return; const b = $('#stGo', d.el); b.disabled = true;
      try { const r = await withBusy('Schülerverzeichnis wird durchsucht …', () => stMatch(H, sjK, L, $('#cn', d.el).value)); for (const [k, st] of r.map) STM.set(k, st);
        stInfo([r.fehlt.length ? `Nicht gefunden: ${esc(r.fehlt.join(' · '))}` : '', r.doppelt.length ? `Mehrdeutig (über „Aus Klasse …“ wählen): ${esc(r.doppelt.join(' · '))}` : '', 'Mit „Speichern“ wird die Verbindung übernommen.'].filter(Boolean).join('<br>'));
      } catch (er) { stInfo(esc(er.message)); } b.disabled = false; };
    $('#cl', d.el).addEventListener('input', () => stInfo());
  });
  // Testschüler: eigene Liste (nicht im Namensfeld), Kennung bleibt erhalten
  const TS = (D?.roster || preset.roster || []).filter(r => r.test).map(r => ({ ...r }));
  const tstDraw = () => { $('#tst', d.el).innerHTML = TS.length ? `<div class="tst-l">${TS.map((r, i) => `<span class="chip tst-c" data-ti="${i}">🧪 <input type="text" data-tf="n" value="${esc(r.n)}" aria-label="Nachname" placeholder="Nachname" maxlength="40">, <input type="text" data-tf="v" value="${esc(r.v)}" aria-label="Vorname" placeholder="Vorname" maxlength="40"><button class="btn sm ghost" type="button" data-tx title="Testschüler entfernen" aria-label="Testschüler entfernen">✕</button></span>`).join('')}</div>` : '<p class="help" style="margin:0">Kein Testschüler.</p>'; };
  $('#tst', d.el).addEventListener('input', ev => { const t = ev.target, r = TS[+t.closest('[data-ti]')?.dataset.ti]; if (r && t.dataset.tf) r[t.dataset.tf] = t.value.trim(); });
  $('#tst', d.el).addEventListener('click', ev => { const b = ev.target.closest('[data-tx]'); if (b) { TS.splice(+b.closest('[data-ti]').dataset.ti, 1); tstDraw(); } });
  $('#tstAdd', d.el).onclick = () => { TS.push({ n: 'Test', v: 'Schüler' + (TS.length ? ' ' + (TS.length + 1) : ''), sid: newSid(), test: true }); tstDraw(); const L = d.el.querySelectorAll('[data-tf="v"]'); L[L.length - 1]?.select(); };
  tstDraw();
  // Nachteilsausgleich: nur die betroffenen Kinder als Zeilen (Name aus der Liste im Textfeld)
  const NT = (D?.roster || preset.roster || []).filter(r => r.nta).map(r => ({ k: nkey(r), ...r.nta }));
  const ntaNames = () => parseNames($('#cl', d.el).value);
  const ntaDraw = () => {
    const L = ntaNames(), lab = new Map(L.map(r => [nkey(r), `${r.n}, ${r.v}`]));
    $('#nta', d.el).innerHTML = NT.length ? `<table class="t nta-t"><tr><th>Name</th><th>Zeitzuschlag</th><th>Sehbehinderung</th><th>Notiz</th><th></th></tr>${NT.map((x, i) => `<tr data-r="${i}">
      <td><select data-f="k" aria-label="Kind"><option value="">– Kind wählen –</option>${L.filter(r => nkey(r) === x.k || !NT.some(y => y.k === nkey(r))).map(r => `<option value="${esc(nkey(r))}"${nkey(r) === x.k ? ' selected' : ''}>${esc(r.n)}, ${esc(r.v)}</option>`).join('')}${x.k && !lab.has(x.k) ? `<option value="${esc(x.k)}" selected>(nicht mehr in der Liste)</option>` : ''}</select></td>
      <td><select data-f="z" aria-label="Zeitzuschlag">${NTA_Z.map(z => `<option value="${z}"${+x.z === z ? ' selected' : ''}>${z ? '+' + z + ' %' : '–'}</option>`).join('')}</select></td>
      <td><label class="ck"><input type="checkbox" data-f="seh"${x.seh ? ' checked' : ''}>ja</label></td>
      <td><input type="text" data-f="notiz" value="${esc(x.notiz || '')}" maxlength="500" placeholder="Keine Diagnosen – nur Maßnahmen, z. B. größere Schrift, Einzelplatz"></td>
      <td class="act"><button class="btn sm ghost" type="button" data-x title="Zeile entfernen">✕</button></td></tr>`).join('')}</table>` : '<p class="help">Kein Kind mit Nachteilsausgleich.</p>';
  };
  $('#nta', d.el).addEventListener('change', ev => { const t = ev.target, x = NT[+t.closest('[data-r]')?.dataset.r]; if (!x) return; const f = t.dataset.f; x[f] = f === 'seh' ? t.checked : f === 'z' ? +t.value : t.value; if (f === 'k') ntaDraw(); });
  $('#nta', d.el).addEventListener('input', ev => { const t = ev.target; if (t.dataset.f === 'notiz') NT[+t.closest('[data-r]').dataset.r].notiz = t.value; });
  $('#nta', d.el).addEventListener('click', ev => { const b = ev.target.closest('[data-x]'); if (b) { NT.splice(+b.closest('[data-r]').dataset.r, 1); ntaDraw(); } });
  $('#ntaAdd', d.el).onclick = () => { if (!ntaNames().length) { H.toast('Trage zuerst die Namen ein.'); return; } NT.push({ k: '', z: 0 }); ntaDraw(); };
  $('#cl', d.el).addEventListener('input', () => { clearTimeout(ntaDraw.t); ntaDraw.t = setTimeout(ntaDraw, 400); });
  ntaDraw();
  namesTools(H, d.el, { ta: $('#cl', d.el), onNta: (r, nta) => { if (!NT.some(y => y.k === nkey(r))) { NT.push({ k: nkey(r), ...nta }); ntaDraw(); } } });
  qhBind(d.el, KL_HELP);
  if (!c) { let touched = false; $('#leih', d.el).onchange = () => { touched = true; }; $('#cn', d.el).addEventListener('input', e => { if (!touched) $('#leih', d.el).checked = leihGuess(e.target.value); }); } // Jahrgang 5–7: Leih-iPads vorschlagen
  if (preset.from && !names) { const s = $('.nm-from', d.el); if (s && [...s.options].some(o => +o.value === +preset.from)) setTimeout(() => { s.value = String(preset.from); s.dispatchEvent(new Event('change')); }, 150); } // „＋ Fach“: Namen der Klasse anbieten
  if (c?.link_enc) courseLink(H, c).then(u => { if (u && !$('#lk', d.el).value) $('#lk', d.el).value = u; }).catch(() => { });
  $('#go', d.el).onclick = async () => {
    const name = $('#cn', d.el).value.trim(); if (!name) { $('#err', d.el).textContent = 'Bitte den Namen der Klasse eintragen.'; return; }
    let lx = {}; const url = $('#lk', d.el).value.trim();
    if (url && !/^https:\/\/[^\s/]+\.[^\s]+$/i.test(url)) { $('#err', d.el).textContent = 'Bitte für die Lernplattform eine Adresse mit https:// eintragen.'; return; }
    try { if (url) { let ukey_enc = c?.ukey_enc || null, k; if (ukey_enc) k = (await K.open(S.priv, ukey_enc)).k; else { k = K.newExamKey(); ukey_enc = await K.seal(S.keys.pub_key, { k }); }
        lx = { link_enc: await K.sealExamDoc(k, { url }), ...(c?.ukey_enc ? {} : { ukey_enc }) }; } else if (c?.link_enc) lx = { link_enc: '' }; } catch (er) { $('#err', d.el).textContent = 'Der Link ließ sich nicht verschlüsseln: ' + er.message; return; }
    const R = keepSids((D?.roster || []).filter(r => !r.test), parseNames($('#cl', d.el).value)), NM = new Map(NT.filter(x => x.k).map(x => [x.k, ntaClean(x)]));
    R.forEach(r => { const nta = NM.get(nkey(r)); if (nta) r.nta = nta; else delete r.nta; });
    R.forEach(r => { const st = STM.get(stKey(r)); if (st) r.st = st; }); // Schülerverzeichnis: Schüler-ID je Kind (nur in der verschlüsselten Liste)
    const seen = new Set(R.map(nkey)); for (const t of TS) { if (!t.n && !t.v) continue; const x = { n: t.n || 'Test', v: t.v || 'Schüler', sid: t.sid || newSid(), test: true }; if (seen.has(nkey(x))) { $('#err', d.el).textContent = `„${x.n}, ${x.v}“ steht schon in der Namensliste – gib dem Testschüler einen anderen Namen.`; return; } seen.add(nkey(x)); R.push(x); }
    const adv = $('#adv', d.el), lz_cfg = { ...kcfgRead(adv, { kurs: true, k0: K0, own: adv._own }) }; if (!adv._tmOwn()) lz_cfg.tm = null; // Teams weiter nach Jahrgangsstufe, solange nicht selbst gewählt
    try {
      const r = await withBusy('verschlüsselt …', async () => api('cl_save', { id: c?.id, name, fach_id: +$('#cf', d.el).value || 0, gewicht: +$('#gw', d.el).value, oberstufe: $('#ob', d.el).checked, leih: $('#leih', d.el).checked, schuljahr: c ? undefined : (preset.schuljahr || S.sj), roster_enc: await K.seal(S.keys.pub_key, R), roster_n: rosterN(R), lz_cfg, ...lx }));
      if (R.some(x => x.st)) import('./inbox.js').then(M => M.inboxSync(H, r.class.id)).catch(() => { }); // Inbox: Geräte der verbundenen Kinder gleich versorgen
      d.close(); done(H, r, preset, c ? '✓ gespeichert' : `✓ ${esc(classLabel(r.class))} angelegt${r.class.n_exams ? ` – ${plural(r.class.n_exams, 'vorhandene Prüfung', 'vorhandene Prüfungen')} zugeordnet` : ''}`);
    } catch (er) { $('#err', d.el).textContent = er.message; }
  };
  $('#del', d.el) && ($('#del', d.el).onclick = async () => {
    if (D.exams.length) { $('#err', d.el).textContent = `Hier gibt es noch ${plural(D.exams.length, 'Prüfung', 'Prüfungen')} – lösche sie zuerst oder ordne sie einer anderen Klasse zu.`; return; }
    if (!confirm(`${classLabel(c)} löschen? Namensliste, eigene Noten und Unterrichtseinheiten werden gelöscht.`)) return;
    try { await api('cl_delete', { id: c.id }); d.close(); done(H, { class: c }, preset, `🗑 ${esc(classLabel(c))} gelöscht`); } catch (er) { $('#err', d.el).textContent = er.message; }
  });
}
const done = (H, r, preset, msg) => { H.toast(msg, 5000); if (preset.onSaved) preset.onSaved(r.class); else if (location.hash === '#/klassen') viewKlassen(H); else location.hash = '#/klassen'; };
/** Link zum Kurs der Lernplattform (mit dem Klassenschlüssel verschlüsselt) – nur https */
export async function courseLink(H, c) { if (!c?.link_enc || !c.ukey_enc) return null; const k = (await H.K.open(H.S.priv, c.ukey_enc)).k, L = await H.K.openExamDoc(k, c.link_enc); return /^https:\/\//i.test(L?.url || '') ? L.url : null; }
/** Hinweis, wenn eine Prüfung oder ein Unterricht ohne Klasse angelegt werden soll */
export function needClass(H, was = 'eine Prüfung') {
  const d = H.dialog('Zuerst ein Kurs', `<p>Du musst unter <b>„Kurse“</b> erst einen Kurs anlegen – dann kannst du für ihn ${was} planen.</p><div class="btns"><button class="btn" data-close>Abbrechen</button><button class="btn pri" id="go">Zu den Kursen</button></div>`);
  $('#go', d.el).onclick = () => { d.close(); location.hash = '#/klassen'; };
}
