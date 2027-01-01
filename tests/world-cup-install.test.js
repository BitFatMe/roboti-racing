'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const http=require('node:http');
const os=require('node:os');
const path=require('node:path');
const vm=require('node:vm');
const crypto=require('node:crypto');
const {spawn}=require('node:child_process');
const root=path.join(__dirname,'..'),scope='/world-cup-family-beta/';
const read=f=>fs.readFileSync(path.join(root,f),'utf8');
test('World Cup install button, standalone manifest and strict SW isolation are present and syntax valid',()=>{
 const html=read('public/world-cup-family-beta/index.html');
 const manifest=JSON.parse(read('public/world-cup-family-beta/manifest.webmanifest'));
 const worker=read('public/world-cup-family-beta/sw.js');
 for(const [i,s] of [...html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/gi)].entries()){
  new vm.Script(s[1],{filename:'world-cup-inline-'+i});
 }
 new vm.Script(worker,{filename:'world-cup-worker'});
 assert.match(html,/id="btnInstallRacing" aria-label="Install World Cup Challenge"/);
 assert.match(html,/id="btnShareRacing" aria-label="Share World Cup Challenge"/);
 assert.match(html,/worldCupShareGameController/);
 assert.match(html,/navigator\.share/);
 assert.match(html,/\/world-cup\//);
 assert.match(html,/DALĪTIES/);
 assert.doesNotMatch(html,/href="\/app\/install"/);
 assert.doesNotMatch(html,/#btnPaddockBeta,#btnInstallRacing,#musicHint\{display:none!important\}/);
 assert.match(html,/rel="manifest" href="\/world-cup-family-beta\/manifest.webmanifest"/);
 assert.match(html,/rel="apple-touch-icon" href="\/world-cup-family-beta\/icons\/icon-192.png"/);
 assert.match(html,/id="wcInstallHelp"/);
 assert.match(html,/beforeinstallprompt/);
 assert.match(html,/appinstalled/);
 assert.match(html,/Add to Home Screen/);
 assert.match(html,/Pievienot sākuma ekrānam/);
 assert.match(html,/scope:'\/world-cup-family-beta\/'/);
 assert.match(html,/PUBLIC PREVIEW/);
 assert.match(html,/PUBLISKĀ VERSIJA/);
 assert.match(html,/__robotiTelemetryInfo/); // preserve real player telemetry
 assert.match(html,/function trackGameEvent\(event\)\{/);
 assert.doesNotMatch(html,/fetch\(['"]\/api\/scores/);
 assert.equal(manifest.id,scope);
 assert.equal(manifest.start_url,scope);
 assert.equal(manifest.scope,scope);
 assert.equal(manifest.display,'standalone');
 assert.match(manifest.name,/World Cup Challenge/);
 assert.notEqual(manifest.name,'ROBOTI RACING — Ziemassvētku izaicinājums');
 assert.ok(manifest.icons.some(i=>i.sizes==='192x192'&&i.type==='image/png'));
 assert.ok(manifest.icons.some(i=>i.sizes==='512x512'&&i.type==='image/png'));
 assert.ok(manifest.icons.every(i=>i.src.startsWith(scope)));
 assert.match(worker,/const WC_SCOPE='\/world-cup-family-beta\/';/);
 assert.match(worker,/if\(req.method!=='GET'\)return/);
 assert.match(worker,/url\.pathname\.startsWith\(WC_SCOPE\)/);
 assert.match(worker,/keys\.filter\(k=>k\.startsWith\('roboti-worldcup-app-'\)/);
 assert.doesNotMatch(worker,/caches\.delete\('roboti-live-app-/);
 assert.match(worker,/new Response\('World Cup is offline/);
});

function freePort(){return new Promise((ok,bad)=>{const s=http.createServer();s.once('error',bad);s.listen(0,'127.0.0.1',()=>{let p=s.address().port;s.close(()=>ok(p))})})}
async function ready(base,child){for(let i=0;i<80;i++){if(child.exitCode!==null)throw Error('server exited');try{if((await fetch(base+'/api/health')).ok)return}catch{}await new Promise(r=>setTimeout(r,140))}throw Error('server startup timeout')}

test('World Cup PWA routes load correct content, share path redirects and Christmas APIs/app stay unchanged',async t=>{
 const dbdir=fs.mkdtempSync(path.join(os.tmpdir(),'roboti-wc-pwa-test-'));
 const port=await freePort(),base='http://127.0.0.1:'+port;
 const child=spawn(process.execPath,['--disable-warning=ExperimentalWarning','server.js'],{
  cwd:root,env:{...process.env,PORT:String(port),SCORE_DB_DIR:dbdir,ANALYTICS_PASSWORD:'install-test-only',CHAT_BETA_ENABLED:'0'},stdio:'ignore'
 });
 t.after(()=>{child.kill('SIGTERM');fs.rmSync(dbdir,{recursive:true,force:true})});
 await ready(base,child);
 const wc=await fetch(base+scope);assert.equal(wc.status,200);
 assert.match(wc.headers.get('content-security-policy'),/worker-src 'self'/);
 assert.match(wc.headers.get('content-security-policy'),/manifest-src 'self'/);
 assert.match(wc.headers.get('content-security-policy'),/connect-src 'self'/);
 assert.match(await wc.text(),/📲 INSTALL WORLD CUP/);
 const m=await fetch(base+scope+'manifest.webmanifest');
 assert.equal(m.status,200);assert.match(m.headers.get('content-type'),/application\/manifest\+json/);
 const manifest=await m.json();assert.equal(manifest.id,scope);
 const sw=await fetch(base+scope+'sw.js');
 assert.equal(sw.status,200);assert.match(sw.headers.get('content-type'),/text\/javascript/);
 assert.match(sw.headers.get('cache-control'),/no-cache/);
 const swText=await sw.text();assert.match(swText,/roboti-worldcup-app-v05/);
 assert.match(swText,/history\.html/);
 for(const size of [192,512]){
  const worldcup=await fetch(base+scope+'icons/icon-'+size+'.png');
  const christmas=await fetch(base+'/app/icons/icon-'+size+'.png');
  assert.equal(worldcup.status,200);assert.equal(christmas.status,200);
  assert.match(worldcup.headers.get('content-type'),/image\/png/);
  const bytes=Buffer.from(await worldcup.arrayBuffer());
  assert.equal(bytes.subarray(0,8).toString('hex'),'89504e470d0a1a0a');
  assert.equal(bytes.readUInt32BE(16),size);
  assert.equal(crypto.createHash('sha256').update(bytes).digest('hex'),
   crypto.createHash('sha256').update(Buffer.from(await christmas.arrayBuffer())).digest('hex'));
 }
 const svg=await fetch(base+scope+'icons/world-cup-mark.svg');
 assert.equal(svg.status,200);assert.match(svg.headers.get('content-type'),/image\/svg\+xml/);
 const shortcut=await fetch(base+'/world-cup',{redirect:'manual'});
 assert.equal(shortcut.status,302);assert.equal(shortcut.headers.get('location'),scope);
 const christmas=await fetch(base+'/');
 assert.equal(christmas.status,200);assert.match(await christmas.text(),/ZIEMASSVĒTKU IZAICINĀJUMS/);
 const christmasApp=await fetch(base+'/app/');
 assert.equal(christmasApp.status,200);assert.match(await christmasApp.text(),/Ziemassvētku izaicinājums/);
 const christmasManifest=await (await fetch(base+'/app/manifest.webmanifest')).json();
 assert.equal(christmasManifest.scope,'/app/');
 const board=await fetch(base+'/api/scores');assert.equal(board.status,200);
 assert.deepEqual((await board.json()).scores,[]);
 assert.equal((await fetch(base+'/stats')).status,401);
 assert.equal((await fetch(base+'/api/stats/world-cup')).status,401);
 assert.equal((await fetch(base+'/api/stats/world-cup/events')).status,401);
 assert.equal((await fetch(base+'/api/world-cup/scores')).status,404);
});
