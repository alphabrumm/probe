// probe – Lasttest gegen die Testinstanz: spielt eine volle Schulstunde nach und misst Antwortzeiten je Aktion.
// Aufruf: node tools/lasttest.mjs <URL> <Schlüssel> [Minuten=3] [Klassen=10] [Prüfungen=2] [Schüler=30] [Faktor=1]
//   URL z. B. https://coach.pandapy.de/   Schlüssel: 'lasttest' aus config.deploy.php (schreibt der Test-Deploy)
// Takt wie in der echten App (Stand 6.12.2026):
//   pathfinder-Gerät     ut_poll alle 8 s, ut_save etwa alle 20 s (Bearbeitungsstand ~8 KB)
//   Prüfling       alle 20 s p_save (~15 KB) oder p_ping; in den letzten 2 Minuten alle 5 s (Phase „Prüfungsende“)
//   Lehrkraft      ut_status alle 5 s (Unterricht-Dashboard), exam_live alle 4 s (Prüfungs-Live-Ansicht)
// Faktor > 1 verkürzt alle Takte (Faktor 2 = doppelte Last). Ergebnis als Markdown auf stdout (für $GITHUB_STEP_SUMMARY).

const [, , URL0, KEY, MIN = '3', NK = '10', NP = '2', NS = '30', F = '1'] = process.argv;
if (!URL0 || !KEY) { console.error('Aufruf: node tools/lasttest.mjs <URL> <Schlüssel> [Minuten] [Klassen] [Prüfungen] [Schüler] [Faktor]'); process.exit(2); }
const API = new URL('api.php', URL0.endsWith('/') ? URL0 : URL0 + '/').href;
const DUR = +MIN * 60_000, FAK = Math.max(0.1, +F), END_PHASE = Math.min(120_000, DUR / 3);
const rnd = n => Buffer.from(Array.from({ length: Math.ceil(n * 3 / 4) }, () => Math.random() * 256 | 0)).toString('base64');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const jitter = ms => ms * (0.8 + Math.random() * 0.4) / FAK;

const stats = new Map(); // Aktion → { t: [ms], err: n, codes: {}, msg: erste Fehlermeldung }
let nfOffen = 0; // Ausfälle ohne Antwort von probe – wie die echten Geräte mit der nächsten Anfrage melden (X-Probe-NF, Admin → Statistik)
async function call(a, body = {}, sess = null) {
  const h = { 'Content-Type': 'application/json', 'X-Probe-LT': '1' }; // Lasttest: zählt in der Statistik getrennt
  const nf = Math.min(nfOffen, 100); if (nf) { h['X-Probe-NF'] = String(nf); nfOffen -= nf; }
  if (sess) { h.Cookie = `probe_sid=${sess.sid}`; h['X-Probe-CSRF'] = sess.csrf; }
  const t0 = performance.now(); let code = 0, j = null;
  try {
    const r = await fetch(API, { method: 'POST', headers: h, body: JSON.stringify({ a, ...body }), signal: AbortSignal.timeout(30_000) });
    code = r.status; j = await r.json().catch(() => null);
  } catch (e) { code = e.name === 'TimeoutError' ? 'timeout' : 'netz'; }
  if (code === 'netz' || code === 'timeout' || (j === null && !(code >= 500 && code <= 504))) nfOffen++;
  const ms = performance.now() - t0, s = stats.get(a) || { t: [], err: 0, codes: {} }; stats.set(a, s);
  if (code === 200) s.t.push(ms); else { s.err++; s.codes[code] = (s.codes[code] || 0) + 1; if (!s.msg) s.msg = String(j?.error || '').slice(0, 160); }
  return { code, j, ms };
}

const q = (arr, p) => { if (!arr.length) return 0; const s = [...arr].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(p * s.length))]; };
const f0 = x => Math.round(x).toLocaleString('de-DE');

