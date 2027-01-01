import test from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../src/engine.js';
import { publicSnapshot } from '../src/engine/app/publicSnapshot.js';
import { mergePublicSnapshot } from '../public/core/publicSnapshot.js';
const t=Date.parse('2027-01-03T12:00:00+08:00');
test('public projection contains no account credentials, private orders or conditions',()=>{
 const s=E.fresh(t),u=E.addAccount(s,'tester','SECRET_HASH',t);
 s.accounts[u].sessions.push({hash:'SESSION_HASH',exp:t+1000});
 s.conditions.push({id:'PRIVATE_CONDITION',u,status:'waiting'});
 const snapshot=publicSnapshot(s,t), encoded=JSON.stringify(snapshot);
 for(const secret of ['SECRET_HASH','SESSION_HASH','PRIVATE_CONDITION'])assert.ok(!encoded.includes(secret));
 const v=snapshot.views[s.month];assert.equal(v.users[0].id,u);assert.equal(v.u,null);
 assert.deepEqual(v.conditions,[]);assert.deepEqual(v.orders,[]);
});
test('public update never rewinds live data and retains only local private state',()=>{
 const s=E.fresh(t),u=E.addAccount(s,'tester','hash',t);
 const current=E.exchangeView(s,s.month,u,t);
 const ui={S:current,page:'market',marketRegion:'AP',seasonChoice:'auto'};
 assert.equal(mergePublicSnapshot(publicSnapshot(s,t-1000),ui,t),current);
 current.conditions=[{id:'personal'}];
 const v=mergePublicSnapshot(publicSnapshot(s,t+1000),ui,t+1000);
 assert.equal(v.u,u);assert.deepEqual(v.conditions,current.conditions);assert.equal(v.publicSnapshotAt,t+1000);
 assert.equal(mergePublicSnapshot(publicSnapshot(s,t),ui,t+16*60000),null);
});
test('publisher sends only the sanitized read model, rejects private account shape', async()=>{
 const {publishPublicMarket}=await import('../backup/public-market.mjs');
 const s=E.fresh(t);E.addAccount(s,'tester','SECRET_HASH',t);
 let body;
 const env={SUPABASE_URL:'https://example.supabase.co',SUPABASE_SERVICE_ROLE_KEY:'private-key'};
 const fetcher=async(url,request)=>{body=request.body;assert.equal(url,'https://example.supabase.co/storage/v1/object/exchange-public/market.json');return {ok:true}};
 assert.equal(await publishPublicMarket(env,publicSnapshot(s,t),fetcher),true);
 assert.ok(!body.includes('SECRET_HASH'));assert.ok(!body.includes('private-key'));
 const invalid=publicSnapshot(s,t);invalid.views[s.month].accounts=s.accounts;
 await assert.rejects(()=>publishPublicMarket(env,invalid,fetcher));
});
