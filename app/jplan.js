// Jahresplan im Kurs: Lernbereiche des Lehrplans (in der Reihenfolge der Lehrkraft) und eigene Blöcke; Lernzeiten liegen darin.
// Nichts ist Pflicht: Ein Kurs ohne Plan und eine Lernzeit ohne Lernbereich bleiben möglich.
// Speicher: jplans.enc = der Plan (für mehrere Kurse derselbe), classes.plan_enc = was nur in diesem Kurs gilt (Lernzeit → Block, Stunden,
// Kompetenz-Schwerpunkte) – beides nur mit dem persönlichen Schlüssel der Lehrkraft. Im Klartext nur: Kurs folgt Plan Nr. x. Nie etwas je Kind.
import { ic } from './icons.js';

const $ = (s, r = document) => r.querySelector(s);
let LPM = null; const lpl = async () => LPM || (LPM = await import('../vendor/pathfinder/core/pflehrplan.js'));
const bid = () => 'b' + Math.random().toString(36).slice(2, 8);
const jgOf = name => { const m = String(name || '').match(/1[0-3]|[5-9]/); return m ? +m[0] : 0; };
const fmtD = t => t ? new Date(t * 1000).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit' }) : '';
/** Lernzeiten des Kurses für den Plan: ohne angehängte Challenges (sie gehören zu ihrer Lernzeit) */
const unitsOf = P => (P.units || []).filter(u => !u.after_id && !u.with_id).slice().sort((a, b) => (a.started || 0) - (b.started || 0));
/** Vorschlag: eine Lernzeit ab 60 Minuten zählt als 2 Stunden (45 Minuten je Unterrichtsstunde) */
const stdGuess = u => u.started && u.ended && u.ended - u.started >= 3600 ? 2 : 1;
const cur = P => P.jp?.plans?.find(x => x.id === P.c.plan_id) || null;
const stdTxt = n => `${n} Std.`;
/** zugeklappte Blöcke je Kurs – nur auf diesem Gerät gemerkt */
const zuKey = P => `probe-jp-zu-${P.cid}`;
const zuGet = P => { try { return new Set(JSON.parse(localStorage.getItem(zuKey(P)) || '[]')); } catch (e) { return new Set(); } };
const zuSet = (P, S) => { try { localStorage.setItem(zuKey(P), JSON.stringify([...S])); } catch (e) { } };

export async function planLoad(H, P, force = false) {
  const jp = P.jp = P.jp || {}; if (jp.loaded && !force) return jp;
  jp.k = { v: 1, u: {} };
  if (P.c.plan_enc) try { const d = await H.K.open(H.S.priv, P.c.plan_enc); jp.k = { v: 1, u: (d && typeof d.u === 'object' && d.u) || {} }; } catch (e) { console.warn('Jahresplan (Kurs):', e); }
  jp.plans = [];
  try { const r = await H.api('jp_list'); for (const x of r.plans || []) try { const d = await H.K.open(H.S.priv, x.enc); if (d && Array.isArray(d.blocks)) jp.plans.push({ id: x.id, kurse: x.kurse || [], d }); } catch (e) { } } catch (e) { jp.err = e.message; }
  jp.loaded = true; return jp;
}
const saveK = async (H, P) => { const enc = await H.K.seal(H.S.keys.pub_key, P.jp.k); await H.api('ut_plan', { id: P.cid, plan_enc: enc }); P.c.plan_enc = enc; };
const saveP = async (H, pl) => { await H.api('jp_save', { id: pl.id, enc: await H.K.seal(H.S.keys.pub_key, pl.d) }); };

