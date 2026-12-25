// probe – Testumgebung: Rundgang. Öffnet jede Seite, drückt dort jeden sichtbaren Knopf einmal und sammelt, was dabei schiefgeht.
// Neue Seiten und Knöpfe werden von selbst mitgeprüft: Links aus den besuchten Seiten kommen auf die Liste.
import { gehe, neuLaden, ruhe, sichtpruefung } from './browser.mjs';

/** alle Adressen (#/…), die von den Startseiten aus erreichbar sind; je Muster (#/p/1, #/p/2 …) höchstens `je` */
export async function adressen(p, start, je = 2) {
  const offen = [...start], da = new Set(offen), zahl = {};
  for (let i = 0; i < offen.length && i < 80; i++) {
    await gehe(p, offen[i]);
    for (const h of await p.$$eval('a[href^="#/"]', x => x.map(a => a.getAttribute('href')))) {
      const m = h.replace(/\d+/g, 'N'); if (da.has(h) || (zahl[m] = (zahl[m] || 0) + 1) > je) continue; da.add(h); offen.push(h);
    }
  }
  return offen;
}
const KNOEPFE = 'button, summary, [role=button], [role=tab], [role=radio], label.switch';
const sichtbar = (p, wo) => p.evaluate(([s, wo]) => {
  const r = document.querySelector(wo) || document.body; let i = 0; document.querySelectorAll('[data-rg]').forEach(x => x.removeAttribute('data-rg'));
  return [...r.querySelectorAll(s)].filter(b => !b.disabled && b.checkVisibility({ visibilityProperty: true, opacityProperty: true }) && b.getBoundingClientRect().width > 0).map(b => { b.dataset.rg = i++; return (b.getAttribute('aria-label') || b.innerText || b.title || b.id || b.className || '?').trim().replace(/\s+/g, ' ').slice(0, 60); });
}, [KNOEPFE, wo]);

/** Knöpfe einer Seite drücken. aus: RegExp für Knöpfe, die übersprungen werden; auf: eigene Funktion, die die Seite frisch öffnet (z. B. pathfinder). → [{ seite, knopf, was }] */
export async function druecken(p, seite, { wo = '#main', aus = /Abmelden|Demo beenden/, max = 60, sicht = false, auf } = {}) {
  const funde = []; let n0 = 0, zu = 0; const melde = (knopf, L) => { for (const was of L) funde.push({ seite, knopf, was }); };
  // zurück auf die Seite; liegt noch etwas darüber (Dialog, Vollbild, Editor), vorher neu laden
  auf ||= async neu => {
    await gehe(p, seite); if (!neu && !await p.evaluate(() => [...document.body.children].some(x => !/^(HEADER|MAIN|SCRIPT|NOSCRIPT|STYLE|FOOTER)$/.test(x.tagName) && x.id !== 'playPill' && x.checkVisibility()))) return;
    await neuLaden(p); await gehe(p, seite); await p.click('text=Tour beenden', { timeout: 300 }).catch(() => { });
  };
  const schon = new Set(p.ctx.pages()); await auf(); melde('(öffnen)', p.meldungen.splice(0)); if (sicht) melde('(ansehen)', await sichtpruefung(p));
  const namen = await sichtbar(p, wo), gesehen = {};
  for (let i = 0; i < namen.length && i < max; i++) {
    const n = namen[i], m = n.replace(/\d+/g, 'N'); if (aus.test(n) || (gesehen[m] = (gesehen[m] || 0) + 1) > 2) continue; // gleiche Knöpfe in Listen: zwei reichen
    if (i) await auf(); await sichtbar(p, wo);
    try { await p.click(`[data-rg="${i}"]`, { timeout: 2500 }); n0++; } catch (e) { zu++; await auf(true); continue; } // inzwischen verdeckt oder weg
    try { await ruhe(p, 250); } catch (e) { melde(n, ['Seite lädt nicht zu Ende']); }
    melde(n, p.meldungen.splice(0));
    if (sicht && await p.$('.dlg-bd')) melde(n + ' › Dialog', (await sichtpruefung(p)).filter(x => !funde.some(f => f.seite === seite && f.was === x)));
    for (const q of p.ctx.pages()) if (!schon.has(q)) { await q.waitForTimeout(600).catch(() => { }); melde(n + ' › neues Fenster', q.meldungen?.splice(0) || []); await q.close().catch(() => { }); }
  }
  return Object.assign(funde, { gedrueckt: n0, verdeckt: zu });
}
