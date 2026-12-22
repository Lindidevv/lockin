// Pages always come from the network, so a new deploy is never hidden by an old copy.
// The only thing kept on the device is the page shown when there is no connection.
const CACHE = 'lockin-offline-1';

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.add('/offline')));
});

self.addEventListener('fetch', (event) => {
  if (event.request.mode !== 'navigate') return;
  event.respondWith(fetch(event.request).catch(() => caches.match('/offline')));
});
