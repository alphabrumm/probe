// pathfinder (play.html): Service Worker für Push-Mitteilungen des Briefkastens und als Zwischenspeicher für Programmdateien.
// Zwischenspeicher: nur eigene .js/.css mit Versionsnummer (?v=… setzt der Deploy bei jedem Stand neu) – nie Daten, Seiten oder API-Antworten.
// Eine Datei mit derselben Versionsnummer ändert sich nie; nach einem Deploy heißen alle Verweise anders und werden neu geladen.
// Der Text steht hier fest – der Server weiß nicht, was im Päckchen liegt, und schickt nur ein Klingeln (Inhalt {"t":"post"}).
self.addEventListener('install', () => self.skipWaiting());
const CODE = 'pf-code-1';
self.addEventListener('activate', e => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k.startsWith('pf-code-') && k !== CODE) await caches.delete(k);
  await self.clients.claim();
})()));
self.addEventListener('fetch', e => {
  const r = e.request; if (r.method !== 'GET') return;
  const u = new URL(r.url);
  if (u.origin !== self.location.origin || !/\.(js|css)$/.test(u.pathname) || !/^v=[\w.-]+$/.test(u.search.slice(1))) return; // alles andere wie ohne Service Worker
  e.respondWith((async () => {
    const c = await caches.open(CODE), hit = await c.match(r, { ignoreVary: true });
    if (hit) return hit;
    const res = await fetch(r);
    if (res.ok && res.type === 'basic') {
      const copy = res.clone();
      e.waitUntil((async () => { // ältere Fassungen derselben Datei entfernen, dann die neue ablegen
        for (const k of await c.keys()) { const ku = new URL(k.url); if (ku.pathname === u.pathname && ku.search !== u.search) await c.delete(k); }
        await c.put(r, copy);
      })().catch(() => { }));
    }
    return res;
  })());
});
self.addEventListener('push', e => {
  e.waitUntil(Promise.all([
    self.registration.showNotification('pathfinder hat Post!', { tag: 'pf-post', renotify: true, icon: 'app/pf-icon-180.png', badge: 'app/pf-icon-180.png' }),
    self.navigator.setAppBadge ? self.navigator.setAppBadge().catch(() => { }) : null
  ]));
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil((async () => {
    const L = await self.clients.matchAll({ type: 'window', includeUncontrolled: true }), c = L.find(x => /\/play\.html/.test(x.url));
    if (c) { await c.focus(); c.postMessage({ t: 'post' }); return; }
    await self.clients.openWindow('play.html');
  })());
});
