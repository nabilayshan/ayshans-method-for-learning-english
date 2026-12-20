const CACHE_NAME='ayshan-english-v1';
const SHELL=['./','./index.html','./lesson.html','./lessons.js','./manifest.webmanifest'];
self.addEventListener('install',event=>{
 event.waitUntil(caches.open(CACHE_NAME).then(cache=>cache.addAll(SHELL)).then(()=>self.skipWaiting()));
});
self.addEventListener('activate',event=>{
 event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith('ayshan-english-')&&k!==CACHE_NAME).map(k=>caches.delete(k)))).then(()=>self.clients.claim()));
});
const audioJobs=new Map();
async function getAndCacheAudio(url){
 const key=url.href;
 if(audioJobs.has(key))return (await audioJobs.get(key)).clone();
 const job=(async()=>{
  const cache=await caches.open(CACHE_NAME);
  const sameOrigin=url.origin===self.location.origin;
  const request=new Request(url.href,{method:'GET',mode:sameOrigin?'same-origin':'no-cors',credentials:'omit',cache:'no-store'});
  const response=await fetch(request);
  if(!response.ok&&response.type!=='opaque')throw new Error('تعذر تنزيل ملف الصوت (HTTP '+response.status+').');
  await cache.put(key,response.clone());
  return response;
 })();
 audioJobs.set(key,job);
 try{return (await job).clone();}finally{audioJobs.delete(key);}
}
async function cacheAudio(url){await getAndCacheAudio(url);}
self.addEventListener('message',event=>{
 if(!event.data||event.data.type!=='CACHE_AUDIO')return;
 const port=event.ports&&event.ports[0];
 event.waitUntil((async()=>{
  try{
   const url=new URL(event.data.url,self.location.href);
   if(!/\.mp3$/i.test(url.pathname))throw new Error('رابط ملف الصوت غير صالح.');
   await cacheAudio(url);
   if(port)port.postMessage({ok:true});
  }catch(error){if(port)port.postMessage({ok:false,error:error.message||'فشل حفظ الصوت.'});}
 })());
});
self.addEventListener('fetch',event=>{
 const request=event.request;if(request.method!=='GET')return;
 const url=new URL(request.url);
 if(/\.mp3$/i.test(url.pathname)){
  event.respondWith((async()=>{
   const cache=await caches.open(CACHE_NAME),cached=await cache.match(url.href);
   if(cached)return cached;
   try{
    return await getAndCacheAudio(url);
   }catch(_){return new Response('هذا الصوت غير متاح دون اتصال. احفظ الدرس أثناء الاتصال أولاً.',{status:503,headers:{'Content-Type':'text/plain; charset=utf-8'}});}
  })());return;
 }
 if(url.origin!==self.location.origin)return;
 if(request.mode==='navigate'){
  event.respondWith(fetch(request).then(response=>{
   if(response.ok)caches.open(CACHE_NAME).then(cache=>cache.put(request,response.clone()));
   return response;
  }).catch(async()=> (await caches.match(request))||(await caches.match('./lesson.html'))||(await caches.match('./index.html'))));
  return;
 }
 if(/\.(?:js|webmanifest)$/i.test(url.pathname)){
  event.respondWith((async()=>{
   const cache=await caches.open(CACHE_NAME);
   try{const response=await fetch(request);if(response.ok)await cache.put(request,response.clone());return response;}
   catch(_){return (await cache.match(request))||Response.error();}
  })());
 }
});
