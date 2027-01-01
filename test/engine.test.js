import test from 'node:test';import assert from 'node:assert/strict';import * as E from '../src/engine.js';
const t=Date.parse('2026-12-30T20:00:00+08:00');
function setup(){let s=E.fresh(t),a=E.addAccount(s,'alice','hash',t),b=E.addAccount(s,'bob','hash',t);let names=Array.from({length:2000},(_,i)=>'P'+(i+1));E.applySnapshot(s,{end:t,season:158,names},t);return {s,a,b,names};}
// Historical 100-coin acquisition fixture for existing trading/P&L regression tests.
function listing(){let {s,a,b,names}=setup();let i=E.propose(s,a,'P100',t);delete i.pricing;i.floor=E.ref(i.rank);E.bid(s,a,{id:i.id,price:200,q:100},t);let end=t+30*60000;E.applySnapshot(s,{end,season:158,names},end);E.tick(s,end);E.assertState(s);return {s,a,b,k:i.k,end,names};}
test('IPO uniform price, reserve, conservation, anonymous book and no fake trades',()=>{let {s,a,k}=listing();assert.equal(s.users[a].hold[k],100);assert.equal(s.stocks[k].last,100);assert.equal(s.stocks[k].inventory,9900);assert.equal(E.view(s,null,t).ipos[0].bids,undefined);assert.equal(E.view(s,null,t).stocks[0].book.buy[0].u,undefined);E.assertState(s)});
test('market trade and limit orders reserve funds; cancellation restores',()=>{let {s,a,b,k,end}=listing();let cash=s.users[b].cash;assert.equal(E.order(s,b,{k,side:'buy',type:'market',q:10},end),10);assert.ok(s.users[b].cash<cash);E.order(s,b,{k,side:'sell',type:'limit',q:5,price:99999},end);let o=s.orders.find(o=>o.u===b);assert.ok(o);E.revoke(s,b,o.id);E.assertState(s);});
test('short and cover conserve shares and money',()=>{let {s,b,k,end}=listing();E.short(s,b,{k,q:10},end);assert.equal(s.users[b].short[k].q,10);E.assertState(s);E.quote(s,end+300000);assert.equal(E.cover(s,b,k,10,end+300000),10);assert.equal(s.users[b].short[k],undefined);E.assertState(s)});
test('rank move, delist after verified absence and re-IPO <=500',()=>{let {s,a,k,end,names}=listing();let next=names.filter(n=>n!=='P100');next.push('new');for(let i=1;i<=12;i++){E.applySnapshot(s,{end:end+i*300000,season:158,names:next},end+i*300000);E.assertState(s);}assert.equal(s.stocks[k].status,'delisted');let time=end+13*300000;let relist=next.filter(n=>n!=='P100');relist.splice(499,0,'P100');E.applySnapshot(s,{end:time,season:158,names:relist.slice(0,2000)},time);let i=E.propose(s,a,'P100',time);assert.notEqual(i.k,k);E.assertState(s)});
test('official January requires two proposals; reset accounting',()=>{let {s,a,b,k,end,names}=listing();let c=E.cutoff(s.month);E.applySnapshot(s,{end:c-300000,season:158,names},c-300000);E.tick(s,c);assert.equal(s.month,'2027-01');assert.equal(s.history.length,1);assert.equal(s.users[a].cash,1000000);assert.equal(s.pool,2000000);let n=c+300000;E.applySnapshot(s,{end:n,season:159,names},n);let i=E.propose(s,a,'P100',n);assert.equal(i.status,'pending');i=E.propose(s,b,'P100',n);assert.equal(i.end-n,7200000);E.assertState(s)});
test('no IPO participants gives no fictitious trade',()=>{let {s,a,names}=setup();let i=E.propose(s,a,'P1',t);let end=t+1800000;E.applySnapshot(s,{end,season:158,names},end);E.tick(s,end);assert.equal(s.stocks[i.k].last,null);assert.equal(s.trades.length,0);E.assertState(s)});
test('same price IPO oversubscription allocated proportionally',()=>{let {s,a,b,names}=setup();let i=E.propose(s,a,'P200',t);E.bid(s,a,{id:i.id,q:4000,price:100},t);E.bid(s,b,{id:i.id,q:4000,price:100},t);let end=t+1800000;E.applySnapshot(s,{end,season:158,names},end);E.tick(s,end);assert.equal(s.users[a].hold[i.k],2500);assert.equal(s.users[b].hold[i.k],2500);assert.equal(s.stocks[i.k].last,100);E.assertState(s)});
test('no settlement on stale source, no double issuance',()=>{let {s,a}=setup();let end=E.cutoff(s.month);E.tick(s,end);assert.equal(s.month,'2026-12');E.tick(s,end,{force:true});assert.equal(s.month,'2027-01');E.tick(s,end+1);assert.equal(s.history.length,1);E.assertState(s)});
test('random trading with 20 players and 12 stocks retains invariants',()=>{let {s,a,names}=setup();for(let i=0;i<18;i++)E.addAccount(s,'test'+i,'hash',t);for(let i=80;i<92;i++)E.propose(s,a,'P'+i,t);let time=t+1800000;E.applySnapshot(s,{end:time,season:158,names},time);E.tick(s,time);let ids=Object.keys(s.users),ks=Object.keys(s.stocks);let seed=7;const rng=n=>{seed=(seed*1664525+1013904223)>>>0;return seed%n};for(let i=0;i<1000;i++){let copy=structuredClone(s);let u=ids[rng(ids.length)],k=ks[rng(ks.length)];try{if(i%40===0){time+=300000;E.applySnapshot(copy,{end:time,season:158,names},time);E.tick(copy,time);}else{switch(rng(4)){case 0:E.order(copy,u,{k,side:'buy',type:'market',q:1+rng(30)},time);break;case 1:E.order(copy,u,{k,side:'sell',type:'market',q:1+rng(10)},time);break;case 2:E.short(copy,u,{k,q:1+rng(10)},time);break;case 3:E.cover(copy,u,k,1+rng(10),time);break;}}}catch{continue;}E.assertState(copy);s=copy;}assert.ok(s.trades.length>0);});

test('latest incomplete snapshot falls back to last complete snapshot',()=>{const names=Array.from({length:2000},(_,i)=>'P'+i),end=new Date(t).toISOString();const d={format:1,region:'AP',mode:'standard',sample:false,season:158,names,snapshots:[{end,total:2001,ranks:names.map((_,i)=>i),consistency:'boundary_checked_not_atomic'},{end:new Date(t+300000).toISOString(),total:2001,ranks:[0,1],consistency:'prefix_double_checked_not_atomic'}]};let snap=E.decodeSnapshot(d);assert.equal(snap.names.length,2000);assert.equal(snap.end,t);assert.throws(()=>E.decodeSnapshot({...d,snapshots:d.snapshots.slice(-1)}));});
test('admin early-list unbid IPO, preserves currency and stock supply',()=>{let {s,a,names}=setup();let i=E.propose(s,a,'P1',t),j=E.propose(s,a,'P2',t);E.bid(s,a,{id:j.id,price:10000,q:1},t);let cash=s.issued,pool=s.pool;assert.throws(()=>E.admin(s,{action:'early-list',k:j.k},t));E.admin(s,{action:'early-list',k:i.k},t);assert.equal(s.stocks[i.k].status,'live');assert.equal(s.stocks[i.k].inventory,10000);assert.equal(s.stocks[i.k].last,null);assert.equal(s.stocks[j.k].status,'ipo');assert.equal(s.issued,cash);assert.equal(s.pool,pool);E.assertState(s)});
test('only the identified leading homonym can IPO; later names cannot inherit it',()=>{let {s,a,names}=setup();let ranked=names.slice();ranked[1]='Rex';ranked[175]='Rex';E.applySnapshot(s,{end:t+300000,season:158,names:ranked},t+300000);let rex=s.candidates.filter(c=>c.rawName==='Rex');assert.equal(rex.length,2);assert.equal(rex[0].name,'Rex');assert.equal(rex[0].ambiguous,false);assert.equal(rex[1].ambiguous,true);assert.throws(()=>E.propose(s,a,rex[1].name,t+300000));let ipo=E.propose(s,a,'Rex',t+300000);ranked[1]='P2';E.applySnapshot(s,{end:t+600000,season:158,names:ranked},t+600000);assert.equal(s.stocks[ipo.k].rank,2);assert.equal(s.stocks[ipo.k].absent,true);assert.equal(s.candidates.find(c=>c.rawName==='Rex').ambiguous,true);ranked[1]='Rex';E.applySnapshot(s,{end:t+900000,season:158,names:ranked},t+900000);assert.equal(s.stocks[ipo.k].absent,false);E.assertState(s)});

test('settlement cap applies to hypothetical ranks and actual awards; unused pool returns to maker',()=>{
 let {s,a,b,k,names}=listing();let c=E.cutoff(s.month),cash=s.users[a].cash,other=s.users[b].cash,pool=s.pool,mm=s.mm;
 assert.equal(E.expected(s,k,1),4500);assert.ok(Math.abs(E.expected(s,k,14)-4500/Math.sqrt(14))<1e-9);
 let price=E.expected(s,k);assert.equal(price,150);E.applySnapshot(s,{end:c-300000,season:158,names},c-300000);E.settle(s,c);
 assert.equal(s.history[0].rates[k],price);assert.equal(s.users[a].cash,cash+15000);assert.equal(s.users[b].cash,other);assert.equal(s.mm,mm+pool-15000);E.assertState(s);
});
test('settlement cap never overspends scarce pool; fractional payout goes only to holders',()=>{
 let {s,a,b,k,names,end}=listing();E.admin(s,{action:'pool',amount:1-s.pool},end);let c=E.cutoff(s.month),cash=s.users[a].cash,other=s.users[b].cash;
 assert.ok(Math.abs(E.expected(s,k)-.01)<1e-12);E.applySnapshot(s,{end:c-300000,season:158,names},c-300000);E.settle(s,c);
 assert.equal(s.users[a].cash,cash+1);assert.equal(s.users[b].cash,other);E.assertState(s);
});
test('final day maker converges gradually, preserves player orders and does not fake trades',()=>{
 let {s,a,b,k,names,end}=listing();let c=E.cutoff(s.month),start=c-24*E.HOUR,mid=c-12*E.HOUR,near=c-300000;
 let normal=E.mark(s,k,start);assert.equal(E.convergence(s,start),0);assert.equal(E.mark(s,k,mid),Math.round((normal+E.expected(s,k))/2));assert.equal(E.mark(s,k,c),Math.round(E.expected(s,k)));
 E.order(s,b,{k,side:'buy',type:'limit',q:1,price:1},end);let history=s.trades.length,order=s.orders.find(o=>o.u===b);
 E.applySnapshot(s,{end:near,season:158,names},near);E.quote(s,near);
 assert.equal(s.trades.length,history);assert.ok(s.orders.some(o=>o.id===order.id));let v=E.view(s,b,near);assert.ok(v.convergence>.99);assert.equal(v.settlementCap,1500);assert.ok(Math.abs(v.stocks[0].book.sell[0].price-E.expected(s,k))<5);E.assertState(s);
});
test('with no player holdings expected price is capped and a short still owes the same settlement rate',()=>{
 let {s,a,b,names}=setup();let i=E.propose(s,a,'P1',t);let end=t+1800000;E.applySnapshot(s,{end,season:158,names},end);E.tick(s,end);assert.equal(E.expected(s,i.k),4500);
 E.short(s,b,{k:i.k,q:1},end);let z=s.users[b].short[i.k],cash=s.users[b].cash,c=E.cutoff(s.month);
 assert.equal(E.expected(s,i.k),4500);E.applySnapshot(s,{end:c-300000,season:158,names},c-300000);E.settle(s,c);
 assert.equal(s.history[0].rates[i.k],4500);assert.equal(s.users[b].cash,cash+z.collateral+z.proceeds-4500);E.assertState(s);
});


