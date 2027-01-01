import { isTestMonth } from '../core/policy.js';
import { values, fail } from '../core/util.js';
import { lazyMarketStats } from '../market/pricing.js';
import { accountEquity } from '../market/valuation.js';

const STOCK_ACHIEVEMENT = 100000,
  SHAREHOLDER_PERCENT = 20;
const WEALTH_TITLES = [
  [2000000, '百萬富翁'],
  [5000000, '股市大亨'],
  [10000000, '資本巨獸'],
  [50000000, '華爾街之王'],
];
const BANKRUPT_TITLES = [
  [1, '破產新手'],
  [3, '韭菜之王'],
  [5, '破產常客'],
  [10, '不死韭菜'],
];
export function achievementBook(account) {
  return (account.achievementBook ??= { peak: 0, stocks: {} });
}
function rememberAchievementName(s, name, known) {
  if (
    typeof name === 'string' &&
    name.length &&
    !(known ? known.has(name) : s.achievementNames.includes(name))
  ) {
    known?.add(name);
    s.achievementNames.push(name);
  }
}
function stockAchievementResult(s, u, name, kind, pnl, season, t) {
  if (!s.accounts[u] || typeof name !== 'string' || !Number.isFinite(pnl)) return;
  rememberAchievementName(s, name);
  let a = achievementBook(s.accounts[u]),
    key = kind + ':' + name;
  let z = (a.stocks[key] ??= { best: 0, net: 0, month: season, earnedAt: null });
  if (z.month !== season) {
    z.month = season;
    z.net = 0;
  }
  z.net += pnl;
  z.best = Math.max(z.best, z.net);
  if (z.best >= STOCK_ACHIEVEMENT - 1e-7 && z.earnedAt === null) z.earnedAt = t;
}
function achievementTrade(s, v, stockNames, season) {
  let name = stockNames[v.k];
  if (!name) return;
  if (Number.isFinite(v.sellerPnl) && v.kind !== 'short' && v.kind !== 'short/cover')
    stockAchievementResult(s, v.seller, name, 'fan', v.sellerPnl, season, v.t);
  if (
    Number.isFinite(v.buyerPnl) &&
    !v.buyerPnlEstimated &&
    (v.kind === 'cover' || v.kind === 'short/cover')
  )
    stockAchievementResult(s, v.buyer, name, 'anti', v.buyerPnl, season, v.t);
}
export function restoreAchievements(s) {
  if (s.achievementVersion !== 1) {
    s.achievementVersion = 1;
    s.achievementNames = [];
    s.achievementCursor = 0;
    for (let h of s.history) {
      if (!isTestMonth(s.month) && isTestMonth(h.month)) continue;
      for (let k of Object.keys(h.rates || {})) rememberAchievementName(s, h.stockNames?.[k]);
      for (let v of h.tradeLog || []) achievementTrade(s, v, h.stockNames || {}, h.month);
      for (let r of h.results || []) {
        if (s.accounts[r.u]) {
          let a = achievementBook(s.accounts[r.u]);
          a.peak = Math.max(a.peak, r.score ?? r.cash ?? 0);
        }
      }
    }
  }
}
export function syncAchievements(s, t) {
  const known = new Set(s.achievementNames);
  for (let x of values(s.stocks))
    if (['live', 'delisted', 'settled'].includes(x.status))
      rememberAchievementName(s, x.name, known);
  if (s.achievementCursor !== s.trades.length) {
    let names = Object.fromEntries(values(s.stocks).map((x) => [x.id, x.name]));
    for (let i = s.achievementCursor; i < s.trades.length; i++)
      achievementTrade(s, s.trades[i], names, s.month);
    s.achievementCursor = s.trades.length;
  }
  const stats = lazyMarketStats(s);
  for (let [u, a] of Object.entries(s.users)) {
    let b = achievementBook(s.accounts[u]);
    b.peak = Math.max(b.peak, accountEquity(s, u, t, stats) - (a.rescueFunding || 0));
    for (let [k, q] of Object.entries(a.hold)) {
      let x = s.stocks[k];
      if (!x || x.status !== 'live' || x.ambiguous || x.supply <= 0 || q <= 0) continue;
      let key = 'shareholder:' + x.name,
        z = (b.stocks[key] ??= { best: 0, earnedAt: null });
      z.best = Math.max(z.best, (100 * q) / x.supply);
      if (z.best >= SHAREHOLDER_PERCENT - 1e-9 && z.earnedAt === null) z.earnedAt = t;
    }
  }
}
const stockTitle = (name, kind) =>
  name + (kind === 'fan' ? '的粉絲' : kind === 'anti' ? '的黑粉' : '的大股東');
