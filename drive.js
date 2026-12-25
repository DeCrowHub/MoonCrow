/* Google Drive storage with the same small interface the gallery already uses */
window.MC=(()=>{
const CLIENT_ID='599186043224-j25q4cb9hrq7unm9rk73ilhvim8hu5fh.apps.googleusercontent.com';
const SCOPE='https://www.googleapis.com/auth/drive.file';
const API='https://www.googleapis.com/drive/v3/',UP='https://www.googleapis.com/upload/drive/v3/files';
const ls=(k,v)=>{try{if(v===undefined)return localStorage.getItem(k);localStorage.setItem(k,v)}catch{return null}};
const clientId=()=>CLIENT_ID||ls('mc.cid')||'';
const err=(code,msg)=>Object.assign(new Error(msg||code),{code});

/* ---- diagnostics: a small log kept only on this phone, reasons in plain words ---- */
const LOG_MAX=100;
const readLog=()=>{try{return JSON.parse(ls('mc.log'))||[]}catch{return[]}};
const writeLog=l=>ls('mc.log',JSON.stringify(l.slice(-LOG_MAX)));
/* nothing personal goes into the log: addresses, mail, quoted names and long codes are cut out */
const scrub=m=>String(m??'').replace(/(https?|blob):\S+/g,'[адрес]').replace(/\S+@\S+/g,'[почта]').replace(/«[^»]*»|"[^"]*"|'[^']*'/g,'[…]').replace(/[A-Za-z0-9_\-.]{28,}/g,'[…]').slice(0,140);
function reason(e){
  if(e?.code==='quota_exceeded')return'Google Drive переполнен';
  if(e?.code==='unavailable')return !navigator.onLine?'Нет подключения к интернету':e.status?'Google Drive временно не отвечает ('+e.status+')':'Нет связи с Google Drive';
  if(e?.code==='drive')return'Google Drive отклонил запрос ('+e.status+(e.why?', '+scrub(e.why):'')+')';
  if(e?.code==='not_found')return'Файл на Диске не найден';
  if(e?.name==='QuotaExceededError')return'Память телефона переполнена';
  return scrub((e?.name&&e.name!=='Error'?e.name+': ':'')+(e?.message||e));
}
/* the same trouble is one entry that gets updated, not a new line on every attempt */
function note(op,what,why,result,open=false){
  const log=readLog();let i=log.length-1;
  while(i>=0&&!(log[i].op===op&&log[i].what===what&&(open?log[i].open:log[i].why===why&&i===log.length-1)))i--;
  const n=i>=0?log.splice(i,1)[0].n+1:1;
  log.push({t:Date.now(),op,what,why,result,n,open});writeLog(log);
}
function settle(op,what,result){
  const log=readLog();let hit=false;
  for(const x of log)if(x.open&&x.op===op&&(!what||x.what===what)){x.open=false;x.result=result;hit=true}
  if(hit)writeLog(log);
}
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
addEventListener('error',e=>{if(e instanceof ErrorEvent&&e.message)note('Ошибка приложения','Код приложения',reason(e.error||e.message),'Приложение продолжает работу')});
addEventListener('unhandledrejection',e=>note('Ошибка приложения','Код приложения',reason(e.reason),'Приложение продолжает работу'));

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
  if(known()){bar().hidden=false;if(sbar){sbar.hidden=true;room()}note('Вход','Авторизация Google','Вход истёк или не выполнен','Нужно войти ещё раз',true)}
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
        await shareToken();watch();box().hidden=true;bar().hidden=true;say('');remindMe();settle('Вход',null,'Вход выполнен');const d=done;waiting=done=null;d&&d();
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
document.addEventListener('error',e=>{
  const i=e.target;if(i.tagName!=='IMG'||!i.src.includes('drive-blob/'))return;
  i.dataset.broken='1';if(!navigator.onLine)return;
  if(!live())return void needLogin();
  const n=+i.dataset.tries||0;
  if(n<2){i.dataset.tries=n+1;setTimeout(()=>{if(i.isConnected)redraw(i)},[1500,5000][n])}
  else if(n===2){i.dataset.tries=3;note('Загрузка картинки','Изображение','Не загрузилось после двух повторов','Откроется при следующем запуске')}
},true);
document.addEventListener('load',e=>{const i=e.target;if(i.tagName==='IMG'){delete i.dataset.broken;delete i.dataset.tries}},true);
const redraw=i=>{const u=new URL(i.src);u.searchParams.set('r',Date.now().toString(36));i.src=u.href};
addEventListener('online',()=>document.querySelectorAll('img[data-broken]').forEach(i=>{delete i.dataset.tries;redraw(i)}));

async function call(url,opt={}){
  const safe=!opt.method||opt.method==='GET'||opt.method==='PATCH';let again=0;
  const pause=()=>safe&&navigator.onLine&&again<2&&sleep([1000,3000][again++]).then(()=>true);
  for(;;){
    if(!token||Date.now()>expires){if(!navigator.onLine)throw err('unavailable','нет сети');await needLogin()}
    let r;try{r=await fetch(url,{...opt,headers:{...opt.headers,Authorization:'Bearer '+token},cache:'no-store'})}catch{if(await pause())continue;throw err('unavailable','нет сети')}
    if(r.status===401){token=null;await needLogin();continue}
    if(r.ok)return r;
    const text=await r.text().catch(()=>'');
    if(r.status===404)throw err('not_found');
    if(/storageQuotaExceeded/.test(text))throw err('quota_exceeded');
    if(r.status===429||r.status>=500||/ateLimitExceeded/.test(text)){if(await pause())continue;throw Object.assign(err('unavailable','Google занят, попробуй ещё раз'),{status:r.status})}
    console.error(text);let why=text.slice(0,200),short='';try{const x=JSON.parse(text).error;short=x.errors?.[0]?.reason||x.status||'';why=short+': '+x.message}catch{}
    throw Object.assign(err('drive','ошибка Google Диска '+r.status+'. '+why),{status:r.status,why:short});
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
  if(!c){c={path,docs:{},fileId:null,version:null,synced:false,checked:0,ops:[],ls:new Set(),chain:Promise.resolve(),queued:false,retry:0,tries:0,fail:null};cols.set(path,c);
    c.ready=cached(path).then(s=>{if(s)Object.assign(c,s)})}
  await c.ready;return c;
}
const label=c=>c.path.endsWith('/items')?'Страницы альбома':'Каталог и настройки';
const DELAYS=[10,30,60,300];
/* one line at the bottom that changes as things change, instead of a message per attempt */
let sbar=null,hushed='',told=false;
const clock=t=>new Date(t).toLocaleTimeString('ru-RU',{hour:'2-digit',minute:'2-digit'});
function status(){
  const failed=[...cols.values()].filter(c=>c.fail&&c.ops.length);
  if(!failed.length){
    if(sbar){sbar.hidden=true;room()}hushed='';
    if(told){told=false;if(typeof toast==='function')toast('Всё отправлено на Диск')}
    return;
  }
  if(!sbar){
    sbar=document.createElement('div');sbar.id='sbar';sbar.setAttribute('role','status');
    sbar.style.cssText='position:fixed;left:12px;right:12px;bottom:calc(76px + env(safe-area-inset-bottom));z-index:31;display:flex;align-items:center;gap:8px;padding:8px 8px 8px 14px;background:var(--panel);color:var(--ink);border:1px solid var(--acc);border-radius:12px;font-size:13px;line-height:1.35';
    const text=document.createElement('span');text.style.cssText='flex:1;min-width:0';
    const go=document.createElement('button');go.type='button';go.className='pill';go.textContent='Повторить';go.onclick=()=>resume();
    const x=document.createElement('button');x.type='button';x.textContent='✕';x.setAttribute('aria-label','Скрыть');x.onclick=()=>{sbar.hidden=true;hushed=sbar.dataset.key;room()};
    sbar.append(text,go,x);document.body.append(sbar);
  }
  const next=Math.min(...failed.map(c=>c.fail.next||Infinity)),why=failed[0].fail.why;
  sbar.firstChild.textContent='Ждёт отправки: '+failed.reduce((n,c)=>n+c.ops.length,0)+'. '+why+'. '+(next<Infinity?'Следующая попытка в '+clock(next)+'.':'Повторы остановлены, изменения сохранены на телефоне.');
  sbar.dataset.key=why+(next<Infinity);told=true;
  sbar.hidden=hushed===sbar.dataset.key||!bar().hidden||!box().hidden;room();
}
/* pages get extra room below, so the line never covers their last buttons */
function room(){
  if(!document.getElementById('sbcss')){const c=document.createElement('style');c.id='sbcss';c.textContent='body.sbar main,body.sbar #cabbody{padding-bottom:190px!important}body:has(#modal:not([hidden])) #sbar{display:none!important}';document.head.append(c)}
  document.body.classList.toggle('sbar',!!sbar&&!sbar.hidden);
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
  c.synced=true;c.checked=Date.now();ls('mc.synced',String(c.checked));settle('Синхронизация',label(c),'Получено после повтора');if(changed)remember(c);return changed;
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
    c.tries=0;c.fail=null;ls('mc.synced',String(Date.now()));settle('Отправка на Диск',label(c),'Отправлено');status();
    if(c.ops.length)flush(c).catch(()=>{});
  }).catch(e=>{
    c.queued=false;console.warn(e);
    if(c.ops.length){
      /* no point repeating by the clock when the Drive is full, refuses, or there is no network */
      const stop=e.code==='quota_exceeded'||e.code==='drive'||!navigator.onLine||c.tries>=DELAYS.length;
      const wait=stop?0:DELAYS[c.tries++]*1000,why=reason(e);
      clearTimeout(c.retry);c.fail={why,next:stop?0:Date.now()+wait};
      if(!stop)c.retry=setTimeout(()=>flush(c).catch(()=>{}),wait);
      note('Отправка на Диск',label(c),why,stop?'Повторы остановлены, изменения в очереди':'Будет повтор, изменения в очереди',true);status();
    }
    throw e;
  });
}
async function write(path,op){
  const c=await col(path);
  if(op.type==='update'&&!apply(c.docs,c.ops)[op.id])throw err('not_found','запись не найдена');
  c.ops.push(op);
  const kept=await remember(c);emit(c);
  if(!kept)note('Сохранение на телефоне',label(c),'Не удалось записать в память телефона','Отправляется сразу на Диск');
  /* while the queue is waiting or stopped, a new change just joins it */
  if(kept&&c.fail){status();return}
  const sent=flush(c);
  if(kept)sent.catch(()=>{});else await sent;
}
/* send what an earlier visit did not manage to */
async function resume(){
  await store;if(!idb)return;
  const keys=await new Promise(ok=>{const q=idb.transaction('cols').objectStore('cols').getAllKeys();q.onsuccess=()=>ok(q.result);q.onerror=()=>ok([])});
  for(const k of keys){const c=await col(k);if(c.ops.length){c.tries=0;flush(c).catch(()=>{})}}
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
    col(path).then(x=>{if(off)return;c=x;c.ls.add(l);if(c.fileId||c.synced)l.cb(snap(c));sync(c).then(()=>{if(!off&&!got)l.cb(snap(c))}).catch(e=>{note('Синхронизация',label(c),reason(e),c.fileId?'Показана копия с телефона':'Не получено',true);if(!(e.code==='unavailable'&&c.fileId))fail&&fail(e)})});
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
  }catch(e){console.warn(e);note('Синхронизация','Каталог и настройки',reason(e),'Повтор при следующей проверке',true)}finally{syncing=false}
}
document.addEventListener('visibilitychange',()=>{if(!document.hidden)syncAll()});
addEventListener('online',()=>{resume();syncAll()});
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&token)resume()});
setInterval(()=>{if(!document.hidden)syncAll()},30000);

