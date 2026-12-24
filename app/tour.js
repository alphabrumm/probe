// probe – geführte Tour im Demo-Fenster: Overlay mit Sprechblase, Schritt für Schritt durch die Bedienelemente.
// Start: „Was ist probe?“, danach die gewählten Bereiche (c = Coaching, p = Prüfungen, u = Unterricht, s = SOL).
// Zeigen statt klicken: Die Tour wechselt selbst die Ansicht (hash) und wartet, bis das Element da ist; fehlt es, wird der Schritt übersprungen.

const $ = (s, r = document) => r.querySelector(s);
const uk7d = () => { const L = [...document.querySelectorAll('#main a[href^="#/uk/"]')]; return L.find(a => /7d/.test(a.textContent) && /Physik/i.test(a.textContent)) || L.find(a => /7d/.test(a.textContent)) || L[0]; };
const sol7d = () => { const L = [...document.querySelectorAll('#main a.sol-tile, #main .sol-line a')]; return L.find(a => /7d/.test(a.textContent)) || L[0]; };
const byText = (sel, re) => () => [...document.querySelectorAll(sel)].find(e => re.test(e.textContent));

/** Schritte je Bereich: go = Ansicht, el = Element (Selektor oder Funktion), t = Titel, x = Text */
function steps(mods) {
  const S = [{ t: 'Was ist probe?', x: `probe ist eure Plattform für <b>Coaching</b>, <b>digitale Prüfungen</b>, <b>Unterricht mit digitalen Lernpfaden</b> und <b>Selbstorganisiertes Lernen (SOL)</b> am iPad.
      <br><br>Namen, Antworten und Noten werden in deinem Browser verschlüsselt – der Server sieht sie nie. Schüler brauchen kein Konto: Sie koppeln ihr iPad per <b>QR-Code</b> oder starten über ByCS.
      <br><br>Dies ist ein <b>Demo-Konto</b> mit Beispielen. Alles hier wird nach 4 Stunden gelöscht – probiere ruhig alles aus.` },
    { go: '#/klassen', el: () => $('#topnav a[href="#/klassen"]') || $('a[href="#/klassen"]'), t: 'Kurse – hier fängt alles an', x: 'Unter <b>„Kurse“</b> legst du deine Klassen mit Fach und Namensliste an (z. B. 8a Physik). Prüfungen, Unterricht und Coaching übernehmen von dort die Namen.' }];
  if (mods.includes('c')) S.push(
    { go: '#/coaching', el: () => $('#topnav a[href="#/coaching"]'), t: 'Coaching', x: 'Im <b>Coaching</b> teilt ihr euch die Kinder einer Klasse auf (z. B. Herr Müller A–G, Frau Schmidt H–Z) und haltet Gespräche fest – <b>verschlüsselt</b>, nur für euch lesbar.' },
    { go: '#/coaching', el: () => $('#main .tiles .tile') || $('#main .tiles'), t: 'Ein Coaching öffnen', x: 'Hier liegt ein <b>Beispiel-Coaching</b>. Darin siehst du deine Kinder, ihre Fragebögen und deine Gesprächsnotizen.' },
    { go: '#/coaching', el: '#neu', t: 'Neues Coaching', x: 'Ein neues Coaching startest du immer von einer Klasse oder Schülergruppe aus – die Namensliste kommt aus „Kurse“.' });
  if (mods.includes('p')) S.push(
    { go: '#/', el: () => $('#topnav a[href="#/"]') || $("#topnav a"), t: 'Digitale Prüfungen', x: 'Unter <b>„Prüfungen“</b> planst du Prüfungen für deine Kurse – vom Erstellen über die Durchführung bis zur Auswertung mit Notenschlüssel. Oben unter <b>„Jetzt dran“</b> steht, was als Nächstes zu tun ist; Prüfungen und Noten eines Kurses findest du auch im Kurs selbst.' },
    { go: '#/', el: byText('#main .ex-dr, #main a.tile', /Magnetismus/), t: 'Fertig zum Auswerten', x: 'Die <b>Kurzarbeit Magnetismus</b> (7d) ist schon geschrieben. Öffne sie danach: geschlossene Aufgaben sind automatisch bewertet, Freitexte und Fotos von Handschrift korrigierst du mit Erwartungshorizont und Stempeln.' },
    { go: '#/', el: byText('#main .ex-dr, #main a.tile', /Englisch|English/), t: 'Startklar', x: 'Die <b>Englisch-Prüfung 6a</b> ist vorbereitet. Starte sie und scanne den QR-Code mit einem zweiten iPad – so siehst du die Prüfung aus Schülersicht und live im Dashboard.' },
    { go: '#/', el: '#neu', t: 'Neue Prüfung', x: 'Neue Prüfungen baust du im Editor – von Hand oder mit KI-Hilfe aus einem Lernpfad.' });
  if (mods.includes('u')) S.push(
    { go: '#/unterricht', el: () => $('#topnav a[href="#/unterricht"]'), t: 'Unterricht mit Lernpaketen', x: 'Im <b>Unterricht</b> findest du links <b>Kurse</b>, <b>Jahrespläne</b>, <b>Lernpakete</b> und <b>Apps</b>. Ein Lernpaket ist ein Lernpfad oder eine Challenge, dazu der <b>Fahrplan</b> für den Einstieg – du schickst es an eine Klasse. Sie erscheinen auf den gekoppelten iPads von selbst.' },
    { go: '#/unterricht', el: uk7d, t: 'Ein Kurs im Unterricht', x: 'Jeder Kurs hat hier eine Zeile – zum Beispiel <b>7d Physik</b>. Im Kurs koppelst du die iPads und siehst live, wie weit jede:r ist.' },
    { go: () => uk7d()?.getAttribute('href'), el: '#uStart', t: 'Unterricht starten', x: '<b>„Unterricht starten“</b> schickt einen Lernpfad oder eine Challenge an alle – oder nur an einzelne.' },
    { tab: 'lernzeiten', el: () => $('#uRun')?.firstElementChild || $('#uRun'), t: 'Live-Dashboard', x: 'Fortschritt, Tipps, Zeit und <b>„Fokus“</b> (wie oft der Lernpfad verlassen wurde) je Schüler:in. Mit dem <b>Auge</b> neben dem Namen schaust du einem Kind live über die Schulter.' },
    { tab: 'kinder', el: () => [...document.querySelectorAll('#uCplSec summary, #uTafel, [data-uqr]')].find(e => e.getClientRects().length), t: 'Schüler koppeln', x: 'Mit dem <b>Tafel-QR-Code</b> koppeln sich die Kinder in der ersten Stunde selbst – du ordnest sie einmal einem Namen zu.' },
    { el: '#playPill', t: 'So sehen es die Schüler', x: 'Hier öffnest du <b>pathfinder</b> als Schülerin Anna Alm – mit ihren Kursen und dem laufenden Lernpfad.' });
  if (mods.includes('s')) S.push(
    { go: '#/sol', el: () => $('#topnav a[href="#/sol"]'), t: 'SOL – Selbstorganisiertes Lernen', x: 'Im <b>SOL</b> hat jede Klasse einen gemeinsamen <b>Lernplan</b>: Alle Lehrkräfte der Klasse stellen dort ihre Aufträge ein – mit Fälligkeit und geschätzten Minuten. So sieht jede:r, wie viel die Kinder in einer Woche schon zu tun haben.' },
    { go: '#/sol', el: sol7d, t: 'Lernplan 7d', x: 'In der Demo bist du <b>Klassleitung der 7d</b>. Erfundene Kolleg:innen haben schon Aufträge gestellt – Deutsch, Mathe, Englisch, Religion (nur für ihre Gruppe), Geschichte. Daneben gibt es die Lernpläne 7a, 7b und 8c anderer Klassleitungen.' },
    { go: () => sol7d()?.getAttribute('href'), el: '#sTask', t: 'SOL-Auftrag stellen', x: '<b>„＋ SOL-Auftrag“</b>: Text, Links, Fälligkeit und Minuten für alle oder einzelne Kinder – auch ein Lernpfad oder eine Challenge, die die Kinder in pathfinder bearbeiten und abgeben.' },
    { el: () => $('#main .sol-btn')?.closest('section'), t: 'Aufträge und Belastung', x: 'Hier stehen alle Aufträge der Klasse mit dem Stand der Kinder (erledigt, offen, zu spät). Die Kinder sehen sie in <b>pathfinder</b> unter „Mein Lernplan“.' });
  S.push({ el: '#who', t: 'Fertig!', x: 'Diese Tour startest du jederzeit wieder über deinen Namen oben rechts → <b>„Tour starten“</b>. Viel Spaß beim Ausprobieren!' });
  return S;
}

