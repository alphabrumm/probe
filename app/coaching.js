// probe – Coaching (Lerncoaching der Klassleitung): Fragebogen per persönlichem QR-Code, Klassen-Dashboard,
/** Symbol zum Farbschema der Lehrkraft (Standard Gelb, „Bunt“ = app/icon.svg) */
const themeIco = () => { const t = document.documentElement.dataset.theme || 'gelb'; return t === 'bunt' ? 'app/icon.svg' : `app/themes/${t}.svg`; };
// Coachinggespräch (links Notizen, rechts der Fragebogen), Druck für den Safe, verschlüsselter Export, Übergabe an die
// nächste Klassleitung (nur mit Einwilligung, nur Ziele/Hilfen/Ergebnisse), anonymisierte Zahlen für die Schulberatung.
//
// Schutz: Klassenliste, Fragebögen und Notizen sind mit dem Schlüssel der Lehrkraft verschlüsselt (ECDH P-256 + AES-256-GCM),
// der Server sieht nur Klasse, Titel, Vorlagen und Zähler. Admins können Coaching-Daten löschen, aber nicht lesen.
// probe löscht nie von selbst: Ab dem 15. Juli erinnert es bei jeder Anmeldung an Export oder Löschen.
import { VORLAGEN, REFLEXION, GESPRAECH, tplCatalog, formHtml, readForm, viewHtml, printHtml, stats, statsHtml, anon, addStats, questions, answered, tplOf, tplFromSpec, vorlageDoc } from './cvorlagen.js';
import { surveySpec } from '../vendor/pathfinder/core/pfsurvey.js';
import { befragungEditor } from './umfragen.js';
import { Pdf, PAGE_W, PAGE_H, fit, wrap, showPdf } from './pdf.js';
import { qrMatrix, qrSvg } from './qr.js';
import { idbPut, idbDel, idbAll } from './idb.js';
import { druck } from './drucken.js';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const te = new TextEncoder();
const hex = u8 => [...new Uint8Array(u8)].map(x => x.toString(16).padStart(2, '0')).join('');
const b64u = bytes => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
export const tidOf = async t => hex(await crypto.subtle.digest('SHA-256', te.encode('probe-coaching|' + t)));
const newToken = () => b64u(crypto.getRandomValues(new Uint8Array(16)));
const personalLink = (code, r) => `${new URL('c.html', location.href).href.replace(/[?#].*$/, '')}?c=${code}#p=${b64u(te.encode(JSON.stringify({ v: r.v, n: r.n, t: r.t })))}`;
const fullName = r => `${r.v} ${r.n}`.trim();
const today = () => new Date().toISOString().slice(0, 10);
const deDate = d => d ? new Date((/^\d{4}-\d{2}-\d{2}$/.test(d) ? d + 'T12:00' : d)).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' }) : '';
const sjEnd = sj => new Date(+String(sj).slice(0, 4) + 1, 6, 15); // 15. Juli am Ende des Schuljahres
const download = (name, text) => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' })); a.download = name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); };
const safe = s => String(s).replace(/[^\wäöüÄÖÜß-]+/g, '_');

export const tabsHtml = () => ''; // Bereiche stehen jetzt oben im Menüband (probe.js drawNav)

/* ---------- Daten eines Coachings laden und entschlüsseln ---------- */
// Geteiltes Coaching: Klassenliste und Fragebögen sind mit dem Coaching-Schlüssel verschlüsselt, den jede:r Coach (für sich versiegelt) hat;
// Gesprächsnotizen bleiben bei ihrer Verfasserin (eigener Schlüssel) – weitergegeben werden sie nur bei einer angenommenen Übernahme.
async function load(H, id) {
  const { S, api, K } = H, r = await api('c_get', { id }), c = r.coaching, me = S.user.id;
  const ck = r.key_enc ? await K.importPrivB64((await K.open(S.priv, r.key_enc)).k) : S.priv;
  const R = r.roster_enc ? await K.open(ck, r.roster_enc) : [];
  for (const x of R) x.tid = await tidOf(x.t);
  const by = new Map(R.map(x => [x.tid, x])), extra = [], raw = [];
  for (const s of r.subs) {
    let idn = null, ans = null; try { idn = await K.open(ck, s.identity_enc); ans = await K.open(ck, s.answers_enc); } catch (e) { continue; }
    raw.push({ tid: s.tid, idn, ans });
    const x = by.get(s.tid); const sub = { answers: ans.answers || {}, at: Math.min(+ans.at || Infinity, s.at * 1000), n: s.n }; // Zeit des Geräts (nie später als beim Server angekommen)
    if (x) x.sub = sub; else extra.push({ v: idn.v, n: idn.n, tid: s.tid, sub, unknown: true });
  }
  const M = r.members?.length ? r.members : [{ id: c.owner_id, name: S.user.name || S.user.kuerzel, owner: true }], name = uid => M.find(m => m.id === uid)?.name || '?';
  const coachOf = tid => r.assign?.[tid] || c.owner_id;
  for (const x of [...R, ...extra]) { x.coach = coachOf(x.tid); x.mine = x.coach === me; x.recv = []; x.old = []; }
  for (const n of r.notes) {
    const x = by.get(n.tid); if (!x) continue; let note; try { note = await K.open(S.priv, n.note_enc); } catch (e) { continue; }
    if (!n.valid) x.old.push({ id: n.id, note, from: n.author_id === me ? '' : name(n.author_id) });
    else if (n.author_id === me) { x.note = note; x.noteId = n.id; } else x.recv.push({ id: n.id, note, from: name(n.author_id) });
  }
  for (const h of r.has_notes || []) { const x = by.get(h.tid); if (x && h.user_id === x.coach) { x.coachNotes = true; x.coachDone = h.done; } }
  return { c, R, extra, raw, ck, M, name, me, req: r.requests || [], shared: M.length > 1, assigned: Object.keys(r.assign || {}).length > 0, rTpl: tplOf(c, 'r'), gTpl: tplOf(c, 'g') };
}
/** öffentlicher Schlüssel, für den Klassenliste und Fragebögen verschlüsselt werden */
const sealKey = (H, c) => c.pub_key || H.S.keys.pub_key;
const people = D => [...D.R, ...D.extra];

/* ---------- Zwischenstände nachladen (z. B. nach Stromausfall oder ohne WLAN geschrieben) ---------- */
let syncing = null;
async function syncPending(H, onlyId) {
  if (syncing) return syncing;
  syncing = (async () => {
    const { S, api, K, toast } = H; let L = [];
    try { L = (await idbAll()).filter(e => e.k.startsWith('cn|') && e.uid === S.user.id && (!onlyId || e.cid === onlyId)); } catch (e) { return; }
    let n = 0;
    for (const cid of [...new Set(L.map(e => e.cid))]) {
      let r; try { r = await api('c_get', { id: cid }); } catch (e) { if (e.status === 404) for (const p of L.filter(p => p.cid === cid)) await idbDel(p.k).catch(() => { }); continue; }
      for (const p of L.filter(p => p.cid === cid)) {
        const srv = r.notes.find(x => x.tid === p.tid && x.author_id === S.user.id && x.valid); let srvAt = 0;
        if (srv) { try { srvAt = (await K.open(S.priv, srv.note_enc)).updated || 0; } catch (e) { } }
        try { if (p.at > srvAt) { await api('c_note', { id: cid, tid: p.tid, note_enc: p.note_enc, done: p.done }); n++; } await idbDel(p.k); } catch (e) { if (e.status === 409) await idbDel(p.k).catch(() => { }); }
      }
    }
    if (n) toast(`🔒 ${n} Gesprächsnotiz${n === 1 ? '' : 'en'} vom Gerät nachgeladen`, 5000);
  })();
  try { await syncing; } finally { syncing = null; }
}

/* ---------- Übersicht ---------- */
export async function viewCoachingList(H) {
  const { S, api, main, esc } = H;
  main.innerHTML = tabsHtml('c', S) + '<p class="help">lädt …</p>';
  let L; try { L = (await api('c_list')).coachings; } catch (e) { main.innerHTML = tabsHtml('c', S) + `<p class="err">${esc(e.message)}</p>`; return; }
  if (S.user.is_demo && !L.length && !S.cDemo) { S.cDemo = true; try { await createExample(H, true); L = (await api('c_list')).coachings; } catch (e) { H.toast('⚠ ' + esc(e.message)); } }
  reqCount(H, L);
  const old = L.filter(c => Date.now() >= sjEnd(c.schuljahr));
  const bySj = {}; for (const c of L) (bySj[c.schuljahr] = bySj[c.schuljahr] || []).push(c);
  main.innerHTML = `${tabsHtml('c', S)}<h1>Lerncoaching</h1><p class="sub">Selbstreflexion vor dem Gespräch, Gesprächsnotizen und Klassenüberblick – nur du kannst sie lesen.</p>
    ${old.length ? `<div class="c-hint"><b>⏰ Schuljahr vorbei:</b> ${old.length} Coaching${old.length === 1 ? '' : 's'} aus ${[...new Set(old.map(c => c.schuljahr))].join(', ')}. Bitte verschlüsselt exportieren oder löschen – probe löscht nichts von selbst. <button class="btn sm" data-hint>Jetzt erledigen</button></div>` : ''}
    <div id="hoBox"></div>
    <div class="bar"><button class="btn pri" id="neu">＋ Neues Coaching</button><button class="btn" id="open">📂 Datei öffnen</button><span class="sp"></span><button class="btn sm ghost" id="demo" title="Erfundene Klasse mit Beispielantworten zum Ausprobieren">Demo-Coaching anlegen</button></div>
    ${L.length ? Object.keys(bySj).sort().reverse().map(sj => `<div class="klasse"><h2>${esc(sj)}</h2></div><div class="tiles">${bySj[sj].map(c => `<a class="tile" href="#/c/${c.id}">
      <span class="k">Klasse ${esc(c.klasse)}</span><span class="t">${esc(c.titel || 'Lerncoaching')}</span><span class="m">${esc(tplOf(c, 'r')?.label || c.vorlage)}</span>
      <span class="s">${c.n_coaches > 1 ? `<span class="chip">👥 ${c.role === 'owner' ? `${c.n_coaches} Coaches` : `mit ${esc(c.owner)}`} · ${c.mine} meine</span>` : ''}${c.req_in ? `<span class="chip warn">📨 ${c.req_in} Anfrage${c.req_in === 1 ? '' : 'n'}</span>` : ''}<span class="chip ${c.n_subs ? 'good' : ''}">📝 ${c.n_subs}/${c.roster_n} Fragebögen</span><span class="chip ${c.n_done ? 'good' : ''}">💬 ${c.n_done}/${c.roster_n} Gespräche</span>${c.open ? '' : '<span class="chip">geschlossen</span>'}${c.reported ? '<span class="chip good">✓ an Schulberatung</span>' : ''}${c.exported ? '<span class="chip">⇩ exportiert</span>' : ''}</span></a>`).join('')}</div>`).join('')
      : `<div class="empty"><img src="${themeIco()}" alt=""><h2>${S.user.prefs?.start_c ? 'Willkommen beim Lerncoaching!' : 'Noch kein Coaching'}</h2><p>Lege ein Coaching für deine Klasse an: Klasse wählen, persönliche QR-Codes drucken – die Kinder füllen vor dem Gespräch ihre Selbstreflexion aus. Im Gespräch hast du ihre Antworten und deine Notizen nebeneinander.</p><p><button class="btn pri" data-neu2>＋ Mein erstes Coaching anlegen</button></p></div>`}`;
  $('#neu').onclick = () => coachingForm(H, null);
  $('[data-neu2]', main) && ($('[data-neu2]', main).onclick = () => coachingForm(H, null));
  $('#open').onclick = () => openFile(H);
  $('#demo').onclick = () => createExample(H);
  if (!S.user.is_demo) hoBanner(H);
  $('[data-hint]', main) && ($('[data-hint]', main).onclick = () => yearEndDialog(H, old));
}

