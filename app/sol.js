// probe – Modul „SOL“ (selbst organisiertes Lernen): je Klasse (z. B. 7d) ein Lernplan. Die Klassleitung legt ihn an, liest die Namensliste ein
// und koppelt die Kinder (QR-Code wie im Unterricht). Lehrkräfte tragen sich selbst ein („Ich unterrichte hier“, je Kurs mit Fach und Teilgruppe);
// die Klassleitung bekommt einen Hinweis und kann widersprechen.
// Schlüssel: ein Lehrkräfte-Schlüssel für die ganze Schule (je Lehrkraft mit ihrem öffentlichen Schlüssel verschlüsselt, im Browser weitergegeben –
// der Server kennt ihn nie; Demo-Konten bekommen einen eigenen) und je Lernplan der Klassenschlüssel (wie im QR-Code der Kinder), mit dem
// Lehrkräfte-Schlüssel verschlüsselt. Die Namensliste ist ebenfalls mit dem Lehrkräfte-Schlüssel verschlüsselt, nie mit dem Klassenschlüssel.
import { keepSids, loadClass } from './klassen.js';
import { otherClasses, namesToolsHtml, namesTools, classLabel } from './kmodul.js';

const $ = (s, r = document) => r.querySelector(s);
const nkey = r => `${r.n}|${r.v}`.toLowerCase().replace(/\s+/g, ' ').trim();
const norm = s => String(s || '').toLowerCase().replace(/\s+/g, '');
const sortK = (a, b) => String(a).localeCompare(String(b), 'de', { numeric: true });
const plural = (n, s, p) => `${n} ${n === 1 ? s : p}`;
const jgOf = name => { const m = String(name).match(/^\s*(\d{1,2})/); return m ? +m[1] : null; };
const byName = (a, b) => sortK(a.n, b.n) || sortK(a.v, b.v);

/* ---------- Lehrkräfte-Schlüssel ---------- */
/** Schlüssel holen (und an Kolleg:innen ohne Schlüssel weitergeben); create: die erste Lehrkraft der Schule erzeugt ihn */
export async function teacherKey(H, create = false) {
  const { S, api, K } = H; if (S.solTk) return S.solTk;
  let r = await api('sol_key');
  if (!r.key_enc && !r.kid && create) {
    const k = K.newExamKey(), kid = K.newExamKey();
    await api('sol_key_init', { kid, key_enc: await K.seal(S.keys.pub_key, { k, kid }) });
    r = await api('sol_key');
  }
  if (!r.key_enc) return null;
  let o; try { o = await K.open(S.priv, r.key_enc); } catch (e) { await api('sol_key_drop').catch(() => { }); return null; } // für alte Schlüssel verschlüsselt
  S.solTk = o.k;
  if (r.pending?.length) give(H, r.pending, o.k, o.kid || r.kid).catch(() => { });
  return S.solTk;
}
async function give(H, pend, k, kid) {
  const items = []; for (const p of pend) try { items.push({ user_id: p.id, key_enc: await H.K.seal(p.pub_key, { k, kid }) }); } catch (e) { }
  if (items.length) await H.api('sol_key_give', { items });
}
/** im Hintergrund nach der Anmeldung: Schlüssel an neue Kolleg:innen weitergeben (erzeugt keinen neuen) */
export function keyTick(H) { if (H.S.keys?.pub_key && H.S.priv) teacherKey(H, false).catch(() => { }); }
const openTk = async (H, enc) => enc ? H.K.openExamDoc(await teacherKey(H), enc) : null;

