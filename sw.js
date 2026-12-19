// Coquille de l'appli en cache (hors ligne) ; données toujours re-demandées au réseau en priorité.
const VERSION = 'asvg-v1.19.15';
const COQUILLE = ['./', 'index.html', 'css/app.css', 'js/app.js', 'js/core.js', 'js/visuels-gabarits.js', 'js/visuels-local.js', 'js/pdf.js', 'manifest.webmanifest',
  'icons/logo-asvg.png', 'fonts/anton.woff2', 'fonts/oswald-400.woff2', 'fonts/oswald-600.woff2', 'fonts/sedgwick.woff2', 'icons/icon-192.png', 'icons/icon-512.png',
  'vendor/jspdf.umd.min.js', 'vendor/jspdf.plugin.autotable.min.js', 'vendor/pdf.min.js', 'vendor/pdf.worker.min.js'];
self.addEventListener('install', e => { e.waitUntil(caches.open(VERSION).then(c => c.addAll(COQUILLE)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  const donnees = /\/(data|ics)\//.test(url.pathname);
  if (donnees || url.pathname.endsWith('.js') || url.pathname.endsWith('.css') || url.pathname.endsWith('.html') || url.pathname.endsWith('/')) {
    // réseau d'abord, cache en secours
    // (une page de l'appli en 404 — ex. dépôt renommé — s'ouvre depuis le cache ; l'appli détecte alors le changement d'adresse)
    e.respondWith(fetch(e.request, { cache: 'no-cache' }).then(r => {
      if (r.ok) { const copie = r.clone(); caches.open(VERSION).then(c => c.put(e.request, copie)); return r; }
      if (donnees) return r;
      return caches.match(e.request, { ignoreSearch: true }).then(c => c || r);
    }).catch(() => caches.match(e.request, { ignoreSearch: true })));
  } else {
    e.respondWith(caches.match(e.request).then(r => r || fetch(e.request)));
  }
});
