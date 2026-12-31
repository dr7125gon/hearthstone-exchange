import { HOUR, STEP } from '../core/constants.js';
import { lazyMarketStats } from '../market/pricing.js';
import { accountEquity } from '../market/valuation.js';

// Persist the previous observed closing equity in Taipei time. Existing accounts
// get a baseline on first observation after upgrade; no historical prices are invented.
export function recordDaily(s, t) {
  const date = new Date(t + 8 * HOUR).toISOString().slice(0, 10);
  const stats = lazyMarketStats(s);
  for (let [u, a] of Object.entries(s.users)) {
    let equity = accountEquity(s, u, t, stats);
    let d = a.daily;
    if (!d) a.daily = { date, base: equity, baseTime: t, last: equity, lastTime: t, history: [] };
    else if (d.date !== date) {
      d.history ??= [];
      d.history.push({
        date: d.date,
        base: d.base,
        baseTime: d.baseTime ?? null,
        close: d.last,
        pnl: d.last - d.base,
      });
      d.date = date;
      d.base = d.last;
      d.baseTime = d.lastTime ?? null;
      d.last = equity;
      d.lastTime = t;
    } else {
      if (
        d.last !== equity ||
        !d.lastTime ||
        Math.floor(t / STEP) !== Math.floor(d.lastTime / STEP)
      )
        d.lastTime = t;
      d.last = equity;
    }
  }
}