/* ---------- Übersicht ---------- */
export async function viewSol(H) {
  const { S, api, main, esc } = H;
  main.innerHTML = '<p class="help">lädt …</p>';
  let C, L, tk; try { C = await api('catalog'); if (!S.sj) S.sj = C.schuljahr; [L, tk] = await Promise.all([api('sol_list', { schuljahr: S.sj }), teacherKey(H, true)]); } catch (er) { main.innerHTML = `<p class="err">${esc(er.message)}</p>`; return; }
  const mine = L.items.filter(p => p.me?.status === 'aktiv'), rest = L.items.filter(p => p.me?.status !== 'aktiv');
  const groups = new Map(); for (const p of rest) { const j = jgOf(p.name); (groups.get(j) || groups.set(j, []).get(j)).push(p); }
  const tile = p => { const kl = p.me.role === 'kl';
    return `<a class="tile sol-tile" href="#/sol/${p.id}"><span class="k">${kl ? 'Klassleitung' : esc(p.me.links.map(l => l.fach || l.kurs || '').filter(Boolean).join(', ') || 'Lehrkraft')}</span><span class="t">Lernplan ${esc(p.name)}</span>
      <span class="m">${p.kl.length ? 'Klassleitung ' + esc(p.kl.join(', ')) + ' · ' : ''}${plural(p.roster_n, 'Kind', 'Kinder')} · ${p.paired} gekoppelt</span>
      <span class="s">${p.new ? `<span class="chip warn" title="Lehrkräfte, die sich neu eingetragen haben – du kannst widersprechen">${p.new} neu</span>` : ''}${p.me.links.filter(l => l.part).map(l => `<span class="chip">${esc(l.fach || 'Teilgruppe')} · ${plural(l.n, 'Kind', 'Kinder')}</span>`).join('')}<span class="chip">noch keine Aufträge</span></span></a>`; };
  const row = p => `<div class="sol-line"><a href="#/sol/${p.id}"><b>${esc(p.name)}</b></a><span class="help">${p.kl.length ? 'Klassleitung ' + esc(p.kl.join(', ')) : ''} · ${plural(p.roster_n, 'Kind', 'Kinder')} · ${plural(p.teachers, 'Lehrkraft', 'Lehrkräfte')}</span><span class="sp"></span>
    ${p.me?.status === 'gesperrt' ? '<span class="chip" title="Die Klassleitung hat dich ausgetragen">ausgetragen</span>' : `<button class="btn sm" data-join="${p.id}">Ich unterrichte hier</button>`}</div>`;
  main.innerHTML = `<h1>SOL</h1><p class="sub">Selbst organisiertes Lernen · Schuljahr ${esc(S.sj)} · je Klasse ein Lernplan, in den alle Lehrkräfte der Klasse Aufträge stellen <span class="c-lock">🔒 verschlüsselt</span></p>
    ${tk ? '' : '<div class="c-hint">⏳ <b>SOL wird für dich freigeschaltet.</b> Den Schlüssel dafür gibt dir eine Kollegin oder ein Kollege, sobald sie probe öffnen – meist in wenigen Minuten. Schau einfach später noch einmal vorbei.</div>'}
    <div class="bar"><select id="sj" style="width:auto">${(C.schuljahre || [S.sj]).map(s => `<option${s === S.sj ? ' selected' : ''}>${esc(s)}</option>`).join('')}</select><span class="sp"></span>
      <button class="btn pri" id="solNew" title="Nur für Klassleitungen: den Lernplan der eigenen Klasse anlegen"${tk || !L.items.length ? '' : ''}>＋ Lernplan anlegen</button></div>
    <h2>Meine Lernpläne</h2>
    ${mine.length ? `<div class="tiles">${mine.map(tile).join('')}</div>` : '<p class="help">Noch keiner. Unterrichtest du in einer Klasse, tippe unten bei ihrem Lernplan auf „Ich unterrichte hier“. Als Klassleitung legst du den Lernplan deiner Klasse an.</p>'}
    <h2 style="margin-top:26px">Alle Lernpläne</h2>
    ${rest.length ? [...groups].sort((a, b) => (a[0] ?? 99) - (b[0] ?? 99)).map(([j, ps]) => `<section class="card sol-jg"><h3>${j ? `Jahrgangsstufe ${j}` : 'Weitere'}</h3>${ps.sort((a, b) => sortK(a.name, b.name)).map(row).join('')}</section>`).join('')
      : `<p class="help">${L.items.length ? 'Du bist in allen Lernplänen dieses Schuljahres eingetragen.' : 'Noch keine Lernpläne. Die Klassleitungen legen sie an.'}</p>`}`;
  $('#sj').onchange = e => { S.sj = e.target.value; viewSol(H); };
  $('#solNew').onclick = () => createPlan(H);
  main.onclick = async ev => { const b = ev.target.closest('[data-join]'); if (!b) return; try { await joinDialog(H, await getPlan(H, +b.dataset.join)); } catch (er) { H.toast('⚠ ' + esc(er.message), 5000); } };
}

