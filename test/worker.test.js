import test from 'node:test';
import assert from 'node:assert/strict';
import worker,{Exchange,encodeChunks} from '../src/worker.js';
import * as E from '../src/engine.js';
import {handle} from '../src/api.js';
import {DatabaseSync} from 'node:sqlite';
const {fresh,assertState}=E;

test('Worker returns structured JSON when the Durable Object throws or binding is missing',async()=>{
 const req=new Request('https://test.invalid/api/state?region=AP');
 for(const env of [{},{EXCHANGE:{idFromName:()=>0,get:()=>({fetch:async()=>{throw Error('database unavailable')}})}}]){
  const r=await worker.fetch(req,env);
  assert.equal(r.status,503);
  assert.match(r.headers.get('content-type'),/application\/json/);
  assert.match((await r.json()).error,/交易所服務異常/);
 }
});
test('public state request neither starts a feed refresh nor mutates the ledger',async()=>{
 const ex=Object.create(Exchange.prototype),state=fresh();
 ex.env={};ex.ctx={waitUntil(){throw Error('unexpected background request')}};
 ex.read=fn=>fn(structuredClone(state));
 ex.transact=()=>{throw Error('unexpected write')};
 ex.refresh=()=>{throw Error('unexpected feed refresh')};
 const r=await ex.fetch(new Request('https://test.invalid/api/state?region=AP'));
 assert.equal(r.status,200);assert.equal(typeof (await r.json()).month,'string');
});
test('simultaneous refresh does not share a Response or wait on another request',async()=>{
 const ex=Object.create(Exchange.prototype);ex.refreshRunning=true;
 assert.deepEqual(await ex.refresh(),{ok:true,pending:true});
 assert.deepEqual(await ex.refresh(true),{ok:true,pending:true});
});

function sqliteFixture(){
 const db=new DatabaseSync(':memory:');
 const stats={read:0,write:0};
 const storage={sql:{exec(query,...params){
  const stmt=db.prepare(query);
  if(/^SELECT/i.test(query)){
   const rows=stmt.all(...params);stats.read+=rows.length;
   return {toArray:()=>rows};
  }
  stats.write+=Number(stmt.run(...params).changes);return {};
 }},transactionSync(fn){
  db.exec('BEGIN');try{const result=fn();db.exec('COMMIT');return result;}catch(e){db.exec('ROLLBACK');throw e;}
 }};
 const ctx={storage};return {db,stats,ctx,ex:new Exchange(ctx,{})};
}
test('legacy ledger migrates atomically; cold restart and old readers decode identical data',()=>{
 const {db,ctx,ex,stats}=sqliteFixture();
 const t=Date.parse('2026-12-20T12:00:00+08:00'),state=fresh(t);
 E.addAccount(state,'player','hash',t);
 state.history.push({month:'2026-11',note:'中😀'.repeat(90000)});
 const legacy=JSON.stringify(state);
 for(let i=0;i<legacy.length;i+=100000){
  // Store the fixture exactly as SQLite records it, preserving Unicode.
  // Legacy production rows are already persisted; the new format must parse them.
  const end=Math.min(i+100000,legacy.length);let cut=end;
  if(end<legacy.length&&legacy.charCodeAt(end-1)>=0xD800&&legacy.charCodeAt(end-1)<=0xDBFF)cut--;
  db.prepare('INSERT INTO state_chunks VALUES (?,?)').run(i,legacy.slice(i,cut));
  i=cut-100000;
 }
 assert.deepEqual(ex.read(x=>x),state);
 ex.transact(x=>{x.paused=true});
 assert.deepEqual(JSON.parse(db.prepare('SELECT body FROM state_chunks ORDER BY n').all().map(r=>r.body).join('')),{...state,paused:true});
 const restarted=new Exchange(ctx,{});
 assert.deepEqual(restarted.read(x=>x),{...state,paused:true});
 const before=stats.write;
 restarted.transact(x=>{x.paused=false});assert.equal(stats.write-before,2); // one changed chunk and one replication revision row
 const cached=restarted.read(x=>x);
 assert.throws(()=>restarted.transact(x=>{x.mm=-1}),/帳本/);
 assert.deepEqual(restarted.read(x=>x),cached);
});
test('growing history or trade log never rewrites unrelated sections',()=>{
 const s=fresh(),before=encodeChunks(s);
 s.trades.push({data:'x'.repeat(250000)});const after=encodeChunks(s);
 for(const [n,body] of before)if(Math.floor(n/1000000)!==9)assert.equal(after.get(n),body);
});
test('loan plus 100 listed stocks and 20 players: market views cost no writes or warm SQL reads',async()=>{
 const {ex,stats}=sqliteFixture();
 const t=Date.parse('2026-12-20T12:00:00+08:00');
 let s=fresh(t);const names=Array.from({length:2000},(_,i)=>'P'+i);
 for(let i=0;i<20;i++)E.addAccount(s,'user'+i,'hash',t);
 E.prepareExchange(s,t);
 E.applySnapshot(s,{region:'AP',end:t,season:158,names},t);
 E.applySnapshot(s,{region:'NA',end:t,season:158,names},t);
 E.applySnapshot(s,{region:'EU',end:t,season:158,names},t);
 // List 100 using the test-only listing path, then mark EU as already handled.
 s.testTop100Enabled=true;s.testTop100Done={EU:true};E.advanceExchange(s,t);
 const u=Object.keys(s.users)[0];E.borrowCredit(s,u,100000,t);
 assert.equal(Object.values(s.stocks).filter(x=>x.status==='live').length,100);
 ex.transact(root=>{for(const k of Object.keys(root))delete root[k];Object.assign(root,s)});
 const before={...stats};
 for(let i=0;i<12;i++){
  const r=await handle(new Request('https://test.invalid/api/state?region=NA'),{},ex,{now:t+i*5000});
  assert.equal(r.status,200);
 }
 assert.deepEqual(stats,before);
 let max=0,mutations=0;
 for(let i=1;i<=12;i++){
  const writes=stats.write,now=t+i*60000;
  ex.transact(root=>{
   if(i%5===0)for(const region of ['AP','NA','EU'])E.applySnapshot(root,{region,end:now,season:158,names},now);
   E.advanceExchange(root,now);
  });
  let n=stats.write-writes;max=Math.max(max,n);mutations+=n;
 }
 assert.ok(max*1440<50000,'one-minute scheduled workload exceeded half quota');
 let maxTrade=0;
 const stock=Object.values(s.stocks).find(x=>x.region==='NA'&&x.status==='live');
 for(let i=0;i<12;i++){
  const now=t+(12*60000)+i*1000,writes=stats.write;
  ex.transact(root=>{E.advanceExchange(root,now);E.order(root,u,{k:stock.id,side:'buy',type:'market',q:1},now);E.tick(root,now)});
  maxTrade=Math.max(maxTrade,stats.write-writes);
 }
 const projection=max*1440+maxTrade*500+288*2;
 assert.ok(projection<50000,'500 trades/day plus scheduled work exceeded half quota');
 console.log('quota fixture: 12 ticks rows written',mutations,'max per tick',max,'max per trade',maxTrade,'projected daily writes',projection);
});

