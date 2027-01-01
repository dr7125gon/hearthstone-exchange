import { esc, fmt } from '../core/format.js';
import { ui } from '../core/state.js';
import { settlementNotice } from '../components/prices.js';
import {
  currentMarket,
  regionOf,
  rawName,
  btn,
  tag,
  marketName,
  table,
  empty,
} from '../core/selectors.js';

function ipos() {
  if (currentMarket().open === false) return settlementNotice();
  let m = currentMarket(),
    ongoing = ui.S.ipos.filter(
      (i) => regionOf(i) === ui.marketRegion && ['open', 'pending'].includes(i.status),
    ),
    local = ui.S.stocks.filter((x) => regionOf(x) === ui.marketRegion);
  let possible = ui.S.candidates.filter(
    (c) =>
      regionOf(c) === ui.marketRegion &&
      !local.some((x) => rawName(x) === c.name && ['live', 'ipo'].includes(x.status)) &&
      !ongoing.some((x) => rawName(x) === c.name) &&
      c.rank <= (local.some((x) => rawName(x) === c.name && x.status === 'delisted') ? 500 : 200) &&
      c.name.toLowerCase().includes(ui.search.toLowerCase()),
  );
  let proposeButton = (c, label) =>
    m.fresh ? btn(label, 'data-propose="' + esc(c) + '"') : tag('等待最新快照');
  return (
    '<div class="panel"><div class="row between"><h2>' +
    marketName(ui.marketRegion) +
    '進行中的 IPO</h2><button data-marketback>返回' +
    marketName(ui.marketRegion) +
    '行情</button></div>' +
    (ongoing.length
      ? table(
          ['選手', '狀態', '認購／發起', '預估上市價', '操作'],
          ongoing.map((i) => [
            esc(rawName(i)),
            i.status === 'open'
              ? '<span class="countdown" data-end="' + i.end + '">—</span>'
              : tag('等待共同發起'),
            i.status === 'open'
              ? '底價 ' + fmt(i.floor) + ' · ' + fmt(i.demand) + ' / 5,000 股'
              : i.votes.length + ' / ' + (ui.S.test ? 1 : 2) + ' 人',
            i.status === 'open'
              ? '<strong class="gold">' +
                fmt(i.indicativePrice ?? i.floor) +
                '</strong><small class="muted"> · 預估成交 ' +
                fmt(i.indicativeAllocated ?? Math.min(i.demand, 5000)) +
                ' 股</small>'
              : '—',
            i.status === 'open'
              ? btn('認購／修改', 'data-bid="' + i.id + '"')
              : proposeButton(rawName(i), '共同發起'),
          ]),
        )
      : empty('目前此市場沒有進行中的認購')) +
    '<p class="muted">認購參考價依實際出價與認購量即時更新；出價低於最終統一成交價則不會獲配。未認購以低底價開盤，不虛構成交。</p></div><div class="panel"><div class="row between"><h2>可發起上市</h2><input id="search" type="search" placeholder="搜尋名稱" value="' +
    esc(ui.search) +
    '"></div>' +
    (possible.length
      ? table(
          ['排名', '選手', '最低認購價', '操作'],
          possible.map((c) => [
            '#' + c.rank,
            esc(c.name),
            fmt(c.ipoFloor),
            c.ambiguous ? tag('同名，禁止上市') : proposeButton(c.name, '免費發起 IPO'),
          ]),
        )
      : empty(m.fresh ? '目前沒有可發起上市的選手' : '等待本區第一份有效排行榜快照')) +
    '</div>'
  );
}
export { ipos };