/* ---------- Lernplan anlegen (Klassleitung) ---------- */
async function createPlan(H) {
  const { S, api, K, dialog, esc, field, withBusy, parseNames, toast } = H;
  const CL = await otherClasses(H);
  const d = dialog('Lernplan anlegen', `<p class="help">Den Lernplan einer Klasse legt ihre <b>Klassleitung</b> an – einmal je Klasse. Danach koppelst du die Kinder (QR-Code), und die Lehrkräfte der Klasse tragen sich selbst ein.</p>
    ${field('Klasse', '<input type="text" id="cn" placeholder="z. B. 7d" maxlength="20" autocapitalize="off">')}
    ${field('Kinder der Klasse', '<textarea id="cl" rows="8" placeholder="Nachname, Vorname – je Zeile"></textarea>', 'Wird verschlüsselt gespeichert – lesbar nur für Lehrkräfte.')}
    ${namesToolsHtml(H, CL)}
    <label class="ck"><input type="checkbox" id="kl"> Ich bin Klassleitung dieser Klasse.</label>
    <div class="err" id="err"></div><div class="btns"><button class="btn" data-close>Abbrechen</button><button class="btn pri" id="go">Lernplan anlegen</button></div>`, { wide: true });
  namesTools(H, d.el, { ta: $('#cl', d.el) });
  $('#go', d.el).onclick = async () => {
    const name = $('#cn', d.el).value.trim(), err = t => { $('#err', d.el).textContent = t; };
    if (!name) return err('Bitte die Klasse eintragen, z. B. 7d.');
    const R = keepSids([], parseNames($('#cl', d.el).value)); if (!R.length) return err('Bitte die Namen der Kinder eintragen (oder aus einer Datei bzw. einem Kurs übernehmen).');
    if (!$('#kl', d.el).checked) return err('Den Lernplan legt die Klassleitung an. Bist du es, setze bitte das Häkchen.');
    try {
      const id = await withBusy('verschlüsselt …', async () => {
        const tk = await teacherKey(H, true); if (!tk) throw new Error('SOL wird für dich gerade freigeschaltet – bitte in ein paar Minuten noch einmal versuchen.');
        const k = K.newExamKey();
        return (await api('sol_create', { name, schuljahr: S.sj, roster_n: R.length, roster_enc: await K.seal(S.keys.pub_key, R), ukey_enc: await K.seal(S.keys.pub_key, { k }),
          sol_key_tk: await K.sealExamDoc(tk, { k }), sol_roster_tk: await K.sealExamDoc(tk, R) })).id;
      });
      d.close(); toast(`✓ Lernplan ${esc(name)} angelegt – jetzt die Kinder koppeln`, 5000); location.hash = `#/sol/${id}`;
    } catch (er) { err(er.message); }
  };
}

