/* ROBOTI RACING World Cup — isolated family/public preview PWA.
   Scope is ONLY /world-cup-family-beta/. Never intercept Christmas /, /app/,
   private /stats, chat, or API requests; never cache private reporting. */
'use strict';
const WC_SCOPE='/world-cup-family-beta/';
const WC_CACHE='roboti-worldcup-app-v03-20261231';
const WC_CORE=[WC_SCOPE,WC_SCOPE+'history.html',WC_SCOPE+'manifest.webmanifest',
 WC_SCOPE+'icons/icon-192.png',WC_SCOPE+'icons/icon-512.png'];
self.addEventListener('install',event=>{
 event.waitUntil(caches.open(WC_CACHE)
  .then(cache=>cache.addAll(WC_CORE))
  .then(()=>self.skipWaiting()));
});
self.addEventListener('activate',event=>{
 event.waitUntil(caches.keys().then(keys=>Promise.all(
  keys.filter(k=>k.startsWith('roboti-worldcup-app-')&&k!==WC_CACHE)
   .map(k=>caches.delete(k))
 )).then(()=>self.clients.claim()));
});
self.addEventListener('fetch',event=>{
 const req=event.request;
 if(req.method!=='GET')return; // stats POST requests are always live network-only
 const url=new URL(req.url);
 if(url.origin!==self.location.origin||!url.pathname.startsWith(WC_SCOPE))return;
 if(url.pathname.includes('/api/')||url.pathname.includes('/chat/'))return;
 if(req.mode==='navigate'){
  event.respondWith(fetch(req,{cache:'no-store'}).then(response=>{
   if(!response.ok)throw Error('World Cup page unavailable');
   if(url.pathname===WC_SCOPE||url.pathname===WC_SCOPE+'index.html'||url.pathname===WC_SCOPE+'history.html'){
    const copy=response.clone();
    event.waitUntil(caches.open(WC_CACHE).then(c=>c.put(url.pathname===WC_SCOPE+'history.html'?WC_SCOPE+'history.html':WC_SCOPE,copy)).catch(()=>{}));
   }
   return response;
  }).catch(async()=>await caches.match(url.pathname===WC_SCOPE+'history.html'?WC_SCOPE+'history.html':WC_SCOPE)||
   new Response('World Cup is offline. Open the game once online to enable offline racing.',
    {status:503,headers:{'Content-Type':'text/plain; charset=utf-8'}})));
  return;
 }
 if(WC_CORE.includes(url.pathname)){
  event.respondWith(caches.match(req).then(cached=>cached||fetch(req).then(response=>{
   if(response.ok){const copy=response.clone();event.waitUntil(caches.open(WC_CACHE).then(c=>c.put(req,copy)).catch(()=>{}))}
   return response;
  })));
 }
});
