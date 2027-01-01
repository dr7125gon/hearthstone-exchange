import { tradeDraft, commitTrade } from '../state/transaction.js';
import { tradable, openingAllowed } from '../market/access.js';
import { p, hold } from '../state/ledger.js';
import { fail, int, id } from '../core/util.js';
import { writableOrder, available, lockedShares, cancel } from '../state/orderbook.js';
import { route, sliced } from '../market/matching.js';
import { shortResult, coverResult } from './short.js';
import { assertState } from '../state/invariants.js';

export function order(s, u, d, t) {
  return orderResult(s, u, d, t).filled;
}
export function orderResult(s, u, d, t) {
  tradable(s, d.k, t);
  p(s, u);
  const side = d.side;
  fail(side === 'buy' || side === 'sell', '買賣方向不合法');
  if (side === 'buy') openingAllowed(s, u, t);
  let q = int(d.q, 1, 1000000),
    market = d.type === 'market';
  let price = market ? 0 : int(d.price, 1, 1e8);
  if (side === 'buy' && !market) fail(available(s, u) >= q * price, '可用資金不足');
  if (side === 'sell') fail(hold(s, u, d.k) - lockedShares(s, u, d.k) >= q, '可用股票不足');
  const orderId = id(s);
  return { orderId, filled: route(s, { id: orderId, u, k: d.k, side, q, price, t }, t, market) };
}
// Reduce-only modifications retain time priority. Any price change or quantity increase
// is a new order, atomically replacing the previous one only if validation succeeds.
export function amendOrder(s, u, d, t) {
  let o = s.orders.find((o) => o.q > 0 && o.u === u && o.id === String(d.id));
  fail(o, '委託已成交或撤銷，請重新整理');
  fail(
    o.q === Number(d.oldQ) && o.price === Number(d.oldPrice),
    '委託已部分成交或修改，請重新開啟改單視窗',
  );
  tradable(s, o.k, t);
  p(s, u);
  let q = int(d.q, 1, o.kind === 'short' && !o.intraday ? 10000 : 1000000),
    price = int(d.price, 1, 1e8);
  if (price === o.price && q <= o.q) {
    if (q < o.q) {
      o = writableOrder(s, o);
      Object.assign(o, sliced(o, o.q - q));
      o.amendedAt = t;
    }
    return { orderId: o.id, filled: 0, retainedPriority: true };
  }
  const next = tradeDraft(s, u, o.k);
  revoke(next, u, o.id);
  const data = { k: o.k, side: o.side, type: 'limit', q, price, intraday:o.intraday };
  const { orderId, filled } =
    o.kind === 'short'
      ? shortResult(next, u, data, t)
      : o.kind === 'cover'
        ? coverResult(next, u, o.k, q, t, false, data)
        : orderResult(next, u, data, t);
  assertState(next);
  commitTrade(s, next);
  return { orderId, filled, retainedPriority: false };
}
export function revoke(s, u, oid) {
  fail(
    s.orders.some((o) => o.u === u && o.id === oid),
    '無此委託',
  );
  cancel(s, (o) => o.u === u && o.id === oid);
}
