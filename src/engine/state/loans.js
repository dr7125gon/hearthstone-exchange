import { sum, values } from '../core/util.js';
import { DAY, seasonEnd } from '../core/time.js';
import { CREDIT_RATE, FINANCE_RATE } from '../core/constants.js';
import { available } from './orderbook.js';
import { transfer } from './ledger.js';

export const due = (l) => (l ? l.principal + l.interest : 0);
export const loans = (a) => [a.creditLoan, ...Object.values(a.financeLoans || {})].filter(Boolean);
export const bankDebt = (a) => sum(loans(a).map(due));
function accrue(l, rate, t) {
  if (!l) return;
  let elapsed = Math.max(0, t - l.last);
  if (!elapsed) return;
  let accrued = (l.principal * rate * elapsed) / DAY + (l.carry || 0),
    n = Math.floor(accrued);
  l.interest += n;
  l.carry = accrued - n;
  l.last = t;
}
export function accrueBank(s, t) {
  t = Math.min(t, seasonEnd(s));
  for (let a of values(s.users)) {
    accrue(a.creditLoan, CREDIT_RATE, t);
    for (let l of Object.values(a.financeLoans || {})) accrue(l, FINANCE_RATE, t);
  }
}
export function newLoan(t) {
  return { principal: 0, interest: 0, carry: 0, last: t };
}
export function payLoan(s, u, l, amount) {
  if (!l || amount <= 0) return 0;
  let n = Math.min(due(l), Math.floor(amount), Math.max(0, available(s, u)));
  let interest = Math.min(n, l.interest);
  l.interest -= interest;
  l.principal -= n - interest;
  transfer(s, u, 'bank', n);
  return n;
}
export function trimLoans(a) {
  if (a.creditLoan && !due(a.creditLoan)) a.creditLoan = null;
  for (let [k, l] of Object.entries(a.financeLoans || {})) if (!due(l)) delete a.financeLoans[k];
}
export function payAll(s, u, amount) {
  let a = s.users[u],
    paid = 0;
  for (let l of loans(a)) {
    paid += payLoan(s, u, l, amount - paid);
    if (paid >= amount) break;
  }
  trimLoans(a);
  return paid;
}
export function repayOnSale(s, u, k, amount, t) {
  let a = s.users[u],
    l = a.financeLoans?.[k];
  if (!l) return;
  accrue(l, FINANCE_RATE, Math.min(t, seasonEnd(s)));
  payLoan(s, u, l, amount);
  l.shares = Math.min(l.shares, a.hold[k] || 0);
  trimLoans(a);
}
