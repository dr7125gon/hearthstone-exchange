export const MILLION=1000000, STEP=300000, HOUR=3600000, TEST_MONTH='2026-12', SETTLEMENT_CAP=1500;
export const month=t=>new Date(t+8*HOUR).toISOString().slice(0,7);
export const taipeiDay=t=>new Date(t+8*HOUR).toISOString().slice(0,10);
export const dayStart=t=>Math.floor((t+8*HOUR)/(24*HOUR))*24*HOUR-8*HOUR;
export const cutoff=m=>Date.parse(m+'-01T00:00:00+08:00')+new Date(Date.UTC(+m.slice(0,4),+m.slice(5),0)).getUTCDate()*24*HOUR;
export const REGION_OFFSET={AP:0,EU:7*HOUR,NA:16*HOUR};
export const regionMonth=(t,r='AP')=>month(t-REGION_OFFSET[r]);
export const regionCutoff=(m,r='AP')=>cutoff(m)+REGION_OFFSET[r];
export const seasonEnd=s=>cutoff(s.month)+(s.staggered?REGION_OFFSET.NA:0);
export const marketCutoff=(s,r)=>s.staggered?regionCutoff(s.month,r):cutoff(s.month);
export const marketOpen=(s,r,t)=>!s.settled&&t<marketCutoff(s,r)&&(!s.staggered||regionMonth(t,r)===s.month);
const snapshotMonth=(s,t,r)=>s.staggered?regionMonth(t,r):month(t);
export const weight=r=>r>0?(r<=50?3:1)/Math.sqrt(r):0;
export const ref=r=>Math.max(1,Math.round(1000*weight(r)));
export const IPO_SHARES=5000;
export const ipoFloor=r=>Math.max(10,Math.min(100,Math.round(ref(r)*.10)));
export const IPO_PRICING='heat-v1';
export class RuleError extends Error {}
export const fail=(ok,msg)=>{if(!ok)throw new RuleError(msg)};
const invariant=(ok,msg)=>{if(!ok)throw Error(msg)};
const int=(v,min=1,max=1e10)=>{v=Number(v);fail(Number.isSafeInteger(v)&&v>=min&&v<=max,'數值不合法');return v};
const sum=a=>a.reduce((x,y)=>x+y,0);
const values=o=>Object.values(o);
const id=s=>String(++s.seq);
const owns=(o,k)=>Object.hasOwn(o,k);
export const REGIONS=['AP','NA','EU'];
export function regionCode(r='AP'){r=String(r||'AP').toUpperCase();if(r==='US')r='NA';fail(REGIONS.includes(r),'無效市場');return r;}
const stockRegion=x=>x?.region||'AP';
const rawStockName=x=>x.rawName??x.name;
const displayStockName=(name,r)=>r==='AP'?name:name+'-'+r;
function marketState(s,r='AP',create=false){r=regionCode(r);if(r==='AP')return s;if(create){s.regional??={};return s.regional[r]??={source:null,sourceError:'等待該區快照',candidates:[]};}return s.regional?.[r]||{source:null,sourceError:'等待該區快照',candidates:[]};}
const regionFresh=(s,r,t)=>{let source=marketState(s,r).source;let asOf=s.staggered?Math.min(t,marketCutoff(s,r)):t;return !!source&&asOf-source.end<=30*60000&&snapshotMonth(s,source.end,r)===s.month;};
export const regionSource=(s,r)=>marketState(s,r).source;
export function setRegionError(s,r,message){marketState(s,r,true).sourceError=String(message||'資料同步失敗').slice(0,250);}
export function fresh(t=Date.now()){return {version:1,month:month(t),seq:0,accounts:{},users:{},stocks:{},candidates:[],orders:[],ipos:[],trades:[],conditions:[],history:[],audit:[],mm:0,pool:0,bank:0,bankVersion:1,bankLoss:0,issued:0,paused:false,source:null,sourceError:'尚無快照',settled:false,settings:{spread:.012,depth:5,lot:120,sensitivity:2,levelSpacing:.014},quotePolicyVersion:1,backstopVersion:1,activeMakerVersion:1,lastQuote:0};}
export function audit(s,action,details,t){s.audit.push({t,action,details});}
function credit(s,u){s.users[u]={cash:MILLION,hold:{},basis:{},short:{},bankrupt:false,creditLoan:null,financeLoans:{},bankruptcies:0,rescueFunding:0,marginCall:null};s.mm+=MILLION;s.pool+=MILLION;s.bank+=MILLION;s.issued+=4*MILLION;}
export function addAccount(s,name,hash,t){name=String(name).trim();fail(/^[\p{L}\p{N}_-]{2,24}$/u.test(name),'帳號限 2–24 字（文字、數字、底線、連字號）');fail(!values(s.accounts).some(a=>a.name.toLowerCase()===name.toLowerCase()),'帳號已存在');fail(!s.settled&&t<seasonEnd(s),'市場已休市');const u=id(s);s.accounts[u]={name,hash,sessions:[],bankruptcies:0};credit(s,u);s.users[u].daily={date:new Date(t+8*HOUR).toISOString().slice(0,10),base:MILLION,baseTime:t,last:MILLION,lastTime:t,history:[]};audit(s,'註冊',{u,issued:4*MILLION},t);return u}
const p=(s,u)=>{const x=owns(s.users,u)&&s.users[u];fail(x&&!x.bankrupt,'帳戶無交易資格');return x};
const get=(s,k)=>{const x=owns(s.stocks,k)&&s.stocks[k];fail(x,'股票不存在');return x};
const hold=(s,u,k)=>u==='mm'?get(s,k).inventory:(s.users[u]?.hold[k]||0);
function move(s,u,k,q){if(u==='mm')get(s,k).inventory+=q;else{s.users[u].hold[k]=(s.users[u].hold[k]||0)+q;if(!s.users[u].hold[k])delete s.users[u].hold[k];}}
const cash=(s,u)=>u==='mm'?s.mm:s.users[u].cash;
function money(s,u,n){if(u==='mm')s.mm+=n;else s.users[u].cash+=n;}
const active=s=>s.orders.filter(o=>o.q>0);
const reserve=o=>o.kind==='cover'?Math.max(0,o.q*o.price-o.c-o.p):o.side==='buy'||o.kind==='short'?o.q*o.price:0;
const lockedCash=(s,u)=>sum(active(s).filter(o=>o.u===u).map(reserve))+sum(s.ipos.filter(i=>i.status==='open').flatMap(i=>i.bids.filter(b=>b.u===u).map(b=>b.q*b.price)));
const lockedShares=(s,u,k)=>sum(active(s).filter(o=>o.u===u&&o.k===k&&o.side==='sell'&&o.kind!=='short').map(o=>o.q));
const borrowReserved=(s,k)=>sum(active(s).filter(o=>o.k===k&&o.kind==='short').map(o=>o.q));
const coverOrders=(s,u,k)=>active(s).filter(o=>o.u===u&&o.k===k&&o.kind==='cover');
export const available=(s,u)=>cash(s,u)-lockedCash(s,u);
export const convergence=(s,t,r="AP")=>Math.max(0,Math.min(1,1-(marketCutoff(s,r)-t)/(24*HOUR)));
export function mark(s,k,t=Date.now()){const x=get(s,k);const base=ref(x.rank||2001)*x.anchor*Math.exp(s.settings.sensitivity*(x.initialInventory-x.inventory-x.loaned)/x.supply);const blend=convergence(s,t,stockRegion(x));const target=blend&&x.status==='live'&&!x.absent&&!x.ambiguous?expected(s,k):null;return Math.max(1,Math.round(target===null?base:base*(1-blend)+target*blend))}
function eligible(s,t){fail(!s.paused&&!s.settled&&t<seasonEnd(s),'市場休市');}
function tradable(s,k,t){eligible(s,t);const x=get(s,k);fail(marketOpen(s,stockRegion(x),t),'該區已休市或尚未開市');fail(x.status==='live'&&!x.ambiguous&&!x.halt,'股票暫停交易');return x}
function book(s,k,side){return active(s).filter(o=>o.k===k&&o.side===side).sort((a,b)=>(side==='buy'?b.price-a.price:a.price-b.price)||Number(a.id)-Number(b.id))}
function cancel(s,selector){s.orders=s.orders.filter(o=>!selector(o));}
function execute(s,k,buyer,seller,q,price,t,kind='trade'){fail(q>0&&cash(s,buyer)>=q*price&&hold(s,seller,k)>=q,'資金或股票不足');money(s,buyer,-q*price);money(s,seller,q*price);let oldHold=hold(s,buyer,k);if(buyer!=='mm'){let a=s.users[buyer];a.basis??={};a.basis[k]=((a.basis[k]||0)*oldHold+q*price)/(oldHold+q);}move(s,seller,k,-q);if(seller!=='mm'&&!hold(s,seller,k))delete s.users[seller].basis?.[k];move(s,buyer,k,q);let x=get(s,k);x.last=price;x.volume+=q;s.trades.push({id:id(s),k,buyer,seller,q,price,t,kind,buyerPnl:null,sellerPnl:null});}
// Cover orders allocate a fixed portion of existing position collateral and short proceeds.
// Adding to a short does not change the funding of already resting cover orders.
function portion(o,q){return {c:q===o.q?o.c:Math.floor(o.c*q/o.q),p:q===o.q?o.p:Math.floor(o.p*q/o.q)}}
function sliced(o,q){let n={...o,q:o.q-q};if(o.kind==='cover'){let f=portion(o,q);n.c-=f.c;n.p-=f.p;}return n}
function canFill(s,o,q,price,resting){
 let released=resting?reserve(o)-reserve(sliced(o,q)):0;
 if(o.kind==='short')return available(s,o.u)+released>=q*price&&get(s,o.k).inventory-lockedShares(s,'mm',o.k)-borrowReserved(s,o.k)+(resting?q:0)>=q;
 if(o.kind==='cover'){let f=portion(o,q);return available(s,o.u)+released+f.c+f.p>=q*price;}
 if(o.side==='buy')return available(s,o.u)+released>=q*price;
 return hold(s,o.u,o.k)-lockedShares(s,o.u,o.k)+(resting?q:0)-(o.u==='mm'?borrowReserved(s,o.k):0)>=q;
}
function fillOrder(s,buyer,seller,q,price,t){
 let k=buyer.k,x=get(s,k),cost=q*price,buyerPnl=null,sellerPnl=null;
 // A short seller borrows existing maker shares and deposits matching cash.
 if(seller.kind==='short'){
  move(s,'mm',k,-q);x.loaned+=q;money(s,seller.u,-cost);
  let a=s.users[seller.u],z=a.short[k]??={q:0,entry:0,collateral:0,proceeds:0,forced:false};
  z.entry=(z.entry*z.q+cost)/(z.q+q);z.q+=q;z.collateral+=cost;z.proceeds+=cost;
 }else{
  if(seller.u!=='mm'&&Number.isFinite(s.users[seller.u].basis?.[k]))sellerPnl=cost-q*s.users[seller.u].basis[k];
  money(s,seller.u,cost);move(s,seller.u,k,-q);
  if(seller.u!=='mm'){if(!hold(s,seller.u,k))delete s.users[seller.u].basis?.[k];repayOnSale(s,seller.u,k,cost,t);}
 }
 // A cover buyer returns the purchased shares directly to maker inventory.
 if(buyer.kind==='cover'){
  let a=s.users[buyer.u],z=a.short[k],f=portion(buyer,q);
  buyerPnl=f.p-cost;z.q-=q;z.collateral-=f.c;z.proceeds-=f.p;
  money(s,buyer.u,f.c+f.p-cost);move(s,'mm',k,q);x.loaned-=q;
  if(!z.q){buyerPnl+=z.proceeds;money(s,buyer.u,z.collateral+z.proceeds);delete a.short[k];}else z.entry=z.proceeds/z.q;
 }else{
  money(s,buyer.u,-cost);let old=hold(s,buyer.u,k);
  if(buyer.u!=='mm'){let a=s.users[buyer.u];a.basis??={};a.basis[k]=((a.basis[k]||0)*old+cost)/(old+q);}
  move(s,buyer.u,k,q);
 }
 x.last=price;x.volume+=q;s.trades.push({id:id(s),k,buyer:buyer.u,seller:seller.u,q,price,t,buyOrder:buyer.id,sellOrder:seller.id,buyerPnl,sellerPnl,kind:buyer.kind==='cover'?(seller.kind==='short'?'short/cover':'cover'):seller.kind==='short'?'short':'trade'});
}
function route(s,o,t,market=false,ioc=false){
 const initial=o.q;let filled=0;
 for(const a of book(s,o.k,o.side==='buy'?'sell':'buy')){
  if(a.u===o.u)continue;
  if(!market&&(o.side==='buy'?a.price>o.price:a.price<o.price))break;
  let lo=0,hi=Math.min(o.q,a.q);
  while(lo<hi){let q=Math.ceil((lo+hi)/2);if(canFill(s,o,q,a.price,false)&&canFill(s,a,q,a.price,true))lo=q;else hi=q-1;}
  if(!lo)continue;
  fillOrder(s,o.side==='buy'?o:a,o.side==='sell'?o:a,lo,a.price,t);
  Object.assign(a,sliced(a,lo));Object.assign(o,sliced(o,lo));filled+=lo;
  if(!o.q)break;
 }
 s.orders=s.orders.filter(a=>a.q>0);
 if(!market&&!ioc&&o.q){
  // Price improvement on short sales can consume extra margin. Only rest the affordable remainder.
  if(o.kind==='short')o.q=Math.min(o.q,Math.floor(available(s,o.u)/o.price),get(s,o.k).inventory-lockedShares(s,'mm',o.k)-borrowReserved(s,o.k));
  if(o.q>0){fail(available(s,o.u)>=reserve(o),'可用資金不足');s.orders.push(o);}
 }
 return filled;
}
export function order(s,u,d,t){return orderResult(s,u,d,t).filled;}
export function orderResult(s,u,d,t){tradable(s,d.k,t);p(s,u);const side=d.side;fail(side==='buy'||side==='sell','買賣方向不合法');if(side==='buy')openingAllowed(s,u,t);let q=int(d.q,1,1000000),market=d.type==='market';let price=market?0:int(d.price,1,1e8);if(side==='buy'&&!market)fail(available(s,u)>=q*price,'可用資金不足');if(side==='sell')fail(hold(s,u,d.k)-lockedShares(s,u,d.k)>=q,'可用股票不足');const orderId=id(s);return {orderId,filled:route(s,{id:orderId,u,k:d.k,side,q,price,t},t,market)}}
// Reduce-only modifications retain time priority. Any price change or quantity increase
// is a new order, atomically replacing the previous one only if validation succeeds.
export function amendOrder(s,u,d,t){
 let o=active(s).find(o=>o.u===u&&o.id===String(d.id));fail(o,'委託已成交或撤銷，請重新整理');
 fail(o.q===Number(d.oldQ)&&o.price===Number(d.oldPrice),'委託已部分成交或修改，請重新開啟改單視窗');
 tradable(s,o.k,t);p(s,u);
 let q=int(d.q,1,o.kind==='short'?10000:1000000),price=int(d.price,1,1e8);
 if(price===o.price&&q<=o.q){
  if(q<o.q){Object.assign(o,sliced(o,o.q-q));o.amendedAt=t;}
  return {orderId:o.id,filled:0,retainedPriority:true};
 }
 const next=structuredClone(s);revoke(next,u,o.id);
 const data={k:o.k,side:o.side,type:'limit',q,price};
 const {orderId,filled}=o.kind==='short'?shortResult(next,u,data,t):o.kind==='cover'?coverResult(next,u,o.k,q,t,false,data):orderResult(next,u,data,t);
 assertState(next);Object.assign(s,next);
 return {orderId,filled,retainedPriority:false};
}
export function revoke(s,u,oid){fail(s.orders.some(o=>o.u===u&&o.id===oid),'無此委託');cancel(s,o=>o.u===u&&o.id===oid)}
export function propose(s,u,name,t,region='AP'){
 eligible(s,t);p(s,u);region=regionCode(region);fail(marketOpen(s,region,t),'該區已休市或尚未開市');let m=marketState(s,region),c=m.candidates.find(c=>c.name===name);
 fail(c&&!c.ambiguous&&regionFresh(s,region,t),'無最新有效排名或同名');
 let previous=values(s.stocks).filter(x=>stockRegion(x)===region&&rawStockName(x)===name);
 fail(!previous.some(x=>x.status==='live'||x.status==='ipo'),'已有上市股票');
 fail(c.rank<=(previous.length?500:200),'不符上市資格');
 fail(t+(s.month===TEST_MONTH?30:120)*60000<=marketCutoff(s,region)-HOUR,'停止申請 IPO');
 let a=s.ipos.find(i=>stockRegion(i)===region&&rawStockName(i)===name&&i.status==='pending');
 if(!a){a={id:id(s),name:displayStockName(name,region),rawName:name,region,status:'pending',votes:[],bids:[]};s.ipos.push(a);}
 if(!a.votes.includes(u))a.votes.push(u);
 if(a.votes.length>=(s.month===TEST_MONTH?1:2)){
  a.status='open';a.end=t+(s.month===TEST_MONTH?30:120)*60000;a.rank=c.rank;a.floor=ipoFloor(c.rank);a.pricing=IPO_PRICING;a.k=id(s);
  s.stocks[a.k]={id:a.k,name:displayStockName(name,region),rawName:name,region,rank:c.rank,status:'ipo',inventory:10000,supply:10000,loaned:0,initialInventory:10000,anchor:1,last:null,volume:0};
 }
 return a;
}
export function bid(s,u,d,t){eligible(s,t);p(s,u);if(Number(d.q)!==0)openingAllowed(s,u,t);let a=s.ipos.find(i=>i.id===d.id&&i.status==='open');fail(a&&t<a.end&&marketOpen(s,stockRegion(a),t),'認購已結束');a.bids=a.bids.filter(b=>b.u!==u);if(Number(d.q)===0)return;let q=int(d.q,1,5000),price=int(d.price,a.floor,1e8);fail(available(s,u)>=q*price,'可用資金不足');a.bids.push({u,q,price,t});}
// Use the exact same calculation for the publicly visible indicative price and final auction.
export function ipoAuction(s,a){
 const floor=a.floor;
 const bids=a.bids.filter(b=>s.users[b.u]&&!s.users[b.u].bankrupt).slice().sort((a,b)=>b.price-a.price||a.t-b.t);
 const demand=sum(bids.map(b=>b.q));
 let cumulative=0,price=floor;
 for(let i=0;i<bids.length;){
  const bidPrice=bids[i].price;let j=i;
  while(j<bids.length&&bids[j].price===bidPrice){cumulative+=bids[j].q;j++;}
  if(a.pricing===IPO_PRICING){
   // A price level needs real quantity behind it. Squared coverage suppresses
   // tiny high bids without clipping well-subscribed genuinely expensive IPOs.
   const coverage=Math.min(1,cumulative/IPO_SHARES);
   price=Math.max(price,Math.min(bidPrice,floor+Math.floor((bidPrice-floor)*coverage*coverage+1e-8)));
  }else if(cumulative>=IPO_SHARES){price=bidPrice;break;}
  if(cumulative>=IPO_SHARES)break;
  i=j;
 }
 // Only orders willing to pay the resulting uniform price receive shares.
 const eligibleBids=bids.filter(b=>b.price>=price);
 let left=IPO_SHARES,awards=[];
 for(let i=0;i<eligibleBids.length&&left;){
  const group=[];let j=i;
  while(j<eligibleBids.length&&eligibleBids[j].price===eligibleBids[i].price)group.push(eligibleBids[j++]);
  const total=sum(group.map(b=>b.q)),n=Math.min(left,total),portions=group.map(b=>({b,q:Math.floor(n*b.q/total),remainder:n*b.q%total}));
  const remaining=n-sum(portions.map(b=>b.q));portions.sort((a,b)=>b.remainder-a.remainder||a.b.t-b.b.t);for(let k=0;k<remaining;k++)portions[k].q++;
  for(let part of portions)if(part.q)awards.push(part);
  left-=n;i=j;
 }
 return {price,demand,allocated:IPO_SHARES-left,bidders:bids.length,awards};
}
function ipoClose(s,a,t){
 let x=get(s,a.k);if(x.status!=='ipo')return;
 if(x.ambiguous||x.absent){a.status='cancelled';a.bids=[];x.status='cancelled';return;}
 let {price,awards}=ipoAuction(s,a);
 a.status='closed';a.price=price;a.awards=awards.map(({b,q})=>({u:b.u,q}));
 for(let {b,q} of awards)execute(s,x.id,b.u,'mm',q,price,t,'IPO');
 x.status='live';x.initialInventory=x.inventory;x.anchor=price/ref(x.rank||a.rank);a.bids=[];
}
function ipoView(s,a,u){
 const v={...a,region:stockRegion(a),rawName:rawStockName(a),bids:undefined,myBid:a.bids.find(b=>b.u===u),demand:sum(a.bids.map(b=>b.q))};
 if(a.status==='open'){const q=ipoAuction(s,a);Object.assign(v,{indicativePrice:q.price,demand:q.demand,indicativeAllocated:q.allocated,bidderCount:q.bidders});}
 else if(a.status==='closed')v.indicativePrice=a.price;
 return v;
}
// Upgrade old defaults without undoing other admin-selected values.
export function upgradeQuoteSettings(s){
 if(s.backstopVersion!==1){s.backstopVersion=1;s.lastQuote=0;}
 if(s.quotePolicyVersion!==1){
  if(s.settings.spread===.02)s.settings.spread=.018;
  if(s.settings.lot===50)s.settings.lot=70;
  s.settings.levelSpacing??=.02;s.quotePolicyVersion=1;s.lastQuote=0;
 }
 if(s.activeMakerVersion!==1){
  if(s.settings.spread===.018)s.settings.spread=.012;
  if(s.settings.lot===70)s.settings.lot=120;
  if(s.settings.levelSpacing===.02)s.settings.levelSpacing=.014;
  s.activeMakerVersion=1;s.lastQuote=0;
 }
}
const BACKSTOP_LOT=20,BACKSTOP_BID=.80,BACKSTOP_ASK=1.20,QUOTE_STEP=60000;
function makerStocks(s,t,only=null){
 if(s.paused||s.settled||t>=seasonEnd(s) )return [];
 return values(s.stocks).filter(x=>x.status==='live'&&!x.ambiguous&&!x.halt&&!x.absent&&marketOpen(s,stockRegion(x),t)&&regionFresh(s,stockRegion(x),t)&&(!only||only.includes(x.id))).sort((a,b)=>a.rank-b.rank);
}
// Free only maker commitments, leaving at least one share on every other bid side
// if possible. No cash is injected and no player's order is changed.
function freeMakerCash(s,needed){
 let lack=Math.max(0,needed-available(s,'mm'));if(!lack)return;
 let bids=active(s).filter(o=>o.u==='mm'&&o.side==='buy'),counts=new Map();
 for(let o of bids)counts.set(o.k,(counts.get(o.k)||0)+1);
 // Prefer giving up deeper regular bids; backstops are the last choice.
 bids.sort((a,b)=>Number(!!a.backstop)-Number(!!b.backstop)||a.price/Math.max(1,get(s,a.k).rank?ref(get(s,a.k).rank):a.price)-b.price/Math.max(1,get(s,b.k).rank?ref(get(s,b.k).rank):b.price));
 for(let o of bids){let keep=counts.get(o.k)===1?1:0,n=Math.min(o.q-keep,Math.ceil(lack/o.price));if(n<=0)continue;o.q-=n;lack-=n*o.price;if(!o.q)counts.set(o.k,counts.get(o.k)-1);if(lack<=0)break;}
 s.orders=s.orders.filter(o=>o.q>0);
}
export function ensureBackstop(s,t,only=null){
 let stocks=makerStocks(s,t,only);if(!stocks.length)return;
 const has=(k,side)=>active(s).some(o=>o.u==='mm'&&o.k===k&&o.side===side);
 let missing=stocks.filter(x=>!has(x.id,'buy')).map(x=>({x,price:Math.max(1,Math.floor(mark(s,x.id,t)*BACKSTOP_BID))}));
 // Reserve enough for the backup bids whenever possible by reducing existing
 // deeper maker bids. If capital is severely scarce, quotes can be even farther away.
 if(missing.length)freeMakerCash(s,sum(missing.map(o=>o.price*BACKSTOP_LOT)));
 for(let i=0;i<missing.length;i++){
  let {x,price}=missing[i],budget=Math.max(0,available(s,'mm')),remaining=missing.slice(i);
  if(!budget)break;
  let needed=sum(remaining.map(o=>o.price*BACKSTOP_LOT)),allocation=budget>=needed?price*BACKSTOP_LOT:Math.max(1,Math.floor(budget/remaining.length));
  if(allocation<1)continue;price=Math.min(price,allocation);
  let q=Math.min(BACKSTOP_LOT,Math.floor(allocation/price));
  if(q>0)route(s,{id:id(s),u:'mm',k:x.id,side:'buy',price,q,t,backstop:true},t);
 }
 for(let x of stocks.filter(x=>!has(x.id,'sell'))){
  let price=Math.max(2,Math.ceil(mark(s,x.id,t)*BACKSTOP_ASK)),q=Math.min(BACKSTOP_LOT,x.inventory-lockedShares(s,'mm',x.id)-borrowReserved(s,x.id));
  if(q>0)route(s,{id:id(s),u:'mm',k:x.id,side:'sell',price,q,t,backstop:true},t);
 }
}
export function quote(s,t,only=null){
 upgradeQuoteSettings(s);cancel(s,o=>o.u==='mm'&&(!only||only.includes(o.k)));
 if(s.paused||s.settled||t>=seasonEnd(s) )return;
 let stocks=makerStocks(s,t,only);
 ensureBackstop(s,t,only);
 for(let i=0;i<s.settings.depth;i++){
  let spread=s.settings.spread/2+i*s.settings.levelSpacing,lot=s.settings.lot*(i+1);
  let plan=stocks.map(x=>{let base=mark(s,x.id,t),bp=Math.max(1,Math.floor(base*(1-spread))),ap=Math.max(bp+1,Math.ceil(base*(1+spread)));return {x,bp,ap,q:0};});
  // Fund the nearest price layer first across all stocks. If the cash pool cannot
  // fund the entire layer, reduce every stock's lot equally rather than let rank order exhaust cash.
  let budget=Math.max(0,available(s,'mm')),needed=sum(plan.map(a=>a.bp*lot)),ratio=needed?Math.min(1,budget/needed):0;
  for(let a of plan)a.q=Math.floor(lot*ratio);
  let left=budget-sum(plan.map(a=>a.bp*a.q));
  for(let a of plan.slice().sort((a,b)=>a.bp-b.bp||a.x.rank-b.x.rank))if(a.q<lot&&left>=a.bp){a.q++;left-=a.bp;}
  for(let {x,bp,ap,q} of plan){
   let buy=Math.min(q,Math.floor(available(s,'mm')/bp));
   if(buy>0)route(s,{id:id(s),u:'mm',k:x.id,side:'buy',price:bp,q:buy,t},t);
   let sell=Math.min(lot,x.inventory-lockedShares(s,'mm',x.id)-borrowReserved(s,x.id));
   if(sell>0)route(s,{id:id(s),u:'mm',k:x.id,side:'sell',price:ap,q:sell,t},t);
  }
 }
 if(!only)s.lastQuote=t;
}
export function short(s,u,d,t){return shortResult(s,u,d,t).filled;}
export function shortResult(s,u,d,t){
 const x=tradable(s,d.k,t),a=p(s,u),requested=int(d.q,1,10000);
 fail(!a.short[d.k]?.forced,'強制回補中，不可加空');openingAllowed(s,u,t);
 const market=d.type!=='limit',price=market?0:int(d.price,1,1e8),stockFree=x.inventory-borrowReserved(s,d.k);
 if(!market){fail(requested<=stockFree,'借券庫存不足');fail(available(s,u)>=requested*price,'自有保證金不足');}
 // Market orders are immediate-or-cancel: borrow only when actual buyers exist.
 let q=market?Math.min(requested,stockFree,sum(book(s,d.k,'buy').filter(o=>o.u!==u).map(o=>o.q))):requested;
 if(!q)return {orderId:id(s),filled:0};
 const target=market?structuredClone(s):s;
 if(q>get(target,d.k).inventory-borrowReserved(target,d.k)-lockedShares(target,'mm',d.k))cancel(target,o=>o.u==='mm'&&o.k===d.k&&o.side==='sell');
 let orderId=id(target);
 const filled=route(target,{id:orderId,u,k:d.k,side:'sell',kind:'short',q,price,t},t,market);
 if(market){
  if(filled)for(let key of ['users','stocks','orders','trades','mm','seq'])s[key]=target[key];
  else orderId=id(s);
 }
 return {orderId,filled};
}
export function margin(s,u,k,amount){let a=p(s,u),z=a.short[k];fail(z,'沒有空單');amount=int(amount);fail(available(s,u)>=amount,'資金不足');a.cash-=amount;z.collateral+=amount;}
export function cover(s,u,k,q,t,forced=false,d={}){return coverResult(s,u,k,q,t,forced,d).filled;}
export function coverResult(s,u,k,q,t,forced=false,d={}){
 let x=get(s,k),a=p(s,u),z=a.short[k];fail(z,'無空單');
 if(!forced)tradable(s,k,t);else if(s.staggered&&!marketOpen(s,stockRegion(x),t))return {orderId:null,filled:0};
 let existing=coverOrders(s,u,k),free=z.q-sum(existing.map(o=>o.q));
 q=int(q,1,1000000);if(forced)q=Math.min(q,free);else fail(q<=free,'可回補股數不足（含未成交委託）');
 if(!q)return {orderId:null,filled:0};
 let c=z.collateral-sum(existing.map(o=>o.c)),p0=z.proceeds-sum(existing.map(o=>o.p));
 let market=forced||d.type!=='limit',price=market?0:int(d.price,1,1e8);
 let o={id:id(s),u,k,side:'buy',kind:'cover',q,price,t,c:q===free?c:Math.floor(c*q/free),p:q===free?p0:Math.floor(p0*q/free)};
 if(!market)fail(available(s,u)>=reserve(o),'回補可用資金不足');
 return {orderId:o.id,filled:route(s,o,t,market)};
}
export function conditions(s,u,d,t){tradable(s,d.k,t);p(s,u);fail(['above','below','rankup','rankdown'].includes(d.trigger),'無效條件');fail(['buy','sell','short','cover'].includes(d.side),'無效方向');let c={id:id(s),u,k:d.k,side:d.side,type:d.type==='market'?'market':'limit',q:int(d.q),price:d.type==='market'?0:int(d.price),trigger:d.trigger,target:int(d.target),status:'waiting',t};s.conditions.push(c);}
export function amendCondition(s,u,d,t){
 let c=s.conditions.find(c=>c.id===String(d.id)&&c.u===u);
 fail(c&&c.status==='waiting','條件單已觸發或結束，請重新整理');
 fail(c.q===Number(d.oldQ)&&c.price===Number(d.oldPrice),'條件單已修改，請重新開啟改單視窗');
 tradable(s,c.k,t);p(s,u);
 let q=int(d.q,1,c.side==='short'?10000:1000000),price=c.type==='market'?0:int(d.price,1,1e8);
 c.q=q;c.price=price;c.amendedAt=t;
}
export function revokeCondition(s,u,oid){let c=s.conditions.find(c=>c.id===String(oid)&&c.u===u);fail(c,'無此條件單');fail(c.status==='waiting','條件單已觸發或結束；未成交部分請至一般委託撤單');c.status='cancelled';}
function runConditions(s,t){for(let c of s.conditions.filter(c=>c.status==='waiting')){let x=get(s,c.k);if(x.status!=='live'||x.ambiguous||x.halt)continue;if(c.trigger.startsWith('rank')&&(!regionFresh(s,stockRegion(x),t)||x.absent))continue;let hit=c.trigger==='above'?x.last!==null&&x.last>=c.target:c.trigger==='below'?x.last!==null&&x.last<=c.target:c.trigger==='rankup'?x.rank&&x.rank<=c.target:x.rank>c.target;if(hit){try{let filled=c.side==='short'?short(s,c.u,c,t):c.side==='cover'?cover(s,c.u,c.k,c.q,t,false,c):order(s,c.u,c,t);let actual=s.conditions.find(v=>v.id===c.id)||c;actual.status=c.type==='market'&&!filled?'failed':'sent';if(actual.status==='failed')actual.error='無可成交委託'}catch(e){if(!(e instanceof RuleError))throw e;c.status='failed';c.error=e.message}}}}
function defaultShort(s,u,k,t){let a=s.users[u],z=a.short[k];if(!z)return; // delisting: borrow closes with zero claim; no shares returned because issued shares are void.
a.cash+=z.collateral+z.proceeds;delete a.short[k];}
function delist(s,x,t){migrateTradePnl(s);syncAchievements(s,t);cancel(s,o=>o.k===x.id);for(let a of s.ipos.filter(a=>a.k===x.id&&a.status==='open')){a.status='cancelled';a.bids=[]}for(let u of Object.keys(s.users)){let a=s.users[u],q=a.hold[x.id]||0,basis=a.basis?.[x.id],z=a.short[x.id];if(q&&Number.isFinite(basis))stockAchievementResult(s,u,x.name,'fan',-q*basis,s.month,t);if(z)stockAchievementResult(s,u,x.name,'anti',z.proceeds,s.month,t);delete s.users[u].hold[x.id];delete s.users[u].basis?.[x.id];defaultShort(s,u,x.id,t);}for(let c of s.conditions.filter(c=>c.k===x.id&&c.status==='waiting'))c.status='cancelled';x.inventory=0;x.loaned=0;x.status='delisted';x.last=0;audit(s,'下市',{k:x.id},t)}
export function decodeSnapshot(d,region='AP',targetMonth=null){
 region=regionCode(region);let sourceRegion=region==='NA'?'US':region;
 fail(d?.format===1&&d.region===sourceRegion&&d.mode==='standard'&&!d.sample&&Array.isArray(d.names)&&Array.isArray(d.snapshots),'不是該區正式標準快照');
 const valid=v=>Number.isFinite(Date.parse(v?.end))&&Array.isArray(v.ranks)&&Number.isSafeInteger(v.total)&&v.ranks.length>=Math.min(2000,v.total)&&v.consistency==='boundary_checked_not_atomic'&&!v.partial&&!v.rescue&&!v.stale;
 const all=d.snapshots.filter(v=>valid(v)&&(!targetMonth||regionMonth(Date.parse(v.end),region)===targetMonth)).sort((a,b)=>Date.parse(b.end)-Date.parse(a.end)),v=all[0];fail(v,'沒有完整快照');
 const namesOf=v=>v.ranks.slice(0,2000).map(i=>d.names[i]);
 let end=Date.parse(v.end),names=namesOf(v);fail(names.every(n=>typeof n==='string'&&(region!=='AP'||n.length)),'排名索引錯誤');
 const midnight=dayStart(end),prev=all.find(v=>{let p=Date.parse(v.end);return p<midnight&&p>=midnight-24*HOUR&&month(p)===month(end);});
 let previous=null;if(prev){let n=namesOf(prev);if(n.every(x=>typeof x==='string'&&(region!=='AP'||x.length)))previous={end:Date.parse(prev.end),names:n};}
 return {end,season:d.season,names,previous,region};
}
function rememberRankClose(s,v){
 const date=taipeiDay(v.end),midnight=dayStart(v.end);
 const inPreviousDay=end=>Number.isFinite(end)&&end>=midnight-24*HOUR&&end<midnight&&snapshotMonth(s,end,v.region||'AP')===s.month;
 if(s.rankBaseline?.date!==date)s.rankBaseline={date,end:null,ranks:{},verified:false};
 let b=s.rankBaseline;
 // A previously processed snapshot preserves the verified primary identity of same-name players.
 if(inPreviousDay(s.source?.end)&&(b.end===null||s.source.end>=b.end)){
  b.end=s.source.end;b.ranks=Object.fromEntries(s.candidates.filter(c=>!c.ambiguous).map(c=>[c.name,c.rank]));b.verified=true;
 }
 if(v.previous&&inPreviousDay(v.previous.end)&&(b.end===null||v.previous.end>b.end)){
  let counts=new Map();for(let n of v.previous.names)counts.set(n,(counts.get(n)||0)+1);
  b.end=v.previous.end;b.ranks=Object.fromEntries(v.previous.names.map((n,i)=>[n,i+1]).filter(([n])=>counts.get(n)===1));b.verified=false;
 }
}
export function dailyRankChange(s,x,t){
 let m=marketState(s,stockRegion(x)),b=m.rankBaseline,n=rawStockName(x);
 if(!b||b.date!==taipeiDay(t)||x.absent||x.ambiguous||!owns(b.ranks,n)||(!b.verified&&(m.sameNameTracks||[]).some(y=>y.name===n)))return {previousRank:null,rankChange:null};
 let previousRank=b.ranks[n];return {previousRank,rankChange:previousRank-x.rank};
}
// Same-name listings only follow the highest-ranked identified occurrence.
// A lower homonym is never eligible. Keep the primary's last rank even if absent.
function sameNameCandidates(s,names){
 const groups=new Map();names.forEach((name,i)=>{if(!name.trim())return;if(!groups.has(name))groups.set(name,[]);groups.get(name).push(i+1);});
 const tracks=new Map((s.sameNameTracks||[]).map(x=>[x.name,x])), blocked=new Set(), list=[];
 const activeStocks=values(s.stocks).filter(x=>['live','ipo'].includes(x.status));const priorByName=new Map();for(let c of s.candidates){let n=c.rawName||c.name;if(!priorByName.has(n))priorByName.set(n,[]);priorByName.get(n).push(c);}
 const near=(a,b)=>Math.abs(a-b)<=Math.max(10,Math.min(60,Math.ceil(b*.12)));
 for(const [name,rs] of groups){
  let tr=tracks.get(name);
  let prior=priorByName.get(name)||[];if(!tr&&rs.length===1&&prior.length<2){list.push({name,rank:rs[0],ambiguous:false});continue;}
  if(!tr){let old=activeStocks.find(x=>x.name===name)?.rank??s.candidates.find(c=>c.name===name)?.rank??rs[0];tr={name,rank:old,secondary:prior.filter(c=>c.rank!==old).map(c=>c.rank),uncertain:false};tracks.set(name,tr);}
  let close=rs.filter(r=>near(r,tr.rank)),primary=close.length===1&&close[0]===rs[0]&&!tr.uncertain;
  // If several occurrences could be the earlier primary, do not guess.
  if(close.length>1||close.length===1&&close[0]!==rs[0]||primary&&tr.secondary.some(r=>near(rs[0],r))){tr.uncertain=true;primary=false;}
  if(!primary){
   // Missing primary and a familiar lower homonym: leave the old stock absent, never transfer it.
   if(tr.uncertain||!rs.every(r=>tr.secondary.some(old=>near(r,old)))){tr.uncertain=true;blocked.add(name);}
  }else{tr.rank=rs[0];if(rs.length>1)tr.secondary=rs.slice(1);}
  for(let i=0;i<rs.length;i++){let rank=rs[i];if(primary&&i===0)list.push({name,rank,ambiguous:false,primary:true,rawName:name});else {let n=primary?i+1:i+2,label=name+'（同名 '+n+'）';while(groups.has(label)||list.some(c=>c.name===label))label=name+'（同名 '+(++n)+'）';list.push({name:label,rawName:name,rank,ambiguous:true,duplicate:true});}}
 }
 // Tracks survive out-of-board periods for the entire season.
 s.sameNameTracks=[...tracks.values()];return {list:list.sort((a,b)=>a.rank-b.rank),blocked,tracks};
}
export function validateSnapshotTime(s,v,t,region){
 fail(v.end<=t+60000&&(t-v.end<=30*60000||s.staggered&&t>=marketCutoff(s,region)&&v.end>=marketCutoff(s,region)-10*60000&&v.end<marketCutoff(s,region)),'快照時間異常或過舊');
}
export function applySnapshot(s,v,t){
 let region=regionCode(v.region||'AP'),m=marketState(s,region,true);
 validateSnapshotTime(s,v,t,region);
 if(snapshotMonth(s,v.end,region)!==s.month||m.source&&v.end<m.source.end)return false;
 let actual=values(s.stocks).filter(x=>stockRegion(x)===region);
 // Local name tracking never sees a listing or a candidate from another region.
 let ctx={...m,month:s.month,staggered:s.staggered,stocks:Object.fromEntries(actual.map(x=>[x.id,{...x,name:rawStockName(x)}]))};
 rememberRankClose(ctx,v);m.rankBaseline=ctx.rankBaseline;
 if(m.source&&v.end===m.source.end&&m.sameNameTracks){m.sourceError='';return false;}
 let {list,blocked,tracks}=sameNameCandidates(ctx,v.names);m.candidates=list;m.sameNameTracks=ctx.sameNameTracks;
 let ranks=new Map(list.filter(c=>!c.ambiguous).map(c=>[c.name,c.rank]));
 for(let x of actual.filter(x=>['live','ipo'].includes(x.status))){
  let name=rawStockName(x);
  if(blocked.has(name)){x.ambiguous=true;x.missing=0;cancel(s,o=>o.k===x.id);continue;}
  if(x.ambiguous&&!tracks.has(name))continue;
  if(ranks.has(name)){x.ambiguous=false;x.rank=ranks.get(name);x.missing=0;x.absent=false;}
  else{if(x.ambiguous)continue;x.absent=true;if(m.source&&v.end-m.source.end<=10*60000)x.missing=(x.missing||0)+(v.end-m.source.end);else x.missing=0;if(x.missing>=HOUR)delist(s,x,t);}
 }
 m.source={end:v.end,season:v.season};m.sourceError='';return true;
}
// Cap the payout coefficient; it never distributes more than the existing pool.
export const settlementRate=(pool,denom)=>denom>0?Math.min(SETTLEMENT_CAP,pool/denom):0;
const held=(s,k)=>sum(values(s.users).map(a=>a.hold[k]||0));
export function expected(s,k,r=null){let x=get(s,k);if(x.status==='delisted'||x.status==='settled')return 0;if(r===null&&(x.absent||x.ambiguous))return 0;let w=weight(r??x.rank);if(!w)return 0;let total=sum(values(s.stocks).filter(y=>y.status==='live'||y.status==='ipo').map(y=>held(s,y.id)*(y.id===k?w:y.absent||y.ambiguous?0:weight(y.rank))));return settlementRate(s.pool,total||w)*w;}
function liquidation(s,u,k){let q=hold(s,u,k),total=0;for(let o of book(s,k,'buy').filter(o=>o.u!==u)){let n=Math.min(q,o.q);total+=n*o.price;q-=n;if(!q)break;}return total;}
export const CREDIT_RATE=.01,FINANCE_RATE=.005,MARGIN_GRACE=15*60000;
const DAY=24*HOUR;
const due=l=>l?l.principal+l.interest:0;
const loans=a=>[a.creditLoan,...Object.values(a.financeLoans||{})].filter(Boolean);
export const bankDebt=a=>sum(loans(a).map(due));
export function migrateBank(s,t){
 if(s.bankVersion===1)return;
 s.bankVersion=1;s.bank=Object.keys(s.users).length*MILLION;s.issued+=s.bank;s.bankLoss=0;
 for(let [u,a] of Object.entries(s.users)){
  a.creditLoan=null;a.financeLoans={};a.rescueFunding=0;a.marginCall=null;
  let records=s.audit.filter(e=>e.action==='破產'&&e.details?.u===u);
  a.bankruptcies=Math.max(a.bankrupt?1:0,records.filter(e=>month(e.t)===s.month).length);
  s.accounts[u].bankruptcies=Math.max(a.bankruptcies,records.length,s.accounts[u].bankruptcies||0);
 }
 audit(s,'銀行設立',{capital:s.bank},t);
}
function accrue(l,rate,t){
 if(!l)return;let elapsed=Math.max(0,t-l.last);if(!elapsed)return;
 let accrued=l.principal*rate*elapsed/DAY+(l.carry||0),n=Math.floor(accrued);
 l.interest+=n;l.carry=accrued-n;l.last=t;
}
export function accrueBank(s,t){t=Math.min(t,seasonEnd(s));for(let a of values(s.users)){accrue(a.creditLoan,CREDIT_RATE,t);for(let l of Object.values(a.financeLoans||{}))accrue(l,FINANCE_RATE,t);}}
function newLoan(t){return {principal:0,interest:0,carry:0,last:t};}
function payLoan(s,u,l,amount){
 if(!l||amount<=0)return 0;
 let n=Math.min(due(l),Math.floor(amount),Math.max(0,available(s,u)));
 let interest=Math.min(n,l.interest);l.interest-=interest;l.principal-=n-interest;
 s.users[u].cash-=n;s.bank+=n;return n;
}
function trimLoans(a){if(a.creditLoan&&!due(a.creditLoan))a.creditLoan=null;for(let [k,l] of Object.entries(a.financeLoans||{}))if(!due(l))delete a.financeLoans[k];}
function payAll(s,u,amount){let a=s.users[u],paid=0;for(let l of loans(a)){paid+=payLoan(s,u,l,amount-paid);if(paid>=amount)break;}trimLoans(a);return paid;}
function repayOnSale(s,u,k,amount,t){
 let a=s.users[u],l=a.financeLoans?.[k];if(!l)return;
 accrue(l,FINANCE_RATE,Math.min(t,seasonEnd(s)));payLoan(s,u,l,amount);
 l.shares=Math.min(l.shares,a.hold[k]||0);trimLoans(a);
}
function collateralPrice(s,k,t){let x=get(s,k);if(x.absent||x.ambiguous||x.status!=='live')return 0;return Math.min(x.last??mark(s,k,t),mark(s,k,t));}
function safeEquity(s,u,t){
 let a=s.users[u],net=a.cash-bankDebt(a);
 for(let [k,q] of Object.entries(a.hold))net+=q*collateralPrice(s,k,t);
 for(let [k,z] of Object.entries(a.short)){let x=get(s,k);net+=z.collateral+z.proceeds-z.q*Math.max(mark(s,k,t),x.last??0);}
 return net;
}
export function creditLimit(s,u,t){let a=s.users[u];return Math.max(0,Math.min(s.bank,Math.floor(Math.max(0,safeEquity(s,u,t))*.5)-due(a.creditLoan)));}
function openingAllowed(s,u,t){if(hasFrozen(s,u,t))fail(assets(s,u,t).equity>0,'休市凍結部位待結算，資產不足不可新增部位');let c=s.users[u]?.marginCall;fail(!c||t<c.deadline,'追繳逾期，請先還款或平倉');}
export function borrowCredit(s,u,amount,t){
 eligible(s,t);let a=p(s,u);accrueBank(s,t);fail(!a.marginCall,'追繳中不可新增借貸');amount=int(amount);
 fail(amount<=creditLimit(s,u,t),'信貸額度或銀行資金不足');a.creditLoan??=newLoan(t);a.creditLoan.principal+=amount;a.cash+=amount;s.bank-=amount;audit(s,'信貸',{u,amount},t);
}
export function repayBank(s,u,d,t){
 fail(!s.settled&&t<seasonEnd(s),'已休市');let a=p(s,u);accrueBank(s,t);let amount=int(d.amount);
 let l=d.kind==='credit'?a.creditLoan:d.kind==='finance'?a.financeLoans?.[d.k]:null;
 fail(l&&due(l)>0,'沒有該筆貸款');let n=Math.min(amount,due(l));fail(available(s,u)>=n,'可用現金不足');
 let paid=payLoan(s,u,l,n);trimLoans(a);audit(s,'還款',{u,kind:d.kind,k:d.k,paid},t);return paid;
}
export function financeBuy(s,u,d,t){return financeBuyResult(s,u,d,t).filled;}
export function financeBuyResult(s,u,d,t){
 let x=tradable(s,d.k,t),a=p(s,u);accrueBank(s,t);fail(!a.marginCall,'追繳中不可新增融資');
 let requested=int(d.q,1,1000000),market=d.type==='market',price=market?0:int(d.price,1,1e8);
 // Borrow only for actually executed shares, with an immediate-or-cancel price limit.
 let maxBorrow=Math.min(Math.max(0,available(s,u)),s.bank,Math.max(0,Math.floor(safeEquity(s,u,t))));
 fail(maxBorrow>=1,'融資自有資金或銀行資金不足');
 let budget=2*maxBorrow,left=requested,q=0;
 for(let o of book(s,d.k,'sell')){if(o.u===u)continue;if(!market&&o.price>price)break;let n=Math.min(left,o.q,Math.floor(budget/o.price));q+=n;budget-=n*o.price;left-=n;if(!left)break;}
 if(!q)return {orderId:id(s),filled:0};
 let next=structuredClone(s),na=next.users[u],idx=next.trades.length,oid=id(next);
 next.bank-=maxBorrow;na.cash+=maxBorrow;
 let filled=route(next,{id:oid,u,k:d.k,side:'buy',q,price,t},t,market,true);
 let cost=sum(next.trades.slice(idx).filter(v=>v.buyOrder===oid).map(v=>v.q*v.price)),loan=Math.floor(cost/2);
 fail(loan<=maxBorrow,'融資額度不足');
 na.cash-=maxBorrow-loan;next.bank+=maxBorrow-loan;
 if(loan){na.financeLoans??={};let l=na.financeLoans[d.k]??={...newLoan(t),shares:0};l.principal+=loan;l.shares+=filled;}
 audit(next,'融資買入',{u,k:d.k,filled,loan},t);assertState(next);Object.assign(s,next);return {orderId:oid,filled};
}
function marginNeed(s,u,t){
 let a=s.users[u],reasons=[],need=0,net=safeEquity(s,u,t);
 for(let [k,l] of Object.entries(a.financeLoans||{})){
  let collateral=Math.min(l.shares,a.hold[k]||0)*collateralPrice(s,k,t);
  let n=Math.max(0,Math.ceil(due(l)-.7*collateral));if(n){need+=n;reasons.push({kind:'finance',k,amount:n});}
 }
 let n=Math.max(0,Math.ceil(due(a.creditLoan)-.75*Math.max(0,net)));if(n){need+=n;reasons.push({kind:'credit',amount:n});}
 return {need,reasons,net};
}
function payMargin(s,u,t){let a=s.users[u];for(let r of marginNeed(s,u,t).reasons){let l=r.kind==='credit'?a.creditLoan:a.financeLoans[r.k];payLoan(s,u,l,r.amount);}trimLoans(a);}
export function bankRisk(s,t){
 for(let [u,a] of Object.entries(s.users)){
  if(a.bankrupt)continue;
  let check=marginNeed(s,u,t);
  if(!check.need){a.marginCall=null;continue;}
  if(!a.marginCall){a.marginCall={since:t,deadline:t+MARGIN_GRACE,required:check.need};audit(s,'銀行追繳',{u,required:check.need},t);}
  a.marginCall.required=check.need;if(t<a.marginCall.deadline)continue;
  cancel(s,o=>o.u===u);for(let i of s.ipos)i.bids=i.bids.filter(b=>b.u!==u);for(let c of s.conditions.filter(c=>c.u===u&&c.status==='waiting'))c.status='cancelled';
  payMargin(s,u,t);
  // Sell only enough to meet the call, through actual existing bids.
  for(let k of [...Object.keys(a.financeLoans||{}),...Object.keys(a.hold)].filter((k,i,arr)=>arr.indexOf(k)===i)){
   let need=marginNeed(s,u,t).need;if(!need)break;
   let x=get(s,k),bid=book(s,k,'buy').find(o=>o.u!==u);if(!bid||x.status!=='live'||x.halt||x.ambiguous||!marketOpen(s,stockRegion(x),t))continue;
   let q=Math.min(a.hold[k]||0,Math.ceil(need/Math.max(1,bid.price)));
   if(q){route(s,{id:id(s),u,k,side:'sell',q,price:0,t},t,true);payMargin(s,u,t);}
  }
  // Release short collateral only through real covers if the cash shortfall remains.
  if(marginNeed(s,u,t).need)for(let k of Object.keys(a.short)){
   let x=get(s,k),z=a.short[k],ask=book(s,k,'sell').find(o=>o.u!==u);
   if(!ask||ask.price>= (z.collateral+z.proceeds)/z.q||x.status!=='live'||x.halt||x.ambiguous||!marketOpen(s,stockRegion(x),t))continue;
   let q=Math.min(z.q,Math.max(1,Math.ceil(marginNeed(s,u,t).need/((z.collateral+z.proceeds)/z.q-ask.price))));
   cover(s,u,k,q,t,true);payMargin(s,u,t);if(!marginNeed(s,u,t).need)break;
  }
  check=marginNeed(s,u,t);if(!check.need){a.marginCall=null;continue;}
  a.marginCall.required=check.need;
  if(check.net<=0||(!Object.keys(a.hold).length&&!Object.keys(a.short).length&&available(s,u)===0))bankrupt(s,u,t);
 }
}
function logBankruptcy(s,u,t){
 let a=s.users[u];if(a.bankrupt)return;
 a.bankrupt=true;a.bankruptcies=(a.bankruptcies||0)+1;s.accounts[u].bankruptcies=(s.accounts[u].bankruptcies||0)+1;audit(s,'破產',{u},t);
}
function writeOff(s,u,t){let a=s.users[u],loss=bankDebt(a);if(loss){s.bankLoss+=loss;audit(s,'銀行呆帳',{u,loss},t);}a.creditLoan=null;a.financeLoans={};a.marginCall=null;}
export function declareBankruptcy(s,u,t){
 eligible(s,t);let a=s.users[u];fail(a&&!a.bankrupt,'已破產');accrueBank(s,t);
 fail(!hasFrozen(s,u,t),'已有休市凍結部位，須等待最終結算');
 fail(safeEquity(s,u,t)<=0||a.marginCall&&t>=a.marginCall.deadline&&assets(s,u,t).liquid<=0,'仍有可清償資產，不能宣告破產');
 bankrupt(s,u,t);
}
export function revive(s,u,t){
 eligible(s,t);let a=s.users[u];fail(a?.bankrupt,'只有已破產帳戶可復活');
 a.cash=MILLION;a.bankrupt=false;a.rescueFunding=(a.rescueFunding||0)+MILLION;s.issued+=MILLION;
 if(a.daily){a.daily.base+=MILLION;a.daily.last=MILLION;a.daily.lastTime=t;}
 audit(s,'破產復活',{u,issued:MILLION,rescueFunding:a.rescueFunding},t);
}
export function assets(s,u,t=Date.now()){
 let a=s.users[u],equity=a.cash,liquid=a.cash,unrealizedPnl=0,missingCost=false;
 let longPnl={},shortPnl={};
 for(let [k,q] of Object.entries(a.hold)){
  let x=get(s,k),price=x.last??mark(s,k,t),basis=a.basis?.[k];
  equity+=q*price;liquid+=liquidation(s,u,k);
  let pnl=Number.isFinite(basis)?q*(price-basis):null;
  longPnl[k]={price,pnl};if(pnl===null)missingCost=true;else unrealizedPnl+=pnl;
 }
 for(let [k,z] of Object.entries(a.short)){
  let price=mark(s,k,t),pnl=z.proceeds-z.q*price;
  shortPnl[k]={price,pnl};unrealizedPnl+=pnl;
  equity+=z.collateral+pnl;let q=z.q,cost=0;
  for(let o of book(s,k,'sell').filter(o=>o.u!==u)){let n=Math.min(q,o.q);cost+=n*o.price;q-=n;if(!q)break;}
  liquid+=z.collateral+z.proceeds-cost-q*price;
 }
 let debt=bankDebt(a);return {grossEquity:equity,equity:equity-debt,liquid:liquid-debt,debt,unrealizedPnl:missingCost?null:unrealizedPnl,longPnl,shortPnl};
}
const hasFrozen=(s,u,t)=>s.staggered&&[...Object.keys(s.users[u].hold),...Object.keys(s.users[u].short)].some(k=>!marketOpen(s,stockRegion(s.stocks[k]),t));
function bankrupt(s,u,t){if(hasFrozen(s,u,t))return;let a=s.users[u];cancel(s,o=>o.u===u);for(let i of s.ipos)i.bids=i.bids.filter(b=>b.u!==u);for(let c of s.conditions.filter(c=>c.u===u&&c.status==='waiting'))c.status='cancelled';payAll(s,u,a.cash);writeOff(s,u,t);s.mm+=a.cash; a.cash=0;for(let [k,q] of Object.entries(a.hold))move(s,'mm',k,q);a.hold={};a.basis={};for(let [k,z] of Object.entries(a.short)){s.mm+=z.collateral+z.proceeds;let x=get(s,k);x.loaned-=z.q;audit(s,'借券違約',{u,k,shares:z.q},t);}a.short={};logBankruptcy(s,u,t);}
function risk(s,t){for(let [u,a] of Object.entries(s.users)){if(a.bankrupt)continue;for(let [k,z] of Object.entries(a.short)){let x=get(s,k);if(x.status!=='live'||x.halt||x.ambiguous||!marketOpen(s,stockRegion(x),t))continue;if(z.forced||mark(s,k,t)*z.q-z.proceeds>=.75*z.collateral){z.forced=true;cancel(s,o=>o.u===u);cover(s,u,k,z.q,t,true);if(a.short[k]&&available(s,u)===0){for(let [lk,lq] of Object.entries(a.hold)){let lx=get(s,lk);if(lx.status==='live'&&!lx.ambiguous&&!lx.halt&&marketOpen(s,stockRegion(lx),t))route(s,{id:id(s),u,k:lk,side:'sell',q:lq,price:0,t},t,true);}if(a.short[k])cover(s,u,k,a.short[k].q,t,true);}}}if(Object.keys(a.short).length&&assets(s,u,t).equity<=0)bankrupt(s,u,t);}}
// Settle against a single frozen set of prices, never the last traded price.
export function settle(s,t,force=false){
 if(s.settled)return;
 fail(t>=seasonEnd(s),'尚非月底');
 let requiredRegions=[...new Set(['AP',...values(s.stocks).filter(x=>x.status==='live').map(stockRegion)])];
 let missing=requiredRegions.filter(r=>{let source=marketState(s,r).source;return !source||source.end<marketCutoff(s,r)-10*60000||source.end>=marketCutoff(s,r)||values(s.stocks).some(x=>stockRegion(x)===r&&x.status==='live'&&x.ambiguous);});
 fail(force||!missing.length,'缺最終快照（'+missing.join('、')+'），等待管理員確認');
 migrateBank(s,t);accrueBank(s,t);migrateTradePnl(s);syncAchievements(s,t);
 cancel(s,()=>true);
 for(let i of s.ipos.filter(i=>i.status==='open'||i.status==='pending')){i.status='cancelled';i.bids=[];}
 for(let c of s.conditions.filter(c=>c.status==='waiting'))c.status='cancelled';
 let listed=values(s.stocks).filter(x=>['live','delisted'].includes(x.status));
 let valid=listed.filter(x=>x.status==='live'&&!x.absent&&!x.ambiguous);
 let denom=sum(valid.map(x=>held(s,x.id)*weight(x.rank)));
 let rates=Object.fromEntries(listed.map(x=>[x.id,0]));
 for(let x of valid)rates[x.id]=settlementRate(s.pool,denom||weight(x.rank))*weight(x.rank);
 let settlementStocks=listed.map(x=>({id:x.id,name:x.name,region:stockRegion(x),rank:x.absent||x.ambiguous||x.status==='delisted'?null:x.rank,price:rates[x.id],shares:held(s,x.id),status:x.status==='delisted'?'delisted':x.ambiguous?'ambiguous':x.absent?'absent':'live'}));
 let awardCash={},awards=Object.entries(s.users).map(([u,a])=>({u,exact:sum(Object.entries(a.hold).map(([k,q])=>q*(rates[k]||0)))}));
 if(denom){
  let budget=Math.min(s.pool,Math.round(sum(awards.map(a=>a.exact)))),remaining=budget-sum(awards.map(a=>Math.floor(a.exact)));
  awards.sort((a,b)=>(b.exact%1)-(a.exact%1)||Number(a.u)-Number(b.u));
  for(let a of awards){let extra=remaining>0&&a.exact%1>0?1:0;let n=Math.floor(a.exact)+extra;remaining-=extra;awardCash[a.u]=n;s.pool-=n;}
 }
 let results=[];
 for(let [u,a] of Object.entries(s.users)){
  let initialCash=a.cash,longPaid=awardCash[u]||0,shortReleased=0,shortDue=0,positions=[];
  a.cash+=longPaid;
  let parts=Object.entries(a.hold).map(([k,q])=>({k,q,exact:q*(rates[k]||0)}));
  let extra=longPaid-sum(parts.map(p=>Math.floor(p.exact)));
  parts.sort((a,b)=>(b.exact%1)-(a.exact%1)||Number(a.k)-Number(b.k));
  for(let part of parts){
   let n=Math.floor(part.exact)+(extra>0&&part.exact%1>0?1:0);extra-=n-Math.floor(part.exact);
   let basis=a.basis?.[part.k],pnl=Number.isFinite(basis)?n-basis*part.q:null;
   positions.push({k:part.k,side:'long',q:part.q,price:rates[part.k]||0,amount:n,pnl});
   if(pnl!==null)stockAchievementResult(s,u,get(s,part.k).name,'fan',pnl,s.month,t);
  }
  // All collateral and all short claims are netted together; order of stocks cannot cause default.
  for(let [k,z] of Object.entries(a.short)){
   let release=z.collateral+z.proceeds,due=Math.round(z.q*(rates[k]||0)),pnl=z.proceeds-due;
   shortReleased+=release;shortDue+=due;
   positions.push({k,side:'short',q:z.q,price:rates[k]||0,amount:-due,released:release,pnl});
   stockAchievementResult(s,u,get(s,k).name,'anti',pnl,s.month,t);
  }
  a.cash+=shortReleased;let shortPaid=Math.min(a.cash,shortDue);a.cash-=shortPaid;s.mm+=shortPaid;
  if(shortPaid<shortDue)logBankruptcy(s,u,t);
  let bankDue=bankDebt(a),bankPaid=payAll(s,u,a.cash),bankUnpaid=bankDebt(a);
  if(bankUnpaid>0){writeOff(s,u,t);logBankruptcy(s,u,t);}
  let forfeited=0;if(a.bankrupt){forfeited=a.cash;s.mm+=a.cash;a.cash=0;}
  let score=a.cash-(a.rescueFunding||0);
  invariant(initialCash+longPaid+shortReleased-shortPaid-bankPaid-forfeited===a.cash,'結算現金不平衡');
  results.push({u,cash:a.cash,score,bankrupt:a.bankrupt,bankruptcies:a.bankruptcies||0,rescueFunding:a.rescueFunding||0,
   settlement:{initialCash,longPaid,shortReleased,shortDue,shortPaid,bankDue,bankPaid,bankUnpaid,forfeited,positions}});
  a.hold={};a.basis={};a.short={};a.marginCall=null;
  let b=achievementBook(s.accounts[u]);b.peak=Math.max(b.peak,score);
 }
 if(s.pool){s.mm+=s.pool;s.pool=0;}
 results.sort((a,b)=>b.score-a.score||b.cash-a.cash);
 s.history.push({month:s.month,t,source:s.source,sources:Object.fromEntries(REGIONS.map(r=>[r,marketState(s,r).source])),forced:!!force,rates,settlementStocks,results,finalMM:s.mm,finalBank:s.bank,bankLoss:s.bankLoss,issued:s.issued,tradeLog:s.trades,stockNames:Object.fromEntries(values(s.stocks).map(x=>[x.id,x.name]))});
 for(let x of values(s.stocks)){x.status=x.status==='delisted'?'delisted':'settled';x.inventory=0;x.loaned=0;}
 s.settled=true;audit(s,'月底結算',{month:s.month},t);assertState(s);
}
// Persist the previous observed closing equity in Taipei time. Existing accounts
// get a baseline on first observation after upgrade; no historical prices are invented.
export function recordDaily(s,t){
 const date=new Date(t+8*HOUR).toISOString().slice(0,10);
 for(let [u,a] of Object.entries(s.users)){
  let equity=assets(s,u,t).equity;let d=a.daily;
  if(!d)a.daily={date,base:equity,baseTime:t,last:equity,lastTime:t,history:[]};
  else if(d.date!==date){d.history??=[];d.history.push({date:d.date,base:d.base,baseTime:d.baseTime??null,close:d.last,pnl:d.last-d.base});d.date=date;d.base=d.last;d.baseTime=d.lastTime??null;d.last=equity;d.lastTime=t;}
  else{if(d.last!==equity||!d.lastTime||Math.floor(t/STEP)!==Math.floor(d.lastTime/STEP))d.lastTime=t;d.last=equity;}
 }
}
export function backfillTradePnl(trades){
 const long=new Map(),short=new Map();
 const lookup=(map,u,k)=>map.get(u+':'+k)||{q:0,cost:0};
 const open=(map,u,k,q,cost)=>{if(u==='mm')return;let z=lookup(map,u,k);map.set(u+':'+k,{q:z.q+q,cost:z.cost+cost});};
 const close=(map,u,k,q,cost,reverse,recorded)=>{
  if(u==='mm')return null;let z=lookup(map,u,k);if(z.q<q){map.delete(u+':'+k);return null;}
  let basis=Number.isFinite(recorded)?(reverse?cost+recorded:cost-recorded):z.cost*q/z.q;
  const result=reverse?basis-cost:cost-basis;
  if(z.q===q)map.delete(u+':'+k);else map.set(u+':'+k,{q:z.q-q,cost:z.cost-basis});
  return result;
 };
 for(const t of trades){let cost=t.q*t.price,opensShort=t.kind==='short'||t.kind==='short/cover',closesShort=t.kind==='cover'||t.kind==='short/cover';
  let buyerPnl=null,sellerPnl=null;
  if(closesShort)buyerPnl=close(short,t.buyer,t.k,t.q,cost,true,t.buyerPnl);
  else open(long,t.buyer,t.k,t.q,cost);
  if(opensShort)open(short,t.seller,t.k,t.q,cost);
  else sellerPnl=close(long,t.seller,t.k,t.q,cost,false,t.sellerPnl);
  if(!owns(t,'buyerPnl')){t.buyerPnl=buyerPnl;if(closesShort&&buyerPnl!==null)t.buyerPnlEstimated=true;}
  if(!owns(t,'sellerPnl'))t.sellerPnl=sellerPnl;
 }
}
export function migrateTradePnl(s){if(s.pnlVersion===1)return;backfillTradePnl(s.trades);for(let m of s.history)if(m.tradeLog)backfillTradePnl(m.tradeLog);s.pnlVersion=1;}
// Achievements are account-level; they neither issue money nor modify market rules.
const STOCK_ACHIEVEMENT=100000,SHAREHOLDER_PERCENT=20;
const WEALTH_TITLES=[[2000000,'百萬富翁'],[5000000,'股市大亨'],[10000000,'資本巨獸'],[50000000,'華爾街之王']];
const BANKRUPT_TITLES=[[1,'破產新手'],[3,'韭菜之王'],[5,'破產常客'],[10,'不死韭菜']];
function achievementBook(account){return account.achievementBook??={peak:0,stocks:{}};}
function rememberAchievementName(s,name){if(typeof name==='string'&&name.length&&!s.achievementNames.includes(name))s.achievementNames.push(name);}
function stockAchievementResult(s,u,name,kind,pnl,season,t){
 if(!s.accounts[u]||typeof name!=='string'||!Number.isFinite(pnl))return;
 rememberAchievementName(s,name);let a=achievementBook(s.accounts[u]),key=kind+':'+name;
 let z=a.stocks[key]??={best:0,net:0,month:season,earnedAt:null};
 if(z.month!==season){z.month=season;z.net=0;}
 z.net+=pnl;z.best=Math.max(z.best,z.net);
 if(z.best>=STOCK_ACHIEVEMENT-1e-7&&z.earnedAt===null)z.earnedAt=t;
}
function achievementTrade(s,v,stockNames,season){
 let name=stockNames[v.k];if(!name)return;
 if(Number.isFinite(v.sellerPnl)&&v.kind!=='short'&&v.kind!=='short/cover')stockAchievementResult(s,v.seller,name,'fan',v.sellerPnl,season,v.t);
 if(Number.isFinite(v.buyerPnl)&&!v.buyerPnlEstimated&&(v.kind==='cover'||v.kind==='short/cover'))stockAchievementResult(s,v.buyer,name,'anti',v.buyerPnl,season,v.t);
}
export function syncAchievements(s,t){
 if(s.achievementVersion!==1){
  s.achievementVersion=1;s.achievementNames=[];s.achievementCursor=0;
  for(let h of s.history){
   if(s.month!==TEST_MONTH&&h.month===TEST_MONTH)continue;
   for(let k of Object.keys(h.rates||{}))rememberAchievementName(s,h.stockNames?.[k]);
   for(let v of h.tradeLog||[])achievementTrade(s,v,h.stockNames||{},h.month);
   for(let r of h.results||[]){if(s.accounts[r.u]){let a=achievementBook(s.accounts[r.u]);a.peak=Math.max(a.peak,r.score??r.cash??0);}}
  }
 }
 for(let x of values(s.stocks))if(['live','delisted','settled'].includes(x.status))rememberAchievementName(s,x.name);
 if(s.achievementCursor!==s.trades.length){
  let names=Object.fromEntries(values(s.stocks).map(x=>[x.id,x.name]));
  for(let v of s.trades.slice(s.achievementCursor))achievementTrade(s,v,names,s.month);
  s.achievementCursor=s.trades.length;
 }
 for(let [u,a] of Object.entries(s.users)){
  let b=achievementBook(s.accounts[u]);b.peak=Math.max(b.peak,assets(s,u,t).equity-(a.rescueFunding||0));
  for(let [k,q] of Object.entries(a.hold)){
   let x=s.stocks[k];if(!x||x.status!=='live'||x.ambiguous||x.supply<=0||q<=0)continue;
   let key='shareholder:'+x.name,z=b.stocks[key]??={best:0,earnedAt:null};
   z.best=Math.max(z.best,100*q/x.supply);
   if(z.best>=SHAREHOLDER_PERCENT-1e-9&&z.earnedAt===null)z.earnedAt=t;
  }
 }
}
function achievementRows(s,u){
 let account=s.accounts[u],b=account?.achievementBook||{peak:0,stocks:{}},rows=[];
 for(let [target,title] of WEALTH_TITLES)rows.push({id:'wealth:'+target,title,category:'wealth',target,progress:b.peak||0,condition:'生涯最高競賽資產達 '+target.toLocaleString('en-US'),unlocked:(b.peak||0)>=target});
 for(let [target,title] of BANKRUPT_TITLES)rows.push({id:'bankrupt:'+target,title,category:'bankrupt',target,progress:account?.bankruptcies||0,condition:'生涯累計破產 '+target+' 次',unlocked:(account?.bankruptcies||0)>=target});
 for(let name of (s.achievementNames||[]).slice().sort((a,b)=>a.localeCompare(b)))for(let kind of ['fan','anti','shareholder']){
  let id=kind+':'+name,z=b.stocks[id],direction=kind==='fan'?'做多':'放空';
  rows.push({id,title:name+(kind==='fan'?'的粉絲':kind==='anti'?'的黑粉':'的大股東'),category:kind,name,target:kind==='shareholder'?SHAREHOLDER_PERCENT:STOCK_ACHIEVEMENT,progress:z?.best||0,condition:kind==='shareholder'?'實際持有 '+name+' 發行股數的 20%':'任一賽季 '+direction+' '+name+' 的累計已實現淨獲利達 100,000',unlocked:z?.earnedAt!=null,earnedAt:z?.earnedAt??null});
 }
 return rows;
}
function equippedTitle(s,u){let selected=s.accounts[u]?.activeTitle;if(!selected)return null;return achievementRows(s,u).find(r=>r.id===selected&&r.unlocked)?.title??null;}
export function selectTitle(s,u,title,t){
 fail(s.accounts[u],'請先登入');syncAchievements(s,t);title=String(title??'');
 fail(!title||achievementRows(s,u).some(r=>r.id===title&&r.unlocked),'尚未解鎖該稱號');
 s.accounts[u].activeTitle=title||null;
}
export const TEST_PURGE_AT=Date.parse('2027-01-01T17:00:00+08:00');
function isolateTestRecords(s,t){
 if(s.month===TEST_MONTH||s.testIsolationVersion===1)return;
 // Upgrade an already-rolled-over database without touching current-season money, holdings or credentials.
 for(let [u,account] of Object.entries(s.accounts)){
  let completed=s.history.filter(h=>h.month!==TEST_MONTH).flatMap(h=>h.results||[]).filter(r=>r.u===u);
  account.bankruptcies=sum(completed.map(r=>r.bankruptcies??(r.bankrupt?1:0)))+(s.users[u]?.bankruptcies||0);
  delete account.achievementBook;account.activeTitle=null;
 }
 s.achievementVersion=0;s.achievementCursor=0;s.achievementNames=[];s.testIsolationVersion=1;
 syncAchievements(s,t);
}
function purgeTestRecords(s,t){
 if(s.staggered||t<TEST_PURGE_AT||s.month===TEST_MONTH||s.testPurged)return;
 s.history=s.history.filter(h=>h.month!==TEST_MONTH);
 s.audit=s.audit.filter(e=>e.t>=cutoff(TEST_MONTH)&&e.details?.month!==TEST_MONTH);
 s.testPurged=true;
 audit(s,'測試賽季紀錄清除',{month:TEST_MONTH},t);
}
function newSeason(s,t){
 let old=s.month,next=fresh(t);
 Object.assign(next,{accounts:s.accounts,history:s.history,audit:s.audit,seq:s.seq,pnlVersion:1,achievementVersion:1,achievementCursor:0,achievementNames:s.achievementNames,testIsolationVersion:s.testIsolationVersion,testPurged:s.testPurged});
 for(let u of Object.keys(next.accounts))credit(next,u);
 if(old===TEST_MONTH){next.testIsolationVersion=0;isolateTestRecords(next,t);}
 audit(next,'新賽季',{from:old,month:next.month},t);
 purgeTestRecords(next,t);Object.assign(s,next);
}
// One-off test-only launch: never bypass IPO rules in an official season.
export function listTestRegionalTop100(s,t){
 if(!s.testTop100Enabled||s.month!==TEST_MONTH||s.settled||s.paused||t>=seasonEnd(s))return 0;
 s.testTop100Done??={};let total=0;
 for(let region of ['NA','EU']){
  if(s.testTop100Done[region]||!marketOpen(s,region,t)||!regionFresh(s,region,t))continue;
  let candidates=marketState(s,region).candidates.filter(c=>c.rank<=100&&!c.ambiguous&&c.name);
  if(!candidates.length)continue;
  let listed=0;
  for(let c of candidates){
   let previous=values(s.stocks).find(x=>stockRegion(x)===region&&rawStockName(x)===c.name&&['live','ipo'].includes(x.status));
   if(previous?.status==='live')continue;
   let a=s.ipos.find(i=>stockRegion(i)===region&&rawStockName(i)===c.name&&['pending','open'].includes(i.status));
   if(previous&&(!a||a.k!==previous.id))continue;
   if(!a){a={id:id(s),name:displayStockName(c.name,region),rawName:c.name,region,status:'pending',votes:[],bids:[]};s.ipos.push(a);}
   if(!previous){
    a.k=id(s);a.rank=c.rank;a.floor=ipoFloor(c.rank);a.pricing=IPO_PRICING;
    s.stocks[a.k]={id:a.k,name:displayStockName(c.name,region),rawName:c.name,region,rank:c.rank,status:'ipo',inventory:10000,supply:10000,loaned:0,initialInventory:10000,anchor:1,last:null,volume:0};
   }
   a.status='open';a.end=t;ipoClose(s,a,t);
   if(s.stocks[a.k].status==='live')listed++;
  }
  s.testTop100Done[region]=true;total+=listed;
  audit(s,'測試區域前百直接上市',{region,listed,eligible:candidates.length},t);
 }
 if(total)s.lastQuote=0;
 return total;
}
// A command has already passed the clock, auction and settlement phase.
function runMarketChecks(s,t){
 runConditions(s,t);risk(s,t);bankRisk(s,t);ensureBackstop(s,t);
}
export function afterCommand(s,t){
 syncAchievements(s,t);
 if(!s.paused){runMarketChecks(s,t);syncAchievements(s,t);}
}
export function tick(s,t,{force=false}={}){
 upgradeQuoteSettings(s);migrateTradePnl(s);migrateBank(s,t);accrueBank(s,t);isolateTestRecords(s,t);purgeTestRecords(s,t);syncAchievements(s,t);
 if(s.staggered){
  cancel(s,o=>!marketOpen(s,stockRegion(s.stocks[o.k]),t));
  for(let a of s.ipos.filter(a=>['open','pending'].includes(a.status)&&!marketOpen(s,stockRegion(a),t))){a.status='cancelled';a.bids=[];if(a.k&&s.stocks[a.k]?.status==='ipo')s.stocks[a.k].status='cancelled';}
  for(let c of s.conditions.filter(c=>c.status==='waiting'&&!marketOpen(s,stockRegion(s.stocks[c.k]),t)))c.status='cancelled';
 }
 if(t>=seasonEnd(s)){
  if(!s.settled){try{let closing=structuredClone(s);settle(closing,t,force);Object.assign(s,closing)}catch(e){
   if(!(e instanceof RuleError))throw e;
   // Only the disposable test season may be abandoned after the 30-minute deadline.
   if(!s.staggered&&s.month===TEST_MONTH&&t>=TEST_PURGE_AT){newSeason(s,t);return;}
   s.sourceError=e.message;return;
  }}
  if(!s.staggered&&month(t)!==s.month)newSeason(s,t);
  return;
 }
 recordDaily(s,t);
 listTestRegionalTop100(s,t);
 for(let a of s.ipos.filter(a=>a.status==='open'&&t>=a.end&&marketOpen(s,stockRegion(a),t)&&regionFresh(s,stockRegion(a),t)))ipoClose(s,a,t);
 if(!s.paused){cancel(s,o=>o.u==='mm'&&!regionFresh(s,stockRegion(s.stocks[o.k]),t));if(t-s.lastQuote>=QUOTE_STEP)quote(s,t);runMarketChecks(s,t);}
 recordDaily(s,t);syncAchievements(s,t);
}
export function assertState(s){for(let old of Object.values(s.trailing||{}))assertState(old);let total=s.mm+s.pool+(s.bank||0)+sum(values(s.users).map(a=>a.cash+sum(values(a.short).map(z=>z.collateral+z.proceeds))));invariant(total===s.issued,'資金帳本不平衡 '+total+' / '+s.issued);invariant(s.mm>=0&&s.pool>=0&&(s.bank||0)>=0&&available(s,'mm')>=0,'系統資金不足');for(let [u,a] of Object.entries(s.users)){invariant(a.cash>=0&&available(s,u)>=0,'玩家資金不足');for(let l of loans(a))invariant(Number.isSafeInteger(l.principal)&&l.principal>=0&&Number.isSafeInteger(l.interest)&&l.interest>=0,'銀行貸款帳本不平衡');for(let [k,q] of Object.entries(a.hold))invariant(q>=0&&lockedShares(s,u,k)<=q,'玩家股票不足');for(let [k,z] of Object.entries(a.short)){let os=coverOrders(s,u,k);invariant(sum(os.map(o=>o.q))<=z.q&&sum(os.map(o=>o.c))<=z.collateral&&sum(os.map(o=>o.p))<=z.proceeds,'回補鎖定額不平衡');}for(let o of active(s).filter(o=>o.u===u&&o.kind==='cover'))invariant(!!a.short[o.k],'回補委託無空單');}for(let x of values(s.stocks).filter(x=>['live','ipo'].includes(x.status))){invariant(x.inventory>=0&&lockedShares(s,'mm',x.id)+borrowReserved(s,x.id)<=x.inventory,'造市庫存不足');invariant(x.inventory+sum(values(s.users).map(a=>a.hold[x.id]||0))===x.supply,'股票帳本不平衡');invariant(x.loaned===sum(values(s.users).map(a=>a.short[x.id]?.q||0)),'借券帳本不平衡');}}
export const publicTrade=({buyOrder,sellOrder,...t})=>t;
// Last actual trade before today's Taipei midnight is the prior closing price.
export function previousCloses(s,t){
 const midnight=dayStart(t);
 const result=new Map();
 for(let i=s.trades.length-1;i>=0;i--){let trade=s.trades[i];if(trade.t<midnight&&!result.has(trade.k)&&Number.isFinite(trade.price)&&trade.price>0)result.set(trade.k,trade.price);}
 return result;
}
export function dailyPriceChange(stock,previousClose){
 const hasPrevious=Number.isFinite(previousClose)&&previousClose>0,hasTrade=Number.isFinite(stock.last);
 if(!hasPrevious||!hasTrade)return {previousClose:hasPrevious?previousClose:null,dailyChange:null,dailyChangePct:null};
 let change=stock.last-previousClose;
 return {previousClose,dailyChange:change,dailyChangePct:change/previousClose*100};
}
export function todayRealized(s,t){
 const result=new Map(),midnight=dayStart(t);
 const add=(u,pnl)=>{if(u==='mm')return;let r=result.get(u)||{total:0,missing:false};if(Number.isFinite(pnl))r.total+=pnl;else r.missing=true;result.set(u,r);};
 for(let i=s.trades.length-1;i>=0;i--){let trade=s.trades[i];if(trade.t<midnight||trade.t>t)continue;
  if(trade.kind==='cover'||trade.kind==='short/cover')add(trade.buyer,trade.buyerPnl);
  if(trade.kind!=='short'&&trade.kind!=='short/cover'&&trade.kind!=='IPO')add(trade.seller,trade.sellerPnl);
 }
 return result;
}
export function view(s,u,t){let accounts=Object.fromEntries(Object.entries(s.accounts).map(([id,a])=>[id,a.name]));accounts.mm='造市商';let closes=previousCloses(s,t),realized=todayRealized(s,t);let stocks=values(s.stocks).map(x=>({...x,region:stockRegion(x),rawName:rawStockName(x),...dailyPriceChange(x,closes.get(x.id)),...dailyRankChange(s,x,t),reference:mark(s,x.id,t),expected:expected(s,x.id),book:Object.fromEntries(['buy','sell'].map(side=>{let levels={};for(let o of book(s,x.id,side))levels[o.price]=(levels[o.price]||0)+o.q;return [side,Object.entries(levels).map(([price,q])=>({price:+price,q})).sort((a,b)=>side==='buy'?b.price-a.price:a.price-b.price).slice(0,20)]}))}));let users=Object.entries(s.users).map(([id,a])=>{let value=assets(s,id,t),base=a.daily?.base??value.equity;return {id,name:accounts[id],title:equippedTitle(s,id),...a,...value,score:value.equity-(a.rescueFunding||0),lifetimeBankruptcies:s.accounts[id].bankruptcies||0,creditLimit:id===u?creditLimit(s,id,t):undefined,dailyPnl:value.equity-base,dailyBase:base,dailyRealizedPnl:realized.get(id)?.missing?null:realized.get(id)?.total??0,available:available(s,id)}}).sort((a,b)=>b.score-a.score||b.equity-a.equity);return {month:s.month,cutoff:seasonEnd(s),test:s.month===TEST_MONTH,paused:s.paused,settled:s.settled,source:s.source,error:s.sourceError,markets:Object.fromEntries(REGIONS.map(r=>{let m=marketState(s,r);return [r,{source:m.source,error:m.sourceError,fresh:regionFresh(s,r,t),open:marketOpen(s,r,t),cutoff:marketCutoff(s,r),convergence:convergence(s,t,r),opens:Date.parse(s.month+'-01T00:00:00+08:00')+(s.staggered?REGION_OFFSET[r]:0)}]})),mm:s.mm,pool:s.pool,bank:s.bank,bankLoss:s.bankLoss,issued:s.issued,accounts,stocks,candidates:REGIONS.flatMap(r=>marketState(s,r).candidates.filter(c=>c.rank<=500).map(c=>({...c,region:r,ipoFloor:ipoFloor(c.rank)}))),ipos:s.ipos.map(a=>ipoView(s,a,u)),users,u,achievements:achievementRows(s,u),activeTitle:s.accounts[u]?.activeTitle??null,orders:u?s.orders.filter(o=>o.u===u):[],conditions:u?s.conditions.filter(c=>c.u===u):[],trades:s.trades.slice(-200).reverse().map(publicTrade),myTrades:u?s.trades.filter(t=>t.buyer===u||t.seller===u).slice(-100).reverse().map(publicTrade):[],history:s.history.filter(m=>m.month!==TEST_MONTH||s.staggered||t<TEST_PURGE_AT).map(({tradeLog,...m})=>m),now:t,settlementCap:SETTLEMENT_CAP,convergence:convergence(s,t),settings:s.settings};}
export function admin(s,d,t){switch(d.action){case'inject':{let n=int(d.amount,-1e10,1e10);fail(s.mm+n>=0,'資金不足');cancel(s,o=>o.u==='mm');s.mm+=n;s.issued+=n;break}case'pool':{let n=int(d.amount,-1e10,1e10);fail(s.pool+n>=0,'資金不足');s.pool+=n;s.issued+=n;break}case'pause':s.paused=!!d.value;cancel(s,o=>o.u==='mm');break;case'halt':{let x=get(s,d.k);x.halt=!!d.value;cancel(s,o=>o.k===d.k);break}case'resolve':{let x=get(s,d.k);let r=stockRegion(x),c=marketState(s,r).candidates.find(c=>c.name===String(d.name)&&!c.ambiguous);fail(c,'新名稱不存在或同名');fail(!values(s.stocks).some(y=>y.id!==x.id&&stockRegion(y)===r&&rawStockName(y)===c.name&&['live','ipo'].includes(y.status)),'已有相同標的');x.rawName=c.name;x.name=displayStockName(c.name,r);x.rank=c.rank;x.ambiguous=false;x.absent=false;x.missing=0;break}case'shares':{let x=get(s,d.k),n=int(d.amount,-1000000,1000000);cancel(s,o=>o.k===d.k&&o.u==='mm');fail(x.inventory+n>=borrowReserved(s,x.id)&&x.supply+n>0,'庫存不足或已有借券委託');x.inventory+=n;x.supply+=n;x.initialInventory+=n;break}case'settings':{let spread=Number(d.spread);fail(Number.isFinite(spread)&&spread>=1&&spread<=30,'價差不合法');s.settings={spread:spread/100,lot:int(d.lot,1,10000),depth:5,sensitivity:int(d.sensitivity,1,500)/100,levelSpacing:s.settings.levelSpacing??.02};s.lastQuote=0;break;}case'early-list':{eligible(s,t);let keys=Array.isArray(d.keys)?[...new Set(d.keys.map(String))]:[String(d.k)];fail(keys.length>0&&keys.length<=20,'請選擇股票');let opened=[];for(let k of keys){let x=get(s,k);if(x.status==='live')continue;fail(marketOpen(s,stockRegion(x),t),'該區已休市或尚未開市');fail(regionFresh(s,stockRegion(x),t),'沒有該區最新完整快照');let a=s.ipos.find(a=>a.k===k&&a.status==='open');fail(a&&x.status==='ipo'&&!x.ambiguous&&!x.absent,'股票不在有效認購中');fail(!a.bids.length,'已有認購單，不可直接提前上市');opened.push(a);}for(let a of opened){a.end=t;ipoClose(s,a,t);}if(opened.length)quote(s,t,opened.map(a=>a.k));break;}case'quote':quote(s,t);break;case'settle':tick(s,t,{force:true});break;default:throw new RuleError('未知管理操作')}audit(s,'管理員:'+d.action,{...d},t);}











