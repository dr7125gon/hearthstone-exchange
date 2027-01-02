import { fail, id, stockRegion } from '../core/util.js';
import { marketOpen } from '../core/time.js';
import { get, p } from '../state/ledger.js';

export const NEWS_MIN_SHARES = 10;
export const NEWS_MAX_LENGTH = 280;
export const NEWS_LIMIT = 30;
export const NEWS_COOLDOWN = 60000;

export function stockNewsRole(s, u, k) {
  const x = get(s, k);
  const shares = s.users[u]?.hold[k] || 0;
  const ratio = shares / x.supply;
  // One chairperson at a time; on ties use the oldest account ID.
  const first = Object.entries(s.users)
    .filter(([, a]) => !a.bankrupt && (a.hold[k] || 0) >= NEWS_MIN_SHARES)
    .sort(([a, A], [b, B]) => (B.hold[k] || 0) - (A.hold[k] || 0) || Number(a) - Number(b))[0]?.[0];
  if (ratio >= 0.20 && first === u) return '董事長';
  if (ratio >= 0.10) return '董事';
  if (ratio >= 0.05) return '大股東';
  if (ratio >= 0.01) return '股東代表';
  return '消息人士';
}

export function postStockNews(s, u, d, t) {
  const a = p(s, u), x = get(s, d.k);
  fail(!s.paused && x.status === 'live' && marketOpen(s, stockRegion(x), t), '此股票目前未開放發布消息');
  const shares = a.hold[x.id] || 0;
  fail(shares >= NEWS_MIN_SHARES, '持有此股票至少 10 股才可發布消息');
  fail(typeof d.text === 'string', '請輸入消息內容');
  const text = d.text.trim();
  fail(text.length > 0 && [...text].length <= NEWS_MAX_LENGTH, '消息內容限 1–280 字');
  const previous = (x.news || []).find(n => n.u === u);
  fail(!previous || t - previous.t >= NEWS_COOLDOWN, '同一檔股票每分鐘限發布一則消息');
  const entry = { id: id(s), u, name: s.accounts[u].name, role: stockNewsRole(s, u, x.id), shares, text, t };
  x.news = [entry, ...(x.news || [])].slice(0, NEWS_LIMIT);
  return { ok: true, entry };
}
