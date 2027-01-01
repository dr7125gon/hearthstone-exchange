import test from 'node:test';
import assert from 'node:assert/strict';
import worker, { Exchange, encodeChunks } from '../src/worker.js';
import * as E from '../src/engine.js';
import { handle } from '../src/api.js';
import { DatabaseSync } from 'node:sqlite';
const { fresh, assertState } = E;

test('Worker returns structured JSON when the Durable Object throws or binding is missing', async () => {
  const req = new Request('https://test.invalid/api/state?region=AP');
  for (const env of [
    {},
    {
      EXCHANGE: {
        idFromName: () => 0,
        get: () => ({
          fetch: async () => {
            throw Error('database unavailable');
          },
        }),
      },
    },
  ]) {
    const r = await worker.fetch(req, env);
    assert.equal(r.status, 503);
    assert.match(r.headers.get('content-type'), /application\/json/);
    assert.match((await r.json()).error, /交易所服務異常/);
  }
});
test('public state request neither starts a feed refresh nor mutates the ledger', async () => {
  const { ex } = sqliteFixture(),
    state = fresh();
  ex.env = {};
  ex.ctx = {
    waitUntil() {
      throw Error('unexpected background request');
    },
  };
  ex.store.read = (fn) => fn(structuredClone(state));
  ex.store.transact = () => {
    throw Error('unexpected write');
  };
  ex.feeds.refresh = () => {
    throw Error('unexpected feed refresh');
  };
  const r = await ex.fetch(new Request('https://test.invalid/api/state?region=AP'));
  assert.equal(r.status, 200);
  assert.equal(typeof (await r.json()).month, 'string');
});
test('simultaneous refresh does not share a Response or wait on another request', async () => {
  const { ex } = sqliteFixture();
  ex.feeds.running = true;
  assert.deepEqual(await ex.feeds.refresh(), { ok: true, pending: true });
  assert.deepEqual(await ex.feeds.refresh(true), { ok: true, pending: true });
});

