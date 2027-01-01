import { RuleError, fail } from '../engine.js';
import { sessionHash, isAdmin } from './auth.js';
import { routes, dispatch } from './routes.js';

const json = (data, status, headers = {}) =>
  Response.json(data, {
    status,
    headers: { 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', ...headers },
  });
const LIMIT = 100000;
async function body(req, internal) {
  if (req.method === 'GET') return {};
  let text = '';
  if (internal) text = await req.text();
  else {
    fail(Number(req.headers.get('content-length') || 0) < LIMIT, '請求過大');
    const decoder = new TextDecoder();
    let bytes = 0;
    for await (const chunk of req.body || []) {
      bytes += chunk.byteLength;
      fail(bytes < LIMIT, '請求過大');
      text += decoder.decode(chunk, { stream: true });
    }
    text += decoder.decode();
  }
  let value;
  try {
    value = JSON.parse(text);
  } catch {
    throw new RuleError('JSON 格式錯誤');
  }
  fail(value && typeof value === 'object' && !Array.isArray(value), '請求格式錯誤');
  return value;
}

export async function handle(req, env, store, { internal = false, now = Date.now() } = {}) {
  const url = new URL(req.url),
    path = url.pathname;
  try {
    const route = routes[path];
    if (!route) return json({ error: '找不到功能' }, 404);
    if (req.method !== (route.method || 'POST')) return json({ error: 'Method not allowed' }, 405);
    if (req.method === 'POST' && !internal) {
      const origin = req.headers.get('Origin');
      fail(!origin || origin === url.origin, '禁止跨站請求');
    }
    if (route.auth === 'internal') fail(internal, '禁止外部同步');
    if (route.auth === 'admin') fail(isAdmin(req, env), '需要管理員授權');
    // The indexed reader is available only on the public trades route.
    if (path === '/api/trades' && store.tradePage)
      return json(await store.tradePage(url.searchParams), 200);
    const d = await body(req, internal);
    const session = ['optional', 'player'].includes(route.auth) ? await sessionHash(req) : null;
    if (route.auth === 'player') fail(session, '請先登入');
    const secrets = await route.prepare?.(d);
    // Resolve after the last await, immediately before the synchronous DO
    // transaction, so expired sessions do not allocate a ledger draft.
    const sessionUid = session && store.sessionUser ? store.sessionUser(session, now) : undefined;
    if (route.auth === 'player') fail(sessionUid !== null, '請先登入');
    const run = (root) =>
      dispatch(route, root, {
        session,
        sessionUid,
        d,
        now,
        query: url.searchParams,
        secrets,
      });
    const result = await (req.method === 'GET' && store.read
      ? store.read(run)
      : store.command
        ? store.command(run, !!route.advance || internal)
        : store.transact(run));
    const headers = {};
    if (secrets?.token)
      headers['set-cookie'] =
        'session=' +
        secrets.token +
        '; Path=/; HttpOnly; SameSite=Strict; Max-Age=2592000' +
        (url.protocol === 'https:' ? '; Secure' : '');
    if (route.clearCookie)
      headers['set-cookie'] = 'session=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0';
    return json(result, 200, headers);
  } catch (error) {
    if (error instanceof RuleError) return json({ error: error.message }, 400);
    console.error('Exchange API failure', path, error);
    return json({ error: '交易所服務異常，請稍後再試' }, 500);
  }
}
