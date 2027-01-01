import { seasonEnd, marketOpen } from '../core/time.js';
import { values, stockRegion, sum, id } from '../core/util.js';
import { regionFresh } from '../state/regions.js';
import { writableOrder, available, active, cancel } from '../state/orderbook.js';
import { clearDefaultDeliveries } from '../state/stockLoans.js';
import { get } from '../state/ledger.js';
import { ref, mark, lazyMarketStats } from '../market/pricing.js';
import { makerBatch } from '../market/matching.js';

const BACKSTOP_LOT = 20,
  BACKSTOP_BID = 0.8,
  BACKSTOP_ASK = 1.2;
export const QUOTE_STEP = 60000;
function makerStocks(s, t, only = null) {
  if (s.paused || s.settled || t >= seasonEnd(s)) return [];
  return values(s.stocks)
    .filter(
      (x) =>
        x.status === 'live' &&
        !x.ambiguous &&
        !x.halt &&
        !x.absent &&
        marketOpen(s, stockRegion(x), t) &&
        regionFresh(s, stockRegion(x), t) &&
        (!only || only.includes(x.id)),
    )
    .sort((a, b) => a.rank - b.rank);
}
// Free only maker commitments, leaving at least one share on every other bid side
// if possible. No cash is injected and no player's order is changed.
function freeMakerCash(s, needed) {
  let lack = Math.max(0, needed - available(s, 'mm'));
  if (!lack) return;
  let bids = active(s).filter((o) => o.u === 'mm' && o.side === 'buy'),
    counts = new Map();
  for (let o of bids) counts.set(o.k, (counts.get(o.k) || 0) + 1);
  // Prefer giving up deeper regular bids; backstops are the last choice.
  bids.sort(
    (a, b) =>
      Number(!!a.backstop) - Number(!!b.backstop) ||
      a.price / Math.max(1, get(s, a.k).rank ? ref(get(s, a.k).rank) : a.price) -
        b.price / Math.max(1, get(s, b.k).rank ? ref(get(s, b.k).rank) : b.price),
  );
  for (let o of bids) {
    let keep = counts.get(o.k) === 1 ? 1 : 0,
      n = Math.min(o.q - keep, Math.ceil(lack / o.price));
    if (n <= 0) continue;
    o = writableOrder(s, o);
    o.q -= n;
    lack -= n * o.price;
    if (!o.q) counts.set(o.k, counts.get(o.k) - 1);
    if (lack <= 0) break;
  }
  s.orders = s.orders.filter((o) => o.q > 0);
}
export function ensureBackstop(s, t, only = null) {
  let stocks = makerStocks(s, t, only);
  if (!stocks.length) return;
  const bids = new Set(),
    asks = new Set();
  for (const o of s.orders) if (o.u === 'mm' && o.q > 0) (o.side === 'buy' ? bids : asks).add(o.k);
  const missingBids = stocks.filter((x) => !bids.has(x.id)),
    missingAsks = stocks.filter((x) => !asks.has(x.id));
  if (!missingBids.length && !missingAsks.length) return;
  const stats = lazyMarketStats(s);
  let missing = missingBids.map((x) => ({
    x,
    price: Math.max(1, Math.floor(mark(s, x.id, t, stats) * BACKSTOP_BID)),
  }));
  // Reserve enough for the backup bids whenever possible by reducing existing
  // deeper maker bids. If capital is severely scarce, quotes can be even farther away.
  let needed = sum(missing.map((o) => o.price * BACKSTOP_LOT));
  if (missing.length) freeMakerCash(s, needed);
  const batch = makerBatch(s, t);
  for (let i = 0; i < missing.length; i++) {
    let { x, price } = missing[i],
      budget = Math.max(0, batch.budget());
    if (!budget) break;
    let allocation =
      budget >= needed
        ? price * BACKSTOP_LOT
        : Math.max(1, Math.floor(budget / (missing.length - i)));
    needed -= price * BACKSTOP_LOT;
    if (allocation < 1) continue;
    price = Math.min(price, allocation);
    let q = Math.min(BACKSTOP_LOT, Math.floor(allocation / price));
    if (q > 0)
      batch.submit({ id: id(s), u: 'mm', k: x.id, side: 'buy', price, q, t, backstop: true });
  }
  for (let x of missingAsks) {
    let price = Math.max(2, Math.ceil(mark(s, x.id, t) * BACKSTOP_ASK)),
      q = Math.min(BACKSTOP_LOT, batch.inventory(x));
    if (q > 0)
      batch.submit({ id: id(s), u: 'mm', k: x.id, side: 'sell', price, q, t, backstop: true });
  }
}
export function quote(s, t, only = null) {
  cancel(s, (o) => o.u === 'mm' && (!only || only.includes(o.k)));
  clearDefaultDeliveries(s);
  if (s.paused || s.settled || t >= seasonEnd(s)) return;
  let stocks = makerStocks(s, t, only);
  ensureBackstop(s, t, only);
  const batch = makerBatch(s, t);
  for (let i = 0; i < s.settings.depth; i++) {
    const stats = lazyMarketStats(s);
    let spread = s.settings.spread / 2 + i * s.settings.levelSpacing,
      lot = s.settings.lot * (i + 1);
    let plan = stocks.map((x) => {
      let base = mark(s, x.id, t, stats),
        bp = Math.max(1, Math.floor(base * (1 - spread))),
        ap = Math.max(bp + 1, Math.ceil(base * (1 + spread)));
      return { x, bp, ap, q: 0 };
    });
    // Fund the nearest price layer first across all stocks. If the cash pool cannot
    // fund the entire layer, reduce every stock's lot equally rather than let rank order exhaust cash.
    let budget = Math.max(0, batch.budget()),
      needed = sum(plan.map((a) => a.bp * lot)),
      ratio = needed ? Math.min(1, budget / needed) : 0;
    for (let a of plan) a.q = Math.floor(lot * ratio);
    let left = budget - sum(plan.map((a) => a.bp * a.q));
    for (let a of plan.slice().sort((a, b) => a.bp - b.bp || a.x.rank - b.x.rank))
      if (a.q < lot && left >= a.bp) {
        a.q++;
        left -= a.bp;
      }
    for (let { x, bp, ap, q } of plan) {
      let buy = Math.min(q, Math.floor(batch.budget() / bp));
      if (buy > 0) batch.submit({ id: id(s), u: 'mm', k: x.id, side: 'buy', price: bp, q: buy, t });
      let sell = Math.min(lot, batch.inventory(x));
      if (sell > 0)
        batch.submit({ id: id(s), u: 'mm', k: x.id, side: 'sell', price: ap, q: sell, t });
    }
  }
  if (!only) s.lastQuote = t;
}