function sqliteFixture() {
  const db = new DatabaseSync(':memory:');
  const stats = { read: 0, write: 0 };
  const storage = {
    sql: {
      exec(query, ...params) {
        const stmt = db.prepare(query);
        if (/^SELECT/i.test(query)) {
          const rows = stmt.all(...params);
          stats.read += rows.length;
          return { toArray: () => rows };
        }
        stats.write += Number(stmt.run(...params).changes);
        return {};
      },
    },
    transactionSync(fn) {
      db.exec('BEGIN');
      try {
        const result = fn();
        db.exec('COMMIT');
        return result;
      } catch (e) {
        db.exec('ROLLBACK');
        throw e;
      }
    },
  };
  const ctx = { storage };
  return { db, stats, ctx, ex: new Exchange(ctx, {}) };
}
test('legacy migration keeps original chunks as backup and cold starts read normalized rows', () => {
  const { db, ctx, ex, stats } = sqliteFixture();
  const t = Date.parse('2026-12-20T12:00:00+08:00'),
    state = fresh(t);
  E.addAccount(state, 'player', 'hash', t);
  state.history.push({ month: '2026-11', note: '中😀'.repeat(90000) });
  const legacy = JSON.stringify(state);
  for (let i = 0; i < legacy.length; i += 100000) {
    // Store the fixture exactly as SQLite records it, preserving Unicode.
    // Legacy production rows are already persisted; the new format must parse them.
    const end = Math.min(i + 100000, legacy.length);
    let cut = end;
    if (
      end < legacy.length &&
      legacy.charCodeAt(end - 1) >= 0xd800 &&
      legacy.charCodeAt(end - 1) <= 0xdbff
    )
      cut--;
    db.prepare('INSERT INTO state_chunks VALUES (?,?)').run(i, legacy.slice(i, cut));
    i = cut - 100000;
  }
  assert.deepEqual(
    ex.store.read((x) => x),
    state,
  );
  ex.store.transact((x) => {
    x.paused = true;
  });
  assert.deepEqual(
    JSON.parse(
      db
        .prepare('SELECT body FROM state_chunks ORDER BY n')
        .all()
        .map((r) => r.body)
        .join(''),
    ),
    state,
  );
  const restarted = new Exchange(ctx, {});
  assert.deepEqual(
    restarted.store.read((x) => x),
    { ...state, paused: true },
  );
  const before = stats.write;
  restarted.store.transact((x) => {
    x.paused = false;
  });
  assert.equal(stats.write - before, 2); // one changed season and one replication revision row
  const cached = restarted.store.read((x) => x);
  assert.throws(
    () =>
      restarted.store.transact((x) => {
        x.mm = -1;
      }),
    /帳本/,
  );
  assert.deepEqual(
    restarted.store.read((x) => x),
    cached,
  );
});
test('growing history or trade log never rewrites unrelated sections', () => {
  const s = fresh(),
    before = encodeChunks(s);
  s.trades.push({ data: 'x'.repeat(250000) });
  const after = encodeChunks(s);
  for (const [n, body] of before)
    if (Math.floor(n / 1000000) !== 9) assert.equal(after.get(n), body);
});
test('loan plus 100 listed stocks and 20 players: market views cost no writes or warm SQL reads', async () => {
  const { ex, stats } = sqliteFixture();
  const t = Date.parse('2026-12-20T12:00:00+08:00');
  let s = fresh(t);
  const names = Array.from({ length: 2000 }, (_, i) => 'P' + i);
  for (let i = 0; i < 20; i++) E.addAccount(s, 'user' + i, 'hash', t);
  E.prepareExchange(s, t);
  E.applySnapshot(s, { region: 'AP', end: t, season: 158, names }, t);
  E.applySnapshot(s, { region: 'NA', end: t, season: 158, names }, t);
  E.applySnapshot(s, { region: 'EU', end: t, season: 158, names }, t);
  // List 100 using the test-only listing path, then mark EU as already handled.
  s.testTop100Enabled = true;
  s.testTop100Done = { EU: true };
  E.advanceExchange(s, t);
  const u = Object.keys(s.users)[0];
  E.borrowCredit(s, u, 100000, t);
  assert.equal(Object.values(s.stocks).filter((x) => x.status === 'live').length, 100);
  ex.store.transact((root) => {
    for (const k of Object.keys(root)) delete root[k];
    Object.assign(root, s);
  });
  const before = { ...stats };
  for (let i = 0; i < 12; i++) {
    const r = await handle(new Request('https://test.invalid/api/state?region=NA'), {}, ex.store, {
      now: t + i * 5000,
    });
    assert.equal(r.status, 200);
  }
  assert.deepEqual(stats, before);
  let max = 0,
    mutations = 0;
  for (let i = 1; i <= 12; i++) {
    const writes = stats.write,
      now = t + i * 60000;
    ex.store.transact((root) => {
      if (i % 5 === 0)
        for (const region of ['AP', 'NA', 'EU'])
          E.applySnapshot(root, { region, end: now, season: 158, names }, now);
      E.advanceExchange(root, now);
    });
    let n = stats.write - writes;
    max = Math.max(max, n);
    mutations += n;
  }
  assert.ok(max * 1440 < 50000, 'one-minute scheduled workload exceeded half quota');
  let maxTrade = 0;
  const stock = Object.values(s.stocks).find((x) => x.region === 'NA' && x.status === 'live');
  for (let i = 0; i < 12; i++) {
    const now = t + 12 * 60000 + i * 1000,
      writes = stats.write;
    ex.store.transact((root) => {
      E.advanceExchange(root, now);
      E.order(root, u, { k: stock.id, side: 'buy', type: 'market', q: 1 }, now);
      E.tick(root, now);
    });
    maxTrade = Math.max(maxTrade, stats.write - writes);
  }
  const projection = max * 1440 + maxTrade * 500 + 288 * 2;
  assert.ok(projection < 50000, '500 trades/day plus scheduled work exceeded half quota');
  console.log(
    'quota fixture: 12 ticks rows written',
    mutations,
    'max per tick',
    max,
    'max per trade',
    maxTrade,
    'projected daily writes',
    projection,
  );
});

