import {fresh,assertState,prepareExchange,migrateExchange} from '../src/engine.js';
import {handle,getRegionalSnapshots} from '../src/api.js';
import {pullReplica,sameSecret} from '../src/replication.js';
import {publicSnapshot} from '../src/engine/app/publicSnapshot.js';
import {publishPublicMarket} from './public-market.mjs';
const SNAPSHOT_URL='https://dr7125gon.github.io/hearthstone-ladder/data/latest.json';
const SNAPSHOT_NA_URL='https://github.com/dr7125gon/hearthstone-ladder/releases/download/exchange-snapshot-us/latest.json';
const SNAPSHOT_EU_URL='https://github.com/dr7125gon/hearthstone-ladder/releases/download/exchange-snapshot-eu/latest.json';
const same=(a,b)=>{if(!a||!b||a.length!==b.length)return false;let x=0;for(let i=0;i<a.length;i++)x|=a.charCodeAt(i)^b.charCodeAt(i);return x===0;};
const json=(data,status=200)=>Response.json(data,{status,headers:{'cache-control':'no-store','x-content-type-options':'nosniff'}});
export function postgresRPC(url,key,fetcher=fetch){
 if(!url||!key)throw Error('Supabase service configuration missing');
 return async(name,args={})=>{
  const r=await fetcher(url.replace(/\/$/,'')+'/rest/v1/rpc/'+name,{method:'POST',headers:{apikey:key,Authorization:'Bearer '+key,'Content-Type':'application/json'},body:JSON.stringify(args)});
  if(!r.ok){console.error('Postgres RPC',name,r.status);throw Error('備援資料庫暫時無法連線');}
  return r.json();
 };
}
export function ledgerStore(rpc){
 const load=()=>rpc('backup_exchange_read');
 return {load,
  async read(fn){const r=await load();if(!r?.ledger)throw Error('備援帳本尚未匯入');return fn(migrateExchange(JSON.parse(r.ledger),Date.now()));},
  async transact(fn){
   for(let attempt=0;attempt<5;attempt++){
    const r=await load();if(!r?.enabled||!r.ledger)throw Error('備援站目前待命，禁止交易');
    const state=migrateExchange(JSON.parse(r.ledger),Date.now()),result=fn(state);assertState(state);
    const next=JSON.stringify(state);
    if(next===r.ledger)return result;
    if(await rpc('backup_exchange_cas',{expected_revision:r.revision,new_ledger:next}))return result;
    await new Promise(resolve=>setTimeout(resolve,20+Math.random()*80));
   }
   throw Error('交易所忙碌，請重新確認委託狀態後再試');
  }
 };
}
export function createBackupHandler(env,rpc,feeds=getRegionalSnapshots,fetcher=fetch){
 const store=ledgerStore(rpc);
 const origin=env.BACKUP_ALLOWED_ORIGIN||'https://dr7125gon.github.io';
 const adminKey=env.BACKUP_ADMIN_KEY;
 const feedEnv={SNAPSHOT_URL,SNAPSHOT_NA_URL,SNAPSHOT_EU_URL,ADMIN_KEY:adminKey};
 const decorate=(res,requestOrigin)=>{
  const h=new Headers(res.headers);
  h.set('Vary','Origin');h.set('Cache-Control','no-store');
  if(requestOrigin===origin){
   h.set('Access-Control-Allow-Origin',origin);
   h.set('Access-Control-Allow-Methods','GET, POST, OPTIONS');
   h.set('Access-Control-Allow-Headers','Content-Type, X-Exchange-Session, X-Admin-Key');
   h.set('Access-Control-Max-Age','600');
  }
  return new Response(res.body,{status:res.status,headers:h});
 };
 const coreReq=(path,method,body,req)=>{
  const h=new Headers({'content-type':'application/json'});
  const token=req?.headers.get('x-exchange-session');
  if(token&&/^[a-f0-9]{64}$/.test(token))h.set('cookie','session='+token);
  const key=req?.headers.get('x-admin-key');if(key)h.set('x-admin-key',key);
  return new Request('https://backup.internal'+path,{method,headers:h,...(body===undefined?{}:{body:typeof body==='string'?body:JSON.stringify(body)})});
 };
 const replicate=async(allowFrozen=false)=>{
  const row=await store.load();
  if(row.enabled||row.mode==='isolated')return json({error:'交易中或獨立賽季不可覆蓋'},409);
  const remote=await pullReplica(env.REPLICATION_PEER_URL,env.REPLICATION_KEY,'cloudflare',{allowFrozen,fetcher});
  if(remote.revision<=(row.sourceRevision??-1))return json({ok:true,unchanged:true,lastSync:row.lastSyncAt});
  const ok=await rpc('backup_exchange_replicate',{expected_revision:row.revision,new_ledger:JSON.stringify(remote.ledger),remote_revision:remote.revision,exported_at:new Date(remote.exportedAt).toISOString()});
  // Publication failure must never prevent the private replica from syncing.
  if(ok&&remote.active){
   try{
    const latest=await store.load();
    if(!latest.enabled && latest.sourceRevision===remote.revision)
     await publishPublicMarket(env,remote.publicSnapshot || publicSnapshot(remote.ledger,remote.exportedAt),fetcher);
   }catch(e){console.error('Public market snapshot:',e.message);}
  }
  return json({ok,sourceRevision:remote.revision},ok?200:409);
 };
 const sync=async (req,force)=>{
  const now=Date.now(),row=await store.load();
  const minute=new Date(now).getUTCMinutes();
  if(!row?.enabled){
   if((force||minute%5===2)&&env.REPLICATION_PEER_URL&&env.REPLICATION_KEY&&row?.mode!=='isolated')return replicate();
   return json({ok:true,standby:true});
  }
  const data={feeds:force||minute%5===1?await feeds(feedEnv):[]};
  return handle(coreReq('/internal/sync','POST',data,req),feedEnv,store,{internal:true,now});
 };
 async function route(req){
  const url=new URL(req.url);
  const path=url.pathname.replace(/^.*\/functions\/v1\/hearthstone-backup(?=\/|$)/,'').replace(/^\/hearthstone-backup(?=\/|$)/,'');
  const requestOrigin=req.headers.get('origin');
  if(requestOrigin&&requestOrigin!==origin)return json({error:'禁止跨站請求'},403);
  if(req.method==='OPTIONS')return new Response(null,{status:204});
  const admin=same(req.headers.get('x-admin-key'),adminKey);
  if(path==='/health'&&req.method==='GET'){
   const r=await store.load();
   return json({ok:true,enabled:!!r?.enabled,mode:r?.mode||'standby',hasLedger:!!r?.ledger,updatedAt:r?.updatedAt||null,lastSync:r?.lastSyncAt||null,sourceRevision:r?.sourceRevision??null,configured:!!(env.REPLICATION_KEY&&env.REPLICATION_PEER_URL)});
  }
  if(path==='/replication/export'&&req.method==='GET'){
   if(!sameSecret(req.headers.get('x-replication-key'),env.REPLICATION_KEY))return json({error:'Unauthorized'},403);
   const row=await store.load();if(!row.ledger||row.mode==='isolated')return json({error:'沒有可移轉的帳本'},404);
   return json({format:1,source:'supabase',revision:row.revision,active:row.enabled,exportedAt:Date.now(),ledger:JSON.parse(row.ledger)});
  }
  if(path==='/internal/tick'&&req.method==='POST'){
   if(!same(req.headers.get('x-backup-cron-key'),env.BACKUP_CRON_KEY))return json({error:'Unauthorized'},403);
   return sync(req,false);
  }
  if(path.startsWith('/control/')){
   if(!admin)return json({error:'需要管理員授權'},403);
   const row=await store.load();
   if(path==='/control/export'&&req.method==='GET'){
    if(!row.ledger)return json({error:'沒有帳本'},404);
    return json({mode:row.mode,revision:row.revision,enabled:row.enabled,ledger:JSON.parse(row.ledger)});
   }
   if(req.method!=='POST')return json({error:'Method not allowed'},405);
   const d=await req.json();
   if(path==='/control/pull')return replicate(d.confirm==='來源已凍結');
   if(path==='/control/seed'){
    if(row.ledger||row.enabled)return json({error:'已有帳本，不允許覆蓋'},409);
    let state;
    if(d.mode==='migrated'){
     if(d.confirm!=='原站已停止交易')return json({error:'請先確認原交易所已停用，以免雙重帳本'},400);
     state=d.ledger;
     if(!state||state.version!==1||!/^\d{4}-\d{2}$/.test(state.month)||!state.accounts||!state.users||!state.stocks||!Array.isArray(state.trades)||!Array.isArray(state.orders)||!Array.isArray(state.history))return json({error:'無效帳本'},400);
     // Imported session tokens are intentionally invalidated; original login codes still work.
     for(const a of Object.values(state.accounts)){if(typeof a.hash!=='string')return json({error:'帳號資料不完整'},400);a.sessions=[];}
    }else if(d.mode==='isolated'&&d.confirm==='獨立賽季不合併'){state=fresh();prepareExchange(state,Date.now());}
    else return json({error:'請指定移轉或獨立賽季'},400);
    assertState(state);
    const ok=await rpc('backup_exchange_seed',{expected_revision:row.revision,new_ledger:JSON.stringify(state),new_mode:d.mode});
    return json({ok,enabled:false},ok?200:409);
   }
   if(path==='/control/enable'){
    if(!row.ledger)return json({error:'尚未匯入帳本'},409);
    if(typeof d.enabled!=='boolean')return json({error:'無效切換'},400);
    if(d.enabled&&row.mode==='migrated'&&d.confirm!=='原站已停止交易')return json({error:'需再次確認原站停用'},400);
    if(d.enabled&&row.mode==='migrated'&&env.REPLICATION_PEER_URL){
     // Check the primary role without accessing its database (even when quota is exhausted).
     const statusURL=new URL(env.REPLICATION_PEER_URL);statusURL.pathname=statusURL.pathname.replace(/\/export$/,'/status');
     try{
      const response=await fetcher(statusURL,{signal:AbortSignal.timeout(5000),redirect:'error'});
      if(!response.ok)throw Error('來源狀態無法確認');
      const status=await response.json();
      if(status.role!=='standby')return json({error:'原交易所仍開放，先設定 REPLICATION_ROLE=standby'},409);
     }catch(e){if(d.emergencyConfirm!=='我已在外部停用原站且接受最後備份後資料可能遺失')return json({error:'原站狀態無法確認，需先停用原站並完成緊急確認'},409);}
    }
    const ok=await rpc('backup_exchange_enable',{expected_revision:row.revision,new_enabled:d.enabled});
    return json({ok,enabled:d.enabled},ok?200:409);
   }
   return json({error:'找不到管理功能'},404);
  }
  if(!path.startsWith('/api/'))return json({error:'Not found'},404);
  if(req.method!=='GET'&&req.method!=='POST')return json({error:'Method not allowed'},405);
  if(req.method==='POST'&&!requestOrigin&&!admin)return json({error:'僅接受備援網頁請求'},403);
  const row=await store.load();
  if(!row.ledger)return json({error:'備援站已建立，尚未匯入帳本'},503);
  if(req.method==='POST'&&!row.enabled)return json({error:'備援站目前待命，禁止交易'},503);
  if(path==='/api/admin/sync'&&req.method==='POST'){
   if(!admin)return json({error:'需要管理員授權'},403);
   return sync(req,true);
  }
  let body;
  if(req.method==='POST'){body=await req.text();if(new TextEncoder().encode(body).length>100000)return json({error:'請求過大'},413);}
  const result=await handle(coreReq(path+url.search,req.method,body,req),feedEnv,store);
  const payload=await result.json();
  const session=result.headers.get('set-cookie')?.match(/^session=([a-f0-9]{64})/)?.[1];
  if(session)payload.backupSession=session;
  if(path==='/api/state'&&result.ok){payload.backupMode=row.mode;payload.backupEnabled=row.enabled;payload.backupLastSync=row.lastSyncAt||null;if(!row.enabled)payload.paused=true;}
  return json(payload,result.status);
 }
 return async req=>{try{return decorate(await route(req),req.headers.get('origin'))}catch(e){console.error('Backup error',e?.message);return decorate(json({error:'備援交易所：'+(e?.message||'服務異常')},503),req.headers.get('origin'));}};
}
if(typeof Deno!=='undefined'){
 const env=Deno.env.toObject();
 Deno.serve(createBackupHandler(env,postgresRPC(env.SUPABASE_URL,env.SUPABASE_SERVICE_ROLE_KEY)));
}
