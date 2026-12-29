const prefix = 'jiangsu-seven-';
const cacheName = prefix + 'personal-1';
const assets = [
  "./",
  "./index.html",
  "./four-algorithm.html",
  "./styles.css?v=10",
  "./app.js?v=13",
  "./manifest.webmanifest?v=12",
  "./icon-192.png",
  "./icon-512.png",
  "./icon-zhong.svg",
  "./apple-touch-icon.png?v=2",
  "./icon-zhong-192.png",
  "./icon-zhong-512.png",
  "./history.csv",
  "./data-status.json",
  "./js7-auth.js?v=1",
  "./js7-records.js?v=1",
  "./js7-sync.js?v=1",
  "./js7-sync.css?v=1"
];
self.addEventListener('install', e => e.waitUntil(
  caches.open(cacheName).then(c=>c.addAll(assets.map(x=>new Request(new URL(x,location.href),{cache:'reload'})))).then(()=>self.skipWaiting())
));
self.addEventListener('activate', e => e.waitUntil((async()=>{
  const keys = await caches.keys();
  await Promise.all(keys.filter(k=>k.startsWith(prefix)&&k!==cacheName).map(k=>caches.delete(k)));
  await self.clients.claim();
})()));
self.addEventListener('fetch', e=>{
  const u = new URL(e.request.url);
  if(e.request.method!=='GET' || u.origin!==location.origin || e.request.headers.has('authorization')) return;
  const asset = assets.find(p=>new URL(p,location.href).pathname===u.pathname);
  if(!asset) return;
  const key = new URL(asset,location.href).href;
  e.respondWith((async()=>{
    const c=await caches.open(cacheName);
    try {
      const r=await fetch(e.request,{cache:'no-store'});
      if(r.ok) {
        try { await c.put(key,r.clone()); } catch {}
        return r;
      }
      return (await c.match(key)) || r;
    } catch {
      return (await c.match(key)) || new Response('离线且未缓存，请联网后重试',{status:503});
    }
  })());
});
