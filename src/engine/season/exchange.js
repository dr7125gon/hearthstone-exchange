import { copyRecord } from '../core/copy.js';
import { achievementBook } from '../features/achievements.js';
import { prepareExchange, rememberSeasons } from './rollover.js';
import { isTestMonth } from '../core/policy.js';
import { tick } from './tick.js';
import { TEST_PURGE_AT, HOUR, TEST_MONTH } from '../core/constants.js';
import { purgeTestRecords } from './testPolicy.js';

function mergePreviousAchievements(root, old) {
  for (let [u, a] of Object.entries(old.accounts)) {
    let dest = root.accounts[u];
    if (!dest) continue;
    dest.bankruptcies =
      (dest.bankruptcies || 0) +
      Math.max(0, (a.bankruptcies || 0) - (old.rolloverBankruptcies?.[u] || 0));
    dest.deliveryDefaults=(dest.deliveryDefaults||0)+Math.max(0,(a.deliveryDefaults||0)-(old.rolloverDeliveryDefaults?.[u]||0));
    const from = achievementBook(a),
      to = achievementBook(dest);
    to.peak = Math.max(to.peak, from.peak);
    for (let [key, z] of Object.entries(from.stocks)) {
      let d = to.stocks[key];
      if (!d) {
        to.stocks[key] = copyRecord(z);
        continue;
      }
      d.best = Math.max(d.best || 0, z.best || 0);
      if (z.earnedAt != null && (d.earnedAt == null || z.earnedAt < d.earnedAt))
        d.earnedAt = z.earnedAt;
      // Do not overwrite current-season net P&L.
    }
  }
  root.achievementNames = [
    ...new Set([...(root.achievementNames || []), ...(old.achievementNames || [])]),
  ];
}
export function advanceExchange(root, t, { forceMonth = null, skipCurrent = false } = {}) {
  prepareExchange(root, t);
  for (let [m, old] of Object.entries(root.trailing)) {
    if (isTestMonth(m)) old.testTop100Enabled = true;
    tick(old, t, { force: forceMonth === m });
    if (old.settled) {
      let result = old.history.find((h) => h.month === m);
      rememberSeasons(root, m, result?.sources);
      if (result && !root.history.some((h) => h.month === m)) root.history.push(result);
      if (isTestMonth(m)) {
        root.testPurgeAt = Math.max(TEST_PURGE_AT, t + HOUR);
      } else {
        mergePreviousAchievements(root, old);
        root.audit.push(...old.audit.slice(old.rolloverAuditLength || 0));
      }
      delete root.trailing[m];
    }
  }
  if (isTestMonth(root.month)) root.testTop100Enabled = true;
  if (!skipCurrent) tick(root, t, { force: forceMonth === root.month });
  if (!root.testPurged)
    rememberSeasons(root, TEST_MONTH, root.history.find((h) => h.month === TEST_MONTH)?.sources);
  purgeTestRecords(root, t, true);
}