/* ---------- ein Lernplan ---------- */
async function getPlan(H, id) {
  const r = await H.api('sol_get', { id });
  let roster = []; try { roster = (await openTk(H, r.sol_roster_tk)) || []; } catch (e) { }
  return { ...r, roster };
}
export async function viewPlan(H, id) {
  const { api, main, esc, toast } = H;
  main.innerHTML = '<p class="help">entschlüsselt …</p>';
  let P; try { P = await getPlan(H, id); } catch (er) { main.innerHTML = `<a class="back" href="#/sol">‹ SOL</a><p class="err">${esc(er.message)}</p>`; return; }
  const me = P.me, act = me?.status === 'aktiv', kl = act && me.role === 'kl', p = P.plan, paired = act ? P.paired : {};
  const nPaired = act ? Object.keys(paired).length : P.paired, KL = P.members.filter(m => m.role === 'kl' && m.status === 'aktiv');
  const sidName = new Map(P.roster.map(r => [r.sid, r])), names = sids => (sids || []).map(s => sidName.get(s)).filter(Boolean).sort(byName).map(r => `${r.v} ${r.n}`).join(', ');
  const group = l => l.n == null ? 'alle Kinder' : `<span title="${esc(names(l.sids))}">${plural(l.n, 'Kind', 'Kinder')}</span>`;
  const mrow = m => `<tr class="${m.status === 'gesperrt' ? 'sol-off' : ''}"><td><b>${esc(m.kuerzel || '?')}</b>${m.name ? ` <span class="help">${esc(m.name)}</span>` : ''}${m.self ? ' <span class="help">(du)</span>' : ''}${kl && !m.seen && m.role === 'fl' && m.status === 'aktiv' ? ' <span class="chip warn">neu</span>' : ''}</td>
    <td>${m.role === 'kl' ? 'Klassleitung' : m.status === 'gesperrt' ? 'ausgetragen' : 'Lehrkraft'}</td>
    <td>${m.links.length ? m.links.map(l => `<div>${esc(l.fach || '–')}${l.kurs ? ` <span class="help">· Kurs ${esc(l.kurs)}</span>` : ''} · ${group(l)}${m.self ? ` <button class="linkbtn" data-ledit="${l.id}">ändern</button> <button class="linkbtn" data-lrm="${l.id}">lösen</button>` : ''}</div>`).join('') : '<span class="help">–</span>'}</td>
    <td class="nowrap">${kl && !m.self ? (m.status === 'gesperrt' ? `<button class="btn sm" data-mfree="${m.id}" title="Die Lehrkraft darf wieder Aufträge stellen">Wieder freigeben</button>` : m.role === 'fl' ? `<button class="btn sm ghost danger" data-mblock="${m.id}" title="Diese Lehrkraft gehört nicht zur Klasse: austragen – sie kann sich nicht selbst wieder eintragen">Widersprechen</button>` : '') : ''}</td></tr>`;
  const kids = [...P.roster].sort(byName);
  main.innerHTML = `<a class="back" href="#/sol">‹ SOL</a>
    <h1>Lernplan ${esc(p.name)}</h1><p class="sub">Schuljahr ${esc(p.schuljahr)} · Klassleitung ${esc(KL.map(m => m.kuerzel).join(', ') || '–')} · ${plural(p.roster_n, 'Kind', 'Kinder')} · ${nPaired} gekoppelt <span class="c-lock">🔒 verschlüsselt</span></p>
    ${kl ? `<div class="bar">${p.owner ? `<a class="btn pri" href="#/uk/${p.id}">▦ Kinder koppeln</a>` : ''}<button class="btn" id="sRoster">✎ Namensliste</button><button class="btn" id="sKl" title="Eine zweite Klassleitung, die den Lernplan mitverwaltet">＋ Zweite Klassleitung</button><span class="sp"></span>${p.owner ? '<button class="btn ghost danger" id="sDel">🗑 Lernplan löschen</button>' : ''}</div>` : ''}
    ${!me ? `<section class="card"><p style="margin-top:0">Unterrichtest du in der ${esc(p.name)}? Dann trag dich ein – danach kannst du hier SOL-Aufträge stellen. Die Klassleitung bekommt einen Hinweis.</p><button class="btn pri" id="sJoin">Ich unterrichte hier</button></section>`
      : me.status === 'gesperrt' ? '<div class="c-hint">Die Klassleitung hat dich aus diesem Lernplan ausgetragen. Unterrichtest du doch in der Klasse, sprich sie bitte an – sie kann dich wieder freigeben.</div>' : ''}
    <section class="card"><h2>Aufträge</h2><p class="help" style="margin:0">Noch keine Aufträge.</p></section>
    <section class="card"><div class="bar"><h2 style="margin:0">Lehrkräfte der Klasse</h2><span class="sp"></span>${act ? '<button class="btn sm" id="sJoin2">＋ Weiteren Kurs verbinden</button>' : ''}</div>
      <p class="help">Lehrkräfte tragen sich selbst ein – mit ihrem Kurs und Fach, bei geteilten Fächern (z. B. Religion) nur mit einem Teil der Kinder. ${kl ? 'Gehört jemand nicht zur Klasse, widersprichst du – er ist dann ausgetragen, bis du ihn wieder freigibst.' : 'Die Klassleitung kann widersprechen.'}</p>
      <div class="scroll-x"><table class="t"><tr><th>Lehrkraft</th><th>Rolle</th><th>Fach · Kinder</th><th></th></tr>${P.members.map(mrow).join('')}</table></div></section>
    <section class="card"><h2>Kinder</h2>${act ? `<div class="sol-kids">${kids.map(r => `<span class="chip${paired[r.sid] != null ? ' good' : ''}" title="${paired[r.sid] != null ? 'gekoppelt' : 'noch nicht gekoppelt'}">${esc(r.v)} ${esc(r.n)}</span>`).join('')}</div>
      <p class="help">Grün = iPad gekoppelt. ${kl ? 'Koppeln: „▦ Kinder koppeln“ (persönliche QR-Codes oder der Tafel-QR-Code mit PIN).' : 'Die Kinder koppelt die Klassleitung.'}</p>` : `<p class="help" style="margin:0">${plural(p.roster_n, 'Kind', 'Kinder')} · die Namen sehen die Lehrkräfte der Klasse.</p>`}</section>`;
  if (kl && P.members.some(m => !m.seen)) api('sol_member', { id, op: 'seen' }).then(() => { H.S.solReq = 0; H.drawWho?.(); }).catch(() => { });
  const go = () => viewPlan(H, id), safe = fn => async (...a) => { try { await fn(...a); } catch (er) { toast('⚠ ' + esc(er.message), 5000); } };
  $('#sJoin') && ($('#sJoin').onclick = safe(() => joinDialog(H, P, null, go)));
  $('#sJoin2') && ($('#sJoin2').onclick = safe(() => joinDialog(H, P, null, go)));
  $('#sRoster') && ($('#sRoster').onclick = safe(() => rosterDialog(H, P, go)));
  $('#sKl') && ($('#sKl').onclick = safe(() => klDialog(H, P, go)));
  $('#sDel') && ($('#sDel').onclick = safe(async () => {
    if (!confirm(`Lernplan ${p.name} löschen?\n\nAlle Kopplungen der Kinder und die Eintragungen der Lehrkräfte gehen verloren.`) || !confirm('Wirklich endgültig löschen?')) return;
    await api('sol_delete', { id }); toast('🗑 Lernplan gelöscht'); location.hash = '#/sol'; }));
  main.onclick = safe(async ev => {
    const b = ev.target.closest('[data-ledit],[data-lrm],[data-mblock],[data-mfree]'); if (!b) return;
    if (b.dataset.ledit) { const l = P.members.find(m => m.self)?.links.find(x => x.id === +b.dataset.ledit); return joinDialog(H, P, l, go); }
    if (b.dataset.lrm) { if (!confirm('Diese Verbindung lösen? Ohne Verbindung bist du nicht mehr in diesem Lernplan eingetragen.')) return; await api('sol_unlink', { id, link_id: +b.dataset.lrm }); return go(); }
    const m = P.members.find(x => x.id === +(b.dataset.mblock || b.dataset.mfree)); if (!m) return;
    if (b.dataset.mblock && !confirm(`${m.kuerzel} austragen?\n\n${m.kuerzel} kann dann keine Aufträge mehr stellen und sich nicht selbst wieder eintragen – bis du sie oder ihn wieder freigibst. Schon gestellte Aufträge bleiben stehen.`)) return;
    await api('sol_member', { id, member_id: m.id, op: b.dataset.mblock ? 'sperren' : 'freigeben' }); go();
  });
}