test('standby primary refuses all public mutations and private export requires replication key', async () => {
  const env = {
    REPLICATION_ROLE: 'standby',
    REPLICATION_KEY: 'shared',
    EXCHANGE: {
      idFromName: () => 0,
      get: () => ({ fetch: async () => Response.json({ role: 'standby' }) }),
    },
  };
  assert.equal(
    (
      await worker.fetch(
        new Request('https://test.invalid/api/order', { method: 'POST', body: '{}' }),
        env,
      )
    ).status,
    503,
  );
  assert.equal(
    (await worker.fetch(new Request('https://test.invalid/api/replication/export'), env)).status,
    403,
  );
  const status = await worker.fetch(
    new Request('https://test.invalid/api/replication/status'),
    env,
  );
  assert.equal((await status.json()).role, 'standby');
  const dbDown = {
    ...env,
    EXCHANGE: {
      idFromName: () => 0,
      get: () => ({
        fetch: async () => {
          throw Error('quota');
        },
      }),
    },
  };
  assert.equal(
    (
      await (
        await worker.fetch(new Request('https://test.invalid/api/replication/status'), dbDown)
      ).json()
    ).role,
    'standby',
  );
});
test('replication import is atomic; active upstream must be frozen before primary reactivation', async () => {
  const { ex, db } = sqliteFixture(),
    t = Date.now(),
    s = fresh(t);
  E.addAccount(s, 'mirror', 'hash', t);
  ex.store.transact(
    (root) => {
      for (const k of Object.keys(root)) delete root[k];
      Object.assign(root, s);
    },
    { revision: 10, exportedAt: t, active: true },
  );
  assert.equal(ex.store.meta('replicaReady'), 0);
  assert.equal(ex.store.meta('replicaSourceRevision'), 10);
  Object.assign(ex.env, { REPLICATION_ROLE: 'active', REPLICATION_KEY: 'shared' });
  let res = await ex.fetch(
    new Request('https://test.invalid/api/register', {
      method: 'POST',
      body: JSON.stringify({ name: 'blocked' }),
    }),
  );
  assert.equal(res.status, 409);
  ex.store.transact((root) => {}, { revision: 11, exportedAt: t, active: false });
  assert.equal(ex.store.meta('replicaReady'), 1);
  assertState(ex.store.snapshot());
  assert.equal(db.prepare('SELECT COUNT(*) n FROM state_chunks').get().n, 0);
});

test('legacy encoder permits empty headers and preserves surrogate pairs', () => {
  const s = { audit: [{ text: '😀'.repeat(100001) }] };
  const chunks = [...encodeChunks(s).values()];
  for (const part of chunks) assert.doesNotMatch(part, /[\uD800-\uDBFF]$/);
  assert.deepEqual(JSON.parse(chunks.join('')), s);
});

test('SQL import failure rolls back the migration marker and all normalized writes', () => {
  const { ex, db, ctx } = sqliteFixture(),
    s = fresh();
  E.addAccount(s, 'alice', 'hash', Date.now());
  db.prepare('INSERT INTO state_chunks VALUES(0,?)').run(JSON.stringify(s));
  db.exec(
    "CREATE TRIGGER stop_import BEFORE INSERT ON users BEGIN SELECT RAISE(ABORT,'injected');END",
  );
  assert.throws(() => ex.store.load(), /injected/);
  for (const table of ['ledger_root', 'seasons', 'accounts', 'users'])
    assert.equal(db.prepare('SELECT count(*) n FROM ' + table).get().n, 0);
  db.exec('DROP TRIGGER stop_import');
  assert.deepEqual(new Exchange(ctx, {}).store.snapshot(), s);
});

