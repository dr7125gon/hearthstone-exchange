import {fresh,assertState} from './engine.js';
import {handle,getRegionalSnapshots} from './api.js';
export class Exchange {
 constructor(ctx,env){this.ctx=ctx;this.env=env;this.sql=ctx.storage.sql;this.sql.exec('CREATE TABLE IF NOT EXISTS state_chunks (n INTEGER PRIMARY KEY, body TEXT NOT NULL)');}
 transact(fn){return this.ctx.storage.transactionSync(()=>{let chunks=this.sql.exec('SELECT body FROM state_chunks ORDER BY n').toArray();let state=chunks.length?JSON.parse(chunks.map(r=>r.body).join('')):fresh();let before=JSON.stringify(state);let result=fn(state);assertState(state);let after=JSON.stringify(state);if(before!==after||!chunks.length){this.sql.exec('DELETE FROM state_chunks');for(let i=0;i<after.length;i+=100000)this.sql.exec('INSERT INTO state_chunks VALUES (?,?)',i/100000,after.slice(i,i+100000));}return result;});}
 fetch(req){return handle(req,this.env,this,{internal:new URL(req.url).pathname==='/internal/sync'});}
}
const obj=env=>env.EXCHANGE.get(env.EXCHANGE.idFromName('ap-standard-exchange-v1'));
async function sync(env){let data={feeds:await getRegionalSnapshots(env)};return obj(env).fetch('https://internal.invalid/internal/sync',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(data)});}
export default {
 async fetch(req,env){let path=new URL(req.url).pathname;if(path==='/api/admin/sync'&&req.method==='POST'){let auth=await obj(env).fetch('https://internal.invalid/api/admin/audit',{headers:{'x-admin-key':req.headers.get('x-admin-key')||''}});if(!auth.ok)return auth;let res=await sync(env);if(!res.ok)return res;let state=await obj(env).fetch('https://internal.invalid/api/state');let d=await state.json();return Response.json({ok:!d.error,source:d.source,error:d.error,markets:d.markets},{status:d.error?400:200});}if(path.startsWith('/api/'))return obj(env).fetch(req);if(path.startsWith('/internal/'))return new Response('Not found',{status:404});return env.ASSETS.fetch(req);},
 async scheduled(event,env,ctx){let minute=new Date(event.scheduledTime).getUTCMinutes();let res=minute%5===1?await sync(env):await obj(env).fetch('https://internal.invalid/internal/sync',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({feeds:[]})});if(!res.ok)console.error('sync/tick failed',await res.text());}
};
