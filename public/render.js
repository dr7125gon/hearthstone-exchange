import { updateClock } from './components/clock.js';
import { history } from './pages/history.js';
import { achievementPage } from './pages/achievements.js';
import { players } from './pages/players.js';
import { ordersPage } from './pages/orders.js';
import { bankPage, bankWarning } from './pages/bank.js';
import { portfolio } from './pages/portfolio.js';
import { ipos } from './pages/ipo.js';
import { market } from './pages/market.js';
import { detail, maxCalc, preview } from './pages/stock.js';
import { me, currentMarket, marketName, metric, stock } from './core/selectors.js';
import { $, esc, stamp, fmt, signed } from './core/format.js';
import { ui } from './core/state.js';

const previous = new WeakMap();
function patch(element, html, key = '') {
  const last = previous.get(element);
  if (last?.html === html && last.key === key) return;
  element.innerHTML = html;
  previous.set(element, { html, key });
}

function render() {
  if (!ui.S) return;
  let formState =
    ui.page === 'market' && ui.selected && ui.renderedStock === ui.selected && $('side')
      ? Object.fromEntries(
          ['side', 'type', 'price', 'q', 'trigger', 'target', 'maxrange'].map((k) => [
            k,
            $(k)?.value,
          ]),
        )
      : null;
  let a = me(),
    m = currentMarket();
  let bar = $('seasonbar');
  if (ui.S.seasons) {
    bar.hidden = false;
    let meta = ui.S.seasons;
    let opts =
      '<option value="auto"' +
      (ui.seasonChoice === 'auto' ? ' selected' : '') +
      '>依市場自動切換賽季</option>' +
      meta.active
        .map(
          (x) =>
            '<option value="' +
            esc(x.month) +
            '"' +
            (ui.seasonChoice === x.month ? ' selected' : '') +
            '>' +
            esc(x.month) +
            (x.month === meta.current ? ' 新賽季' : ' 上一賽季') +
            '</option>',
        )
        .join('');
    patch(
      bar,
      '<div class="row between"><label class="row">資產帳本 <select id="seasonSelect">' +
        opts +
        '</select></label><strong>目前查看 ' +
        esc(ui.S.month) +
        ' 賽季</strong></div><p class="muted">亞股 00:00 · 歐股 07:00 · 美股 16:00（台灣時間）；新舊賽季資產完全獨立。全季最終結算：' +
        stamp(ui.S.cutoff) +
        (ui.S.test ? '；測試結果保留至 ' + stamp(meta.testPurgeAt) : '') +
        '</p>' +
        meta.active
          .filter((x) => x.settlementError)
          .map((x) => '<p class="gold">' + esc(x.month + ' ' + x.settlementError) + '</p>')
          .join(''),
    );
  }
  $('season').textContent =
    marketName(ui.marketRegion) +
    ' · ' +
    ui.S.month +
    ' · ' +
    (ui.S.test ? '測試賽季' : '正式賽季');
  $('status').textContent =
    (ui.S.replicationRole === 'standby'
      ? '備援待命・同步中'
      : ui.S.paused || ui.S.settled || m.open === false
        ? '休市'
        : '● 市場開放') +
    (m.convergence > 0 && m.open ? ' · 結算日' : '') +
    (a?.bankrupt ? ' · 已破產，請前往銀行復活' : a?.marginCall ? ' · ⚠ 銀行追繳中' : '') +
    ' | ' +
    marketName(ui.marketRegion) +
    '快照 ' +
    (m.source ? stamp(m.source.end) : '等待中') +
    (!m.fresh && m.open !== false ? ' · 資料等待更新' : '') +
    (m.open === false && ui.S.now >= m.cutoff ? ' · 排名凍結' : '') +
    (m.error ? ' · ' + m.error : '') +
    (ui.S.error && ui.S.error !== m.error && ui.S.error.includes('缺最終快照')
      ? ' · ' + ui.S.error
      : '');
  $('account').textContent = ui.S.u ? (ui.S.accounts[ui.S.u] || '帳號') + ' ▾' : '登入 / 註冊';
  patch(
    $('metrics'),
    metric('我的淨資產', fmt(a?.equity)) +
      metric('可用現金', fmt(a?.available)) +
      metric(
        '今日總損益',
        signed(a?.dailyPnl) +
          (a?.dailyBase > 0
            ? ' <small>(' + signed((a.dailyPnl / a.dailyBase) * 100) + '%)</small>'
            : ''),
      ) +
      metric('未實現損益', signed(a?.unrealizedPnl)),
  );
  $('title').textContent = {
    market: marketName(ui.marketRegion) + '市場行情',
    ipo: marketName(ui.marketRegion) + '新股認購 IPO',
    portfolio: '我的資產',
    bank: '銀行',
    orders: '委託',
    players: '玩家排行',
    achievements: '成就與稱號',
    history: '歷史賽季',
  }[ui.page];
  document.querySelectorAll('nav button').forEach((b) => {
    b.classList.toggle(
      'active',
      b.dataset.region
        ? b.dataset.region === ui.marketRegion && (ui.page === 'market' || ui.page === 'ipo')
        : b.dataset.page === ui.page,
    );
    if (b.dataset.page === 'ipo') b.textContent = marketName(ui.marketRegion) + ' IPO';
    if (b.dataset.page === 'orders')
      b.textContent = '委託' + (ui.S.orders.length ? ' (' + ui.S.orders.length + ')' : '');
  });
  const html =
    ui.page === 'market'
      ? ui.selected
        ? detail(stock(ui.selected))
        : market()
      : ui.page === 'ipo'
        ? ipos()
        : ui.page === 'portfolio'
          ? portfolio(a)
          : ui.page === 'bank'
            ? bankPage(a)
            : ui.page === 'orders'
              ? ordersPage()
              : ui.page === 'players'
                ? ui.player
                  ? portfolio(
                      ui.S.users.find((x) => x.id === ui.player),
                      true,
                    )
                  : players()
                : ui.page === 'achievements'
                  ? achievementPage(a)
                  : history();
  patch(
    $('content'),
    (a?.marginCall && ui.page !== 'bank' ? bankWarning(a) : '') + html,
    JSON.stringify([ui.S.month, ui.S.u, ui.page, ui.selected, ui.player, ui.marketRegion]),
  );
  updateClock();
  ui.renderedStock = ui.page === 'market' ? ui.selected : null;
  if (ui.selected && ui.page === 'market' && $('side')) {
    if (formState)
      for (let [k, v] of Object.entries(formState)) if ($(k) && v != null) $(k).value = v;
    maxCalc();
    preview();
  }
}
export { render };
