// probe – geteilte Ansicht „App | Lernpfad“ mit Griff: Breite ziehen, App oder Lernpfad ausblenden (schmale Lasche zum Wiederholen).
// Genutzt im Schüler-Player, beim Bauen eines App-Lernpfads, in der Demo und in der Live-Ansicht.
// Aussehen: App randlos links, schmaler Spalt mit Griff, Lernpfad rechts als Karte mit abgerundeten Ecken – für alle Apps gleich.
// Die Breite wird pro Gerät gemerkt (localStorage, nur eine Zahl). Ein Lernpfad kann die App je Station aus- bzw. einblenden (station()).
// Seite: appRight = App rechts (Standard, Lernpfad links – für Rechtshänder; Lernpfad-Einstellung „App-Seite: links“ dreht es um) (Lernpfad-Einstellung „App-Seite“). Mit swapKey zeigt der Griff „⇄“ – die Person tauscht (swap: true = ⇄ ohne Merken, z. B. Lehrer-Vorschau)
// die Seiten selbst, die Wahl gilt auf diesem Gerät für alle Lernpfade. Die Reihenfolge entsteht per CSS-order, iFrames werden nie umgehängt.
// Der Lernpfad-Bereich bekommt data-pf-stops="links|rechts": seitliche Stationsleisten der PathFinder-Themes stehen gegenüber der App.

const MIN_APP = 320, MIN_LP = 300;
const CSS = `
.pr-split { display: flex; background: #e8ecf4; }
.pr-split > * { min-width: 0; min-height: 0; }
.pr-split > .pr-card { margin: 8px 8px 8px 0; border-radius: 14px; overflow: hidden; border: 1px solid #d3d9e6; box-shadow: 0 2px 12px rgba(25, 35, 70, .10); }
.pr-split.pr-vert > .pr-card { margin: 0 8px 8px 8px; }
.pr-split.pr-noapp > .pr-card { margin-left: 8px; }
.pr-split.pr-nolp > .pr-card { margin: 0; border: 0; box-shadow: none; }
.pr-div { position: relative; flex: 0 0 10px; display: flex; flex-direction: column; align-items: center; justify-content: center; background: transparent; z-index: 5; }
.pr-grip { position: relative; flex: 1; width: 100%; display: grid; place-items: center; cursor: col-resize; touch-action: none; outline: none; }
.pr-grip::before { content: ''; position: absolute; inset: 0 -12px; } /* größere Fläche zum Anfassen (iPad) als der schmale Spalt */
.pr-grip i { position: relative; width: 5px; height: 40px; border-radius: 3px; background: #aab3c9; }
.pr-grip:hover i, .pr-grip.on i, .pr-grip:focus-visible i { background: #3b63c4; }
.pr-btns { position: absolute; top: 50%; left: 50%; transform: translate(-50%, 34px); display: flex; flex-direction: column; gap: 4px; }
.pr-btns button { width: 26px; height: 30px; padding: 0; border-radius: 8px; border: 1px solid #d6dbe8; background: #fff; color: #3b4466; font: 700 15px/1 system-ui, sans-serif; cursor: pointer; box-shadow: 0 1px 3px rgba(0,0,0,.12); }
.pr-btns button:hover { border-color: #3b63c4; color: #3b63c4; }
.pr-btns button.pr-sw { margin-top: 6px; font-size: 14px; }
.pr-tab { display: none; writing-mode: vertical-rl; transform: rotate(180deg); border: 1px solid #c9d2ea; background: #fff; color: #2c3a66; border-radius: 10px; padding: 12px 6px; font: 700 14px/1 system-ui, sans-serif; cursor: pointer; box-shadow: 0 2px 8px rgba(0,0,0,.12); }
.pr-tab-lp { transform: none; }
.pr-noapp > .pr-div, .pr-nolp > .pr-div { flex-basis: 40px; }
.pr-noapp .pr-grip, .pr-noapp .pr-btns, .pr-nolp .pr-grip, .pr-nolp .pr-btns { display: none; }
.pr-div.v .pr-btns button.pr-sw { margin: 0 0 0 6px; }
.pr-noapp .pr-tab-app, .pr-nolp .pr-tab-lp { display: block; }
.pr-noapp > .pr-app, .pr-nolp > .pr-card { visibility: hidden; overflow: hidden; }
.pr-split.pr-right > .pr-card { margin: 8px 0 8px 8px; } .pr-split.pr-right.pr-noapp > .pr-card { margin-right: 8px; }
.pr-cover { position: fixed; inset: 0; z-index: 9999; cursor: col-resize; touch-action: none; }
.pr-cover.v { cursor: row-resize; }
.pr-cover.snap { background: rgba(59, 99, 196, .08); }
.pr-div.v { flex-direction: row; }
.pr-div.v .pr-grip { cursor: row-resize; height: 100%; } .pr-div.v .pr-grip::before { inset: -12px 0; } .pr-div.v .pr-grip i { width: 40px; height: 5px; }
.pr-div.v .pr-btns { flex-direction: row; transform: translate(34px, -50%); } .pr-div.v .pr-tab { writing-mode: horizontal-tb; transform: none; padding: 6px 12px; }
@media (prefers-color-scheme: dark) { .pr-split { background: #0f1324; } .pr-split > .pr-card { border-color: #2d3452; box-shadow: 0 2px 14px rgba(0, 0, 0, .45); } .pr-grip i { background: #4a5478; } .pr-btns button, .pr-tab { background: #181d33; color: #dfe4f7; border-color: #2d3452; } }
`;
let cssDone = false;
const get = k => { try { return localStorage.getItem(k); } catch (e) { return null; } };
const put = (k, v) => { try { localStorage.setItem(k, v); } catch (e) { } };

