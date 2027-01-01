import { TEST_MONTH, TEST_PURGE_AT, IPO_PRICING } from '../core/constants.js';
import { sum, values, stockRegion, rawStockName, id, displayStockName } from '../core/util.js';
import { restoreAchievements, syncAchievements } from '../features/achievements.js';
import { cutoff, seasonEnd, marketOpen } from '../core/time.js';
import { audit } from '../state/fresh.js';
import { regionFresh, marketState } from '../state/regions.js';
import { ipoFloor } from '../market/pricing.js';
import { ipoClose } from '../features/ipo.js';

export function isolateTestRecords(s, t) {
  if (s.month === TEST_MONTH || s.testIsolationVersion === 1) return;
  // Upgrade an already-rolled-over database without touching current-season money, holdings or credentials.
  for (let [u, account] of Object.entries(s.accounts)) {
    let completed = s.history
      .filter((h) => h.month !== TEST_MONTH)
      .flatMap((h) => h.results || [])
      .filter((r) => r.u === u);
    account.bankruptcies =
      sum(completed.map((r) => r.bankruptcies ?? (r.bankrupt ? 1 : 0))) +
      (s.users[u]?.bankruptcies || 0);
    account.deliveryDefaults=sum(completed.map(r=>r.deliveryDefaults||0))+(s.users[u]?.deliveryDefaults||0);
    delete account.achievementBook;
    account.activeTitle = null;
  }
  s.achievementVersion = 0;
  s.achievementCursor = 0;
  s.achievementNames = [];
  s.testIsolationVersion = 1;
  restoreAchievements(s);
  syncAchievements(s, t);
}
export function purgeTestRecords(s, t, exchange = false) {
  // Never purge a previous ledger that still awaits settlement.
  if (
    (s.staggered && !exchange) ||
    s.trailing?.[TEST_MONTH] ||
    s.month === TEST_MONTH ||
    s.testPurged
  )
    return;
  if (t < (exchange ? s.testPurgeAt || TEST_PURGE_AT : TEST_PURGE_AT)) return;
  s.history = s.history.filter((h) => h.month !== TEST_MONTH);
  s.audit = s.audit.filter((e) => e.t >= cutoff(TEST_MONTH) && e.details?.month !== TEST_MONTH);
  s.testPurged = true;
  if (!exchange) audit(s, '測試賽季紀錄清除', { month: TEST_MONTH }, t);
}
// One-off test-only launch: never bypass IPO rules in an official season.
export function listTestRegionalTop100(s, t) {
  if (!s.testTop100Enabled || s.month !== TEST_MONTH || s.settled || s.paused || t >= seasonEnd(s))
    return 0;
  s.testTop100Done ??= {};
  let total = 0;
  for (let region of ['NA', 'EU']) {
    if (s.testTop100Done[region] || !marketOpen(s, region, t) || !regionFresh(s, region, t))
      continue;
    let candidates = marketState(s, region).candidates.filter(
      (c) => c.rank <= 100 && !c.ambiguous && c.name,
    );
    if (!candidates.length) continue;
    let listed = 0;
    for (let c of candidates) {
      let previous = values(s.stocks).find(
        (x) =>
          stockRegion(x) === region &&
          rawStockName(x) === c.name &&
          ['live', 'ipo'].includes(x.status),
      );
      if (previous?.status === 'live') continue;
      let a = s.ipos.find(
        (i) =>
          stockRegion(i) === region &&
          rawStockName(i) === c.name &&
          ['pending', 'open'].includes(i.status),
      );
      if (previous && (!a || a.k !== previous.id)) continue;
      if (!a) {
        a = {
          id: id(s),
          name: displayStockName(c.name, region),
          rawName: c.name,
          region,
          status: 'pending',
          votes: [],
          bids: [],
        };
        s.ipos.push(a);
      }
      if (!previous) {
        a.k = id(s);
        a.rank = c.rank;
        a.floor = ipoFloor(c.rank);
        a.pricing = IPO_PRICING;
        s.stocks[a.k] = {
          id: a.k,
          name: displayStockName(c.name, region),
          rawName: c.name,
          region,
          rank: c.rank,
          status: 'ipo',
          inventory: 10000,
          supply: 10000,
          loaned: 0,
          initialInventory: 10000,
          anchor: 1,
          last: null,
          volume: 0,
        };
      }
      a.status = 'open';
      a.end = t;
      ipoClose(s, a, t);
      if (s.stocks[a.k].status === 'live') listed++;
    }
    s.testTop100Done[region] = true;
    total += listed;
    audit(s, '測試區域前百直接上市', { region, listed, eligible: candidates.length }, t);
  }
  if (total) s.lastQuote = 0;
  return total;
}
