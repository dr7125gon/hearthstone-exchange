// All SQL identifiers come from this static schema, never request data.
// Known scalar fields live in columns. Preserve optional/extension fields in
// extra so older replicas can round-trip a ledger without losing information.
const tables = {
  seasons: ['month', 'seq mm bank pool issued lastQuote'],
  accounts: ['month uid', 'name hash bankruptcies'],
  sessions: ['month uid ordinal', 'hash exp'],
  users: ['month uid', 'cash bankruptcies rescueFunding'],
  observation_times: ['month', ''],
  positions: ['month uid stock', 'quantity basis'],
  short_positions: ['month uid stock', 'q entry collateral proceeds'],
  loans: ['month uid kind stock', 'principal interest carry last shares'],
  stocks: ['month stock', 'name status inventory supply loaned last volume'],
  orders: ['month id', 'u k side q price t kind'],
  maker_quotes: ['month batch', ''],
  conditions: ['month id', 'u k side q price status'],
  ipos: ['month id', 'k name status end'],
  ipo_bids: ['month ipo ordinal', 'u q price t'],
  rank_snapshots: ['month region', ''],
  markets: ['month region', 'sourceError'],
  candidates: ['month region', ''],
};
const text = new Set(
  'month uid stock kind id name hash status u k side ipo region sourceError'.split(' '),
);
const specs = Object.entries(tables).map(([table, [key, fields]]) => {
  const keys = key.split(' '),
    columns = fields ? fields.split(' ') : [];
  const names = [...keys, ...columns, 'extra'];
  const declarations = names.map(
    (n) => n + ' ' + (text.has(n) || n === 'extra' ? 'TEXT' : 'NUMERIC'),
  );
  return {
    table,
    keys,
    columns,
    create:
      'CREATE TABLE IF NOT EXISTS ' +
      table +
      ' (' +
      declarations +
      ',PRIMARY KEY(' +
      keys +
      ')) WITHOUT ROWID',
    upsert:
      'INSERT INTO ' +
      table +
      ' (' +
      names +
      ') VALUES (' +
      names.map(() => '?') +
      ') ON CONFLICT(' +
      keys +
      ') DO UPDATE SET ' +
      [...columns, 'extra'].map((n) => n + '=excluded.' + n),
    remove: 'DELETE FROM ' + table + ' WHERE ' + keys.map((k) => k + '=?').join(' AND '),
  };
});
const byName = new Map(specs.map((s) => [s.table, s]));
export function createTables(sql) {
  for (const spec of specs) sql.exec(spec.create);
}

function add(rows, table, key, value) {
  const { columns } = byName.get(table);
  const extra = { ...value };
  const data = columns.map((name) => {
    const v = extra[name];
    if (typeof v !== 'number' && typeof v !== 'string') return null;
    delete extra[name];
    return v;
  });
  data.push(JSON.stringify(extra));
  const token = JSON.stringify([table, ...key]);
  if (rows.has(token)) throw Error('Duplicate ' + table + ' key');
  rows.set(token, { table, key, data });
}

