// src/engine/core/constants.js
var MILLION = 1e6;
var STEP = 3e5;
var HOUR = 36e5;
var TEST_MONTH = "2026-12";
var SETTLEMENT_CAP = 1500;
var IPO_SHARES = 5e3;
var IPO_PRICING = "heat-v1";
var REGIONS = ["AP", "NA", "EU"];
var CREDIT_RATE = 0.01;
var FINANCE_RATE = 5e-3;
var MARGIN_GRACE = 15 * 6e4;
var TEST_PURGE_AT = Date.parse("2027-01-01T17:00:00+08:00");

// src/engine/core/policy.js
var isTestMonth = (m) => m === TEST_MONTH;
var ipoDuration = (m) => (isTestMonth(m) ? 30 : 120) * 6e4;
var ipoVotes = (m) => isTestMonth(m) ? 1 : 2;
var canAbandonSeason = (s, t) => !s.staggered && isTestMonth(s.month) && t >= TEST_PURGE_AT;

// src/engine/core/time.js
var month = (t) => new Date(t + 8 * HOUR).toISOString().slice(0, 7);
var taipeiDay = (t) => new Date(t + 8 * HOUR).toISOString().slice(0, 10);
var dayStart = (t) => Math.floor((t + 8 * HOUR) / (24 * HOUR)) * 24 * HOUR - 8 * HOUR;
var cutoff = (m) => Date.parse(m + "-01T00:00:00+08:00") + new Date(Date.UTC(+m.slice(0, 4), +m.slice(5), 0)).getUTCDate() * 24 * HOUR;
var REGION_OFFSET = { AP: 0, EU: 7 * HOUR, NA: 16 * HOUR };
var regionMonth = (t, r = "AP") => month(t - REGION_OFFSET[r]);
var regionCutoff = (m, r = "AP") => cutoff(m) + REGION_OFFSET[r];
var seasonEnd = (s) => cutoff(s.month) + (s.staggered ? REGION_OFFSET.NA : 0);
var marketCutoff = (s, r) => s.staggered ? regionCutoff(s.month, r) : cutoff(s.month);
var marketOpen = (s, r, t) => !s.settled && t < marketCutoff(s, r) && (!s.staggered || regionMonth(t, r) === s.month);
var snapshotMonth = (s, t, r) => s.staggered ? regionMonth(t, r) : month(t);
var DAY = 24 * HOUR;

// src/engine/core/util.js
var RuleError = class extends Error {
};
function invariant(ok, msg) {
  if (!ok) throw Error(msg);
}
var fail = (ok, msg) => {
  if (!ok) throw new RuleError(msg);
};
var int = (v, min = 1, max = 1e10) => {
  v = Number(v);
  fail(Number.isSafeInteger(v) && v >= min && v <= max, "\u6578\u503C\u4E0D\u5408\u6CD5");
  return v;
};
var sum = (a) => a.reduce((x, y) => x + y, 0);
var values = (o) => Object.values(o);
var id = (s) => String(++s.seq);
var owns = (o, k) => Object.hasOwn(o, k);
function regionCode(r = "AP") {
  r = String(r || "AP").toUpperCase();
  if (r === "US") r = "NA";
  fail(REGIONS.includes(r), "\u7121\u6548\u5E02\u5834");
  return r;
}
var stockRegion = (x) => x?.region || "AP";
var rawStockName = (x) => x.rawName ?? x.name;
var displayStockName = (name, r) => r === "AP" ? name : name + "-" + r;

// src/engine/state/ledger.js
var p = (s, u) => {
  const x = owns(s.users, u) && s.users[u];
  fail(x && !x.bankrupt, "\u5E33\u6236\u7121\u4EA4\u6613\u8CC7\u683C");
  return x;
};
var get = (s, k) => {
  const x = owns(s.stocks, k) && s.stocks[k];
  fail(x, "\u80A1\u7968\u4E0D\u5B58\u5728");
  return x;
};
var hold = (s, u, k) => u === "mm" ? get(s, k).inventory : s.users[u]?.hold[k] || 0;
function move(s, u, k, q) {
  if (u === "mm") get(s, k).inventory += q;
  else {
    s.users[u].hold[k] = (s.users[u].hold[k] || 0) + q;
    if (!s.users[u].hold[k]) delete s.users[u].hold[k];
  }
}
var cash = (s, u) => u === "mm" ? s.mm : s.users[u].cash;
var collateral = (position) => ({ position, field: "collateral" });
var proceeds = (position) => ({ position, field: "proceeds" });
function account(s, ref2) {
  if (ref2 && typeof ref2 === "object") {
    fail(ref2.field === "collateral" || ref2.field === "proceeds", "\u7121\u6548\u7A7A\u55AE\u5E33\u6236");
    return [ref2.position, ref2.field];
  }
  if (ref2 === "mm" || ref2 === "bank" || ref2 === "pool") return [s, ref2];
  fail(owns(s.users, ref2), "\u7121\u6548\u8F49\u5E33\u5E33\u6236");
  return [s.users[ref2], "cash"];
}
function transfer(s, from, to, amount) {
  const [src, debit] = account(s, from), [dst, credit2] = account(s, to);
  fail(
    Number.isSafeInteger(amount) && amount >= 0 && src[debit] >= amount && Number.isSafeInteger(dst[credit2] + amount),
    "\u7121\u6548\u8F49\u5E33\u6216\u9918\u984D\u4E0D\u8DB3"
  );
  src[debit] -= amount;
  dst[credit2] += amount;
}
function releaseShort(s, z, to, c = z.collateral, p2 = z.proceeds) {
  transfer(s, collateral(z), to, c);
  transfer(s, proceeds(z), to, p2);
}
function mint(s, to, amount) {
  const [dst, key] = account(s, to);
  fail(
    Number.isSafeInteger(amount) && dst[key] + amount >= 0 && Number.isSafeInteger(s.issued + amount),
    "\u7121\u6548\u767C\u884C\u91D1\u984D"
  );
  dst[key] += amount;
  s.issued += amount;
}

// src/engine/state/fresh.js
function fresh(t = Date.now()) {
  return {
    version: 1,
    borrowCapVersion: 1,
    riskPriceVersion: 1,
    pnlVersion: 1,
    achievementVersion: 1,
    achievementCursor: 0,
    achievementNames: [],
    testIsolationVersion: 1,
    month: month(t),
    seq: 0,
    accounts: {},
    users: {},
    stocks: {},
    candidates: [],
    orders: [],
    ipos: [],
    trades: [],
    conditions: [],
    history: [],
    audit: [],
    mm: 0,
    pool: 0,
    bank: 0,
    bankVersion: 1,
    bankLoss: 0,
    issued: 0,
    paused: false,
    source: null,
    sourceError: "\u5C1A\u7121\u5FEB\u7167",
    settled: false,
    settings: { spread: 0.012, depth: 5, lot: 120, sensitivity: 2, levelSpacing: 0.014 },
    quotePolicyVersion: 1,
    backstopVersion: 1,
    activeMakerVersion: 1,
    lastQuote: 0
  };
}
function audit(s, action, details, t) {
  s.audit.push({ t, action, details });
}
function credit(s, u) {
  s.users[u] = {
    cash: 0,
    hold: {},
    basis: {},
    short: {},
    bankrupt: false,
    creditLoan: null,
    financeLoans: {},
    bankruptcies: 0,
    deliveryDefaults: 0,
    rescueFunding: 0,
    marginCall: null
  };
  for (const to of [u, "mm", "pool", "bank"]) mint(s, to, MILLION);
}
function addAccount(s, name, hash2, t) {
  name = String(name).trim();
  fail(/^[\p{L}\p{N}_-]{2,24}$/u.test(name), "\u5E33\u865F\u9650 2\u201324 \u5B57\uFF08\u6587\u5B57\u3001\u6578\u5B57\u3001\u5E95\u7DDA\u3001\u9023\u5B57\u865F\uFF09");
  fail(!values(s.accounts).some((a) => a.name.toLowerCase() === name.toLowerCase()), "\u5E33\u865F\u5DF2\u5B58\u5728");
  fail(!s.settled && t < seasonEnd(s), "\u5E02\u5834\u5DF2\u4F11\u5E02");
  const u = id(s);
  s.accounts[u] = { name, hash: hash2, sessions: [], bankruptcies: 0, deliveryDefaults: 0, activeTitle: null };
  credit(s, u);
  s.users[u].daily = {
    date: new Date(t + 8 * HOUR).toISOString().slice(0, 10),
    base: MILLION,
    baseTime: t,
    last: MILLION,
    lastTime: t,
    history: []
  };
  audit(s, "\u8A3B\u518A", { u, issued: 4 * MILLION }, t);
  return u;
}

// src/engine/state/orderbook.js
var active = (s) => s.orders.filter((o) => o.q > 0);
var reserve = (o) => o.kind === "cover" ? Math.max(0, o.q * o.price - o.c - o.p) : o.side === "buy" || o.kind === "short" ? o.q * o.price : 0;
function lockedCash(s, u) {
  let orders = 0, bids = 0;
  for (const o of s.orders) if (o.q > 0 && o.u === u) orders += reserve(o);
  for (const i of s.ipos)
    if (i.status === "open") {
      for (const b of i.bids) if (b.u === u) bids += b.q * b.price;
    }
  return orders + bids;
}
function lockedShares(s, u, k) {
  let shares = 0;
  for (const o of s.orders)
    if (o.q > 0 && o.u === u && o.k === k && o.side === "sell" && o.kind !== "short") shares += o.q;
  return shares;
}
function borrowReserved(s, k) {
  let shares = 0;
  for (const o of s.orders) if (o.q > 0 && o.k === k && o.kind === "short" && !o.intraday) shares += o.q;
  return shares;
}
var makerLoaned = (x) => x.loaned - (x.naked || 0) - (x.playerLoaned || 0);
var makerBorrowLimit = (x) => Math.floor(x.supply * 0.5);
function makerBorrowFree(s, k, reserved = borrowReserved(s, k)) {
  const x = s.stocks[k];
  return Math.max(0, Math.min(x.inventory - reserved, makerBorrowLimit(x) - makerLoaned(x) - reserved));
}
var intradayReserved = (s, k) => s.orders.filter((o) => o.q > 0 && o.k === k && o.kind === "short" && o.intraday).reduce((n, o) => n + o.q, 0);
var intradayFree = () => Infinity;
var coverOrders = (s, u, k) => s.orders.filter((o) => o.q > 0 && o.u === u && o.k === k && o.kind === "cover");
var available = (s, u) => cash(s, u) - lockedCash(s, u);
var priority = (side) => (a, b) => (side === "buy" ? b.price - a.price : a.price - b.price) || Number(a.id) - Number(b.id);
function book(s, k, side) {
  return s.orders.filter((o) => o.q > 0 && o.k === k && o.side === side).sort(priority(side));
}
function cancel(s, selector) {
  const keep = s.orders.filter((o) => !selector(o));
  if (keep.length !== s.orders.length) s.orders = keep;
}
function orderIndex(s) {
  const byUser = /* @__PURE__ */ new Map(), byStock = /* @__PURE__ */ new Map(), locked = /* @__PURE__ */ new Map(), shares = /* @__PURE__ */ new Map(), borrowed = /* @__PURE__ */ new Map(), intraday = /* @__PURE__ */ new Map();
  const add = (map, key, q) => map.set(key, (map.get(key) || 0) + q);
  function append(o) {
    if (o.q <= 0) return;
    if (!byUser.has(o.u)) byUser.set(o.u, []);
    byUser.get(o.u).push(o);
    if (!byStock.has(o.k)) byStock.set(o.k, { buy: [], sell: [] });
    byStock.get(o.k)[o.side].push(o);
    sorted.delete(byStock.get(o.k)[o.side]);
    add(locked, o.u, reserve(o));
    if (o.kind === "short") add(o.intraday ? intraday : borrowed, o.k, o.q);
    else if (o.side === "sell" && o.kind !== "short") {
      if (!shares.has(o.u)) shares.set(o.u, /* @__PURE__ */ new Map());
      add(shares.get(o.u), o.k, o.q);
    }
  }
  const sorted = /* @__PURE__ */ new Set();
  for (const o of s.orders) append(o);
  for (const ipo of s.ipos)
    if (ipo.status === "open") for (const b of ipo.bids) add(locked, b.u, b.q * b.price);
  return {
    append,
    orders: (u) => byUser.get(u) || [],
    available: (u) => cash(s, u) - (locked.get(u) || 0),
    lockedShares: (u, k) => shares.get(u)?.get(k) || 0,
    borrowReserved: (k) => borrowed.get(k) || 0,
    intradayReserved: (k) => intraday.get(k) || 0,
    book(k, side) {
      const list = byStock.get(k)?.[side];
      if (!list) return [];
      if (!sorted.has(list)) {
        list.sort(priority(side));
        sorted.add(list);
      }
      return list;
    }
  };
}
function writableOrder(s, order2) {
  if (!Object.isFrozen(order2)) return order2;
  const i = s.orders.indexOf(order2);
  if (i < 0) throw Error("Order is no longer resting");
  return s.orders[i] = { ...order2 };
}

// src/engine/state/loans.js
var due = (l) => l ? l.principal + l.interest : 0;
var loans = (a) => [a.creditLoan, ...Object.values(a.financeLoans || {})].filter(Boolean);
var bankDebt = (a) => sum(loans(a).map(due));
function accrue(l, rate, t) {
  if (!l) return;
  let elapsed = Math.max(0, t - l.last);
  if (!elapsed) return;
  let accrued = l.principal * rate * elapsed / DAY + (l.carry || 0), n = Math.floor(accrued);
  l.interest += n;
  l.carry = accrued - n;
  l.last = t;
}
function accrueBank(s, t) {
  t = Math.min(t, seasonEnd(s));
  for (let a of values(s.users)) {
    accrue(a.creditLoan, CREDIT_RATE, t);
    for (let l of Object.values(a.financeLoans || {})) accrue(l, FINANCE_RATE, t);
  }
}
function newLoan(t) {
  return { principal: 0, interest: 0, carry: 0, last: t };
}
function payLoan(s, u, l, amount) {
  if (!l || amount <= 0) return 0;
  let n = Math.min(due(l), Math.floor(amount), Math.max(0, available(s, u)));
  let interest = Math.min(n, l.interest);
  l.interest -= interest;
  l.principal -= n - interest;
  transfer(s, u, "bank", n);
  return n;
}
function trimLoans(a) {
  if (a.creditLoan && !due(a.creditLoan)) a.creditLoan = null;
  for (let [k, l] of Object.entries(a.financeLoans || {})) if (!due(l)) delete a.financeLoans[k];
}
function payAll(s, u, amount) {
  let a = s.users[u], paid = 0;
  for (let l of loans(a)) {
    paid += payLoan(s, u, l, amount - paid);
    if (paid >= amount) break;
  }
  trimLoans(a);
  return paid;
}
function repayOnSale(s, u, k, amount, t) {
  let a = s.users[u], l = a.financeLoans?.[k];
  if (!l) return;
  accrue(l, FINANCE_RATE, Math.min(t, seasonEnd(s)));
  payLoan(s, u, l, amount);
  l.shares = Math.min(l.shares, a.hold[k] || 0);
  trimLoans(a);
}

// src/engine/state/invariants.js
function assertState(s) {
  for (let old of Object.values(s.trailing || {})) assertState(old);
  const index = orderIndex(s);
  let total = s.mm + s.pool + (s.bank || 0) + sum(
    values(s.users).map(
      (a) => a.cash + sum(values(a.short).map((z) => z.collateral + z.proceeds))
    )
  );
  invariant(total === s.issued, "\u8CC7\u91D1\u5E33\u672C\u4E0D\u5E73\u8861 " + total + " / " + s.issued);
  invariant(
    s.mm >= 0 && s.pool >= 0 && (s.bank || 0) >= 0 && index.available("mm") >= 0,
    "\u7CFB\u7D71\u8CC7\u91D1\u4E0D\u8DB3"
  );
  const held2 = /* @__PURE__ */ new Map(), borrowed = /* @__PURE__ */ new Map(), naked = /* @__PURE__ */ new Map(), lenders = /* @__PURE__ */ new Map(), lentClaims = /* @__PURE__ */ new Map();
  for (let [u, a] of Object.entries(s.users)) {
    invariant(a.cash >= 0 && index.available(u) >= 0, "\u73A9\u5BB6\u8CC7\u91D1\u4E0D\u8DB3");
    for (let l of loans(a))
      invariant(
        Number.isSafeInteger(l.principal) && l.principal >= 0 && Number.isSafeInteger(l.interest) && l.interest >= 0,
        "\u9280\u884C\u8CB8\u6B3E\u5E33\u672C\u4E0D\u5E73\u8861"
      );
    for (let [k, q] of Object.entries(a.hold)) {
      held2.set(k, (held2.get(k) || 0) + q);
      invariant(q >= 0 && index.lockedShares(u, k) <= q, "\u73A9\u5BB6\u80A1\u7968\u4E0D\u8DB3");
    }
    for (let [k, z] of Object.entries(a.short)) {
      borrowed.set(k, (borrowed.get(k) || 0) + z.q);
      const n = z.naked || 0, claims = Object.entries(z.lenders || {});
      invariant(n >= 0 && claims.every(([u2, q]) => q > 0 && s.users[u2]) && n + sum(claims.map(([, q]) => q)) <= z.q, "\u501F\u5238\u4F86\u6E90\u4E0D\u5E73\u8861");
      naked.set(k, (naked.get(k) || 0) + n);
      lenders.set(k, (lenders.get(k) || 0) + sum(claims.map(([, q]) => q)));
      for (const [owner, q] of claims) {
        const key = JSON.stringify([owner, k]);
        lentClaims.set(key, (lentClaims.get(key) || 0) + q);
      }
      let os = index.orders(u).filter((o) => o.kind === "cover" && o.k === k);
      invariant(
        sum(os.map((o) => o.q)) <= z.q && sum(os.map((o) => o.c)) <= z.collateral && sum(os.map((o) => o.p)) <= z.proceeds,
        "\u56DE\u88DC\u9396\u5B9A\u984D\u4E0D\u5E73\u8861"
      );
    }
    for (let o of index.orders(u).filter((o2) => o2.kind === "cover"))
      invariant(!!a.short[o.k], "\u56DE\u88DC\u59D4\u8A17\u7121\u7A7A\u55AE");
  }
  for (let x of values(s.stocks).filter((x2) => ["live", "ipo"].includes(x2.status))) {
    invariant(
      x.inventory >= 0 && index.lockedShares("mm", x.id) + index.borrowReserved(x.id) <= x.inventory,
      "\u9020\u5E02\u5EAB\u5B58\u4E0D\u8DB3"
    );
    invariant(x.inventory + (held2.get(x.id) || 0) === x.supply + (x.naked || 0) + (x.failedNaked || 0), "\u80A1\u7968\u5E33\u672C\u4E0D\u5E73\u8861");
    invariant(x.loaned === (borrowed.get(x.id) || 0), "\u501F\u5238\u5E33\u672C\u4E0D\u5E73\u8861");
    invariant((x.naked || 0) === (naked.get(x.id) || 0) && (x.playerLoaned || 0) === (lenders.get(x.id) || 0), "\u65E5\u5167\uFF0F\u73A9\u5BB6\u5238\u6E90\u5E33\u672C\u4E0D\u5E73\u8861");
    invariant(Number.isSafeInteger(x.naked || 0) && (x.naked || 0) >= 0 && Number.isSafeInteger(x.failedNaked || 0) && (x.failedNaked || 0) >= 0, "\u65E5\u5167\u4EA4\u5272\u5E33\u672C\u4E0D\u5E73\u8861");
    for (const [u, q] of Object.entries(x.defaultLenders || {})) {
      const key = JSON.stringify([u, x.id]);
      lentClaims.set(key, (lentClaims.get(key) || 0) + q);
    }
    if (s.borrowCapVersion) invariant(index.borrowReserved(x.id) <= Math.max(0, makerBorrowLimit(x) - makerLoaned(x)), "\u65B0\u501F\u5238\u59D4\u8A17\u8D85\u904E\u984D\u5EA6");
  }
  for (const [u, a] of Object.entries(s.users)) for (const [k, q] of Object.entries(a.lent || {})) {
    const key = JSON.stringify([u, k]);
    invariant(q === (lentClaims.get(key) || 0), "\u51FA\u501F\u6B0A\u76CA\u4E0D\u5E73\u8861");
    lentClaims.delete(key);
  }
  invariant(!lentClaims.size, "\u7F3A\u5C11\u51FA\u501F\u6B0A\u76CA");
}

// src/engine/state/stockLoans.js
function recordDeliveryDefault(s, u, k, z, t) {
  if (!z.naked || z.deliveryDefaultAt != null) return;
  z.deliveryDefaultAt = t;
  const a = s.users[u], account2 = s.accounts[u];
  a.deliveryDefaults = (a.deliveryDefaults || 0) + 1;
  account2.deliveryDefaults = (account2.deliveryDefaults || 0) + 1;
  audit(s, "\u9055\u7D04\u4EA4\u5272", { u, k, q: z.naked }, t);
}
var beneficial = (a, k) => (a.hold[k] || 0) + (a.lent?.[k] || 0);
function reduceClaim(s, owner, k, q) {
  const a = s.users[owner];
  a.lent[k] -= q;
  if (!a.lent[k]) delete a.lent[k];
}
function openIntraday(s, k, z, q, deadline) {
  const x = get(s, k);
  x.naked = (x.naked || 0) + q;
  z.naked = (z.naked || 0) + q;
  z.nakedDeadline = deadline;
}
function returnShares(s, k, z, q) {
  const x = get(s, k);
  let left = q;
  const n = Math.min(left, z.naked || 0);
  if (n) {
    z.naked -= n;
    x.naked -= n;
    left -= n;
    if (!z.naked) {
      delete z.naked;
      delete z.nakedDeadline;
      delete z.deliveryDefaultAt;
    }
  }
  for (const [u, count] of Object.entries(z.lenders || {})) {
    const n2 = Math.min(left, count);
    if (!n2) continue;
    move(s, u, k, n2);
    reduceClaim(s, u, k, n2);
    z.lenders[u] -= n2;
    x.playerLoaned -= n2;
    left -= n2;
    if (!z.lenders[u]) delete z.lenders[u];
  }
  if (left) move(s, "mm", k, left);
  x.loaned -= q;
}
function defaultStockLoan(s, k, z) {
  const x = get(s, k);
  const n = z.naked || 0;
  if (n) {
    x.naked -= n;
    x.failedNaked = (x.failedNaked || 0) + n;
  }
  for (const [u, q] of Object.entries(z.lenders || {})) {
    x.defaultLenders ??= {};
    x.defaultLenders[u] = (x.defaultLenders[u] || 0) + q;
    x.playerLoaned -= q;
  }
  x.loaned -= z.q;
}
function forfeitLender(s, u) {
  for (const a2 of Object.values(s.users)) for (const [k, z] of Object.entries(a2.short)) {
    const q = z.lenders?.[u] || 0;
    if (!q) continue;
    delete z.lenders[u];
    get(s, k).playerLoaned -= q;
  }
  for (const x of Object.values(s.stocks)) if (x.defaultLenders?.[u]) delete x.defaultLenders[u];
  const a = s.users[u];
  delete a.lent;
  delete a.lendOffer;
}
function clearDefaultDeliveries(s) {
  for (const x of Object.values(s.stocks)) {
    if (x.status !== "live" || !x.failedNaked && !Object.keys(x.defaultLenders || {}).length) continue;
    let free = Math.max(0, x.inventory - lockedShares(s, "mm", x.id) - borrowReserved(s, x.id));
    const burn = Math.min(free, x.failedNaked || 0);
    if (burn) {
      x.inventory -= burn;
      x.failedNaked -= burn;
      free -= burn;
    }
    for (const [u, q] of Object.entries(x.defaultLenders || {})) {
      const n = Math.min(free, q);
      if (!n) continue;
      x.inventory -= n;
      move(s, u, x.id, n);
      reduceClaim(s, u, x.id, n);
      free -= n;
      x.defaultLenders[u] -= n;
      if (!x.defaultLenders[u]) delete x.defaultLenders[u];
    }
  }
}