/** nach der Anmeldung: ab dem 15. Juli bei jeder Anmeldung an Export/Löschen erinnern (nie selbst löschen) */
export async function coachingHint(H) {
  await syncPending(H);
  try { const L = (await H.api('c_list')).coachings, old = L.filter(c => Date.now() >= sjEnd(c.schuljahr)); if (old.length) yearEndDialog(H, old); } catch (e) { }
}
function yearEndDialog(H, old) {
  const { dialog, esc, api, toast } = H;
  const d = dialog('⏰ Coaching-Notizen: Schuljahr vorbei', `<p>Gesprächsnotizen und Fragebögen werden nur ein Schuljahr aufbewahrt. Bitte <b>verschlüsselt exportieren</b> (Datei mit Passphrase, z. B. für den Schul-Safe) und danach <b>löschen</b>. probe löscht nichts von selbst und erinnert dich bei jeder Anmeldung.</p>
    <table class="c-table">${old.map(c => `<tr><td><b>${esc(c.klasse)}</b> · ${esc(c.titel)}<br><span class="help">${esc(c.schuljahr)} · ${c.n_done} Gespräche</span></td><td>${c.exported ? `<span class="chip good">⇩ exportiert ${esc(deDate(new Date(c.exported * 1000)))}</span>` : '<span class="chip warn">nicht exportiert</span>'}</td><td><button class="btn sm danger" data-del="${c.id}">Löschen</button></td></tr>`).join('')}</table>
    <div class="btns" style="margin-top:14px"><button class="btn pri" data-exp>⇩ Alle verschlüsselt exportieren</button><button class="btn" data-close>Später erinnern</button></div>`, { wide: true });
  d.el.onclick = async e => {
    if (e.target.closest('[data-exp]')) { d.close(); await exportDialog(H, old.map(c => c.id)); return; }
    const b = e.target.closest('[data-del]'); if (!b) return;
    const c = old.find(x => x.id === +b.dataset.del);
    if (!c.exported && !confirm(`${c.klasse} ist noch nicht exportiert. Trotzdem endgültig löschen?`)) return;
    if (!confirm(`Coaching ${c.klasse} „${c.titel}“ mit allen Fragebögen und Gesprächsnotizen endgültig löschen?`)) return;
    await api('c_delete', { id: c.id }); toast('🗑 gelöscht'); b.closest('tr').remove();
  };
}

/* ---------- Anlegen und Bearbeiten ---------- */
/** Vorlagen der Schule (freigegeben) als Auswahl; die gerade benutzte bleibt wählbar */
async function schoolTpls(H) { // aktive Bögen je Art (Beispiele und Vorlagen der Schule) mit dem Standard der Schulberatung
  let r = { templates: [], cfg: {} }; try { r = await H.api('ct_list'); } catch (e) { }
  return { reflexion: tplCatalog(r.templates, r.cfg, 'reflexion'), gespraech: tplCatalog(r.templates, r.cfg, 'gespraech') };
}
export async function coachingForm(H, D, preClass = null) {
  const { S, api, K, dialog, esc, field, toast, withBusy, parseNames } = H, c = D?.c;
  const CAT = await schoolTpls(H), sel = (kind, cur) => {
    const L = CAT[kind].filter(v => v.active || v.id === cur); if (cur && !L.some(v => v.id === cur)) L.push({ id: cur, label: (kind === 'reflexion' ? D.rTpl : D.gTpl)?.label || cur });
    const def = cur || CAT[kind].find(v => v.std)?.id;
    return L.map(v => `<option value="${v.id}"${def === v.id ? ' selected' : ''}>${esc(v.label)}</option>`).join('');
  };
  const names = D ? D.R.map(r => `${r.n}, ${r.v}`).join('\n') : '';
  let CL = []; try { CL = (await api('cl_list')).classes; } catch (e) { }
  let classId = c?.class_id ?? preClass ?? null;
  // Stammklassen aus dem Schülerverzeichnis (Admin liest sie ein; Namen nur mit dem Lehrkräfte-Schlüssel lesbar) – neuestes Schuljahr
  let SK = [], tkOk = true;
  if (!c) { try { const L = (await api('st_list')).klassen.filter(k => +k.n > 0), sj = L.map(k => k.schuljahr).sort().pop();
    SK = L.filter(k => k.schuljahr === sj).sort((a, b) => a.name.localeCompare(b.name, 'de', { numeric: true }));
    if (SK.length) tkOk = !!(await (await import('./sol.js')).teacherKey(H, false).catch(() => null)); } catch (e) { } }
  const WAIT = '🔑 <b>Gleich geht’s los:</b> Dein Konto wird gerade freigeschaltet. Sobald der Admin es bestätigt hat, siehst du hier die Namen der Klasse – schau einfach etwas später wieder vorbei. Du kannst die Namen auch selbst eintragen.';
  CL = CL.sort((a, b) => (b.schuljahr || '').localeCompare(a.schuljahr || '') || a.name.localeCompare(b.name, 'de', { numeric: true }));
  const { namesToolsHtml, namesTools } = await import('./kmodul.js');
  let users = []; try { users = (await api('c_colleagues')).users; } catch (e) { }
  const was = (D?.M || []).filter(m => !m.owner).map(m => m.id); let cos = [...was]; // weitere Coaches (Kolleg:innen)
  const d = dialog(c ? `Coaching ${esc(c.klasse)} bearbeiten` : 'Neues Coaching', `
    ${SK.length ? field('Stammklasse', `<select id="csk"><option value="">– Klasse wählen –</option>${SK.map(k => `<option value="${k.id}">${esc(k.name)} (${k.n} Kinder)</option>`).join('')}</select>`, 'Aus dem Schülerverzeichnis der Schule – übernimmt Klasse und alle Namen; danach kannst du noch Namen ändern.') + `<p class="c-wait" id="cskw"${tkOk ? ' hidden' : ''}>${WAIT}</p>` : ''}
    ${CL.length ? field(SK.length ? 'Oder aus meinen Kursen' : 'Aus meinen Kursen', `<select id="ccl"><option value="">– Namen selbst eintragen –</option>${CL.map(x => `<option value="${x.id}"${x.id === classId ? ' selected' : ''}>${esc(x.name)}${x.fach ? ' · ' + esc(x.fach) : ''} (${x.roster_n ? x.roster_n + ' Namen' : 'noch keine Namen'}, ${esc(x.schuljahr)})</option>`).join('')}</select>`, 'Übernimmt Klasse und Namensliste; danach kannst du noch Namen ändern.') : ''}
    <div class="row">${field('Klasse', `<input type="text" id="kl" value="${esc(c?.klasse || '')}" placeholder="z. B. 7c">`)}${field('Titel', `<input type="text" id="ti" value="${esc(c?.titel || `Lerncoaching ${new Date().getMonth() >= 1 && new Date().getMonth() < 7 ? '2' : '1'}. Halbjahr`)}">`)}</div>
    ${users.length ? `<div class="f c-coaches"><span>Coaches <span class="help">– teilen sich die Kinder: alle sehen alle Fragebögen, Gesprächsnotizen bleiben bei ihrer Verfasserin</span></span>
      <div id="cco"></div><button type="button" class="btn sm" id="cadd">＋ Kollegin oder Kollegen hinzufügen</button></div>` : ''}
    <div class="row">${field('Selbstreflexion der Schüler:innen', `<select id="vo">${sel('reflexion', c?.vorlage)}</select>`)}${field('Gesprächsbogen', `<select id="gb">${sel('gespraech', c?.gbogen)}</select>`)}</div>
    ${field('Klassenliste', `<textarea id="nl" rows="7" placeholder="Nachname, Vorname – je Zeile, oder CSV einfügen">${esc(names)}</textarea>`, 'Wird verschlüsselt gespeichert. Für jede:n entsteht ein persönlicher QR-Code; bei gleichen Namen bleiben gedruckte Codes gültig.')}
    ${namesToolsHtml(H, CL.filter(x => x.roster_n))}
    <div class="err" id="err"></div><button class="btn pri" id="go">${c ? 'Speichern' : 'Anlegen'}</button>`, { wide: true });
  $('#ccl', d.el) && ($('#ccl', d.el).onchange = async ev => {
    classId = +ev.target.value || null; if (!classId) return; if ($('#csk', d.el)) $('#csk', d.el).value = '';
    try { const { loadClass } = await import('./klassen.js'), K2 = await loadClass(H, classId); $('#kl', d.el).value = K2.c.name; if (K2.roster.length) $('#nl', d.el).value = K2.roster.map(r => `${r.n}, ${r.v}`).join('\n'); }
    catch (er) { toast('⚠ ' + esc(er.message)); }
  });
  $('#csk', d.el) && ($('#csk', d.el).onchange = async ev => {
    const k = SK.find(x => x.id === +ev.target.value); if (!k) return;
    if ($('#ccl', d.el)) $('#ccl', d.el).value = ''; classId = null;
    try { const { stKinder } = await import('./stammkurs.js'), L = await stKinder(H, k);
      $('#kl', d.el).value = k.name; $('#nl', d.el).value = L.map(r => `${r.n}, ${r.v}`).join('\n'); $('#cskw', d.el).hidden = true; toast(`✓ ${L.length} Namen aus ${esc(k.name)} übernommen`); }
    catch (er) { ev.target.value = ''; if (/Schlüssel/.test(er.message)) $('#cskw', d.el).hidden = false; else toast('⚠ ' + esc(er.message)); }
  });
  if (preClass && !c && $('#ccl', d.el)) $('#ccl', d.el).dispatchEvent(new Event('change'));
  namesTools(H, d.el, { ta: $('#nl', d.el) });
  const drawCo = () => { if (!$('#cco', d.el)) return;
    $('#cco', d.el).innerHTML = `<div class="c-co"><span class="chip good">${esc(c && D.M.find(m => m.owner)?.name || S.user.name || S.user.kuerzel)} · legt an</span></div>` + cos.map((id, i) => `<div class="c-co"><select data-ci="${i}"><option value="">– Kollegin/Kollegen wählen –</option>${users.filter(u => u.id === id || !cos.includes(u.id)).map(u => `<option value="${u.id}"${u.id === id ? ' selected' : ''}>${esc(u.name || u.kuerzel)} (${esc(u.kuerzel)})</option>`).join('')}</select><button type="button" class="btn sm ghost" data-cx="${i}" title="entfernen">✕</button></div>`).join(''); };
  if ($('#cco', d.el)) {
    drawCo();
    $('#cadd', d.el).onclick = () => { cos.push(0); drawCo(); };
    d.el.addEventListener('change', e => { const s = e.target.closest('[data-ci]'); if (s) { cos[+s.dataset.ci] = +s.value || 0; drawCo(); } });
    d.el.addEventListener('click', e => { const b = e.target.closest('[data-cx]'); if (b) { cos.splice(+b.dataset.cx, 1); drawCo(); } });
  }
  $('#go', d.el).onclick = async () => {
    const klasse = $('#kl', d.el).value.trim(), L = parseNames($('#nl', d.el).value);
    if (!klasse) { $('#err', d.el).textContent = 'Bitte die Klasse angeben.'; return; }
    if (!L.length) { $('#err', d.el).textContent = 'Bitte die Klassenliste einfügen.'; return; }
    const old = new Map((D?.R || []).map(r => [`${r.n}|${r.v}`.toLowerCase(), r.t]));
    const R = L.map(r => ({ v: r.v, n: r.n, t: old.get(`${r.n}|${r.v}`.toLowerCase()) || newToken() }));
    const keep = (D?.R || []).filter(r => (r.sub || r.note) && !R.some(x => x.t === r.t)); // wer schon Fragebogen oder Gespräch hat, bleibt
    if (keep.length && !confirm(`${keep.map(fullName).join(', ')} ${keep.length === 1 ? 'steht' : 'stehen'} nicht mehr in der Liste, ${keep.length === 1 ? 'hat' : 'haben'} aber schon Fragebogen oder Gespräch – ${keep.length === 1 ? 'bleibt' : 'bleiben'} deshalb in der Liste. Weiter?`)) return;
    R.push(...keep.map(r => ({ v: r.v, n: r.n, t: r.t })));
    const co = [...new Set(cos.filter(Boolean))];
    try {
      const r = await withBusy('verschlüsselt …', async () => {
        // Coaching-Schlüssel: neu beim Anlegen; ein bisheriges Coaching bekommt ihn, sobald es geteilt wird (Klassenliste und Fragebögen neu verschlüsselt)
        let pub = c?.pub_key || null, priv = c?.pub_key ? D.ck : null;
        if (!pub && (!c || co.length)) { const kp = await K.newKeyPair(); pub = kp.pub; priv = kp.priv; }
        const kenc = async uPub => K.seal(uPub, { k: await K.exportPrivB64(priv) });
        if (c && !c.pub_key && pub) await api('c_rekey', { id: c.id, pub_key: pub, key_enc: await kenc(S.keys.pub_key), roster_enc: await K.seal(pub, R),
          subs: await Promise.all(D.raw.map(async s => ({ tid: s.tid, identity_enc: await K.seal(pub, s.idn), answers_enc: await K.seal(pub, s.ans) }))) });
        const r = await api('c_save', { id: c?.id, klasse, titel: $('#ti', d.el).value.trim(), vorlage: $('#vo', d.el).value, gbogen: $('#gb', d.el).value,
          ...(!c && pub ? { pub_key: pub, key_enc: await kenc(S.keys.pub_key) } : {}),
          roster_enc: await K.seal(pub || S.keys.pub_key, R), roster_n: R.length, tids: await Promise.all(R.map(x => tidOf(x.t))), class_id: classId || 0 });
        if (pub && (co.length || was.length) && (co.length !== was.length || co.some(x => !was.includes(x))))
          await api('c_members', { id: r.coaching.id, members: await Promise.all(co.map(async uid => ({ user_id: uid, key_enc: was.includes(uid) ? '' : await kenc(users.find(u => u.id === uid).pub_key) }))) });
        return r;
      });
      d.close(); toast('✓ gespeichert'); if (location.hash === '#/c/' + r.coaching.id) viewCoaching(H, r.coaching.id); else location.hash = '#/c/' + r.coaching.id;
    } catch (e) { $('#err', d.el).textContent = e.message; }
  };
}