test('additional market shorts combine weighted entry and collateral',()=>{
 let {s,b,k,end}=listing();let q1=E.short(s,b,{k,q:10,type:'market'},end);let z1={...s.users[b].short[k]};
 assert.equal(q1,10);E.quote(s,end+300000);let q2=E.short(s,b,{k,q:5,type:'market'},end+300000),z=s.users[b].short[k];
 assert.equal(q2,5);assert.equal(z.q,15);assert.equal(z.entry,z.proceeds/z.q);assert.ok(z.collateral>z1.collateral);assert.equal(z.collateral,z.proceeds);E.assertState(s);
});
test('limit short rests in book, fills partially, and cancellation releases margin and borrow inventory',()=>{
 let {s,a,b,k,end}=listing();let cash=E.available(s,b),inventory=s.stocks[k].inventory;
 assert.equal(E.short(s,b,{k,q:10,price:150,type:'limit'},end),0);let o=s.orders.find(o=>o.kind==='short'&&o.u===b);
 assert.equal(o.q,10);assert.equal(E.available(s,b),cash-1500);assert.equal(s.stocks[k].inventory,inventory);
 // Simulate depletion of maker sell liquidity while the resting player order remains.
 s.orders=s.orders.filter(o=>!(o.u==='mm'&&o.k===k&&o.side==='sell'));
 assert.equal(E.order(s,a,{k,q:4,price:150,type:'limit',side:'buy'},end),4);assert.equal(s.users[b].short[k].q,4);assert.equal(o.q,6);E.assertState(s);
 E.revoke(s,b,o.id);assert.equal(E.available(s,b),cash-600);assert.equal(s.stocks[k].inventory,inventory-4);E.assertState(s);
});
test('limit cover rests, reserves position and funds, supports partial fill and further shorting',()=>{
 let {s,a,b,k,end}=listing();E.short(s,b,{k,q:10},end);E.quote(s,end+300000);
 let z={...s.users[b].short[k]},cash=E.available(s,b);assert.equal(E.cover(s,b,k,6,end+300000,false,{type:'limit',price:75}),0);
 let o=s.orders.find(o=>o.kind==='cover');assert.equal(o.q,6);assert.equal(E.available(s,b),cash);
 assert.throws(()=>E.cover(s,b,k,5,end+300000,false,{type:'limit',price:75}),/可回補股數不足/);
 E.short(s,b,{k,q:3,type:'market'},end+300000);assert.equal(s.users[b].short[k].q,13);assert.equal(o.c,Math.floor(z.collateral*6/10));
 s.orders=s.orders.filter(o=>!(o.u==='mm'&&o.k===k&&o.side==='buy'));
 assert.equal(E.order(s,a,{k,q:2,price:75,type:'limit',side:'sell'},end+300000),2);assert.equal(s.users[b].short[k].q,11);let current=s.orders.find(v=>v.id===o.id&&v.kind==='cover');assert.equal(current.q,4);E.assertState(s);
 E.revoke(s,b,current.id);E.assertState(s);
});
test('short and cover orders can match each other without creating stock or currency',()=>{
 let {s,a,b,k,end}=listing();E.short(s,b,{k,q:10},end);E.quote(s,end+300000);
 let third=E.addAccount(s,'third','hash',end);E.cover(s,b,k,4,end+300000,false,{type:'limit',price:75});s.orders=s.orders.filter(o=>!(o.u==='mm'&&o.k===k&&o.side==='buy'));
 assert.equal(E.short(s,third,{k,q:4,price:75,type:'limit'},end+300000),4);assert.equal(s.users[b].short[k].q,6);assert.equal(s.users[third].short[k].q,4);assert.equal(s.trades.at(-1).kind,'short/cover');E.assertState(s);
});
test('daily P&L uses previous observed Taipei date closing equity and does not invent historical records',()=>{
 let {s,a,b,k,end}=listing();E.recordDaily(s,end);let old=s.users[a].daily.last;
 E.order(s,b,{k,side:'buy',type:'market',q:5},end);E.recordDaily(s,end);let close=s.users[a].daily.last;
 let midnight=Date.parse('2026-12-31T00:00:00+08:00');E.recordDaily(s,midnight);
 let d=s.users[a].daily;assert.equal(d.base,close);assert.equal(d.history.at(-1).close,close);assert.equal(E.view(s,a,midnight).users.find(u=>u.id===a).dailyPnl,E.assets(s,a,midnight).equity-close);E.assertState(s);
});

test('trade API reports resting, filled and cancelled shares for visible notifications',async()=>{
 let {s,a,b,k,end}=listing();const {handle}=await import('../src/api.js');
 let token='abcd1234',hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(token))),x=>x.toString(16).padStart(2,'0')).join('');
 s.accounts[b].sessions.push({hash,exp:end+E.HOUR});let store={transact(fn){let clone=structuredClone(s);let result=fn(clone);E.assertState(clone);s=clone;return result;}};
 const post=async(path,d)=>handle(new Request('https://test.invalid/api/'+path,{method:'POST',headers:{Cookie:'session='+token,'Content-Type':'application/json'},body:JSON.stringify(d)}),{},store,{now:end});
 let r=await post('short',{k,q:2,price:150,type:'limit'});assert.equal(r.status,200);assert.deepEqual(await r.json(),{ok:true,filled:0,remaining:2,cancelled:0});
 let order=s.orders.find(o=>o.kind==='short');r=await post('cancel',{id:order.id});assert.equal(r.status,200);
 r=await post('short',{k,q:2,type:'market'});assert.equal(r.status,200);assert.deepEqual(await r.json(),{ok:true,filled:2,remaining:0,cancelled:0});
 s.orders=s.orders.filter(o=>!(o.u==='mm'&&o.k===k&&o.side==='sell'));s.source.end=end-31*60000;
 r=await post('cover',{k,q:2,type:'market'});assert.equal(r.status,200);assert.deepEqual(await r.json(),{ok:true,filled:0,remaining:0,cancelled:2});E.assertState(s);
});


test('long sale records realized profit from weighted average and opening buy has no realized profit',()=>{
 let {s,a,b,k,end}=listing();s.orders=[];
 E.order(s,a,{k,side:'sell',type:'limit',q:10,price:150},end);E.order(s,b,{k,side:'buy',type:'market',q:10},end);
 let trade=s.trades.at(-1);assert.equal(trade.sellerPnl,500);assert.equal(trade.buyerPnl,null);assert.equal(s.users[b].basis[k],150);E.assertState(s);
 E.order(s,b,{k,side:'sell',type:'limit',q:5,price:120},end);E.order(s,a,{k,side:'buy',type:'market',q:5},end);
 assert.equal(s.trades.at(-1).sellerPnl,-150);assert.equal(s.trades.at(-1).buyerPnl,null);E.assertState(s);
});
test('short opening records no realized P&L, cover uses allocated actual proceeds not collateral',()=>{
 let {s,a,b,k,end}=listing();E.short(s,b,{k,q:10},end);assert.equal(s.trades.at(-1).sellerPnl,null);
 let z={...s.users[b].short[k]};s.orders=[];E.order(s,a,{k,side:'sell',type:'limit',q:4,price:80},end);E.cover(s,b,k,4,end);
 let trade=s.trades.at(-1);assert.equal(trade.buyerPnl,Math.floor(z.proceeds*4/10)-320);assert.equal(trade.sellerPnl,(80-100)*4);E.assertState(s);
});
test('legacy fills recover average-cost profit, distinguish estimated short and missing cost, preserve exact recorded values',()=>{
 let trades=[
 {k:'x',buyer:'a',seller:'mm',q:10,price:100,kind:'IPO'},
 {k:'x',buyer:'b',seller:'a',q:5,price:130,kind:'trade'},
 {k:'x',buyer:'mm',seller:'a',q:1,price:80,kind:'trade',sellerPnl:-20,buyerPnl:null},
 {k:'x',buyer:'mm',seller:'c',q:10,price:120,kind:'short'},
 {k:'x',buyer:'c',seller:'mm',q:4,price:100,kind:'cover'},
 {k:'x',buyer:'mm',seller:'d',q:1,price:200,kind:'trade'}];
 E.backfillTradePnl(trades);assert.equal(trades[1].sellerPnl,150);assert.equal(trades[2].sellerPnl,-20);assert.equal(trades[4].buyerPnl,80);assert.equal(trades[4].buyerPnlEstimated,true);assert.equal(trades[5].sellerPnl,null);
});
test('waiting condition may be revoked only by its owner, cannot trigger after cancellation',()=>{
 let {s,a,b,k,end}=listing();E.conditions(s,a,{k,side:'buy',type:'limit',q:1,price:1,trigger:'rankup',target:1},end);
 let c=s.conditions.at(-1);assert.throws(()=>E.revokeCondition(s,b,c.id),/無此條件單/);E.revokeCondition(s,a,c.id);
 assert.equal(c.status,'cancelled');assert.throws(()=>E.revokeCondition(s,a,c.id),/已觸發或結束/);
 c.target=200;E.tick(s,end);assert.equal(c.status,'cancelled');assert.equal(s.orders.some(o=>o.u===a&&o.price===1),false);E.assertState(s);
});


test('unrealized profit uses portfolio valuations, excludes short collateral and disappears on closing',()=>{
 let {s,a,b,k,end}=listing();assert.equal(E.assets(s,b,end).unrealizedPnl,0);
 s.orders=[];E.order(s,a,{k,side:'sell',type:'limit',q:10,price:150},end);E.order(s,b,{k,side:'buy',type:'market',q:10},end);
 let long=E.assets(s,a,end);assert.equal(long.longPnl[k].pnl,4500);assert.equal(long.unrealizedPnl,4500);assert.equal(E.assets(s,b,end).longPnl[k].pnl,0);
 E.quote(s,end+300000);E.short(s,b,{k,q:5},end+300000);
 let z=s.users[b].short[k],v=E.assets(s,b,end+300000);assert.equal(v.shortPnl[k].pnl,z.proceeds-z.q*E.riskReference(s,k,end+300000));assert.equal(v.unrealizedPnl,v.longPnl[k].pnl+v.shortPnl[k].pnl);
 let before=v.unrealizedPnl;E.margin(s,b,k,100);assert.equal(E.assets(s,b,end+300000).unrealizedPnl,before);
 s.orders=[];E.order(s,a,{k,side:'sell',type:'limit',q:5,price:80},end+300000);E.cover(s,b,k,5,end+300000);
 let closed=E.assets(s,b,end+300000);assert.equal(closed.shortPnl[k],undefined);assert.equal(closed.unrealizedPnl,closed.longPnl[k].pnl);E.assertState(s);
});
test('missing historical long cost is displayed as unknown instead of fake profit',()=>{
 let {s,a,k,end}=listing();delete s.users[a].basis[k];let v=E.assets(s,a,end);assert.equal(v.longPnl[k].pnl,null);assert.equal(v.unrealizedPnl,null);
});