// src/engine/state/regions.js
function marketState(s, r = "AP", create = false) {
  r = regionCode(r);
  if (r === "AP") return s;
  if (create) {
    s.regional ??= {};
    return s.regional[r] ??= { source: null, sourceError: "\u7B49\u5F85\u8A72\u5340\u5FEB\u7167", candidates: [] };
  }
  return s.regional?.[r] || { source: null, sourceError: "\u7B49\u5F85\u8A72\u5340\u5FEB\u7167", candidates: [] };
}
var regionFresh = (s, r, t) => {
  let source = marketState(s, r).source;
  let asOf = s.staggered ? Math.min(t, marketCutoff(s, r)) : t;
  return !!source && asOf - source.end <= 30 * 6e4 && snapshotMonth(s, source.end, r) === s.month;
};
var regionSource = (s, r) => marketState(s, r).source;
function setRegionError(s, r, message) {
  marketState(s, r, true).sourceError = String(message || "\u8CC7\u6599\u540C\u6B65\u5931\u6557").slice(0, 250);
}

// src/engine/market/priceLimit.js
var SHORT_GRACE = 10 * 60 * 1e3;
var priceLimitEnabled = (s) => !!s.staggered && s.month >= "2027-01";
function limitsActive(s, x, t) {
  return priceLimitEnabled(s) && x?.status === "live" && t < marketCutoff(s, stockRegion(x)) - 24 * HOUR;
}
function openingPrice(s, x) {
  return Math.max(1, Math.round(x.listPrice ?? s.ipos.find((i) => i.k === x.id && i.status === "closed")?.price ?? x.last ?? Math.max(1, Math.round(1e3 * (x.rank <= 50 ? 3 : 1) / Math.sqrt(x.rank || 2001))) * (x.anchor || 1)));
}
function dailyBand(s, x, t) {
  if (!limitsActive(s, x, t)) return null;
  const day = dayStart(t);
  let base = x.dailyBand?.day === day ? x.dailyBand.base : null;
  if (base == null) {
    if (x.dailyBand) base = x.last ?? x.dailyBand.base;
    else {
      for (let i = s.trades.length - 1; i >= 0; i--) {
        const v = s.trades[i];
        if (v.k === x.id && v.t < day && v.kind !== "liquidation-correction") {
          base = v.price;
          break;
        }
      }
      base ??= x.last ?? openingPrice(s, x);
    }
  }
  base = Math.max(1, Math.round(base));
  return { day, base, lower: Math.max(1, Math.ceil(base * 9 / 10)), upper: Math.max(1, Math.floor(base * 11 / 10)) };
}
function ensureBand(s, x, t) {
  const band = dailyBand(s, x, t);
  if (band && x.dailyBand?.day !== band.day) x.dailyBand = { day: band.day, base: band.base };
  return band;
}
var inBand = (band, p2) => !band || p2 >= band.lower && p2 <= band.upper;
var clampBand = (band, p2) => band ? Math.max(band.lower, Math.min(band.upper, p2)) : p2;

// src/engine/market/pricing.js
var weight = (r) => r > 0 ? (r <= 50 ? 3 : 1) / Math.sqrt(r) : 0;
var ref = (r) => Math.max(1, Math.round(1e3 * weight(r)));
var ipoFloor = (r) => Math.max(10, Math.min(100, Math.round(ref(r) * 0.1)));
var convergence = (s, t, r = "AP") => Math.max(0, Math.min(1, 1 - (marketCutoff(s, r) - t) / (24 * HOUR)));
function mark(s, k, t = Date.now(), stats) {
  const x = get(s, k);
  const base = ref(x.rank || 2001) * x.anchor * Math.exp(s.settings.sensitivity * (x.initialInventory - x.inventory - x.loaned) / x.supply);
  const blend = convergence(s, t, stockRegion(x));
  const target = blend && x.status === "live" && !x.absent && !x.ambiguous ? expected(s, k, null, stats) : null;
  return Math.max(1, Math.round(target === null ? base : base * (1 - blend) + target * blend));
}
var RISK_TRADE_WEIGHT = 0.85;
var RISK_HALF_VOLUME = 200;
var SELF_TRADE_RISK_WEIGHT = 0.25;
function observeRiskTrade(s, k, q, price, t) {
  const x = get(s, k), prev = x.riskTradePrice ?? mark(s, k, t);
  const w = -Math.expm1(-Math.LN2 * q / RISK_HALF_VOLUME);
  x.riskTradePrice = Math.exp(Math.log(prev) * (1 - w) + Math.log(price) * w);
}
function riskReference(s, k, t = Date.now(), stats) {
  const x = get(s, k), base = mark(s, k, t, stats);
  const band = dailyBand(s, x, t);
  if (!Number.isFinite(x.riskTradePrice) || x.riskTradePrice <= 0) return clampBand(band, base);
  const w = RISK_TRADE_WEIGHT * (1 - convergence(s, t, stockRegion(x)));
  return clampBand(band, Math.max(1, Math.round(base * (1 - w) + x.riskTradePrice * w)));
}
function initializeRiskPrices(s, t) {
  if (s.riskPriceVersion === 1 || s.settled) return;
  const pending = /* @__PURE__ */ new Map();
  const volume = /* @__PURE__ */ new Map();
  for (let i = s.trades.length - 1; i >= 0; i--) {
    const row = s.trades[i];
    if (row.t < t - 24 * HOUR) break;
    if (row.kind === "IPO" || row.kind === "liquidation-correction" || row.t > t || s.stocks[row.k]?.status !== "live" || s.stocks[row.k].riskTradePrice != null) continue;
    const q = Math.min(row.q, 2e3 - (volume.get(row.k) || 0));
    if (q <= 0 || !(row.price > 0)) continue;
    volume.set(row.k, (volume.get(row.k) || 0) + q);
    if (!pending.has(row.k)) pending.set(row.k, []);
    pending.get(row.k).push({ ...row, q });
  }
  for (const [k, rows] of pending) for (const row of rows.reverse()) observeRiskTrade(s, k, row.q * (row.buyer === row.seller ? SELF_TRADE_RISK_WEIGHT : 1), row.price, t);
  s.riskPriceVersion = 1;
}
var settlementRate = (pool, denom) => denom > 0 ? Math.min(SETTLEMENT_CAP, pool / denom) : 0;
var held = (s, k) => sum(values(s.users).map((a) => a.hold[k] || 0));
function holdings(s) {
  const totals = /* @__PURE__ */ new Map();
  for (const a of values(s.users))
    for (const [k, q] of Object.entries(a.hold)) totals.set(k, (totals.get(k) || 0) + q);
  return (k) => totals.get(k) || 0;
}
function lazyMarketStats(s) {
  let stats;
  return {
    get total() {
      return (stats ??= marketStats(s)).total;
    }
  };
}
function marketStats(s) {
  const shares = holdings(s);
  let total = 0;
  for (const x of values(s.stocks))
    if ((x.status === "live" || x.status === "ipo") && !x.absent && !x.ambiguous)
      total += shares(x.id) * weight(x.rank);
  return { total };
}
function expected(s, k, r = null, stats) {
  let x = get(s, k);
  if (x.status === "delisted" || x.status === "settled") return 0;
  if (r === null && (x.absent || x.ambiguous)) return 0;
  let w = weight(r ?? x.rank);
  if (!w) return 0;
  let total = stats && r === null ? stats.total : sum(
    values(s.stocks).filter((y) => y.status === "live" || y.status === "ipo").map(
      (y) => held(s, y.id) * (y.id === k ? w : y.absent || y.ambiguous ? 0 : weight(y.rank))
    )
  );
  return settlementRate(s.pool, total || w) * w;
}

// src/engine/market/valuation.js
function liquidation(s, u, k, index, t) {
  let q = hold(s, u, k), total = 0;
  for (let o of (index ? index.book(k, "buy") : book(s, k, "buy")).filter((o2) => o2.u !== u && inBand(dailyBand(s, get(s, k), t), o2.price))) {
    let n = Math.min(q, o.q);
    total += n * o.price;
    q -= n;
    if (!q) break;
  }
  return total;
}
function collateralPrice(s, k, t, stats) {
  let x = get(s, k);
  if (x.absent || x.ambiguous || x.status !== "live") return 0;
  const price = mark(s, k, t, stats);
  return Math.min(x.last ?? price, price);
}
function safeEquity(s, u, t, stats) {
  let a = s.users[u], net = a.cash - bankDebt(a);
  for (const k of /* @__PURE__ */ new Set([...Object.keys(a.hold), ...Object.keys(a.lent || {})])) net += beneficial(a, k) * collateralPrice(s, k, t, stats);
  for (let [k, z] of Object.entries(a.short)) {
    let x = get(s, k);
    net += z.collateral + z.proceeds - z.q * Math.max(clampBand(dailyBand(s, x, t), mark(s, k, t, stats)), riskReference(s, k, t, stats));
  }
  return net;
}
var accountEquity = (s, u, t, stats) => valueAccount(s, u, t, false, stats);
var assets = (s, u, t = Date.now(), stats, index) => valueAccount(s, u, t, true, stats, index);
function valueAccount(s, u, t, details, stats, index) {
  let a = s.users[u], equity = a.cash, liquid = a.cash, unrealizedPnl = 0, missingCost = false;
  let longPnl = details ? {} : null, shortPnl = details ? {} : null;
  for (const k of /* @__PURE__ */ new Set([...Object.keys(a.hold), ...Object.keys(a.lent || {})])) {
    const q = beneficial(a, k);
    let x = get(s, k), price = x.last ?? mark(s, k, t, stats), basis = a.basis?.[k];
    equity += q * price;
    if (!details) continue;
    liquid += liquidation(s, u, k, index, t);
    let pnl = Number.isFinite(basis) ? q * (price - basis) : null;
    longPnl[k] = { price, pnl };
    if (pnl === null) missingCost = true;
    else unrealizedPnl += pnl;
  }
  for (let [k, z] of Object.entries(a.short)) {
    let price = riskReference(s, k, t, stats), pnl = z.proceeds - z.q * price;
    equity += z.collateral + pnl;
    if (!details) continue;
    shortPnl[k] = { price, pnl };
    unrealizedPnl += pnl;
    let q = z.q, cost = 0;
    for (let o of (index ? index.book(k, "sell") : book(s, k, "sell")).filter((o2) => o2.u !== u && inBand(dailyBand(s, get(s, k), t), o2.price))) {
      let n = Math.min(q, o.q);
      cost += n * o.price;
      q -= n;
      if (!q) break;
    }
    liquid += z.collateral + z.proceeds - cost - q * price;
  }
  let debt = bankDebt(a);
  if (!details) return equity - debt;
  return {
    grossEquity: equity,
    equity: equity - debt,
    liquid: liquid - debt,
    debt,
    unrealizedPnl: missingCost ? null : unrealizedPnl,
    longPnl,
    shortPnl
  };
}
var hasFrozen = (s, u, t) => s.staggered && [...Object.keys(s.users[u].hold), ...Object.keys(s.users[u].lent || {}), ...Object.keys(s.users[u].short)].some(
  (k) => !marketOpen(s, stockRegion(s.stocks[k]), t)
);

// src/engine/market/access.js
function eligible(s, t) {
  fail(!s.paused && !s.settled && t < seasonEnd(s), "\u5E02\u5834\u4F11\u5E02");
}
function tradable(s, k, t) {
  eligible(s, t);
  const x = get(s, k);
  fail(marketOpen(s, stockRegion(x), t), "\u8A72\u5340\u5DF2\u4F11\u5E02\u6216\u5C1A\u672A\u958B\u5E02");
  fail(x.status === "live" && !x.ambiguous && !x.halt, "\u80A1\u7968\u66AB\u505C\u4EA4\u6613");
  return x;
}
function openingAllowed(s, u, t) {
  if (hasFrozen(s, u, t))
    fail(accountEquity(s, u, t) > 0, "\u4F11\u5E02\u51CD\u7D50\u90E8\u4F4D\u5F85\u7D50\u7B97\uFF0C\u8CC7\u7522\u4E0D\u8DB3\u4E0D\u53EF\u65B0\u589E\u90E8\u4F4D");
  let c = s.users[u]?.marginCall;
  fail(!c || t < c.deadline, "\u8FFD\u7E73\u903E\u671F\uFF0C\u8ACB\u5148\u9084\u6B3E\u6216\u5E73\u5009");
}

// src/engine/market/matching.js
function execute(s, k, buyer, seller, q, price, t, kind = "trade") {
  fail(q > 0 && cash(s, buyer) >= q * price && hold(s, seller, k) >= q, "\u8CC7\u91D1\u6216\u80A1\u7968\u4E0D\u8DB3");
  transfer(s, buyer, seller, q * price);
  let oldHold = buyer === "mm" ? hold(s, buyer, k) : beneficial(s.users[buyer], k);
  if (buyer !== "mm") {
    let a = s.users[buyer];
    a.basis ??= {};
    a.basis[k] = ((a.basis[k] || 0) * oldHold + q * price) / (oldHold + q);
  }
  move(s, seller, k, -q);
  if (seller !== "mm" && !beneficial(s.users[seller], k)) delete s.users[seller].basis?.[k];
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
    sellerPnl: null
  });
}
function portion(o, q) {
  return {
    c: q === o.q ? o.c : Math.floor(o.c * q / o.q),
    p: q === o.q ? o.p : Math.floor(o.p * q / o.q),
    basis: o.liquidationBasis == null ? null : q === o.q ? o.liquidationBasis : Math.floor(o.liquidationBasis * q / o.q)
  };
}
function sliced(o, q) {
  let n = { ...o, q: o.q - q };
  if (o.kind === "cover") {
    let f = portion(o, q);
    n.c -= f.c;
    n.p -= f.p;
    if (f.basis != null) n.liquidationBasis -= f.basis;
  }
  return n;
}
function fillCheck(s, o, price, resting) {
  const short2 = o.kind === "short", cover2 = o.kind === "cover";
  const funds = short2 || o.side === "buy" ? available(s, o.u) : 0;
  const shares = short2 ? o.intraday ? Infinity : get(s, o.k).inventory - lockedShares(s, "mm", o.k) - borrowReserved(s, o.k) : o.side === "sell" ? hold(s, o.u, o.k) - lockedShares(s, o.u, o.k) - (o.u === "mm" ? borrowReserved(s, o.k) : 0) : 0;
  const capFree = short2 ? o.intraday ? intradayFree(s, o.k, intradayReserved(s, o.k) - (resting ? o.q : 0)) : Math.max(0, makerBorrowLimit(get(s, o.k)) - makerLoaned(get(s, o.k)) - borrowReserved(s, o.k) + (resting ? o.q : 0)) : 0;
  return (q) => {
    if (o.side === "sell" && shares + (resting ? q : 0) < q) return false;
    if (short2 && q > capFree) return false;
    if (o.side === "sell" && !short2) return true;
    const released = resting ? reserve(o) - reserve(sliced(o, q)) : 0;
    const part = cover2 ? portion(o, q) : null;
    return funds + released + (part ? part.c + part.p : 0) >= q * price;
  };
}
function fillOrder(s, buyer, seller, q, price, t) {
  let k = buyer.k, x = get(s, k), cost = q * price, buyerPnl = null, sellerPnl = null;
  if (buyer.u === seller.u) {
    x.last = price;
    x.volume += q;
    observeRiskTrade(s, k, q * SELF_TRADE_RISK_WEIGHT, price, t);
    s.trades.push({ id: id(s), k, buyer: buyer.u, seller: seller.u, q, price, t, buyOrder: buyer.id, sellOrder: seller.id, buyerPnl: 0, sellerPnl: 0, kind: "self" });
    return;
  }
  const allocation = buyer.kind === "cover" ? portion(buyer, q) : null;
  if (allocation) releaseShort(s, s.users[buyer.u].short[k], buyer.u, allocation.c, allocation.p);
  if (seller.kind === "short") {
    if (!seller.intraday) move(s, "mm", k, -q);
    x.loaned += q;
    let a = s.users[seller.u], z = a.short[k] ??= { q: 0, entry: 0, collateral: 0, proceeds: 0, forced: false };
    if (seller.intraday) openIntraday(s, k, z, q, seller.deadline);
    z.entry = (z.entry * z.q + cost) / (z.q + q);
    z.q += q;
    transfer(s, seller.u, collateral(z), cost);
    transfer(s, buyer.u, proceeds(z), cost);
  } else {
    if (seller.u !== "mm" && Number.isFinite(s.users[seller.u].basis?.[k]))
      sellerPnl = cost - q * s.users[seller.u].basis[k];
    transfer(s, buyer.u, seller.u, cost);
    move(s, seller.u, k, -q);
    if (seller.u !== "mm") {
      if (!beneficial(s.users[seller.u], k)) delete s.users[seller.u].basis?.[k];
      repayOnSale(s, seller.u, k, cost, t);
    }
  }
  if (buyer.kind === "cover") {
    let a = s.users[buyer.u], z = a.short[k], f = allocation;
    buyerPnl = (f.basis ?? f.p) - cost;
    z.q -= q;
    returnShares(s, k, z, q);
    if (!z.q) {
      buyerPnl += z.proceeds;
      releaseShort(s, z, buyer.u);
      delete a.short[k];
    } else z.entry = z.proceeds / z.q;
  } else {
    let old = buyer.u === "mm" ? hold(s, buyer.u, k) : beneficial(s.users[buyer.u], k);
    if (buyer.u !== "mm") {
      let a = s.users[buyer.u];
      a.basis ??= {};
      a.basis[k] = ((a.basis[k] || 0) * old + cost) / (old + q);
    }
    move(s, buyer.u, k, q);
  }
  x.last = price;
  x.volume += q;
  observeRiskTrade(s, k, q, price, t);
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
    kind: buyer.kind === "cover" ? seller.kind === "short" ? "short/cover" : "cover" : seller.kind === "short" ? "short" : "trade"
  });
}
function makerBatch(s, t) {
  let index = orderIndex(s);
  return {
    budget: () => index.available("mm"),
    inventory: (x) => x.inventory - index.lockedShares("mm", x.id) - index.borrowReserved(x.id),
    submit(o) {
      const band = ensureBand(s, get(s, o.k), t);
      if (band && (o.side === "buy" && o.price < band.lower || o.side === "sell" && o.price > band.upper)) return;
      o.price = clampBand(band, o.price);
      if (o.side === "buy") o.q = Math.min(o.q, Math.floor(index.available("mm") / o.price));
      if (o.q <= 0) return;
      const side = o.side === "buy" ? "sell" : "buy";
      const opposite = index.book(o.k, side);
      const filled = match(s, o, t, false, false, opposite, index);
      if (filled) index = orderIndex(s);
      else if (o.q > 0) index.append(o);
    }
  };
}
function route(s, o, t, market = false, ioc = false) {
  return match(s, o, t, market, ioc, book(s, o.k, o.side === "buy" ? "sell" : "buy"));
}
function match(s, o, t, market, ioc, opposite, index) {
  const band = ensureBand(s, get(s, o.k), t);
  const suspended = !market && !inBand(band, o.price);
  let filled = 0;
  for (const a of suspended ? [] : opposite) {
    if (!inBand(band, a.price)) continue;
    if (o.playerOnly && (a.u === "mm" || o.kind === "cover" && a.kind === "short")) continue;
    if (a.u === o.u && (o.u === "mm" || o.kind || a.kind || ioc)) continue;
    if (!market && (o.side === "buy" ? a.price > o.price : a.price < o.price)) break;
    let lo = 0, hi = Math.min(o.q, a.q);
    const incoming = fillCheck(s, o, a.price, false), resting = fillCheck(s, a, a.price, true);
    while (lo < hi) {
      let q = Math.ceil((lo + hi) / 2);
      if (incoming(q) && resting(q)) lo = q;
      else hi = q - 1;
    }
    if (!lo) continue;
    fillOrder(s, o.side === "buy" ? o : a, o.side === "sell" ? o : a, lo, a.price, t);
    Object.assign(writableOrder(s, a), sliced(a, lo));
    Object.assign(o, sliced(o, lo));
    filled += lo;
    if (!o.q) break;
  }
  if (filled) s.orders = s.orders.filter((a) => a.q > 0);
  if (!market && !ioc && o.q) {
    if (o.kind === "short")
      o.q = Math.min(
        o.q,
        Math.floor(available(s, o.u) / o.price),
        o.intraday ? intradayFree(s, o.k) : Math.max(0, Math.min(get(s, o.k).inventory - lockedShares(s, "mm", o.k) - borrowReserved(s, o.k), makerBorrowLimit(get(s, o.k)) - makerLoaned(get(s, o.k)) - borrowReserved(s, o.k)))
      );
    if (o.q > 0) {
      fail(
        (index && !filled ? index.available(o.u) : available(s, o.u)) >= reserve(o),
        "\u53EF\u7528\u8CC7\u91D1\u4E0D\u8DB3"
      );
      s.orders.push(o);
    }
  }
  return filled;
}

