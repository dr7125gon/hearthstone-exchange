import {syncAchievements,stockAchievementResult,achievementBook,equippedTitle,achievementRows} from "./engine/features/achievements.js";
import {cancel,book,available,borrowReserved} from "./engine/state/orderbook.js";
import {audit,fresh,credit} from "./engine/state/fresh.js";
import {regionCode,fail,values,stockRegion,rawStockName,sum,owns,id,displayStockName,int} from "./engine/core/util.js";
import {marketState,regionFresh} from "./engine/state/regions.js";
import {marketCutoff,snapshotMonth,seasonEnd,month,cutoff,marketOpen,regionMonth,dayStart,REGION_OFFSET} from "./engine/core/time.js";
import {rememberRankClose,sameNameCandidates,dailyRankChange} from "./engine/market/snapshot.js";
import {HOUR,REGIONS,MILLION,TEST_MONTH,TEST_PURGE_AT,IPO_PRICING,SETTLEMENT_CAP} from "./engine/core/constants.js";
import {accrueBank,bankDebt,payAll} from "./engine/state/loans.js";
import {held,weight,settlementRate,ipoFloor,mark,expected,convergence} from "./engine/market/pricing.js";
import {get} from "./engine/state/ledger.js";
import {logBankruptcy,writeOff,risk,bankRisk} from "./engine/features/risk.js";
import {assertState} from "./engine/state/invariants.js";
import {ipoClose,ipoView} from "./engine/features/ipo.js";
import {upgradeQuoteSettings,QUOTE_STEP,quote,ensureBackstop} from "./engine/features/maker.js";
import {recordDaily} from "./engine/features/daily.js";
import {runConditions} from "./engine/features/conditions.js";
import {assets} from "./engine/market/valuation.js";
import {creditLimit} from "./engine/features/lending.js";
import {eligible} from "./engine/market/access.js";
export * from "./engine/index.js";

