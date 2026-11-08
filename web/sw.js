// Minimal service worker: caches the app shell so Raksha opens fast and
// works offline, and makes the app installable. Live data (Firebase, map
// tiles, CDNs) always goes to the network.
const CACHE = 'raksha-v2';
const SHELL = [
  './', './index.html', './style.css', './app.js',
  './firebase-config.js', './calculator.html',
  './icon-192.png', './icon-512.png', './apple-touch-icon.png'
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;         // Firebase / tiles / CDN -> network
  e.respondWith(caches.match(req).then((r) => r || fetch(req)));
});
