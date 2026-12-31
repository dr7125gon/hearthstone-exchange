import { publicTrade, ledgerFor } from '../engine.js';

const ledgers = (root) => (root ? [root, ...Object.values(root.trailing || {})] : []);
const byMonth = (root) => new Map(ledgers(root).map((s) => [s.month, s]));

// Log records are immutable after commit. The normal case is an unchanged
// prefix and a handful of appended entries. Purge and replica replacement may
// also shorten or replace the prefix.
// Draft patches prove whether a log only grew at the end. Track identity
// separately so the cache cannot retain previous drafts through a chain.
const prefixes = new WeakMap();
export function markAppended(old, next) {
  if (next !== old && next.length >= old.length)
    prefixes.set(next, { source: new WeakSet([old]), length: old.length });
}
export function frozenPrefix(list) {
  return prefixes.get(list)?.length ?? 0;
}
function syncLog(sql, table, month, old = [], next = []) {
  let changed = false;
  if (next.length < old.length) {
    sql.exec('DELETE FROM ' + table + ' WHERE month=? AND ordinal>=?', month, next.length);
    changed = true;
  }
  const start = next === old || prefixes.get(next)?.source.has(old) ? old.length : 0;
  for (let i = start; i < next.length; i++) {
    const row = next[i];
    if (old[i] === row) continue;
    const body = JSON.stringify(row);
    if (i < old.length && JSON.stringify(old[i]) === body) continue;
    if (table === 'trades')
      sql.exec(
        'INSERT OR REPLACE INTO trades VALUES (?,?,?,?,?,?)',
        month,
        i,
        row.k ?? null,
        row.buyer ?? null,
        row.seller ?? null,
        body,
      );
    else sql.exec('INSERT OR REPLACE INTO audit VALUES (?,?,?,?)', month, i, row.t ?? null, body);
    changed = true;
  }
  return changed;
}

