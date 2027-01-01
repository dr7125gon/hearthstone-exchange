import { sum, values, invariant as fail } from '../core/util.js';
import { orderIndex, makerBorrowLimit, makerLoaned } from './orderbook.js';
import { loans } from './loans.js';

export function assertState(s) {
  for (let old of Object.values(s.trailing || {})) assertState(old);
  const index = orderIndex(s);
  let total =
    s.mm +
    s.pool +
    (s.bank || 0) +
    sum(
      values(s.users).map(
        (a) => a.cash + sum(values(a.short).map((z) => z.collateral + z.proceeds)),
      ),
    );
  fail(total === s.issued, '資金帳本不平衡 ' + total + ' / ' + s.issued);
  fail(
    s.mm >= 0 && s.pool >= 0 && (s.bank || 0) >= 0 && index.available('mm') >= 0,
    '系統資金不足',
  );
  const held = new Map(),
    borrowed = new Map(), naked=new Map(), lenders=new Map(), lentClaims=new Map();
  for (let [u, a] of Object.entries(s.users)) {
    fail(a.cash >= 0 && index.available(u) >= 0, '玩家資金不足');
    for (let l of loans(a))
      fail(
        Number.isSafeInteger(l.principal) &&
          l.principal >= 0 &&
          Number.isSafeInteger(l.interest) &&
          l.interest >= 0,
        '銀行貸款帳本不平衡',
      );
    for (let [k, q] of Object.entries(a.hold)) {
      held.set(k, (held.get(k) || 0) + q);
      fail(q >= 0 && index.lockedShares(u, k) <= q, '玩家股票不足');
    }
    for (let [k, z] of Object.entries(a.short)) {
      borrowed.set(k, (borrowed.get(k) || 0) + z.q);
      const n=z.naked||0, claims=Object.entries(z.lenders||{});
      fail(n>=0&&claims.every(([u,q])=>q>0&&s.users[u])&&n+sum(claims.map(([,q])=>q))<=z.q,'借券來源不平衡');
      naked.set(k,(naked.get(k)||0)+n);
      lenders.set(k,(lenders.get(k)||0)+sum(claims.map(([,q])=>q)));
      for(const [owner,q] of claims) {const key=JSON.stringify([owner,k]);lentClaims.set(key,(lentClaims.get(key)||0)+q);}

      let os = index.orders(u).filter((o) => o.kind === 'cover' && o.k === k);
      fail(
        sum(os.map((o) => o.q)) <= z.q &&
          sum(os.map((o) => o.c)) <= z.collateral &&
          sum(os.map((o) => o.p)) <= z.proceeds,
        '回補鎖定額不平衡',
      );
    }
    for (let o of index.orders(u).filter((o) => o.kind === 'cover'))
      fail(!!a.short[o.k], '回補委託無空單');
  }
  for (let x of values(s.stocks).filter((x) => ['live', 'ipo'].includes(x.status))) {
    fail(
      x.inventory >= 0 &&
        index.lockedShares('mm', x.id) + index.borrowReserved(x.id) <= x.inventory,
      '造市庫存不足',
    );
    fail(x.inventory + (held.get(x.id) || 0) === x.supply+(x.naked||0)+(x.failedNaked||0), '股票帳本不平衡');
    fail(x.loaned === (borrowed.get(x.id) || 0), '借券帳本不平衡');
    fail((x.naked||0)===(naked.get(x.id)||0) && (x.playerLoaned||0)===(lenders.get(x.id)||0),'日內／玩家券源帳本不平衡');
    fail(Number.isSafeInteger(x.naked||0)&&(x.naked||0)>=0&&Number.isSafeInteger(x.failedNaked||0)&&(x.failedNaked||0)>=0,'日內交割帳本不平衡');
    for(const [u,q] of Object.entries(x.defaultLenders||{})){const key=JSON.stringify([u,x.id]);lentClaims.set(key,(lentClaims.get(key)||0)+q);}
    if (s.borrowCapVersion) fail(index.borrowReserved(x.id) <= Math.max(0, makerBorrowLimit(x) - makerLoaned(x)), '新借券委託超過額度');
  }
  for(const [u,a] of Object.entries(s.users))for(const [k,q] of Object.entries(a.lent||{})){
    const key=JSON.stringify([u,k]);fail(q===(lentClaims.get(key)||0),'出借權益不平衡');lentClaims.delete(key);
  }
  fail(!lentClaims.size,'缺少出借權益');
}
