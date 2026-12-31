import * as E from './engine.js';
const hex=b=>Array.from(new Uint8Array(b),x=>x.toString(16).padStart(2,'0')).join('');
const random=(n=24)=>hex(crypto.getRandomValues(new Uint8Array(n)));
const hash=async s=>hex(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s)));
const json=(d,status=200,headers={})=>Response.json(d,{status,headers:{'cache-control':'no-store','x-content-type-options':'nosniff',...headers}});
const cookie=(r)=>r.headers.get('Cookie')?.match(/(?:^|;\s*)session=([a-f0-9]+)/)?.[1]||'';
const safeEqual=(a,b)=>{if(typeof a!=='string'||typeof b!=='string'||a.length!==b.length)return false;let z=0;for(let i=0;i<a.length;i++)z|=a.charCodeAt(i)^b.charCodeAt(i);return z===0};
export async function handle(req,env,store,{internal=false,now=Date.now()}={}){
 try{
  const url=new URL(req.url),path=url.pathname;
  if(req.method!=='GET'&&req.method!=='POST')return json({error:'Method not allowed'},405);
  if(req.method==='POST'&&!internal){let origin=req.headers.get('Origin');E.fail(!origin||origin===url.origin,'禁止跨站請求');E.fail(Number(req.headers.get('content-length')||0)<100000,'請求過大');}
  let d=req.method==='POST'?await req.json():{};
  const session=await hash(cookie(req));
  const isAdmin=env.ADMIN_KEY&&safeEqual(req.headers.get('x-admin-key'),env.ADMIN_KEY);
  const code=(path==='/api/register'||path==='/api/admin/reset')?random(16):null;
  const codeHash=code?await hash(code):path==='/api/login'?await hash(String(d.code||'')):'';
  const token=['/api/register','/api/login'].includes(path)?random(32):null;
  const tokenHash=token?await hash(token):null;
  const result=store.transact(s=>{
    if(env.TEST_TOP100_FORCE_LIST==='true'&&s.month===E.TEST_MONTH&&now<E.cutoff(s.month))s.testTop100Enabled=true;
    if(path!=='/internal/sync')E.tick(s,now);
    let u=Object.keys(s.accounts).find(k=>s.accounts[k].sessions.some(a=>a.hash===session&&a.exp>now))||null;
    if(path==='/api/state'&&req.method==='GET')return E.view(s,u,now);
    if(path==='/api/trades'&&req.method==='GET'){let m=url.searchParams.get('month'),arch=m&&s.history.find(a=>a.month===m);if(m===E.TEST_MONTH&&now>=E.TEST_PURGE_AT||m&&m!==s.month&&!arch)return {total:0,trades:[],names:{}};let list=arch?arch.tradeLog||[]:s.trades;let k=url.searchParams.get('stock'),uid=url.searchParams.get('player');list=list.filter(t=>(!k||t.k===k)&&(!uid||t.buyer===uid||t.seller===uid));let offset=Math.max(0,Math.min(list.length,Number(url.searchParams.get('offset'))||0));return {total:list.length,trades:list.slice().reverse().slice(offset,offset+100).map(E.publicTrade),names:arch?.stockNames||Object.fromEntries(Object.values(s.stocks).map(x=>[x.id,x.name]))};}
    if(path==='/api/admin/audit'&&req.method==='GET'){E.fail(isAdmin,'需要管理員授權');return {audit:s.audit};}
    if(req.method!=='POST')throw Error('找不到功能');
    if(path==='/internal/sync'){
      E.fail(internal,'禁止外部同步');
      if(now>=E.cutoff(s.month))E.tick(s,now);
      let feeds=Array.isArray(d.feeds)?d.feeds:[{region:d.region||'AP',snapshot:d.snapshot,error:d.error}];
      let changed=false;
      for(let feed of feeds){let region=E.regionCode(feed.region);if(feed.snapshot){try{let v=E.decodeSnapshot(feed.snapshot,region);if(E.applySnapshot(s,v,now))changed=true;}catch(e){E.setRegionError(s,region,e.message);}}else E.setRegionError(s,region,feed.error);}
      if(changed)E.quote(s,now);
      E.tick(s,now);return {ok:true};
    }
    if(path==='/api/register'){u=E.addAccount(s,d.name,codeHash,now);s.accounts[u].sessions.push({hash:tokenHash,exp:now+30*86400000});return {u,code};}
    if(path==='/api/login'){u=Object.keys(s.accounts).find(k=>s.accounts[k].name.toLowerCase()===String(d.name).trim().toLowerCase()&&safeEqual(s.accounts[k].hash,codeHash));E.fail(u,'帳號或登入碼錯誤');s.accounts[u].sessions=s.accounts[u].sessions.filter(a=>a.exp>now).slice(-9);s.accounts[u].sessions.push({hash:tokenHash,exp:now+30*86400000});return {u};}
    if(path==='/api/logout'){if(u)s.accounts[u].sessions=s.accounts[u].sessions.filter(a=>a.hash!==session);return {ok:true};}
    if(path.startsWith('/api/admin/')){E.fail(isAdmin,'需要管理員授權');if(path==='/api/admin/reset'){E.fail(Object.hasOwn(s.accounts,d.u),'無此帳戶');s.accounts[d.u].hash=codeHash;s.accounts[d.u].sessions=[];E.audit(s,'管理員:重設登入碼',{u:d.u},now);return {code};}E.admin(s,d,now);return {ok:true};}
    E.fail(u,'請先登入');
    let filled,amended;let isTrade=['/api/order','/api/short','/api/cover','/api/amend','/api/finance-buy'].includes(path),orderId=isTrade?String(s.seq+1):null,tradeStart=s.trades.length;
    switch(path){
      case'/api/propose':E.propose(s,u,String(d.name),now,d.region||'AP');break;
      case'/api/bid':E.bid(s,u,d,now);break;
      case'/api/order':filled=E.order(s,u,d,now);break;
      case'/api/amend':amended=E.amendOrder(s,u,d,now);orderId=amended.orderId;filled=amended.filled;break;
      case'/api/amend-condition':E.amendCondition(s,u,d,now);break;
      case'/api/cancel':E.revoke(s,u,String(d.id));break;
      case'/api/condition':E.conditions(s,u,d,now);break;
      case'/api/cancel-condition':E.revokeCondition(s,u,d.id);break;
      case'/api/short':filled=E.short(s,u,d,now);break;
      case'/api/cover':filled=E.cover(s,u,d.k,d.q,now,false,d);break;
      case'/api/margin':E.margin(s,u,d.k,d.amount);break;
      case'/api/credit-borrow':E.borrowCredit(s,u,d.amount,now);break;
      case'/api/bank-repay':E.repayBank(s,u,d,now);break;
      case'/api/finance-buy':filled=E.financeBuy(s,u,d,now);break;
      case'/api/declare-bankruptcy':E.declareBankruptcy(s,u,now);break;
      case'/api/revive':E.revive(s,u,now);break;
      case'/api/title':E.selectTitle(s,u,d.title,now);break;
      default:throw Error('找不到功能');
    }
    E.tick(s,now);
    if(isTrade){let actual=s.trades.slice(tradeStart).filter(t=>t.buyOrder===orderId||t.sellOrder===orderId).reduce((a,t)=>a+t.q,0);let remaining=s.orders.find(o=>o.id===orderId)?.q||0;return {ok:true,filled:actual||filled||0,remaining,cancelled:Math.max(0,Number(d.q)-Math.max(actual,filled||0)-remaining),...(amended?{retainedPriority:amended.retainedPriority}:{})};}
    return {ok:true,filled};
  });
  let headers={};if(token)headers['set-cookie']='session='+token+'; Path=/; HttpOnly; SameSite=Strict; Max-Age=2592000'+(url.protocol==='https:'?'; Secure':'');
  if(path==='/api/logout')headers['set-cookie']='session=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0';
  return json(result,200,headers);
 }catch(e){return json({error:e.message||'操作失敗'},400);}
}
export async function getSnapshot(url){let r=await fetch(url+'?stock='+Date.now(),{headers:{'cache-control':'no-cache'},signal:AbortSignal.timeout(20000)});if(!r.ok)throw Error('快照 HTTP '+r.status);return await r.json();}





export async function getRegionalSnapshots(env){
 const feeds=[['AP',env.SNAPSHOT_URL],['NA',env.SNAPSHOT_NA_URL||'https://github.com/dr7125gon/hearthstone-ladder/releases/download/exchange-snapshot-us/latest.json'],['EU',env.SNAPSHOT_EU_URL||'https://github.com/dr7125gon/hearthstone-ladder/releases/download/exchange-snapshot-eu/latest.json']];
 return Promise.all(feeds.map(async ([region,url])=>{try{return {region,snapshot:await getSnapshot(url)};}catch(e){return {region,error:e.message};}}));
}
