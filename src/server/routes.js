import * as E from '../engine.js';
import * as auth from './auth.js';
import * as queries from './queries.js';
import { applyFeeds } from './sync.js';

const player = (run) => ({ auth: 'player', scope: 'season', advance: true, checks: true, run });
const trade = (run) => ({ ...player(run), trade: true });
const admin = ({ root, s, d, now }) => {
  if (d.action === 'settle') {
    E.fail(now >= E.seasonEnd(s), '尚非賽季結算時間');
    E.advanceExchange(root, now, { forceMonth: s.month });
  } else E.admin(s, d, now);
  return { ok: true };
};
export const routes = {
  '/api/state': { method: 'GET', auth: 'optional', scope: 'current', run: queries.state },
  '/api/trades': { method: 'GET', auth: 'none', scope: 'current', run: queries.trades },
  '/api/admin/audit': { method: 'GET', auth: 'admin', scope: 'season', run: queries.audit },
  '/api/register': {
    auth: 'none',
    scope: 'current',
    advance: true,
    prepare: auth.registerSecrets,
    run: auth.register,
  },
  '/api/login': {
    auth: 'none',
    scope: 'current',
    prepare: auth.loginSecrets,
    run: auth.login,
  },
  '/api/logout': {
    auth: 'optional',
    scope: 'current',
    clearCookie: true,
    run: auth.logout,
  },
  '/api/admin/reset': {
    auth: 'admin',
    scope: 'current',
    prepare: auth.resetSecrets,
    run: auth.reset,
  },
  '/api/admin/action': { auth: 'admin', scope: 'season', advance: true, run: admin },
  '/internal/sync': {
    auth: 'internal',
    scope: 'current',
    run: ({ root, d, now }) =>
      applyFeeds(
        root,
        Array.isArray(d.feeds) ? d.feeds : [{ ...d, region: d.region || 'AP' }],
        now,
      ),
  },
  '/api/title': {
    auth: 'player',
    scope: 'current',
    advance: true,
    run: ({ s, u, d, now }) => {
      E.selectTitle(s, u, d.title, now);
      return { ok: true };
    },
  },
  '/api/stock-news': { auth: 'player', scope: 'season', run: ({ s, u, d, now }) => E.postStockNews(s, u, d, now) },
  '/api/propose': player(({ s, u, d, now }) =>
    E.propose(s, u, String(d.name), now, d.region || 'AP'),
  ),
  '/api/bid': player(({ s, u, d, now }) => E.bid(s, u, d, now)),
  '/api/order': trade(({ s, u, d, now }) => E.orderResult(s, u, d, now)),
  '/api/amend': trade(({ s, u, d, now }) => E.amendOrder(s, u, d, now)),
  '/api/short': trade(({ s, u, d, now }) => E.shortResult(s, u, d, now)),
  '/api/cover': trade(({ s, u, d, now }) => E.coverResult(s, u, d.k, d.q, now, false, d)),
  '/api/finance-buy': trade(({ s, u, d, now }) => E.financeBuyResult(s, u, d, now)),
  '/api/cancel': player(({ s, u, d }) => E.revoke(s, u, String(d.id))),
  '/api/condition': player(({ s, u, d, now }) => E.conditions(s, u, d, now)),
  '/api/amend-condition': player(({ s, u, d, now }) => E.amendCondition(s, u, d, now)),
  '/api/cancel-condition': player(({ s, u, d }) => E.revokeCondition(s, u, d.id)),
  '/api/borrow-stock': player(({s,u,d,now})=>E.borrowStockNow(s,u,d.k,now)),
  '/api/lend-offer': player(({s,u,d,now})=>E.offerStock(s,u,d.k,d.q,now)),
  '/api/margin': player(({ s, u, d }) => E.margin(s, u, d.k, d.amount)),
  '/api/credit-borrow': player(({ s, u, d, now }) => E.borrowCredit(s, u, d.amount, now)),
  '/api/bank-repay': player(({ s, u, d, now }) => E.repayBank(s, u, d, now)),
  '/api/declare-bankruptcy': player(({ s, u, now }) => E.declareBankruptcy(s, u, now)),
  '/api/revive': player(({ s, u, now }) => E.revive(s, u, now)),
};

function receipt(s, d, start, { orderId, filled, retainedPriority }) {
  let actual = 0;
  for (let i = start; i < s.trades.length; i++) {
    const row = s.trades[i];
    if (row.buyOrder === orderId || row.sellOrder === orderId) actual += row.q;
  }
  const remaining = s.orders.find((o) => o.id === orderId)?.q || 0;
  return {
    ok: true,
    filled: actual || filled,
    remaining,
    cancelled: Math.max(0, Number(d.q) - Math.max(actual, filled) - remaining),
    retainedPriority,
  };
}

export function dispatch(route, root, context) {
  const { session, now, query, d } = context;
  const u = session
    ? context.sessionUid !== undefined
      ? context.sessionUid
      : auth.identify(root, session, now)
    : null;
  if (route.auth === 'player') E.fail(u, '請先登入');
  if (route.advance) E.advanceExchange(root, now);
  const selected = query.get('season') || d.season;
  const s = route.scope === 'season' ? E.ledgerFor(root, selected) : root;
  E.fail(s, '該賽季已結算，請重新整理');
  if (route.auth === 'player') {
    E.fail(s.users[u], '該帳號未參與此賽季');
    E.fail(!s.settled && now < E.seasonEnd(s), '該賽季已休市');
  }
  const start = route.trade ? s.trades.length : 0;
  const result = route.run({ ...context, root, s, u, selected });
  if (!route.checks) return result;
  E.afterCommand(s, now);
  return route.trade ? receipt(s, d, start, result) : { ok: true };
}
