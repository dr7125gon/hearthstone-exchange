import { esc, fmt } from '../core/format.js';
import { settlementNotice, rankMovement, lastPrice, priceChange } from '../components/prices.js';
import { ui } from '../core/state.js';
import {
  stocks,
  regionOf,
  marketName,
  table,
  btn,
  rawName,
  tag,
  currentMarket,
  empty,
} from '../core/selectors.js';

function market() {
  let list = stocks()
    .filter(
      (x) =>
        regionOf(x) === ui.marketRegion && x.name.toLowerCase().includes(ui.search.toLowerCase()),
    )
    .sort((a, b) => a.rank - b.rank);
  return (
    settlementNotice() +
    '<div class="panel"><div class="row between"><h2>' +
    marketName(ui.marketRegion) +
    '上市選手 <small>' +
    list.length +
    ' 檔</small></h2><div class="row"><button class="primary" data-marketipo>前往 IPO</button><input id="search" type="search" placeholder="搜尋選手" value="' +
    esc(ui.search) +
    '"></div></div>' +
    (list.length
      ? table(
          [
            '選手／排名',
            '今日名次升降',
            '最新成交價',
            '今日漲跌',
            '最佳買／賣價',
            '預估結算價',
            '成交量',
            '狀態',
          ],
          list.map((x) => [
            btn(rawName(x), 'data-stock="' + x.id + '"') +
              ' <span class="' +
              (x.rank <= 50 ? 'gold' : 'muted') +
              '">#' +
              x.rank +
              '</span>',
            rankMovement(x),
            lastPrice(x),
            priceChange(x),
            fmt(x.book.buy[0]?.price) + ' / ' + fmt(x.book.sell[0]?.price),
            '<span class="positive">' + fmt(x.expected) + '</span>',
            fmt(x.volume),
            tag(
              x.halt || x.ambiguous
                ? '停牌'
                : x.absent
                  ? '榜外觀察'
                  : currentMarket().open === false
                    ? '休市'
                    : currentMarket().fresh
                      ? '交易中'
                      : '快照待更新',
            ),
          ]),
        )
      : empty('目前本市場沒有符合條件的上市股票。可前往本市場 IPO 發起選手上市。')) +
    '<p class="muted">股價與名次變動以台北時間零時前最後成交／有效排名快照為準；沒有可靠昨日資料則顯示 —。</p></div>'
  );
}
export { market };
