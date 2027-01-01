import { handle } from './api.js';
import { primaryRole } from './replication.js';
import { LedgerStore } from './storage/ledgerStore.js';
import { ReplicaService } from './services/replica.js';
import { FeedSync } from './services/feedSync.js';
import { json, unavailable } from './worker/http.js';

export class Exchange {
  constructor(ctx, env) {
    this.env = env;
    this.store = new LedgerStore(ctx.storage);
    this.replica = new ReplicaService(this.store, env);
    this.feeds = new FeedSync(this.store, env);
  }
  async fetch(req) {
    const path = new URL(req.url).pathname;
    try {
      if (path === '/internal/replica-export') return this.replica.export();
      if (path === '/internal/replica-status') return json(this.replica.status());
      if (path === '/internal/replica-pull') {
        const { allowFrozen } = await req.json();
        return json(await this.replica.pull(allowFrozen === true));
      }
      if (req.method !== 'GET' || path.startsWith('/internal/')) {
        const blocked = this.replica.blocked();
        if (blocked) return blocked;
      }
      if (path === '/internal/tick') return json(this.feeds.tick());
      if (path === '/internal/refresh' || path === '/internal/admin-refresh') {
        const result = await this.feeds.refresh(path === '/internal/admin-refresh');
        return json(result, result.ok ? 200 : 400);
      }
      const response = await handle(req, this.env, this.store, {
        internal: path === '/internal/sync',
      });
      if (primaryRole(this.env) === 'standby' && path === '/api/state' && response.ok) {
        return json({
          ...(await response.json()),
          paused: true,
          replicationRole: 'standby',
          replicationLastSync: this.store.meta('replicaLastSync'),
        });
      }
      return response;
    } catch (e) {
      console.error('Exchange request failed', path, e);
      return unavailable();
    }
  }
}
