// Dedicated published projection. The caller must pass the whitelisted
// publicSnapshot, not the private ledger or credentials.
export async function publishPublicMarket(env, snapshot, fetcher=fetch) {
  if (!snapshot || snapshot.format!==1 || !Number.isFinite(snapshot.generatedAt) ||
      !snapshot.views || typeof snapshot.views!=='object') return false;
  const url=env.SUPABASE_URL, key=env.SUPABASE_SERVICE_ROLE_KEY;
  if(!url||!key) return false;
  for(const v of Object.values(snapshot.views)) {
    if(v.u!==null || v.orders?.length || v.conditions?.length || v.myTrades?.length ||
       !Array.isArray(v.users) || Object.values(v.accounts||{}).some(n=>typeof n!=='string'))
      throw Error('Refusing non-public exchange snapshot');
  }
  const r=await fetcher(url.replace(/\/$/,'')+'/storage/v1/object/exchange-public/market.json',{
    method:'POST',
    headers:{apikey:key,Authorization:'Bearer '+key,'Content-Type':'application/json','x-upsert':'true','cache-control':'60'},
    body:JSON.stringify(snapshot),
  });
  if(!r.ok) throw Error('Public snapshot upload failed: '+r.status);
  return true;
}
