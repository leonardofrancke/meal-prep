/* Offline support. Only this app's caches (PREFIX) are touched, since other GitHub Pages sites share the origin. Bump VERSION whenever you deploy changed files so devices pick up the update. */
const PREFIX = 'mealprep-';
const VERSION = PREFIX + '2.1.1';
const ASSETS = ['./', 'index.html', 'app.js', 'core.js', 'library.json', 'manifest.webmanifest',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/maskable-512.png', 'icons/apple-touch-icon.png',
  'fonts/atkinson-hyperlegible-next.woff2'];

self.addEventListener('install', e => {
  // cache: 'reload' skips the browser's HTTP cache (GitHub Pages caches files for 10 minutes), so a new version
  // never precaches a stale copy of an old file.
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(ASSETS.map(u => new Request(u, { cache: 'reload' })))));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k.startsWith(PREFIX) && k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('message', e => { if (e.data === 'skipWaiting') self.skipWaiting(); });
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  if (req.mode === 'navigate') {
    e.respondWith(caches.open(VERSION).then(c => c.match('index.html')).then(hit => hit || fetch(req)).catch(() => caches.match('./')));
    return;
  }
  // Everything the app needs is precached; anything else goes to the network. No runtime caching,
  // so an old worker can never recreate an old cache during an update.
  e.respondWith(caches.open(VERSION).then(c => c.match(req, { ignoreSearch: true })).then(hit => hit || fetch(req)));
});
