// probe · Vorgaben für Lernzeiten (je Kurs, „Erweiterte Einstellungen“) und die Schalter einer einzelnen Lernzeit.
// Nur Zahlen und Schalter, kein Personenbezug: d = Dauer, s = Eigenarbeit (null = Regel), sm = Eigenarbeit allein ('still') oder im Team ('team'),
// tm = Teams (null = nach Jahrgangsstufe), tg = Teamgröße, pp = Pflichtpause nach pa Minuten Arbeit für pl Minuten.
// Der Kurs gibt vor; beim Vorbereiten einer Lernzeit sind die Werte eingetragen und gelten geändert nur für diese Lernzeit.
const $ = (s, r = document) => r.querySelector(s);

export const DAUER = [45, 60, 90];
/** Eigenarbeit: ab 60 Minuten Lernzeit 20 Minuten, sonst 10 */
export const stillFor = d => d >= 60 ? 20 : 10;
export const jgOf = name => { const n = +(String(name || '').match(/\d{1,2}/) || [])[0]; return n >= 5 && n <= 13 ? n : 0; };
/** Teams standardmäßig ab Jahrgangsstufe 8 (und in Oberstufenkursen) */
export const teamsDefault = c => !!c?.oberstufe || jgOf(c?.name) >= 8;
const int = (v, lo, hi, d) => { const n = Math.round(+v); return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : d; };

/** Vorgabe des Kurses, vollständig aufgelöst (c: { name, oberstufe, lz_cfg }). sAuto/tmAuto: Wert folgt der Regel */
export function kcfg(c) {
  const x = c?.lz_cfg && c.lz_cfg.v === 2 ? c.lz_cfg : {}, old = c?.lz_cfg && c.lz_cfg.v !== 2 ? c.lz_cfg : null; // alt: nur zuletzt benutzte Dauer
  const d = int(x.d ?? old?.d, 10, 240, 45), sAuto = x.s == null, tmAuto = x.tm == null;
  return { d, s: sAuto ? stillFor(d) : int(x.s, 0, d, stillFor(d)), sAuto, sm: x.sm === 'team' ? 'team' : 'still', tm: tmAuto ? teamsDefault(c) : !!x.tm, tmAuto,
    tg: int(x.tg, 2, 8, 2), pp: !!x.pp, pa: int(x.pa, 5, 120, 30), pl: int(x.pl, 1, 15, 2) };
}
/** Pflichtpause: Felder zeigen (false blendet sie überall aus). Gilt nur in Lernzeiten – nie in Prüfungen. */
export const PAUSE_READY = true;
/** „Mit wem klappt es nicht?“: ab Jgst. 8 (bzw. Oberstufe) und nur in Kursen, die in Teams arbeiten */
export const wishOn = c => teamsDefault(c) && !!kcfg(c).tm;
/** eine Zeile: was gilt (für die zugeklappten Einstellungen) */
export function kcfgLine(k) {
  return [`Lernzeit ${k.d} Min.`, k.s ? `Eigenarbeit ${k.s} Min. ${k.sm === 'team' ? 'im Team' : 'allein'}` : 'ohne Eigenarbeit', k.tm ? (k.tg === 2 ? 'Teams zu zweit' : `Teams zu ${k.tg}`) : 'keine Teams',
    ...(PAUSE_READY ? [k.pp ? `Pflichtpause nach ${k.pa} Min. (${k.pl} Min.)` : 'keine Pflichtpause'] : [])].join(' · ');
}
const dOpt = (d, sel) => [...new Set([...DAUER, sel])].sort((a, b) => a - b).map(v => `<option value="${v}"${v === sel ? ' selected' : ''}>${v === 45 ? 'Einzelstunde · 45 min' : v === 90 ? 'Doppelstunde · 90 min' : v + ' min'}</option>`).join('');
const num = (id, v, lo, hi, step = 1) => `<span class="lz-min"><input type="number" id="${id}" min="${lo}" max="${hi}" step="${step}" value="${v}" inputmode="numeric"> min</span>`;