/** Abschnitt „Jahresplan“ der Kursseite (aus dem geladenen Stand; leer, solange nichts geladen ist) */
export function planHtml(H, P, open = false) {
  const { esc } = H, jp = P.jp; if (!jp?.loaded || P.c.kind === 'sol') return '';
  const pl = cur(P), fold = (sum, body) => `<details class="card u-fold jp" data-usec="plan"${open ? ' open' : ''}><summary><h2>Jahresplan</h2><span class="help">${sum}</span></summary>${body}</details>`;
  if (!pl) return fold('freiwillig · Lernzeiten nach Lernbereichen ordnen', `<p class="help">Ein Jahresplan zeigt die Lernbereiche des Lehrplans mit ihren Stundenrichtwerten. Deine Lernzeiten legst du hinein und siehst, wie weit du bist. Der Kurs funktioniert auch ohne.</p>
    <div class="bar"><button class="btn" data-jp="new">${ic('plus')} Jahresplan anlegen …</button></div>${jp.err ? `<p class="err">${esc(jp.err)}</p>` : ''}`);
  const U = unitsOf(P), K = jp.k.u, B = pl.d.blocks, ids = new Set(B.map(b => b.id));
  const inB = b => U.filter(u => K[u.id]?.b === b.id), hrs = L => L.reduce((s, u) => s + (+K[u.id]?.std || 0), 0);
  const free = U.filter(u => !ids.has(K[u.id]?.b));
  const opts = sel => `<option value="">– nicht einsortiert –</option>${B.map(b => `<option value="${esc(b.id)}"${sel === b.id ? ' selected' : ''}>${esc(((b.nr ? b.nr + ' ' : '') + b.t).slice(0, 60))}</option>`).join('')}`;
  const urow = (u, inside) => `<li data-u="${u.id}"><span class="jp-grip" data-jgrip aria-hidden="true" title="Ziehen: in einen anderen Block legen">⠿</span><span class="jp-ut">${esc(u.title || 'ohne Titel')}</span><span class="help nowrap">${esc(fmtD(u.started))}${u.status === 'bereit' || u.status === 'geplant' ? ' · geplant' : ''}</span>
    ${inside ? `<label class="jp-std"><input type="number" min="0" max="40" step="1" value="${+K[u.id]?.std || 0}" data-jstd="${u.id}" aria-label="Stunden für „${esc(u.title || '')}“"> Std.</label>` : ''}
    <select data-ju="${u.id}" aria-label="Lernbereich für „${esc(u.title || '')}“">${opts(inside ? K[u.id].b : '')}</select></li>`;
  let soll = 0, ist = 0; const ZU = zuGet(P);
  const rows = B.map((b, i) => { const L = inB(b), h = hrs(L), s = +b.std || 0, zu = ZU.has(b.id) && L.length > 0; if (!b.opt) { soll += s; ist += h; }
    return `<div class="jp-b${b.opt ? ' opt' : ''}" data-b="${esc(b.id)}"><div class="jp-bh"><span class="jp-grip" data-jbgrip aria-hidden="true" title="Ziehen: Block nach oben oder unten verschieben">⠿</span>${L.length ? `<button type="button" class="jp-chev" data-jp="fold" aria-expanded="${!zu}" aria-label="${zu ? 'Lernzeiten zeigen' : 'Lernzeiten ausblenden'}" title="${zu ? 'Aufklappen' : 'Zuklappen'}">${zu ? '▸' : '▾'}</button>` : '<span class="jp-chev" aria-hidden="true"></span>'}<b${L.length ? ' data-jp="fold" class="jp-bt"' : ''}>${b.nr ? esc(b.nr) + ' ' : ''}${esc(b.t)}</b>${b.opt ? `<span class="chip">${esc(b.g || 'optional')}</span>` : ''}<span class="sp"></span>
        <button type="button" class="btn sm ghost" data-jp="up" aria-label="nach oben" title="Block nach oben"${i ? '' : ' disabled'}>▲</button><button type="button" class="btn sm ghost" data-jp="down" aria-label="nach unten" title="Block nach unten"${i < B.length - 1 ? '' : ' disabled'}>▼</button>
        <button type="button" class="btn sm ghost" data-jp="edit" aria-label="Block bearbeiten" title="Titel und Stunden ändern">${ic('edit')}</button></div>
      ${s ? `<div class="jp-bar" role="img" aria-label="${h} von ${s} Stunden"><i style="width:${Math.min(100, Math.round(h / s * 100))}%"${h > s ? ' class="over"' : ''}></i></div>` : ''}
      <span class="help">${L.length} ${L.length === 1 ? 'Lernzeit' : 'Lernzeiten'} · ${s ? `${h} von ${s} Std.` : stdTxt(h)}</span>
      ${L.length && !zu ? `<ul class="jp-u">${L.map(u => urow(u, true)).join('')}</ul>` : ''}</div>`; }).join('');
  const anyU = B.some(b => inB(b).length), allZu = anyU && B.every(b => !inB(b).length || ZU.has(b.id));
  const ko = new Map(); U.forEach(u => { if (ids.has(K[u.id]?.b) || K[u.id]?.ko) (K[u.id]?.ko || []).forEach(k => ko.set(k, (ko.get(k) || 0) + 1)); });
  const others = pl.kurse.filter(k => k.id !== P.cid);
  return fold(`${esc(pl.d.name || '')}${soll ? ` · ${ist} von ${soll} Std.` : ''}${free.length ? ` · ${free.length} nicht einsortiert` : ''}`,
    `${others.length ? `<p class="help">Diesem Plan ${others.length === 1 ? 'folgt' : 'folgen'} auch ${esc(others.map(k => k.name).join(', '))} – Änderungen an Reihenfolge und Blöcken gelten für alle. Welche Lernzeit wo liegt, gilt nur hier.</p>` : ''}
    ${rows || '<p class="help">Noch keine Blöcke.</p>'}
    ${free.length ? `<div class="jp-b free" data-b=""><div class="jp-bh"><b>Noch nicht einsortiert</b></div><span class="help">Zieh eine Lernzeit am Griff ⠿ in ihren Lernbereich oder wähle ihn aus – auch nachträglich für schon gehaltene Lernzeiten.</span><ul class="jp-u">${free.map(u => urow(u, false)).join('')}</ul></div>` : '<div class="jp-b free jp-zone" data-b=""><b>Hier ablegen: nicht einsortiert</b></div>'}
    ${ko.size ? `<p class="help jp-ko"><b>Kompetenzen im Blick:</b> ${[...ko].sort((a, b) => b[1] - a[1]).map(([k, n]) => `${esc(k)} ${n}×`).join(' · ')}</p>` : ''}
    <div class="bar jp-foot"><button class="btn sm" data-jp="add">${ic('plus')} Eigener Block</button>${anyU ? `<button class="btn sm ghost" data-jp="foldall" data-zu="${allZu ? 0 : 1}">${allZu ? 'Alle aufklappen' : 'Alle zuklappen'}</button>` : ''}<span class="sp"></span><button class="btn sm ghost" data-jp="off" title="Der Kurs folgt dem Plan nicht mehr – Plan und Zuordnung bleiben erhalten">Vom Plan lösen</button></div>`);
}

