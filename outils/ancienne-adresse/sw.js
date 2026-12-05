// Ancienne adresse : remplace le service worker de l'appli installée et renvoie chaque ouverture vers la nouvelle adresse.
const NOUVEAU = 'ASVG-app'; // ⚠️ même nom que dans index.html
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  if (e.request.mode !== 'navigate') return;
  const u = new URL(e.request.url);
  e.respondWith(Response.redirect(`${u.origin}/${NOUVEAU}/?demenage=1${u.hash}`, 302));
});
