import {releaseShort} from "../state/ledger.js";
import {migrateTradePnl} from "./legacy.js";
import {syncAchievements,stockAchievementResult} from "../features/achievements.js";
import {cancel} from "../state/orderbook.js";
import {audit} from "../state/fresh.js";
import {regionCode,fail,values,stockRegion,rawStockName} from "../core/util.js";
import {marketState} from "../state/regions.js";
import {marketCutoff,snapshotMonth} from "../core/time.js";
import {rememberRankClose,sameNameCandidates} from "../market/snapshot.js";
import {HOUR} from "../core/constants.js";

export function defaultShort(s,u,k,t){let a=s.users[u],z=a.short[k];if(!z)return; // delisting: borrow closes with zero claim; no shares returned because issued shares are void.
releaseShort(s,z,u);delete a.short[k];}
export function delist(s,x,t){migrateTradePnl(s);syncAchievements(s,t);cancel(s,o=>o.k===x.id);for(let a of s.ipos.filter(a=>a.k===x.id&&a.status==='open')){a.status='cancelled';a.bids=[]}for(let u of Object.keys(s.users)){let a=s.users[u],q=a.hold[x.id]||0,basis=a.basis?.[x.id],z=a.short[x.id];if(q&&Number.isFinite(basis))stockAchievementResult(s,u,x.name,'fan',-q*basis,s.month,t);if(z)stockAchievementResult(s,u,x.name,'anti',z.proceeds,s.month,t);delete s.users[u].hold[x.id];delete s.users[u].basis?.[x.id];defaultShort(s,u,x.id,t);}for(let c of s.conditions.filter(c=>c.k===x.id&&c.status==='waiting'))c.status='cancelled';x.inventory=0;x.loaned=0;x.status='delisted';x.last=0;audit(s,'下市',{k:x.id},t)}
export function applySnapshot(s,v,t){
 let region=regionCode(v.region||'AP'),m=marketState(s,region,true);
 fail(v.end<=t+60000&&(t-v.end<=30*60000||s.staggered&&t>=marketCutoff(s,region)&&v.end>=marketCutoff(s,region)-10*60000&&v.end<marketCutoff(s,region)),'快照時間異常或過舊');
 if(snapshotMonth(s,v.end,region)!==s.month||m.source&&v.end<m.source.end)return false;
 let actual=values(s.stocks).filter(x=>stockRegion(x)===region);
 // Local name tracking never sees a listing or a candidate from another region.
 let ctx={...m,month:s.month,staggered:s.staggered,stocks:Object.fromEntries(actual.map(x=>[x.id,{...x,name:rawStockName(x)}]))};
 rememberRankClose(ctx,v);m.rankBaseline=ctx.rankBaseline;
 if(m.source&&v.end===m.source.end&&m.sameNameTracks){m.sourceError='';return false;}
 let {list,blocked,tracks}=sameNameCandidates(ctx,v.names);m.candidates=list;m.sameNameTracks=ctx.sameNameTracks;
 let ranks=new Map(list.filter(c=>!c.ambiguous).map(c=>[c.name,c.rank]));
 for(let x of actual.filter(x=>['live','ipo'].includes(x.status))){
  let name=rawStockName(x);
  if(blocked.has(name)){x.ambiguous=true;x.missing=0;cancel(s,o=>o.k===x.id);continue;}
  if(x.ambiguous&&!tracks.has(name))continue;
  if(ranks.has(name)){x.ambiguous=false;x.rank=ranks.get(name);x.missing=0;x.absent=false;}
  else{if(x.ambiguous)continue;x.absent=true;if(m.source&&v.end-m.source.end<=10*60000)x.missing=(x.missing||0)+(v.end-m.source.end);else x.missing=0;if(x.missing>=HOUR)delist(s,x,t);}
 }
 m.source={end:v.end,season:v.season};m.sourceError='';return true;
}
