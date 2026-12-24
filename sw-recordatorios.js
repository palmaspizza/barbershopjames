/* Service worker de Recordatorios - Barbería James
   Sirve para mostrar las notificaciones del sistema aunque la pestaña esté en segundo plano
   y para volver a la página al hacer clic en la notificación. */
self.addEventListener('install', function () { self.skipWaiting(); });
self.addEventListener('activate', function (e) { e.waitUntil(self.clients.claim()); });

self.addEventListener('push', function (event) {
  let payload = {};
  try {
    payload = event.data ? event.data.json() : {};
  } catch (error) {
    payload = { body: event.data ? event.data.text() : '' };
  }
  const data = payload && typeof payload === 'object' ? payload : {};
  const target = new URL(data.url || './mi-reserva', self.location.origin);
  if (target.origin !== self.location.origin) target.href = new URL('./mi-reserva', self.location.origin).href;
  const title = String(data.title || 'Recordatorio de tu reserva').slice(0, 100);
  const options = {
    body: String(data.body || 'Tienes una reserva próxima en Barbería James.').slice(0, 240),
    icon: '/favicon-192.png',
    badge: '/favicon-192.png',
    tag: String(data.tag || 'barberiajames-reserva').slice(0, 100),
    renotify: false,
    data: { url: target.href }
  };
  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener('notificationclick', function (event) {
  var notificationData = event.notification.data || {};
  var target = new URL(notificationData.url || './recordatorios.html', self.location.origin);
  if (target.origin !== self.location.origin) target = new URL('./admin.html', self.location.origin);
  event.notification.close();
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(async function (list) {
      for (var i = 0; i < list.length; i++) {
        if ('focus' in list[i]) {
          if ('navigate' in list[i] && new URL(list[i].url).pathname !== target.pathname) {
            await list[i].navigate(target.href);
          }
          return list[i].focus();
        }
      }
      if (self.clients.openWindow) return self.clients.openWindow(target.href);
    })
  );
});
