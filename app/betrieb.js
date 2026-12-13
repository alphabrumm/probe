// probe – Admin → Statistik: Betrieb je Tag (Anfragen, Spitzen, Fehlerquote, Antwortzeit, Geräte, Prüfungen, Kurse) und Verlauf eines Tages.
// Daten: api 'adm_betrieb' (intern/stats.php). Nur Anzahlen – ohne Lehrkraft, Klasse, Fach, Titel, Gerätekennung.
// Diagramme: eigenes SVG (keine Bibliothek), hell und dunkel, Hover/Tippen zeigt Werte, jede Tabelle auch als Tabellenansicht.

// Kapazität aus den Lasttests (claude/probe-lasttests.md, Tarif Multi L v2): bis ~3.000 Anfragen je Minute sicher, ab ~4.200 kippt der Server
export const SICHER = 3000, GRENZE = 4200;

export const betriebCss = `
.bt-root { --s1: #257de0; --s2: #f47230; --s3: #00b894; --crit: #dc3c3d; --neu: #5d6684; --neu2: #b9bfd3; --grid: #e7e9f1; --ref: #8a91aa; }
@media (prefers-color-scheme: dark) { .bt-root { --s1: #338ced; --s2: #e76624; --s3: #00a888; --crit: #e5534b; --neu: #a9b0cc; --neu2: #4a5275; --grid: #2d3452; --ref: #7d86a8; } }
.bt-bar { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; margin-bottom: 14px; }
.bt-bar .sp { flex: 1; }
.bt-bar input[type=date] { width: auto; min-height: 40px; }
.bt-seg { display: inline-flex; border: 1.5px solid var(--line); border-radius: 11px; overflow: hidden; }
.bt-seg button { min-height: 38px; padding: 0 12px; border: 0; background: var(--surface); cursor: pointer; font-weight: 700; color: var(--ink); }
.bt-seg button[aria-pressed=true] { background: var(--a1); color: #fff; }
@media (prefers-color-scheme: dark) { .bt-seg button[aria-pressed=true] { color: #0e1222; } }
.bt-kpis { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 10px; margin: 6px 0 18px; }
.bt-kpi { background: var(--surface-2); border-radius: 12px; padding: 10px 12px; }
.bt-kpi .v { font-size: 26px; font-weight: 700; line-height: 1.15; font-variant-numeric: tabular-nums; color: var(--ink); }
.bt-kpi .l { font-size: 13px; color: var(--ink-2); }
.bt-kpi .s { font-size: 12.5px; color: var(--ink-2); margin-top: 2px; }
.bt-st { display: inline-flex; gap: 5px; align-items: center; font-size: 12.5px; font-weight: 700; padding: 1px 8px; border-radius: 99px; margin-top: 4px; }
.bt-st.good { background: var(--goods); color: var(--good); } .bt-st.warn { background: var(--a2s); color: #9a5b00; } .bt-st.bad { background: var(--bads); color: var(--bad); }
@media (prefers-color-scheme: dark) { .bt-st.warn { color: var(--a2); } }
.bt-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(320px, 1fr)); gap: 18px 22px; }
.bt-ch h3 { margin: 0 0 2px; font-size: 15.5px; }
.bt-ch .help { margin: 0 0 6px; }
.bt-plot { position: relative; touch-action: pan-y; }
.bt-plot svg { display: block; width: 100%; overflow: visible; }
.bt-plot text { font-size: 11.5px; fill: var(--ink-2); font-variant-numeric: tabular-nums; }
.bt-plot text.halo { paint-order: stroke; stroke: var(--surface); stroke-width: 4px; stroke-linejoin: round; fill: var(--ink); }
.bt-tip { position: absolute; pointer-events: none; z-index: 5; background: var(--surface); color: var(--ink); border: 1px solid var(--line); border-radius: 10px;
  box-shadow: 0 4px 18px rgba(0,0,0,.18); padding: 7px 10px; font-size: 13px; white-space: nowrap; }
.bt-tip b { font-variant-numeric: tabular-nums; }
.bt-tip .k { display: inline-block; width: 12px; height: 0; border-top: 2.5px solid; vertical-align: middle; margin-right: 6px; }
.bt-tip .t { color: var(--ink-2); font-size: 12px; margin-bottom: 3px; }
.bt-leg { display: flex; flex-wrap: wrap; gap: 4px 14px; font-size: 13px; color: var(--ink-2); margin: 2px 0 6px; }
.bt-leg span::before { content: ""; display: inline-block; width: 14px; height: 0; border-top: 3px solid var(--c); vertical-align: middle; margin-right: 6px; }
.bt-leg span.dash::before { border-top-style: dashed; border-top-width: 1.5px; }
.bt-sec { margin: 22px 0 8px; font-size: 17px; }
.bt-empty { padding: 26px 0; text-align: center; color: var(--ink-2); }
table.bt-t td, table.bt-t th { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
table.bt-t td:first-child, table.bt-t th:first-child { text-align: left; }
table.bt-t tr.sel td { background: var(--a1s); }
`;

