import { fail, stockRegion } from '../core/util.js';
import { seasonEnd, marketOpen } from '../core/time.js';
import { get } from '../state/ledger.js';
import { hasFrozen, accountEquity } from './valuation.js';

export function eligible(s, t) {
  fail(!s.paused && !s.settled && t < seasonEnd(s), '市場休市');
}
export function tradable(s, k, t) {
  eligible(s, t);
  const x = get(s, k);
  fail(marketOpen(s, stockRegion(x), t), '該區已休市或尚未開市');
  fail(x.status === 'live' && !x.ambiguous && !x.halt, '股票暫停交易');
  return x;
}
export function openingAllowed(s, u, t) {
  if (hasFrozen(s, u, t))
    fail(accountEquity(s, u, t) > 0, '休市凍結部位待結算，資產不足不可新增部位');
  let c = s.users[u]?.marginCall;
  fail(!c || t < c.deadline, '追繳逾期，請先還款或平倉');
}
