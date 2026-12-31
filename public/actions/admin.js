import { action } from './submit.js';
import { refresh } from '../core/refresh.js';
import { api } from '../core/api.js';
import { ui } from '../core/state.js';
import { field, num } from '../core/selectors.js';
import { modal } from '../components/modal.js';
import { $, esc } from '../core/format.js';

$('admin').onclick = () =>
  modal(
    '<h2>管理員後台</h2>' +
      field('管理金鑰', '<input id="adminkey" type="password" autocomplete="off">') +
      field(
        '操作',
        '<select id="adminaction"><option value="inject">造市商注資／回收</option><option value="pool">結算池注資／回收</option><option value="pause">全市場暫停／恢復</option><option value="halt">股票停牌／恢復</option><option value="shares">增發／回收造市庫存</option><option value="resolve">人工確認選手身分／改名</option><option value="settings">調整報價參數</option><option value="quote">重建掛單</option><option value="early-list">提前上市（限無認購）</option><option value="sync">立即同步排行榜</option><option value="replica-pull">交接：擷取已凍結備援帳本</option><option value="settle">確認月底結算</option><option value="reset">重設登入碼</option><option value="audit">查看稽核紀錄</option></select>',
      ) +
      field('金額／股數（負數回收）', '<input id="amount" type="number" value="1000000">') +
      field(
        '股票',
        '<select id="ak">' +
          ui.S.stocks
            .map((x) => '<option value="' + x.id + '">' + esc(x.name) + '</option>')
            .join('') +
          '</select>',
      ) +
      field('確認後的選手名稱（僅身分修正）', '<input id="resolveName">') +
      field(
        '玩家',
        '<select id="au">' +
          ui.S.users
            .map((x) => '<option value="' + x.id + '">' + esc(x.name) + '</option>')
            .join('') +
          '</select>',
      ) +
      '<label><input id="pausevalue" type="checkbox" checked> 暫停（取消勾選即恢復）</label>' +
      field(
        '價差 %',
        '<input id="spread" type="number" min="1" max="30" step="0.1" value="' +
          (ui.S.settings.spread * 100).toFixed(1) +
          '">',
      ) +
      field('每檔基礎股數', num('lot', ui.S.settings.lot)) +
      field('庫存敏感度 ×100', num('sensitivity', Math.round(ui.S.settings.sensitivity * 100))) +
      '<button class="danger" id="adminrun">執行操作</button><pre id="adminresult" style="white-space:pre-wrap;overflow-wrap:anywhere"></pre>',
  );
async function adminAction(b, d) {
  if (b.id === 'adminrun') {
    ui.adminKey = $('adminkey').value;
    let a = $('adminaction').value;
    try {
      if (a === 'audit')
        $('adminresult').textContent = JSON.stringify(
          (await api('admin/audit', undefined, true)).audit,
          null,
          2,
        );
      else if (a === 'replica-pull') {
        if (confirm('確定備援端已停止交易？')) {
          let r = await api('admin/replica-pull', { confirm: '來源已凍結' }, true);
          $('adminresult').textContent = JSON.stringify(r, null, 2);
          await refresh(true, true);
        }
      } else if (confirm('確定執行管理操作？')) {
        let j = await action(
          a === 'reset' ? 'admin/reset' : a === 'sync' ? 'admin/sync' : 'admin/action',
          {
            action: a,
            name: $('resolveName').value,
            amount: +$('amount').value,
            k: $('ak').value,
            u: $('au').value,
            value: $('pausevalue').checked,
            spread: +$('spread').value,
            lot: +$('lot').value,
            sensitivity: +$('sensitivity').value,
          },
          true,
        );
        if (j) $('adminresult').textContent = j.code ? '新登入碼：' + j.code : '操作完成';
      }
    } catch (e) {
      $('adminresult').textContent = e.message;
    }
  }
}
export { adminAction };
