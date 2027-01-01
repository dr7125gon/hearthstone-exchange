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
  for (const o of s.orders) if (o.q > 0 && o.k === k && o.kind === 'short' && !o.intraday) shares += o.q;
  return shares;
}
// One outstanding loan consumes one unit of finite maker lending capacity,
// even when the borrowed shares were sold back to the maker. Resting orders
// reserve capacity; a cover releases capacity only after an actual fill.
export const makerLoaned = x => x.loaned - (x.naked||0) - (x.playerLoaned||0);
export const makerBorrowLimit = (x) => Math.floor(x.supply * 0.5);
export function makerBorrowFree(s, k, reserved = borrowReserved(s, k)) {
  const x = s.stocks[k];
  return Math.max(0, Math.min(x.inventory - reserved, makerBorrowLimit(x) - makerLoaned(x) - reserved));
}
export const intradayReserved = (s,k) => s.orders.filter(o=>o.q>0&&o.k===k&&o.kind==='short'&&o.intraday).reduce((n,o)=>n+o.q,0);
export const intradayFree = (s,k,reserved=intradayReserved(s,k)) => Math.max(0,Math.floor(s.stocks[k].supply*0.5)-(s.stocks[k].naked||0)-(s.stocks[k].failedNaked||0)-reserved);
export const coverOrders = (s, u, k) =>
  s.orders.filter((o) => o.q > 0 && o.u === u && o.k === k && o.kind === 'cover');
export const available = (s, u) => cash(s, u) - lockedCash(s, u);
const priority = (side) => (a, b) =>
  (side === 'buy' ? b.price - a.price : a.price - b.price) || Number(a.id) - Number(b.id);
export function book(s, k, side) {
  return s.orders.filter((o) => o.q > 0 && o.k === k && o.side === side).sort(priority(side));
}
export function cancel(s, selector) {
  const keep = s.orders.filter((o) => !selector(o));
  if (keep.length !== s.orders.length) s.orders = keep;
}

// Add newly resting quotes between observations. Rebuild after fills or cancellations.
export function orderIndex(s) {
  const byUser = new Map(),
    byStock = new Map(),
    locked = new Map(),
    shares = new Map(),
    borrowed = new Map(), intraday = new Map();
  const add = (map, key, q) => map.set(key, (map.get(key) || 0) + q);
  function append(o) {
    if (o.q <= 0) return;
    if (!byUser.has(o.u)) byUser.set(o.u, []);
    byUser.get(o.u).push(o);
    if (!byStock.has(o.k)) byStock.set(o.k, { buy: [], sell: [] });
    byStock.get(o.k)[o.side].push(o);
    sorted.delete(byStock.get(o.k)[o.side]);
    add(locked, o.u, reserve(o));
    if (o.kind === 'short') add(o.intraday?intraday:borrowed, o.k, o.q);
    else if (o.side === 'sell' && o.kind!=='short') {
      if (!shares.has(o.u)) shares.set(o.u, new Map());
      add(shares.get(o.u), o.k, o.q);
    }
  }
  const sorted = new Set();
  for (const o of s.orders) append(o);
  for (const ipo of s.ipos)
    if (ipo.status === 'open') for (const b of ipo.bids) add(locked, b.u, b.q * b.price);
  return {
    append,
    orders: (u) => byUser.get(u) || [],
    available: (u) => cash(s, u) - (locked.get(u) || 0),
    lockedShares: (u, k) => shares.get(u)?.get(k) || 0,
    borrowReserved: (k) => borrowed.get(k) || 0,
    intradayReserved: (k) => intraday.get(k) || 0,
    book(k, side) {
      const list = byStock.get(k)?.[side];
      if (!list) return [];
      if (!sorted.has(list)) {
        list.sort(priority(side));
        sorted.add(list);
      }
      return list;
    },
  };
}

// In a trading batch the order array is private but its existing entries
// may be frozen. Copy only an order that actually receives an amendment.
export function writableOrder(s, order) {
  if (!Object.isFrozen(order)) return order;
  const i = s.orders.indexOf(order);
  if (i < 0) throw Error('Order is no longer resting');
  return (s.orders[i] = { ...order });
}
