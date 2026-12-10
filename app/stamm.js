// probe – Stammklassen (Etappe 2a): Schülerverzeichnis der Schule, nach Klassen. Admin liest einmal alle Klassenlisten ein,
// danach pflegen die Klassleitungen. Namen, Geschlecht und Nachteilsausgleich verschlüsselt der Browser mit dem
// Lehrkräfte-Schlüssel der Schule (wie SOL, sol.js teacherKey) – der Server sieht nur Klassenname, Schuljahr und zufällige Schüler-IDs.
// Format der Klassenlisten aus der Schulverwaltung: Nachname; Vorname; Klasse; Geschlecht (W/M) – mit oder ohne Kopfzeile.
import { teacherKey } from './sol.js';

const norm = s => String(s || '').normalize('NFC').toLowerCase().replace(/\s+/g, ' ').trim();
const keyOf = p => norm(p.n) + '|' + norm(p.v);
const klNorm = s => String(s || '').trim().replace(/\s+/g, '').replace(/^0+(?=\d)/, '');

/** Dateiinhalt als Text: UTF-8, sonst Windows-1252 (ältere Exporte aus der Schulverwaltung) */
async function readText(f) {
  const b = new Uint8Array(await f.arrayBuffer());
  try { return new TextDecoder('utf-8', { fatal: true }).decode(b); } catch (e) { return new TextDecoder('windows-1252').decode(b); }
}

/** Klassenliste lesen: Nachname, Vorname, Klasse, Geschlecht – Spalten über die Kopfzeile, sonst in dieser Reihenfolge */
export function parseSchool(text, fileKl = '') {
  const lines = String(text || '').replace(/^﻿/, '').split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  if (!lines.length) return { rows: [], skipped: 0 };
  const sep = [';', '\t', ','].find(s => lines.slice(0, 5).every(l => l.includes(s))) || ';';
  let rows = lines.map(l => l.split(sep).map(x => x.trim().replace(/^"|"$/g, '').trim()));
  let ci = { n: 0, v: 1, k: 2, g: 3 };
  const h = rows[0].map(x => x.toLowerCase());
  if (h.some(x => /vorname|nachname|familienname|klasse|geschlecht/.test(x))) {
    const f = re => h.findIndex(x => re.test(x));
    ci = { n: f(/nachname|familienname|^name$/), v: f(/rufname/) >= 0 ? f(/rufname/) : f(/vorname/), k: f(/klasse/), g: f(/geschlecht|^g$|^m\/w$|^w\/m$/) };
    rows = rows.slice(1);
  }
  const out = []; let skipped = 0;
  for (const r of rows) {
    const n = r[ci.n] || '', v = r[ci.v] || '', k = klNorm((ci.k >= 0 ? r[ci.k] : '') || fileKl), g0 = (ci.g >= 0 ? r[ci.g] : '').toLowerCase();
    if (!n && !v) continue;
    if (!k) { skipped++; continue; }
    const g = /^w|weibl/.test(g0) ? 'w' : /^m|männl/.test(g0) ? 'm' : /^d|divers/.test(g0) ? 'd' : '';
    out.push({ n, v, k, g });
  }
  return { rows: out, skipped };
}
const klSort = (a, b) => (parseInt(a) || 99) - (parseInt(b) || 99) || a.localeCompare(b, 'de', { numeric: true });
const gTxt = g => ({ w: 'weiblich', m: 'männlich', d: 'divers' }[g] || '–');

