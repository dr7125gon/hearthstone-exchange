import test from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../src/engine.js';
import { handle } from '../src/api.js';

const now = Date.parse('2026-11-10T12:00:00+08:00');
function fixture(time = now) {
  const store = {
    state: E.fresh(time),
    read(fn) {
      return fn(structuredClone(this.state));
    },
    transact(fn) {
      const draft = structuredClone(this.state);
      const result = fn(draft);
      assert.equal(typeof result?.then, 'undefined', 'transaction callback must stay synchronous');
      E.assertState(draft);
      this.state = draft;
      return result;
    },
  };
  async function send(path, body, options = {}) {
    const { cookie = '', headers = {}, at = time, internal = false } = options;
    const response = await handle(
      new Request('https://test.invalid' + path, {
        method: body === undefined ? 'GET' : 'POST',
        headers: { cookie, ...headers },
        body: JSON.stringify(body),
      }),
      { ADMIN_KEY: 'secret' },
      store,
      { now: at, internal },
    );
    return {
      status: response.status,
      data: await response.json(),
      cookie: response.headers.get('set-cookie')?.split(';')[0],
    };
  }
  return { store, send };
}
function snapshot(end, season = 1, region = 'AP') {
  return {
    format: 1,
    region,
    mode: 'standard',
    sample: false,
    season,
    names: ['P0'],
    snapshots: [
      {
        end: new Date(end).toISOString(),
        total: 1,
        ranks: [0],
        consistency: 'boundary_checked_not_atomic',
      },
    ],
  };
}
test('register, logout, authenticate, sync, bid rollback, trade and query through HTTP', async () => {
  const { store, send } = fixture();
  const a = await send('/api/register', { name: 'alice' });
  const b = await send('/api/register', { name: 'bobby' });
  assert.equal(a.status, 200);
  assert.match(a.cookie, /^session=[a-f0-9]+$/);
  assert.equal((await send('/api/logout', {}, { cookie: a.cookie })).cookie, 'session=');
  assert.equal((await send('/api/state', undefined, { cookie: a.cookie })).data.u, null);
  const { cookie } = await send('/api/login', {
    name: 'alice',
    code: a.data.code,
  });
  assert.ok(cookie);
  const sync = (at) => send('/internal/sync', { snapshot: snapshot(at) }, { at, internal: true });
  assert.equal((await sync(now)).status, 200);
  for (const token of [cookie, b.cookie])
    assert.equal((await send('/api/propose', { name: 'P0' }, { cookie: token })).status, 200);
  const { id, k, end } = store.state.ipos[0];
  assert.equal((await send('/api/bid', { id, q: 10, price: 200 }, { cookie })).status, 200);
  const before = structuredClone(store.state);
  assert.equal((await send('/api/bid', { id, q: 5000, price: 500 }, { cookie })).status, 400);
  assert.deepEqual(store.state, before);
  await sync(end);
  const buy = await send(
    '/api/order',
    { k, side: 'buy', type: 'market', q: 2 },
    { cookie: b.cookie, at: end },
  );
  assert.deepEqual(buy.data, {
    ok: true,
    filled: 2,
    remaining: 0,
    cancelled: 0,
  });
  const log = await send('/api/trades?stock=' + k + '&player=' + b.data.u, undefined, { at: end });
  assert.equal(log.data.total, 1);
  assert.equal(log.data.trades[0].q, 2);
  assert.equal(log.data.trades[0].buyOrder, undefined);
  const admin = { headers: { 'x-admin-key': 'secret' }, at: end };
  assert.ok((await send('/api/admin/audit', undefined, admin)).data.audit.length);
  assert.ok((await send('/api/admin/reset', { u: a.data.u }, admin)).data.code);
  assert.equal((await send('/api/state', undefined, { cookie, at: end })).data.u, null);
});

test('login, logout and unauthorized commands never advance the market', async () => {
  const { store, send } = fixture();
  const a = await send('/api/register', { name: 'alice' });
  const at = E.cutoff(store.state.month) + 1000;
  const { cookie } = await send('/api/login', { name: 'alice', code: a.data.code }, { at });
  assert.ok(cookie);
  assert.equal((await send('/api/logout', {}, { cookie, at })).status, 200);
  assert.equal(store.state.month, E.month(now));
  // Inspect even a discarded draft to verify authorization happens before tick.
  let draft;
  store.transact = (fn) => {
    draft = structuredClone(store.state);
    return fn(draft);
  };
  assert.equal((await send('/api/order', {}, { cookie, at })).data.error, '請先登入');
  assert.deepEqual(draft, store.state);
});

test('a previous-season tab equips the title on the current account', async () => {
  const { store, send } = fixture();
  const {
    cookie,
    data: { u },
  } = await send('/api/register', { name: 'alice' });
  store.state.accounts[u].achievementBook = { peak: 2000000, stocks: {} };
  const season = store.state.month,
    at = E.cutoff(season) + 1000;
  const r = await send('/api/title', { season, title: 'wealth:2000000' }, { cookie, at });
  assert.equal(r.status, 200);
  assert.equal(store.state.accounts[u].activeTitle, 'wealth:2000000');
  assert.notEqual(store.state.trailing[season].accounts[u].activeTitle, 'wealth:2000000');
});

