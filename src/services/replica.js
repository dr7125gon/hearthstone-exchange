import { primaryRole, pullReplica } from '../replication.js';
import { publicSnapshot } from '../engine/app/publicSnapshot.js';
import { json } from '../worker/http.js';

export class ReplicaService {
  constructor(store, env) {
    this.store = store;
    this.env = env;
  }
  status() {
    return {
      role: primaryRole(this.env),
      lastSync: this.store.meta('replicaLastSync'),
      sourceRevision: this.store.meta('replicaSourceRevision'),
      revision: this.store.meta('replicationRevision') || 0,
      handoffReady: this.store.meta('replicaReady'),
    };
  }
  export() {
    const ledger = this.store.snapshot();
    if (!ledger) return json({ error: '尚無帳本' }, 404);
    const now=Date.now();
    return json({
      format: 1,
      source: 'cloudflare',
      revision: this.store.meta('replicationRevision') || 0,
      active: primaryRole(this.env) === 'active',
      exportedAt: now,
      // Replica can publish this projection without another request to the primary.
      publicSnapshot: publicSnapshot(ledger,now),
      ledger,
    });
  }
  blocked() {
    if (primaryRole(this.env) === 'standby')
      return json({ error: '原交易所目前待命，禁止交易或定時撮合' }, 503);
    if (this.env.REPLICATION_KEY && this.store.meta('replicaReady') === 0)
      return json({ error: '備援站尚未交回凍結帳本，禁止開放原站' }, 409);
  }
  async pull(allowFrozen = false) {
    if (primaryRole(this.env) !== 'standby') throw Error('主站仍開放交易，禁止覆蓋帳本');
    if (this.running) return { ok: true, pending: true };
    this.running = true;
    try {
      const remote = await pullReplica(
        this.env.REPLICATION_PEER_URL,
        this.env.REPLICATION_KEY,
        'supabase',
        { allowFrozen },
      );
      const previous = this.store.meta('replicaSourceRevision') ?? -1;
      if (remote.revision < previous) throw Error('拒絕舊版帳本');
      if (remote.revision === previous) {
        // An unchanged revision says nothing about the current writer.
        const ready = remote.active ? 0 : 1;
        if (this.store.meta('replicaReady') !== ready) this.store.setMeta('replicaReady', ready);
        return {
          ok: true,
          unchanged: true,
          revision: remote.revision,
          lastSync: this.store.meta('replicaLastSync'),
        };
      }
      this.store.replace(remote);
      return { ok: true, revision: remote.revision, lastSync: this.store.meta('replicaLastSync') };
    } finally {
      this.running = false;
    }
  }
}
