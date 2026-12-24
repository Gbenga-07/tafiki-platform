/* Tafiki service worker.
   - Always loads the newest version of the app from the server, so updates show straight away.
     A copy of the page code (no account data) is kept only for a slow or missing connection.
   - Never stores API responses, balances or any money figures: those always come live from the server.
   - Shows a plain "you're offline" page if the app can't load at all. */
const OFFLINE = 'tafiki-offline-v1';
const SHELL = 'tafiki-shell-v6';

self.addEventListener('install', e => {
  e.waitUntil(caches.open(OFFLINE).then(c => c.addAll(['/offline.html', '/img/app/icon-192.png'])));
  self.skipWaiting();
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== OFFLINE && k !== SHELL).map(k => caches.delete(k)))));
  self.clients.claim();
});

self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (u.origin !== location.origin) return;
  if (u.pathname === '/img/app/icon-192.png') { // the offline page's own icon
    e.respondWith(fetch(e.request).catch(() => caches.match('/img/app/icon-192.png')));
    return;
  }
  if (e.request.mode !== 'navigate' || u.pathname === '/offline.html') return; // API calls, images and scripts go straight to the network
  // the command centre at /command is a separate page, so it keeps its own saved copy
  const own = /^\/(command|cme|interactive|welcome)(\/|$)/.exec(u.pathname); const KEY = own ? '/__' + own[1] : '/__app'; // each separate page keeps its own saved copy
  e.respondWith((async () => {
    const cache = await caches.open(SHELL);
    const fresh = fetch(e.request).then(r => {
      if (r.ok && (r.headers.get('content-type') || '').includes('text/html')) cache.put(KEY, r.clone());
      return r;
    });
    // network first; fall back to the saved copy only if the network fails or takes longer than 4 seconds
    const slow = new Promise(res => setTimeout(res, 4000, null));
    try { const r = await Promise.race([fresh, slow]); if (r) return r; } catch (err) { /* offline */ }
    const cached = await cache.match(KEY);
    if (cached) { e.waitUntil(fresh.catch(() => {})); return cached; }
    try { return await fresh; } catch (err) { return (await caches.match('/offline.html')) || Response.error(); }
  })());
});
