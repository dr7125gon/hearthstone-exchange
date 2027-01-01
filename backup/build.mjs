import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
const root=new URL('../',import.meta.url);
const read=p=>fs.readFileSync(new URL(p,root),'utf8');
const write=(p,s)=>fs.writeFileSync(new URL(p,root),s);
const esbuild=process.env.ESBUILD_BIN||new URL('node_modules/.bin/esbuild',root).pathname;
fs.mkdirSync(new URL('docs/',root),{recursive:true});
let html=read('public/index.html').replace('href="/style.css"','href="./style.css"').replace(/src="\/app\.js(?:\?[^"]*)?"/,'src="./app.js?v=backup-3"').replace('全球 · 標準交易所','獨立備援 · 標準交易所').replace('<main>','<main><section id="backupBanner" class="panel" style="border-color:#d6aa4d;margin-bottom:12px"><strong>獨立備援交易所</strong><p id="backupStatus">正在確認備援帳本，尚未啟用前不會接受交易。</p><a href="https://hearthstone-exchange.dr7125gon444.workers.dev/">原交易所</a> <button id="replicaControl" type="button">備援切換管理</button></section>').replace('<script type="module"','<script src="./backend-config.js"></script><script type="module"');
write('docs/index.html',html);write('docs/style.css',read('public/style.css'));
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'exchange-backup-'));
fs.cpSync(new URL('public/',root),temp,{recursive:true});
const put=(p,s)=>fs.writeFileSync(path.join(temp,p),s);
const api=String.raw`import {ui} from './state.js';
import {stamp,$} from './format.js';
const BACKUP_API=String(window.BACKUP_API_URL||'').replace(/\/$/,'');
const backupToken=()=>sessionStorage.getItem('hearthstone_backup_session')||'';
async function api(route,data,admin=false){
 if(!BACKUP_API){$('backupStatus').textContent='等待管理員設定獨立資料庫。原交易所資料不會被重置。';throw Error('備援後端尚未設定');}
 let r=await fetch(BACKUP_API+'/api/'+route,{method:data===undefined?'GET':'POST',credentials:'omit',headers:{...(data!==undefined?{'content-type':'application/json'}:{}),...(backupToken()?{'x-exchange-session':backupToken()}:{}),...(admin?{'x-admin-key':ui.adminKey}:{})},...(data!==undefined?{body:JSON.stringify({...data,season:ui.S?.month})}:{})});
 let j;try{j=await r.json()}catch{throw Error('備援服務回傳異常（HTTP '+r.status+'）')}
 if(!r.ok){if(route.startsWith('state'))$('backupStatus').textContent=j.error||'備援服務無法連線';throw Error(j.error||'HTTP '+r.status);}
 if(j.backupSession){sessionStorage.setItem('hearthstone_backup_session',j.backupSession);delete j.backupSession;}
 if(route==='logout')sessionStorage.removeItem('hearthstone_backup_session');
 if(route.startsWith('state'))$('backupStatus').textContent=(j.backupEnabled?'交易開放':'待命模式：不可交易')+' · '+(j.backupMode==='isolated'?'獨立緊急帳本，不會合併原站':'移轉帳本，原站不得同時交易')+(j.backupLastSync?' · 最近同步 '+stamp(j.backupLastSync):'');
 return j;
}
export {api,BACKUP_API};
`;
put('core/api.js',api);
// Backup must use its own authoritative endpoint; never read the primary static cache.
put('core/publicSnapshot.js','export async function readPublicSnapshot(){return null;}');
const control=`
$('replicaControl').onclick=()=>modal('<h2>主備站切換</h2><p>只有另一站停止交易後，才能啟用本備援站。自動同步每五分鐘一次，緊急切換可能遺失最後一次成功同步後的交易。</p>'+field('備援管理金鑰','<input id="replicaKey" type="password" autocomplete="off">')+'<div class="row"><button id="replicaPull">擷取已凍結來源</button><button class="primary" id="replicaOn">啟用備援交易</button><button class="danger" id="replicaOff">凍結備援交易</button></div><p><label><input id="replicaEmergency" type="checkbox"> 原站完全失聯：我已在外部停用原站，並接受最後一次同步後可能遺失資料</label></p><pre id="replicaResult" style="white-space:pre-wrap"></pre>');
document.addEventListener('click',async e=>{
 const id=e.target.closest('button')?.id;if(!['replicaPull','replicaOn','replicaOff'].includes(id))return;
 if(!BACKUP_API){$('replicaResult').textContent='後端尚未設定';return;}
 if(id==='replicaOn'&&!confirm('確定原站已停止交易？'))return;
 if(id==='replicaOff'&&!confirm('確認凍結交易及定時撮合？'))return;
 if(id==='replicaPull'&&!confirm('確認來源已凍結，且本次擷取是為了交接帳本？'))return;
 const key=$('replicaKey').value,path=id==='replicaPull'?'pull':'enable',body=id==='replicaPull'?{confirm:'來源已凍結'}:{enabled:id==='replicaOn',confirm:'原站已停止交易',...($('replicaEmergency').checked?{emergencyConfirm:'我已在外部停用原站且接受最後備份後資料可能遺失'}:{})};
 try{const r=await fetch(BACKUP_API+'/control/'+path,{method:'POST',headers:{'content-type':'application/json','x-admin-key':key},body:JSON.stringify(body)});const data=await r.json();$('replicaResult').textContent=r.ok&&data.ok?'操作完成。'+(data.lastSync?'最後同步 '+stamp(data.lastSync):''):(data.error||'操作失敗');if(r.ok&&data.ok)await refresh(true,true);}catch(e){$('replicaResult').textContent=e.message;}
});
`;
put('backup-control.js',"import {$} from './core/format.js';\nimport {field} from './core/selectors.js';\nimport {modal} from './components/modal.js';\nimport {refresh} from './core/refresh.js';\nimport {BACKUP_API} from './core/api.js';\n"+control);
fs.appendFileSync(path.join(temp,'app.js'),"\nimport './backup-control.js';\n");
try {
 execFileSync(esbuild,[path.join(temp,'app.js'),'--bundle','--format=esm','--outfile='+new URL('docs/app.js',root).pathname],{stdio:'inherit'});
 execFileSync(esbuild,[new URL('backup/edge.mjs',root).pathname,'--bundle','--format=esm','--platform=neutral','--outfile='+new URL('backup/deploy-edge.js',root).pathname],{stdio:'inherit'});
} finally {fs.rmSync(temp,{recursive:true,force:true});}
if(!fs.existsSync(new URL('docs/backend-config.js',root)))write('docs/backend-config.js',"// Public endpoint only. Never put admin or service-role keys here.\nwindow.BACKUP_API_URL = '';\n");
write('docs/.nojekyll','');
