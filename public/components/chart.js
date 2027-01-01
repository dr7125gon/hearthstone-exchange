import { fmt } from '../core/format.js';
import { empty } from '../core/selectors.js';
import { ui } from '../core/state.js';

function chart(x) {
  let trades = ui.S.trades
    .filter((t) => t.k === x.id)
    .slice()
    .reverse();
  if (!trades.length) return empty('尚無成交，不顯示虛構走勢');
  let prices = trades.map((t) => t.price),
    min = Math.min(...prices),
    max = Math.max(...prices),
    span = Math.max(1, max - min),
    points = prices
      .map(
        (p, i) =>
          25 + (i / Math.max(1, prices.length - 1)) * 550 + ',' + (165 - ((p - min) / span) * 135),
      )
      .join(' ');
  return (
    '<svg class="chart" viewBox="0 0 600 190" role="img" aria-label="最近成交價格走勢">' +
    [30, 75, 120, 165]
      .map((y) => '<line x1="25" x2="575" y1="' + y + '" y2="' + y + '" stroke="#26354a"/>')
      .join('') +
    '<polyline points="' +
    points +
    '" stroke="#39d9ac" fill="none" stroke-width="3"/><text x="25" y="22" fill="#8e9fb4" font-size="12">' +
    fmt(max) +
    '</text><text x="25" y="184" fill="#8e9fb4" font-size="12">' +
    fmt(min) +
    '</text></svg>'
  );
}
export { chart };
