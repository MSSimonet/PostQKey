// Service worker mínimo: guarda la app para usarla sin conexión. Nunca toca datos de la bóveda.
//
// - La página (index.html) va primero a la red y usa la copia guardada solo sin conexión. Antes era al revés y
//   una versión vieja podía quedar sirviéndose para siempre, aunque hubiera un arreglo de seguridad publicado.
// - Los archivos de /assets/ llevan un hash en el nombre: nunca cambian, así que se sirven desde la copia.
const CACHE = 'postqkey-v2';
const SHELL = ['./', './index.html', './manifest.webmanifest', './icon.svg'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)));
  self.skipWaiting();
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))));
  self.clients.claim();
});

const put = (req, res) => {
  if (res.ok && res.type === 'basic') {
    const copy = res.clone();
    caches.open(CACHE).then((c) => c.put(req, copy));
  }
  return res;
};

self.addEventListener('fetch', (e) => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== self.location.origin) return;

  if (req.mode === 'navigate' || !url.pathname.includes('/assets/')) {
    e.respondWith(
      fetch(req, { cache: 'no-cache' })
        .then((res) => put(req, res))
        .catch(() => caches.match(req).then((hit) => hit ?? caches.match('./index.html'))),
    );
    return;
  }

  e.respondWith(caches.match(req).then((hit) => hit ?? fetch(req).then((res) => put(req, res))));
});
