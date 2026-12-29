// Al Barakah Admin Web Push & FCM Service Worker
self.addEventListener('install', (event) => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('push', (event) => {
  let payload = {
    title: 'Al Barakah Admin Alert',
    message: 'New admin activity received.',
    targetSection: 'deposits',
  };

  if (event.data) {
    try {
      payload = event.data.json();
    } catch {
      payload.message = event.data.text();
    }
  }

  const options = {
    body: payload.message,
    icon: '/pwa-192x192.png',
    badge: '/pwa-192x192.png',
    vibrate: [200, 100, 200, 100, 250],
    tag: `admin-alert-${Date.now()}`,
    renotify: true,
    requireInteraction: true,
    data: {
      url: `/#${payload.targetSection || 'deposits'}`,
      targetSection: payload.targetSection || 'deposits',
    },
  };

  event.waitUntil(self.registration.showNotification(payload.title || 'Al Barakah Admin Alert', options));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetSection = event.notification.data?.targetSection || 'deposits';
  const urlToOpen = `/#${targetSection}`;

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windowClients) => {
      for (const client of windowClients) {
        if ('focus' in client) {
          client.postMessage({ type: 'NAVIGATE_ADMIN_TAB', targetSection });
          return client.focus();
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(urlToOpen);
      }
    })
  );
});
