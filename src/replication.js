import {assertState} from './engine.js';
export const sameSecret=(a,b)=>{if(!a||!b||a.length!==b.length)return false;let z=0;for(let i=0;i<a.length;i++)z|=a.charCodeAt(i)^b.charCodeAt(i);return z===0;};
export const primaryRole=env=>env.REPLICATION_ROLE==null||env.REPLICATION_ROLE==='active'?'active':'standby';
export function validateReplica(s,source){
 if(!s||s.format!==1||s.source!==source||!Number.isSafeInteger(s.revision)||s.revision<0||typeof s.active!=='boolean'||!Number.isFinite(s.exportedAt))throw Error('無效或來源錯誤的備援資料');
 const root=s.ledger;
 if(!root||root.version!==1||!/^\d{4}-\d{2}$/.test(root.month)||!root.accounts||!root.users||!root.stocks||!Array.isArray(root.trades)||!Array.isArray(root.orders)||!Array.isArray(root.history))throw Error('資料庫帳本格式錯誤');
 for(const a of Object.values(root.accounts))if(typeof a.hash!=='string'||!Array.isArray(a.sessions))throw Error('帳號資料不完整');
 assertState(root);return s;
}
export async function pullReplica(url,key,source,{allowFrozen=false,fetcher=fetch}={}){
 if(!url||!key)throw Error('未設定同步網址或金鑰');
 const u=new URL(url);if(u.protocol!=='https:'||u.username||u.password||u.hash)throw Error('同步網址必須為 HTTPS');
 const r=await fetcher(u,{headers:{'x-replication-key':key,'cache-control':'no-cache'},redirect:'error',signal:AbortSignal.timeout(25000)});
 if(!r.ok)throw Error('來源站暫時無法匯出（HTTP '+r.status+'）');
 const snapshot=validateReplica(await r.json(),source);
 if(!snapshot.active&&!allowFrozen)throw Error('來源站待命，不覆蓋本地帳本');
 return snapshot;
}
