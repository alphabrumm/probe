// probe – Inbox (Lehrkraft): Kursschlüssel ohne Scan zu den Geräten verknüpfter Kinder (siehe claude/probe-wege-play-bycs.md)
//
// TRENNUNG (feste Regel, geprüft von tools/test-inbox.mjs): In die Inbox kommen AUSSCHLIESSLICH drei Arten von Päckchen:
//  1. kursPaket – Kopplungs-Code für einen Unterrichtskurs, dasselbe wie ein persönlicher QR-Code (Kurs, Einmal-Geheimnis, Kursschlüssel, Name fürs Gerät);
//  2. auswertungPaket (seit 14.12.2026, Entscheidung des DSB) – Hinweis auf eine freigegebene Auswertung: Titel, Datum, Ergebniscode, Ablauf.
//     Keine Note, kein Name, keine Punkte – die Ergebnisseite öffnet erst der Code.
//  3. mitteilungPaket (seit 15.12.2026, Entscheidung des DSB) – kurze Textmitteilung einer Lehrkraft an Kinder eines Kurses (Briefkasten in pathfinder):
//     Kürzel der Lehrkraft, Text (höchstens 1000 Zeichen), Zeitpunkt, Ablauf. Senden dürfen vorerst nur Lehrkräfte mit Admin-Benachrichtigungen.
// Niemals Prüfungs-, Coaching-, Stammdaten-/Nachteilsausgleichs- oder Lehrkräfte-Schlüssel. Deshalb versiegeln genau DREI Stellen,
// und nur das, was kursPaket(), auswertungPaket() bzw. mitteilungPaket() baut. Dieses Modul importiert nichts aus Prüfung, Coaching oder Stammdaten-Pflege.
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
export const WOCHE = 7 * 86400, BREMSE = 2; // mehr als 2 neue Geräte eines Kindes in 7 Tagen: auffällig – je nach Admin-Einstellung (Schülerverzeichnis) nur Warnung (Standard, Entscheidung 20.12.2026) oder erst nach Freigabe

/** Das einzige, was je in ein Päckchen kommt: Kopplungs-Code eines Unterrichtskurses (wie der persönliche QR-Code) */
export function kursPaket({ c, s, k, v, n }) {
  if (!Number.isInteger(c) || c <= 0 || !KEY_RE.test(s || '') || !KEY_RE.test(k || '')) throw new Error('Inbox: nur Kopplungs-Codes für Unterrichtskurse');
  return { t: 'kurs', c, s, k, v: String(v || '').slice(0, 40), n: String(n || '').slice(0, 40) };
}
const RC_RE = /^[2-9A-HJKMNP-Z]{4}-[2-9A-HJKMNP-Z]{4}-[2-9A-HJKMNP-Z]{4}$/; // Ergebniscode (crypto.js resultCode)
/** Die zweite erlaubte Art: Hinweis auf eine freigegebene Auswertung – nur Titel, Datum, Ergebniscode und Ablauf (keine Note, kein Name) */
export function auswertungPaket({ c, ti, d, rc, bis }) {
  if (!Number.isInteger(c) || c <= 0 || !RC_RE.test(rc || '') || !Number.isInteger(bis) || bis <= 0) throw new Error('Inbox: Auswertung ungültig');
  return { t: 'ausw', c, ti: String(ti || '').slice(0, 80), d: /^\d{4}-\d\d-\d\d$/.test(d || '') ? d : '', rc, bis };
}
const MID_RE = /^[0-9a-f]{16}$/, MSG_TAGE = 14;
/** Die dritte erlaubte Art: Textmitteilung – Kürzel der Lehrkraft, Text, Zeitpunkt, Ablauf (keine Schlüssel, keine Prüfungsdaten) */
export function mitteilungPaket({ c, kz, tx, id, at, bis }) {
  const t = String(tx || '').replace(/\r/g, '').trim().slice(0, 1000);
  if (!Number.isInteger(c) || c <= 0 || !t || !MID_RE.test(id || '') || !Number.isInteger(at) || !Number.isInteger(bis) || bis <= at) throw new Error('Inbox: Mitteilung ungültig');
  return { t: 'msg', c, kz: String(kz || '').slice(0, 12), tx: t, id, at, bis };
}
/** Darf diese Lehrkraft Mitteilungen in den Briefkasten schicken? (vorerst: Admin oder Admin-Benachrichtigungen) */
export const darfMitteilen = H => !!(H.S.user && !H.S.user.is_demo && (H.S.user.is_admin || H.S.user.admin_notify));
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
 * → { sent, neu: [{ sid, name, k, at, first, sus }] (noch nicht gesehen; sus = auffällig viele neue Geräte), held: [{ … }] (nur mit Admin-Einstellung „erst nach Freigabe“), n: verbundene Kinder }
 */