export class HistoryStore {
  constructor(sql) {
    this.sql = sql;
    sql.exec(
      'CREATE TABLE IF NOT EXISTS trades (month TEXT,ordinal INTEGER,stock TEXT,buyer TEXT,seller TEXT,body TEXT NOT NULL,PRIMARY KEY(month,ordinal)) WITHOUT ROWID',
    );
    sql.exec('CREATE INDEX IF NOT EXISTS trade_stock ON trades(month,stock,ordinal)');
    sql.exec('CREATE INDEX IF NOT EXISTS trade_buyer ON trades(month,buyer,ordinal)');
    sql.exec('CREATE INDEX IF NOT EXISTS trade_seller ON trades(month,seller,ordinal)');
    sql.exec(
      'CREATE TABLE IF NOT EXISTS audit (month TEXT,ordinal INTEGER,t INTEGER,body TEXT NOT NULL,PRIMARY KEY(month,ordinal)) WITHOUT ROWID',
    );
    sql.exec(
      'CREATE TABLE IF NOT EXISTS settlement_results (month TEXT, ordinal INTEGER, uid TEXT, score NUMERIC, body TEXT NOT NULL, PRIMARY KEY(month,ordinal)) WITHOUT ROWID',
    );
    sql.exec(
      'CREATE TABLE IF NOT EXISTS settlements (month TEXT PRIMARY KEY,ordinal INTEGER,has_log INTEGER,body TEXT NOT NULL)',
    );
  }
  log(table, month) {
    return this.sql
      .exec('SELECT body FROM ' + table + ' WHERE month=? ORDER BY ordinal', month)
      .toArray()
      .map((r) => JSON.parse(r.body));
  }
  load(root) {
    for (const s of ledgers(root)) {
      s.trades = this.log('trades', s.month);
      s.audit = this.log('audit', s === root ? 'root' : s.month);
    }
    const archived = new Set();
    for (const { month, body, has_log } of this.sql
      .exec('SELECT * FROM settlements ORDER BY ordinal')
      .toArray()) {
      const summary = JSON.parse(body);
      if (Array.isArray(summary.results))
        summary.results = this.sql
          .exec('SELECT body FROM settlement_results WHERE month=? ORDER BY ordinal', month)
          .toArray()
          .map((row) => JSON.parse(row.body));
      root.history.push(summary);
      if (has_log) archived.add(month);
    }
    return archived;
  }
  // Archived trades stay in their original rows when a trailing ledger closes.
  // Only settlement summaries remain in the working set.
  save(previous, root, replace) {
    const old = byMonth(previous?.state),
      active = byMonth(root);
    const prior = new Map((previous?.state.history || []).map((h, i) => [h.month, { h, i }]));
    const archived = new Set(),
      kept = new Set();
    let changed = false;
    const oldAudit = previous?.state;
    if (syncLog(this.sql, 'audit', 'root', oldAudit?.audit, root.audit)) changed = true;
    for (const [month, s] of active) {
      if (
        s !== root &&
        syncLog(this.sql, 'audit', month, oldAudit?.trailing?.[month]?.audit, s.audit)
      )
        changed = true;
      if (!old.has(month) && previous?.archived.has(month)) {
        this.sql.exec('DELETE FROM trades WHERE month=?', month);
        changed = true;
      }
      if (syncLog(this.sql, 'trades', month, old.get(month)?.trades, s.trades)) changed = true;
    }
    for (const month of Object.keys(oldAudit?.trailing || {}))
      if (!root.trailing?.[month]) {
        this.sql.exec('DELETE FROM audit WHERE month=?', month);
        changed = true;
      }
    const summaries = root.history.map((entry, i) => {
      const month = entry.month,
        priorEntry = prior.get(month);
      if (kept.has(month)) throw Error('Duplicate settlement month');
      kept.add(month);
      const hadLog = previous?.archived.has(month) ?? false;
      const hasLog = Array.isArray(entry.tradeLog) || (!replace && hadLog);
      if (hasLog) archived.add(month);
      if (priorEntry?.h === entry && priorEntry.i === i) return entry;
      const { tradeLog, ...summary } = entry;
      if (tradeLog && !active.has(month)) {
        const before = old.get(month)?.trades ?? (hadLog ? this.log('trades', month) : []);
        if (syncLog(this.sql, 'trades', month, before, tradeLog)) changed = true;
      }
      if (
        priorEntry?.i !== i ||
        hadLog !== hasLog ||
        JSON.stringify(priorEntry.h) !== JSON.stringify(summary)
      ) {
        // Per-player positions can make a complete settlement exceed one SQLite row.
        const body = JSON.stringify(
          Array.isArray(summary.results) ? { ...summary, results: [] } : summary,
        );
        if (priorEntry) this.sql.exec('DELETE FROM settlement_results WHERE month=?', month);
        for (const [ordinal, result] of (summary.results || []).entries()) {
          this.sql.exec(
            'INSERT INTO settlement_results VALUES (?,?,?,?,?)',
            month,
            ordinal,
            result.u ?? null,
            result.score ?? null,
            JSON.stringify(result),
          );
        }
        this.sql.exec(
          'INSERT OR REPLACE INTO settlements VALUES (?,?,?,?)',
          month,
          i,
          Number(hasLog),
          body,
        );
        changed = true;
      }
      return summary;
    });
    if (summaries.some((entry, i) => entry !== root.history[i])) root.history = summaries;
    for (const month of prior.keys())
      if (!kept.has(month)) {
        this.sql.exec('DELETE FROM settlement_results WHERE month=?', month);
        this.sql.exec('DELETE FROM settlements WHERE month=?', month);
        changed = true;
      }
    for (const month of new Set([...old.keys(), ...(previous?.archived || [])])) {
      if (!active.has(month) && !archived.has(month)) {
        this.sql.exec('DELETE FROM trades WHERE month=?', month);
        changed = true;
      }
    }
    return { changed, archived };
  }
  snapshot({ state, archived }) {
    return {
      ...state,
      history: state.history.map((h) =>
        archived.has(h.month) ? { ...h, tradeLog: this.log('trades', h.month) } : h,
      ),
    };
  }
  page(root, query) {
    const month = query.get('month') || root.month;
    const archive = root.history.find((h) => h.month === month),
      ledger = ledgerFor(root, month);
    if (!archive && !ledger) return { total: 0, trades: [], names: {} };
    const stock = query.get('stock'),
      player = query.get('player');
    const args = [month];
    let where = ' WHERE month=?';
    if (stock) {
      where += ' AND stock=?';
      args.push(stock);
    }
    if (player) {
      where += ' AND (buyer=? OR seller=?)';
      args.push(player, player);
    }
    const total = this.sql.exec('SELECT COUNT(*) AS n FROM trades' + where, ...args).toArray()[0].n;
    const offset = Math.min(total, Math.max(0, Math.trunc(Number(query.get('offset')) || 0)));
    const trades = this.sql
      .exec(
        'SELECT body FROM trades' + where + ' ORDER BY ordinal DESC LIMIT 100 OFFSET ?',
        ...args,
        offset,
      )
      .toArray()
      .map((r) => publicTrade(JSON.parse(r.body)));
    const names = archive
      ? archive.stockNames || {}
      : Object.fromEntries(Object.values(ledger.stocks).map((x) => [x.id, x.name]));
    return { total, trades, names };
  }
}
