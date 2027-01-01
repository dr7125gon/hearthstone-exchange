import { stamp, fmt } from '../core/format.js';
import { ui } from '../core/state.js';
import { currentMarket } from '../core/selectors.js';

function settlementNotice() {
  let m = currentMarket();
  if (m.open === false)
    return (
      '<div class="panel"><strong>' +
      (ui.S.now < m.opens
        ? '本區尚未開市，開市時間 ' + stamp(m.opens)
        : '本區已休市，排名與持倉凍結') +
      '</strong><p class="muted">全賽季於 ' +
      stamp(ui.S.cutoff) +
      ' 結算；請切換至其他仍開放的市場或新賽季帳本。</p></div>'
    );
  return m.convergence > 0 && !ui.S.settled
    ? '<div class="panel"><strong>結算日｜距離休市 <span class="countdown" data-end="' +
        (m.cutoff || ui.S.cutoff) +
        '">—</span></strong><p class="muted">造市報價逐步靠近預估結算價，玩家仍可自由掛單；成交價不會被強制修改。</p></div>'
    : '';
}
function priceClass(x) {
  return x.dailyChange > 0 ? 'price-up' : x.dailyChange < 0 ? 'price-down' : 'price-flat';
}
function priceChange(x) {
  if (x.dailyChange == null) return '<span class="muted">—</span>';
  let delta = x.dailyChange,
    pct = x.dailyChangePct,
    sign = delta > 0 ? '+' : '',
    arrow = delta > 0 ? '▲' : delta < 0 ? '▼' : '—';
  return (
    '<span class="price-change ' +
    priceClass(x) +
    '" title="昨收 ' +
    fmt(x.previousClose) +
    '">' +
    arrow +
    ' ' +
    sign +
    fmt(delta) +
    ' <small>(' +
    sign +
    fmt(pct) +
    '%)</small></span>'
  );
}
function rankMovement(x) {
  let d = x.rankChange;
  if (d == null) return '<span class="muted" title="無昨日可驗證排名">—</span>';
  let cls = d > 0 ? 'price-up' : d < 0 ? 'price-down' : 'price-flat',
    arrow = d > 0 ? '▲' : d < 0 ? '▼' : '—';
  return (
    '<span class="rank-change ' +
    cls +
    '" title="昨排名 #' +
    fmt(x.previousRank) +
    '">' +
    arrow +
    ' ' +
    fmt(Math.abs(d)) +
    '</span>'
  );
}
function lastPrice(x) {
  return '<span class="' + priceClass(x) + '">' + fmt(x.last) + '</span>';
}
export { settlementNotice, rankMovement, lastPrice, priceChange };
