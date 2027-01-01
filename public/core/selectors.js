import { esc } from './format.js';
import { ui } from './state.js';

const bySymbol = new WeakMap();
function lookup(list, k) {
  if (!bySymbol.has(list)) bySymbol.set(list, new Map(list.map((x) => [x.id, x])));
  return bySymbol.get(list).get(k);
}

const me = () => ui.S.users.find((a) => a.id === ui.S.u),
  stocks = () => ui.S.stocks.filter((x) => x.status === 'live'),
  stock = (k) => lookup(ui.S.stocks, k),
  name = (u) => esc(ui.S.accounts[u] || u),
  btn = (t, attr = '') => '<button ' + attr + '>' + esc(t) + '</button>',
  field = (l, html) => '<label class="field">' + l + html + '</label>',
  num = (id, v = 1) => '<input id="' + id + '" type="number" min="1" step="1" value="' + v + '">',
  empty = (t) => '<div class="blank">' + esc(t) + '</div>',
  table = (headers, rows) =>
    '<div class="scroll"><table><thead><tr>' +
    headers.map((h) => '<th>' + h + '</th>').join('') +
    '</tr></thead><tbody>' +
    rows.map((r) => '<tr>' + r.map((c) => '<td>' + c + '</td>').join('') + '</tr>').join('') +
    '</tbody></table></div>',
  tag = (s) => '<span class="tag">' + esc(s) + '</span>',
  metric = (l, v) => '<div class="metric"><small>' + l + '</small><strong>' + v + '</strong></div>';
const marketName = (r) => ({ AP: '亞股', NA: '美股', EU: '歐股' })[r] || r;
const regionOf = (x) => x?.region || 'AP',
  rawName = (x) => x?.rawName ?? x?.name;
const currentMarket = () =>
  ui.S.markets?.[ui.marketRegion] ||
  (ui.marketRegion === 'AP'
    ? { source: ui.S.source, error: ui.S.error, fresh: !!ui.S.source }
    : { source: null, error: '等待該區快照', fresh: false });
export {
  stock,
  me,
  currentMarket,
  marketName,
  metric,
  stocks,
  regionOf,
  table,
  btn,
  rawName,
  tag,
  empty,
  field,
  num,
  name,
};
