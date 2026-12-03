/* Solo archivos visuales; NUNCA guardar datos del restaurante ni respuestas de Supabase offline. */
const CACHE='mesa-clara-cloud-v5';
const ASSETS=['/','/index.html','/style.css','/app.js','/favicon.svg','/favicon.svg?v=5','/icon.svg','/icon.svg?v=5','/mesa-clara-isotipo.svg','/mesa-clara-lockup.svg','/mesa-clara-lockup-dark.svg'];
self.addEventListener('install',event=>event.waitUntil(caches.open(CACHE).then(c=>c.addAll(ASSETS)).then(()=>self.skipWaiting())));
self.addEventListener('activate',event=>event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',event=>{
 const url=new URL(event.request.url);
 if(url.origin!==self.location.origin || event.request.method!=='GET')return;
 // config.js siempre debe pedirse en línea; no contiene secretos pero puede cambiar entre despliegues.
 if(url.pathname==='/config.js')return;
 event.respondWith(fetch(event.request).catch(()=>caches.match(event.request)));
});
