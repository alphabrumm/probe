// probe – Korrekturdialog für handschriftliche Aufgaben: Foto groß, grün anmerken (frei zeichnen oder stempeln),
// Punktespalte rechts, Punkte additiv oder subtraktiv aus den Stempeln, ‹ › zum vorherigen/nächsten Schüler (gleiche Aufgabe).
// Gespeichert in der (verschlüsselten) Bewertung: g.hk[pid][taskId] = Anmerkung, g.hkMode[taskId] = 'add' | 'sub',
// die Punkte wie sonst in g.manual[pid][taskId]. Nie an eine KI.
import { STAMPS, stampVal, annTotal, hasArrows, fmtV, stampSvg, stampIcon, unit, annSvgInner, solutionHtml, ensureCss, IMG_RE, GREEN, RED, annCol, colHtml, txtSize, rotOf, rotImage, rotateAnn , mathTx } from './handview.js';
const ROTI = d => `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"${d < 0 ? ' style="transform:scaleX(-1)"' : ''}><path d="M20 12a8 8 0 1 1-2.34-5.66"/><path d="M20 4v5h-5"/></svg>`;

// ▲▼ an Stempeln: als SVG mit fester Farbe (Textzeichen erschienen in Safari weiß auf weiß)
const ARR = d => `<svg viewBox="0 0 16 12" width="16" height="12" aria-hidden="true"><path d="${d > 0 ? 'M8 1.5 14.5 10.5H1.5Z' : 'M8 10.5 14.5 1.5H1.5Z'}" fill="var(--hkc,${GREEN})"/></svg>`;
let TOOL = 'stamp', STAMP = 'ok', ZOOM = 1; // bleibt beim Wechsel zum nächsten Schüler (ZOOM 1 = Foto eingepasst)
const ZSVG = d => `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const ZI = { in: ZSVG('<circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.5 15.5 21 21M10.5 7.5v6M7.5 10.5h6"/>'), out: ZSVG('<circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.5 15.5 21 21M7.5 10.5h6"/>'),
  fit: ZSVG('<path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5"/>') };

/** ctx = { X, S2, results, saveGrading, onClose(pid) } */
export function openKorrektur(ctx, pid, tid) {
  ensureCss(); css();
  const { X, S2 } = ctx, { esc } = X, { key, g } = S2, i = key.tasks.findIndex(t => t.id === tid), t = key.tasks[i];
  const RS = ctx.results(), list = RS.filter(x => IMG_RE.test(x.R.items[i]?.img || '')), pos = list.findIndex(x => x.p.id === pid), x = list[pos];
  if (!x) { X.toast('Kein Foto bei diesem Schüler.'); return; }
  const it = x.R.items[i], img = it.img;
  g.hk = g.hk || {}; g.hkMode = g.hkMode || {};
  const mine = g.hk[pid] = g.hk[pid] || {};
  const ann = mine[tid] = mine[tid] || { w: 0, h: 0, s: [], st: [] }; ann.tx = ann.tx || [];
  if (ann.man == null && !ann.st.length && !ann.s.length && g.manual[pid]?.[tid] != null) ann.man = g.manual[pid][tid]; // schon von Hand bewertet
  if (ann.col == null && X.S?.user?.prefs?.hk_rot && !ann.s.length && !ann.st.length && !ann.tx.length) ann.col = 'rot'; // neue Korrektur: Farbe der Lehrkraft
  let mode = g.hkMode[tid] || 'add', erase = false, hist = [], sel = null;

  const ov = document.createElement('div'); ov.className = 'hkd'; ov.setAttribute('role', 'dialog'); ov.setAttribute('aria-label', 'Korrektur');
  ov.innerHTML = `<div class="hkd-top">
      <button class="btn" data-k="prev"${pos > 0 ? ` title="${esc(list[pos - 1].p.v)} ${esc(list[pos - 1].p.n)}"` : ' disabled'} aria-label="vorheriger Schüler">‹</button>
      <div class="hkd-who"><b>${esc(x.p.v)} ${esc(x.p.n)}</b><span>${i + 1}. ${esc(t.title)} · ${pos + 1} / ${list.length}</span><small id="hka"></small></div>
      <button class="btn" data-k="next"${pos < list.length - 1 ? ` title="${esc(list[pos + 1].p.v)} ${esc(list[pos + 1].p.n)}"` : ' disabled'} aria-label="nächster Schüler">›</button>
      <button class="btn ghost" data-k="close" aria-label="Schließen">✕</button></div>
    <div class="hkd-bar">
      <div class="hkd-pts"><label>Punkte <input id="hkp" type="number" min="0" max="${t.pts}" step="0.5" inputmode="decimal"> / ${String(t.pts).replace('.', ',')}</label>
        <div class="seg" id="hkm"><button type="button" data-m="add">Additiv</button><button type="button" data-m="sub">Subtraktiv</button></div>