/* ---------- „Ich unterrichte hier“: Kurs, Fach und Teilgruppe ---------- */
async function joinDialog(H, P, link = null, done = null) {
  const { S, api, dialog, esc, field, toast } = H;
  if (!P.roster.length && P.plan.roster_n) throw new Error('Die Namensliste lässt sich noch nicht öffnen – SOL wird für dich gerade freigeschaltet.');
  const [C, KL] = await Promise.all([api('catalog'), api('cl_list', { schuljahr: P.plan.schuljahr })]);
  const kurse = KL.classes.sort((a, b) => sortK(a.name, b.name) || sortK(a.fach, b.fach)), used = new Set((P.members.find(m => m.self)?.links || []).filter(l => l !== link).map(l => l.kurs_id));
  const pre = link ? link.kurs_id || '' : (kurse.find(c => norm(c.name) === norm(P.plan.name) && !used.has(c.id))?.id || '');
  const kids = [...P.roster].sort(byName), part = link ? link.sids != null : false, sel = new Set(link?.sids || []);
  const d = dialog(`${link ? 'Verbindung ändern' : 'Ich unterrichte hier'} · Lernplan ${esc(P.plan.name)}`, `
    ${field('Mein Kurs', `<select id="jk"><option value="">– ohne Kurs –</option>${kurse.map(c => `<option value="${c.id}"${+pre === c.id ? ' selected' : ''}${used.has(c.id) ? ' disabled' : ''}>${esc(classLabel(c))}</option>`).join('')}</select>`, 'Aufträge aus diesem Kurs gehen an die Kinder unten; das Fach kommt aus dem Kurs.')}
    <div id="jfw"${pre ? ' hidden' : ''}>${field('Fach', `<select id="jf"><option value="">– Fach wählen –</option>${(C.faecher || []).map(f => `<option${link?.fach === f.name ? ' selected' : ''}>${esc(f.name)}</option>`).join('')}</select>`)}</div>
    <fieldset class="sol-who"><legend>Welche Kinder unterrichtest du?</legend>
      <label class="ck"><input type="radio" name="jw" value="all"${part ? '' : ' checked'}> alle Kinder der ${esc(P.plan.name)}</label>
      <label class="ck"><input type="radio" name="jw" value="part"${part ? ' checked' : ''}> nur einen Teil der Klasse <span class="help">(z. B. Religion, zweite Fremdsprache)</span></label></fieldset>
    <div id="jl"${part ? '' : ' hidden'}><div class="bar"><button class="btn sm" data-all>alle anhaken</button><button class="btn sm" data-none>keine</button><span class="help" id="jn"></span></div>
      <div class="sol-pick">${kids.map(r => `<label class="ck"><input type="checkbox" data-sid="${esc(r.sid)}"${sel.has(r.sid) ? ' checked' : ''}> ${esc(r.n)}, ${esc(r.v)}</label>`).join('')}</div></div>
    <div class="err" id="err"></div><div class="btns"><button class="btn" data-close>Abbrechen</button><button class="btn pri" id="go">${link ? 'Speichern' : 'Eintragen'}</button></div>`, { wide: true });
  const boxes = [...d.el.querySelectorAll('[data-sid]')], cnt = () => { $('#jn', d.el).textContent = `${boxes.filter(b => b.checked).length} ausgewählt`; };
  const preselect = async () => { const id = +$('#jk', d.el).value; if (!id || link) return; // Kinder aus dem eigenen Kurs vorauswählen (gleiche Namen)
    try { const D = await loadClass(H, id), K = new Set(D.roster.map(nkey)); const hit = kids.filter(r => K.has(nkey(r))); if (hit.length && hit.length < kids.length) { boxes.forEach(b => { b.checked = hit.some(r => r.sid === b.dataset.sid); }); d.el.querySelector('[name=jw][value=part]').checked = true; $('#jl', d.el).hidden = false; cnt(); } } catch (e) { } };
  $('#jk', d.el).onchange = () => { $('#jfw', d.el).hidden = !!$('#jk', d.el).value; preselect(); };
  d.el.querySelectorAll('[name=jw]').forEach(r => r.onchange = () => { $('#jl', d.el).hidden = r.value !== 'part' || !r.checked; });
  $('[data-all]', d.el).onclick = () => { boxes.forEach(b => b.checked = true); cnt(); }; $('[data-none]', d.el).onclick = () => { boxes.forEach(b => b.checked = false); cnt(); };
  boxes.forEach(b => b.onchange = cnt); cnt(); if (pre && !link) preselect();
  $('#go', d.el).onclick = async () => {
    const kurs = +$('#jk', d.el).value || 0, fach = kurs ? '' : $('#jf', d.el).value, isPart = d.el.querySelector('[name=jw][value=part]').checked;
    const sids = isPart ? boxes.filter(b => b.checked).map(b => b.dataset.sid) : null, err = t => { $('#err', d.el).textContent = t; };
    if (!kurs && !fach) return err('Bitte deinen Kurs oder ein Fach wählen.');
    if (isPart && !sids.length) return err('Bitte die Kinder anhaken, die du unterrichtest.');
    try { await api('sol_join', { id: P.plan.id, kurs_id: kurs, fach, sids, link_id: link?.id || 0 }); d.close(); toast(link ? '✓ gespeichert' : `✓ Eingetragen – die Klassleitung der ${esc(P.plan.name)} bekommt einen Hinweis`, 5000);
      if (done) done(); else location.hash = `#/sol/${P.plan.id}`; } catch (er) { err(er.message); }
  };
}