test('stock change uses last trade before Taipei midnight, not maker quote or first same-day trade',()=>{
 let {s,a,b,k,end}=listing(),midnight=Date.parse('2026-12-31T00:00:00+08:00');
 let current=E.view(s,a,end).stocks.find(x=>x.id===k);assert.equal(current.previousClose,null);assert.equal(current.dailyChange,null);
 s.orders=[];E.order(s,a,{k,side:'sell',type:'limit',q:1,price:120},midnight-1000);E.order(s,b,{k,side:'buy',type:'market',q:1},midnight-1000);
 let flat=E.view(s,a,midnight).stocks.find(x=>x.id===k);assert.equal(flat.previousClose,120);assert.equal(flat.dailyChange,0);
 E.order(s,a,{k,side:'sell',type:'limit',q:1,price:150},midnight);E.order(s,b,{k,side:'buy',type:'market',q:1},midnight);
 let up=E.view(s,a,midnight).stocks.find(x=>x.id===k);assert.equal(up.previousClose,120);assert.equal(up.dailyChange,30);assert.equal(up.dailyChangePct,25);
 E.order(s,a,{k,side:'sell',type:'limit',q:1,price:90},midnight+1000);E.order(s,b,{k,side:'buy',type:'market',q:1},midnight+1000);
 let down=E.view(s,a,midnight+1000).stocks.find(x=>x.id===k);assert.equal(down.dailyChange,-30);assert.equal(down.dailyChangePct,-25);E.assertState(s);
});
test('no actual previous trade means no daily price movement, older actual closing carries across quiet days',()=>{
 let {s,a,k,end}=listing(),later=end+3*24*E.HOUR;
 assert.equal(E.previousCloses(s,later).get(k),100);assert.deepEqual(E.dailyPriceChange({last:null},undefined),{previousClose:null,dailyChange:null,dailyChangePct:null});
});


test('daily rank changes use yesterday final valid full snapshot, retain baseline and reject duplicate raw identities',()=>{
 let {s,a,k,names}=listing();let midnight=Date.parse('2026-12-31T00:00:00+08:00');
 let previous=names.slice(),current=names.slice();[current[89],current[99]]=[current[99],current[89]];
 let earlier={end:midnight-240000,names:previous};
 E.applySnapshot(s,{end:midnight+300000,season:158,names:current,previous:earlier},midnight+300000);
 let v=E.view(s,a,midnight+300000).stocks.find(x=>x.id===k);assert.equal(v.previousRank,100);assert.equal(v.rankChange,10);
 [current[89],current[104]]=[current[104],current[89]];
 E.applySnapshot(s,{end:midnight+600000,season:158,names:current},midnight+600000);
 v=E.view(s,a,midnight+600000).stocks.find(x=>x.id===k);assert.equal(v.previousRank,100);assert.equal(v.rankChange,-5);
 s.sameNameTracks.push({name:'P100',rank:105,secondary:[],uncertain:false});assert.equal(E.dailyRankChange(s,s.stocks[k],midnight+600000).rankChange,null);
});
test('decode historical rank baseline ignores incomplete snapshots',()=>{
 let names=Array.from({length:2000},(_,i)=>'P'+i),midnight=Date.parse('2026-12-31T00:00:00+08:00');
 const snap=(t,valid)=>({end:new Date(t).toISOString(),ranks:names.slice(0,valid?2000:100).map((_,i)=>i),total:2000,consistency:valid?'boundary_checked_not_atomic':'prefix_double_checked_not_atomic'});
 let d={format:1,region:'AP',mode:'standard',sample:false,season:158,names,snapshots:[snap(midnight-600000,true),snap(midnight-300000,false),snap(midnight+300000,true)]};let v=E.decodeSnapshot(d);assert.equal(v.previous.end,midnight-600000);assert.equal(v.previous.names.length,2000);
});
test('profitable cover can leave daily total unchanged when yesterday already included that floating profit',()=>{
 let {s,a,b,k,end}=listing();s.orders=[];E.order(s,a,{k,side:'buy',type:'limit',q:10,price:150},end);E.short(s,b,{k,q:10},end);
 let midnight=Date.parse('2026-12-31T00:00:00+08:00');E.recordDaily(s,midnight-1000);E.recordDaily(s,midnight);
 let base=s.users[b].daily.base,price=E.riskReference(s,k,midnight),before=E.assets(s,b,midnight).equity;
 s.orders=[];E.order(s,a,{k,side:'sell',type:'limit',q:10,price},midnight);E.cover(s,b,k,10,midnight);let v=E.view(s,b,midnight).users.find(x=>x.id===b);
 assert.equal(v.dailyRealizedPnl,10*(150-price));assert.ok(v.dailyRealizedPnl>0);assert.equal(v.equity,before);assert.equal(v.dailyPnl,before-base);assert.equal(v.unrealizedPnl,0);E.assertState(s);
});


test('same-price reduction retains priority; increasing quantity or changing price gets new order ID',()=>{
 let {s,a,b,k,end}=listing();let cash=E.available(s,b);
 E.order(s,b,{k,side:'buy',type:'limit',q:10,price:80},end);let o=s.orders.find(o=>o.u===b),id=o.id;
 E.order(s,a,{k,side:'buy',type:'limit',q:10,price:80},end);let other=s.orders.find(o=>o.u===a);
 let r=E.amendOrder(s,b,{id,oldQ:10,oldPrice:80,q:5,price:80},end+1);
 assert.equal(r.orderId,id);assert.equal(r.retainedPriority,true);assert.equal(E.available(s,b),cash-400);assert.equal(s.orders.find(o=>o.id===id).q,5);
 r=E.amendOrder(s,b,{id,oldQ:5,oldPrice:80,q:6,price:80},end+2);assert.equal(r.retainedPriority,false);assert.ok(+r.orderId>+other.id);assert.equal(E.available(s,b),cash-480);
 let r2=E.amendOrder(s,b,{id:r.orderId,oldQ:6,oldPrice:80,q:6,price:81},end+3);assert.notEqual(r2.orderId,r.orderId);assert.equal(E.available(s,b),cash-486);E.assertState(s);
});
test('failed or stale order amendment leaves old order and reservations intact',()=>{
 let {s,a,b,k,end}=listing();s.orders=[];E.order(s,b,{k,side:'buy',type:'limit',q:10,price:80},end);let o=s.orders.find(o=>o.u===b);
 E.order(s,a,{k,side:'sell',type:'market',q:3},end);let before=structuredClone(s);
 assert.throws(()=>E.amendOrder(s,b,{id:o.id,oldQ:10,oldPrice:80,q:8,price:81},end),/已部分成交/);assert.deepEqual(s,before);
 assert.throws(()=>E.amendOrder(s,b,{id:o.id,oldQ:7,oldPrice:80,q:1000000,price:10000},end),/可用資金不足/);assert.deepEqual(s,before);
 assert.throws(()=>E.amendOrder(s,a,{id:o.id,oldQ:7,oldPrice:80,q:1,price:80},end),/委託已成交或撤銷/);assert.deepEqual(s,before);E.assertState(s);
});
test('amend short and cover orders correctly release and reallocate reservations',()=>{
 let {s,a,b,k,end}=listing(),cash=E.available(s,b);
 E.short(s,b,{k,q:10,price:150,type:'limit'},end);let o=s.orders.find(o=>o.kind==='short');
 let r=E.amendOrder(s,b,{id:o.id,oldQ:10,oldPrice:150,q:5,price:160},end);assert.equal(E.available(s,b),cash-800);assert.equal(s.orders.find(o=>o.id===r.orderId).kind,'short');E.assertState(s);
 E.revoke(s,b,r.orderId);E.short(s,b,{k,q:10},end);E.quote(s,end+300000);
 E.cover(s,b,k,6,end+300000,false,{type:'limit',price:70});o=s.orders.find(o=>o.kind==='cover');
 r=E.amendOrder(s,b,{id:o.id,oldQ:6,oldPrice:70,q:3,price:70},end+300001);assert.equal(r.orderId,o.id);assert.equal(s.orders.find(v=>v.id===o.id&&v.kind==='cover').q,3);E.assertState(s);
 let before=structuredClone(s);assert.throws(()=>E.amendOrder(s,b,{id:o.id,oldQ:3,oldPrice:70,q:11,price:71},end+300002),/可回補股數不足/);assert.deepEqual(s,before);
 r=E.amendOrder(s,b,{id:o.id,oldQ:3,oldPrice:70,q:7,price:75},end+300003);assert.equal(s.orders.find(o=>o.id===r.orderId).q,7);E.assertState(s);
});
test('conditions can amend limit price or remaining quantity only before triggering',()=>{
 let {s,a,b,k,end}=listing();E.conditions(s,a,{k,side:'buy',type:'limit',q:10,price:80,trigger:'rankup',target:1},end);
 let c=s.conditions.at(-1);E.amendCondition(s,a,{id:c.id,oldQ:10,oldPrice:80,q:5,price:90},end);assert.equal(c.q,5);assert.equal(c.price,90);assert.equal(c.target,1);
 assert.throws(()=>E.amendCondition(s,b,{id:c.id,oldQ:5,oldPrice:90,q:2,price:90},end),/已觸發或結束/);
 E.revokeCondition(s,a,c.id);assert.throws(()=>E.amendCondition(s,a,{id:c.id,oldQ:5,oldPrice:90,q:4,price:80},end),/已觸發或結束/);E.assertState(s);
});
test('amending an already partially filled order does not count old fills as new trades in API result',async()=>{
 let {s,a,b,k,end}=listing();s.orders=[];E.order(s,b,{k,side:'buy',type:'limit',q:10,price:80},end);let o=s.orders.find(o=>o.u===b);E.order(s,a,{k,side:'sell',type:'market',q:3},end);
 const {handle}=await import('../src/api.js');let token='abcd1234',hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(token))),x=>x.toString(16).padStart(2,'0')).join('');
 s.accounts[b].sessions.push({hash,exp:end+E.HOUR});let store={transact(fn){let clone=structuredClone(s),res=fn(clone);E.assertState(clone);s=clone;return res;}};
 let r=await handle(new Request('https://test.invalid/api/amend',{method:'POST',headers:{Cookie:'session='+token,'Content-Type':'application/json'},body:JSON.stringify({id:o.id,oldQ:7,oldPrice:80,q:4,price:80})}),{},store,{now:end});
 assert.equal(r.status,200);assert.deepEqual(await r.json(),{ok:true,filled:0,remaining:4,cancelled:0,retainedPriority:true});E.assertState(s);
});


test('new maker quote targets 1800 shares per side and tighter price ladder without new currency',()=>{
 let {s,k,end}=listing(),issued=s.issued;E.quote(s,end);
 let orders=s.orders.filter(o=>o.u==='mm'&&o.k===k&&!o.backstop);
 assert.equal(s.settings.lot,120);assert.equal(s.settings.spread,.012);assert.equal(s.settings.levelSpacing,.014);
 assert.equal(orders.filter(o=>o.side==='buy').reduce((n,o)=>n+o.q,0),1800);
 assert.equal(orders.filter(o=>o.side==='sell').reduce((n,o)=>n+o.q,0),1800);
 assert.equal(s.issued,issued);E.assertState(s);
});
test('scarce maker cash is proportionally allocated across stocks instead of exhausted by top rank',()=>{
 let {s,a,names}=setup();let i=E.propose(s,a,'P1',t),j=E.propose(s,a,'P2',t);E.admin(s,{action:'early-list',keys:[i.k,j.k]},t);
 E.admin(s,{action:'inject',amount:100000-s.mm},t);let issued=s.issued;E.quote(s,t);
 let counts=[i.k,j.k].map(k=>s.orders.filter(o=>o.u==='mm'&&o.k===k&&o.side==='buy').reduce((n,o)=>n+o.q,0));
 assert.ok(counts.every(n=>n>0));assert.ok(Math.abs(counts[0]-counts[1])<=1);assert.equal(s.issued,issued);E.assertState(s);
});
test('legacy default quote settings upgrade once without overwriting custom sensitivity or custom lot',()=>{
 let {s}=setup();delete s.quotePolicyVersion;delete s.activeMakerVersion;s.settings={spread:.02,depth:5,lot:50,sensitivity:1.5};s.lastQuote=123;E.upgradeQuoteSettings(s);
 assert.deepEqual(s.settings,{spread:.012,depth:5,lot:120,sensitivity:1.5,levelSpacing:.014});assert.equal(s.lastQuote,0);
 s.settings.lot=80;E.upgradeQuoteSettings(s);assert.equal(s.settings.lot,80);
 let other=E.fresh(t);delete other.quotePolicyVersion;delete other.activeMakerVersion;other.settings={spread:.04,depth:5,lot:125,sensitivity:2};E.upgradeQuoteSettings(other);assert.equal(other.settings.spread,.04);assert.equal(other.settings.lot,125);
});