/** Admin-Reiter „Schülerverzeichnis“: Klassen einlesen, Übersicht */
export async function adminStamm(H, box) {
  const { api, esc, toast, pickFile, S } = H;
  const C = await api('catalog').catch(() => null), sjs = C?.schuljahre || [S.sj || ''], sj0 = C?.schuljahr || sjs[0];
  let P = null; // Vorschau: { sj, rows, files, skipped }
  const draw = async () => {
    let L = []; try { L = (await api('st_list')).klassen; } catch (e) { box.innerHTML = `<p class="err">${esc(e.message)}</p>`; return; }
    const by = {}; for (const k of L) (by[k.schuljahr] ||= []).push(k);
    box.innerHTML = `<p>Das <b>Schülerverzeichnis</b> enthält alle Kinder der Schule, je Klasse. Aus ihm entstehen Kurse, die persönlichen Kärtchen und später die Erkennung über ByCS. Namen, Geschlecht und Nachteilsausgleich werden in deinem Browser mit dem Lehrkräfte-Schlüssel verschlüsselt – der Server sieht nur Klassen, Schuljahr und Anzahl.</p>
      <div class="card st-imp"><h3 style="margin-top:0">Klassenlisten einlesen</h3>
        <p class="help">Dateien aus der Schulverwaltung (CSV oder Text): <b>Nachname; Vorname; Klasse; Geschlecht (W/M)</b>, mit oder ohne Kopfzeile. Eine Datei für die ganze Schule oder mehrere auf einmal. Fehlt die Spalte Klasse, gilt der Dateiname (z. B. <code>8a.csv</code>). Wer schon im Verzeichnis steht, behält seine Schüler-ID.</p>
        <div class="btns"><button class="btn pri" id="stf">Dateien wählen …</button><button class="btn" id="stp">Text einfügen …</button></div>
        <div id="stv"></div></div>
      ${L.length ? Object.keys(by).sort().reverse().map(sj => `<h3>Schuljahr ${esc(sj)} · ${by[sj].length} Klassen · ${by[sj].reduce((a, k) => a + +k.n, 0)} Kinder</h3>
        <div class="st-grid">${by[sj].sort((a, b) => klSort(a.name, b.name)).map(k => `<button class="st-kl" data-stk="${+k.id}"><b>${esc(k.name)}</b><span>${+k.n} Kinder</span><span class="help">${k.kl_kuerzel ? 'Klassleitung ' + esc(k.kl_kuerzel) : 'keine Klassleitung eingetragen'}</span></button>`).join('')}</div>`).join('')
        : '<p class="help">Noch keine Klassen im Verzeichnis.</p>'}`;
    box.querySelector('#stf').onclick = () => pickMany('.csv,.txt,text/csv,text/plain', async fs => { const all = { rows: [], skipped: 0, files: [] }; for (const f of fs) { const r = parseSchool(await readText(f), (f.name.match(/^\s*(\d{1,2}\s*[a-zA-Z]{0,3}|Q\s*1[123])\b/) || [])[1] || ''); all.rows.push(...r.rows); all.skipped += r.skipped; all.files.push(f.name); } preview(all); });
    box.querySelector('#stp').onclick = () => { const d = H.dialog('Klassenliste einfügen', `${H.field('Eine Zeile pro Kind', '<textarea id="t" rows="10" placeholder="Muster;Max;8a;M&#10;Beispiel;Erika;8a;W"></textarea>')}<div class="btns"><button class="btn pri" id="ok">Weiter</button></div>`); d.el.querySelector('#ok').onclick = () => { const r = parseSchool(d.el.querySelector('#t').value); d.close(); preview({ ...r, files: ['eingefügt'] }); }; };
    if (P) preview(P);
  };
  const pickMany = (accept, fn) => { const i = document.createElement('input'); i.type = 'file'; i.accept = accept; i.multiple = true; i.onchange = () => i.files.length && fn([...i.files]); i.click(); };
  const preview = all => {
    P = { sj: P?.sj || sj0, ...all }; const v = box.querySelector('#stv'); if (!v) return;
    if (!P.rows.length) { v.innerHTML = `<p class="err">Keine Zeilen erkannt${P.skipped ? ` (${P.skipped} ohne Klasse)` : ''}. Erwartet: Nachname; Vorname; Klasse; Geschlecht.</p>`; return; }
    const by = {}; for (const r of P.rows) (by[r.k] ||= []).push(r);
    const dup = P.rows.length - new Set(P.rows.map(r => r.k + '|' + keyOf(r))).size;
    v.innerHTML = `<hr><p><b>${P.rows.length} Kinder in ${Object.keys(by).length} Klassen</b> aus ${P.files.map(esc).join(', ')}${P.skipped ? ` · <span class="chip warn">${P.skipped} Zeilen ohne Klasse übersprungen</span>` : ''}${dup ? ` · <span class="chip warn">${dup} doppelte Zeilen werden zusammengefasst</span>` : ''}</p>
      <div class="row">${H.field('Schuljahr', `<select id="stsj">${sjs.map(s => `<option${s === P.sj ? ' selected' : ''}>${esc(s)}</option>`).join('')}</select>`)}</div>
      <div class="scroll"><table class="t"><tr><th>Klasse</th><th>Kinder</th><th>w / m</th><th>Beispiel</th></tr>${Object.keys(by).sort(klSort).map(k => `<tr><td><b>${esc(k)}</b></td><td>${by[k].length}</td><td>${by[k].filter(r => r.g === 'w').length} / ${by[k].filter(r => r.g === 'm').length}</td><td>${esc(by[k][0].v + ' ' + by[k][0].n)}</td></tr>`).join('')}</table></div>
      <div class="btns"><button class="btn pri" id="stgo">Verschlüsseln und einlesen</button><button class="btn ghost" id="stx">Verwerfen</button></div><div id="stprog" class="help" aria-live="polite"></div>`;
    v.querySelector('#stsj').onchange = e => { P.sj = e.target.value; };
    v.querySelector('#stx').onclick = () => { P = null; v.innerHTML = ''; };
    v.querySelector('#stgo').onclick = async e => {
      e.target.disabled = true; const prog = v.querySelector('#stprog');
      try { const r = await importAll(H, P.sj, by, t => { prog.textContent = t; }); P = null; toast(`Eingelesen: ${r.neu} neu, ${r.da} schon vorhanden, ${r.kl} Klassen.`, 6000); draw(); }
      catch (er) { prog.innerHTML = `<span class="err">${esc(er.message)}</span>`; e.target.disabled = false; }
    };
  };
  box.addEventListener('click', e => { const b = e.target.closest('[data-stk]'); if (b) openKlasse(H, +b.dataset.stk); });
  await draw();
}

