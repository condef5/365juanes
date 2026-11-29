// Service Worker for 365 juanes: enables PWA installability and Web Push notifications.

self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('push', (event) => {
  let data = {
    title: '365 juanes',
    body: '¡Ya tienes nuevos intentos en la olla de hoy!',
    url: '/',
    tag: 'attempts',
  };
  if (event.data) {
    try {
      const parsed = event.data.json();
      if (parsed && typeof parsed === 'object') {
        data = {
          title: typeof parsed.title === 'string' ? parsed.title : data.title,
          body: typeof parsed.body === 'string' ? parsed.body : data.body,
          url: typeof parsed.url === 'string' ? parsed.url : data.url,
          tag: typeof parsed.tag === 'string' ? parsed.tag : data.tag,
        };
      }
    } catch {
      const text = event.data.text();
      if (text) data.body = text;
    }
  }

  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      // Don't buzz a phone that already has the game open and visible.
      if (windows.some((client) => client.visibilityState === 'visible')) return;
      await self.registration.showNotification(data.title, {
        body: data.body,
        icon: '/images/icon-192.png',
        badge: '/images/favicon-32x32.png',
        tag: data.tag,
        renotify: true,
        data: { url: data.url },
      });
    })(),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetUrl = new URL(event.notification.data?.url || '/', self.location.origin).href;

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clients) => {
      for (const client of clients) {
        if (new URL(client.url).origin === self.location.origin && 'focus' in client) {
          return client.focus();
        }
      }
      if (self.clients.openWindow) return self.clients.openWindow(targetUrl);
    }),
  );
});