/* ---------- Ein Coaching: Klassen-Dashboard ---------- */
export async function viewCoaching(H, id) {
  const { S, api, main, esc, toast } = H;
  main.innerHTML = tabsHtml('c', S) + '<p class="help">entschlüsselt …</p>';
  await syncPending(H, id);
  let D; try { D = await load(H, id); } catch (e) { main.innerHTML = tabsHtml('c', S) + `<p class="err">${esc(e.message)}</p>`; return; }
  api('c_list').then(r => reqCount(H, r.coachings)).catch(() => { });
  const { c, rTpl, gTpl } = D, own = c.role !== 'coach', byN = (a, b) => a.n.localeCompare(b.n, 'de') || a.v.localeCompare(b.v, 'de');
  const P = D.shared ? [...people(D).filter(x => x.mine).sort(byN), ...people(D).filter(x => !x.mine).sort(byN)] : people(D); // meine Kinder oben
  const openReq = tid => D.req.find(q => q.tid === tid && q.status === 'offen');
  const sq = questions(rTpl).find(q => q.t === 'scale'), wq = questions(gTpl).find(q => q.t === 'date'), wid = wq?.id || 'wieder', wv = x => x.note?.data?.[wid];
  const subs = P.filter(x => x.sub), done = P.filter(x => x.note?.done), wieder = P.filter(wv).sort((a, b) => wv(a).localeCompare(wv(b)));
  const row = (x, i) => `<tr class="click${D.shared && !x.mine ? ' c-other' : ''}" data-p="${i}"><td><b>${esc(fullName(x))}</b>${x.unknown ? ' <span class="chip warn" title="Nicht in der Klassenliste">?</span>' : ''}${D.shared ? ` <span class="chip c-coach${x.mine ? ' good' : ''}">${x.mine ? 'coache ich' : esc(D.name(x.coach))}</span>` : ''}${openReq(x.tid) ? ' <span class="chip warn">📨 Anfrage</span>' : ''}</td>
    <td>${x.sub ? `<span class="chip good">✓ ${esc(deDate(new Date(x.sub.at)))}</span>` : '<span class="help">–</span>'}</td>
    <td>${sq && x.sub?.answers?.[sq.id] != null ? `<b>${esc(x.sub.answers[sq.id])}</b>/${esc(sq.max)}` : '<span class="help">–</span>'}</td>
    <td>${!x.mine && D.shared ? (x.coachDone ? `<span class="chip">💬 bei ${esc(D.name(x.coach))}</span>` : x.coachNotes ? '<span class="help">begonnen</span>' : '<span class="help">offen</span>') : x.note?.done ? `<span class="chip good">💬 ${esc(deDate(x.note.datum))}</span>` : x.note ? '<span class="chip warn">begonnen</span>' : '<span class="help">offen</span>'}</td>
    <td>${wv(x) ? esc(deDate(wv(x))) : ''}</td>
    <td>${x.note?.data?.weitergabe ? (x.note.data.weitergabe.startsWith('Ja') ? '<span class="chip good">Ja</span>' : '<span class="chip">Nein</span>') : ''}</td></tr>`;
  main.innerHTML = `${tabsHtml('c', S)}<p><a href="#/coaching">‹ Alle Coachings</a></p>
    <h1>Klasse ${esc(c.klasse)} · ${esc(c.titel || 'Lerncoaching')}</h1>
    <p class="sub">${esc(rTpl?.label)} · ${esc(gTpl?.label)} · Schuljahr ${esc(c.schuljahr)} <span class="c-lock">🔒 ${D.shared ? `nur für die Coaches lesbar: ${D.M.map(m => esc(m.name)).join(', ')} – Gesprächsnotizen nur für ihre Verfasserin` : 'nur für dich lesbar'}</span></p>
    <div class="bar"><button class="btn pri" id="qr">QR-Codes (PDF)${D.shared ? ' – meine' : ''}</button>${own ? `<label class="ck"><input type="checkbox" id="op"${c.open ? ' checked' : ''}> Fragebogen offen</label>` : ''}
      <span class="sp"></span>${own && D.shared ? '<button class="btn" id="zu">👥 Zuteilung</button>' : ''}<button class="btn" id="pr">🖨 Drucken</button>${own ? '<button class="btn" id="ex">⇩ Export</button><button class="btn" id="ub">↪ Übergabe</button><button class="btn" id="sb">📊 An Schulberatung</button><button class="btn ghost" id="ed">Bearbeiten</button><button class="btn ghost danger" id="del">🗑</button>' : ''}</div>
    ${reqHtml(H, D)}
    ${S.user.is_demo && P.some(x => !x.sub && x.t) ? `<div class="c-hint"><b>Demo – so probierst du den ganzen Ablauf aus:</b><ol style="margin:6px 0 0">
      <li>Tippe auf <b>${esc(fullName(P.find(x => !x.sub && x.t)))}</b> → <b>QR-Code anzeigen</b> und scanne ihn mit einem zweiten Gerät (Handy oder iPad).</li>
      <li>Fülle dort die Selbstreflexion aus und schicke sie ab.</li><li>Hier <b>neu laden</b>, auf den Namen tippen → <b>Coachinggespräch starten</b>, Notizen machen, „Gespräch geführt“ ankreuzen.</li>
      <li><b>📊 An Schulberatung</b> einreichen und im Tab <b>Schulberatung</b> ansehen, was dort ankommt.</li></ol></div>` : ''}
    <div class="c-grid">
      <div class="card" style="grid-column:1/-1"><h2 style="margin-top:0">Schüler:innen <span class="help">${subs.length}/${D.R.length} Fragebögen · ${done.length}/${D.R.length} Gespräche</span></h2>
        <div style="overflow:auto"><table class="c-table"><tr><th>Name</th><th>Fragebogen</th><th>${esc(sq ? (sq.q.length > 22 ? sq.q.slice(0, 20) + '…' : sq.q) : 'Skala')}</th><th>Gespräch</th><th>Wiedervorlage</th><th>Weitergabe</th></tr>${P.map(row).join('')}</table></div>
        <p class="help">Tippe auf einen Namen: Fragebogen ansehen, QR-Code zeigen und Coachinggespräch starten.</p>
        ${own ? '<div class="bar" style="margin:10px 0 0"><input type="text" id="av" placeholder="Vorname" style="width:150px" autocomplete="off"><input type="text" id="an" placeholder="Nachname" style="width:170px" autocomplete="off"><button class="btn" id="add">＋ Schüler:in ergänzen</button><span class="sp"></span><button class="btn" id="csv">⤒ Klassenliste einlesen</button></div>' : ''}</div>
      <div class="card"><h2 style="margin-top:0">Klasse auf einen Blick <span class="help">aus ${subs.length} Fragebögen</span></h2>${statsHtml(rTpl, stats(rTpl, subs.map(x => x.sub.answers)))}</div>
      <div class="card"><h2 style="margin-top:0">Aus ${D.shared ? 'meinen ' : 'den '}Gesprächen <span class="help">${done.length} geführt</span></h2>${statsHtml(gTpl, stats(gTpl, P.filter(x => x.note).map(x => x.note.data || {})))}
        ${wieder.length ? `<h3>Wiedervorlagen</h3>${wieder.map(x => `<div class="st-b" style="grid-template-columns:110px 1fr"><b>${esc(deDate(wv(x)))}</b><span>${esc(fullName(x))}</span></div>`).join('')}` : ''}</div>
    </div>`;
  main.onclick = e => { if (reqClick(H, D, e)) return; const tr = e.target.closest('[data-p]'); if (tr) studentDialog(H, D, P[+tr.dataset.p]); };
  $('#qr').onclick = () => showPdf(qrPdf(c, D.shared ? D.R.filter(x => x.mine) : D.R, S.user.name || S.user.kuerzel), `QR-Codes_Coaching_${safe(c.klasse)}.pdf`);
  $('#pr').onclick = () => printPeople(H, D, P.filter(x => x.sub || x.note));
  $('#zu') && ($('#zu').onclick = () => assignDialog(H, D));
  if (!own) return; // Coaches: nur ansehen, eigene Kinder coachen, Kinder anfragen
  $('#op').onchange = async e => { await api('c_open', { id: c.id, open: e.target.checked }); toast(e.target.checked ? 'Fragebogen ist offen' : 'Fragebogen geschlossen – neue Abgaben werden abgelehnt'); };
  $('#ex').onclick = () => exportDialog(H, [c.id]);
  $('#ub').onclick = () => handoverDialog(H, D);
  $('#sb').onclick = () => reportDialog(H, D);
  $('#ed').onclick = () => coachingForm(H, D);
  const addOne = async () => {
    const v = $('#av').value.trim(), n = $('#an').value.trim();
    if (!v && !n) { $('#av').focus(); return; }
    if (D.R.some(r => `${r.v}|${r.n}`.toLowerCase() === `${v}|${n}`.toLowerCase())) { toast(`⚠ ${esc(v)} ${esc(n)} steht schon in der Liste`); return; }
    await saveRoster(H, D, [...D.R, { v, n, t: newToken() }].sort((a, b) => a.n.localeCompare(b.n, 'de') || a.v.localeCompare(b.v, 'de')));
    toast(`✓ ${esc(v)} ${esc(n)} ergänzt – QR-Code: auf den Namen tippen`, 5000); viewCoaching(H, c.id);
  };
  $('#add').onclick = addOne; $('#an').onkeydown = e => { if (e.key === 'Enter') addOne(); }; $('#av').onkeydown = e => { if (e.key === 'Enter') $('#an').focus(); };
  $('#csv').onclick = () => H.pickFile('.csv,.txt,text/csv,text/plain', async f => { if (await importRoster(H, D, H.parseNames(await f.text()))) viewCoaching(H, c.id); });
  $('#del').onclick = async () => {
    if (!confirm(`Coaching ${c.klasse} „${c.titel}“ löschen?`)) return;
    if (!confirm(`Bist du sicher? Alle Fragebögen und Gesprächsnotizen werden endgültig gelöscht.${c.exported ? '' : '\n\nDu hast dieses Coaching noch nicht exportiert.'}`)) return;
    await api('c_delete', { id: c.id }); toast('🗑 gelöscht'); location.hash = '#/coaching';
  };
}

