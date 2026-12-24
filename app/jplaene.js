// Unterricht › Jahrespläne (#/unterricht/plaene, einzeln /<id>): alle Pläne der Lehrkraft – auch die, denen gerade kein Kurs folgt –
// und die mit ihr geteilten. Anlegen, umbenennen, kopieren (neues Schuljahr), löschen, teilen (lesen oder bearbeiten).
// Verschlüsselung: ein Schlüssel je Plan (jplan.js); beim Teilen wird er neu gewürfelt und für jede Kolleg:in mit ihrem öffentlichen Schlüssel versiegelt.
import { ic } from './icons.js';
import * as JP from './jplan.js';

const $ = (s, r = document) => r.querySelector(s);
const std = pl => pl.d.blocks.filter(b => !b.opt).reduce((s, b) => s + (+b.std || 0), 0);
const dat = t => new Date(t * 1000).toLocaleDateString('de-DE', { day: 'numeric', month: 'numeric', year: 'numeric' });
const back = () => { location.hash = '#/unterricht/plaene'; };

/** Name abfragen (Dialog statt prompt) */
function nameDlg(H, title, label, val, ok, fn, help = '') {
  const d = H.dialog(title, `<label class="f">${label}<input type="text" id="jnN" maxlength="80" value="${H.esc(val)}"></label>${help ? `<p class="help">${help}</p>` : ''}<div class="err" id="err"></div><div class="btns"><button class="btn" data-close>Abbrechen</button><button class="btn pri" id="jnOk">${ok}</button></div>`);
  const i = $('#jnN', d.el), go = async () => { const v = i.value.trim(); if (!v) { $('#err', d.el).textContent = 'Bitte einen Namen eintragen.'; return; } $('#jnOk', d.el).disabled = true; try { await fn(v); d.close(); } catch (er) { $('#err', d.el).textContent = er.message; $('#jnOk', d.el).disabled = false; } };
  $('#jnOk', d.el).onclick = go; i.onkeydown = ev => { if (ev.key === 'Enter') go(); }; setTimeout(() => { i.focus(); i.select(); }, 50);
}
const renameDlg = (H, pl, done) => nameDlg(H, 'Jahresplan umbenennen', 'Name', pl.d.name || '', 'Umbenennen', async v => { await JP.mut(H, pl, d => { d.name = v; }); done(); }, pl.mit.length || !pl.own ? 'Der Name ändert sich für alle, mit denen der Plan geteilt ist.' : '');
const copyDlg = (H, pl) => nameDlg(H, 'Jahresplan kopieren', 'Name der Kopie', `${pl.d.name || 'Plan'} – Kopie`, 'Kopieren', async v => { const id = await JP.copyPlan(H, pl, v); H.toast('✓ Kopie angelegt – sie gehört nur dir', 4000); location.hash = `#/unterricht/plaene/${id}`; },
  'Die Kopie ist unabhängig, zum Beispiel fürs neue Schuljahr: Änderungen wirken nicht auf den ursprünglichen Plan. Deine gemerkten Lernpakete kommen mit.');

function delDlg(H, pl, done) {
  const { esc } = H, K = pl.kurse, f = K.map(k => esc(k.name + (k.fach ? ' ' + k.fach : ''))).join(', ');
  if (pl.own && K.length) { H.dialog('Jahresplan löschen', `<p>„${esc(pl.d.name || '')}“ wird noch genutzt: ${f} ${K.length === 1 ? 'folgt' : 'folgen'} ihm.</p><p class="help">Öffne ${K.length === 1 ? 'den Kurs' : 'die Kurse'} und wähle unter dem Jahresplan „Vom Plan lösen“. Danach lässt er sich löschen.</p><div class="btns"><button class="btn pri" data-close>Verstanden</button></div>`); return; }
  const d = H.dialog(pl.own ? 'Jahresplan löschen?' : 'Aus deiner Liste nehmen?', pl.own
    ? `<p>„${esc(pl.d.name || '')}“ wird endgültig gelöscht. Deine Lernpakete bleiben.</p>${pl.mit.length ? `<p class="warnbox">Der Plan ist mit ${esc(pl.mit.map(x => x.kuerzel).join(', '))} geteilt. Wer ihn in einem eigenen Kurs nutzt, behält eine eigene Kopie, bei allen anderen verschwindet er.</p>` : ''}<div class="err" id="err"></div><div class="btns"><button class="btn" data-close>Abbrechen</button><button class="btn danger" id="jdOk">Löschen</button></div>`
    : `<p>„${esc(pl.d.name || '')}“ gehört ${esc(pl.owner)} und bleibt dort erhalten.</p>${K.length ? `<p class="help">${f} ${K.length === 1 ? 'folgt' : 'folgen'} dem Plan: Dafür behältst du eine eigene Kopie auf dem jetzigen Stand.</p>` : ''}<div class="err" id="err"></div><div class="btns"><button class="btn" data-close>Abbrechen</button><button class="btn pri" id="jdOk">Aus der Liste nehmen</button></div>`);
  $('#jdOk', d.el).onclick = async () => { try { await H.api('jp_del', { id: pl.id }); d.close(); H.toast(pl.own ? '🗑 Jahresplan gelöscht' : '✓ Nicht mehr in deiner Liste', 4000); done(); } catch (er) { $('#err', d.el).textContent = er.message; } };
}

