// probe – Namen der Lehrkräfte verschlüsselt und Bestätigung der Konten durch den Admin (DB v53)
//
// Namen: Auf dem Server steht nur das Kürzel. Den Namen verschlüsselt der Browser für den Namens-Schlüssel (öffentlicher Teil npub);
// den privaten Teil öffnet nur, wer den Lehrkräfte-Schlüssel hat. Nach dem Anmelden entschlüsselt probe die Liste einmal
// (S.names: Kürzel → Name), api() setzt die Namen dann in jede Antwort ein (fillNames in probe.js).
// Konten: Der Admin unterschreibt Kürzel und öffentlichen Schlüssel jeder Lehrkraft; den Lehrkräfte-Schlüssel gibt ein Browser nur an
// unterschriebene Konten weiter (sol.js give). Die Prüfschlüssel der Admins liegen mit dem Lehrkräfte-Schlüssel verschlüsselt (trust_tk).
import { teacherKey, trustDoc, accOk, accMsg, giveNow } from './sol.js';

const lc = s => String(s || '').toLowerCase();

/** verschlüsselte Namensliste öffnen (nach dem Anmelden; ohne Lehrkräfte-Schlüssel bleibt es bei den Kürzeln) */
export async function load(H) {
  const { S, K, api } = H; S.names = null;
  if (!S.user || S.user.is_demo) return;
  const tk = await teacherKey(H); const m = S.solMeta; if (!tk || !m?.npriv_tk) return;
  const priv = await K.importPrivB64((await K.openExamDoc(tk, m.npriv_tk)).priv);
  const { items } = await api('tnames_list'), map = new Map();
  for (const x of items) {
    try { const o = await K.open(priv, x.enc); if (lc(o.k) === lc(x.kuerzel) && o.n) map.set(lc(x.kuerzel), String(o.n).slice(0, 80)); } catch (e) { } // falsches Kürzel: nicht übernehmen
  }
  S.names = map;
  const me = map.get(lc(S.user.kuerzel)); if (me) S.user.name = me;
}

/** Name für den Namens-Schlüssel versiegeln (null, wenn es noch keinen gibt) */
export async function sealName(H, npub, kuerzel, name) { return npub && name ? H.K.seal(npub, { k: kuerzel, n: name }) : null; }

/** Admin: eigener Prüfschlüssel, in der Liste der Prüfschlüssel eingetragen */
async function ensureSign(H) {
  const { S, K, api } = H;
  const tk = await teacherKey(H, true); if (!tk) throw new Error('Dir fehlt noch der Lehrkräfte-Schlüssel. Er kommt, sobald sich eine Kollegin oder ein Kollege anmeldet, der ihn schon hat.');
  let sk = await api('sign_key_get'), priv;
  if (sk.sign_pub && sk.sign_priv) { try { priv = (await K.open(S.priv, sk.sign_priv)).priv; } catch (e) { priv = null; } }
  if (!priv) { const n = await K.newSignKey(); await api('sign_key_save', { sign_pub: n.pub, sign_priv: await K.seal(S.keys.pub_key, { priv: n.priv }) }); sk = { sign_pub: n.pub }; priv = n.priv; }
  const m = S.solMeta; let T = await trustDoc(H, tk, m);
  if (!T) T = { v: 1, kid: m.kid, keys: [] };
  if (!T.keys.some(x => x.pub === sk.sign_pub)) {
    T.keys = T.keys.filter(x => x.uid !== S.user.id); T.keys.push({ uid: S.user.id, kuerzel: S.user.kuerzel, pub: sk.sign_pub, at: Date.now() });
    const r = await api('tk_meta_save', { trust_tk: await K.sealExamDoc(tk, T) }); m.trust_tk = r.trust_tk;
  }
  return { priv, tk, kid: m.kid, T };
}

