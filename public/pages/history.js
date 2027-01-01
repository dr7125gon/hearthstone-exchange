import { fmt, esc, stamp, signed } from '../core/format.js';
import { name, table, marketName, metric, empty } from '../core/selectors.js';
import { ui } from '../core/state.js';

function history() {
  let h = ui.S.history.slice().reverse(),
    official = h.filter((m) => m.month !== '2026-12');
  let stats = Object.keys(ui.S.accounts)
    .filter((u) => u !== 'mm')
    .map((u) => {
      let rows = official.flatMap((m) =>
        m.results.map((a, i) => ({ ...a, rank: i + 1 })).filter((a) => a.u === u),
      );
      return [
        name(u),
        rows.filter((a) => a.rank === 1).length,
        rows.filter((a) => a.rank <= 3).length,
        fmt(rows.length ? Math.max(...rows.map((a) => a.score ?? a.cash)) : null),
        rows.reduce((n, a) => n + (a.bankruptcies ?? (a.bankrupt ? 1 : 0)), 0),
        rows.reduce((n,a)=>n+(a.deliveryDefaults||0),0),
        rows.length,
      ];
    });
  const precise = (v) =>
    v == null ? '—' : Number(v).toLocaleString('zh-TW', { maximumFractionDigits: 8 });
  return (
    '<div class="panel"><h2>生涯榮譽（正式賽季）</h2>' +
    table(['玩家', '冠軍', '前三', '最高結算資產', '破產', '違約交割', '參與賽季'], stats) +
    '</div>' +
    h
      .map((m) => {
        let rows =
          m.settlementStocks ||
          Object.entries(m.rates || {}).map(([id, price]) => ({
            id,
            name: m.stockNames?.[id] || id,
            price,
          }));
        let detail = ui.openHistoryMonths.has(m.month),
          own = m.results.find((r) => r.u === ui.S.u),
          d = own?.settlement;
        return (
          '<div class="panel"><div class="row between"><h2>' +
          esc(m.month) +
          ' ' +
          (m.month === '2026-12' ? '測試 ' : '') +
          '結算</h2><button data-historymonth="' +
          esc(m.month) +
          '">' +
          (detail ? '收起結算明細' : '展開結算明細') +
          '</button></div>' +
          (m.month === '2026-12' && ui.S.seasons
            ? '<p class="gold">測試紀錄將於 ' + stamp(ui.S.seasons.testPurgeAt) + ' 自動刪除</p>'
            : '') +
          '<p class="muted">排名快照：' +
          (m.source ? stamp(m.source.end) : '無') +
          (m.sources
            ? ' · ' +
              ['NA', 'EU']
                .filter((r) => m.sources[r])
                .map((r) => marketName(r) + ' ' + stamp(m.sources[r].end))
                .join(' · ')
            : '') +
          (m.forced ? ' · 管理員確認結算' : '') +
          '</p>' +
          table(
            ['名次', '玩家', '競賽資產', '最終現金', '報酬率', '破產次數', '違約交割'],
            m.results.map((a, i) => [
              i + 1,
              name(a.u),
              fmt(a.score ?? a.cash),
              fmt(a.cash),
              fmt(((a.score ?? a.cash) / 1000000 - 1) * 100) + '%',
              fmt(a.bankruptcies ?? (a.bankrupt ? 1 : 0)),
              fmt(a.deliveryDefaults||0),
            ]),
          ) +
          (detail
            ? '<h3 style="margin-top:18px">最終股票結算價</h3>' +
              table(
                ['選手', '最終排名', '每股結算價', '玩家持有股數'],
                rows.map((x) => [
                  esc(x.name),
                  x.rank ? '#' + fmt(x.rank) : '—',
                  precise(x.price),
                  fmt(x.shares),
                ]),
              ) +
              '<p class="muted">每股結算價依最終有效排名與結算池計算；實際虛擬元依既定整數分配規則入帳。</p>' +
              (d
                ? '<h3>我的結算帳本</h3><div class="triple">' +
                  metric('結算前現金', fmt(d.initialCash)) +
                  metric('持股結算收入', fmt(d.longPaid)) +
                  (d.lentPaid ? metric('出借結算收入',fmt(d.lentPaid)):'') +
                  metric('空單釋放款', fmt(d.shortReleased)) +
                  metric('空單實付', fmt(d.shortPaid)) +
                  metric('償還銀行', fmt(d.bankPaid)) +
                  metric('破產沒收', fmt(d.forfeited)) +
                  metric('最終現金', fmt(own.cash)) +
                  metric('復活扣除', fmt(own.rescueFunding)) +
                  metric('競賽資產', fmt(own.score)) +
                  '</div>' +
                  table(
                    ['選手', '方向', '股數', '結算價', '入帳／應付', '已實現損益'],
                    d.positions.map((x) => [
                      esc(m.stockNames?.[x.k] || x.k),
                      x.side === 'long' ? '持股' : x.side==='lent'?'出借股票':'空單',
                      fmt(x.q),
                      precise(x.price),
                      signed(x.amount),
                      signed(x.pnl),
                    ]),
                  )
                : '')
            : '') +
          '</div>'
        );
      })
      .join('') +
    (h.length ? '' : empty('目前尚無已結算的正式賽季'))
  );
}
export { history };
