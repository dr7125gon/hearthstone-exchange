import { releaseShort } from '../state/ledger.js';
import { cancel } from '../state/orderbook.js';
import { audit } from '../state/fresh.js';

function defaultShort(s, u, k) {
  let a = s.users[u],
    z = a.short[k];
  if (!z) return; // delisting: borrow closes with zero claim; no shares returned because issued shares are void.
  releaseShort(s, z, u);
  delete a.short[k];
}
export function delist(s, x, t) {
  const pnl = [];
  cancel(s, (o) => o.k === x.id);
  for (let a of s.ipos.filter((a) => a.k === x.id && a.status === 'open')) {
    a.status = 'cancelled';
    a.bids = [];
  }
  for (let u of Object.keys(s.users)) {
    let a = s.users[u],
      q = a.hold[x.id] || 0,
      basis = a.basis?.[x.id],
      z = a.short[x.id];
    if (q && Number.isFinite(basis)) pnl.push({ u, name: x.name, kind: 'fan', amount: -q * basis });
    if (z) pnl.push({ u, name: x.name, kind: 'anti', amount: z.proceeds });
    if(a.lent)delete a.lent[x.id];
    if(a.lendOffer)delete a.lendOffer[x.id];
    delete s.users[u].hold[x.id];
    delete s.users[u].basis?.[x.id];
    defaultShort(s, u, x.id);
  }
  for (let c of s.conditions.filter((c) => c.k === x.id && c.status === 'waiting'))
    c.status = 'cancelled';
  x.inventory = 0;
  x.loaned = 0;
  if(x.naked!==undefined)x.naked=0;
  if(x.failedNaked!==undefined)x.failedNaked=0;
  if(x.playerLoaned!==undefined)x.playerLoaned=0;
  if(x.defaultLenders)delete x.defaultLenders;
  x.status = 'delisted';
  x.last = 0;
  audit(s, '下市', { k: x.id }, t);
  return pnl;
}
