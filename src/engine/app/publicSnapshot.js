// Only already-public fields are published. Never serialize a ledger, account
// object, hash, session, private condition or order into the public bucket.
import { exchangeView } from './view.js';

const pick = (o, keys) => Object.fromEntries(keys.filter(k => Object.hasOwn(o,k)).map(k=>[k,o[k]]));
const publicUserFields = ['id','name','title','hold','lent','basis','short','bankrupt','bankruptcies',
  'lifetimeBankruptcies','deliveryDefaults','lifetimeDeliveryDefaults','cash','equity','liquid','debt','score','dailyPnl','dailyBase',
  'dailyRealizedPnl','unrealizedPnl','longPnl','shortPnl','daily','rescueFunding'];
const publicFields = ['month','cutoff','test','paused','settled','source','error','markets',
  'stocks','candidates','pool','accounts','ipos','trades','history','now','settlementCap',
  'convergence','seasons','settings'];
export function publicSnapshot(root, t) {
  const views = Object.fromEntries([root,...Object.values(root.trailing || {})].map(s=>{
    const v=exchangeView(root,s.month,null,t);
    return [s.month,{
      ...pick(v,publicFields),
      users:v.users.map(a=>pick(a,publicUserFields)),
      u:null,orders:[],conditions:[],myTrades:[],achievements:v.achievements,activeTitle:null,
    }];
  }));
  return {format:1, generatedAt:t, views};
}
