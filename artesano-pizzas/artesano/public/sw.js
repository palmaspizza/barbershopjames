self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('push', e => {
  let d = {}; try { d = e.data.json(); } catch(err){}
  e.waitUntil((async () => {
    (await self.clients.matchAll({type:'window', includeUncontrolled:true})).forEach(c => c.postMessage({push:d}));
    await self.registration.showNotification(d.title || 'El Artesano', {body:d.body || '', icon:'logo.jpg', badge:'logo.jpg', tag:d.tag || 'artesano', renotify:true, vibrate:[300,120,300,120,300], requireInteraction:!!d.sticky, data:{url:d.url || './'}});
  })());
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const url = new URL(e.notification.data.url, self.registration.scope).href;
  e.waitUntil((async () => {
    const all = await self.clients.matchAll({type:'window', includeUncontrolled:true});
    const w = all.find(c => new URL(c.url).pathname.includes('admin') === url.includes('admin'));
    return w ? w.focus() : self.clients.openWindow(url);
  })());
});
