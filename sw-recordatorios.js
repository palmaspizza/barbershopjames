/* Service worker de Recordatorios - Barbería James
   Sirve para mostrar las notificaciones del sistema aunque la pestaña esté en segundo plano
   y para volver a la página al hacer clic en la notificación. */
self.addEventListener('install', function () { self.skipWaiting(); });
self.addEventListener('activate', function (e) { e.waitUntil(self.clients.claim()); });

self.addEventListener('notificationclick', function (event) {
  event.notification.close();
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function (list) {
      for (var i = 0; i < list.length; i++) {
        if ('focus' in list[i]) return list[i].focus();
      }
      if (self.clients.openWindow) return self.clients.openWindow('./recordatorios.html');
    })
  );
});
