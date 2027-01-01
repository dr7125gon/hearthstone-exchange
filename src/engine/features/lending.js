import { dailyBand,inBand } from '../market/priceLimit.js';
import { tradeDraft, commitTrade } from '../state/transaction.js';
import { safeEquity } from '../market/valuation.js';
import { due, accrueBank, newLoan, payLoan, trimLoans } from '../state/loans.js';
import { eligible, tradable } from '../market/access.js';
import { p, transfer } from '../state/ledger.js';
import { fail, int, id, sum } from '../core/util.js';
import { audit } from '../state/fresh.js';
import { seasonEnd } from '../core/time.js';
import { available, book } from '../state/orderbook.js';
import { route } from '../market/matching.js';
import { assertState } from '../state/invariants.js';

export function creditLimit(s, u, t, stats) {
  let a = s.users[u];
  return Math.max(
    0,
    Math.min(s.bank, Math.floor(Math.max(0, safeEquity(s, u, t, stats)) * 0.5) - due(a.creditLoan)),
  );
}
export function borrowCredit(s, u, amount, t) {
  eligible(s, t);
  let a = p(s, u);
  accrueBank(s, t);
  fail(!a.marginCall, '追繳中不可新增借貸');
  amount = int(amount);
  fail(amount <= creditLimit(s, u, t), '信貸額度或銀行資金不足');
  a.creditLoan ??= newLoan(t);
  a.creditLoan.principal += amount;
  transfer(s, 'bank', u, amount);
  audit(s, '信貸', { u, amount }, t);
}
export function repayBank(s, u, d, t) {
  fail(!s.settled && t < seasonEnd(s), '已休市');
  let a = p(s, u);
  accrueBank(s, t);
  let amount = int(d.amount);
  let l = d.kind === 'credit' ? a.creditLoan : d.kind === 'finance' ? a.financeLoans?.[d.k] : null;
  fail(l && due(l) > 0, '沒有該筆貸款');
  let n = Math.min(amount, due(l));
  fail(available(s, u) >= n, '可用現金不足');
  let paid = payLoan(s, u, l, n);
  trimLoans(a);
  audit(s, '還款', { u, kind: d.kind, k: d.k, paid }, t);
  return paid;
}
export function financeBuy(s, u, d, t) {
  return financeBuyResult(s, u, d, t).filled;
}
export function financeBuyResult(s, u, d, t) {
  let x = tradable(s, d.k, t),
    a = p(s, u);
  accrueBank(s, t);
  fail(!a.marginCall, '追繳中不可新增融資');
  let requested = int(d.q, 1, 1000000),
    market = d.type === 'market',
    price = market ? 0 : int(d.price, 1, 1e8);
  // Borrow only for actually executed shares, with an immediate-or-cancel price limit.
  let maxBorrow = Math.min(
    Math.max(0, available(s, u)),
    s.bank,
    Math.max(0, Math.floor(safeEquity(s, u, t))),
  );
  fail(maxBorrow >= 1, '融資自有資金或銀行資金不足');
  let budget = 2 * maxBorrow,
    left = requested,
    q = 0;
  for (let o of book(s, d.k, 'sell')) {
    if (o.u === u||!inBand(dailyBand(s,x,t),o.price)) continue;
    if (!market && o.price > price) break;
    let n = Math.min(left, o.q, Math.floor(budget / o.price));
    q += n;
    budget -= n * o.price;
    left -= n;
    if (!left) break;
  }
  if (!q) {
    return { orderId: id(s), filled: 0 };
  }
  let next = tradeDraft(s, u, d.k),
    na = next.users[u],
    oid = id(next);
  transfer(next, 'bank', u, maxBorrow);
  let filled = route(next, { id: oid, u, k: d.k, side: 'buy', q, price, t }, t, market, true);
  let cost = sum(
      next.trades.filter((v) => v.buyOrder === oid).map((v) => v.q * v.price),
    ),
    loan = Math.floor(cost / 2);
  fail(loan <= maxBorrow, '融資額度不足');
  transfer(next, u, 'bank', maxBorrow - loan);
  if (loan) {
    na.financeLoans ??= {};
    let l = (na.financeLoans[d.k] ??= { ...newLoan(t), shares: 0 });
    l.principal += loan;
    l.shares += filled;
  }
  audit(next, '融資買入', { u, k: d.k, filled, loan }, t);
  assertState(next);
  commitTrade(s, next);
  return { orderId: oid, filled };
}
