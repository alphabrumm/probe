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

/** Admin-Bereich, Reiter „Lehrkräfte“: Karte „Konten bestätigen“ und „Namen verschlüsseln“ */
export async function adminCard(H, D, el, redraw) {
  const { S, K, api, esc, toast, withBusy, dialog } = H;
  let tk = null; try { tk = await teacherKey(H); } catch (e) { }
  const m = S.solMeta, T = tk ? await trustDoc(H, tk, m) : null;
  const real = D.users.filter(u => u.pub_key && !+u.must_setup);
  const st = new Map(); for (const u of real) st.set(u.id, T ? await accOk(H, T, m.kid, u) : false);
  const srv = u => 'name_srv' in u ? u.name_srv : u.name; // Klartext vom Server (api() hat den Namen evtl. schon aus der Liste eingesetzt)
  const open = real.filter(u => !st.get(u.id)), named = D.users.filter(u => srv(u));
  const nameOk = u => S.names?.get(lc(u.kuerzel)) === srv(u);
  const encN = S.names?.size || 0, plainN = D.names_enc ? 0 : named.length, allOk = named.length > 0 && named.every(nameOk);
  el.innerHTML = `<h2 style="margin-top:0">Konten bestätigen</h2>
    <p class="help">Den Lehrkräfte-Schlüssel (SOL, Stammklassen, Namen der Kolleg:innen) gibt probe nur an Konten weiter, die ein Admin bestätigt hat. Deine Unterschrift entsteht in deinem Browser – ein Konto, das jemand direkt in die Datenbank schreibt, bekommt den Schlüssel so nie. <b>Bestätige nur Konten, die du kennst.</b></p>
    ${!tk ? '<p class="err">Dir fehlt noch der Lehrkräfte-Schlüssel – bestätigen geht erst danach.</p>'
      : `<p>${T ? `<span class="chip good">Bestätigung aktiv</span> ${T.keys.length} Prüfschlüssel (${T.keys.map(x => esc(x.kuerzel)).join(', ')})` : '<span class="chip warn">noch nicht eingerichtet</span> Bis dahin bekommt jedes Konto den Schlüssel automatisch.'}</p>
      ${open.length ? `<p><b>${open.length} Konto${open.length === 1 ? '' : 'n'} noch nicht bestätigt:</b></p><div class="fl" style="display:flex;flex-wrap:wrap;gap:4px 14px">${open.map(u => `<label class="ck"><input type="checkbox" data-accu="${u.id}" checked> <b>${esc(u.kuerzel)}</b>${u.name ? ' · ' + esc(u.name) : ''}${+u.via_lti ? ' <span class="chip">über ByCS</span>' : ''}${u.acc_sig ? ' <span class="chip warn">neue Schlüssel oder neues Kürzel</span>' : ''}</label>`).join('')}</div>
        <div class="btns"><button class="btn pri" data-accgo>Ausgewählte bestätigen</button></div>` : `<p class="help">✓ Alle ${real.length} eingerichteten Konten sind bestätigt.</p>`}`}
    <h2 style="margin-top:24px">Namen der Lehrkräfte</h2>
    <p class="help">Auf dem Server soll nur das Kürzel stehen. Den Namen lesen nur Browser mit dem Lehrkräfte-Schlüssel; Schüler:innen sehen nie einen Namen.</p>
    ${D.names_enc ? `<p><span class="chip good">nur verschlüsselt</span> ${encN} Name${encN === 1 ? '' : 'n'} in der verschlüsselten Liste. Klartext-Namen auf dem Server: keine.</p>`
      : `<p>Klartext auf dem Server: <b>${plainN}</b> · verschlüsselte Liste: <b>${encN}</b>${encN ? ` (${named.filter(nameOk).length} von ${named.length} stimmen überein)` : ''}</p>
      <div class="btns"><button class="btn" data-nenc${tk ? '' : ' disabled'}>1 · Namen verschlüsseln</button><button class="btn" data-nchk${encN ? '' : ' disabled'}>Liste prüfen</button><button class="btn danger" data-nsw${allOk ? '' : ' disabled'}>2 · Klartext-Namen löschen</button></div>
      <p class="help">Schritt 1 legt die verschlüsselte Liste an; die Klartext-Namen bleiben noch stehen. Schritt 2 geht erst, wenn alle Namen übereinstimmen.</p>`}`;
  el.onclick = async ev => {
    const b = ev.target.closest('button'); if (!b) return;
    try {
      if (b.matches('[data-accgo]')) {
        const ids = [...el.querySelectorAll('[data-accu]')].filter(x => x.checked).map(x => +x.dataset.accu); if (!ids.length) return;
        await withBusy('Konten werden bestätigt …', () => confirmAccounts(H, real.filter(x => ids.includes(x.id))));
        toast(`✓ ${ids.length} Konto${ids.length === 1 ? '' : 'n'} bestätigt`); return redraw();
      }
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
        const c = prompt('Klartext-Namen aller Lehrkräfte auf dem Server löschen? Danach sehen nur Browser mit dem Lehrkräfte-Schlüssel die Namen.\n\nZur Bestätigung NAMEN VERSCHLÜSSELN eintippen:', ''); if (c == null) return;
        const r = await api('names_switch', { confirm: c.trim().toUpperCase() }); toast(`✓ ${r.n} Klartext-Name${r.n === 1 ? '' : 'n'} gelöscht`); return redraw();
      }
    } catch (er) { toast('⚠ ' + esc(er.message), 6000); }
  };
}
