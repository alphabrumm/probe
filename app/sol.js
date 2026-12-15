// probe – Modul „SOL“ (selbst organisiertes Lernen): je Klasse (z. B. 7d) ein Lernplan. Die Klassleitung legt ihn an, liest die Namensliste ein
// und koppelt die Kinder (QR-Code wie im Unterricht). Lehrkräfte tragen sich selbst ein („Ich unterrichte hier“, je Kurs mit Fach und Teilgruppe);
// die Klassleitung bekommt einen Hinweis und kann widersprechen.
// Schlüssel: ein Lehrkräfte-Schlüssel für die ganze Schule (je Lehrkraft mit ihrem öffentlichen Schlüssel verschlüsselt, im Browser weitergegeben –
// der Server kennt ihn nie; Demo-Konten bekommen einen eigenen) und je Lernplan der Klassenschlüssel (wie im QR-Code der Kinder), mit dem
// Lehrkräfte-Schlüssel verschlüsselt. Die Namensliste ist ebenfalls mit dem Lehrkräfte-Schlüssel verschlüsselt, nie mit dem Klassenschlüssel.
import { keepSids, loadClass } from './klassen.js';
import { otherClasses, namesToolsHtml, namesTools, classLabel } from './kmodul.js';
import { fachTag } from './fach.js';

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
  S.solTk = o.k; S.solMeta = { kid: o.kid || r.kid, trust_tk: r.trust_tk || null, npub: r.npub || null, npriv_tk: r.npriv_tk || null };
  S.solGive = r.pending?.length ? give(H, r.pending, o.k, o.kid || r.kid).catch(() => { }) : null;
  return S.solTk;
}
/* ---------- Bestätigte Konten: Den Lehrkräfte-Schlüssel bekommt nur ein Konto, das ein Admin unterschrieben hat ----------
   Die Prüfschlüssel der Admins stehen mit dem Lehrkräfte-Schlüssel verschlüsselt auf dem Server (trust_tk) – der Server kann sie
   weder lesen noch fälschen. Ein Konto, das jemand direkt in die Datenbank schreibt, hat keine gültige Unterschrift. */
