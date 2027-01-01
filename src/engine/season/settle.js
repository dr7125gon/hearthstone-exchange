import { invariant } from '../core/util.js';
import { fail, values, stockRegion, sum } from '../core/util.js';
import { seasonEnd, marketCutoff } from '../core/time.js';
import { marketState } from '../state/regions.js';
import { accrueBank, bankDebt, payAll } from '../state/loans.js';
import { cancel } from '../state/orderbook.js';
import { holdings, weight, settlementRate } from '../market/pricing.js';
import { transfer, get, releaseShort } from '../state/ledger.js';
import { logBankruptcy, writeOff } from '../features/risk.js';
import { REGIONS } from '../core/constants.js';
import { audit } from '../state/fresh.js';
import { assertState } from '../state/invariants.js';
import { processStockLoans } from '../features/stockLending.js';

// Settle against a single frozen set of prices, never the last traded price.
function validateSettlement(s, t, force) {
  fail(t >= seasonEnd(s), '尚非月底');
  let requiredRegions = [
    ...new Set([
      'AP',
      ...values(s.stocks)
        .filter((x) => x.status === 'live')
        .map(stockRegion),
    ]),
  ];
  let missing = requiredRegions.filter((r) => {
    let source = marketState(s, r).source;
    return (
      !source ||
      source.end < marketCutoff(s, r) - 10 * 60000 ||
      source.end >= marketCutoff(s, r) ||
      values(s.stocks).some((x) => stockRegion(x) === r && x.status === 'live' && x.ambiguous)
    );
  });
  fail(force || !missing.length, '缺最終快照（' + missing.join('、') + '），等待管理員確認');
}
// Validate and accrue before the coordinator reads pre-settlement equity.
export function prepareSettlement(s, t, force = false) {
  validateSettlement(s, t, force);
  accrueBank(s, t);
  processStockLoans(s,t);
  for(const [u,a] of Object.entries(s.users))if(Object.values(a.short).some(z=>z.naked&&z.deliveryDefaultAt!=null))logBankruptcy(s,u,t);
  return () => (s.settled ? [] : settlePositions(s, t, force));
}
export function settle(s, t, force = false) {
  if (s.settled) return [];
  return prepareSettlement(s, t, force)();
}
function settlePositions(s, t, force) {
  const earnings = [];
  cancel(s, () => true);
  for (let i of s.ipos.filter((i) => i.status === 'open' || i.status === 'pending')) {
    i.status = 'cancelled';
    i.bids = [];
  }
  for (let c of s.conditions.filter((c) => c.status === 'waiting')) c.status = 'cancelled';
  let listed = values(s.stocks).filter((x) => ['live', 'delisted'].includes(x.status));
  let valid = listed.filter((x) => x.status === 'live' && !x.absent && !x.ambiguous);
  const shares = holdings(s);
  let denom = sum(valid.map((x) => shares(x.id) * weight(x.rank)));
  let rates = Object.fromEntries(listed.map((x) => [x.id, 0]));
  for (let x of valid)
    rates[x.id] = settlementRate(s.pool, denom || weight(x.rank)) * weight(x.rank);
  let settlementStocks = listed.map((x) => ({
    id: x.id,
    name: x.name,
    region: stockRegion(x),
    rank: x.absent || x.ambiguous || x.status === 'delisted' ? null : x.rank,
    price: rates[x.id],
    shares: shares(x.id),
    status:
      x.status === 'delisted'
        ? 'delisted'
        : x.ambiguous
          ? 'ambiguous'
          : x.absent
            ? 'absent'
            : 'live',
  }));
  let awardCash = {},
    awards = Object.entries(s.users).map(([u, a]) => ({
      u,
      exact: sum(Object.entries(a.hold).map(([k, q]) => q * (rates[k] || 0))),
    }));
  if (denom) {
    let budget = Math.min(s.pool, Math.round(sum(awards.map((a) => a.exact)))),
      remaining = budget - sum(awards.map((a) => Math.floor(a.exact)));
    awards.sort((a, b) => (b.exact % 1) - (a.exact % 1) || Number(a.u) - Number(b.u));
    for (let a of awards) {
      let extra = remaining > 0 && a.exact % 1 > 0 ? 1 : 0;
      let n = Math.floor(a.exact) + extra;
      remaining -= extra;
      awardCash[a.u] = n;
    }
  }
  // Player lenders have a delivery claim, not a second physical share. The
  // clearing house pays from real maker funds; short debt still repays maker.
  const deliveryClaims=Object.entries(s.users).flatMap(([u,a])=>Object.entries(a.lent||{}).map(([k,q])=>({u,k,q,due:Math.round(q*(rates[k]||0))})));
  const totalDelivery=sum(deliveryClaims.map(c=>c.due));
  const funding=Math.min(s.mm,totalDelivery);
  let remain=funding;
  for(const c of deliveryClaims){
    c.paid=Math.min(remain,totalDelivery?Math.floor(c.due*funding/totalDelivery):0);remain-=c.paid;
  }
  for(const c of deliveryClaims){if(!remain)break;const n=Math.min(remain,c.due-c.paid);c.paid+=n;remain-=n;}
  let results = [];
  for (let [u, a] of Object.entries(s.users)) {
    let initialCash = a.cash,
      longPaid = awardCash[u] || 0,
      shortReleased = 0,
      shortDue = 0,
      positions = [];
    transfer(s, 'pool', u, longPaid);
    let lentPaid=0;
    for(const c of deliveryClaims.filter(c=>c.u===u)){transfer(s,'mm',u,c.paid);lentPaid+=c.paid;positions.push({k:c.k,side:'lent',q:c.q,price:rates[c.k]||0,amount:c.paid,pnl:Number.isFinite(a.basis?.[c.k])?c.paid-a.basis[c.k]*c.q:null});}
    let parts = Object.entries(a.hold).map(([k, q]) => ({ k, q, exact: q * (rates[k] || 0) }));
    let extra = longPaid - sum(parts.map((p) => Math.floor(p.exact)));
    parts.sort((a, b) => (b.exact % 1) - (a.exact % 1) || Number(a.k) - Number(b.k));
    for (let part of parts) {
      let n = Math.floor(part.exact) + (extra > 0 && part.exact % 1 > 0 ? 1 : 0);
      extra -= n - Math.floor(part.exact);
      let basis = a.basis?.[part.k],
        pnl = Number.isFinite(basis) ? n - basis * part.q : null;
      positions.push({
        k: part.k,
        side: 'long',
        q: part.q,
        price: rates[part.k] || 0,
        amount: n,
        pnl,
      });
      if (pnl !== null) earnings.push({ u, name: get(s, part.k).name, kind: 'fan', amount: pnl });
    }
    // All collateral and all short claims are netted together; order of stocks cannot cause default.
    for (let [k, z] of Object.entries(a.short)) {
      let release = z.collateral + z.proceeds,
        due = Math.round(z.q * (rates[k] || 0)),
        pnl = z.proceeds - due;
      // Preserve references to the pre-settlement position.
      a.short[k] = { ...z };
      releaseShort(s, a.short[k], u);
      shortReleased += release;
      shortDue += due;
      positions.push({
        k,
        side: 'short',
        q: z.q,
        price: rates[k] || 0,
        amount: -due,
        released: release,
        pnl,
      });
      earnings.push({ u, name: get(s, k).name, kind: 'anti', amount: pnl });
    }
    let shortPaid = Math.min(a.cash, shortDue);
    transfer(s, u, 'mm', shortPaid);
    if (shortPaid < shortDue) logBankruptcy(s, u, t);
    let bankDue = bankDebt(a),
      bankPaid = payAll(s, u, a.cash),
      bankUnpaid = bankDebt(a);
    if (bankUnpaid > 0) {
      writeOff(s, u, t);
      logBankruptcy(s, u, t);
    }
    let forfeited = 0;
    if (a.bankrupt) {
      forfeited = a.cash;
      transfer(s, u, 'mm', a.cash);
    }
    let score = a.cash - (a.rescueFunding || 0);
    invariant(
      initialCash + longPaid + lentPaid + shortReleased - shortPaid - bankPaid - forfeited === a.cash,
      '結算現金不平衡',
    );
    results.push({
      u,
      cash: a.cash,
      score,
      bankrupt: a.bankrupt,
      bankruptcies: a.bankruptcies || 0,
      deliveryDefaults: a.deliveryDefaults || 0,
      rescueFunding: a.rescueFunding || 0,
      settlement: {
        initialCash,
        longPaid,
        ...(lentPaid?{lentPaid}:{}),
        shortReleased,
        shortDue,
        shortPaid,
        bankDue,
        bankPaid,
        bankUnpaid,
        forfeited,
        positions,
      },
    });
    a.hold = {};
    a.basis = {};
    a.short = {};
    if(a.lent)delete a.lent;
    if(a.lendOffer)delete a.lendOffer;
    a.marginCall = null;
  }
  if (s.pool) {
    transfer(s, 'pool', 'mm', s.pool);
  }
  results.sort((a, b) => b.score - a.score || b.cash - a.cash);
  s.history.push({
    month: s.month,
    t,
    source: s.source,
    sources: Object.fromEntries(REGIONS.map((r) => [r, marketState(s, r).source])),
    forced: !!force,
    rates,
    settlementStocks,
    results,
    finalMM: s.mm,
    finalBank: s.bank,
    bankLoss: s.bankLoss,
    issued: s.issued,
    tradeLog: s.trades,
    stockNames: Object.fromEntries(values(s.stocks).map((x) => [x.id, x.name])),
  });
  for (let x of values(s.stocks)) {
    x.status = x.status === 'delisted' ? 'delisted' : 'settled';
    x.inventory = 0;
    x.loaned = 0;
    if(x.naked!==undefined)x.naked=0;
    if(x.failedNaked!==undefined)x.failedNaked=0;
    if(x.playerLoaned!==undefined)x.playerLoaned=0;
    if(x.defaultLenders)delete x.defaultLenders;
  }
  s.settled = true;
  audit(s, '月底結算', { month: s.month }, t);
  assertState(s);
  return earnings;
}
