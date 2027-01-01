import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import * as E from '../src/engine.js';

// Hash the historical economic ledger, excluding the new migration marker and empty delivery-default counters.
function digest(s) {
  E.assertState(s);
  assert.equal(s.borrowCapVersion,1);
  const json = JSON.stringify(s, (key, v) => ['borrowCapVersion','riskPriceVersion','riskTradePrice'].includes(key)||(key==='deliveryDefaults'&&v===0)?undefined:
    v && typeof v === 'object' && !Array.isArray(v)
      ? Object.fromEntries(
          Object.entries(v).filter(([k]) => k!=='borrowCapVersion').sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
        )
      : v,
  );
  return createHash('sha256').update(json).digest('hex');
}

test('staggered exchange matches pre-split ledger at each trading milestone', () => {
  let t = Date.parse('2026-11-10T12:00:00+08:00');
  const s = E.fresh(t);
  E.prepareExchange(s, t);
  const a = E.addAccount(s, 'alice', 'h', t),
    b = E.addAccount(s, 'bobby', 'h', t);
  const names = Array.from({ length: 100 }, (_, i) => 'P' + i);
  const snap = (list = names) =>
    E.applySnapshot(
      s,
      { end: t, season: 1, region: 'AP', names: list, previous: null },
      t,
    );
  snap();
  E.propose(s, a, 'P0', t);
  const ipo = E.propose(s, b, 'P0', t),
    k = ipo.k;
  E.bid(s, a, { id: ipo.id, q: 3000, price: 200 }, t);
  t += 2 * E.HOUR;
  snap();
  E.tick(s, t);
  const checkpoints = { listed: digest(s) };
  E.order(s, a, { k, side: 'sell', type: 'limit', q: 20, price: 99999 }, t);
  const ask = s.orders.find((o) => o.u === a);
  E.amendOrder(
    s,
    a,
    { id: ask.id, oldQ: 20, oldPrice: 99999, q: 10, price: 99998 },
    t,
  );
  assert.equal(E.short(s, b, { k, q: 10 }, t), 10);
  assert.equal(E.cover(s, b, k, 5, t), 5);
  assert.equal(E.financeBuy(s, b, { k, q: 20, type: 'market' }, t), 20);
  E.order(s, b, { k, side: 'sell', type: 'market', q: 3 }, t);
  checkpoints.traded = digest(s);
  const absent = names.slice(1).concat('replacement');
  for (let i = 1; i <= 12; i++) {
    t += E.STEP;
    snap(absent);
    E.bankRisk(s, t);
    if (i === 1) {
      assert.ok(s.users[b].marginCall);
      checkpoints.margin = digest(s);
    }
  }
  assert.equal(s.stocks[k].status, 'delisted');
  checkpoints.delisted = digest(s);
  t = E.cutoff(s.month) - E.STEP;
  snap(absent);
  E.tick(s, E.seasonEnd(s));
  assert.ok(s.settled);
  checkpoints.settled = digest(s);
  assert.deepEqual(checkpoints, {
    listed: 'd87a81a2ef4210bcb4e11c7dfe7d76ea83e5c0db0b2f5130cf599380ac8cb329',
    traded: '243b51c17f32dc2e6d1c3f4c10f265ff8295bf71654f1341f4d706d906b1b00c',
    margin: '14177894c29705e39ad5af4ea0a1330fc457d452b50b844f876317ce506c9338',
    delisted:
      '830009676221b2f480288f3b6dd71e303d5287a45dd823a832288dcebe206f01',
    settled: '5ba01aa200d49e99310f8adf8984113a97630aaf442ee4ace3dc1236b4d2d1ce',
  });
});