/** Abschnitt (neu) zeichnen und bedienbar machen – nach jedem Zeichnen der Kursseite aufrufen */
export function planMount(H, P, isOpen) {
  const el = $('#uPlan'); if (!el) return;
  const paint = () => { const e = $('#uPlan'); if (e) e.innerHTML = planHtml(H, P, isOpen()); };
  if (!P.jp?.loaded) { if (!P.jp?.busy) { P.jp = P.jp || {}; P.jp.busy = true; planLoad(H, P).then(paint).catch(er => console.warn('Jahresplan:', er)).finally(() => { P.jp.busy = false; }); } }
  else paint();
  const run = async fn => { try { await fn(); } catch (er) { H.toast('⚠ ' + H.esc(er.message)); } paint(); };
  el.onclick = ev => {
    const t = ev.target.closest('[data-jp]'); if (!t) return; const pl = cur(P), a = t.dataset.jp, b = t.closest('[data-b]')?.dataset.b;
    if (a === 'new') return newDialog(H, P, paint);
    if (!pl) return;
    if (a === 'up' || a === 'down') return run(async () => { const B = pl.d.blocks, i = B.findIndex(x => x.id === b), j = i + (a === 'up' ? -1 : 1); if (i < 0 || j < 0 || j >= B.length) return; [B[i], B[j]] = [B[j], B[i]]; await saveP(H, pl); });
    if (a === 'fold') { const Z = zuGet(P); if (Z.has(b)) Z.delete(b); else Z.add(b); zuSet(P, Z); return paint(); }
    if (a === 'foldall') { zuSet(P, +t.dataset.zu ? new Set(pl.d.blocks.map(x => x.id)) : new Set()); return paint(); }
    if (a === 'add') return blockDialog(H, P, pl, null, paint);
    if (a === 'edit') return blockDialog(H, P, pl, pl.d.blocks.find(x => x.id === b), paint);
    if (a === 'off') return run(async () => { await H.api('ut_plan', { id: P.cid, plan_id: 0 }); pl.kurse = pl.kurse.filter(k => k.id !== P.cid); P.c.plan_id = null; H.toast('Der Kurs folgt keinem Jahresplan mehr – Plan und Zuordnung sind noch da.', 5000); });
  };
  // Ziehen und Ablegen (Maus, Finger, Stift): Lernzeit am Griff in einen anderen Block legen; die Auswahl daneben bleibt als zweiter Weg
  el.addEventListener('touchstart', ev => { if (ev.target.closest('[data-jgrip], [data-jbgrip]')) ev.preventDefault(); }, { passive: false }); // iPad: am Griff nicht die Seite rollen
  el.onpointerdown = ev => {
    // Block (Lernbereich) am Griff im Kopf nach oben oder unten ziehen – die Reihenfolge gilt für alle Kurse, die dem Plan folgen
    const bg = ev.target.closest('[data-jbgrip]'), blk = bg?.closest('.jp-b[data-b]'), plan = cur(P);
    if (blk && plan && !(ev.pointerType === 'mouse' && ev.button !== 0)) {
      ev.preventDefault(); const id = blk.dataset.b, r = blk.getBoundingClientRect(), dx = ev.clientX - r.left, dy = ev.clientY - r.top;
      const ghost = document.createElement('div'); ghost.className = 'jp-ghost'; ghost.style.width = Math.min(r.width, 420) + 'px'; ghost.textContent = blk.querySelector('.jp-bh b')?.textContent || ''; document.body.appendChild(ghost);
      $('#uPlan')?.classList.add('jp-drag'); blk.classList.add('jp-from');
      let at = null, last = ev, y = ev.clientY, raf = 0; // at = { id, after }
      const real = () => [...document.querySelectorAll('#uPlan .jp-b[data-b]')].filter(e => e.dataset.b && plan.d.blocks.some(x => x.id === e.dataset.b));
      const clear = () => document.querySelectorAll('#uPlan .jp-ins-a, #uPlan .jp-ins-b').forEach(e => e.classList.remove('jp-ins-a', 'jp-ins-b'));
      const mark = e => { const L = real(); let t = null; for (const el2 of L) { const q = el2.getBoundingClientRect(); if (e.clientY < q.top + q.height / 2) { t = { id: el2.dataset.b, after: false, el: el2 }; break; } }
        if (!t && L.length) t = { id: L[L.length - 1].dataset.b, after: true, el: L[L.length - 1] };
        clear(); at = t; if (t) t.el.classList.add(t.after ? 'jp-ins-b' : 'jp-ins-a'); };
      const place = e => { ghost.style.transform = `translate(${e.clientX - Math.min(dx, 40)}px, ${e.clientY - Math.min(dy, 20)}px)`; };
      const scroll = () => { const h = innerHeight, y0 = scrollY; if (y < 70) scrollBy(0, -10); else if (y > h - 70) scrollBy(0, 10); if (scrollY !== y0) mark(last); raf = requestAnimationFrame(scroll); };
      const move = e => { last = e; y = e.clientY; place(e); mark(e); };
      const end = async e => {
        removeEventListener('pointermove', move); removeEventListener('pointerup', end); removeEventListener('pointercancel', end); cancelAnimationFrame(raf);
        ghost.remove(); clear(); $('#uPlan')?.classList.remove('jp-drag'); blk.classList.remove('jp-from');
        if (e.type !== 'pointerup' || !at || at.id === id) return;
        await run(async () => { const B = plan.d.blocks, i = B.findIndex(x => x.id === id); if (i < 0) return; const [m] = B.splice(i, 1); let j = B.findIndex(x => x.id === at.id); if (j < 0) { B.splice(i, 0, m); return; } if (at.after) j++;
          if (j === i) { B.splice(i, 0, m); return; } B.splice(j, 0, m); await saveP(H, plan); });
      };
      place(ev); mark(ev); addEventListener('pointermove', move); addEventListener('pointerup', end); addEventListener('pointercancel', end); raf = requestAnimationFrame(scroll);
      return;
    }
    const g = ev.target.closest('[data-jgrip]'), li = g?.closest('li[data-u]'), K = P.jp?.k?.u; if (!li || !K || (ev.pointerType === 'mouse' && ev.button !== 0)) return;
    ev.preventDefault(); const id = li.dataset.u, r = li.getBoundingClientRect(), dx = ev.clientX - r.left, dy = ev.clientY - r.top;
    const ghost = li.cloneNode(true); ghost.className = 'jp-ghost'; ghost.style.width = r.width + 'px'; ghost.querySelectorAll('select, label').forEach(x => x.remove()); document.body.appendChild(ghost);
    const root = $('#uPlan'); root?.classList.add('jp-drag'); li.classList.add('jp-from');
    let over = null, last = ev, y = ev.clientY, raf = 0;
    const place = e => { ghost.style.transform = `translate(${e.clientX - dx}px, ${e.clientY - dy}px)`; };
    const target = e => { ghost.style.display = 'none'; const t = document.elementFromPoint(e.clientX, e.clientY)?.closest?.('#uPlan .jp-b[data-b]') || null; ghost.style.display = ''; return t; };
    const mark = e => { const t = target(e); if (t !== over) { over?.classList.remove('jp-over'); over = t; over?.classList.add('jp-over'); } };
    const scroll = () => { const h = innerHeight, y0 = scrollY; if (y < 70) scrollBy(0, -10); else if (y > h - 70) scrollBy(0, 10); if (scrollY !== y0) mark(last); raf = requestAnimationFrame(scroll); }; // beim Mitrollen wandert das Ziel unter dem Finger
    const move = e => { last = e; y = e.clientY; place(e); mark(e); };
    const end = async e => {
      removeEventListener('pointermove', move); removeEventListener('pointerup', end); removeEventListener('pointercancel', end); cancelAnimationFrame(raf);
      const t = e.type === 'pointerup' ? (over?.isConnected ? over : target(e)) : null, b = t ? t.dataset.b : null; ghost.remove(); over?.classList.remove('jp-over'); $('#uPlan')?.classList.remove('jp-drag'); li.classList.remove('jp-from');
      if (b == null || (K[id]?.b || '') === b) return;
      await run(async () => { const u = (P.units || []).find(x => String(x.id) === id), o = K[id] || {};
        if (b) K[id] = { ...o, b, std: o.std ?? (u ? stdGuess(u) : 1) }; else { delete o.b; if (Object.keys(o).length) K[id] = o; else delete K[id]; }
        await saveK(H, P); });
    };
    place(ev); addEventListener('pointermove', move); addEventListener('pointerup', end); addEventListener('pointercancel', end); raf = requestAnimationFrame(scroll);
  };
  el.onchange = ev => {
    const s = ev.target.closest('[data-ju]'), n = ev.target.closest('[data-jstd]'), K = P.jp?.k?.u; if (!K) return;
    if (s) return run(async () => { const id = s.dataset.ju, u = (P.units || []).find(x => String(x.id) === id), o = K[id] || {};
      if (s.value) K[id] = { ...o, b: s.value, std: o.std ?? (u ? stdGuess(u) : 1) }; else { delete o.b; if (Object.keys(o).length) K[id] = o; else delete K[id]; }
      await saveK(H, P); });
    if (n) return run(async () => { const id = n.dataset.jstd; if (K[id]) { K[id].std = Math.max(0, Math.min(40, Math.round(+n.value || 0))); await saveK(H, P); } });
  };
}

