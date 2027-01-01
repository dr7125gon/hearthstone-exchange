import { ensureBand,inBand,clampBand } from './priceLimit.js';
import { fail, id } from '../core/util.js';
import {
  cash,
  hold,
  transfer,
  move,
  get,
  releaseShort,
  collateral,
  proceeds,
} from '../state/ledger.js';
import {
  writableOrder,
  reserve,
  available,
  lockedShares,
  borrowReserved,
  makerBorrowLimit,
  makerLoaned, intradayFree, intradayReserved,
  book,
  orderIndex,
} from '../state/orderbook.js';
import { beneficial,openIntraday,returnShares } from '../state/stockLoans.js';
import { repayOnSale } from '../state/loans.js';
import { observeRiskTrade,SELF_TRADE_RISK_WEIGHT } from './pricing.js';

export function execute(s, k, buyer, seller, q, price, t, kind = 'trade') {
  fail(q > 0 && cash(s, buyer) >= q * price && hold(s, seller, k) >= q, '資金或股票不足');
  transfer(s, buyer, seller, q * price);
  let oldHold = buyer==='mm' ? hold(s,buyer,k) : beneficial(s.users[buyer],k);
  if (buyer !== 'mm') {
    let a = s.users[buyer];
    a.basis ??= {};
    a.basis[k] = ((a.basis[k] || 0) * oldHold + q * price) / (oldHold + q);
  }
  move(s, seller, k, -q);
  if (seller !== 'mm' && !beneficial(s.users[seller],k)) delete s.users[seller].basis?.[k];
  move(s, buyer, k, q);
  let x = get(s, k);
  x.last = price;
  x.volume += q;
  s.trades.push({
    id: id(s),
    k,
    buyer,
    seller,
    q,
    price,
    t,
    kind,
    buyerPnl: null,
    sellerPnl: null,
  });
}
// Cover orders allocate a fixed portion of existing position collateral and short proceeds.
// Adding to a short does not change the funding of already resting cover orders.
function portion(o, q) {
  return {
    c: q === o.q ? o.c : Math.floor((o.c * q) / o.q),
    p: q === o.q ? o.p : Math.floor((o.p * q) / o.q),
    basis: o.liquidationBasis == null ? null : q === o.q ? o.liquidationBasis : Math.floor(o.liquidationBasis * q / o.q),
  };
}
export function sliced(o, q) {
  let n = { ...o, q: o.q - q };
  if (o.kind === 'cover') {
    let f = portion(o, q);
    n.c -= f.c;
    n.p -= f.p;
    if (f.basis != null) n.liquidationBasis -= f.basis;
  }
  return n;
}
// Funds and share locks are constant within one binary search. Re-read
// them after every fill because the seller may repay a loan synchronously.
function fillCheck(s, o, price, resting) {
  const short = o.kind === 'short',
    cover = o.kind === 'cover';
  const funds = short || o.side === 'buy' ? available(s, o.u) : 0;
  const shares = short
    ? o.intraday ? Infinity : get(s, o.k).inventory - lockedShares(s, 'mm', o.k) - borrowReserved(s, o.k)
    : o.side === 'sell'
      ? hold(s, o.u, o.k) - lockedShares(s, o.u, o.k) - (o.u === 'mm' ? borrowReserved(s, o.k) : 0)
      : 0;
  const capFree = short ? o.intraday ? intradayFree(s,o.k,intradayReserved(s,o.k)-(resting?o.q:0)) : Math.max(0, makerBorrowLimit(get(s, o.k)) - makerLoaned(get(s,o.k))
    - borrowReserved(s, o.k) + (resting ? o.q : 0)) : 0;
  return (q) => {
    if (o.side === 'sell' && shares + (resting ? q : 0) < q) return false;
    if (short && q > capFree) return false;
    if (o.side === 'sell' && !short) return true;
    const released = resting ? reserve(o) - reserve(sliced(o, q)) : 0;
    const part = cover ? portion(o, q) : null;
    return funds + released + (part ? part.c + part.p : 0) >= q * price;
  };
}
function fillOrder(s, buyer, seller, q, price, t) {
  let k = buyer.k,
    x = get(s, k),
    cost = q * price,
    buyerPnl = null,
    sellerPnl = null;
  // A cash-funded normal self-match changes the public tape, never cash,
  // inventory, acquisition cost, loan principal or realized P&L.
  if(buyer.u===seller.u){
    x.last=price;x.volume+=q;
    observeRiskTrade(s,k,q*SELF_TRADE_RISK_WEIGHT,price,t);
    s.trades.push({id:id(s),k,buyer:buyer.u,seller:seller.u,q,price,t,buyOrder:buyer.id,sellOrder:seller.id,buyerPnl:0,sellerPnl:0,kind:'self'});
    return;
  }
  // Release only the part allocated to this fill before paying the seller.
  const allocation = buyer.kind === 'cover' ? portion(buyer, q) : null;
  if (allocation) releaseShort(s, s.users[buyer.u].short[k], buyer.u, allocation.c, allocation.p);
  // A short seller borrows existing maker shares and deposits matching cash.
  if (seller.kind === 'short') {
    if(!seller.intraday)move(s, 'mm', k, -q);
    x.loaned += q;
    let a = s.users[seller.u],
      z = (a.short[k] ??= { q: 0, entry: 0, collateral: 0, proceeds: 0, forced: false });
    if(seller.intraday)openIntraday(s,k,z,q,seller.deadline);
    z.entry = (z.entry * z.q + cost) / (z.q + q);
    z.q += q;
    transfer(s, seller.u, collateral(z), cost);
    transfer(s, buyer.u, proceeds(z), cost);
  } else {
    if (seller.u !== 'mm' && Number.isFinite(s.users[seller.u].basis?.[k]))
      sellerPnl = cost - q * s.users[seller.u].basis[k];
    transfer(s, buyer.u, seller.u, cost);
    move(s, seller.u, k, -q);
    if (seller.u !== 'mm') {
      if (!beneficial(s.users[seller.u],k)) delete s.users[seller.u].basis?.[k];
      repayOnSale(s, seller.u, k, cost, t);
    }
  }
  // A cover buyer returns the purchased shares directly to maker inventory.
  if (buyer.kind === 'cover') {
    let a = s.users[buyer.u],
      z = a.short[k],
      f = allocation;
    buyerPnl = (f.basis ?? f.p) - cost;
    z.q -= q;
    returnShares(s,k,z,q);
    if (!z.q) {
      buyerPnl += z.proceeds;
      releaseShort(s, z, buyer.u);
      delete a.short[k];
    } else z.entry = z.proceeds / z.q;
  } else {
    let old = buyer.u==='mm' ? hold(s,buyer.u,k) : beneficial(s.users[buyer.u],k);
    if (buyer.u !== 'mm') {
      let a = s.users[buyer.u];
      a.basis ??= {};
      a.basis[k] = ((a.basis[k] || 0) * old + cost) / (old + q);
    }
    move(s, buyer.u, k, q);
  }
  x.last = price;
  x.volume += q;
  observeRiskTrade(s,k,q,price,t);
  s.trades.push({
    id: id(s),
    k,
    buyer: buyer.u,
    seller: seller.u,
    q,
    price,
    t,
    buyOrder: buyer.id,
    sellOrder: seller.id,
    buyerPnl,
    sellerPnl,
    kind:
      buyer.kind === 'cover'
        ? seller.kind === 'short'
          ? 'short/cover'
          : 'cover'
        : seller.kind === 'short'
          ? 'short'
          : 'trade',
  });
}
// The maker submits many quotes in one uninterrupted batch. Orders that
// cross still use the normal matching loop, including synchronous repayments.
export function makerBatch(s, t) {
  let index = orderIndex(s);
  return {
    budget: () => index.available('mm'),
    inventory: (x) => x.inventory - index.lockedShares('mm', x.id) - index.borrowReserved(x.id),
    submit(o) {
      const band=ensureBand(s,get(s,o.k),t);
      // Keep the maker's passive side at the limit; never invent liquidity
      // on the wrong side of a locked market.
      if(band&&((o.side==='buy'&&o.price<band.lower)||(o.side==='sell'&&o.price>band.upper)))return;
      o.price=clampBand(band,o.price);
      if(o.side==='buy')o.q=Math.min(o.q,Math.floor(index.available('mm')/o.price));
      if(o.q<=0)return;
      const side = o.side === 'buy' ? 'sell' : 'buy';
      const opposite = index.book(o.k, side);
      const filled = match(s, o, t, false, false, opposite, index);
      if (filled) index = orderIndex(s);
      else if (o.q > 0) index.append(o);
    },
  };
}
export function route(s, o, t, market = false, ioc = false) {
  return match(s, o, t, market, ioc, book(s, o.k, o.side === 'buy' ? 'sell' : 'buy'));
}
function match(s, o, t, market, ioc, opposite, index) {
  const band=ensureBand(s,get(s,o.k),t);
  const suspended=!market&&!inBand(band,o.price);
  let filled = 0;
  for (const a of suspended?[]:opposite) {
    if(!inBand(band,a.price))continue;
    // Only ordinary cash-funded player buy/sell can self-match; maker,
    // shorts, covers and financing IOC must use a genuine counterparty.
    if (o.playerOnly && (a.u === 'mm' || (o.kind === 'cover' && a.kind === 'short'))) continue;
    if (a.u === o.u && (o.u==='mm'||o.kind||a.kind||ioc)) continue;
    if (!market && (o.side === 'buy' ? a.price > o.price : a.price < o.price)) break;
    let lo = 0,
      hi = Math.min(o.q, a.q);
    const incoming = fillCheck(s, o, a.price, false),
      resting = fillCheck(s, a, a.price, true);
    while (lo < hi) {
      let q = Math.ceil((lo + hi) / 2);
      if (incoming(q) && resting(q)) lo = q;
      else hi = q - 1;
    }
    if (!lo) continue;
    fillOrder(s, o.side === 'buy' ? o : a, o.side === 'sell' ? o : a, lo, a.price, t);
    Object.assign(writableOrder(s, a), sliced(a, lo));
    Object.assign(o, sliced(o, lo));
    filled += lo;
    if (!o.q) break;
  }
  if (filled) s.orders = s.orders.filter((a) => a.q > 0);
  if (!market && !ioc && o.q) {
    // Price improvement on short sales can consume extra margin. Only rest the affordable remainder.
    if (o.kind === 'short')
      o.q = Math.min(
        o.q,
        Math.floor(available(s, o.u) / o.price),
        o.intraday ? intradayFree(s,o.k) : Math.max(0,Math.min(get(s, o.k).inventory - lockedShares(s, 'mm', o.k) - borrowReserved(s, o.k),makerBorrowLimit(get(s,o.k))-makerLoaned(get(s,o.k))-borrowReserved(s,o.k))),
      );
    if (o.q > 0) {
      fail(
        (index && !filled ? index.available(o.u) : available(s, o.u)) >= reserve(o),
        '可用資金不足',
      );
      s.orders.push(o);
    }
  }
  return filled;
}
