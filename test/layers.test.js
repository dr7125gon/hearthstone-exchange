import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import * as E from '../src/engine/index.js';

const t = Date.parse('2026-11-10T12:00:00+08:00');

test('engine dependencies point downwards and contain no cycles or facade imports', () => {
  const root = new URL('../src/engine/', import.meta.url);
  const layers = ['core', 'state', 'market', 'features', 'season', 'app'];
  const visited = new Set(),
    pending = new Set();
  function visit(url) {
    assert.ok(url.href.startsWith(root.href), url.href);
    const name = url.href.slice(root.href.length);
    const layer = layers.indexOf(name.split('/')[0]);
    assert.ok(layer >= 0, name);
    assert.ok(!pending.has(name), 'cycle through ' + name);
    if (visited.has(name)) return layer;
    pending.add(name);
    const code = readFileSync(url, 'utf8');
    for (const [, spec] of code.matchAll(/(?:\bfrom\s*|\bimport\s*(?:\(\s*)?)['"]([^'"]+)['"]/g)) {
      if (spec.startsWith('.'))
        assert.ok(visit(new URL(spec, url)) <= layer, name + ' imports ' + spec);
    }
    pending.delete(name);
    visited.add(name);
    return layer;
  }
  for (const layer of layers)
    for (const file of readdirSync(new URL(layer + '/', root))) {
      if (file.endsWith('.js')) visit(new URL(layer + '/' + file, root));
    }
});

test('transfers reject invalid debits atomically and only mint changes supply', () => {
  const s = E.fresh(t),
    u = E.addAccount(s, 'alice', 'h', t);
  const before = structuredClone(s);
  for (const n of [-1, 0.1, NaN, Infinity, E.MILLION + 1])
    assert.throws(() => E.transfer(s, u, 'bank', n));
  assert.throws(() => E.transfer(s, u, { position: s, field: 'issued' }, 1));
  assert.deepEqual(s, before);
  E.transfer(s, u, 'bank', 20);
  assert.equal(s.issued, before.issued);
  E.mint(s, 'pool', -10);
  assert.equal(s.issued, before.issued - 10);
  E.assertState(s);
});

test('loading a legacy root and trailing ledger initializes once without duplicate issuance', () => {
  const root = E.fresh(t),
    old = E.fresh(t - 31 * 24 * E.HOUR);
  root.trailing = { [old.month]: old };
  for (const s of [old, root]) {
    E.addAccount(s, 'alice', 'h', s === old ? t - 31 * 24 * E.HOUR : t);
    delete s.bankVersion;
    s.issued -= s.bank;
    delete s.bank;
    delete s.achievementNames;
    delete s.achievementCursor;
    delete s.pnlVersion;
  }
  E.migrateExchange(root, t);
  for (const s of [old, root]) {
    assert.equal(s.bank, E.MILLION);
    assert.deepEqual(s.achievementNames, []);
    assert.equal(s.achievementCursor, 0);
    assert.equal(s.pnlVersion, 1);
  }
  const once = structuredClone(root);
  E.migrateExchange(root, t + E.HOUR);
  assert.deepEqual(root, once);
  E.assertState(root);
});

test('snapshot returns pending IDs and delist returns P&L without writing titles', () => {
  const s = E.fresh(t),
    a = E.addAccount(s, 'alice', 'h', t),
    b = E.addAccount(s, 'bobby', 'h', t);
  const snap = (end, names) => E.applySnapshot(s, { end, season: 1, names }, end);
  assert.deepEqual(snap(t, ['P0']), []);
  E.propose(s, a, 'P0', t);
  const ipo = E.propose(s, b, 'P0', t);
  E.bid(s, a, { id: ipo.id, q: 1, price: 200 }, t);
  snap(ipo.end, ['P0']);
  E.tick(s, ipo.end);
  const accounts = structuredClone(s.accounts);
  let pending;
  for (let i = 1; i <= 12; i++) pending = snap(ipo.end + i * E.STEP, ['P1']);
  assert.deepEqual(pending, [ipo.k]);
  const x = s.stocks[ipo.k];
  assert.equal(x.status, 'live');
  assert.deepEqual(E.delist(s, x, ipo.end + E.HOUR), [
    { u: a, name: 'P0', kind: 'fan', amount: -ipo.price },
  ]);
  assert.deepEqual(s.accounts, accounts);
  E.assertState(s);
});

test('closing records an unsynced sale peak before taking loss on remaining shares', () => {
  const s = E.fresh(t),
    a = E.addAccount(s, 'alice', 'h', t),
    b = E.addAccount(s, 'bobby', 'h', t);
  const snap = (end) => E.importSnapshot(s, { end, season: 1, names: ['P0'] }, end);
  snap(t);
  E.propose(s, a, 'P0', t);
  const ipo = E.propose(s, b, 'P0', t);
  E.bid(s, a, { id: ipo.id, q: 200, price: 200 }, t);
  snap(ipo.end);
  E.tick(s, ipo.end);
  E.admin(s, { action: 'pool', amount: -s.pool }, ipo.end);
  s.orders = [];
  E.order(
    s,
    a,
    { k: ipo.k, side: 'sell', type: 'limit', q: 100, price: ipo.price + 1000 },
    ipo.end,
  );
  E.order(s, b, { k: ipo.k, side: 'buy', type: 'market', q: 100 }, ipo.end);
  const close = E.seasonEnd(s);
  snap(close - E.STEP);
  E.closeSeason(s, close);
  const title = s.accounts[a].achievementBook.stocks['fan:P0'];
  assert.equal(title.earnedAt, ipo.end);
  assert.equal(title.best, 100000);
  assert.equal(title.net, 100000 - 100 * ipo.price);
  E.assertState(s);
});