test('method, origin, size and privileged route checks run before store access', async () => {
  const { store, send } = fixture();
  store.transact = () => assert.fail('unexpected transaction');
  assert.equal((await send('/api/order')).status, 405);
  assert.equal((await send('/api/order', {})).data.error, '請先登入');
  assert.equal(
    (await send('/api/login', {}, { headers: { origin: 'https://other.invalid' } })).status,
    400,
  );
  assert.equal((await send('/api/login', { name: '字'.repeat(34000) })).status, 400);
  assert.equal((await send('/api/admin/action', { action: 'quote' })).status, 400);
  assert.equal((await send('/internal/sync', {})).status, 400);
  assert.equal((await send('/api/missing', {})).status, 404);
});

test('unexpected failure during snapshot mutation rolls back the batch and logs a 500', async (t) => {
  const { store, send } = fixture();
  store.state.sameNameTracks = [null];
  const before = structuredClone(store.state);
  const log = t.mock.method(console, 'error', () => {});
  const result = await send(
    '/internal/sync',
    {
      feeds: [
        { region: 'EU', snapshot: snapshot(now, 1, 'EU') },
        { region: 'AP', snapshot: snapshot(now) },
      ],
    },
    { internal: true },
  );
  assert.equal(result.status, 500);
  assert.equal(log.mock.callCount(), 1);
  assert.deepEqual(store.state, before);
  assert.doesNotMatch(result.data.error, /null|TypeError/);
});

test('store invariants are logged and never exposed as user input errors', async (t) => {
  const { store, send } = fixture();
  store.state.issued++;
  const log = t.mock.method(console, 'error', () => {});
  const result = await send('/api/register', { name: 'alice' });
  assert.equal(result.status, 500);
  assert.match(log.mock.calls[0].arguments.at(-1).message, /資金帳本不平衡/);
  assert.doesNotMatch(result.data.error, /帳本/);
  assert.equal(result.cookie, undefined);
  assert.deepEqual(store.state.accounts, {});
});

test('condition checks keep zero-fill market orders failed without another daily observation', () => {
  const s = E.fresh(now),
    u = E.addAccount(s, 'alice', 'h', now);
  E.applySnapshot(s, { end: now, names: ['P0'], season: 1 }, now);
  const b = E.addAccount(s, 'bobby', 'h', now);
  E.propose(s, u, 'P0', now);
  const { k, end } = E.propose(s, b, 'P0', now);
  E.applySnapshot(s, { end, names: ['P0'], season: 1 }, end);
  E.tick(s, end);
  const daily = structuredClone(s.users[u].daily);
  s.orders = [];
  E.conditions(s, u, { k, trigger: 'rankup', target: 2, side: 'buy', type: 'market', q: 1 }, end);
  E.afterCommand(s, end + E.STEP);
  assert.equal(s.conditions[0].status, 'failed');
  assert.deepEqual(s.users[u].daily, daily);
  E.assertState(s);
});

test('engine receipts identify resting, replaced, executed and zero-fill orders', () => {
  const s = E.fresh(now),
    a = E.addAccount(s, 'alice', 'h', now),
    b = E.addAccount(s, 'bobby', 'h', now);
  E.applySnapshot(s, { end: now, names: ['P0'], season: 1 }, now);
  E.propose(s, a, 'P0', now);
  const { k, end } = E.propose(s, b, 'P0', now);
  E.applySnapshot(s, { end, names: ['P0'], season: 1 }, end);
  E.tick(s, end);
  s.orders = [];
  const empty = E.shortResult(s, a, { k, q: 1, type: 'market' }, end);
  assert.equal(empty.filled, 0);
  const placed = E.orderResult(s, b, { k, side: 'buy', q: 10, price: 100, type: 'limit' }, end);
  assert.notEqual(placed.orderId, empty.orderId);
  assert.equal(placed.orderId, s.orders[0].id);
  const amended = E.amendOrder(
    s,
    b,
    { id: placed.orderId, oldQ: 10, oldPrice: 100, q: 10, price: 110 },
    end,
  );
  assert.notEqual(amended.orderId, placed.orderId);
  const sold = E.shortResult(s, a, { k, q: 10, type: 'market' }, end);
  assert.equal(sold.orderId, s.trades.at(-1).sellOrder);
  assert.equal(amended.orderId, s.trades.at(-1).buyOrder);
  E.order(s, b, { k, side: 'sell', q: 10, price: 100, type: 'limit' }, end);
  const covered = E.coverResult(s, a, k, 5, end);
  assert.equal(covered.orderId, s.trades.at(-1).buyOrder);
  const financed = E.financeBuyResult(s, a, { k, q: 5, type: 'market' }, end);
  assert.equal(financed.orderId, s.trades.at(-1).buyOrder);
  assert.equal(financed.filled, 5);
  E.assertState(s);
});
