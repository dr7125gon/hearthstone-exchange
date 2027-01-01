import { p,get,move,transfer } from '../state/ledger.js';
import { available,lockedShares,cancel } from '../state/orderbook.js';
import { int,fail,stockRegion } from '../core/util.js';
import { dayStart,DAY,marketOpen,marketCutoff } from '../core/time.js';
import { mark } from '../market/pricing.js';
import { tradable } from '../market/access.js';
import { cover } from './short.js';
import { bankrupt } from './risk.js';
import { audit } from '../state/fresh.js';
import { clearDefaultDeliveries,recordDeliveryDefault } from '../state/stockLoans.js';

export const STOCK_LOAN_DAILY_RATE=0.005;
export function offerStock(s,u,k,q,t){
 tradable(s,k,t);const a=p(s,u);q=int(q,0,10000);
 fail(q <= (a.hold[k]||0)-(a.financeLoans?.[k]?.shares||0),'僅可出借未融資的自有股票');
 a.lendOffer??={};
 if(q)a.lendOffer[k]=q;else delete a.lendOffer[k];
 audit(s,'出借券設定',{u,k,q},t);
}
// Loan proceeds remain frozen. Fees are real cash transferred to an
// opt-in lender, never minted; unfilled lend offers do not lock shares.
export function playerLoanAvailable(s,k,index=null,exclude=null){
 return Object.entries(s.users).reduce((n,[owner,a])=>n+(owner===exclude||a.bankrupt?0:Math.min(a.lendOffer?.[k]||0,Math.max(0,(a.hold[k]||0)-(index?index.lockedShares(owner,k):lockedShares(s,owner,k))-(a.financeLoans?.[k]?.shares||0)))),0);
}
export function borrowStockNow(s,u,k,t){
 tradable(s,k,t);const z=p(s,u).short[k];
 fail(z?.naked&&z.nakedDeadline>t&&!z.forced,'沒有待交割的日內空單');
 const before=z.naked;convert(s,u,k,z,t);
 fail((z.naked||0)<before,'目前沒有足夠可借券源或借券費');
}
function convert(s,u,k,z,t){
 const x=get(s,k),price=mark(s,k,t),unit=Math.max(1,Math.ceil(price*STOCK_LOAN_DAILY_RATE));
 for(const [owner,a] of Object.entries(s.users)){
  if(owner===u||a.bankrupt)continue;
  const q=Math.min(z.naked||0,a.lendOffer?.[k]||0,
    Math.max(0,(a.hold[k]||0)-lockedShares(s,owner,k)-(a.financeLoans?.[k]?.shares||0)),
    Math.floor(Math.max(0,available(s,u))/unit));
  if(!q)continue;
  move(s,owner,k,-q);a.lent??={};a.lent[k]=(a.lent[k]||0)+q;
  a.lendOffer[k]-=q;
  z.lenders??={};z.lenders[owner]=(z.lenders[owner]||0)+q;
  z.naked-=q;x.naked-=q;x.playerLoaned=(x.playerLoaned||0)+q;
  transfer(s,u,owner,q*unit);z.lenderFeeDay=dayStart(t);
  audit(s,'日內轉玩家借券',{u,owner,k,q,fee:q*unit},t);
  if(!z.naked)break;
 }
 if(!z.naked){delete z.naked;delete z.nakedDeadline;delete z.deliveryDefaultAt;}
}
export function processStockLoans(s,t){
 const day=dayStart(t);
 cancel(s,o=>o.intraday&&o.deadline<=t);
 // Existing overnight loans pay once per Taipei day. No fee is charged
 // for time after regional closing, and no synthetic loan may silently roll.
 for(const [u,a] of Object.entries(s.users)){
  if(a.bankrupt)continue;
  for(const [k,z] of Object.entries(a.short)){
   const x=get(s,k),open=marketOpen(s,stockRegion(x),t);
   if(x.status!=='live')continue;
   if(open&&Object.keys(z.lenders||{}).length && (z.lenderFeeDay??day)<day){
    const unit=Math.max(1,Math.ceil(mark(s,k,t)*STOCK_LOAN_DAILY_RATE));
    const days=Math.max(1,Math.floor((day-z.lenderFeeDay)/DAY));
    const cost=Object.values(z.lenders).reduce((n,q)=>n+q*unit*days,0);
    if(available(s,u)>=cost){
     for(const [owner,q] of Object.entries(z.lenders))transfer(s,u,owner,q*unit*days);
     z.lenderFeeDay=day;
    }else z.forced=true;
   }
   if(!z.naked||z.nakedDeadline>t)continue;
   cancel(s,o=>o.u===u&&o.k===k&&o.kind==='cover');
   if(z.deliveryDefaultAt==null){
    convert(s,u,k,z,t);
    if(z.naked)recordDeliveryDefault(s,u,k,z,t);
   }
   if(z.naked&&open&&!x.halt&&!x.ambiguous)cover(s,u,k,z.naked,t,true);
   if(a.short[k]?.naked){
    // There is no acceptable overnight naked balance: close the account
    // and transfer the undelivered obligation to clearing. Buyer claims
    // are preserved; maker inventory burns the temporary shares when possible.
    a.short[k].forced=true;
    bankrupt(s,u,t);
    if(a.bankrupt)break;
   }
  }
 }
 clearDefaultDeliveries(s);
}