export async function inboxSync(H, cid, { D = null, ukey = null } = {}) {
  const { api, K, S } = H; D = D || await loadClass(H, cid);
  const R = D.roster || [], L = R.filter(r => r.st && !r.test); if (!L.length) return { sent: 0, neu: [], held: [], jung: [], n: 0 };
  const g = await gate(H); if (!g) return { sent: 0, neu: [], held: [], jung: [], n: L.length, nokey: true };
  if (!ukey) { const c = await api('ut_class', { id: cid }); ukey = c.ukey_enc || (await api('ut_key', { id: cid, ukey_enc: await K.seal(S.keys.pub_key, { k: K.newExamKey() }) })).ukey_enc; }
  const ck = (await K.open(S.priv, ukey)).k, now = Math.floor(Date.now() / 1000);
  const { keys, shared = [], bremse = false } = await anon('stx_keys', { gate: g, ids: L.map(r => r.st) }), SH = new Set(shared); // shared: Jahrgang 5–7 (geteilte iPads) – bekommt nie etwas über die Inbox
  const bySt = new Map(); for (const k of keys) { if (!bySt.has(k.st)) bySt.set(k.st, []); bySt.get(k.st).push(k); }
  const add = [], put = [], held = []; let ch = false;
  for (const r of L) {
    const KS = (bySt.get(r.st) || []).sort((a, b) => a.created - b.created); r.dev = r.dev || [];
    for (const key of KS) {
      const tag = (await hex(`probe-inbox-tag|${ck}|${key.id}`)).slice(0, 40), known = r.dev.find(d => d.k === key.id);
      if (known?.x || key.tags.includes(tag)) continue; // gesperrt bzw. schon eingeworfen
      const recent = KS.filter(x => x.created <= key.created && key.created - x.created < WOCHE).length;
      const auff = recent > BREMSE && !(r.devok || []).includes(key.id);
      if (auff && bremse) { held.push({ sid: r.sid, name: `${r.v} ${r.n}`, k: key.id, at: key.created }); continue; } // Einstellung „erst nach Freigabe“
      const sus = auff ? { sus: recent } : {}; // Standard: versorgen, aber im Kurs warnen
      const s = b64u(crypto.getRandomValues(new Uint8Array(16)));
      add.push({ sid: r.sid, qr_hash: await hex(s) });
      put.push({ key: key.id, tag, box: await K.seal(key.pub, kursPaket({ c: cid, s, k: ck, v: r.v, n: r.n })) }); // die einzige Stelle, die etwas für die Inbox versiegelt
      if (!known) { r.dev.push({ k: key.id, at: key.created, ok: 0, ...(r.dev.length ? {} : { first: 1 }), ...sus }); ch = true; } // auch das erste Gerät erscheint im Kurs („neu gekoppelt“), bis die Lehrkraft es gesehen hat
    }
    if (!r.dev.length) delete r.dev;
  }
  if (put.length) { await api('ut_qr_add', { id: cid, items: add }); await anon('stx_put', { gate: g, items: put }); }
  if (ch) await saveRoster(H, cid, R);
  const jung = L.filter(r => SH.has(r.st)).map(r => `${r.v} ${r.n}`);
  return { sent: put.length, held, n: L.length, jung, neu: L.flatMap(r => (r.dev || []).filter(d => !d.ok && !d.x).map(d => ({ sid: r.sid, name: `${r.v} ${r.n}`, k: d.k, at: d.at, first: !!d.first, sus: +d.sus || 0 }))) };
}
/** „In Ordnung“ (ok), „Freigeben“ trotz Bremse (frei), „Ablehnen“ (ablehnen) oder „Gerät sperren“ (sperren: Schlüssel ungültig, alle Geräte des Kindes im Kurs abgemeldet) */
/** mehrere neue Geräte auf einmal „in Ordnung“: alle markieren, die Namensliste nur einmal speichern */
export async function inboxMarkAllOk(H, cid, D, list) {
  let n = 0; for (const { sid, k } of list) { const r = (D.roster || []).find(x => x.sid === sid); if (!r) continue; for (const d of r.dev || []) if (d.k === k) { d.ok = 1; n++; } }
  if (n) await saveRoster(H, cid, D.roster); return n;
}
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
/**
 * Auswertung an die Geräte verknüpfter Kinder (Briefkasten in pathfinder). Nur Geräte, die den Kurs schon über die Inbox bekommen haben
 * und nicht gesperrt sind; Jahrgang 5–7 nie. L = [{ v, n, rc }] – Zuordnung zur Kursliste über den Namen (nur hier im Browser).
 * meta = { ti, d, bis }. Doppelt Einwerfen verhindert das Kennzeichen (tag) je Ergebniscode und Gerät. → { sent, n }
 */
