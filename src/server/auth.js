import * as E from '../engine.js';

const hex = (b) => Array.from(new Uint8Array(b), (x) => x.toString(16).padStart(2, '0')).join('');
const random = (n = 24) => hex(crypto.getRandomValues(new Uint8Array(n)));
const hash = async (s) => hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));
const cookie = (r) => r.headers.get('Cookie')?.match(/(?:^|;\s*)session=([a-f0-9]+)/)?.[1] || '';
const safeEqual = (a, b) => {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let z = 0;
  for (let i = 0; i < a.length; i++) z |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return z === 0;
};
export function sessionHash(req) {
  const token = cookie(req);
  return token ? hash(token) : null;
}
export const isAdmin = (req, env) =>
  !!env.ADMIN_KEY && safeEqual(req.headers.get('x-admin-key'), env.ADMIN_KEY);
export function identify(root, session, now) {
  return (
    Object.keys(root.accounts).find((u) =>
      root.accounts[u].sessions.some((a) => a.hash === session && a.exp > now),
    ) ?? null
  );
}
async function tokenSecrets() {
  const token = random(32);
  return { token, tokenHash: await hash(token) };
}
export async function resetSecrets() {
  const code = random(16);
  return { code, codeHash: await hash(code) };
}
export async function loginSecrets(d) {
  return { ...(await tokenSecrets()), codeHash: await hash(String(d.code || '')) };
}
export async function registerSecrets() {
  return { ...(await tokenSecrets()), ...(await resetSecrets()) };
}
function startSession(account, tokenHash, now) {
  account.sessions = account.sessions.filter((a) => a.exp > now).slice(-9);
  account.sessions.push({ hash: tokenHash, exp: now + 30 * 86400000 });
}
export function register({ s, d, now, secrets }) {
  const u = E.addAccount(s, d.name, secrets.codeHash, now);
  startSession(s.accounts[u], secrets.tokenHash, now);
  return { u, code: secrets.code };
}
export function login({ s, d, now, secrets }) {
  const name = String(d.name).trim().toLowerCase();
  const u = Object.keys(s.accounts).find(
    (k) =>
      s.accounts[k].name.toLowerCase() === name && safeEqual(s.accounts[k].hash, secrets.codeHash),
  );
  E.fail(u, '帳號或登入碼錯誤');
  startSession(s.accounts[u], secrets.tokenHash, now);
  return { u };
}
export function logout({ s, u, session }) {
  if (u) s.accounts[u].sessions = s.accounts[u].sessions.filter((a) => a.hash !== session);
  return { ok: true };
}
export function reset({ s, d, now, secrets }) {
  E.fail(Object.hasOwn(s.accounts, d.u), '無此帳戶');
  s.accounts[d.u].hash = secrets.codeHash;
  s.accounts[d.u].sessions = [];
  E.audit(s, '管理員:重設登入碼', { u: d.u }, now);
  return { code: secrets.code };
}