test('market short can fill partially or accept zero fills without borrowing or reserving funds',()=>{
 let {s,a,b,k,end}=listing();s.orders=[];let cash=s.users[b].cash,inventory=s.stocks[k].inventory,issued=s.issued;
 assert.equal(E.short(s,b,{k,q:1000,type:'market'},end),0);assert.equal(s.users[b].cash,cash);assert.equal(s.stocks[k].inventory,inventory);assert.equal(s.users[b].short[k],undefined);
 E.order(s,a,{k,side:'buy',type:'limit',q:5,price:100},end);
 assert.equal(E.short(s,b,{k,q:1000,type:'market'},end),5);assert.equal(s.users[b].short[k].q,5);assert.equal(s.users[b].cash,cash-500);assert.equal(s.issued,issued);E.assertState(s);
});
test('limit short may rest without any bid, even before maker fallback',()=>{
 let {s,b,k,end}=listing();s.orders=[];let cash=E.available(s,b);
 assert.equal(E.short(s,b,{k,q:10,price:120,type:'limit'},end),0);let o=s.orders.find(o=>o.kind==='short');assert.equal(o.q,10);assert.equal(E.available(s,b),cash-1200);E.assertState(s);
});
test('maker has distant backstop on both sides and replenishes an exhausted side without printing money',()=>{
 let {s,a,k,end}=listing(),issued=s.issued;E.quote(s,end);
 let backups=s.orders.filter(o=>o.u==='mm'&&o.k===k&&o.backstop);assert.equal(backups.length,2);assert.equal(backups.find(o=>o.side==='buy').q,20);assert.equal(backups.find(o=>o.side==='sell').q,20);
 assert.ok(backups.find(o=>o.side==='buy').price< E.mark(s,k,end)*.9);assert.ok(backups.find(o=>o.side==='sell').price> E.mark(s,k,end)*1.1);
 s.orders=s.orders.filter(o=>!(o.u==='mm'&&o.k===k&&o.side==='buy'));
 E.ensureBackstop(s,end);let bid=s.orders.find(o=>o.u==='mm'&&o.k===k&&o.side==='buy');assert.ok(bid&&bid.backstop);assert.equal(s.issued,issued);E.assertState(s);
});
test('backstop reallocates locked maker cash without touching player orders or leaving other bid side empty',()=>{
 let {s,a,b,names}=setup(),i=E.propose(s,a,'P1',t),j=E.propose(s,a,'P2',t);E.admin(s,{action:'early-list',keys:[i.k,j.k]},t);
 E.admin(s,{action:'inject',amount:10000-s.mm},t);E.quote(s,t);
 // Exhaust one side without injecting cash, and allocate remaining cash to another stock.
 s.orders=s.orders.filter(o=>o.u!=='mm');
 s.orders.push({id:String(++s.seq),u:'mm',k:i.k,side:'buy',q:100,price:100,t});
 E.order(s,b,{k:j.k,side:'buy',q:1,price:1,type:'limit'},t);
 let playerOrder=s.orders.find(o=>o.u===b),issued=s.issued;
 E.ensureBackstop(s,t);
 assert.ok(s.orders.some(o=>o.u==='mm'&&o.k===i.k&&o.side==='buy'));
 assert.ok(s.orders.some(o=>o.u==='mm'&&o.k===j.k&&o.side==='buy'));
 assert.ok(s.orders.some(o=>o.id===playerOrder.id&&o.q===1));assert.equal(s.issued,issued);E.assertState(s);
});
test('backstop never quotes when there is no cash or inventory and respects stale data',()=>{
 let {s,a,k,end}=listing();E.admin(s,{action:'inject',amount:-s.mm},end);E.ensureBackstop(s,end);assert.equal(s.orders.some(o=>o.u==='mm'&&o.side==='buy'),false);E.assertState(s);
 s.orders=[];E.ensureBackstop(s,end+31*60000);assert.equal(s.orders.length,0);E.assertState(s);
});


test('bank migration adds exactly one bank capital allocation per existing user',()=>{
 let {s,a}=setup();delete s.bankVersion;s.issued-=s.bank;delete s.bank;let before=s.issued;
 E.migrateBank(s,t);assert.equal(s.bank,2000000);assert.equal(s.issued,before+2000000);
 E.migrateBank(s,t);assert.equal(s.issued,before+2000000);assert.equal(E.view(s,a,t).users.find(x=>x.id===a).creditLimit,500000);E.assertState(s);
});
test('credit cannot recursively inflate net assets; time accrual and repayment conserve cash',()=>{
 let {s,a}=setup(),bank=s.bank,issued=s.issued;
 E.borrowCredit(s,a,500000,t);assert.equal(E.assets(s,a,t).equity,1000000);assert.equal(s.bank,bank-500000);
 assert.throws(()=>E.borrowCredit(s,a,1,t));E.accrueBank(s,t+86400000);assert.equal(s.users[a].creditLoan.interest,5000);
 E.repayBank(s,a,{kind:'credit',amount:505000},t+86400000);assert.equal(s.users[a].creditLoan,null);assert.equal(s.bank,bank+5000);assert.equal(s.issued,issued);E.assertState(s);
});
test('finance disburses only for actual fills and sale repays bank debt',()=>{
 let {s,a,b,k,end}=listing(),bank=s.bank,issued=s.issued;
 assert.equal(E.financeBuy(s,b,{k,q:10,type:'limit',price:1},end),0);assert.equal(s.bank,bank);
 let n=E.financeBuy(s,b,{k,q:10,type:'market'},end);assert.equal(n,10);
 let l=s.users[b].financeLoans[k],trade=s.trades.at(-1);assert.equal(l.principal,Math.floor(trade.q*trade.price/2));
 assert.equal(s.bank,bank-l.principal);assert.equal(l.shares,10);E.assertState(s);
 E.order(s,b,{k,side:'sell',type:'market',q:10},end);assert.equal(s.users[b].financeLoans[k],undefined);assert.equal(s.bank,bank);assert.equal(s.issued,issued);E.assertState(s);
});
test('overdue credit liquidation and bankruptcy, revival penalizes competition score',()=>{
 let {s,a}=setup();E.borrowCredit(s,a,500000,t);let issued=s.issued;
 s.mm+=s.users[a].cash-25000;s.users[a].cash=25000;E.bankRisk(s,t);
 assert.equal(s.users[a].bankrupt,false);assert.equal(s.users[a].marginCall.deadline,t+E.MARGIN_GRACE);
 E.bankRisk(s,t+E.MARGIN_GRACE);assert.equal(s.users[a].bankrupt,true);assert.equal(s.bankLoss,475000);assert.equal(s.accounts[a].bankruptcies,1);E.assertState(s);
 E.revive(s,a,t+E.MARGIN_GRACE);assert.equal(s.users[a].cash,1000000);assert.equal(s.issued,issued+1000000);
 assert.equal(E.view(s,a,t+E.MARGIN_GRACE).users.find(x=>x.id===a).score,0);assert.equal(s.users[a].bankruptcies,1);E.assertState(s);
});
test('month settlement repays bank debt and resets seasonal rescue penalty',()=>{
 let {s,a,names}=setup();E.borrowCredit(s,a,300000,t);let c=E.cutoff(s.month);
 E.applySnapshot(s,{end:c-300000,season:158,names},c-300000);E.tick(s,c);
 let h=s.history.at(-1),r=h.results.find(x=>x.u===a);
 assert.equal(r.cash,1000000-3500);assert.equal(h.finalBank,2003500);assert.equal(s.users[a].cash,1000000);assert.equal(s.users[a].creditLoan,null);assert.equal(s.bank,2000000);E.assertState(s);
});
test('overdue finance sells only a portion against actual bids before insolvency',()=>{
 let {s,a,b,k,end}=listing();
 assert.equal(E.financeBuy(s,b,{k,q:10,type:'market'},end),10);
 s.mm+=s.users[b].cash;s.users[b].cash=0;
 s.stocks[k].last=65; // simulate adverse previous trade; actual execution still needs real bid
 let loan=s.users[b].financeLoans[k].principal;
 assert.ok(loan>455&&loan<650);
 E.bankRisk(s,end);assert.ok(s.users[b].marginCall);
 let n=s.trades.length;E.bankRisk(s,end+E.MARGIN_GRACE);
 assert.ok(s.trades.length>n);assert.ok((s.users[b].hold[k]||0)<10);assert.ok((s.users[b].hold[k]||0)>0);
 assert.equal(s.users[b].bankrupt,false);assert.ok((s.users[b].financeLoans[k]?.principal||0)<loan);E.assertState(s);
});

