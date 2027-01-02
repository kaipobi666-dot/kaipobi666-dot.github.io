const CACHE='quiz-pwa-v18-sameoriginauth';
const ASSETS=['./','./index.html','./manifest.webmanifest','./icon.svg','./shared/license-client.js','./shared/srs.js','./settings/','./settings/index.html','./osh/','./osh/index.html','./osh/payload.js','./ipas/','./ipas/index.html','./ipas/payload.js','./reb/','./reb/index.html','./reb/payload.js','./nurse/','./nurse/index.html','./nurse/payload.js','./catering/','./catering/index.html','./catering/payload.js','./forklift/','./forklift/index.html','./forklift/payload.js','./iiiai/','./iiiai/index.html','./iiiai/payload.js','./genai/','./genai/index.html','./genai/payload.js','./ipas-mid/','./ipas-mid/index.html','./ipas-mid/payload.js'];
self.addEventListener('install',e=>{e.waitUntil(caches.open(CACHE).then(c=>c.addAll(ASSETS)).then(()=>self.skipWaiting()))});
self.addEventListener('activate',e=>{e.waitUntil(caches.keys().then(ks=>Promise.all(ks.filter(k=>k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim()))});
// network-first（2027-01-02）：舊版 cache-first 讓手機一直拿到舊 JS，
// 登入修復部署了使用者還是舊版（「一樣」根因之一）。現在先抓網路最新版
// （no-cache 向伺服器確認），成功更新快取；離線/失敗才用快取，離線刷題照常。
// /__/auth/ 是同源登入回呼，絕不快取、不攔截。
self.addEventListener('fetch',e=>{
  if(e.request.method!=='GET'||!e.request.url.startsWith(self.location.origin))return;
  const url=new URL(e.request.url);
  if(url.pathname.startsWith('/__/'))return;
  e.respondWith(fetch(e.request,{cache:'no-cache'}).then(r=>{
    if(r&&r.ok){const copy=r.clone();caches.open(CACHE).then(c=>c.put(e.request,copy));}
    return r;
  }).catch(()=>caches.match(e.request,{ignoreSearch:true}).then(hit=>hit||caches.match('./index.html'))));
});
