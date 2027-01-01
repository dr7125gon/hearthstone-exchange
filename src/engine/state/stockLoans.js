import { move, get } from './ledger.js';
import { lockedShares, borrowReserved } from './orderbook.js';
import { audit } from './fresh.js';

// One permanent record per failed delivery, even if later covered.
export function recordDeliveryDefault(s,u,k,z,t){
 if(!z.naked||z.deliveryDefaultAt!=null)return;
 z.deliveryDefaultAt=t;
 const a=s.users[u],account=s.accounts[u];
 a.deliveryDefaults=(a.deliveryDefaults||0)+1;
 account.deliveryDefaults=(account.deliveryDefaults||0)+1;
 audit(s,'違約交割',{u,k,q:z.naked},t);
}

export const beneficial = (a,k)=>(a.hold[k]||0)+(a.lent?.[k]||0);
export function reduceClaim(s, owner,k,q){
 const a=s.users[owner];a.lent[k]-=q;
 if(!a.lent[k])delete a.lent[k];
}
export function openIntraday(s,k,z,q,deadline){
 const x=get(s,k);x.naked=(x.naked||0)+q;
 z.naked=(z.naked||0)+q;z.nakedDeadline=deadline;
}
// Returned shares extinguish temporary deliveries before returning to actual lenders.
export function returnShares(s,k,z,q){
 const x=get(s,k);let left=q;
 const n=Math.min(left,z.naked||0);
 if(n){z.naked-=n;x.naked-=n;left-=n;if(!z.naked){delete z.naked;delete z.nakedDeadline;delete z.deliveryDefaultAt;}}
 for(const [u,count] of Object.entries(z.lenders||{})){
  const n=Math.min(left,count);if(!n)continue;
  move(s,u,k,n);reduceClaim(s,u,k,n);z.lenders[u]-=n;x.playerLoaned-=n;left-=n;
  if(!z.lenders[u])delete z.lenders[u];
 }
 if(left)move(s,'mm',k,left);
 x.loaned-=q;
}
// When a zero-balance borrower defaults, keep the clearing obligation until
// maker actually acquires/returns a share. Never confiscate the buyer's shares.
export function defaultStockLoan(s,k,z){
 const x=get(s,k);const n=z.naked||0;
 if(n){x.naked-=n;x.failedNaked=(x.failedNaked||0)+n;}
 for(const [u,q] of Object.entries(z.lenders||{})){
  x.defaultLenders??={};x.defaultLenders[u]=(x.defaultLenders[u]||0)+q;x.playerLoaned-=q;
 }
 x.loaned-=z.q;
}
// Bankrupt lender forfeits claims to maker. Existing borrower survives;
// the loan becomes a grandfathered maker loan.
export function forfeitLender(s,u){
 for(const a of Object.values(s.users))for(const [k,z] of Object.entries(a.short)){
  const q=z.lenders?.[u]||0;if(!q)continue;
  delete z.lenders[u];get(s,k).playerLoaned-=q;
 }
 for(const x of Object.values(s.stocks))if(x.defaultLenders?.[u])delete x.defaultLenders[u];
 const a=s.users[u];delete a.lent;delete a.lendOffer;
}
export function clearDefaultDeliveries(s){
 for(const x of Object.values(s.stocks)){
  if(x.status!=='live'||(!x.failedNaked&&!Object.keys(x.defaultLenders||{}).length))continue;
  let free=Math.max(0,x.inventory-lockedShares(s,'mm',x.id)-borrowReserved(s,x.id));
  const burn=Math.min(free,x.failedNaked||0);
  if(burn){x.inventory-=burn;x.failedNaked-=burn;free-=burn;}
  for(const [u,q] of Object.entries(x.defaultLenders||{})){
   const n=Math.min(free,q);if(!n)continue;
   x.inventory-=n;move(s,u,x.id,n);reduceClaim(s,u,x.id,n);free-=n;
   x.defaultLenders[u]-=n;if(!x.defaultLenders[u])delete x.defaultLenders[u];
  }
 }
}
