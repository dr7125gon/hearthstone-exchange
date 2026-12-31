import test from 'node:test';
import assert from 'node:assert/strict';
import worker,{Exchange} from '../src/worker.js';
import {fresh,assertState} from '../src/engine.js';

test('Worker returns structured JSON when the Durable Object throws or binding is missing',async()=>{
 const req=new Request('https://test.invalid/api/state?region=AP');
 for(const env of [{},{EXCHANGE:{idFromName:()=>0,get:()=>({fetch:async()=>{throw Error('database unavailable')}})}}]){
  const r=await worker.fetch(req,env);
  assert.equal(r.status,503);
  assert.match(r.headers.get('content-type'),/application\/json/);
  assert.match((await r.json()).error,/交易所服務異常/);
 }
});
test('failed snapshot refresh does not interrupt a public state request',async()=>{
 const ex=Object.create(Exchange.prototype);let state=fresh(),background=[];
 ex.env={};ex.ctx={waitUntil(p){background.push(p)}};
 ex.sql={exec(){throw Error('metadata storage unavailable')}};
 ex.transact=fn=>{let draft=structuredClone(state),result=fn(draft);assertState(draft);state=draft;return result;};
 const r=await ex.fetch(new Request('https://test.invalid/api/state?region=AP'));
 assert.equal(r.status,200);assert.equal(typeof (await r.json()).month,'string');
 const last=await Promise.all(background);assert.equal(last[0].ok,false);
 assert.equal(ex.refreshRunning,false);
});
test('simultaneous refresh does not share a Response or wait on another request',async()=>{
 const ex=Object.create(Exchange.prototype);ex.refreshRunning=true;
 assert.deepEqual(await ex.refresh(),{ok:true,pending:true});
 assert.deepEqual(await ex.refresh(true),{ok:true,pending:true});
});
