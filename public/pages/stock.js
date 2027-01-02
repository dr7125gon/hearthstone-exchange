import { part } from '../core/parts.js';
import { tradeTable } from '../components/trades.js';
import { chart } from '../components/chart.js';
import { rankMovement, lastPrice, priceChange } from '../components/prices.js';
import { fmt, signed, esc, $, w, stamp } from '../core/format.js';
import { ui } from '../core/state.js';
import {
  me,
  empty,
  currentMarket,
  btn,
  table,
  field,
  num,
  stock,
  stocks,
} from '../core/selectors.js';

function tradingPosition(x) {
  let a = me();
  if (!a) return '<p class="muted">登入後可查看自己的持倉。</p>';
  let hold = a.hold[x.id] || 0,
    z = a.short[x.id],
    short = z?.q || 0;
  let orders = ui.S.orders.filter((o) => o.k === x.id);
  let sellLocked = orders
      .filter((o) => o.side === 'sell' && o.kind !== 'short')
      .reduce((n, o) => n + o.q, 0),
    coverLocked = orders.filter((o) => o.kind === 'cover').reduce((n, o) => n + o.q, 0);
  return (
    '<div class="panel" style="padding:12px;margin:12px 0;background:#0f1926"><div class="row between"><strong>我的持倉</strong><small>可用資金 ' +
    fmt(a.available) +
    '</small></div><div class="row between" style="margin-top:8px"><span>持股 <strong>' +
    fmt(hold) +
    ' 股</strong></span><span>可賣 ' +
    fmt(Math.max(0, hold - sellLocked)) +
    ' 股</span></div>' +
    (hold
      ? '<small>均價 ' +
        fmt(a.basis?.[x.id]) +
        ' · 未實現損益 ' +
        signed(a.longPnl?.[x.id]?.pnl) +
        '</small>'
      : '') +
    '<div class="row between" style="margin-top:8px"><span>放空 <strong>' +
    fmt(short) +
    ' 股</strong></span><span>可回補 ' +
    fmt(Math.max(0, short - coverLocked)) +
    ' 股</span></div>' +
    (short
      ? '<small>均價 ' +
        fmt(z.entry) + (z.naked?' · 日內無券 '+fmt(z.naked)+' 股':'') +
        ' · 未實現損益 ' +
        signed(a.shortPnl?.[x.id]?.pnl) +
        ' · 強制回補觸發價 ' + fmt(Math.ceil((z.proceeds + 0.75*z.collateral)/z.q)) + (z.riskDeadline ? ' · <strong class="negative">追繳剩餘 <span data-end="'+z.riskDeadline+'"></span></strong>' : '') +
        '</small>'
      : '') +
    '</div>'
  );
}
function detail(host, x, notice) {
  const open = currentMarket().open !== false;
  if (!x || !open) {
    part(host, [x, notice, ui.S.trades], () =>
      !x
        ? empty('股票不存在')
        : notice +
          '<div class="panel">' +
          btn('← 市場行情', 'data-back') +
          '<h2>' +
          esc(x.name) +
          ' #' +
          x.rank +
          '</h2><p>最終名次與持倉已凍結；預估結算價 ' +
          fmt(x.expected) +
          '</p>' +
          chart(x) +
          '</div>',
    );
    return;
  }
  part(
    host,
    [x.id],
    () =>
      '<div data-notice style="display:contents"></div><div class="row" data-heading></div><div class="grid" style="margin-top:15px"><div><div class="panel"><div data-price style="display:contents"></div><div data-chart style="display:contents"></div></div><div class="panel"><h2>委託簿</h2><div data-book style="display:contents"></div></div><div class="panel stock-news"><h2>最新消息</h2><small>股東發布的遊戲內消息，非官方公告；身分依發文時持股決定。</small><div data-news-compose></div><div data-news-list></div></div></div><div><div class="panel"><h2>下單</h2><small data-supply></small><div data-position style="display:contents"></div>' +
      field(
        '操作',
        '<select id="side"><option value="buy">買入</option><option value="sell">賣出</option><option value="short">融券放空</option><option value="intraday">無券當沖放空</option><option value="cover">融券回補</option></select>',
      ) +
      field(
        '委託方式',
        '<select id="type"><option value="limit">限價單</option><option value="market">市價單</option></select>',
      ) +
      field('委託價格', num('price', x.book.sell[0]?.price || x.reference)) +
      field('股數', num('q', 10)) +
      '<button class="primary max" id="trade">送出委託</button><button class="max" id="financeTrade" style="margin-top:8px">融資買入（自備約一半）</button><p class="muted" id="estimate">以現有掛單為準，未必全部成交。</p><details><summary>進階交易功能</summary>' +
      field(
        '條件',
        '<select id="trigger"><option value="above">最新成交價 ≥</option><option value="below">最新成交價 ≤</option><option value="rankup">排名進入前</option><option value="rankdown">排名跌出</option></select>',
      ) +
      field('觸發數值', num('target', 50)) +
      '<button id="condition">建立條件單</button><p class="muted">觸發時才檢查資金及持股，不保證成交。</p></details></div><div class="panel"><h2>爐石股市分析師麥斯</h2><p class="muted">假設現在結算，只改變此選手的名次。</p><div class="row between"><span>假設最終排名</span><strong id="maxrank">#' +
      x.rank +
      '</strong></div><input id="maxrange" type="range" min="1" max="2001" value="' +
      Math.min(2001, x.rank) +
      '"><div class="row">' +
      [1, 10, 50, 51, 100, 200, 500, 2001]
        .map((r) => btn(r === 2001 ? '榜外' : '#' + r, 'data-rank="' + r + '"'))
        .join('') +
      '</div><p><small>預估每股結算價</small><br><strong class="big positive" id="maxprice">—</strong></p><div class="muted" id="maxprofit">—</div></div>' +
      '</div></div><div class="panel"><h2>最近成交</h2><div data-recent style="display:contents"></div></div>',
  );
  const slot = (name) => host.querySelector('[data-' + name + ']');
  part(slot('notice'), [notice], () => notice);
  part(
    slot('heading'),
    [x.rank, x.name, x.rankChange, x.previousRank],
    () =>
      btn('← 市場行情', 'data-back') +
      '<span class="tag">#' +
      x.rank +
      '</span>' +
      rankMovement(x) +
      '<h2 style="margin:0">' +
      esc(x.name) +
      '</h2>',
  );
  part(
    slot('price'),
    [x.last, x.dailyChange, x.dailyChangePct, x.previousClose, x.reference, x.riskReference, x.priceLimit],
    () =>
      '<div class="row between"><div><small>最新成交價</small><div class="big">' +
      lastPrice(x) +
      '</div><div>' +
      priceChange(x) +
      ' <small>昨收 ' +
      fmt(x.previousClose) +
      '</small></div></div><div><small>造市參考價</small><div class="big">' +
      fmt(x.reference) +
      '</div></div><div><small>風險參考價</small><div class="big">' + fmt(x.riskReference??x.reference) + '</div></div></div>'+(x.priceLimit?'<div class="row between"><span class="negative">跌停 '+fmt(x.priceLimit.lower)+'</span><small>今日基準 '+fmt(x.priceLimit.base)+'</small><span class="positive">漲停 '+fmt(x.priceLimit.upper)+'</span></div>':'<small>未限制漲跌幅</small>')+'<h3>最近成交走勢</h3>',
  );
  part(slot('chart'), [ui.S.trades, x.id], () => chart(x));
  part(slot('book'), [x.book], () =>
    table(
      ['賣價', '數量', '買價', '數量'],
      Array.from({ length: 5 }, (_, i) => [
        '<span class="negative">' + fmt(x.book.sell[i]?.price) + '</span>',
        fmt(x.book.sell[i]?.q),
        '<span class="positive">' + fmt(x.book.buy[i]?.price) + '</span>',
        fmt(x.book.buy[i]?.q),
      ]),
    ),
  );
  const shares = me()?.hold?.[x.id] || 0;
  const canPost = !!me() && !me().bankrupt && shares >= 10 && x.status === 'live' && !ui.S.paused;
  part(slot('news-compose'), [canPost, !!me(), ui.S.paused], () => canPost
    ? '<label class="field">發布消息<textarea id="stockNewsText" rows="3" maxlength="280" placeholder="分享選手近況、股價觀察或股東看法"></textarea></label><button class="primary" id="postStockNews">發布消息</button><small> 每分鐘一則，最多 280 字。</small>'
    : '<p class="muted">'+(ui.S.paused?'交易所暫停服務。':!me()?'登入並持有本股至少 10 股，即可發布消息。':'持有本股至少 10 股，即可發布消息。')+'</p>');
  part(slot('news-list'), [x.news], () => (x.news || []).length
    ? '<div class="news-list">'+x.news.map(n => '<article class="news-item"><div class="row between"><strong><span class="news-role">'+esc(n.role)+'</span> '+esc(n.name)+'</strong><small>'+esc(stamp(n.t))+'</small></div><p>'+esc(n.text)+'</p><small>發文時持股 '+fmt(n.shares)+' 股</small></article>').join('')+'</div>'
    : '<p class="muted">目前還沒有消息。</p>');
  part(
    slot('supply'),
    [x.inventory, x.loaned,x.borrowLimit,x.borrowAvailable,x.makerLoaned,x.intradayUnlimited,x.intradayAvailable,x.playerLendAvailable],
    () => '實際庫存 ' + fmt(x.inventory) + ' 股 · 已借出 ' + fmt(x.makerLoaned??x.loaned) + ' 股／上限 ' + fmt(x.borrowLimit) + ' 股 · 可新增借券 ' + fmt(x.borrowAvailable) + ' 股 · 玩家願出借 '+fmt(x.playerLendAvailable||0)+' 股 · '+(x.intradayUnlimited?'無券當沖不限量':'無券當沖可用 '+fmt(x.intradayAvailable)+' 股')+'｜免手續費',
  );
  part(slot('position'), [me(), ui.S.orders, x.id, x.reference, x.borrowAvailable], () => tradingPosition(x));
  part(slot('recent'), [ui.S.trades, ui.S.accounts, x.name], () =>
    tradeTable(ui.S.trades.filter((t) => t.k === x.id)),
  );
}
function qfix() {
  if ($('price')) $('price').disabled = $('type').value === 'market';
}
function preview() {
  if (!$('estimate')) return;
  let x = stock(ui.selected),
    side = $('side').value,
    type = $('type').value;
  qfix();
  if ($('financeTrade')) {
    $('financeTrade').hidden = side !== 'buy';
    $('financeTrade').disabled = !me() || !!me().marginCall || me().bankrupt;
  }
  const isShort=side==='short'||side==='intraday';
  let q = Math.max(0, +$('q').value || 0),
    price = +$('price').value || 0;
  const a = me();
  const locked = ui.S.orders.filter(o => o.k === x.id);
  const shares = side === 'intraday' ? (x.borrowAvailable>0?0:x.intradayUnlimited?Infinity:x.intradayAvailable??0) : side === 'short' ? (x.borrowAvailable ?? x.inventory) :
    side === 'sell' && a ? Math.max(0,(a.hold[x.id] || 0)-locked.filter(o=>o.side==='sell'&&o.kind!=='short').reduce((n,o)=>n+o.q,0)) :
    side === 'cover' && a ? Math.max(0,(a.short[x.id]?.q || 0)-locked.filter(o=>o.kind==='cover').reduce((n,o)=>n+o.q,0)) : Infinity;
  const cash = (isShort || side === 'buy') && a ? Math.max(0,a.available) : Infinity;
  const limitMax = Math.min(shares, (isShort || side === 'buy') && a && price>0 ? Math.floor(cash/price) : Infinity);
  let left = Math.min(q, shares), total = 0, filled=0;
  let book = x.book[side === 'buy' || side === 'cover' ? 'sell' : 'buy'];
  for (let o of book) {
    if (type === 'limit' && (['buy', 'cover'].includes(side) ? o.price > price : o.price < price))
      break;
    let n = Math.min(left, o.q, Math.floor(Math.max(0,cash-total)/o.price));
    total += n * o.price;
    left -= n;
    filled += n;
    if (!left) break;
  }
  $('estimate').textContent =
    '依可見掛單估計可成交 ' +
    fmt(filled) +
    ' 股，金額 ' +
    fmt(total) +
    '，均價 ' +
    fmt(filled ? total / filled : null) +
    '。' + (type==='limit' && Number.isFinite(limitMax) ? '目前最多可委託 '+fmt(limitMax)+' 股。' : '') +
    (side === 'intraday' ? '午夜前須回補或借到玩家券，否則記違約交割並強制回補。' : side === 'short'
      ? '市價放空可部分成交，未成交餘量取消；限價放空可等待買方，須保留同額自有資金。'
      : '市價未成交餘量取消，限價可繼續掛單；未扣除自己的掛單，實際以撮合結果為準。');
}
function maxCalc() {
  let el = $('maxrange');
  if (!el) return;
  let x = stock(ui.selected),
    r = +el.value;
  let holdings = (k) => ui.S.users.reduce((n, a) => n + (a.hold[k] || 0), 0);
  let denominator = stocks().reduce(
    (n, y) =>
      n +
      holdings(y.id) *
        (y.id === x.id ? (r <= 2000 ? w(r) : 0) : y.absent || y.ambiguous ? 0 : w(y.rank)),
    0,
  );
  let weight = r <= 2000 ? w(r) : 0;
  let v = weight
    ? Math.min(ui.S.settlementCap ?? 1500, ui.S.pool / (denominator || weight)) * weight
    : 0;
  $('maxrank').textContent = r === 2001 ? '榜外' : '#' + r;
  $('maxprice').textContent = fmt(v);
  $('maxprofit').textContent =
    '持有 ' +
    fmt(me()?.hold[x.id] || 0) +
    ' 股，預估收入 ' +
    fmt(v * (me()?.hold[x.id] || 0)) +
    '；' +
    (r <= 50 ? '前50名三倍加成' : '未取得前50加成') +
    (x.last ? '；相對最新成交價 ' + fmt((v / x.last - 1) * 100) + '%' : '');
}
export { detail, maxCalc, preview };