/* ---------- Geteiltes Coaching: Anfragen „Mir zuteilen“ und Zuteilung ---------- */
/** offene Anfragen an mich – Zähler am Reiter „Coaching“ und Hinweis auf der Startseite */
function reqCount(H, L) { const n = (L || []).reduce((s, c) => s + (+c.req_in || 0), 0); if (n !== (H.S.cReq || 0)) { H.S.cReq = n; H.drawWho?.(); } }
function reqHtml(H, D) {
  const { esc } = H, who = tid => { const x = people(D).find(p => p.tid === tid); return x ? fullName(x) : '?'; }, me = D.me;
  const inc = D.req.filter(q => q.status === 'offen' && q.to_id === me), out = D.req.filter(q => q.status === 'offen' && q.from_id === me);
  const res = D.req.filter(q => (q.status === 'angenommen' || q.status === 'abgelehnt') && q.from_id === me);
  const gone = D.req.filter(q => q.status === 'direkt' && q.to_id === me); // ohne meine Notizen direkt übernommen
  if (!inc.length && !out.length && !res.length && !gone.length) return '';
  return `<div class="card c-req">${inc.map(q => `<div class="c-rq"><span>📨 <b>${esc(D.name(q.from_id))}</b> möchte <b>${esc(who(q.tid))}</b> übernehmen.</span><span class="sp"></span>
      <button class="btn sm pri" data-rq="${q.id}" data-a="mit">Übergeben – mit meinen Notizen</button><button class="btn sm" data-rq="${q.id}" data-a="ohne">Übergeben – ohne Notizen</button><button class="btn sm ghost" data-rq="${q.id}" data-a="nein">Ablehnen</button></div>`).join('')}
    ${out.map(q => `<div class="c-rq"><span>⏳ Deine Anfrage für <b>${esc(who(q.tid))}</b> liegt bei ${esc(D.name(q.to_id))}.</span><span class="sp"></span><button class="btn sm ghost" data-rqc="${q.id}">Zurückziehen</button></div>`).join('')}
    ${gone.map(q => `<div class="c-rq help">ℹ ${esc(D.name(q.from_id))} coacht jetzt <b>${esc(who(q.tid))}</b> (übernommen – du hattest zu dem Kind noch keine Gesprächsnotizen).</div>`).join('')}
    ${res.map(q => `<div class="c-rq help">${q.status === 'angenommen' ? `✓ ${esc(D.name(q.to_id))} hat dir <b>${esc(who(q.tid))}</b> übergeben${q.notes ? ' – mit den Gesprächsnotizen' : ' – ohne Gesprächsnotizen'}.` : `✗ ${esc(D.name(q.to_id))} hat deine Anfrage für <b>${esc(who(q.tid))}</b> abgelehnt.`}</div>`).join('')}</div>`;
}
function reqClick(H, D, e) {
  const { api, K, S, toast, withBusy } = H, b = e.target.closest('[data-rq],[data-rqc]'); if (!b) return false;
  (async () => {
    try {
      if (b.dataset.rqc) { await api('c_request', { id: D.c.id, cancel: +b.dataset.rqc }); toast('Anfrage zurückgezogen'); return viewCoaching(H, D.c.id); }
      const q = D.req.find(x => x.id === +b.dataset.rq), a = b.dataset.a, x = people(D).find(p => p.tid === q.tid), to = D.M.find(m => m.id === q.from_id);
      if (a === 'nein') { await api('c_decide', { id: D.c.id, rid: q.id, accept: false }); toast('Anfrage abgelehnt'); return viewCoaching(H, D.c.id); }
      if (!confirm(a === 'mit' ? `${fullName(x)} an ${to.name} übergeben – mit deinen Gesprächsnotizen? Sie sind danach nur noch bei ${to.name}.`
        : `${fullName(x)} an ${to.name} übergeben – ohne deine Gesprächsnotizen? Sie gelten dann nicht mehr; du siehst sie weiter, bis das Coaching gelöscht oder weitergegeben wird.`)) return;
      await withBusy('übergibt …', async () => {
        const transfer = a !== 'mit' ? [] : await Promise.all([...(x.note ? [{ id: x.noteId, note: x.note }] : []), ...x.recv].map(async n => ({ id: n.id, note_enc: await K.seal(to.pub_key, n.note) })));
        await api('c_decide', { id: D.c.id, rid: q.id, accept: true, notes: a === 'mit', transfer });
      });
      toast(`✓ ${H.esc(fullName(x))} übergeben`); viewCoaching(H, D.c.id);
    } catch (er) { toast('⚠ ' + H.esc(er.message)); }
  })();
  void S; return true;
}
/** Zuteilung durch die Anlegende: von Hand oder gewürfelt (gleichmäßig) – Kinder, zu denen ihr Coach schon Notizen hat, nur per Anfrage */
function assignDialog(H, D) {
  const { api, dialog, esc, toast, withBusy } = H, P = D.R.slice().sort((a, b) => a.n.localeCompare(b.n, 'de') || a.v.localeCompare(b.v, 'de'));
  const cur = new Map(P.map(x => [x.tid, x.coach])), locked = x => !!x.coachNotes;
  const dice = !D.assigned && !P.some(x => x.coachNotes || x.note); // Würfeln nur, solange nichts gespeichert und noch kein Gespräch begonnen ist
  const d = dialog('👥 Wer coacht wen?', `<p class="help">Alle Coaches sehen alle Fragebögen; die Gesprächsnotizen schreibt der zugeteilte Coach. Kinder mit Notizen wechseln nur über eine Anfrage („Mir zuteilen“).</p>
    <div class="btns" style="justify-content:flex-start;margin-bottom:10px">${dice ? '<button class="btn" id="wu">🎲 Würfeln</button><span class="help">verteilt alle freien Kinder gleichmäßig und zufällig – nur bis zum ersten Speichern</span>' : `<button class="btn" disabled>🎲 Würfeln</button><span class="help">🔒 ${D.assigned ? 'Die Zuteilung ist gespeichert' : 'Das Coaching hat schon begonnen'} – Würfeln ist gesperrt, damit niemandem Kinder weggewürfelt werden. Einzelne Kinder kannst du unten weiter von Hand umstellen.</span>`}</div>
    <div class="c-assign" id="al"></div><div class="btns"><span class="help" id="cnt"></span><span class="sp" style="flex:1"></span><button class="btn pri" id="go">Speichern</button></div>`, { wide: true });
  const draw = () => {
    $('#al', d.el).innerHTML = P.map(x => `<label class="c-as${locked(x) ? ' c-lockd' : ''}"><span>${esc(x.n)}, ${esc(x.v)}</span><select data-t="${x.tid}"${locked(x) ? ' disabled' : ''}>${D.M.map(m => `<option value="${m.id}"${cur.get(x.tid) === m.id ? ' selected' : ''}>${esc(m.name)}</option>`).join('')}</select>${locked(x) ? '<span class="help">hat Notizen</span>' : ''}</label>`).join('');
    $('#cnt', d.el).textContent = D.M.map(m => `${m.name}: ${[...cur.values()].filter(v => v === m.id).length}`).join(' · ');
  };
  draw();
  d.el.addEventListener('change', e => { const s = e.target.closest('[data-t]'); if (s) { cur.set(s.dataset.t, +s.value); draw(); } });
  if (dice) $('#wu', d.el).onclick = () => {
    const free = P.filter(x => !locked(x)).map(x => x.tid), n = D.M.length, load = new Map(D.M.map(m => [m.id, P.filter(x => locked(x) && cur.get(x.tid) === m.id).length]));
    for (let i = free.length - 1; i > 0; i--) { const j = crypto.getRandomValues(new Uint32Array(1))[0] % (i + 1); [free[i], free[j]] = [free[j], free[i]]; }
    for (const tid of free) { const m = [...load].sort((a, b) => a[1] - b[1] || Math.random() - .5)[0][0]; cur.set(tid, m); load.set(m, load.get(m) + 1); }
    void n; draw();
  };
  $('#go', d.el).onclick = async () => {
    const assign = {}; for (const x of P) if (!locked(x)) assign[x.tid] = cur.get(x.tid); // alle (auch unveränderte): danach gilt die Zuteilung als gespeichert
    try { const r = await withBusy('speichert …', () => api('c_assign', { id: D.c.id, assign })); d.close(); toast(`✓ Zuteilung gespeichert${r.skipped ? ` (${r.skipped} mit Notizen übersprungen)` : ''}`); viewCoaching(H, D.c.id); }
    catch (er) { toast('⚠ ' + esc(er.message)); }
  };
}

/** Klassenliste speichern (verschlüsselt); persönliche Schlüssel bleiben erhalten */
async function saveRoster(H, D, R) {
  const { S, api, K, withBusy } = H, c = D.c;
  await withBusy('Klassenliste wird verschlüsselt …', async () => api('c_save', { id: c.id, klasse: c.klasse, titel: c.titel, vorlage: c.vorlage, gbogen: c.gbogen,
    roster_enc: await K.seal(sealKey(H, c), R.map(r => ({ v: r.v, n: r.n, t: r.t }))), roster_n: R.length, tids: await Promise.all(R.map(x => tidOf(x.t))) }));
}
/** Klassenliste aus der Schulverwaltung: gleiche Namen behalten ihren QR-Code; wer schon Fragebogen oder Notizen hat, bleibt immer */
async function importRoster(H, D, L) {
  const { toast } = H;
  if (!L.length) { toast('⚠ In der Datei wurden keine Namen erkannt'); return false; }
  const key = r => `${r.v}|${r.n}`.toLowerCase(), old = new Map(D.R.map(r => [key(r), r])), neu = new Set(L.map(key));
  const keep = D.R.filter(r => !neu.has(key(r)) && (r.sub || r.note)), drop = D.R.filter(r => !neu.has(key(r)) && !r.sub && !r.note);
  const add = L.filter(r => !old.has(key(r)));
  if (!confirm(`Klassenliste einlesen: ${L.length} Namen.\n\n${add.length} neu${drop.length ? `, ${drop.length} entfallen (${drop.map(fullName).join(', ')})` : ''}${keep.length ? `\n${keep.length} bleiben, obwohl nicht in der Datei, weil schon Fragebogen oder Gespräch vorliegen (${keep.map(fullName).join(', ')})` : ''}.\n\nGedruckte QR-Codes bleiben für gleiche Namen gültig. Übernehmen?`)) return false;
  const R = [...L.map(r => old.get(key(r)) || { v: r.v, n: r.n, t: newToken() }), ...keep].sort((a, b) => a.n.localeCompare(b.n, 'de') || a.v.localeCompare(b.v, 'de'));
  await saveRoster(H, D, R); toast(`✓ Klassenliste übernommen${add.length ? ` – ${add.length} neu, QR-Codes über „QR-Codes (PDF)“ oder den Namen` : ''}`, 5000); return true;
}

function studentDialog(H, D, x) {
  const { dialog, esc, toast, api } = H, { c, rTpl, gTpl } = D, other = D.shared && !x.mine, rq = D.req.find(q => q.tid === x.tid && q.status === 'offen');
  let moved = false; // nach „Mir zuteilen“: beim Schließen die Übersicht neu laden
  const coach = esc(D.name(x.coach)), kid = esc(fullName(x));
  const d = dialog(esc(fullName(x)), `
    ${other ? `<div class="c-hint" style="margin-top:0" id="cmine">Coach: <b>${coach}</b>. ${rq ? (rq.from_id === D.me ? '⏳ Deine Anfrage läuft – sie liegt bei ' + coach + '. Zurückziehen kannst du sie oben im Coaching.' : `📨 ${esc(D.name(rq.from_id))} hat angefragt.`) : '<button class="btn sm" data-mine>Mir zuteilen …</button>'}</div>` : ''}
    <div class="btns" style="margin-bottom:12px" id="cbtns">${other ? '' : `<button class="btn pri" data-talk>💬 Coachinggespräch ${x.note ? 'fortsetzen' : 'starten'}</button>`}<button class="btn" data-print>🖨 Drucken</button>${x.t ? '<button class="btn" data-qr>▦ QR-Code anzeigen</button><button class="btn" data-qrpdf>QR-Blatt (PDF)</button><button class="btn ghost sm" data-link title="Für ein Kind, das sein Blatt nicht hat">Persönlichen Link kopieren</button>' : ''}</div>
    ${x.old.length ? `<details class="c-old"><summary>${x.old.length === 1 ? 'Frühere Notizen' : `${x.old.length} frühere Notizen`} – gelten nicht mehr (Kind ohne Notizen abgegeben), nur für dich sichtbar</summary>${x.old.map(o => `<p class="help">${o.from ? `von ${esc(o.from)} · ` : ''}${esc(deDate(o.note.datum))}</p>${viewHtml(gTpl, o.note.data || {})}`).join('')}</details>` : ''}
    ${x.sub ? `<p class="help">Fragebogen abgegeben am ${esc(new Date(x.sub.at).toLocaleString('de-DE'))}${x.sub.n > 1 ? ` (${x.sub.n}× gesendet, der neueste zählt)` : ''}</p>${viewHtml(rTpl, x.sub.answers)}` : '<p class="help">Noch kein Fragebogen abgegeben.</p>'}`, { wide: true, onClose: () => { if (moved) viewCoaching(H, c.id); } });
  const box = d.el.querySelector('#cmine');
  d.el.onclick = async e => {
    // „Mir zuteilen“: erst erklären (im Dialog, keine Browser-Rückfrage), dann Ergebnis im Dialog zeigen
    if (e.target.closest('[data-mine]')) {
      box.innerHTML = x.coachNotes
        ? `<p style="margin:0 0 8px"><b>${kid} dir zuteilen?</b> ${coach} hat schon Gesprächsnotizen zu ${kid}. ${coach} bekommt deshalb eine <b>Anfrage</b> (📨 am Reiter „Coaching“ und oben in diesem Coaching) und entscheidet: mit den Notizen übergeben, ohne Notizen übergeben oder ablehnen. Bis dahin bleibt ${kid} bei ${coach}.</p>
           <div class="btns" style="justify-content:flex-start"><button class="btn pri" data-mine-go>📨 Anfrage an ${coach} schicken</button><button class="btn ghost" data-mine-no>Abbrechen</button></div><p class="err" data-mine-err></p>`
        : `<p style="margin:0 0 8px"><b>${kid} dir zuteilen?</b> ${coach} hat zu ${kid} noch keine Gesprächsnotizen – ${kid} wechselt deshalb <b>sofort</b> zu dir. ${coach} sieht oben im Coaching einen Hinweis.</p>
           <div class="btns" style="justify-content:flex-start"><button class="btn pri" data-mine-go>Mir zuteilen</button><button class="btn ghost" data-mine-no>Abbrechen</button></div><p class="err" data-mine-err></p>`;
      return;
    }
    if (e.target.closest('[data-mine-no]')) { box.innerHTML = `Coach: <b>${coach}</b>. <button class="btn sm" data-mine>Mir zuteilen …</button>`; return; }
    const go = e.target.closest('[data-mine-go]');
    if (go) {
      go.disabled = true; go.textContent = '⏳ wird gesendet …'; const er0 = box.querySelector('[data-mine-err]'); er0.textContent = '';
      try {
        const r = await api('c_request', { id: c.id, tid: x.tid }); moved = true;
        box.innerHTML = r.direct
          ? `<p class="good" style="margin:0"><b>✓ ${kid} ist jetzt dir zugeteilt.</b> ${coach} sieht einen Hinweis. Schließ den Dialog – in der Liste steht ${kid} jetzt oben bei „coache ich“, das Coachinggespräch startest du über den Namen.</p>`
          : `<p class="good" style="margin:0"><b>📨 Anfrage an ${coach} geschickt.</b> Sobald ${coach} entscheidet, siehst du das Ergebnis oben in diesem Coaching. Bis dahin steht dort „⏳ Deine Anfrage …“ – dort kannst du sie auch zurückziehen.</p>`;
        toast(r.direct ? `✓ ${kid} ist jetzt dir zugeteilt` : `📨 Anfrage an ${coach} geschickt`);
      } catch (er) { go.disabled = false; go.textContent = x.coachNotes ? `📨 Anfrage an ${D.name(x.coach)} schicken` : 'Mir zuteilen'; er0.textContent = '⚠ ' + er.message; }
      return;
    }
    if (e.target.closest('[data-talk]')) { d.close(); if (!x.note && H.recGate && !await H.recGate('deinem ersten Coaching-Gespräch')) return; talk(H, D, x); }
    if (e.target.closest('[data-print]')) printPeople(H, D, [x]);
    if (e.target.closest('[data-qr]')) dialog(`QR-Code für ${esc(fullName(x))}`, `<div style="text-align:center"><div class="qrbox" style="width:min(340px,80vw);margin:0 auto">${qrSvg(personalLink(c.code, x), { title: 'Persönlicher QR-Code' })}</div><p><b>${esc(fullName(x))}</b> · Klasse ${esc(c.klasse)}</p><p class="help">Nur diesem Kind zeigen – der Code öffnet seinen persönlichen Fragebogen.</p></div>`);
    if (e.target.closest('[data-qrpdf]')) showPdf(qrPdf(c, [x], H.S.user.name || H.S.user.kuerzel), `QR-Code_${safe(fullName(x))}.pdf`);
    if (e.target.closest('[data-link]')) { try { await navigator.clipboard.writeText(personalLink(c.code, x)); toast('📋 Link kopiert – nur an dieses Kind geben'); } catch (er) { prompt('Persönlicher Link:', personalLink(c.code, x)); } }
  };
}

