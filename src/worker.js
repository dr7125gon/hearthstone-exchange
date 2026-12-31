import {migrateExchange,fresh,assertState} from './engine.js';
import {handle,getRegionalSnapshots} from './api.js';
import {sameSecret,primaryRole,pullReplica} from './replication.js';
const json=(data,status=200)=>Response.json(data,{status,headers:{'cache-control':'no-store'}});
const message=e=>e instanceof Error?e.message:String(e);
const SECTION_KEYS=['accounts','users','stocks','orders','ipos','conditions','candidates','regional','trades','audit','history','trailing'];
const CHUNK_SIZE=100000,SECTION_STRIDE=1000000;
export function encodeChunks(state){
 const header={...state},chunks=new Map();
 for(const k of SECTION_KEYS)delete header[k];
 const add=(section,value)=>{
  for(let i=0,n=0;i<value.length;n++){
   let end=Math.min(i+CHUNK_SIZE,value.length);
   // Don't split a Unicode surrogate pair across SQLite text values.
   if(end<value.length&&value.charCodeAt(end-1)>=0xD800&&value.charCodeAt(end-1)<=0xDBFF)end--;
   chunks.set(section*SECTION_STRIDE+n,value.slice(i,end));i=end;
  }
 };
 add(0,JSON.stringify(header).slice(0,-1));
 SECTION_KEYS.forEach((k,i)=>{if(state[k]!==undefined)add(i+1,','+JSON.stringify(k)+':'+JSON.stringify(state[k]));});
 add(SECTION_KEYS.length+1,'}');
 return chunks;
}
export class Exchange {
 constructor(ctx,env){
  this.ctx=ctx;this.env=env;this.sql=ctx.storage.sql;
  this.sql.exec('CREATE TABLE IF NOT EXISTS state_chunks (n INTEGER PRIMARY KEY, body TEXT NOT NULL)');
  this.sql.exec('CREATE TABLE IF NOT EXISTS exchange_meta (name TEXT PRIMARY KEY, value INTEGER NOT NULL)');
 }
 // Keep independently changing fields in separate ranges, while their ordered
 // concatenation remains ordinary JSON (compatible with existing backups).
 // Growing trade/history logs cannot shift the positions of other sections.
 load(){
  if(!this.ledger){
   const rows=this.sql.exec('SELECT n, body FROM state_chunks ORDER BY n').toArray();
   this.ledger={state:rows.length?migrateExchange(JSON.parse(rows.map(r=>r.body).join(''))):fresh(),chunks:new Map(rows.map(r=>[r.n,r.body]))};
  }
  return this.ledger;
 }
 read(fn){return fn(structuredClone(this.load().state));}
 meta(name){return this.sql.exec('SELECT value FROM exchange_meta WHERE name=?',name).toArray()[0]?.value??null;}
 setMeta(name,value){this.sql.exec('INSERT INTO exchange_meta (name,value) VALUES (?,?) ON CONFLICT(name) DO UPDATE SET value=excluded.value',name,value);}
 transact(fn,replica=null){
  // Only publish the new in-memory state after the SQLite transaction commits.
  const current=this.load();
  let next;
  const result=this.ctx.storage.transactionSync(()=>{
   const state=structuredClone(current.state),result=fn(state);
   assertState(state);
   const chunks=encodeChunks(state);
   const changed=chunks.size!==current.chunks.size||[...chunks].some(([n,b])=>current.chunks.get(n)!==b);
   for(const n of current.chunks.keys())if(!chunks.has(n))this.sql.exec('DELETE FROM state_chunks WHERE n=?',n);
   for(const [n,body] of chunks)if(current.chunks.get(n)!==body)this.sql.exec('INSERT INTO state_chunks (n,body) VALUES (?,?) ON CONFLICT(n) DO UPDATE SET body=excluded.body',n,body);
   if(changed||replica){this.setMeta('replicationRevision',(this.meta('replicationRevision')||0)+1);}
   if(replica){this.setMeta('replicaSourceRevision',replica.revision);this.setMeta('replicaLastSync',Date.now());this.setMeta('replicaSourceAt',replica.exportedAt);this.setMeta('replicaReady',replica.active?0:1);}
   next={state,chunks};
   return result;
  });
  this.ledger=next;
  return result;
 }
 async pullBackup(allowFrozen=false){
  if(primaryRole(this.env)!=='standby')throw Error('主站仍開放交易，禁止覆蓋帳本');
  if(this.replicationRunning)return {ok:true,pending:true};
  this.replicationRunning=true;
  try{
   const remote=await pullReplica(this.env.REPLICATION_PEER_URL,this.env.REPLICATION_KEY,'supabase',{allowFrozen});
   const previous=this.meta('replicaSourceRevision')??-1;
   if(remote.revision<previous)throw Error('拒絕舊版帳本');
   if(remote.revision===previous){if(allowFrozen&&!remote.active)this.setMeta('replicaReady',1);return {ok:true,unchanged:true,revision:remote.revision,lastSync:this.meta('replicaLastSync')};}
   this.transact(root=>{for(const k of Object.keys(root))delete root[k];Object.assign(root,migrateExchange(remote.ledger));},remote);
   return {ok:true,revision:remote.revision,lastSync:this.meta('replicaLastSync')};
  }finally{this.replicationRunning=false;}
 }
 // Never share a Response, network request or I/O promise across DO requests.
 // GET /api/state reads the last committed ledger even when an upstream feed fails.
 async refresh(force=false){
  if(this.refreshRunning)return {ok:true,pending:true};
  this.refreshRunning=true;
  try{
   const now=Date.now(),last=this.sql.exec("SELECT value FROM exchange_meta WHERE name='lastRegionalFeedAttempt'").toArray()[0]?.value;
   if(!force&&last&&now-last<6*60000)return {ok:true,skipped:true};
   this.sql.exec("INSERT OR REPLACE INTO exchange_meta (name,value) VALUES ('lastRegionalFeedAttempt',?)",now);
   const data={feeds:await getRegionalSnapshots(this.env)};
   const res=await handle(new Request('https://internal.invalid/internal/sync',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(data)}),this.env,this,{internal:true});
   const body=await res.json();
   if(!res.ok){console.error('regional sync failed',body.error);return {ok:false,error:body.error||'快照同步失敗'};}
   return {ok:true};
  }catch(e){
   console.error('regional refresh failed',message(e));return {ok:false,error:'快照同步失敗：'+message(e)};
  }finally{this.refreshRunning=false;}
 }
 async fetch(req){
  const path=new URL(req.url).pathname;
  try{
   if(path==='/internal/replica-export'){
    const r=this.load();if(!r.chunks.size)return json({error:'尚無帳本'},404);
    return json({format:1,source:'cloudflare',revision:this.meta('replicationRevision')||0,active:primaryRole(this.env)==='active',exportedAt:Date.now(),ledger:r.state});
   }
   if(path==='/internal/replica-status')return json({role:primaryRole(this.env),lastSync:this.meta('replicaLastSync'),sourceRevision:this.meta('replicaSourceRevision'),revision:this.meta('replicationRevision')||0,handoffReady:this.meta('replicaReady')});
   if(path==='/internal/replica-pull'){const d=await req.json();return json(await this.pullBackup(!!d.allowFrozen));}
   if(primaryRole(this.env)==='standby'&&req.method!=='GET')return json({error:'原交易所目前待命，禁止交易或定時撮合'},503);
   if(req.method!=='GET'&&this.env.REPLICATION_KEY&&this.meta('replicaReady')===0)return json({error:'備援站尚未交回凍結帳本，禁止開放原站'},409);
   if(path==='/internal/refresh'){
    const result=await this.refresh(true);return json(result,result.ok?200:503);
   }
   const response=await handle(req,this.env,this,{internal:path==='/internal/sync'});
   if(primaryRole(this.env)==='standby'&&path==='/api/state'&&response.ok){const data=await response.json();return json({...data,paused:true,replicationRole:'standby',replicationLastSync:this.meta('replicaLastSync')});}
   return response;
  }catch(e){console.error('Exchange request failed',message(e));return json({error:'交易所服務異常：'+message(e)},503);}
 }
}
const obj=env=>{
 if(!env.EXCHANGE)throw Error('EXCHANGE 資料庫綁定不存在');
 return env.EXCHANGE.get(env.EXCHANGE.idFromName('ap-standard-exchange-v1'));
};
async function sync(env){return obj(env).fetch('https://internal.invalid/internal/refresh',{method:'POST'});}
export default {
 async fetch(req,env){
  let path=new URL(req.url).pathname;
  try{
   if(path==='/api/replication/status'&&req.method==='GET'){
    // Role is available even when the DO quota prevents a database read.
    const role=primaryRole(env);let state={role,configured:!!(env.REPLICATION_KEY&&env.REPLICATION_PEER_URL)};
    try{const r=await obj(env).fetch('https://internal.invalid/internal/replica-status');if(r.ok)state={...state,...await r.json()};}catch{}
    return json(state);
   }
   if(path==='/api/replication/export'&&req.method==='GET'){
    if(!sameSecret(req.headers.get('x-replication-key'),env.REPLICATION_KEY))return json({error:'Unauthorized'},403);
    return await obj(env).fetch('https://internal.invalid/internal/replica-export');
   }
   if(path==='/api/admin/replica-pull'&&req.method==='POST'){
    if(!sameSecret(req.headers.get('x-admin-key'),env.ADMIN_KEY))return json({error:'Unauthorized'},403);
    if(primaryRole(env)!=='standby')return json({error:'請先設定原站待命'},409);
    const d=await req.json();return await obj(env).fetch('https://internal.invalid/internal/replica-pull',{method:'POST',body:JSON.stringify({allowFrozen:d.confirm==='來源已凍結'})});
   }
   if(primaryRole(env)==='standby'&&path.startsWith('/api/')&&req.method!=='GET')return json({error:'原交易所待命，禁止交易'},503);
   if(path==='/api/admin/sync'&&req.method==='POST'){
    let auth=await obj(env).fetch('https://internal.invalid/api/admin/audit',{headers:{'x-admin-key':req.headers.get('x-admin-key')||''}});if(!auth.ok)return auth;
    let res=await sync(env);if(!res.ok)return res;
    let result=await res.json();if(result.pending)return json(result);
    let state=await obj(env).fetch('https://internal.invalid/api/state');if(!state.ok)return state;
    let d=await state.json();return json({ok:!d.error,source:d.source,error:d.error,markets:d.markets},d.error?400:200);
   }
   if(path.startsWith('/api/'))return await obj(env).fetch(req);
   if(path.startsWith('/internal/'))return new Response('Not found',{status:404});
   return await env.ASSETS.fetch(req);
  }catch(e){console.error('Worker request failed',message(e));if(path.startsWith('/api/'))return json({error:'交易所服務異常：'+message(e)},503);return new Response('交易所暫時無法連線',{status:503});}
 },
 async scheduled(event,env,ctx){
  try{let minute=new Date(event.scheduledTime).getUTCMinutes();
   if(primaryRole(env)==='standby'){
    if(minute%5===2&&env.REPLICATION_PEER_URL&&env.REPLICATION_KEY){const r=await obj(env).fetch('https://internal.invalid/internal/replica-pull',{method:'POST',body:'{}'});if(!r.ok)console.error('standby sync failed',await r.text());}
    return;
   }
   let res=minute%5===1?await sync(env):await obj(env).fetch('https://internal.invalid/internal/sync',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({feeds:[]})});if(!res.ok)console.error('sync/tick failed',await res.text());}
  catch(e){console.error('scheduled sync failed',message(e));}
 }
};