// src/engine/market/snapshot.js
function decodeSnapshot(d, region = "AP", targetMonth = null) {
  region = regionCode(region);
  let sourceRegion = region === "NA" ? "US" : region;
  fail(
    d?.format === 1 && d.region === sourceRegion && d.mode === "standard" && !d.sample && Array.isArray(d.names) && Array.isArray(d.snapshots),
    "\u4E0D\u662F\u8A72\u5340\u6B63\u5F0F\u6A19\u6E96\u5FEB\u7167"
  );
  const valid = (v2) => Number.isFinite(Date.parse(v2?.end)) && Array.isArray(v2.ranks) && Number.isSafeInteger(v2.total) && v2.ranks.length >= Math.min(2e3, v2.total) && v2.consistency === "boundary_checked_not_atomic" && !v2.partial && !v2.rescue && !v2.stale;
  const all = d.snapshots.filter(
    (v2) => valid(v2) && (!targetMonth || regionMonth(Date.parse(v2.end), region) === targetMonth)
  ).sort((a, b) => Date.parse(b.end) - Date.parse(a.end)), v = all[0];
  fail(v, "\u6C92\u6709\u5B8C\u6574\u5FEB\u7167");
  const namesOf = (v2) => v2.ranks.slice(0, 2e3).map((i) => d.names[i]);
  let end = Date.parse(v.end), names = namesOf(v);
  fail(
    names.every((n) => typeof n === "string" && (region !== "AP" || n.length)),
    "\u6392\u540D\u7D22\u5F15\u932F\u8AA4"
  );
  const midnight = dayStart(end), prev = all.find((v2) => {
    let p2 = Date.parse(v2.end);
    return p2 < midnight && p2 >= midnight - 24 * HOUR && month(p2) === month(end);
  });
  let previous = null;
  if (prev) {
    let n = namesOf(prev);
    if (n.every((x) => typeof x === "string" && (region !== "AP" || x.length)))
      previous = { end: Date.parse(prev.end), names: n };
  }
  return { end, season: d.season, names, previous, region };
}
function rememberRankClose(s, v) {
  const date = taipeiDay(v.end), midnight = dayStart(v.end);
  const inPreviousDay = (end) => Number.isFinite(end) && end >= midnight - 24 * HOUR && end < midnight && snapshotMonth(s, end, v.region || "AP") === s.month;
  if (s.rankBaseline?.date !== date)
    s.rankBaseline = { date, end: null, ranks: {}, verified: false };
  let b = s.rankBaseline;
  if (inPreviousDay(s.source?.end) && (b.end === null || s.source.end >= b.end)) {
    b.end = s.source.end;
    b.ranks = Object.fromEntries(
      s.candidates.filter((c) => !c.ambiguous).map((c) => [c.name, c.rank])
    );
    b.verified = true;
  }
  if (v.previous && inPreviousDay(v.previous.end) && (b.end === null || v.previous.end > b.end)) {
    let counts = /* @__PURE__ */ new Map();
    for (let n of v.previous.names) counts.set(n, (counts.get(n) || 0) + 1);
    b.end = v.previous.end;
    b.ranks = Object.fromEntries(
      v.previous.names.map((n, i) => [n, i + 1]).filter(([n]) => counts.get(n) === 1)
    );
    b.verified = false;
  }
}
function dailyRankChange(s, x, t) {
  let m = marketState(s, stockRegion(x)), b = m.rankBaseline, n = rawStockName(x);
  if (!b || b.date !== taipeiDay(t) || x.absent || x.ambiguous || !owns(b.ranks, n) || !b.verified && (m.sameNameTracks || []).some((y) => y.name === n))
    return { previousRank: null, rankChange: null };
  let previousRank = b.ranks[n];
  return { previousRank, rankChange: previousRank - x.rank };
}
function sameNameCandidates(s, names) {
  const groups = /* @__PURE__ */ new Map();
  names.forEach((name, i) => {
    if (!name.trim()) return;
    if (!groups.has(name)) groups.set(name, []);
    groups.get(name).push(i + 1);
  });
  const tracks = new Map((s.sameNameTracks || []).map((x) => [x.name, x])), blocked = /* @__PURE__ */ new Set(), list = [];
  const activeStocks = values(s.stocks).filter((x) => ["live", "ipo"].includes(x.status));
  const priorByName = /* @__PURE__ */ new Map();
  for (let c of s.candidates) {
    let n = c.rawName || c.name;
    if (!priorByName.has(n)) priorByName.set(n, []);
    priorByName.get(n).push(c);
  }
  const near = (a, b) => Math.abs(a - b) <= Math.max(10, Math.min(60, Math.ceil(b * 0.12)));
  for (const [name, rs] of groups) {
    let tr = tracks.get(name);
    let prior = priorByName.get(name) || [];
    if (!tr && rs.length === 1 && prior.length < 2) {
      list.push({ name, rank: rs[0], ambiguous: false });
      continue;
    }
    if (!tr) {
      let old = activeStocks.find((x) => x.name === name)?.rank ?? s.candidates.find((c) => c.name === name)?.rank ?? rs[0];
      tr = {
        name,
        rank: old,
        secondary: prior.filter((c) => c.rank !== old).map((c) => c.rank),
        uncertain: false
      };
      tracks.set(name, tr);
    }
    let close = rs.filter((r) => near(r, tr.rank)), primary = close.length === 1 && close[0] === rs[0] && !tr.uncertain;
    if (close.length > 1 || close.length === 1 && close[0] !== rs[0] || primary && tr.secondary.some((r) => near(rs[0], r))) {
      tr.uncertain = true;
      primary = false;
    }
    if (!primary) {
      if (tr.uncertain || !rs.every((r) => tr.secondary.some((old) => near(r, old)))) {
        tr.uncertain = true;
        blocked.add(name);
      }
    } else {
      tr.rank = rs[0];
      if (rs.length > 1) tr.secondary = rs.slice(1);
    }
    for (let i = 0; i < rs.length; i++) {
      let rank = rs[i];
      if (primary && i === 0)
        list.push({ name, rank, ambiguous: false, primary: true, rawName: name });
      else {
        let n = primary ? i + 1 : i + 2, label = name + "\uFF08\u540C\u540D " + n + "\uFF09";
        while (groups.has(label) || list.some((c) => c.name === label))
          label = name + "\uFF08\u540C\u540D " + ++n + "\uFF09";
        list.push({ name: label, rawName: name, rank, ambiguous: true, duplicate: true });
      }
    }
  }
  s.sameNameTracks = [...tracks.values()];
  return { list: list.sort((a, b) => a.rank - b.rank), blocked, tracks };
}
function validateSnapshotTime(s, v, t, region) {
  fail(
    v.end <= t + 6e4 && (t - v.end <= 30 * 6e4 || s.staggered && t >= marketCutoff(s, region) && v.end >= marketCutoff(s, region) - 10 * 6e4 && v.end < marketCutoff(s, region)),
    "\u5FEB\u7167\u6642\u9593\u7570\u5E38\u6216\u904E\u820A"
  );
}
function applySnapshot(s, v, t) {
  const pending = [];
  let region = regionCode(v.region || "AP"), m = marketState(s, region, true);
  validateSnapshotTime(s, v, t, region);
  if (snapshotMonth(s, v.end, region) !== s.month || m.source && v.end < m.source.end)
    return false;
  let actual = values(s.stocks).filter((x) => stockRegion(x) === region);
  let ctx = {
    ...m,
    month: s.month,
    staggered: s.staggered,
    stocks: Object.fromEntries(actual.map((x) => [x.id, { ...x, name: rawStockName(x) }]))
  };
  rememberRankClose(ctx, v);
  m.rankBaseline = ctx.rankBaseline;
  if (m.source && v.end === m.source.end && m.sameNameTracks) {
    m.sourceError = "";
    return false;
  }
  let { list, blocked, tracks } = sameNameCandidates(ctx, v.names);
  m.candidates = list;
  m.sameNameTracks = ctx.sameNameTracks;
  let ranks = new Map(list.filter((c) => !c.ambiguous).map((c) => [c.name, c.rank]));
  for (let x of actual.filter((x2) => ["live", "ipo"].includes(x2.status))) {
    let name = rawStockName(x);
    if (blocked.has(name)) {
      x.ambiguous = true;
      x.missing = 0;
      cancel(s, (o) => o.k === x.id);
      continue;
    }
    if (x.ambiguous && !tracks.has(name)) continue;
    if (ranks.has(name)) {
      x.ambiguous = false;
      x.rank = ranks.get(name);
      x.missing = 0;
      x.absent = false;
    } else {
      if (x.ambiguous) continue;
      x.absent = true;
      if (m.source && v.end - m.source.end <= 10 * 6e4)
        x.missing = (x.missing || 0) + (v.end - m.source.end);
      else x.missing = 0;
      if (x.missing >= HOUR) pending.push(x.id);
    }
  }
  m.source = { end: v.end, season: v.season };
  m.sourceError = "";
  return pending;
}

// src/engine/features/achievements.js
var STOCK_ACHIEVEMENT = 1e5;
var SHAREHOLDER_PERCENT = 20;
var WEALTH_TITLES = [
  [2e6, "\u767E\u842C\u5BCC\u7FC1"],
  [5e6, "\u80A1\u5E02\u5927\u4EA8"],
  [1e7, "\u8CC7\u672C\u5DE8\u7378"],
  [5e7, "\u83EF\u723E\u8857\u4E4B\u738B"]
];
var BANKRUPT_TITLES = [
  [1, "\u7834\u7522\u65B0\u624B"],
  [3, "\u97ED\u83DC\u4E4B\u738B"],
  [5, "\u7834\u7522\u5E38\u5BA2"],
  [10, "\u4E0D\u6B7B\u97ED\u83DC"]
];
function achievementBook(account2) {
  return account2.achievementBook ??= { peak: 0, stocks: {} };
}
function rememberAchievementName(s, name, known) {
  if (typeof name === "string" && name.length && !(known ? known.has(name) : s.achievementNames.includes(name))) {
    known?.add(name);
    s.achievementNames.push(name);
  }
}
function stockAchievementResult(s, u, name, kind, pnl, season, t) {
  if (!s.accounts[u] || typeof name !== "string" || !Number.isFinite(pnl)) return;
  rememberAchievementName(s, name);
  let a = achievementBook(s.accounts[u]), key = kind + ":" + name;
  let z = a.stocks[key] ??= { best: 0, net: 0, month: season, earnedAt: null };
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
  if (Number.isFinite(v.sellerPnl) && v.kind !== "short" && v.kind !== "short/cover")
    stockAchievementResult(s, v.seller, name, "fan", v.sellerPnl, season, v.t);
  if (Number.isFinite(v.buyerPnl) && !v.buyerPnlEstimated && (v.kind === "cover" || v.kind === "short/cover"))
    stockAchievementResult(s, v.buyer, name, "anti", v.buyerPnl, season, v.t);
}
function restoreAchievements(s) {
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
function syncAchievements(s, t) {
  const known = new Set(s.achievementNames);
  for (let x of values(s.stocks))
    if (["live", "delisted", "settled"].includes(x.status))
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
      if (!x || x.status !== "live" || x.ambiguous || x.supply <= 0 || q <= 0) continue;
      let key = "shareholder:" + x.name, z = b.stocks[key] ??= { best: 0, earnedAt: null };
      z.best = Math.max(z.best, 100 * q / x.supply);
      if (z.best >= SHAREHOLDER_PERCENT - 1e-9 && z.earnedAt === null) z.earnedAt = t;
    }
  }
}
var stockTitle = (name, kind) => name + (kind === "fan" ? "\u7684\u7C89\u7D72" : kind === "anti" ? "\u7684\u9ED1\u7C89" : "\u7684\u5927\u80A1\u6771");
function achievementRows(s, u) {
  let account2 = s.accounts[u], b = account2?.achievementBook || { peak: 0, stocks: {} }, rows = [];
  for (let [target, title] of WEALTH_TITLES)
    rows.push({
      id: "wealth:" + target,
      title,
      category: "wealth",
      target,
      progress: b.peak || 0,
      condition: "\u751F\u6DAF\u6700\u9AD8\u7AF6\u8CFD\u8CC7\u7522\u9054 " + target.toLocaleString("en-US"),
      unlocked: (b.peak || 0) >= target
    });
  for (let [target, title] of BANKRUPT_TITLES)
    rows.push({
      id: "bankrupt:" + target,
      title,
      category: "bankrupt",
      target,
      progress: account2?.bankruptcies || 0,
      condition: "\u751F\u6DAF\u7D2F\u8A08\u7834\u7522 " + target + " \u6B21",
      unlocked: (account2?.bankruptcies || 0) >= target
    });
  for (let name of (s.achievementNames || []).slice().sort((a, b2) => a.localeCompare(b2)))
    for (let kind of ["fan", "anti", "shareholder"]) {
      let id2 = kind + ":" + name, z = b.stocks[id2], direction = kind === "fan" ? "\u505A\u591A" : "\u653E\u7A7A";
      rows.push({
        id: id2,
        title: stockTitle(name, kind),
        category: kind,
        name,
        target: kind === "shareholder" ? SHAREHOLDER_PERCENT : STOCK_ACHIEVEMENT,
        progress: z?.best || 0,
        condition: kind === "shareholder" ? "\u5BE6\u969B\u6301\u6709 " + name + " \u767C\u884C\u80A1\u6578\u7684 20%" : "\u4EFB\u4E00\u8CFD\u5B63 " + direction + " " + name + " \u7684\u7D2F\u8A08\u5DF2\u5BE6\u73FE\u6DE8\u7372\u5229\u9054 100,000",
        unlocked: z?.earnedAt != null,
        earnedAt: z?.earnedAt ?? null
      });
    }
  return rows;
}
function unlockedTitle(s, u, id2) {
  const account2 = s.accounts[u], book2 = account2?.achievementBook;
  if (!account2) return null;
  for (const [target, title] of WEALTH_TITLES)
    if (id2 === "wealth:" + target) return book2?.peak >= target ? title : null;
  for (const [target, title] of BANKRUPT_TITLES)
    if (id2 === "bankrupt:" + target) return account2.bankruptcies >= target ? title : null;
  const colon = id2.indexOf(":"), kind = id2.slice(0, colon), name = id2.slice(colon + 1);
  if (!["fan", "anti", "shareholder"].includes(kind) || book2?.stocks[id2]?.earnedAt == null || !s.achievementNames.includes(name))
    return null;
  return stockTitle(name, kind);
}
function equippedTitle(s, u) {
  let selected = s.accounts[u]?.activeTitle;
  if (!selected) return null;
  return unlockedTitle(s, u, selected);
}
function selectTitle(s, u, title, t) {
  fail(s.accounts[u], "\u8ACB\u5148\u767B\u5165");
  syncAchievements(s, t);
  title = String(title ?? "");
  fail(!title || unlockedTitle(s, u, title), "\u5C1A\u672A\u89E3\u9396\u8A72\u7A31\u865F");
  s.accounts[u].activeTitle = title || null;
}
function recordEarnings(s, earnings, t, results = []) {
  for (const { u, name, kind, amount } of earnings)
    stockAchievementResult(s, u, name, kind, amount, s.month, t);
  for (const { u, score } of results) {
    const book2 = achievementBook(s.accounts[u]);
    book2.peak = Math.max(book2.peak, score);
  }
}

// src/engine/core/copy.js
function copyRecord(value) {
  if (!value || typeof value !== "object") return value;
  if (Array.isArray(value)) return value.map(copyRecord);
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, copyRecord(item)]));
}

// src/engine/state/transaction.js
function tradeDraft(s, u, k) {
  const participants = /* @__PURE__ */ new Set([u]);
  const orders = s.orders.map((o) => {
    if (o.k !== k) return o;
    participants.add(o.u);
    return { ...o };
  });
  for (const a of Object.values(s.users)) for (const lender of Object.keys(a.short[k]?.lenders || {})) participants.add(lender);
  const users = { ...s.users };
  for (const id2 of participants) if (id2 !== "mm") users[id2] = copyRecord(s.users[id2]);
  return {
    ...s,
    users,
    orders,
    stocks: { ...s.stocks, [k]: copyRecord(s.stocks[k]) },
    trades: [],
    audit: []
  };
}
function commitTrade(s, draft) {
  for (const key of ["users", "stocks", "orders", "bank", "mm", "seq"]) s[key] = draft[key];
  for (const row of draft.trades) s.trades.push(row);
  for (const row of draft.audit) s.audit.push(row);
}

// src/engine/features/short.js
function short(s, u, d, t) {
  return shortResult(s, u, d, t).filled;
}
function shortResult(s, u, d, t) {
  const x = tradable(s, d.k, t), a = p(s, u), requested = int(d.q, 1, d.intraday ? 1e6 : 1e4);
  fail(!a.short[d.k]?.forced && !a.short[d.k]?.riskDeadline, "\u7A7A\u55AE\u8FFD\u7E73\u6216\u5F37\u5236\u56DE\u88DC\u4E2D\uFF0C\u4E0D\u53EF\u52A0\u7A7A");
  openingAllowed(s, u, t);
  const market = d.type !== "limit", price = market ? 0 : int(d.price, 1, 1e8), intraday = !!d.intraday, stockFree = intraday ? intradayFree(s, d.k) : makerBorrowFree(s, d.k);
  if (intraday) fail(makerBorrowFree(s, d.k) === 0, "\u8ACB\u5148\u4F7F\u7528\u4E00\u822C\u501F\u5238\u984D\u5EA6");
  if (!market) {
    if (!intraday) fail(requested <= stockFree, "\u9020\u5E02\u5546\u53EF\u501F\u5238\u984D\u5EA6\u4E0D\u8DB3");
    fail(available(s, u) >= requested * price, "\u81EA\u6709\u4FDD\u8B49\u91D1\u4E0D\u8DB3");
  }
  let q = market ? Math.min(
    requested,
    stockFree,
    sum(
      book(s, d.k, "buy").filter((o) => o.u !== u).map((o) => o.q)
    )
  ) : requested;
  if (!q) {
    return { orderId: id(s), filled: 0 };
  }
  const target = market ? tradeDraft(s, u, d.k) : s;
  if (!intraday && q > get(target, d.k).inventory - borrowReserved(target, d.k) - lockedShares(target, "mm", d.k))
    cancel(target, (o) => o.u === "mm" && o.k === d.k && o.side === "sell");
  let orderId = id(target);
  const filled = route(
    target,
    { id: orderId, u, k: d.k, side: "sell", kind: "short", q, price, t, ...intraday ? { intraday: true, deadline: Math.min(dayStart(t) + DAY, marketCutoff(s, stockRegion(x))) } : {} },
    t,
    market
  );
  if (market) {
    if (filled) commitTrade(s, target);
    else orderId = id(s);
  }
  return { orderId, filled };
}
function margin(s, u, k, amount) {
  let a = p(s, u), z = a.short[k];
  fail(z, "\u6C92\u6709\u7A7A\u55AE");
  amount = int(amount);
  fail(available(s, u) >= amount, "\u8CC7\u91D1\u4E0D\u8DB3");
  transfer(s, u, collateral(z), amount);
}
function cover(s, u, k, q, t, forced = false, d = {}) {
  return coverResult(s, u, k, q, t, forced, d).filled;
}
function coverResult(s, u, k, q, t, forced = false, d = {}) {
  let x = get(s, k), a = p(s, u), z = a.short[k];
  fail(z, "\u7121\u7A7A\u55AE");
  if (!forced) tradable(s, k, t);
  else if (s.staggered && !marketOpen(s, stockRegion(x), t)) return { orderId: null, filled: 0 };
  let existing = coverOrders(s, u, k), free = z.q - sum(existing.map((o2) => o2.q));
  q = int(q, 1, forced ? Number.MAX_SAFE_INTEGER : 1e6);
  if (forced) q = Math.min(q, free);
  else fail(q <= free, "\u53EF\u56DE\u88DC\u80A1\u6578\u4E0D\u8DB3\uFF08\u542B\u672A\u6210\u4EA4\u59D4\u8A17\uFF09");
  if (!q) return { orderId: null, filled: 0 };
  let c = z.collateral - sum(existing.map((o2) => o2.c)), p0 = z.proceeds - sum(existing.map((o2) => o2.p));
  let market = forced || d.type !== "limit", price = market ? 0 : int(d.price, 1, 1e8);
  let o = {
    id: id(s),
    u,
    k,
    side: "buy",
    kind: "cover",
    ...forced ? { playerOnly: true } : {},
    q,
    price,
    t,
    c: q === free ? c : Math.floor(c * q / free),
    p: q === free ? p0 : Math.floor(p0 * q / free)
  };
  if (!market) fail(available(s, u) >= reserve(o), "\u56DE\u88DC\u53EF\u7528\u8CC7\u91D1\u4E0D\u8DB3");
  return { orderId: o.id, filled: route(s, o, t, market) };
}

// src/engine/features/orders.js
function order(s, u, d, t) {
  return orderResult(s, u, d, t).filled;
}
function orderResult(s, u, d, t) {
  tradable(s, d.k, t);
  p(s, u);
  const side = d.side;
  fail(side === "buy" || side === "sell", "\u8CB7\u8CE3\u65B9\u5411\u4E0D\u5408\u6CD5");
  if (side === "buy") openingAllowed(s, u, t);
  let q = int(d.q, 1, 1e6), market = d.type === "market";
  let price = market ? 0 : int(d.price, 1, 1e8);
  if (side === "buy" && !market) fail(available(s, u) >= q * price, "\u53EF\u7528\u8CC7\u91D1\u4E0D\u8DB3");
  if (side === "sell") fail(hold(s, u, d.k) - lockedShares(s, u, d.k) >= q, "\u53EF\u7528\u80A1\u7968\u4E0D\u8DB3");
  const orderId = id(s);
  return { orderId, filled: route(s, { id: orderId, u, k: d.k, side, q, price, t }, t, market) };
}
function amendOrder(s, u, d, t) {
  let o = s.orders.find((o2) => o2.q > 0 && o2.u === u && o2.id === String(d.id));
  fail(o, "\u59D4\u8A17\u5DF2\u6210\u4EA4\u6216\u64A4\u92B7\uFF0C\u8ACB\u91CD\u65B0\u6574\u7406");
  fail(
    o.q === Number(d.oldQ) && o.price === Number(d.oldPrice),
    "\u59D4\u8A17\u5DF2\u90E8\u5206\u6210\u4EA4\u6216\u4FEE\u6539\uFF0C\u8ACB\u91CD\u65B0\u958B\u555F\u6539\u55AE\u8996\u7A97"
  );
  tradable(s, o.k, t);
  p(s, u);
  let q = int(d.q, 1, o.kind === "short" && !o.intraday ? 1e4 : 1e6), price = int(d.price, 1, 1e8);
  if (price === o.price && q <= o.q) {
    if (q < o.q) {
      o = writableOrder(s, o);
      Object.assign(o, sliced(o, o.q - q));
      o.amendedAt = t;
    }
    return { orderId: o.id, filled: 0, retainedPriority: true };
  }
  const next = tradeDraft(s, u, o.k);
  revoke(next, u, o.id);
  const data = { k: o.k, side: o.side, type: "limit", q, price, intraday: o.intraday };
  const { orderId, filled } = o.kind === "short" ? shortResult(next, u, data, t) : o.kind === "cover" ? coverResult(next, u, o.k, q, t, false, data) : orderResult(next, u, data, t);
  assertState(next);
  commitTrade(s, next);
  return { orderId, filled, retainedPriority: false };
}
function revoke(s, u, oid) {
  fail(
    s.orders.some((o) => o.u === u && o.id === oid),
    "\u7121\u6B64\u59D4\u8A17"
  );
  cancel(s, (o) => o.u === u && o.id === oid);
}

