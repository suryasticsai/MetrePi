/* MetrePi service worker — app-shell caching, network-first for everything else.
 * No offline data sync; realtime (PeerJS) and routing (OSRM) need network. */
const CACHE = 'metrepi-shell-v3';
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
