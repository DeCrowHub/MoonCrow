const APP='mooncrow-app-3';
self.addEventListener('install',e=>{self.skipWaiting();e.waitUntil(caches.open(APP).then(c=>c.addAll(['./','index.html','drive.js?v=3','manifest.webmanifest','icon-192.png','icon-512.png'].map(u=>new Request(u,{cache:'reload'})))))});
self.addEventListener('activate',e=>e.waitUntil(self.clients.claim()));
async function file(req,id){
  const store=await caches.open('mc-files'),key='drive-blob/'+id;
  const hit=await store.match(key);if(hit)return hit;
  const t=await(await caches.open('mc-auth')).match('token'),token=t&&await t.text();
  if(!token)return new Response('',{status:401});
  const r=await fetch('https://www.googleapis.com/drive/v3/files/'+encodeURIComponent(id)+'?alt=media',{headers:{Authorization:'Bearer '+token}});
  if(r.ok)await store.put(key,r.clone()).catch(()=>{});
  return r;
}
self.addEventListener('fetch',e=>{
  const r=e.request;if(r.method!=='GET')return;
  const url=new URL(r.url),own=url.origin===location.origin;
  const m=own&&url.pathname.match(/\/drive-blob\/([^/]+)$/);
  if(m)return e.respondWith(file(r,m[1]).catch(()=>new Response('',{status:504})));
  if(!own&&!['fonts.googleapis.com','fonts.gstatic.com','cdn.jsdelivr.net'].includes(url.host))return;
  /* own files skip the browser's 10-minute cache, so an update shows at once */
  const net=()=>fetch(own?new Request(r.url,{cache:'no-cache'}):r).then(res=>{if(res.ok||res.type==='opaque'){const copy=res.clone();caches.open(APP).then(c=>c.put(r,copy))}return res});
  /* own files: newest first, so updates arrive; fonts and libraries: cached first */
  e.respondWith(own?net().catch(()=>caches.match(r,{ignoreSearch:true})):caches.match(r).then(h=>h||net()));
});
