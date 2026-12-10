// probe – fremde Adressen in einer Prüfung finden (Schülerfassung). (Nicht zu verwechseln mit fremd.js: fremde HTML-Lernpfade im Unterricht.)
// Im Prüfungsmodus gibt das MDM nur die Domain von probe frei: Was von woanders lädt (App, Bild, Video, eingebettete Seite) oder per Link
// woanders hinführt, sieht das Kind als Sperrseite – und das iPad meldet dabei „Fokus verlassen“. probe warnt deshalb beim „Fertig“ im
// Editor und in der Prüfungsvorbereitung. Nur eine Warnung: Die Prüfung lässt sich trotzdem starten.

const ATTR = /\b(src|href|poster|data|action|srcset)\s*=\s*["']?\s*((?:https?:)?\/\/[^"'\s>,]+)/gi;
const CSSURL = /url\(\s*["']?((?:https?:)?\/\/[^"')\s]+)/gi;
const KEYS = /^(url|src|img|image|bild|heroImg|video|href|link|poster|embed)$/i;
const LINKKEY = /^(href|link)$/i;
const APPURL = /<meta\s+name=["']probe-app-url["']\s+content=["']([^"']+)["']/i;
import { ic } from './icons.js';
const plain = s => String(s || '').replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();

function hostOf(u, base) { try { const x = new URL(u, base); return /^https?:$/.test(x.protocol) ? x.host : ''; } catch (e) { return ''; } }

/** alle Zeichenketten eines Werts (mit dem Namen ihres Felds) */
function walk(v, key, out, depth = 0) {
  if (depth > 12 || v == null) return;
  if (typeof v === 'string') { out.push([key, v]); return; }
  if (Array.isArray(v)) { for (const x of v) walk(x, key, out, depth + 1); return; }
  if (typeof v === 'object') for (const [k, x] of Object.entries(v)) walk(x, k, out, depth + 1);
}

/** Fundstellen in einem Teil der Prüfung: [{ host, url, kind: 'lädt' | 'Link' }] */
function scan(v, base) {
  const strs = []; walk(v, '', strs); const found = [];
  const add = (url, kind) => { const host = hostOf(url, base); if (host && host !== new URL(base).host) found.push({ host, url, kind }); };
  for (const [k, s] of strs) {
    if (KEYS.test(k) && /^(https?:)?\/\//i.test(s.trim())) add(s.trim(), LINKKEY.test(k) ? 'Link' : 'lädt');
    if (s.length < 8 || !/\/\//.test(s)) continue;
    for (const m of s.matchAll(ATTR)) add(m[2], m[1].toLowerCase() === 'href' || m[1].toLowerCase() === 'action' ? 'Link' : 'lädt');
    for (const m of s.matchAll(CSSURL)) add(m[1], 'lädt');
  }
  return found;
}

/** Fremde Adressen der Schülerfassung: [{ where, host, url, kind, app }] – app: Kennung der App bei App-Aufgaben */
export function foreignRefs(doc, base = location.href) {
  if (!doc) return [];
  const out = [], seen = new Set();
  const push = (where, f, app = '') => { const k = `${where}|${f.host}|${f.kind}`; if (seen.has(k)) return; seen.add(k); out.push({ where, ...f, app }); };
  const appUrl = id => { const h = doc.papps?.[id]?.html; const m = h && String(h).slice(0, 1500).match(APPURL); return m ? m[1].replace(/&amp;/g, '&') : ''; };
  // Kopf, Gestaltung, Einleitung … (alles außer Aufgaben und Apps)
  const { stations, papps, apps, ...rest } = doc;
  for (const f of scan(rest, base)) push('Kopf bzw. Gestaltung der Prüfung', f);
  let n = 0;
  (stations || []).forEach((s, si) => (s.blocks || []).forEach(b => {
    const isTask = b.type && !['text', 'info', 'pfadi', 'heading', 'divider'].includes(b.type); if (isTask) n++;
    const t = plain(b.title) || (isTask ? `Aufgabe ${n}` : 'Text');
    const where = `${plain(s.title) || `Teil ${si + 1}`} · ${t}`;
    if (b.type === 'apptask' && b.app) { const u = appUrl(b.app), host = u && hostOf(u, base);
      if (host && host !== new URL(base).host) push(where, { host, url: u, kind: 'App' }, String(b.app)); }
    for (const f of scan(b, base)) push(where, f);
  }));
  return out;
}

/** Hinweis zum Beheben – je nach Art der Fundstelle */
function fix(f, LOCAL = []) {
  if (f.kind === 'App') return LOCAL.includes(f.app) ? 'Im Editor einmal „Fertig“ tippen – dann lädt die App aus probe.' : 'Diese App gibt es noch nicht als Kopie in probe: vorher auf einem Schüler-iPad im Prüfungsmodus testen oder die Domain im MDM freigeben.';
  if (f.kind === 'Link') return 'Link entfernen oder als reinen Text stehen lassen – im Prüfungsmodus ist die Seite gesperrt.';
  return 'Bild bzw. Medium direkt in die Prüfung hochladen statt verlinken (oder die Domain im MDM freigeben).';
}

/** Warnkarte (leer, wenn nichts gefunden) */
export function foreignHtml(list, esc, LOCAL = []) {
  if (!list?.length) return '';
  const hosts = [...new Set(list.map(f => f.host))];
  return `<section class="card fremd-card" role="alert"><h2>${ic('warn')} Fremde Adressen in dieser Prüfung</h2>
    <p>Im Prüfungsmodus gibt das MDM nur probe frei. Diese Inhalte kommen von ${hosts.map(h => `<b>${esc(h)}</b>`).join(', ')} – das Kind sieht dort
    eine Sperrseite, und im Dashboard erscheint fälschlich „Fokus verlassen“.</p>
    <ul class="fremd-list">${list.map(f => `<li><b>${esc(f.where)}</b> · ${f.kind === 'App' ? `App lädt von ${esc(f.host)}` : f.kind === 'Link' ? `Link zu ${esc(f.host)}` : `lädt von ${esc(f.host)}`}
      <span class="help">${esc(fix(f, LOCAL))}</span></li>`).join('')}</ul>
    <p class="help">Nur ein Hinweis – starten lässt sich die Prüfung trotzdem.</p></section>`;
}