/* ---------- Coachinggespräch: links Notizen (Gesprächsbogen), rechts der Fragebogen ---------- */
function talk(H, D, x) {
  const { S, api, K, esc, toast } = H, { c, rTpl, gTpl } = D;
  const note = x.note || { v: 1, gbogen: gTpl.id, datum: today(), done: false, data: { ...(x.sub?.answers?.wohl ? { wohl: x.sub.answers.wohl } : {}) } };
  const el = document.createElement('div'); el.className = 'c-talk';
  el.innerHTML = `<header><b>💬 ${esc(fullName(x))}</b><span class="help">Klasse ${esc(c.klasse)}</span>
      <label class="ck">Datum <input type="date" id="tdat" value="${esc(note.datum || today())}" style="width:auto"></label>
      <label class="ck"><input type="checkbox" id="tdone"${note.done ? ' checked' : ''}> Gespräch geführt</label><span class="sp"></span>
      <span class="c-save" id="tsv">🔒 wird verschlüsselt gespeichert</span><button class="btn sm" id="tpr">🖨</button><button class="btn sm pri" id="tok">Fertig</button></header>
    <div class="panes"><div class="pane kid"><div class="ph"><img class="owl" alt=""><h2>Selbstreflexion von ${esc(x.v || x.n)}</h2>${x.sub ? `<p class="help">abgegeben am ${esc(deDate(new Date(x.sub.at)))}</p></div>${viewHtml(rTpl, x.sub.answers)}` : '<p class="help">Kein Fragebogen abgegeben.</p></div>'}
        ${(x.recv || []).map(o => `<h2>Übernommene Notizen von ${esc(o.from)}</h2><p class="help">${esc(deDate(o.note.datum))}${o.note.done ? ' · Gespräch geführt' : ''}</p>${viewHtml(gTpl, o.note.data || {})}`).join('')}</div>
      <div class="pane mine"><div class="ph"><h2>Gesprächsnotizen</h2><p class="help">${esc(gTpl.label)} – speichert automatisch.</p></div><form class="cform" id="tf" autocomplete="off">${formHtml(gTpl, note.data, 'g_')}</form></div></div>`;
  document.body.append(el); document.body.style.overflow = 'hidden';
  // Lumi-Eule und Sternenhimmel für die Seite des Kindes (wie im Schülerbogen)
  import('../vendor/pathfinder/core/pathfinder.js').then(m => { $('.owl', el).src = m.LUMI_OWL; el.style.setProperty('--ct-stars', `url(${m.LUMI_STARS})`); el.style.setProperty('--ct-stars-n', `url(${m.LUMI_STARS_NACHT || m.LUMI_STARS})`); }).catch(() => { });
  let timer = null, saving = null, dirty = false, localAt = 0, localQ = Promise.resolve();
  const LK = `cn|${S.user.id}|${c.id}|${x.tid}`;
  // Sofort verschlüsselt auf dem Gerät sichern (IndexedDB) – übersteht Stromausfall und WLAN-Ausfall; gelöscht, sobald der Server es hat
  const local = () => { collect(); const snap = { ...note, data: { ...note.data } }; localAt = snap.updated;
    localQ = localQ.then(async () => { try { await idbPut({ k: LK, uid: S.user.id, cid: c.id, tid: x.tid, at: snap.updated, done: !!snap.done, note_enc: await K.seal(S.keys.pub_key, snap) }); } catch (e) { } }); };
  const collect = () => { note.data = readForm($('#tf', el), gTpl, 'g_'); note.datum = $('#tdat', el).value || today(); note.done = $('#tdone', el).checked; note.updated = Date.now(); };
  const save = async () => {
    clearTimeout(timer); timer = null; if (!dirty) return saving; dirty = false; collect();
    $('#tsv', el).textContent = 'speichert …';
    saving = (async () => {
      const sent = note.updated;
      try { await api('c_note', { id: c.id, tid: x.tid, note_enc: await K.seal(S.keys.pub_key, note), done: note.done }); x.note = { ...note }; $('#tsv', el).textContent = `🔒 gespeichert ${new Date().toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })}`;
        await localQ; if (localAt <= sent) { try { await idbDel(LK); } catch (e) { } } }
      catch (e) { dirty = true; $('#tsv', el).innerHTML = `<span class="err">⚠ nicht beim Server: ${esc(e.message)} – verschlüsselt auf diesem Gerät gesichert</span>`; }
    })();
    return saving;
  };
  let ltimer = null;
  const later = () => { dirty = true; $('#tsv', el).textContent = '…'; clearTimeout(timer); timer = setTimeout(save, 1200); clearTimeout(ltimer); ltimer = setTimeout(local, 250); };
  el.addEventListener('input', later); el.addEventListener('change', later);
  if (!x.note) { dirty = true; save(); } // Gespräch begonnen
  $('#tpr', el).onclick = async () => { await save(); printPeople(H, D, [x]); };
  $('#tok', el).onclick = async () => {
    await save(); await localQ; if (dirty && !confirm('Die letzten Änderungen sind noch nicht beim Server, aber verschlüsselt auf diesem Gerät gesichert. probe lädt sie nach, sobald wieder Verbindung besteht. Schließen?')) return;
    el.remove(); document.body.style.overflow = ''; viewCoaching(H, c.id);
  };
}

/* ---------- Drucken (für den Schul-Safe und Leerbögen) ---------- */
/** fertige Druckseiten (.pp) über den Druckdialog ausgeben (A4) */
function printPages(html) {
  druck('cprint', 'c-printing', html);
}
function printPeople(H, D, list) {
  const { S, toast } = H, { c, rTpl, gTpl } = D;
  if (!list.length) { toast('Noch nichts zum Drucken – es gibt weder Fragebögen noch Gesprächsnotizen.'); return; }
  const coach = S.user.name || S.user.kuerzel;
  printPages(list.map(x => (x.sub ? printHtml(rTpl, x.sub.answers, { name: fullName(x), klasse: c.klasse, datum: deDate(new Date(x.sub.at)) }) : '')
    + (x.note ? printHtml(gTpl, x.note.data || {}, { name: fullName(x), klasse: c.klasse, datum: deDate(x.note.datum), coach }) : '')).join(''));
}

/* ---------- QR-Codes (A4 je Schüler:in) ---------- */
function qrPdf(c, R, coach) {
  const pdf = new Pdf(`QR-Codes Coaching ${c.klasse}`), MM = 72 / 25.4, M = 20 * MM, Q = 80 * MM;
  R.forEach((r, i) => {
    if (i) pdf.addPage();
    let y = M + 22;
    pdf.text(fit(fullName(r), 24, true, PAGE_W - 2 * M), M, y, 24, { bold: true }); y += 24;
    pdf.text(fit(`${c.titel || 'Lerncoaching'} · Klasse ${c.klasse} · bei ${coach}`, 12.5, false, PAGE_W - 2 * M), M, y, 12.5, { col: '#333333' }); y += 34;
    const lines = ['Vor deinem Coachinggespräch füllst du eine kurze Selbstreflexion aus.', 'Scanne dazu diesen QR-Code mit deinem iPad.', 'Deine Antworten werden verschlüsselt – nur deine Klassenleitung kann sie lesen.', 'Du musst nicht alles beantworten.'];
    for (const l of lines) { pdf.text(l, M, y, 12); y += 18; }
    const QM = qrMatrix(personalLink(c.code, r)), cs = Q / QM.length, qx = (PAGE_W - Q) / 2, qy = y + 20;
    pdf.color('#000000');
    QM.forEach((row, yy) => { let s0 = -1; for (let xx = 0; xx <= row.length; xx++) { const on = xx < row.length && row[xx]; if (on && s0 < 0) s0 = xx; if (!on && s0 >= 0) { pdf.ops.push(`${(qx + s0 * cs).toFixed(2)} ${(PAGE_H - qy - (yy + 1) * cs).toFixed(2)} ${((xx - s0) * cs).toFixed(2)} ${cs.toFixed(2)} re f`); s0 = -1; } } });
    y = qy + Q + 26;
    pdf.text('Dieser QR-Code gehört nur dir. Gib ihn nicht weiter.', PAGE_W / 2, y, 12, { bold: true, align: 'center' });
    pdf.text(`${fullName(r)} · ${c.klasse}`, PAGE_W / 2, PAGE_H - M / 2, 7, { col: '#a0a4ad', align: 'center' });
  });
  return pdf.bytes();
}

/* ---------- Export (eigenes Archiv, Jahresende) ---------- */
async function exportDialog(H, ids) {
  const { S, api, K, dialog, esc, toast, withBusy } = H;
  const d = dialog('⇩ Coaching verschlüsselt exportieren', `<p>Die Datei enthält Klassenliste, Fragebögen und Gesprächsnotizen – verschlüsselt (AES-256-GCM). Öffnen kannst <b>du</b> sie in probe mit deinem Konto und – auch ohne Konto – mit deinem <b>Wiederherstellungscode</b>. Der Schulschlüssel öffnet Coaching-Dateien nicht.</p>
    <details class="opt-pp"><summary>Zusätzlich mit Passphrase (optional)</summary><p class="help">Nur nötig, wenn jemand anderes die Datei öffnen soll. Für eine Übergabe an die nächste Klassleitung gibt es „↪ Übergabe“.</p>
    ${H.field('Passphrase (mindestens 12 Zeichen)', '<input type="password" id="pp1" autocomplete="new-password">')}${H.field('Passphrase wiederholen', '<input type="password" id="pp2" autocomplete="new-password">', 'Notiere sie getrennt von der Datei, z. B. im Schul-Safe.')}</details>
    <div class="err" id="err"></div><button class="btn pri" id="go">Exportieren</button>`);
  $('#go', d.el).onclick = async () => {
    const p1 = $('#pp1', d.el).value, p2 = $('#pp2', d.el).value;
    if (p1 && p1.length < 12) { $('#err', d.el).textContent = 'Die Passphrase braucht mindestens 12 Zeichen – oder lass sie leer.'; return; }
    if (p1 !== p2) { $('#err', d.el).textContent = 'Die beiden Eingaben sind verschieden.'; return; }
    try {
      const file = await withBusy('verschlüsselt …', async () => {
        const items = [];
        for (const id of ids) { const D = await load(H, id); items.push({ meta: D.c, people: people(D).map(x => ({ v: x.v, n: x.n, sub: x.sub || null, note: x.note || null })) }); }
        const A = await K.archiveSeal({ probe: 'coaching', v: 1, exported: Date.now(), von: S.user.name || S.user.kuerzel, items },
          { users: [{ role: 'lehrkraft', kuerzel: S.user.kuerzel, name: S.user.name, pub_key: S.keys.pub_key }], code: K.myCode(S), passphrase: p1, info: { art: 'coaching', klassen: items.map(i => i.meta.klasse) } });
        return { A, items };
      });
      const name = `Coaching_${safe(file.items.map(i => i.meta.klasse).join('-'))}_${safe(file.items[0]?.meta.schuljahr || '')}.probe-coaching.json`;
      download(name, JSON.stringify(file.A)); await api('c_exported', { ids }); d.close(); toast(`⇩ ${esc(name)} gespeichert`, 5000);
    } catch (e) { $('#err', d.el).textContent = e.message; }
  };
}

