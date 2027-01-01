import { primaryRole, sameSecret } from './replication.js';
import { call, obj, json, unavailable } from './worker/http.js';
import { scheduled } from './worker/scheduler.js';
export { Exchange } from './exchange.js';
export default {
  async fetch(req, env) {
    let path = new URL(req.url).pathname;
    try {
      if (path === '/api/replication/status' && req.method === 'GET') {
        // Role is available even when the DO quota prevents a database read.
        const role = primaryRole(env);
        let state = { role, configured: !!(env.REPLICATION_KEY && env.REPLICATION_PEER_URL) };
        try {
          const r = await call(env, 'replica-status');
          if (r.ok) state = { ...state, ...(await r.json()) };
        } catch {}
        return json(state);
      }
      if (path === '/api/replication/export' && req.method === 'GET') {
        if (!sameSecret(req.headers.get('x-replication-key'), env.REPLICATION_KEY))
          return json({ error: 'Unauthorized' }, 403);
        return await call(env, 'replica-export');
      }
      if (path === '/api/admin/replica-pull' && req.method === 'POST') {
        if (!sameSecret(req.headers.get('x-admin-key'), env.ADMIN_KEY))
          return json({ error: 'Unauthorized' }, 403);
        if (primaryRole(env) !== 'standby') return json({ error: '請先設定原站待命' }, 409);
        const d = await req.json();
        return await call(env, 'replica-pull', { allowFrozen: d.confirm === '來源已凍結' });
      }
      if (primaryRole(env) === 'standby' && path.startsWith('/api/') && req.method !== 'GET')
        return json({ error: '原交易所待命，禁止交易' }, 503);
      if (path === '/api/admin/sync' && req.method === 'POST') {
        if (!sameSecret(req.headers.get('x-admin-key'), env.ADMIN_KEY))
          return json({ error: '需要管理員授權' }, 403);
        return await call(env, 'admin-refresh', {});
      }
      if (path.startsWith('/api/')) return await obj(env).fetch(req);
      if (path.startsWith('/internal/')) return new Response('Not found', { status: 404 });
      return await env.ASSETS.fetch(req);
    } catch (e) {
      console.error('Worker request failed', e);
      if (path.startsWith('/api/')) return unavailable();
      return new Response('交易所暫時無法連線', { status: 503 });
    }
  },
  scheduled,
};
