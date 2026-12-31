import { marketCutoff } from '../core/time.js';
import { HOUR, SETTLEMENT_CAP } from '../core/constants.js';
import { get } from '../state/ledger.js';
import { stockRegion, sum, values } from '../core/util.js';

export const weight = (r) => (r > 0 ? (r <= 50 ? 3 : 1) / Math.sqrt(r) : 0);
export const ref = (r) => Math.max(1, Math.round(1000 * weight(r)));
export const ipoFloor = (r) => Math.max(10, Math.min(100, Math.round(ref(r) * 0.1)));
export const convergence = (s, t, r = 'AP') =>
  Math.max(0, Math.min(1, 1 - (marketCutoff(s, r) - t) / (24 * HOUR)));
export function mark(s, k, t = Date.now()) {
  const x = get(s, k);
  const base =
    ref(x.rank || 2001) *
    x.anchor *
    Math.exp((s.settings.sensitivity * (x.initialInventory - x.inventory - x.loaned)) / x.supply);
  const blend = convergence(s, t, stockRegion(x));
  const target = blend && x.status === 'live' && !x.absent && !x.ambiguous ? expected(s, k) : null;
  return Math.max(1, Math.round(target === null ? base : base * (1 - blend) + target * blend));
}
// Cap the payout coefficient; it never distributes more than the existing pool.
export const settlementRate = (pool, denom) =>
  denom > 0 ? Math.min(SETTLEMENT_CAP, pool / denom) : 0;
export const held = (s, k) => sum(values(s.users).map((a) => a.hold[k] || 0));
export function expected(s, k, r = null) {
  let x = get(s, k);
  if (x.status === 'delisted' || x.status === 'settled') return 0;
  if (r === null && (x.absent || x.ambiguous)) return 0;
  let w = weight(r ?? x.rank);
  if (!w) return 0;
  let total = sum(
    values(s.stocks)
      .filter((y) => y.status === 'live' || y.status === 'ipo')
      .map((y) => held(s, y.id) * (y.id === k ? w : y.absent || y.ambiguous ? 0 : weight(y.rank))),
  );
  return settlementRate(s.pool, total || w) * w;
}
