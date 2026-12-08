// FRMFNDR service worker: app shell offline, recent thumbnails cached, API always live.
const VERSION = 'frmfndr-v11';
const SHELL = `${VERSION}-shell`;
const IMAGES = `${VERSION}-img`;
const DATA = 'frmfndr-data'; // kept across app versions; old library versions are pruned by the app
const MAX_IMAGES = 300;

const SHELL_FILES = [
  './',
  './index.html',
  './css/style.css',
  './js/app.js',
  './js/shape.js',
  './js/vocab.js',
  './js/sources.js',
  './js/store.js',
  './js/masonry.js',
  './js/library.js',
  './js/visual.js',
  './js/organic.js',
  './js/map.js',
  './js/live.js',
  './js/safety.js',
  './manifest.webmanifest',
  './icons/icon.svg',
  './icons/icon-192.png',
  './icons/icon-512.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(SHELL).then((c) => c.addAll(SHELL_FILES)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => !k.startsWith(VERSION) && k !== DATA).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  // Search APIs: always network.
  if (/api\.(openverse\.org|unsplash\.com|pexels\.com)$/.test(url.hostname) && !url.pathname.includes('/thumb')) return;

  // Versioned library files (data/...?v=<build>) never change: cache first, so the map
  // downloads once per library update and searches work offline.
  if (url.origin === self.location.origin && url.pathname.includes('/data/') && url.searchParams.has('v')) {
    e.respondWith(
      caches.open(DATA).then(async (cache) => {
        const hit = await cache.match(req);
        if (hit) return hit;
        const res = await fetch(req);
        if (res.ok) cache.put(req, res.clone());
        return res;
      })
    );
    return;
  }

  // Same-origin app shell: network first so updates land, cache as fallback for offline.
  if (url.origin === self.location.origin) {
    e.respondWith(
      fetch(req)
        .then((res) => { const copy = res.clone(); caches.open(SHELL).then((c) => c.put(req, copy)); return res; })
        .catch(() => caches.match(req, { ignoreSearch: true }).then((r) => r || caches.match('./index.html')))
    );
    return;
  }

  // Images and fonts: cache first, fill in the background.
  if (req.destination === 'image' || req.destination === 'font' || url.hostname.includes('fonts.g')) {
    e.respondWith(
      caches.open(IMAGES).then(async (cache) => {
        const hit = await cache.match(req);
        if (hit) return hit;
        const res = await fetch(req);
        if (res.ok || res.type === 'opaque') { cache.put(req, res.clone()); trim(cache); }
        return res;
      }).catch(() => fetch(req))
    );
  }
});

async function trim(cache) {
  const keys = await cache.keys();
  for (let i = 0; i < keys.length - MAX_IMAGES; i++) await cache.delete(keys[i]);
}