test('wealth milestones exclude credit and rescue funds, titles require unlock and survive official season rollover',()=>{
 let t=Date.parse('2027-01-30T20:00:00+08:00'),{s,a,b,names}=setupAt(t);E.tick(s,t);
 assert.throws(()=>E.selectTitle(s,a,'wealth:2000000',t));
 E.borrowCredit(s,a,500000,t);E.syncAchievements(s,t);assert.equal(E.view(s,a,t).achievements.find(x=>x.id==='wealth:2000000').unlocked,false);
 E.repayBank(s,a,{kind:'credit',amount:500000},t);
 s.mm-=1000000;s.users[a].cash+=1000000;
 E.syncAchievements(s,t);E.selectTitle(s,a,'wealth:2000000',t);
 assert.equal(E.view(s,b,t).users.find(x=>x.id===a).title,'百萬富翁');
 let c=E.cutoff(s.month);E.applySnapshot(s,{end:c-300000,season:158,names},c-300000);E.tick(s,c);
 assert.equal(E.view(s,a,c).achievements.find(x=>x.id==='wealth:2000000').unlocked,true);
 assert.equal(E.view(s,a,c).activeTitle,'wealth:2000000');E.selectTitle(s,a,'',c);assert.equal(E.view(s,a,c).activeTitle,null);E.assertState(s);
});
test('stock fan titles count actual realized long profits only, are private except equipped title, and processing is idempotent',()=>{
 let {s,a,b,k,end}=listing();s.orders=[];
 E.order(s,a,{k,side:'sell',type:'limit',q:100,price:1200},end);
 assert.equal(E.view(s,a,end).achievements.find(x=>x.id==='fan:P100').unlocked,false);
 E.order(s,b,{k,side:'buy',type:'market',q:100},end);E.syncAchievements(s,end);
 let r=E.view(s,a,end).achievements.find(x=>x.id==='fan:P100');assert.equal(r.progress,110000);assert.equal(r.unlocked,true);
 E.syncAchievements(s,end);assert.equal(E.view(s,a,end).achievements.find(x=>x.id==='fan:P100').progress,110000);
 assert.equal(E.view(s,b,end).achievements.find(x=>x.id==='fan:P100').unlocked,false);
 E.selectTitle(s,a,'fan:P100',end);assert.equal(E.view(s,b,end).users.find(x=>x.id===a).title,'P100的粉絲');E.assertState(s);
});
test('stock anti title counts close profit rather than opening proceeds and remains locked for fan',()=>{
 let {s,a,b,k,end}=listing();s.orders=[];
 E.order(s,a,{k,side:'buy',type:'limit',q:100,price:1500},end);E.short(s,b,{k,q:100},end);E.syncAchievements(s,end);
 assert.equal(E.view(s,b,end).achievements.find(x=>x.id==='anti:P100').unlocked,false);
 E.order(s,a,{k,side:'sell',type:'limit',q:100,price:100},end);E.cover(s,b,k,100,end);E.syncAchievements(s,end);
 assert.equal(E.view(s,b,end).achievements.find(x=>x.id==='anti:P100').progress,140000);
 assert.equal(E.view(s,b,end).achievements.find(x=>x.id==='anti:P100').unlocked,true);
 assert.equal(E.view(s,b,end).achievements.find(x=>x.id==='fan:P100').unlocked,false);E.assertState(s);
});
test('bankruptcy achievement tracks lifetime count after revival',()=>{
 let {s,a}=setup();E.borrowCredit(s,a,500000,t);s.mm+=s.users[a].cash;s.users[a].cash=0;
 E.bankRisk(s,t);E.bankRisk(s,t+E.MARGIN_GRACE);E.revive(s,a,t+E.MARGIN_GRACE);E.syncAchievements(s,t+E.MARGIN_GRACE);
 assert.equal(E.view(s,a,t).achievements.find(x=>x.id==='bankrupt:1').unlocked,true);
 assert.equal(E.view(s,a,t).achievements.find(x=>x.id==='wealth:2000000').unlocked,false);E.assertState(s);
});
test('new monthly settlement stock profits count toward titles, and official rollover does not repeat',()=>{
 let t=Date.parse('2027-01-30T20:00:00+08:00'),{s,a,b,names}=setupAt(t);E.tick(s,t);E.propose(s,a,'P1',t);let i=E.propose(s,b,'P1',t);E.bid(s,a,{id:i.id,price:3000,q:100},t);let end=t+7200000;
 E.applySnapshot(s,{end,season:158,names},end);E.tick(s,end);
 let c=E.cutoff(s.month);E.applySnapshot(s,{end:c-300000,season:158,names},c-300000);E.tick(s,c);
 let row=E.view(s,a,c).achievements.find(x=>x.id==='fan:P1');assert.equal(row.progress,450000-100*i.price);assert.equal(row.unlocked,true);
 E.tick(s,c+1);assert.equal(E.view(s,a,c+1).achievements.find(x=>x.id==='fan:P1').progress,450000-100*i.price);E.assertState(s);
});


function setupAt(time){let s=E.fresh(time),a=E.addAccount(s,'alice','hash',time),b=E.addAccount(s,'bob','hash',time);let names=Array.from({length:2000},(_,i)=>'P'+(i+1));E.applySnapshot(s,{end:time,season:159,names},time);return {s,a,b,names};}
test('test season retains login but resets achievements at rollover and purges test history at updated deadline',()=>{
 let {s,a,b,names}=setup();let c=E.cutoff(s.month);
 s.accounts[a].sessions=[{hash:'session',exp:c+86400000}];s.accounts[a].bankruptcies=4;s.users[a].bankruptcies=4;
 s.mm-=1000000;s.users[a].cash+=1000000;E.syncAchievements(s,t);E.selectTitle(s,a,'wealth:2000000',t);
 E.applySnapshot(s,{end:c-300000,season:158,names},c-300000);E.tick(s,c);
 assert.equal(s.month,'2027-01');assert.equal(s.history.length,1);assert.equal(s.accounts[a].hash,'hash');assert.equal(s.accounts[a].sessions[0].hash,'session');
 assert.equal(s.users[a].cash,1000000);assert.equal(s.accounts[a].bankruptcies,0);assert.equal(s.accounts[a].activeTitle,null);
 assert.equal(E.view(s,a,c).achievements.find(x=>x.id==='wealth:2000000').unlocked,false);
 E.tick(s,E.TEST_PURGE_AT-1);assert.equal(s.history.length,1);
 E.tick(s,E.TEST_PURGE_AT);assert.equal(s.history.length,0);assert.ok(s.testPurged);E.tick(s,E.TEST_PURGE_AT+1000);assert.equal(s.history.length,0);E.assertState(s);
});
test('missing test final snapshot cannot stall launch after grace, official season never silently skips',()=>{
 let {s,a}=setup();E.tick(s,E.TEST_PURGE_AT);assert.equal(s.month,'2027-01');assert.equal(s.history.length,0);assert.equal(s.users[a].cash,1000000);
 let c=E.cutoff(s.month);E.tick(s,c+3600000);assert.equal(s.month,'2027-01');assert.match(s.sourceError,/缺最終快照/);E.assertState(s);
});
test('late deployment cleans test records but preserves formal balances and completed formal results',()=>{
 let ft=Date.parse('2027-02-05T12:00:00+08:00'),{s,a}=setupAt(ft);
 s.history=[{month:'2026-12',results:[{u:a,cash:9000000,bankruptcies:8}],tradeLog:[],rates:{}},{month:'2027-01',results:[{u:a,cash:3000000,score:3000000,bankruptcies:2}],tradeLog:[],rates:{}}];
 s.accounts[a].bankruptcies=11;s.accounts[a].achievementBook={peak:9000000,stocks:{}};s.accounts[a].activeTitle='wealth:5000000';
 s.mm-=100000;s.users[a].cash+=100000;s.users[a].bankruptcies=1;let issued=s.issued;
 delete s.testIsolationVersion;E.migrateExchange(s,ft);
 E.tick(s,ft);assert.equal(s.history.length,1);assert.equal(s.history[0].month,'2027-01');assert.equal(s.users[a].cash,1100000);assert.equal(s.issued,issued);
 assert.equal(s.accounts[a].bankruptcies,3);assert.equal(s.accounts[a].achievementBook.peak,3000000);assert.equal(s.accounts[a].activeTitle,null);E.assertState(s);
});
test('shareholder title requires 20% actual outstanding shares and persists after sale in a formal season',()=>{
 let t=Date.parse('2027-01-10T20:00:00+08:00'),{s,a,b,names}=setupAt(t);E.tick(s,t);
 E.propose(s,a,'P100',t);let i=E.propose(s,b,'P100',t);E.bid(s,a,{id:i.id,price:100,q:2000},t);
 let end=t+7200000;E.applySnapshot(s,{end,season:159,names},end);E.tick(s,end);
 let r=E.view(s,a,end).achievements.find(x=>x.id==='shareholder:P100');assert.equal(r.progress,20);assert.equal(r.unlocked,true);
 E.selectTitle(s,a,r.id,end);assert.equal(E.view(s,b,end).users.find(x=>x.id===a).title,'P100的大股東');
 E.order(s,a,{k:i.k,q:1,side:'sell',type:'market'},end);E.syncAchievements(s,end);
 assert.equal(E.view(s,a,end).achievements.find(x=>x.id===r.id).unlocked,true);E.assertState(s);
});
test('settlement nets all short collateral first, archives frozen prices and exact cash equation',()=>{
 let {s,a,b,names}=setup();let i=E.propose(s,a,'P1',t),j=E.propose(s,a,'P2',t);
 let end=t+1800000;E.applySnapshot(s,{end,season:158,names},end);E.tick(s,end);s.orders=[];
 E.order(s,a,{k:i.k,q:1,side:'buy',type:'limit',price:100},end);E.short(s,b,{k:i.k,q:1},end);
 E.order(s,a,{k:j.k,q:1,side:'buy',type:'limit',price:6000},end);E.short(s,b,{k:j.k,q:1},end);
 s.mm+=s.users[b].cash;s.users[b].cash=0;
 let c=E.cutoff(s.month);E.applySnapshot(s,{end:c-300000,season:158,names},c-300000);E.settle(s,c);
 let h=s.history[0],r=h.results.find(x=>x.u===b),d=r.settlement;
 assert.equal(r.bankrupt,false);assert.equal(d.shortReleased,12200);assert.equal(d.shortDue,4500+Math.round(4500/Math.sqrt(2)));
 assert.equal(r.cash,12200-d.shortDue);assert.equal(h.rates[i.k],4500);assert.equal(h.settlementStocks.find(x=>x.id===i.k).price,4500);
 assert.equal(d.initialCash+d.longPaid+d.shortReleased-d.shortPaid-d.bankPaid-d.forfeited,r.cash);E.assertState(s);
});
test('archive API never falls back to current trades for a deleted test month',async()=>{
 let {s,a}=setup();E.tick(s,E.TEST_PURGE_AT);
 // A different month must never return the active season even if it has trades.
 const {handle}=await import('../src/api.js'),store={transact:fn=>fn(s)};
 let r=await handle(new Request('https://test.invalid/api/trades?month=2026-12'),{},store,{now:E.TEST_PURGE_AT});
 assert.deepEqual(await r.json(),{total:0,trades:[],names:{}});
 r=await handle(new Request('https://test.invalid/api/trades?month=2025-01'),{},store,{now:E.TEST_PURGE_AT});
 assert.deepEqual(await r.json(),{total:0,trades:[],names:{}});E.assertState(s);
});

