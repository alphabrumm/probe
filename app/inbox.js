// probe – Inbox (Lehrkraft): Kursschlüssel ohne Scan zu den Geräten verknüpfter Kinder (siehe claude/probe-wege-play-bycs.md)
//
// TRENNUNG (feste Regel, geprüft von tools/test-inbox.mjs): In die Inbox kommt AUSSCHLIESSLICH ein Kopplungs-Code für einen
// Unterrichtskurs – dasselbe, was ein persönlicher QR-Code enthält (Kurs, Einmal-Geheimnis, Kursschlüssel, Name fürs Gerät).
// Niemals Prüfungs-, Coaching-, Stammdaten-/Nachteilsausgleichs- oder Lehrkräfte-Schlüssel. Deshalb: genau EINE Stelle versiegelt
// (K.seal in deposit), und nur das, was kursPaket() baut. Dieses Modul importiert nichts aus Prüfung, Coaching oder Stammdaten-Pflege.
//
// Ablauf: Das Gerät eines verknüpften Kindes hinterlegt einen öffentlichen Schlüssel an seiner Schüler-ID (pathfinder, st_dev). Hier holt
// der Browser der Lehrkraft die Schlüssel zu den Schüler-IDs seiner Kursliste, legt je Gerät ein Einmal-Geheimnis für die Kennung
// im Kurs an (ut_qr_add) und wirft das verschlossene Päckchen ein – ohne Anmeldung (keine Sitzung), nur mit dem Ausweis
// „eine Lehrkraft dieser Schule“ (aus dem Lehrkräfte-Schlüssel). Der Server kennt so keinen Absender und nicht den Kurs.
import { loadClass, rosterN } from './klassen.js';
import { teacherKey } from './sol.js';

const hex = async t => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t))), x => x.toString(16).padStart(2, '0')).join('');
const b64u = b => btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const KEY_RE = /^[A-Za-z0-9_-]{22}$/;
export const WOCHE = 7 * 86400, BREMSE = 2; // mehr als 2 neue Geräte eines Kindes in 7 Tagen: erst nach Freigabe durch die Lehrkraft

/** Das einzige, was je in ein Päckchen kommt: Kopplungs-Code eines Unterrichtskurses (wie der persönliche QR-Code) */
export function kursPaket({ c, s, k, v, n }) {
  if (!Number.isInteger(c) || c <= 0 || !KEY_RE.test(s || '') || !KEY_RE.test(k || '')) throw new Error('Inbox: nur Kopplungs-Codes für Unterrichtskurse');
  return { t: 'kurs', c, s, k, v: String(v || '').slice(0, 40), n: String(n || '').slice(0, 40) };
}
/** Anfrage ohne Sitzung (keine Cookies): der Server sieht nicht, welche Lehrkraft einwirft */
async function anon(a, data) {
  const r = await fetch('api.php', { method: 'POST', credentials: 'omit', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ a, ...data }) });
  const j = await r.json().catch(() => null); if (!r.ok || !j || j.error) throw new Error(j?.error || `Inbox nicht erreichbar (${r.status})`); return j;
}
async function gate(H) {
  const tk = await teacherKey(H, false); if (!tk) return null;
  if (!H.S.inboxGate) { const g = await hex('probe-inbox|' + tk); await H.api('st_gate', { hash: await hex(g) }); H.S.inboxGate = g; }
  return H.S.inboxGate;
}
const saveRoster = (H, cid, R) => H.K.seal(H.S.keys.pub_key, R).then(roster_enc => H.api('cl_roster', { id: cid, roster_enc, roster_n: rosterN(R) }));

/**
 * Geräte der verbundenen Kinder eines Kurses versorgen. D (optional): schon geladener Kurs (wird aktualisiert).
 * Merkt je Kind in der verschlüsselten Namensliste, welche Geräte versorgt sind (r.dev: [{ k: Schlüssel-Nr., at, ok, x }]).
 * → { sent, neu: [{ sid, name, k, at }] (weitere Geräte, noch nicht gesehen), held: [{ … }] (Bremse), n: verbundene Kinder }
 */
