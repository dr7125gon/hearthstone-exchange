import { dayStart, seasonEnd, marketOpen, marketCutoff, REGION_OFFSET } from '../core/time.js';
import { values, stockRegion, rawStockName } from '../core/util.js';
import { dailyRankChange } from '../market/snapshot.js';
import { marketStats, mark, riskReference, expected, convergence, ipoFloor } from '../market/pricing.js';
import { orderIndex, makerBorrowLimit, makerBorrowFree, makerLoaned } from '../state/orderbook.js';
import { playerLoanAvailable } from '../features/stockLending.js';
import { assets, safeEquity } from '../market/valuation.js';
import { equippedTitle, achievementRows } from '../features/achievements.js';
import { creditLimit } from '../features/lending.js';
import { isTestMonth } from '../core/policy.js';
import { REGIONS, TEST_PURGE_AT, SETTLEMENT_CAP } from '../core/constants.js';
import { marketState, regionFresh } from '../state/regions.js';
import { ipoView } from '../features/ipo.js';
import { ledgerFor, exchangeMonths } from '../season/rollover.js';

import { dailyBand,inBand } from '../market/priceLimit.js';
export const publicTrade = ({ buyOrder, sellOrder, ...t }) => t;
// Last actual trade before today's Taipei midnight is the prior closing price.
export function previousCloses(s, t) {
  const midnight = dayStart(t);
  const result = new Map();
  for (let i = s.trades.length - 1; i >= 0; i--) {
    let trade = s.trades[i];
    if (
      trade.t < midnight && trade.kind !== 'liquidation-correction' &&
      !result.has(trade.k) &&
      Number.isFinite(trade.price) &&
      trade.price > 0
    )
      result.set(trade.k, trade.price);
  }
  return result;
}
export function dailyPriceChange(stock, previousClose) {
  const hasPrevious = Number.isFinite(previousClose) && previousClose > 0,
    hasTrade = Number.isFinite(stock.last);
  if (!hasPrevious || !hasTrade)
    return {
      previousClose: hasPrevious ? previousClose : null,
      dailyChange: null,
      dailyChangePct: null,
    };
  let change = stock.last - previousClose;
  return { previousClose, dailyChange: change, dailyChangePct: (change / previousClose) * 100 };
}
export function todayRealized(s, t) {
  const result = new Map(),
    midnight = dayStart(t);
  const add = (u, pnl) => {
    if (u === 'mm') return;
    let r = result.get(u) || { total: 0, missing: false };
    if (Number.isFinite(pnl)) r.total += pnl;
    else r.missing = true;
    result.set(u, r);
  };
  for (let i = s.trades.length - 1; i >= 0; i--) {
    let trade = s.trades[i];
    if (trade.t < midnight || trade.t > t) continue;
    if (trade.kind === 'cover' || trade.kind === 'short/cover') add(trade.buyer, trade.buyerPnl);
    if (trade.kind !== 'short' && trade.kind !== 'short/cover' && trade.kind !== 'IPO')
      add(trade.seller, trade.sellerPnl);
  }
  return result;
}
// Public market data is computed without an account or session. The combined
// /api/state response still includes personal data and must remain no-store.
export function marketStatus(s, t) {
  return {
    source: s.source,
    error: s.sourceError,
    markets: Object.fromEntries(
      REGIONS.map((r) => {
        let m = marketState(s, r);
        return [
          r,
          {
            source: m.source,
            error: m.sourceError,
            fresh: regionFresh(s, r, t),
            open: marketOpen(s, r, t),
            cutoff: marketCutoff(s, r),
            convergence: convergence(s, t, r),
            opens:
              Date.parse(s.month + '-01T00:00:00+08:00') + (s.staggered ? REGION_OFFSET[r] : 0),
          },
        ];
      }),
    ),
  };
}
export function publicMarket(s, t, stats = marketStats(s), index = orderIndex(s)) {
  const closes = previousCloses(s, t);
  let stocks = values(s.stocks).map((x) => ({
    ...x,
    region: stockRegion(x),
    rawName: rawStockName(x),
    ...dailyPriceChange(x, closes.get(x.id)),
    ...dailyRankChange(s, x, t),
    reference: mark(s, x.id, t, stats),
    riskReference: riskReference(s,x.id,t,stats),
    priceLimit: dailyBand(s,x,t),
    borrowLimit: makerBorrowLimit(x),
    makerLoaned:makerLoaned(x),
    intradayUnlimited:true,
    intradayAvailable:null,
    playerLendAvailable:playerLoanAvailable(s,x.id,index),
    borrowAvailable: makerBorrowFree(s, x.id, index.borrowReserved(x.id)),
    expected: expected(s, x.id, null, stats),
    book: Object.fromEntries(
      ['buy', 'sell'].map((side) => {
        let levels = {};
        for (let o of index.book(x.id, side).filter(o=>inBand(dailyBand(s,x,t),o.price))) levels[o.price] = (levels[o.price] || 0) + o.q;
        return [
          side,
          Object.entries(levels)
            .map(([price, q]) => ({ price: +price, q }))
            .sort((a, b) => (side === 'buy' ? b.price - a.price : a.price - b.price))
            .slice(0, 20),
        ];
      }),
    ),
  }));
  return {
    ...marketStatus(s, t),
    stocks,
    candidates: REGIONS.flatMap((r) =>
      marketState(s, r)
        .candidates.filter((c) => c.rank <= 500)
        .map((c) => ({ ...c, region: r, ipoFloor: ipoFloor(c.rank) })),
    ),
  };
}
function recentTrades(s, u) {
  const rows = [];
  for (let i = s.trades.length - 1; i >= 0 && rows.length < 100; i--) {
    const row = s.trades[i];
    if (row.buyer === u || row.seller === u) rows.push(publicTrade(row));
  }
  return rows;
}
export function view(s, u, t, root = null) {
  let accounts = Object.fromEntries(
    Object.entries((root ?? s).accounts).map(([id, a]) => [id, a.name]),
  );
  accounts.mm = '造市商';
  const stats = marketStats(s),
    index = orderIndex(s);
  const realized = todayRealized(s, t);
  let users = Object.entries(s.users)
    .map(([id, a]) => {
      let value = assets(s, id, t, stats, index),
        base = a.daily?.base ?? value.equity;
      return {
        id,
        name: s.accounts[id]?.name,
        title: equippedTitle(s, id),
        ...a,
        lendOffer:id===u?a.lendOffer:undefined,
        ...value,
        score: value.equity - (a.rescueFunding || 0),
        lifetimeBankruptcies: s.accounts[id].bankruptcies || 0,
        deliveryDefaults:a.deliveryDefaults||0,
        lifetimeDeliveryDefaults: s.accounts[id].deliveryDefaults || 0,
        safeEquity: id === u ? safeEquity(s,id,t,stats) : undefined,
        creditLimit: id === u ? creditLimit(s, id, t, stats) : undefined,
        dailyPnl: value.equity - base,
        dailyBase: base,
        dailyRealizedPnl: realized.get(id)?.missing ? null : (realized.get(id)?.total ?? 0),
        available: index.available(id),
      };
    })
    .sort((a, b) => b.score - a.score || b.equity - a.equity);
  return {
    month: s.month,
    cutoff: seasonEnd(s),
    test: isTestMonth(s.month),
    paused: s.paused,
    settled: s.settled,
    ...publicMarket(s, t, stats, index),
    mm: s.mm,
    pool: s.pool,
    bank: s.bank,
    bankLoss: s.bankLoss,
    issued: s.issued,
    accounts,
    ipos: s.ipos.map((a) => ipoView(s, a, u)),
    users,
    u,
    achievements: achievementRows(s, u),
    activeTitle: s.accounts[u]?.activeTitle ?? null,
    orders: u ? index.orders(u) : [],
    conditions: u ? s.conditions.filter((c) => c.u === u) : [],
    trades: s.trades.slice(-200).reverse().map(publicTrade),
    myTrades: u ? recentTrades(s, u) : [],
    history: (root ?? s).history
      .filter((m) => root || !isTestMonth(m.month) || s.staggered || t < TEST_PURGE_AT)
      .map(({ tradeLog, ...m }) => m),
    now: t,
    settlementCap: SETTLEMENT_CAP,
    convergence: convergence(s, t),
    settings: s.settings,
  };
}
export function exchangeView(root, selected, u, t) {
  let ledger = ledgerFor(root, selected) || root;
  let v = view(ledger, ledger.users[u] ? u : null, t, root);
  v.u = u;

  return { ...v, seasons: exchangeMonths(root, t) };
}
