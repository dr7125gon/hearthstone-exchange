import {owns,fail} from "../core/util.js";

export const p=(s,u)=>{const x=owns(s.users,u)&&s.users[u];fail(x&&!x.bankrupt,'帳戶無交易資格');return x};
export const get=(s,k)=>{const x=owns(s.stocks,k)&&s.stocks[k];fail(x,'股票不存在');return x};
export const hold=(s,u,k)=>u==='mm'?get(s,k).inventory:(s.users[u]?.hold[k]||0);
export function move(s,u,k,q){if(u==='mm')get(s,k).inventory+=q;else{s.users[u].hold[k]=(s.users[u].hold[k]||0)+q;if(!s.users[u].hold[k])delete s.users[u].hold[k];}}
export const cash=(s,u)=>u==='mm'?s.mm:s.users[u].cash;
export function money(s,u,n){if(u==='mm')s.mm+=n;else s.users[u].cash+=n;}
