// pathfinder (play.html): Service Worker nur für Push-Mitteilungen des Briefkastens. Kein Zwischenspeicher, keine eigenen Netzanfragen.
// Der Text steht hier fest – der Server weiß nicht, was im Päckchen liegt, und schickt nur ein Klingeln (Inhalt {"t":"post"}).
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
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