/* ---------- Übergabe an die nächste Klassleitung: nur mit „Ja“, nur weitergebbare Felder ----------
   Standard: per Klick an eine Kollegin bzw. einen Kollegen mit probe-Konto (verschlüsselt für ihren Schlüssel, liegt bis zur Übernahme auf dem Server).
   Zweiter Weg: Datei mit Passphrase (z. B. für jemanden ohne probe-Konto). */
async function handoverDialog(H, D) {
  const { S, api, K, dialog, esc, toast, withBusy } = H, { c, gTpl } = D;
  const ok = people(D).filter(x => x.note?.data?.weitergabe?.startsWith('Ja'));
  const fields = questions(gTpl).filter(q => q.w);
  let users = [], pend = []; try { users = (await api('c_colleagues')).users; } catch (e) { }
  try { pend = (await api('c_ho_list')).out; } catch (e) { }
  const who = u => `${esc(u.kuerzel)}${u.name ? ' · ' + esc(u.name) : ''}`;
  const d = dialog('↪ Übergabe an die nächste Klassleitung', `<p>Mit Einwilligung (<b>${ok.length}</b> von ${people(D).length} Schüler:innen): nur <b>${fields.map(q => esc(q.q.replace(/:$/, ''))).join(', ')}</b> – keine persönlichen Gesprächsnotizen, kein Fragebogen.</p>
    ${pend.length ? `<div class="c-ho-pend"><b>Noch nicht übernommen:</b>${pend.map(p => `<div class="c-ho-row"><span>an ${esc(p.an)} · ${esc(deDate(new Date(p.created * 1000)))}</span><button class="btn sm ghost" data-howd="${p.id}">Zurückziehen</button></div>`).join('')}</div>` : ''}
    ${ok.length ? `${H.field('Für die Kollegin / den Kollegen', `<select id="to"><option value="">– bitte wählen –</option>${users.map(u => `<option value="${u.id}">${who(u)}</option>`).join('')}</select>`, 'Verschlüsselt für das probe-Konto dieser Person – nur sie kann die Übergabe öffnen. Sie sieht sie im Coaching, bis sie sie übernimmt.')}
    <div class="err" id="err"></div><div class="btns"><button class="btn pri" id="go">↪ Per Klick übergeben</button></div>
    <details class="opt-pp"><summary>Stattdessen als Datei mit Passphrase</summary><p class="help">Für jemanden ohne probe-Konto: Die Datei gibst du selbst weiter (z. B. per AirDrop), die Passphrase getrennt davon.</p>
      ${H.field('Passphrase (mindestens 12 Zeichen)', '<input type="password" id="pp" autocomplete="new-password">')}<button class="btn" id="file">Übergabe-Datei erstellen</button></details>` : '<p class="help">Noch niemand hat der Weitergabe zugestimmt (Gesprächsbogen → Einwilligung „Ja“).</p>'}`);
  d.el.querySelectorAll('[data-howd]').forEach(b => b.onclick = async () => {
    if (!confirm('Übergabe zurückziehen? Die Kopie auf dem Server wird gelöscht – die Kollegin bzw. der Kollege sieht sie dann nicht mehr.')) return;
    try { await api('c_ho_done', { id: +b.dataset.howd }); b.closest('.c-ho-row').remove(); toast('Übergabe zurückgezogen'); } catch (e) { toast('⚠ ' + esc(e.message)); }
  });
  if (!ok.length) return;
  const payload = () => ({ probe: 'coaching-uebergabe', v: 1, klasse: c.klasse, schuljahr: c.schuljahr, von: S.user.name || S.user.kuerzel, created: Date.now(),
    entries: ok.map(x => ({ v: x.v, n: x.n, datum: x.note.datum, felder: fields.filter(q => x.note.data[q.id] !== undefined).map(q => ({ q: q.q, t: q.t, v: x.note.data[q.id] })) })) });
  $('#go', d.el).onclick = async () => {
    const u = users.find(x => String(x.id) === $('#to', d.el).value);
    if (!u) { $('#err', d.el).textContent = 'Wähle die Kollegin bzw. den Kollegen aus.'; return; }
    try {
      await withBusy('verschlüsselt …', async () => {
        const A = await K.archiveSeal(payload(), { users: [{ role: 'klassleitung', kuerzel: u.kuerzel, name: u.name, pub_key: u.pub_key }], info: { art: 'coaching-uebergabe' } });
        await api('c_ho_send', { to: u.id, data_enc: JSON.stringify(A) });
      });
      d.close(); toast(`↪ Übergabe an ${esc(u.kuerzel)} geschickt – sie bzw. er sieht sie im Coaching.`, 6000);
    } catch (e) { $('#err', d.el).textContent = e.message; }
  };
  $('#file', d.el).onclick = async () => {
    const pp = $('#pp', d.el).value;
    if (pp.length < 12) { $('#err', d.el).textContent = 'Die Passphrase braucht mindestens 12 Zeichen.'; return; }
    const A = await withBusy('verschlüsselt …', () => K.archiveSeal(payload(), { passphrase: pp, info: { art: 'coaching-uebergabe', klasse: c.klasse } }));
    download(`Uebergabe_Coaching_${safe(c.klasse)}_${safe(c.schuljahr)}.probe-coaching.json`, JSON.stringify(A)); d.close(); toast('↪ Übergabe-Datei erstellt – gib sie der neuen Klassleitung (z. B. per AirDrop), die Passphrase getrennt davon.', 6000);
  };
}

/** Übergaben an mich (per Klick): ansehen und übernehmen – übernehmen = als eigene verschlüsselte Datei sichern, dann löscht probe die Kopie auf dem Server */
async function hoBanner(H) {
  const { S, api, K, esc, toast, main } = H;
  let L; try { L = await api('c_ho_list'); } catch (e) { return; }
  if (S.cHo !== L.in.length) { S.cHo = L.in.length; H.drawWho?.(); }
  const box = main.querySelector('#hoBox'); if (!box || !L.in.length) return;
  box.innerHTML = `<div class="c-hint c-ho"><b>↪ ${L.in.length === 1 ? 'Eine Coaching-Übergabe wartet' : `${L.in.length} Coaching-Übergaben warten`} auf dich</b>${L.in.map(h => `<div class="c-ho-row"><span>von ${esc(h.von || 'einer früheren Lehrkraft')} · ${esc(deDate(new Date(h.created * 1000)))}</span><button class="btn sm pri" data-ho="${h.id}">Ansehen</button></div>`).join('')}</div>`;
  box.onclick = async e => {
    const b = e.target.closest('[data-ho]'); if (!b) return;
    const id = +b.dataset.ho; let data = null;
    try { const r = await api('c_ho_get', { id }); data = await K.archiveOpen(JSON.parse(r.data_enc), { priv: S.priv, pub: S.keys.pub_key }); } catch (er) { toast('⚠ ' + esc(er.message)); return; }
    if (data?.probe !== 'coaching-uebergabe') { toast('⚠ Die Übergabe lässt sich nicht öffnen.'); return; }
    showHandover(H, data, async () => {
      const A = await K.archiveSeal(data, { users: [{ role: 'lehrkraft', kuerzel: S.user.kuerzel, name: S.user.name, pub_key: S.keys.pub_key }], code: K.myCode(S), info: { art: 'coaching-uebergabe', klasse: data.klasse } });
      download(`Uebergabe_Coaching_${safe(data.klasse)}_${safe(data.schuljahr)}.probe-coaching.json`, JSON.stringify(A));
      await api('c_ho_done', { id }); toast('✓ Übergabe übernommen und als Datei gesichert (öffnen: Coaching → 📂 Datei öffnen).', 6000); hoBanner(H);
      if (!L.in.some(h => h.id !== id)) box.innerHTML = '';
    });
  };
}

/** Inhalt einer Übergabe anzeigen; mit take: Knopf „Übernehmen“ (Übergabe per Klick) */
function showHandover(H, data, take = null) {
  const { dialog, esc } = H;
  const d = dialog(`↪ Übergabe Klasse ${esc(data.klasse)}`, `<p class="help">von ${esc(data.von)} · Schuljahr ${esc(data.schuljahr)} · nur mit Einwilligung weitergegebene Ziele, Hilfen und Ergebnisse</p>
        ${data.entries.map(e => `<div class="card" style="margin:0 0 10px"><h3 style="margin:0 0 6px">${esc(fullName(e))}</h3><p class="help">Gespräch vom ${esc(deDate(e.datum))}</p>${e.felder.map(f => `<div class="cv-q"><div class="cv-l">${esc(f.q)}</div>${Array.isArray(f.v) ? f.v.map(v => `<span class="cv-chip">${esc(v)}</span>`).join(' ') : `<div class="cv-text">${esc(f.v)}</div>`}</div>`).join('')}</div>`).join('')}`, { wide: true });
  if (take) { d.el.querySelector('.body').insertAdjacentHTML('beforeend', `<div class="c-ho-take"><p class="help">Mit „Übernehmen“ sicherst du die Übergabe als verschlüsselte Datei (öffnen mit deinem Konto oder deinem Wiederherstellungscode) – danach löscht probe die Kopie auf dem Server.</p><div class="err" id="hoErr"></div><div class="btns"><button class="btn pri" id="hoTake">↪ Übernehmen und als Datei sichern</button><button class="btn ghost" id="hoLater">Später</button></div></div>`);
    d.el.querySelector('#hoLater').onclick = () => d.close();
    d.el.querySelector('#hoTake').onclick = async () => { try { await take(); d.close(); } catch (e) { d.el.querySelector('#hoErr').textContent = e.message; } };
  }
  return d;
}

/* ---------- Datei öffnen (eigener Export oder Übergabe) ---------- */
function openFile(H) {
  const { S, K, dialog, esc, pickFile, toast, withBusy } = H;
  pickFile('.json,application/json', async f => {
    let A; try { A = JSON.parse(await f.text()); } catch (e) { toast('⚠ Keine gültige Datei'); return; }
    let data = null;
    try { data = await K.archiveOpen(A, { priv: S.priv, pub: S.keys.pub_key }); } catch (e) { toast('⚠ ' + esc(e.message)); return; }
    if (!data) {
      const pp = prompt('Diese Datei ist nicht für dein Konto verschlüsselt. Passphrase oder Wiederherstellungscode:'); if (!pp) return;
      try { data = await withBusy('wird geöffnet …', () => K.archiveOpen(A, { passphrase: pp })); } catch (e) { }
      if (!data) { toast('⚠ Passphrase bzw. Code falsch oder Datei beschädigt', 5000); return; }
    }
    if (data.probe === 'coaching-uebergabe') { showHandover(H, data); return; }
    if (data.probe !== 'coaching') { toast('⚠ Das ist keine Coaching-Datei'); return; }
    const d = dialog('📂 Coaching-Export', data.items.map((it, i) => `<h3>Klasse ${esc(it.meta.klasse)} · ${esc(it.meta.titel)} <span class="help">${esc(it.meta.schuljahr)}</span> <button class="btn sm" data-pi="${i}">🖨 Drucken</button></h3>
      <table class="c-table">${it.people.map(p => `<tr><td>${esc(fullName(p))}</td><td>${p.sub ? '📝 Fragebogen' : ''}</td><td>${p.note ? `💬 ${esc(deDate(p.note.datum))}` : ''}</td></tr>`).join('')}</table>`).join(''), { wide: true });
    d.el.onclick = e => { const b = e.target.closest('[data-pi]'); if (!b) return; const it = data.items[+b.dataset.pi]; printPeople(H, { c: it.meta, rTpl: tplOf(it.meta, 'r'), gTpl: tplOf(it.meta, 'g') }, it.people.filter(p => p.sub || p.note)); };
  });
}

