// Service worker: guarda todos os arquivos do app para funcionar sem internet.
// Ao alterar qualquer arquivo do app, aumente a versão abaixo.
const CACHE = 'boletim-v3';

const ARQUIVOS = [
  './',
  './index.html',
  './manifest.webmanifest',
  './css/styles.css',
  './js/app.js',
  './js/db.js',
  './js/utils.js',
  './js/backup.js',
  './js/api.js',
  './js/sync.js',
  './js/veiculos.js',
  './js/pdf.js',
  './js/views/home.js',
  './js/views/viagem.js',
  './js/views/mes.js',
  './js/views/config.js',
  './js/views/agenda.js',
  './vendor/jspdf.umd.min.js',
  './vendor/jspdf.plugin.autotable.min.js',
  './img/brasao.png',
  './img/logo-crede18.jpg',
  './img/icon-192.png',
  './img/icon-512.png',
  './img/icon-maskable-512.png',
  './img/apple-touch-icon.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ARQUIVOS)));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((nomes) => Promise.all(nomes.filter((n) => n !== CACHE).map((n) => caches.delete(n))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('message', (e) => {
  if (e.data === 'SKIP_WAITING') self.skipWaiting();
});

// Cache primeiro; se não estiver no cache, busca na rede.
// A API (/api/...) nunca usa cache: sempre vai ao servidor.
const ESCOPO_API = new URL('./api/', self.registration.scope).href;
self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || !req.url.startsWith(self.location.origin)) return;
  if (req.url.startsWith(ESCOPO_API)) return;
  e.respondWith(
    caches.match(req, { ignoreSearch: true }).then((hit) => {
      if (hit) return hit;
      return fetch(req).catch(() => {
        if (req.mode === 'navigate') return caches.match('./index.html');
        return Response.error();
      });
    }),
  );
});