test('three regions keep same-name listings, ownership, rank changes and IPOs separate',()=>{
 let {s,a,b,names}=setup(),na=names.slice(),eu=names.slice();
 [na[0],na[99]]=[na[99],na[0]];[eu[49],eu[99]]=[eu[99],eu[49]];na[1]='';
 E.applySnapshot(s,{region:'NA',end:t,season:158,names:na},t);
 E.applySnapshot(s,{region:'EU',end:t,season:158,names:eu},t);
 let ap=E.propose(s,a,'P100',t),us=E.propose(s,a,'P100',t,'NA'),e=E.propose(s,a,'P100',t,'EU');
 assert.equal(new Set([ap.k,us.k,e.k]).size,3);
 assert.deepEqual([ap.name,us.name,e.name],['P100','P100-NA','P100-EU']);
 assert.deepEqual([ap.rank,us.rank,e.rank],[100,1,50]);
 assert.throws(()=>E.propose(s,a,'',t,'NA'));
 for(let i of [ap,us,e])E.bid(s,a,{id:i.id,q:2,price:i.floor},t);
 let end=t+1800000;
 for(let [region,list] of [['AP',names],['NA',na],['EU',eu]])E.applySnapshot(s,{region,end,season:158,names:list},end);
 E.tick(s,end);assert.equal(s.users[a].hold[ap.k],2);assert.equal(s.users[a].hold[us.k],2);assert.equal(s.users[a].hold[e.k],2);
 [na[0],na[6]]=[na[6],na[0]];E.applySnapshot(s,{region:'NA',end:end+300000,season:158,names:na},end+300000);
 assert.deepEqual([s.stocks[ap.k].rank,s.stocks[us.k].rank,s.stocks[e.k].rank],[100,7,50]);
 let v=E.view(s,a,end+300000);assert.equal(v.candidates.filter(c=>c.name==='P100').length,3);
 assert.equal(v.markets.NA.source.end,end+300000);assert.equal(v.markets.AP.source.end,end);
 assert.equal(v.stocks.find(x=>x.id===us.k).region,'NA');E.assertState(s);
});
test('regional snapshot decoder preserves unnamed rank slots and rejects wrong region or partial-only feeds',()=>{
 const names=['','Rex','M'],end=new Date(t).toISOString(),d={format:1,region:'US',mode:'standard',sample:false,season:158,names,snapshots:[{end,total:3,ranks:[0,1,2],consistency:'boundary_checked_not_atomic'}]};
 let v=E.decodeSnapshot(d,'NA');assert.deepEqual(v.names,names);assert.equal(v.region,'NA');
 assert.throws(()=>E.decodeSnapshot(d,'EU'));assert.throws(()=>E.decodeSnapshot({...d,snapshots:[{...d.snapshots[0],consistency:'prefix_double_checked_not_atomic'}]},'NA'));
 let {s}=setup();E.applySnapshot(s,v,t);assert.equal(E.view(s,null,t).candidates.find(c=>c.region==='NA'&&c.name==='Rex').rank,2);
});
test('outage of one region does not cancel or stop other regions maker quotes',()=>{
 let {s,a,names}=setup();E.applySnapshot(s,{region:'EU',end:t,season:158,names},t);
 let ap=E.propose(s,a,'P100',t),eu=E.propose(s,a,'P100',t,'EU');E.admin(s,{action:'early-list',keys:[ap.k,eu.k]},t);
 let later=t+31*60000;E.applySnapshot(s,{region:'AP',end:later,season:158,names},later);E.setRegionError(s,'EU','offline');E.tick(s,later);
 assert.ok(s.orders.some(o=>o.u==='mm'&&o.k===ap.k));assert.equal(s.orders.some(o=>o.u==='mm'&&o.k===eu.k),false);
 assert.equal(E.view(s,null,later).markets.EU.error,'offline');assert.equal(E.view(s,null,later).markets.AP.fresh,true);E.assertState(s);
});
test('formal settlement requires final snapshots of all listed regions and archives distinct prices',()=>{
 let {s,a,names}=setup();let na=names.slice();[na[0],na[99]]=[na[99],na[0]];
 E.applySnapshot(s,{region:'NA',end:t,season:158,names:na},t);
 let ap=E.propose(s,a,'P100',t),us=E.propose(s,a,'P100',t,'NA');
 for(let i of [ap,us])E.bid(s,a,{id:i.id,q:10,price:i.floor},t);
 let end=t+1800000;E.applySnapshot(s,{end,season:158,names},end);E.applySnapshot(s,{region:'NA',end,season:158,names:na},end);E.tick(s,end);
 let c=E.cutoff(s.month);E.applySnapshot(s,{end:c-300000,season:158,names},c-300000);assert.throws(()=>E.settle(s,c),/NA/);assert.equal(s.settled,false);
 E.applySnapshot(s,{region:'NA',end:c-300000,season:158,names:na},c-300000);E.settle(s,c);
 let h=s.history[0];assert.equal(h.rates[ap.k],150);assert.equal(h.rates[us.k],4500);assert.equal(h.sources.NA.end,c-300000);assert.equal(h.settlementStocks.find(x=>x.id===us.k).region,'NA');E.assertState(s);
});
test('maker refreshes live book in one minute without creating funds',()=>{
 let {s,k,end}=listing(),issued=s.issued,prev=s.lastQuote;
 E.tick(s,end+59000);assert.equal(s.lastQuote,prev);
 E.tick(s,end+60000);assert.equal(s.lastQuote,end+60000);assert.equal(s.issued,issued);E.assertState(s);
});

test('test launch directly lists each eligible NA and EU top 100 once without money or fake trades',()=>{
 let {s,a,names}=setup();s.testTop100Enabled=true;
 for(let region of ['NA','EU'])E.applySnapshot(s,{region,end:t,season:158,names},t);
 let issued=s.issued,bank=s.bank,pool=s.pool,mm=s.mm;
 assert.equal(E.listTestRegionalTop100(s,t),200);assert.equal(Object.values(s.stocks).filter(x=>x.status==='live').length,200);
 assert.equal(s.trades.length,0);assert.equal(s.issued,issued);assert.equal(s.mm,mm);assert.equal(s.pool,pool);assert.equal(s.bank,bank);
 assert.ok(Object.values(s.stocks).every(x=>x.inventory===10000&&x.last===null));
 assert.equal(E.listTestRegionalTop100(s,t),0);assert.equal(Object.keys(s.stocks).length,200);E.assertState(s);
});
test('test-only direct listing never applies to official season, including enabled configuration',()=>{
 let ft=Date.parse('2027-01-02T12:00:00+08:00'),{s,a,b,names}=setupAt(ft);s.testTop100Enabled=true;
 E.applySnapshot(s,{region:'NA',end:ft,season:159,names},ft);E.applySnapshot(s,{region:'EU',end:ft,season:159,names},ft);
 assert.equal(E.listTestRegionalTop100(s,ft),0);assert.equal(Object.keys(s.stocks).length,0);
 let i=E.propose(s,a,'P100',ft,'NA');assert.equal(i.status,'pending');assert.equal(E.propose(s,b,'P100',ft,'NA').status,'open');E.assertState(s);
});
test('test direct listing skips unresolved same-name ranks and honors already submitted bids',()=>{
 let {s,a,names}=setup(),na=names.slice();na[1]='Rex';na[50]='Rex';E.applySnapshot(s,{region:'NA',end:t,season:158,names:na},t);
 let i=E.propose(s,a,'P100',t,'NA');E.bid(s,a,{id:i.id,price:i.floor,q:1},t);
 s.testTop100Enabled=true;assert.equal(E.listTestRegionalTop100(s,t),99);
 assert.equal(s.users[a].hold[i.k],1);assert.equal(s.trades.length,1);
 assert.equal(Object.values(s.stocks).filter(x=>x.rawName==='Rex').length,1);E.assertState(s);
});


test('staggered production rollover keeps old positions, freezes each region and settles once at NA close',()=>{
 const c=E.cutoff(E.TEST_MONTH),start=c-2*3600000;
 const s=E.fresh(start);E.prepareExchange(s,start);
 const u=E.addAccount(s,'staggered','hash',start);
 const names=['A','B','C'];
 for(const region of E.REGIONS) E.applySnapshot(s,{region,end:start,season:158,names},start);
 // Explicit listings without allocation, then a real purchase in the old AP ledger.
 const a=E.propose(s,u,'A',start,'AP');
 E.admin(s,{action:'early-list',k:a.k},start);
 E.advanceExchange(s,start);
 E.order(s,u,{k:a.k,side:'buy',type:'market',q:1},start);
 const cash=s.users[u].cash;
 E.applySnapshot(s,{region:'AP',end:c-60000,season:158,names},c-60000);
 E.advanceExchange(s,c);
 const old=s.trailing[E.TEST_MONTH];
 assert.equal(s.month,'2027-01');assert.equal(s.users[u].cash,1000000);assert.equal(old.users[u].cash,cash);
 assert.equal(old.users[u].hold[a.k],1);assert.equal(s.users[u].hold[a.k],undefined);
 assert.equal(E.marketOpen(old,'AP',c),false);assert.equal(E.marketOpen(old,'EU',c),true);
 assert.equal(E.marketOpen(s,'AP',c),true);assert.equal(E.marketOpen(s,'EU',c),false);
 assert.throws(()=>E.order(old,u,{k:a.k,side:'sell',type:'market',q:1},c));
 assert.equal(E.applySnapshot(old,{region:'AP',end:c+60000,season:159,names:['Z']},c+60000),false);
 E.applySnapshot(s,{region:'AP',end:c+60000,season:159,names:['Z']},c+60000);
 const eu=c+7*3600000,na=c+16*3600000;
 E.applySnapshot(old,{region:'EU',end:eu-60000,season:158,names},eu-60000);
 E.advanceExchange(s,eu);
 assert.equal(E.marketOpen(old,'EU',eu),false);assert.equal(E.marketOpen(s,'EU',eu),true);
 assert.equal(old.settled,false);
 E.applySnapshot(old,{region:'NA',end:na-60000,season:158,names},na-60000);
 E.advanceExchange(s,na);
 assert.equal(s.trailing[E.TEST_MONTH],undefined);assert.equal(s.history.length,1);
 assert.equal(s.history[0].month,E.TEST_MONTH);assert.ok(s.history[0].results.find(x=>x.u===u).cash>cash);
 assert.equal(s.users[u].cash,1000000);assert.equal(s.testPurgeAt,na+3600000);
 E.advanceExchange(s,na+3599999);assert.equal(s.history.length,1);
 E.advanceExchange(s,na+3600000);assert.equal(s.history.length,0);assert.equal(s.users[u].cash,1000000);E.assertState(s);
});

test('late final snapshot blocks only the previous ledger, and official history is retained',()=>{
 const c=E.cutoff('2027-01'),start=c-3600000,s=E.fresh(start);E.prepareExchange(s,start);
 const u=E.addAccount(s,'official','hash',start);
 E.advanceExchange(s,c);let old=s.trailing['2027-01'];
 E.advanceExchange(s,c+16*3600000);assert.ok(s.trailing['2027-01']);assert.equal(s.month,'2027-02');
 E.applySnapshot(old,{region:'AP',end:c-60000,season:159,names:['A']},c+16*3600000);
 E.advanceExchange(s,c+16*3600000+1000);
 assert.equal(s.trailing['2027-01'],undefined);assert.equal(s.history[0].month,'2027-01');
 E.advanceExchange(s,c+18*3600000);assert.equal(s.history.length,1);assert.equal(s.users[u].cash,1000000);E.assertState(s);
});

test('regional calendar uses Asia Taipei stated boundaries including month changes',()=>{
 const c=E.cutoff('2026-12');
 for(const [r,h] of [['AP',0],['EU',7],['NA',16]]){
  assert.equal(E.regionCutoff('2026-12',r),c+h*3600000);
  assert.equal(E.regionMonth(c+h*3600000-1,r),'2026-12');
  assert.equal(E.regionMonth(c+h*3600000,r),'2027-01');
 }
});

test('API selects ledger by market and routes all mutations by explicit season',async()=>{
 const {handle}=await import('../src/api.js');
 const c=E.cutoff(E.TEST_MONTH),start=c-7200000;
 let s=E.fresh(start),u=E.addAccount(s,'apitest','hash',start);
 const tok='abcd1234',hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(tok))),x=>x.toString(16).padStart(2,'0')).join('');
 s.accounts[u].sessions.push({hash,exp:c+86400000});
 const store={transact(fn){let draft=structuredClone(s),result=fn(draft);E.assertState(draft);s=draft;return result;}};
 const headers={Cookie:'session='+tok,'Content-Type':'application/json'};
 const req=(path,body,now=c+60000,internal=false)=>handle(new Request('https://test.invalid'+path,{method:body?'POST':'GET',headers,...(body?{body:JSON.stringify(body)}:{})}),{},store,{now,internal});
 const snapshot=(region,end,season,name)=>({format:1,region,mode:'standard',sample:false,season,names:[name],snapshots:[{end:new Date(end).toISOString(),total:1,ranks:[0],consistency:'boundary_checked_not_atomic'}]});
 await req('/internal/sync',{feeds:[{region:'AP',snapshot:snapshot('AP',c-60000,158,'OldAP')},{region:'EU',snapshot:snapshot('EU',c-60000,158,'OldEU')},{region:'NA',snapshot:snapshot('US',c-60000,158,'OldNA')}]},c-60000,true);
 await req('/internal/sync',{feeds:[{region:'AP',snapshot:snapshot('AP',c+60000,159,'NewAP')},{region:'NA',snapshot:snapshot('US',c+60000,158,'OldNA')}]},c+60000,true);
 let ap=await (await req('/api/state?region=AP')).json(),na=await (await req('/api/state?region=NA')).json();
 assert.equal(ap.month,'2027-01');assert.equal(na.month,'2026-12');
 assert.equal(ap.candidates.find(x=>x.region==='AP').name,'NewAP');assert.equal(na.candidates.find(x=>x.region==='AP').name,'OldAP');
 assert.equal(ap.seasons.byRegion.NA,'2026-12');assert.equal(ap.markets.NA.open,false);assert.equal(na.markets.NA.open,true);
 assert.equal(ap.users[0].cash,1000000);
 const listed=na.stocks.find(x=>x.region==='NA'&&x.status==='live');
 assert.ok(listed);
 let r=await req('/api/order',{season:'2026-12',k:listed.id,side:'buy',type:'market',q:1});assert.equal(r.status,200);
 assert.equal(s.users[u].cash,1000000);assert.equal(s.trailing['2026-12'].users[u].hold[listed.id],1);
 r=await req('/api/order',{season:'2027-01',k:listed.id,side:'buy',type:'market',q:1});assert.equal(r.status,400);
});