/** Beim Start einer Lernzeit aus einem Lernpaket: in den passenden Block legen (Lernbereich des Lernpakets), Stunden aus der geplanten Dauer */
export async function planAssign(H, P, unitId, doc) {
  try {
    if (!P.c.plan_id || !unitId) return; await planLoad(H, P); const pl = cur(P); if (!pl) return;
    const m = doc?.meta || {}, b = m.lb ? pl.d.blocks.find(x => x.lb === m.lb) : null, kon = (Array.isArray(m.kon) ? m.kon : []).filter(x => typeof x === 'string').slice(0, 2);
    if (!b && !kon.length) return;
    P.jp.k.u[unitId] = { ...(b ? { b: b.id } : {}), std: +m.min > 0 ? Math.max(1, Math.round(+m.min / 45)) : 1, ...(kon.length ? { ko: kon } : {}) };
    await saveK(H, P);
  } catch (er) { console.warn('Jahresplan (einsortieren):', er); }
}

async function newDialog(H, P, done) {
  const { dialog, esc, toast } = H, L = await lpl(), fach = P.c.fach || '', jg0 = jgOf(P.c.name) || 9;
  const mine = (P.jp.plans || []).filter(x => !fach || x.d.fach === fach);
  const d = dialog(`${ic('plus')} Jahresplan · ${esc(P.c.name)}${fach ? ' ' + esc(fach) : ''}`, `
    <div class="jp-f"><label class="f">Jahrgangsstufe<select id="jpJ">${[5, 6, 7, 8, 9, 10, 11, 12, 13].map(j => `<option${j === jg0 ? ' selected' : ''}>${j}</option>`).join('')}</select></label>
      <label class="f">Stunden pro Woche <span class="help">(freiwillig)</span><input type="number" id="jpW" min="1" max="10" step="1" placeholder="z. B. 2"></label></div>
    <fieldset class="jp-src"><legend>Woher kommt der Plan?</legend><div id="jpS"></div></fieldset>
    <div id="jpG"></div><div id="jpV" class="help"></div>
    <p class="help">Stundenrichtwerte stammen aus dem LehrplanPLUS und wurden automatisch übernommen – bitte kurz gegenlesen. Reihenfolge, Stunden und eigene Blöcke kannst du danach ändern.</p>
    <div class="err" id="err"></div><div class="btns"><button class="btn" data-close>Abbrechen</button><button class="btn pri" id="jpOk">Anlegen</button></div>`);
  const E = s => $(s, d.el), jg = () => +E('#jpJ').value;
  const draw = () => {
    const lbs = fach ? L.lernbereiche(fach, jg()) : [], same = mine.filter(x => +x.d.jg === jg()), groups = [...new Set(lbs.map(x => x.g).filter(Boolean))];
    E('#jpS').innerHTML = `<label class="jp-r"><input type="radio" name="jpS" value="" checked> Neu ${lbs.length ? `aus dem Lehrplan (${lbs.filter(x => !x.g).length} Lernbereiche)` : '– leer, mit eigenen Blöcken'}</label>
      ${same.map(x => `<label class="jp-r"><input type="radio" name="jpS" value="${x.id}"> Dem Plan „${esc(x.d.name || 'ohne Namen')}“ folgen${x.kurse.length ? ` <span class="help">(wie ${esc(x.kurse.map(k => k.name).join(', '))} – Änderungen gelten für alle)</span>` : ''}</label>`).join('')}`;
    E('#jpG').innerHTML = groups.map(g => `<label class="jp-r"><input type="checkbox" data-g="${esc(g)}"> Auch „${esc(g)}“ aufnehmen <span class="help">(als optionale, gestrichelte Blöcke)</span></label>`).join('');
    const sum = fach ? L.stundenrichtwerte(fach, jg()) : {}, w = +E('#jpW').value;
    E('#jpV').textContent = lbs.length ? `Richtwert laut Lehrplan: ${sum[''] || 0} Std.${w ? ` – bei ${w} Std. pro Woche hast du etwa ${w * 37} Std. im Jahr.` : ''}` : (fach ? `Für ${fach} ${jg()} ist noch kein Lehrplan hinterlegt.` : 'Der Kurs hat kein Fach – der Plan startet leer.');
  };
  E('#jpJ').onchange = draw; E('#jpW').oninput = () => { const s = d.el.querySelector('input[name="jpS"]:checked')?.value || ''; draw(); const r = d.el.querySelector(`input[name="jpS"][value="${s}"]`); if (r) r.checked = true; };
  draw();
  E('#jpOk').onclick = async () => {
    try {
      const src = +(d.el.querySelector('input[name="jpS"]:checked')?.value || 0); let id = src;
      if (!src) {
        const G = new Set([...d.el.querySelectorAll('[data-g]:checked')].map(x => x.dataset.g)), w = +E('#jpW').value || null;
        const blocks = (fach ? L.lernbereiche(fach, jg()) : []).filter(x => !x.g || G.has(x.g)).map(x => ({ id: bid(), lb: x.id, nr: x.nr, t: x.t, std: x.std ?? null, ...(x.g ? { opt: 'profil', g: x.g } : {}) }));
        const plan = { v: 1, fach, jg: jg(), name: `${fach || 'Plan'} ${jg()}`, ...(w ? { wst: w } : {}), blocks };
        id = (await H.api('jp_save', { id: 0, enc: await H.K.seal(H.S.keys.pub_key, plan) })).id;
      }
      await H.api('ut_plan', { id: P.cid, plan_id: id }); P.c.plan_id = id; await planLoad(H, P, true);
      d.close(); toast('✓ Jahresplan angelegt – sortiere jetzt deine Lernzeiten ein.', 5000); done();
    } catch (er) { E('#err').textContent = er.message; }
  };
}