// A frozen record shared by both versions cannot have changed. Test
// identity before destructuring or encoding it, including nested rows.
function* differences(records, other, keys) {
  if (records === other) return;
  for (const key of keys ?? Object.keys(records))
    if (Object.hasOwn(records, key) && records[key] !== other?.[key]) yield [key, records[key]];
}
function* listChanges(list, other) {
  if (list === other) return;
  const unchanged = new Set(other);
  for (const item of list) if (!unchanged.has(item)) yield item;
}
const sameList = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
const rankFields = ['rank', 'missing', 'ambiguous', 'absent', 'region'];
function ranksChanged(stocks, other, keys) {
  if (stocks === other) return false;
  if (!other) return true;
  if (keys) {
    for (const id of keys)
      if (!stocks[id] || !other[id] || rankFields.some((k) => stocks[id][k] !== other[id][k]))
        return true;
    return false;
  }
  if (Object.keys(stocks).length !== Object.keys(other).length) return true;
  for (const [id, x] of differences(stocks, other))
    if (!other[id] || rankFields.some((k) => x[k] !== other[id][k])) return true;
  return false;
}
const sections = new Set([
  'month',
  'accounts',
  'users',
  'stocks',
  'orders',
  'conditions',
  'ipos',
  'regional',
  'candidates',
  'source',
  'sourceError',
  'sameNameTracks',
  'rankBaseline',
  'history',
  'trades',
  'audit',
  'trailing',
]);
export function project(root, peer, changes) {
  const rows = new Map();
  for (const s of [root, ...Object.values(root.trailing || {})]) {
    const other = peer?.month === s.month ? peer : peer?.trailing?.[s.month];
    if (s === other) continue;
    const keys = s === root ? changes : null;
    const {
      month,
      accounts,
      users,
      stocks,
      orders,
      conditions,
      ipos,
      regional,
      candidates,
      source,
      sourceError,
      sameNameTracks,
      rankBaseline,
    } = s;
    const put = (table, key, value) => add(rows, table, [month, ...key], value);
    const header = Object.fromEntries(Object.entries(s).filter(([k]) => !sections.has(k)));
    // A removed field must invalidate both the old and new projection.
    if (
      !other ||
      Object.keys(header).some((k) => !Object.hasOwn(other, k) || header[k] !== other[k]) ||
      Object.keys(other).some((k) => !sections.has(k) && !Object.hasOwn(s, k))
    )
      put('seasons', [], header);
    function market(region, current, prior) {
      if (current === prior) return;
      const { candidates, ...meta } = current;
      put('markets', [region], meta);
      if (candidates !== prior?.candidates) put('candidates', [region], { list: candidates });
    }
    if (
      !other ||
      source !== other.source ||
      sourceError !== other.sourceError ||
      sameNameTracks !== other.sameNameTracks ||
      rankBaseline !== other.rankBaseline ||
      candidates !== other.candidates
    )
      market('AP', { candidates, source, sourceError, sameNameTracks, rankBaseline }, other);
    for (const [region, m] of differences(regional || {}, other?.regional))
      market(region, m, other?.regional?.[region]);
    for (const [uid, { sessions, ...account }] of differences(
      accounts,
      other?.accounts,
      keys?.accounts,
    )) {
      const prior = other?.accounts[uid];
      if (
        !prior ||
        Object.keys(account).some((k) => !Object.hasOwn(prior, k) || account[k] !== prior[k]) ||
        Object.keys(prior).some((k) => k !== 'sessions' && !Object.hasOwn(account, k))
      )
        put('accounts', [uid], account);
      if (sessions !== prior?.sessions)
        sessions.forEach((session, i) => {
          if (session !== prior?.sessions[i]) put('sessions', [uid, i], session);
        });
    }
    // A common five-minute observation updates every daily timestamp even
    // when equity is unchanged. Store those timestamps apart from user balances.
    if (users !== other?.users) {
      let timesChanged = !other;
      for (const [uid, user] of differences(users, other?.users, keys?.users)) {
        const prior = other?.users[uid];
        const { hold, basis, short, creditLoan, financeLoans, ...profile } = user;
        if (profile.daily) {
          const { lastTime, ...daily } = profile.daily;
          profile.daily = daily;
        }
        if (user.daily?.lastTime !== prior?.daily?.lastTime) timesChanged = true;
        put('users', [uid], profile);
        if (hold !== prior?.hold || basis !== prior?.basis)
          for (const stock of new Set([...Object.keys(hold), ...Object.keys(basis || {})]))
            if (hold[stock] !== prior?.hold[stock] || basis?.[stock] !== prior?.basis?.[stock])
              put('positions', [uid, stock], { quantity: hold[stock], basis: basis?.[stock] });
        for (const [stock, z] of differences(short, prior?.short))
          put('short_positions', [uid, stock], z);
        if (creditLoan && creditLoan !== prior?.creditLoan)
          put('loans', [uid, 'credit', ''], creditLoan);
        for (const [stock, l] of differences(financeLoans || {}, prior?.financeLoans))
          put('loans', [uid, 'finance', stock], l);
      }
      // The other version can contain a removed observation.
      if (
        timesChanged ||
        (keys?.users ? [...keys.users] : Object.keys(other.users)).some(
          (uid) => other.users[uid]?.daily?.lastTime !== users[uid]?.daily?.lastTime,
        )
      ) {
        const times = {};
        for (const [uid, user] of Object.entries(users))
          if (user.daily) times[uid] = user.daily.lastTime;
        if (Object.keys(times).length) put('observation_times', [], times);
      }
    }
    for (const [stock, { rank, missing, ambiguous, absent, ...x }] of differences(
      stocks,
      other?.stocks,
      keys?.stocks,
    ))
      put('stocks', [stock], x);
    if (ranksChanged(stocks, other?.stocks, keys?.stocks)) {
      const ranks = new Map();
      for (const [stock, { rank, missing, ambiguous, absent, region = 'AP' }] of Object.entries(
        stocks,
      )) {
        if (!ranks.has(region)) ranks.set(region, {});
        ranks.get(region)[stock] = { rank, missing, ambiguous, absent };
      }
      for (const [region, items] of ranks) put('rank_snapshots', [region], items);
    }
    // The maker replaces its entire price ladder on every quote. Keep those
    // disposable orders together, separate from individually keyed player orders.
    if (orders !== other?.orders) {
      for (const o of listChanges(orders, other?.orders))
        if (o.u !== 'mm') {
          const { id, ...fields } = o;
          put('orders', [id], fields);
        }
      const maker = orders.filter((o) => o.u === 'mm'),
        prior = (other?.orders || []).filter((o) => o.u === 'mm');
      for (let i = 0; i < maker.length; i += 2000) {
        const quotes = maker.slice(i, i + 2000);
        if (!sameList(quotes, prior.slice(i, i + 2000))) put('maker_quotes', [i], { quotes });
      }
    }
    for (const { id, ...c } of listChanges(conditions, other?.conditions))
      put('conditions', [id], c);
    for (const { id, bids, ...ipo } of listChanges(ipos, other?.ipos)) {
      put('ipos', [id], ipo);
      const prior = other?.ipos.find((i) => i.id === id);
      if (bids !== prior?.bids)
        bids.forEach((b, i) => {
          if (b !== prior?.bids[i]) put('ipo_bids', [id, i], b);
        });
    }
  }
  return rows;
}

