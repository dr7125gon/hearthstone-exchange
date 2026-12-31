import { Immer, enablePatches } from 'immer';
import { copyRecord } from '../engine/core/copy.js';
import { markAppended } from './history.js';

enablePatches();
// Only committed versions are frozen, after archive extraction.
const editor = new Immer({ autoFreeze: false });

// Keep only keys, never patch values. A wholesale replacement invalidates
// fine-grained tracking for that collection. Rollover uses the full comparison.
function collectChanges(base, state, patches) {
  if (base.month !== state.month) return;
  const keys = { accounts: new Set(), users: new Set(), stocks: new Set() };
  const appended = new Set(['trades', 'audit']);
  for (const {
    path: [field, id, ...tail],
    op,
  } of patches) {
    if (Object.hasOwn(keys, field)) {
      if (id === undefined) keys[field] = null;
      else keys[field]?.add(id);
    }
    if (
      appended.has(field) &&
      (op !== 'add' || tail.length || !Number.isInteger(id) || id < base[field].length)
    )
      appended.delete(field);
  }
  for (const field of appended) markAppended(base[field], state[field]);
  return keys;
}
export function editLedger(base, fn, trading = false) {
  let result;
  const [state, patches] = editor.produceWithPatches(base, (draft) => {
    // Avoid creating thousands of proxies on every maker/book scan.
    // Engine mutations detach only affected frozen orders via writableOrder.
    if (trading && base.orders.length) draft.orders = base.orders.slice();
    result = fn(draft);
    if (
      trading &&
      draft.orders.length === base.orders.length &&
      draft.orders.every((o, i) => o === base.orders[i])
    )
      draft.orders = base.orders;
    if (result?.then) throw Error('Ledger transactions must be synchronous');
    // A route can return an existing IPO. Detach it before Immer revokes proxies.
    if (result && typeof result === 'object') result = copyRecord(result);
  });
  return { state, result, keys: collectChanges(base, state, patches) };
}
