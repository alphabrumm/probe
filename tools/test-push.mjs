// Prüft intern/push.php ohne Netz: Verschlüsselung (RFC 8291) lässt sich wie im Browser entschlüsseln, VAPID-Unterschrift (RFC 8292) ist gültig,
// nur Adressen bekannter Push-Dienste werden angenommen.  node tools/test-push.mjs
import { execFileSync } from 'node:child_process'; import { mkdtempSync, writeFileSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path';
const C = crypto.subtle, b64u = u => Buffer.from(u).toString('base64url'), unb64u = s => new Uint8Array(Buffer.from(s, 'base64url'));
let bad = 0; const ok = (c, t) => { console.log((c ? '✓ ' : '✗ ') + t); if (!c) bad++; };
const dir = mkdtempSync(join(tmpdir(), 'push-')), root = new URL('..', import.meta.url).pathname;
const ua = await C.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']), uaPub = new Uint8Array(await C.exportKey('raw', ua.publicKey)), auth = crypto.getRandomValues(new Uint8Array(16));
const ep = 'https://web.push.apple.com/QGuQyavXutnMbhwCZpsJ_yCNtIuXR';
writeFileSync(join(dir, 't.php'), `<?php function data_dir(){ return ${JSON.stringify(dir)}; } require ${JSON.stringify(root + 'intern/push.php')};
$ua = unb64u($argv[1]); $au = unb64u($argv[2]);
echo json_encode(['body' => base64_encode(push_encrypt('{"t":"post"}', $ua, $au)), 'hdr' => vapid_header($argv[3]), 'pub' => vapid_public(),
  'eps' => array_map('push_endpoint_ok', ['${ep}', 'https://fcm.googleapis.com/fcm/send/x', 'https://updates.push.services.mozilla.com/wpush/v2/x', 'https://wns2-par02p.notify.windows.com/w/?token=x',
    'https://evil.example/web.push.apple.com', 'http://web.push.apple.com/x', 'https://web.push.apple.com.evil.de/x', 'https://127.0.0.1/x', 'https://web.push.apple.com:8443/x', 'https://push.apple.com@evil.de/x'])]);`);
const R = JSON.parse(execFileSync('php', [join(dir, 't.php'), b64u(uaPub), b64u(auth), ep]).toString());
// entschlüsseln wie ein Browser
const B = new Uint8Array(Buffer.from(R.body, 'base64')), salt = B.slice(0, 16), rs = new DataView(B.buffer).getUint32(16), idl = B[20], asPub = B.slice(21, 21 + idl), ct = B.slice(21 + idl);
ok(rs === 4096 && idl === 65, 'Kopf: Datensatzgröße 4096, Absenderschlüssel 65 Byte');
const asKey = await C.importKey('raw', asPub, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
const ecdh = new Uint8Array(await C.deriveBits({ name: 'ECDH', public: asKey }, ua.privateKey, 256));
const hkdf = async (salt, ikm, info, len) => new Uint8Array(await C.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, await C.importKey('raw', ikm, 'HKDF', false, ['deriveBits']), len * 8));
const cat = (...a) => { const o = new Uint8Array(a.reduce((n, x) => n + x.length, 0)); let i = 0; for (const x of a) { o.set(x, i); i += x.length; } return o; }, te = s => new TextEncoder().encode(s);
const ikm = await hkdf(auth, ecdh, cat(te('WebPush: info\0'), uaPub, asPub), 32);
const cek = await hkdf(salt, ikm, te('Content-Encoding: aes128gcm\0'), 16), nonce = await hkdf(salt, ikm, te('Content-Encoding: nonce\0'), 12);
let pt = null; try { pt = new Uint8Array(await C.decrypt({ name: 'AES-GCM', iv: nonce }, await C.importKey('raw', cek, 'AES-GCM', false, ['decrypt']), ct)); } catch (e) { }
ok(pt && new TextDecoder().decode(pt) === '{"t":"post"}\x02', 'Inhalt lässt sich mit dem Geräteschlüssel entschlüsseln (nur {"t":"post"} – Text der Mitteilung steht fest im Service Worker)');
// VAPID
const m = R.hdr.match(/^vapid t=([^.]+)\.([^.]+)\.([^,]+), k=([A-Za-z0-9_-]+)$/); ok(!!m && m[4] === R.pub, 'Authorization: vapid t=…, k=<öffentlicher Schlüssel>');
const claims = JSON.parse(Buffer.from(m[2], 'base64url')); ok(claims.aud === 'https://web.push.apple.com' && claims.exp > Date.now() / 1000 && claims.exp < Date.now() / 1000 + 86400 && /^https:\/\//.test(claims.sub), 'JWT: aud = Push-Dienst, exp < 24 h, sub gesetzt');
const vk = await C.importKey('raw', unb64u(R.pub), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
ok(await C.verify({ name: 'ECDSA', hash: 'SHA-256' }, vk, unb64u(m[3]), te(m[1] + '.' + m[2])), 'JWT-Unterschrift (ES256) gültig');
ok(JSON.stringify(R.eps) === JSON.stringify([true, true, true, true, false, false, false, false, false, false]), 'nur Adressen von Apple, Google, Mozilla, Microsoft (https, Port 443): ' + R.eps.join(','));
// mehrere Durchläufe (Unterschrift mit führenden Nullen)
let allOk = true; for (let i = 0; i < 40; i++) { const r = JSON.parse(execFileSync('php', [join(dir, 't.php'), b64u(uaPub), b64u(auth), ep]).toString()); const q = r.hdr.match(/t=([^.]+)\.([^.]+)\.([^,]+),/); if (!(await C.verify({ name: 'ECDSA', hash: 'SHA-256' }, vk, unb64u(q[3]), te(q[1] + '.' + q[2])))) allOk = false; }
ok(allOk, '40 weitere Unterschriften gültig (gleicher Schlüssel bleibt in data/vapid.json)');
console.log(bad ? `\n${bad} Fehler` : '\nPush in Ordnung.'); process.exit(bad ? 1 : 0);