test('new IPO floor uses rank only weakly and no-demand reference is not a fake trade',()=>{
 const {s,a,names}=setup();const i=E.propose(s,a,'P1',t);
 assert.equal(i.floor,100);assert.equal(E.ipoFloor(100),10);assert.equal(i.pricing,E.IPO_PRICING);
 let v=E.view(s,a,t).ipos.find(x=>x.id===i.id);assert.equal(v.indicativePrice,100);assert.equal(v.indicativeAllocated,0);assert.equal(v.bidderCount,0);
 const end=t+1800000;E.applySnapshot(s,{end,season:158,names},end);E.tick(s,end);
 assert.equal(i.price,100);assert.equal(s.stocks[i.k].last,null);assert.equal(s.trades.length,0);
 assert.equal(s.stocks[i.k].anchor,100/E.ref(1));E.assertState(s);
});
test('IPO price follows real demand, small extreme bid and low bid do not distort indicative price',()=>{
 const {s,a,b,names}=setup();const i=E.propose(s,a,'P1',t);
 E.bid(s,a,{id:i.id,price:900000,q:1},t);assert.equal(E.ipoAuction(s,i).price,100);
 E.bid(s,b,{id:i.id,price:1000,q:500},t);
 let price=E.ipoAuction(s,i).price;assert.equal(price,109);
 const c=E.addAccount(s,'charlie','hash',t);
 E.bid(s,c,{id:i.id,price:100,q:100},t);
 const prev=E.view(s,a,t).ipos.find(x=>x.id===i.id);
 assert.equal(prev.indicativePrice,price);assert.equal(prev.demand,601);assert.equal(prev.indicativeAllocated,501);
 assert.equal(prev.bidderCount,3);assert.equal(prev.bids,undefined);assert.equal(prev.myBid.u,a);
 let cash=s.users[b].cash,end=t+1800000;E.applySnapshot(s,{end,season:158,names},end);E.tick(s,end);
 assert.equal(i.price,price);assert.equal(s.users[b].cash,cash-500*price);assert.equal(s.users[c].hold[i.k],undefined);
 assert.equal(s.stocks[i.k].last,price);assert.equal(s.stocks[i.k].inventory,9499);E.assertState(s);
});
test('full IPO uses funded marginal bid, price improves monotonically as demand increases and cancellation removes demand',()=>{
 const {s,a,b,names}=setup();const i=E.propose(s,a,'P1',t);
 E.bid(s,a,{id:i.id,price:200,q:2500},t);assert.equal(E.ipoAuction(s,i).price,125);
 E.bid(s,b,{id:i.id,price:200,q:2500},t);assert.equal(E.ipoAuction(s,i).price,200);
 E.bid(s,b,{id:i.id,q:0},t);assert.equal(E.ipoAuction(s,i).price,125);
 E.bid(s,b,{id:i.id,price:200,q:3000},t);
 assert.equal(E.ipoAuction(s,i).price,200);assert.equal(E.ipoAuction(s,i).allocated,5000);
 let end=t+1800000;E.applySnapshot(s,{end,season:158,names},end);E.tick(s,end);
 assert.equal(i.price,200);assert.equal(s.users[a].hold[i.k]+s.users[b].hold[i.k],5000);E.assertState(s);
});

test('finite maker lending cap blocks recycled shares, reserves pending orders and releases on cover',()=>{
  const {s,a,b,k,end}=listing(), x=s.stocks[k];
  const cap=E.makerBorrowLimit(x);
  assert.equal(cap,5000);
  s.orders=[];
  E.order(s,a,{k,side:'buy',type:'limit',q:cap,price:50},end);
  assert.equal(E.short(s,b,{k,q:cap,type:'market'},end),cap);
  assert.equal(s.stocks[k].loaned,cap);
  assert.equal(E.makerBorrowFree(s,k),0);
  assert.throws(()=>E.short(s,b,{k,q:1,type:'limit',price:60},end),/額度不足/);
  E.assertState(s);
  E.order(s,a,{k,side:'sell',type:'limit',q:100,price:50},end);
  assert.equal(E.cover(s,b,k,100,end),100);
  assert.equal(E.makerBorrowFree(s,k),100);
  E.short(s,b,{k,q:100,type:'limit',price:500},end);
  assert.equal(E.makerBorrowFree(s,k),0);
  const o=s.orders.find(o=>o.kind==='short');
  E.revoke(s,b,o.id);
  assert.equal(E.makerBorrowFree(s,k),100);
  E.assertState(s);
});

test('existing over-cap short is grandfathered and remains coverable',()=>{
  const {s,a,b,k,end}=listing();
  // Simulate a pre-cap position with valid share/cash accounting.
  delete s.borrowCapVersion;
  const x=s.stocks[k]; x.loaned=5660;
  s.users[b].short[k]={q:5660,entry:50,collateral:283000,proceeds:283000,forced:false};
  s.users[b].cash-=566000;
  E.migrateExchange(s,end);
  E.assertState(s);
  assert.equal(s.users[b].short[k].q,5660);
  assert.equal(E.makerBorrowFree(s,k),0);
  s.orders=[];
  E.order(s,a,{k,side:'sell',type:'limit',q:100,price:50},end);
  assert.equal(E.cover(s,b,k,100,end),100);
  assert.equal(s.users[b].short[k].q,5560);
  E.assertState(s);
});

test('intraday delivery is unlimited, converted by willing real lenders at midnight and returned on cover',()=>{
 const {s,a,b,k,end}=listing();s.orders=[];
 E.order(s,a,{k,side:'buy',type:'limit',q:5000,price:50},end);
 assert.equal(E.short(s,b,{k,q:5000},end),5000);
 E.offerStock(s,a,k,500,end);
 E.order(s,a,{k,side:'buy',type:'limit',q:500,price:50},end);
 assert.equal(E.short(s,b,{k,q:500,intraday:true},end),500);
 assert.equal(s.stocks[k].naked,500);assert.equal(s.users[b].short[k].naked,500);
 E.assertState(s);
 const next=E.dayStart(end)+E.DAY;
 E.processStockLoans(s,next);
 assert.equal(s.users[b].short[k].naked,undefined);
 assert.equal(s.users[b].short[k].lenders[a],500);
 assert.equal(s.users[a].lent[k],500);
 assert.equal(s.stocks[k].playerLoaned,500);
 assert.equal(E.makerBorrowFree(s,k),0);
 E.assertState(s);
 E.order(s,a,{k,side:'sell',type:'limit',q:500,price:50},next);
 assert.equal(E.cover(s,b,k,500,next),500);
 assert.equal(s.users[a].lent[k],undefined);
 assert.equal(s.stocks[k].playerLoaned,0);
 E.assertState(s);
});
test('uncovered intraday default does not delete buyer shares or mint cash',()=>{
 const {s,a,b,k,end}=listing();s.orders=[];
 E.order(s,a,{k,side:'buy',type:'limit',q:5000,price:50},end);
 E.short(s,b,{k,q:5000},end);
 E.order(s,a,{k,side:'buy',type:'limit',q:500,price:50},end);
 E.short(s,b,{k,q:500,intraday:true},end);
 const before=s.users[a].hold[k],issued=s.issued;
 E.processStockLoans(s,E.dayStart(end)+E.DAY);
 assert.equal(s.users[b].bankrupt,true);
 assert.equal(s.users[b].deliveryDefaults,1);assert.equal(s.accounts[b].deliveryDefaults,1);
 E.processStockLoans(s,E.dayStart(end)+E.DAY+1000);assert.equal(s.accounts[b].deliveryDefaults,1);
 assert.equal(s.users[a].hold[k],before);
 assert.equal(s.issued,issued);E.assertState(s);
});
test('intraday limit reservations expire before next day and no temporary shares are created by resting orders',()=>{
 const {s,a,b,k,end}=listing();s.orders=[];
 E.order(s,a,{k,side:'buy',type:'limit',q:5000,price:50},end);
 E.short(s,b,{k,q:5000},end);
 assert.equal(E.short(s,b,{k,q:100,price:500,type:'limit',intraday:true},end),0);
 assert.equal(E.intradayFree(s,k),Infinity);
 E.processStockLoans(s,E.dayStart(end)+E.DAY);
 assert.equal(E.intradayFree(s,k),Infinity);
 assert.equal(s.stocks[k].naked,undefined);E.assertState(s);
});
test('settlement lender claims and cash accounting retain total issue',()=>{
 const {s,a,b,k,end,names}=listing();s.orders=[];
 E.order(s,a,{k,side:'buy',type:'limit',q:5000,price:50},end);
 E.short(s,b,{k,q:5000},end);
 E.offerStock(s,a,k,500,end);
 E.order(s,a,{k,side:'buy',type:'limit',q:500,price:50},end);
 E.short(s,b,{k,q:500,intraday:true},end);
 E.processStockLoans(s,E.dayStart(end)+E.DAY);
 assert.equal(s.users[a].lent[k],500);
 const issued=s.issued,c=E.cutoff(s.month);
 E.applySnapshot(s,{end:c-300000,season:158,names},c-300000);
 E.settle(s,c);const history=s.history.at(-1);
 assert.ok(history.results.find(v=>v.u===a).settlement.lentPaid>0);
 assert.equal(s.issued,issued);E.assertState(s);
});

test('naked intraday demand exceeds the old 5000 share cap; manual real loan only uses opted-in shares',()=>{
 const {s,a,b,k,end}=listing();s.orders=[];
 E.order(s,a,{k,side:'buy',type:'limit',q:5000,price:50},end);
 assert.equal(E.short(s,b,{k,q:5000},end),5000);
 E.order(s,a,{k,side:'buy',type:'limit',q:6000,price:50},end);
 assert.equal(E.short(s,b,{k,q:6000,intraday:true},end),6000);
 assert.equal(s.stocks[k].naked,6000);
 assert.equal(E.view(s,b,end).stocks.find(x=>x.id===k).intradayUnlimited,true);
 E.offerStock(s,a,k,2000,end);
 assert.equal(E.playerLoanAvailable(s,k),2000);
 E.borrowStockNow(s,b,k,end);
 assert.equal(s.users[b].short[k].naked,4000);
 assert.equal(s.users[a].lent[k],2000);
 assert.equal(E.makerBorrowFree(s,k),0);
 E.assertState(s);
});
test('delivery default stays on account even when midnight forced cover succeeds',()=>{
 const {s,a,b,k,end}=listing();s.orders=[];
 E.order(s,a,{k,side:'buy',type:'limit',q:5000,price:50},end);
 E.short(s,b,{k,q:5000},end);
 E.order(s,a,{k,side:'buy',type:'limit',q:500,price:50},end);
 E.short(s,b,{k,q:500,intraday:true},end);
 E.order(s,a,{k,side:'sell',type:'limit',q:500,price:50},end);
 const next=E.dayStart(end)+E.DAY;
 E.processStockLoans(s,next);
 assert.equal(s.users[b].bankrupt,false);
 assert.equal(s.users[b].short[k].naked,undefined);
 assert.equal(s.accounts[b].deliveryDefaults,1);
 E.processStockLoans(s,next+1000);
 assert.equal(s.accounts[b].deliveryDefaults,1);
 assert.equal(E.view(s,b,next).users.find(x=>x.id===b).lifetimeDeliveryDefaults,1);
 E.assertState(s);
});