export function writeChanges(sql, before, after, onChange) {
  let changed = false;
  for (const [token, row] of before)
    if (!after.has(token)) {
      onChange?.(row);
      sql.exec(byName.get(row.table).remove, ...row.key);
      changed = true;
    }
  for (const [token, row] of after) {
    const prev = before.get(token);
    if (prev === row) continue;
    if (prev && row.data.every((v, i) => v === prev.data[i])) continue;
    onChange?.(row);
    sql.exec(byName.get(row.table).upsert, ...row.key, ...row.data);
    changed = true;
  }
  return changed;
}

export function loadRows(sql, current) {
  const seasons = new Map(),
    auctions = new Map();
  for (const { table, columns, keys } of specs) {
    for (const row of sql.exec('SELECT * FROM ' + table + ' ORDER BY ' + keys).toArray()) {
      const { month, uid, stock, id } = row;
      const s = seasons.get(month);
      const v = JSON.parse(row.extra);
      for (const n of columns) if (row[n] != null) v[n] = row[n];
      switch (table) {
        case 'seasons':
          seasons.set(month, {
            ...v,
            month,
            accounts: {},
            users: {},
            stocks: {},
            orders: [],
            ipos: [],
            conditions: [],
            history: [],
            audit: [],
            trades: [],
          });
          break;
        case 'accounts':
          s.accounts[uid] = { ...v, sessions: [] };
          break;
        case 'sessions':
          s.accounts[uid].sessions.push(v);
          break;
        case 'users':
          s.users[uid] = {
            ...v,
            hold: {},
            basis: {},
            short: {},
            creditLoan: null,
            financeLoans: {},
          };
          break;
        case 'observation_times':
          for (const [u, t] of Object.entries(v)) s.users[u].daily.lastTime = t;
          break;
        case 'positions':
          if (v.quantity !== undefined) s.users[uid].hold[stock] = v.quantity;
          if (v.basis !== undefined) s.users[uid].basis[stock] = v.basis;
          break;
        case 'short_positions':
          s.users[uid].short[stock] = v;
          break;
        case 'loans':
          if (row.kind === 'credit') s.users[uid].creditLoan = v;
          else s.users[uid].financeLoans[stock] = v;
          break;
        case 'stocks':
          s.stocks[stock] = v;
          break;
        case 'orders':
          s.orders.push({ ...v, id });
          break;
        case 'maker_quotes':
          s.orders.push(...v.quotes);
          break;
        case 'conditions':
          s.conditions.push({ ...v, id });
          break;
        case 'ipos': {
          const a = { ...v, id, bids: [] };
          s.ipos.push(a);
          auctions.set(month + ':' + id, a);
          break;
        }
        case 'ipo_bids':
          auctions.get(month + ':' + row.ipo).bids.push(v);
          break;
        case 'rank_snapshots':
          for (const [k, rank] of Object.entries(v)) Object.assign(s.stocks[k], rank);
          break;
        case 'candidates':
          (row.region === 'AP' ? s : s.regional[row.region]).candidates = v.list;
          break;
        case 'markets':
          if (row.region === 'AP') Object.assign(s, v);
          else (s.regional ??= {})[row.region] = v;
          break;
      }
    }
  }
  const root = seasons.get(current);
  if (!root) throw Error('Missing current ledger');
  if (root.staggered) root.trailing = {};
  for (const s of seasons.values()) {
    for (const list of [s.orders, s.ipos, s.conditions])
      list.sort((a, b) => Number(a.id) - Number(b.id));
    if (s !== root) (root.trailing ??= {})[s.month] = s;
  }
  return root;
}
