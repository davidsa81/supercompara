// Service worker: guarda la app para que funcione sin conexión dentro del súper.
const CACHE = 'supercompara-v20';
const SHELL = ['./', 'index.html', 'app.js', 'config.js', 'cloud.js', 'manifest.webmanifest', 'icon.svg'];
// cache: 'reload' / 'no-cache': nunca usar la copia guardada por el navegador (GitHub Pages la guarda 10 minutos).
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL.map(u => new Request(u, {cache: 'reload'}))))); self.skipWaiting(); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k))))); self.clients.claim(); });
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  // Red primero (para recibir actualizaciones); si no hay conexión, caché.
  e.respondWith(fetch(e.request, {cache: 'no-cache'}).then(r => { const c = r.clone(); caches.open(CACHE).then(ca => ca.put(e.request, c)); return r; }).catch(() => caches.match(e.request)));
});
// Al tocar un aviso de precio: abre la app (o la trae al frente) en el panel de inicio.
self.addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({type: 'window', includeUncontrolled: true}).then(cs => {
    const c = cs.find(x => 'focus' in x);
    return c ? c.focus() : self.clients.openWindow('./');
  }));
});