</div>
      <div class="hkd-tools"><div class="seg" id="hkt"><button type="button" data-t="pen" title="Frei zeichnen"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="vertical-align:-3px;margin-right:4px"><path d="M17 3a2.8 2.8 0 0 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/></svg>Zeichnen</button><button type="button" data-t="stamp">Stempel</button></div><button type="button" class="btn sm hkd-ic" data-k="erase" aria-pressed="false" title="Radierer" aria-label="Radierer"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m7 21-4.3-4.3a1 1 0 0 1 0-1.4l10-10a1 1 0 0 1 1.4 0l5.6 5.6a1 1 0 0 1 0 1.4L13 19"/><path d="M22 21H7M5 11l9 9"/></svg></button><button type="button" class="btn sm hkd-ic" data-k="undo" title="Rückgängig" aria-label="Rückgängig"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/></svg></button><button type="button" class="btn sm hkd-ic hkd-colbtn" data-k="col"><span class="dot g"></span><span class="dot r"></span></button>
        <div class="hkd-st" id="hks">${STAMPS.map(([k, n, h]) => `<button type="button" data-s="${k}" title="${h}" aria-label="${h}">${stampIcon(k, ann.col === 'rot' ? RED : GREEN)}<span>${n}</span></button>`).join('')}<button type="button" data-s="txt" title="Textfeld zum Reintippen" aria-label="Textfeld"><svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2" fill="none" stroke="var(--hkc)" stroke-width="2"/><path d="M8 9h8M12 9v7" stroke="var(--hkc)" stroke-width="2" stroke-linecap="round"/></svg><span>Textfeld</span></button></div>
        
        </div></div>
    <div class="hkd-stage"><div class="hkd-main"><div class="hkd-row"><div class="hkd-pic"><img src="${img}" alt="Lösung von ${esc(x.p.v)}" draggable="false"><svg id="hkv" aria-hidden="true"></svg><div class="hkd-arw" id="hkr"></div></div><div class="hkd-col" id="hkc"></div></div></div><div class="hkd-zoom" role="group" aria-label="Ansicht"><button type="button" data-k="zin" title="Vergrößern" aria-label="Vergrößern">${ZI.in}</button><button type="button" data-k="zout" title="Verkleinern" aria-label="Verkleinern">${ZI.out}</button><button type="button" data-k="zfit" title="Einpassen" aria-label="Einpassen">${ZI.fit}</button><button type="button" data-k="rotr" title="Foto im Uhrzeigersinn drehen" aria-label="Foto im Uhrzeigersinn drehen">${ROTI(1)}</button></div>
    ${t.rubric?.length || t.solution ? `<details class="hkd-info"><button type="button" class="hkd-side" data-k="side" title="Erwartungshorizont auf die andere Seite" aria-label="Erwartungshorizont auf die andere Seite"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 8h13M17 5l3 3-3 3M17 16H4M7 13l-3 3 3 3"/></svg></button><summary><svg class="chev" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 6 6 6-6 6"/></svg>Erwartungshorizont und Musterlösung</summary>${t.rubric?.length ? `<div class="help">${t.rubric.map(r => `${mathTx(r.t)} (${String(r.p).replace('.', ',')} P.)`).join(' · ')}</div>` : ''}${solutionHtml(t.solution)}</details>` : ''}</div>`;
  document.body.append(ov); document.body.classList.add('hkd-open');
  const $ = s => ov.querySelector(s), svg = $('#hkv'), im = $('.hkd-pic img');
  const paint = () => { ov.style.setProperty('--hkc', annCol(ann)); ov.classList.toggle('rot', ann.col === 'rot'); const b = $('[data-k=col]'); if (b) { b.setAttribute('aria-label', ann.col === 'rot' ? 'Korrekturfarbe: Rot (antippen für Grün)' : 'Korrekturfarbe: Grün (antippen für Rot)'); b.title = b.getAttribute('aria-label'); }
    ov.querySelectorAll('#hks [data-s]').forEach(x => { if (x.dataset.s !== 'txt') x.querySelector('svg').outerHTML = stampIcon(x.dataset.s, annCol(ann)); }); };
  paint();
  $('.hkd-info')?.addEventListener('toggle', () => draw());

  const total = () => annTotal(ann, mode, t.pts);
  function commit() { // Punkte und Bewertung speichern
    const tot = total(), man = g.manual[pid] = g.manual[pid] || {};
    if (ann.man != null) man[tid] = ann.man; else if (tot != null) man[tid] = tot; else delete man[tid];
    if (!ann.s.length && !ann.st.length && !ann.tx.some(q => q.t) && ann.man == null && !rotOf(ann)) delete mine[tid];
    else mine[tid] = ann;
    ctx.saveGrading();
  }
  function size() { // Foto eingepasst (ZOOM 1) bzw. vergrößert/verkleinert; Erwartungshorizont liegt darüber und nimmt keinen Platz weg
    const st = $('.hkd-main'), info = $('.hkd-info'), port = !!ann.w && ann.h > ann.w * 1.05, open = !!info?.open;
    $('.hkd-stage').classList.toggle('port', port);
    const right = !!X.S?.user?.prefs?.hk_rechts; $('.hkd-stage').classList.toggle('rechts', right);
    st.style.left = open && port && !right ? info.offsetWidth + 16 + 'px' : ''; // hochkant: Foto rückt neben den Erwartungshorizont
    st.style.right = open && port && right ? info.offsetWidth + 72 + 'px' : ''; // rechts: Ansichtsknöpfe stehen zwischen Foto und Erwartungshorizont
    $('.hkd-zoom').style.right = open && port && right ? info.offsetWidth + 18 + 'px' : '';
    const under = open && !port ? info.offsetHeight + 8 : 0; // quer: eingepasst wird über dem Erwartungshorizont, darunter bleibt Scrollraum
    $('.hkd-row').style.paddingBottom = under ? under + 8 + 'px' : '';
    const aw = st.clientWidth - 92, ah = st.clientHeight - 16 - under;
    const base = ann.w ? Math.max(160, Math.min(ah, aw * ann.h / ann.w)) : Math.max(160, ah);
    im.style.height = Math.round(base * ZOOM) + 'px';
    svg.style.touchAction = ZOOM > 1 ? 'pan-x pan-y' : 'none'; // vergrößert: Finger verschiebt, Stift/Maus zeichnet
    $('[data-k=zout]').disabled = ZOOM <= 0.5; $('[data-k=zin]').disabled = ZOOM >= 4; $('[data-k=zfit]').disabled = ZOOM === 1;
  }
  function draw() {
    size();
    const u = unit(ann);
    svg.setAttribute('viewBox', `0 0 ${ann.w} ${ann.h}`);
    svg.innerHTML = annSvgInner(ann, { text: false }) + (sel && ann.st.includes(sel) ? `<circle cx="${sel.x}" cy="${sel.y}" r="${u * 0.85}" fill="none" stroke="${annCol(ann)}" stroke-width="${u * 0.04}" stroke-dasharray="${u * 0.15}"/>` : '');
    // ▲▼ neben jedem Stempel, der welche hat; Werte in der Punktespalte auf gleicher Höhe
    const k = im.clientWidth / ann.w, fs = txtSize(ann) * k;
    $('#hkr').innerHTML = ann.tx.map(q => `<div class="hkd-tx${sel === q ? ' on' : ''}" style="left:${(100 * q.x / ann.w).toFixed(2)}%;top:${(100 * q.y / ann.h).toFixed(2)}%;font-size:${fs.toFixed(1)}px"><textarea data-tx="${q.id}" rows="${Math.max(1, String(q.t).split('\n').length)}" placeholder="Text …" aria-label="Textfeld">${X.esc(q.t)}</textarea><span class="grip" data-grip="${q.id}" title="verschieben" aria-hidden="true"><svg viewBox="0 0 10 16" width="10" height="16" aria-hidden="true"><g fill="#fff"><circle cx="3" cy="3" r="1.4"/><circle cx="7" cy="3" r="1.4"/><circle cx="3" cy="8" r="1.4"/><circle cx="7" cy="8" r="1.4"/><circle cx="3" cy="13" r="1.4"/><circle cx="7" cy="13" r="1.4"/></g></svg></span>${sel === q ? `<button type="button" class="hkd-del" data-deltx="${q.id}" aria-label="Textfeld löschen" title="Textfeld löschen" style="left:0;top:0">×</button>` : ''}</div>`).join('')
      + (sel && ann.st.includes(sel) ? `<button type="button" class="hkd-del" data-del="${sel.id}" aria-label="Stempel löschen" title="Stempel löschen" style="left:${(100 * (sel.x - u * 0.85) / ann.w).toFixed(2)}%;top:${(100 * (sel.y - u * 0.85) / ann.h).toFixed(2)}%">×</button><button type="button" class="hkd-addtx" data-addtx="${sel.id}" aria-label="Textfeld an den Stempel hängen" title="Textfeld an den Stempel hängen" style="left:${(100 * (sel.x - u * 0.85) / ann.w).toFixed(2)}%;top:${(100 * (sel.y + u * 0.85) / ann.h).toFixed(2)}%"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M5 6h10M10 6v12M17 14v6M14 17h6"/></svg></button>` : '') + ann.st.filter(s => hasArrows(s.k, mode)).map(s => `<span class="hkd-ud" style="left:${(100 * (s.x + u * 0.75) / ann.w).toFixed(2)}%;top:${(100 * s.y / ann.h).toFixed(2)}%"><button type="button" data-up="${s.id}" aria-label="plus 0,5">${ARR(1)}</button><button type="button" data-dn="${s.id}" aria-label="minus 0,5">${ARR(-1)}</button></span>`).join('');
    $('#hkc').outerHTML = colHtml(ann.st.map(s => ({ y: s.y, v: stampVal(s, mode) })).filter(x => x.v != null), ann.h, 'hkd-col', 50, annCol(ann)).replace('<div class="hkd-col"', '<div class="hkd-col" id="hkc"');
    const tot = total();
    $('#hkp').value = ann.man != null ? String(ann.man) : tot != null ? String(tot) : '';
    $('#hka').innerHTML = ann.man != null ? `von Hand${tot != null ? ` · aus den Stempeln wären es ${String(tot).replace('.', ',')} <button type="button" class="btn sm" data-k="auto">↺ übernehmen</button>` : ''}`
      : tot != null ? (() => { const sum = ann.st.reduce((a, q) => a + (stampVal(q, mode) || 0), 0), f = v => String(v).replace('.', ','); return mode === 'sub' ? `aus den Stempeln: ${f(t.pts)} ${sum < 0 ? '− ' + f(-sum) : sum > 0 ? '+ ' + f(sum) : '± 0'}` : 'Summe aus den Stempeln'; })() : 'noch nicht bewertet';
    ov.querySelectorAll('#hkm [data-m]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.m === mode)));
    ov.querySelectorAll('#hkt [data-t]').forEach(b => b.setAttribute('aria-pressed', String(!erase && b.dataset.t === TOOL)));
    ov.querySelectorAll('#hks [data-s]').forEach(b => b.setAttribute('aria-pressed', String(!erase && TOOL === 'stamp' && b.dataset.s === STAMP)));
    $('#hks').hidden = TOOL !== 'stamp' || erase; $('[data-k=erase]').setAttribute('aria-pressed', String(erase)); $('[data-k=undo]').disabled = !hist.length;
    $('#hkc').style.height = im.clientHeight + 'px';
  }
  const snap = () => { hist.push(JSON.stringify({ s: ann.s, st: ann.st, tx: ann.tx })); if (hist.length > 60) hist.shift(); };
  const pt = e => { const r = svg.getBoundingClientRect(); return [Math.round((e.clientX - r.left) / r.width * ann.w), Math.round((e.clientY - r.top) / r.height * ann.h)]; };
  const hitStamp = (x0, y0) => { const u = unit(ann); let best = null, d0 = u * 0.9; for (const s of ann.st) { const d = Math.hypot(s.x - x0, s.y - y0); if (d < d0) { d0 = d; best = s; } } return best; };

  // iPad/Apple Pencil: Safari deutet schnelle Striche sonst als Doppeltippen, Wortauswahl oder Lupe – dann bricht es den Strich ab
  // (pointercancel, „nur jeder zweite Strich“) und markiert Text. Die Touch-Ereignisse des Stifts (und des Fingers, solange nicht vergrößert) selbst abfangen.
  const noGesture = e => { const t = e.touches?.[0] || e.changedTouches?.[0]; if (ZOOM <= 1 || t?.touchType === 'stylus') e.preventDefault(); };
  for (const ev of ['touchstart', 'touchmove', 'touchend']) svg.addEventListener(ev, noGesture, { passive: false });
  svg.addEventListener('dblclick', e => e.preventDefault());
  // Zeichnen, Stempeln, Verschieben, Radieren – Stift, Maus oder Finger
  svg.addEventListener('pointerdown', e => {
    if (!ann.w || (ZOOM > 1 && e.pointerType === 'touch')) return; e.preventDefault(); svg.setPointerCapture(e.pointerId);
    const [x0, y0] = pt(e);
    if (erase) {
      const q = ann.tx.find(q => Math.hypot(q.x - x0, q.y - y0) < unit(ann) * 1.4);
      if (q) { snap(); ann.tx = ann.tx.filter(z => z !== q); sel = null; draw(); commit(); return; }
      const s = hitStamp(x0, y0), r = unit(ann) * 0.6;
      const k = s ? -1 : ann.s.findIndex(p => { for (let j = 0; j < p.length; j += 2) if (Math.hypot(p[j] - x0, p[j + 1] - y0) < r) return true; return false; });
      if (s || k >= 0) { snap(); if (s) { ann.st = ann.st.filter(q => q !== s); ann.tx = ann.tx.filter(q => q.at !== s.id); } else ann.s.splice(k, 1); sel = null; draw(); commit(); }
      return;
    }
    if (TOOL === 'pen') {
      snap(); const line = [x0, y0]; ann.s.push(line); const lw = Math.max(2, ann.w * 0.0035);
      const pl = document.createElementNS('http://www.w3.org/2000/svg', 'polyline'); Object.entries({ fill: 'none', stroke: annCol(ann), 'stroke-width': lw, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', points: line.join(' ') }).forEach(([a, v]) => pl.setAttribute(a, v)); svg.append(pl);
      const mv = ev => { const [x, y] = pt(ev), lx = line[line.length - 2], ly = line[line.length - 1]; if (Math.hypot(x - lx, y - ly) >= ann.w * 0.0025) { line.push(x, y); pl.setAttribute('points', line.join(' ')); } };
      const up = () => { svg.removeEventListener('pointermove', mv); svg.removeEventListener('pointerup', up); svg.removeEventListener('pointercancel', up); if (line.length < 4) line.push(x0 + 1, y0); draw(); commit(); };
      svg.addEventListener('pointermove', mv); svg.addEventListener('pointerup', up); svg.addEventListener('pointercancel', up);
      return;
    }
    if (STAMP === 'txt') { // Textfeld an der Stelle anlegen und gleich zum Tippen öffnen
      snap(); const q = { id: Math.random().toString(36).slice(2, 9), x: x0, y: y0, t: '' }; ann.tx.push(q); sel = q; draw();
      setTimeout(() => ov.querySelector(`[data-tx="${q.id}"]`)?.focus(), 30); return;
    }
    // Stempel: auf einen vorhandenen tippen = auswählen und verschieben, sonst neu setzen
    let s = hitStamp(x0, y0), moved = false; snap();
    if (!s) { s = { id: Math.random().toString(36).slice(2, 9), k: STAMP, x: x0, y: y0, adj: 0 }; ann.st.push(s); moved = true; }
    sel = s; draw();
    const dx = s.x - x0, dy = s.y - y0;
    const mv = ev => { const [x, y] = pt(ev), ox = s.x, oy = s.y; s.x = Math.max(0, Math.min(ann.w, x + dx)); s.y = Math.max(0, Math.min(ann.h, y + dy)); for (const q of ann.tx) if (q.at === s.id) { q.x += s.x - ox; q.y += s.y - oy; } moved = true; draw(); };
    const up = () => { svg.removeEventListener('pointermove', mv); svg.removeEventListener('pointerup', up); svg.removeEventListener('pointercancel', up); if (!moved) hist.pop(); draw(); commit(); };
    svg.addEventListener('pointermove', mv); svg.addEventListener('pointerup', up); svg.addEventListener('pointercancel', up);
  });
  const go = p => { close(false); openKorrektur(ctx, p, tid); };
  function close(final = true) { ov.remove(); document.body.classList.remove('hkd-open'); document.removeEventListener('keydown', onKey); window.removeEventListener('resize', draw); if (final) ctx.onClose?.(pid); }
  const onKey = e => { if (e.key === 'Escape') close(); };
  document.addEventListener('keydown', onKey); window.addEventListener('resize', draw);
  ov.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    const k = b.dataset.k;
    if (k === 'close') return close();
    if (k === 'prev' && pos > 0) return go(list[pos - 1].p.id);
    if (k === 'next' && pos < list.length - 1) return go(list[pos + 1].p.id);
    if (k === 'erase') { erase = !erase; sel = null; return draw(); }
    if (k === 'col') { // Korrekturfarbe dieser Korrektur wechseln; wird zur Standardfarbe der Lehrkraft
      if (ann.col === 'rot') delete ann.col; else ann.col = 'rot'; paint(); draw(); commit();
      const P = X.S?.user?.prefs; if (P) { P.hk_rot = ann.col === 'rot'; X.api?.('set_prefs', { prefs: { hk_rot: P.hk_rot } }).then(r => { X.S.user.prefs = r.prefs; }, () => { }); }
      return; }
    if (k === 'side') { // Seite des Erwartungshorizonts (hochkant) wechseln, gilt fürs Konto
      const P = X.S?.user?.prefs; if (!P) return; P.hk_rechts = !P.hk_rechts; draw();
      X.api?.('set_prefs', { prefs: { hk_rechts: P.hk_rechts } }).then(r => { X.S.user.prefs = r.prefs; }, () => { }); return; }
    if (k === 'zin' || k === 'zout' || k === 'zfit') { // um die Bildmitte zoomen
      const m = $('.hkd-main'), cx = (m.scrollLeft + m.clientWidth / 2) / (m.scrollWidth || 1), cy = (m.scrollTop + m.clientHeight / 2) / (m.scrollHeight || 1);
      ZOOM = k === 'zfit' ? 1 : Math.round(Math.min(4, Math.max(0.5, k === 'zin' ? ZOOM * 1.25 : ZOOM / 1.25)) * 100) / 100;
      if (Math.abs(ZOOM - 1) < 0.04) ZOOM = 1;
      draw(); m.scrollLeft = cx * m.scrollWidth - m.clientWidth / 2; m.scrollTop = cy * m.scrollHeight - m.clientHeight / 2; return; }
    if ((k === 'rotl' || k === 'rotr') && ann.w) { // Foto drehen: Anmerkungen drehen mit, das abgegebene Original bleibt unverändert
      rotateAnn(ann, k === 'rotr' ? 1 : -1); sel = null; hist = [];
      ov.querySelectorAll('[data-k=rotr]').forEach(x => { x.disabled = true; });
      rotImage(img, rotOf(ann)).then(src => { im.onload = () => { draw(); ov.querySelectorAll('[data-k=rotr]').forEach(x => { x.disabled = false; }); }; im.src = src; commit(); })
        .catch(() => { rotateAnn(ann, k === 'rotr' ? -1 : 1); ov.querySelectorAll('[data-k=rotr]').forEach(x => { x.disabled = false; }); X.toast('Das Foto ließ sich nicht drehen.'); });
      return; }
    if (k === 'undo') { const h = hist.pop(); if (h) { const o = JSON.parse(h); ann.s = o.s; ann.st = o.st; if (o.tx) ann.tx = o.tx; sel = null; draw(); commit(); } return; }
    if (k === 'auto') { delete ann.man; draw(); commit(); return; }
    if (b.dataset.m) { mode = g.hkMode[tid] = b.dataset.m; draw(); commit(); return; } // gilt für diese Aufgabe bei allen Schülern
    if (b.dataset.t) { TOOL = b.dataset.t; erase = false; sel = null; return draw(); }
    if (b.dataset.s) { STAMP = b.dataset.s; TOOL = 'stamp'; erase = false; return draw(); }
    if (b.dataset.deltx) { const q = ann.tx.find(z => z.id === b.dataset.deltx); if (q) { snap(); ann.tx = ann.tx.filter(z => z !== q); sel = null; draw(); commit(); } return; }
    if (b.dataset.addtx) { // Textfeld an den Stempel hängen: rechts daneben, wandert mit dem Stempel
      const st = ann.st.find(q => q.id === b.dataset.addtx); if (!st) return; const u = unit(ann);
      snap(); const q = { id: Math.random().toString(36).slice(2, 9), at: st.id, x: Math.round(Math.min(ann.w - u, st.x + u * 0.75 + 48 * ann.w / Math.max(1, im.clientWidth))), y: Math.round(st.y - u * 0.35), t: '' }; ann.tx.push(q); sel = q; draw();
      setTimeout(() => ov.querySelector(`[data-tx="${q.id}"]`)?.focus(), 30); return; }
    if (b.dataset.del) { const s = ann.st.find(q => q.id === b.dataset.del); if (s) { snap(); ann.st = ann.st.filter(q => q !== s); ann.tx = ann.tx.filter(q => q.at !== s.id); sel = null; draw(); commit(); } return; }
    const ud = b.dataset.up || b.dataset.dn;
    if (ud) { const s = ann.st.find(q => q.id === ud); if (!s) return; snap(); s.adj = Math.round(((s.adj || 0) + (b.dataset.up ? 0.5 : -0.5)) * 2) / 2; sel = s; draw(); commit(); }
  });
  // Textfelder: tippen speichert, leer verlassen löscht, am Griff ⠿ verschieben
  ov.addEventListener('input', e => { const ta = e.target.closest?.('[data-tx]'); if (!ta) return; const q = ann.tx.find(z => z.id === ta.dataset.tx); if (!q) return; q.t = ta.value.slice(0, 2000); ta.rows = Math.max(1, ta.value.split('\n').length); clearTimeout(ov._t); ov._t = setTimeout(commit, 600); });
  ov.addEventListener('focusin', e => { const ta = e.target.closest?.('[data-tx]'); if (!ta) return; const q = ann.tx.find(z => z.id === ta.dataset.tx); if (q && sel !== q) { sel = q; ta.closest('.hkd-tx').classList.add('on'); } });
  ov.addEventListener('focusout', e => { const ta = e.target.closest?.('[data-tx]'); if (!ta) return; const q = ann.tx.find(z => z.id === ta.dataset.tx); if (q && !q.t.trim()) { setTimeout(() => { if (document.activeElement?.dataset?.deltx) return; ann.tx = ann.tx.filter(z => z !== q); if (sel === q) sel = null; draw(); commit(); }, 150); } else commit(); });
  ov.addEventListener('pointerdown', e => {
    const g0 = e.target.closest?.('[data-grip]'); if (!g0) return;
    const q = ann.tx.find(z => z.id === g0.dataset.grip); if (!q) return;
    e.preventDefault(); g0.setPointerCapture?.(e.pointerId); snap(); sel = q;
    const [x0, y0] = pt(e), dx = q.x - x0, dy = q.y - y0, box = g0.closest('.hkd-tx');
    const mv = ev => { const [x, y] = pt(ev); q.x = Math.max(0, Math.min(ann.w, x + dx)); q.y = Math.max(0, Math.min(ann.h, y + dy)); box.style.left = (100 * q.x / ann.w) + '%'; box.style.top = (100 * q.y / ann.h) + '%'; };
    const up = () => { g0.removeEventListener('pointermove', mv); g0.removeEventListener('pointerup', up); g0.removeEventListener('pointercancel', up); draw(); commit(); };
    g0.addEventListener('pointermove', mv); g0.addEventListener('pointerup', up); g0.addEventListener('pointercancel', up);
  });
  $('#hkp').addEventListener('input', e => { const v = e.target.value.trim().replace(',', '.'); if (v === '') delete ann.man; else if (isFinite(+v)) ann.man = Math.max(0, Math.min(t.pts, Math.round(+v * 2) / 2)); commit(); const a = $('#hka'); a.textContent = ann.man != null ? 'von Hand' : ''; });
  $('#hkp').addEventListener('change', () => draw());
  const ready = () => { if (!ann.w) { ann.w = im.naturalWidth; ann.h = im.naturalHeight; } draw(); };
  if (rotOf(ann)) { im.onload = ready; rotImage(img, rotOf(ann)).then(src => { im.src = src; }, () => { }); } // schon gedreht: gedreht anzeigen
  else if (im.complete && im.naturalWidth) ready(); else im.onload = ready;
}

