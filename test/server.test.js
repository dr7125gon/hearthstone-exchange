import test from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../src/engine.js';
import { trades } from '../src/server/queries.js';
import { applyFeeds } from '../src/server/sync.js';

test('queries paginate current and archived trades newest-first without mutating history', () => {
  const root = E.fresh();
  root.trades = Array.from({ length: 305 }, (_, id) => ({
    id,
    k: String(id % 2),
    buyer: 'a',
    seller: 'b',
    buyOrder: 'private',
  }));
  root.history.push({ month: '2026-01', tradeLog: root.trades, stockNames: { 1: 'old' } });
  const before = structuredClone(root);
  for (const params of [
    '',
    'offset=8',
    'offset=300',
    'offset=600',
    'player=b&stock=1&offset=7&month=2026-01',
    'stock=1&player=nobody',
  ]) {
    const query = new URLSearchParams(params);
    const expected = root.trades
      .filter(
        (v) =>
          (!query.has('stock') || v.k === query.get('stock')) &&
          (!query.has('player') || [v.buyer, v.seller].includes(query.get('player'))),
      )
      .reverse();
    const offset = Number(query.get('offset'));
    const result = trades({ root, query });
    assert.equal(result.total, expected.length);
    assert.deepEqual(result.trades, expected.slice(offset, offset + 100).map(E.publicTrade));
    if (query.has('month')) assert.equal(result.names[1], 'old');
  }
  assert.deepEqual(root, before);
});

test('regional guard survives test history purge while other regions keep syncing', () => {
  const at = E.TEST_PURGE_AT;
  const root = E.fresh(at);
  root.history.push({
    month: E.TEST_MONTH,
    sources: { AP: { season: 158 }, EU: { season: 157 } },
    results: [],
  });
  E.advanceExchange(root, at);
  assert.equal(root.history.length, 0);
  const feed = (region, season, end) => ({
    region,
    snapshot: {
      format: 1,
      mode: 'standard',
      region,
      season,
      names: ['P0'],
      snapshots: [
        {
          end: new Date(end).toISOString(),
          ranks: [0],
          total: 1,
          consistency: 'boundary_checked_not_atomic',
        },
      ],
    },
  });
  applyFeeds(root, [feed('AP', 158, at), feed('EU', 158, at), { region: 'NA', snapshot: {} }], at);
  assert.equal(root.source, null);
  assert.match(root.sourceError, /等待官方新賽季/);
  assert.equal(E.regionSource(root, 'EU').season, 158);
  assert.match(root.regional.NA.sourceError, /快照/);
  applyFeeds(root, [feed('AP', 159, at + E.STEP)], at + E.STEP);
  assert.equal(root.source.season, 159);
});
