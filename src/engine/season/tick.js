import { REGIONS } from '../core/constants.js';
import { copyRecord } from '../core/copy.js';
import { RuleError } from '../core/util.js';
import { accrueBank } from '../state/loans.js';
import { purgeTestRecords, listTestRegionalTop100 } from './testPolicy.js';
import { syncAchievements } from '../features/achievements.js';
import { cancel } from '../state/orderbook.js';
import { marketOpen, seasonEnd, month } from '../core/time.js';
import { stockRegion } from '../core/util.js';
import { closeSeason } from './lifecycle.js';
import { canAbandonSeason } from '../core/policy.js';
import { rollover } from './rollover.js';
import { recordDaily } from '../features/daily.js';
import { regionFresh } from '../state/regions.js';
import { ipoClose } from '../features/ipo.js';
import { QUOTE_STEP, quote, ensureBackstop } from '../features/maker.js';
import { runConditions } from '../features/conditions.js';
import { processStockLoans } from '../features/stockLending.js';
import { risk, bankRisk } from '../features/risk.js';
import { ensureBand } from '../market/priceLimit.js';
import { repairJanuaryLiquidation } from '../features/liquidationCorrection.js';
import { initializeRiskPrices } from '../market/pricing.js';

function runMarketChecks(s, t) {
  processStockLoans(s,t);
  runConditions(s, t);
  risk(s, t);
  bankRisk(s, t);
  ensureBackstop(s, t);
}
export function afterCommand(s, t) {
  syncAchievements(s, t);
  if (!s.paused) {
    runMarketChecks(s, t);
    syncAchievements(s, t);
  }
}
export function tick(s, t, { force = false } = {}) {
  for(const x of Object.values(s.stocks))ensureBand(s,x,t);
  initializeRiskPrices(s,t);
  accrueBank(s, t);
  purgeTestRecords(s, t);
  syncAchievements(s, t);
  if (s.staggered) {
    // Avoid allocating a replacement book for open regions. Market state
    // is fixed until this synchronous clock phase completes.
    const closed = new Set(REGIONS.filter((r) => !marketOpen(s, r, t)));
    if (closed.size) cancel(s, (o) => closed.has(stockRegion(s.stocks[o.k])));
    for (let a of s.ipos.filter(
      (a) => ['open', 'pending'].includes(a.status) && !marketOpen(s, stockRegion(a), t),
    )) {
      a.status = 'cancelled';
      a.bids = [];
      if (a.k && s.stocks[a.k]?.status === 'ipo') s.stocks[a.k].status = 'cancelled';
    }
    for (let c of s.conditions.filter(
      (c) => c.status === 'waiting' && !marketOpen(s, stockRegion(s.stocks[c.k]), t),
    ))
      c.status = 'cancelled';
  }
  if (t >= seasonEnd(s)) {
    if (!s.settled) {
      try {
        // Settlement changes balances, orders and summaries, never historical
        // entries or candidate lists. Keep the rollback draft limited to mutable data.
        const { trades, audit, history, candidates, trailing, ...mutable } = s;
        const closing = {
          ...copyRecord(mutable),
          trades,
          audit: audit.slice(),
          history: history.slice(),
          candidates,
        };
        if (trailing) closing.trailing = trailing;
        closeSeason(closing, t, force);
        Object.assign(s, closing);
      } catch (e) {
        if (!(e instanceof RuleError)) throw e;
        // Only the disposable test season may be abandoned after the 30-minute deadline.
        if (canAbandonSeason(s, t)) {
          rollover(s, t);
          return;
        }
        s.sourceError = e.message;
        return;
      }
    }
    if (!s.staggered && month(t) !== s.month) rollover(s, t);
    return;
  }
  recordDaily(s, t);
  listTestRegionalTop100(s, t);
  for (let a of s.ipos.filter(
    (a) =>
      a.status === 'open' &&
      t >= a.end &&
      marketOpen(s, stockRegion(a), t) &&
      regionFresh(s, stockRegion(a), t),
  ))
    ipoClose(s, a, t);
  if (!s.paused) {
    repairJanuaryLiquidation(s,t);
    cancel(s,o=>o.intraday&&o.deadline<=t);
    const stale = new Set(REGIONS.filter((r) => !regionFresh(s, r, t)));
    if (stale.size) cancel(s, (o) => o.u === 'mm' && stale.has(stockRegion(s.stocks[o.k])));
    if (t - s.lastQuote >= QUOTE_STEP) quote(s, t);
    runMarketChecks(s, t);
  }
  recordDaily(s, t);
  syncAchievements(s, t);
}
