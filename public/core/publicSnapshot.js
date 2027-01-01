// Only use the public projection on public screens. Private orders/conditions
// are refreshed against the authoritative writer on the account screens and
// after each command. A stale snapshot must never overwrite a newer live view.
export const SNAPSHOT_URL='https://wukbzxlqltvfoeugbdau.supabase.co/storage/v1/object/public/exchange-public/market.json';
const publicPages = new Set(['market','players','history']);
export const usesPublicSnapshot = (ui) => !!ui.S && publicPages.has(ui.page);
export function mergePublicSnapshot(payload, ui, now=Date.now()) {
  const stamp=payload?.generatedAt;
  if(payload?.format!==1 || !Number.isFinite(stamp) || stamp > now+60000 || now-stamp>15*60000)
    return null;
  const current=ui.S;
  const sample=Object.values(payload.views || {})[0];
  const month=ui.seasonChoice==='auto' ? sample?.seasons?.byRegion?.[ui.marketRegion] : ui.seasonChoice;
  const v=payload.views?.[month];
  if(!v || !Array.isArray(v.stocks) || !Array.isArray(v.users) || !Array.isArray(v.trades)) return null;
  // A new session/season requires a direct auth/ledger check.
  if(current.u && current.month!==v.month) return null;
  if(current.month===v.month && (current.now || 0)>stamp) return current;
  if(!current.u) return {...v,publicSnapshotAt:stamp};
  const own=current.users.find(a=>a.id===current.u);
  const updated=v.users.find(a=>a.id===current.u);
  if(!own||!updated) return null;
  const mine=new Map([...current.myTrades,...v.trades.filter(t=>t.buyer===current.u||t.seller===current.u)].map(t=>[t.id,t]));
  return {...v,u:current.u,users:v.users.map(a=>a.id===current.u?{...own,...a}:a),
    orders:current.orders,conditions:current.conditions,achievements:current.achievements,
    activeTitle:current.activeTitle,myTrades:[...mine.values()].sort((a,b)=>Number(b.id)-Number(a.id)).slice(0,100),
    ipos:v.ipos.map(i=>({...i,myBid:current.ipos.find(x=>x.id===i.id)?.myBid})),
    publicSnapshotAt:stamp,privateSnapshotAt:current.privateSnapshotAt??current.now};
}
let retryAt=0;
export async function readPublicSnapshot(ui, fetcher=fetch) {
  if(!usesPublicSnapshot(ui) || Date.now()<retryAt) return null;
  try {
    const r=await fetcher(SNAPSHOT_URL,{credentials:'omit',signal:AbortSignal.timeout(5000)});
    if(!r.ok) throw Error('snapshot unavailable');
    const result=mergePublicSnapshot(await r.json(),ui);
    if(!result) throw Error('snapshot stale or incompatible');
    return result;
  }catch{
    retryAt=Date.now()+5*60000;
    return null;
  }
}
