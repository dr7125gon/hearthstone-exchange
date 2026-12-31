import * as E from './engine/index.js';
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
  const readOnly=req.method==='GET';
  const result=await (readOnly&&store.read?store.read.bind(store):store.transact.bind(store))(root=>{
    // Viewing the market must never advance time, accrue loans, or match orders.
    // The one-minute cron and actual actions own all ledger mutations.
    if(!readOnly){
      E.prepareExchange(root,now);
      if(path!=='/internal/sync')E.advanceExchange(root,now);
    }
    let s=root;
    let selected=url.searchParams.get('season')||d.season;
    if(path!=='/internal/sync'&&!['/api/register','/api/login','/api/logout','/api/admin/reset','/api/trades','/api/state'].includes(path)&&selected){
      s=E.ledgerFor(root,selected);E.fail(s,'該賽季已結算，請重新整理');
    }

    let u=Object.keys(root.accounts).find(k=>root.accounts[k].sessions.some(a=>a.hash===session&&a.exp>now))||null;
    if(path==='/api/state'&&req.method==='GET')return E.exchangeView(root,selected|| (url.searchParams.has('region')?E.regionMonth(now,E.regionCode(url.searchParams.get('region'))):root.month),u,now);
    if(path==='/api/trades'&&req.method==='GET'){let m=url.searchParams.get('month'),arch=m&&root.history.find(a=>a.month===m),ledger=E.ledgerFor(root,m);if(!ledger&&!arch)return {total:0,trades:[],names:{}};let list=arch?arch.tradeLog||[]:ledger.trades;let k=url.searchParams.get('stock'),uid=url.searchParams.get('player');list=list.filter(t=>(!k||t.k===k)&&(!uid||t.buyer===uid||t.seller===uid));let offset=Math.max(0,Math.min(list.length,Number(url.searchParams.get('offset'))||0));return {total:list.length,trades:list.slice().reverse().slice(offset,offset+100).map(E.publicTrade),names:arch?.stockNames||Object.fromEntries(Object.values(ledger.stocks).map(x=>[x.id,x.name]))};}
    if(path==='/api/admin/audit'&&req.method==='GET'){E.fail(isAdmin,'需要管理員授權');return {audit:s.audit};}
    if(req.method!=='POST')throw Error('找不到功能');
    if(path==='/internal/sync'){
      E.fail(internal,'禁止外部同步');
      let feeds=Array.isArray(d.feeds)?d.feeds:[{region:d.region||'AP',snapshot:d.snapshot,error:d.error}];
      for(let feed of feeds){
        let region=E.regionCode(feed.region);
        for(let ledger of [root,...Object.values(root.trailing)]){
          // After regional close, still accept a newly delivered *pre-close* final snapshot.
          if(!feed.snapshot){if(E.marketOpen(ledger,region,now))E.setRegionError(ledger,region,feed.error);continue;}
          try{
            let v=E.decodeSnapshot(feed.snapshot,region,ledger.month);
            let previousMonth=E.month(Date.parse(ledger.month+'-01T00:00:00+08:00')-1);
            let previous=root.trailing[previousMonth],prevSource=previous?E.regionSource(previous,region):root.history.find(h=>h.month===previousMonth)?.sources?.[region];
            // Reject publisher lag across a rollover if the source still identifies the old official season.
            if(prevSource?.season!=null&&v.season!=null&&v.season===prevSource.season)throw Error('等待官方新賽季快照');
            E.importSnapshot(ledger,v,now);
          }
          catch(e){if(E.marketOpen(ledger,region,now))E.setRegionError(ledger,region,e.message);}
        }
      }
      E.advanceExchange(root,now);return {ok:true};
    }
    if(path==='/api/register'){u=E.addAccount(s,d.name,codeHash,now);s.accounts[u].sessions.push({hash:tokenHash,exp:now+30*86400000});return {u,code};}
    if(path==='/api/login'){u=Object.keys(s.accounts).find(k=>s.accounts[k].name.toLowerCase()===String(d.name).trim().toLowerCase()&&safeEqual(s.accounts[k].hash,codeHash));E.fail(u,'帳號或登入碼錯誤');s.accounts[u].sessions=s.accounts[u].sessions.filter(a=>a.exp>now).slice(-9);s.accounts[u].sessions.push({hash:tokenHash,exp:now+30*86400000});return {u};}
    if(path==='/api/logout'){if(u)s.accounts[u].sessions=s.accounts[u].sessions.filter(a=>a.hash!==session);return {ok:true};}
    if(path.startsWith('/api/admin/')){E.fail(isAdmin,'需要管理員授權');if(path==='/api/admin/reset'){E.fail(Object.hasOwn(s.accounts,d.u),'無此帳戶');s.accounts[d.u].hash=codeHash;s.accounts[d.u].sessions=[];E.audit(s,'管理員:重設登入碼',{u:d.u},now);return {code};}if(d.action==='settle'){E.fail(now>=E.seasonEnd(s),'尚非賽季結算時間');E.advanceExchange(root,now,{forceMonth:s.month});}else E.admin(s,d,now);return {ok:true};}
    E.fail(u,'請先登入');E.fail(s.users[u],'該帳號未參與此賽季');E.fail(!s.settled&&now<E.seasonEnd(s),'該賽季已休市');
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
