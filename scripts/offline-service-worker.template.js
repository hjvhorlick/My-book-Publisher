/* Generated at build time by scripts/offline-worker-plugin.mjs. */
const PRECACHE = /*__OFFLINE_PRECACHE__*/;
const CACHE_PREFIX = 'book-publisher-offline-';
const CACHE_NAME = `${CACHE_PREFIX}${PRECACHE.version}`;
const scopeUrl = new URL(self.registration.scope);
const indexUrl = new URL('./index.html', scopeUrl).href;
const apiRoot = new URL('api/', scopeUrl).pathname;

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    // Atomic installation: an incomplete OCR/model pack never becomes active.
    await cache.addAll(PRECACHE.urls.map((url) => new URL(url, scopeUrl).href));
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names
      .filter((name) => name.startsWith(CACHE_PREFIX) && name !== CACHE_NAME)
      .map((name) => caches.delete(name)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== scopeUrl.origin || url.pathname.startsWith(apiRoot)) return;
  if (request.headers.has('range')) return;

  if (request.mode === 'navigate') {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE_NAME);
      return (await cache.match(indexUrl)) || fetch(request);
    })());
    return;
  }

  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);
    const cached = await cache.match(request);
    if (cached) return cached;
    const response = await fetch(request);
    if (response.ok && response.type === 'basic') {
      event.waitUntil(cache.put(request, response.clone()));
    }
    return response;
  })());
});
