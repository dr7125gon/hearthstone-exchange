import http from 'node:http';
import {freeze} from 'immer';
import {editLedger} from './src/storage/draft.js';
import fs from 'node:fs';
import path from 'node:path';
import {migrateExchange,fresh,assertState,advanceExchange} from './src/engine.js';
import {handle,getRegionalSnapshots} from './src/api.js';
const env={SNAPSHOT_NA_URL:process.env.SNAPSHOT_NA_URL,SNAPSHOT_EU_URL:process.env.SNAPSHOT_EU_URL,ADMIN_KEY:process.env.ADMIN_KEY||'',SNAPSHOT_URL:process.env.SNAPSHOT_URL||'https://dr7125gon.github.io/hearthstone-ladder/data/latest.json'};
const filename=process.env.STATE_FILE||'local-state.json';let state=fs.existsSync(filename)?migrateExchange(JSON.parse(fs.readFileSync(filename))):fresh();
freeze(state,true);
const store={
  read(fn){ return structuredClone(fn(state)); },
  transact(fn){
    const {state:next,result}=editLedger(state,fn);
    if(next===state)return result;
    assertState(next);
    const encoded=JSON.stringify(next);
    fs.writeFileSync(filename+'.tmp',encoded);
    fs.renameSync(filename+'.tmp',filename);
    state=freeze(next,true);
    return result;
  }
};
async function sync(){let data={feeds:await getRegionalSnapshots(env)};const res=await handle(new Request('http://localhost/internal/sync',{method:'POST',body:JSON.stringify(data)}),env,store,{internal:true});console.log('sync',await res.text());}
const port=Number(process.env.PORT)||8787;
http.createServer(async (req,res)=>{try{let url=new URL(req.url,'http://localhost:'+port);if(url.pathname.startsWith('/api/')){let chunks=[];for await(let c of req)chunks.push(c);let r=await handle(new Request(url,{method:req.method,headers:req.headers,...(req.method==='POST'?{body:Buffer.concat(chunks)}:{})}),env,store);res.writeHead(r.status,Object.fromEntries(r.headers));res.end(Buffer.from(await r.arrayBuffer()));return;}let file=path.resolve('public',url.pathname==='/'?'index.html':'.'+url.pathname);if(!file.startsWith(path.resolve('public')+'/'))throw Error('not found');let ext=path.extname(file);res.writeHead(200,{'content-type':({'html':'text/html','js':'text/javascript','css':'text/css'})[ext.slice(1)]||'application/octet-stream'});res.end(fs.readFileSync(file));}catch(e){if(!res.headersSent)res.writeHead(404);res.end('Not found')}}).listen(port,()=>console.log('http://localhost:'+port));
if(process.env.NO_SYNC!=='1'){sync();setInterval(sync,300000).unref();setInterval(()=>store.transact(s=>{advanceExchange(s,Date.now());}),60000).unref();}
