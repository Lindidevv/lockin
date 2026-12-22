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

// A push carries no message. What is waiting is asked from LockIn here, signed in as the student.
self.addEventListener('push', (event) => {
  event.waitUntil(
    (async () => {
      let body = 'Your revision for today is ready.';
      try {
        const res = await fetch(`/api/today?tz=${-new Date().getTimezoneOffset()}`, { signal: AbortSignal.timeout(6000) });
        const count = res.ok ? (await res.json()).items.length : 0;
        if (count > 0) body = count === 1 ? 'One thing is ready to bring back today.' : `${count} things are ready to bring back today.`;
      } catch {
        // No connection, or signed out. The general message still holds.
      }
      await self.registration.showNotification('Time to revise', { body, tag: 'today', icon: '/icon-192.png', data: '/app/today' });
    })(),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(
    (async () => {
      const [open] = await self.clients.matchAll({ type: 'window' });
      if (!open) return self.clients.openWindow(event.notification.data);
      await open.focus();
      // A page from before this worker took over cannot be sent anywhere by it.
      return open.navigate(event.notification.data).catch(() => self.clients.openWindow(event.notification.data));
    })(),
  );
});
