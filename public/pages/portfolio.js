import { tradeTable } from '../components/trades.js';
import { esc, fmt, signed, stamp } from '../core/format.js';
import { ui } from '../core/state.js';
import { empty, tag, btn, metric, table, stock } from '../core/selectors.js';

function portfolio(a, publicOnly = false) {
  if (!a) return empty(ui.S.u ? '此帳號未參與該賽季' : '請先登入');
  return (
    '<div class="panel"><div class="row between"><h2>' +
    esc(a.name) +
    ' ' +
    (a.title ? '<span class="achievement-title">' + esc(a.title) + '</span>' : '') +
    ' ' +
    (a.bankrupt ? tag('已破產') : '') + (a.lifetimeDeliveryDefaults ? ' '+tag('違約交割 ×'+fmt(a.lifetimeDeliveryDefaults)) : '') +
    '</h2>' +
    (publicOnly ? btn('← 玩家排行', 'data-playerback') : '') +
    '</div><div class="triple">' +
    metric('淨資產', fmt(a.equity)) +
    metric('銀行負債', fmt(a.debt || 0)) +
    metric('競賽資產', fmt(a.score ?? a.equity)) +
    metric('本季／生涯破產', fmt(a.bankruptcies || 0) + ' / ' + fmt(a.lifetimeBankruptcies || 0)) +
    metric('本季／生涯違約交割', fmt(a.deliveryDefaults||0)+' / '+fmt(a.lifetimeDeliveryDefaults||0)) +
    metric('預估清算價值', fmt(a.liquid)) +
    metric('現金', fmt(a.cash)) +
    metric('今日總損益', signed(a.dailyPnl)) +
    metric('今日已實現損益', signed(a.dailyRealizedPnl)) +
    metric('未實現損益', signed(a.unrealizedPnl)) +
    '</div><p class="muted">今日總損益＝目前淨資產減去每日期初資產（復活注資不列為收益），已包含浮動損益；今日已實現損益為今天平倉的損益總和，其中部分可能昨日已反映在帳面資產。未實現損益是尚未平倉的浮動損益，持股採最新成交價（無成交採參考價），空單採風險參考價。清算估值以可見買賣掛單與剩餘空單參考價計算，並非保證成交。</p></div><div class="panel"><h2>持股</h2>' +
    table(
      ['股票', '股數', '平均成本', '評價價', '未實現損益', '預估結算價'],
      Object.entries(a.hold).map(([k, q]) => [
        btn(stock(k)?.name || k, 'data-stock="' + k + '"'),
        fmt(q),
        fmt(a.basis?.[k]),
        fmt(a.longPnl?.[k]?.price ?? stock(k)?.last ?? stock(k)?.reference),
        signed(a.longPnl?.[k]?.pnl),
        fmt(stock(k)?.expected),
      ]),
    ) +
    '</div><div class="panel"><h2>融券空單</h2>' +
    table(
      [
        '選手',
        '股數',
        '平均空單價',
        '評價價',
        '未實現損益',
        '自有保證金',
        '鎖定賣出款',
        '強制回補觸發價',
        '日內無券／玩家借券',
        '狀態',
        '操作',
      ],
      Object.entries(a.short).map(([k, z]) => [
        btn(stock(k)?.name || k, 'data-stock="' + k + '"'),
        fmt(z.q),
        fmt(z.entry),
        fmt(a.shortPnl?.[k]?.price ?? stock(k)?.riskReference ?? stock(k)?.reference),
        signed(a.shortPnl?.[k]?.pnl),
        fmt(z.collateral),
        fmt(z.proceeds),
        fmt(Math.ceil((z.proceeds+0.75*z.collateral)/z.q)),
        fmt(z.naked||0)+' / '+fmt(Object.values(z.lenders||{}).reduce((n,q)=>n+q,0)),
        z.riskDeadline&&!z.forced?'<strong class="negative">追繳 <span data-end="'+z.riskDeadline+'"></span></strong>':tag(z.forced ? '強制回補' : '持有'),
        publicOnly ? '—' : btn('追加保證金', 'data-margin="' + k + '"') + (z.naked&&!z.forced ? btn('借券交割','data-borrowstock="'+k+'"') : ''),
      ]),
    ) +
    '</div>' +
    '<div class="panel"><h2>股票出借</h2><p class="muted">選擇願意出借的非融資股票。每日借券費約 0.5%，實際借出後不能賣出，直到對方回補。未出借的額度可隨時取消。</p>'+table(['股票','已出借','願意再出借','操作'],[...new Set([...Object.keys(a.hold),...Object.keys(a.lent||{}),...Object.keys(a.lendOffer||{})])].map(k=>[
    btn(stock(k)?.name||k,'data-stock="'+k+'"'),fmt(a.lent?.[k]||0),publicOnly?'—':fmt(a.lendOffer?.[k]||0),publicOnly?'—':btn('設定出借','data-lendstock="'+k+'"')
    ]))+'</div>'+
    dailyPanel(a) +
    '<div class="panel"><h2>交易紀錄</h2>' +
    tradeTable(
      a.id === ui.S.u && ui.S.myTrades
        ? ui.S.myTrades
        : ui.S.trades.filter((t) => t.buyer === a.id || t.seller === a.id),
      a.id,
    ) +
    '</div>'
  );
}
function dailyPanel(a) {
  let history = (a.daily?.history || []).slice().reverse();
  return (
    '<div class="panel"><h2>每日損益</h2><p class="muted">今日比較基準：' +
    fmt(a.dailyBase) +
    (a.daily?.baseTime ? '（' + stamp(a.daily.baseTime) + '）' : '（早期記錄未保存基準時間）') +
    '。當日首次開始記錄時，以首次觀察到的資產為基準。</p>' +
    table(
      ['日期', '期初資產', '期末／目前資產', '總損益'],
      [
        [esc(a.daily?.date || ui.S.month), fmt(a.dailyBase), fmt(a.equity), signed(a.dailyPnl)],
        ...history.map((d) => [esc(d.date), fmt(d.base), fmt(d.close), signed(d.pnl)]),
      ],
    ) +
    '</div>'
  );
}
export { portfolio };
