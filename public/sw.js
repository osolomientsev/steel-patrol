// сторінка гри зберігається в телефоні, щоб відкриватися без інтернету
const CACHE = 'sloth-v20', FILES = ['/', '/engine.js', '/games.js', '/meta.js', '/boot.js', '/manifest.json', '/icon.png'];
self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  const key = url.pathname === '/sloth' ? '/' : url.pathname;
  if (e.request.method !== 'GET' || url.origin !== location.origin || !FILES.includes(key)) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const fresh = fetch(e.request).then(r => { if (r.ok) cache.put(key, r.clone()); return r; });
    const saved = await cache.match(key);
    if (!saved) return fresh;
    // свіжа версія, якщо мережа відповіла за 2 секунди, інакше збережена
    return Promise.race([fresh.then(r => r.ok ? r : saved), new Promise(ok => setTimeout(() => ok(saved), 2000))]).catch(() => saved);
  })());
});
