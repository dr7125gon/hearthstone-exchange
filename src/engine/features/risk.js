import {
  safeEquity,
  collateralPrice,
  hasFrozen,
  assets,
  accountEquity,
} from '../market/valuation.js';
import { due, payLoan, trimLoans, bankDebt, accrueBank, payAll } from '../state/loans.js';
import { MARGIN_GRACE, MILLION } from '../core/constants.js';
import { audit } from '../state/fresh.js';
import { cancel, book, available } from '../state/orderbook.js';
import { get, mint, transfer, move, releaseShort } from '../state/ledger.js';
import { marketOpen } from '../core/time.js';
import { stockRegion, id, fail } from '../core/util.js';
import { route } from '../market/matching.js';
import { cover } from './short.js';
import { eligible } from '../market/access.js';
import { defaultStockLoan,forfeitLender,recordDeliveryDefault } from '../state/stockLoans.js';
import { makerBorrowLimit,makerLoaned,borrowReserved } from '../state/orderbook.js';
import { priceLimitEnabled,SHORT_GRACE } from '../market/priceLimit.js';
import { riskReference } from '../market/pricing.js';

export const shortGraceActive=(s,u,t)=>priceLimitEnabled(s)&&Object.values(s.users[u].short).some(z=>!z.forced&&z.riskDeadline>t);

