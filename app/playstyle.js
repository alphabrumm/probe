// PathFinder Play – „Style Me“: Kinder gestalten den Player selbst (Startseite, Mein Lernplan, Kacheln, Kopfleiste, Fenster).
// Lernpfade und Challenges behalten immer das Design der Lehrkraft. Die KI liefert nur einen kleinen Steckbrief (JSON mit festen Feldern),
// kein CSS: jeder Wert wird geprüft, unbekannte Werte werden ignoriert, zu schwacher Kontrast wird korrigiert. Gespeichert nur auf dem iPad.
const HEX = /^#[0-9a-f]{6}$/i;
const FONTS = {
  klar: '"Atkinson Hyperlegible", system-ui, sans-serif', rund: 'ui-rounded, "SF Pro Rounded", "Arial Rounded MT Bold", system-ui, sans-serif',
  serif: 'Georgia, "Times New Roman", serif', kreide: '"Chalkboard SE", "Comic Sans MS", "Comic Neue", cursive', marker: '"Marker Felt", "Comic Sans MS", cursive',
  schreibmaschine: '"American Typewriter", "Courier New", monospace', modern: '"Avenir Next", Avenir, "Segoe UI", system-ui, sans-serif',
};
const CORNERS = { rund: 20, weich: 10, kantig: 0 };
const PATTERNS = {
  keins: () => 'none',
  punkte: () => 'radial-gradient(var(--ps-pat) 1.6px, transparent 1.8px) 0 0 / 18px 18px',
  streifen: () => 'repeating-linear-gradient(45deg, var(--ps-pat) 0 6px, transparent 6px 20px)',
  karos: () => 'linear-gradient(var(--ps-pat) 1px, transparent 1px) 0 0 / 22px 22px, linear-gradient(90deg, var(--ps-pat) 1px, transparent 1px) 0 0 / 22px 22px',
  wellen: () => 'radial-gradient(circle at 50% 0, transparent 9px, var(--ps-pat) 10px, var(--ps-pat) 11px, transparent 12px) 0 0 / 24px 14px',
  sterne: () => 'radial-gradient(var(--ps-pat) 1.2px, transparent 1.6px) 0 0 / 31px 37px, radial-gradient(var(--ps-pat) 1.8px, transparent 2.2px) 11px 17px / 53px 41px',
};
/** fertige Vorschläge – bewusst bunt und ein bisschen verrückt */
export const PRESETS = [
  { name: 'Lava-Vulkan', hintergrund: '#1b0b0b', karte: '#2a1210', text: '#ffe9d6', akzent: '#ff5a1f', ecken: 'weich', schrift: 'marker', muster: 'streifen' },
  { name: 'Bonbon-Laden', hintergrund: '#ffe4f1', karte: '#ffffff', text: '#5a1748', akzent: '#ff4fa3', ecken: 'rund', schrift: 'rund', muster: 'punkte' },
  { name: 'Weltraum', hintergrund: '#070b24', karte: '#121a44', text: '#e8f0ff', akzent: '#38f2ff', ecken: 'rund', schrift: 'modern', muster: 'sterne' },
  { name: 'Dschungel', hintergrund: '#0f3d24', karte: '#f4f9e9', text: '#183b22', akzent: '#5aa91f', ecken: 'weich', schrift: 'kreide', muster: 'wellen' },
  { name: 'Retro-Konsole', hintergrund: '#000000', karte: '#0b130b', text: '#39ff6a', akzent: '#39ff6a', ecken: 'kantig', schrift: 'schreibmaschine', muster: 'karos' },
  { name: 'Zitronenbrause', hintergrund: '#fff7a8', karte: '#ffffff', text: '#2e2a00', akzent: '#00a396', ecken: 'rund', schrift: 'rund', muster: 'punkte' },
  { name: 'Unterwasser', hintergrund: '#0a4f74', karte: '#e6f7ff', text: '#08324a', akzent: '#ffb703', ecken: 'rund', schrift: 'klar', muster: 'wellen' },
  { name: 'Comic-Heft', hintergrund: '#ffd60a', karte: '#ffffff', text: '#111111', akzent: '#e63946', ecken: 'kantig', schrift: 'kreide', muster: 'punkte' },
];

/* ---------- Farben ---------- */
const rgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
const hex = a => '#' + a.map(x => Math.max(0, Math.min(255, Math.round(x))).toString(16).padStart(2, '0')).join('');
const mix = (a, b, t) => { const x = rgb(a), y = rgb(b); return hex(x.map((v, i) => v + (y[i] - v) * t)); };
const lum = h => { const c = rgb(h).map(v => { v /= 255; return v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }); return .2126 * c[0] + .7152 * c[1] + .0722 * c[2]; };
export const contrast = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + .05) / (Math.min(x, y) + .05); };
const best = bg => contrast('#000000', bg) >= contrast('#ffffff', bg) ? '#111111' : '#ffffff';
const readable = (fg, bg, min = 4.5) => contrast(fg, bg) >= min ? fg : best(bg);

