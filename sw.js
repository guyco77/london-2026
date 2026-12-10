/* Offline support: app shell cached, schedule data network-first so parent updates reach every phone. */
const CACHE = 'ldn26-v4';
const SHELL = ['./', 'index.html', 'style.css', 'app.js', 'data.json', 'manifest.webmanifest', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png'];
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return; // live APIs go straight to network
  const isData = url.pathname.endsWith('data.json');
  const isPage = e.request.mode === 'navigate';
  if (isData || isPage || url.pathname.endsWith('app.js') || url.pathname.endsWith('style.css')) {
    // network first, fall back to cache
    e.respondWith(fetch(e.request).then(r => { const copy = r.clone(); caches.open(CACHE).then(c => c.put(isData ? 'data.json' : isPage ? './' : e.request, copy)); return r; })
      .catch(() => caches.match(isData ? 'data.json' : isPage ? './' : e.request, {ignoreSearch: true})));
    return;
  }
  e.respondWith(caches.match(e.request, {ignoreSearch: true}).then(r => r || fetch(e.request)));
});
