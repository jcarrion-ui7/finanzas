// Permite abrir la app sin internet. Sube VERSION cada vez que cambies un archivo de la app.
const VERSION = 'misfinanzas-1';
const ARCHIVOS = ['./', 'index.html', 'estilos.css', 'js/app.js', 'js/calculos.js', 'js/sync.js', 'manifest.webmanifest', 'iconos/icono.svg', 'iconos/icono-180.png', 'iconos/icono-512.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(ARCHIVOS.map(a => new Request(a, { cache: 'reload' })))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('misfinanzas-') && k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  // Las llamadas a GitHub nunca pasan por la caché.
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(caches.open(VERSION).then(c => c.match(e.request, { ignoreSearch: true })).then(r => r || fetch(e.request)));
});
