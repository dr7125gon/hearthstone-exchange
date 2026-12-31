import {mint} from "../state/ledger.js";
import {MILLION,TEST_MONTH,TEST_PURGE_AT,IPO_PRICING} from "../core/constants.js";
import {month,cutoff,seasonEnd,marketOpen} from "../core/time.js";
import {audit} from "../state/fresh.js";
import {owns,sum,values,stockRegion,rawStockName,id,displayStockName} from "../core/util.js";
import {syncAchievements} from "../features/achievements.js";
import {regionFresh,marketState} from "../state/regions.js";
import {ipoFloor} from "../market/pricing.js";
import {ipoClose} from "../features/ipo.js";

export function migrateBank(s,t){
 if(s.bankVersion===1)return;
 s.bankVersion=1;s.bank=0;mint(s,'bank',Object.keys(s.users).length*MILLION);s.bankLoss=0;
 for(let [u,a] of Object.entries(s.users)){
  a.creditLoan=null;a.financeLoans={};a.rescueFunding=0;a.marginCall=null;
  let records=s.audit.filter(e=>e.action==='破產'&&e.details?.u===u);
  a.bankruptcies=Math.max(a.bankrupt?1:0,records.filter(e=>month(e.t)===s.month).length);
  s.accounts[u].bankruptcies=Math.max(a.bankruptcies,records.length,s.accounts[u].bankruptcies||0);
 }
 audit(s,'銀行設立',{capital:s.bank},t);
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
export function isolateTestRecords(s,t){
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
export function purgeTestRecords(s,t){
 if(s.staggered||t<TEST_PURGE_AT||s.month===TEST_MONTH||s.testPurged)return;
 s.history=s.history.filter(h=>h.month!==TEST_MONTH);
 s.audit=s.audit.filter(e=>e.t>=cutoff(TEST_MONTH)&&e.details?.month!==TEST_MONTH);
 s.testPurged=true;
 audit(s,'測試賽季紀錄清除',{month:TEST_MONTH},t);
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
