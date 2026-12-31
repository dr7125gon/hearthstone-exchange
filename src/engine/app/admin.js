import { RuleError } from '../core/util.js';
import { int, fail, stockRegion, values, rawStockName, displayStockName } from '../core/util.js';
import { cancel, borrowReserved } from '../state/orderbook.js';
import { mint, get } from '../state/ledger.js';
import { marketState, regionFresh } from '../state/regions.js';
import { eligible } from '../market/access.js';
import { marketOpen } from '../core/time.js';
import { ipoClose } from '../features/ipo.js';
import { quote } from '../features/maker.js';
import { tick } from '../season/tick.js';
import { audit } from '../state/fresh.js';

export function admin(s, d, t) {
  switch (d.action) {
    case 'inject': {
      let n = int(d.amount, -1e10, 1e10);
      fail(s.mm + n >= 0, '資金不足');
      cancel(s, (o) => o.u === 'mm');
      mint(s, 'mm', n);
      break;
    }
    case 'pool': {
      let n = int(d.amount, -1e10, 1e10);
      fail(s.pool + n >= 0, '資金不足');
      mint(s, 'pool', n);
      break;
    }
    case 'pause':
      s.paused = !!d.value;
      cancel(s, (o) => o.u === 'mm');
      break;
    case 'halt': {
      let x = get(s, d.k);
      x.halt = !!d.value;
      cancel(s, (o) => o.k === d.k);
      break;
    }
    case 'resolve': {
      let x = get(s, d.k);
      let r = stockRegion(x),
        c = marketState(s, r).candidates.find((c) => c.name === String(d.name) && !c.ambiguous);
      fail(c, '新名稱不存在或同名');
      fail(
        !values(s.stocks).some(
          (y) =>
            y.id !== x.id &&
            stockRegion(y) === r &&
            rawStockName(y) === c.name &&
            ['live', 'ipo'].includes(y.status),
        ),
        '已有相同標的',
      );
      x.rawName = c.name;
      x.name = displayStockName(c.name, r);
      x.rank = c.rank;
      x.ambiguous = false;
      x.absent = false;
      x.missing = 0;
      break;
    }
    case 'shares': {
      let x = get(s, d.k),
        n = int(d.amount, -1000000, 1000000);
      cancel(s, (o) => o.k === d.k && o.u === 'mm');
      fail(
        x.inventory + n >= borrowReserved(s, x.id) && x.supply + n > 0,
        '庫存不足或已有借券委託',
      );
      x.inventory += n;
      x.supply += n;
      x.initialInventory += n;
      break;
    }
    case 'settings': {
      let spread = Number(d.spread);
      fail(Number.isFinite(spread) && spread >= 1 && spread <= 30, '價差不合法');
      s.settings = {
        spread: spread / 100,
        lot: int(d.lot, 1, 10000),
        depth: 5,
        sensitivity: int(d.sensitivity, 1, 500) / 100,
        levelSpacing: s.settings.levelSpacing ?? 0.02,
      };
      s.lastQuote = 0;
      break;
    }
    case 'early-list': {
      eligible(s, t);
      let keys = Array.isArray(d.keys) ? [...new Set(d.keys.map(String))] : [String(d.k)];
      fail(keys.length > 0 && keys.length <= 20, '請選擇股票');
      let opened = [];
      for (let k of keys) {
        let x = get(s, k);
        if (x.status === 'live') continue;
        fail(marketOpen(s, stockRegion(x), t), '該區已休市或尚未開市');
        fail(regionFresh(s, stockRegion(x), t), '沒有該區最新完整快照');
        let a = s.ipos.find((a) => a.k === k && a.status === 'open');
        fail(a && x.status === 'ipo' && !x.ambiguous && !x.absent, '股票不在有效認購中');
        fail(!a.bids.length, '已有認購單，不可直接提前上市');
        opened.push(a);
      }
      for (let a of opened) {
        a.end = t;
        ipoClose(s, a, t);
      }
      if (opened.length)
        quote(
          s,
          t,
          opened.map((a) => a.k),
        );
      break;
    }
    case 'quote':
      quote(s, t);
      break;
    case 'settle':
      tick(s, t, { force: true });
      break;
    default:
      throw new RuleError('未知管理操作');
  }
  audit(s, '管理員:' + d.action, { ...d }, t);
}