/* ---------- Hintergrundbild: SVG der KI (nur Formen) oder eigenes Bild (auf dem iPad verkleinert) ---------- */
const SVG_TAGS = new Set(['svg', 'g', 'defs', 'path', 'rect', 'circle', 'ellipse', 'line', 'polyline', 'polygon', 'lineargradient', 'radialgradient', 'stop', 'clippath', 'mask', 'pattern', 'title', 'desc', 'text', 'tspan']);
const SVG_ATTR = new Set(['d', 'x', 'y', 'x1', 'y1', 'x2', 'y2', 'cx', 'cy', 'r', 'rx', 'ry', 'fx', 'fy', 'width', 'height', 'points', 'fill', 'stroke', 'stroke-width', 'stroke-linecap', 'stroke-linejoin',
  'stroke-dasharray', 'stroke-opacity', 'fill-opacity', 'fill-rule', 'opacity', 'transform', 'viewbox', 'preserveaspectratio', 'offset', 'stop-color', 'stop-opacity', 'gradientunits', 'gradienttransform',
  'spreadmethod', 'id', 'clip-path', 'clippathunits', 'mask', 'patternunits', 'patterntransform', 'font-size', 'font-weight', 'text-anchor', 'dominant-baseline', 'letter-spacing', 'xmlns']);
const SVG_MAX = 60000;
/** SVG-Text prüfen: nur Zeichen-Elemente und -Attribute, Verweise nur innerhalb des Bildes; sonst null */
export function cleanSvg(src) {
  const m = String(src || '').match(/<svg[\s\S]*<\/svg>/i); if (!m || m[0].length > SVG_MAX) return null;
  let doc; try { doc = new DOMParser().parseFromString(m[0], 'image/svg+xml'); } catch (e) { return null; }
  const root = doc.documentElement; if (!root || root.nodeName.toLowerCase() !== 'svg' || doc.querySelector('parsererror')) return null;
  let n = 0; const ok = v => !/javascript:|data:|https?:|\/\/|expression|@import/i.test(v) && (!/url\(/i.test(v) || /^\s*url\(#[\w-]+\)\s*$/i.test(v));
  const walk = el => { for (const c of [...el.children]) { if (!SVG_TAGS.has(c.nodeName.toLowerCase()) || ++n > 1500) { c.remove(); continue; }
    for (const a of [...c.attributes]) if (!SVG_ATTR.has(a.name.toLowerCase()) || !ok(a.value)) c.removeAttribute(a.name); walk(c); } };
  for (const a of [...root.attributes]) if (!SVG_ATTR.has(a.name.toLowerCase()) || !ok(a.value)) root.removeAttribute(a.name);
  walk(root); if (!n) return null;
  root.setAttribute('xmlns', 'http://www.w3.org/2000/svg'); if (!root.getAttribute('preserveAspectRatio')) root.setAttribute('preserveAspectRatio', 'xMidYMid slice');
  if (!root.getAttribute('viewBox')) { const w = parseFloat(root.getAttribute('width')) || 1200, h = parseFloat(root.getAttribute('height')) || 800; root.setAttribute('viewBox', `0 0 ${w} ${h}`); }
  root.removeAttribute('width'); root.removeAttribute('height');
  const out = new XMLSerializer().serializeToString(root); return out.length <= SVG_MAX ? out : null;
}
/** eigenes Bild: auf höchstens 1600 px verkleinern, als JPEG (bleibt nur auf dem iPad) */
export async function shrinkImage(file) {
  if (!/^image\//.test(file.type || '')) throw new Error('Das ist kein Bild.');
  const url = URL.createObjectURL(file);
  try { const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('Das Bild lässt sich nicht öffnen.')); i.src = url; });
    const k = Math.min(1, 1600 / Math.max(img.naturalWidth, img.naturalHeight)), c = document.createElement('canvas');
    c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k); c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', .82); } finally { URL.revokeObjectURL(url); }
}
/** Steckbrief prüfen: nur bekannte Felder und Werte; gibt ein sauberes Thema oder null */
export function clean(x) {
  if (!x || typeof x !== 'object') return null;
  const c = k => typeof x[k] === 'string' && HEX.test(x[k].trim()) ? x[k].trim().toLowerCase() : null;
  const bg = c('hintergrund'), card = c('karte'); if (!bg || !card) return null;
  const pick = (k, set, def) => typeof x[k] === 'string' && set[x[k].trim().toLowerCase()] !== undefined ? x[k].trim().toLowerCase() : def;
  return { name: String(x.name || 'Mein Style').replace(/[<>]/g, '').slice(0, 40), hintergrund: bg, karte: card, text: c('text') || best(card), akzent: c('akzent') || best(card),
    ecken: pick('ecken', CORNERS, 'weich'), schrift: pick('schrift', FONTS, 'klar'), muster: pick('muster', PATTERNS, 'keins'),
    bild: typeof x.bild === 'string' ? cleanSvg(x.bild) : null, dim: Math.max(-.7, Math.min(.7, +x.dim || 0)) };
}
/** JSON aus der KI-Antwort holen (auch mit ```json … ``` und Text drumherum) */
/** typografische Anführungszeichen (manche KIs schreiben „…“ statt "…") und Kommas vor } zu gültigem JSON machen */
const fixJson = j => j.replace(/[„“”″«»]/g, '"').replace(/[‚‘’]/g, "'").replace(/,\s*([}\]])/g, '$1');
export function parse(text) {
  const all = String(text || ''), svg = all.match(/<svg[\s\S]*?<\/svg>/i)?.[0] || null; // SVG darf als eigener Block nach dem JSON kommen
  const s = svg && !/"bild"\s*:\s*"\s*<svg/i.test(all) ? all.replace(svg, '') : all, i = s.indexOf('{'), j = s.lastIndexOf('}'); if (i < 0 || j <= i) return null;
  let x; try { x = JSON.parse(s.slice(i, j + 1)); } catch (e) { try { x = JSON.parse(fixJson(s.slice(i, j + 1))); } catch (e2) { return null; } }
  if (svg && typeof x.bild !== 'string') x.bild = svg; return clean(x);
}
/** Standard-Farben, wenn nur ein Bild gewählt wird */
export const BASE = { name: 'Mein Bild', hintergrund: '#1d2a5c', karte: '#ffffff', text: '#18203a', akzent: '#2b46b5', ecken: 'rund', schrift: 'klar', muster: 'keins' };
/** Thema anwenden (null = Standard) */
export function apply(t, img = null) {
  const r = document.documentElement;
  if (!t) { r.classList.remove('ps-on'); for (const k of [...r.style]) if (k.startsWith('--ps-')) r.style.removeProperty(k); return; }
  const text = readable(t.text, t.karte), acc = t.akzent, onAcc = best(acc), head = readable(t.text, t.hintergrund);
  const v = { bg: t.hintergrund, card: t.karte, text, head, muted: readable(mix(text, t.karte, .32), t.karte, 3), line: mix(text, t.karte, .82), col: mix(t.hintergrund, t.karte, .55),
    acc, onacc: onAcc, soft: mix(acc, t.karte, .82), onsoft: readable(mix(acc, text, .35), mix(acc, t.karte, .82)), pat: mix(acc, t.hintergrund, .72), r: CORNERS[t.ecken] + 'px', font: FONTS[t.schrift], bgimg: PATTERNS[t.muster]() };
  const pic = img || (t.bild ? 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(t.bild) : null);
  if (pic) { const d = t.dim || 0, a = Math.abs(d).toFixed(2), ov = d < 0 ? `rgba(0,0,0,${a})` : `rgba(255,255,255,${a})`;
    v.bgimg = `linear-gradient(${ov}, ${ov}), url("${pic.replace(/"/g, '%22')}") center / cover no-repeat`; }
  for (const [k, val] of Object.entries(v)) r.style.setProperty('--ps-' + k, val);
  r.classList.add('ps-on');
}