/* ---------- Anonymisierte Zahlen an die Schulberatung ---------- */
function reportData(D) {
  const { c, rTpl, gTpl } = D, P = people(D);
  return { v: 1, klasse: c.klasse, schuljahr: c.schuljahr, vorlage: c.vorlage, gbogen: c.gbogen, n: D.R.length,
    n_subs: P.filter(x => x.sub).length, n_done: P.filter(x => x.note?.done).length,
    refl: anon(stats(rTpl, P.filter(x => x.sub).map(x => x.sub.answers))), gespr: anon(stats(gTpl, P.filter(x => x.note?.done).map(x => x.note.data || {}))),
    ...(rTpl.own ? { rspec: rTpl } : {}), ...(gTpl.own ? { gspec: gTpl } : {}) };
}
async function reportDialog(H, D) {
  const { api, K, dialog, esc, toast, withBusy } = H, { c, rTpl, gTpl } = D;
  let B = []; try { B = (await api('c_berater')).users; } catch (e) { }
  const R = reportData(D);
  const d = dialog('📊 Anonymisierte Auswertung an die Schulberatung', `<p>Es gehen <b>nur Zahlen</b> zur Klasse ${esc(c.klasse)}: Verteilungen der Ankreuz-Fragen und Mittelwerte. <b>Keine Namen, keine Freitexte, keine Notizen.</b> Häufigkeiten von 1 oder 2 erscheinen nur als „1–2“, Mittelwerte erst ab 3 Antworten.</p>
    <p>Empfänger: ${B.length ? B.map(u => `<b>${esc(u.name || u.kuerzel)}</b>`).join(', ') + ' (für sie verschlüsselt)' : '<span class="err">Es ist noch keine Schulberatung eingerichtet (Admin → Lehrkraft → Schulberatung).</span>'}</p>
    ${c.reported ? `<p class="help">Schon eingereicht am ${esc(deDate(new Date(c.reported * 1000)))} – erneutes Einreichen ersetzt die Zahlen.</p>` : ''}
    <details><summary>Vorschau: genau das sieht die Schulberatung</summary><div class="c-grid" style="margin-top:10px"><div><h4>Selbstreflexion (${R.n_subs} von ${R.n})</h4>${statsHtml(rTpl, R.refl)}</div><div><h4>Gespräche (${R.n_done})</h4>${statsHtml(gTpl, R.gespr)}</div></div></details>
    <div class="err" id="err"></div><button class="btn pri" id="go"${B.length ? '' : ' disabled'}>Einreichen</button>`, { wide: true });
  $('#go', d.el).onclick = async () => {
    try {
      const enc = {}; await withBusy('verschlüsselt …', async () => { for (const u of B) enc[u.id] = await K.seal(u.pub_key, R); await api('c_report', { id: c.id, enc }); });
      d.close(); toast('📊 an die Schulberatung übermittelt'); viewCoaching(H, c.id);
    } catch (e) { $('#err', d.el).textContent = e.message; }
  };
}

/* ---------- Schulberatung: Zahlen nach Jahrgangsstufen ---------- */
export async function viewBerater(H) {
  const { S, api, K, main, esc } = H;
  main.innerHTML = tabsHtml('b', S) + '<p class="help">entschlüsselt …</p>';
  let L; try { L = (await api('c_reports')).reports; } catch (e) { main.innerHTML = tabsHtml('b', S) + `<p class="err">${esc(e.message)}</p>`; return; }
  const all = []; for (const r of L) { try { all.push({ ...r, d: await K.open(S.priv, r.enc) }); } catch (e) { } }
  let T = [], CFG = { aus: [], std: {}, ersetzt: {} }; try { const r = await api('ct_list'); T = r.templates; CFG = r.cfg || CFG; } catch (e) { }
  // Vorlage zu einem Kürzel: eingebaut oder die Schulvorlage, die im Bericht mitkam
  const tv = v => VORLAGEN[v] || all.find(r => r.d.vorlage === v && r.d.rspec)?.d.rspec, tg = g => VORLAGEN[g] || all.find(r => r.d.gbogen === g && r.d.gspec)?.d.gspec;
  const sjs = [...new Set(all.map(r => r.schuljahr))].sort().reverse(); let sj = H.S.bsj && sjs.includes(H.S.bsj) ? H.S.bsj : sjs[0];
  const draw = () => {
    const R = all.filter(r => r.schuljahr === sj), jg = [...new Set(R.map(r => r.jgst))].sort((a, b) => a - b);
    main.innerHTML = `${tabsHtml('b', S)}<h1>Schulberatung: Lerncoaching</h1><p class="sub">Vorlagen der Schule und anonymisierte Zahlen der Klassleitungen – keine Namen, keine Freitexte.</p>
      <section class="card" style="margin-bottom:18px"><div class="bar"><h2 style="margin:0">Vorlagen der Schule</h2><span class="sp"></span><button class="btn" data-ctnew="reflexion">＋ Selbstreflexion</button><button class="btn" data-ctnew="gespraech">＋ Gesprächsbogen</button><button class="btn" data-ctpair title="Standard-Selbstreflexion und Standard-Gesprächsbogen als DIN A4 zum Ausfüllen von Hand">🖨 Standard-Bögen leer</button></div>
        <p class="help">Die Bögen sind Beispiele – passt sie im Editor an oder legt eigene an. Aktive Bögen stehen allen Lehrkräften beim Anlegen eines Coachings zur Wahl, der Standard ist dabei vorausgewählt. Laufende Coachings behalten die Fassung, mit der sie angelegt wurden. Fragen mit „↪ Weitergabe“ darf die Lehrkraft mit Einwilligung an die nächste Klassleitung weitergeben.</p>
        ${['reflexion', 'gespraech'].map(kind => `<h3 class="ct-h">${kind === 'reflexion' ? 'Selbstreflexion der Schüler:innen' : 'Gesprächsbogen'}</h3><div class="ct-list">${tplCatalog(T, CFG, kind).map(x => `<div class="ct">
          <label class="ck ct-std" title="Beim Anlegen eines Coachings vorausgewählt"><input type="radio" name="std-${kind}" data-ctstd="${x.id}" data-kind="${kind}"${x.std ? ' checked' : ''}> Standard</label>
          <b>${esc(x.label)}</b><span class="help">${questions(x.tpl).length} Fragen</span>
          <label class="ck"><input type="checkbox" data-ctact="${x.id}" data-kind="${kind}"${x.active ? ' checked' : ''}> für Lehrkräfte aktiv</label>
          <button class="btn sm" data-ctprint="${x.id}" title="Leerbogen als DIN A4 drucken – für Kolleginnen und Kollegen, die auf Papier coachen">🖨 Leerbogen</button><button class="btn sm" data-ctedit="${x.id}" data-kind="${kind}">✎ Anpassen</button>${x.ct ? `<button class="btn sm ghost danger" data-ctdel="${x.id}" title="${x.base ? 'Anpassungen verwerfen' : 'Löschen'}">🗑</button>` : ''}</div>`).join('')}</div>`).join('')}</section>
      ${sjs.length ? `<div class="bar"><select id="bsj" style="width:auto">${sjs.map(s => `<option${s === sj ? ' selected' : ''}>${esc(s)}</option>`).join('')}</select><span class="help">${R.length} Klassen eingereicht</span></div>` : '<div class="empty"><h2>Noch keine Auswertungen</h2><p>Sobald Klassleitungen ihre Coaching-Zahlen einreichen, erscheinen sie hier nach Jahrgangsstufen.</p></div>'}
      ${jg.map(j => {
        const G = R.filter(r => r.jgst === j), vs = [...new Set(G.map(r => r.d.vorlage))], gs = [...new Set(G.map(r => r.d.gbogen))];
        const sum = k => G.reduce((s, r) => s + (r.d[k] || 0), 0);
        return `<div class="klasse"><h2>Jahrgangsstufe ${j || '?'}</h2><span class="help">${G.map(r => esc(r.klasse)).join(', ')} · ${sum('n_subs')} Fragebögen · ${sum('n_done')} Gespräche bei ${sum('n')} Schüler:innen</span></div>
          <div class="c-grid">${vs.map(v => `<div class="card"><h3 style="margin-top:0">${esc(tv(v)?.label || v)}</h3>${tv(v) ? statsHtml(tv(v), addStats(G.filter(r => r.d.vorlage === v).map(r => r.d.refl))) : ''}</div>`).join('')}
          ${gs.map(g => `<div class="card"><h3 style="margin-top:0">Gespräche · ${esc(tg(g)?.label || g)}</h3>${tg(g) ? statsHtml(tg(g), addStats(G.filter(r => r.d.gbogen === g).map(r => r.d.gespr))) : ''}</div>`).join('')}</div>`;
      }).join('')}
      ${R.length ? `<h2>Eingereicht</h2><table class="c-table"><tr><th>Klasse</th><th>Klassleitung</th><th>Fragebögen</th><th>Gespräche</th><th>am</th></tr>${R.map(r => `<tr><td>${esc(r.klasse)}</td><td>${esc(r.lehrkraft)}</td><td>${r.d.n_subs}/${r.d.n}</td><td>${r.d.n_done}</td><td>${esc(deDate(new Date(r.created * 1000)))}</td></tr>`).join('')}</table>` : ''}`;
    $('#bsj') && ($('#bsj').onchange = e => { sj = H.S.bsj = e.target.value; draw(); });
    const find = id => tplCatalog(T, CFG, 'reflexion').concat(tplCatalog(T, CFG, 'gespraech')).find(x => x.id === id);
    const saveCfg = async () => { CFG = (await api('ct_cfg', CFG)).cfg; };
    main.onclick = async e => {
      const b = e.target.closest('button'); if (!b) return;
      if (b.dataset.ctnew) return tplEditor(H, null, b.dataset.ctnew);
      if (b.dataset.ctprint) { const x = find(b.dataset.ctprint); if (x) printPages(printHtml(x.tpl, {}, { blank: true })); return; }
      if ('ctpair' in b.dataset) { const std = k => tplCatalog(T, CFG, k).find(x => x.std); return printPages(['reflexion', 'gespraech'].map(std).filter(Boolean).map(x => printHtml(x.tpl, {}, { blank: true })).join('')); }
      if (b.dataset.ctedit) { const x = find(b.dataset.ctedit); if (!x) return;
        if (x.ex) return tplEditor(H, { doc: vorlageDoc(x.tpl), base: x.id, baseActive: x.active, baseStd: x.std, cfg: CFG }, x.tpl.kind); // Beispiel: angepasste Fassung tritt an seine Stelle
        try { const r = await api('ct_get', { id: x.ct.id }); tplEditor(H, { ...x.ct, doc: r.doc }, x.ct.kind); } catch (er) { H.toast('⚠ ' + esc(er.message)); } return; }
      if (b.dataset.ctdel) { const x = find(b.dataset.ctdel); if (!x?.ct) return;
        if (!confirm(x.base ? `Anpassungen an „${x.label}“ verwerfen? Das ursprüngliche Beispiel erscheint wieder (mit derselben Einstellung). Laufende Coachings behalten ihre Fassung.` : `Vorlage „${x.label}“ löschen? Laufende Coachings behalten ihre Fassung.`)) return;
        try {
          if (x.base) { const ers = { ...CFG.ersetzt }; delete ers[x.ct.id]; CFG = { ...CFG, ersetzt: ers, aus: x.active ? CFG.aus.filter(a => a !== x.base) : [...new Set([...CFG.aus, x.base])],
            std: { ...CFG.std, ...(CFG.std[x.ct.kind] === x.id ? { [x.ct.kind]: x.base } : {}) } }; await saveCfg(); }
          await api('ct_delete', { id: x.ct.id });
        } catch (er) { H.toast('⚠ ' + esc(er.message)); }
        return viewBerater(H); }
    };
    main.onchange = async e => {
      const st = e.target.closest('[data-ctstd]'), ac = e.target.closest('[data-ctact]'); if (!st && !ac) return;
      const kind = (st || ac).dataset.kind, L = tplCatalog(T, CFG, kind);
      try {
        if (st) { const x = L.find(v => v.id === st.dataset.ctstd); if (!x.active) { if (x.ex) CFG.aus = CFG.aus.filter(a => a !== x.id); else { await api('ct_active', { id: x.ct.id, active: 1 }); x.ct.active = true; } }
          CFG.std = { ...CFG.std, [kind]: x.id }; await saveCfg(); H.toast(`✓ Standard: ${H.esc(x.label)}`); }
        else { const x = L.find(v => v.id === ac.dataset.ctact), on = ac.checked;
          if (!on && x.std) { ac.checked = true; H.toast('Der Standard bleibt aktiv – wähle zuerst einen anderen Bogen als Standard.', 5000); return; }
          if (!on && L.filter(v => v.active).length <= 1) { ac.checked = true; H.toast('Mindestens ein Bogen dieser Art muss aktiv bleiben.', 5000); return; }
          if (x.ex) { CFG.aus = on ? CFG.aus.filter(a => a !== x.id) : [...new Set([...CFG.aus, x.id])]; await saveCfg(); }
          else { await api('ct_active', { id: x.ct.id, active: on ? 1 : 0 }); x.ct.active = on; }
          H.toast(on ? '✓ aktiv – Lehrkräfte können den Bogen wählen' : 'nicht mehr zur Wahl'); }
      } catch (er) { H.toast('⚠ ' + esc(er.message)); }
      draw();
    };
  };
  draw();
}

