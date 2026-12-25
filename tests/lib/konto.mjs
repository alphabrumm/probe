// probe – Testumgebung: Konten, die genau wie der Browser mit api.php reden (echte Verschlüsselung aus app/crypto.js, erfundene Namen).
import * as K from '../../app/crypto.js';
import { splitExam, ensureKeys } from '../../vendor/pathfinder/core/pfsplit.js';
export { K };

/** Eine Sitzung: api('aktion', {…}) → Antwort; wirft mit .status und .antwort. roh() liefert { status, text, j } ohne Ausnahme. */
export class Sitzung {
  constructor(url) { this.url = url; this.cookie = ''; this.csrf = ''; }
  async roh(a, daten = {}, { kopf = {}, body } = {}) {
    const r = await fetch(this.url + 'api.php', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Probe-CSRF': this.csrf, ...(this.cookie ? { Cookie: this.cookie } : {}), ...kopf }, body: body ?? JSON.stringify({ a, ...daten }) });
    for (const c of r.headers.getSetCookie()) if (/^probe_sid=/.test(c)) this.cookie = c.split(';')[0];
    const text = await r.text(); let j = null; try { j = JSON.parse(text); } catch (e) { }
    return { status: r.status, text, j, kopf: r.headers };
  }
  async api(a, daten = {}) {
    const r = await this.roh(a, daten); if (r.j?.csrf) this.csrf = r.j.csrf;
    if (!r.j?.ok) throw Object.assign(new Error(`${a}: ${r.status} ${r.j?.error || r.text.slice(0, 200)}`), { status: r.status, antwort: r.j });
    return r.j;
  }
}
/** Schlüsselsatz, wie ihn der Browser beim Einrichten erzeugt */
async function schluessel(pw) {
  const salt = K.randomSalt(), { auth, key } = await K.fromPassword(pw, salt), kp = await K.newKeyPair(), code = K.newRecoveryCode(), rec_salt = K.randomSalt();
  return { code, priv: kp.priv, pub: kp.pub, felder: { salt, auth, pub_key: kp.pub, priv_pw: await K.wrapPriv(kp.priv, key), rec_salt, priv_rec: await K.wrapPriv(kp.priv, await K.fromRecovery(code, rec_salt)) } };
}
export class Konto extends Sitzung {
  seal(d) { return K.seal(this.pub, d); }
  open(s) { return K.open(this.priv, s); }
  async anmelden(kuerzel, pw) {
    const { salt } = await this.api('prelogin', { kuerzel }), { auth, key } = await K.fromPassword(pw, salt), r = await this.api('login', { kuerzel, auth });
    Object.assign(this, { kuerzel, pw, user: r.user }); if (!r.user.must_setup) { this.priv = await K.unwrapPriv(r.keys.priv_pw, key); this.pub = r.keys.pub_key; } return r;
  }
}
export async function admin(U, kuerzel = 'admin', pw = 'admin-passwort-1') {
  const A = new Konto(U.url), s = await schluessel(pw), r = await A.api('setup_admin', { kuerzel, name: 'Ada Admin', ...s.felder });
  await A.api('rec_confirm'); await A.api('set_prefs', { prefs: { willkommen: true } }); return Object.assign(A, { kuerzel, pw, user: r.user, priv: s.priv, pub: s.pub, code: s.code });
}
/** Lehrkraft: vom Admin angelegt, Startpasswort, dann eigenes Passwort – wie im echten Ablauf. mehr: Felder für user_save (is_berater, fachleitung …) */
export async function lehrkraft(A, kuerzel, { name = 'Lehrkraft ' + kuerzel, faecher = ['Physik'], prefs = {}, ...mehr } = {}) {
  const cat = await A.api('catalog'), alle = cat.alle_faecher || cat.faecher, start = K.startPassword(), salt = K.randomSalt(), { auth } = await K.fromPassword(start, salt);
  await A.api('user_save', { kuerzel, name, salt, auth, faecher: faecher.map(n => +alle.find(f => f.name === n).id), ...mehr });
  const L = new Konto(A.url); await L.anmelden(kuerzel, start);
  const pw = `passwort-${kuerzel}-1`, s = await schluessel(pw), r = await L.api('setup_keys', s.felder);
  await L.api('rec_confirm');
  await L.api('set_prefs', { prefs: { willkommen: true, pruefungen: true, unterricht: true, coaching: true, sol: true, notizen: true, umfragen: true, ...prefs } });
  return Object.assign(L, { kuerzel, pw, name, user: r.user, priv: s.priv, pub: s.pub, code: s.code });
}
export const KLASSE = [['Anna', 'Alm'], ['Berti', 'Brehm'], ['Chiara', 'Christ'], ['Dennis', 'Dörfler'], ['Emma', 'Eck'], ['Max Anton', 'Müller-Lüdenscheidt']].map(([v, n], i) => ({ v, n, sid: 'kind' + i + 'x' }));
export async function fachId(L, name = 'Physik') { const c = await L.api('catalog'); return +(c.alle_faecher || c.faecher).find(f => f.name === name).id; }
export async function kurs(L, { name = '7d', fach = 'Physik', liste = KLASSE, ...mehr } = {}) {
  const r = await L.api('cl_save', { name, fach_id: await fachId(L, fach), roster_enc: await L.seal(liste), roster_n: liste.length, ...mehr }); return r.class?.id ?? r.id;
}
export const heute = (d = 0) => new Date(Date.now() + d * 864e5).toLocaleDateString('sv', { timeZone: 'Europe/Berlin' });

/** kleine Prüfung mit einer Aufgabe je Grundtyp, 10 Punkte */
export const pruefungsDoc = () => ({ v: 2, id: 'pftest' + Math.random().toString(36).slice(2, 8), form: 'pruefung', design: { pal: 3, font: 'schlicht', shape: 'rund', hero: 'logo', heroImg: '' }, kicker: 'Physik', title: 'Testprüfung Magnete', subtitle: '', goals: [], rank: '', anim: {}, typeLines: [], pointsOn: true,
  cert: { on: false, need: 'immer', pct: 80, text: '', show: {} }, stations: [{ id: 'sA', title: 'Teil A', sub: '', check: false, blocks: [
    { id: 'q1', type: 'quiz', pts: 2, qs: [{ q: 'Welcher Stoff wird angezogen?', opts: [{ t: 'Eisen', ok: true }, { t: 'Kupfer' }, { t: 'Holz' }] }, { q: 'Wo ist die Kraft am größten?', opts: [{ t: 'an den Polen', ok: true }, { t: 'in der Mitte' }] }] },
    { id: 'g1', type: 'gap', pts: 2, title: 'Pole', bank: false, extra: [], heft: false, sub: '', html: 'Ein Magnet hat einen [[Nordpol]] und einen [[Südpol]].' },
    { id: 'k1', type: 'task', pts: 2, title: 'Zerbrochener Magnet', html: 'Wie viele Pole haben beide Bruchstücke zusammen?', answer: '4|vier', answerPh: 'Anzahl', solution: 'GEHEIME-LOESUNG', img: '' },
    { id: 'e1', type: 'essay', pts: 4, title: 'Eisennagel', html: 'Erkläre, warum der Nagel angezogen wird.', lines: 5, img: '', rubric: [{ t: 'GEHEIM-ERWARTUNG', p: 4 }], solution: 'GEHEIME-LOESUNG' }] }] });
/** Prüfung anlegen und fertigstellen. → { id, k (Prüfungsschlüssel), key (Lösungsschlüssel), student } */
export async function pruefung(L, class_id, { doc = pruefungsDoc(), fertig = true, ...mehr } = {}) {
  const e = (await L.api('exam_save', { class_id, klasse: '7d', fach_id: await fachId(L), datum: heute(), art: 'Kurzarbeit', dauer: 20, pin_on: true, erwartet: 0, ...mehr })).exam;
  const k = K.newExamKey(); await L.api('exam_skey', { id: e.id, skey_enc: await L.seal({ k }) });
  ensureKeys(doc); const { student, key } = splitExam(doc);
  await L.api('exam_draft', { id: e.id, draft_enc: await L.seal(doc), titel: doc.title, aufgaben: 4, punkte: 10, ...(fertig ? { fertig: 1, key_enc: await L.seal(key), student_enc: await K.sealExamDoc(k, student) } : {}) });
  return { id: e.id, k, key, student, doc };
}
export const starten = async (L, id) => (await L.api('exam_state', { id, to: 'offen' })).exam;
/** Prüfling ohne Konto: meldet sich mit Code und PIN an */
export class Pruefling extends Sitzung {
  async anmelden({ code, pin, k, v, n }) {
    const i = await this.api('p_info', { code }); this.pub = i.pub_key; this.code = code; this.rc = K.resultCode();
    this.identity_enc = await K.seal(this.pub, { v, n, rc: this.rc });
    const r = await this.api('p_join', { code, pin, identity_enc: this.identity_enc }); this.token = r.token; this.pid = r.pid; if (k) this.doc = await K.openExamDoc(k, r.doc_enc); return r;
  }
  async speichern(answers, final = false, mehr = {}) { return this.api('p_save', { code: this.code, token: this.token, answers_enc: await K.seal(this.pub, { answers, at: Date.now() }), refs: [], final: final ? 1 : 0, ...mehr }); }
}
export async function wirft(p) { try { await p; } catch (e) { return e.status || e.message; } return null; }