/** Teilen: je Kolleg:in „nicht“, „lesen“ oder „bearbeiten“; Fachschaft auf einmal */
async function shareDlg(H, pl, done) {
  const { esc, K, S } = H; let T; try { [T] = await Promise.all([H.api('lps_targets')]); } catch (er) { return H.toast('⚠ ' + esc(er.message)); }
  const U = T.users || [], F = (T.fachschaften || []).filter(f => f.members.length), W = new Map(pl.mit.map(x => [x.id, +x.w ? 'w' : 'r']));
  const d = H.dialog(`${ic('share')} „${esc(pl.d.name || 'Jahresplan')}“ teilen`, !U.length ? '<p>Es gibt noch keine weiteren Lehrkräfte mit eingerichtetem Konto.</p><div class="btns"><button class="btn" data-close>Schließen</button></div>' : `
    <p class="help" style="margin-top:0">Alle arbeiten am <b>selben Plan</b>: Änderungen an Lernbereichen, Stunden und geplanten Lernzeiten sehen alle. Privat bleiben deine Kurse, deine gehaltenen Lernzeiten und deine Lernpakete. Verschlüsselt – nur ihr könnt den Plan öffnen.</p>
    ${F.length ? `<div class="jp-shf">${F.map(f => `<div class="bar"><b>Fachschaft ${esc(f.name)}</b><span class="help">${f.members.length}</span><span class="sp"></span><button type="button" class="btn sm" data-shf="${f.id}|r">alle lesen</button><button type="button" class="btn sm" data-shf="${f.id}|w">alle bearbeiten</button></div>`).join('')}</div>` : ''}
    ${U.length > 8 ? '<label class="f">Suchen<input type="search" id="jsQ" placeholder="Kürzel oder Name …"></label>' : ''}
    <div class="jp-shl" role="group" aria-label="Kolleg:innen">${U.map(u => `<label class="jp-shr" data-n="${esc((u.kuerzel + ' ' + (u.name || '')).toLowerCase())}"><span><b>${esc(u.kuerzel)}</b>${u.name ? ` <span class="help">${esc(u.name)}</span>` : ''}</span><select data-shu="${u.id}" aria-label="Recht für ${esc(u.kuerzel)}">${[['', 'nicht geteilt'], ['r', 'lesen'], ['w', 'bearbeiten']].map(([v, t]) => `<option value="${v}"${(W.get(+u.id) || '') === v ? ' selected' : ''}>${t}</option>`).join('')}</select></label>`).join('')}</div>
    <p class="help">Wer später zur Fachschaft kommt, ist nicht automatisch dabei. Nimmst du jemanden heraus, dessen Kurs dem Plan folgt, behält er eine eigene Kopie.</p>
    <div class="err" id="err"></div><div class="btns"><span class="help" id="jsN"></span><span class="sp"></span><button class="btn" data-close>Abbrechen</button><button class="btn pri" id="jsOk">Speichern</button></div>`);
  const E = q => $(q, d.el); if (!U.length) return;
  const sel = () => [...d.el.querySelectorAll('[data-shu]')], cnt = () => { const n = sel().filter(x => x.value).length; E('#jsN').textContent = n ? `mit ${n} geteilt` : 'mit niemandem geteilt'; }; cnt();
  d.el.addEventListener('change', cnt);
  d.el.addEventListener('click', ev => { const b = ev.target.closest('[data-shf]'); if (!b) return; const [id, w] = b.dataset.shf.split('|'), M = new Set(F.find(f => String(f.id) === id).members.map(m => String(m.id))); sel().forEach(x => { if (M.has(x.dataset.shu)) x.value = w; }); cnt(); });
  if (E('#jsQ')) E('#jsQ').oninput = ev => { const q = ev.target.value.trim().toLowerCase(); d.el.querySelectorAll('.jp-shr').forEach(r => { r.hidden = !!q && !r.dataset.n.includes(q); }); };
  E('#jsOk').onclick = async () => {
    const want = sel().filter(x => x.value).map(x => ({ u: U.find(u => String(u.id) === x.dataset.shu), w: x.value === 'w' })); E('#jsOk').disabled = true; E('#err').textContent = '';
    try {
      for (let n = 0; ; n++) { // neuer Planschlüssel; hat inzwischen jemand gespeichert, auf dessen Fassung noch einmal
        const k = K.newExamKey(), members = await Promise.all(want.map(async x => ({ user_id: +x.u.id, w: x.w ? 1 : 0, key_enc: await K.seal(x.u.pub_key, { k }) })));
        try { await H.api('jp_share', { id: pl.id, v: pl.v, enc: await K.sealExamDoc(k, pl.d), key: await K.seal(S.keys.pub_key, { k }), members }); break; }
        catch (er) { if (er.status !== 409 || n >= 3) throw er; const f = (await JP.loadPlans(H, pl.id))[0]; if (!f) throw er; Object.assign(pl, f); }
      }
      d.close(); H.toast(want.length ? `✓ Geteilt mit ${want.length} ${want.length === 1 ? 'Kolleg:in' : 'Kolleg:innen'}` : '✓ Der Plan ist nicht mehr geteilt', 4000); done();
    } catch (er) { E('#err').textContent = er.message; E('#jsOk').disabled = false; }
  };
}

