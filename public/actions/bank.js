import { modal } from '../components/modal.js';
import { me, field, num } from '../core/selectors.js';
import { $, esc } from '../core/format.js';
import { action } from './submit.js';

async function bankAction(b, d) {
  if (b.id === 'creditBorrow' && confirm('確認借款？每日利率 1%。'))
    await action('credit-borrow', { amount: +$('borrowAmount').value });
  if (d.repay) {
    let l = d.repay === 'credit' ? me().creditLoan : me().financeLoans[d.loanstock];
    if (l)
      modal(
        '<h2>償還貸款</h2>' +
          field(
            '金額',
            num('repayAmount', Math.max(1, Math.min(me().available, l.principal + l.interest))),
          ) +
          '<button class="primary" data-send-repay="' +
          d.repay +
          '" data-loanstock="' +
          esc(d.loanstock || '') +
          '">確認還款</button>',
      );
  }
  if (
    d.sendRepay &&
    (await action('bank-repay', {
      kind: d.sendRepay,
      k: d.loanstock,
      amount: +$('repayAmount').value,
    }))
  )
    $('dialog').close();
  if (b.id === 'declareBankruptcy' && confirm('宣告破產將清除持倉與剩餘資產並記錄破產次數，確定？'))
    await action('declare-bankruptcy', {});
  if (b.id === 'revive' && confirm('復活將獲得 100 萬，但競賽資產扣除同額，確定？'))
    await action('revive', {});
}
export { bankAction };
