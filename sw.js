// Makes the app open without internet. Raise VERSION after every change to the app files.
const VERSION = 'heft-12';
const FILES = ['./', 'index.html', 'app.css', 'manifest.webmanifest', 'icons/icon-192.png', 'icons/icon-512.png', 'vendor/pdf.min.mjs', 'vendor/pdf.worker.min.mjs',
  ...['main', 'db', 'ui', 'richtext', 'render', 'pdf', 'scan', 'camera', 'detect', 'merge', 'version', 'editor', 'typed', 'backup', 'home', 'color', 'shapes', 'ink', 'share', 'calendar', 'grades'].map(f => `js/${f}.js`)];
self.addEventListener('install', e => e.waitUntil(caches.open(VERSION).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x.startsWith('heft-') && x !== VERSION).map(x => caches.delete(x)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(caches.open(VERSION).then(async c => await c.match(e.request, { ignoreSearch: true }) || fetch(e.request)));
});