const wire = (value) => JSON.parse(JSON.stringify(value));
test('normalized ledger preserves positions, loans, orders, account sessions and regional close through restart and export', async () => {
  const { db, ctx, ex } = sqliteFixture();
  const t = Date.parse('2027-02-05T12:00:00+08:00'),
    s = fresh(t);
  E.prepareExchange(s, t);
  const a = E.addAccount(s, 'alice', 'hash', t),
    b = E.addAccount(s, 'bobby', 'hash', t);
  s.accounts[a].sessions.push({ hash: 'secret', exp: t + E.HOUR });
  const snap = (end) =>
    E.applySnapshot(s, { end, region: 'AP', season: 160, names: ['P0', 'P1'] }, end);
  snap(t);
  E.propose(s, a, 'P0', t);
  const { id, k, end } = E.propose(s, b, 'P0', t);
  E.bid(s, a, { id, price: 200, q: 200 }, t);
  snap(end);
  E.advanceExchange(s, end);
  E.short(s, b, { k, q: 5 }, end);
  E.financeBuy(s, a, { k, q: 5, type: 'market' }, end);
  E.borrowCredit(s, b, 100, end);
  E.order(s, a, { k, side: 'sell', type: 'limit', q: 3, price: 99999 }, end);
  E.conditions(
    s,
    b,
    { k, trigger: 'above', target: 99999, side: 'buy', type: 'market', q: 1 },
    end,
  );
  E.propose(s, a, 'P1', end);
  const ipo = E.propose(s, b, 'P1', end);
  E.bid(s, b, { id: ipo.id, q: 5, price: 200 }, end);
  E.assertState(s);
  for (const [n, body] of encodeChunks(s))
    db.prepare('INSERT INTO state_chunks VALUES (?,?)').run(n, body);
  assert.deepEqual(wire(ex.store.snapshot()), wire(s));
  let store = new Exchange(ctx, {}).store;
  assert.deepEqual(wire(store.snapshot()), wire(s));
  for (const table of [
    'positions',
    'short_positions',
    'loans',
    'orders',
    'sessions',
    'ipo_bids',
    'conditions',
    'trades',
  ])
    assert.ok(db.prepare('SELECT count(*) n FROM ' + table).get().n, table);
  const c = E.cutoff(s.month);
  snap(c - E.STEP);
  store.transact((root) =>
    E.applySnapshot(
      root,
      { end: c - E.STEP, region: 'AP', season: 160, names: ['P0', 'P1'] },
      c - E.STEP,
    ),
  );
  for (const time of [c, c + 16 * E.HOUR]) {
    E.advanceExchange(s, time);
    store.transact((root) => E.advanceExchange(root, time));
    store = new Exchange(ctx, {}).store;
    assert.deepEqual(wire(store.snapshot()), wire(s));
  }
  assert.equal(s.history.length, 1);
  assert.ok(s.history[0].tradeLog.length);
  assert.equal(
    store.read((r) => r.history[0].tradeLog),
    undefined,
  );
  const query = new URLSearchParams('month=2027-02&player=' + a + '&stock=' + k);
  const { trades } = await import('../src/server/queries.js');
  assert.deepEqual(store.tradePage(query), trades({ root: s, query }));
  store.transact((root) => {
    root.paused = true;
  });
  const restarted = new Exchange(ctx, {});
  const exported = await restarted.replica.export().json();
  assert.deepEqual(exported.ledger, wire({ ...s, paused: true }));
  const mirror = sqliteFixture();
  mirror.ex.store.replace(exported);
  assert.deepEqual(wire(new Exchange(mirror.ctx, {}).store.snapshot()), exported.ledger);
});

test('no-op, read isolation and failed writes keep revision and committed state unchanged', () => {
  const { ex, stats, db, ctx } = sqliteFixture(),
    store = ex.store;
  store.transact((s) => E.addAccount(s, 'alice', 'hash', Date.now()));
  const revision = store.meta('replicationRevision'),
    writes = stats.write;
  store.transact(() => {});
  assert.equal(stats.write, writes);
  assert.equal(store.meta('replicationRevision'), revision);
  const accounts = store.read((s) => s.accounts);
  accounts['1'].name = 'changed';
  assert.throws(
    () =>
      store.read((s) => {
        s.accounts['1'].name = 'polluted';
      }),
    TypeError,
  );
  db.exec(
    "CREATE TRIGGER stop_revision BEFORE UPDATE ON exchange_meta BEGIN SELECT RAISE(ABORT,'injected');END",
  );
  assert.throws(
    () =>
      store.transact((s) => {
        s.accounts['1'].name = 'never';
      }),
    /injected/,
  );
  for (const check of [store, new Exchange(ctx, {}).store])
    assert.equal(
      check.read((s) => s.accounts['1'].name),
      'alice',
    );
});

test('same-revision active peer revokes prior frozen handoff', async (t) => {
  const { ex } = sqliteFixture();
  Object.assign(ex.env, {
    REPLICATION_ROLE: 'standby',
    REPLICATION_KEY: 'key',
    REPLICATION_PEER_URL: 'https://peer.invalid',
  });
  const snapshot = {
    source: 'supabase',
    format: 1,
    revision: 15,
    active: false,
    exportedAt: Date.now(),
    ledger: fresh(),
  };
  t.mock.method(globalThis, 'fetch', async () => Response.json(snapshot));
  await ex.replica.pull(true);
  assert.equal(ex.replica.status().handoffReady, 1);
  snapshot.active = true;
  await ex.replica.pull();
  assert.equal(ex.replica.status().handoffReady, 0);
  ex.env.REPLICATION_ROLE = 'active';
  assert.equal(
    (await ex.fetch(new Request('https://internal.invalid/internal/tick', { method: 'POST' })))
      .status,
    409,
  );
});

