import { copyRecord } from '../core/copy.js';
// A replacement or IOC can touch the initiating trader and counterparties on
// one symbol. Isolate those balances and orders until validation succeeds.
// Existing trades and audit records are never read or edited by route().
export function tradeDraft(s, u, k) {
  const participants = new Set([u]);
  const orders = s.orders.map((o) => {
    if (o.k !== k) return o;
    participants.add(o.u);
    return { ...o };
  });
  for(const a of Object.values(s.users))for(const lender of Object.keys(a.short[k]?.lenders||{}))participants.add(lender);
  const users = { ...s.users };
  for (const id of participants) if (id !== 'mm') users[id] = copyRecord(s.users[id]);
  return {
    ...s,
    users,
    orders,
    stocks: { ...s.stocks, [k]: copyRecord(s.stocks[k]) },
    trades: [],
    audit: [],
  };
}

export function commitTrade(s, draft) {
  for (const key of ['users', 'stocks', 'orders', 'bank', 'mm', 'seq']) s[key] = draft[key];
  for (const row of draft.trades) s.trades.push(row);
  for (const row of draft.audit) s.audit.push(row);
}