/* ---------- Klassleitung: Namensliste, zweite Klassleitung ---------- */
async function rosterDialog(H, P, done) {
  const { S, api, K, dialog, esc, field, withBusy, parseNames, toast } = H;
  const CL = await otherClasses(H), names = [...P.roster].sort(byName).map(r => `${r.n}, ${r.v}`).join('\n');
  const d = dialog(`Namensliste · Lernplan ${esc(P.plan.name)}`, `${field('Kinder der Klasse', `<textarea id="cl" rows="10">${esc(names)}</textarea>`, 'Gleiche Namen behalten ihre Kopplung. Gestrichene Kinder verlieren den Zugang erst, wenn du ihre Geräte unter „Kinder koppeln“ abmeldest.')}
    ${namesToolsHtml(H, CL)}<div class="err" id="err"></div><div class="btns"><button class="btn" data-close>Abbrechen</button><button class="btn pri" id="go">Speichern</button></div>`, { wide: true });
  namesTools(H, d.el, { ta: $('#cl', d.el) });
  $('#go', d.el).onclick = async () => {
    const R = keepSids(P.roster, parseNames($('#cl', d.el).value)); if (!R.length) { $('#err', d.el).textContent = 'Die Liste ist leer.'; return; }
    try { await withBusy('verschlüsselt …', async () => { const tk = await teacherKey(H);
      await api('sol_roster', { id: P.plan.id, roster_n: R.length, sol_roster_tk: await K.sealExamDoc(tk, R), roster_enc: P.plan.owner_pub ? await K.seal(P.plan.owner_pub, R) : undefined }); });
      d.close(); toast('✓ Namensliste gespeichert'); done(); } catch (er) { $('#err', d.el).textContent = er.message; }
  };
}
async function klDialog(H, P, done) {
  const { api, dialog, esc, toast } = H, T = (await api('lps_targets')).users || [];
  const have = new Set(P.members.filter(m => m.role === 'kl').map(m => m.kuerzel));
  const d = dialog('Zweite Klassleitung', `<p class="help">Die zweite Klassleitung verwaltet den Lernplan mit: Namensliste, Lehrkräfte, Widerspruch. Die Kopplung der Kinder bleibt bei dir.</p>
    ${T.length ? `<select id="kk"><option value="">– Lehrkraft wählen –</option>${T.filter(u => !have.has(u.kuerzel)).map(u => `<option value="${u.id}">${esc(u.kuerzel)}${u.name ? ' · ' + esc(u.name) : ''}</option>`).join('')}</select>` : '<p class="help">Keine weiteren Lehrkräfte mit eingerichtetem Konto.</p>'}
    <div class="err" id="err"></div><div class="btns"><button class="btn" data-close>Abbrechen</button><button class="btn pri" id="go"${T.length ? '' : ' disabled'}>Hinzufügen</button></div>`);
  $('#go', d.el).onclick = async () => { const id = +$('#kk', d.el).value; if (!id) { $('#err', d.el).textContent = 'Bitte eine Lehrkraft wählen.'; return; }
    try { await api('sol_member', { id: P.plan.id, op: 'add_kl', user_id: id }); d.close(); toast('✓ Zweite Klassleitung eingetragen'); done(); } catch (er) { $('#err', d.el).textContent = er.message; } };
}

