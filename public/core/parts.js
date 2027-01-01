// Reuse equal subtrees of successive JSON responses. Only the freshly
// decoded response is modified. The last response remains a stable input.
export function shareData(old, next) {
  if (
    old === next ||
    !old ||
    !next ||
    typeof old !== 'object' ||
    typeof next !== 'object' ||
    Array.isArray(old) !== Array.isArray(next)
  )
    return next;
  const keys = Object.keys(next);
  let equal = keys.length === Object.keys(old).length;
  for (const k of keys) {
    if (!Object.hasOwn(old, k)) {
      equal = false;
      continue;
    }
    next[k] = shareData(old[k], next[k]);
    if (next[k] !== old[k]) equal = false;
  }
  return equal ? old : next;
}

const previous = new WeakMap();
export function part(element, inputs, build) {
  const last = previous.get(element);
  if (last && last.inputs.length === inputs.length && inputs.every((x, i) => x === last.inputs[i]))
    return;
  const html = build();
  if (html !== last?.html) element.innerHTML = html;
  previous.set(element, { inputs, html });
}

// Rows keep their DOM identity across price changes, filtering and reordering.
const tables = new WeakMap();
export function keyedRows(body, items, key, cells) {
  let rows = tables.get(body);
  if (!rows) tables.set(body, (rows = new Map()));
  const keep = new Set();
  let cursor = body.firstElementChild;
  for (const [i, item] of items.entries()) {
    const id = key(item);
    keep.add(id);
    let row = rows.get(id);
    if (!row) {
      row = document.createElement('tr');
      rows.set(id, row);
    }
    cells(row, item, i);
    if (cursor !== row) body.insertBefore(row, cursor);
    cursor = row.nextElementSibling;
  }
  for (const [id, row] of rows)
    if (!keep.has(id)) {
      row.remove();
      rows.delete(id);
    }
}
export const rowHTML = (cells) => cells.map((c) => '<td>' + c + '</td>').join('');
