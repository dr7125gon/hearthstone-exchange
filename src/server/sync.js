import * as E from '../engine.js';

function previousSeason(root, ledger, region) {
  const month = E.month(Date.parse(ledger.month + '-01T00:00:00+08:00') - 1);
  const previous = root.trailing[month];
  const saved = root.previousSeasons?.[region];
  return (
    (previous && E.regionSource(previous, region)?.season) ??
    (saved?.month === month ? saved.season : null) ??
    root.history.find((h) => h.month === month)?.sources?.[region]?.season
  );
}

export function applyFeeds(root, feeds, now) {
  E.prepareExchange(root, now);
  for (const feed of feeds) {
    const region = E.regionCode(feed.region);
    for (const ledger of [root, ...Object.values(root.trailing)]) {
      const open = E.marketOpen(ledger, region, now);
      if (!feed.snapshot) {
        if (open) E.setRegionError(ledger, region, feed.error);
        continue;
      }
      let v;
      try {
        v = E.decodeSnapshot(feed.snapshot, region, ledger.month);
        E.validateSnapshotTime(ledger, v, now, region);
        E.fail(
          v.season == null || v.season !== previousSeason(root, ledger, region),
          '等待官方新賽季快照',
        );
      } catch (error) {
        if (!(error instanceof E.RuleError)) throw error;
        if (open) E.setRegionError(ledger, region, error.message);
        continue;
      }
      // Once mutation begins, failures must escape the transaction.
      E.applySnapshot(ledger, v, now);
    }
  }
  E.advanceExchange(root, now);
  return { ok: true };
}
