/* MetrePi service worker — app-shell caching, network-first for everything else.
 * No offline data sync; realtime (PeerJS) and routing (OSRM) need network. */
const CACHE = 'metrepi-shell-v4';
const SHELL = ['./', './index.html', './manifest.webmanifest', './favicon.svg'];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  // Never cache cross-origin APIs (OSRM, Nominatim, PeerJS, OSM tiles).
  if (url.origin !== self.location.origin) return;

  // Brand images (logo/icons) are never runtime-cached: a logo refresh must
  // appear immediately instead of lingering in the SW cache.
  const isBrandImage = url.pathname.includes('metrepi-logo') || url.pathname.includes('/icons/');
  event.respondWith(
    fetch(request)
      .then((res) => {
        if (!isBrandImage) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(request, copy)).catch(() => {});
        }
        return res;
      })
      .catch(() => caches.match(request).then((m) => m ?? caches.match('./index.html'))),
  );
});

/* Web push (needs a push server to send) + notification clicks for bus reminders. */
self.addEventListener('push', (event) => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch (e) { data = { body: event.data ? event.data.text() : '' }; }
  const title = data.title || 'MetrePi';
  event.waitUntil(self.registration.showNotification(title, {
    body: data.body || 'A bus reminder or update',
    icon: './icons/icon-192.png',
    badge: './icons/icon-192.png',
    tag: data.tag,
    data: { url: data.url || './' },
  }));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = (event.notification.data && event.notification.data.url) || './';
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
      for (const c of list) {
        if ('focus' in c) { c.navigate(url); return c.focus(); }
      }
      return self.clients.openWindow(url);
    }),
  );
});
