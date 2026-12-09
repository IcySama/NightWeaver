/// <reference lib="webworker" />
// NightWeaver service worker. The build fills in the version and precache list (see vite.config.ts).
//
// What it caches: only the app itself (HTML shell, scripts, styles, fonts, icons), so the app opens
// instantly and shows a friendly screen when the server is unreachable. It never caches /api/
// responses: chats, characters and avatars stay on the server and are never written to the
// phone's cache storage.

const VERSION = __VERSION__;
const PRECACHE = __PRECACHE__;
const SHELL = '/index.html';
const CACHE = `nightweaver-${VERSION}`;

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll([SHELL, ...PRECACHE])));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(keys.filter((k) => k.startsWith('nightweaver-') && k !== CACHE).map((k) => caches.delete(k)));
      await self.clients.claim();
    })(),
  );
});

// The page asks the waiting worker to take over when the user taps "Update".
self.addEventListener('message', (event) => {
  if (event.data === 'skip-waiting') self.skipWaiting();
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return;

  if (request.mode === 'navigate') {
    event.respondWith(networkFirstShell(request));
  } else if (url.pathname.startsWith('/assets/')) {
    // Hashed file names never change content, so the cache is always right.
    event.respondWith(cacheFirst(request));
  } else {
    event.respondWith(staleWhileRevalidate(request, event));
  }
});

async function networkFirstShell(request) {
  try {
    const res = await fetch(request);
    if (res.ok) {
      const cache = await caches.open(CACHE);
      await cache.put(SHELL, res.clone());
    }
    return res;
  } catch {
    return (await caches.match(SHELL)) ?? Response.error();
  }
}

async function cacheFirst(request) {
  const hit = await caches.match(request);
  if (hit) return hit;
  const res = await fetch(request);
  if (res.ok) (await caches.open(CACHE)).put(request, res.clone());
  return res;
}

async function staleWhileRevalidate(request, event) {
  const hit = await caches.match(request);
  const refresh = fetch(request).then(async (res) => {
    if (res.ok) await (await caches.open(CACHE)).put(request, res.clone());
    return res;
  });
  if (hit) {
    event.waitUntil(refresh.catch(() => undefined));
    return hit;
  }
  return refresh;
}