const wait = (fn, ms = 2500) => new Promise(ok => { const t0 = Date.now(); const tick = () => { const e = fn(); if (e || Date.now() - t0 > ms) return ok(e || null); setTimeout(tick, 120); }; tick(); });
const pick = el => { const e = typeof el === 'function' ? el() : el ? $(el) : null; return e?.getClientRects().length ? e : null; }; // nur Sichtbares zeigen

let cleanup = null;
export function startTour(mods = 'cpu') {
  if (!document.getElementById('tourcss')) { const st = document.createElement('style'); st.id = 'tourcss'; st.textContent = tourCss; document.head.append(st); }
  cleanup?.(); const S = steps(String(mods)); let i = 0, busy = false;
  const ov = document.createElement('div'); ov.className = 'tour-ov';
  ov.innerHTML = '<div class="tour-hole" hidden></div><div class="tour-tip" role="dialog" aria-live="polite"><div class="tour-n"></div><h3></h3><div class="tour-x"></div><div class="tour-btns"><button type="button" class="btn sm ghost" data-t="end">Tour beenden</button><span style="flex:1"></span><button type="button" class="btn sm" data-t="back">‹ Zurück</button><button type="button" class="btn sm pri" data-t="next">Weiter ›</button></div></div>';
  document.body.append(ov);
  const hole = $('.tour-hole', ov), tip = $('.tour-tip', ov); let cur = null;
  const place = () => {
    if (!cur || !document.body.contains(cur)) { hole.hidden = true; tip.style.cssText = ''; tip.classList.add('mid'); return; }
    const r = cur.getBoundingClientRect(), p = 6; tip.classList.remove('mid'); hole.hidden = false;
    Object.assign(hole.style, { left: r.left - p + 'px', top: r.top - p + 'px', width: r.width + 2 * p + 'px', height: r.height + 2 * p + 'px' });
    const tw = Math.min(420, innerWidth - 24), th = tip.offsetHeight || 200, below = r.bottom + 14 + th < innerHeight;
    tip.style.width = tw + 'px'; tip.style.left = Math.max(12, Math.min(innerWidth - tw - 12, r.left + r.width / 2 - tw / 2)) + 'px';
    tip.style.top = (below ? r.bottom + 14 : Math.max(12, r.top - th - 14)) + 'px';
  };
  const show = async () => {
    if (busy) return; busy = true; const s = S[i];
    try {
      const go = typeof s.go === 'function' ? s.go() : s.go;
      if (go && location.hash !== go) { location.hash = go; await new Promise(ok => setTimeout(ok, 350)); }
      if (s.tab) { $(`.kn-nav [data-ktab="${s.tab}"]`)?.click(); await new Promise(ok => setTimeout(ok, 150)); }
      cur = s.el ? await wait(() => pick(s.el)) : null;
      if (s.el && !cur && i < S.length - 1) { i++; busy = false; return show(); } // Element fehlt (z. B. Modul aus): überspringen
      cur?.scrollIntoView?.({ block: 'center', behavior: 'smooth' });
      $('.tour-n', ov).textContent = `Schritt ${i + 1} von ${S.length}`; $('h3', tip).textContent = s.t; $('.tour-x', tip).innerHTML = s.x;
      $('[data-t=back]', tip).disabled = i === 0; $('[data-t=next]', tip).textContent = i === S.length - 1 ? 'Fertig' : 'Weiter ›';
      setTimeout(place, 380); place();
    } finally { busy = false; }
  };
  const onResize = () => place(); addEventListener('resize', onResize); addEventListener('scroll', onResize, true);
  const end = () => { cleanup = null; removeEventListener('resize', onResize); removeEventListener('scroll', onResize, true); removeEventListener('keydown', onKey); ov.remove(); };
  const onKey = e => { if (e.key === 'Escape') end(); if (e.key === 'ArrowRight') next(); if (e.key === 'ArrowLeft' && i) { i--; show(); } };
  const next = () => { if (i >= S.length - 1) return end(); i++; show(); };
  addEventListener('keydown', onKey);
  ov.addEventListener('click', e => { const b = e.target.closest('[data-t]'); if (!b) return; if (b.dataset.t === 'end') end(); else if (b.dataset.t === 'next') next(); else if (i) { i--; show(); } });
  cleanup = end; show();
}

