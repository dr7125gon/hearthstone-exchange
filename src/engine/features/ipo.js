import { eligible, openingAllowed } from '../market/access.js';
import { p, get } from '../state/ledger.js';
import {
  regionCode,
  fail,
  values,
  stockRegion,
  rawStockName,
  id,
  displayStockName,
  int,
  sum,
} from '../core/util.js';
import { marketOpen, marketCutoff } from '../core/time.js';
import { marketState, regionFresh } from '../state/regions.js';
import { ipoDuration, ipoVotes } from '../core/policy.js';
import { HOUR, IPO_PRICING, IPO_SHARES } from '../core/constants.js';
import { ipoFloor, ref } from '../market/pricing.js';
import { available } from '../state/orderbook.js';
import { execute } from '../market/matching.js';

export function propose(s, u, name, t, region = 'AP') {
  eligible(s, t);
  p(s, u);
  region = regionCode(region);
  fail(marketOpen(s, region, t), '該區已休市或尚未開市');
  let m = marketState(s, region),
    c = m.candidates.find((c) => c.name === name);
  fail(c && !c.ambiguous && regionFresh(s, region, t), '無最新有效排名或同名');
  let previous = values(s.stocks).filter(
    (x) => stockRegion(x) === region && rawStockName(x) === name,
  );
  fail(!previous.some((x) => x.status === 'live' || x.status === 'ipo'), '已有上市股票');
  fail(c.rank <= (previous.length ? 500 : 200), '不符上市資格');
  fail(t + ipoDuration(s.month) <= marketCutoff(s, region) - HOUR, '停止申請 IPO');
  let a = s.ipos.find(
    (i) => stockRegion(i) === region && rawStockName(i) === name && i.status === 'pending',
  );
  if (!a) {
    a = {
      id: id(s),
      name: displayStockName(name, region),
      rawName: name,
      region,
      status: 'pending',
      votes: [],
      bids: [],
    };
    s.ipos.push(a);
  }
  if (!a.votes.includes(u)) a.votes.push(u);
  if (a.votes.length >= ipoVotes(s.month)) {
    a.status = 'open';
    a.end = t + ipoDuration(s.month);
    a.rank = c.rank;
    a.floor = ipoFloor(c.rank);
    a.pricing = IPO_PRICING;
    a.k = id(s);
    s.stocks[a.k] = {
      id: a.k,
      name: displayStockName(name, region),
      rawName: name,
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
  return a;
}
export function bid(s, u, d, t) {
  eligible(s, t);
  p(s, u);
  if (Number(d.q) !== 0) openingAllowed(s, u, t);
  let a = s.ipos.find((i) => i.id === d.id && i.status === 'open');
  fail(a && t < a.end && marketOpen(s, stockRegion(a), t), '認購已結束');
  const previous = a.bids.find((b) => b.u === u);
  if (Number(d.q) === 0) {
    a.bids = a.bids.filter((b) => b.u !== u);
    return;
  }
  let q = int(d.q, 1, 5000),
    price = int(d.price, a.floor, 1e8);
  fail(available(s, u) + (previous ? previous.q * previous.price : 0) >= q * price, '可用資金不足');
  if (previous) a.bids = a.bids.filter((b) => b.u !== u);
  a.bids.push({ u, q, price, t });
}
// Use the exact same calculation for the publicly visible indicative price and final auction.
export function ipoAuction(s, a) {
  const floor = a.floor;
  const bids = a.bids
    .filter((b) => s.users[b.u] && !s.users[b.u].bankrupt)
    .slice()
    .sort((a, b) => b.price - a.price || a.t - b.t);
  const demand = sum(bids.map((b) => b.q));
  let cumulative = 0,
    price = floor;
  for (let i = 0; i < bids.length;) {
    const bidPrice = bids[i].price;
    let j = i;
    while (j < bids.length && bids[j].price === bidPrice) {
      cumulative += bids[j].q;
      j++;
    }
    if (a.pricing === IPO_PRICING) {
      // A price level needs real quantity behind it. Squared coverage suppresses
      // tiny high bids without clipping well-subscribed genuinely expensive IPOs.
      const coverage = Math.min(1, cumulative / IPO_SHARES);
      price = Math.max(
        price,
        Math.min(bidPrice, floor + Math.floor((bidPrice - floor) * coverage * coverage + 1e-8)),
      );
    } else if (cumulative >= IPO_SHARES) {
      price = bidPrice;
      break;
    }
    if (cumulative >= IPO_SHARES) break;
    i = j;
  }
  // Only orders willing to pay the resulting uniform price receive shares.
  const eligibleBids = bids.filter((b) => b.price >= price);
  let left = IPO_SHARES,
    awards = [];
  for (let i = 0; i < eligibleBids.length && left;) {
    const group = [];
    let j = i;
    while (j < eligibleBids.length && eligibleBids[j].price === eligibleBids[i].price)
      group.push(eligibleBids[j++]);
    const total = sum(group.map((b) => b.q)),
      n = Math.min(left, total),
      portions = group.map((b) => ({
        b,
        q: Math.floor((n * b.q) / total),
        remainder: (n * b.q) % total,
      }));
    const remaining = n - sum(portions.map((b) => b.q));
    portions.sort((a, b) => b.remainder - a.remainder || a.b.t - b.b.t);
    for (let k = 0; k < remaining; k++) portions[k].q++;
    for (let part of portions) if (part.q) awards.push(part);
    left -= n;
    i = j;
  }
  return { price, demand, allocated: IPO_SHARES - left, bidders: bids.length, awards };
}
export function ipoClose(s, a, t) {
  let x = get(s, a.k);
  if (x.status !== 'ipo') return;
  if (x.ambiguous || x.absent) {
    a.status = 'cancelled';
    a.bids = [];
    x.status = 'cancelled';
    return;
  }
  let { price, awards } = ipoAuction(s, a);
  a.status = 'closed';
  a.price = price;
  a.awards = awards.map(({ b, q }) => ({ u: b.u, q }));
  for (let { b, q } of awards) execute(s, x.id, b.u, 'mm', q, price, t, 'IPO');
  x.status = 'live';
  x.initialInventory = x.inventory;
  if(s.month>='2027-01')x.listPrice=price;
  x.anchor = price / ref(x.rank || a.rank);
  a.bids = [];
}
export function ipoView(s, a, u) {
  const v = {
    ...a,
    region: stockRegion(a),
    rawName: rawStockName(a),
    bids: undefined,
    myBid: a.bids.find((b) => b.u === u),
    demand: sum(a.bids.map((b) => b.q)),
  };
  if (a.status === 'open') {
    const q = ipoAuction(s, a);
    Object.assign(v, {
      indicativePrice: q.price,
      demand: q.demand,
      indicativeAllocated: q.allocated,
      bidderCount: q.bidders,
    });
  } else if (a.status === 'closed') v.indicativePrice = a.price;
  return v;
}