/** Admin: Konten unterschreiben und den Lehrkräfte-Schlüssel gleich an sie weitergeben */
export async function confirmAccounts(H, users) {
  const s = await ensureSign(H), items = [];
  for (const u of users) items.push({ id: u.id, sig: await H.K.signMsg(s.priv, accMsg(s.kid, u)) });
  const r = await H.api('acc_sign', { items }); await giveNow(H); return r.n;
}
/** Admin: verschlüsselte Namensliste anlegen bzw. ergänzen (list: { id, kuerzel, name }) */
export async function encryptNames(H, list) {
  const { S, K, api } = H;
  const t = await teacherKey(H, true); if (!t) throw new Error('Dir fehlt der Lehrkräfte-Schlüssel.');
  const mm = S.solMeta;
  if (!mm.npub) { const kp = await K.newKeyPair(); const r = await api('tk_meta_save', { npub: kp.pub, npriv_tk: await K.sealExamDoc(t, { priv: await K.exportPrivB64(kp.priv) }) }); Object.assign(mm, { npub: r.npub, npriv_tk: r.npriv_tk }); }
  const items = []; for (const u of list) if (u.name) items.push({ id: u.id, enc: await K.seal(mm.npub, { k: u.kuerzel, n: u.name }) });
  if (items.length) await api('tname_save', { items });
  await load(H);
}

