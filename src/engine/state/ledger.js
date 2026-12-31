import { owns, fail } from '../core/util.js';

export const p = (s, u) => {
  const x = owns(s.users, u) && s.users[u];
  fail(x && !x.bankrupt, '帳戶無交易資格');
  return x;
};
export const get = (s, k) => {
  const x = owns(s.stocks, k) && s.stocks[k];
  fail(x, '股票不存在');
  return x;
};
export const hold = (s, u, k) => (u === 'mm' ? get(s, k).inventory : s.users[u]?.hold[k] || 0);
export function move(s, u, k, q) {
  if (u === 'mm') get(s, k).inventory += q;
  else {
    s.users[u].hold[k] = (s.users[u].hold[k] || 0) + q;
    if (!s.users[u].hold[k]) delete s.users[u].hold[k];
  }
}
export const cash = (s, u) => (u === 'mm' ? s.mm : s.users[u].cash);

// Short balances remain separate for proportional releases on partial covers.
export const collateral = (position) => ({ position, field: 'collateral' });
export const proceeds = (position) => ({ position, field: 'proceeds' });
function account(s, ref) {
  if (ref && typeof ref === 'object') {
    fail(ref.field === 'collateral' || ref.field === 'proceeds', '無效空單帳戶');
    return [ref.position, ref.field];
  }
  if (ref === 'mm' || ref === 'bank' || ref === 'pool') return [s, ref];
  fail(owns(s.users, ref), '無效轉帳帳戶');
  return [s.users[ref], 'cash'];
}
export function transfer(s, from, to, amount) {
  const [src, debit] = account(s, from),
    [dst, credit] = account(s, to);
  fail(
    Number.isSafeInteger(amount) &&
      amount >= 0 &&
      src[debit] >= amount &&
      Number.isSafeInteger(dst[credit] + amount),
    '無效轉帳或餘額不足',
  );
  src[debit] -= amount;
  dst[credit] += amount;
}
export function releaseShort(s, z, to, c = z.collateral, p = z.proceeds) {
  transfer(s, collateral(z), to, c);
  transfer(s, proceeds(z), to, p);
}
// Signed amounts preserve admin withdrawals from maker and pool.
export function mint(s, to, amount) {
  const [dst, key] = account(s, to);
  fail(
    Number.isSafeInteger(amount) &&
      dst[key] + amount >= 0 &&
      Number.isSafeInteger(s.issued + amount),
    '無效發行金額',
  );
  dst[key] += amount;
  s.issued += amount;
}
