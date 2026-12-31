import { keyedRows, part, rowHTML } from '../core/parts.js';
import { fmt } from '../core/format.js';
import { rankMovement, lastPrice, priceChange } from '../components/prices.js';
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

function market(host, notice) {
  part(
    host,
    [ui.marketRegion],
    () =>
      '<div data-notice style="display:contents"></div><div class="panel"><div class="row between"><h2>' +
      marketName(ui.marketRegion) +
      '上市選手 <small data-count></small></h2><div class="row"><button class="primary" data-marketipo>前往 IPO</button><input id="search" type="search" placeholder="搜尋選手"></div></div>' +
      table(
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
        [],
      ) +
      empty('目前本市場沒有符合條件的上市股票。可前往本市場 IPO 發起選手上市。') +
      '<p class="muted">股價與名次變動以台北時間零時前最後成交／有效排名快照為準；沒有可靠昨日資料則顯示 —。</p></div>',
  );
  part(host.querySelector('[data-notice]'), [notice], () => notice);
  const input = host.querySelector('#search');
  if (input.value !== ui.search) input.value = ui.search;
  const query = ui.search.toLowerCase(),
    m = currentMarket();
  const list = stocks()
    .filter((x) => regionOf(x) === ui.marketRegion && x.name.toLowerCase().includes(query))
    .sort((a, b) => a.rank - b.rank);
  const count = host.querySelector('[data-count]');
  if (count.textContent !== list.length + ' 檔') count.textContent = list.length + ' 檔';
  host.querySelector('.scroll').hidden = !list.length;
  host.querySelector('.blank').hidden = !!list.length;
  keyedRows(
    host.querySelector('tbody'),
    list,
    (x) => x.id,
    (row, x) => {
      part(row, [x, m.fresh, m.open], () =>
        rowHTML([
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
      );
    },
  );
}
export { market };