test('admin sync uses a single DO call, with no audit or full state call', async (t) => {
  const { ex } = sqliteFixture();
  const calls = [];
  const env = {
    ADMIN_KEY: 'secret',
    EXCHANGE: {
      idFromName: (n) => n,
      get: () => ({
        fetch: (url, init) => {
          calls.push(url);
          return ex.fetch(new Request(url, init));
        },
      }),
    },
  };
  t.mock.method(globalThis, 'fetch', async () => Response.json({}));
  const request = (key) =>
    worker.fetch(
      new Request('https://test.invalid/api/admin/sync', {
        method: 'POST',
        headers: { 'x-admin-key': key },
      }),
      env,
    );
  assert.equal((await request('wrong')).status, 403);
  assert.equal(calls.length, 0);
  const res = await request('secret');
  assert.equal(res.status, 400);
  assert.ok((await res.json()).markets.AP.error);
  assert.deepEqual(calls, ['https://internal.invalid/internal/admin-refresh']);
  assert.equal(ex.store.meta('lastRegionalFeedAttempt'), null);
});

test('clock skips quiet minutes but still advances loans, daily marks and season boundaries', async () => {
  const { taskFor } = await import('../src/worker/scheduler.js');
  const t = Date.parse('2027-02-05T12:00:00+08:00');
  const standby = {
    REPLICATION_ROLE: 'standby',
    REPLICATION_KEY: 'key',
    REPLICATION_PEER_URL: 'https://peer.invalid',
  };
  assert.equal(taskFor(t, {}), 'tick');
  assert.equal(taskFor(t + 60000, {}), 'refresh');
  assert.equal(taskFor(t, standby), null);
  assert.equal(taskFor(t + 120000, standby), 'replica-pull');
  const { ex, stats } = sqliteFixture();
  const s = fresh(t),
    u = E.addAccount(s, 'clock', 'hash', t);
  E.advanceExchange(s, t);
  ex.store.replace({ ledger: s, revision: 1, active: false, exportedAt: t });
  const writes = stats.write;
  assert.equal(ex.feeds.tick(t + 60000).skipped, true);
  assert.equal(stats.write, writes);
  ex.feeds.tick(t + E.STEP);
  assert.equal(
    ex.store.read((root) => root.users[u].daily.lastTime),
    t + E.STEP,
  );
  ex.store.transact((root) => E.borrowCredit(root, u, 100000, t + E.STEP));
  ex.feeds.tick(t + E.STEP + 60000);
  assert.equal(
    ex.store.read((root) => root.users[u].creditLoan.last),
    t + E.STEP + 60000,
  );
  ex.feeds.tick(E.cutoff(s.month));
  assert.equal(
    ex.store.read((root) => root.month),
    '2027-03',
  );
});

test('public projection omits accounts and private trading fields, authenticated response stays no-store', async () => {
  const { ex } = sqliteFixture();
  const r = await ex.fetch(
    new Request('https://test.invalid/api/register', {
      method: 'POST',
      body: JSON.stringify({ name: 'player' }),
    }),
  );
  const { u } = await r.json();
  const cookie = r.headers.get('set-cookie').split(';')[0];
  const state = await ex.fetch(
    new Request('https://test.invalid/api/state', { headers: { cookie } }),
  );
  assert.equal(state.headers.get('cache-control'), 'no-store');
  assert.equal((await state.json()).u, u);
  const market = ex.store.read((s) => E.publicMarket(s, Date.now()));
  assert.deepEqual(Object.keys(market).sort(), [
    'candidates',
    'error',
    'markets',
    'source',
    'stocks',
  ]);
});

