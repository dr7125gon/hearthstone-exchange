import { regionCode } from '../core/util.js';
import { marketCutoff, snapshotMonth } from '../core/time.js';

export function marketState(s, r = 'AP', create = false) {
  r = regionCode(r);
  if (r === 'AP') return s;
  if (create) {
    s.regional ??= {};
    return (s.regional[r] ??= { source: null, sourceError: '等待該區快照', candidates: [] });
  }
  return s.regional?.[r] || { source: null, sourceError: '等待該區快照', candidates: [] };
}
export const regionFresh = (s, r, t) => {
  let source = marketState(s, r).source;
  let asOf = s.staggered ? Math.min(t, marketCutoff(s, r)) : t;
  return !!source && asOf - source.end <= 30 * 60000 && snapshotMonth(s, source.end, r) === s.month;
};
export const regionSource = (s, r) => marketState(s, r).source;
export function setRegionError(s, r, message) {
  marketState(s, r, true).sourceError = String(message || '資料同步失敗').slice(0, 250);
}