/** wrap: Flex-Container, left: App-Bereich, right: Lernpfad-Bereich → { show(side), hide(side), station(info), destroy() } */
export function makeSplit(wrap, left, right, { key = 'probe-split', appName = 'App', appRight = false, swapKey = null, swap = false, onSide = null } = {}) { // appRight: App rechts vom Lernpfad (left bleibt der App-Bereich)
  if (!cssDone) { const st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st); cssDone = true; }
  const div = document.createElement('div'); div.className = 'pr-div';
  div.innerHTML = `<button type="button" class="pr-tab pr-tab-app" data-sp="app" title="App wieder einblenden" aria-label="App einblenden">🧩 <span>${appName.replace(/[<&>"]/g, '')}</span> <b class="pr-ar">›</b></button>
    <div class="pr-grip" role="separator" aria-orientation="vertical" aria-label="Breite von App und Lernpfad – ziehen oder mit den Pfeiltasten" tabindex="0"><i></i></div>
    <div class="pr-btns"><button type="button" data-sp="-app" title="App ausblenden – Lernpfad in voller Breite" aria-label="App ausblenden">‹</button><button type="button" data-sp="-lp" title="Lernpfad ausblenden – App in voller Breite" aria-label="Lernpfad ausblenden">›</button>${swapKey || swap ? '<button type="button" class="pr-sw" data-sw title="' + (swapKey ? 'App und Lernpfad tauschen (gilt auf diesem Gerät für alle Lernpfade)' : 'App und Lernpfad tauschen – so wie Schüler es mit ⇄ können') + '" aria-label="App und Lernpfad tauschen">⇄</button>' : ''}</div>
    <button type="button" class="pr-tab pr-tab-lp" data-sp="lp" title="Lernpfad wieder einblenden" aria-label="Lernpfad einblenden"><b class="pr-ar">‹</b> <span>Lernpfad</span> 📘</button>`;
  left.after(div);
  let onRight = !!appRight; { const s = swapKey ? get(swapKey) : null; if (s === 'links' || s === 'rechts') onRight = s === 'rechts'; } // eigene Wahl der Person geht vor
  const place = () => { // Reihenfolge nur per CSS (iFrames nicht umhängen, sonst laden sie neu)
    left.style.order = onRight ? 3 : 1; div.style.order = 2; right.style.order = onRight ? 1 : 3; wrap.classList.toggle('pr-right', onRight);
    const b = div.querySelectorAll('.pr-btns button[data-sp]'); b[0].textContent = onRight ? '›' : '‹'; b[1].textContent = onRight ? '‹' : '›';
    div.querySelector('.pr-tab-app .pr-ar').textContent = onRight ? '‹' : '›'; div.querySelector('.pr-tab-lp .pr-ar').textContent = onRight ? '›' : '‹';
    right.dataset.pfStops = onRight ? 'links' : 'rechts'; // seitliche Stationsleiste der Themes: auf der Seite gegenüber der App
  };
  place();
  wrap.classList.add('pr-split'); right.classList.add('pr-card'); left.classList.add('pr-app');
  let pct = +(get(key) || 55); if (!(pct >= 15 && pct <= 85)) pct = 55;
  let hidden = null; // null | 'app' | 'lp'
  let manual = 0;    // Zeitpunkt der letzten Handbedienung: dann ändert der Lernpfad eine Weile nichts von selbst
  const vertical = () => getComputedStyle(wrap).flexDirection.startsWith('column');
  const apply = () => {
    div.classList.toggle('v', vertical()); wrap.classList.toggle('pr-vert', vertical()); wrap.classList.toggle('pr-noapp', hidden === 'app'); wrap.classList.toggle('pr-nolp', hidden === 'lp');
    left.style.flex = hidden === 'app' ? '0 0 0' : hidden === 'lp' ? '1 1 0' : `0 0 ${pct}%`;
    right.style.flex = hidden === 'lp' ? '0 0 0' : '1 1 0';
    div.querySelector('.pr-grip').setAttribute('aria-valuenow', Math.round(pct));
    window.dispatchEvent(new Event('resize'));
  };
  // Breite geändert (iPad drehen, Fenster schmaler): neben- bzw. untereinander neu kennzeichnen
  const orient = () => { const v = vertical(); if (v !== div.classList.contains('v')) { div.classList.toggle('v', v); wrap.classList.toggle('pr-vert', v); } };
  const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(orient) : null; ro?.observe(wrap);
  const set = (h, byHand) => { if (byHand) manual = Date.now(); if (h === hidden) return false; hidden = h; apply(); return true; };
  apply();
  // Ziehen: über den iFrames liegt währenddessen eine durchsichtige Fläche, sonst „schlucken“ sie die Bewegung
  const grip = div.querySelector('.pr-grip');
  grip.addEventListener('pointerdown', e => {
    if (hidden) return; e.preventDefault(); const r = wrap.getBoundingClientRect(), v = vertical();
    const cover = document.createElement('div'); cover.className = 'pr-cover' + (v ? ' v' : ''); document.body.appendChild(cover); grip.classList.add('on');
    let snap = null;
    const mv = ev => {
      let pos = v ? ev.clientY - r.top : ev.clientX - r.left; const size = v ? r.height : r.width; if (onRight) pos = size - pos; // App rechts bzw. unten: von der anderen Seite messen
      snap = pos < MIN_APP * .5 ? 'app' : size - pos < MIN_LP * .5 ? 'lp' : null; // weit an den Rand gezogen → ausblenden
      pct = Math.max(MIN_APP / size * 100, Math.min(100 - MIN_LP / size * 100, pos / size * 100)); left.style.flex = `0 0 ${pct}%`;
      cover.classList.toggle('snap', !!snap);
    };
    const up = () => { removeEventListener('pointermove', mv); removeEventListener('pointerup', up); removeEventListener('pointercancel', up); cover.remove(); grip.classList.remove('on'); put(key, pct.toFixed(1)); manual = Date.now(); if (snap) set(snap, true); else apply(); };
    addEventListener('pointermove', mv); addEventListener('pointerup', up); addEventListener('pointercancel', up);
  });
  grip.addEventListener('dblclick', () => { pct = 55; put(key, '55'); apply(); });
  grip.addEventListener('keydown', e => { const d = { ArrowLeft: -5, ArrowUp: -5, ArrowRight: 5, ArrowDown: 5 }[e.key]; if (!d) return; e.preventDefault(); pct = Math.max(20, Math.min(80, pct + (onRight ? -d : d))); put(key, pct.toFixed(1)); manual = Date.now(); apply(); });
  const setSide = (r, byHand) => { r = !!r; if (r === onRight) return false; onRight = r; if (byHand) { manual = Date.now(); if (swapKey) put(swapKey, r ? 'rechts' : 'links'); } place(); apply(); onSide?.(r); return true; };
  div.addEventListener('click', e => { if (e.target.closest('[data-sw]')) { setSide(!onRight, true); return; } const b = e.target.closest('[data-sp]'); if (!b) return; const s = b.dataset.sp; set(s === '-app' ? 'app' : s === '-lp' ? 'lp' : null, true); });
  return {
    show(side = 'app') { return (side === 'app' && hidden === 'app') || (side === 'lp' && hidden === 'lp') ? set(null) : false; },
    hide(side = 'app') { return set(side); },
    get hidden() { return hidden; },
    get right() { return onRight; },
    /** Seite der App von außen setzen (z. B. Lernpfad-Einstellung geändert); eine eigene Wahl der Person (swapKey) bleibt bestehen */
    side(r) { if (swapKey && /^(links|rechts)$/.test(get(swapKey) || '')) return false; return setSide(r); },
    /** Station des Lernpfads: { app: 'aus'|'ein'|'', hasApp } → App passend aus-/einblenden (nicht kurz nach Handbedienung) */
    station(info) {
      if (Date.now() - manual < 4000 || hidden === 'lp') return false;
      if (info.app === 'aus') return set('app');
      if (info.app === 'ein' || info.hasApp) return set(null);
      return false;
    },
    destroy() { ro?.disconnect(); div.remove(); right.classList.remove('pr-card'); left.classList.remove('pr-app'); wrap.classList.remove('pr-split', 'pr-vert', 'pr-noapp', 'pr-nolp', 'pr-right'); left.style.flex = right.style.flex = ''; left.style.order = right.style.order = ''; delete right.dataset.pfStops; },
  };
}
