import * as E from '../engine.js';

export function state({ root, selected, query, u, now }) {
  const month =
    selected ||
    (query.has('region') ? E.regionMonth(now, E.regionCode(query.get('region'))) : root.month);
  return E.exchangeView(root, month, u, now);
}
export function audit({ s }) {
  return { audit: s.audit };
}
export function trades({ root, query }) {
  const month = query.get('month'),
    archive = month && root.history.find((h) => h.month === month);
  const ledger = E.ledgerFor(root, month);
  if (!ledger && !archive) return { total: 0, trades: [], names: {} };
  const list = archive ? archive.tradeLog || [] : ledger.trades;
  const stock = query.get('stock'),
    player = query.get('player');
  const offset = Math.max(0, Math.trunc(Number(query.get('offset')) || 0));
  const page = [];
  const filtered = !!(stock || player);
  let total = filtered ? 0 : list.length;
  // Count filtered rows without materializing or reversing the full history.
  const start = list.length - 1 - (filtered ? 0 : offset);
  for (let i = start; i >= 0; i--) {
    const row = list[i];
    if (stock && row.k !== stock) continue;
    if (player && row.buyer !== player && row.seller !== player) continue;
    if (filtered) {
      total++;
      if (total <= offset) continue;
    }
    if (page.length < 100) page.push(E.publicTrade(row));
    if (!filtered && page.length === 100) break;
  }
  const names = archive
    ? archive.stockNames || {}
    : Object.fromEntries(Object.values(ledger.stocks).map((x) => [x.id, x.name]));
  return { total, trades: page, names };
}
