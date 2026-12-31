import {achievementBook} from "../features/achievements.js";
import {prepareExchange} from "./rollover.js";
import {TEST_MONTH,TEST_PURGE_AT,HOUR} from "../core/constants.js";
import {tick} from "./tick.js";
import {cutoff} from "../core/time.js";

export function mergePreviousAchievements(root,old){
 for(let [u,a] of Object.entries(old.accounts)){
  let dest=root.accounts[u];if(!dest)continue;
  dest.bankruptcies=(dest.bankruptcies||0)+Math.max(0,(a.bankruptcies||0)-(old.rolloverBankruptcies?.[u]||0));
  const from=achievementBook(a),to=achievementBook(dest);to.peak=Math.max(to.peak,from.peak);
  for(let [key,z] of Object.entries(from.stocks)){
   let d=to.stocks[key];if(!d){to.stocks[key]=structuredClone(z);continue;}
   d.best=Math.max(d.best||0,z.best||0);
   if(z.earnedAt!=null&&(d.earnedAt==null||z.earnedAt<d.earnedAt))d.earnedAt=z.earnedAt;
   // Do not overwrite current-season net P&L.
  }
 }
 root.achievementNames=[...new Set([...(root.achievementNames||[]),...(old.achievementNames||[])])];
}
export function advanceExchange(root,t,{forceMonth=null,skipCurrent=false}={}){
 prepareExchange(root,t);
 for(let [m,old] of Object.entries(root.trailing)){
  if(m===TEST_MONTH)old.testTop100Enabled=true;
  tick(old,t,{force:forceMonth===m});
  if(old.settled){
   let result=old.history.find(h=>h.month===m);
   if(result&&!root.history.some(h=>h.month===m))root.history.push(result);
   if(m===TEST_MONTH){root.testPurgeAt=Math.max(TEST_PURGE_AT,t+HOUR);}
   else{mergePreviousAchievements(root,old);root.audit.push(...old.audit.slice(old.rolloverAuditLength||0));}
   delete root.trailing[m];
  }
 }
 if(root.month===TEST_MONTH)root.testTop100Enabled=true;
 if(!skipCurrent)tick(root,t,{force:forceMonth===root.month});
 // Only purge a completed test season, never a pending settlement.
 if(!root.trailing[TEST_MONTH]&&t>=(root.testPurgeAt||TEST_PURGE_AT)&&root.month!==TEST_MONTH&&!root.testPurged){
  root.history=root.history.filter(h=>h.month!==TEST_MONTH);root.audit=root.audit.filter(e=>e.t>=cutoff(TEST_MONTH)&&e.details?.month!==TEST_MONTH);root.testPurged=true;
 }
}