export const accMsg = (kid, u) => `probe-konto|1|${kid}|${+u.id}|${String(u.kuerzel || '').toLowerCase()}|${u.pub_key}`;
export async function trustDoc(H, tk = H.S.solTk, meta = H.S.solMeta) {
  if (!tk || !meta?.trust_tk) return null;
  try { const T = await H.K.openExamDoc(tk, meta.trust_tk); return T?.kid === meta.kid && Array.isArray(T.keys) ? T : null; } catch (e) { return null; }
}
export async function accOk(H, T, kid, u) {
  if (!T || !u?.acc_sig || !u.pub_key) return false;
  for (const x of T.keys) if (await H.K.verifyMsg(x.pub, accMsg(kid, u), u.acc_sig)) return true;
  return false;
}
async function give(H, pend, k, kid) {
  const lsk = 'probe-trust-' + kid, T = await trustDoc(H, k);
  if (T) { try { localStorage.setItem(lsk, '1'); } catch (e) { } }
  else { // noch keine Liste: wie bisher an alle – außer sie war schon einmal da (gelöscht?) oder lässt sich nicht öffnen
    let seen = false; try { seen = localStorage.getItem(lsk) === '1'; } catch (e) { }
    if (seen || H.S.solMeta?.trust_tk) return;
  }
  const items = [];
  for (const p of pend) { try { if (T && !(await accOk(H, T, kid, p))) continue; items.push({ user_id: p.id, key_enc: await H.K.seal(p.pub_key, { k, kid }) }); } catch (e) { } }
  if (items.length) await H.api('sol_key_give', { items });
}
/** nach einer Bestätigung: Schlüssel gleich weitergeben */
export async function giveNow(H) { H.S.solTk = null; const k = await teacherKey(H); await H.S.solGive; return k; }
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
      <span class="s">${p.new ? `<span class="chip warn" title="Lehrkräfte, die sich neu eingetragen haben – du kannst widersprechen">${p.new} neu</span>` : ''}${p.over ? `<span class="chip warn" title="Deine Aufträge, die fällig waren und nicht alle erledigt haben">${plural(p.over, 'Auftrag', 'Aufträge')}: nicht erledigt</span>` : ''}${p.me.links.filter(l => l.part).map(l => `<span class="chip">${esc(l.fach || 'Teilgruppe')} · ${plural(l.n, 'Kind', 'Kinder')}</span>`).join('')}${loadChips(p.load)}</span>${weekStrip(p.load)}</a>`; };
  const row = p => `<div class="sol-line"><a href="#/sol/${p.id}"><b>${esc(p.name)}</b></a><span class="help">${p.kl.length ? 'Klassleitung ' + esc(p.kl.join(', ')) : ''} · ${plural(p.roster_n, 'Kind', 'Kinder')} · ${plural(p.teachers, 'Lehrkraft', 'Lehrkräfte')}${p.load?.avg_open ? ` · <b>${fmt1(p.load.avg_open)} offen · Ø ${p.load.avg_min} min</b> in 7 Tagen` : ''}</span><span class="sp"></span>
    ${p.me?.status === 'gesperrt' ? '<span class="chip" title="Die Klassleitung hat dich ausgetragen">ausgetragen</span>' : `<button class="btn sm" data-join="${p.id}">Ich unterrichte hier</button>`}</div>`;
  main.innerHTML = `<h1>SOL</h1><p class="sub">Selbst organisiertes Lernen · Schuljahr ${esc(S.sj)} · je Klasse ein Lernplan, in den alle Lehrkräfte der Klasse Aufträge stellen <span class="c-lock">🔒 verschlüsselt</span></p>
    ${tk ? '' : '<div class="c-hint">⏳ <b>SOL wird für dich freigeschaltet.</b> Den Schlüssel dafür gibt dir eine Kollegin oder ein Kollege, sobald sie probe öffnen – meist in wenigen Minuten. Schau einfach später noch einmal vorbei.</div>'}
    <div class="bar"><select id="sj" style="width:auto">${(C.schuljahre || [S.sj]).map(s => `<option${s === S.sj ? ' selected' : ''}>${esc(s)}</option>`).join('')}</select><span class="sp"></span>
      <button class="btn pri" id="solNew" title="Nur für Klassleitungen: den Lernplan der eigenen Klasse anlegen"${tk || !L.items.length ? '' : ''}>＋ Lernplan anlegen</button></div>
    <h2>Lernpläne meiner Klassen</h2>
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
  let roster = [], ck = null; try { roster = (await openTk(H, r.sol_roster_tk)) || []; ck = (await openTk(H, r.sol_key_tk))?.k || null; } catch (e) { }
  return { ...r, roster, ck };
}
export async function viewPlan(H, id) {
  const { api, main, esc, toast } = H;
  main.innerHTML = '<p class="help">entschlüsselt …</p>';
  let P, TK, PPR = null; try { [P, TK, PPR] = await Promise.all([getPlan(H, id), api('sol_tasks', { id }), api('pp_get', { id }).catch(() => null)]); } catch (er) { main.innerHTML = `<a class="back" href="#/sol">‹ SOL</a><p class="err">${esc(er.message)}</p>`; return; }
  await openTasks(H, P, TK);
  const PPm = await import('./pplan.js'); PPm.injectCss(); const PPL = PPR && P.ck ? await PPm.decrypt(H.K, P.ck, PPR.entries, PPR.exams) : []; P.ppl = PPL;
  const me = P.me, act = me?.status === 'aktiv', kl = act && me.role === 'kl', p = P.plan, paired = P.names ? P.paired : {};
  const nPaired = P.names ? Object.keys(paired).length : P.paired, KL = P.members.filter(m => m.role === 'kl' && m.status === 'aktiv');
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
    ${overHint(H, P, TK)}
    ${!me ? `<section class="card"><p style="margin-top:0">Unterrichtest du in der ${esc(p.name)}? Dann trag dich ein – danach kannst du hier SOL-Aufträge stellen. Die Klassleitung bekommt einen Hinweis.</p><button class="btn pri" id="sJoin">Ich unterrichte hier</button></section>`
      : me.status === 'gesperrt' ? '<div class="c-hint">Die Klassleitung hat dich aus diesem Lernplan ausgetragen. Unterrichtest du doch in der Klasse, sprich sie bitte an – sie kann dich wieder freigeben.</div>' : ''}
    ${!act && me?.status !== 'gesperrt' ? (TK.vertretung ? '<div class="c-hint sol-vt"><b>Vertretung heute:</b> Du siehst heute, wer was erledigt hat. Die Klassleitung kann sehen, wer „Vertretung heute“ genutzt hat.</div>'
      : '<section class="card"><p style="margin-top:0">Hast du heute Vertretung oder Aufsicht in dieser Klasse? Dann siehst du für heute auch, wer welche Aufträge erledigt hat.</p><button class="btn" id="sVt">Vertretung heute</button></section>') : ''}
    ${kl ? '<p class="help sol-vlog"><button class="linkbtn" id="sVlog">Wer hatte hier „Vertretung heute“?</button></p>' : ''}
    ${tasksHtml(H, P, TK, act)}
    ${PPR ? `<section class="card"><div class="bar"><h2 style="margin:0">Prüfungsplan</h2><span class="sp"></span>${PPR.kl ? '<button class="btn sm" id="ppLog">Protokoll</button>' : ''}${PPR.edit && P.ck ? '<button class="btn sm pri" id="ppAdd">＋ Termin</button>' : ''}</div>
      <p class="help">Die Kinder sehen den Plan in pathfinder unter „Mein Lernplan“. Digitale Prüfungen aus probe (Schulaufgabe, Kurzarbeit, angesagter Test) der verbundenen Kurse erscheinen von selbst. Terminbeauftragte: ${PPR.roles.length ? PPR.roles.map(s => { const r = P.roster.find(x => x.sid === s); return r ? esc(r.v + ' ' + r.n) : 'Kind'; }).join(', ') : 'noch niemand'}${kl ? ' – festlegen unten bei „Kinder“' : ''}.</p>
      ${PPm.planHtml(PPL, { edit: PPR.edit && !!P.ck, rules: PPR.rules, who: x => { if (x.by_sid) { const r = P.roster.find(y => y.sid === x.by_sid); return r ? r.v + ' ' + r.n : 'Kind'; } return PPR.kuerzel[x.by_user] || ''; } })}</section>` : ''}
    <section class="card"><div class="bar"><h2 style="margin:0">Lehrkräfte der Klasse</h2><span class="sp"></span>${act ? '<button class="btn sm" id="sJoin2">＋ Weiteren Kurs verbinden</button>' : ''}</div>
      <p class="help">Lehrkräfte tragen sich selbst ein – mit ihrem Kurs und Fach, bei geteilten Fächern (z. B. Religion) nur mit einem Teil der Kinder. ${kl ? 'Gehört jemand nicht zur Klasse, widersprichst du – er ist dann ausgetragen, bis du ihn wieder freigibst.' : 'Die Klassleitung kann widersprechen.'}</p>
      <div class="scroll-x"><table class="t"><tr><th>Lehrkraft</th><th>Rolle</th><th>Fach · Kinder</th><th></th></tr>${P.members.map(mrow).join('')}</table></div></section>
    <section class="card"><h2>Kinder</h2>${P.names ? `<div class="sol-kids">${kids.map(r => `<span class="chip${paired[r.sid] != null ? ' good' : ''}" title="${paired[r.sid] != null ? 'gekoppelt' : 'noch nicht gekoppelt'}">${esc(r.v)} ${esc(r.n)}${PPR?.roles.includes(r.sid) ? ' <b title="Terminbeauftragte:r">T</b>' : ''}</span>`).join('')}</div>
      <p class="help">Grün = iPad gekoppelt.${PPR?.roles.length ? ' T = Terminbeauftragte:r.' : ''} ${kl ? 'Koppeln: „▦ Kinder koppeln“ (persönliche QR-Codes oder der Tafel-QR-Code mit PIN).' : 'Die Kinder koppelt die Klassleitung.'}</p>${kl && PPR ? '<button class="btn sm" id="ppRole">Terminbeauftragte festlegen</button>' : ''}` : `<p class="help" style="margin:0">${plural(p.roster_n, 'Kind', 'Kinder')} · die Namen sehen die Lehrkräfte der Klasse.</p>`}</section>`;
  const seenNew = kl && P.members.some(m => !m.seen) ? api('sol_member', { id, op: 'seen' }) : null, seenOver = TK.tasks.some(t => t.mine && t.over && !t.over_seen && t.done < t.n) ? api('sol_over_seen', { id }) : null;
  if (seenNew || seenOver) Promise.all([seenNew, seenOver]).then(() => api('status')).then(st => { H.S.solReq = st.sol_req || 0; H.drawWho?.(); }).catch(() => { });
  const go = () => viewPlan(H, id), safe = fn => async (...a) => { try { await fn(...a); } catch (er) { toast('⚠ ' + esc(er.message), 5000); } };
  $('#sJoin') && ($('#sJoin').onclick = safe(() => joinDialog(H, P, null, go)));
  $('#sJoin2') && ($('#sJoin2').onclick = safe(() => joinDialog(H, P, null, go)));
  $('#sTask') && ($('#sTask').onclick = safe(() => taskDialog(H, P, TK, null, null, go)));
  $('#sPer') && ($('#sPer').onclick = () => { const t = $('#perTab'); t.hidden = !t.hidden; });
  $('#sRoster') && ($('#sRoster').onclick = safe(() => rosterDialog(H, P, go)));
  $('#sVt') && ($('#sVt').onclick = safe(async () => { if (!confirm(`Vertretung heute in der ${p.name}?\n\nDu siehst dann bis heute Abend, wer welche Aufträge erledigt hat. Die Klassleitung kann sehen, dass du „Vertretung heute“ genutzt hast.`)) return; await api('sol_vertretung', { id }); go(); }));
  $('#sVlog') && ($('#sVlog').onclick = safe(async () => { const L = (await api('sol_vlog', { id })).items;
    H.dialog('Vertretung heute – wer hat es genutzt?', `${L.length ? `<table class="t"><tr><th>Tag</th><th>Lehrkraft</th></tr>${L.map(x => `<tr><td>${esc(new Date(x.at * 1000).toLocaleString('de-DE', { weekday: 'short', day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' }))}</td><td>${esc(x.kuerzel)}${x.name ? ' · ' + esc(x.name) : ''}</td></tr>`).join('')}</table>` : '<p class="help">In den letzten 60 Tagen niemand.</p>'}<div class="btns"><button class="btn pri" data-close>OK</button></div>`); }));
  $('#sKl') && ($('#sKl').onclick = safe(() => klDialog(H, P, go)));
  // Prüfungsplan: Termine der Lehrkräfte, Terminbeauftragte (Klassleitung), Protokoll
  const ppEdit = entry => PPm.editDialog({ entry, list: PPL, rules: PPR.rules,
    onSave: async x => { await api('pp_save', { id, ...(entry ? { entry: entry.id } : {}), data_enc: await PPm.seal(H.K, P.ck, x) }); toast('✓ Termin gespeichert'); go(); },
    onDelete: async () => { await api('pp_save', { id, entry: entry.id, del: 1 }); toast('Termin gelöscht'); go(); } });
  $('#ppAdd') && ($('#ppAdd').onclick = () => ppEdit(null));
  $('#ppRole') && ($('#ppRole').onclick = () => {
    const kids2 = [...P.roster].sort(byName), on = new Set(PPR.roles);
    const d = H.dialog('Terminbeauftragte', `<p class="help">Höchstens zwei Kinder. Sie tragen in pathfinder Termine in den Prüfungsplan ein; alle Kinder der Klasse sehen ihn. Jede Änderung steht im Protokoll.</p>
      <div class="sol-kids">${kids2.map(r => `<label class="chip"><input type="checkbox" data-pr="${esc(r.sid)}"${on.has(r.sid) ? ' checked' : ''}> ${esc(r.v)} ${esc(r.n)}${paired[r.sid] == null ? ' <span class="help">(nicht gekoppelt)</span>' : ''}</label>`).join('')}</div><p class="err" id="prErr"></p>`, { onClose: go });
    d.el.addEventListener('change', safe(async e => { const c = e.target.closest('[data-pr]'); if (!c) return; $('#prErr', d.el).textContent = '';
      try { PPR.roles = (await api('pp_role', { id, sid: c.dataset.pr, on: c.checked ? 1 : 0 })).roles; } catch (er) { c.checked = !c.checked; $('#prErr', d.el).textContent = er.message; return; }
    }));
  });
  $('#ppLog') && ($('#ppLog').onclick = safe(async () => {
    const who = x => { if (x.by_sid) { const r = P.roster.find(y => y.sid === x.by_sid); return r ? r.v + ' ' + r.n : 'Kind'; } return x.kuerzel || 'Lehrkraft'; };
    const rows = []; for (const x of PPR.log) { let e = null; if (x.data_enc) try { e = await H.K.openExamDoc(P.ck, x.data_enc); } catch (er) { }
      rows.push(`<tr><td class="nowrap">${esc(new Date(x.at * 1000).toLocaleString('de-DE', { day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' }))}</td><td>${esc(who(x))}</td><td>${{ neu: 'neu', geaendert: 'geändert', geloescht: 'gelöscht' }[x.op] || esc(x.op)}</td><td>${e ? esc(`${e.d.split('-').reverse().join('.')} · ${e.f} · ${e.a}`) : ''}</td></tr>`); }
    H.dialog('Prüfungsplan – Protokoll', rows.length ? `<div class="scroll-x"><table class="t"><tr><th>Wann</th><th>Wer</th><th></th><th>Termin</th></tr>${rows.join('')}</table></div>` : '<p class="help">Noch keine Änderungen.</p>');
  }));
  $('#sDel') && ($('#sDel').onclick = safe(async () => {
    if (!confirm(`Lernplan ${p.name} löschen?\n\nAlle Kopplungen der Kinder und die Eintragungen der Lehrkräfte gehen verloren.`) || !confirm('Wirklich endgültig löschen?')) return;
    await api('sol_delete', { id }); toast('🗑 Lernplan gelöscht'); location.hash = '#/sol'; }));
  main.onclick = safe(async ev => {
    const pe = ev.target.closest('[data-ppedit]'); if (pe) { const x = PPL.find(y => String(y.id) === pe.dataset.ppedit); if (x) ppEdit(x); return; }
    const t = ev.target.closest('[data-tedit],[data-tdel]');
    if (t) { const x = TK.tasks.find(y => y.id === +(t.dataset.tedit || t.dataset.tdel)); if (!x) return;
      if (t.dataset.tedit) return taskDialog(H, P, TK, null, x, go);
      if (!confirm(`Auftrag „${x.d?.t || ''}“ löschen?${x.unit ? '\n\nDer Lernpfad mit dem Stand der Kinder wird mitgelöscht.' : ''}`)) return; await api('sol_task_del', { task_id: x.id }); toast('🗑 Auftrag gelöscht'); return go(); }
    const b = ev.target.closest('[data-ledit],[data-lrm],[data-mblock],[data-mfree]'); if (!b) return;
    if (b.dataset.ledit) { const l = P.members.find(m => m.self)?.links.find(x => x.id === +b.dataset.ledit); return joinDialog(H, P, l, go); }
    if (b.dataset.lrm) { if (!confirm('Diese Verbindung lösen? Ohne Verbindung bist du nicht mehr in diesem Lernplan eingetragen.')) return; await api('sol_unlink', { id, link_id: +b.dataset.lrm }); return go(); }
    const m = P.members.find(x => x.id === +(b.dataset.mblock || b.dataset.mfree)); if (!m) return;
    if (b.dataset.mblock && !confirm(`${m.kuerzel} austragen?\n\n${m.kuerzel} kann dann keine Aufträge mehr stellen und sich nicht selbst wieder eintragen – bis du sie oder ihn wieder freigibst. Schon gestellte Aufträge bleiben stehen.`)) return;
    await api('sol_member', { id, member_id: m.id, op: b.dataset.mblock ? 'sperren' : 'freigeben' }); go();
  });
}

/* ---------- Aufträge: Liste, Belastung, Stellen/Ändern ---------- */
const fmt1 = x => String(Math.round(x * 10) / 10).replace('.', ',');
const WD = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];
const fmtDue = t => { const d = new Date(t * 1000); return `${WD[d.getDay()]} ${d.toLocaleDateString('de-DE', { day: 'numeric', month: 'numeric' })}, ${d.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })}`; };
export const fmtLate = s => s < 3600 ? `${Math.max(1, Math.round(s / 60))} min zu spät` : s < 48 * 3600 ? `${Math.round(s / 3600)} h zu spät` : `${Math.round(s / 86400)} Tage zu spät`;
const FULL = 90; // Minuten je Kind und Tag, ab denen ein Tag im Wochenstreifen „voll“ (gelb) ist
function loadChips(L) { if (!L) return ''; return L.avg_open ? `<span class="chip">${fmt1(L.avg_open)} offen</span><span class="chip" title="Minuten je Kind in den nächsten 7 Tagen (Ø, höchstens)">Ø ${L.avg_min} min · max. ${L.max_min}</span>` : '<span class="chip">keine offenen Aufträge</span>'; }
function weekStrip(L, big = false) {
  if (!L?.days) return ''; const mx = Math.max(FULL, ...L.days), now = new Date();
  return `<span class="sol-week${big ? ' big' : ''}" title="Ø Minuten je Kind an den nächsten 7 Tagen (fällige Aufträge)">${L.days.map((m, i) => `<span class="d${m >= FULL ? ' full' : ''}"><i style="height:${Math.max(4, Math.round(m / mx * 100))}%"></i><b>${WD[(now.getDay() + i) % 7]}</b>${big ? `<small>${m || ''}</small>` : ''}</span>`).join('')}</span>`;
}
/** Hinweis nach der Fälligkeit: eigene Aufträge, bei denen Kinder nicht erledigt haben (einmal sichtbar, danach in der Liste) */
function overHint(H, P, TK) {
  const { esc } = H, sidName = new Map(P.roster.map(r => [r.sid, r])), L = TK.tasks.filter(t => t.mine && t.over && !t.over_seen && t.done < t.n); if (!L.length) return '';
  return `<div class="c-hint sol-overhint"><b>Fällig gewesen, nicht alle erledigt:</b>${L.map(t => { const miss = (t.targets || []).filter(s => t.st?.[s]?.[0] !== 'erledigt').map(s => sidName.get(s)).filter(Boolean).sort(byName);
    return `<div>${fachTag(t.d?.f || t.fach)} <b>${esc(t.d?.t || 'Auftrag')}</b> <span class="help">(${fmtDue(t.due)})</span> – ${miss.length ? miss.map(r => esc(`${r.v} ${r.n}`)).join(', ') : plural(t.n - t.done, 'Kind', 'Kinder')}</div>`; }).join('')}</div>`;
}
async function openTasks(H, P, TK) { for (const t of TK.tasks) { try { t.d = P.ck ? await H.K.openExamDoc(P.ck, t.data_enc) : null; } catch (e) { t.d = null; } } }
function tasksHtml(H, P, TK, act) {
  const { esc } = H, L = TK.load, now = TK.now, sidName = new Map(P.roster.map(r => [r.sid, r])), nm = s => { const r = sidName.get(s); return r ? `${r.v} ${r.n}` : '?'; };
  const up = TK.tasks.filter(t => t.due >= now), past = TK.tasks.filter(t => t.due < now).reverse();
  const who = t => { if (!t.st) return ''; const D = [], W = [], O = [];
    for (const s of t.targets || []) { const z = t.st[s]; if (z?.[0] === 'erledigt') D.push(`${esc(nm(s))}${z[1] > t.due ? ` <span class="sol-late">(${fmtLate(z[1] - t.due)})</span>` : ''}`); else if (z?.[0] === 'arbeit') W.push(esc(nm(s))); else O.push(esc(nm(s))); }
    return `<div class="sol-who-st"><div><b>✓ erledigt (${D.length})</b> ${D.join(', ') || '–'}</div><div><b>in Arbeit (${W.length})</b> ${W.join(', ') || '–'}</div><div class="${t.over && O.length ? 'sol-bad' : ''}"><b>${t.over ? 'nicht erledigt' : 'noch offen'} (${O.length})</b> ${O.join(', ') || '–'}</div></div>`; };
  const row = t => { const d = t.d || { t: '(nicht lesbar)' };
    return `<details class="sol-task${t.over ? ' over' : ''}"><summary>${fachTag(d.f || t.fach)} <b>${esc(d.t || 'ohne Titel')}</b>${t.unit ? `<span class="chip" title="${esc(t.unit.title || '')}">▶ ${t.unit.form === 'challenge' ? 'Challenge' : 'Lernpfad'}</span>` : ''}<span class="help"> · ${t.over ? 'war fällig' : 'fällig'} ${fmtDue(t.due)} · ~${t.minutes} min · ${esc(t.kuerzel || '')}</span>
      <span class="sp"></span><span class="chip${t.done === t.n ? ' good' : t.over ? ' warn' : ''}">${t.done}/${t.n} erledigt</span>${t.late ? `<span class="chip warn">${t.late} zu spät</span>` : ''}${t.late_ok ? '<span class="chip" title="Nach der Fälligkeit darf noch abgegeben werden">Nachreichen erlaubt</span>' : ''}</summary>
      <div class="sol-tbody">${d.x ? `<p class="sol-text">${esc(d.x).replace(/\n/g, '<br>')}</p>` : ''}${(d.l || []).some(l => /^https?:\/\//i.test(l?.u)) ? `<ul class="sol-links">${d.l.filter(l => /^https?:\/\//i.test(l?.u)).map(l => `<li><a href="${esc(l.u)}" target="_blank" rel="noopener">${esc(l.t || l.u)}</a></li>`).join('')}</ul>` : ''}
      <p class="help">An ${plural(t.n, 'Kind', 'Kinder')}${t.late_ok ? ' · Nachreichen nach der Fälligkeit erlaubt' : ' · nach der Fälligkeit nicht mehr abzugeben'}</p>${TK.names ? who(t) : ''}
      ${t.edit ? `<div class="btns"><button class="btn sm" data-tedit="${t.id}">✎ Ändern</button><button class="btn sm ghost danger" data-tdel="${t.id}">🗑 Löschen</button></div>` : ''}</div></details>`; };
  const per = L.per ? [...P.roster].map(r => ({ r, x: L.per[r.sid] || { open: 0, min: 0 } })).sort((a, b) => b.x.min - a.x.min || byName(a.r, b.r)) : [];
  return `<section class="card"><div class="bar"><h2 style="margin:0">Aufträge</h2><span class="sp"></span>${act ? '<button class="btn sol-btn" id="sTask">＋ SOL-Auftrag</button>' : ''}</div>
    <div class="sol-load">${weekStrip(L, true)}<div><b>Belastung der Kinder</b><div class="help">nächste 7 Tage: Ø <b>${L.avg_min} min</b> je Kind, höchstens ${L.max_min} min · offene Aufträge Ø ${fmt1(L.avg_open)}, höchstens ${L.max_open}</div>
      ${TK.names && per.length ? '<button class="linkbtn" id="sPer">je Kind anzeigen</button>' : ''}</div></div>
    ${TK.names && per.length ? `<div id="perTab" hidden><div class="scroll-x"><table class="t"><tr><th>Kind</th><th>offen</th><th>Minuten (7 Tage)</th></tr>${per.map(({ r, x }) => `<tr><td>${esc(r.n)}, ${esc(r.v)}</td><td>${x.open}</td><td>${x.min}</td></tr>`).join('')}</table></div></div>` : ''}
    ${up.length ? up.map(row).join('') : '<p class="help">Gerade keine offenen Aufträge.</p>'}
    ${past.length ? `<details class="sol-past"><summary>Vergangene Aufträge (${past.length})</summary>${past.map(row).join('')}</details>` : ''}</section>`;
}
const pad = n => String(n).padStart(2, '0');
const dateVal = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
/** Auftrag stellen oder ändern: Titel, Arbeitsauftrag, Links, Fälligkeit (Standard 8:30), Minuten, Nachreichen, Empfänger; Vorschau der Belastung */
async function taskDialog(H, P, TK, link = null, task = null, done = null) {
  let PPL = P.ppl; if (!PPL && P.ck) try { const r = await H.api('pp_get', { id: P.plan.id }); PPL = await (await import('./pplan.js')).decrypt(H.K, P.ck, r.entries, r.exams); } catch (e) { PPL = []; } // Prüfungen um die Fälligkeit
  const { api, K, dialog, esc, field, toast } = H, me = P.members.find(m => m.self), myLinks = me?.links || [], kl = P.me?.role === 'kl';
  if (!P.ck) throw new Error('Der Schlüssel des Lernplans lässt sich noch nicht öffnen – SOL wird für dich gerade freigeschaltet.');
  if (!link && task?.link_id) link = myLinks.find(l => l.id === task.link_id) || null;
  if (!link && !task && myLinks.length === 1) link = myLinks[0];
  if (!myLinks.length && !kl) throw new Error('Bitte trag dich zuerst ein („Ich unterrichte hier“).');
  const [C, LP] = await Promise.all([api('catalog'), task ? null : api('lp_list').catch(() => ({ items: [] }))]), d0 = task?.d || {},
    LPS = (LP?.items || []).filter(x => (x.form === 'lernpfad' || x.form === 'challenge') && !x.meta?.ki && !x.meta?.leer), FN = { lernpfad: 'Lernpfad', challenge: 'Challenge' }, due0 = task ? new Date(task.due * 1000) : (() => { const x = new Date(); x.setDate(x.getDate() + 7); if (x.getDay() === 6) x.setDate(x.getDate() + 2); if (x.getDay() === 0) x.setDate(x.getDate() + 1); return x; })();
  const L = TK.load, kids = [...P.roster].sort(byName);
  const dlg = dialog(task ? 'SOL-Auftrag ändern' : `SOL-Auftrag · Lernplan ${esc(P.plan.name)}`, `
    ${!task && myLinks.length > 1 ? field('Für', `<select id="tl"><option value=""${link ? '' : ' selected'}>– bitte wählen –</option>${myLinks.map(l => `<option value="${l.id}"${link?.id === l.id ? ' selected' : ''}>${esc(l.fach || '–')}${l.kurs ? ' · Kurs ' + esc(l.kurs) : ''} · ${l.n == null ? 'alle Kinder' : plural(l.n, 'Kind', 'Kinder')}</option>`).join('')}${kl ? '<option value="0">Klassleitung · ganze Klasse</option>' : ''}</select>`) : ''}
    <div id="tfw">${field('Fach', `<select id="tf"><option value="">– Fach wählen –</option><option${(d0.f || '') === 'Klassenleitung' ? ' selected' : ''}>Klassenleitung</option>${(C.faecher || []).map(f => `<option${d0.f === f.name ? ' selected' : ''}>${esc(f.name)}</option>`).join('')}</select>`)}</div>
    ${field('Titel', `<input type="text" id="tt" maxlength="120" value="${esc(d0.t || '')}" placeholder="z. B. Arbeitsheft S. 89 Nr. 37">`)}
    ${field('Arbeitsauftrag', `<textarea id="tx" rows="5" placeholder="Was genau ist zu tun?">${esc(d0.x || '')}</textarea>`)}
    ${task ? (task.unit ? `<p class="help">Mit ${esc(FN[task.unit.form] || 'Lernpfad')} „${esc(task.unit.title || '')}“ – den Stand der Kinder siehst du im Kurs unter Unterricht.</p>` : '')
      : field('Lernpfad oder Challenge (optional)', `<select id="tlp"><option value="">– keiner –</option>${LPS.map(x => `<option value="${x.id}">${esc(x.title || 'ohne Titel')} (${FN[x.form]})</option>`).join('')}</select>`, 'Die Kinder bearbeiten ihn im Lernplan; mit „Abgeben“ ist der Auftrag erledigt. Den Stand siehst du im Kurs unter Unterricht.')}
    <div><b>Links</b> <span class="help">(optional, z. B. Material oder Erklärvideo)</span><div id="tls">${(d0.l || []).map(l => linkRow(esc, l)).join('')}</div><button class="btn sm" id="tla">＋ Link</button></div>
    <div class="row">${field('Fällig am', `<input type="date" id="tdd" value="${dateVal(due0)}">`)}${field('um', `<input type="time" id="tdt" value="${task ? `${pad(due0.getHours())}:${pad(due0.getMinutes())}` : '08:30'}">`)}${field('Zeitbedarf (Minuten)', `<input type="number" id="tm" min="1" max="600" step="5" value="${task?.minutes || ''}" placeholder="z. B. 20">`, 'ungefähr, je Kind')}</div>
    <label class="ck"><input type="checkbox" id="tlo"${task?.late_ok ? ' checked' : ''}> Nach der Fälligkeit noch abgeben (wird als „zu spät“ markiert)</label>
    <fieldset class="sol-who"><legend>An wen?</legend><label class="ck"><input type="radio" name="tw" value="all"> <span id="twa"></span></label><label class="ck"><input type="radio" name="tw" value="some"> nur einzelne Kinder</label></fieldset>
    <div id="twl" hidden><div class="bar"><button class="btn sm" data-all>alle anhaken</button><button class="btn sm" data-none>keine</button><span class="help" id="twn"></span></div><div class="sol-pick" id="twk"></div></div>
    <p class="sol-prev" id="tpv"></p><p class="help" id="tpp"></p>
    <div class="err" id="err"></div><div class="btns"><button class="btn" data-close>Abbrechen</button><button class="btn pri" id="go">${task ? 'Speichern' : 'Auftrag stellen'}</button></div>`, { wide: true });
  const el = dlg.el, q = s => $(s, el), cur = () => { const v = q('#tl') ? +q('#tl').value : (link?.id || 0); return myLinks.find(l => l.id === v) || null; };
  const unpicked = () => q('#tl') && q('#tl').value === ''; // mehrere Kurse/Fächer: bewusst wählen
  const group = () => { const l = cur(); return l?.sids ? kids.filter(r => l.sids.includes(r.sid)) : kids; };
  const sel = new Set(task?.targets || []);
  const drawWho = (keep = false) => { const G = group(); q('#twa').textContent = `alle ${G.length === kids.length ? `Kinder der ${P.plan.name}` : `${G.length} Kinder meiner Gruppe`} (${G.length})`;
    if (!keep) { const some = task && task.targets && task.targets.length < G.length; el.querySelector(`[name=tw][value=${some ? 'some' : 'all'}]`).checked = true; q('#twl').hidden = !some; }
    q('#twk').innerHTML = G.map(r => `<label class="ck"><input type="checkbox" data-sid="${esc(r.sid)}"${sel.has(r.sid) || (!task && false) ? ' checked' : ''}> ${esc(r.n)}, ${esc(r.v)}</label>`).join(''); cnt(); };
  const boxes = () => [...el.querySelectorAll('#twk [data-sid]')], cnt = () => { q('#twn').textContent = `${boxes().filter(b => b.checked).length} ausgewählt`; prev(); };
  const targets = () => el.querySelector('[name=tw][value=some]').checked ? boxes().filter(b => b.checked).map(b => b.dataset.sid) : group().map(r => r.sid);
  const due = () => { const v = q('#tdd').value, t = q('#tdt').value || '08:30'; return v ? Math.round(new Date(`${v}T${t}`).getTime() / 1000) : 0; };
  const ppNear = () => { const v = q('#tdd')?.value, o = q('#tpp'); if (!o) return; if (!v || !PPL?.length) { o.textContent = ''; return; }
    const d0 = new Date(v + 'T12:00:00'), near = PPL.filter(x => Math.abs((new Date(x.d + 'T12:00:00') - d0) / 864e5) <= 3 && ['Schulaufgabe', 'Kurzarbeit', 'angesagter Test', 'Test'].includes(x.a));
    o.innerHTML = near.length ? '<b>Prüfungsplan</b> rund um diesen Tag: ' + near.map(x => esc(`${new Date(x.d + 'T12:00:00').toLocaleDateString('de-DE', { weekday: 'short', day: 'numeric', month: 'numeric' })} ${x.f} (${x.a})`)).join(' · ') : ''; };
  el.addEventListener('input', e => { if (e.target.id === 'tdd') ppNear(); }); setTimeout(ppNear, 0);
  function prev() { // Vorschau: Minuten je Kind in den nächsten 7 Tagen mit diesem Auftrag
    const m = +q('#tm').value || 0, dd = due(), now = Date.now() / 1000, inWeek = dd > now && dd <= now + 7 * 86400, T = new Set(targets());
    if (!L.per) { q('#tpv').innerHTML = m && inWeek ? `Mit diesem Auftrag: Ø etwa <b>${Math.round(L.avg_min + m * T.size / L.n)} min</b> je Kind in den nächsten 7 Tagen (bisher Ø ${L.avg_min} min).` : ''; return; }
    const base = new Map(P.roster.map(r => [r.sid, L.per[r.sid]?.min || 0])); if (task && task.due > now && task.due <= now + 7 * 86400) for (const s of task.targets || []) if (base.has(s) && task.st?.[s]?.[0] !== 'erledigt') base.set(s, base.get(s) - task.minutes);
    const after = [...base].map(([s, v]) => v + (inWeek && T.has(s) ? m : 0)), n = Math.max(after.length, 1);
    q('#tpv').innerHTML = m ? `Mit diesem Auftrag: Ø <b>${Math.round(after.reduce((a, b) => a + b, 0) / n)} min</b> je Kind, höchstens <b>${Math.max(0, ...after)} min</b> in den nächsten 7 Tagen <span class="help">(bisher Ø ${L.avg_min}, höchstens ${L.max_min})</span>${inWeek ? '' : ' <span class="help">– dieser Auftrag ist erst danach fällig</span>'}` : '';
  }
  const fachVis = () => { const l = cur(); q('#tfw').hidden = unpicked() || (!!l?.fach && !task); };
  q('#tl') && (q('#tl').onchange = () => { fachVis(); drawWho(); });
  el.querySelectorAll('[name=tw]').forEach(r => r.onchange = () => { q('#twl').hidden = !el.querySelector('[name=tw][value=some]').checked; prev(); });
  q('[data-all]').onclick = () => { boxes().forEach(b => b.checked = true); cnt(); }; q('[data-none]').onclick = () => { boxes().forEach(b => b.checked = false); cnt(); };
  el.addEventListener('change', e => { if (e.target.matches('#twk [data-sid]')) cnt(); if (e.target.matches('#tdd,#tdt')) prev(); }); q('#tm').oninput = prev;
  q('#tla').onclick = e => { e.preventDefault(); q('#tls').insertAdjacentHTML('beforeend', linkRow(esc, {})); };
  el.addEventListener('click', e => { const x = e.target.closest('[data-lx]'); if (x) { e.preventDefault(); x.closest('.sol-lrow').remove(); } });
  if (!q('#tf').value && cur()?.fach) q('#tf').value = cur().fach;
  fachVis(); drawWho();
  el.addEventListener('input', () => { q('#err').textContent = ''; });
  q('#go').onclick = async () => {
    const err = t => { q('#err').textContent = t; }, l = cur(), title = q('#tt').value.trim(), m = +q('#tm').value, dd = due(), fach = l?.fach && q('#tfw').hidden ? l.fach : q('#tf').value;
    const links = [...el.querySelectorAll('.sol-lrow')].map(r => ({ t: r.querySelector('[data-lt]').value.trim(), u: r.querySelector('[data-lu]').value.trim() })).filter(x => x.u);
    if (unpicked()) return err('Bitte oben wählen, für welchen Kurs bzw. welches Fach der Auftrag ist.');
    if (!title) return err('Bitte einen Titel eintragen.'); if (!fach) return err('Bitte das Fach wählen.');
    if (!dd) return err('Bitte die Fälligkeit wählen.'); if (!task && dd < Date.now() / 1000) return err('Die Fälligkeit liegt in der Vergangenheit.');
    if (!(m >= 1 && m <= 600)) return err('Bitte den ungefähren Zeitbedarf in Minuten angeben (1–600).');
    if (links.some(x => !/^https?:\/\//i.test(x.u))) return err('Links bitte mit http:// oder https:// beginnen.');
    const T = targets(); if (!T.length) return err('Bitte mindestens ein Kind wählen.');
    let unit; const lpid = +(q('#tlp')?.value || 0);
    if (lpid) try { const { item } = await api('lp_get', { id: lpid }), doc = await K.open(H.S.priv, item.doc_enc);
      doc.id = 'u-' + Array.from(crypto.getRandomValues(new Uint8Array(9)), b => b.toString(36).padStart(2, '0')).join(''); doc.srcLp = item.id; delete doc.versions;
      unit = { title: item.title || title, form: item.form, doc_enc: await K.sealExamDoc(P.ck, doc) }; } catch (er) { return err('Der Lernpfad lässt sich nicht öffnen: ' + er.message); }
    try { await api('sol_task_save', { unit, id: P.plan.id, task_id: task?.id || 0, link_id: task ? task.link_id || 0 : l?.id || 0, targets: T, due: dd, minutes: m, late_ok: q('#tlo').checked,
        data_enc: await K.sealExamDoc(P.ck, { t: title, x: q('#tx').value.trim(), f: fach, l: links }) });
      dlg.close(); toast(task ? '✓ Auftrag geändert' : `✓ Auftrag gestellt – ${plural(T.length, 'Kind sieht', 'Kinder sehen')} ihn im Lernplan`, 5000); done?.(); } catch (er) { err(er.message); }
  };
}
const linkRow = (esc, l) => `<div class="row sol-lrow"><input type="text" data-lt placeholder="Beschriftung" value="${esc(l.t || '')}"><input type="text" inputmode="url" autocapitalize="off" data-lu placeholder="https://…" value="${esc(l.u || '')}"><button class="btn sm ghost" data-lx aria-label="Link entfernen">✕</button></div>`;
/** Kursstatistik: SOL-Aufträge aus diesem Kurs, je Kind erledigt / zu spät / nicht erledigt */
export async function kursSolStat(H, kid, el) {
  const { api, esc, K } = H; let R; try { R = await api('sol_kurs_stat', { kurs_id: kid }); } catch (e) { return; } if (!R.tasks.length) { el.innerHTML = ''; return; }
  const names = new Map(); let tk = null; try { tk = await teacherKey(H); } catch (e) { }
  for (const p of R.plans) try { const ck = (await K.openExamDoc(tk, p.sol_key_tk)).k; p.ck = ck; for (const r of await K.openExamDoc(tk, p.sol_roster_tk)) names.set(`${p.id}|${r.sid}`, r); } catch (e) { }
  for (const t of R.tasks) { const p = R.plans.find(x => x.id === t.plan); try { t.d = p?.ck ? await K.openExamDoc(p.ck, t.data_enc) : {}; } catch (e) { t.d = {}; } }
  const kids = new Map(); for (const t of R.tasks) for (const s of t.targets) { const key = `${t.plan}|${s}`; if (!kids.has(key)) kids.set(key, names.get(key) || { n: '?', v: '' }); }
  const cell = (t, key) => { const s = key.split('|')[1]; if (t.plan !== +key.split('|')[0] || !t.targets.includes(s)) return '<td></td>'; const z = t.st[s], over = t.due < R.now;
    if (z?.[0] === 'erledigt') return z[1] > t.due ? `<td class="u-st half" title="${esc(fmtLate(z[1] - t.due))}">✓</td>` : '<td class="u-st ok" title="erledigt">✓</td>';
    if (over && !t.late_ok) return '<td class="u-st sol-no" title="nicht erledigt">✗</td>';
    return `<td class="u-st${z?.[0] === 'arbeit' ? ' seen' : ''}" title="${z?.[0] === 'arbeit' ? 'in Arbeit' : over ? 'überfällig' : 'offen'}">${z?.[0] === 'arbeit' ? '◐' : over ? '!' : ''}</td>`; };
  const sum = key => { let a = 0, l = 0, n = 0; for (const t of R.tasks) { const s = key.split('|')[1]; if (t.plan !== +key.split('|')[0] || !t.targets.includes(s)) continue; const z = t.st[s];
    if (z?.[0] === 'erledigt') { a++; if (z[1] > t.due) l++; } else if (t.due < R.now && !t.late_ok) n++; } return `${a} ✓${l ? ` · ${l} zu spät` : ''}${n ? ` · <b class="sol-bad">${n} nicht erledigt</b>` : ''}`; };
  const rows = [...kids].sort((a, b) => byName(a[1], b[1]));
  el.innerHTML = `<section class="card"><h2>SOL-Aufträge aus diesem Kurs</h2><p class="help">✓ erledigt · gelb = zu spät · ✗ nicht erledigt (Fälligkeit vorbei) · ◐ in Arbeit · ! überfällig (Nachreichen erlaubt)</p>
    <div class="scroll-x"><table class="t u-tab"><tr><th>Name</th>${R.tasks.map((t, i) => `<th class="u-st" title="${esc(t.d?.t || '')} – fällig ${esc(fmtDue(t.due))}">${i + 1}</th>`).join('')}<th>Summe</th></tr>
    ${rows.map(([key, r]) => `<tr><td>${esc(r.n)}, ${esc(r.v)}</td>${R.tasks.map(t => cell(t, key)).join('')}<td class="nowrap help">${sum(key)}</td></tr>`).join('')}</table></div>
    <p class="help">${R.tasks.map((t, i) => `${i + 1}: ${esc(t.d?.t || 'Auftrag')} (${esc(fmtDue(t.due))})`).join(' · ')}</p></section>`;
}
/** „＋ SOL-Auftrag“ im Kurs: verbundenen Lernplan nehmen – sonst Lernplan wählen und eintragen */
export async function taskFromKurs(H, kid) {
  const { api, dialog, esc, toast } = H;
  try {
    const r = await api('sol_kurs', { kurs_id: kid });
    const open = async (planId, linkId) => { const [P, TK] = await Promise.all([getPlan(H, planId), api('sol_tasks', { id: planId })]); await openTasks(H, P, TK);
      const l = P.members.find(m => m.self)?.links.find(x => x.id === linkId); return taskDialog(H, P, TK, l || null, null, () => { location.hash = `#/sol/${planId}`; }); };
    if (r.links.length) return open(r.links[0].plan_id, r.links[0].link_id);
    if (!r.plans.length) { dialog('SOL-Auftrag', `<p>Für das Schuljahr ${esc(r.kurs.schuljahr)} gibt es noch keinen Lernplan. Den legt die Klassleitung im Modul SOL an.</p><div class="btns"><button class="btn pri" data-close>OK</button></div>`); return; }
    const pre = r.plans.find(p => norm(p.name) === norm(r.kurs.name))?.id || '';
    const d = dialog('Mit welchem Lernplan verbinden?', `<p class="help">Dein Kurs <b>${esc(r.kurs.name)}${r.kurs.fach ? ' ' + esc(r.kurs.fach) : ''}</b> ist noch mit keinem Lernplan verbunden. Einmal verbinden – danach gehen deine SOL-Aufträge aus diesem Kurs immer dorthin.</p>
      <select id="pp"><option value="">– Lernplan wählen –</option>${r.plans.map(p => `<option value="${p.id}"${p.id === pre ? ' selected' : ''}>Lernplan ${esc(p.name)}</option>`).join('')}</select>
      <div class="err" id="err"></div><div class="btns"><button class="btn" data-close>Abbrechen</button><button class="btn pri" id="go">Weiter</button></div>`);
    $('#go', d.el).onclick = async () => { const id = +$('#pp', d.el).value; if (!id) { $('#err', d.el).textContent = 'Bitte den Lernplan der Klasse wählen.'; return; } d.close();
      try { const P = await getPlan(H, id);
        const after = async () => { const x = await api('sol_kurs', { kurs_id: kid }); const l = x.links.find(y => y.plan_id === id); if (l) await open(id, l.link_id); }; after.quiet = true;
        await joinDialog(H, P, null, after, kid); } catch (er) { toast('⚠ ' + esc(er.message), 5000); } };
  } catch (er) { toast('⚠ ' + esc(er.message), 5000); }
}

/* ---------- „Ich unterrichte hier“: Kurs, Fach und Teilgruppe ---------- */
async function joinDialog(H, P, link = null, done = null, preKurs = 0) {
  const { S, api, dialog, esc, field, toast } = H;
  if (!P.roster.length && P.plan.roster_n) throw new Error('Die Namensliste lässt sich noch nicht öffnen – SOL wird für dich gerade freigeschaltet.');
  const [C, KL] = await Promise.all([api('catalog'), api('cl_list', { schuljahr: P.plan.schuljahr })]);
  const kurse = KL.classes.sort((a, b) => sortK(a.name, b.name) || sortK(a.fach, b.fach)), used = new Set((P.members.find(m => m.self)?.links || []).filter(l => l !== link).map(l => l.kurs_id));
  const pre = link ? link.kurs_id || '' : preKurs || (kurse.find(c => norm(c.name) === norm(P.plan.name) && !used.has(c.id))?.id || '');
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
    try { await api('sol_join', { id: P.plan.id, kurs_id: kurs, fach, sids, link_id: link?.id || 0 }); d.close(); if (done?.quiet) return done(kurs); toast(link ? '✓ gespeichert' : `✓ Eingetragen – die Klassleitung der ${esc(P.plan.name)} bekommt einen Hinweis`, 5000);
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
    return { id, R, k }; };
  const d7 = await mk('7d', DEMO_KIDS), R = d7.R, ev = R.filter((_, i) => i % 3 === 0).map(r => r.sid), kath = R.filter((_, i) => i % 3 === 1).map(r => r.sid), all = R.map(r => r.sid);
  const D = 86400, at = (d, h, m = 30) => { const x = new Date(); x.setDate(x.getDate() + d); x.setHours(h, m, 0, 0); return Math.round((x.getTime() - Date.now()) / 1000); }; // Sekunden ab jetzt
  const st = (sids, n, state, when) => sids.slice(0, n).map(sid => ({ sid, state, at: when }));
  const T = async (x, due, minutes, sids, status = [], late_ok = false) => ({ due, minutes, late_ok, targets: sids, status, data_enc: await K.sealExamDoc(d7.k, x) });
  await api('sol_demo', { id: d7.id, members: [
    { label: 'BE', fach: 'Deutsch', seen: 1, tasks: [await T({ t: 'Lektüre: Kapitel 3 lesen', x: 'Lies Kapitel 3 von „Das fliegende Klassenzimmer“ und notiere in drei Sätzen, was passiert.', f: 'Deutsch' }, at(2, 8), 30, all, [...st(all, 6, 'erledigt', -3600), ...st(all.slice(6), 3, 'arbeit', -1800)]),
      await T({ t: 'Steckbrief zur Hauptfigur', x: 'Erstelle einen Steckbrief zu Martin Thaler (Aussehen, Eigenschaften, Zitat).', f: 'Deutsch' }, at(3, 8), 45, all)] },
    { label: 'MY', fach: 'Mathematik', seen: 1, tasks: [await T({ t: 'Arbeitsheft S. 89 Nr. 37 a–d', x: 'Rechne Aufgabe 37 a–d im Arbeitsheft und kontrolliere mit den Lösungen hinten im Heft.', f: 'Mathematik' }, at(1, 8), 20, all, st(all, 9, 'erledigt', -7200))] },
    { label: 'LZ', fach: 'Englisch', seen: 1, tasks: [await T({ t: 'Vocabulary Unit 4', x: 'Learn the words of Unit 4 (p. 210–212). Practise with the online set.', f: 'Englisch', l: [{ t: 'Wortschatz-Übung', u: 'https://example.org/unit4' }] }, at(3, 8), 15, all, st(all, 4, 'erledigt', -900))] },
    { label: 'RO', fach: 'Ev. Religion', sids: ev, seen: 1, tasks: [await T({ t: 'Psalm 23 auswendig lernen', x: 'Lerne Psalm 23 auswendig – wir tragen ihn in der nächsten Stunde vor.', f: 'Ev. Religion' }, at(4, 8), 15, ev)] },
    { label: 'SK', fach: 'Kath. Religion', sids: kath },
    { label: 'HU', fach: 'Geschichte', tasks: [await T({ t: 'Quellenarbeit: Leben auf der Burg', x: 'Bearbeite das Arbeitsblatt zur Quelle über das Leben auf einer Burg (Aufgaben 1–3).', f: 'Geschichte' }, at(-1, 8), 25, all, [...st(all, 8, 'erledigt', at(-2, 17)), ...st(all.slice(8), 2, 'erledigt', at(-1, 8, 42))])] } ] });
  try { const C = (await api('cl_list', { schuljahr: L.schuljahr })).classes.find(c => norm(c.name) === '7d'); if (C) { await api('sol_join', { id: d7.id, kurs_id: C.id, fach: '', sids: null });
    const G = await api('sol_get', { id: d7.id }), l = G.members.find(m => m.self)?.links[0];
    if (l) await api('sol_task_save', { id: d7.id, link_id: l.id, targets: all, due: Math.round(Date.now() / 1000) + at(3, 8), minutes: 30, late_ok: true,
      data_enc: await K.sealExamDoc(d7.k, { t: 'Versuchsprotokoll Magnetfeld fertigstellen', x: 'Ergänze im Protokoll die Auswertung und die Skizze der Feldlinien.', f: 'Physik' }) }); } } catch (e) { }
  const more = n => DEMO_KIDS.map((x, i) => ({ v: x.v, n: String.fromCharCode(65 + ((i + n) % 26)) + x.n.slice(1) }));
  await mk('7a', more(3), { demo_kl: 'KU' }); await mk('7b', more(7), { demo_kl: 'LE' }); await mk('8c', more(11), { demo_kl: 'WA' });
}