// src/engine/features/conditions.js
function conditions(s, u, d, t) {
  tradable(s, d.k, t);
  p(s, u);
  fail(["above", "below", "rankup", "rankdown"].includes(d.trigger), "\u7121\u6548\u689D\u4EF6");
  fail(["buy", "sell", "short", "cover"].includes(d.side), "\u7121\u6548\u65B9\u5411");
  let c = {
    id: id(s),
    u,
    k: d.k,
    side: d.side,
    ...d.side === "short" && d.intraday ? { intraday: true } : {},
    type: d.type === "market" ? "market" : "limit",
    q: int(d.q),
    price: d.type === "market" ? 0 : int(d.price),
    trigger: d.trigger,
    target: int(d.target),
    status: "waiting",
    t
  };
  s.conditions.push(c);
}
function amendCondition(s, u, d, t) {
  let c = s.conditions.find((c2) => c2.id === String(d.id) && c2.u === u);
  fail(c && c.status === "waiting", "\u689D\u4EF6\u55AE\u5DF2\u89F8\u767C\u6216\u7D50\u675F\uFF0C\u8ACB\u91CD\u65B0\u6574\u7406");
  fail(
    c.q === Number(d.oldQ) && c.price === Number(d.oldPrice),
    "\u689D\u4EF6\u55AE\u5DF2\u4FEE\u6539\uFF0C\u8ACB\u91CD\u65B0\u958B\u555F\u6539\u55AE\u8996\u7A97"
  );
  tradable(s, c.k, t);
  p(s, u);
  let q = int(d.q, 1, c.side === "short" ? 1e4 : 1e6), price = c.type === "market" ? 0 : int(d.price, 1, 1e8);
  c.q = q;
  c.price = price;
  c.amendedAt = t;
}
function revokeCondition(s, u, oid) {
  let c = s.conditions.find((c2) => c2.id === String(oid) && c2.u === u);
  fail(c, "\u7121\u6B64\u689D\u4EF6\u55AE");
  fail(c.status === "waiting", "\u689D\u4EF6\u55AE\u5DF2\u89F8\u767C\u6216\u7D50\u675F\uFF1B\u672A\u6210\u4EA4\u90E8\u5206\u8ACB\u81F3\u4E00\u822C\u59D4\u8A17\u64A4\u55AE");
  c.status = "cancelled";
}
function runConditions(s, t) {
  for (let c of s.conditions.filter((c2) => c2.status === "waiting")) {
    let x = get(s, c.k);
    if (x.status !== "live" || x.ambiguous || x.halt) continue;
    if (c.trigger.startsWith("rank") && (!regionFresh(s, stockRegion(x), t) || x.absent)) continue;
    let hit = c.trigger === "above" ? x.last !== null && x.last >= c.target : c.trigger === "below" ? x.last !== null && x.last <= c.target : c.trigger === "rankup" ? x.rank && x.rank <= c.target : x.rank > c.target;
    if (hit) {
      try {
        let filled = c.side === "short" ? short(s, c.u, c, t) : c.side === "cover" ? cover(s, c.u, c.k, c.q, t, false, c) : order(s, c.u, c, t);
        let actual = s.conditions.find((v) => v.id === c.id) || c;
        actual.status = c.type === "market" && !filled ? "failed" : "sent";
        if (actual.status === "failed") actual.error = "\u7121\u53EF\u6210\u4EA4\u59D4\u8A17";
      } catch (e) {
        if (!(e instanceof RuleError)) throw e;
        c.status = "failed";
        c.error = e.message;
      }
    }
  }
}

// src/engine/features/daily.js
function recordDaily(s, t) {
  const date = new Date(t + 8 * HOUR).toISOString().slice(0, 10);
  const stats = lazyMarketStats(s);
  for (let [u, a] of Object.entries(s.users)) {
    let equity = accountEquity(s, u, t, stats);
    let d = a.daily;
    if (!d) a.daily = { date, base: equity, baseTime: t, last: equity, lastTime: t, history: [] };
    else if (d.date !== date) {
      d.history ??= [];
      d.history.push({
        date: d.date,
        base: d.base,
        baseTime: d.baseTime ?? null,
        close: d.last,
        pnl: d.last - d.base
      });
      d.date = date;
      d.base = d.last;
      d.baseTime = d.lastTime ?? null;
      d.last = equity;
      d.lastTime = t;
    } else {
      if (d.last !== equity || !d.lastTime || Math.floor(t / STEP) !== Math.floor(d.lastTime / STEP))
        d.lastTime = t;
      d.last = equity;
    }
  }
}

// src/engine/features/ipo.js
function propose(s, u, name, t, region = "AP") {
  eligible(s, t);
  p(s, u);
  region = regionCode(region);
  fail(marketOpen(s, region, t), "\u8A72\u5340\u5DF2\u4F11\u5E02\u6216\u5C1A\u672A\u958B\u5E02");
  let m = marketState(s, region), c = m.candidates.find((c2) => c2.name === name);
  fail(c && !c.ambiguous && regionFresh(s, region, t), "\u7121\u6700\u65B0\u6709\u6548\u6392\u540D\u6216\u540C\u540D");
  let previous = values(s.stocks).filter(
    (x) => stockRegion(x) === region && rawStockName(x) === name
  );
  fail(!previous.some((x) => x.status === "live" || x.status === "ipo"), "\u5DF2\u6709\u4E0A\u5E02\u80A1\u7968");
  fail(c.rank <= (previous.length ? 500 : 200), "\u4E0D\u7B26\u4E0A\u5E02\u8CC7\u683C");
  fail(t + ipoDuration(s.month) <= marketCutoff(s, region) - HOUR, "\u505C\u6B62\u7533\u8ACB IPO");
  let a = s.ipos.find(
    (i) => stockRegion(i) === region && rawStockName(i) === name && i.status === "pending"
  );
  if (!a) {
    a = {
      id: id(s),
      name: displayStockName(name, region),
      rawName: name,
      region,
      status: "pending",
      votes: [],
      bids: []
    };
    s.ipos.push(a);
  }
  if (!a.votes.includes(u)) a.votes.push(u);
  if (a.votes.length >= ipoVotes(s.month)) {
    a.status = "open";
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
      status: "ipo",
      inventory: 1e4,
      supply: 1e4,
      loaned: 0,
      initialInventory: 1e4,
      anchor: 1,
      last: null,
      volume: 0
    };
  }
  return a;
}
function bid(s, u, d, t) {
  eligible(s, t);
  p(s, u);
  if (Number(d.q) !== 0) openingAllowed(s, u, t);
  let a = s.ipos.find((i) => i.id === d.id && i.status === "open");
  fail(a && t < a.end && marketOpen(s, stockRegion(a), t), "\u8A8D\u8CFC\u5DF2\u7D50\u675F");
  const previous = a.bids.find((b) => b.u === u);
  if (Number(d.q) === 0) {
    a.bids = a.bids.filter((b) => b.u !== u);
    return;
  }
  let q = int(d.q, 1, 5e3), price = int(d.price, a.floor, 1e8);
  fail(available(s, u) + (previous ? previous.q * previous.price : 0) >= q * price, "\u53EF\u7528\u8CC7\u91D1\u4E0D\u8DB3");
  if (previous) a.bids = a.bids.filter((b) => b.u !== u);
  a.bids.push({ u, q, price, t });
}
function ipoAuction(s, a) {
  const floor = a.floor;
  const bids = a.bids.filter((b) => s.users[b.u] && !s.users[b.u].bankrupt).slice().sort((a2, b) => b.price - a2.price || a2.t - b.t);
  const demand = sum(bids.map((b) => b.q));
  let cumulative = 0, price = floor;
  for (let i = 0; i < bids.length; ) {
    const bidPrice = bids[i].price;
    let j = i;
    while (j < bids.length && bids[j].price === bidPrice) {
      cumulative += bids[j].q;
      j++;
    }
    if (a.pricing === IPO_PRICING) {
      const coverage = Math.min(1, cumulative / IPO_SHARES);
      price = Math.max(
        price,
        Math.min(bidPrice, floor + Math.floor((bidPrice - floor) * coverage * coverage + 1e-8))
      );
    } else if (cumulative >= IPO_SHARES) {
      price = bidPrice;
      break;
    }
    if (cumulative >= IPO_SHARES) break;
    i = j;
  }
  const eligibleBids = bids.filter((b) => b.price >= price);
  let left = IPO_SHARES, awards = [];
  for (let i = 0; i < eligibleBids.length && left; ) {
    const group = [];
    let j = i;
    while (j < eligibleBids.length && eligibleBids[j].price === eligibleBids[i].price)
      group.push(eligibleBids[j++]);
    const total = sum(group.map((b) => b.q)), n = Math.min(left, total), portions = group.map((b) => ({
      b,
      q: Math.floor(n * b.q / total),
      remainder: n * b.q % total
    }));
    const remaining = n - sum(portions.map((b) => b.q));
    portions.sort((a2, b) => b.remainder - a2.remainder || a2.b.t - b.b.t);
    for (let k = 0; k < remaining; k++) portions[k].q++;
    for (let part of portions) if (part.q) awards.push(part);
    left -= n;
    i = j;
  }
  return { price, demand, allocated: IPO_SHARES - left, bidders: bids.length, awards };
}
function ipoClose(s, a, t) {
  let x = get(s, a.k);
  if (x.status !== "ipo") return;
  if (x.ambiguous || x.absent) {
    a.status = "cancelled";
    a.bids = [];
    x.status = "cancelled";
    return;
  }
  let { price, awards } = ipoAuction(s, a);
  a.status = "closed";
  a.price = price;
  a.awards = awards.map(({ b, q }) => ({ u: b.u, q }));
  for (let { b, q } of awards) execute(s, x.id, b.u, "mm", q, price, t, "IPO");
  x.status = "live";
  x.initialInventory = x.inventory;
  if (s.month >= "2027-01") x.listPrice = price;
  x.anchor = price / ref(x.rank || a.rank);
  a.bids = [];
}
function ipoView(s, a, u) {
  const v = {
    ...a,
    region: stockRegion(a),
    rawName: rawStockName(a),
    bids: void 0,
    myBid: a.bids.find((b) => b.u === u),
    demand: sum(a.bids.map((b) => b.q))
  };
  if (a.status === "open") {
    const q = ipoAuction(s, a);
    Object.assign(v, {
      indicativePrice: q.price,
      demand: q.demand,
      indicativeAllocated: q.allocated,
      bidderCount: q.bidders
    });
  } else if (a.status === "closed") v.indicativePrice = a.price;
  return v;
}