/** neuer Plan ohne Kurs: Fach, Jahrgangsstufe, aus dem Lehrplan */
async function newDlg(H) {
  const { esc } = H, [C, L] = await Promise.all([H.api('catalog'), import('../vendor/pathfinder/core/pflehrplan.js')]), F = C.faecher || [];
  const d = H.dialog(`${ic('plus')} Neuer Jahresplan`, `<div class="jp-f"><label class="f">Fach<select id="jnF">${F.map(f => `<option>${esc(f.name)}</option>`).join('')}</select></label><label class="f">Jahrgangsstufe<select id="jnJ">${[5, 6, 7, 8, 9, 10, 11, 12, 13].map(j => `<option${j === 9 ? ' selected' : ''}>${j}</option>`).join('')}</select></label></div>
    <label class="f">Name<input type="text" id="jnN" maxlength="80"></label><div id="jnG"></div><p class="help" id="jnV"></p>
    <p class="help">Stundenrichtwerte stammen aus dem LehrplanPLUS und wurden automatisch übernommen – bitte kurz gegenlesen.</p>
    <div class="err" id="err"></div><div class="btns"><button class="btn" data-close>Abbrechen</button><button class="btn pri" id="jnOk">Anlegen</button></div>`);
  const E = q => $(q, d.el); let own = false;
  const draw = () => { const f = E('#jnF').value, j = +E('#jnJ').value, B = f ? L.lernbereiche(f, j) : []; if (!own) E('#jnN').value = `${f} ${j}`;
    E('#jnG').innerHTML = JP.gruppenHtml(H, B); info(); };
  const info = () => { const f = E('#jnF').value, j = +E('#jnJ').value, B = f ? L.lernbereiche(f, j) : [], { n, std } = JP.gruppenStand(B, f ? L.stundenrichtwerte(f, j) : {}, JP.gruppenWahl(d.el));
    E('#jnV').textContent = B.length ? `${n} Lernbereiche. ${std ? `Richtwert ${std} Std.` : JP.ohneStd(B.filter(x => !x.g || JP.gruppenWahl(d.el).has(x.g)))}` : `Für ${f} ${j} ist noch kein Lehrplan hinterlegt – der Plan startet leer, mit eigenen Blöcken.`; };
  E('#jnN').oninput = () => { own = true; }; E('#jnG').onchange = info; E('#jnF').onchange = E('#jnJ').onchange = draw; draw();
  E('#jnOk').onclick = async () => { try { const fach = E('#jnF').value, jg = +E('#jnJ').value, G = JP.gruppenWahl(d.el);
    const id = await JP.createPlan(H, { v: 1, fach, jg, name: E('#jnN').value.trim() || `${fach} ${jg}`, blocks: await JP.lehrplanBlocks(fach, jg, G) }); d.close(); location.hash = `#/unterricht/plaene/${id}`; } catch (er) { E('#err').textContent = er.message; } };
}

