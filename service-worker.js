/**
 * service-worker.js — offline cache, active only when the app is served
 * from a web address (http/https). A double-clicked index.html already works
 * offline because every file is local.
 * CACHE_VERSION and ASSETS are refreshed by tools/build.mjs.
 */
const CACHE_VERSION = 'bds-202612091714';
const ASSETS = [
  "index.html",
  "manifest.webmanifest",
  "dist/app.js",
  "css/dashboard.css",
  "css/documents.css",
  "css/editor.css",
  "css/fonts.css",
  "css/forms.css",
  "css/main.css",
  "css/responsive.css",
  "assets/fonts/inter-latin-400-normal.woff2",
  "assets/fonts/inter-latin-500-normal.woff2",
  "assets/fonts/inter-latin-600-normal.woff2",
  "assets/fonts/inter-latin-700-normal.woff2",
  "assets/fonts/noto-sans-bengali-bengali-400-normal.woff2",
  "assets/fonts/noto-sans-bengali-bengali-500-normal.woff2",
  "assets/fonts/noto-sans-bengali-bengali-600-normal.woff2",
  "assets/fonts/noto-sans-bengali-bengali-700-normal.woff2",
  "assets/fonts/noto-sans-bengali-latin-400-normal.woff2",
  "assets/fonts/noto-sans-bengali-latin-500-normal.woff2",
  "assets/fonts/noto-sans-bengali-latin-600-normal.woff2",
  "assets/fonts/noto-sans-bengali-latin-700-normal.woff2",
  "assets/icons/app-icon-192.png",
  "assets/icons/app-icon-512.png",
  "assets/icons/app-icon.svg",
  "vendor/html-to-image.js",
  "vendor/jspdf.umd.min.js",
  "vendor/jszip.min.js"
];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE_VERSION).then((c) => Promise.allSettled(ASSETS.map((a) => c.add(a)))) /* one missing file must not stop offline use */.then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

// Cache first, then network; new files are added to the cache as they load.
self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET' || new URL(event.request.url).origin !== self.location.origin) return;
  event.respondWith(
    caches.match(event.request, { ignoreSearch: true }).then((hit) => hit || fetch(event.request).then((res) => {
      if (res.ok) { const copy = res.clone(); caches.open(CACHE_VERSION).then((c) => c.put(event.request, copy)); }
      return res;
    })),
  );
});
