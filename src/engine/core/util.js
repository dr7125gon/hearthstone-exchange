export class RuleError extends Error {}
export function invariant(ok, msg) {
  if (!ok) throw Error(msg);
}
import { REGIONS } from './constants.js';

export const fail = (ok, msg) => {
  if (!ok) throw new RuleError(msg);
};
export const int = (v, min = 1, max = 1e10) => {
  v = Number(v);
  fail(Number.isSafeInteger(v) && v >= min && v <= max, '數值不合法');
  return v;
};
export const sum = (a) => a.reduce((x, y) => x + y, 0);
export const values = (o) => Object.values(o);
export const id = (s) => String(++s.seq);
export const owns = (o, k) => Object.hasOwn(o, k);
export function regionCode(r = 'AP') {
  r = String(r || 'AP').toUpperCase();
  if (r === 'US') r = 'NA';
  fail(REGIONS.includes(r), '無效市場');
  return r;
}
export const stockRegion = (x) => x?.region || 'AP';
export const rawStockName = (x) => x.rawName ?? x.name;
export const displayStockName = (name, r) => (r === 'AP' ? name : name + '-' + r);