export function achievementRows(s, u) {
  let account = s.accounts[u],
    b = account?.achievementBook || { peak: 0, stocks: {} },
    rows = [];
  for (let [target, title] of WEALTH_TITLES)
    rows.push({
      id: 'wealth:' + target,
      title,
      category: 'wealth',
      target,
      progress: b.peak || 0,
      condition: '生涯最高競賽資產達 ' + target.toLocaleString('en-US'),
      unlocked: (b.peak || 0) >= target,
    });
  for (let [target, title] of BANKRUPT_TITLES)
    rows.push({
      id: 'bankrupt:' + target,
      title,
      category: 'bankrupt',
      target,
      progress: account?.bankruptcies || 0,
      condition: '生涯累計破產 ' + target + ' 次',
      unlocked: (account?.bankruptcies || 0) >= target,
    });
  for (let name of (s.achievementNames || []).slice().sort((a, b) => a.localeCompare(b)))
    for (let kind of ['fan', 'anti', 'shareholder']) {
      let id = kind + ':' + name,
        z = b.stocks[id],
        direction = kind === 'fan' ? '做多' : '放空';
      rows.push({
        id,
        title: stockTitle(name, kind),
        category: kind,
        name,
        target: kind === 'shareholder' ? SHAREHOLDER_PERCENT : STOCK_ACHIEVEMENT,
        progress: z?.best || 0,
        condition:
          kind === 'shareholder'
            ? '實際持有 ' + name + ' 發行股數的 20%'
            : '任一賽季 ' + direction + ' ' + name + ' 的累計已實現淨獲利達 100,000',
        unlocked: z?.earnedAt != null,
        earnedAt: z?.earnedAt ?? null,
      });
    }
  return rows;
}
function unlockedTitle(s, u, id) {
  const account = s.accounts[u],
    book = account?.achievementBook;
  if (!account) return null;
  for (const [target, title] of WEALTH_TITLES)
    if (id === 'wealth:' + target) return book?.peak >= target ? title : null;
  for (const [target, title] of BANKRUPT_TITLES)
    if (id === 'bankrupt:' + target) return account.bankruptcies >= target ? title : null;
  const colon = id.indexOf(':'),
    kind = id.slice(0, colon),
    name = id.slice(colon + 1);
  if (
    !['fan', 'anti', 'shareholder'].includes(kind) ||
    book?.stocks[id]?.earnedAt == null ||
    !s.achievementNames.includes(name)
  )
    return null;
  return stockTitle(name, kind);
}
export function equippedTitle(s, u) {
  let selected = s.accounts[u]?.activeTitle;
  if (!selected) return null;
  return unlockedTitle(s, u, selected);
}
export function selectTitle(s, u, title, t) {
  fail(s.accounts[u], '請先登入');
  syncAchievements(s, t);
  title = String(title ?? '');
  fail(!title || unlockedTitle(s, u, title), '尚未解鎖該稱號');
  s.accounts[u].activeTitle = title || null;
}

export function recordEarnings(s, earnings, t, results = []) {
  for (const { u, name, kind, amount } of earnings)
    stockAchievementResult(s, u, name, kind, amount, s.month, t);
  for (const { u, score } of results) {
    const book = achievementBook(s.accounts[u]);
    book.peak = Math.max(book.peak, score);
  }
}