function marginNeed(s, u, t) {
  let a = s.users[u],
    reasons = [],
    need = 0,
    net = safeEquity(s, u, t);
  for (let [k, l] of Object.entries(a.financeLoans || {})) {
    let collateral = Math.min(l.shares, a.hold[k] || 0) * collateralPrice(s, k, t);
    let n = Math.max(0, Math.ceil(due(l) - 0.7 * collateral));
    if (n) {
      need += n;
      reasons.push({ kind: 'finance', k, amount: n });
    }
  }
  let n = Math.max(0, Math.ceil(due(a.creditLoan) - 0.75 * Math.max(0, net)));
  if (n) {
    need += n;
    reasons.push({ kind: 'credit', amount: n });
  }
  return { need, reasons, net };
}
function payMargin(s, u, t) {
  let a = s.users[u];
  for (let r of marginNeed(s, u, t).reasons) {
    let l = r.kind === 'credit' ? a.creditLoan : a.financeLoans[r.k];
    payLoan(s, u, l, r.amount);
  }
  trimLoans(a);
}
export function bankRisk(s, t) {
  for (let [u, a] of Object.entries(s.users)) {
    if (a.bankrupt) continue;
    let check = marginNeed(s, u, t);
    if (!check.need) {
      a.marginCall = null;
      continue;
    }
    if (!a.marginCall) {
      a.marginCall = { since: t, deadline: t + MARGIN_GRACE, required: check.need };
      audit(s, '銀行追繳', { u, required: check.need }, t);
    }
    a.marginCall.required = check.need;
    if (t < a.marginCall.deadline) continue;
    cancel(s, (o) => o.u === u);
    for (let i of s.ipos) i.bids = i.bids.filter((b) => b.u !== u);
    for (let c of s.conditions.filter((c) => c.u === u && c.status === 'waiting'))
      c.status = 'cancelled';
    payMargin(s, u, t);
    // Sell only enough to meet the call, through actual existing bids.
    for (let k of [...Object.keys(a.financeLoans || {}), ...Object.keys(a.hold)].filter(
      (k, i, arr) => arr.indexOf(k) === i,
    )) {
      let need = marginNeed(s, u, t).need;
      if (!need) break;
      let x = get(s, k),
        bid = book(s, k, 'buy').find((o) => o.u !== u);
      if (!bid || x.status !== 'live' || x.halt || x.ambiguous || !marketOpen(s, stockRegion(x), t))
        continue;
      let q = Math.min(a.hold[k] || 0, Math.ceil(need / Math.max(1, bid.price)));
      if (q) {
        route(s, { id: id(s), u, k, side: 'sell', q, price: 0, t }, t, true);
        payMargin(s, u, t);
      }
    }
    // Release short collateral only through real covers if the cash shortfall remains.
    if (marginNeed(s, u, t).need&&!shortGraceActive(s,u,t))
      for (let k of Object.keys(a.short)) {
        let x = get(s, k),
          z = a.short[k],
          ask = book(s, k, 'sell').find((o) => o.u !== u && o.u !== 'mm' && o.kind !== 'short');
        if (
          !ask ||
          ask.price >= (z.collateral + z.proceeds) / z.q ||
          x.status !== 'live' ||
          x.halt ||
          x.ambiguous ||
          !marketOpen(s, stockRegion(x), t)
        )
          continue;
        let q = Math.min(
          z.q,
          Math.max(
            1,
            Math.ceil(marginNeed(s, u, t).need / ((z.collateral + z.proceeds) / z.q - ask.price)),
          ),
        );
        cover(s, u, k, q, t, true);
        payMargin(s, u, t);
        if (!marginNeed(s, u, t).need) break;
      }
    check = marginNeed(s, u, t);
    if (!check.need) {
      a.marginCall = null;
      continue;
    }
    a.marginCall.required = check.need;
    if (
      check.net <= 0 ||
      (!Object.keys(a.hold).length && !Object.keys(a.short).length && available(s, u) === 0)
    )
      if(!shortGraceActive(s,u,t))bankrupt(s, u, t);
  }
}
export function logBankruptcy(s, u, t) {
  let a = s.users[u];
  if (a.bankrupt) return;
  a.bankrupt = true;
  a.bankruptcies = (a.bankruptcies || 0) + 1;
  s.accounts[u].bankruptcies = (s.accounts[u].bankruptcies || 0) + 1;
  audit(s, '破產', { u }, t);
}
export function writeOff(s, u, t) {
  let a = s.users[u],
    loss = bankDebt(a);
  if (loss) {
    s.bankLoss += loss;
    audit(s, '銀行呆帳', { u, loss }, t);
  }
  a.creditLoan = null;
  a.financeLoans = {};
  a.marginCall = null;
}
export function declareBankruptcy(s, u, t) {
  eligible(s, t);
  let a = s.users[u];
  fail(a && !a.bankrupt, '已破產');
  accrueBank(s, t);
  fail(!hasFrozen(s, u, t), '已有休市凍結部位，須等待最終結算');
  fail(
    safeEquity(s, u, t) <= 0 ||
      (a.marginCall && t >= a.marginCall.deadline && assets(s, u, t).liquid <= 0),
    '仍有可清償資產，不能宣告破產',
  );
  bankrupt(s, u, t);
}
export function revive(s, u, t) {
  eligible(s, t);
  let a = s.users[u];
  fail(a?.bankrupt, '只有已破產帳戶可復活');
  mint(s, u, MILLION);
  a.bankrupt = false;
  a.rescueFunding = (a.rescueFunding || 0) + MILLION;
  if (a.daily) {
    a.daily.base += MILLION;
    a.daily.last = MILLION;
    a.daily.lastTime = t;
  }
  audit(s, '破產復活', { u, issued: MILLION, rescueFunding: a.rescueFunding }, t);
}
export function bankrupt(s, u, t) {
  if (hasFrozen(s, u, t)) return;
  let a = s.users[u];
  cancel(s, (o) => o.u === u);
  for (let i of s.ipos) i.bids = i.bids.filter((b) => b.u !== u);
  for (let c of s.conditions.filter((c) => c.u === u && c.status === 'waiting'))
    c.status = 'cancelled';
  // Liquidate the estate using real player orders before forfeiting anything.
  // At insolvency all short escrow may fund actual purchases, not just the
  // proportional escrow of each individual share. The remainder is defaulted.
  for (const [k,q] of Object.entries(a.hold)) {
    const x=get(s,k);
    if(x.status==='live'&&!x.halt&&!x.ambiguous&&marketOpen(s,stockRegion(x),t))
      route(s,{id:id(s),u,k,side:'sell',q,price:0,t,playerOnly:true},t,true);
  }
  for (const [k,z] of Object.entries(a.short)) {
    const x=get(s,k);
    if(x.status!=='live'||x.halt||x.ambiguous||!marketOpen(s,stockRegion(x),t))continue;
    const escrow=z.collateral+z.proceeds, basis=z.proceeds;
    releaseShort(s,z,u);
    const filled=route(s,{id:id(s),u,k,side:'buy',kind:'cover',q:z.q,price:0,t,c:0,p:0,liquidationBasis:basis,playerOnly:true},t,true);
    audit(s,'破產清算回補',{u,k,escrow,filled},t);
  }
  payAll(s, u, a.cash);
  writeOff(s, u, t);
  transfer(s, u, 'mm', a.cash);
  for (let [k, q] of Object.entries(a.hold)) move(s, 'mm', k, q);
  a.hold = {};
  a.basis = {};
  forfeitLender(s,u);
  cancel(s,o=>o.kind==='short'&&!o.intraday&&borrowReserved(s,o.k)>Math.max(0,makerBorrowLimit(get(s,o.k))-makerLoaned(get(s,o.k))));
  for (let [k, z] of Object.entries(a.short)) {
    releaseShort(s, z, 'mm');
    let x = get(s, k);
    if(z.naked)recordDeliveryDefault(s,u,k,z,t);
    defaultStockLoan(s,k,z);
    audit(s, '借券違約', { u, k, shares: z.q }, t);
  }
  a.short = {};
  logBankruptcy(s, u, t);
}
export function risk(s, t) {
  for (let [u, a] of Object.entries(s.users)) {
    if (a.bankrupt) continue;
    for (let [k, z] of Object.entries(a.short)) {
      let x = get(s, k);
      if (x.status !== 'live' || x.halt || x.ambiguous || !marketOpen(s, stockRegion(x), t))
        continue;
      const hit=riskReference(s,k,t)*z.q-z.proceeds>=0.75*z.collateral;
      if(priceLimitEnabled(s)&&!z.forced){
        if(!hit){delete z.riskDeadline;continue;}
        if(!z.riskDeadline){
          z.riskDeadline=t+SHORT_GRACE;
          cancel(s,o=>o.u===u&&o.k===k&&o.kind==='short');
          audit(s,'空單追繳',{u,k,deadline:z.riskDeadline},t);
        }
        if(t<z.riskDeadline)continue;
      }
      if (z.forced || hit) {
        z.forced = true;
        delete z.riskDeadline;
        cancel(s, (o) => o.u === u);
        cover(s, u, k, z.q, t, true);
        if (a.short[k] && available(s, u) === 0) {
          for (let [lk, lq] of Object.entries(a.hold)) {
            let lx = get(s, lk);
            if (
              lx.status === 'live' &&
              !lx.ambiguous &&
              !lx.halt &&
              marketOpen(s, stockRegion(lx), t)
            )
              route(s, { id: id(s), u, k: lk, side: 'sell', q: lq, price: 0, t, playerOnly:true }, t, true);
          }
          if (a.short[k]) cover(s, u, k, a.short[k].q, t, true);
        }
      }
    }
    if (Object.keys(a.short).length && !shortGraceActive(s,u,t) && accountEquity(s, u, t) <= 0) bankrupt(s, u, t);
  }
}
