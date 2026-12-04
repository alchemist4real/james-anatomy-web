const CACHE_STATIC = 'ja-static-v1';
const CACHE_PLATES = 'ja-plates-v1';

const APP_SHELL = [
  '/',
  '/index.html',
  '/manifest.webmanifest',
  '/favicon.svg',
  '/assets/data/cards.json',
  '/assets/data/taxonomy.json',
  '/assets/data/dafstruk.json',
  '/assets/mounts.json',
  '/wasm/sql-wasm.wasm',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_STATIC)
      .then((cache) => cache.addAll(APP_SHELL).catch(() => undefined))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k !== CACHE_STATIC && k !== CACHE_PLATES)
            .map((k) => caches.delete(k)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);

  // Cache-first for Netter plates (local or mounted CDN)
  if (url.pathname.includes('/assets/plates/') || url.pathname.endsWith('.webp')) {
    event.respondWith(
      caches.open(CACHE_PLATES).then(async (cache) => {
        const cached = await cache.match(request);
        if (cached) return cached;
        const resp = await fetch(request);
        if (resp.ok || resp.type === 'opaque') {
          cache.put(request, resp.clone());
        }
        return resp;
      }),
    );
    return;
  }

  // Network-first fallback to cache for HTML navigation
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request).catch(() => caches.match('/index.html')),
    );
    return;
  }

  // Stale-while-revalidate for static assets & JSON data
  if (url.origin === self.location.origin) {
    event.respondWith(
      caches.open(CACHE_STATIC).then(async (cache) => {
        const cached = await cache.match(request);
        const networkPromise = fetch(request)
          .then((resp) => {
            if (resp.ok) cache.put(request, resp.clone());
            return resp;
          })
          .catch(() => cached);
        return cached || networkPromise;
      }),
    );
  }
});
