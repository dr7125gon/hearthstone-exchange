import {fresh,assertState} from './engine.js';
import {handle,getRegionalSnapshots} from './api.js';
export class Exchange {
 constructor(ctx,env){this.ctx=ctx;this.env=env;this.sql=ctx.storage.sql;this.sql.exec('CREATE TABLE IF NOT EXISTS state_chunks (n INTEGER PRIMARY KEY, body TEXT NOT NULL)');}
 transact(fn){return this.ctx.storage.transactionSync(()=>{let chunks=this.sql.exec('SELECT body FROM state_chunks ORDER BY n').toArray();let state=chunks.length?JSON.parse(chunks.map(r=>r.body).join('')):fresh();let before=JSON.stringify(state);let result=fn(state);assertState(state);let after=JSON.stringify(state);if(before!==after||!chunks.length){this.sql.exec('DELETE FROM state_chunks');for(let i=0;i<after.length;i+=100000)this.sql.exec('INSERT INTO state_chunks VALUES (?,?)',i/100000,after.slice(i,i+100000));}return result;});}
 // A missed cron or a newly deployed region must not leave the public market empty.
 async refresh(force=false){
  if(this.refreshing)return this.refreshing;
  this.refreshing=(async()=>{
   const last=await this.ctx.storage.get('lastRegionalFeedAttempt');
   if(!force&&last&&Date.now()-last<6*60000)return null;
   await this.ctx.storage.put('lastRegionalFeedAttempt',Date.now());
   const data={feeds:await getRegionalSnapshots(this.env)};
   return handle(new Request('https://internal.invalid/internal/sync',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(data)}),this.env,this,{internal:true});
  })();
  try{return await this.refreshing;}finally{this.refreshing=null;}
 }
 async fetch(req){
  const path=new URL(req.url).pathname;
  if(path==='/internal/refresh')return await this.refresh(true)||Response.json({ok:true});
  if(path==='/api/state'&&req.method==='GET'){
   const res=await this.refresh();if(res&&!res.ok)console.error('fallback sync failed',await res.text());
  }
  return handle(req,this.env,this,{internal:path==='/internal/sync'});
 }
}
const obj=env=>env.EXCHANGE.get(env.EXCHANGE.idFromName('ap-standard-exchange-v1'));
async function sync(env){return obj(env).fetch('https://internal.invalid/internal/refresh',{method:'POST'});}
export default {
 async fetch(req,env){let path=new URL(req.url).pathname;if(path==='/api/admin/sync'&&req.method==='POST'){let auth=await obj(env).fetch('https://internal.invalid/api/admin/audit',{headers:{'x-admin-key':req.headers.get('x-admin-key')||''}});if(!auth.ok)return auth;let res=await sync(env);if(!res.ok)return res;let state=await obj(env).fetch('https://internal.invalid/api/state');let d=await state.json();return Response.json({ok:!d.error,source:d.source,error:d.error,markets:d.markets},{status:d.error?400:200});}if(path.startsWith('/api/'))return obj(env).fetch(req);if(path.startsWith('/internal/'))return new Response('Not found',{status:404});return env.ASSETS.fetch(req);},
 async scheduled(event,env,ctx){let minute=new Date(event.scheduledTime).getUTCMinutes();let res=minute%5===1?await sync(env):await obj(env).fetch('https://internal.invalid/internal/sync',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({feeds:[]})});if(!res.ok)console.error('sync/tick failed',await res.text());}
};