/* ---------- KI-Prompt ---------- */
export function prompt(wish) {
  return `Du bist Designer:in für die Lern-App „PathFinder Play“ (eine Schul-App auf dem iPad). Erstelle ein Farb-Thema nach diesem Wunsch eines Kindes:

„${String(wish || '').trim() || 'Überrasch mich mit etwas Buntem!'}“

Antworte mit GENAU EINEM einzigen Codeblock (ohne Erklärung davor oder danach). Darin steht zuerst das JSON und direkt darunter, im selben Codeblock, das SVG-Hintergrundbild – so kann das Kind alles mit einem Mal kopieren:

\`\`\`
{
  "name": "kurzer, lustiger Name für das Thema",
  "hintergrund": "#rrggbb",
  "karte": "#rrggbb",
  "text": "#rrggbb",
  "akzent": "#rrggbb",
  "ecken": "rund | weich | kantig",
  "schrift": "klar | rund | serif | kreide | marker | schreibmaschine | modern",
  "muster": "keins | punkte | streifen | karos | wellen | sterne"
}
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 800"> … </svg>
\`\`\`

Regeln:
- Nur EIN Codeblock, JSON und SVG zusammen darin. Im JSON nur gerade Anführungszeichen (") – keine typografischen wie „ “.
- Alle Farben als #rrggbb (sechsstellig).
- „hintergrund“ ist die große Fläche hinter allem, „karte“ die Fläche der Kästen mit Text, „akzent“ die Farbe der Knöpfe.
- „text“ muss auf „karte“ sehr gut lesbar sein (Kontrast mindestens 4,5 : 1).
- Bei „ecken“, „schrift“ und „muster“ genau EINEN der angegebenen Werte wählen.
- Das SVG ist ein Hintergrundbild passend zum Wunsch (z. B. eine Landschaft, Tiere, Weltraum, Muster), gezeichnet NUR aus Formen: path, rect, circle, ellipse, polygon, line, Farbverläufe (linearGradient, radialGradient). Keine Bilder, keine Links, keine Schriften, kein Text, keine Skripte, kein style-Attribut. Querformat mit viewBox="0 0 1200 800", höchstens etwa 300 Formen. Eher ruhige, nicht zu grelle Farben, weil Text darüber liegt.`;
}
