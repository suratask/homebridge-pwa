// Added to the service worker: shows notifications and opens the app when one is tapped.
self.addEventListener('push', (event) => {
  let m = {};
  try { m = event.data.json(); } catch { /* shown with the defaults below */ }
  event.waitUntil(self.registration.showNotification(m.title || 'Homebridge', {
    body: m.body || '', tag: m.tag, icon: '/icons/icon-192.png', data: { url: m.url || '/' }
  }));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = new URL(event.notification.data?.url || '/', self.location.origin);
  if (url.origin !== self.location.origin) return;
  event.waitUntil((async () => {
    const open = (await self.clients.matchAll({ type: 'window', includeUncontrolled: true }))[0];
    if (!open) return self.clients.openWindow(url.href);
    await open.focus();
    open.postMessage({ open: url.hash });
  })());
});
