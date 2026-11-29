// Service Worker for 365 juanes: PWA install, offline app shell, and Web Push.

/* SW_MANIFEST_START */
const CACHE_NAME = 'juanes-dev';
const PRECACHE = [
  '/',
  '/index.html',
  '/manifest.webmanifest',
  '/favicon.ico',
  '/images/apple-touch-icon.png',
  '/images/charapita.svg',
  '/images/favicon-32x32.png',
  '/images/icon-192.png',
  '/images/icon-512.png',
  '/images/og.png',
  '/images/skin-new.webp',
  '/images/skin.webp',
  '/assets/FiraCode-Regular.woff2',
  '/assets/sounds/fanfare.mp3',
  '/assets/sounds/game_over.mp3',
  '/assets/sounds/matches.mp3',
  '/assets/sounds/button-sounds/hi75-knob.mp3',
  '/assets/sounds/button-sounds/hi75-soft.mp3',
  '/assets/sounds/button-sounds/popper-dice.mp3',
  '/assets/sounds/button-sounds/raddy-low.mp3',
  '/assets/sounds/button-sounds/synth-off.mp3',
  '/assets/sounds/button-sounds/synth-on.mp3',
  '/assets/sounds/button-sounds/tonal-on.mp3',
  '/assets/sounds/button-sounds/uhk-soft.mp3',
];
/* SW_MANIFEST_END */

async function precacheShell() {
  const cache = await caches.open(CACHE_NAME);
  await Promise.all(PRECACHE.map((url) => cache.add(url).catch(() => {})));
}

async function dropOldCaches() {
  const keys = await caches.keys();
  await Promise.all(keys.filter((key) => key.startsWith('juanes-') && key !== CACHE_NAME).map((key) => caches.delete(key)));
}

async function networkFirst(request) {
  try {
    const fresh = await fetch(request);
    if (fresh.ok) {
      const cache = await caches.open(CACHE_NAME);
      await cache.put(request, fresh.clone());
      if (new URL(request.url).pathname === '/' || request.mode === 'navigate') {
        await cache.put('/index.html', fresh.clone());
      }
    }
    return fresh;
  } catch {
    return (await caches.match(request)) || (await caches.match('/index.html')) || (await caches.match('/'));
  }
}

async function cacheFirst(request) {
  const cached = await caches.match(request);
  if (cached) return cached;
  const fresh = await fetch(request);
  if (fresh.ok) {
    const cache = await caches.open(CACHE_NAME);
    await cache.put(request, fresh.clone());
  }
  return fresh;
}

self.addEventListener('install', (event) => {
  event.waitUntil(precacheShell().then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(dropOldCaches().then(() => self.clients.claim()));
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;
  // API calls always go to the network so scores, names and tickets stay live.
  if (url.pathname.startsWith('/api/')) return;

  if (event.request.mode === 'navigate') {
    event.respondWith(
      networkFirst(event.request).then((response) => {
        if (response) return response;
        return new Response('Sin conexión', { status: 503, statusText: 'Offline', headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
      }),
    );
    return;
  }

  event.respondWith(cacheFirst(event.request));
});

self.addEventListener('push', (event) => {
  let data = {
    title: '365 juanes',
    body: '¡Nuevos intentos en la olla!',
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
