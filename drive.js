/* Google Drive storage with the same small interface the gallery already uses */
window.MC=(()=>{
const CLIENT_ID='599186043224-j25q4cb9hrq7unm9rk73ilhvim8hu5fh.apps.googleusercontent.com';
const SCOPE='https://www.googleapis.com/auth/drive.file';
const API='https://www.googleapis.com/drive/v3/',UP='https://www.googleapis.com/upload/drive/v3/files';
const ls=(k,v)=>{try{if(v===undefined)return localStorage.getItem(k);localStorage.setItem(k,v)}catch{return null}};
const clientId=()=>CLIENT_ID||ls('mc.cid')||'';
const err=(code,msg)=>Object.assign(new Error(msg||code),{code});

/* ---- sign in ---- */
let token=null,expires=0,waiting=null,done=null,client=null,expTimer=0;
try{const t=JSON.parse(ls('mc.token'));if(t&&t.e>Date.now()+60000){token=t.t;expires=t.e}}catch{}
const box=()=>document.getElementById('gbox');
const say=m=>{document.getElementById('gmsg').textContent=m;const t=document.getElementById('gbartext');if(t)t.textContent=m||BAR};
const BAR='Для синхронизации нужен вход';
const live=()=>token&&Date.now()<expires;
/* someone who has signed in here before is not stopped at the door: what is saved on the phone opens at once */
const known=()=>!!(ls('mc.used')||ls('mc.token'));
const bar=()=>document.getElementById('gbar');
async function shareToken(){const c=await caches.open('mc-auth');await c.put('token',new Response(token||''))}
const gis=()=>new Promise((ok,no)=>{if(window.google?.accounts)return ok();const s=document.createElement('script');s.src='https://accounts.google.com/gsi/client';s.onload=ok;s.onerror=()=>{s.remove();no(new Error('нет связи с Google'))};document.head.append(s)});
function needLogin(){
  token=null;
  waiting||=new Promise(r=>done=r);
  if(known()){bar().hidden=false}
  else{box().hidden=false;document.getElementById('gcid').hidden=!!CLIENT_ID;document.getElementById('gcid').value=ls('mc.cid')||''}
  gis().catch(()=>say('Нет связи с Google. Проверь интернет.'));
  return waiting;
}
async function signIn(){
  const typed=document.getElementById('gcid').value.trim();if(!CLIENT_ID&&typed)ls('mc.cid',typed);
  if(!clientId())return say('Вставь Client ID из Google Cloud.');
  say('');
  try{
    if(!window.google?.accounts){await gis();return say('Готово, нажми ещё раз.')}
    client=google.accounts.oauth2.initTokenClient({client_id:clientId(),scope:SCOPE,
      callback:async r=>{
        if(r.error||!r.access_token)return say('Вход не выполнен: '+(r.error||'нет доступа'));
        if(!google.accounts.oauth2.hasGrantedAllScopes(r,SCOPE))return say('Нужно отметить доступ к файлам приложения на Диске.');
        token=r.access_token;expires=Date.now()+(r.expires_in-60)*1000;ls('mc.token',JSON.stringify({t:token,e:expires}));ls('mc.used','1');
        await shareToken();watch();box().hidden=true;bar().hidden=true;say('');remindMe();const d=done;waiting=done=null;d&&d();
        document.querySelectorAll('img[src^="drive-blob/"]').forEach(i=>{if(i.complete&&!i.naturalWidth)i.src=i.src});
        resume();syncAll();
      },
      error_callback:e=>say(e.type==='popup_closed'?'Окно входа закрыто.':'Не открылось окно входа.')});
    /* a known account: Google's window opens and closes by itself */
    const hint=ls('mc.hint');
    client.requestAccessToken(hint?{prompt:'',login_hint:hint,hint}:{prompt:known()?'':'select_account'});
  }catch(e){say(e.message)}
}
/* when the hour is over nothing pops up; the next thing that needs Drive asks */
function watch(){clearTimeout(expTimer);if(token)expTimer=setTimeout(()=>{token=null},Math.max(0,expires-Date.now()))}
async function remindMe(){try{const r=await json(API+'about?fields=user(emailAddress)');if(r.user?.emailAddress)ls('mc.hint',r.user.emailAddress)}catch{}}
/* a picture that is not on the phone yet could not be fetched */
document.addEventListener('error',e=>{const i=e.target;if(i.tagName==='IMG'&&i.src.includes('drive-blob/')&&!live()&&navigator.onLine)needLogin()},true);

async function call(url,opt={}){
  for(;;){
    if(!token||Date.now()>expires){if(!navigator.onLine)throw err('unavailable','нет сети');await needLogin()}
    let r;try{r=await fetch(url,{...opt,headers:{...opt.headers,Authorization:'Bearer '+token},cache:'no-store'})}catch{throw err('unavailable','нет сети')}
    if(r.status===401){token=null;await needLogin();continue}
    if(r.ok)return r;
    const text=await r.text().catch(()=>'');
    if(r.status===404)throw err('not_found');
    if(/storageQuotaExceeded/.test(text))throw err('quota_exceeded');
    if(r.status===429||r.status>=500||/ateLimitExceeded/.test(text))throw err('unavailable','Google занят, попробуй ещё раз');
    console.error(text);let why=text.slice(0,200);try{const x=JSON.parse(text).error;why=(x.errors?.[0]?.reason||x.status||'')+': '+x.message}catch{}
    throw err('drive','ошибка Google Диска '+r.status+'. '+why);
  }
}
const json=async(u,o)=>(await call(u,o)).json();
async function list(q){
  const out=[];let page='';
  do{const r=await json(API+'files?pageSize=1000&spaces=drive&fields=nextPageToken,files(id,version,size,appProperties,createdTime)&q='+encodeURIComponent(q+' and trashed=false')+(page?'&pageToken='+page:''));out.push(...r.files);page=r.nextPageToken}while(page);
  return out;
}
const has=(k,v)=>`appProperties has { key='${k}' and value='${v}' }`;
const trash=id=>call(API+'files/'+id,{method:'PATCH',headers:{'content-type':'application/json'},body:'{"trashed":true}'});

let folder=null;
function getFolder(){
  return folder||=(async()=>{
    const found=await list(has('mc','folder'));
    if(found.length)return found.sort((a,b)=>a.createdTime.localeCompare(b.createdTime))[0].id;
    return (await json(API+'files?fields=id',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({name:'MoonCrow',mimeType:'application/vnd.google-apps.folder',appProperties:{mc:'folder'}})})).id;
  })().catch(e=>{folder=null;throw e});
}
async function create(meta,blob){
  meta.parents=[await getFolder()];
  if(blob.size<=4e6){
    const b='mc'+Math.random().toString(36).slice(2);
    const body=new Blob([`--${b}\r\ncontent-type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(meta)}\r\n--${b}\r\ncontent-type: ${blob.type||'application/octet-stream'}\r\n\r\n`,blob,`\r\n--${b}--`]);
    return json(UP+'?uploadType=multipart&fields=id,version',{method:'POST',headers:{'content-type':'multipart/related; boundary='+b},body});
  }
  const s=await call(UP+'?uploadType=resumable&fields=id,version',{method:'POST',headers:{'content-type':'application/json; charset=UTF-8','x-upload-content-type':blob.type},body:JSON.stringify(meta)});
  return json(s.headers.get('location'),{method:'PUT',body:blob});
}

/* ---- documents: one JSON file per collection ---- */
const cols=new Map();
let idb;
const store=new Promise(ok=>{const q=indexedDB.open('mooncrow',1);q.onupgradeneeded=()=>q.result.createObjectStore('cols');q.onsuccess=()=>{idb=q.result;ok()};q.onerror=()=>ok()});
const cached=p=>new Promise(ok=>{if(!idb)return ok();const q=idb.transaction('cols').objectStore('cols').get(p);q.onsuccess=()=>ok(q.result);q.onerror=()=>ok()});
const remember=c=>new Promise(ok=>{if(!idb)return ok(false);
  try{const t=idb.transaction('cols','readwrite');t.objectStore('cols').put({docs:c.docs,fileId:c.fileId,version:c.version,ops:c.ops},c.path);t.oncomplete=()=>ok(true);t.onerror=t.onabort=()=>ok(false)}catch{ok(false)}});
async function col(path){
  await store;
  let c=cols.get(path);
  if(!c){c={path,docs:{},fileId:null,version:null,synced:false,checked:0,ops:[],ls:new Set(),chain:Promise.resolve(),queued:false,retry:0};cols.set(path,c);
    c.ready=cached(path).then(s=>{if(s)Object.assign(c,s)})}
  await c.ready;return c;
}
const serial=(c,f)=>{const p=c.chain.then(f);c.chain=p.catch(()=>{});return p};
/* what the app sees: the copy from Drive with the changes still on their way */
const apply=(docs,ops)=>{const out={...docs};for(const o of ops){
  if(o.type==='set')out[o.id]=o.data;else if(o.type==='delete')delete out[o.id];else if(out[o.id])out[o.id]={...out[o.id],...o.data}}return out};
const snap=c=>{const docs=Object.entries(apply(c.docs,c.ops)).map(([id,d])=>({id,exists:true,data:()=>structuredClone(d)}));return{docs,size:docs.length,metadata:{fromCache:!c.synced}}};
const emit=c=>c.ls.forEach(l=>{try{l.cb(snap(c))}catch(e){console.error(e)}});
/* bring c up to date with Drive; returns true when something changed */
async function pull(c,meta){
  /* a known file is asked for by id: Drive's search can lag behind a fresh upload */
  if(!meta&&c.fileId){
    try{const m=await json(API+'files/'+c.fileId+'?fields=id,version,trashed');if(!m.trashed)meta=m}catch(e){if(e.code!=='not_found')throw e}
    if(!meta){c.fileId=c.version=null;meta=undefined}
  }
  if(!meta){
    const f=await list(has('mc','db')+' and '+has('col',c.path));
    meta=f.sort((a,b)=>a.createdTime.localeCompare(b.createdTime))[0]||null;
  }
  let changed=!c.synced;
  if(!meta){if(Object.keys(c.docs).length)changed=true;c.docs={};c.fileId=c.version=null}
  else if(meta.id!==c.fileId||meta.version!==c.version){
    c.docs=await json(API+'files/'+meta.id+'?alt=media');c.fileId=meta.id;c.version=meta.version;changed=true;
  }
  c.synced=true;c.checked=Date.now();if(changed)remember(c);return changed;
}
const sync=(c,meta)=>serial(c,async()=>{if(await pull(c,meta))emit(c)});
/* A change is stored on the phone and shown at once; it travels to Drive right after,
   many changes in one request, and is kept until Drive has it. */
function flush(c){
  if(c.queued)return c.chain;
  c.queued=true;clearTimeout(c.retry);
  return serial(c,async()=>{
    c.queued=false;
    if(!c.ops.length)return;
    await pull(c);
    const n=c.ops.length,docs=apply(c.docs,c.ops.slice(0,n));
    if(!Object.keys(docs).length&&c.path.endsWith('/items')){
      if(c.fileId)await trash(c.fileId).catch(e=>{if(e.code!=='not_found')throw e});
      c.fileId=c.version=null;
    }else{
      const body=new Blob([JSON.stringify(docs)],{type:'application/json'});
      const r=c.fileId?await json(UP+'/'+c.fileId+'?uploadType=media&fields=id,version',{method:'PATCH',headers:{'content-type':'application/json'},body})
        :await create({name:'db '+c.path.replace(/\//g,' ')+'.json',appProperties:{mc:'db',col:c.path}},body);
      c.fileId=r.id;c.version=r.version;
    }
    c.docs=docs;c.ops.splice(0,n);await remember(c);emit(c);
    if(c.ops.length)flush(c).catch(()=>{});
  }).catch(e=>{
    c.queued=false;console.warn(e);
    if(c.ops.length){c.retry=setTimeout(()=>flush(c).catch(()=>{}),10000);if(e.code!=='unavailable'&&typeof toast==='function')toast('Пока не сохранено на Диск: '+e.message)}
    throw e;
  });
}
async function write(path,op){
  const c=await col(path);
  if(op.type==='update'&&!apply(c.docs,c.ops)[op.id])throw err('not_found','запись не найдена');
  c.ops.push(op);
  const kept=await remember(c);emit(c);
  const sent=flush(c);
  if(kept)sent.catch(()=>{});else await sent;
}
/* send what an earlier visit did not manage to */
async function resume(){
  await store;if(!idb)return;
  const keys=await new Promise(ok=>{const q=idb.transaction('cols').objectStore('cols').getAllKeys();q.onsuccess=()=>ok(q.result);q.onerror=()=>ok([])});
  for(const k of keys){const c=await col(k);if(c.ops.length)flush(c).catch(()=>{})}
}
const newId=()=>Date.now().toString(36)+Math.random().toString(36).slice(2,8);
const collection=path=>({
  doc(id=newId()){return{id,
    set:v=>write(path,{type:'set',id,data:structuredClone(v)}),
    update:v=>write(path,{type:'update',id,data:structuredClone(v)}),
    delete:()=>write(path,{type:'delete',id}),
    collection:s=>collection(path+'/'+id+'/'+s)}},
  async get(){const c=await col(path);if(c.fileId&&!live())return snap(c);if(!c.synced||Date.now()-c.checked>15000){try{await sync(c)}catch(e){if(e.code!=='unavailable'||!c.fileId)throw e}}return snap(c)},
  onSnapshot(cb,fail){
    let got=false,c,off=false;const l={cb:v=>{got=true;cb(v)}};
    col(path).then(x=>{if(off)return;c=x;c.ls.add(l);if(c.fileId||c.synced)l.cb(snap(c));sync(c).then(()=>{if(!off&&!got)l.cb(snap(c))}).catch(e=>{if(!(e.code==='unavailable'&&c.fileId))fail&&fail(e)})});
    return()=>{off=true;c?.ls.delete(l)};
  }
});
let syncing=false;
async function syncAll(){
  if(syncing||!token||!navigator.onLine)return;syncing=true;
  try{
    const watched=[...cols.values()].filter(c=>c.ls.size);if(!watched.length)return;
    const files=(await list(has('mc','db'))).sort((a,b)=>a.createdTime.localeCompare(b.createdTime));
    for(const c of watched)if(!c.ops.length)await sync(c,files.find(f=>f.appProperties?.col===c.path));
  }catch(e){console.warn(e)}finally{syncing=false}
}
document.addEventListener('visibilitychange',()=>{if(!document.hidden)syncAll()});
addEventListener('online',()=>{resume();syncAll()});
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&token)resume()});
setInterval(()=>{if(!document.hidden)syncAll()},30000);

/* ---- files ---- */
const assets={
  async upload(blob){const r=await create({name:'mc-'+newId(),appProperties:{mc:'file'}},blob);
    try{await(await caches.open('mc-files')).put('drive-blob/'+r.id,new Response(blob,{headers:{'content-type':blob.type}}))}catch{}
    return{id:r.id}},
  async delete(id){for(const n of ['mc-files','mc-thumbs'])await(await caches.open(n)).delete('drive-blob/'+id);await trash(id)},
  async list(){
    const [files,about]=await Promise.all([list(has('mc','file')),json(API+'about?fields=storageQuota')]);
    const q=about.storageQuota;return{usage:{files:files.length,appBytes:files.reduce((n,f)=>n+(+f.size||0),0),bytes:+q.usage,maxBytes:+(q.limit||q.usage)}};
  }
};
const downloads={async save({filename,data}){const a=document.createElement('a');a.href=URL.createObjectURL(data instanceof Blob?data:new Blob([data]));a.download=filename;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),60000)}};

/* the storage could not be opened: say why and offer a way out */
function broke(e){
  box().hidden=false;document.getElementById('genter').hidden=true;document.getElementById('gretry').hidden=document.getElementById('gagain').hidden=false;
  say('Не получилось открыть хранилище. '+((e&&e.message)||e));
}
const again=()=>{try{for(const k of ['mc.token','mc.used','mc.hint'])localStorage.removeItem(k)}catch{}location.reload()};
const start=(async()=>{
  if(!('serviceWorker' in navigator))throw new Error('браузер не подходит');
  await navigator.serviceWorker.register('sw.js');await navigator.serviceWorker.ready;
  if(!navigator.serviceWorker.controller)await new Promise(r=>{navigator.serviceWorker.addEventListener('controllerchange',r,{once:true});setTimeout(r,3000)});
  navigator.storage?.persist?.();
  if(token){await shareToken();watch()}else if(navigator.onLine){if(known()){needLogin()}else await needLogin()}
  if(token)resume();
})();
const need=()=>live()?Promise.resolve():needLogin();
return{signIn,need,broke,again,use:async k=>{await start;return{db:{collection},assets,downloads,user:{id:async()=>'me'}}[k]}};
})();