test('independent risk reference responds to actual player volume even with unchanged maker inventory',()=>{
 const {s,a,b,k,end}=listing();s.orders=[];
 const c=E.addAccount(s,'charlie','hash',end);
 // Acquire shares with a normal maker sale before testing player-to-player.
 // Direct ordinary transfer from the maker at a real quoted price.
 E.route(s,{id:E.id(s),u:'mm',k,side:'sell',q:1000,price:100,t:end},end);
 E.order(s,a,{k,side:'buy',type:'market',q:1000},end);
 const mark=E.mark(s,k,end),base=E.riskReference(s,k,end),inventory=s.stocks[k].inventory;
 E.order(s,a,{k,side:'sell',type:'limit',q:1,price:10000},end);
 E.order(s,b,{k,side:'buy',type:'market',q:1},end);
 const tiny=E.riskReference(s,k,end);
 assert.ok(tiny<base*1.1);
 E.order(s,a,{k,side:'sell',type:'limit',q:400,price:1000},end);
 E.order(s,c,{k,side:'buy',type:'market',q:400},end);
 assert.equal(E.mark(s,k,end),mark);assert.equal(s.stocks[k].inventory,inventory);
 assert.ok(E.riskReference(s,k,end)>base*3);
 assert.equal(E.view(s,c,end).stocks.find(x=>x.id===k).riskReference,E.riskReference(s,k,end));
 E.assertState(s);
});
test('normal self trades conserve cash, shares, acquisition basis and realized pnl while changing risk price',()=>{
 const {s,a,k,end}=listing();s.orders=[];
 const oldCash=s.users[a].cash,oldShares=s.users[a].hold[k],oldBasis=s.users[a].basis[k],ref=E.riskReference(s,k,end);
 E.order(s,a,{k,side:'sell',type:'limit',q:100,price:1000},end);
 assert.equal(E.order(s,a,{k,side:'buy',type:'market',q:100},end),100);
 assert.equal(s.users[a].cash,oldCash);assert.equal(s.users[a].hold[k],oldShares);assert.equal(s.users[a].basis[k],oldBasis);
 assert.equal(s.trades.at(-1).kind,'self');assert.equal(s.trades.at(-1).sellerPnl,0);assert.equal(s.stocks[k].last,1000);
 assert.ok(E.riskReference(s,k,end)>ref);
 E.assertState(s);
});
test('self finance, short and cover do not match own quotes',()=>{
 const {s,a,k,end}=listing();s.orders=[];
 E.order(s,a,{k,side:'sell',type:'limit',q:10,price:100},end);
 assert.equal(E.financeBuy(s,a,{k,q:10,type:'market'},end),0);
 E.order(s,a,{k,side:'buy',type:'limit',q:10,price:90},end);
 assert.equal(E.short(s,a,{k,q:10},end),0);
 E.assertState(s);
});
test('risk initialization uses existing recent trades once, without minting or creating trades',()=>{
 const {s,a,b,k,end}=listing();s.orders=[];
 E.order(s,a,{k,side:'sell',type:'limit',q:100,price:1000},end);
 E.order(s,b,{k,side:'buy',type:'market',q:100},end);
 delete s.riskPriceVersion;delete s.stocks[k].riskTradePrice;
 const issued=s.issued,count=s.trades.length,base=E.mark(s,k,end);
 E.initializeRiskPrices(s,end);const risk=E.riskReference(s,k,end);
 assert.ok(risk>base);E.initializeRiskPrices(s,end+1000);
 assert.equal(E.riskReference(s,k,end+1000),risk);
 assert.equal(s.issued,issued);assert.equal(s.trades.length,count);E.assertState(s);
});
test('sustained actual trading can trigger and execute a short cover without changing maker inventory',()=>{
 const {s,a,b,k,end}=listing();s.orders=[];
 const c=E.addAccount(s,'charlie','hash',end);
 E.route(s,{id:E.id(s),u:'mm',k,side:'sell',q:1000,price:100,t:end},end);
 E.order(s,a,{k,side:'buy',type:'market',q:1000},end);
 E.order(s,a,{k,side:'buy',type:'limit',q:10,price:100},end);
 assert.equal(E.short(s,b,{k,q:10,type:'market'},end),10);
 const makerMark=E.mark(s,k,end);
 E.order(s,a,{k,side:'sell',type:'limit',q:800,price:500},end);
 E.order(s,c,{k,side:'buy',type:'market',q:800},end);
 assert.equal(E.mark(s,k,end),makerMark);
 assert.ok(E.riskReference(s,k,end)>175);
 E.order(s,a,{k,side:'sell',type:'limit',q:10,price:500},end);
 E.risk(s,end);
 assert.equal(s.users[b].short[k],undefined);
 assert.equal(s.trades.at(-1).kind,'cover');
 E.assertState(s);
});

test('bankrupt short uses entire escrow for real sell orders rather than cheaper maker asks',()=>{
 const {s,a,b,k,end}=listing();s.orders=[];
 E.order(s,a,{k,side:'buy',type:'limit',q:100,price:100},end);
 E.short(s,b,{k,q:100},end);
 // Remove available cash so only the short estate can pay.
 E.transfer(s,b,'mm',s.users[b].cash);
 E.route(s,{id:E.id(s),u:'mm',k,side:'sell',q:100,price:200,t:end},end);
 E.order(s,a,{k,side:'sell',type:'limit',q:100,price:1000},end);
 const cash=s.users[a].cash,issued=s.issued;
 assert.equal(E.cover(s,b,k,100,end,true),0);
 E.bankrupt(s,b,end);
 assert.equal(s.users[a].cash,cash+20000);
 assert.equal(s.trades.at(-1).seller,a);assert.equal(s.trades.at(-1).q,20);
 assert.equal(s.users[b].bankrupt,true);assert.equal(s.issued,issued);
 E.assertState(s);
});
test('forced cover skips maker even when its ask is cheaper than real player ask',()=>{
 const {s,a,b,k,end}=listing();s.orders=[];
 E.order(s,a,{k,side:'buy',type:'limit',q:10,price:100},end);
 E.short(s,b,{k,q:10},end);
 E.route(s,{id:E.id(s),u:'mm',k,side:'sell',q:100,price:200,t:end},end);
 E.order(s,a,{k,side:'sell',type:'limit',q:10,price:500},end);
 assert.equal(E.cover(s,b,k,10,end,true),10);
 assert.equal(s.trades.at(-1).seller,a);assert.equal(s.trades.at(-1).price,500);
 E.assertState(s);
});
test('historical incident correction only settles the unchanged resting order once with conserved funds',()=>{
 const {s,a,b,k}=listing();s.orders=[];s.month='2027-01';
 s.accounts[a].name='TIZS';s.accounts[b].name='LastHopelolz';s.stocks[k].name='Nagitololz';
 const at=Date.parse('2027-01-01T18:28:21+08:00');
 E.move(s,'mm',k,-900);E.move(s,a,k,900);
 const o={id:E.id(s),u:a,k,side:'sell',q:917,price:2000,t:at-1000};s.orders.push(o);
 s.trades.push({id:E.id(s),k,buyer:'mm',seller:b,q:5660,price:90,t:at-60000,kind:'short'});
 s.trades.push({id:E.id(s),k,buyer:b,seller:a,q:83,price:2000,t:at,kind:'cover',buyerPnl:83*90-83*2000,sellOrder:o.id});
 E.audit(s,'借券違約',{u:b,k,shares:5577},at);E.audit(s,'破產',{u:b},at);
 const cash=s.users[a].cash,issued=s.issued,price=s.stocks[k].last;
 const wrong=structuredClone(s);wrong.orders[0].amendedAt=at+1;assert.equal(E.repairJanuaryLiquidation(wrong,at+10000),0);
 assert.equal(E.repairJanuaryLiquidation(s,at+10000),501);
 assert.equal(s.users[a].cash,cash+1002000);assert.equal(s.orders[0].q,416);
 assert.equal(s.stocks[k].last,price);assert.equal(s.issued,issued);
 assert.equal(E.repairJanuaryLiquidation(s,at+20000),0);E.assertState(s);
});

function officialBandFixture(){
 const time=Date.parse('2027-01-10T12:00:00+08:00'),s=E.fresh(time);E.prepareExchange(s,time);
 const a=E.addAccount(s,'range_alice','hash',time),b=E.addAccount(s,'range_bob','hash',time),k='stock';
 s.stocks[k]={id:k,name:'P1',rank:1,status:'live',inventory:10000,initialInventory:10000,supply:10000,loaned:0,volume:0,anchor:1/30,last:100,listPrice:100};
 E.move(s,'mm',k,-1000);E.move(s,a,k,1000);
 E.ensureBand(s,s.stocks[k],time);return {s,a,b,k,time};
}
test('daily range bounds all actual trades, maker quotes, and risk while retaining out-of-band orders',()=>{
 const {s,a,b,k,time}=officialBandFixture();const x=s.stocks[k];
 assert.deepEqual(E.dailyBand(s,x,time),{day:E.dayStart(time),base:100,lower:90,upper:110});
 E.order(s,a,{k,side:'sell',type:'limit',q:10,price:1000},time);
 assert.equal(E.order(s,b,{k,side:'buy',type:'market',q:10},time),0);
 E.order(s,a,{k,side:'sell',type:'limit',q:10,price:110},time);
 assert.equal(E.order(s,a,{k,side:'buy',type:'market',q:10},time),10);
 assert.equal(x.last,110);assert.equal(s.trades.at(-1).kind,'self');
 x.riskTradePrice=10000;assert.equal(E.riskReference(s,k,time),110);
 assert.ok(s.orders.some(o=>o.price===1000));
 const tomorrow=E.dayStart(time)+E.DAY;
 assert.equal(E.ensureBand(s,x,tomorrow).upper,121);
 assert.equal(E.dailyBand(s,x,E.marketCutoff(s,'AP')-24*E.HOUR),null);
 E.assertState(s);
});
test('short risk waits ten minutes, clears if margin cures it, and only then forcibly covers',()=>{
 const {s,a,b,k,time}=officialBandFixture();
 E.order(s,a,{k,side:'buy',type:'limit',q:100,price:100},time);
 E.short(s,b,{k,q:100},time);
 // Previous day a 50-cost short; create the equal proceeds/collateral accounting
 // for a position crossing its trigger at today's higher band.
 const z=s.users[b].short[k];
 E.releaseShort(s,z,b,5000,5000);z.entry=50;
 E.order(s,a,{k,side:'sell',type:'limit',q:100,price:100},time);
 s.stocks[k].riskTradePrice=110;E.risk(s,time);
 assert.equal(z.riskDeadline,time+10*60000);assert.equal(z.forced,false);
 E.risk(s,time+9*60000);assert.ok(s.users[b].short[k]);
 E.margin(s,b,k,10000);E.risk(s,time+9*60000);assert.equal(z.riskDeadline,undefined);
 E.releaseShort(s,z,b,10000,0);E.risk(s,time+10*60000);
 const deadline=z.riskDeadline;assert.equal(deadline,time+20*60000);
 E.risk(s,deadline);assert.equal(s.users[b].short[k],undefined);assert.equal(s.trades.at(-1).seller,a);
 E.assertState(s);
});
