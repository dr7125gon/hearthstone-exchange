import { updateClock } from '../components/clock.js';
import { render } from '../render.js';
import { $, fmt } from './format.js';
import { api } from './api.js';
import { ui } from './state.js';
import { notice } from '../components/notice.js';

let seenTrade = 0,
  seenConditions = new Map(),
  seenUser = null,
  seenMonth = null,
  refreshSeq = 0;
function fillNotices(d, silent) {
  let own = d.myTrades || d.trades.filter((t) => t.buyer === d.u || t.seller === d.u),
    same = seenUser === d.u && seenMonth === d.month;
  let next = own.reduce((n, t) => Math.max(n, Number(t.id)), 0);
  if (same && d.u && !silent) {
    let latest = own.filter((t) => Number(t.id) > seenTrade);
    let failed = d.conditions.filter(
      (c) => c.status === 'failed' && seenConditions.get(c.id) === 'waiting',
    );
    if (latest.length) {
      let qty = latest.reduce((n, t) => n + t.q, 0),
        names = [...new Set(latest.map((t) => d.stocks.find((s) => s.id === t.k)?.name || t.k))];
      notice(
        '委託成交｜' + names.join('、') + '，共 ' + qty + ' 股（' + latest.length + ' 筆）',
        'success',
      );
    }
    if (failed.length)
      notice('條件單未成交｜' + failed.map((c) => c.error || '委託失敗').join('、'), 'error');
  }
  seenUser = d.u;
  seenMonth = d.month;
  seenTrade = same ? Math.max(seenTrade, next) : next;
  seenConditions = new Map(d.conditions.map((c) => [c.id, c.status]));
}
const POLL_MS = 60000,
  MAX_POLL_MS = 300000;
let refreshInFlight = 0,
  lastRefreshAttempt = 0,
  nextPollMs = POLL_MS;
async function refresh(force = false, silent = false) {
  if (
    !force &&
    (ui.busy || refreshInFlight || document.hidden || Date.now() - lastRefreshAttempt < nextPollMs)
  )
    return;
  let seq = ++refreshSeq;
  refreshInFlight++;
  lastRefreshAttempt = Date.now();
  try {
    let d = await api(
      'state?' +
        (ui.seasonChoice === 'auto'
          ? 'region=' + ui.marketRegion
          : 'season=' + encodeURIComponent(ui.seasonChoice)),
    );
    if (seq !== refreshSeq) return;
    nextPollMs = POLL_MS;
    if (
      ui.seasonChoice !== 'auto' &&
      d.seasons &&
      !d.seasons.active.some((x) => x.month === ui.seasonChoice)
    )
      ui.seasonChoice = 'auto';
    if (ui.S && ui.S.month !== d.month) {
      ui.selected = null;
      ui.player = null;
      ui.renderedStock = null;
      if ($('dialog').open) $('dialog').close();
    }
    fillNotices(d, silent);
    ui.S = d;
    let bidButton = $('dialog').open && $('modal').querySelector('[data-sendbid]'),
      ipoCurrent = bidButton && ui.S.ipos.find((i) => i.id === bidButton.dataset.sendbid);
    if (ipoCurrent && $('ipoIndicative'))
      $('ipoIndicative').innerHTML =
        '目前預估上市價 <strong class="gold">' +
        fmt(ipoCurrent.indicativePrice ?? ipoCurrent.floor) +
        '</strong> · 已認購 ' +
        fmt(ipoCurrent.demand) +
        ' / 5,000 股';
    let signature = JSON.stringify([
      ui.S.month,
      ui.S.seasons,
      ui.S.source,
      ui.S.error,
      ui.S.markets,
      ui.S.candidates,
      ui.S.paused,
      ui.S.settled,
      ui.S.convergence > 0,
      ui.S.stocks,
      ui.S.users,
      ui.S.ipos,
      ui.S.orders,
      ui.S.conditions,
      ui.S.trades,
      ui.S.history,
      ui.S.achievements,
      ui.S.activeTitle,
    ]);
    if (force || signature !== ui.lastRefresh) {
      if (
        force ||
        !$('content').contains(document.activeElement) ||
        document.activeElement.tagName === 'BUTTON'
      ) {
        ui.lastRefresh = signature;
        render();
      } else updateClock();
    } else updateClock();
  } catch (e) {
    if (seq === refreshSeq) {
      nextPollMs = Math.min(MAX_POLL_MS, nextPollMs * 2);
      notice('無法連線：' + e.message, 'error');
    }
  } finally {
    refreshInFlight--;
  }
}
export { refresh };
