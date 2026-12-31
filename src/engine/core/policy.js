import { TEST_MONTH, TEST_PURGE_AT } from './constants.js';

export const isTestMonth = (m) => m === TEST_MONTH;
export const ipoDuration = (m) => (isTestMonth(m) ? 30 : 120) * 60000;
export const ipoVotes = (m) => (isTestMonth(m) ? 1 : 2);
export const canAbandonSeason = (s, t) =>
  !s.staggered && isTestMonth(s.month) && t >= TEST_PURGE_AT;
