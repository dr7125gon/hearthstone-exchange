import { adminAction } from './admin.js';
import { authAction } from './auth.js';
import { tradeAction } from './trade.js';
import { bankAction } from './bank.js';
import { updateClock } from '../components/clock.js';
import { action } from './submit.js';
import { notice } from '../components/notice.js';
import { render } from '../render.js';
import { maxCalc, preview } from '../pages/stock.js';
import { field, stock, num, regionOf } from '../core/selectors.js';
import { modal } from '../components/modal.js';
import { switchPage } from './navigation.js';
import { refresh } from '../core/refresh.js';
import { ui } from '../core/state.js';
import { $, esc, orderLabel, fmt } from '../core/format.js';

$('nav').addEventListener('click', (e) => {
  let b = e.target.closest('button');
  if (!b) return;
  if (b.dataset.region) {
    ui.marketRegion = b.dataset.region;
    ui.seasonChoice = 'auto';
    ui.page = 'market';
    ui.selected = null;
    ui.player = null;
    ui.search = '';
    refresh(true, true);
  } else if (b.dataset.page) {
    switchPage(b.dataset.page);
    if(ui.S?.publicSnapshotAt && ['portfolio','bank','orders','achievements','ipo'].includes(b.dataset.page))
      refresh(true,true);
  }
});
$('close').onclick = () => $('dialog').close();
$('account').onclick = () => {
  if (ui.S?.u) {
    modal('<h2>' + esc(ui.S.accounts[ui.S.u] || '帳號') + '</h2><button id="logout">登出</button>');
    return;
  }
  modal(
    '<h2>帳號登入</h2>' +
      field('自訂帳號', '<input id="loginname" autocomplete="username">') +
      field(
        '系統登入碼（不是你的私人密碼）',
        '<input id="logincode" autocomplete="off" type="password">',
      ) +
      '<div class="row"><button class="primary" id="login">登入</button><button id="register">建立新帳號</button></div><p class="muted">註冊只需帳號；專用登入碼由系統產生，請妥善保存。</p>',
  );
};
document.addEventListener('input', (e) => {
  if (e.target.id === 'maxrange') maxCalc();
  if (['side', 'type', 'price', 'q'].includes(e.target.id)) preview();
  if (e.target.id === 'achSearch') {
    ui.achievementSearch = e.target.value;
    let start = e.target.selectionStart;
    render();
    $('achSearch')?.focus();
    try {
      $('achSearch').setSelectionRange(start, start);
    } catch {}
  }
  if (e.target.id === 'search') {
    ui.search = e.target.value;
    let start = e.target.selectionStart;
    render();
    $('search')?.focus();
    try {
      $('search').setSelectionRange(start, start);
    } catch {}
  }
});
let editingOrder = null;
function editOrderDialog(o, condition = false) {
  if (!o) {
    notice('委託已變動，請重新整理', 'error');
    return;
  }
  editingOrder = { ...o, condition };
  let market = condition && o.type === 'market';
  modal(
    '<h2>修改' +
      (condition ? '條件單' : '委託') +
      '</h2><p>' +
      esc(stock(o.k)?.name || o.k) +
      ' · ' +
      esc(orderLabel(o)) +
      '</p>' +
      field(condition ? '委託股數' : '剩餘股數（不含已成交）', num('editQty', o.q)) +
      (market
        ? '<p class="muted">市價條件單只可修改股數。</p>'
        : field('限價', num('editPrice', o.price))) +
      '<p class="muted">' +
      (condition
        ? '觸發條件不變；觸發時重新檢查資金及庫存。'
        : '同價減量保留排隊順位；改價或增量重新排隊。若委託已變動，修改會被拒絕。') +
      '</p><button class="primary max" id="confirmEditOrder">確認改單</button>',
  );
}
document.addEventListener('change', (e) => {
  if (e.target.id === 'seasonSelect') {
    ui.seasonChoice = e.target.value;
    ui.selected = null;
    ui.player = null;
    ui.search = '';
    refresh(true, true);
    return;
  }
  if (e.target.id === 'achFilter') {
    ui.achievementFilter = e.target.value;
    render();
  }
  if (e.target.id === 'achCategory') {
    ui.achievementCategory = e.target.value;
    render();
  }
  if (['side', 'type', 'price', 'q'].includes(e.target.id)) preview();
});
document.addEventListener('click', async (e) => {
  let b = e.target.closest('button');
  if (!b) return;
  let d = b.dataset;
  if (b.id === 'postStockNews') {
    const input = $('stockNewsText'), value = input?.value.trim();
    if (!value) { notice('請輸入消息內容', 'error'); return; }
    b.disabled = true;
    try {
      if (await action('stock-news', { k: ui.selected, text: value }) && input)
        input.value = '';
    } finally { b.disabled = false; }
    return;
  }

  if(d.borrowstock){await action('borrow-stock',{k:d.borrowstock});return;}
  if(d.lendstock){
    const k=d.lendstock, a=ui.S.users.find(x=>x.id===ui.S.u);
    modal('<h2>設定股票出借</h2><p>'+esc(stock(k)?.name||k)+'：0 股取消未借出的額度。</p>'+field('願意出借股數','<input id="lendQty" type="number" min="0" step="1" value="'+(a?.lendOffer?.[k]||0)+'">')+'<button data-send-lend="'+k+'">確認設定</button>');
    return;
  }
  if(d.sendLend){if(await action('lend-offer',{k:d.sendLend,q:+$('lendQty').value}))$('dialog').close();return;}
  if (b.id === 'toggleInactiveAch') {
    ui.showInactiveAchievements = !ui.showInactiveAchievements;
    render();
  }
  if (d.historymonth) {
    if (ui.openHistoryMonths.has(d.historymonth)) ui.openHistoryMonths.delete(d.historymonth);
    else ui.openHistoryMonths.add(d.historymonth);
    render();
  }
  if ('title' in d) await action('title', { title: d.title });
  if ('marketipo' in d) switchPage('ipo');
  if ('marketback' in d) switchPage('market');
  if (d.stock) {
    ui.page = 'market';
    ui.selected = d.stock;
    ui.marketRegion = regionOf(stock(ui.selected));
    render();
  }
  if ('back' in d) {
    ui.selected = null;
    render();
  }
  if (d.player) {
    ui.player = d.player;
    render();
  }
  if ('playerback' in d) {
    ui.player = null;
    render();
  }
  if (d.rank) {
    $('maxrange').value = d.rank;
    maxCalc();
  }
  if (d.propose) await action('propose', { name: d.propose, region: ui.marketRegion });
  if (d.bid) {
    let i = ui.S.ipos.find((a) => a.id === d.bid);
    modal(
      '<h2>' +
        esc(i.name) +
        ' IPO</h2><p class="countdown" data-end="' +
        i.end +
        '"></p><p id="ipoIndicative">目前預估上市價 <strong class="gold">' +
        fmt(i.indicativePrice ?? i.floor) +
        '</strong> · 已認購 ' +
        fmt(i.demand) +
        ' / 5,000 股</p>' +
        field(
          '最高願付價格（底價 ' + fmt(i.floor) + '）',
          num('bidprice', i.myBid?.price || i.floor),
        ) +
        field(
          '股數（設為 0 撤回）',
          '<input id="bidq" type="number" min="0" max="5000" value="' + (i.myBid?.q || 10) + '">',
        ) +
        '<button class="primary" data-sendbid="' +
        i.id +
        '">提交認購</button>',
    );
    updateClock();
  }
  if (d.sendbid) {
    if (await action('bid', { id: d.sendbid, price: +$('bidprice').value, q: +$('bidq').value }))
      $('dialog').close();
  }
  if (d.editOrder) editOrderDialog(ui.S.orders.find((o) => o.id === d.editOrder));
  if (d.editCondition)
    editOrderDialog(
      ui.S.conditions.find((o) => o.id === d.editCondition && o.status === 'waiting'),
      true,
    );
  if (b.id === 'confirmEditOrder' && editingOrder) {
    let o = editingOrder;
    let payload = {
      id: o.id,
      k: o.k,
      side: o.kind || o.side,
      oldQ: o.q,
      oldPrice: o.price,
      q: +$('editQty').value,
      price: $('editPrice') ? +$('editPrice').value : 0,
    };
    if (await action(o.condition ? 'amend-condition' : 'amend', payload)) {
      $('dialog').close();
      editingOrder = null;
    }
  }
  if (d.cancel) await action('cancel', { id: d.cancel });
  if (d.cc) await action('cancel-condition', { id: d.cc });
  if (d.margin)
    modal(
      '<h2>追加保證金</h2>' +
        field('金額', num('marginamount', 10000)) +
        '<button data-sendmargin="' +
        d.margin +
        '">追加</button>',
    );
  if (d.sendmargin) {
    if (await action('margin', { k: d.sendmargin, amount: +$('marginamount').value }))
      $('dialog').close();
  }
  if ('bankpage' in d) switchPage('bank');
  if ('marketpage' in d) switchPage('market');
  if (['creditBorrow', 'declareBankruptcy', 'revive'].includes(b.id) || d.repay || d.sendRepay)
    return bankAction(b, d);
  if (['financeTrade', 'trade', 'condition'].includes(b.id)) return tradeAction(b, d);
  if (['register', 'login', 'logout', 'copycode'].includes(b.id)) return authAction(b, d);
  if (b.id === 'adminrun') return adminAction(b, d);
});