// src/engine/features/lending.js
function creditLimit(s, u, t, stats) {
  let a = s.users[u];
  return Math.max(
    0,
    Math.min(s.bank, Math.floor(Math.max(0, safeEquity(s, u, t, stats)) * 0.5) - due(a.creditLoan))
  );
}
function borrowCredit(s, u, amount, t) {
  eligible(s, t);
  let a = p(s, u);
  accrueBank(s, t);
  fail(!a.marginCall, "\u8FFD\u7E73\u4E2D\u4E0D\u53EF\u65B0\u589E\u501F\u8CB8");
  amount = int(amount);
  fail(amount <= creditLimit(s, u, t), "\u4FE1\u8CB8\u984D\u5EA6\u6216\u9280\u884C\u8CC7\u91D1\u4E0D\u8DB3");
  a.creditLoan ??= newLoan(t);
  a.creditLoan.principal += amount;
  transfer(s, "bank", u, amount);
  audit(s, "\u4FE1\u8CB8", { u, amount }, t);
}
function repayBank(s, u, d, t) {
  fail(!s.settled && t < seasonEnd(s), "\u5DF2\u4F11\u5E02");
  let a = p(s, u);
  accrueBank(s, t);
  let amount = int(d.amount);
  let l = d.kind === "credit" ? a.creditLoan : d.kind === "finance" ? a.financeLoans?.[d.k] : null;
  fail(l && due(l) > 0, "\u6C92\u6709\u8A72\u7B46\u8CB8\u6B3E");
  let n = Math.min(amount, due(l));
  fail(available(s, u) >= n, "\u53EF\u7528\u73FE\u91D1\u4E0D\u8DB3");
  let paid = payLoan(s, u, l, n);
  trimLoans(a);
  audit(s, "\u9084\u6B3E", { u, kind: d.kind, k: d.k, paid }, t);
  return paid;
}
function financeBuyResult(s, u, d, t) {
  let x = tradable(s, d.k, t), a = p(s, u);
  accrueBank(s, t);
  fail(!a.marginCall, "\u8FFD\u7E73\u4E2D\u4E0D\u53EF\u65B0\u589E\u878D\u8CC7");
  let requested = int(d.q, 1, 1e6), market = d.type === "market", price = market ? 0 : int(d.price, 1, 1e8);
  let maxBorrow = Math.min(
    Math.max(0, available(s, u)),
    s.bank,
    Math.max(0, Math.floor(safeEquity(s, u, t)))
  );
  fail(maxBorrow >= 1, "\u878D\u8CC7\u81EA\u6709\u8CC7\u91D1\u6216\u9280\u884C\u8CC7\u91D1\u4E0D\u8DB3");
  let budget = 2 * maxBorrow, left = requested, q = 0;
  for (let o of book(s, d.k, "sell")) {
    if (o.u === u || !inBand(dailyBand(s, x, t), o.price)) continue;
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
  let next = tradeDraft(s, u, d.k), na = next.users[u], oid = id(next);
  transfer(next, "bank", u, maxBorrow);
  let filled = route(next, { id: oid, u, k: d.k, side: "buy", q, price, t }, t, market, true);
  let cost = sum(
    next.trades.filter((v) => v.buyOrder === oid).map((v) => v.q * v.price)
  ), loan = Math.floor(cost / 2);
  fail(loan <= maxBorrow, "\u878D\u8CC7\u984D\u5EA6\u4E0D\u8DB3");
  transfer(next, u, "bank", maxBorrow - loan);
  if (loan) {
    na.financeLoans ??= {};
    let l = na.financeLoans[d.k] ??= { ...newLoan(t), shares: 0 };
    l.principal += loan;
    l.shares += filled;
  }
  audit(next, "\u878D\u8CC7\u8CB7\u5165", { u, k: d.k, filled, loan }, t);
  assertState(next);
  commitTrade(s, next);
  return { orderId: oid, filled };
}

// src/engine/features/maker.js
var BACKSTOP_LOT = 20;
var BACKSTOP_BID = 0.8;
var BACKSTOP_ASK = 1.2;
var QUOTE_STEP = 6e4;
function makerStocks(s, t, only = null) {
  if (s.paused || s.settled || t >= seasonEnd(s)) return [];
  return values(s.stocks).filter(
    (x) => x.status === "live" && !x.ambiguous && !x.halt && !x.absent && marketOpen(s, stockRegion(x), t) && regionFresh(s, stockRegion(x), t) && (!only || only.includes(x.id))
  ).sort((a, b) => a.rank - b.rank);
}
function freeMakerCash(s, needed) {
  let lack = Math.max(0, needed - available(s, "mm"));
  if (!lack) return;
  let bids = active(s).filter((o) => o.u === "mm" && o.side === "buy"), counts = /* @__PURE__ */ new Map();
  for (let o of bids) counts.set(o.k, (counts.get(o.k) || 0) + 1);
  bids.sort(
    (a, b) => Number(!!a.backstop) - Number(!!b.backstop) || a.price / Math.max(1, get(s, a.k).rank ? ref(get(s, a.k).rank) : a.price) - b.price / Math.max(1, get(s, b.k).rank ? ref(get(s, b.k).rank) : b.price)
  );
  for (let o of bids) {
    let keep = counts.get(o.k) === 1 ? 1 : 0, n = Math.min(o.q - keep, Math.ceil(lack / o.price));
    if (n <= 0) continue;
    o = writableOrder(s, o);
    o.q -= n;
    lack -= n * o.price;
    if (!o.q) counts.set(o.k, counts.get(o.k) - 1);
    if (lack <= 0) break;
  }
  s.orders = s.orders.filter((o) => o.q > 0);
}
function ensureBackstop(s, t, only = null) {
  let stocks = makerStocks(s, t, only);
  if (!stocks.length) return;
  const bids = /* @__PURE__ */ new Set(), asks = /* @__PURE__ */ new Set();
  for (const o of s.orders) if (o.u === "mm" && o.q > 0) (o.side === "buy" ? bids : asks).add(o.k);
  const missingBids = stocks.filter((x) => !bids.has(x.id)), missingAsks = stocks.filter((x) => !asks.has(x.id));
  if (!missingBids.length && !missingAsks.length) return;
  const stats = lazyMarketStats(s);
  let missing = missingBids.map((x) => ({
    x,
    price: Math.max(1, Math.floor(mark(s, x.id, t, stats) * BACKSTOP_BID))
  }));
  let needed = sum(missing.map((o) => o.price * BACKSTOP_LOT));
  if (missing.length) freeMakerCash(s, needed);
  const batch = makerBatch(s, t);
  for (let i = 0; i < missing.length; i++) {
    let { x, price } = missing[i], budget = Math.max(0, batch.budget());
    if (!budget) break;
    let allocation = budget >= needed ? price * BACKSTOP_LOT : Math.max(1, Math.floor(budget / (missing.length - i)));
    needed -= price * BACKSTOP_LOT;
    if (allocation < 1) continue;
    price = Math.min(price, allocation);
    let q = Math.min(BACKSTOP_LOT, Math.floor(allocation / price));
    if (q > 0)
      batch.submit({ id: id(s), u: "mm", k: x.id, side: "buy", price, q, t, backstop: true });
  }
  for (let x of missingAsks) {
    let price = Math.max(2, Math.ceil(mark(s, x.id, t) * BACKSTOP_ASK)), q = Math.min(BACKSTOP_LOT, batch.inventory(x));
    if (q > 0)
      batch.submit({ id: id(s), u: "mm", k: x.id, side: "sell", price, q, t, backstop: true });
  }
}
function quote(s, t, only = null) {
  cancel(s, (o) => o.u === "mm" && (!only || only.includes(o.k)));
  clearDefaultDeliveries(s);
  if (s.paused || s.settled || t >= seasonEnd(s)) return;
  let stocks = makerStocks(s, t, only);
  ensureBackstop(s, t, only);
  const batch = makerBatch(s, t);
  for (let i = 0; i < s.settings.depth; i++) {
    const stats = lazyMarketStats(s);
    let spread = s.settings.spread / 2 + i * s.settings.levelSpacing, lot = s.settings.lot * (i + 1);
    let plan = stocks.map((x) => {
      let base = mark(s, x.id, t, stats), bp = Math.max(1, Math.floor(base * (1 - spread))), ap = Math.max(bp + 1, Math.ceil(base * (1 + spread)));
      return { x, bp, ap, q: 0 };
    });
    let budget = Math.max(0, batch.budget()), needed = sum(plan.map((a) => a.bp * lot)), ratio = needed ? Math.min(1, budget / needed) : 0;
    for (let a of plan) a.q = Math.floor(lot * ratio);
    let left = budget - sum(plan.map((a) => a.bp * a.q));
    for (let a of plan.slice().sort((a2, b) => a2.bp - b.bp || a2.x.rank - b.x.rank))
      if (a.q < lot && left >= a.bp) {
        a.q++;
        left -= a.bp;
      }
    for (let { x, bp, ap, q } of plan) {
      let buy = Math.min(q, Math.floor(batch.budget() / bp));
      if (buy > 0) batch.submit({ id: id(s), u: "mm", k: x.id, side: "buy", price: bp, q: buy, t });
      let sell = Math.min(lot, batch.inventory(x));
      if (sell > 0)
        batch.submit({ id: id(s), u: "mm", k: x.id, side: "sell", price: ap, q: sell, t });
    }
  }
  if (!only) s.lastQuote = t;
}

// src/engine/features/risk.js
var shortGraceActive = (s, u, t) => priceLimitEnabled(s) && Object.values(s.users[u].short).some((z) => !z.forced && z.riskDeadline > t);
function marginNeed(s, u, t) {
  let a = s.users[u], reasons = [], need = 0, net = safeEquity(s, u, t);
  for (let [k, l] of Object.entries(a.financeLoans || {})) {
    let collateral2 = Math.min(l.shares, a.hold[k] || 0) * collateralPrice(s, k, t);
    let n2 = Math.max(0, Math.ceil(due(l) - 0.7 * collateral2));
    if (n2) {
      need += n2;
      reasons.push({ kind: "finance", k, amount: n2 });
    }
  }
  let n = Math.max(0, Math.ceil(due(a.creditLoan) - 0.75 * Math.max(0, net)));
  if (n) {
    need += n;
    reasons.push({ kind: "credit", amount: n });
  }
  return { need, reasons, net };
}
function payMargin(s, u, t) {
  let a = s.users[u];
  for (let r of marginNeed(s, u, t).reasons) {
    let l = r.kind === "credit" ? a.creditLoan : a.financeLoans[r.k];
    payLoan(s, u, l, r.amount);
  }
  trimLoans(a);
}
function bankRisk(s, t) {
  for (let [u, a] of Object.entries(s.users)) {
    if (a.bankrupt) continue;
    let check = marginNeed(s, u, t);
    if (!check.need) {
      a.marginCall = null;
      continue;
    }
    if (!a.marginCall) {
      a.marginCall = { since: t, deadline: t + MARGIN_GRACE, required: check.need };
      audit(s, "\u9280\u884C\u8FFD\u7E73", { u, required: check.need }, t);
    }
    a.marginCall.required = check.need;
    if (t < a.marginCall.deadline) continue;
    cancel(s, (o) => o.u === u);
    for (let i of s.ipos) i.bids = i.bids.filter((b) => b.u !== u);
    for (let c of s.conditions.filter((c2) => c2.u === u && c2.status === "waiting"))
      c.status = "cancelled";
    payMargin(s, u, t);
    for (let k of [...Object.keys(a.financeLoans || {}), ...Object.keys(a.hold)].filter(
      (k2, i, arr) => arr.indexOf(k2) === i
    )) {
      let need = marginNeed(s, u, t).need;
      if (!need) break;
      let x = get(s, k), bid2 = book(s, k, "buy").find((o) => o.u !== u);
      if (!bid2 || x.status !== "live" || x.halt || x.ambiguous || !marketOpen(s, stockRegion(x), t))
        continue;
      let q = Math.min(a.hold[k] || 0, Math.ceil(need / Math.max(1, bid2.price)));
      if (q) {
        route(s, { id: id(s), u, k, side: "sell", q, price: 0, t }, t, true);
        payMargin(s, u, t);
      }
    }
    if (marginNeed(s, u, t).need && !shortGraceActive(s, u, t))
      for (let k of Object.keys(a.short)) {
        let x = get(s, k), z = a.short[k], ask = book(s, k, "sell").find((o) => o.u !== u && o.u !== "mm" && o.kind !== "short");
        if (!ask || ask.price >= (z.collateral + z.proceeds) / z.q || x.status !== "live" || x.halt || x.ambiguous || !marketOpen(s, stockRegion(x), t))
          continue;
        let q = Math.min(
          z.q,
          Math.max(
            1,
            Math.ceil(marginNeed(s, u, t).need / ((z.collateral + z.proceeds) / z.q - ask.price))
          )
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
    if (check.net <= 0 || !Object.keys(a.hold).length && !Object.keys(a.short).length && available(s, u) === 0) {
      if (!shortGraceActive(s, u, t)) bankrupt(s, u, t);
    }
  }
}
function logBankruptcy(s, u, t) {
  let a = s.users[u];
  if (a.bankrupt) return;
  a.bankrupt = true;
  a.bankruptcies = (a.bankruptcies || 0) + 1;
  s.accounts[u].bankruptcies = (s.accounts[u].bankruptcies || 0) + 1;
  audit(s, "\u7834\u7522", { u }, t);
}
function writeOff(s, u, t) {
  let a = s.users[u], loss = bankDebt(a);
  if (loss) {
    s.bankLoss += loss;
    audit(s, "\u9280\u884C\u5446\u5E33", { u, loss }, t);
  }
  a.creditLoan = null;
  a.financeLoans = {};
  a.marginCall = null;
}
function declareBankruptcy(s, u, t) {
  eligible(s, t);
  let a = s.users[u];
  fail(a && !a.bankrupt, "\u5DF2\u7834\u7522");
  accrueBank(s, t);
  fail(!hasFrozen(s, u, t), "\u5DF2\u6709\u4F11\u5E02\u51CD\u7D50\u90E8\u4F4D\uFF0C\u9808\u7B49\u5F85\u6700\u7D42\u7D50\u7B97");
  fail(
    safeEquity(s, u, t) <= 0 || a.marginCall && t >= a.marginCall.deadline && assets(s, u, t).liquid <= 0,
    "\u4ECD\u6709\u53EF\u6E05\u511F\u8CC7\u7522\uFF0C\u4E0D\u80FD\u5BA3\u544A\u7834\u7522"
  );
  bankrupt(s, u, t);
}
function revive(s, u, t) {
  eligible(s, t);
  let a = s.users[u];
  fail(a?.bankrupt, "\u53EA\u6709\u5DF2\u7834\u7522\u5E33\u6236\u53EF\u5FA9\u6D3B");
  mint(s, u, MILLION);
  a.bankrupt = false;
  a.rescueFunding = (a.rescueFunding || 0) + MILLION;
  if (a.daily) {
    a.daily.base += MILLION;
    a.daily.last = MILLION;
    a.daily.lastTime = t;
  }
  audit(s, "\u7834\u7522\u5FA9\u6D3B", { u, issued: MILLION, rescueFunding: a.rescueFunding }, t);
}
function bankrupt(s, u, t) {
  if (hasFrozen(s, u, t)) return;
  let a = s.users[u];
  cancel(s, (o) => o.u === u);
  for (let i of s.ipos) i.bids = i.bids.filter((b) => b.u !== u);
  for (let c of s.conditions.filter((c2) => c2.u === u && c2.status === "waiting"))
    c.status = "cancelled";
  for (const [k, q] of Object.entries(a.hold)) {
    const x = get(s, k);
    if (x.status === "live" && !x.halt && !x.ambiguous && marketOpen(s, stockRegion(x), t))
      route(s, { id: id(s), u, k, side: "sell", q, price: 0, t, playerOnly: true }, t, true);
  }
  for (const [k, z] of Object.entries(a.short)) {
    const x = get(s, k);
    if (x.status !== "live" || x.halt || x.ambiguous || !marketOpen(s, stockRegion(x), t)) continue;
    const escrow = z.collateral + z.proceeds, basis = z.proceeds;
    releaseShort(s, z, u);
    const filled = route(s, { id: id(s), u, k, side: "buy", kind: "cover", q: z.q, price: 0, t, c: 0, p: 0, liquidationBasis: basis, playerOnly: true }, t, true);
    audit(s, "\u7834\u7522\u6E05\u7B97\u56DE\u88DC", { u, k, escrow, filled }, t);
  }
  payAll(s, u, a.cash);
  writeOff(s, u, t);
  transfer(s, u, "mm", a.cash);
  for (let [k, q] of Object.entries(a.hold)) move(s, "mm", k, q);
  a.hold = {};
  a.basis = {};
  forfeitLender(s, u);
  cancel(s, (o) => o.kind === "short" && !o.intraday && borrowReserved(s, o.k) > Math.max(0, makerBorrowLimit(get(s, o.k)) - makerLoaned(get(s, o.k))));
  for (let [k, z] of Object.entries(a.short)) {
    releaseShort(s, z, "mm");
    let x = get(s, k);
    if (z.naked) recordDeliveryDefault(s, u, k, z, t);
    defaultStockLoan(s, k, z);
    audit(s, "\u501F\u5238\u9055\u7D04", { u, k, shares: z.q }, t);
  }
  a.short = {};
  logBankruptcy(s, u, t);
}
function risk(s, t) {
  for (let [u, a] of Object.entries(s.users)) {
    if (a.bankrupt) continue;
    for (let [k, z] of Object.entries(a.short)) {
      let x = get(s, k);
      if (x.status !== "live" || x.halt || x.ambiguous || !marketOpen(s, stockRegion(x), t))
        continue;
      const hit = riskReference(s, k, t) * z.q - z.proceeds >= 0.75 * z.collateral;
      if (priceLimitEnabled(s) && !z.forced) {
        if (!hit) {
          delete z.riskDeadline;
          continue;
        }
        if (!z.riskDeadline) {
          z.riskDeadline = t + SHORT_GRACE;
          cancel(s, (o) => o.u === u && o.k === k && o.kind === "short");
          audit(s, "\u7A7A\u55AE\u8FFD\u7E73", { u, k, deadline: z.riskDeadline }, t);
        }
        if (t < z.riskDeadline) continue;
      }
      if (z.forced || hit) {
        z.forced = true;
        delete z.riskDeadline;
        cancel(s, (o) => o.u === u);
        cover(s, u, k, z.q, t, true);
        if (a.short[k] && available(s, u) === 0) {
          for (let [lk, lq] of Object.entries(a.hold)) {
            let lx = get(s, lk);
            if (lx.status === "live" && !lx.ambiguous && !lx.halt && marketOpen(s, stockRegion(lx), t))
              route(s, { id: id(s), u, k: lk, side: "sell", q: lq, price: 0, t, playerOnly: true }, t, true);
          }
          if (a.short[k]) cover(s, u, k, a.short[k].q, t, true);
        }
      }
    }
    if (Object.keys(a.short).length && !shortGraceActive(s, u, t) && accountEquity(s, u, t) <= 0) bankrupt(s, u, t);
  }
}

// src/engine/features/stockLending.js
var STOCK_LOAN_DAILY_RATE = 5e-3;
function offerStock(s, u, k, q, t) {
  tradable(s, k, t);
  const a = p(s, u);
  q = int(q, 0, 1e4);
  fail(q <= (a.hold[k] || 0) - (a.financeLoans?.[k]?.shares || 0), "\u50C5\u53EF\u51FA\u501F\u672A\u878D\u8CC7\u7684\u81EA\u6709\u80A1\u7968");
  a.lendOffer ??= {};
  if (q) a.lendOffer[k] = q;
  else delete a.lendOffer[k];
  audit(s, "\u51FA\u501F\u5238\u8A2D\u5B9A", { u, k, q }, t);
}
function playerLoanAvailable(s, k, index = null, exclude = null) {
  return Object.entries(s.users).reduce((n, [owner, a]) => n + (owner === exclude || a.bankrupt ? 0 : Math.min(a.lendOffer?.[k] || 0, Math.max(0, (a.hold[k] || 0) - (index ? index.lockedShares(owner, k) : lockedShares(s, owner, k)) - (a.financeLoans?.[k]?.shares || 0)))), 0);
}
function borrowStockNow(s, u, k, t) {
  tradable(s, k, t);
  const z = p(s, u).short[k];
  fail(z?.naked && z.nakedDeadline > t && !z.forced, "\u6C92\u6709\u5F85\u4EA4\u5272\u7684\u65E5\u5167\u7A7A\u55AE");
  const before = z.naked;
  convert(s, u, k, z, t);
  fail((z.naked || 0) < before, "\u76EE\u524D\u6C92\u6709\u8DB3\u5920\u53EF\u501F\u5238\u6E90\u6216\u501F\u5238\u8CBB");
}
function convert(s, u, k, z, t) {
  const x = get(s, k), price = mark(s, k, t), unit = Math.max(1, Math.ceil(price * STOCK_LOAN_DAILY_RATE));
  for (const [owner, a] of Object.entries(s.users)) {
    if (owner === u || a.bankrupt) continue;
    const q = Math.min(
      z.naked || 0,
      a.lendOffer?.[k] || 0,
      Math.max(0, (a.hold[k] || 0) - lockedShares(s, owner, k) - (a.financeLoans?.[k]?.shares || 0)),
      Math.floor(Math.max(0, available(s, u)) / unit)
    );
    if (!q) continue;
    move(s, owner, k, -q);
    a.lent ??= {};
    a.lent[k] = (a.lent[k] || 0) + q;
    a.lendOffer[k] -= q;
    z.lenders ??= {};
    z.lenders[owner] = (z.lenders[owner] || 0) + q;
    z.naked -= q;
    x.naked -= q;
    x.playerLoaned = (x.playerLoaned || 0) + q;
    transfer(s, u, owner, q * unit);
    z.lenderFeeDay = dayStart(t);
    audit(s, "\u65E5\u5167\u8F49\u73A9\u5BB6\u501F\u5238", { u, owner, k, q, fee: q * unit }, t);
    if (!z.naked) break;
  }
  if (!z.naked) {
    delete z.naked;
    delete z.nakedDeadline;
    delete z.deliveryDefaultAt;
  }
}
function processStockLoans(s, t) {
  const day = dayStart(t);
  cancel(s, (o) => o.intraday && o.deadline <= t);
  for (const [u, a] of Object.entries(s.users)) {
    if (a.bankrupt) continue;
    for (const [k, z] of Object.entries(a.short)) {
      const x = get(s, k), open = marketOpen(s, stockRegion(x), t);
      if (x.status !== "live") continue;
      if (open && Object.keys(z.lenders || {}).length && (z.lenderFeeDay ?? day) < day) {
        const unit = Math.max(1, Math.ceil(mark(s, k, t) * STOCK_LOAN_DAILY_RATE));
        const days = Math.max(1, Math.floor((day - z.lenderFeeDay) / DAY));
        const cost = Object.values(z.lenders).reduce((n, q) => n + q * unit * days, 0);
        if (available(s, u) >= cost) {
          for (const [owner, q] of Object.entries(z.lenders)) transfer(s, u, owner, q * unit * days);
          z.lenderFeeDay = day;
        } else z.forced = true;
      }
      if (!z.naked || z.nakedDeadline > t) continue;
      cancel(s, (o) => o.u === u && o.k === k && o.kind === "cover");
      if (z.deliveryDefaultAt == null) {
        convert(s, u, k, z, t);
        if (z.naked) recordDeliveryDefault(s, u, k, z, t);
      }
      if (z.naked && open && !x.halt && !x.ambiguous) cover(s, u, k, z.naked, t, true);
      if (a.short[k]?.naked) {
        a.short[k].forced = true;
        bankrupt(s, u, t);
        if (a.bankrupt) break;
      }
    }
  }
  clearDefaultDeliveries(s);
}

// src/engine/season/delist.js
function defaultShort(s, u, k) {
  let a = s.users[u], z = a.short[k];
  if (!z) return;
  releaseShort(s, z, u);
  delete a.short[k];
}
function delist(s, x, t) {
  const pnl = [];
  cancel(s, (o) => o.k === x.id);
  for (let a of s.ipos.filter((a2) => a2.k === x.id && a2.status === "open")) {
    a.status = "cancelled";
    a.bids = [];
  }
  for (let u of Object.keys(s.users)) {
    let a = s.users[u], q = a.hold[x.id] || 0, basis = a.basis?.[x.id], z = a.short[x.id];
    if (q && Number.isFinite(basis)) pnl.push({ u, name: x.name, kind: "fan", amount: -q * basis });
    if (z) pnl.push({ u, name: x.name, kind: "anti", amount: z.proceeds });
    if (a.lent) delete a.lent[x.id];
    if (a.lendOffer) delete a.lendOffer[x.id];
    delete s.users[u].hold[x.id];
    delete s.users[u].basis?.[x.id];
    defaultShort(s, u, x.id);
  }
  for (let c of s.conditions.filter((c2) => c2.k === x.id && c2.status === "waiting"))
    c.status = "cancelled";
  x.inventory = 0;
  x.loaned = 0;
  if (x.naked !== void 0) x.naked = 0;
  if (x.failedNaked !== void 0) x.failedNaked = 0;
  if (x.playerLoaned !== void 0) x.playerLoaned = 0;
  if (x.defaultLenders) delete x.defaultLenders;
  x.status = "delisted";
  x.last = 0;
  audit(s, "\u4E0B\u5E02", { k: x.id }, t);
  return pnl;
}

// src/engine/season/testPolicy.js
function isolateTestRecords(s, t) {
  if (s.month === TEST_MONTH || s.testIsolationVersion === 1) return;
  for (let [u, account2] of Object.entries(s.accounts)) {
    let completed = s.history.filter((h) => h.month !== TEST_MONTH).flatMap((h) => h.results || []).filter((r) => r.u === u);
    account2.bankruptcies = sum(completed.map((r) => r.bankruptcies ?? (r.bankrupt ? 1 : 0))) + (s.users[u]?.bankruptcies || 0);
    account2.deliveryDefaults = sum(completed.map((r) => r.deliveryDefaults || 0)) + (s.users[u]?.deliveryDefaults || 0);
    delete account2.achievementBook;
    account2.activeTitle = null;
  }
  s.achievementVersion = 0;
  s.achievementCursor = 0;
  s.achievementNames = [];
  s.testIsolationVersion = 1;
  restoreAchievements(s);
  syncAchievements(s, t);
}
function purgeTestRecords(s, t, exchange = false) {
  if (s.staggered && !exchange || s.trailing?.[TEST_MONTH] || s.month === TEST_MONTH || s.testPurged)
    return;
  if (t < (exchange ? s.testPurgeAt || TEST_PURGE_AT : TEST_PURGE_AT)) return;
  s.history = s.history.filter((h) => h.month !== TEST_MONTH);
  s.audit = s.audit.filter((e) => e.t >= cutoff(TEST_MONTH) && e.details?.month !== TEST_MONTH);
  s.testPurged = true;
  if (!exchange) audit(s, "\u6E2C\u8A66\u8CFD\u5B63\u7D00\u9304\u6E05\u9664", { month: TEST_MONTH }, t);
}
function listTestRegionalTop100(s, t) {
  if (!s.testTop100Enabled || s.month !== TEST_MONTH || s.settled || s.paused || t >= seasonEnd(s))
    return 0;
  s.testTop100Done ??= {};
  let total = 0;
  for (let region of ["NA", "EU"]) {
    if (s.testTop100Done[region] || !marketOpen(s, region, t) || !regionFresh(s, region, t))
      continue;
    let candidates = marketState(s, region).candidates.filter(
      (c) => c.rank <= 100 && !c.ambiguous && c.name
    );
    if (!candidates.length) continue;
    let listed = 0;
    for (let c of candidates) {
      let previous = values(s.stocks).find(
        (x) => stockRegion(x) === region && rawStockName(x) === c.name && ["live", "ipo"].includes(x.status)
      );
      if (previous?.status === "live") continue;
      let a = s.ipos.find(
        (i) => stockRegion(i) === region && rawStockName(i) === c.name && ["pending", "open"].includes(i.status)
      );
      if (previous && (!a || a.k !== previous.id)) continue;
      if (!a) {
        a = {
          id: id(s),
          name: displayStockName(c.name, region),
          rawName: c.name,
          region,
          status: "pending",
          votes: [],
          bids: []
        };
        s.ipos.push(a);
      }
      if (!previous) {
        a.k = id(s);
        a.rank = c.rank;
        a.floor = ipoFloor(c.rank);
        a.pricing = IPO_PRICING;
        s.stocks[a.k] = {
          id: a.k,
          name: displayStockName(c.name, region),
          rawName: c.name,
          region,
          rank: c.rank,
          status: "ipo",
          inventory: 1e4,
          supply: 1e4,
          loaned: 0,
          initialInventory: 1e4,
          anchor: 1,
          last: null,
          volume: 0
        };
      }
      a.status = "open";
      a.end = t;
      ipoClose(s, a, t);
      if (s.stocks[a.k].status === "live") listed++;
    }
    s.testTop100Done[region] = true;
    total += listed;
    audit(s, "\u6E2C\u8A66\u5340\u57DF\u524D\u767E\u76F4\u63A5\u4E0A\u5E02", { region, listed, eligible: candidates.length }, t);
  }
  if (total) s.lastQuote = 0;
  return total;
}

// src/engine/season/rollover.js
function rememberSeasons(root, month2, sources) {
  for (const region of REGIONS) {
    const season = sources?.[region]?.season;
    if (season == null || root.previousSeasons?.[region]?.month > month2) continue;
    root.previousSeasons ??= {};
    root.previousSeasons[region] = { month: month2, season };
  }
}
function rollover(root, t) {
  const oldMonth = root.month, next = fresh(t);
  Object.assign(next, {
    accounts: root.accounts,
    history: root.history,
    audit: root.audit,
    seq: root.seq,
    achievementNames: root.achievementNames,
    testPurged: root.testPurged
  });
  if (root.staggered) {
    const trailing = root.trailing;
    if (root.previousSeasons) next.previousSeasons = { ...root.previousSeasons };
    rememberSeasons(
      next,
      oldMonth,
      Object.fromEntries(REGIONS.map((r) => [r, regionSource(root, r)]))
    );
    if (!root.settled) {
      const old = { ...root };
      delete old.trailing;
      old.accounts = copyRecord(root.accounts);
      old.history = [];
      old.audit = root.audit.filter((e) => e.t >= Date.parse(oldMonth + "-01T00:00:00+08:00"));
      old.rolloverAuditLength = old.audit.length;
      old.rolloverBankruptcies = Object.fromEntries(
        Object.entries(old.accounts).map(([u, a]) => [u, a.bankruptcies || 0])
      );
      old.rolloverDeliveryDefaults = Object.fromEntries(Object.entries(old.accounts).map(([u, a]) => [u, a.deliveryDefaults || 0]));
      trailing[oldMonth] = old;
    }
    Object.assign(next, {
      staggered: true,
      trailing,
      accounts: copyRecord(root.accounts),
      audit: [...root.audit],
      settings: { ...root.settings },
      achievementNames: [...root.achievementNames],
      testPurgeAt: root.testPurgeAt
    });
  }
  for (const u of Object.keys(next.accounts)) credit(next, u);
  if (isTestMonth(oldMonth)) {
    next.testIsolationVersion = 0;
    isolateTestRecords(next, t);
  }
  audit(next, "\u65B0\u8CFD\u5B63", { from: oldMonth, month: next.month }, t);
  if (root.staggered) {
    for (const k of Object.keys(root)) delete root[k];
  } else purgeTestRecords(next, t);
  Object.assign(root, next);
}
function prepareExchange(root, t) {
  root.staggered = true;
  root.trailing ??= {};
  if (month(t) > root.month) rollover(root, t);
  return root;
}
var ledgerFor = (root, m) => !m || m === root.month ? root : root.trailing && Object.hasOwn(root.trailing, m) ? root.trailing[m] : void 0;
function exchangeMonths(root, t) {
  return {
    current: root.month,
    active: [root, ...values(root.trailing || {})].map((s) => ({
      month: s.month,
      cutoff: seasonEnd(s),
      markets: Object.fromEntries(
        REGIONS.map((r) => [r, { open: marketOpen(s, r, t), cutoff: marketCutoff(s, r) }])
      ),
      settlementError: s.sourceError?.includes("\u7F3A\u6700\u7D42\u5FEB\u7167") ? s.sourceError : null
    })),
    byRegion: Object.fromEntries(REGIONS.map((r) => [r, regionMonth(t, r)])),
    testPurgeAt: root.testPurgeAt || TEST_PURGE_AT
  };
}

// src/engine/season/settle.js
function validateSettlement(s, t, force) {
  fail(t >= seasonEnd(s), "\u5C1A\u975E\u6708\u5E95");
  let requiredRegions = [
    .../* @__PURE__ */ new Set([
      "AP",
      ...values(s.stocks).filter((x) => x.status === "live").map(stockRegion)
    ])
  ];
  let missing = requiredRegions.filter((r) => {
    let source = marketState(s, r).source;
    return !source || source.end < marketCutoff(s, r) - 10 * 6e4 || source.end >= marketCutoff(s, r) || values(s.stocks).some((x) => stockRegion(x) === r && x.status === "live" && x.ambiguous);
  });
  fail(force || !missing.length, "\u7F3A\u6700\u7D42\u5FEB\u7167\uFF08" + missing.join("\u3001") + "\uFF09\uFF0C\u7B49\u5F85\u7BA1\u7406\u54E1\u78BA\u8A8D");
}
function prepareSettlement(s, t, force = false) {
  validateSettlement(s, t, force);
  accrueBank(s, t);
  processStockLoans(s, t);
  for (const [u, a] of Object.entries(s.users)) if (Object.values(a.short).some((z) => z.naked && z.deliveryDefaultAt != null)) logBankruptcy(s, u, t);
  return () => s.settled ? [] : settlePositions(s, t, force);
}
function settlePositions(s, t, force) {
  const earnings = [];
  cancel(s, () => true);
  for (let i of s.ipos.filter((i2) => i2.status === "open" || i2.status === "pending")) {
    i.status = "cancelled";
    i.bids = [];
  }
  for (let c of s.conditions.filter((c2) => c2.status === "waiting")) c.status = "cancelled";
  let listed = values(s.stocks).filter((x) => ["live", "delisted"].includes(x.status));
  let valid = listed.filter((x) => x.status === "live" && !x.absent && !x.ambiguous);
  const shares = holdings(s);
  let denom = sum(valid.map((x) => shares(x.id) * weight(x.rank)));
  let rates = Object.fromEntries(listed.map((x) => [x.id, 0]));
  for (let x of valid)
    rates[x.id] = settlementRate(s.pool, denom || weight(x.rank)) * weight(x.rank);
  let settlementStocks = listed.map((x) => ({
    id: x.id,
    name: x.name,
    region: stockRegion(x),
    rank: x.absent || x.ambiguous || x.status === "delisted" ? null : x.rank,
    price: rates[x.id],
    shares: shares(x.id),
    status: x.status === "delisted" ? "delisted" : x.ambiguous ? "ambiguous" : x.absent ? "absent" : "live"
  }));
  let awardCash = {}, awards = Object.entries(s.users).map(([u, a]) => ({
    u,
    exact: sum(Object.entries(a.hold).map(([k, q]) => q * (rates[k] || 0)))
  }));
  if (denom) {
    let budget = Math.min(s.pool, Math.round(sum(awards.map((a) => a.exact)))), remaining = budget - sum(awards.map((a) => Math.floor(a.exact)));
    awards.sort((a, b) => b.exact % 1 - a.exact % 1 || Number(a.u) - Number(b.u));
    for (let a of awards) {
      let extra = remaining > 0 && a.exact % 1 > 0 ? 1 : 0;
      let n = Math.floor(a.exact) + extra;
      remaining -= extra;
      awardCash[a.u] = n;
    }
  }
  const deliveryClaims = Object.entries(s.users).flatMap(([u, a]) => Object.entries(a.lent || {}).map(([k, q]) => ({ u, k, q, due: Math.round(q * (rates[k] || 0)) })));
  const totalDelivery = sum(deliveryClaims.map((c) => c.due));
  const funding = Math.min(s.mm, totalDelivery);
  let remain = funding;
  for (const c of deliveryClaims) {
    c.paid = Math.min(remain, totalDelivery ? Math.floor(c.due * funding / totalDelivery) : 0);
    remain -= c.paid;
  }
  for (const c of deliveryClaims) {
    if (!remain) break;
    const n = Math.min(remain, c.due - c.paid);
    c.paid += n;
    remain -= n;
  }
  let results = [];
  for (let [u, a] of Object.entries(s.users)) {
    let initialCash = a.cash, longPaid = awardCash[u] || 0, shortReleased = 0, shortDue = 0, positions = [];
    transfer(s, "pool", u, longPaid);
    let lentPaid = 0;
    for (const c of deliveryClaims.filter((c2) => c2.u === u)) {
      transfer(s, "mm", u, c.paid);
      lentPaid += c.paid;
      positions.push({ k: c.k, side: "lent", q: c.q, price: rates[c.k] || 0, amount: c.paid, pnl: Number.isFinite(a.basis?.[c.k]) ? c.paid - a.basis[c.k] * c.q : null });
    }
    let parts = Object.entries(a.hold).map(([k, q]) => ({ k, q, exact: q * (rates[k] || 0) }));
    let extra = longPaid - sum(parts.map((p2) => Math.floor(p2.exact)));
    parts.sort((a2, b) => b.exact % 1 - a2.exact % 1 || Number(a2.k) - Number(b.k));
    for (let part of parts) {
      let n = Math.floor(part.exact) + (extra > 0 && part.exact % 1 > 0 ? 1 : 0);
      extra -= n - Math.floor(part.exact);
      let basis = a.basis?.[part.k], pnl = Number.isFinite(basis) ? n - basis * part.q : null;
      positions.push({
        k: part.k,
        side: "long",
        q: part.q,
        price: rates[part.k] || 0,
        amount: n,
        pnl
      });
      if (pnl !== null) earnings.push({ u, name: get(s, part.k).name, kind: "fan", amount: pnl });
    }
    for (let [k, z] of Object.entries(a.short)) {
      let release = z.collateral + z.proceeds, due2 = Math.round(z.q * (rates[k] || 0)), pnl = z.proceeds - due2;
      a.short[k] = { ...z };
      releaseShort(s, a.short[k], u);
      shortReleased += release;
      shortDue += due2;
      positions.push({
        k,
        side: "short",
        q: z.q,
        price: rates[k] || 0,
        amount: -due2,
        released: release,
        pnl
      });
      earnings.push({ u, name: get(s, k).name, kind: "anti", amount: pnl });
    }
    let shortPaid = Math.min(a.cash, shortDue);
    transfer(s, u, "mm", shortPaid);
    if (shortPaid < shortDue) logBankruptcy(s, u, t);
    let bankDue = bankDebt(a), bankPaid = payAll(s, u, a.cash), bankUnpaid = bankDebt(a);
    if (bankUnpaid > 0) {
      writeOff(s, u, t);
      logBankruptcy(s, u, t);
    }
    let forfeited = 0;
    if (a.bankrupt) {
      forfeited = a.cash;
      transfer(s, u, "mm", a.cash);
    }
    let score = a.cash - (a.rescueFunding || 0);
    invariant(
      initialCash + longPaid + lentPaid + shortReleased - shortPaid - bankPaid - forfeited === a.cash,
      "\u7D50\u7B97\u73FE\u91D1\u4E0D\u5E73\u8861"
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
        ...lentPaid ? { lentPaid } : {},
        shortReleased,
        shortDue,
        shortPaid,
        bankDue,
        bankPaid,
        bankUnpaid,
        forfeited,
        positions
      }
    });
    a.hold = {};
    a.basis = {};
    a.short = {};
    if (a.lent) delete a.lent;
    if (a.lendOffer) delete a.lendOffer;
    a.marginCall = null;
  }
  if (s.pool) {
    transfer(s, "pool", "mm", s.pool);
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
    stockNames: Object.fromEntries(values(s.stocks).map((x) => [x.id, x.name]))
  });
  for (let x of values(s.stocks)) {
    x.status = x.status === "delisted" ? "delisted" : "settled";
    x.inventory = 0;
    x.loaned = 0;
    if (x.naked !== void 0) x.naked = 0;
    if (x.failedNaked !== void 0) x.failedNaked = 0;
    if (x.playerLoaned !== void 0) x.playerLoaned = 0;
    if (x.defaultLenders) delete x.defaultLenders;
  }
  s.settled = true;
  audit(s, "\u6708\u5E95\u7D50\u7B97", { month: s.month }, t);
  assertState(s);
  return earnings;
}

