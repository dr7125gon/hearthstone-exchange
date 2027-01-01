import { tradeDraft, commitTrade } from '../state/transaction.js';
import { tradable, openingAllowed } from '../market/access.js';
import { p, get, transfer, collateral } from '../state/ledger.js';
import { int, fail, sum, id, stockRegion } from '../core/util.js';
import {
  borrowReserved,
  makerBorrowFree, intradayFree,
  available,
  book,
  lockedShares,
  cancel,
  coverOrders,
  reserve,
} from '../state/orderbook.js';
import { route } from '../market/matching.js';
import { marketOpen, dayStart, DAY, marketCutoff } from '../core/time.js';

export function short(s, u, d, t) {
  return shortResult(s, u, d, t).filled;
}
export function shortResult(s, u, d, t) {
  const x = tradable(s, d.k, t),
    a = p(s, u),
    requested = int(d.q, 1, d.intraday ? 1000000 : 10000);
  fail(!a.short[d.k]?.forced&&!a.short[d.k]?.riskDeadline, '空單追繳或強制回補中，不可加空');
  openingAllowed(s, u, t);
  const market = d.type !== 'limit',
    price = market ? 0 : int(d.price, 1, 1e8),
    intraday=!!d.intraday,
    stockFree = intraday ? intradayFree(s,d.k) : makerBorrowFree(s, d.k);
  if(intraday) fail(makerBorrowFree(s,d.k)===0,'請先使用一般借券額度');
  if (!market) {
    if(!intraday) fail(requested <= stockFree, '造市商可借券額度不足');
    fail(available(s, u) >= requested * price, '自有保證金不足');
  }
  // Market orders are immediate-or-cancel: borrow only when actual buyers exist.
  let q = market
    ? Math.min(
        requested,
        stockFree,
        sum(
          book(s, d.k, 'buy')
            .filter((o) => o.u !== u)
            .map((o) => o.q),
        ),
      )
    : requested;
  if (!q) {
    return { orderId: id(s), filled: 0 };
  }
  const target = market ? tradeDraft(s, u, d.k) : s;
  if (
    !intraday && q >
    get(target, d.k).inventory - borrowReserved(target, d.k) - lockedShares(target, 'mm', d.k)
  )
    cancel(target, (o) => o.u === 'mm' && o.k === d.k && o.side === 'sell');
  let orderId = id(target);
  const filled = route(
    target,
    { id: orderId, u, k: d.k, side: 'sell', kind: 'short', q, price, t, ...(intraday?{intraday:true,deadline:Math.min(dayStart(t)+DAY,marketCutoff(s,stockRegion(x)))}:{}) },
    t,
    market,
  );
  if (market) {
    if (filled) commitTrade(s, target);
    else orderId = id(s);
  }
  return { orderId, filled };
}
export function margin(s, u, k, amount) {
  let a = p(s, u),
    z = a.short[k];
  fail(z, '沒有空單');
  amount = int(amount);
  fail(available(s, u) >= amount, '資金不足');
  transfer(s, u, collateral(z), amount);
}
export function cover(s, u, k, q, t, forced = false, d = {}) {
  return coverResult(s, u, k, q, t, forced, d).filled;
}
export function coverResult(s, u, k, q, t, forced = false, d = {}) {
  let x = get(s, k),
    a = p(s, u),
    z = a.short[k];
  fail(z, '無空單');
  if (!forced) tradable(s, k, t);
  else if (s.staggered && !marketOpen(s, stockRegion(x), t)) return { orderId: null, filled: 0 };
  let existing = coverOrders(s, u, k),
    free = z.q - sum(existing.map((o) => o.q));
  q = int(q, 1, forced ? Number.MAX_SAFE_INTEGER : 1000000);
  if (forced) q = Math.min(q, free);
  else fail(q <= free, '可回補股數不足（含未成交委託）');
  if (!q) return { orderId: null, filled: 0 };
  let c = z.collateral - sum(existing.map((o) => o.c)),
    p0 = z.proceeds - sum(existing.map((o) => o.p));
  let market = forced || d.type !== 'limit',
    price = market ? 0 : int(d.price, 1, 1e8);
  let o = {
    id: id(s),
    u,
    k,
    side: 'buy',
    kind: 'cover',
    ...(forced ? {playerOnly:true} : {}),
    q,
    price,
    t,
    c: q === free ? c : Math.floor((c * q) / free),
    p: q === free ? p0 : Math.floor((p0 * q) / free),
  };
  if (!market) fail(available(s, u) >= reserve(o), '回補可用資金不足');
  return { orderId: o.id, filled: route(s, o, t, market) };
}
