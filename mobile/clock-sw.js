// write-version.mjs supplies the exact clock document and its hashed dependencies.
const prefix = 'chesson-clock-';
const cacheName = prefix + revision;
const clockPage = '/clock/index.html';
const entries = new Set(['/', '/index.html', '/main', '/main/', '/create-room', '/create-room/', '/clock', '/clock/', clockPage]);

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(cacheName);
    await cache.addAll(assets.map(path => new Request(path, { cache: 'reload' })));
    await cache.put(clockPage, new Response(clockHTML, {
      headers: { 'Content-Type': 'text/html; charset=utf-8' },
    }));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(key => key.startsWith(prefix) && key !== cacheName)
      .map(key => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin) return;

  if (request.mode === 'navigate' && entries.has(url.pathname)) {
    // The fallback renders the offline home or the clock based on the requested URL.
    const offline = () => caches.match(clockPage, { cacheName });
    event.respondWith(self.navigator.onLine === false
      ? offline()
      : fetch(request, { cache: 'no-store' }).catch(offline));
  } else if (assets.includes(url.pathname) && !url.search) {
    event.respondWith(caches.match(request, { cacheName }).then(hit => hit || fetch(request)));
  }
});
