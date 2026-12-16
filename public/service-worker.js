'use strict';
// Network-first navigation. Never persist API requests, sessions or calendar data.
const OFFLINE_CACHE='calendaria-offline-v2';
self.addEventListener('install',event=>event.waitUntil(caches.open(OFFLINE_CACHE).then(cache=>cache.addAll([new Request('/offline.html',{cache:'reload'}),new Request('/offline.css',{cache:'reload'})])).then(()=>self.skipWaiting())));
self.addEventListener('activate',event=>event.waitUntil((async()=>{
  for(const key of await caches.keys())if(key.startsWith('calendaria-')&&key!==OFFLINE_CACHE)await caches.delete(key);
  await self.clients.claim();
})()));
self.addEventListener('fetch',event=>{
  const request=event.request;
  if(request.method==='GET'&&new URL(request.url).origin===self.location.origin&&new URL(request.url).pathname==='/offline.css'){event.respondWith(fetch(request).catch(()=>caches.match('/offline.css')));return;}
  if(request.method!=='GET'||request.mode!=='navigate'||new URL(request.url).origin!==self.location.origin||new URL(request.url).pathname.startsWith('/api/'))return;
  event.respondWith(fetch(request,{cache:'no-cache'}).catch(async()=>await caches.match('/offline.html')||new Response('Sin conexión',{status:503,headers:{'Content-Type':'text/plain; charset=utf-8'}})));
});
