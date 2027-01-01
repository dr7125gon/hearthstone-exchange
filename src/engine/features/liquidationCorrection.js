// One narrowly scoped incident repair, on the active ledger only. Original
// trades remain immutable; pay the continuing original sell order using only
// the minimum provable confiscated short escrow. Never mint or debit the
// already-bankrupt trader, and never recreate an amended/cancelled order.
import { available, writableOrder, lockedShares } from '../state/orderbook.js';
import { move, transfer, get } from '../state/ledger.js';
import { beneficial } from '../state/stockLoans.js';
import { repayOnSale } from '../state/loans.js';
import { audit } from '../state/fresh.js';
import { id } from '../core/util.js';
import { marketOpen } from '../core/time.js';

export function repairJanuaryLiquidation(s,t){
  if(s.month!=='2027-01'||s.settled||s.paused||s.audit.some(e=>e.action==='破產清算更正'&&e.details?.incident==='2027-01-01-AP-Nagitololz'))return 0;
  const seller=Object.keys(s.accounts).find(u=>s.accounts[u].name==='TIZS');
  const buyer=Object.keys(s.accounts).find(u=>s.accounts[u].name==='LastHopelolz');
  if(!seller||!buyer||!s.users[seller]||s.users[seller].bankrupt)return 0;
  const at=Date.parse('2027-01-01T18:28:21+08:00');
  const i=s.trades.findIndex(v=>v.t>=at&&v.t<at+1000&&v.buyer===buyer&&v.seller===seller&&v.kind==='cover'&&v.q===83&&v.price===2000&&s.stocks[v.k]?.name==='Nagitololz');
  if(i<0)return 0;
  const tr=s.trades[i],k=tr.k,x=get(s,k);
  if(x.region&&x.region!=='AP'||x.status!=='live'||x.halt||x.ambiguous||!marketOpen(s,'AP',t))return 0;
  const def=s.audit.find(e=>e.t===tr.t&&e.action==='借券違約'&&e.details?.u===buyer&&e.details.k===k);
  if(!def||!s.audit.some(e=>e.t===tr.t&&e.action==='破產'&&e.details?.u===buyer))return 0;
  const lastFailure=s.audit.filter(e=>e.t<tr.t&&e.action==='破產'&&e.details?.u===buyer).at(-1)?.t??0;
  let q=0, proceeds=0;
  for(const v of s.trades.slice(0,i+1)){
    if(v.t<=lastFailure||v.k!==k)continue;
    if(v.seller===buyer&&['short','short/cover'].includes(v.kind)){q+=v.q;proceeds+=v.q*v.price;}
    if(v.buyer===buyer&&['cover','short/cover'].includes(v.kind)){
      if(!Number.isSafeInteger(v.buyerPnl)||v.buyerPnlEstimated)return 0;
      q-=v.q;proceeds-=v.q*v.price+v.buyerPnl;
      if(q<0||proceeds<0)return 0;
    }
  }
  if(q!==def.details.shares||q<=0||proceeds<=0)return 0;
  // Short collateral began equal to proceeds, plus optional extra margin.
  // Proportional old covers cannot leave less collateral than proceeds.
  const escrow=2*proceeds;
  const o=s.orders.find(o=>o.id===tr.sellOrder&&o.u===seller&&o.k===k&&o.side==='sell'&&!o.kind&&o.price===tr.price&&o.t<=tr.t&&!o.amendedAt);
  if(!o)return 0;
  const n=Math.min(q,o.q,Math.floor(escrow/tr.price),Math.floor(available(s,'mm')/tr.price));
  if(n<=0||lockedShares(s,seller,k)>(s.users[seller].hold[k]||0))return 0;
  const a=s.users[seller],cost=n*tr.price,pnl=Number.isFinite(a.basis?.[k])?cost-n*a.basis[k]:null;
  transfer(s,'mm',seller,cost);
  move(s,seller,k,-n);move(s,'mm',k,n);
  if(!beneficial(a,k))delete a.basis?.[k];
  repayOnSale(s,seller,k,cost,t);
  const order=writableOrder(s,o);order.q-=n;s.orders=s.orders.filter(o=>o.q>0);
  // Not a new price discovery event; do not rewrite the live quote or risk signal.
  x.volume+=n;
  s.trades.push({id:id(s),k,buyer:'mm',seller,q:n,price:tr.price,t,kind:'liquidation-correction',sellerPnl:pnl,buyerPnl:null,sellOrder:tr.sellOrder,correctionFor:tr.id,defaultBuyer:buyer});
  audit(s,'破產清算更正',{incident:'2027-01-01-AP-Nagitololz',original:tr.id,buyer,seller,k,q:n,price:tr.price,escrowLowerBound:escrow,cost},t);
  return n;
}