const fmt = n => Math.round(+n || 0).toLocaleString('de-DE');
const pct = (x, st) => (x * 100).toLocaleString('de-DE', { maximumFractionDigits: st ? Math.max(0, Math.ceil(-Math.log10(st * 100)) + 1) : x < 0.001 && x > 0 ? 2 : 1 }) + ' %';
const tagLang = d => new Date(d + 'T12:00:00').toLocaleDateString('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric' });
const tagKurz = d => new Date(d + 'T12:00:00').toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit' });
const hhmm = m => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
/** Fehlerquote: Serverfehler und vom Gerät gemeldete Ausfälle bezogen auf alle Versuche (angekommene + nicht angekommene) */
const quote = r => { const f = (r.err || 0) + (r.nf || 0), n = (r.req || 0) + (r.nf || 0); return n ? f / n : 0; };
/** Zeitfenster des Verlaufs: nur die 5-Minuten-Schritte mit Betrieb, mindestens 7–17 Uhr */
const fenster = T => { const mx = Math.max(...T.verlauf.map(v => v[0] + v[5])), g = Math.max(5, mx * 0.02); let a = 84, b = 204; // Grundrauschen (einzelne Anfragen nachts) zählt nicht
  T.verlauf.forEach((v, i) => { if (v[0] + v[5] >= g || v[2] + v[3] + v[6]) { a = Math.min(a, i); b = Math.max(b, i + 1); } }); return [a, b]; };
const kapStatus = spitze => spitze <= SICHER ? ['good', '✓', 'im sicheren Bereich'] : spitze <= GRENZE ? ['warn', '▲', 'nahe an der Grenze'] : ['bad', '⚠', 'über der Grenze'];

function niceStep(v) { if (v <= 0) return 1; const p = 10 ** Math.floor(Math.log10(v)), f = v / p; return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * p; }
const barPath = (x, y, w, h, r) => { if (h <= 0) return ''; r = Math.min(r, w / 2, h); return `M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h}Z`; };

/** Balken- oder Liniendiagramm. o: { labels, tick(i)→Text|null, series: [{ name, color, vals, dash }], type, stacked, refs: [{ y, name }],
 *  yFmt, h, tip(i)→HTML, pick(i), sel } */
