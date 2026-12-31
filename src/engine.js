import {dayStart,seasonEnd,marketOpen,marketCutoff,REGION_OFFSET} from "./engine/core/time.js";
import {values,stockRegion,rawStockName,int,fail,displayStockName} from "./engine/core/util.js";
import {dailyRankChange} from "./engine/market/snapshot.js";
import {mark,expected,convergence,ipoFloor} from "./engine/market/pricing.js";
import {book,available,cancel,borrowReserved} from "./engine/state/orderbook.js";
import {assets} from "./engine/market/valuation.js";
import {equippedTitle,achievementRows} from "./engine/features/achievements.js";
import {creditLimit} from "./engine/features/lending.js";
import {TEST_MONTH,REGIONS,TEST_PURGE_AT,SETTLEMENT_CAP} from "./engine/core/constants.js";
import {marketState,regionFresh} from "./engine/state/regions.js";
import {ipoView,ipoClose} from "./engine/features/ipo.js";
import {ledgerFor,exchangeMonths} from "./engine/season/rollover.js";
import {get} from "./engine/state/ledger.js";
import {eligible} from "./engine/market/access.js";
import {quote} from "./engine/features/maker.js";
import {tick} from "./engine/season/tick.js";
import {audit} from "./engine/state/fresh.js";
export * from "./engine/index.js";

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
