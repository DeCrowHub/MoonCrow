const APP='mooncrow-app-38';
self.addEventListener('install',e=>{self.skipWaiting();e.waitUntil(caches.open(APP).then(c=>c.addAll(['./','index.html','drive.js?v=9','manifest.webmanifest','icon-192.png','icon-512.png'].map(u=>new Request(u,{cache:'reload'})))))});
self.addEventListener('activate',e=>e.waitUntil(self.clients.claim()));
/* small copies for the grids: made once on the phone, two at a time so it stays smooth */
let busy=0;const queue=[];
const slot=()=>new Promise(ok=>{if(busy<2){busy++;ok()}else queue.push(ok)});
const free=()=>{const next=queue.shift();next?next():busy--};
async function thumbnail(req,id){
  const store=await caches.open('mc-thumbs'),key='drive-blob/'+id;
  const hit=await store.match(key);if(hit)return hit;
  await slot();
  try{
    const full=await file(req,id);if(!full.ok)return full;
    const blob=await full.blob();
    try{
      const bmp=await createImageBitmap(blob,{resizeWidth:360,resizeQuality:'medium'});
      const c=new OffscreenCanvas(bmp.width,bmp.height);c.getContext('2d').drawImage(bmp,0,0);bmp.close();
      const small=await c.convertToBlob({type:'image/webp',quality:.8});
      const res=new Response(small,{headers:{'content-type':small.type}});
      await store.put(key,res.clone()).catch(()=>{});
      return res;
    }catch{return new Response(blob,{headers:{'content-type':blob.type}})}
  }finally{free()}
}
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
  const r=e.request;
  /* «Поделиться» → MoonCrow: keep the picture, open the app, it asks what to make of it */
  if(r.method==='POST'&&new URL(r.url).origin===location.origin&&new URL(r.url).pathname.endsWith('/share'))return e.respondWith((async()=>{
    try{const f=(await r.formData()).get('image');if(f&&f.size)await(await caches.open('mc-share')).put('shared-image',new Response(f,{headers:{'content-type':f.type||'image/jpeg'}}))}catch{}
    return Response.redirect('./',303);
  })());
  if(r.method!=='GET')return;
  const url=new URL(r.url),own=url.origin===location.origin;
  const m=own&&url.pathname.match(/\/drive-blob\/([^/]+)$/);
  if(m)return e.respondWith((url.searchParams.has('w')?thumbnail:file)(r,m[1]).catch(()=>new Response('',{status:504})));
  if(!own&&!['fonts.googleapis.com','fonts.gstatic.com','cdn.jsdelivr.net'].includes(url.host))return;
  /* own files skip the browser's 10-minute cache, so an update shows at once */
  const net=()=>fetch(own?new Request(r.url,{cache:'no-cache'}):r).then(res=>{if(res.ok||res.type==='opaque'){const copy=res.clone();caches.open(APP).then(c=>c.put(r,copy))}return res});
  /* own files: newest first, so updates arrive; fonts and libraries: cached first */
  e.respondWith(own?net().catch(()=>caches.match(r,{ignoreSearch:true})):caches.match(r).then(h=>h||net()));
});