/** Felder (drei Gruppen). k = kcfg(…) bzw. die Werte einer Lernzeit; kurs: Vorgabe des Kurses (mit Dauer), sonst für eine Lernzeit (Dauer steht woanders) */
export function kcfgFields(k, { kurs = false, dauer = true, pause = PAUSE_READY, wish = false } = {}) {
  return `<div class="kc">
    <div class="kc-g"><div class="kc-h">Lernzeit</div>
      <div class="lz-fs">${dauer ? `<label class="f">Dauer<select id="lzD">${dOpt(k.d, k.d)}</select></label>` : ''}
        <label class="f">Eigenarbeit ohne Rückfragen${num('lzS', k.s, 0, 60, 5)}</label></div>
      <div class="kc-seg" role="radiogroup" aria-label="Eigenarbeit"><label><input type="radio" name="kcSm" value="still"${k.sm !== 'team' ? ' checked' : ''}><span><b>allein</b><small>Stillarbeit – das Team kommt danach</small></span></label>
        <label><input type="radio" name="kcSm" value="team"${k.sm === 'team' ? ' checked' : ''}><span><b>im Team</b><small>von Anfang an zusammen</small></span></label></div></div>
    <div class="kc-g"><div class="kc-h">Teams</div>
      <label class="pref"><input type="checkbox" id="kcTm"${k.tm ? ' checked' : ''}><span><b>In Teams arbeiten</b><small>probe lost die Teams für jede Lernzeit neu aus – nicht immer dieselben, Separationen werden beachtet</small></span></label>
      <label class="f kc-in" id="kcTgF">Teamgröße<span class="lz-min"><input type="number" id="kcTg" min="2" max="8" step="1" value="${k.tg}" inputmode="numeric"> Kinder</span><span class="help" id="kcTgH"></span></label>
      ${wish ? '<p class="help kc-in" id="kcWi" style="margin:8px 0 0">Ab Jahrgangsstufe 8 können die Kinder in pathfinder unter „Mit wem klappt es nicht?“ einzelne Mitschüler:innen nennen. Das siehst nur du (Kurs › Mehr › Separationen), und es gilt erst, wenn du den Wunsch annimmst.</p>' : ''}</div>
    ${pause ? `<div class="kc-g"><div class="kc-h">Pflichtpause</div>
      <label class="pref"><input type="checkbox" id="kcPp"${k.pp ? ' checked' : ''}><span><b>Pause nach längerer Arbeit</b><small>pathfinder erinnert an die Pause; wer sie nicht in 5 Minuten beginnt, wird für die Pause gesperrt. Wer ohnehin so lange nichts getan hat, hatte sie schon. Nie in Prüfungen.</small></span></label>
      <div class="lz-fs kc-in" id="kcPpF"><label class="f">Arbeit bis zur Pause${num('kcPa', k.pa, 5, 120, 5)}</label><label class="f">Länge der Pause${num('kcPl', k.pl, 1, 15, 1)}</label></div></div>` : ''}
    ${kurs ? '<p class="help">Das sind die Vorgaben für neue Lernzeiten in diesem Kurs. Beim Vorbereiten einer Lernzeit kannst du sie für diese eine Stunde ändern.</p>' : ''}</div>`;
}
/** verdrahten: Dauer → Vorschlag für die Eigenarbeit (solange nicht von Hand geändert), Felder ein-/ausblenden. Liefert { own() } */
export function kcfgWire(el, k) {
  const D = $('#lzD', el), S = $('#lzS', el); let own = k ? !k.sAuto : false;
  S?.addEventListener('input', () => { own = true; });
  D?.addEventListener('change', () => { if (!own && S) S.value = stillFor(+D.value); });
  const upd = () => { const tm = $('#kcTm', el), pp = $('#kcPp', el); if (tm) { $('#kcTgF', el).hidden = !tm.checked; if ($('#kcWi', el)) $('#kcWi', el).hidden = !tm.checked; const g = int($('#kcTg', el).value, 2, 8, 2);
      $('#kcTgH', el).textContent = g === 2 ? 'Geht es nicht auf, gibt es ein Dreierteam.' : `Geht es nicht auf, gibt es einzelne Teams zu ${g - 1}.`; }
    if (pp) $('#kcPpF', el).hidden = !pp.checked; };
  el.addEventListener('change', upd); el.addEventListener('input', upd); upd();
  return { own: () => own };
}
/** gelesene Werte. kurs: für classes.lz_cfg (s null = Regel, tm null = nach Jahrgangsstufe, solange unverändert) */
export function kcfgRead(el, { kurs = false, k0 = null, own = null, c = null } = {}) {
  const d = int($('#lzD', el)?.value ?? k0?.d, 10, 240, 45), s = int($('#lzS', el)?.value, 0, Math.min(60, d), stillFor(d)), tm = !!$('#kcTm', el)?.checked;
  const o = { sm: $('[name=kcSm]:checked', el)?.value === 'team' ? 'team' : 'still', tm, tg: int($('#kcTg', el)?.value, 2, 8, 2),
    pp: $('#kcPp', el) ? !!$('#kcPp', el).checked : !!k0?.pp, pa: int($('#kcPa', el)?.value ?? k0?.pa, 5, 120, 30), pl: int($('#kcPl', el)?.value ?? k0?.pl, 1, 15, 2) };
  if (!kurs) return { d, s, ...o };
  return { v: 2, d, s: own && !own() ? null : s, ...o, tm: k0?.tmAuto && c && tm === teamsDefault(c) ? null : tm };
}
