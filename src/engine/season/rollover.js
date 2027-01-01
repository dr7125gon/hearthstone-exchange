import { copyRecord } from '../core/copy.js';
import { regionSource } from '../state/regions.js';
import { fresh, credit, audit } from '../state/fresh.js';
import { isTestMonth } from '../core/policy.js';
import { isolateTestRecords, purgeTestRecords } from './testPolicy.js';
import { month, seasonEnd, marketOpen, marketCutoff, regionMonth } from '../core/time.js';
import { values } from '../core/util.js';
import { REGIONS, TEST_PURGE_AT } from '../core/constants.js';

// Both modes issue one opening balance per account. Staggered markets keep
// independent account snapshots until the preceding region closes.
export function rememberSeasons(root, month, sources) {
  for (const region of REGIONS) {
    const season = sources?.[region]?.season;
    if (season == null || root.previousSeasons?.[region]?.month > month) continue;
    root.previousSeasons ??= {};
    root.previousSeasons[region] = { month, season };
  }
}
export function rollover(root, t) {
  const oldMonth = root.month,
    next = fresh(t);
  Object.assign(next, {
    accounts: root.accounts,
    history: root.history,
    audit: root.audit,
    seq: root.seq,
    achievementNames: root.achievementNames,
    testPurged: root.testPurged,
  });
  if (root.staggered) {
    const trailing = root.trailing;
    if (root.previousSeasons) next.previousSeasons = { ...root.previousSeasons };
    rememberSeasons(
      next,
      oldMonth,
      Object.fromEntries(REGIONS.map((r) => [r, regionSource(root, r)])),
    );
    if (!root.settled) {
      const old = { ...root };
      delete old.trailing;
      old.accounts = copyRecord(root.accounts);
      old.history = [];
      old.audit = root.audit.filter((e) => e.t >= Date.parse(oldMonth + '-01T00:00:00+08:00'));
      old.rolloverAuditLength = old.audit.length;
      old.rolloverBankruptcies = Object.fromEntries(
        Object.entries(old.accounts).map(([u, a]) => [u, a.bankruptcies || 0]),
      );
      old.rolloverDeliveryDefaults=Object.fromEntries(Object.entries(old.accounts).map(([u,a])=>[u,a.deliveryDefaults||0]));
      trailing[oldMonth] = old;
    }
    Object.assign(next, {
      staggered: true,
      trailing,
      accounts: copyRecord(root.accounts),
      audit: [...root.audit],
      settings: { ...root.settings },
      achievementNames: [...root.achievementNames],
      testPurgeAt: root.testPurgeAt,
    });
  }
  for (const u of Object.keys(next.accounts)) credit(next, u);
  if (isTestMonth(oldMonth)) {
    next.testIsolationVersion = 0;
    isolateTestRecords(next, t);
  }
  audit(next, '新賽季', { from: oldMonth, month: next.month }, t);
  if (root.staggered) {
    for (const k of Object.keys(root)) delete root[k];
  } else purgeTestRecords(next, t);
  Object.assign(root, next);
}
export function prepareExchange(root, t) {
  root.staggered = true;
  root.trailing ??= {};
  if (month(t) > root.month) rollover(root, t);
  return root;
}
export const ledgerFor = (root, m) =>
  !m || m === root.month
    ? root
    : root.trailing && Object.hasOwn(root.trailing, m)
      ? root.trailing[m]
      : undefined;
export function exchangeMonths(root, t) {
  return {
    current: root.month,
    active: [root, ...values(root.trailing || {})].map((s) => ({
      month: s.month,
      cutoff: seasonEnd(s),
      markets: Object.fromEntries(
        REGIONS.map((r) => [r, { open: marketOpen(s, r, t), cutoff: marketCutoff(s, r) }]),
      ),
      settlementError: s.sourceError?.includes('缺最終快照') ? s.sourceError : null,
    })),
    byRegion: Object.fromEntries(REGIONS.map((r) => [r, regionMonth(t, r)])),
    testPurgeAt: root.testPurgeAt || TEST_PURGE_AT,
  };
}