/* ---- files ---- */
const assets={
  async upload(blob){let r;try{r=await create({name:'mc-'+newId(),appProperties:{mc:'file'}},blob)}catch(e){note('Загрузка файла','Фото или обложка',reason(e),'Не сохранено: добавь файл ещё раз',true);throw e}
    settle('Загрузка файла',null,'Загружено после повтора');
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
  if(token||!navigator.onLine)resume();
})();
const need=()=>live()?Promise.resolve():needLogin();
async function queue(){
  await store;
  if(idb){const keys=await new Promise(ok=>{const q=idb.transaction('cols').objectStore('cols').getAllKeys();q.onsuccess=()=>ok(q.result);q.onerror=()=>ok([])});for(const k of keys)await col(k)}
  return[...cols.values()].filter(c=>c.ops.length).map(c=>({label:label(c),n:c.ops.length,why:c.fail?.why||'',next:c.fail?.next||0,
    state:waiting&&!live()?'ждёт входа':!c.fail?'отправляется':c.fail.next?'повтор в '+clock(c.fail.next):'повторы остановлены'}));
}
const probe=()=>new Promise((ok,no)=>{
  const q=indexedDB.open('mooncrow-probe',1);q.onupgradeneeded=()=>q.result.createObjectStore('p');q.onerror=()=>no(q.error);
  q.onsuccess=()=>{const db=q.result;try{const t=db.transaction('p','readwrite'),p=t.objectStore('p');p.put('ok','k');const g=p.get('k');p.delete('k');t.oncomplete=()=>{db.close();g.result==='ok'?ok():no(new Error('записанное не читается'))};t.onerror=t.onabort=()=>{db.close();no(t.error)}}catch(e){db.close();no(e)}};
});
async function ask(url){
  const r=await fetch(url,{headers:{Authorization:'Bearer '+token},cache:'no-store',signal:AbortSignal.timeout(10000)}).catch(()=>{throw err('unavailable')});
  if(r.ok)return r.json();
  const text=await r.text().catch(()=>'');
  throw r.status===401?new Error('вход больше не действует'):/storageQuota/.test(text)?err('quota_exceeded'):Object.assign(err(r.status===429||r.status>=500?'unavailable':'drive'),{status:r.status});
}
async function check(){
  const out=[],add=(name,ok,text)=>out.push({name,ok,text});
  try{
    if(!idb)throw new Error('не открывается');await probe();
    const e=await navigator.storage?.estimate?.();add('Память телефона',true,'Работает'+(e?'. Занято '+Math.round(e.usage/1048576)+' МБ':''));
  }catch(e){add('Память телефона',false,reason(e))}
  const on=navigator.onLine,signed=live();
  add('Интернет',on,on?'Есть':'Нет подключения');
  add('Вход в Google',!!signed,signed?'Выполнен, действует ещё '+Math.max(1,Math.round((expires-Date.now())/60000))+' мин':'Нужно войти ещё раз');
  if(!on||!signed){const why=on?'Не проверено: нужен вход':'Не проверено: нет интернета';add('Google Drive',null,why);add('Синхронизация',null,why)}
  else{
    try{
      const q=(await ask(API+'about?fields=storageQuota')).storageQuota,full=q.limit&&+q.usage>=+q.limit;
      add('Google Drive',!full,full?'Google Drive переполнен':'Доступен'+(q.limit?'. Свободно '+((q.limit-q.usage)/1073741824).toFixed(1)+' ГБ':''));
    }catch(e){add('Google Drive',false,reason(e))}
    try{
      const f=await ask(API+'files?pageSize=100&fields=files(id)&q='+encodeURIComponent(has('mc','db')+' and trashed=false'));
      add('Синхронизация',true,f.files.length?'Данные на Диске читаются':'На Диске пока нет сохранённых данных');
    }catch(e){add('Синхронизация',false,reason(e))}
  }
  const q=await queue(),stuck=q.filter(x=>x.state==='повторы остановлены'),n=q.reduce((a,x)=>a+x.n,0);
  add('Очередь',!n,!n?'Пусто, всё отправлено':'Ждёт отправки: '+n+(stuck.length?'. Остановлено: '+stuck[0].why:''));
  return out;
}
const diag={
  check,retry:resume,queue,log:()=>readLog().reverse(),clear:()=>writeLog([]),
  state:async()=>({online:navigator.onLine,signed:!!live(),synced:+ls('mc.synced')||0,storage:!!idb,queue:await queue()}),
  async report(){
    const s=await diag.state(),at=t=>new Date(t).toLocaleString('ru-RU');
    return['MoonCrow — журнал диагностики',at(Date.now()),'',
      'Интернет: '+(s.online?'есть':'нет'),'Вход в Google: '+(s.signed?'выполнен':'нужен'),'Память телефона: '+(s.storage?'открыта':'не открывается'),
      'Последняя синхронизация: '+(s.synced?at(s.synced):'не было'),
      'Очередь: '+(s.queue.length?s.queue.map(x=>x.label+' — '+x.n+', '+x.state+(x.why?' ('+x.why+')':'')).join('; '):'пусто'),
      'Браузер: '+navigator.userAgent,'','Ошибки (новые сверху):',
      ...diag.log().map(x=>at(x.t)+' | '+x.op+' | '+x.what+' | '+x.why+' | '+x.result+(x.n>1?' | повторов: '+x.n:''))].join('\r\n')+'\r\n';
  }
};
const appError=e=>note('Действие не выполнено','Приложение',reason(e),'Показано сообщение');
return{signIn,need,broke,again,diag,note:appError,use:async k=>{await start;return{db:{collection},assets,downloads,user:{id:async()=>'me'}}[k]}};
})();
