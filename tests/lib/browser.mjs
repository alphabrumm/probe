// probe – Testumgebung: Browser (Playwright/Chromium). Jede Seite merkt sich Fehler, die im Betrieb niemand sieht:
// Ausnahmen im Skript, console.error, Serverfehler (5xx) und Verbindungen zu fremden Adressen (die werden dabei geblockt).
import { createRequire } from 'node:module';
import { existsSync } from 'node:fs';
const { chromium } = createRequire(import.meta.url)('playwright');

export async function browser() {
  const eigen = '/opt/pw-browsers/chromium'; // vorinstallierter Browser in der Cloud-Umgebung, sonst der von Playwright
  return chromium.launch(process.env.PROBE_CHROMIUM ? { executablePath: process.env.PROBE_CHROMIUM } : {}).catch(e => { if (existsSync(eigen)) return chromium.launch({ executablePath: eigen }); throw e; });
}
/** neues Gerät (eigener Speicher). { dunkel, ipad, handy } → Seite mit .meldungen, .fremd, .dialoge */
export async function geraet(B, U, { dunkel = false, handy = false, ipad = false, ...mehr } = {}) {
  const ctx = await B.newContext({ locale: 'de-DE', timezoneId: 'Europe/Berlin', colorScheme: dunkel ? 'dark' : 'light', viewport: handy ? { width: 390, height: 844 } : ipad ? { width: 1080, height: 810 } : { width: 1280, height: 900 }, hasTouch: handy || ipad, ...mehr });
  const p = await ctx.newPage(); p.ctx = ctx; p.setDefaultTimeout(15000); beobachte(p, U); ctx.on('page', q => { if (q !== p && !q.meldungen) beobachte(q, U); });
  await ctx.route(u => !['localhost', '127.0.0.1'].includes(u.hostname) && /^https?:$/.test(u.protocol), r => { const s = r.request().frame()?.page?.() || p; (s.fremd || p.fremd).push(r.request().url()); return r.abort(); });
  return p;
}
function beobachte(p, U) {
  p.meldungen = []; p.fremd = []; p.dialoge = []; p.antwort = true; // antwort: OK oder Abbrechen bei confirm/alert
  p.on('pageerror', e => p.meldungen.push('Ausnahme: ' + (e.stack || e.message).split('\n').slice(0, 3).join(' | ')));
  p.on('console', m => { if (m.type() === 'error' && !/Failed to load resource|net::ERR_/.test(m.text())) p.meldungen.push('Konsole: ' + m.text().slice(0, 400)); });
  p.on('response', r => { if (r.status() >= 500 || (r.status() === 404 && r.url().startsWith(U.url) && !/api\.php|\/data\//.test(r.url()))) p.meldungen.push(`HTTP ${r.status()}: ${r.url().replace(U.url, '/')} ${(r.request().postData() || '').slice(0, 80)}`); });
  p.on('dialog', async d => { p.dialoge.push(`${d.type()}: ${d.message()}`); try { p.antwort ? await d.accept() : await d.dismiss(); } catch (e) { } });
}
/** in probe anmelden (Oberfläche) */
export async function anmelden(p, U, L) {
  await p.goto(U.url); await p.waitForFunction(() => document.activeElement?.id === 'k'); await p.fill('#k', L.kuerzel); await p.fill('#p', L.pw); await p.click('#f .btn.pri');
  await p.waitForSelector('#bMe'); await ruhe(p); p.kuerzel = L.kuerzel; p.pw = L.pw; return p;
}
/** Seite neu laden; fragt probe dabei nach dem Passwort (echte Konten), wird es eingegeben (merkt sich anmelden) */
export async function neuLaden(p) {
  await p.reload(); await p.waitForSelector('#bMe, input[type=password]');
  if (p.pw && !await p.$('#bMe')) { if (await p.isVisible('#k').catch(() => false)) { await p.waitForTimeout(400); await p.fill('#k', p.kuerzel); } await p.fill('input[type=password]', p.pw); await p.keyboard.press('Enter'); await p.waitForSelector('#bMe'); }
  await ruhe(p);
}
/** zu einer Adresse in probe wechseln (Teil hinter #) und warten, bis nichts mehr lädt */
export async function gehe(p, hash) { await p.evaluate(h => { if (location.hash === h) dispatchEvent(new HashChangeEvent('hashchange')); else location.hash = h; }, hash); await ruhe(p); }
export async function ruhe(p, ms = 350) {
  for (let i = 0; i < 40; i++) { await p.waitForTimeout(ms); if (!await p.evaluate(() => !!document.querySelector('.busy') || /^\s*lädt …\s*$/.test(document.querySelector('#main')?.textContent || ''))) return; }
  throw new Error('Seite lädt nicht zu Ende: ' + p.url());
}
/** Lesbarkeit und Überlauf: Texte mit zu wenig Kontrast (< grenze) und Inhalte, die waagrecht aus der Seite laufen */
export function sichtpruefung(p, grenze = 3) {
  return p.evaluate(grenze => {
    const zahl = c => { const m = c.match(/[\d.]+/g)?.map(Number); return !m ? null : /^color\(srgb/.test(c) ? [m[0] * 255, m[1] * 255, m[2] * 255, m[3] ?? 1] : [m[0], m[1], m[2], m[3] ?? 1]; };
    const lum = ([r, g, b]) => { const f = x => (x /= 255) <= .03928 ? x / 12.92 : ((x + .055) / 1.055) ** 2.4; return .2126 * f(r) + .7152 * f(g) + .0722 * f(b); };
    const ueber = (o, u) => [0, 1, 2].map(i => o[i] * o[3] + u[i] * (1 - o[3])).concat(1);
    const grund = el => { const st = []; for (let e = el; e; e = e.parentElement) { const cs = getComputedStyle(e); if (cs.backgroundImage !== 'none') return null; const c = zahl(cs.backgroundColor); if (c && c[3] > 0) { st.push(c); if (c[3] >= 1) break; } }
      let b = matchMedia('(prefers-color-scheme: dark)').matches && !st.some(c => c[3] >= 1) ? [18, 18, 18, 1] : [255, 255, 255, 1]; for (const c of st.reverse()) b = ueber(c, b); return b; };
    const out = [], seen = new Set(), w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n; (n = w.nextNode());) {
      const t = n.nodeValue.trim(), el = n.parentElement; if (!t || !el || seen.has(el)) continue; seen.add(el);
      if (/^(SCRIPT|STYLE|NOSCRIPT|OPTION)$/.test(el.tagName) || el.closest('svg, [aria-hidden=true], :disabled, [disabled]')) continue;
      const r = el.getBoundingClientRect(), cs = getComputedStyle(el); if (!r.width || !r.height || cs.visibility === 'hidden' || !el.checkVisibility({ opacityProperty: true })) continue;
      let op = 1; for (let e = el; e; e = e.parentElement) op *= +getComputedStyle(e).opacity;
      const b = grund(el), f = zahl(cs.color); if (!b || !f) continue; const v = ueber([f[0], f[1], f[2], f[3] * op], b);
      const a = lum(v), c = lum(b), k = (Math.max(a, c) + .05) / (Math.min(a, c) + .05);
      if (k < grenze) out.push(`Kontrast ${k.toFixed(1)}: „${t.slice(0, 40)}“ (${el.tagName.toLowerCase()}${el.className && typeof el.className === 'string' ? '.' + el.className.trim().split(/\s+/).join('.') : ''})`);
    }
    const d = document.documentElement; if (d.scrollWidth > d.clientWidth + 1) out.push(`Seite ${d.scrollWidth - d.clientWidth} px breiter als der Bildschirm`);
    return out;
  }, grenze);
}
