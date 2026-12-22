'use strict';
const prefix = 'js7-research-only-', bucket = prefix + '1.0.0';
const assets = ['./','./index.html','./styles.css','./app.js','./manifest.webmanifest',
                './logo.svg','./icon-192.png','./icon-512.png','./ledger.json','./backtest.json'];
self.addEventListener('install', event => event.waitUntil(
  caches.open(bucket).then(c => c.addAll(assets)).then(() => self.skipWaiting())
));
self.addEventListener('activate', event => event.waitUntil((async () => {
  for (const k of await caches.keys()) if (k.startsWith(prefix) && k !== bucket) await caches.delete(k);
  await self.clients.claim();
})()));
self.addEventListener('fetch', event => {
  const u = new URL(event.request.url);
  if (event.request.method !== 'GET' || !u.href.startsWith(self.registration.scope)) return;
  u.search=''; u.hash='';
  if (!assets.some(p => u.href === new URL(p, self.registration.scope).href)) return;
  event.respondWith((async () => {
    const c = await caches.open(bucket);
    try {
      const r = await fetch(event.request, { cache:'no-store' });
      if (!r.ok) throw Error('Not available');
      try { await c.put(u.href, r.clone()); } catch {}
      return r;
    } catch {
      const old = await c.match(u.href);
      if (!old) return new Response('请联网同步实验记录', {status:503});
      const headers = new Headers(old.headers);
      headers.set('X-Lab-Snapshot','1');
      return new Response(old.body, {headers});
    }
  })());
});