/** Stand der Bestätigung: { tk, T, real, open } – open = eingerichtete, aktive Konten ohne gültige Unterschrift */
export async function accState(H, D) {
  let tk = null; try { tk = await teacherKey(H); } catch (e) { }
  const m = H.S.solMeta, T = tk ? await trustDoc(H, tk, m) : null, real = D.users.filter(u => u.pub_key && !+u.must_setup && !u.off_at), open = [];
  for (const u of real) if (!(T && await accOk(H, T, m.kid, u))) open.push(u);
  return { tk, T, real, open };
}
const run = (H, fn) => async ev => { try { await fn(ev); } catch (er) { H.toast('⚠ ' + H.esc(er.message), 6000); } };
/** Admin → Lehrkräfte, ganz oben: Konten bestätigen (nur eine Zeile, wenn nichts zu tun ist) */
export function accCard(H, A, el, redraw) {
  const { esc, toast, withBusy } = H, { tk, T, real, open } = A;
  const why = `<details class="adm-more"><summary>Was bedeutet das?</summary><p class="help">Den Lehrkräfte-Schlüssel (SOL, Stammklassen, Namen der Kolleg:innen) gibt probe nur an Konten weiter, die ein Admin bestätigt hat. Deine Unterschrift entsteht in deinem Browser – ein Konto, das jemand direkt in die Datenbank schreibt, bekommt den Schlüssel so nie.${T ? ` Prüfschlüssel: ${T.keys.map(x => esc(x.kuerzel)).join(', ')}.` : ' Bis zur ersten Bestätigung bekommt jedes Konto den Schlüssel automatisch.'}</p></details>`;
  if (tk && T && !open.length) { el.className = 'adm-line'; el.innerHTML = `<span class="chip good">✓ Alle ${real.length} eingerichteten Konten sind bestätigt</span>${why}`; return; }
  el.className = 'card adm-todo';
  el.innerHTML = `<h2>${open.length ? `${open.length} ${open.length === 1 ? 'Konto' : 'Konten'} zu bestätigen` : 'Konten bestätigen'}</h2>
    ${!tk ? '<p class="err">Dir fehlt noch der Lehrkräfte-Schlüssel – bestätigen geht erst danach.</p>'
      : `${T ? '' : '<p><span class="chip warn">noch nicht eingerichtet</span> Mit deiner ersten Bestätigung geht es los.</p>'}
      <p><b>Bestätige nur Konten, die du kennst.</b></p>
      <div class="adm-acc">${open.map(u => `<label class="ck"><input type="checkbox" data-accu="${u.id}" checked> <span><b>${esc(u.kuerzel)}</b>${u.name ? ' · ' + esc(u.name) : ''}${+u.via_lti ? ' <span class="chip">über ByCS</span>' : ''}${u.acc_sig ? ' <span class="chip warn">neue Schlüssel oder neues Kürzel</span>' : ''}</span></label>`).join('')}</div>
      <div class="btns"><button class="btn pri" data-accgo>Ausgewählte bestätigen</button>${open.length > 3 ? '<button class="btn ghost" data-accall="1">alle</button><button class="btn ghost" data-accall="">keine</button>' : ''}</div>`}${why}`;
  el.onclick = run(H, async ev => {
    const b = ev.target.closest('button'); if (!b) return;
    if (b.dataset.accall != null) return el.querySelectorAll('[data-accu]').forEach(x => { x.checked = !!b.dataset.accall; });
    if (!b.matches('[data-accgo]')) return;
    const ids = [...el.querySelectorAll('[data-accu]')].filter(x => x.checked).map(x => +x.dataset.accu); if (!ids.length) { toast('Bitte mindestens ein Konto ankreuzen.'); return; }
    await withBusy('Konten werden bestätigt …', () => confirmAccounts(H, real.filter(x => ids.includes(x.id))));
    toast(`✓ ${ids.length} ${ids.length === 1 ? 'Konto' : 'Konten'} bestätigt`); return redraw();
  });
}
/** Admin → Lehrkräfte, unten: Namen der Lehrkräfte verschlüsseln */
export function namesCard(H, D, A, el, redraw, askText) {
  const { S, api, esc, toast, withBusy, dialog } = H, { tk } = A;
  const srv = u => 'name_srv' in u ? u.name_srv : u.name; // Klartext vom Server (api() hat den Namen evtl. schon aus der Liste eingesetzt)
  const named = D.users.filter(u => srv(u)), nameOk = u => S.names?.get(lc(u.kuerzel)) === srv(u);
  const encN = S.names?.size || 0, plainN = D.names_enc ? 0 : named.length, allOk = named.length > 0 && named.every(nameOk);
  const why = '<details class="adm-more"><summary>Was bedeutet das?</summary><p class="help">Auf dem Server soll nur das Kürzel stehen. Den Namen lesen nur Browser mit dem Lehrkräfte-Schlüssel; Schüler:innen sehen nie einen Namen.</p></details>';
  if (D.names_enc) { el.className = 'adm-line'; el.innerHTML = `<span class="chip good">✓ Namen nur verschlüsselt gespeichert</span><span class="help">${encN} Name${encN === 1 ? '' : 'n'} in der Liste</span>${why}`; return; }
  el.className = 'card';
  el.innerHTML = `<h2>Namen der Lehrkräfte verschlüsseln</h2>
      <p>Klartext auf dem Server: <b>${plainN}</b> · verschlüsselte Liste: <b>${encN}</b>${encN ? ` (${named.filter(nameOk).length} von ${named.length} stimmen überein)` : ''}</p>
      <div class="btns"><button class="btn" data-nenc${tk ? '' : ' disabled'}>1 · Namen verschlüsseln</button><button class="btn" data-nchk${encN ? '' : ' disabled'}>Liste prüfen</button><button class="btn danger" data-nsw${allOk ? '' : ' disabled'}>2 · Klartext-Namen löschen</button></div>
      <p class="help">Schritt 1 legt die verschlüsselte Liste an; die Klartext-Namen bleiben noch stehen. Schritt 2 geht erst, wenn alle Namen übereinstimmen.</p>${why}`;
  el.onclick = run(H, async ev => {
    const b = ev.target.closest('button'); if (!b) return;
    if (b.matches('[data-nenc]')) {
      await withBusy('Namen werden verschlüsselt …', () => encryptNames(H, named.map(u => ({ id: u.id, kuerzel: u.kuerzel, name: srv(u) }))));
      toast('✓ Verschlüsselte Namensliste angelegt'); return redraw();
    }
    if (b.matches('[data-nchk]')) {
      dialog('Verschlüsselte Namen prüfen', `<div class="scroll-x"><table class="t"><tr><th>Kürzel</th><th>Klartext (Server)</th><th>entschlüsselt</th><th></th></tr>
          ${named.map(u => `<tr><td><b>${esc(u.kuerzel)}</b></td><td>${esc(srv(u))}</td><td>${esc(S.names?.get(lc(u.kuerzel)) || '–')}</td><td>${nameOk(u) ? '✓' : '<span class="chip bad">fehlt</span>'}</td></tr>`).join('')}</table></div>`, { wide: true });
      return;
    }
    if (b.matches('[data-nsw]')) {
      const c = await askText('Klartext-Namen löschen', 'Zur Bestätigung NAMEN VERSCHLÜSSELN eintippen', '', { text: 'Die Klartext-Namen aller Lehrkräfte werden auf dem Server gelöscht. Danach sehen nur Browser mit dem Lehrkräfte-Schlüssel die Namen.', ok: 'Klartext-Namen löschen', danger: true }); if (c == null) return;
      const r = await api('names_switch', { confirm: c.trim().toUpperCase() }); toast(`✓ ${r.n} Klartext-Name${r.n === 1 ? '' : 'n'} gelöscht`); return redraw();
    }
  });
}
