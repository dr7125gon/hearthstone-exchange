import { dayStart, marketCutoff } from '../core/time.js';
import { stockRegion } from '../core/util.js';
import { HOUR } from '../core/constants.js';

export const DAILY_PRICE_LIMIT=0.10;
export const SHORT_GRACE=10*60*1000;
export const priceLimitEnabled=(s)=>!!s.staggered&&s.month>='2027-01';
export function limitsActive(s,x,t){
  return priceLimitEnabled(s)&&x?.status==='live'&&t<marketCutoff(s,stockRegion(x))-24*HOUR;
}
function openingPrice(s,x){
  return Math.max(1,Math.round(x.listPrice??s.ipos.find(i=>i.k===x.id&&i.status==='closed')?.price??x.last??Math.max(1,Math.round(1000*(x.rank<=50?3:1)/Math.sqrt(x.rank||2001)))*(x.anchor||1)));
}
export function dailyBand(s,x,t){
  if(!limitsActive(s,x,t))return null;
  const day=dayStart(t);
  let base=x.dailyBand?.day===day?x.dailyBand.base:null;
  if(base==null){
    if(x.dailyBand)base=x.last??x.dailyBand.base;
    else {
      // On the first upgrade use a real previous close if available; otherwise
      // preserve the existing live price, not a retrospective fictitious reset.
      for(let i=s.trades.length-1;i>=0;i--){
        const v=s.trades[i];
        if(v.k===x.id&&v.t<day&&v.kind!=='liquidation-correction'){base=v.price;break;}
      }
      base??=x.last??openingPrice(s,x);
    }
  }
  base=Math.max(1,Math.round(base));
  return {day,base,lower:Math.max(1,Math.ceil(base*9/10)),upper:Math.max(1,Math.floor(base*11/10))};
}
export function ensureBand(s,x,t){
  const band=dailyBand(s,x,t);
  if(band&&x.dailyBand?.day!==band.day)x.dailyBand={day:band.day,base:band.base};
  return band;
}
export const inBand=(band,p)=>!band||(p>=band.lower&&p<=band.upper);
export const clampBand=(band,p)=>band?Math.max(band.lower,Math.min(band.upper,p)):p;