// src/engine/season/lifecycle.js
function importSnapshot(s, v, t) {
  const pending = applySnapshot(s, v, t);
  if (!pending) return false;
  for (const k of pending) {
    syncAchievements(s, t);
    recordEarnings(s, delist(s, s.stocks[k], t), t);
  }
  return true;
}
function closeSeason(s, t, force = false) {
  if (s.settled) return;
  const finish = prepareSettlement(s, t, force);
  syncAchievements(s, t);
  const earnings = finish();
  recordEarnings(s, earnings, t, s.history.at(-1).results);
}

// src/engine/features/liquidationCorrection.js
function repairJanuaryLiquidation(s, t) {
  if (s.month !== "2027-01" || s.settled || s.paused || s.audit.some((e) => e.action === "\u7834\u7522\u6E05\u7B97\u66F4\u6B63" && e.details?.incident === "2027-01-01-AP-Nagitololz")) return 0;
  const seller = Object.keys(s.accounts).find((u) => s.accounts[u].name === "TIZS");
  const buyer = Object.keys(s.accounts).find((u) => s.accounts[u].name === "LastHopelolz");
  if (!seller || !buyer || !s.users[seller] || s.users[seller].bankrupt) return 0;
  const at = Date.parse("2027-01-01T18:28:21+08:00");
  const i = s.trades.findIndex((v) => v.t >= at && v.t < at + 1e3 && v.buyer === buyer && v.seller === seller && v.kind === "cover" && v.q === 83 && v.price === 2e3 && s.stocks[v.k]?.name === "Nagitololz");
  if (i < 0) return 0;
  const tr = s.trades[i], k = tr.k, x = get(s, k);
  if (x.region && x.region !== "AP" || x.status !== "live" || x.halt || x.ambiguous || !marketOpen(s, "AP", t)) return 0;
  const def = s.audit.find((e) => e.t === tr.t && e.action === "\u501F\u5238\u9055\u7D04" && e.details?.u === buyer && e.details.k === k);
  if (!def || !s.audit.some((e) => e.t === tr.t && e.action === "\u7834\u7522" && e.details?.u === buyer)) return 0;
  const lastFailure = s.audit.filter((e) => e.t < tr.t && e.action === "\u7834\u7522" && e.details?.u === buyer).at(-1)?.t ?? 0;
  let q = 0, proceeds2 = 0;
  for (const v of s.trades.slice(0, i + 1)) {
    if (v.t <= lastFailure || v.k !== k) continue;
    if (v.seller === buyer && ["short", "short/cover"].includes(v.kind)) {
      q += v.q;
      proceeds2 += v.q * v.price;
    }
    if (v.buyer === buyer && ["cover", "short/cover"].includes(v.kind)) {
      if (!Number.isSafeInteger(v.buyerPnl) || v.buyerPnlEstimated) return 0;
      q -= v.q;
      proceeds2 -= v.q * v.price + v.buyerPnl;
      if (q < 0 || proceeds2 < 0) return 0;
    }
  }
  if (q !== def.details.shares || q <= 0 || proceeds2 <= 0) return 0;
  const escrow = 2 * proceeds2;
  const o = s.orders.find((o2) => o2.id === tr.sellOrder && o2.u === seller && o2.k === k && o2.side === "sell" && !o2.kind && o2.price === tr.price && o2.t <= tr.t && !o2.amendedAt);
  if (!o) return 0;
  const n = Math.min(q, o.q, Math.floor(escrow / tr.price), Math.floor(available(s, "mm") / tr.price));
  if (n <= 0 || lockedShares(s, seller, k) > (s.users[seller].hold[k] || 0)) return 0;
  const a = s.users[seller], cost = n * tr.price, pnl = Number.isFinite(a.basis?.[k]) ? cost - n * a.basis[k] : null;
  transfer(s, "mm", seller, cost);
  move(s, seller, k, -n);
  move(s, "mm", k, n);
  if (!beneficial(a, k)) delete a.basis?.[k];
  repayOnSale(s, seller, k, cost, t);
  const order2 = writableOrder(s, o);
  order2.q -= n;
  s.orders = s.orders.filter((o2) => o2.q > 0);
  x.volume += n;
  s.trades.push({ id: id(s), k, buyer: "mm", seller, q: n, price: tr.price, t, kind: "liquidation-correction", sellerPnl: pnl, buyerPnl: null, sellOrder: tr.sellOrder, correctionFor: tr.id, defaultBuyer: buyer });
  audit(s, "\u7834\u7522\u6E05\u7B97\u66F4\u6B63", { incident: "2027-01-01-AP-Nagitololz", original: tr.id, buyer, seller, k, q: n, price: tr.price, escrowLowerBound: escrow, cost }, t);
  return n;
}

// src/engine/season/tick.js
function runMarketChecks(s, t) {
  processStockLoans(s, t);
  runConditions(s, t);
  risk(s, t);
  bankRisk(s, t);
  ensureBackstop(s, t);
}
function afterCommand(s, t) {
  syncAchievements(s, t);
  if (!s.paused) {
    runMarketChecks(s, t);
    syncAchievements(s, t);
  }
}
function tick(s, t, { force = false } = {}) {
  for (const x of Object.values(s.stocks)) ensureBand(s, x, t);
  initializeRiskPrices(s, t);
  accrueBank(s, t);
  purgeTestRecords(s, t);
  syncAchievements(s, t);
  if (s.staggered) {
    const closed = new Set(REGIONS.filter((r) => !marketOpen(s, r, t)));
    if (closed.size) cancel(s, (o) => closed.has(stockRegion(s.stocks[o.k])));
    for (let a of s.ipos.filter(
      (a2) => ["open", "pending"].includes(a2.status) && !marketOpen(s, stockRegion(a2), t)
    )) {
      a.status = "cancelled";
      a.bids = [];
      if (a.k && s.stocks[a.k]?.status === "ipo") s.stocks[a.k].status = "cancelled";
    }
    for (let c of s.conditions.filter(
      (c2) => c2.status === "waiting" && !marketOpen(s, stockRegion(s.stocks[c2.k]), t)
    ))
      c.status = "cancelled";
  }
  if (t >= seasonEnd(s)) {
    if (!s.settled) {
      try {
        const { trades: trades2, audit: audit3, history, candidates, trailing, ...mutable } = s;
        const closing = {
          ...copyRecord(mutable),
          trades: trades2,
          audit: audit3.slice(),
          history: history.slice(),
          candidates
        };
        if (trailing) closing.trailing = trailing;
        closeSeason(closing, t, force);
        Object.assign(s, closing);
      } catch (e) {
        if (!(e instanceof RuleError)) throw e;
        if (canAbandonSeason(s, t)) {
          rollover(s, t);
          return;
        }
        s.sourceError = e.message;
        return;
      }
    }
    if (!s.staggered && month(t) !== s.month) rollover(s, t);
    return;
  }
  recordDaily(s, t);
  listTestRegionalTop100(s, t);
  for (let a of s.ipos.filter(
    (a2) => a2.status === "open" && t >= a2.end && marketOpen(s, stockRegion(a2), t) && regionFresh(s, stockRegion(a2), t)
  ))
    ipoClose(s, a, t);
  if (!s.paused) {
    repairJanuaryLiquidation(s, t);
    cancel(s, (o) => o.intraday && o.deadline <= t);
    const stale = new Set(REGIONS.filter((r) => !regionFresh(s, r, t)));
    if (stale.size) cancel(s, (o) => o.u === "mm" && stale.has(stockRegion(s.stocks[o.k])));
    if (t - s.lastQuote >= QUOTE_STEP) quote(s, t);
    runMarketChecks(s, t);
  }
  recordDaily(s, t);
  syncAchievements(s, t);
}

// src/engine/season/exchange.js
function mergePreviousAchievements(root, old) {
  for (let [u, a] of Object.entries(old.accounts)) {
    let dest = root.accounts[u];
    if (!dest) continue;
    dest.bankruptcies = (dest.bankruptcies || 0) + Math.max(0, (a.bankruptcies || 0) - (old.rolloverBankruptcies?.[u] || 0));
    dest.deliveryDefaults = (dest.deliveryDefaults || 0) + Math.max(0, (a.deliveryDefaults || 0) - (old.rolloverDeliveryDefaults?.[u] || 0));
    const from = achievementBook(a), to = achievementBook(dest);
    to.peak = Math.max(to.peak, from.peak);
    for (let [key, z] of Object.entries(from.stocks)) {
      let d = to.stocks[key];
      if (!d) {
        to.stocks[key] = copyRecord(z);
        continue;
      }
      d.best = Math.max(d.best || 0, z.best || 0);
      if (z.earnedAt != null && (d.earnedAt == null || z.earnedAt < d.earnedAt))
        d.earnedAt = z.earnedAt;
    }
  }
  root.achievementNames = [
    .../* @__PURE__ */ new Set([...root.achievementNames || [], ...old.achievementNames || []])
  ];
}
function advanceExchange(root, t, { forceMonth = null, skipCurrent = false } = {}) {
  prepareExchange(root, t);
  for (let [m, old] of Object.entries(root.trailing)) {
    if (isTestMonth(m)) old.testTop100Enabled = true;
    tick(old, t, { force: forceMonth === m });
    if (old.settled) {
      let result = old.history.find((h) => h.month === m);
      rememberSeasons(root, m, result?.sources);
      if (result && !root.history.some((h) => h.month === m)) root.history.push(result);
      if (isTestMonth(m)) {
        root.testPurgeAt = Math.max(TEST_PURGE_AT, t + HOUR);
      } else {
        mergePreviousAchievements(root, old);
        root.audit.push(...old.audit.slice(old.rolloverAuditLength || 0));
      }
      delete root.trailing[m];
    }
  }
  if (isTestMonth(root.month)) root.testTop100Enabled = true;
  if (!skipCurrent) tick(root, t, { force: forceMonth === root.month });
  if (!root.testPurged)
    rememberSeasons(root, TEST_MONTH, root.history.find((h) => h.month === TEST_MONTH)?.sources);
  purgeTestRecords(root, t, true);
}

// src/engine/app/admin.js
function admin(s, d, t) {
  switch (d.action) {
    case "inject": {
      let n = int(d.amount, -1e10, 1e10);
      fail(s.mm + n >= 0, "\u8CC7\u91D1\u4E0D\u8DB3");
      cancel(s, (o) => o.u === "mm");
      mint(s, "mm", n);
      break;
    }
    case "pool": {
      let n = int(d.amount, -1e10, 1e10);
      fail(s.pool + n >= 0, "\u8CC7\u91D1\u4E0D\u8DB3");
      mint(s, "pool", n);
      break;
    }
    case "pause":
      s.paused = !!d.value;
      cancel(s, (o) => o.u === "mm");
      break;
    case "halt": {
      let x = get(s, d.k);
      x.halt = !!d.value;
      cancel(s, (o) => o.k === d.k);
      break;
    }
    case "resolve": {
      let x = get(s, d.k);
      let r = stockRegion(x), c = marketState(s, r).candidates.find((c2) => c2.name === String(d.name) && !c2.ambiguous);
      fail(c, "\u65B0\u540D\u7A31\u4E0D\u5B58\u5728\u6216\u540C\u540D");
      fail(
        !values(s.stocks).some(
          (y) => y.id !== x.id && stockRegion(y) === r && rawStockName(y) === c.name && ["live", "ipo"].includes(y.status)
        ),
        "\u5DF2\u6709\u76F8\u540C\u6A19\u7684"
      );
      x.rawName = c.name;
      x.name = displayStockName(c.name, r);
      x.rank = c.rank;
      x.ambiguous = false;
      x.absent = false;
      x.missing = 0;
      break;
    }
    case "shares": {
      let x = get(s, d.k), n = int(d.amount, -1e6, 1e6);
      cancel(s, (o) => o.k === d.k && o.u === "mm");
      fail(
        x.inventory + n >= borrowReserved(s, x.id) && x.supply + n > 0,
        "\u5EAB\u5B58\u4E0D\u8DB3\u6216\u5DF2\u6709\u501F\u5238\u59D4\u8A17"
      );
      x.inventory += n;
      x.supply += n;
      x.initialInventory += n;
      break;
    }
    case "settings": {
      let spread = Number(d.spread);
      fail(Number.isFinite(spread) && spread >= 1 && spread <= 30, "\u50F9\u5DEE\u4E0D\u5408\u6CD5");
      s.settings = {
        spread: spread / 100,
        lot: int(d.lot, 1, 1e4),
        depth: 5,
        sensitivity: int(d.sensitivity, 1, 500) / 100,
        levelSpacing: s.settings.levelSpacing ?? 0.02
      };
      s.lastQuote = 0;
      break;
    }
    case "early-list": {
      eligible(s, t);
      let keys = Array.isArray(d.keys) ? [...new Set(d.keys.map(String))] : [String(d.k)];
      fail(keys.length > 0 && keys.length <= 20, "\u8ACB\u9078\u64C7\u80A1\u7968");
      let opened = [];
      for (let k of keys) {
        let x = get(s, k);
        if (x.status === "live") continue;
        fail(marketOpen(s, stockRegion(x), t), "\u8A72\u5340\u5DF2\u4F11\u5E02\u6216\u5C1A\u672A\u958B\u5E02");
        fail(regionFresh(s, stockRegion(x), t), "\u6C92\u6709\u8A72\u5340\u6700\u65B0\u5B8C\u6574\u5FEB\u7167");
        let a = s.ipos.find((a2) => a2.k === k && a2.status === "open");
        fail(a && x.status === "ipo" && !x.ambiguous && !x.absent, "\u80A1\u7968\u4E0D\u5728\u6709\u6548\u8A8D\u8CFC\u4E2D");
        fail(!a.bids.length, "\u5DF2\u6709\u8A8D\u8CFC\u55AE\uFF0C\u4E0D\u53EF\u76F4\u63A5\u63D0\u524D\u4E0A\u5E02");
        opened.push(a);
      }
      for (let a of opened) {
        a.end = t;
        ipoClose(s, a, t);
      }
      if (opened.length)
        quote(
          s,
          t,
          opened.map((a) => a.k)
        );
      break;
    }
    case "quote":
      quote(s, t);
      break;
    case "settle":
      tick(s, t, { force: true });
      break;
    default:
      throw new RuleError("\u672A\u77E5\u7BA1\u7406\u64CD\u4F5C");
  }
  audit(s, "\u7BA1\u7406\u54E1:" + d.action, { ...d }, t);
}