/** Einlesen: je Klasse vorhandene Kinder entschlüsseln und abgleichen, nur Neue verschlüsselt hinzufügen */
async function importAll(H, sj, by, prog) {
  const { api, K, S } = H;
  const tk = await teacherKey(H, true); if (!tk) throw new Error('Der Lehrkräfte-Schlüssel ist in diesem Browser nicht verfügbar. Bitte zuerst unter SOL bzw. „Bestätigte Konten“ einrichten.');
  const kid = S.solMeta?.kid; if (!kid) throw new Error('Schlüssel-Kennung fehlt');
  const L = (await api('st_list')).klassen.filter(k => k.schuljahr === sj), exist = Object.fromEntries(L.map(k => [k.name.toLowerCase(), k]));
  let neu = 0, da = 0, i = 0; const ks = Object.keys(by).sort(klSort), leer = await K.sealExamDoc(tk, {});
  for (const k of ks) {
    prog(`Klasse ${k} (${++i} von ${ks.length}) …`);
    const have = new Set();
    if (exist[k.toLowerCase()]) { const g = await api('st_get', { id: exist[k.toLowerCase()].id }); for (const s of g.schueler) try { have.add(keyOf(await K.openExamDoc(tk, s.data_enc))); } catch (e) { } }
    const add = [], seen = new Set();
    for (const r of by[k]) { const kk = keyOf(r); if (have.has(kk) || seen.has(kk)) { if (have.has(kk)) da++; continue; } seen.add(kk); add.push({ data_enc: await K.sealExamDoc(tk, { n: r.n, v: r.v, g: r.g }), nta_enc: leer }); }
    for (let j = 0; j < add.length || (j === 0 && !exist[k.toLowerCase()]); j += 300)
      await api('st_save', { ...(exist[k.toLowerCase()] ? { id: exist[k.toLowerCase()].id } : { schuljahr: sj, name: k, art: /^(q?1[123])$/i.test(k) ? 'jahrgang' : 'klasse' }), kid, add: add.slice(j, j + 300) }).then(r => { exist[k.toLowerCase()] ||= { id: r.id }; });
    neu += add.length;
  }
  return { neu, da, kl: ks.length };
}

/** Eine Klasse ansehen (lesend; Pflege durch Klassleitungen folgt) */
async function openKlasse(H, id) {
  const { api, K, esc, dialog } = H;
  const tk = await teacherKey(H, false); const g = await api('st_get', { id });
  const L = []; for (const s of g.schueler) { let p = null; try { p = await K.openExamDoc(tk, s.data_enc); } catch (e) { } L.push(p || { n: '(nicht lesbar)', v: '' }); }
  L.sort((a, b) => String(a.n).localeCompare(b.n, 'de') || String(a.v).localeCompare(b.v, 'de'));
  dialog(`Klasse ${esc(g.klasse.name)} · ${esc(g.klasse.schuljahr)}`, `<p class="help">${L.length} Kinder${g.klasse.kl_kuerzel ? ' · Klassleitung ' + esc(g.klasse.kl_kuerzel) : ''}</p>
    <div class="scroll"><table class="t"><tr><th>Nachname</th><th>Vorname</th><th>Geschlecht</th></tr>${L.map(p => `<tr><td>${esc(p.n)}</td><td>${esc(p.v)}</td><td>${gTxt(p.g)}</td></tr>`).join('')}</table></div>`);
}

export const stammCss = `.st-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:10px;margin:8px 0 18px}
.st-kl{display:flex;flex-direction:column;align-items:flex-start;gap:2px;text-align:left;padding:12px 14px;border:1px solid var(--line);border-radius:12px;background:var(--surface);color:var(--ink);font:inherit;cursor:pointer;min-height:44px}
.st-kl b{font-size:18px}.st-kl:hover{border-color:var(--a1)}.st-kl:focus-visible{outline:2px solid var(--a1);outline-offset:2px}
.st-imp{margin:12px 0 18px}`;
