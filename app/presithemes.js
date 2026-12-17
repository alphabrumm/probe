// probe – Themes für KI-Presis (Baukasten): probe legt das Aussehen beim Zeigen um die Presi, die Lehrkraft kann es jederzeit wechseln.
// Absprache mit der KI (vendor/pathfinder/core/pftext.js, presiRules): <meta name="probe-themes" content="1">, Bausteine
// .folie(.titel|.bild), .kicker, h1, h2, p, ul/ol, .tags > span, .karte(.merk), .frage, .antwort, .zwei, .bild > svg;
// Farben in Bildern nur über var(--p-papier|flaeche|tinte|grau|linie|a1|a2|a3|a4).
import { tafelFonts } from './plenum.js';

export const PRESI_THEMES = [['album', 'Stickeralbum'], ['notiz', 'Notizbuch'], ['karte', 'Schatzkarte'], ['hack', 'Hack'], ['zeitung', 'Zeitung'], ['modern', 'Modern']];
export const PRESI_TH0 = 'album';
export const thOk = k => PRESI_THEMES.some(t => t[0] === k) ? k : PRESI_TH0;
export const thName = k => (PRESI_THEMES.find(t => t[0] === thOk(k)) || [])[1];
/** Presi baut auf dem Baukasten auf (Theme wählbar)? */
export const themeable = html => /<meta[^>]+name=["']probe-themes["']/i.test(String(html || ''));

const R = 'html[data-probe-theme]';
const HAND = '"PT Hand", "Caveat", "Bradley Hand", "Segoe Print", cursive', PIX = '"PT Pixel", "Pixelify Sans", ui-monospace, monospace';
const SANS = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif', SERIF = 'Georgia, "Times New Roman", serif', MONO = 'ui-monospace, "SF Mono", Menlo, Consolas, monospace';

/* gemeinsamer Aufbau: Größen in vh, Breite begrenzt über vw (4:3) */
const BASE = `${R}, ${R} body { margin: 0; padding: 0; height: 100%; background: var(--p-papier); color: var(--p-tinte); font-family: var(--p-text); }
${R} body { overflow: hidden; }
${R} .folie { box-sizing: border-box; width: 100vw; height: 100vh; padding: 8vh 7vw; display: flex; flex-direction: column; justify-content: center; gap: 2.8vh; position: relative; overflow: hidden; background: var(--p-folie, var(--p-papier)); color: var(--p-tinte); }
${R} .folie > * { position: relative; z-index: 1; }
${R} .folie h1 { font-family: var(--p-kopf); font-size: min(9vh, 6.4vw); line-height: 1.08; margin: 0; font-weight: var(--p-kw, 800); color: var(--p-h1, var(--p-tinte)); }
${R} .folie h2 { font-family: var(--p-kopf); font-size: min(5.2vh, 4vw); line-height: 1.15; margin: 0; font-weight: var(--p-kw, 700); color: var(--p-h2, var(--p-a1)); }
${R} .folie p, ${R} .folie li { font-size: min(4vh, 3vw); line-height: 1.35; margin: 0; }
${R} .folie ul, ${R} .folie ol { margin: 0; padding-left: 1.3em; display: flex; flex-direction: column; gap: 1.6vh; }
${R} .folie li::marker { color: var(--p-a1); font-weight: 700; }
${R} .kicker { font-size: min(2.7vh, 2vw) !important; letter-spacing: .14em; text-transform: uppercase; font-weight: 700; color: var(--p-a1); }
${R} .tags { display: flex; flex-wrap: wrap; gap: 2.4vh 2.2vw; align-items: center; margin-top: 1vh; }
${R} .tags > span { font-family: var(--p-tagf, var(--p-kopf)); font-size: min(4.6vh, 3.4vw); font-weight: 700; padding: 1.3vh 2.8vh; line-height: 1.15; display: inline-block; }
${R} .karte { background: var(--p-flaeche); padding: 3vh 3.4vw; font-size: min(4vh, 3vw); line-height: 1.35; }
${R} .karte > * + * { margin-top: 1.4vh; }
${R} .karte.merk { font-weight: 700; }
${R} .frage { font-family: var(--p-kopf); font-size: min(5vh, 3.8vw) !important; font-weight: var(--p-kw, 700); color: var(--p-tinte); }
${R} .antwort { font-size: min(4vh, 3vw) !important; color: var(--p-a2); padding-left: 3vw; border-left: .6vh solid var(--p-a2); }
${R} .zwei { display: grid; grid-template-columns: 1fr 1fr; gap: 4vw; align-items: center; min-height: 0; flex: 1; }
${R} .bild { flex: 1; min-height: 0; display: flex; align-items: center; justify-content: center; }
${R} .bild > svg { width: 100%; height: 100%; max-height: 100%; display: block; overflow: visible; }
${R} .zwei .bild { height: 60vh; }
${R} .folie.bild { padding: 4vh 4vw; }
${R} .folie.titel { justify-content: center; }
${R} .karte .schritt, ${R} .tags > .schritt { will-change: opacity, transform; }`;

const T = {
  modern: { v: { papier: '#0f1b3d', flaeche: '#1b2a5c', tinte: '#f4f6ff', grau: '#a9b3d9', linie: '#33407a', a1: '#ffd23f', a2: '#4ea8ff', a3: '#ff5a5f', a4: '#5be3a1' },
    css: `--p-text: ${SANS}; --p-kopf: ${SANS}; --p-folie: radial-gradient(circle at 85% 12%, #22357a 0, transparent 45%), #0f1b3d;`,
    x: `${R} .tags > span { border: .35vh solid var(--p-a1); color: var(--p-a1); border-radius: 99px; background: color-mix(in srgb, var(--p-a1) 14%, transparent); }
${R} .karte { border-radius: 2vh; border-left: 1vh solid var(--p-a2); }
${R} .karte.merk { border-left-color: var(--p-a1); }` },
  notiz: { v: { papier: '#fffdf5', flaeche: '#ffffff', tinte: '#1a1a2e', grau: '#55556a', linie: '#1a1a2e', a1: '#c2185b', a2: '#6d3fc4', a3: '#ffd43b', a4: '#2b8a3e' },
    css: `--p-text: ${SANS}; --p-kopf: ${HAND}; --p-kw: 700; --p-folie: radial-gradient(#d9d3bf .28vh, transparent .34vh) 0 0 / 3.4vh 3.4vh, #fffdf5;`,
    x: `${R} .folie h1 { font-size: min(11vh, 7.6vw); }
${R} .folie h2 { font-size: min(6.4vh, 4.8vw); }
${R} .tags > span { font-size: min(5.4vh, 4vw); border: .35vh solid var(--p-tinte); box-shadow: .7vh .7vh 0 var(--p-tinte); color: var(--p-tinte); background: #ffe066; transform: rotate(-2deg); }
${R} .tags > span:nth-child(4n+2) { background: #ffc9de; transform: rotate(1.6deg); }
${R} .tags > span:nth-child(4n+3) { background: #c5f0d4; transform: rotate(-1deg); }
${R} .tags > span:nth-child(4n+4) { background: #cfe3ff; transform: rotate(2.2deg); }
${R} .tags > span.schritt:not(.sichtbar) { transform: translateY(.6em) rotate(0); }
${R} .karte { border: .4vh solid var(--p-tinte); box-shadow: 1vh 1vh 0 var(--p-tinte); border-radius: 1.2vh; }
${R} .karte.merk { background: #fff3bf; }
${R} .frage { font-size: min(6vh, 4.4vw) !important; }` },
  album: { v: { papier: '#fdf3e3', flaeche: '#ffffff', tinte: '#2a2340', grau: '#625a7c', linie: '#e6d6bd', a1: '#6a3fd1', a2: '#d1356b', a3: '#ffcf3f', a4: '#1f8f55' },
    css: `--p-text: ${SANS}; --p-kopf: ${HAND}; --p-kw: 700; --p-h1: #6a3fd1; --p-h2: #d1356b; --p-folie: radial-gradient(circle at 20% 30%, rgba(255,207,63,.18) 0 1.2vh, transparent 1.3vh) 0 0 / 14vh 14vh, radial-gradient(circle at 70% 75%, rgba(106,63,209,.10) 0 .9vh, transparent 1vh) 0 0 / 11vh 11vh, #fdf3e3;`,
    x: `${R} .folie::before { content: ""; position: absolute; inset: 3vh; border: .45vh dashed var(--p-linie); border-radius: 3vh; z-index: 0; pointer-events: none; }
${R} .folie.bild::before { display: none; }
${R} .folie h1 { font-size: min(11vh, 7.6vw); }
${R} .folie h2 { font-size: min(6.4vh, 4.8vw); }
${R} .tags > span { font-size: min(5.2vh, 3.9vw); color: #fff; background: var(--p-a1); border: .7vh solid #fff; border-radius: 99px; box-shadow: 0 .7vh 1.6vh rgba(42,35,64,.22); transform: rotate(-3deg); }
${R} .tags > span:nth-child(4n+2) { background: var(--p-a2); transform: rotate(2deg); }
${R} .tags > span:nth-child(4n+3) { background: var(--p-a3); color: var(--p-tinte); transform: rotate(-1.5deg); }
${R} .tags > span:nth-child(4n+4) { background: var(--p-a4); transform: rotate(3deg); }
${R} .tags > span.schritt:not(.sichtbar) { transform: scale(.6) rotate(-12deg); }
${R} .tags > span.schritt { transition: opacity .35s ease, transform .45s cubic-bezier(.3,1.6,.5,1); }
${R} .karte { border-radius: 2.6vh; box-shadow: 0 .8vh 2vh rgba(42,35,64,.14); position: relative; }
${R} .karte::before { content: ""; position: absolute; top: -1.6vh; left: 50%; width: 14vh; height: 3.4vh; transform: translateX(-50%) rotate(-2deg); background: rgba(255,207,63,.55); border-radius: .4vh; }
${R} .karte.merk { border: .5vh solid var(--p-a3); }` },
  karte: { v: { papier: '#f1e2c2', flaeche: '#fbf3df', tinte: '#3b2a1a', grau: '#6e5a44', linie: '#c8a878', a1: '#8a3b12', a2: '#2f5d50', a3: '#d9a441', a4: '#a3271f' },
    css: `--p-text: ${SANS}; --p-kopf: ${HAND}; --p-kw: 700; --p-h1: #8a3b12; --p-h2: #2f5d50; --p-folie: radial-gradient(ellipse at center, #f6ead0 0, #f1e2c2 55%, #d9bf8c 100%);`,
    x: `${R} .folie::before { content: ""; position: absolute; inset: 2.6vh; border: .5vh dashed var(--p-linie); border-radius: 1.5vh; z-index: 0; pointer-events: none; }
${R} .folie::after { content: ""; position: absolute; right: 4.5vw; bottom: 5vh; width: 12vh; height: 12vh; z-index: 0; opacity: .5; pointer-events: none;
  background: conic-gradient(from 45deg, var(--p-a1) 0 3%, transparent 3% 22%, var(--p-a1) 22% 28%, transparent 28% 47%, var(--p-a1) 47% 53%, transparent 53% 72%, var(--p-a1) 72% 78%, transparent 78% 97%, var(--p-a1) 97%); clip-path: polygon(50% 0, 58% 42%, 100% 50%, 58% 58%, 50% 100%, 42% 58%, 0 50%, 42% 42%); }
${R} .folie.bild::before, ${R} .folie.bild::after { display: none; }
${R} .folie h1 { font-size: min(11vh, 7.6vw); }
${R} .folie h2 { font-size: min(6.4vh, 4.8vw); }
${R} .tags > span { font-size: min(5.2vh, 3.9vw); color: var(--p-a1); background: var(--p-flaeche); border: .4vh dashed var(--p-a1); border-radius: 1.2vh; }
${R} .tags > span::before { content: "✕ "; color: var(--p-a4); }
${R} .karte { border: .45vh solid var(--p-linie); border-radius: 1vh; box-shadow: 0 .6vh 1.4vh rgba(59,42,26,.18); position: relative; padding-right: 9vh; }
${R} .karte::after { content: ""; position: absolute; top: -2vh; right: -2vh; width: 7vh; height: 7vh; border-radius: 50%; background: radial-gradient(circle at 35% 35%, #c9483c, #8f1e17); box-shadow: 0 .4vh .8vh rgba(0,0,0,.25); }
${R} .antwort { border-left-style: dashed; }` },
  hack: { v: { papier: '#05080a', flaeche: '#0b1410', tinte: '#d7ffe0', grau: '#6f9a7c', linie: '#1d4a2a', a1: '#39ff14', a2: '#00e5ff', a3: '#ff3df2', a4: '#ffe600' },
    css: `--p-text: ${MONO}; --p-kopf: ${PIX}; --p-tagf: ${MONO}; --p-kw: 600; --p-h1: #39ff14; --p-h2: #00e5ff; --p-folie: linear-gradient(rgba(57,255,20,.07) 1px, transparent 1px) 0 0 / 4vh 4vh, linear-gradient(90deg, rgba(57,255,20,.07) 1px, transparent 1px) 0 0 / 4vh 4vh, #05080a;`,
    x: `${R} .folie::after { content: ""; position: absolute; inset: 0; background: repeating-linear-gradient(0deg, rgba(0,0,0,.22) 0 2px, transparent 2px 4px); pointer-events: none; z-index: 2; }
${R} .folie h1 { text-shadow: 0 0 2.4vh color-mix(in srgb, var(--p-a1) 60%, transparent); }
${R} .kicker::before { content: "> "; }
${R} .tags > span { color: var(--p-a2); border: .3vh solid var(--p-a2); background: color-mix(in srgb, var(--p-a2) 8%, transparent); box-shadow: 0 0 1.6vh color-mix(in srgb, var(--p-a2) 35%, transparent); }
${R} .tags > span::before { content: "[ "; color: var(--p-a1); } ${R} .tags > span::after { content: " ]"; color: var(--p-a1); }
${R} .karte { border: .3vh solid var(--p-a1); box-shadow: 0 0 2.2vh color-mix(in srgb, var(--p-a1) 30%, transparent); }
${R} .karte.merk { border-color: var(--p-a3); box-shadow: 0 0 2.2vh color-mix(in srgb, var(--p-a3) 35%, transparent); }
${R} .antwort { color: var(--p-a4); border-left-color: var(--p-a4); }` },
  zeitung: { v: { papier: '#f3efe4', flaeche: '#fbf9f2', tinte: '#1b1a17', grau: '#55524a', linie: '#1b1a17', a1: '#9b1c1c', a2: '#3d5a80', a3: '#c9a227', a4: '#2f6b3a' },
    css: `--p-text: ${SERIF}; --p-kopf: ${SERIF}; --p-tagf: ${SERIF}; --p-kw: 900; --p-h2: #1b1a17;`,
    x: `${R} .folie h1 { border-top: 1.1vh double var(--p-tinte); border-bottom: .3vh solid var(--p-tinte); padding: 1.6vh 0; letter-spacing: -.01em; }
${R} .folie.titel h1 { text-align: center; }
${R} .folie.titel .kicker, ${R} .folie.titel h2 { text-align: center; }
${R} .folie.titel .tags { justify-content: center; }
${R} .folie h2 { font-style: italic; font-weight: 400; }
${R} .kicker { font-variant: small-caps; text-transform: none !important; letter-spacing: .2em; }
${R} .tags > span { font-weight: 400; font-style: italic; border: .25vh solid var(--p-tinte); padding: 1vh 2.4vh; background: var(--p-flaeche); }
${R} .karte { background: transparent; border-top: .5vh solid var(--p-tinte); border-bottom: .2vh solid var(--p-tinte); padding-left: 0; padding-right: 0; }
${R} .karte.merk { font-style: italic; font-weight: 400; }
${R} .karte.merk:first-of-type::first-letter { font-size: 2.2em; float: left; line-height: .9; margin: .05em .12em 0 0; color: var(--p-a1); font-style: normal; font-weight: 900; }
${R} .antwort { border-left-width: .3vh; color: var(--p-tinte); font-style: italic; }` },
};

/** Farben und Hintergrund eines Themes als CSS-Variablen (für Folien, die probe selbst neben der Presi zeigt) */
export const themeVars = k => { const t = T[thOk(k)]; return Object.entries(t.v).map(([a, b]) => `--p-${a}: ${b};`).join(' ') + ' ' + t.css; };
/** Stylesheet eines Themes (fonts: data-URLs aus tafelFonts) */
export function themeCss(k, F = {}) {
  const t = T[thOk(k)], v = Object.entries(t.v).map(([a, b]) => `--p-${a}: ${b};`).join(' ');
  const ff = (F.hand ? `@font-face { font-family: "PT Hand"; src: url(${F.hand}) format("truetype"); font-weight: 400 700; size-adjust: 118%; }\n` : '')
    + (F.pixel && k === 'hack' ? `@font-face { font-family: "PT Pixel"; src: url(${F.pixel}) format("truetype"); font-weight: 400 700; }\n` : '');
  return `${ff}${R} { ${v} ${t.css} color-scheme: ${k === 'hack' || k === 'modern' ? 'dark' : 'light'}; }\n${BASE}\n${t.x}`;
}
/** Theme in die Presi setzen (am Ende von <head>, damit es vor eigenen Regeln der KI gilt) */
export async function withTheme(html, k) {
  if (!themeable(html)) return html;
  const F = ['album', 'notiz', 'karte', 'hack'].includes(thOk(k)) ? await tafelFonts().catch(() => ({})) : {};
  const st = `<style id="probe-theme">${themeCss(k, F)}</style>`;
  let h = /<html[^>]*>/i.test(html) ? html.replace(/<html([^>]*)>/i, (m, a) => `<html${a.replace(/\sdata-probe-theme=["'][^"']*["']/i, '')} data-probe-theme="${thOk(k)}">`) : `<html data-probe-theme="${thOk(k)}">${html}`;
  return /<\/head>/i.test(h) ? h.replace(/<\/head>/i, st + '</head>') : h.replace(/<body/i, st + '<body');
}
