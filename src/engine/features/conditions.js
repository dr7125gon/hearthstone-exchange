import { RuleError } from '../core/util.js';
import { tradable } from '../market/access.js';
import { p, get } from '../state/ledger.js';
import { fail, id, int, stockRegion } from '../core/util.js';
import { regionFresh } from '../state/regions.js';
import { short, cover } from './short.js';
import { order } from './orders.js';

export function conditions(s, u, d, t) {
  tradable(s, d.k, t);
  p(s, u);
  fail(['above', 'below', 'rankup', 'rankdown'].includes(d.trigger), '無效條件');
  fail(['buy', 'sell', 'short', 'cover'].includes(d.side), '無效方向');
  let c = {
    id: id(s),
    u,
    k: d.k,
    side: d.side,
    ...(d.side==='short'&&d.intraday?{intraday:true}:{}),
    type: d.type === 'market' ? 'market' : 'limit',
    q: int(d.q),
    price: d.type === 'market' ? 0 : int(d.price),
    trigger: d.trigger,
    target: int(d.target),
    status: 'waiting',
    t,
  };
  s.conditions.push(c);
}
export function amendCondition(s, u, d, t) {
  let c = s.conditions.find((c) => c.id === String(d.id) && c.u === u);
  fail(c && c.status === 'waiting', '條件單已觸發或結束，請重新整理');
  fail(
    c.q === Number(d.oldQ) && c.price === Number(d.oldPrice),
    '條件單已修改，請重新開啟改單視窗',
  );
  tradable(s, c.k, t);
  p(s, u);
  let q = int(d.q, 1, c.side === 'short' ? 10000 : 1000000),
    price = c.type === 'market' ? 0 : int(d.price, 1, 1e8);
  c.q = q;
  c.price = price;
  c.amendedAt = t;
}
export function revokeCondition(s, u, oid) {
  let c = s.conditions.find((c) => c.id === String(oid) && c.u === u);
  fail(c, '無此條件單');
  fail(c.status === 'waiting', '條件單已觸發或結束；未成交部分請至一般委託撤單');
  c.status = 'cancelled';
}
export function runConditions(s, t) {
  for (let c of s.conditions.filter((c) => c.status === 'waiting')) {
    let x = get(s, c.k);
    if (x.status !== 'live' || x.ambiguous || x.halt) continue;
    if (c.trigger.startsWith('rank') && (!regionFresh(s, stockRegion(x), t) || x.absent)) continue;
    let hit =
      c.trigger === 'above'
        ? x.last !== null && x.last >= c.target
        : c.trigger === 'below'
          ? x.last !== null && x.last <= c.target
          : c.trigger === 'rankup'
            ? x.rank && x.rank <= c.target
            : x.rank > c.target;
    if (hit) {
      try {
        let filled =
          c.side === 'short'
            ? short(s, c.u, c, t)
            : c.side === 'cover'
              ? cover(s, c.u, c.k, c.q, t, false, c)
              : order(s, c.u, c, t);
        let actual = s.conditions.find((v) => v.id === c.id) || c;
        actual.status = c.type === 'market' && !filled ? 'failed' : 'sent';
        if (actual.status === 'failed') actual.error = '無可成交委託';
      } catch (e) {
        if (!(e instanceof RuleError)) throw e;
        c.status = 'failed';
        c.error = e.message;
      }
    }
  }
}