test('SQL page uses stock/player filters, redacts order ids and keeps the entire archive', async () => {
  const { ex, ctx } = sqliteFixture();
  const s = fresh(),
    month = '2025-01';
  const tradeLog = Array.from({ length: 501 }, (_, i) => ({
    id: String(i),
    k: String(i % 2),
    buyer: String(i % 3),
    seller: '4',
    buyOrder: 'private',
    sellOrder: 'private',
  }));
  s.history.push({ month, tradeLog, stockNames: { 1: 'one' } });
  ex.store.replace({ ledger: s, revision: 1, active: true, exportedAt: Date.now() });
  const restarted = new Exchange(ctx, {});
  const { trades } = await import('../src/server/queries.js');
  for (const filters of [
    '',
    '&stock=1&offset=90',
    '&player=4&offset=401',
    '&player=1&stock=1',
    '&offset=900',
  ]) {
    const query = new URLSearchParams('month=' + month + filters);
    const result = await restarted.fetch(new Request('https://test.invalid/api/trades?' + query));
    assert.deepEqual(await result.json(), trades({ root: s, query }));
  }
  assert.deepEqual(restarted.store.snapshot().history, s.history);
});

test('same data with a new peer revision only updates replication metadata', () => {
  const { ex } = sqliteFixture();
  const s = fresh();
  ex.store.replace({ ledger: s, revision: 1, active: true, exportedAt: Date.now() });
  const before = ex.replica.status().revision;
  ex.store.replace({ ledger: s, revision: 2, active: false, exportedAt: Date.now() });
  assert.equal(ex.replica.status().revision, before);
  assert.equal(ex.replica.status().sourceRevision, 2);
  assert.equal(ex.replica.status().handoffReady, 1);
});

test('session lookup expires, invalidates on reset, and only commits account rows and audit', () => {
  const { ex, ctx, stats } = sqliteFixture(),
    store = ex.store;
  const t = Date.parse('2026-11-10T12:00:00+08:00');
  const u = store.transact((s) => {
    const id = E.addAccount(s, 'alice', 'hash', t);
    s.accounts[id].sessions.push({ hash: 'test', exp: t + 1 });
    return id;
  });
  assert.equal(store.sessionUser('test', t), u);
  assert.equal(store.sessionUser('test', t + 1), null);
  const writes = stats.write;
  store.command((s) => {
    s.accounts[u].sessions = [];
    s.accounts[u].hash = 'new';
    E.audit(s, 'reset', { u }, t);
  }, true);
  assert.equal(stats.write - writes, 4);
  assert.equal(store.sessionUser('test', t), null);
  assert.deepEqual(new Exchange(ctx, {}).store.snapshot(), store.snapshot());
});
test('command appends and replaced log prefixes survive a cold start', () => {
  const { ex, ctx } = sqliteFixture(),
    store = ex.store;
  for (let i = 0; i < 5; i++) store.command((s) => E.audit(s, 'append', {}, i));
  store.command((s) => {
    s.audit = s.audit.slice(2);
    E.audit(s, 'last', {}, 6);
  });
  store.transact((s) => {
    s.audit[1] = { t: 9, action: 'edit', details: {} };
  });
  assert.deepEqual(
    new Exchange(ctx, {}).store.read((s) => s.audit),
    store.read((s) => s.audit),
  );
});

test('invalid player session exits before allocating a transaction', async () => {
  const { ex } = sqliteFixture();
  let commands = 0;
  ex.store.command = () => {
    commands++;
  };
  const response = await ex.fetch(
    new Request('https://test.invalid/api/cancel', {
      method: 'POST',
      headers: { cookie: 'session=abcdef' },
      body: '{}',
    }),
  );
  assert.equal(response.status, 400);
  assert.equal(commands, 0);
});
test('ordinary commands reuse the session index until a session row changes', () => {
  const { ex, ctx } = sqliteFixture(),
    store = ex.store;
  const u = store.transact((s) => {
    const uid = E.addAccount(s, 'alice', 'h', 1);
    s.accounts[uid].sessions = [{ hash: 'a', exp: 20 }];
    return uid;
  });
  assert.equal(store.sessionUser('a', 1), u);
  const index = store.load().sessions;
  store.command((s) => E.audit(s, 'test', {}, 2));
  assert.equal(store.load().sessions, index);
  store.command((s) => {
    s.accounts[u].sessions = [{ hash: 'b', exp: 20 }];
  }, true);
  assert.equal(store.sessionUser('a', 1), null);
  assert.equal(store.sessionUser('b', 1), u);
  assert.equal(new Exchange(ctx, {}).store.sessionUser('b', 1), u);
});