// src/engine/app/migrations.js
function upgradeQuoteSettings(s) {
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
function migrateBank(s, t) {
  if (s.bankVersion === 1) return;
  s.bankVersion = 1;
  s.bank = 0;
  mint(s, "bank", Object.keys(s.users).length * MILLION);
  s.bankLoss = 0;
  for (let [u, a] of Object.entries(s.users)) {
    a.creditLoan = null;
    a.financeLoans = {};
    a.rescueFunding = 0;
    a.marginCall = null;
    let records = s.audit.filter((e) => e.action === "\u7834\u7522" && e.details?.u === u);
    a.bankruptcies = Math.max(
      a.bankrupt ? 1 : 0,
      records.filter((e) => month(e.t) === s.month).length
    );
    s.accounts[u].bankruptcies = Math.max(
      a.bankruptcies,
      records.length,
      s.accounts[u].bankruptcies || 0
    );
  }
  audit(s, "\u9280\u884C\u8A2D\u7ACB", { capital: s.bank }, t);
}
function backfillTradePnl(trades2) {
  const long = /* @__PURE__ */ new Map(), short2 = /* @__PURE__ */ new Map();
  const lookup = (map, u, k) => map.get(u + ":" + k) || { q: 0, cost: 0 };
  const open = (map, u, k, q, cost) => {
    if (u === "mm") return;
    let z = lookup(map, u, k);
    map.set(u + ":" + k, { q: z.q + q, cost: z.cost + cost });
  };
  const close = (map, u, k, q, cost, reverse, recorded) => {
    if (u === "mm") return null;
    let z = lookup(map, u, k);
    if (z.q < q) {
      map.delete(u + ":" + k);
      return null;
    }
    let basis = Number.isFinite(recorded) ? reverse ? cost + recorded : cost - recorded : z.cost * q / z.q;
    const result = reverse ? basis - cost : cost - basis;
    if (z.q === q) map.delete(u + ":" + k);
    else map.set(u + ":" + k, { q: z.q - q, cost: z.cost - basis });
    return result;
  };
  for (const t of trades2) {
    if (t.kind === "self") {
      t.buyerPnl ??= 0;
      t.sellerPnl ??= 0;
      continue;
    }
    let cost = t.q * t.price, opensShort = t.kind === "short" || t.kind === "short/cover", closesShort = t.kind === "cover" || t.kind === "short/cover";
    let buyerPnl = null, sellerPnl = null;
    if (closesShort) buyerPnl = close(short2, t.buyer, t.k, t.q, cost, true, t.buyerPnl);
    else open(long, t.buyer, t.k, t.q, cost);
    if (opensShort) open(short2, t.seller, t.k, t.q, cost);
    else sellerPnl = close(long, t.seller, t.k, t.q, cost, false, t.sellerPnl);
    if (!owns(t, "buyerPnl")) {
      t.buyerPnl = buyerPnl;
      if (closesShort && buyerPnl !== null) t.buyerPnlEstimated = true;
    }
    if (!owns(t, "sellerPnl")) t.sellerPnl = sellerPnl;
  }
}
function migrateTradePnl(s) {
  if (s.pnlVersion === 1) return;
  backfillTradePnl(s.trades);
  for (let m of s.history) if (m.tradeLog) backfillTradePnl(m.tradeLog);
  s.pnlVersion = 1;
}
function migrateExchange(root, t = Date.now()) {
  for (const s of [root, ...Object.values(root.trailing || {})]) {
    if (!s.borrowCapVersion) {
      const capacity = new Map(Object.values(s.stocks).map((x) => [x.id, Math.max(0, makerBorrowLimit(x) - makerLoaned(x))]));
      s.orders = s.orders.filter((o) => {
        if (o.kind !== "short" || o.intraday) return true;
        const left = capacity.get(o.k) || 0;
        if (o.q > left) {
          audit(s, "\u501F\u5238\u984D\u5EA6\u8ABF\u6574\u64A4\u55AE", { u: o.u, k: o.k, id: o.id, q: o.q }, t);
          return false;
        }
        capacity.set(o.k, left - o.q);
        return true;
      });
      s.borrowCapVersion = 1;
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

// src/engine/app/view.js
var publicTrade = ({ buyOrder, sellOrder, ...t }) => t;
function previousCloses(s, t) {
  const midnight = dayStart(t);
  const result = /* @__PURE__ */ new Map();
  for (let i = s.trades.length - 1; i >= 0; i--) {
    let trade2 = s.trades[i];
    if (trade2.t < midnight && trade2.kind !== "liquidation-correction" && !result.has(trade2.k) && Number.isFinite(trade2.price) && trade2.price > 0)
      result.set(trade2.k, trade2.price);
  }
  return result;
}
function dailyPriceChange(stock, previousClose) {
  const hasPrevious = Number.isFinite(previousClose) && previousClose > 0, hasTrade = Number.isFinite(stock.last);
  if (!hasPrevious || !hasTrade)
    return {
      previousClose: hasPrevious ? previousClose : null,
      dailyChange: null,
      dailyChangePct: null
    };
  let change = stock.last - previousClose;
  return { previousClose, dailyChange: change, dailyChangePct: change / previousClose * 100 };
}
function todayRealized(s, t) {
  const result = /* @__PURE__ */ new Map(), midnight = dayStart(t);
  const add = (u, pnl) => {
    if (u === "mm") return;
    let r = result.get(u) || { total: 0, missing: false };
    if (Number.isFinite(pnl)) r.total += pnl;
    else r.missing = true;
    result.set(u, r);
  };
  for (let i = s.trades.length - 1; i >= 0; i--) {
    let trade2 = s.trades[i];
    if (trade2.t < midnight || trade2.t > t) continue;
    if (trade2.kind === "cover" || trade2.kind === "short/cover") add(trade2.buyer, trade2.buyerPnl);
    if (trade2.kind !== "short" && trade2.kind !== "short/cover" && trade2.kind !== "IPO")
      add(trade2.seller, trade2.sellerPnl);
  }
  return result;
}
function marketStatus(s, t) {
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
            opens: Date.parse(s.month + "-01T00:00:00+08:00") + (s.staggered ? REGION_OFFSET[r] : 0)
          }
        ];
      })
    )
  };
}
function publicMarket(s, t, stats = marketStats(s), index = orderIndex(s)) {
  const closes = previousCloses(s, t);
  let stocks = values(s.stocks).map((x) => ({
    ...x,
    region: stockRegion(x),
    rawName: rawStockName(x),
    ...dailyPriceChange(x, closes.get(x.id)),
    ...dailyRankChange(s, x, t),
    reference: mark(s, x.id, t, stats),
    riskReference: riskReference(s, x.id, t, stats),
    priceLimit: dailyBand(s, x, t),
    borrowLimit: makerBorrowLimit(x),
    makerLoaned: makerLoaned(x),
    intradayUnlimited: true,
    intradayAvailable: null,
    playerLendAvailable: playerLoanAvailable(s, x.id, index),
    borrowAvailable: makerBorrowFree(s, x.id, index.borrowReserved(x.id)),
    expected: expected(s, x.id, null, stats),
    book: Object.fromEntries(
      ["buy", "sell"].map((side) => {
        let levels = {};
        for (let o of index.book(x.id, side).filter((o2) => inBand(dailyBand(s, x, t), o2.price))) levels[o.price] = (levels[o.price] || 0) + o.q;
        return [
          side,
          Object.entries(levels).map(([price, q]) => ({ price: +price, q })).sort((a, b) => side === "buy" ? b.price - a.price : a.price - b.price).slice(0, 20)
        ];
      })
    )
  }));
  return {
    ...marketStatus(s, t),
    stocks,
    candidates: REGIONS.flatMap(
      (r) => marketState(s, r).candidates.filter((c) => c.rank <= 500).map((c) => ({ ...c, region: r, ipoFloor: ipoFloor(c.rank) }))
    )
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
function view(s, u, t, root = null) {
  let accounts = Object.fromEntries(
    Object.entries((root ?? s).accounts).map(([id2, a]) => [id2, a.name])
  );
  accounts.mm = "\u9020\u5E02\u5546";
  const stats = marketStats(s), index = orderIndex(s);
  const realized = todayRealized(s, t);
  let users = Object.entries(s.users).map(([id2, a]) => {
    let value = assets(s, id2, t, stats, index), base = a.daily?.base ?? value.equity;
    return {
      id: id2,
      name: s.accounts[id2]?.name,
      title: equippedTitle(s, id2),
      ...a,
      lendOffer: id2 === u ? a.lendOffer : void 0,
      ...value,
      score: value.equity - (a.rescueFunding || 0),
      lifetimeBankruptcies: s.accounts[id2].bankruptcies || 0,
      deliveryDefaults: a.deliveryDefaults || 0,
      lifetimeDeliveryDefaults: s.accounts[id2].deliveryDefaults || 0,
      safeEquity: id2 === u ? safeEquity(s, id2, t, stats) : void 0,
      creditLimit: id2 === u ? creditLimit(s, id2, t, stats) : void 0,
      dailyPnl: value.equity - base,
      dailyBase: base,
      dailyRealizedPnl: realized.get(id2)?.missing ? null : realized.get(id2)?.total ?? 0,
      available: index.available(id2)
    };
  }).sort((a, b) => b.score - a.score || b.equity - a.equity);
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
    history: (root ?? s).history.filter((m) => root || !isTestMonth(m.month) || s.staggered || t < TEST_PURGE_AT).map(({ tradeLog, ...m }) => m),
    now: t,
    settlementCap: SETTLEMENT_CAP,
    convergence: convergence(s, t),
    settings: s.settings
  };
}
function exchangeView(root, selected, u, t) {
  let ledger = ledgerFor(root, selected) || root;
  let v = view(ledger, ledger.users[u] ? u : null, t, root);
  v.u = u;
  return { ...v, seasons: exchangeMonths(root, t) };
}

// src/engine/features/stockNews.js
var NEWS_MIN_SHARES = 10;
var NEWS_MAX_LENGTH = 280;
var NEWS_LIMIT = 30;
var NEWS_COOLDOWN = 6e4;
function stockNewsRole(s, u, k) {
  const x = get(s, k);
  const shares = s.users[u]?.hold[k] || 0;
  const ratio = shares / x.supply;
  const first = Object.entries(s.users).filter(([, a]) => !a.bankrupt && (a.hold[k] || 0) >= NEWS_MIN_SHARES).sort(([a, A], [b, B]) => (B.hold[k] || 0) - (A.hold[k] || 0) || Number(a) - Number(b))[0]?.[0];
  if (ratio >= 0.2 && first === u) return "\u8463\u4E8B\u9577";
  if (ratio >= 0.1) return "\u8463\u4E8B";
  if (ratio >= 0.05) return "\u5927\u80A1\u6771";
  if (ratio >= 0.01) return "\u80A1\u6771\u4EE3\u8868";
  return "\u6D88\u606F\u4EBA\u58EB";
}
function postStockNews(s, u, d, t) {
  const a = p(s, u), x = get(s, d.k);
  fail(!s.paused && x.status === "live" && marketOpen(s, stockRegion(x), t), "\u6B64\u80A1\u7968\u76EE\u524D\u672A\u958B\u653E\u767C\u5E03\u6D88\u606F");
  const shares = a.hold[x.id] || 0;
  fail(shares >= NEWS_MIN_SHARES, "\u6301\u6709\u6B64\u80A1\u7968\u81F3\u5C11 10 \u80A1\u624D\u53EF\u767C\u5E03\u6D88\u606F");
  fail(typeof d.text === "string", "\u8ACB\u8F38\u5165\u6D88\u606F\u5167\u5BB9");
  const text = d.text.trim();
  fail(text.length > 0 && [...text].length <= NEWS_MAX_LENGTH, "\u6D88\u606F\u5167\u5BB9\u9650 1\u2013280 \u5B57");
  const previous = (x.news || []).find((n) => n.u === u);
  fail(!previous || t - previous.t >= NEWS_COOLDOWN, "\u540C\u4E00\u6A94\u80A1\u7968\u6BCF\u5206\u9418\u9650\u767C\u5E03\u4E00\u5247\u6D88\u606F");
  const entry = { id: id(s), u, name: s.accounts[u].name, role: stockNewsRole(s, u, x.id), shares, text, t };
  x.news = [entry, ...x.news || []].slice(0, NEWS_LIMIT);
  return { ok: true, entry };
}

// src/server/auth.js
var hex = (b) => Array.from(new Uint8Array(b), (x) => x.toString(16).padStart(2, "0")).join("");
var random = (n = 24) => hex(crypto.getRandomValues(new Uint8Array(n)));
var hash = async (s) => hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)));
var cookie = (r) => r.headers.get("Cookie")?.match(/(?:^|;\s*)session=([a-f0-9]+)/)?.[1] || "";
var safeEqual = (a, b) => {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false;
  let z = 0;
  for (let i = 0; i < a.length; i++) z |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return z === 0;
};
function sessionHash(req) {
  const token = cookie(req);
  return token ? hash(token) : null;
}
var isAdmin = (req, env) => !!env.ADMIN_KEY && safeEqual(req.headers.get("x-admin-key"), env.ADMIN_KEY);
function identify(root, session, now) {
  return Object.keys(root.accounts).find(
    (u) => root.accounts[u].sessions.some((a) => a.hash === session && a.exp > now)
  ) ?? null;
}
async function tokenSecrets() {
  const token = random(32);
  return { token, tokenHash: await hash(token) };
}
async function resetSecrets() {
  const code = random(16);
  return { code, codeHash: await hash(code) };
}
async function loginSecrets(d) {
  return { ...await tokenSecrets(), codeHash: await hash(String(d.code || "")) };
}
async function registerSecrets() {
  return { ...await tokenSecrets(), ...await resetSecrets() };
}
function startSession(account2, tokenHash, now) {
  account2.sessions = account2.sessions.filter((a) => a.exp > now).slice(-9);
  account2.sessions.push({ hash: tokenHash, exp: now + 30 * 864e5 });
}
function register({ s, d, now, secrets }) {
  const u = addAccount(s, d.name, secrets.codeHash, now);
  startSession(s.accounts[u], secrets.tokenHash, now);
  return { u, code: secrets.code };
}
function login({ s, d, now, secrets }) {
  const name = String(d.name).trim().toLowerCase();
  const u = Object.keys(s.accounts).find(
    (k) => s.accounts[k].name.toLowerCase() === name && safeEqual(s.accounts[k].hash, secrets.codeHash)
  );
  fail(u, "\u5E33\u865F\u6216\u767B\u5165\u78BC\u932F\u8AA4");
  startSession(s.accounts[u], secrets.tokenHash, now);
  return { u };
}
function logout({ s, u, session }) {
  if (u) s.accounts[u].sessions = s.accounts[u].sessions.filter((a) => a.hash !== session);
  return { ok: true };
}
function reset({ s, d, now, secrets }) {
  fail(Object.hasOwn(s.accounts, d.u), "\u7121\u6B64\u5E33\u6236");
  s.accounts[d.u].hash = secrets.codeHash;
  s.accounts[d.u].sessions = [];
  audit(s, "\u7BA1\u7406\u54E1:\u91CD\u8A2D\u767B\u5165\u78BC", { u: d.u }, now);
  return { code: secrets.code };
}

// src/server/queries.js
function state({ root, selected, query, u, now }) {
  const month2 = selected || (query.has("region") ? regionMonth(now, regionCode(query.get("region"))) : root.month);
  return exchangeView(root, month2, u, now);
}
function audit2({ s }) {
  return { audit: s.audit };
}
function trades({ root, query }) {
  const month2 = query.get("month"), archive = month2 && root.history.find((h) => h.month === month2);
  const ledger = ledgerFor(root, month2);
  if (!ledger && !archive) return { total: 0, trades: [], names: {} };
  const list = archive ? archive.tradeLog || [] : ledger.trades;
  const stock = query.get("stock"), player2 = query.get("player");
  const offset = Math.max(0, Math.trunc(Number(query.get("offset")) || 0));
  const page = [];
  const filtered = !!(stock || player2);
  let total = filtered ? 0 : list.length;
  const start = list.length - 1 - (filtered ? 0 : offset);
  for (let i = start; i >= 0; i--) {
    const row = list[i];
    if (stock && row.k !== stock) continue;
    if (player2 && row.buyer !== player2 && row.seller !== player2) continue;
    if (filtered) {
      total++;
      if (total <= offset) continue;
    }
    if (page.length < 100) page.push(publicTrade(row));
    if (!filtered && page.length === 100) break;
  }
  const names = archive ? archive.stockNames || {} : Object.fromEntries(Object.values(ledger.stocks).map((x) => [x.id, x.name]));
  return { total, trades: page, names };
}

// src/server/sync.js
function previousSeason(root, ledger, region) {
  const month2 = month(Date.parse(ledger.month + "-01T00:00:00+08:00") - 1);
  const previous = root.trailing[month2];
  const saved = root.previousSeasons?.[region];
  return (previous && regionSource(previous, region)?.season) ?? (saved?.month === month2 ? saved.season : null) ?? root.history.find((h) => h.month === month2)?.sources?.[region]?.season;
}
function applyFeeds(root, feeds, now) {
  prepareExchange(root, now);
  for (const feed of feeds) {
    const region = regionCode(feed.region);
    for (const ledger of [root, ...Object.values(root.trailing)]) {
      const open = marketOpen(ledger, region, now);
      if (!feed.snapshot) {
        if (open) setRegionError(ledger, region, feed.error);
        continue;
      }
      let v;
      try {
        v = decodeSnapshot(feed.snapshot, region, ledger.month);
        validateSnapshotTime(ledger, v, now, region);
        fail(
          v.season == null || v.season !== previousSeason(root, ledger, region),
          "\u7B49\u5F85\u5B98\u65B9\u65B0\u8CFD\u5B63\u5FEB\u7167"
        );
      } catch (error) {
        if (!(error instanceof RuleError)) throw error;
        if (open) setRegionError(ledger, region, error.message);
        continue;
      }
      importSnapshot(ledger, v, now);
    }
  }
  advanceExchange(root, now);
  return { ok: true };
}

// src/server/routes.js
var player = (run) => ({ auth: "player", scope: "season", advance: true, checks: true, run });
var trade = (run) => ({ ...player(run), trade: true });
var admin2 = ({ root, s, d, now }) => {
  if (d.action === "settle") {
    fail(now >= seasonEnd(s), "\u5C1A\u975E\u8CFD\u5B63\u7D50\u7B97\u6642\u9593");
    advanceExchange(root, now, { forceMonth: s.month });
  } else admin(s, d, now);
  return { ok: true };
};
var routes = {
  "/api/state": { method: "GET", auth: "optional", scope: "current", run: state },
  "/api/trades": { method: "GET", auth: "none", scope: "current", run: trades },
  "/api/admin/audit": { method: "GET", auth: "admin", scope: "season", run: audit2 },
  "/api/register": {
    auth: "none",
    scope: "current",
    advance: true,
    prepare: registerSecrets,
    run: register
  },
  "/api/login": {
    auth: "none",
    scope: "current",
    prepare: loginSecrets,
    run: login
  },
  "/api/logout": {
    auth: "optional",
    scope: "current",
    clearCookie: true,
    run: logout
  },
  "/api/admin/reset": {
    auth: "admin",
    scope: "current",
    prepare: resetSecrets,
    run: reset
  },
  "/api/admin/action": { auth: "admin", scope: "season", advance: true, run: admin2 },
  "/internal/sync": {
    auth: "internal",
    scope: "current",
    run: ({ root, d, now }) => applyFeeds(
      root,
      Array.isArray(d.feeds) ? d.feeds : [{ ...d, region: d.region || "AP" }],
      now
    )
  },
  "/api/title": {
    auth: "player",
    scope: "current",
    advance: true,
    run: ({ s, u, d, now }) => {
      selectTitle(s, u, d.title, now);
      return { ok: true };
    }
  },
  "/api/stock-news": { auth: "player", scope: "season", run: ({ s, u, d, now }) => postStockNews(s, u, d, now) },
  "/api/propose": player(
    ({ s, u, d, now }) => propose(s, u, String(d.name), now, d.region || "AP")
  ),
  "/api/bid": player(({ s, u, d, now }) => bid(s, u, d, now)),
  "/api/order": trade(({ s, u, d, now }) => orderResult(s, u, d, now)),
  "/api/amend": trade(({ s, u, d, now }) => amendOrder(s, u, d, now)),
  "/api/short": trade(({ s, u, d, now }) => shortResult(s, u, d, now)),
  "/api/cover": trade(({ s, u, d, now }) => coverResult(s, u, d.k, d.q, now, false, d)),
  "/api/finance-buy": trade(({ s, u, d, now }) => financeBuyResult(s, u, d, now)),
  "/api/cancel": player(({ s, u, d }) => revoke(s, u, String(d.id))),
  "/api/condition": player(({ s, u, d, now }) => conditions(s, u, d, now)),
  "/api/amend-condition": player(({ s, u, d, now }) => amendCondition(s, u, d, now)),
  "/api/cancel-condition": player(({ s, u, d }) => revokeCondition(s, u, d.id)),
  "/api/borrow-stock": player(({ s, u, d, now }) => borrowStockNow(s, u, d.k, now)),
  "/api/lend-offer": player(({ s, u, d, now }) => offerStock(s, u, d.k, d.q, now)),
  "/api/margin": player(({ s, u, d }) => margin(s, u, d.k, d.amount)),
  "/api/credit-borrow": player(({ s, u, d, now }) => borrowCredit(s, u, d.amount, now)),
  "/api/bank-repay": player(({ s, u, d, now }) => repayBank(s, u, d, now)),
  "/api/declare-bankruptcy": player(({ s, u, now }) => declareBankruptcy(s, u, now)),
  "/api/revive": player(({ s, u, now }) => revive(s, u, now))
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
    retainedPriority
  };
}
function dispatch(route2, root, context) {
  const { session, now, query, d } = context;
  const u = session ? context.sessionUid !== void 0 ? context.sessionUid : identify(root, session, now) : null;
  if (route2.auth === "player") fail(u, "\u8ACB\u5148\u767B\u5165");
  if (route2.advance) advanceExchange(root, now);
  const selected = query.get("season") || d.season;
  const s = route2.scope === "season" ? ledgerFor(root, selected) : root;
  fail(s, "\u8A72\u8CFD\u5B63\u5DF2\u7D50\u7B97\uFF0C\u8ACB\u91CD\u65B0\u6574\u7406");
  if (route2.auth === "player") {
    fail(s.users[u], "\u8A72\u5E33\u865F\u672A\u53C3\u8207\u6B64\u8CFD\u5B63");
    fail(!s.settled && now < seasonEnd(s), "\u8A72\u8CFD\u5B63\u5DF2\u4F11\u5E02");
  }
  const start = route2.trade ? s.trades.length : 0;
  const result = route2.run({ ...context, root, s, u, selected });
  if (!route2.checks) return result;
  afterCommand(s, now);
  return route2.trade ? receipt(s, d, start, result) : { ok: true };
}

// src/server/handler.js
var json = (data, status, headers = {}) => Response.json(data, {
  status,
  headers: { "cache-control": "no-store", "x-content-type-options": "nosniff", ...headers }
});
var LIMIT = 1e5;
async function body(req, internal) {
  if (req.method === "GET") return {};
  let text = "";
  if (internal) text = await req.text();
  else {
    fail(Number(req.headers.get("content-length") || 0) < LIMIT, "\u8ACB\u6C42\u904E\u5927");
    const decoder = new TextDecoder();
    let bytes = 0;
    for await (const chunk of req.body || []) {
      bytes += chunk.byteLength;
      fail(bytes < LIMIT, "\u8ACB\u6C42\u904E\u5927");
      text += decoder.decode(chunk, { stream: true });
    }
    text += decoder.decode();
  }
  let value;
  try {
    value = JSON.parse(text);
  } catch {
    throw new RuleError("JSON \u683C\u5F0F\u932F\u8AA4");
  }
  fail(value && typeof value === "object" && !Array.isArray(value), "\u8ACB\u6C42\u683C\u5F0F\u932F\u8AA4");
  return value;
}
async function handle(req, env, store, { internal = false, now = Date.now() } = {}) {
  const url = new URL(req.url), path = url.pathname;
  try {
    const route2 = routes[path];
    if (!route2) return json({ error: "\u627E\u4E0D\u5230\u529F\u80FD" }, 404);
    if (req.method !== (route2.method || "POST")) return json({ error: "Method not allowed" }, 405);
    if (req.method === "POST" && !internal) {
      const origin = req.headers.get("Origin");
      fail(!origin || origin === url.origin, "\u7981\u6B62\u8DE8\u7AD9\u8ACB\u6C42");
    }
    if (route2.auth === "internal") fail(internal, "\u7981\u6B62\u5916\u90E8\u540C\u6B65");
    if (route2.auth === "admin") fail(isAdmin(req, env), "\u9700\u8981\u7BA1\u7406\u54E1\u6388\u6B0A");
    if (path === "/api/trades" && store.tradePage)
      return json(await store.tradePage(url.searchParams), 200);
    const d = await body(req, internal);
    const session = ["optional", "player"].includes(route2.auth) ? await sessionHash(req) : null;
    if (route2.auth === "player") fail(session, "\u8ACB\u5148\u767B\u5165");
    const secrets = await route2.prepare?.(d);
    const sessionUid = session && store.sessionUser ? store.sessionUser(session, now) : void 0;
    if (route2.auth === "player") fail(sessionUid !== null, "\u8ACB\u5148\u767B\u5165");
    const run = (root) => dispatch(route2, root, {
      session,
      sessionUid,
      d,
      now,
      query: url.searchParams,
      secrets
    });
    const result = await (req.method === "GET" && store.read ? store.read(run) : store.command ? store.command(run, !!route2.advance || internal) : store.transact(run));
    const headers = {};
    if (secrets?.token)
      headers["set-cookie"] = "session=" + secrets.token + "; Path=/; HttpOnly; SameSite=Strict; Max-Age=2592000" + (url.protocol === "https:" ? "; Secure" : "");
    if (route2.clearCookie)
      headers["set-cookie"] = "session=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0";
    return json(result, 200, headers);
  } catch (error) {
    if (error instanceof RuleError) return json({ error: error.message }, 400);
    console.error("Exchange API failure", path, error);
    return json({ error: "\u4EA4\u6613\u6240\u670D\u52D9\u7570\u5E38\uFF0C\u8ACB\u7A0D\u5F8C\u518D\u8A66" }, 500);
  }
}