test('standby primary refuses all public mutations and private export requires replication key',async()=>{
 const env={REPLICATION_ROLE:'standby',REPLICATION_KEY:'shared',EXCHANGE:{idFromName:()=>0,get:()=>({fetch:async()=>Response.json({role:'standby'})})}};
 assert.equal((await worker.fetch(new Request('https://test.invalid/api/order',{method:'POST',body:'{}'}),env)).status,503);
 assert.equal((await worker.fetch(new Request('https://test.invalid/api/replication/export'),env)).status,403);
 const status=await worker.fetch(new Request('https://test.invalid/api/replication/status'),env);assert.equal((await status.json()).role,'standby');
 const dbDown={...env,EXCHANGE:{idFromName:()=>0,get:()=>({fetch:async()=>{throw Error('quota')}})}};
 assert.equal((await (await worker.fetch(new Request('https://test.invalid/api/replication/status'),dbDown)).json()).role,'standby');
});
test('replication import is atomic; active upstream must be frozen before primary reactivation',async()=>{
 const {ex,db}=sqliteFixture(),t=Date.now(),s=fresh(t);E.addAccount(s,'mirror','hash',t);
 ex.transact(root=>{for(const k of Object.keys(root))delete root[k];Object.assign(root,s)},{revision:10,exportedAt:t,active:true});
 assert.equal(ex.meta('replicaReady'),0);assert.equal(ex.meta('replicaSourceRevision'),10);
 ex.env={REPLICATION_ROLE:'active',REPLICATION_KEY:'shared'};
 let res=await ex.fetch(new Request('https://test.invalid/api/register',{method:'POST',body:JSON.stringify({name:'blocked'})}));assert.equal(res.status,409);
 ex.transact(root=>{}, {revision:11,exportedAt:t,active:false});assert.equal(ex.meta('replicaReady'),1);
 assertState(JSON.parse(db.prepare('SELECT body FROM state_chunks ORDER BY n').all().map(r=>r.body).join('')));
});