function blockDialog(H, P, pl, b, done) {
  const { dialog, esc, toast } = H, own = !b || !b.lb;
  const d = dialog(b ? `${ic('edit')} Block bearbeiten` : `${ic('plus')} Eigener Block`, `
    <label class="f">Titel<input type="text" id="jbT" maxlength="120" value="${esc(b?.t || '')}" placeholder="z. B. Übungsstunden, Projekt, Profilstunden"></label>
    <div class="jp-f"><label class="f">Stunden <span class="help">(freiwillig)</span><input type="number" id="jbS" min="0" max="200" step="1" value="${b?.std ?? ''}"></label></div>
    <label class="jp-r"><input type="checkbox" id="jbO"${b?.opt ? ' checked' : ''}> Optional (Profil- oder Übungsstunden): gestrichelt, zählt nicht in den Richtwert des Jahres</label>
    <div class="err" id="err"></div><div class="btns">${b && own ? '<button class="btn ghost danger" id="jbDel">Block löschen</button>' : ''}<span class="sp"></span><button class="btn" data-close>Abbrechen</button><button class="btn pri" id="jbOk">Speichern</button></div>`);
  const E = s => $(s, d.el);
  E('#jbOk').onclick = async () => {
    const t = E('#jbT').value.trim(), s = E('#jbS').value === '' ? null : Math.max(0, Math.min(200, Math.round(+E('#jbS').value || 0))), o = E('#jbO').checked;
    if (!t) { E('#err').textContent = 'Bitte einen Titel eintragen.'; return; }
    try { const x = b || { id: bid() }; x.t = t; x.std = s; if (o) { x.opt = x.opt || 'opt'; } else { delete x.opt; delete x.g; } if (!b) pl.d.blocks.push(x);
      await saveP(H, pl); d.close(); done(); } catch (er) { E('#err').textContent = er.message; }
  };
  if (E('#jbDel')) E('#jbDel').onclick = async () => { try { pl.d.blocks = pl.d.blocks.filter(x => x.id !== b.id); await saveP(H, pl); d.close(); toast('Block gelöscht – seine Lernzeiten stehen wieder unter „Noch nicht einsortiert“.', 5000); done(); } catch (er) { E('#err').textContent = er.message; } };
}
