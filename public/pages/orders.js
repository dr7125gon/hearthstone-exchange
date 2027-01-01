import { tradeTable } from '../components/trades.js';
import { ui } from '../core/state.js';
import { esc, orderLabel, fmt, stamp } from '../core/format.js';
import { me, empty, table, stock, btn } from '../core/selectors.js';

function ordersPage() {
  if (!me()) return empty('請先登入');
  let status = {
    waiting: '等待觸發',
    sent: '已觸發（若未成交，請至上方撤單）',
    failed: '失敗',
    cancelled: '已撤單',
  };
  let trigger = {
    above: '成交價 ≥',
    below: '成交價 ≤',
    rankup: '名次進入前',
    rankdown: '名次跌出',
  };
  let conditionTable = (cs) =>
    table(
      ['選手', '方向', '條件', '目標', '股數', '委託價', '狀態', '操作'],
      cs.map((c) => [
        esc(stock(c.k)?.name),
        esc(orderLabel(c)),
        esc(trigger[c.trigger] || c.trigger),
        fmt(c.target),
        fmt(c.q),
        c.type === 'market' ? '市價' : fmt(c.price),
        esc(status[c.status] || c.status) + (c.error ? ' · ' + esc(c.error) : ''),
        c.status === 'waiting'
          ? '<div class="row">' +
            btn('改價／改量', 'data-edit-condition="' + c.id + '"') +
            btn('撤銷條件單', 'data-cc="' + c.id + '"') +
            '</div>'
          : '—',
      ]),
    );
  let waiting = ui.S.conditions.filter((c) => c.status === 'waiting'),
    ended = ui.S.conditions.filter((c) => c.status !== 'waiting');
  return (
    '<div class="panel"><h2>未成交委託</h2>' +
    (ui.S.orders.length
      ? table(
          ['時間', '股票', '方向', '剩餘股數', '限價', '操作'],
          ui.S.orders.map((o) => [
            stamp(o.t),
            esc(stock(o.k)?.name),
            esc(orderLabel(o)),
            fmt(o.q),
            fmt(o.price)+(stock(o.k)?.priceLimit&&(o.price<stock(o.k).priceLimit.lower||o.price>stock(o.k).priceLimit.upper)?' · 暫停撮合（超出漲跌停）':''),
            '<div class="row">' +
              btn('改價／改量', 'data-edit-order="' + o.id + '"') +
              btn('撤單', 'data-cancel="' + o.id + '"') +
              '</div>',
          ]),
        )
      : empty('目前沒有未成交委託')) +
    '<p class="muted">同價減量保留排隊順位；改價或增加股數重新排隊，已成交部分不受影響。</p></div><div class="panel"><h2>等待觸發的條件單</h2>' +
    (waiting.length ? conditionTable(waiting) : empty('目前沒有等待觸發的條件單')) +
    '<p class="muted">撤銷條件單後不會再觸發；若已觸發，請在上方未成交委託撤掉剩餘掛單。</p>' +
    (ended.length
      ? '<details><summary>已結束的條件單（' +
        ended.length +
        '）</summary>' +
        conditionTable(ended) +
        '</details>'
      : '') +
    '</div><div class="panel"><h2>我的成交紀錄</h2>' +
    tradeTable(
      ui.S.myTrades || ui.S.trades.filter((t) => t.buyer === ui.S.u || t.seller === ui.S.u),
      ui.S.u,
    ) +
    '</div>'
  );
}
export { ordersPage };
