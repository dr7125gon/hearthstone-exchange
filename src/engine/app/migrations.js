import { makerBorrowLimit, makerLoaned } from '../state/orderbook.js';
import { mint } from '../state/ledger.js';
import { MILLION } from '../core/constants.js';
import { month } from '../core/time.js';
import { audit } from '../state/fresh.js';
import { owns } from '../core/util.js';
import { isolateTestRecords } from '../season/testPolicy.js';
import { restoreAchievements } from '../features/achievements.js';

// Upgrade old defaults without undoing other admin-selected values.
export function upgradeQuoteSettings(s) {
  if (s.backstopVersion !== 1) {
    s.backstopVersion = 1;
    s.lastQuote = 0;
  }
  if (s.quotePolicyVersion !== 1) {
    if (s.settings.spread === 0.02) s.settings.spread = 0.018;
    if (s.settings.lot === 50) s.settings.lot = 70;
    s.settings.levelSpacing ??= 0.02;
    s.quotePolicyVersion = 1;
    s.lastQuote = 0;
  }
  if (s.activeMakerVersion !== 1) {
    if (s.settings.spread === 0.018) s.settings.spread = 0.012;
    if (s.settings.lot === 70) s.settings.lot = 120;
    if (s.settings.levelSpacing === 0.02) s.settings.levelSpacing = 0.014;
    s.activeMakerVersion = 1;
    s.lastQuote = 0;
  }
}
export function migrateBank(s, t) {
  if (s.bankVersion === 1) return;
  s.bankVersion = 1;
  s.bank = 0;
  mint(s, 'bank', Object.keys(s.users).length * MILLION);
  s.bankLoss = 0;
  for (let [u, a] of Object.entries(s.users)) {
    a.creditLoan = null;
    a.financeLoans = {};
    a.rescueFunding = 0;
    a.marginCall = null;
    let records = s.audit.filter((e) => e.action === '破產' && e.details?.u === u);
    a.bankruptcies = Math.max(
      a.bankrupt ? 1 : 0,
      records.filter((e) => month(e.t) === s.month).length,
    );
    s.accounts[u].bankruptcies = Math.max(
      a.bankruptcies,
      records.length,
      s.accounts[u].bankruptcies || 0,
    );
  }
  audit(s, '銀行設立', { capital: s.bank }, t);
}
export function backfillTradePnl(trades) {
  const long = new Map(),
    short = new Map();
  const lookup = (map, u, k) => map.get(u + ':' + k) || { q: 0, cost: 0 };
  const open = (map, u, k, q, cost) => {
    if (u === 'mm') return;
    let z = lookup(map, u, k);
    map.set(u + ':' + k, { q: z.q + q, cost: z.cost + cost });
  };
  const close = (map, u, k, q, cost, reverse, recorded) => {
    if (u === 'mm') return null;
    let z = lookup(map, u, k);
    if (z.q < q) {
      map.delete(u + ':' + k);
      return null;
    }
    let basis = Number.isFinite(recorded)
      ? reverse
        ? cost + recorded
        : cost - recorded
      : (z.cost * q) / z.q;
    const result = reverse ? basis - cost : cost - basis;
    if (z.q === q) map.delete(u + ':' + k);
    else map.set(u + ':' + k, { q: z.q - q, cost: z.cost - basis });
    return result;
  };
  for (const t of trades) {
    if(t.kind==='self'){t.buyerPnl??=0;t.sellerPnl??=0;continue;}
    let cost = t.q * t.price,
      opensShort = t.kind === 'short' || t.kind === 'short/cover',
      closesShort = t.kind === 'cover' || t.kind === 'short/cover';
    let buyerPnl = null,
      sellerPnl = null;
    if (closesShort) buyerPnl = close(short, t.buyer, t.k, t.q, cost, true, t.buyerPnl);
    else open(long, t.buyer, t.k, t.q, cost);
    if (opensShort) open(short, t.seller, t.k, t.q, cost);
    else sellerPnl = close(long, t.seller, t.k, t.q, cost, false, t.sellerPnl);
    if (!owns(t, 'buyerPnl')) {
      t.buyerPnl = buyerPnl;
      if (closesShort && buyerPnl !== null) t.buyerPnlEstimated = true;
    }
    if (!owns(t, 'sellerPnl')) t.sellerPnl = sellerPnl;
  }
}
export function migrateTradePnl(s) {
  if (s.pnlVersion === 1) return;
  backfillTradePnl(s.trades);
  for (let m of s.history) if (m.tradeLog) backfillTradePnl(m.tradeLog);
  s.pnlVersion = 1;
}

// Run at persistence boundaries, including any previous season still trading.
export function migrateExchange(root, t = Date.now()) {
  for (const s of [root, ...Object.values(root.trailing || {})]) {
    // Grandfather filled loans, not unfilled commitments. Never force a cover
    // merely because an old position exceeds the new cap.
    if (!s.borrowCapVersion) {
      const capacity = new Map(Object.values(s.stocks).map(x => [x.id, Math.max(0, makerBorrowLimit(x) - makerLoaned(x))]));
      s.orders = s.orders.filter(o => {
        if (o.kind !== 'short' || o.intraday) return true;
        const left = capacity.get(o.k) || 0;
        if (o.q > left) {
          audit(s, '借券額度調整撤單', {u:o.u,k:o.k,id:o.id,q:o.q}, t);
          return false;
        }
        capacity.set(o.k, left-o.q);
        return true;
      });
      s.borrowCapVersion=1;
    }
    upgradeQuoteSettings(s);
    migrateTradePnl(s);
    migrateBank(s, t);
    isolateTestRecords(s, t);
    if (s.achievementVersion !== 1) restoreAchievements(s);
    s.achievementNames ??= [];
    s.achievementCursor ??= 0;
  }
  return root;
}
