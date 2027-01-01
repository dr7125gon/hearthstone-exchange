import { marketCutoff } from '../core/time.js';
import { HOUR, SETTLEMENT_CAP } from '../core/constants.js';
import { get } from '../state/ledger.js';
import { stockRegion, sum, values } from '../core/util.js';

export const weight = (r) => (r > 0 ? (r <= 50 ? 3 : 1) / Math.sqrt(r) : 0);
export const ref = (r) => Math.max(1, Math.round(1000 * weight(r)));
export const ipoFloor = (r) => Math.max(10, Math.min(100, Math.round(ref(r) * 0.1)));
export const convergence = (s, t, r = 'AP') =>
  Math.max(0, Math.min(1, 1 - (marketCutoff(s, r) - t) / (24 * HOUR)));
export function mark(s, k, t = Date.now(), stats) {
  const x = get(s, k);
  const base =
    ref(x.rank || 2001) *
    x.anchor *
    Math.exp((s.settings.sensitivity * (x.initialInventory - x.inventory - x.loaned)) / x.supply);
  const blend = convergence(s, t, stockRegion(x));
  const target =
    blend && x.status === 'live' && !x.absent && !x.ambiguous ? expected(s, k, null, stats) : null;
  return Math.max(1, Math.round(target === null ? base : base * (1 - blend) + target * blend));
}
// Cap the payout coefficient; it never distributes more than the existing pool.
export const settlementRate = (pool, denom) =>
  denom > 0 ? Math.min(SETTLEMENT_CAP, pool / denom) : 0;
export const held = (s, k) => sum(values(s.users).map((a) => a.hold[k] || 0));
export function holdings(s) {
  const totals = new Map();
  for (const a of values(s.users))
    for (const [k, q] of Object.entries(a.hold)) totals.set(k, (totals.get(k) || 0) + q);
  return (k) => totals.get(k) || 0;
}
// Used only while holdings and ranks are fixed. Keep the stock iteration
// order identical to scalar pricing so rounding near the cap stays stable.
// Daily equity and achievement passes may need no estimates at all.
// Defer the aggregate until the first position needs a settlement mark.
export function lazyMarketStats(s) {
  let stats;
  return {
    get total() {
      return (stats ??= marketStats(s)).total;
    },
  };
}
export function marketStats(s) {
  const shares = holdings(s);
  let total = 0;
  for (const x of values(s.stocks))
    if ((x.status === 'live' || x.status === 'ipo') && !x.absent && !x.ambiguous)
      total += shares(x.id) * weight(x.rank);
  return { total };
}
export function expected(s, k, r = null, stats) {
  let x = get(s, k);
  if (x.status === 'delisted' || x.status === 'settled') return 0;
  if (r === null && (x.absent || x.ambiguous)) return 0;
  let w = weight(r ?? x.rank);
  if (!w) return 0;
  let total =
    stats && r === null
      ? stats.total
      : sum(
          values(s.stocks)
            .filter((y) => y.status === 'live' || y.status === 'ipo')
            .map(
              (y) =>
                held(s, y.id) * (y.id === k ? w : y.absent || y.ambiguous ? 0 : weight(y.rank)),
            ),
        );
  return settlementRate(s.pool, total || w) * w;
}
