import { HOUR } from './constants.js';

export const month = (t) => new Date(t + 8 * HOUR).toISOString().slice(0, 7);
export const taipeiDay = (t) => new Date(t + 8 * HOUR).toISOString().slice(0, 10);
export const dayStart = (t) => Math.floor((t + 8 * HOUR) / (24 * HOUR)) * 24 * HOUR - 8 * HOUR;
export const cutoff = (m) =>
  Date.parse(m + '-01T00:00:00+08:00') +
  new Date(Date.UTC(+m.slice(0, 4), +m.slice(5), 0)).getUTCDate() * 24 * HOUR;
export const REGION_OFFSET = { AP: 0, EU: 7 * HOUR, NA: 16 * HOUR };
export const regionMonth = (t, r = 'AP') => month(t - REGION_OFFSET[r]);
export const regionCutoff = (m, r = 'AP') => cutoff(m) + REGION_OFFSET[r];
export const seasonEnd = (s) => cutoff(s.month) + (s.staggered ? REGION_OFFSET.NA : 0);
export const marketCutoff = (s, r) => (s.staggered ? regionCutoff(s.month, r) : cutoff(s.month));
export const marketOpen = (s, r, t) =>
  !s.settled && t < marketCutoff(s, r) && (!s.staggered || regionMonth(t, r) === s.month);
export const snapshotMonth = (s, t, r) => (s.staggered ? regionMonth(t, r) : month(t));
export const DAY = 24 * HOUR;
