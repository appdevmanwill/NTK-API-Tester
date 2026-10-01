/**
 * NTK API Tester service worker.
 *
 * Stale-bundle prevention strategy:
 *   - NAVIGATION requests (the app shell) are NETWORK-FIRST: a Firebase
 *     redeploy is picked up on the next visit/load instead of serving an
 *     obsolete cached index.html. The network copy is cached on success.
 *   - Hashed /assets/** stay CACHE-FIRST (immutable by definition).
 *   - API calls and non-GETs are never cached.
 *   - A new worker activates promptly (skipWaiting on install) and the page
 *     offers an explicit "Update available — Reload" prompt (see main.tsx).
 *     The reload only ever happens on the user's click — no reload loops.
 */
const CACHE_NAME = 'ntk-api-tester-v2';
const STATIC_SHELL = [
  '/',
  '/index.html',
  '/manifest.json',
  '/icon.svg',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(STATIC_SHELL))
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

// Explicit update activation requested by the page (user clicked Reload).
self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  // Never cache API calls or sensitive data.
  if (new URL(request.url).pathname.includes('/api/')) return;

  // App shell / navigations: NETWORK-FIRST so deploys are picked up.
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response.ok) {
            const clone = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put('/', clone));
          }
          return response;
        })
        .catch(() =>
          caches.match(request).then((cached) =>
            cached || caches.match('/') || Response.error()
          )
        )
    );
    return;
  }

  // Static assets (content-hashed): CACHE-FIRST is safe and fast.
  event.respondWith(
    caches.match(request).then((cached) => {
      const fetched = fetch(request).then((response) => {
        if (response.ok) {
          const clone = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(request, clone));
        }
        return response;
      }).catch(() => cached);
      return cached || fetched;
    })
  );
});
