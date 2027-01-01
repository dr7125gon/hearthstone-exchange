import { keyedRows, part, rowHTML } from '../core/parts.js';
import { esc, fmt, signed } from '../core/format.js';
import { ui } from '../core/state.js';
import { table, btn, tag } from '../core/selectors.js';

function players(host) {
  part(
    host,
    [],
    () =>
      '<div class="panel"><h2>玩家排行</h2><p class="muted">依競賽資產（淨資產扣除本季復活注資）排序。</p>' +
      table(
        [
          '名次',
          '玩家',
          '稱號',
          '競賽資產',
          '淨資產',
          '銀行負債',
          '今日總損益',
          '今日報酬率',
          '清算估值',
          '現金',
          '破產次數',
          '違約交割次數',
          '狀態',
        ],
        [],
      ) +
      '</div>',
  );
  keyedRows(
    host.querySelector('tbody'),
    ui.S.users,
    (a) => a.id,
    (row, a, i) => {
      part(row, [a, i], () =>
        rowHTML([
          i + 1,
          btn(a.name, 'data-player="' + a.id + '"'),
          a.title ? '<span class="achievement-title">' + esc(a.title) + '</span>' : '—',
          fmt(a.score ?? a.equity),
          fmt(a.equity),
          fmt(a.debt || 0),
          signed(a.dailyPnl),
          a.dailyBase > 0 ? signed((a.dailyPnl / a.dailyBase) * 100) + '%' : '—',
          fmt(a.liquid),
          fmt(a.cash),
          fmt(a.lifetimeBankruptcies || 0),
          fmt(a.lifetimeDeliveryDefaults||0),
          (a.bankrupt ? tag('破產') : tag('交易中'))+(a.lifetimeDeliveryDefaults?' '+tag('違約交割'):''),
        ]),
      );
    },
  );
}
export { players };
