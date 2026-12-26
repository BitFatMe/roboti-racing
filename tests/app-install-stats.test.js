'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const http=require('node:http');
const {spawn}=require('node:child_process');
const vm=require('node:vm');

function freePort(){
 return new Promise((resolve,reject)=>{
  const s=http.createServer();
  s.once('error',reject);s.listen(0,'127.0.0.1',()=>{const p=s.address().port;s.close(()=>resolve(p));});
 });
}
async function waitReady(base,child){
 for(let attempt=0;attempt<80;attempt++){
  if(child.exitCode!==null)throw Error('Server exited: '+child.exitCode);
  try{const r=await fetch(base+'/api/health');if(r.ok)return;}
  catch{}
  await new Promise(resolve=>setTimeout(resolve,150));
 }
 throw Error('Timed out waiting for local test server');
}
function compileScripts(filename){
 const html=fs.readFileSync(filename,'utf8');
 const matches=[...html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/gi)];
 for(const [index,match] of matches.entries())new vm.Script(match[1],{filename:filename+' script#'+(index+1)});
 return {html,scripts:matches.length};
}

test('official PWA install signals: dedupe, authorization, privacy, and unchanged races',async t=>{
 const files=['admin_stats.html','public/app/index.html','public/app/install.html'];
 for(const file of files)assert.ok(compileScripts(path.join(__dirname,'..',file)).scripts>=1);
 const root=path.join(__dirname,'..');
 const dbdir=fs.mkdtempSync(path.join(os.tmpdir(),'roboti-installs-'));
 const port=await freePort();
 const child=spawn(process.execPath,['--disable-warning=ExperimentalWarning','server.js'],{
  cwd:root,env:{...process.env,PORT:String(port),SCORE_DB_DIR:dbdir,ANALYTICS_PASSWORD:'test-only-password'},
  stdio:['ignore','pipe','pipe']});
 let output='';
 child.stdout.on('data',data=>{output+=String(data).slice(-2000)});
 child.stderr.on('data',data=>{output+=String(data).slice(-2000)});
 t.after(()=>{child.kill('SIGTERM');fs.rmSync(dbdir,{recursive:true,force:true})});
 const base='http://127.0.0.1:'+port;
 try{await waitReady(base,child)}
 catch(error){throw Error(error.message+' '+output.slice(-2200))}
 const unauthorized=await fetch(base+'/api/stats');
 assert.equal(unauthorized.status,401);
 const auth={Authorization:'Basic '+Buffer.from('owner:test-only-password').toString('base64')};
 const getStats=async()=>{const r=await fetch(base+'/api/stats',{headers:auth});assert.equal(r.status,200);return await r.json()};
 const post=async(token,signal,where='/app/',origin=base)=>{
  const r=await fetch(base+'/api/app-install-signal',{
   method:'POST',headers:{Origin:origin,Referer:base+where,'Content-Type':'application/json','User-Agent':'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)','Sec-Fetch-Site':'same-origin'},
   body:JSON.stringify({token,signal})});
  return r.status;
 };
 const token1='0123456789abcdef0123456789abcdef';
 const token2='fedcba9876543210fedcba9876543210';
 assert.deepEqual((await getStats()).installDays,[]);
 assert.equal(await post(token1,'browser-install'),200);
 assert.equal(await post(token1,'browser-install'),200);
 assert.equal(await post(token1,'standalone-open'),200);
 assert.equal(await post(token1,'standalone-open'),200);
 assert.equal(await post(token2,'standalone-open'),200);
 assert.equal(await post('short','standalone-open'),400);
 assert.equal(await post(token2,'standalone-open','/'),403);
 assert.equal(await post(token2,'standalone-open','/app/','https://evil.invalid'),403);
 assert.equal(await post(token2,'made-up-signal'),400);
 const data=await getStats();
 assert.equal(data.installTrackingSince,'2026-12-26');
 assert.equal(data.installDays.length,1);
 assert.equal(data.installDays[0].observed,2);
 assert.equal(data.installDays[0].browserConfirmed,1);
 assert.equal(data.installDays[0].standaloneOpened,2);
 assert.deepEqual(data.board,[]);
 const scores=await (await fetch(base+'/api/scores')).json();
 assert.deepEqual(scores.scores,[]);
 const actual=compileScripts(path.join(root,'public/app/index.html')).html;
 assert.match(actual,/reportRobotiAppInstall\('standalone-open'\)/);
 assert.match(actual,/addEventListener\('appinstalled'/);
 assert.match(compileScripts(path.join(root,'public/app/install.html')).html,/reportConfirmedInstallation/);
 const stats=compileScripts(path.join(root,'admin_stats.html')).html;
 assert.match(stats,/App installations · estimate/);
 assert.match(stats,/Older installs are counted only if opened after tracking began/);
 const beta=fs.readFileSync(path.join(root,'public/pwa-test/index.html'),'utf8');
 assert.doesNotMatch(beta,/app-install-signal/);
 assert.match(fs.readFileSync(path.join(root,'public/app/sw.js'),'utf8'),/install-stats-20261226/);
});
