// Hält die App offline bereit. Bei jeder Änderung an den Dateien VERSION erhöhen,
// sonst behalten installierte Geräte den alten Stand.
const VERSION = 'stromzaehler-4';
const FILES = ['./', 'index.html', 'styles.css', 'manifest.webmanifest', 'js/analysis.js', 'js/app.js', 'js/calc.js', 'js/db.js', 'js/demo.js', 'js/draw.js', 'js/insight.js', 'js/label.js', 'js/ocr.js', 'js/photo.js', 'js/zip.js',
  'fonts/barlow-400.woff2', 'fonts/barlow-500.woff2', 'fonts/barlow-600.woff2', 'fonts/barlow-700.woff2', 'icons/icon.svg', 'icons/icon-180.png', 'icons/icon-192.png', 'icons/icon-512.png'];
self.addEventListener('install', e => e.waitUntil(caches.open(VERSION).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' }))))));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(n => n.startsWith('stromzaehler-') && n !== VERSION).map(n => caches.delete(n)))).then(() => self.clients.claim())));
self.addEventListener('message', e => { if (e.data === 'aktivieren') self.skipWaiting(); });
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(caches.open(VERSION).then(c => c.match(e.request, { ignoreSearch: true })).then(r => r || fetch(e.request)));
});
