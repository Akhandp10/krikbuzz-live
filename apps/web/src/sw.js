/*
 * Service worker: makes the app open without a network. Built by vite.config.ts, which
 * fills in the two placeholders.
 *
 * It stores ONLY the app itself (page, scripts, styles, fonts, icons). Everything under
 * /api goes to the network untouched, so an old score can never pass for a live one. The
 * offline scorecard is a separate copy that the app saves and shows with its time.
 */
const CACHE = 'krikbuzz-__VERSION__';
const FILES = __FILES__;

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      // "reload" skips the browser's HTTP cache, which could hold the previous version.
      .then((cache) => cache.addAll(FILES.map((url) => new Request(url, { cache: 'reload' }))))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((names) => Promise.all(names.filter((n) => n.startsWith('krikbuzz-') && n !== CACHE).map((n) => caches.delete(n))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/') || url.pathname === '/ws') return;

  if (request.mode === 'navigate') {
    // Network first, so a new version shows at once. Every page of the app is the same document.
    event.respondWith(fetch(request).catch(() => caches.match('/', { cacheName: CACHE }).then((page) => page || Response.error())));
    return;
  }
  // Names of built files contain a hash of their content, so a stored copy is never outdated.
  if (FILES.includes(url.pathname)) {
    event.respondWith(caches.match(request, { cacheName: CACHE }).then((hit) => hit || fetch(request)));
  }
});
