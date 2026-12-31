import { fresh, assertState, migrateExchange } from '../engine.js';
import { createTables, loadRows, project, projectAccounts, writeChanges } from './rows.js';
import { HistoryStore, frozenPrefix, logDraft } from './history.js';

// Compare JSON semantics, including array order, without depending on object
// key order. A failed import leaves the pre-migration chunks authoritative.
function equivalent(a, b) {
  if (a === b) return true;
  if (
    !a ||
    !b ||
    typeof a !== 'object' ||
    typeof b !== 'object' ||
    Array.isArray(a) !== Array.isArray(b)
  )
    return false;
  if (Array.isArray(a) && a.length !== b.length) return false;
  for (const k of Object.keys(a)) if (!equivalent(a[k], b[k])) return false;
  return Object.keys(b).every((k) => Object.hasOwn(a, k) || b[k] === undefined);
}
function freeze(value) {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    if (Array.isArray(value)) {
      // Engine log drafts share an already frozen prefix with the committed state.
      for (let i = frozenPrefix(value); i < value.length; i++) freeze(value[i]);
    } else for (const child of Object.values(value)) freeze(child);
    Object.freeze(value);
  }
  return value;
}

// Share immutable log entries, but never their mutable arrays, across drafts.
function draftOf({ trades, audit, history, trailing, candidates, regional, ...hot }, appendOnly) {
  // Snapshots replace the candidate arrays, never edit individual candidates.
  // Session arrays are replaced wholesale on login, logout and reset.
  // Other engine commands may update account fields but never edit tokens.
  const { accounts, ...rest } = hot;
  const draft = {
    ...structuredClone(rest),
    accounts: appendOnly
      ? Object.fromEntries(
          Object.entries(accounts).map(([uid, { sessions, ...account }]) => [
            uid,
            { ...structuredClone(account), sessions },
          ]),
        )
      : structuredClone(accounts),
    candidates,
    trades: logDraft(trades, appendOnly),
    audit: logDraft(audit, appendOnly),
    history: history.slice(),
  };
  if (regional)
    draft.regional = Object.fromEntries(
      Object.entries(regional).map(([region, { candidates, ...rest }]) => [
        region,
        { ...structuredClone(rest), candidates },
      ]),
    );
  if (trailing)
    draft.trailing = Object.fromEntries(
      Object.entries(trailing).map(([m, s]) => [m, draftOf(s, appendOnly)]),
    );
  return draft;
}
export class LedgerStore {
  constructor(storage) {
    this.storage = storage;
    const sql = (this.sql = storage.sql);
    sql.exec('CREATE TABLE IF NOT EXISTS state_chunks (n INTEGER PRIMARY KEY, body TEXT NOT NULL)');
    sql.exec(
      'CREATE TABLE IF NOT EXISTS exchange_meta (name TEXT PRIMARY KEY,value INTEGER NOT NULL)',
    );
    sql.exec(
      'CREATE TABLE IF NOT EXISTS ledger_root (id INTEGER PRIMARY KEY,month TEXT NOT NULL,version INTEGER NOT NULL)',
    );
    createTables(sql);
    this.history = new HistoryStore(sql);
  }
  meta(name) {
    return (
      this.sql.exec('SELECT value FROM exchange_meta WHERE name=?', name).toArray()[0]?.value ??
      null
    );
  }
  setMeta(name, value) {
    this.sql.exec(
      'INSERT INTO exchange_meta (name,value) VALUES (?,?) ON CONFLICT(name) DO UPDATE SET value=excluded.value WHERE value<>excluded.value',
      name,
      value,
    );
  }
  load() {
    if (this.current) return this.current;
    const marker = this.sql.exec('SELECT month,version FROM ledger_root WHERE id=1').toArray()[0];
    if (marker) {
      if (marker.version !== 1) throw Error('Unsupported ledger schema');
      const state = loadRows(this.sql, marker.month);
      const archived = this.history.load(state);
      assertState(state);
      this.current = { state: freeze(state), rows: project(state), archived, persisted: true };
    } else {
      // Keep legacy chunks untouched as a pre-migration backup. The root marker
      // and all imported rows become visible in the same SQLite commit.
      const legacy = this.sql.exec('SELECT body FROM state_chunks ORDER BY n').toArray();
      if (legacy.length) {
        const state = migrateExchange(JSON.parse(legacy.map((r) => r.body).join('')));
        this.commit(null, state, null, true);
      } else
        this.current = {
          state: freeze(fresh()),
          rows: new Map(),
          archived: new Set(),
          persisted: false,
        };
    }
    return this.current;
  }
  read(fn) {
    return structuredClone(fn(this.load().state));
  }
  tradePage(query) {
    return this.history.page(this.load().state, query);
  }
  snapshot() {
    const current = this.load();
    return current.persisted ? this.history.snapshot(current) : null;
  }
  sessionUser(hash, now) {
    const current = this.load();
    if (!current.sessions) {
      const index = new Map();
      for (const [uid, account] of Object.entries(current.state.accounts)) {
        for (const session of account.sessions) {
          if (!index.has(session.hash)) index.set(session.hash, []);
          index.get(session.hash).push({ uid, exp: session.exp });
        }
      }
      current.sessions = index;
    }
    return current.sessions.get(hash)?.find((entry) => entry.exp > now)?.uid ?? null;
  }
  // Login, logout and credential reset only edit accounts and append audit.
  // Give them no mutable references to other tables.
  command(fn, accountsOnly = false) {
    return this.transact(fn, null, true, accountsOnly);
  }
  transact(fn, replica = null, appendOnly = false, accountsOnly = false) {
    const current = this.load(),
      state = accountsOnly
        ? {
            ...current.state,
            accounts: structuredClone(current.state.accounts),
            audit: logDraft(current.state.audit, true),
          }
        : draftOf(current.state, appendOnly);
    const result = fn(state);
    if (result?.then) throw Error('Ledger transactions must be synchronous');
    this.commit(current, state, replica, false, accountsOnly);
    return result;
  }
  replace(replica) {
    const current = this.load();
    this.commit(current, migrateExchange(structuredClone(replica.ledger)), replica);
  }
  commit(current, state, replica, importing = false, accountsOnly = false) {
    assertState(state);
    const rows =
      accountsOnly && current?.persisted
        ? projectAccounts(state, current.rows)
        : project(state, current?.rows);
    const baseline = importing || replica ? { ...state, history: state.history } : null;
    const next = this.storage.transactionSync(() => {
      let sessions = current?.state.month === state.month ? current.sessions : undefined;
      const hot = writeChanges(this.sql, current?.rows ?? new Map(), rows, (row) => {
        if (row.table === 'sessions' && row.key[0] === state.month) sessions = undefined;
      });
      const { changed, archived } = this.history.save(current, state, !!replica);
      if (baseline) {
        const loaded = loadRows(this.sql, state.month);
        const restored = this.history.snapshot({
          state: loaded,
          archived: this.history.load(loaded),
        });
        if (!equivalent(baseline, restored)) throw Error('Ledger import did not round-trip');
      }
      if (!current?.persisted || current.state.month !== state.month)
        this.sql.exec('INSERT OR REPLACE INTO ledger_root VALUES (1,?,1)', state.month);
      if (!importing && (hot || changed || current?.state.month !== state.month))
        this.setMeta('replicationRevision', (this.meta('replicationRevision') || 0) + 1);
      if (replica) {
        this.setMeta('replicaSourceRevision', replica.revision);
        this.setMeta('replicaLastSync', Date.now());
        this.setMeta('replicaSourceAt', replica.exportedAt);
        this.setMeta('replicaReady', replica.active ? 0 : 1);
      }
      return { state: freeze(state), rows, archived, sessions, persisted: true };
    });
    this.current = next;
  }
}