// Production: each month has a distinct cash/share/bank ledger. The calendar
// month opens for AP while the preceding ledger remains alive for EU and NA.
function rememberSeasons(root,month,sources){
 for(const region of REGIONS){
  const season=sources?.[region]?.season;
  if(season==null||root.previousSeasons?.[region]?.month>month)continue;
  root.previousSeasons??={};
  root.previousSeasons[region]={month,season};
 }
}
export function prepareExchange(root,t){
 root.staggered=true;root.trailing??={};
 if(month(t)>root.month){
  const oldMonth=root.month,old={...root};delete old.trailing;
  old.accounts=structuredClone(root.accounts);
  old.history=[];old.audit=root.audit.filter(e=>e.t>=Date.parse(oldMonth+'-01T00:00:00+08:00'));old.rolloverAuditLength=old.audit.length;
  old.rolloverBankruptcies=Object.fromEntries(Object.entries(old.accounts).map(([u,a])=>[u,a.bankruptcies||0]));
  const next=fresh(t),accounts=structuredClone(root.accounts),history=root.history,trail=root.trailing;
  if(!root.settled)trail[oldMonth]=old;
  if(root.previousSeasons)next.previousSeasons={...root.previousSeasons};
  rememberSeasons(next,oldMonth,Object.fromEntries(REGIONS.map(r=>[r,regionSource(root,r)])));
  Object.assign(next,{staggered:true,trailing:trail,accounts,history,audit:[...root.audit],seq:root.seq,settings:{...root.settings},pnlVersion:1,achievementVersion:1,achievementCursor:0,achievementNames:[...(root.achievementNames||[])],testIsolationVersion:root.testIsolationVersion,testPurged:root.testPurged,testPurgeAt:root.testPurgeAt});
  for(let u of Object.keys(accounts))credit(next,u);
  if(oldMonth===TEST_MONTH){next.testIsolationVersion=0;isolateTestRecords(next,t);}
  for(let k of Object.keys(root))delete root[k];
  Object.assign(root,next);
  audit(root,'新賽季',{from:oldMonth,month:root.month},t);
 }
 return root;
}
export const ledgerFor=(root,m)=>!m||m===root.month?root:root.trailing?.[m];
export function exchangeMonths(root,t){
 return {current:root.month,active:[root,...values(root.trailing||{})].map(s=>({month:s.month,cutoff:seasonEnd(s),markets:Object.fromEntries(REGIONS.map(r=>[r,{open:marketOpen(s,r,t),cutoff:marketCutoff(s,r)}])),settlementError:s.sourceError?.includes('缺最終快照')?s.sourceError:null})),byRegion:Object.fromEntries(REGIONS.map(r=>[r,regionMonth(t,r)])),testPurgeAt:root.testPurgeAt||TEST_PURGE_AT};
}
function mergePreviousAchievements(root,old){
 for(let [u,a] of Object.entries(old.accounts)){
  let dest=root.accounts[u];if(!dest)continue;
  dest.bankruptcies=(dest.bankruptcies||0)+Math.max(0,(a.bankruptcies||0)-(old.rolloverBankruptcies?.[u]||0));
  const from=achievementBook(a),to=achievementBook(dest);to.peak=Math.max(to.peak,from.peak);
  for(let [key,z] of Object.entries(from.stocks)){
   let d=to.stocks[key];if(!d){to.stocks[key]=structuredClone(z);continue;}
   d.best=Math.max(d.best||0,z.best||0);
   if(z.earnedAt!=null&&(d.earnedAt==null||z.earnedAt<d.earnedAt))d.earnedAt=z.earnedAt;
   // Do not overwrite current-season net P&L.
  }
 }
 root.achievementNames=[...new Set([...(root.achievementNames||[]),...(old.achievementNames||[])])];
}
export function advanceExchange(root,t,{forceMonth=null,skipCurrent=false}={}){
 prepareExchange(root,t);
 for(let [m,old] of Object.entries(root.trailing)){
  if(m===TEST_MONTH)old.testTop100Enabled=true;
  tick(old,t,{force:forceMonth===m});
  if(old.settled){
   let result=old.history.find(h=>h.month===m);
   rememberSeasons(root,m,result?.sources);
   if(result&&!root.history.some(h=>h.month===m))root.history.push(result);
   if(m===TEST_MONTH){root.testPurgeAt=Math.max(TEST_PURGE_AT,t+HOUR);}
   else{mergePreviousAchievements(root,old);root.audit.push(...old.audit.slice(old.rolloverAuditLength||0));}
   delete root.trailing[m];
  }
 }
 if(root.month===TEST_MONTH)root.testTop100Enabled=true;
 if(!skipCurrent)tick(root,t,{force:forceMonth===root.month});
 // Only purge a completed test season, never a pending settlement.
 if(!root.trailing[TEST_MONTH]&&t>=(root.testPurgeAt||TEST_PURGE_AT)&&root.month!==TEST_MONTH&&!root.testPurged){
  rememberSeasons(root,TEST_MONTH,root.history.find(h=>h.month===TEST_MONTH)?.sources);
  root.history=root.history.filter(h=>h.month!==TEST_MONTH);root.audit=root.audit.filter(e=>e.t>=cutoff(TEST_MONTH)&&e.details?.month!==TEST_MONTH);root.testPurged=true;
 }
}
export function exchangeView(root,selected,u,t){
 let ledger=ledgerFor(root,selected)||root;
 let v=view(ledger,ledger.users[u]?u:null,t);
 v.u=u;v.accounts=Object.fromEntries(Object.entries(root.accounts).map(([k,a])=>[k,a.name]));v.accounts.mm='造市商';
 v.history=root.history.map(({tradeLog,...h})=>h);
 return {...v,seasons:exchangeMonths(root,t)};
}
