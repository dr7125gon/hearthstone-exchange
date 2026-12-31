import {regionCode,fail,stockRegion,rawStockName,owns,values} from "../core/util.js";
import {regionMonth,dayStart,month,taipeiDay,snapshotMonth} from "../core/time.js";
import {HOUR} from "../core/constants.js";
import {marketState} from "../state/regions.js";

export function decodeSnapshot(d,region='AP',targetMonth=null){
 region=regionCode(region);let sourceRegion=region==='NA'?'US':region;
 fail(d?.format===1&&d.region===sourceRegion&&d.mode==='standard'&&!d.sample&&Array.isArray(d.names)&&Array.isArray(d.snapshots),'不是該區正式標準快照');
 const valid=v=>Number.isFinite(Date.parse(v?.end))&&Array.isArray(v.ranks)&&Number.isSafeInteger(v.total)&&v.ranks.length>=Math.min(2000,v.total)&&v.consistency==='boundary_checked_not_atomic'&&!v.partial&&!v.rescue&&!v.stale;
 const all=d.snapshots.filter(v=>valid(v)&&(!targetMonth||regionMonth(Date.parse(v.end),region)===targetMonth)).sort((a,b)=>Date.parse(b.end)-Date.parse(a.end)),v=all[0];fail(v,'沒有完整快照');
 const namesOf=v=>v.ranks.slice(0,2000).map(i=>d.names[i]);
 let end=Date.parse(v.end),names=namesOf(v);fail(names.every(n=>typeof n==='string'&&(region!=='AP'||n.length)),'排名索引錯誤');
 const midnight=dayStart(end),prev=all.find(v=>{let p=Date.parse(v.end);return p<midnight&&p>=midnight-24*HOUR&&month(p)===month(end);});
 let previous=null;if(prev){let n=namesOf(prev);if(n.every(x=>typeof x==='string'&&(region!=='AP'||x.length)))previous={end:Date.parse(prev.end),names:n};}
 return {end,season:d.season,names,previous,region};
}
export function rememberRankClose(s,v){
 const date=taipeiDay(v.end),midnight=dayStart(v.end);
 const inPreviousDay=end=>Number.isFinite(end)&&end>=midnight-24*HOUR&&end<midnight&&snapshotMonth(s,end,v.region||'AP')===s.month;
 if(s.rankBaseline?.date!==date)s.rankBaseline={date,end:null,ranks:{},verified:false};
 let b=s.rankBaseline;
 // A previously processed snapshot preserves the verified primary identity of same-name players.
 if(inPreviousDay(s.source?.end)&&(b.end===null||s.source.end>=b.end)){
  b.end=s.source.end;b.ranks=Object.fromEntries(s.candidates.filter(c=>!c.ambiguous).map(c=>[c.name,c.rank]));b.verified=true;
 }
 if(v.previous&&inPreviousDay(v.previous.end)&&(b.end===null||v.previous.end>b.end)){
  let counts=new Map();for(let n of v.previous.names)counts.set(n,(counts.get(n)||0)+1);
  b.end=v.previous.end;b.ranks=Object.fromEntries(v.previous.names.map((n,i)=>[n,i+1]).filter(([n])=>counts.get(n)===1));b.verified=false;
 }
}
export function dailyRankChange(s,x,t){
 let m=marketState(s,stockRegion(x)),b=m.rankBaseline,n=rawStockName(x);
 if(!b||b.date!==taipeiDay(t)||x.absent||x.ambiguous||!owns(b.ranks,n)||(!b.verified&&(m.sameNameTracks||[]).some(y=>y.name===n)))return {previousRank:null,rankChange:null};
 let previousRank=b.ranks[n];return {previousRank,rankChange:previousRank-x.rank};
}
// Same-name listings only follow the highest-ranked identified occurrence.
// A lower homonym is never eligible. Keep the primary's last rank even if absent.
export function sameNameCandidates(s,names){
 const groups=new Map();names.forEach((name,i)=>{if(!name.trim())return;if(!groups.has(name))groups.set(name,[]);groups.get(name).push(i+1);});
 const tracks=new Map((s.sameNameTracks||[]).map(x=>[x.name,x])), blocked=new Set(), list=[];
 const activeStocks=values(s.stocks).filter(x=>['live','ipo'].includes(x.status));const priorByName=new Map();for(let c of s.candidates){let n=c.rawName||c.name;if(!priorByName.has(n))priorByName.set(n,[]);priorByName.get(n).push(c);}
 const near=(a,b)=>Math.abs(a-b)<=Math.max(10,Math.min(60,Math.ceil(b*.12)));
 for(const [name,rs] of groups){
  let tr=tracks.get(name);
  let prior=priorByName.get(name)||[];if(!tr&&rs.length===1&&prior.length<2){list.push({name,rank:rs[0],ambiguous:false});continue;}
  if(!tr){let old=activeStocks.find(x=>x.name===name)?.rank??s.candidates.find(c=>c.name===name)?.rank??rs[0];tr={name,rank:old,secondary:prior.filter(c=>c.rank!==old).map(c=>c.rank),uncertain:false};tracks.set(name,tr);}
  let close=rs.filter(r=>near(r,tr.rank)),primary=close.length===1&&close[0]===rs[0]&&!tr.uncertain;
  // If several occurrences could be the earlier primary, do not guess.
  if(close.length>1||close.length===1&&close[0]!==rs[0]||primary&&tr.secondary.some(r=>near(rs[0],r))){tr.uncertain=true;primary=false;}
  if(!primary){
   // Missing primary and a familiar lower homonym: leave the old stock absent, never transfer it.
   if(tr.uncertain||!rs.every(r=>tr.secondary.some(old=>near(r,old)))){tr.uncertain=true;blocked.add(name);}
  }else{tr.rank=rs[0];if(rs.length>1)tr.secondary=rs.slice(1);}
  for(let i=0;i<rs.length;i++){let rank=rs[i];if(primary&&i===0)list.push({name,rank,ambiguous:false,primary:true,rawName:name});else {let n=primary?i+1:i+2,label=name+'（同名 '+n+'）';while(groups.has(label)||list.some(c=>c.name===label))label=name+'（同名 '+(++n)+'）';list.push({name:label,rawName:name,rank,ambiguous:true,duplicate:true});}}
 }
 // Tracks survive out-of-board periods for the entire season.
 s.sameNameTracks=[...tracks.values()];return {list:list.sort((a,b)=>a.rank-b.rank),blocked,tracks};
}