export const tourCss = `
.tour-ov{position:fixed;inset:0;z-index:9000;pointer-events:none}
.tour-ov .tour-hole{position:fixed;border-radius:12px;box-shadow:0 0 0 9999px rgba(10,14,40,.55),0 0 0 3px #ffc94d;transition:all .25s ease;pointer-events:none}
.tour-ov .tour-tip{position:fixed;pointer-events:auto;background:var(--surface,#fff);color:var(--ink,#141c44);border-radius:16px;padding:16px 18px;box-shadow:0 12px 40px rgba(0,0,0,.35);max-width:calc(100vw - 24px);transition:top .25s,left .25s}
.tour-ov .tour-tip.mid{left:50%!important;top:50%!important;transform:translate(-50%,-50%);width:min(460px,calc(100vw - 24px))!important;box-shadow:0 0 0 9999px rgba(10,14,40,.55),0 12px 40px rgba(0,0,0,.35)}
.tour-ov h3{margin:2px 0 8px;font-size:19px}.tour-ov .tour-n{font-size:12px;color:var(--ink-2,#5a6283)}.tour-ov .tour-x{line-height:1.5}
.tour-ov .tour-btns{display:flex;gap:6px;margin-top:14px;align-items:center}.tour-ov .tour-btns .btn{white-space:nowrap}
@media (prefers-reduced-motion:reduce){.tour-ov .tour-hole,.tour-ov .tour-tip{transition:none}}`;
