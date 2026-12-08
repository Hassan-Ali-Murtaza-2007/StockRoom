import { get, syncAccount } from './offline.js';

const version = 'stockroom-shell-v2';
const shell = ['./', './index.html', './styles.css', './app.js', './domain.js', './offline.js', './icon.svg', './manifest.webmanifest'];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(version).then((cache) => cache.addAll(shell)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (event) => {
  event.waitUntil(caches.keys().then((keys) => Promise.all(keys
    .filter((key) => key.startsWith('stockroom-shell-') && key !== version)
    .map((key) => caches.delete(key)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/')) return;
  event.respondWith(fetch(event.request).catch(async () => (await caches.match(event.request))
    || (event.request.mode === 'navigate' ? await caches.match('./') : Response.error())));
});
self.addEventListener('sync', (event) => {
  if (event.tag !== 'stockroom-outbox') return;
  event.waitUntil((async () => {
    const session = await get('session');
    if (!session) return;
    await syncAccount(session);
    const clients = await self.clients.matchAll({ includeUncontrolled: true });
    for (const client of clients) client.postMessage({ type: 'sync-completed' });
  })());
});
