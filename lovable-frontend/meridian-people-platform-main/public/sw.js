const STATIC_CACHE = 'meridian-static-v1';

self.addEventListener('install', (event) => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) {
      if (key.startsWith('meridian-static-') && key !== STATIC_CACHE) await caches.delete(key);
    }
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return;

  // Never cache documents, session state, account pages, or API responses.
  if (request.mode === 'navigate' || url.pathname === '/login' || url.pathname.startsWith('/workspace/')) return;
  if (!url.pathname.startsWith('/assets/')) return;

  event.respondWith((async () => {
    const cache = await caches.open(STATIC_CACHE);
    const cached = await cache.match(request);
    const network = fetch(request).then((response) => {
      if (response.ok && response.type === 'basic') void cache.put(request, response.clone());
      return response;
    });
    return cached || network;
  })());
});