/* ---------- Schulberatung: Vorlage in pathfinder gestalten ---------- */
function tplEditor(H, t, kind) {
  const { api, toast, withBusy } = H; let id = t?.id || 0, busy = Promise.resolve();
  const builtin = (kind === 'reflexion' ? REFLEXION : GESPRAECH).map(v => ({ title: v.label, sub: 'eingebaute Vorlage – übernehmen und anpassen', doc: vorlageDoc(v) }));
  const label = d => String(d.title || '').replace(/<[^>]*>/g, '').trim().slice(0, 120) || (kind === 'reflexion' ? 'Selbstreflexion' : 'Gesprächsbogen');
  const save = d => (busy = busy.then(async () => {
    const r = await api('ct_save', { id, kind, label: label(d), doc: JSON.stringify(d), spec: JSON.stringify(tplFromSpec(surveySpec(d), kind, '', label(d))) }); id = r.id;
    if (t?.base && !t.linked) { t.linked = true; // angepasstes Beispiel: tritt an seine Stelle (aktiv und Standard wie das Beispiel)
      if (t.baseActive) await api('ct_active', { id, active: 1 });
      await api('ct_cfg', { ...t.cfg, ersetzt: { ...t.cfg.ersetzt, [id]: t.base }, std: t.baseStd ? { ...t.cfg.std, [kind]: 'x' + id } : t.cfg.std }); }
  }));
  befragungEditor(H, { doc: t?.doc || null, kopf: 'Lerncoaching', vorlagen: builtin, vorlagenText: kind === 'reflexion' ? 'Selbstreflexion kompakt oder mit Fähigkeiten übernehmen und anpassen.' : 'Gesprächsbogen Fokus, flexibel oder offen übernehmen und anpassen.',
    save, close: () => viewBerater(H), doneTitle: 'Vorlage speichern und zurück zur Schulberatung',
    done: async d => {
      const n = surveySpec(d).questions; if (!n) { toast('Die Vorlage hat noch keine Frage – über ＋ Fragen einfügen.', 5000); return false; }
      await withBusy('Vorlage wird gespeichert …', () => save(d)); toast(t?.active || t?.baseActive ? '✓ gespeichert – neue Coachings bekommen diese Fassung' : '✓ gespeichert – zum Freigeben „für Lehrkräfte aktiv“ ankreuzen', 6000);
    } });
}

/* ---------- Admin: Coaching-Daten aller Lehrkräfte löschen ---------- */
export async function purgeAll(H, alsoReports) {
  for (let i = 1; i <= 3; i++) if (!confirm(`${i}/3 · Bist du dir wirklich sicher?!!!\n\nAlle Coaching-Daten ALLER Lehrkräfte werden endgültig gelöscht: Klassenlisten, Fragebögen der Schüler:innen, Gesprächsnotizen aus Coaching und „Notizen“${alsoReports ? ' – und die anonymisierten Auswertungen der Schulberatung' : ''}. Das lässt sich nicht rückgängig machen.`)) return null;
  return H.api('c_purge_all', { confirm: 'COACHING LÖSCHEN', reports: !!alsoReports });
}

/* ---------- Beispiel / Demo: Klasse 7z mit 8 erfundenen Schüler:innen ----------
   7 haben ihre Selbstreflexion abgegeben und das Gespräch ist geführt; Mia Sommer ist noch offen – für den Scan mit einem
   Zweitgerät, danach Gespräch führen und die Zahlen bei der Schulberatung einreichen. */
const DEMO = [
  { v: 'Ada', n: 'Brenner', a: { wohl: 8, klasse: 'wohl / zugehörig', gut_belastet: 'Meine Freundinnen in der Klasse tun mir gut. Manchmal stressen mich die vielen Hausaufgaben.', zuversicht: 'meistens', schwer: ['Lernplanung', 'Prüfungsdruck'], faecher: 'Mathe', gut: 'Englisch und Vokabeln', thema: 'Wie ich mir vor Schulaufgaben die Zeit besser einteile.', wunsch: ['Tipps zum Lernen'], schritt: 'Einen Lernplan für die nächste Schulaufgabe schreiben' },
    g: { wohl: 8, staerke: 'sehr gewissenhaft', thema: ['Planen'], schwierig: 'Lernt erst am Vortag, dann wird es zu viel.', hilfen: ['Lernplan / Lernslots'], vereinbarung: 'Vor jeder Schulaufgabe einen Lernplan mit 4 kurzen Lernslots.', wann: 'ab der Mathe-Schulaufgabe, Rückblick danach', weitergabe: 'Ja, das ist okay.' } },
  { v: 'Ben', n: 'Crusius', a: { wohl: 5, klasse: 'teils / teils', gut_belastet: 'Fußball nach der Schule. In den Pausen stehe ich oft allein.', zuversicht: 'manchmal', schwer: ['Motivation / Anfangen', 'Konzentration'], faecher: 'Deutsch, Latein', gut: 'Sport, Bio', thema: 'Ich fange mit Hausaufgaben immer zu spät an.', wunsch: ['Tipps zum Lernen', 'Einfach reden'], schritt: 'Hausaufgaben direkt nach dem Essen anfangen' },
    g: { wohl: 5, staerke: 'hilfsbereit im Sport', thema: ['Wohlbefinden / Miteinander', 'Planen'], schwierig: 'Anfangen fällt schwer, Handy lenkt ab.', hilfen: ['Lernplan / Lernslots', 'Vertrauensperson / weitere Beratung'], vereinbarung: 'Handy während der Hausaufgaben in die Küche. Gespräch mit der Beratungslehrkraft über die Pausensituation.', wann: 'täglich, Rückblick in 3 Wochen', weitergabe: 'Ja, das ist okay.' } },
  { v: 'Clara', n: 'Demir', a: { wohl: 9, klasse: 'wohl / zugehörig', gut_belastet: 'Die Theater-AG.', zuversicht: 'meistens', schwer: ['Üben / Behalten'], faecher: 'Französisch', gut: 'Deutsch, Referate', thema: 'Französisch-Vokabeln bleiben nicht hängen.', wunsch: ['Hilfe in einem Fach'], schritt: 'Jeden Tag 10 Minuten Vokabeln mit Karteikarten' },
    g: { wohl: 9, staerke: 'präsentiert sehr sicher', thema: ['Üben'], schwierig: 'Vokabeln nur einmal am Abend vor dem Test gelernt.', hilfen: ['Wiederholen / Selbstabfrage', 'Fachlehrkraft / Lernpartner'], vereinbarung: 'Karteikasten mit 3 Fächern, Lernpartnerin für die Abfrage.', wann: 'täglich 10 Minuten, Rückblick nach dem nächsten Test', weitergabe: 'Ja, das ist okay.' } },
  { v: 'David', n: 'Engel', a: { wohl: 6, klasse: 'teils / teils', gut_belastet: 'Mein Hund. Belastet: Streit mit meinem Bruder.', zuversicht: 'manchmal', schwer: ['Lernstoff verstehen'], faecher: 'Mathe, Physik', gut: 'Geschichte', thema: 'In Mathe verstehe ich die Textaufgaben nicht.', wunsch: ['Hilfe in einem Fach'], schritt: 'Im Unterricht nachfragen, wenn ich etwas nicht verstehe' },
    g: { wohl: 6, staerke: 'merkt sich Daten gut', thema: ['Verstehen'], schwierig: 'Textaufgaben: weiß nicht, was gerechnet werden soll.', hilfen: ['Fünf-Schritte-Lesemethode', 'Fachlehrkraft / Lernpartner'], vereinbarung: 'Textaufgaben mit der Fünf-Schritte-Methode lesen, Wichtiges markieren.', wann: 'bei jeder Textaufgabe, Rückblick in 4 Wochen', weitergabe: 'Nein, das möchte ich nicht.' } },
  { v: 'Ella', n: 'Fuchs', a: { wohl: 7, klasse: 'wohl / zugehörig', gut_belastet: 'Musik machen.', zuversicht: 'meistens', schwer: ['Prüfungsdruck'], gut: 'Mathe, Musik', thema: 'Ich bin vor Schulaufgaben sehr nervös.', wunsch: ['Einfach reden', 'Tipps zum Lernen'], schritt: 'Am Vorabend nicht mehr lernen, sondern etwas Schönes machen' },
    g: { wohl: 7, staerke: 'sehr gute Vorbereitung', thema: ['Wohlbefinden / Miteinander'], schwierig: 'Blackout in der Physik-Schulaufgabe.', hilfen: ['Wiederholen / Selbstabfrage', 'Vertrauensperson / weitere Beratung'], vereinbarung: 'probe-Schulaufgabe zu Hause unter Zeitdruck; Atemübung vor dem Start.', wann: 'vor der nächsten Schulaufgabe', weitergabe: 'Ja, das ist okay.' } },
  { v: 'Finn', n: 'Gruber', a: { wohl: 4, klasse: 'eher allein', gut_belastet: 'Zocken. Ich habe in der Klasse noch nicht so viele Freunde.', zuversicht: 'eher selten', schwer: ['Motivation / Anfangen', 'Lernplanung', 'Konzentration'], faecher: 'Englisch, Deutsch', gut: 'Informatik', thema: 'Ich weiß nicht, wie ich anfangen soll.', wunsch: ['Einfach reden'], schritt: 'Einmal in der Woche zur Hausaufgabenbetreuung gehen' },
    g: { wohl: 4, staerke: 'sehr gut am Computer', thema: ['Wohlbefinden / Miteinander', 'Planen'], schwierig: 'Fühlt sich in der Klasse noch fremd, wenig Motivation.', hilfen: ['Vertrauensperson / weitere Beratung', 'Lernplan / Lernslots'], vereinbarung: 'Informatik-AG ausprobieren; Hausaufgabenbetreuung am Dienstag.', wann: 'ab nächster Woche, Folgegespräch in 3 Wochen', weitergabe: 'Ja, das ist okay.' } },
  { v: 'Greta', n: 'Huber', a: { wohl: 8, klasse: 'wohl / zugehörig', gut_belastet: 'Reiten. Belastet nichts Besonderes.', zuversicht: 'meistens', schwer: ['Konzentration'], faecher: '', gut: 'Kunst, Bio', thema: 'Am Nachmittag kann ich mich schlecht konzentrieren.', wunsch: ['Tipps zum Lernen'], schritt: 'Nach 25 Minuten Lernen eine kurze Pause machen' },
    g: { wohl: 8, staerke: 'kreativ, strukturiert', thema: ['Üben'], schwierig: 'Nach der Schule müde, lernt dann lange ohne Pause.', hilfen: ['Lernplan / Lernslots', 'Mindmap / Tabelle / Zeitstrahl'], vereinbarung: 'Lernen in 25-Minuten-Blöcken mit Pause; Mindmaps für Bio.', wann: 'ab sofort, Rückblick in 4 Wochen', weitergabe: 'Ja, das ist okay.' } },
  { v: 'Mia', n: 'Sommer' }, // noch offen: Scan mit Zweitgerät
];
async function createExample(H, auto = false) {
  const { S, api, K, toast, withBusy } = H;
  if (!auto && !confirm('Ein Beispiel-Coaching „7z“ mit 8 erfundenen Schüler:innen anlegen? 7 haben Fragebogen und Gespräch schon hinter sich, Mia Sommer ist noch offen.')) return;
  const R = DEMO.map(d => ({ v: d.v, n: d.n, t: newToken() }));
  const c = await withBusy('legt das Demo-Coaching an …', async () => {
    const c = (await api('c_save', { klasse: '7z', titel: 'Lerncoaching 1. Halbjahr (Demo)', vorlage: 'rk', gbogen: 'gf', roster_enc: await K.seal(S.keys.pub_key, R), roster_n: R.length, tids: await Promise.all(R.map(x => tidOf(x.t))) })).coaching;
    for (const [i, d] of DEMO.entries()) {
      if (!d.a) continue;
      const x = R[i], tid = await tidOf(x.t), tag = new Date(Date.now() - (10 - i) * 864e5).toISOString().slice(0, 10);
      await api('c_submit', { code: c.code, tid, identity_enc: await K.seal(S.keys.pub_key, { v: x.v, n: x.n, t: x.t }), answers_enc: await K.seal(S.keys.pub_key, { vorlage: 'rk', answers: d.a, at: Date.now() - (12 - i) * 864e5 }) });
      await api('c_note', { id: c.id, tid, done: true, note_enc: await K.seal(S.keys.pub_key, { v: 1, gbogen: 'gf', datum: tag, done: true, data: { ...d.g, wieder: new Date(Date.now() + (14 + i * 3) * 864e5).toISOString().slice(0, 10) } }) });
    }
    return c;
  });
  if (auto) return c;
  location.hash = '#/c/' + c.id; toast('✓ Demo-Coaching angelegt (erfundene Daten)');
}
