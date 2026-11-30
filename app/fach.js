// probe – Standardfarben der Fächer (Vorgabe der Schule) für Fach-Labels, z. B. bei SOL-Aufträgen.
// [Hintergrund, Schrift, Rand links (oder '')]; unbekannte Fächer bekommen ein neutrales Grau.
const F = [
  [/deutsch/i, '#e8392b', '#fff'], [/englisch/i, '#5cb85c', '#fff'], [/latein/i, '#cfe2f3', '#fff'], [/franz/i, '#5b9bd5', '#fff'],
  [/musik/i, '#eef1f4', '#1d2433'], [/kunst/i, '#ffffff', '#1d2433'], [/spanisch/i, '#e9c53c', '#1d2433', '#2b2b2b'], [/mathe/i, '#1f2a8c', '#fff'],
  [/relig|ethik/i, '#8e44ad', '#fff'], [/physik/i, '#e07b39', '#fff'], [/informatik/i, '#f2cfcf', '#2b3a4a'], [/bio/i, '#e63be0', '#fff'],
  [/geschichte/i, '#9aa5a8', '#fff'], [/sport/i, '#b03a2e', '#fff'], [/chemie/i, '#eef1f4', '#1d2433'], [/geo/i, '#bbc94a', '#1d2433'],
];
export function fachColor(name) { const f = F.find(([re]) => re.test(String(name || ''))); return f ? { bg: f[1], fg: f[2], bar: f[3] || '' } : { bg: '#e6e8ee', fg: '#2b3a4a', bar: '' }; }
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
/** Fach-Label als HTML */
export function fachTag(name) {
  if (!name) return ''; const c = fachColor(name);
  return `<span class="fach-tag" style="background:${c.bg};color:${c.fg};${c.bar ? `border-left:4px solid ${c.bar};` : ''}${c.bg === '#ffffff' ? 'box-shadow:inset 0 0 0 1px #d5d9e2;' : ''}">${esc(name)}</span>`;
}