function chart(el, H, o) {
  const W = Math.max(280, el.clientWidth || 600), Hh = o.h || 170, pl = 46, pr = o.type === 'line' ? 64 : 8, pt = 10, pb = 22, n = o.labels.length;
  const iw = W - pl - pr, ih = Hh - pt - pb, bw = iw / Math.max(1, n);
  const tot = i => o.stacked ? o.series.reduce((s, x) => s + (+x.vals[i] || 0), 0) : Math.max(0, ...o.series.map(x => +x.vals[i] || 0));
  let mx = 0; for (let i = 0; i < n; i++) mx = Math.max(mx, tot(i));
  const refs = (o.refs || []).filter(r => mx >= r.y * 0.25); // Grenzlinien nur, wenn die Daten in ihre Nähe kommen
  for (const r of refs) mx = Math.max(mx, r.y * 1.08);
  const st = o.int ? Math.max(1, niceStep(mx * 1.04 / 4)) : niceStep(mx * 1.04 / 4), nk = Math.max(1, Math.ceil(mx * 1.04 / st)), top = nk * st;
  const Y = v => pt + ih - (v / top) * ih, yf = o.yFmt || fmt, step = Math.max(1, Math.ceil(40 / bw)); // Achsenbeschriftung: höchstens alle 40 px
  let s = `<svg viewBox="0 0 ${W} ${Hh}" height="${Hh}" role="img" aria-label="${H.esc(o.aria || '')}">`;
  for (let k = 0; k <= nk; k++) { const v = st * k, y = Y(v); s += `<line x1="${pl}" x2="${W - pr}" y1="${y}" y2="${y}" stroke="var(--grid)" stroke-width="1"/><text x="${pl - 6}" y="${y + 4}" text-anchor="end">${yf(v, st)}</text>`; }
  for (let i = 0; i < n; i++) { const t = o.tick ? o.tick(i, step) : null; if (t) s += `<text x="${pl + bw * (i + 0.5)}" y="${Hh - 6}" text-anchor="middle">${H.esc(t)}</text>`; }
  if (o.sel != null && o.sel >= 0) s += `<rect x="${pl + bw * o.sel}" y="${pt}" width="${bw}" height="${ih}" fill="var(--a1s)" opacity=".8"/>`;
  if (o.type === 'line') {
    for (const se of o.series) {
      const pts = se.vals.map((v, i) => v == null ? null : [pl + bw * (i + 0.5), Y(+v || 0)]);
      let d = '', pen = false; for (const p of pts) { if (!p) { pen = false; continue; } d += (pen ? 'L' : 'M') + p[0].toFixed(1) + ',' + p[1].toFixed(1); pen = true; }
      s += `<path d="${d}" fill="none" stroke="${se.color}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>`;
      pts.forEach((p, i) => { if (p && (n <= 31 || (!pts[i - 1] && !pts[i + 1]))) s += `<circle cx="${p[0]}" cy="${p[1]}" r="3" fill="${se.color}" stroke="var(--surface)" stroke-width="1.5"/>`; });
    }
    // Namen am Ende der Linien (selektiv, nur der letzte Punkt), leicht auseinandergezogen
    const ends = o.series.map(se => { let i = se.vals.length - 1; while (i >= 0 && se.vals[i] == null) i--; return i < 0 ? null : { se, y: Y(+se.vals[i] || 0) }; }).filter(Boolean).sort((a, b) => b.y - a.y);
    for (let k = 0; k < ends.length; k++) ends[k].y = Math.min(ends[k].y, k ? ends[k - 1].y - 13 : pt + ih - 4); // von unten nach oben, nie unter die Achse
    for (const e of ends) s += `<text x="${W - pr + 6}" y="${e.y + 4}" style="fill:var(--ink)">${H.esc(e.se.short || e.se.name)}</text>`;
  } else {
    const gap = bw > 6 ? 2 : bw > 3 ? 1 : 0, w = Math.max(1, bw - gap);
    for (let i = 0; i < n; i++) { let base = 0;
      for (const se of o.series) { const v = +se.vals[i] || 0; if (!v) continue;
        const y0 = Y(base), y1 = Y(base + v), last = !o.stacked || se === o.series.filter(x => +x.vals[i]).slice(-1)[0];
        const h = y0 - y1 - (o.stacked && base ? 1 : 0); // 1 px Fuge zwischen gestapelten Teilen
        s += last ? `<path d="${barPath(pl + bw * i + gap / 2, y1, w, h, Math.min(4, w / 3))}" fill="${se.color}"/>` : `<rect x="${pl + bw * i + gap / 2}" y="${y1}" width="${w}" height="${Math.max(0, h)}" fill="${se.color}"/>`;
        if (o.stacked) base += v; }
    }
  }
  for (const r of refs) { const y = Y(r.y); s += `<line x1="${pl}" x2="${W - pr}" y1="${y}" y2="${y}" stroke="var(--ref)" stroke-width="1.5" stroke-dasharray="5 4"/><text class="halo" x="${W - pr - 4}" y="${y - 5}" text-anchor="end">${H.esc(r.name)}</text>`; }
  s += `<line x1="${pl}" x2="${W - pr}" y1="${pt + ih}" y2="${pt + ih}" stroke="var(--ink-2)" stroke-width="1"/>`;
  s += '</svg>';
  el.innerHTML = s + '<div class="bt-tip" hidden></div>';
  const tip = el.querySelector('.bt-tip'), svg = el.querySelector('svg');
  const at = ev => { const b = svg.getBoundingClientRect(), x = (ev.clientX - b.left) * W / b.width; const i = Math.floor((x - pl) / bw); return i >= 0 && i < n ? i : -1; };
  const show = ev => { const i = at(ev); if (i < 0 || !o.tip) { tip.hidden = true; return; } tip.innerHTML = o.tip(i); tip.hidden = false;
    const b = el.getBoundingClientRect(), tw = tip.offsetWidth, x = ev.clientX - b.left; tip.style.left = Math.max(0, Math.min(b.width - tw, x + (x > b.width / 2 ? -tw - 12 : 12))) + 'px'; tip.style.top = '4px'; };
  svg.addEventListener('pointermove', show); svg.addEventListener('pointerdown', show); svg.addEventListener('pointerleave', () => { tip.hidden = true; });
  if (o.pick) { svg.style.cursor = 'pointer'; svg.addEventListener('click', ev => { const i = at(ev); if (i >= 0) o.pick(i); }); }
}
const legend = (H, items) => `<div class="bt-leg">${items.map(x => `<span${x.dash ? ' class="dash"' : ''} style="--c:${x.color}">${H.esc(x.name)}</span>`).join('')}</div>`;
const tipRow = (H, color, name, val) => `<div><span class="k" style="border-color:${color}"></span><b>${val}</b> ${H.esc(name)}</div>`;

