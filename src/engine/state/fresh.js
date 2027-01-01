import { month, seasonEnd } from '../core/time.js';
import { mint } from './ledger.js';
import { MILLION, HOUR } from '../core/constants.js';
import { fail, values, id } from '../core/util.js';

export function fresh(t = Date.now()) {
  return {
    version: 1,
    borrowCapVersion: 1,
    riskPriceVersion: 1,
    pnlVersion: 1,
    achievementVersion: 1,
    achievementCursor: 0,
    achievementNames: [],
    testIsolationVersion: 1,
    month: month(t),
    seq: 0,
    accounts: {},
    users: {},
    stocks: {},
    candidates: [],
    orders: [],
    ipos: [],
    trades: [],
    conditions: [],
    history: [],
    audit: [],
    mm: 0,
    pool: 0,
    bank: 0,
    bankVersion: 1,
    bankLoss: 0,
    issued: 0,
    paused: false,
    source: null,
    sourceError: '尚無快照',
    settled: false,
    settings: { spread: 0.012, depth: 5, lot: 120, sensitivity: 2, levelSpacing: 0.014 },
    quotePolicyVersion: 1,
    backstopVersion: 1,
    activeMakerVersion: 1,
    lastQuote: 0,
  };
}
export function audit(s, action, details, t) {
  s.audit.push({ t, action, details });
}
export function credit(s, u) {
  s.users[u] = {
    cash: 0,
    hold: {},
    basis: {},
    short: {},
    bankrupt: false,
    creditLoan: null,
    financeLoans: {},
    bankruptcies: 0,
    deliveryDefaults: 0,
    rescueFunding: 0,
    marginCall: null,
  };
  for (const to of [u, 'mm', 'pool', 'bank']) mint(s, to, MILLION);
}
export function addAccount(s, name, hash, t) {
  name = String(name).trim();
  fail(/^[\p{L}\p{N}_-]{2,24}$/u.test(name), '帳號限 2–24 字（文字、數字、底線、連字號）');
  fail(!values(s.accounts).some((a) => a.name.toLowerCase() === name.toLowerCase()), '帳號已存在');
  fail(!s.settled && t < seasonEnd(s), '市場已休市');
  const u = id(s);
  s.accounts[u] = { name, hash, sessions: [], bankruptcies: 0, deliveryDefaults: 0, activeTitle: null };
  credit(s, u);
  s.users[u].daily = {
    date: new Date(t + 8 * HOUR).toISOString().slice(0, 10),
    base: MILLION,
    baseTime: t,
    last: MILLION,
    lastTime: t,
    history: [],
  };
  audit(s, '註冊', { u, issued: 4 * MILLION }, t);
  return u;
}
