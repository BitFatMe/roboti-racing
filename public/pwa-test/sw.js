const CACHE_NAME='roboti-pwa-test-v2-in-app-chat-20261225';
const SCOPE='/pwa-test/';
const CORE=[SCOPE,SCOPE+'install',SCOPE+'manifest.webmanifest',SCOPE+'icons/icon-192.png',SCOPE+'icons/icon-512.png',SCOPE+'chat/offline.html'];
self.addEventListener('install',event=>{
 event.waitUntil(caches.open(CACHE_NAME).then(c=>c.addAll(CORE)).then(()=>self.skipWaiting()));
});
self.addEventListener('activate',event=>{
 event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith('roboti-pwa-test-')&&k!==CACHE_NAME).map(k=>caches.delete(k)))).then(()=>self.clients.claim()));
});
self.addEventListener('fetch',event=>{
 const req=event.request;
 if(req.method!=='GET')return;
 const url=new URL(req.url);
 if(url.origin!==self.location.origin||!url.pathname.startsWith(SCOPE))return;
 // Chat and chat API are ALWAYS network-only; never cache identities or private messages.
 if(url.pathname.startsWith(SCOPE+'chat/')){
  if(req.mode==='navigate'){
   event.respondWith(fetch(req,{cache:'no-store'}).then(response=>{
    if(!response.ok)throw Error('Chat temporarily unavailable');
    return response;
   }).catch(()=>caches.match(SCOPE+'chat/offline.html')));
  }
  return;
 }
 if(req.mode==='navigate'){
  event.respondWith(fetch(req).then(response=>{
   if(response.ok){const copy=response.clone();event.waitUntil(caches.open(CACHE_NAME).then(c=>c.put(req,copy)).catch(()=>{}));}
   return response;
  }).catch(async()=>await caches.match(req)||await caches.match(SCOPE)||new Response('Offline: open ROBOTI RACING TEST after first installation.',{status:503,headers:{'Content-Type':'text/plain'}})));
 }else{
  event.respondWith(caches.match(req).then(cached=>cached||fetch(req).then(response=>{
   if(response.ok)event.waitUntil(caches.open(CACHE_NAME).then(c=>c.put(req,response.clone())).catch(()=>{}));
   return response;
  })));
 }
});
