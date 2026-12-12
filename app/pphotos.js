/* Prüfungen: Fotos handschriftlicher Lösungen liegen getrennt (Tabelle pphotos, je Foto verschlüsselt für die Lehrkraft).
   In den Antworten steht nur { img: 'ref:<h>' }; exam_results/adm_exam_blob liefern je Teilnehmer photos: [{ h, enc }].
   resolvePhotos setzt die Bilder im Browser wieder ein – danach sieht alles aus wie früher (Foto direkt in der Antwort). */
const REF_RE = /^ref:([0-9a-f]{32})$/;
export async function resolvePhotos(ans, photos, open) {
  if (!ans || typeof ans !== 'object' || Array.isArray(ans)) return ans;
  const need = Object.values(ans).filter(v => v && typeof v === 'object' && REF_RE.test(v.img || ''));
  if (!need.length) return ans;
  const enc = new Map((photos || []).map(p => [p.h, p.enc])), cache = new Map(), out = { ...ans };
  for (const [k, v] of Object.entries(ans)) {
    const m = v && typeof v === 'object' && REF_RE.exec(v.img || ''); if (!m) continue;
    if (!cache.has(m[1])) { let img = ''; try { const o = enc.has(m[1]) ? await open(enc.get(m[1])) : null; img = typeof o?.img === 'string' ? o.img : ''; } catch (e) { } cache.set(m[1], img); }
    out[k] = { ...v, img: cache.get(m[1]) };
  }
  return out;
}
