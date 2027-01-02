import test from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../src/engine.js';
import { dispatch, routes } from '../src/server/routes.js';
import { publicSnapshot } from '../src/engine/app/publicSnapshot.js';
import { editLedger } from '../src/storage/draft.js';
import { project } from '../src/storage/rows.js';

const t = Date.parse('2027-01-02T12:00:00+08:00');
function fixture() {
  const s=E.fresh(t), a=E.addAccount(s,'Alice','SECRET',t), b=E.addAccount(s,'Bob','hash',t);
  E.prepareExchange(s,t);
  E.applySnapshot(s,{end:t,season:159,names:['P1','P2']},t);
  const i=E.propose(s,a,'P1',t); E.propose(s,b,'P1',t);
  E.admin(s,{action:'early-list',k:i.k},t);
  // Transfer shares from inventory without changing issued currency.
  E.move(s,'mm',i.k,-2009); E.move(s,a,i.k,2000); E.move(s,b,i.k,9);
  E.cancel(s,o=>o.k===i.k);
  E.assertState(s);
  return {s,a,b,k:i.k};
}
test('stock news validates ownership and content, server sets the author and role',()=>{
  const {s,a,b,k}=fixture();
  assert.throws(()=>E.postStockNews(s,b,{k,text:'test'},t),/10 股/);
  assert.throws(()=>E.postStockNews(s,a,{k,text:'  '},t),/280/);
  assert.throws(()=>E.postStockNews(s,a,{k,text:'字'.repeat(281)},t),/280/);
  const n=E.postStockNews(s,a,{k,text:' <script>消息</script> ',role:'假冒',name:'fake',shares:999999},t).entry;
  assert.equal(n.name,'Alice');assert.equal(n.role,'董事長');assert.equal(n.shares,2000);
  assert.equal(n.text,'<script>消息</script>');
  assert.throws(()=>E.postStockNews(s,a,{k,text:'spam'},t+1),/每分鐘/);
  E.move(s,'mm',k,-1);E.move(s,b,k,1);
  assert.equal(E.postStockNews(s,b,{k,text:'報導'},t).entry.role,'消息人士');
  E.move(s,a,k,-1500);E.move(s,'mm',k,1500);
  assert.equal(E.postStockNews(s,a,{k,text:'新版'},t+60000).entry.role,'大股東');
  assert.equal(s.stocks[k].news.at(-1).role,'董事長');
  E.assertState(s);
  const pub=publicSnapshot(s,t+60000).views[s.month].stocks.find(x=>x.id===k);
  assert.equal(pub.news.length,3);assert.ok(!JSON.stringify(pub.news).includes('SECRET'));
});
test('stock news requires login and persists through row projection without market writes',()=>{
  const {s,a,k}=fixture();const route=routes['/api/stock-news'];
  const ctx={session:null,now:t,query:new URLSearchParams(),d:{k,text:'hello'}};
  assert.throws(()=>dispatch(route,s,ctx),/登入/);
  const {state,keys}=editLedger(s,draft=>dispatch(route,draft,{...ctx,session:'hash',sessionUid:a}));
  assert.equal(state.trades,s.trades);assert.equal(state.users,s.users);
  assert.equal(state.stocks[k].news[0].name,'Alice');
  const rows=project(state,s,keys);
  const row=[...rows.values()].find(r=>r.table==='stocks'&&r.key[1]===k);
  assert.equal(JSON.parse(row.data.at(-1)).news[0].text,'hello');
  for(let i=1;i<=35;i++) E.postStockNews(state,a,{k,text:'news '+i},t+i*60000);
  assert.equal(state.stocks[k].news.length,30);
  assert.equal(state.stocks[k].news[0].text,'news 35');
});
