/* Knowledge Gate service worker: installable app + offline reading.
 * - App code (/_next/static) is cached as it is used.
 * - Pages and a few read-only API answers are network-first, with the last copy kept for offline use.
 * - Books saved for offline use live in their own cache (written by the page, see lib/offline.ts).
 * - Book covers (their links change when a cover changes) are kept, so shelves and lists show them at once.
 * - Signing out removes every cached answer and saved book from this device. */
const VERSION = 'v4'; // book covers kept
const STATIC = `kg-static-${VERSION}`, PAGES = 'kg-pages', API = 'kg-api', BOOKS = 'kg-books', COVERS = 'kg-covers';
const API_KEEP = [/^\/api\/auth\/me$/, /^\/api\/branding$/, /^\/api\/company\/my-protection$/, /^\/api\/library$/, /^\/api\/reader\/editions\/[0-9a-f-]+$/, /^\/api\/reader\/components\/[0-9a-f-]+\/hotspots$/, /^\/api\/timetable\/me$/, /^\/api\/student\/(home|achievements)$/];

self.addEventListener('install', (e) => { e.waitUntil(caches.open(STATIC).then((c) => c.addAll(['/offline.html', '/icon-192.png', '/pdf.worker.min.mjs']))); self.skipWaiting(); });
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k.startsWith('kg-static-') && k !== STATIC).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

const wipe = () => Promise.all([API, BOOKS, PAGES, COVERS].map((k) => caches.delete(k)));
self.addEventListener('message', (e) => { if (e.data === 'wipe') e.waitUntil(wipe()); });

async function networkFirst(req, cacheName, fallback) {
  try {
    const res = await fetch(req);
    if (res.ok) { const c = await caches.open(cacheName); c.put(req, res.clone()); }
    return res;
  } catch (err) {
    const hit = await caches.match(req, { ignoreVary: true });
    if (hit) return hit;
    if (fallback) return (await caches.match(fallback)) || Response.error();
    throw err;
  }
}

self.addEventListener('fetch', (e) => {
  const req = e.request; const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (req.method === 'POST' && url.pathname === '/api/auth/logout') { e.waitUntil(wipe()); return; }
  if (req.method !== 'GET') return;
  if (url.pathname.startsWith('/_next/static/') || /^\/(icon|apple-touch-icon|pdf\.worker)/.test(url.pathname) || /^\/api\/branding\/(logo|app-icon\/)/.test(url.pathname)) {
    e.respondWith(caches.match(req).then((hit) => hit || fetch(req).then((res) => { if (res.ok) caches.open(STATIC).then((c) => c.put(req, res.clone())); return res; })));
    return;
  }
  if (/^\/api\/covers\/[0-9a-f-]+$/.test(url.pathname) && url.searchParams.has('v')) {
    e.respondWith(caches.open(COVERS).then((c) => c.match(req).then((hit) => hit || fetch(req).then((res) => {
      if (res.ok) { c.put(req, res.clone()); c.keys().then((ks) => ks.length > 400 && c.delete(ks[0])); } // at most 400 covers kept
      return res;
    }))));
    return;
  }
  if (url.pathname.startsWith('/api/')) { if (API_KEEP.some((r) => r.test(url.pathname))) e.respondWith(networkFirst(req, API)); return; }
  if (req.mode === 'navigate') e.respondWith(networkFirst(req, PAGES, '/offline.html'));
});
