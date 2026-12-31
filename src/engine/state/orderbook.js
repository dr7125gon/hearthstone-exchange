import {sum} from "../core/util.js";
import {cash} from "./ledger.js";

export const active=s=>s.orders.filter(o=>o.q>0);
export const reserve=o=>o.kind==='cover'?Math.max(0,o.q*o.price-o.c-o.p):o.side==='buy'||o.kind==='short'?o.q*o.price:0;
export const lockedCash=(s,u)=>sum(active(s).filter(o=>o.u===u).map(reserve))+sum(s.ipos.filter(i=>i.status==='open').flatMap(i=>i.bids.filter(b=>b.u===u).map(b=>b.q*b.price)));
export const lockedShares=(s,u,k)=>sum(active(s).filter(o=>o.u===u&&o.k===k&&o.side==='sell'&&o.kind!=='short').map(o=>o.q));
export const borrowReserved=(s,k)=>sum(active(s).filter(o=>o.k===k&&o.kind==='short').map(o=>o.q));
export const coverOrders=(s,u,k)=>active(s).filter(o=>o.u===u&&o.k===k&&o.kind==='cover');
export const available=(s,u)=>cash(s,u)-lockedCash(s,u);
export function book(s,k,side){return active(s).filter(o=>o.k===k&&o.side===side).sort((a,b)=>(side==='buy'?b.price-a.price:a.price-b.price)||Number(a.id)-Number(b.id))}
export function cancel(s,selector){s.orders=s.orders.filter(o=>!selector(o));}
