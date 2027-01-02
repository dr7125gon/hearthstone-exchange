import { stock } from '../core/selectors.js';
import { orderLabel, $ } from '../core/format.js';
import { notice } from '../components/notice.js';
import { refresh } from '../core/refresh.js';
import { api } from '../core/api.js';
import { ui } from '../core/state.js';

async function action(route, data, admin = false) {
  if (ui.busy) return;
  ui.busy = true;
  try {
    let j = await api(route, data, admin);
    await refresh(true, true);
    if (j.filled === undefined)
      notice(
        route === 'stock-news'
          ? '消息已發布'
          : route === 'amend-condition'
          ? '條件單已修改'
          : route === 'cancel-condition'
            ? '條件單已撤銷'
            : route === 'cancel'
              ? '委託已撤銷'
              : '操作完成',
        'success',
      );
    else {
      let label = orderLabel({
          side:
            route === 'short'
              ? 'short'
              : route === 'cover'
                ? 'cover'
                : route === 'finance-buy'
                  ? 'finance'
                  : data.side,
        }),
        n = stock(data.k)?.name || '股票';
      let parts = [j.filled > 0 ? '已成交 ' + j.filled + ' 股' : '尚未成交'];
      if (j.remaining) parts.push('已掛單 ' + j.remaining + ' 股');
      if (j.cancelled) parts.push('未成交取消 ' + j.cancelled + ' 股');
      notice(
        (route === 'amend' ? '改單完成｜' : '') + n + ' · ' + label + '｜' + parts.join('，'),
        j.filled > 0 ? 'success' : j.remaining ? 'pending' : 'error',
      );
    }
    return j;
  } catch (e) {
    notice('操作失敗｜' + e.message, 'error');
    if ($('dialog').open) {
      let p = $('modal').querySelector('.modalerror');
      if (p) p.textContent = e.message;
    }
    return null;
  } finally {
    ui.busy = false;
  }
}
export { action };
