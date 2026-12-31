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
      assert.equal(
        typeof result?.then,
        'undefined',
        'transaction callback must stay synchronous',
      );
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
  assert.equal(
    (await send('/api/logout', {}, { cookie: a.cookie })).cookie,
    'session=',
  );
  assert.equal(
    (await send('/api/state', undefined, { cookie: a.cookie })).data.u,
    null,
  );
  const { cookie } = await send('/api/login', {
    name: 'alice',
    code: a.data.code,
  });
  assert.ok(cookie);
  const sync = (at) =>
    send('/internal/sync', { snapshot: snapshot(at) }, { at, internal: true });
  assert.equal((await sync(now)).status, 200);
  for (const token of [cookie, b.cookie])
    assert.equal(
      (await send('/api/propose', { name: 'P0' }, { cookie: token })).status,
      200,
    );
  const { id, k, end } = store.state.ipos[0];
  assert.equal(
    (await send('/api/bid', { id, q: 10, price: 200 }, { cookie })).status,
    200,
  );
  const before = structuredClone(store.state);
  assert.equal(
    (await send('/api/bid', { id, q: 5000, price: 500 }, { cookie })).status,
    400,
  );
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
  const log = await send(
    '/api/trades?stock=' + k + '&player=' + b.data.u,
    undefined,
    { at: end },
  );
  assert.equal(log.data.total, 1);
  assert.equal(log.data.trades[0].q, 2);
  assert.equal(log.data.trades[0].buyOrder, undefined);
  const admin = { headers: { 'x-admin-key': 'secret' }, at: end };
  assert.ok(
    (await send('/api/admin/audit', undefined, admin)).data.audit.length,
  );
  assert.ok((await send('/api/admin/reset', { u: a.data.u }, admin)).data.code);
  assert.equal(
    (await send('/api/state', undefined, { cookie, at: end })).data.u,
    null,
  );
});
