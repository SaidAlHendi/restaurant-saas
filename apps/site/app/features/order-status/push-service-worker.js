/*
 * Served at /order-push-sw.js with scope /o/. Shows "your order is ready" and opens the order page.
 * Plain script with no imports: the browser runs it as is.
 */
const ICON = '/icon-192.png';

self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('push', (event) => {
  let message = {};
  try {
    message = event.data ? event.data.json() : {};
  } catch {
    // A push must always show something, or the browser takes the permission away.
  }
  event.waitUntil(
    self.registration.showNotification(message.title || 'Sahtain', {
      body: message.body,
      icon: ICON,
      badge: ICON,
      tag: message.tag || 'order',
      renotify: true,
      requireInteraction: true,
      vibrate: [300, 150, 300, 150, 300],
      lang: message.lang,
      dir: message.dir,
      data: { url: message.url },
    }),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = event.notification.data && event.notification.data.url;
  if (typeof url !== 'string' || !url.startsWith('/o/')) {
    return;
  }
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windows) => {
      const open = windows.find((client) => new URL(client.url).pathname === url);
      return open ? open.focus() : self.clients.openWindow(url);
    }),
  );
});
