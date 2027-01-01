import { dailyBand,clampBand,inBand } from './priceLimit.js';
import { hold, get } from '../state/ledger.js';
import { book } from '../state/orderbook.js';
import { mark, riskReference } from './pricing.js';
import { bankDebt } from '../state/loans.js';
import { marketOpen } from '../core/time.js';
import { beneficial } from '../state/stockLoans.js';
import { stockRegion } from '../core/util.js';

function liquidation(s, u, k, index,t) {
  let q = hold(s, u, k),
    total = 0;
  for (let o of (index ? index.book(k, 'buy') : book(s, k, 'buy')).filter((o) => o.u !== u&&inBand(dailyBand(s,get(s,k),t),o.price))) {
    let n = Math.min(q, o.q);
    total += n * o.price;
    q -= n;
    if (!q) break;
  }
  return total;
}
export function collateralPrice(s, k, t, stats) {
  let x = get(s, k);
  if (x.absent || x.ambiguous || x.status !== 'live') return 0;
  const price = mark(s, k, t, stats);
  return Math.min(x.last ?? price, price);
}
export function safeEquity(s, u, t, stats) {
  let a = s.users[u],
    net = a.cash - bankDebt(a);
  for (const k of new Set([...Object.keys(a.hold),...Object.keys(a.lent||{})])) net += beneficial(a,k) * collateralPrice(s, k, t, stats);
  for (let [k, z] of Object.entries(a.short)) {
    let x = get(s, k);
    net += z.collateral + z.proceeds - z.q * Math.max(clampBand(dailyBand(s,x,t),mark(s,k,t,stats)),riskReference(s,k,t,stats));
  }
  return net;
}
// Daily marks and titles only need equity. Skip sorting the order book and
// building position reports unless the caller needs liquidation values.
export const accountEquity = (s, u, t, stats) => valueAccount(s, u, t, false, stats);
export const assets = (s, u, t = Date.now(), stats, index) =>
  valueAccount(s, u, t, true, stats, index);
function valueAccount(s, u, t, details, stats, index) {
  let a = s.users[u],
    equity = a.cash,
    liquid = a.cash,
    unrealizedPnl = 0,
    missingCost = false;
  let longPnl = details ? {} : null,
    shortPnl = details ? {} : null;
  for (const k of new Set([...Object.keys(a.hold),...Object.keys(a.lent||{})])) {
    const q=beneficial(a,k);
    let x = get(s, k),
      price = x.last ?? mark(s, k, t, stats),
      basis = a.basis?.[k];
    equity += q * price;
    if (!details) continue;
    liquid += liquidation(s, u, k, index,t); // lent stock is not immediately liquid
    let pnl = Number.isFinite(basis) ? q * (price - basis) : null;
    longPnl[k] = { price, pnl };
    if (pnl === null) missingCost = true;
    else unrealizedPnl += pnl;
  }
  for (let [k, z] of Object.entries(a.short)) {
    let price = riskReference(s, k, t, stats),
      pnl = z.proceeds - z.q * price;
    equity += z.collateral + pnl;
    if (!details) continue;
    shortPnl[k] = { price, pnl };
    unrealizedPnl += pnl;
    let q = z.q,
      cost = 0;
    for (let o of (index ? index.book(k, 'sell') : book(s, k, 'sell')).filter((o) => o.u !== u&&inBand(dailyBand(s,get(s,k),t),o.price))) {
      let n = Math.min(q, o.q);
      cost += n * o.price;
      q -= n;
      if (!q) break;
    }
    liquid += z.collateral + z.proceeds - cost - q * price;
  }
  let debt = bankDebt(a);
  if (!details) return equity - debt;
  return {
    grossEquity: equity,
    equity: equity - debt,
    liquid: liquid - debt,
    debt,
    unrealizedPnl: missingCost ? null : unrealizedPnl,
    longPnl,
    shortPnl,
  };
}
export const hasFrozen = (s, u, t) =>
  s.staggered &&
  [...Object.keys(s.users[u].hold), ...Object.keys(s.users[u].lent||{}), ...Object.keys(s.users[u].short)].some(
    (k) => !marketOpen(s, stockRegion(s.stocks[k]), t),
  );