const menuHtml = (pl, demo) => `<div class="ev-more"><button class="btn sm ghost" data-jm="${pl.id}" aria-haspopup="menu" aria-expanded="false" aria-label="Aktionen">${ic('dots')}</button><div class="ev-menu" role="menu" hidden>
  ${pl.own && !demo ? `<button role="menuitem" data-ja="share">${ic('share')} Teilen …</button>` : ''}${pl.w ? `<button role="menuitem" data-ja="name">${ic('edit')} Umbenennen</button>` : ''}<button role="menuitem" data-ja="copy">${ic('copy')} Als Kopie (neues Schuljahr)</button><button role="menuitem" class="danger" data-ja="del">${ic('trash')} ${pl.own ? 'Löschen' : 'Aus meiner Liste nehmen'}</button></div></div>`;
function act(H, pl, a, done, away) { if (a === 'share') shareDlg(H, pl, done); else if (a === 'name') renameDlg(H, pl, done); else if (a === 'copy') copyDlg(H, pl); else if (a === 'del') delDlg(H, pl, away || done); }
function menus(H, el, find, done, away) {
  const shut = keep => el.querySelectorAll('.ev-menu:not([hidden])').forEach(m => { if (m !== keep) { m.hidden = true; m.previousElementSibling?.setAttribute('aria-expanded', 'false'); } });
  el.onclick = ev => { const b = ev.target.closest('[data-jm]'); if (b) { const m = b.nextElementSibling, o = m.hidden; shut(m); m.hidden = !o; b.setAttribute('aria-expanded', String(o)); return; }
    const a = ev.target.closest('[data-ja]'); shut(); if (a) { const pl = find(a); if (pl) act(H, pl, a.dataset.ja, done, away); return; }
    if (ev.target.closest('[data-jnew]')) return newDlg(H).catch(er => H.toast('⚠ ' + H.esc(er.message)));
    const r = ev.target.closest('[data-jgo]'); if (r && !ev.target.closest('a, button, .ev-menu')) location.hash = `#/unterricht/plaene/${r.dataset.jgo}`; };
  el.onkeydown = ev => { if (ev.key === 'Escape') shut(); };
}

/** Liste aller Pläne */
export async function viewList(H, el) {
  const { esc } = H, again = () => viewList(H, el); let L; try { L = await JP.loadPlans(H); } catch (er) { el.innerHTML = `<p class="err">${esc(er.message)}</p>`; return; }
  if (!el.isConnected) return;
  const row = pl => { const h = std(pl), n = pl.d.blocks.reduce((s, b) => s + (b.items || []).filter(x => !x.pr).length, 0), K = pl.kurse;
    if (pl.zu) return `<article class="card jp-row"><div class="jp-rk"><b>Nicht lesbar</b><span class="help">${pl.own ? 'Der Schlüssel passt nicht mehr zu deinem Konto.' : `Geteilt von ${esc(pl.owner)} – bitte sie oder ihn, den Plan noch einmal mit dir zu teilen (nach einem neuen Schlüsselpaar nötig).`}</span></div>${menuHtml({ ...pl, w: false })}</article>`;
    return `<article class="card jp-row" data-jgo="${pl.id}"><div class="jp-rk"><a class="ovs-name" href="#/unterricht/plaene/${pl.id}">${esc(pl.d.name || 'ohne Namen')} ›</a><span class="help">${esc([pl.d.fach, pl.d.jg ? `Jahrgangsstufe ${pl.d.jg}` : ''].filter(Boolean).join(' · '))}</span></div>
      <div class="jp-ri"><span>${pl.d.blocks.length} ${pl.d.blocks.length === 1 ? 'Block' : 'Blöcke'}${h ? ` · ${h} Std.` : ''}${n ? ` · ${n} geplante Lernzeiten` : ''}</span>
        <span class="help">${K.length ? `${K.length === 1 ? 'Kurs' : 'Kurse'}: ${esc(K.map(k => k.name).join(', '))}` : 'folgt gerade kein Kurs von dir'}</span>
        ${JP.mitTxt(H, pl) ? `<span class="help jp-mit">${ic('users')} ${JP.mitTxt(H, pl)}</span>` : ''}</div>
      ${pl.neu ? '<span class="chip good">neu</span>' : ''}<span class="help nowrap">${esc(dat(pl.updated))}${!pl.by_me && pl.by ? ` · ${esc(pl.by)}` : ''}</span>${menuHtml(pl, H.S.user.is_demo)}</article>`; };
  const A = L.filter(x => x.own), B = L.filter(x => !x.own);
  el.innerHTML = `<div class="bar"><h1>Jahrespläne</h1><span class="sp"></span><button class="btn pri" data-jnew>${ic('plus')} Jahresplan</button></div>
    <p class="help">Ein Plan gehört dir, nicht dem Kurs: Er bleibt, wenn ein Kurs gelöscht wird, und lässt sich im nächsten Schuljahr wieder verwenden.</p>
    ${A.length ? `<div class="ovs">${A.map(row).join('')}</div>` : `<div class="card"><p>Du hast noch keinen Jahresplan. Lege hier einen an oder direkt in einem Kurs.</p></div>`}
    ${B.length ? `<h2 class="jp-h2">Mit dir geteilt</h2><div class="ovs">${B.map(row).join('')}</div>` : ''}`;
  menus(H, el, b => L.find(x => x.id === +b.closest('.ev-more').querySelector('[data-jm]').dataset.jm), again);
}

