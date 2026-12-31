import { getRegionalSnapshots } from '../server/feeds.js';
import { applyFeeds } from '../server/sync.js';
import { marketStatus, advanceExchange, month, STEP, TEST_PURGE_AT } from '../engine.js';

// Empty order books alone are insufficient: interest, auctions, regional
// closes, maker quotes and the daily baseline can all be time-driven.
export function idle(s, now) {
  return (
    s.staggered &&
    s.month === month(now) &&
    !s.settled &&
    !Object.keys(s.trailing).length &&
    (s.testPurged || now < (s.testPurgeAt || TEST_PURGE_AT)) &&
    !s.testTop100Enabled &&
    Object.values(s.stocks).every((x) => ['delisted', 'cancelled', 'settled'].includes(x.status)) &&
    !s.orders.length &&
    !s.conditions.some((c) => c.status === 'waiting') &&
    !s.ipos.some((i) => ['open', 'pending'].includes(i.status)) &&
    s.achievementCursor === s.trades.length &&
    Object.values(s.users).every(
      (u) =>
        !Object.keys(u.hold).length &&
        !Object.keys(u.short || {}).length &&
        u.daily?.last === u.cash &&
        !u.creditLoan &&
        !u.marginCall &&
        !Object.keys(u.financeLoans).length &&
        Math.floor(u.daily?.lastTime / STEP) === Math.floor(now / STEP),
    )
  );
}

export class FeedSync {
  constructor(store, env) {
    this.store = store;
    this.env = env;
  }
  // Both clock and feed commands follow the same append-or-replace log
  // contract as player commands. Local stores only expose transact.
  command(fn) {
    return this.store.command ? this.store.command(fn) : this.store.transact(fn);
  }
  tick(now = Date.now()) {
    if (this.store.read((s) => idle(s, now))) return { ok: true, skipped: true };
    this.command((root) => advanceExchange(root, now));
    return { ok: true };
  }
  async refresh(force = false) {
    if (this.running) return { ok: true, pending: true };
    const now = Date.now();
    // Five-minute cron may arrive slightly early. Never skip the clock phase.
    if (!force && this.lastAttempt != null && now - this.lastAttempt < 4 * 60000)
      return this.tick(now);
    this.running = true;
    this.lastAttempt = now;
    try {
      const feeds = await getRegionalSnapshots(this.env);
      const at = Date.now();
      this.command((root) => applyFeeds(root, feeds, at));
      if (!force) return { ok: true };
      const status = this.store.read((s) => marketStatus(s, at));
      return { ok: !status.error, ...status };
    } finally {
      this.running = false;
    }
  }
}