/** Welche Kinder (Name) über die Inbox erreichbar sind: Kurs mit dem Schülerverzeichnis verbunden, mindestens ein versorgtes, nicht gesperrtes Gerät. → Set „nachname|vorname“ (klein) */
export async function inboxReach(H, cid) {
  const D = await loadClass(H, cid), norm = x => String(x || '').trim().toLowerCase();
  return new Set((D.roster || []).filter(r => r.st && !r.test && r.dev?.some(d => !d.x)).map(r => norm(r.n) + '|' + norm(r.v)));
}
/** again: nochmal zustellen (neues Kennzeichen) – pathfinder zeigt den Brief wieder als neu, der Server klingelt wieder */
export async function inboxAuswertung(H, cid, meta, L, { again = false } = {}) {
  const { K } = H, D = await loadClass(H, cid), R = (D.roster || []).filter(r => r.st && !r.test && r.dev?.some(d => !d.x)); if (!R.length) return { sent: 0, n: 0 };
  const g = await gate(H); if (!g) return { sent: 0, n: 0 };
  const norm = x => String(x || '').trim().toLowerCase(), byName = new Map(R.map(r => [norm(r.n) + '|' + norm(r.v), r]));
  const W = L.map(x => ({ x, r: byName.get(norm(x.n) + '|' + norm(x.v)) })).filter(w => w.r && RC_RE.test(w.x.rc || '')); if (!W.length) return { sent: 0, n: 0 };
  const { keys, shared = [] } = await anon('stx_keys', { gate: g, ids: [...new Set(W.map(w => w.r.st))] }), SH = new Set(shared);
  const put = [];
  for (const { x, r } of W) {
    if (SH.has(r.st)) continue;
    for (const key of keys.filter(k => k.st === r.st)) {
      if (!r.dev.some(d => d.k === key.id && !d.x)) continue; // nur versorgte, nicht gesperrte Geräte (Bremse gilt weiter)
      const tag = (await hex(`probe-inbox-ausw|${x.rc}|${key.id}${again ? '|' + Date.now() + '|' + Math.random() : ''}`)).slice(0, 40); if (key.tags.includes(tag)) continue;
      put.push({ key: key.id, tag, ring: 1, box: await K.seal(key.pub, auswertungPaket({ c: cid, ti: meta.ti, d: meta.d, rc: x.rc, bis: meta.bis })) }); // ring: Server klingelt per Push („pathfinder hat Post!“) // die zweite (und letzte) Stelle, die für die Inbox versiegelt
    }
  }
  if (put.length) await anon('stx_put', { gate: g, items: put });
  return { sent: put.length, n: new Set(put.map(p => p.key)).size, kids: new Set(put.map(p => keys.find(k => k.id === p.key)?.st)).size };
}
/** Textmitteilung in den Briefkasten: an alle Kinder des Kurses mit Briefkasten (sids = null) oder an einzelne (Kennungen im Kurs) */
export async function inboxMitteilung(H, cid, text, sids = null) {
  if (!darfMitteilen(H)) throw new Error('Mitteilungen dürfen vorerst nur Lehrkräfte mit Admin-Benachrichtigungen schicken.');
  const { K } = H, D = await loadClass(H, cid), want = sids ? new Set(sids) : null;
  const R = (D.roster || []).filter(r => r.st && !r.test && r.dev?.some(d => !d.x) && (!want || want.has(r.sid))); if (!R.length) return { sent: 0, kids: 0 };
  const g = await gate(H); if (!g) return { sent: 0, kids: 0, nokey: true };
  const at = Math.floor(Date.now() / 1000), id = Array.from(crypto.getRandomValues(new Uint8Array(8)), x => x.toString(16).padStart(2, '0')).join('');
  const P = mitteilungPaket({ c: cid, kz: H.S.user.kuerzel, tx: text, id, at, bis: at + MSG_TAGE * 86400 }); // einmal bauen: gleiche Mitteilung für alle Geräte
  const { keys, shared = [] } = await anon('stx_keys', { gate: g, ids: [...new Set(R.map(r => r.st))] }), SH = new Set(shared), put = [];
  for (const r of R) {
    if (SH.has(r.st)) continue;
    for (const key of keys.filter(k => k.st === r.st)) {
      if (!r.dev.some(d => d.k === key.id && !d.x)) continue;
      put.push({ key: key.id, tag: (await hex(`probe-inbox-msg|${id}|${key.id}`)).slice(0, 40), ring: 1, box: await K.seal(key.pub, mitteilungPaket(P)) }); // die dritte (und letzte) Stelle, die für ein Gerät versiegelt
    }
  }
  if (put.length) await anon('stx_put', { gate: g, items: put });
  return { sent: put.length, kids: new Set(put.map(p => keys.find(k => k.id === p.key)?.st)).size };
}
/** Im Hintergrund alle eigenen Kurse des Schuljahres versorgen (höchstens alle 10 Minuten je Sitzung) – neue Geräte, geleerter Safari-Speicher */
export async function inboxAll(H) {
  // gleich nach der Anmeldung bzw. dem Entsperren, danach alle 5 Minuten, solange probe offen ist – ohne dass die Lehrkraft einen Kurs öffnet
  const now = Date.now(), me = H.S.user?.id; if (H.S.inboxFor === me && now - H.S.inboxAt < 300e3) return; H.S.inboxAt = now; H.S.inboxFor = me;
  try { for (const c of (await H.api('ut_classes', { schuljahr: H.S.sj })).items || []) try { await inboxSync(H, c.id); } catch (e) { } } catch (e) { }
}
