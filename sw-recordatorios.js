/* Service worker de Recordatorios - Barbería James
   Sirve para mostrar las notificaciones del sistema aunque la pestaña esté en segundo plano
   y para volver a la página al hacer clic en la notificación. */
self.addEventListener('install', function () { self.skipWaiting(); });
self.addEventListener('activate', function (e) { e.waitUntil(self.clients.claim()); });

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
