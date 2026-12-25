// probe – Testumgebung: ein Konto mit etwas in jedem Bereich (Kurs, Einheit mit Abgabe, Prüfungen, Coaching, Umfrage, Notiz, Lernpaket, Jahresplan, SOL).
import { createHash } from 'node:crypto';
import { REFLEXION, GESPRAECH } from '../../app/cvorlagen.js';
import * as T from './konto.mjs';
const { K } = T;
export const sha = s => createHash('sha256').update(s).digest('hex');
export const b64 = o => Buffer.from(typeof o === 'string' ? o : JSON.stringify(o)).toString('base64url');

/** kleiner Lernpfad mit einer Quizfrage (Antworten a/b/c) */
export const lernpfad = (form = 'lernpfad') => ({ v: 2, id: 'lp' + Math.random().toString(36).slice(2, 10), form, design: { pal: 3, font: 'schlicht', shape: 'rund', hero: 'logo', heroImg: '' }, kicker: 'Physik', title: 'Magnete', subtitle: '', goals: [], rank: '', anim: {}, typeLines: [], pointsOn: true, cert: { on: false, need: 'immer', pct: 80, text: '', show: {} },
  stations: [{ id: 's1', title: 'Pole', sub: '', check: false, blocks: [{ id: 'q1', type: 'quiz', pts: 2, qs: [{ q: 'Welcher Stoff?', opts: [{ t: 'Eisen', ok: true }, { t: 'Kupfer' }] }, { q: 'Wie viele Pole?', opts: [{ t: 'zwei', ok: true }, { t: 'einer' }] }] }] }, { id: 's2', title: 'Feld', sub: '', check: false, blocks: [{ id: 'g1', type: 'gap', pts: 2, title: 'Pole', bank: false, extra: [], heft: false, sub: '', html: 'Ein Magnet hat einen [[Nordpol]].' }] }] });
/** Kursschlüssel (einmal je Kurs) */
export async function kursschluessel(L, id) { const k = K.newExamKey(); await L.api('ut_key', { id, ukey_enc: await L.seal({ k }) }); return k; }
export async function einheit(L, id, k, { doc = lernpfad(), form = doc.form, title = 'Magnete', ...mehr } = {}) { return (await L.api('ut_start', { id, title, form, doc_enc: await K.sealExamDoc(k, doc), ...mehr })).id; }
/** persönlicher QR-Code: → Teil hinter play.html und das Geheimnis */
export async function qr(L, id, k, r) { const s = K.newExamKey(); await L.api('ut_qr', { id, items: [{ sid: r.sid, qr_hash: sha(s) }] }); return { s, adresse: `play.html#u=${id}.${s}.${k}.${encodeURIComponent(r.v + '|' + r.n)}` }; }
/** Tafel-Code mit PIN */
export async function tafel(L, id, k, pin = '1234') { const s = K.newExamKey(); await L.api('ut_tafel', { id, hash: sha(s), pin_hash: sha(s + '|' + pin) }); return { s, pin, adresse: `play.html#t=${id}.${s}.${k}` }; }

/** Lernplan (SOL) der Klasse mit einem Auftrag für alle */
export async function lernplan(L, { name = '7d', tk = K.newExamKey() } = {}) {
  await L.api('sol_key_init', { kid: 'k' + sha(tk).slice(0, 12), key_enc: await L.seal({ k: tk }) });
  const k = K.newExamKey(), id = (await L.api('sol_create', { name, roster_enc: await L.seal(T.KLASSE), roster_n: T.KLASSE.length, ukey_enc: await L.seal({ k }), sol_key_tk: await K.sealExamDoc(tk, { k }), sol_roster_tk: await K.sealExamDoc(tk, T.KLASSE) })).id;
  const task = (await L.api('sol_task_save', { id, targets: T.KLASSE.map(r => r.sid), due: Math.round(Date.now() / 1000) + 2 * 86400, minutes: 15, late_ok: false, data_enc: await K.sealExamDoc(k, { t: 'Seite 12', x: 'Nummer 3', f: 'Physik', l: [] }) })).id;
  return { id, k, task };
}
export async function bestand(L, klasse = '7d') {
  const B = { kurs: await T.kurs(L) }; B.k = await kursschluessel(L, B.kurs); B.unit = await einheit(L, B.kurs, B.k, { lz: { dauer: 45, still: 10, presi: 0 } });
  const q = await qr(L, B.kurs, B.k, T.KLASSE[0]), S = new T.Sitzung(L.url); B.token = (await S.api('ut_pair', { class: B.kurs, secret: q.s })).token;
  await S.api('ut_save', { token: B.token, unit: B.unit, data_enc: await L.seal({ prog: {} }), mine_enc: await K.sealExamDoc(B.k, {}), submit: 1 });
  const p1 = await T.pruefung(L, B.kurs), e1 = await T.starten(L, p1.id), P = new T.Pruefling(L.url);
  await P.anmelden({ code: e1.code, pin: e1.pin, k: p1.k, v: 'Anna', n: 'Alm' }); await P.speichern({ q1: [0, 0] }, true); await L.api('exam_state', { id: p1.id, to: 'beendet' });
  await L.api('exam_grading', { id: p1.id, grading_enc: await L.seal({ v: 1 }) });
  const p2 = await T.pruefung(L, B.kurs); await T.starten(L, p2.id); B.exam = p1.id; B.laufend = p2.id;
  const kp = await K.newKeyPair(), kids = T.KLASSE.map((r, i) => ({ ...r, t: 'token' + i + L.kuerzel }));
  const c = (await L.api('c_save', { klasse: '7d', titel: 'Lerncoaching', vorlage: REFLEXION[0].id, gbogen: GESPRAECH[0].id, roster_enc: await K.seal(kp.pub, kids), roster_n: kids.length, tids: kids.map(x => sha('probe-coaching|' + x.t)), pub_key: kp.pub, key_enc: await L.seal({ x: 1 }) })).coaching;
  B.coaching = c.id; B.ccode = c.code; B.kids = kids; await L.api('c_note', { id: c.id, tid: sha('probe-coaching|' + kids[0].t), note_enc: await L.seal({ v: 1 }) });
  B.umfrage = (await L.api('u_save', { gruppe: '7d', titel: 'Feedback', mode: 'tafel' })).survey.id;
  await L.api('t_save', { enc: await L.seal({ v: 1, text: 'Gespräch' }), datum: T.heute() });
  B.paket = (await L.api('lp_save', { title: 'Magnete', form: 'lernpfad', doc_enc: await L.seal(lernpfad()) })).id;
  B.plan = (await L.api('jp_save', { enc: await K.sealExamDoc(K.newExamKey(), {}), key: await L.seal({ k: 1 }) })).id;
  B.sol = await lernplan(L, { name: klasse }); return B;
}
