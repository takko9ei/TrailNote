/* TrailNote service worker. Never stores observation data or arbitrary HTTP responses. */
importScripts('./offline-assets.js');

const scope = new URL(self.registration.scope);
const cachePrefix = `trailnote-static:${scope.pathname}:`;
const cacheName = cachePrefix + self.TRAILNOTE_OFFLINE.version;
const shell = new URL('index.html', scope).href;
const integrity = new Map(self.TRAILNOTE_OFFLINE.assets.map(([name, hash]) => [new URL(name, scope).href, `sha256-${hash}`]));

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(cacheName);
    try {
      const requests = [...integrity].map(([url, digest]) => new Request(url, {
        cache: 'reload', credentials: 'same-origin', redirect: 'error', integrity: digest,
      }));
      await cache.addAll(requests);
    } catch (error) {
      await caches.delete(cacheName);
      throw error;
    }
    // Deliberately do not skipWaiting: old tabs keep their current build and any unsaved edits.
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) if (key.startsWith(cachePrefix) && key !== cacheName) await caches.delete(key);
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET' || request.headers.has('Range')) return;
  const url = new URL(request.url);
  if (url.origin !== scope.origin) return;

  // Hash navigation needs only the scope's entry document; unknown routes or private endpoints
  // are left alone. No runtime cache is written here, even when the fallback reaches the network.
  const appNavigation = request.mode === 'navigate' &&
    (url.pathname === scope.pathname || url.pathname === new URL(shell).pathname);
  const key = appNavigation ? shell : url.href;
  if (!integrity.has(key)) return;
  event.respondWith((async () => {
    try {
      const cached = await (await caches.open(cacheName)).match(key);
      if (cached) return cached;
    } catch { /* Storage may be disabled. Try the normal request. */ }
    return fetch(request);
  })());
});
