import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../src/engine.js';
import * as B from '../src/engine/state/orderbook.js';
import { marketStats, expected } from '../src/engine/market/pricing.js';
import { idle } from '../src/services/feedSync.js';
import { readFileSync } from 'node:fs';
const t = Date.parse('2026-11-10T12:00:00+08:00');

test('failed replacement bid preserves the original price and priority without a store', () => {
  const s = E.fresh(t);
  E.prepareExchange(s, t);
  const a = E.addAccount(s, 'alice', 'h', t),
    b = E.addAccount(s, 'bobby', 'h', t);
  E.applySnapshot(
    s,
    {
      end: t,
      season: 1,
      region: 'AP',
      names: Array.from({ length: 100 }, (_, i) => 'P' + i),
      previous: null,
    },
    t,
  );
  E.propose(s, a, 'P0', t);
  const { id } = E.propose(s, b, 'P0', t);
  E.bid(s, a, { id, q: 3000, price: 200 }, t);
  const before = structuredClone(s);
  assert.throws(() => E.bid(s, a, { id, q: 5000, price: 100000 }, t), /可用資金不足/);
  assert.deepEqual(s, before);
});
test('batched prices match scalar and hypothetical rank calculations', () => {
  const s = E.fresh(t),
    u = E.addAccount(s, 'alice', 'h', t);
  for (const [i, flags] of [
    {},
    { absent: true },
    { ambiguous: true },
    { status: 'ipo' },
    { status: 'delisted' },
    {},
  ].entries()) {
    const id = 's' + i;
    s.stocks[id] = { id, status: 'live', rank: i * 20 + 1, ...flags };
    s.users[u].hold[id] = 2000 + i;
  }
  const stats = marketStats(s);
  for (const k of Object.keys(s.stocks))
    for (const r of [null, 1, 51]) assert.equal(expected(s, k, r, stats), expected(s, k, r));
});
test('indexed books preserve time priority, cash and stock locks including IPO and cover', () => {
  const s = E.fresh(t),
    u = E.addAccount(s, 'alice', 'h', t),
    k = 'x';
  s.orders = [
    { id: '9', side: 'buy' },
    { id: '2', side: 'buy' },
    { id: '3', side: 'sell' },
    { id: '4', side: 'sell', kind: 'short' },
    { id: '6', side: 'buy', kind: 'cover', c: 1, p: 1 },
    { id: '8', side: 'sell', q: 0 },
  ].map((o) => ({ u, k, q: 2, price: 10, ...o }));
  s.ipos = [{ status: 'open', bids: [{ u, q: 5, price: 7 }] }];
  const i = B.orderIndex(s);
  for (const side of ['buy', 'sell']) assert.deepEqual(i.book(k, side), B.book(s, k, side));
  assert.equal(i.available(u), B.available(s, u));
  assert.equal(i.lockedShares(u, k), B.lockedShares(s, u, k));
  assert.equal(i.borrowReserved(k), B.borrowReserved(s, k));
});
test('inactive symbols allow idle cron only while there is no pending work', () => {
  const s = E.fresh(t);
  E.advanceExchange(s, t);
  s.stocks.x = { status: 'delisted' };
  assert.equal(idle(s, t), true);
  s.conditions.push({ status: 'waiting' });
  assert.equal(idle(s, t), false);
  s.conditions = [];
  s.stocks.x.status = 'live';
  assert.equal(idle(s, t), false);
});
test('browser imports resolve without cycles or external packages', () => {
  const visited = new Set(),
    stack = new Set();
  function walk(url) {
    assert.ok(!stack.has(url.href), url.href);
    if (visited.has(url.href)) return;
    stack.add(url.href);
    const source = readFileSync(url, 'utf8');
    for (const [, spec] of source.matchAll(/\bimport\s+(?:[^'";]+?\s+from\s+)?['"]([^'"]+)['"]/g)) {
      assert.match(spec, /^\.\.?\//);
      walk(new URL(spec, url));
    }
    stack.delete(url.href);
    visited.add(url.href);
  }
  walk(new URL('../public/app.js', import.meta.url));
  assert.ok(visited.has(new URL('../public/render.js', import.meta.url).href));
});

test('maker batches match individual routes across partial fills, repayments and resting quotes', () => {
  const s = E.fresh(t),
    u = E.addAccount(s, 'alice', 'h', t),
    k = 'x';
  s.stocks[k] = { id: k, status: 'live', inventory: 90, supply: 100, loaned: 0, volume: 0 };
  s.users[u].hold[k] = 10;
  s.users[u].basis[k] = 10;
  s.users[u].financeLoans[k] = { ...E.newLoan(t), principal: 30, shares: 10 };
  E.transfer(s, 'bank', u, 30);
  s.orders.push({ id: E.id(s), u, k, side: 'sell', price: 20, q: 10, t });
  const base = structuredClone(s),
    batch = E.makerBatch(s, t);
  for (const [side, price, q] of [
    ['buy', 18, 5],
    ['buy', 20, 1],
    ['buy', 21, 12],
    ['sell', 24, 5],
    ['sell', 25, 4],
  ]) {
    const o = { u: 'mm', k, side, price, q, t };
    batch.submit({ ...o, id: E.id(s) });
    E.route(base, { ...o, id: E.id(base) }, t);
    assert.deepEqual(s, base);
    assert.equal(batch.budget(), E.available(s, 'mm'));
    assert.equal(batch.inventory(s.stocks[k]), s.stocks[k].inventory - E.lockedShares(s, 'mm', k));
    E.assertState(s);
  }
});
test('unknown month names never resolve inherited properties as ledgers', () => {
  const s = E.fresh(t);
  E.prepareExchange(s, t);
  for (const name of ['constructor', 'toString', 'unknown'])
    assert.equal(E.ledgerFor(s, name), undefined);
});
test('clock observes a cash change even within the current daily sample interval', () => {
  const s = E.fresh(t),
    u = E.addAccount(s, 'alice', 'h', t);
  E.advanceExchange(s, t);
  assert.ok(idle(s, t));
  E.transfer(s, 'mm', u, 10);
  assert.equal(idle(s, t), false);
});
