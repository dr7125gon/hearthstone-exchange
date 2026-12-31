import {fresh,credit,audit} from "../state/fresh.js";
import {TEST_MONTH,REGIONS,TEST_PURGE_AT} from "../core/constants.js";
import {isolateTestRecords,purgeTestRecords} from "./testPolicy.js";
import {month,seasonEnd,marketOpen,marketCutoff,regionMonth} from "../core/time.js";
import {values} from "../core/util.js";

export function newSeason(s,t){
 let old=s.month,next=fresh(t);
 Object.assign(next,{accounts:s.accounts,history:s.history,audit:s.audit,seq:s.seq,pnlVersion:1,achievementVersion:1,achievementCursor:0,achievementNames:s.achievementNames,testIsolationVersion:s.testIsolationVersion,testPurged:s.testPurged});
 for(let u of Object.keys(next.accounts))credit(next,u);
 if(old===TEST_MONTH){next.testIsolationVersion=0;isolateTestRecords(next,t);}
 audit(next,'新賽季',{from:old,month:next.month},t);
 purgeTestRecords(next,t);Object.assign(s,next);
}
// Production: each month has a distinct cash/share/bank ledger. The calendar
// month opens for AP while the preceding ledger remains alive for EU and NA.
export function prepareExchange(root,t){
 root.staggered=true;root.trailing??={};
 if(month(t)>root.month){
  const oldMonth=root.month,old={...root};delete old.trailing;
  old.accounts=structuredClone(root.accounts);
  old.history=[];old.audit=root.audit.filter(e=>e.t>=Date.parse(oldMonth+'-01T00:00:00+08:00'));old.rolloverAuditLength=old.audit.length;
  old.rolloverBankruptcies=Object.fromEntries(Object.entries(old.accounts).map(([u,a])=>[u,a.bankruptcies||0]));
  const next=fresh(t),accounts=structuredClone(root.accounts),history=root.history,trail=root.trailing;
  if(!root.settled)trail[oldMonth]=old;
  Object.assign(next,{staggered:true,trailing:trail,accounts,history,audit:[...root.audit],seq:root.seq,settings:{...root.settings},pnlVersion:1,achievementVersion:1,achievementCursor:0,achievementNames:[...(root.achievementNames||[])],testIsolationVersion:root.testIsolationVersion,testPurged:root.testPurged,testPurgeAt:root.testPurgeAt});
  for(let u of Object.keys(accounts))credit(next,u);
  if(oldMonth===TEST_MONTH){next.testIsolationVersion=0;isolateTestRecords(next,t);}
  for(let k of Object.keys(root))delete root[k];
  Object.assign(root,next);
  audit(root,'新賽季',{from:oldMonth,month:root.month},t);
 }
 return root;
}
export const ledgerFor=(root,m)=>!m||m===root.month?root:root.trailing?.[m];
export function exchangeMonths(root,t){
 return {current:root.month,active:[root,...values(root.trailing||{})].map(s=>({month:s.month,cutoff:seasonEnd(s),markets:Object.fromEntries(REGIONS.map(r=>[r,{open:marketOpen(s,r,t),cutoff:marketCutoff(s,r)}])),settlementError:s.sourceError?.includes('缺最終快照')?s.sourceError:null})),byRegion:Object.fromEntries(REGIONS.map(r=>[r,regionMonth(t,r)])),testPurgeAt:root.testPurgeAt||TEST_PURGE_AT};
}