// src/server/feeds.js
async function getSnapshot(url) {
  let r = await fetch(url + "?stock=" + Date.now(), {
    headers: { "cache-control": "no-cache" },
    signal: AbortSignal.timeout(2e4)
  });
  if (!r.ok) throw Error("\u5FEB\u7167 HTTP " + r.status);
  return await r.json();
}
async function getRegionalSnapshots(env) {
  const feeds = [
    ["AP", env.SNAPSHOT_URL],
    [
      "NA",
      env.SNAPSHOT_NA_URL || "https://github.com/dr7125gon/hearthstone-ladder/releases/download/exchange-snapshot-us/latest.json"
    ],
    [
      "EU",
      env.SNAPSHOT_EU_URL || "https://github.com/dr7125gon/hearthstone-ladder/releases/download/exchange-snapshot-eu/latest.json"
    ]
  ];
  return Promise.all(
    feeds.map(async ([region, url]) => {
      try {
        return { region, snapshot: await getSnapshot(url) };
      } catch (e) {
        return { region, error: e.message };
      }
    })
  );
}

// src/replication.js
var sameSecret = (a, b) => {
  if (!a || !b || a.length !== b.length) return false;
  let z = 0;
  for (let i = 0; i < a.length; i++) z |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return z === 0;
};
function validateReplica(s, source) {
  if (!s || s.format !== 1 || s.source !== source || !Number.isSafeInteger(s.revision) || s.revision < 0 || typeof s.active !== "boolean" || !Number.isFinite(s.exportedAt)) throw Error("\u7121\u6548\u6216\u4F86\u6E90\u932F\u8AA4\u7684\u5099\u63F4\u8CC7\u6599");
  const root = s.ledger;
  if (!root || root.version !== 1 || !/^\d{4}-\d{2}$/.test(root.month) || !root.accounts || !root.users || !root.stocks || !Array.isArray(root.trades) || !Array.isArray(root.orders) || !Array.isArray(root.history)) throw Error("\u8CC7\u6599\u5EAB\u5E33\u672C\u683C\u5F0F\u932F\u8AA4");
  for (const a of Object.values(root.accounts)) if (typeof a.hash !== "string" || !Array.isArray(a.sessions)) throw Error("\u5E33\u865F\u8CC7\u6599\u4E0D\u5B8C\u6574");
  assertState(root);
  return s;
}
async function pullReplica(url, key, source, { allowFrozen = false, fetcher = fetch } = {}) {
  if (!url || !key) throw Error("\u672A\u8A2D\u5B9A\u540C\u6B65\u7DB2\u5740\u6216\u91D1\u9470");
  const u = new URL(url);
  if (u.protocol !== "https:" || u.username || u.password || u.hash) throw Error("\u540C\u6B65\u7DB2\u5740\u5FC5\u9808\u70BA HTTPS");
  const r = await fetcher(u, { headers: { "x-replication-key": key, "cache-control": "no-cache" }, redirect: "error", signal: AbortSignal.timeout(25e3) });
  if (!r.ok) throw Error("\u4F86\u6E90\u7AD9\u66AB\u6642\u7121\u6CD5\u532F\u51FA\uFF08HTTP " + r.status + "\uFF09");
  const snapshot = validateReplica(await r.json(), source);
  if (!snapshot.active && !allowFrozen) throw Error("\u4F86\u6E90\u7AD9\u5F85\u547D\uFF0C\u4E0D\u8986\u84CB\u672C\u5730\u5E33\u672C");
  return snapshot;
}

// src/engine/app/publicSnapshot.js
var pick = (o, keys) => Object.fromEntries(keys.filter((k) => Object.hasOwn(o, k)).map((k) => [k, o[k]]));
var publicUserFields = [
  "id",
  "name",
  "title",
  "hold",
  "lent",
  "basis",
  "short",
  "bankrupt",
  "bankruptcies",
  "lifetimeBankruptcies",
  "deliveryDefaults",
  "lifetimeDeliveryDefaults",
  "cash",
  "equity",
  "liquid",
  "debt",
  "score",
  "dailyPnl",
  "dailyBase",
  "dailyRealizedPnl",
  "unrealizedPnl",
  "longPnl",
  "shortPnl",
  "daily",
  "rescueFunding"
];
var publicFields = [
  "month",
  "cutoff",
  "test",
  "paused",
  "settled",
  "source",
  "error",
  "markets",
  "stocks",
  "candidates",
  "pool",
  "accounts",
  "ipos",
  "trades",
  "history",
  "now",
  "settlementCap",
  "convergence",
  "seasons",
  "settings"
];
function publicSnapshot(root, t) {
  const views = Object.fromEntries([root, ...Object.values(root.trailing || {})].map((s) => {
    const v = exchangeView(root, s.month, null, t);
    return [s.month, {
      ...pick(v, publicFields),
      users: v.users.map((a) => pick(a, publicUserFields)),
      u: null,
      orders: [],
      conditions: [],
      myTrades: [],
      achievements: v.achievements,
      activeTitle: null
    }];
  }));
  return { format: 1, generatedAt: t, views };
}

// backup/public-market.mjs
async function publishPublicMarket(env, snapshot, fetcher = fetch) {
  if (!snapshot || snapshot.format !== 1 || !Number.isFinite(snapshot.generatedAt) || !snapshot.views || typeof snapshot.views !== "object") return false;
  const url = env.SUPABASE_URL, key = env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return false;
  for (const v of Object.values(snapshot.views)) {
    if (v.u !== null || v.orders?.length || v.conditions?.length || v.myTrades?.length || !Array.isArray(v.users) || Object.values(v.accounts || {}).some((n) => typeof n !== "string"))
      throw Error("Refusing non-public exchange snapshot");
  }
  const r = await fetcher(url.replace(/\/$/, "") + "/storage/v1/object/exchange-public/market.json", {
    method: "POST",
    headers: { apikey: key, Authorization: "Bearer " + key, "Content-Type": "application/json", "x-upsert": "true", "cache-control": "60" },
    body: JSON.stringify(snapshot)
  });
  if (!r.ok) throw Error("Public snapshot upload failed: " + r.status);
  return true;
}

// backup/edge.mjs
var SNAPSHOT_URL = "https://dr7125gon.github.io/hearthstone-ladder/data/latest.json";
var SNAPSHOT_NA_URL = "https://github.com/dr7125gon/hearthstone-ladder/releases/download/exchange-snapshot-us/latest.json";
var SNAPSHOT_EU_URL = "https://github.com/dr7125gon/hearthstone-ladder/releases/download/exchange-snapshot-eu/latest.json";
var same = (a, b) => {
  if (!a || !b || a.length !== b.length) return false;
  let x = 0;
  for (let i = 0; i < a.length; i++) x |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return x === 0;
};
var json2 = (data, status = 200) => Response.json(data, { status, headers: { "cache-control": "no-store", "x-content-type-options": "nosniff" } });
function postgresRPC(url, key, fetcher = fetch) {
  if (!url || !key) throw Error("Supabase service configuration missing");
  return async (name, args = {}) => {
    const r = await fetcher(url.replace(/\/$/, "") + "/rest/v1/rpc/" + name, { method: "POST", headers: { apikey: key, Authorization: "Bearer " + key, "Content-Type": "application/json" }, body: JSON.stringify(args) });
    if (!r.ok) {
      console.error("Postgres RPC", name, r.status);
      throw Error("\u5099\u63F4\u8CC7\u6599\u5EAB\u66AB\u6642\u7121\u6CD5\u9023\u7DDA");
    }
    return r.json();
  };
}
function ledgerStore(rpc) {
  const load = () => rpc("backup_exchange_read");
  return {
    load,
    async read(fn) {
      const r = await load();
      if (!r?.ledger) throw Error("\u5099\u63F4\u5E33\u672C\u5C1A\u672A\u532F\u5165");
      return fn(migrateExchange(JSON.parse(r.ledger), Date.now()));
    },
    async transact(fn) {
      for (let attempt = 0; attempt < 5; attempt++) {
        const r = await load();
        if (!r?.enabled || !r.ledger) throw Error("\u5099\u63F4\u7AD9\u76EE\u524D\u5F85\u547D\uFF0C\u7981\u6B62\u4EA4\u6613");
        const state2 = migrateExchange(JSON.parse(r.ledger), Date.now()), result = fn(state2);
        assertState(state2);
        const next = JSON.stringify(state2);
        if (next === r.ledger) return result;
        if (await rpc("backup_exchange_cas", { expected_revision: r.revision, new_ledger: next })) return result;
        await new Promise((resolve) => setTimeout(resolve, 20 + Math.random() * 80));
      }
      throw Error("\u4EA4\u6613\u6240\u5FD9\u788C\uFF0C\u8ACB\u91CD\u65B0\u78BA\u8A8D\u59D4\u8A17\u72C0\u614B\u5F8C\u518D\u8A66");
    }
  };
}
function createBackupHandler(env, rpc, feeds = getRegionalSnapshots, fetcher = fetch) {
  const store = ledgerStore(rpc);
  const origin = env.BACKUP_ALLOWED_ORIGIN || "https://dr7125gon.github.io";
  const adminKey = env.BACKUP_ADMIN_KEY;
  const feedEnv = { SNAPSHOT_URL, SNAPSHOT_NA_URL, SNAPSHOT_EU_URL, ADMIN_KEY: adminKey };
  const decorate = (res, requestOrigin) => {
    const h = new Headers(res.headers);
    h.set("Vary", "Origin");
    h.set("Cache-Control", "no-store");
    if (requestOrigin === origin) {
      h.set("Access-Control-Allow-Origin", origin);
      h.set("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
      h.set("Access-Control-Allow-Headers", "Content-Type, X-Exchange-Session, X-Admin-Key");
      h.set("Access-Control-Max-Age", "600");
    }
    return new Response(res.body, { status: res.status, headers: h });
  };
  const coreReq = (path, method, body2, req) => {
    const h = new Headers({ "content-type": "application/json" });
    const token = req?.headers.get("x-exchange-session");
    if (token && /^[a-f0-9]{64}$/.test(token)) h.set("cookie", "session=" + token);
    const key = req?.headers.get("x-admin-key");
    if (key) h.set("x-admin-key", key);
    return new Request("https://backup.internal" + path, { method, headers: h, ...body2 === void 0 ? {} : { body: typeof body2 === "string" ? body2 : JSON.stringify(body2) } });
  };
  const replicate = async (allowFrozen = false) => {
    const row = await store.load();
    if (row.enabled || row.mode === "isolated") return json2({ error: "\u4EA4\u6613\u4E2D\u6216\u7368\u7ACB\u8CFD\u5B63\u4E0D\u53EF\u8986\u84CB" }, 409);
    const remote = await pullReplica(env.REPLICATION_PEER_URL, env.REPLICATION_KEY, "cloudflare", { allowFrozen, fetcher });
    if (remote.revision <= (row.sourceRevision ?? -1)) return json2({ ok: true, unchanged: true, lastSync: row.lastSyncAt });
    const ok = await rpc("backup_exchange_replicate", { expected_revision: row.revision, new_ledger: JSON.stringify(remote.ledger), remote_revision: remote.revision, exported_at: new Date(remote.exportedAt).toISOString() });
    if (ok && remote.active) {
      try {
        const latest = await store.load();
        if (!latest.enabled && latest.sourceRevision === remote.revision)
          await publishPublicMarket(env, remote.publicSnapshot || publicSnapshot(remote.ledger, remote.exportedAt), fetcher);
      } catch (e) {
        console.error("Public market snapshot:", e.message);
      }
    }
    return json2({ ok, sourceRevision: remote.revision }, ok ? 200 : 409);
  };
  const sync = async (req, force) => {
    const now = Date.now(), row = await store.load();
    const minute = new Date(now).getUTCMinutes();
    if (!row?.enabled) {
      if ((force || minute % 5 === 2) && env.REPLICATION_PEER_URL && env.REPLICATION_KEY && row?.mode !== "isolated") return replicate();
      return json2({ ok: true, standby: true });
    }
    const data = { feeds: force || minute % 5 === 1 ? await feeds(feedEnv) : [] };
    return handle(coreReq("/internal/sync", "POST", data, req), feedEnv, store, { internal: true, now });
  };
  async function route2(req) {
    const url = new URL(req.url);
    const path = url.pathname.replace(/^.*\/functions\/v1\/hearthstone-backup(?=\/|$)/, "").replace(/^\/hearthstone-backup(?=\/|$)/, "");
    const requestOrigin = req.headers.get("origin");
    if (requestOrigin && requestOrigin !== origin) return json2({ error: "\u7981\u6B62\u8DE8\u7AD9\u8ACB\u6C42" }, 403);
    if (req.method === "OPTIONS") return new Response(null, { status: 204 });
    const admin3 = same(req.headers.get("x-admin-key"), adminKey);
    if (path === "/health" && req.method === "GET") {
      const r = await store.load();
      return json2({ ok: true, enabled: !!r?.enabled, mode: r?.mode || "standby", hasLedger: !!r?.ledger, updatedAt: r?.updatedAt || null, lastSync: r?.lastSyncAt || null, sourceRevision: r?.sourceRevision ?? null, configured: !!(env.REPLICATION_KEY && env.REPLICATION_PEER_URL) });
    }
    if (path === "/replication/export" && req.method === "GET") {
      if (!sameSecret(req.headers.get("x-replication-key"), env.REPLICATION_KEY)) return json2({ error: "Unauthorized" }, 403);
      const row2 = await store.load();
      if (!row2.ledger || row2.mode === "isolated") return json2({ error: "\u6C92\u6709\u53EF\u79FB\u8F49\u7684\u5E33\u672C" }, 404);
      return json2({ format: 1, source: "supabase", revision: row2.revision, active: row2.enabled, exportedAt: Date.now(), ledger: JSON.parse(row2.ledger) });
    }
    if (path === "/internal/tick" && req.method === "POST") {
      if (!same(req.headers.get("x-backup-cron-key"), env.BACKUP_CRON_KEY)) return json2({ error: "Unauthorized" }, 403);
      return sync(req, false);
    }
    if (path.startsWith("/control/")) {
      if (!admin3) return json2({ error: "\u9700\u8981\u7BA1\u7406\u54E1\u6388\u6B0A" }, 403);
      const row2 = await store.load();
      if (path === "/control/export" && req.method === "GET") {
        if (!row2.ledger) return json2({ error: "\u6C92\u6709\u5E33\u672C" }, 404);
        return json2({ mode: row2.mode, revision: row2.revision, enabled: row2.enabled, ledger: JSON.parse(row2.ledger) });
      }
      if (req.method !== "POST") return json2({ error: "Method not allowed" }, 405);
      const d = await req.json();
      if (path === "/control/pull") return replicate(d.confirm === "\u4F86\u6E90\u5DF2\u51CD\u7D50");
      if (path === "/control/seed") {
        if (row2.ledger || row2.enabled) return json2({ error: "\u5DF2\u6709\u5E33\u672C\uFF0C\u4E0D\u5141\u8A31\u8986\u84CB" }, 409);
        let state2;
        if (d.mode === "migrated") {
          if (d.confirm !== "\u539F\u7AD9\u5DF2\u505C\u6B62\u4EA4\u6613") return json2({ error: "\u8ACB\u5148\u78BA\u8A8D\u539F\u4EA4\u6613\u6240\u5DF2\u505C\u7528\uFF0C\u4EE5\u514D\u96D9\u91CD\u5E33\u672C" }, 400);
          state2 = d.ledger;
          if (!state2 || state2.version !== 1 || !/^\d{4}-\d{2}$/.test(state2.month) || !state2.accounts || !state2.users || !state2.stocks || !Array.isArray(state2.trades) || !Array.isArray(state2.orders) || !Array.isArray(state2.history)) return json2({ error: "\u7121\u6548\u5E33\u672C" }, 400);
          for (const a of Object.values(state2.accounts)) {
            if (typeof a.hash !== "string") return json2({ error: "\u5E33\u865F\u8CC7\u6599\u4E0D\u5B8C\u6574" }, 400);
            a.sessions = [];
          }
        } else if (d.mode === "isolated" && d.confirm === "\u7368\u7ACB\u8CFD\u5B63\u4E0D\u5408\u4F75") {
          state2 = fresh();
          prepareExchange(state2, Date.now());
        } else return json2({ error: "\u8ACB\u6307\u5B9A\u79FB\u8F49\u6216\u7368\u7ACB\u8CFD\u5B63" }, 400);
        assertState(state2);
        const ok = await rpc("backup_exchange_seed", { expected_revision: row2.revision, new_ledger: JSON.stringify(state2), new_mode: d.mode });
        return json2({ ok, enabled: false }, ok ? 200 : 409);
      }
      if (path === "/control/enable") {
        if (!row2.ledger) return json2({ error: "\u5C1A\u672A\u532F\u5165\u5E33\u672C" }, 409);
        if (typeof d.enabled !== "boolean") return json2({ error: "\u7121\u6548\u5207\u63DB" }, 400);
        if (d.enabled && row2.mode === "migrated" && d.confirm !== "\u539F\u7AD9\u5DF2\u505C\u6B62\u4EA4\u6613") return json2({ error: "\u9700\u518D\u6B21\u78BA\u8A8D\u539F\u7AD9\u505C\u7528" }, 400);
        if (d.enabled && row2.mode === "migrated" && env.REPLICATION_PEER_URL) {
          const statusURL = new URL(env.REPLICATION_PEER_URL);
          statusURL.pathname = statusURL.pathname.replace(/\/export$/, "/status");
          try {
            const response = await fetcher(statusURL, { signal: AbortSignal.timeout(5e3), redirect: "error" });
            if (!response.ok) throw Error("\u4F86\u6E90\u72C0\u614B\u7121\u6CD5\u78BA\u8A8D");
            const status = await response.json();
            if (status.role !== "standby") return json2({ error: "\u539F\u4EA4\u6613\u6240\u4ECD\u958B\u653E\uFF0C\u5148\u8A2D\u5B9A REPLICATION_ROLE=standby" }, 409);
          } catch (e) {
            if (d.emergencyConfirm !== "\u6211\u5DF2\u5728\u5916\u90E8\u505C\u7528\u539F\u7AD9\u4E14\u63A5\u53D7\u6700\u5F8C\u5099\u4EFD\u5F8C\u8CC7\u6599\u53EF\u80FD\u907A\u5931") return json2({ error: "\u539F\u7AD9\u72C0\u614B\u7121\u6CD5\u78BA\u8A8D\uFF0C\u9700\u5148\u505C\u7528\u539F\u7AD9\u4E26\u5B8C\u6210\u7DCA\u6025\u78BA\u8A8D" }, 409);
          }
        }
        const ok = await rpc("backup_exchange_enable", { expected_revision: row2.revision, new_enabled: d.enabled });
        return json2({ ok, enabled: d.enabled }, ok ? 200 : 409);
      }
      return json2({ error: "\u627E\u4E0D\u5230\u7BA1\u7406\u529F\u80FD" }, 404);
    }
    if (!path.startsWith("/api/")) return json2({ error: "Not found" }, 404);
    if (req.method !== "GET" && req.method !== "POST") return json2({ error: "Method not allowed" }, 405);
    if (req.method === "POST" && !requestOrigin && !admin3) return json2({ error: "\u50C5\u63A5\u53D7\u5099\u63F4\u7DB2\u9801\u8ACB\u6C42" }, 403);
    const row = await store.load();
    if (!row.ledger) return json2({ error: "\u5099\u63F4\u7AD9\u5DF2\u5EFA\u7ACB\uFF0C\u5C1A\u672A\u532F\u5165\u5E33\u672C" }, 503);
    if (req.method === "POST" && !row.enabled) return json2({ error: "\u5099\u63F4\u7AD9\u76EE\u524D\u5F85\u547D\uFF0C\u7981\u6B62\u4EA4\u6613" }, 503);
    if (path === "/api/admin/sync" && req.method === "POST") {
      if (!admin3) return json2({ error: "\u9700\u8981\u7BA1\u7406\u54E1\u6388\u6B0A" }, 403);
      return sync(req, true);
    }
    let body2;
    if (req.method === "POST") {
      body2 = await req.text();
      if (new TextEncoder().encode(body2).length > 1e5) return json2({ error: "\u8ACB\u6C42\u904E\u5927" }, 413);
    }
    const result = await handle(coreReq(path + url.search, req.method, body2, req), feedEnv, store);
    const payload = await result.json();
    const session = result.headers.get("set-cookie")?.match(/^session=([a-f0-9]{64})/)?.[1];
    if (session) payload.backupSession = session;
    if (path === "/api/state" && result.ok) {
      payload.backupMode = row.mode;
      payload.backupEnabled = row.enabled;
      payload.backupLastSync = row.lastSyncAt || null;
      if (!row.enabled) payload.paused = true;
    }
    return json2(payload, result.status);
  }
  return async (req) => {
    try {
      return decorate(await route2(req), req.headers.get("origin"));
    } catch (e) {
      console.error("Backup error", e?.message);
      return decorate(json2({ error: "\u5099\u63F4\u4EA4\u6613\u6240\uFF1A" + (e?.message || "\u670D\u52D9\u7570\u5E38") }, 503), req.headers.get("origin"));
    }
  };
}
if (typeof Deno !== "undefined") {
  const env = Deno.env.toObject();
  Deno.serve(createBackupHandler(env, postgresRPC(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY)));
}
export {
  createBackupHandler,
  ledgerStore,
  postgresRPC
};