test('a single balance transfer shares untouched branches and only projects affected users', () => {
  const { ex, ctx, stats } = sqliteFixture(),
    store = ex.store;
  const [a, b, c] = store.transact((s) =>
    ['alice', 'bobby', 'carol'].map((name) => E.addAccount(s, name, 'hash', Date.now())),
  );
  const before = store.load().state,
    count = stats.write;
  store.command((s) => E.transfer(s, a, b, 20));
  const next = store.load().state;
  assert.equal(stats.write - count, 3);
  for (const field of ['accounts', 'audit', 'history', 'trades', 'orders', 'stocks', 'candidates'])
    assert.equal(next[field], before[field]);
  assert.equal(next.users[c], before.users[c]);
  assert.equal(next.users[a].hold, before.users[a].hold);
  assert.equal(next.users[a].cash, before.users[a].cash - 20);
  assert.deepEqual(new Exchange(ctx, {}).store.snapshot(), next);
});

test('dirty rows handle deleted fields, session expiry, nested audit edits and grouped observations', () => {
  const { ex, ctx } = sqliteFixture(),
    store = ex.store;
  const t = Date.now();
  const uid = store.command((s) => {
    const id = E.addAccount(s, 'alice', 'hash', t);
    E.addAccount(s, 'bobby', 'hash', t);
    s.accounts[id].sessions.push({ hash: 'old', exp: t + 1 });
    s.extraFlag = 1;
    return id;
  });
  const previous = store.load().state;
  store.command((s) => {
    delete s.extraFlag;
    s.accounts[uid].sessions = [];
    s.audit[0].details.changed = true;
    E.audit(s, 'added', {}, t + 1);
    s.users[uid].daily.lastTime = t + 3;
    s.sameNameTracks = [];
  });
  assert.equal(previous.audit[0].details.changed, undefined);
  assert.equal(previous.accounts[uid].sessions.length, 1);
  assert.deepEqual(new Exchange(ctx, {}).store.snapshot(), store.snapshot());
  store.command((s) => {
    delete s.sameNameTracks;
  });
  assert.deepEqual(new Exchange(ctx, {}).store.snapshot(), store.snapshot());
});

test('a frozen book can be filled, reduced, replaced and cancelled without leaking failed commands', () => {
  const { ex, ctx } = sqliteFixture(),
    store = ex.store;
  const t = Date.parse('2027-03-05T12:00:00+08:00'),
    s = fresh(t);
  E.prepareExchange(s, t);
  const a = E.addAccount(s, 'alice', 'hash', t);
  const b = E.addAccount(s, 'bobby', 'hash', t);
  const k = 'stock';
  s.stocks[k] = {
    id: k,
    name: 'Alice',
    rank: 1,
    status: 'live',
    inventory: 100,
    initialInventory: 100,
    supply: 100,
    loaned: 0,
    volume: 0,
    anchor: 1,
    last: 10,
  };
  s.orders = [{ id: E.id(s), k, u: 'mm', price: 10, side: 'sell', q: 10, t }];
  store.replace({ ledger: s, revision: 1, exportedAt: t, active: false });
  const initial = store.load().state;
  const buy = (r) => E.order(r, a, { k, side: 'buy', type: 'market', q: 3 }, t);
  assert.throws(
    () =>
      store.command((r) => {
        buy(r);
        throw Error('rollback');
      }),
    /rollback/,
  );
  assert.equal(store.load().state, initial);
  store.command(buy);
  assert.equal(initial.orders[0].q, 10);
  assert.equal(store.load().state.orders[0].q, 7);
  const { orderId } = store.command((r) =>
    E.orderResult(r, b, { k, side: 'buy', type: 'limit', q: 5, price: 1 }, t),
  );
  store.command((r) =>
    E.amendOrder(r, b, { id: orderId, q: 4, oldQ: 5, price: 1, oldPrice: 1 }, t),
  );
  const changed = store.command((r) =>
    E.amendOrder(r, b, { id: orderId, q: 4, oldQ: 4, price: 2, oldPrice: 1 }, t),
  );
  assert.deepEqual(wire(new Exchange(ctx, {}).store.snapshot()), wire(store.snapshot()));
  store.command((r) => E.revoke(r, b, changed.orderId));
  assert.deepEqual(wire(new Exchange(ctx, {}).store.snapshot()), wire(store.snapshot()));
});
