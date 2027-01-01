import { ui } from '../core/state.js';
import { empty, btn, stock, metric, field, num, table } from '../core/selectors.js';
import { fmt, esc } from '../core/format.js';

function bankWarning(a) {
  return a.marginCall
    ? '<div class="panel" style="border:1px solid #edb34c"><strong class="gold">⚠ 銀行追繳：需償還 ' +
        fmt(a.marginCall.required) +
        '</strong><p>剩餘時間 <span class="countdown" data-end="' +
        a.marginCall.deadline +
        '">—</span> · 逾時自動撤單、以現金還款及平倉。</p><button data-bankpage>前往銀行</button></div>'
    : '';
}
function bankPage(a) {
  if (!a) return empty(ui.S.u ? '此帳號未參與該賽季' : '請先登入');
  let l = a.creditLoan,
    rows = [];
  if (l)
    rows.push([
      '信貸',
      fmt(l.principal),
      fmt(l.interest),
      fmt(l.principal + l.interest),
      btn('還款', 'data-repay="credit"'),
    ]);
  for (let [k, z] of Object.entries(a.financeLoans || {}))
    rows.push([
      '融資 · ' + esc(stock(k)?.name || k),
      fmt(z.principal),
      fmt(z.interest),
      fmt(z.principal + z.interest),
      btn('還款', 'data-repay="finance" data-loanstock="' + esc(k) + '"'),
    ]);
  return (
    bankWarning(a) +
    '<div class="panel"><h2>銀行帳戶</h2><div class="triple">' +
    metric('淨資產', fmt(a.equity)) +
    metric('銀行保守淨資產', fmt(a.safeEquity)) +
    metric('銀行負債', fmt(a.debt || 0)) +
    metric('可用現金', fmt(a.available)) +
    metric('可新增信貸', fmt(a.creditLimit || 0)) +
    metric('競賽資產', fmt(a.score ?? a.equity)) +
    metric('本季／生涯破產', fmt(a.bankruptcies || 0) + ' / ' + fmt(a.lifetimeBankruptcies || 0)) +
    '</div></div><div class="panel"><h2>信用貸款</h2><p>每日利息 1%，按時間累計。不指定用途；額度為保守淨資產的 50% 減既有信貸，並受銀行資金限制。</p>' +
    field('借款金額', num('borrowAmount', Math.min(100000, Math.max(1, a.creditLimit || 0)))) +
    '<button class="primary" id="creditBorrow" ' +
    (a.bankrupt || a.marginCall || !a.creditLimit ? 'disabled' : '') +
    '>申請信貸</button></div><div class="panel"><h2>股票融資</h2><p>從股票下單區使用融資買入，銀行負擔成交金額約一半，每日利息 0.5%。賣出同檔股票優先償還融資。融資限價單未成交部分不保留。</p><button data-marketpage>前往市場</button></div><div class="panel"><h2>貸款明細</h2>' +
    (rows.length
      ? table(['類型', '本金', '利息', '應還金額', '操作'], rows)
      : empty('目前沒有貸款')) +
    '<p class="muted">融資負債超過抵押股票保守價值的 70%，或信貸超過保守淨資產的 75%，將發出 15 分鐘追繳。</p></div><div class="panel"><h2>破產與復活</h2><p>破產後可保留帳號領取 100 萬重新開始；每次復活注資將從本季競賽資產扣除，破產次數永久記錄。</p>' +
    (a.bankrupt
      ? '<button class="primary" id="revive">復活（100 萬）</button>'
      : '<button id="declareBankruptcy">宣告破產（須符合破產條件）</button>') +
    '</div>'
  );
}
export { bankPage, bankWarning };
