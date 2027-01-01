import test from 'node:test';
import assert from 'node:assert/strict';
import { shareData, part, keyedRows } from '../public/core/parts.js';

test('refresh reuses identical prices and isolates changes and deletions', () => {
  const old = {
    users: [{ name: 'alice' }],
    stocks: [
      { id: '1', price: 20 },
      { id: '2', price: 10 },
    ],
    extra: true,
  };
  const next = structuredClone(old);
  next.stocks[0].price = 21;
  delete next.extra;
  const state = shareData(old, next);
  assert.equal(state.users, old.users);
  assert.equal(state.stocks[1], old.stocks[1]);
  assert.notEqual(state.stocks[0], old.stocks[0]);
  assert.equal(old.stocks[0].price, 20);
  assert.equal('extra' in state, false);
  assert.equal(shareData(state, structuredClone(state)), state);
});

test('unchanged section inputs skip HTML creation and equivalent markup preserves controls', () => {
  let builds = 0,
    writes = 0;
  const node = {
    set innerHTML(html) {
      writes++;
    },
  };
  const draw = (value) =>
    part(node, [value], () => {
      builds++;
      return '<input>';
    });
  draw(1);
  draw(1);
  draw(2);
  assert.equal(builds, 2);
  assert.equal(writes, 1);
});

test('keyed market rows move in place, remove stale symbols and refresh one changed price', (t) => {
  const nodes = [];
  const body = {
    get firstElementChild() {
      return nodes[0] || null;
    },
    insertBefore(node, next) {
      node.remove();
      nodes.splice(next ? nodes.indexOf(next) : nodes.length, 0, node);
    },
  };
  const original = globalThis.document;
  t.after(() => {
    if (original) globalThis.document = original;
    else delete globalThis.document;
  });
  globalThis.document = {
    createElement: () => ({
      get nextElementSibling() {
        return nodes[nodes.indexOf(this) + 1] || null;
      },
      remove() {
        const i = nodes.indexOf(this);
        if (i !== -1) nodes.splice(i, 1);
      },
    }),
  };
  let builds = 0;
  const draw = (list) =>
    keyedRows(
      body,
      list,
      (x) => x.id,
      (row, x) =>
        part(row, [x.price], () => {
          builds++;
          return String(x.price);
        }),
    );
  const a = { id: 'a', price: 2 },
    b = { id: 'b', price: 3 };
  draw([a, b]);
  const [first, second] = nodes;
  draw([b, { ...a, price: 4 }]);
  assert.equal(builds, 3);
  assert.equal(nodes[0], second);
  assert.equal(nodes[1], first);
  assert.equal(first.innerHTML, '4');
  draw([b]);
  assert.deepEqual(nodes, [second]);
});
