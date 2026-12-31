import { cash } from './ledger.js';

export const active = (s) => s.orders.filter((o) => o.q > 0);
export const reserve = (o) =>
  o.kind === 'cover'
    ? Math.max(0, o.q * o.price - o.c - o.p)
    : o.side === 'buy' || o.kind === 'short'
      ? o.q * o.price
      : 0;

function lockedCash(s, u) {
  let orders = 0,
    bids = 0;
  for (const o of s.orders) if (o.q > 0 && o.u === u) orders += reserve(o);
  for (const i of s.ipos)
    if (i.status === 'open') for (const b of i.bids) if (b.u === u) bids += b.q * b.price;
  return orders + bids;
}
export function lockedShares(s, u, k) {
  let shares = 0;
  for (const o of s.orders)
    if (o.q > 0 && o.u === u && o.k === k && o.side === 'sell' && o.kind !== 'short') shares += o.q;
  return shares;
}
export function borrowReserved(s, k) {
  let shares = 0;
  for (const o of s.orders) if (o.q > 0 && o.k === k && o.kind === 'short') shares += o.q;
  return shares;
}
export const coverOrders = (s, u, k) =>
  s.orders.filter((o) => o.q > 0 && o.u === u && o.k === k && o.kind === 'cover');
export const available = (s, u) => cash(s, u) - lockedCash(s, u);
export function book(s, k, side) {
  return s.orders
    .filter((o) => o.q > 0 && o.k === k && o.side === side)
    .sort(
      (a, b) =>
        (side === 'buy' ? b.price - a.price : a.price - b.price) || Number(a.id) - Number(b.id),
    );
}
export function cancel(s, selector) {
  s.orders = s.orders.filter((o) => !selector(o));
}
