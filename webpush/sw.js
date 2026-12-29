// The service worker for the Home Screen page. iOS runs it to show a notification even when the page is closed.
self.addEventListener('push', (event) => {
  let data = {};
  try {
    data = event.data.json();
  } catch (error) {
    data = { title: 'Khairiyat', body: event.data ? event.data.text() : '' };
  }
  const loud = data.kind === 'alarm' || data.kind === 'call';
  event.waitUntil(
    self.registration.showNotification(data.title || 'Khairiyat', {
      body: data.body || '',
      icon: '../assets/icon.png',
      badge: '../assets/icon.png',
      tag: data.kind || 'alert',
      renotify: true,
      requireInteraction: loud, // an alarm or a call stays on screen until it is tapped
      data,
    }),
  );
});

// Tapping the notification opens this page (it has an "Open Khairiyat" style link and the parent can call back).
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windows) => {
      for (const client of windows) if ('focus' in client) return client.focus();
      if (self.clients.openWindow) return self.clients.openWindow('.');
    }),
  );
});