function defaultShort(s,u,k,t){let a=s.users[u],z=a.short[k];if(!z)return; // delisting: borrow closes with zero claim; no shares returned because issued shares are void.
a.cash+=z.collateral+z.proceeds;delete a.short[k];}
function delist(s,x,t){migrateTradePnl(s);syncAchievements(s,t);cancel(s,o=>o.k===x.id);for(let a of s.ipos.filter(a=>a.k===x.id&&a.status==='open')){a.status='cancelled';a.bids=[]}for(let u of Object.keys(s.users)){let a=s.users[u],q=a.hold[x.id]||0,basis=a.basis?.[x.id],z=a.short[x.id];if(q&&Number.isFinite(basis))stockAchievementResult(s,u,x.name,'fan',-q*basis,s.month,t);if(z)stockAchievementResult(s,u,x.name,'anti',z.proceeds,s.month,t);delete s.users[u].hold[x.id];delete s.users[u].basis?.[x.id];defaultShort(s,u,x.id,t);}for(let c of s.conditions.filter(c=>c.k===x.id&&c.status==='waiting'))c.status='cancelled';x.inventory=0;x.loaned=0;x.status='delisted';x.last=0;audit(s,'下市',{k:x.id},t)}
export function applySnapshot(s,v,t){
 let region=regionCode(v.region||'AP'),m=marketState(s,region,true);
 fail(v.end<=t+60000&&(t-v.end<=30*60000||s.staggered&&t>=marketCutoff(s,region)&&v.end>=marketCutoff(s,region)-10*60000&&v.end<marketCutoff(s,region)),'快照時間異常或過舊');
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
  fail(initialCash+longPaid+shortReleased-shortPaid-bankPaid-forfeited===a.cash,'結算現金不平衡');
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
export function tick(s,t,{force=false}={}){
 upgradeQuoteSettings(s);migrateTradePnl(s);migrateBank(s,t);accrueBank(s,t);isolateTestRecords(s,t);purgeTestRecords(s,t);syncAchievements(s,t);
 if(s.staggered){
  cancel(s,o=>!marketOpen(s,stockRegion(s.stocks[o.k]),t));
  for(let a of s.ipos.filter(a=>['open','pending'].includes(a.status)&&!marketOpen(s,stockRegion(a),t))){a.status='cancelled';a.bids=[];if(a.k&&s.stocks[a.k]?.status==='ipo')s.stocks[a.k].status='cancelled';}
  for(let c of s.conditions.filter(c=>c.status==='waiting'&&!marketOpen(s,stockRegion(s.stocks[c.k]),t)))c.status='cancelled';
 }
 if(t>=seasonEnd(s)){
  if(!s.settled){try{let closing=structuredClone(s);settle(closing,t,force);Object.assign(s,closing)}catch(e){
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
 if(!s.paused){cancel(s,o=>o.u==='mm'&&!regionFresh(s,stockRegion(s.stocks[o.k]),t));if(t-s.lastQuote>=QUOTE_STEP)quote(s,t);runConditions(s,t);risk(s,t);bankRisk(s,t);ensureBackstop(s,t);}
 recordDaily(s,t);syncAchievements(s,t);
}
function newSeason(s,t){
 let old=s.month,next=fresh(t);
 Object.assign(next,{accounts:s.accounts,history:s.history,audit:s.audit,seq:s.seq,pnlVersion:1,achievementVersion:1,achievementCursor:0,achievementNames:s.achievementNames,testIsolationVersion:s.testIsolationVersion,testPurged:s.testPurged});
 for(let u of Object.keys(next.accounts))credit(next,u);
 if(old===TEST_MONTH){next.testIsolationVersion=0;isolateTestRecords(next,t);}
 audit(next,'新賽季',{from:old,month:next.month},t);
 purgeTestRecords(next,t);Object.assign(s,next);
}
// Production: each month has a distinct cash/share/bank ledger. The calendar
// month opens for AP while the preceding ledger remains alive for EU and NA.
export function prepareExchange(root,t){
 root.staggered=true;root.trailing??={};
 if(month(t)>root.month){
  const oldMonth=root.month,old={...root};delete old.trailing;
  old.accounts=structuredClone(root.accounts);
  old.history=[];old.audit=root.audit.filter(e=>e.t>=Date.parse(oldMonth+'-01T00:00:00+08:00'));old.rolloverAuditLength=old.audit.length;
  old.rolloverBankruptcies=Object.fromEntries(Object.entries(old.accounts).map(([u,a])=>[u,a.bankruptcies||0]));
  const next=fresh(t),accounts=structuredClone(root.accounts),history=root.history,trail=root.trailing;
  if(!root.settled)trail[oldMonth]=old;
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
  root.history=root.history.filter(h=>h.month!==TEST_MONTH);root.audit=root.audit.filter(e=>e.t>=cutoff(TEST_MONTH)&&e.details?.month!==TEST_MONTH);root.testPurged=true;
 }
}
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
export function exchangeView(root,selected,u,t){
 let ledger=ledgerFor(root,selected)||root;
 let v=view(ledger,ledger.users[u]?u:null,t);
 v.u=u;v.accounts=Object.fromEntries(Object.entries(root.accounts).map(([k,a])=>[k,a.name]));v.accounts.mm='造市商';
 v.history=root.history.map(({tradeLog,...h})=>h);
 return {...v,seasons:exchangeMonths(root,t)};
}
export function admin(s,d,t){switch(d.action){case'inject':{let n=int(d.amount,-1e10,1e10);fail(s.mm+n>=0,'資金不足');cancel(s,o=>o.u==='mm');s.mm+=n;s.issued+=n;break}case'pool':{let n=int(d.amount,-1e10,1e10);fail(s.pool+n>=0,'資金不足');s.pool+=n;s.issued+=n;break}case'pause':s.paused=!!d.value;cancel(s,o=>o.u==='mm');break;case'halt':{let x=get(s,d.k);x.halt=!!d.value;cancel(s,o=>o.k===d.k);break}case'resolve':{let x=get(s,d.k);let r=stockRegion(x),c=marketState(s,r).candidates.find(c=>c.name===String(d.name)&&!c.ambiguous);fail(c,'新名稱不存在或同名');fail(!values(s.stocks).some(y=>y.id!==x.id&&stockRegion(y)===r&&rawStockName(y)===c.name&&['live','ipo'].includes(y.status)),'已有相同標的');x.rawName=c.name;x.name=displayStockName(c.name,r);x.rank=c.rank;x.ambiguous=false;x.absent=false;x.missing=0;break}case'shares':{let x=get(s,d.k),n=int(d.amount,-1000000,1000000);cancel(s,o=>o.k===d.k&&o.u==='mm');fail(x.inventory+n>=borrowReserved(s,x.id)&&x.supply+n>0,'庫存不足或已有借券委託');x.inventory+=n;x.supply+=n;x.initialInventory+=n;break}case'settings':{let spread=Number(d.spread);fail(Number.isFinite(spread)&&spread>=1&&spread<=30,'價差不合法');s.settings={spread:spread/100,lot:int(d.lot,1,10000),depth:5,sensitivity:int(d.sensitivity,1,500)/100,levelSpacing:s.settings.levelSpacing??.02};s.lastQuote=0;break;}case'early-list':{eligible(s,t);let keys=Array.isArray(d.keys)?[...new Set(d.keys.map(String))]:[String(d.k)];fail(keys.length>0&&keys.length<=20,'請選擇股票');let opened=[];for(let k of keys){let x=get(s,k);if(x.status==='live')continue;fail(marketOpen(s,stockRegion(x),t),'該區已休市或尚未開市');fail(regionFresh(s,stockRegion(x),t),'沒有該區最新完整快照');let a=s.ipos.find(a=>a.k===k&&a.status==='open');fail(a&&x.status==='ipo'&&!x.ambiguous&&!x.absent,'股票不在有效認購中');fail(!a.bids.length,'已有認購單，不可直接提前上市');opened.push(a);}for(let a of opened){a.end=t;ipoClose(s,a,t);}if(opened.length)quote(s,t,opened.map(a=>a.k));break;}case'quote':quote(s,t);break;case'settle':tick(s,t,{force:true});break;default:throw Error('未知管理操作')}audit(s,'管理員:'+d.action,{...d},t);}