/* ---------- Demo-Modus: Lernplan 7d (du bist Klassleitung) mit erfundenen Kolleg:innen, dazu 7a und 7b ---------- */
const DEMO_KIDS = [['Anna', 'Alm'], ['Berti', 'Brehm'], ['Chiara', 'Christ'], ['Dennis', 'Dorn'], ['Emma', 'Eck'], ['Felix', 'Fink'], ['Greta', 'Graf'], ['Hannes', 'Hahn'],
  ['Ida', 'Imhof'], ['Jonas', 'Jung'], ['Klara', 'Kunz'], ['Lukas', 'Lang'], ['Mia', 'Moser'], ['Noah', 'Nagel'], ['Olivia', 'Ott']].map(([v, n]) => ({ v, n }));
export async function seedSolDemo(H) {
  const { S, api, K } = H, tk = await teacherKey(H, true); if (!tk) return;
  const L = await api('sol_list', { schuljahr: S.sj || undefined }); if (L.items.length) return;
  const mk = async (name, kids, extra = {}) => { const R = keepSids([], kids), k = K.newExamKey();
    const id = (await api('sol_create', { name, schuljahr: L.schuljahr, roster_n: R.length, roster_enc: await K.seal(S.keys.pub_key, R), ukey_enc: await K.seal(S.keys.pub_key, { k }), sol_key_tk: await K.sealExamDoc(tk, { k }), sol_roster_tk: await K.sealExamDoc(tk, R), ...extra })).id;
    return { id, R }; };
  const d7 = await mk('7d', DEMO_KIDS), ev = d7.R.filter((_, i) => i % 3 === 0).map(r => r.sid), kath = d7.R.filter((_, i) => i % 3 === 1).map(r => r.sid);
  await api('sol_demo', { id: d7.id, members: [
    { label: 'BE', fach: 'Deutsch', seen: 1 }, { label: 'MY', fach: 'Mathematik', seen: 1 }, { label: 'LZ', fach: 'Englisch', seen: 1 },
    { label: 'RO', fach: 'Ev. Religion', sids: ev, seen: 1 }, { label: 'SK', fach: 'Kath. Religion', sids: kath }, { label: 'HU', fach: 'Geschichte' } ] });
  try { const C = (await api('cl_list', { schuljahr: L.schuljahr })).classes.find(c => norm(c.name) === '7d'); if (C) await api('sol_join', { id: d7.id, kurs_id: C.id, fach: '', sids: null }); } catch (e) { }
  const more = n => DEMO_KIDS.map((x, i) => ({ v: x.v, n: String.fromCharCode(65 + ((i + n) % 26)) + x.n.slice(1) }));
  await mk('7a', more(3), { demo_kl: 'KU' }); await mk('7b', more(7), { demo_kl: 'LE' }); await mk('8c', more(11), { demo_kl: 'WA' });
}