let done = false;
function css() {
  if (done) return; done = true;
  const st = document.createElement('style');
  st.textContent = `
body.hkd-open{overflow:hidden}
.hkd{position:fixed;inset:0;z-index:1000;background:var(--bg,#f3f5fb);display:flex;flex-direction:column;padding:10px 14px 14px;gap:8px;overflow:auto}
.hkd-top{display:flex;align-items:center;gap:10px}.hkd-top .btn{min-width:44px;min-height:44px;font-size:20px}
.hkd-who{flex:1;display:flex;flex-direction:column;align-items:center;text-align:center}.hkd-who b{font-size:18px}.hkd-who span{color:var(--ink-2);font-size:14px}
.hkd-bar{display:flex;flex-wrap:wrap;gap:8px 12px;align-items:center;background:var(--surface,#fff);border:1px solid var(--line);border-radius:14px;padding:10px 12px}
.hkd-pts{display:flex;flex-wrap:wrap;align-items:center;gap:6px 12px}.hkd-tools{display:contents}.hkd-st{flex-basis:100%;order:9}
.hkd-colbtn{gap:0}.hkd-colbtn .dot{width:14px;height:14px;border-radius:50%;border:2px solid transparent;opacity:.35}.hkd-colbtn .dot.g{background:${GREEN}}.hkd-colbtn .dot.r{background:${RED};margin-left:-4px}
.hkd:not(.rot) .hkd-colbtn .dot.g,.hkd.rot .hkd-colbtn .dot.r{opacity:1;transform:scale(1.25);z-index:1}
.hkd-ic{min-width:44px;min-height:40px;display:inline-flex;align-items:center;justify-content:center;padding:0 8px}
.hkd-who small{color:var(--ink-2);font-size:12px}.hkd-who small .btn{margin-left:4px}.hkd-pts label{font-weight:700;display:flex;align-items:center;gap:6px;margin:0}
.hkd-pts input{width:64px;font-size:20px;font-weight:800;text-align:center;padding:6px}.hkd-pts small{color:var(--ink-2);font-size:12px;max-width:260px}
.hkd .seg{display:inline-flex;border:1px solid var(--line);border-radius:10px;overflow:hidden}
.hkd .seg button{border:0;background:var(--surface,#fff);padding:8px 10px;font:inherit;font-weight:600;cursor:pointer;color:var(--ink);min-height:40px}
.hkd .seg button[aria-pressed=true]{background:${GREEN};color:#fff}
.hkd-st{display:inline-flex;flex-wrap:wrap;gap:8px}.hkd-st button{width:68px;min-height:58px;border:1px solid var(--line);border-radius:10px;background:#fff;cursor:pointer;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;padding:4px 2px;font:inherit}
.hkd-st button span{font-size:11px;font-weight:600;color:var(--ink-2,#555);line-height:1.1}
.hkd-st button[data-s=txt]{margin-left:10px}
.hkd-tx{position:absolute;display:flex;align-items:flex-start;gap:4px;pointer-events:auto;transform:translate(-3px,-2px);z-index:2}
.hkd-tx .grip{cursor:grab;flex:none;width:22px;height:28px;border-radius:7px;background:var(--hkc);display:flex;align-items:center;justify-content:center;touch-action:none;user-select:none;-webkit-user-select:none;box-shadow:0 1px 3px rgba(0,0,0,.3);position:relative}
.hkd-tx .grip::after{content:'';position:absolute;inset:-8px}
.hkd-tx .grip svg{pointer-events:none}
.hkd-tx textarea{font:inherit;font-weight:600;color:var(--hkc);background:rgba(255,255,255,.7);border:1px dashed transparent;border-radius:4px;padding:0 3px;resize:none;min-width:5em;width:auto;field-sizing:content;line-height:1.2;outline:none}
.hkd-tx.on textarea,.hkd-tx textarea:focus{border-color:var(--hkc)}
.hkd-tx .hkd-del{transform:translate(-60%,-60%)}
.hkd-st button[aria-pressed=true]{outline:3px solid var(--hkc);outline-offset:-2px;background:color-mix(in srgb,var(--hkc) 12%,#fff)}
.hkd [data-k=erase][aria-pressed=true]{background:#fde6e6;border-color:#d55}
.hkd-stage{position:relative;flex:1;min-height:280px}
.hkd-pic,.hkd-pic img,#hkv,.hkd-col{-webkit-user-select:none;user-select:none;-webkit-touch-callout:none} /* Stift markiert sonst Text bzw. öffnet die Lupe */
.hkd-pic textarea{-webkit-user-select:text;user-select:text}
.hkd-main{position:absolute;inset:0;overflow:auto;display:flex;-webkit-overflow-scrolling:touch}
.hkd-row{display:flex;align-items:flex-start;margin:auto;padding:8px 0}
.hkd-pic{position:relative;line-height:0;flex:none}
.hkd-pic img{display:block;max-width:none;max-height:none;width:auto;background:#fff;border-radius:6px;box-shadow:0 2px 12px rgba(0,0,0,.15);user-select:none;-webkit-user-select:none;pointer-events:none}
.hkd-pic>svg{position:absolute;inset:0;width:100%;height:100%;touch-action:none;cursor:crosshair}
.hkd-arw{position:absolute;inset:0;pointer-events:none}
.hkd-ud{position:absolute;transform:translateY(-50%);display:flex;flex-direction:column;gap:2px;pointer-events:auto}
.hkd-ud button{-webkit-appearance:none;appearance:none;width:34px;height:28px;border:1.5px solid var(--hkc);background:#fff;color:var(--hkc);border-radius:7px;line-height:0;cursor:pointer;padding:0;display:flex;align-items:center;justify-content:center;box-shadow:0 1px 3px rgba(0,0,0,.2)}
.hkd-del{position:absolute;transform:translate(-50%,-50%);width:26px;height:26px;border-radius:50%;border:2px solid #fff;background:#d92d2d;color:#fff;font-size:17px;font-weight:800;line-height:1;padding:0;cursor:pointer;pointer-events:auto;box-shadow:0 1px 4px rgba(0,0,0,.35)}
.hkd-del::after{content:'';position:absolute;inset:-9px}
.hkd-addtx{position:absolute;transform:translate(-50%,-50%);width:30px;height:30px;border-radius:50%;border:2px solid #fff;background:var(--hkc);color:#fff;padding:0;cursor:pointer;pointer-events:auto;display:flex;align-items:center;justify-content:center;box-shadow:0 1px 4px rgba(0,0,0,.35)}
.hkd-addtx::after{content:'';position:absolute;inset:-8px}
.hkd-col{position:relative;min-width:64px;flex:none;margin-left:8px;border-left:2px dashed color-mix(in srgb,var(--hkc) 40%,transparent)}
.hkd-col span{position:absolute;left:8px;transform:translateY(-50%);font-weight:800;font-size:18px;color:var(--hkc);white-space:nowrap}
.hkd-zoom{position:absolute;right:8px;top:8px;z-index:3;display:flex;flex-direction:column;gap:6px}
.hkd-zoom button{width:44px;height:44px;border-radius:12px;border:1px solid var(--line);background:color-mix(in srgb,var(--surface,#fff) 92%,transparent);color:var(--ink);display:flex;align-items:center;justify-content:center;cursor:pointer;box-shadow:0 2px 8px rgba(0,0,0,.18);padding:0}
.hkd-zoom button:disabled{opacity:.4;cursor:default}
.hkd-info{position:absolute;z-index:4;left:8px;bottom:8px;max-width:calc(100% - 72px);background:var(--surface,#fff);color:var(--ink);border:1px solid var(--line);border-radius:12px;padding:8px 12px;box-shadow:0 4px 18px rgba(0,0,0,.22)}
.hkd-info summary{cursor:pointer;font-weight:600;min-height:28px;display:flex;align-items:center;gap:6px}
.hkd-info summary::-webkit-details-marker{display:none}.hkd-info summary{list-style:none}.hkd-info .chev{transition:transform .15s}.hkd-info[open] .chev{transform:rotate(90deg)}
.hkd-info[open]{right:64px;max-height:min(60%,520px);overflow:auto}
.hkd-stage.port .hkd-info{bottom:auto;top:8px}
.hkd-stage.port .hkd-info[open]{right:auto;bottom:8px;width:min(46%,460px);max-height:none}
.hkd-side{display:none;position:absolute;top:6px;right:6px;width:40px;height:36px;border:1px solid var(--line);border-radius:10px;background:var(--surface,#fff);color:var(--ink);cursor:pointer;align-items:center;justify-content:center;padding:0}
.hkd-stage.port .hkd-info[open] .hkd-side{display:flex}.hkd-stage.port .hkd-info[open] summary{padding-right:46px}
.hkd-stage.port.rechts .hkd-info{left:auto;right:64px}
.hkd-stage.port.rechts .hkd-info[open]{left:auto;right:8px}`;
  document.head.append(st);
}
