const CACHE='quiz-pwa-v14-1device-nocombo';
const ASSETS=['./','./index.html','./manifest.webmanifest','./icon.svg','./shared/license-client.js','./shared/srs.js','./settings/','./settings/index.html','./osh/','./osh/index.html','./osh/payload.js','./ipas/','./ipas/index.html','./ipas/payload.js','./reb/','./reb/index.html','./reb/payload.js','./nurse/','./nurse/index.html','./nurse/payload.js','./catering/','./catering/index.html','./catering/payload.js','./forklift/','./forklift/index.html','./forklift/payload.js','./iiiai/','./iiiai/index.html','./iiiai/payload.js','./genai/','./genai/index.html','./genai/payload.js','./ipas-mid/','./ipas-mid/index.html','./ipas-mid/payload.js'];
self.addEventListener('install',e=>{e.waitUntil(caches.open(CACHE).then(c=>c.addAll(ASSETS)).then(()=>self.skipWaiting()))});
self.addEventListener('activate',e=>{e.waitUntil(caches.keys().then(ks=>Promise.all(ks.filter(k=>k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim()))});
self.addEventListener('fetch',e=>{
  if(e.request.method!=='GET'||!e.request.url.startsWith(self.location.origin))return;
  e.respondWith(caches.match(e.request,{ignoreSearch:true}).then(hit=>hit||fetch(e.request).then(r=>{
    const copy=r.clone();caches.open(CACHE).then(c=>c.put(e.request,copy));return r;
  }).catch(()=>caches.match('./index.html'))));
});
