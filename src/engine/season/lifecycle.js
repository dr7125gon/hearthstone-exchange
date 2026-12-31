import {applySnapshot} from "../market/snapshot.js";
import {syncAchievements,recordEarnings} from "../features/achievements.js";
import {delist} from "./delist.js";
import {validateSettlement,settle} from "./settle.js";
import {accrueBank} from "../state/loans.js";

// A rejected or duplicate snapshot keeps the legacy false result.
export function importSnapshot(s,v,t){
 const pending=applySnapshot(s,v,t);
 if(!pending)return false;
 for(const k of pending){
  syncAchievements(s,t);
  recordEarnings(s,delist(s,s.stocks[k],t),t);
 }
 return true;
}

export function closeSeason(s,t,force=false){
 if(s.settled)return;
 validateSettlement(s,t,force);
 accrueBank(s,t);
 // Realized trades must precede settlement P&L for peak-based titles.
 syncAchievements(s,t);
 const earnings=settle(s,t,force);
 recordEarnings(s,earnings,t,s.history.at(-1).results);
}