export async function inboxSync(H, cid, { D = null, ukey = null } = {}) {
  const { api, K, S } = H; D = D || await loadClass(H, cid);
  const R = D.roster || [], L = R.filter(r => r.st && !r.test); if (!L.length) return { sent: 0, neu: [], held: [], jung: [], n: 0 };
  const g = await gate(H); if (!g) return { sent: 0, neu: [], held: [], jung: [], n: L.length, nokey: true };
  if (!ukey) { const c = await api('ut_class', { id: cid }); ukey = c.ukey_enc || (await api('ut_key', { id: cid, ukey_enc: await K.seal(S.keys.pub_key, { k: K.newExamKey() }) })).ukey_enc; }
  const ck = (await K.open(S.priv, ukey)).k, now = Math.floor(Date.now() / 1000);
  const { keys, shared = [] } = await anon('stx_keys', { gate: g, ids: L.map(r => r.st) }), SH = new Set(shared); // shared: Jahrgang 5–7 (geteilte iPads) – bekommt nie etwas über die Inbox
  const bySt = new Map(); for (const k of keys) { if (!bySt.has(k.st)) bySt.set(k.st, []); bySt.get(k.st).push(k); }
  const add = [], put = [], held = []; let ch = false;
  for (const r of L) {
    const KS = (bySt.get(r.st) || []).sort((a, b) => a.created - b.created); r.dev = r.dev || [];
    for (const key of KS) {
      const tag = (await hex(`probe-inbox-tag|${ck}|${key.id}`)).slice(0, 40), known = r.dev.find(d => d.k === key.id);
      if (known?.x || key.tags.includes(tag)) continue; // gesperrt bzw. schon eingeworfen
      const recent = KS.filter(x => x.created <= key.created && key.created - x.created < WOCHE).length;
      if (recent > BREMSE && !(r.devok || []).includes(key.id)) { held.push({ sid: r.sid, name: `${r.v} ${r.n}`, k: key.id, at: key.created }); continue; }
      const s = b64u(crypto.getRandomValues(new Uint8Array(16)));
      add.push({ sid: r.sid, qr_hash: await hex(s) });
      put.push({ key: key.id, tag, box: await K.seal(key.pub, kursPaket({ c: cid, s, k: ck, v: r.v, n: r.n })) }); // die einzige Stelle, die etwas für die Inbox versiegelt
      if (!known) { r.dev.push({ k: key.id, at: key.created, ok: r.dev.length ? 0 : 1 }); ch = true; } // das erste Gerät gilt als gesehen
    }
    if (!r.dev.length) delete r.dev;
  }
  if (put.length) { await api('ut_qr_add', { id: cid, items: add }); await anon('stx_put', { gate: g, items: put }); }
  if (ch) await saveRoster(H, cid, R);
  const jung = L.filter(r => SH.has(r.st)).map(r => `${r.v} ${r.n}`);
  return { sent: put.length, held, n: L.length, jung, neu: L.flatMap(r => (r.dev || []).filter(d => !d.ok && !d.x).map(d => ({ sid: r.sid, name: `${r.v} ${r.n}`, k: d.k, at: d.at }))) };
}
/** „In Ordnung“ (ok), „Freigeben“ trotz Bremse (frei), „Ablehnen“ (ablehnen) oder „Gerät sperren“ (sperren: Schlüssel ungültig, alle Geräte des Kindes im Kurs abgemeldet) */
export async function inboxMark(H, cid, D, sid, k, was) {
  const r = (D.roster || []).find(x => x.sid === sid); if (!r) return;
  if (was === 'ok') { for (const d of r.dev || []) if (d.k === k) d.ok = 1; }
  if (was === 'frei') r.devok = [...new Set([...(r.devok || []), k])];
  if (was === 'sperren' || was === 'ablehnen') { // ablehnen: Gerät war wegen der Bremse noch nicht versorgt – nur der Schlüssel wird ungültig
    const g = await gate(H); if (g) await anon('stx_revoke', { gate: g, key: k });
    if (was === 'sperren') await H.api('ut_revoke', { id: cid, sid });
    r.dev = [...(r.dev || []).filter(d => d.k !== k), { k, at: Math.floor(Date.now() / 1000), ok: 1, x: 1 }];
  }
  await saveRoster(H, cid, D.roster);
}
/** Im Hintergrund alle eigenen Kurse des Schuljahres versorgen (höchstens alle 10 Minuten je Sitzung) – neue Geräte, geleerter Safari-Speicher */
export async function inboxAll(H) {
  const now = Date.now(); if (H.S.inboxAt && now - H.S.inboxAt < 600e3) return; H.S.inboxAt = now;
  try { for (const c of (await H.api('ut_classes', { schuljahr: H.S.sj })).items || []) try { await inboxSync(H, c.id); } catch (e) { } } catch (e) { }
}
