import {hold,get} from "../state/ledger.js";
import {book} from "../state/orderbook.js";
import {mark} from "./pricing.js";
import {bankDebt} from "../state/loans.js";
import {marketOpen} from "../core/time.js";
import {stockRegion} from "../core/util.js";

export function liquidation(s,u,k){let q=hold(s,u,k),total=0;for(let o of book(s,k,'buy').filter(o=>o.u!==u)){let n=Math.min(q,o.q);total+=n*o.price;q-=n;if(!q)break;}return total;}
export function collateralPrice(s,k,t){let x=get(s,k);if(x.absent||x.ambiguous||x.status!=='live')return 0;return Math.min(x.last??mark(s,k,t),mark(s,k,t));}
export function safeEquity(s,u,t){
 let a=s.users[u],net=a.cash-bankDebt(a);
 for(let [k,q] of Object.entries(a.hold))net+=q*collateralPrice(s,k,t);
 for(let [k,z] of Object.entries(a.short)){let x=get(s,k);net+=z.collateral+z.proceeds-z.q*Math.max(mark(s,k,t),x.last??0);}
 return net;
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
export const hasFrozen=(s,u,t)=>s.staggered&&[...Object.keys(s.users[u].hold),...Object.keys(s.users[u].short)].some(k=>!marketOpen(s,stockRegion(s.stocks[k]),t));