/** Einstieg: Admin → Statistik */
export async function betrieb(H, box) {
  if (!document.getElementById('btcss')) { const st = document.createElement('style'); st.id = 'btcss'; st.textContent = betriebCss; document.head.append(st); }
  box.classList.add('bt-root');
  let tage = 30, tag = null, tabelle = false, D = null, timer = null;
  const C = { p: 'var(--s1)', u: 'var(--s2)', l: 'var(--s3)', neu: 'var(--neu)', neu2: 'var(--neu2)', crit: 'var(--crit)' };
  async function load() {
    try { D = await H.api('adm_betrieb', { tage, tag: tag || '' }); } catch (e) { box.innerHTML = `<p class="err">${H.esc(e.message)}</p>`; return; }
    if (!tag) { tag = D.heute; if (!D.detail) { D = await H.api('adm_betrieb', { tage, tag }).catch(() => D); } }
    draw();
  }
  function draw() {
    if (!box.isConnected) { clearInterval(timer); return; }
    const R = D.tage, sel = R.findIndex(r => r.tag === tag), T = D.detail, esc = H.esc;
    let h = `<div class="bt-bar"><span class="bt-seg" role="group" aria-label="Zeitraum">${[14, 30, 90].map(n => `<button data-tage="${n}" aria-pressed="${tage === n}">${n} Tage</button>`).join('')}</span>
      <input type="date" id="bttag" value="${esc(tag)}" max="${esc(D.heute)}" aria-label="Tag für den Verlauf">
      <button class="btn sm${tabelle ? ' pri' : ''}" id="bttab" aria-pressed="${tabelle}">Als Tabelle</button><span class="sp"></span>
      <span class="help">Stand ${new Date(D.jetzt * 1000).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })}${tag === D.heute ? ' · aktualisiert sich jede Minute' : ''}${D.seit ? ` · erfasst seit ${tagKurz(D.seit)}` : ''}</span></div>`;
    // Kennzahlen des gewählten Tages
    if (T) {
      const q = quote(T), ks = kapStatus(T.spitze), dv = T.geraete;
      h += `<h3 class="bt-sec" style="margin-top:4px">${tag === D.heute ? 'Heute' : esc(tagLang(tag))}</h3><div class="bt-kpis">
        <div class="bt-kpi"><div class="l">Spitze je Minute</div><div class="v">${fmt(T.spitze)}</div><div class="s">${T.spitze_um ? `um ${T.spitze_um} Uhr` : '–'}</div><span class="bt-st ${ks[0]}">${ks[1]} ${ks[2]}</span></div>
        <div class="bt-kpi"><div class="l">Fehlerquote</div><div class="v">${pct(q)}</div><div class="s">${fmt(T.err)} Serverfehler · ${fmt(T.nf)} ohne Antwort</div>${q > 0.01 ? '<span class="bt-st bad">⚠ über 1 %</span>' : q > 0.002 ? '<span class="bt-st warn">▲ erhöht</span>' : '<span class="bt-st good">✓ unauffällig</span>'}</div>
        <div class="bt-kpi"><div class="l">Anfragen</div><div class="v">${fmt(T.req)}</div><div class="s">Ø Antwort ${fmt(T.ms)} ms</div></div>
        <div class="bt-kpi"><div class="l">Geräte</div><div class="v">${fmt(dv.p + dv.u + dv.l)}</div><div class="s">${fmt(dv.p)} Prüfung · ${fmt(dv.u)} pathfinder · ${fmt(dv.l)} Lehrkräfte</div><div class="s">Spitzenstunde ${fmt(T.geraete_h)}</div></div>
        <div class="bt-kpi"><div class="l">Prüfungen · Kurse</div><div class="v">${fmt(T.pruefungen)} · ${fmt(T.kurse)}</div><div class="s">mit Schüler-Geräten an diesem Tag</div></div>
        ${T.lt_req ? `<div class="bt-kpi"><div class="l">davon Lasttest (getrennt)</div><div class="v">${fmt(T.lt_req)}</div><div class="s">Spitze gesamt ${fmt(T.spitze_lt)}/min · ${fmt(T.lt_err)} Fehler</div></div>` : ''}
      </div>`;
    } else h += `<h3 class="bt-sec" style="margin-top:4px">${esc(tagLang(tag))}</h3><p class="bt-empty">Für diesen Tag gibt es keine Daten${D.seit ? '' : ' – die Statistik zählt ab der ersten Anfrage nach dem Update'}.</p>`;
    if (tabelle) {
      h += `<div class="scroll-x"><table class="t bt-t"><tr><th>Tag</th><th>Anfragen</th><th>Spitze/min</th><th>um</th><th>Fehlerquote</th><th>Serverfehler</th><th>ohne Antwort</th><th>Ø ms</th><th>Geräte Prüfung</th><th>pathfinder</th><th>Lehrkräfte</th><th>Spitzenstunde</th><th>Prüfungen</th><th>Kurse</th><th>Lasttest</th></tr>
        ${R.slice().reverse().map(r => r.leer ? `<tr${r.tag === tag ? ' class="sel"' : ''}><td>${esc(tagLang(r.tag))}</td><td colspan="14" style="text-align:left" class="help">keine Daten</td></tr>`
          : `<tr data-pick="${esc(r.tag)}"${r.tag === tag ? ' class="sel"' : ''} style="cursor:pointer"><td>${esc(tagLang(r.tag))}</td><td>${fmt(r.req)}</td><td>${fmt(r.spitze)}</td><td>${esc(r.spitze_um || '')}</td><td>${pct(quote(r))}</td><td>${fmt(r.err)}</td><td>${fmt(r.nf)}</td><td>${fmt(r.ms)}</td><td>${fmt(r.geraete.p)}</td><td>${fmt(r.geraete.u)}</td><td>${fmt(r.geraete.l)}</td><td>${fmt(r.geraete_h)}</td><td>${fmt(r.pruefungen)}</td><td>${fmt(r.kurse)}</td><td>${fmt(r.lt_req)}</td></tr>`).join('')}</table></div>`;
    } else {
      if (T) {
        const V = T.verlauf.slice(...fenster(T)), hasLt = V.some(v => v[5]);
        h += `<h3 class="bt-sec">Verlauf</h3><div class="bt-grid">
          <div class="bt-ch"><h3>Anfragen je Minute</h3><p class="help">Mittel je Minute in 5-Minuten-Schritten, die Spitze steht im Tooltip. Gestrichelt: Grenzen aus dem Lasttest.</p>${hasLt ? legend(H, [{ name: 'Betrieb', color: C.neu }, { name: 'Lasttest', color: C.neu2 }]) : ''}<div class="bt-plot" id="btv1"></div></div>
          <div class="bt-ch"><h3>Fehler je 5 Minuten</h3><p class="help">Serverfehler (5xx) und Anfragen ohne Antwort (z. B. 508 des Hosters, Abbruch) – von den Geräten nachgemeldet.</p>${hasLt ? legend(H, [{ name: '⚠ Fehler im Betrieb', color: C.crit }, { name: 'Lasttest', color: C.neu2 }]) : ''}<div class="bt-plot" id="btv2"></div></div>
          <div class="bt-ch"><h3>Geräte je Stunde</h3><p class="help">Verschiedene Geräte (Prüfung, pathfinder, Lehrkräfte), geschätzt.</p><div class="bt-plot" id="btv3"></div></div>
          <div class="bt-ch"><h3>Antwortzeit</h3><p class="help">Mittlere Bearbeitungszeit auf dem Server je 5 Minuten (ohne Netzweg).</p><div class="bt-plot" id="btv4"></div></div></div>`;
      }
      h += `<h3 class="bt-sec">Die letzten ${tage} Tage</h3><p class="help" style="margin-top:-4px">Tippe auf einen Tag, um seinen Verlauf oben zu sehen.</p><div class="bt-grid">
        <div class="bt-ch"><h3>Spitze je Minute</h3><p class="help">Höchste Zahl an Anfragen in einer Minute.</p><div class="bt-plot" id="btd1"></div></div>
        <div class="bt-ch"><h3>Fehlerquote</h3><p class="help">Anteil gescheiterter Anfragen am Tag. Gestrichelt: 1 %.</p><div class="bt-plot" id="btd2"></div></div>
        <div class="bt-ch"><h3>Geräte je Tag</h3>${legend(H, [{ name: 'Prüfung', color: C.p }, { name: 'pathfinder (Unterricht)', color: C.u }, { name: 'Lehrkräfte', color: C.l }])}<div class="bt-plot" id="btd3"></div></div>
        <div class="bt-ch"><h3>Prüfungen und Kurse</h3><p class="help">Prüfungen bzw. Kurse, in denen an dem Tag Schüler-Geräte aktiv waren.</p>${legend(H, [{ name: 'Prüfungen', color: C.p }, { name: 'Kurse im Unterricht', color: C.u }])}<div class="bt-plot" id="btd4"></div></div></div>`;
    }
    h += `<p class="help" style="margin-top:18px">So wird gezählt: Jede Anfrage an probe erhöht nebenbei Zähler in einer kleinen Datei je Tag (keine Datenbank, keine zusätzlichen Anfragen). Geräte, Prüfungen und Kurse werden nur als Bit in einem Bitmuster vermerkt – probe speichert keine Gerätekennungen, Namen oder Klassen. Gerätezahlen sind Schätzungen (bei einigen Hundert auf etwa ±2 % genau). Lasttests zählen getrennt. Details bleiben 60 Tage, danach nur die Tageszeile.</p>`;
    box.innerHTML = h;
    // Bedienung
    box.querySelectorAll('[data-tage]').forEach(b => b.onclick = () => { tage = +b.dataset.tage; load(); });
    box.querySelector('#bttag').onchange = ev => { if (ev.target.value) { tag = ev.target.value; load(); } };
    box.querySelector('#bttab').onclick = () => { tabelle = !tabelle; draw(); };
    box.querySelectorAll('[data-pick]').forEach(tr => tr.onclick = () => { tag = tr.dataset.pick; load(); });
    if (tabelle) return;
    const pick = i => { if (!R[i].leer) { tag = R[i].tag; load(); } };
    const dTick = (i, st) => (R.length - 1 - i) % st === 0 ? tagKurz(R[i].tag) : null; // vom heutigen Tag aus rückwärts
    const dHead = i => `<div class="t">${esc(tagLang(R[i].tag))}</div>`;
    if (T) {
      const [a0, b0] = fenster(T), V = T.verlauf.slice(a0, b0);
      const t5 = i => `${hhmm((a0 + i) * 5)}–${hhmm((a0 + i) * 5 + 5)} Uhr`, lab = V.map((_, i) => (a0 + i) * 5);
      const tk = (i, st) => lab[i] % 60 === 0 && (lab[i] / 60) % Math.max(1, Math.ceil(st / 12)) === 0 ? `${lab[i] / 60}` : null;
      chart(box.querySelector('#btv1'), H, { aria: 'Anfragen je Minute im Tagesverlauf', labels: V, tick: tk, stacked: true, h: 190,
        series: [{ name: 'Betrieb', color: C.neu, vals: V.map(v => v[0] / 5) }, { name: 'Lasttest', color: C.neu2, vals: V.map(v => v[5] / 5) }],
        refs: [{ y: SICHER, name: 'sicher bis 3.000/min' }, { y: GRENZE, name: 'Grenze ~4.200/min' }],
        tip: i => `<div class="t">${t5(i)}</div>${tipRow(H, C.neu, 'je Minute im Mittel', fmt(V[i][0] / 5))}<div><b>${fmt(V[i][1])}</b> Spitze in einer Minute</div>${V[i][5] ? tipRow(H, C.neu2, 'Lasttest je Minute', fmt(V[i][5] / 5)) : ''}` });
      chart(box.querySelector('#btv2'), H, { aria: 'Fehler je 5 Minuten', labels: V, tick: tk, stacked: true, int: true,
        series: [{ name: 'Fehler', color: C.crit, vals: V.map(v => v[2] + v[3]) }, { name: 'Lasttest', color: C.neu2, vals: V.map(v => v[6]) }],
        tip: i => `<div class="t">${t5(i)}</div><div><b>${fmt(V[i][2])}</b> Serverfehler</div><div><b>${fmt(V[i][3])}</b> ohne Antwort</div><div><b>${V[i][0] + V[i][3] ? pct((V[i][2] + V[i][3]) / (V[i][0] + V[i][3])) : '–'}</b> Fehlerquote</div>${V[i][6] ? `<div><b>${fmt(V[i][6])}</b> Lasttest-Fehler</div>` : ''}` });
      const h0 = Math.floor(a0 / 12), h1 = Math.ceil((a0 + V.length) / 12), HS = T.stunden.slice(h0, h1);
      chart(box.querySelector('#btv3'), H, { aria: 'Geräte je Stunde', labels: HS, tick: (i, st) => (h0 + i) % st === 0 ? `${h0 + i}` : null, int: true,
        series: [{ name: 'Geräte', color: C.neu, vals: HS }], tip: i => `<div class="t">${h0 + i}–${h0 + i + 1} Uhr</div><div><b>${fmt(HS[i])}</b> Geräte</div>` });
      chart(box.querySelector('#btv4'), H, { aria: 'Mittlere Antwortzeit', labels: V, tick: tk, type: 'line', yFmt: v => fmt(v),
        series: [{ name: 'ms', short: 'ms', color: C.neu, vals: V.map(v => v[0] ? v[4] : null) }],
        tip: i => `<div class="t">${t5(i)}</div><div><b>${V[i][0] ? fmt(V[i][4]) + ' ms' : '–'}</b> im Mittel</div>` });
    }
    chart(box.querySelector('#btd1'), H, { aria: 'Spitze je Minute pro Tag', labels: R, tick: dTick, sel, pick,
      series: [{ name: 'Spitze', color: C.neu, vals: R.map(r => r.leer ? 0 : r.spitze) }], refs: [{ y: SICHER, name: 'sicher bis 3.000/min' }, { y: GRENZE, name: 'Grenze ~4.200/min' }],
      tip: i => R[i].leer ? `${dHead(i)}keine Daten` : `${dHead(i)}<div><b>${fmt(R[i].spitze)}</b> Anfragen/min${R[i].spitze_um ? ` um ${R[i].spitze_um} Uhr` : ''}</div><div><b>${fmt(R[i].req)}</b> Anfragen am Tag</div>` });
    chart(box.querySelector('#btd2'), H, { aria: 'Fehlerquote pro Tag', labels: R, tick: dTick, sel, pick, yFmt: pct,
      series: [{ name: 'Fehlerquote', color: C.crit, vals: R.map(r => r.leer ? 0 : quote(r)) }], refs: [{ y: 0.01, name: '1 %' }],
      tip: i => R[i].leer ? `${dHead(i)}keine Daten` : `${dHead(i)}<div><b>${pct(quote(R[i]))}</b> Fehlerquote</div><div><b>${fmt(R[i].err)}</b> Serverfehler · <b>${fmt(R[i].nf)}</b> ohne Antwort</div>` });
    chart(box.querySelector('#btd3'), H, { aria: 'Geräte pro Tag', labels: R, tick: dTick, sel, pick, type: 'line',
      int: true, series: [{ name: 'Prüfung', color: C.p, vals: R.map(r => r.leer ? null : r.geraete.p) }, { name: 'pathfinder', color: C.u, vals: R.map(r => r.leer ? null : r.geraete.u) }, { name: 'Lehrkräfte', short: 'Lehrk.', color: C.l, vals: R.map(r => r.leer ? null : r.geraete.l) }],
      tip: i => R[i].leer ? `${dHead(i)}keine Daten` : `${dHead(i)}${tipRow(H, C.p, 'Prüfung', fmt(R[i].geraete.p))}${tipRow(H, C.u, 'pathfinder', fmt(R[i].geraete.u))}${tipRow(H, C.l, 'Lehrkräfte', fmt(R[i].geraete.l))}` });
    chart(box.querySelector('#btd4'), H, { aria: 'Prüfungen und Kurse pro Tag', labels: R, tick: dTick, sel, pick, type: 'line', int: true,
      series: [{ name: 'Prüfungen', color: C.p, vals: R.map(r => r.leer ? null : r.pruefungen) }, { name: 'Kurse', color: C.u, vals: R.map(r => r.leer ? null : r.kurse) }],
      tip: i => R[i].leer ? `${dHead(i)}keine Daten` : `${dHead(i)}${tipRow(H, C.p, 'Prüfungen', fmt(R[i].pruefungen))}${tipRow(H, C.u, 'Kurse im Unterricht', fmt(R[i].kurse))}` });
  }
  load();
  timer = setInterval(() => { if (!box.isConnected) { clearInterval(timer); return; } if (tag === D?.heute && !document.hidden) load(); }, 60000);
}