/** ein Plan allein (ohne Kurs): bearbeiten wie im Kurs, dazu Teilen, Kopieren, Löschen */
export async function viewOne(H, el, id, X) {
  const { esc } = H, P = { cid: 0, c: { plan_id: id, name: '', fach: '' }, units: [], jp: {} };
  await JP.planLoad(H, P); if (!el.isConnected) return; const pl = P.jp.plans.find(x => x.id === id);
  if (!pl || pl.zu) { el.innerHTML = `<a class="back" href="#/unterricht/plaene">‹ Jahrespläne</a><p class="err">${esc(P.jp.err || 'Diesen Jahresplan gibt es nicht (mehr) oder er wird nicht mehr mit dir geteilt.')}</p>`; return; }
  if (pl.neu) H.api('jp_seen', { id }).then(() => H.api('jp_new')).then(r => { const c = document.querySelector('.kn-nav [data-ut="plaene"] .chip'); if (c) { if (r.plaene) c.textContent = `${+r.plaene} neu`; else c.remove(); } }).catch(() => { });
  P.c.fach = pl.d.fach || '';
  const draw = () => {
    const h = std(pl), K = pl.kurse, m = JP.mitTxt(H, pl);
    el.innerHTML = `<a class="back" href="#/unterricht/plaene">‹ Jahrespläne</a><h1>${esc(pl.d.name || 'Jahresplan')}</h1>
      <p class="sub">${esc([pl.d.fach, pl.d.jg ? `Jahrgangsstufe ${pl.d.jg}` : '', h ? `${h} Std.` : ''].filter(Boolean).join(' · '))}</p>${m ? `<p class="help jp-mit">${ic('users')} ${m}</p>` : ''}
      <div class="bar">${pl.own && !H.S.user.is_demo ? `<button class="btn" data-ja="share">${ic('share')} Teilen</button>` : ''}<button class="btn" data-ja="copy">${ic('copy')} Als Kopie</button>${menuHtml(pl, H.S.user.is_demo)}<span class="sp"></span>
        <span class="help">${K.length ? `${K.length === 1 ? 'Kurs' : 'Kurse'} mit diesem Plan: ${K.map(k => `<a href="#/uk/${k.id}">${esc(k.name)}</a>`).join(', ')}` : 'Kein Kurs folgt dem Plan – im Kurs unter „Jahresplan anlegen“ auswählen.'}</span></div><div id="uPlan"></div>`;
    JP.planMount(H, P, () => true, { neu: o => X.neu(P, o), open: (lp, slot) => X.open(P, lp, slot), weg: back });
  };
  draw(); menus(H, el, () => pl, async () => { const f = (await JP.loadPlans(H, id))[0]; if (f) { Object.assign(pl, f); draw(); } else back(); }, back);
}