async function main() {
  const out = [];
  console.error(`Lasttest ${API}: ${MIN} min, ${NK} Klassen × ${NS} Geräte, ${NP} Prüfungen × ${NS}, Faktor ${FAK}`);
  const S = await call('lt_setup', { key: KEY, klassen: +NK, pruefungen: +NP, schueler: +NS, doc_bytes: 60_000 });
  if (S.code !== 200) { console.log(`### Lasttest: Anlage fehlgeschlagen (${S.code})\n\n${S.j?.error || ''}`); process.exit(1); }
  const D = S.j; stats.clear();
  const sess = {}; for (const id of D.teachers) { const r = await call('lt_login', { key: KEY, user: id }); if (r.code !== 200) throw new Error('lt_login ' + r.code); sess[id] = r.j; }
  stats.clear();
  const t0 = Date.now(), until = t0 + DUR, timeline = []; // Anfragen je 10 s
  let inEnd = false; const tick = () => { const b = Math.floor((Date.now() - t0) / 10_000); timeline[b] = (timeline[b] || 0) + 1; };
  const loop = async (fn, every) => { await sleep(Math.random() * every()); while (Date.now() < until) { await fn(); tick(); await sleep(every()); } };
  const jobs = [];
  for (const k of D.klassen) {
    for (const tok of k.tokens) {
      jobs.push(loop(() => call('ut_poll', { token: tok, have: [k.unit] }), () => jitter(8000)));
      jobs.push(loop(() => call('ut_save', { token: tok, unit: k.unit, data_enc: rnd(8000) }), () => jitter(20_000)));
    }
    jobs.push(loop(() => call('ut_status', { id: k.class, since: Math.floor(Date.now() / 1000) - 6 }, sess[k.teacher]), () => jitter(5000)));
  }
  for (const p of D.pruefungen) {
    for (const tok of p.tokens) jobs.push(loop(() => Math.random() < 0.6 ? call('p_save', { code: p.code, token: tok, answers_enc: rnd(15_000) }) : call('p_ping', { code: p.code, token: tok }), () => jitter(inEnd ? 5000 : 20_000)));
    jobs.push(loop(() => call('exam_live', { id: p.exam }, sess[p.teacher]), () => jitter(4000)));
  }
  setTimeout(() => { inEnd = true; }, DUR - END_PHASE);
  const prog = setInterval(() => console.error(`… ${Math.round((Date.now() - t0) / 1000)} s, ${[...stats.values()].reduce((a, s) => a + s.t.length + s.err, 0)} Anfragen`), 15_000);
  await Promise.all(jobs); clearInterval(prog);
  const secs = DUR / 1000, all = [...stats.values()], n = all.reduce((a, s) => a + s.t.length + s.err, 0), errs = all.reduce((a, s) => a + s.err, 0);
  const allT = all.flatMap(s => s.t);
  out.push(`### probe-Lasttest: ${NK} Klassen × ${NS} Geräte, ${NP} Prüfungen × ${NS}, Faktor ${FAK}, ${MIN} min`);
  out.push('', `PHP ${D.php} · SQLite ${D.sqlite} · Journal ${D.journal}`);
  out.push('', `**${f0(n)} Anfragen in ${f0(secs)} s = ${(n / secs).toFixed(1).replace('.', ',')} pro Sekunde** · Fehler: ${errs} (${(100 * errs / Math.max(1, n)).toFixed(2).replace('.', ',')} %)`);
  out.push(`Antwortzeit gesamt: Median ${f0(q(allT, .5))} ms · 95 % unter ${f0(q(allT, .95))} ms · 99 % unter ${f0(q(allT, .99))} ms · max ${f0(q(allT, 1))} ms`);
  out.push('', '| Aktion | Anzahl | Median ms | 95 % ms | 99 % ms | max ms | Fehler |', '|---|---:|---:|---:|---:|---:|---|');
  for (const [a, s] of [...stats].sort((x, y) => y[1].t.length - x[1].t.length))
    out.push(`| ${a} | ${f0(s.t.length + s.err)} | ${f0(q(s.t, .5))} | ${f0(q(s.t, .95))} | ${f0(q(s.t, .99))} | ${f0(q(s.t, 1))} | ${s.err ? Object.entries(s.codes).map(([c, m]) => `${c}: ${m}`).join(', ') + (s.msg ? ` („${s.msg.replace(/\|/g, '/')}“)` : '') : '–'} |`);
  out.push('', `Anfragen je 10 s: ${timeline.map(x => x || 0).join(' · ')}`);
  out.push('', `Letzte ${Math.round(END_PHASE / 1000)} s = Phase „Prüfungsende“ (Prüflinge alle 5 s).`);
  const C = await call('lt_clean', { key: KEY }); out.push('', `Aufgeräumt: ${C.j?.deleted ?? '?'} Lasttest-Konten gelöscht.`);
  console.log(out.join('\n'));
}
main().catch(async e => { console.log(`### Lasttest abgebrochen\n\n${e.message}`); await call('lt_clean', { key: KEY }).catch(() => { }); process.exit(1); });
