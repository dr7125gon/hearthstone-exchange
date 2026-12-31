import test from 'node:test';
import assert from 'node:assert/strict';
import {createBackupHandler,ledgerStore} from '../backup/edge.mjs';
import * as E from '../src/engine.js';
const origin='https://dr7125gon.github.io',env={BACKUP_ADMIN_KEY:'admin-test',BACKUP_CRON_KEY:'cron-test'};
function mock(){
 let row={revision:0,enabled:false,mode:'standby',ledger:null};
 let forceConflict=false;
 const rpc=async(name,args)=>{
  if(name==='backup_exchange_read')return structuredClone(row);
  if(args.expected_revision!==row.revision)return false;
  if(name==='backup_exchange_cas'&&forceConflict){forceConflict=false;row.revision++;return false;}
  if(name==='backup_exchange_seed'){if(row.ledger||row.enabled)return false;Object.assign(row,{ledger:args.new_ledger,mode:args.new_mode});}
  if(name==='backup_exchange_enable')row.enabled=args.new_enabled;
  if(name==='backup_exchange_cas'){if(!row.enabled)return false;row.ledger=args.new_ledger;}
  row.revision++;return true;
 };
 return {rpc,getRow:()=>row,conflict:()=>{forceConflict=true}};
}
const request=(path,d,key,token,o=origin)=>new Request('https://test.supabase.co/functions/v1/hearthstone-backup'+path,{method:d===undefined?'GET':'POST',headers:{...(o?{origin:o}:{}),...(key?{'x-admin-key':key}:{}),...(token?{'x-exchange-session':token}:{}),'content-type':'application/json'},...(d===undefined?{}:{body:JSON.stringify(d)})});
test('backup waits for import, keeps original accounts, requires activation and restricts origin',async()=>{
 const m=mock(),f=createBackupHandler(env,m.rpc,async()=>[]);
 assert.equal((await f(request('/api/state'))).status,503);
 let t=Date.now(),s=E.fresh(t),hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode('original-login-code'))),x=>x.toString(16).padStart(2,'0')).join('');
 // The test may run in the previous month's final hours. Prepare current fixture.
 E.prepareExchange(s,t);const u=E.addAccount(s,'existing',hash,t);
 s.accounts[u].sessions=[{hash:'old-session',exp:t+600000}];
 let r=await f(request('/control/seed',{mode:'migrated',ledger:s,confirm:'原站已停止交易'},'admin-test'));assert.equal(r.status,200);
 assert.equal((await f(request('/api/register',{name:'blocked'}))).status,503);
 assert.equal((await f(request('/control/enable',{enabled:true},'admin-test'))).status,400);
 assert.equal((await f(request('/control/enable',{enabled:true,confirm:'原站已停止交易'},'admin-test'))).status,200);
 r=await f(request('/api/login',{name:'existing',code:'original-login-code'}));assert.equal(r.status,200);
 const token=(await r.json()).backupSession;assert.match(token,/^[a-f0-9]{64}$/);
 r=await f(request('/api/state',undefined,null,token));const view=await r.json();
 assert.equal(view.u,u);assert.equal(view.users.find(a=>a.id===u).cash,1000000);assert.equal(view.backupEnabled,true);assert.equal(r.headers.get('access-control-allow-origin'),origin);
 assert.equal((await f(request('/api/state',undefined,null,null,'https://evil.example'))).status,403);
 assert.equal((await f(request('/control/export'))).status,403);
 assert.equal((await f(request('/control/seed',{mode:'isolated',confirm:'獨立賽季不合併'},'admin-test'))).status,409);
 assert.equal((await f(request('/control/enable',{enabled:false},'admin-test'))).status,200);
 assert.equal((await f(request('/api/order',{q:1},null,token))).status,503);
});
test('actual trade through independent API and optimistic-lock retry retains funds',async()=>{
 const m=mock(),f=createBackupHandler(env,m.rpc,async()=>[]);
 const t=Date.now(),s=E.fresh(t);E.prepareExchange(s,t);
 let a=E.addAccount(s,'trader','hash',t),b=E.addAccount(s,'other','hash',t);
 const names=Array.from({length:2000},(_,i)=>'P'+i);
 E.applySnapshot(s,{region:'AP',end:t,season:999,names},t);
 // Create a valid live fixture even on the final day (admin early-list otherwise enforces IPO calendar).
 const k='90000';s.stocks[k]={id:k,name:'P0',rawName:'P0',region:'AP',rank:1,status:'live',inventory:10000,supply:10000,loaned:0,initialInventory:10000,anchor:1,last:null,volume:0};
 E.quote(s,t);E.assertState(s);
 const token='a'.repeat(64),hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(token))),x=>x.toString(16).padStart(2,'0')).join('');
 s.accounts[a].sessions=[{hash,exp:t+3600000}];
 // Simulate already activated and logged in (auth behavior covered by other test).
 Object.assign(m.getRow(),{ledger:JSON.stringify(s),mode:'migrated',enabled:true});
 m.conflict();
 const r=await f(request('/api/order',{k,side:'buy',type:'market',q:1},null,token));
 assert.equal(r.status,200,JSON.stringify(await r.clone().json()));assert.equal((await r.json()).filled,1);
 const after=JSON.parse(m.getRow().ledger);assert.equal(after.users[a].hold[k],1);assert.equal(after.trades.length,1);E.assertState(after);
});
