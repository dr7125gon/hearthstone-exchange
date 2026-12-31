import {fresh,assertState} from './engine.js';
import {handle,getRegionalSnapshots} from './api.js';
const json=(data,status=200)=>Response.json(data,{status,headers:{'cache-control':'no-store'}});
const message=e=>e instanceof Error?e.message:String(e);
export class Exchange {
 constructor(ctx,env){
  this.ctx=ctx;this.env=env;this.sql=ctx.storage.sql;
  this.sql.exec('CREATE TABLE IF NOT EXISTS state_chunks (n INTEGER PRIMARY KEY, body TEXT NOT NULL)');
  this.sql.exec('CREATE TABLE IF NOT EXISTS exchange_meta (name TEXT PRIMARY KEY, value INTEGER NOT NULL)');
 }
 transact(fn){return this.ctx.storage.transactionSync(()=>{let chunks=this.sql.exec('SELECT body FROM state_chunks ORDER BY n').toArray();let state=chunks.length?JSON.parse(chunks.map(r=>r.body).join('')):fresh();let before=JSON.stringify(state);let result=fn(state);assertState(state);let after=JSON.stringify(state);if(before!==after||!chunks.length){this.sql.exec('DELETE FROM state_chunks');for(let i=0;i<after.length;i+=100000)this.sql.exec('INSERT INTO state_chunks VALUES (?,?)',i/100000,after.slice(i,i+100000));}return result;});}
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
   if(path==='/internal/refresh'){
    const result=await this.refresh(true);return json(result,result.ok?200:503);
   }
   if(path==='/api/state'&&req.method==='GET'){
    // The cron remains the primary sync. A browser visit requests a best-effort
    // refresh in the background; it cannot block or fail the market read.
    try{this.ctx.waitUntil(this.refresh());}catch(e){console.error('fallback sync could not start',message(e));}
   }
   return await handle(req,this.env,this,{internal:path==='/internal/sync'});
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
  try{let minute=new Date(event.scheduledTime).getUTCMinutes();let res=minute%5===1?await sync(env):await obj(env).fetch('https://internal.invalid/internal/sync',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({feeds:[]})});if(!res.ok)console.error('sync/tick failed',await res.text());}
  catch(e){console.error('scheduled sync failed',message(e));}
 }
};
