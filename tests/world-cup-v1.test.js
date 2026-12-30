'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const http=require('node:http');
const os=require('node:os');
const path=require('node:path');
const vm=require('node:vm');
const {spawn}=require('node:child_process');
const root=path.join(__dirname,'..');
const read=f=>fs.readFileSync(path.join(root,f),'utf8');

test('Sigulda active event is fixed, no public track selector or online submission',()=>{
 const html=read('public/world-cup/index.html');
 const scripts=[...html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/gi)];
 assert.ok(scripts.length>0);
 for(const [i,s] of scripts.entries())new vm.Script(s[1],{filename:'world-cup-script-'+i});
 assert.match(html,/World Cup Challenge \| Sigulda Prototype/);
 assert.match(html,/ACTIVE_WORLD_CUP_EVENT=Object\.freeze\(/);
 assert.match(html,/id:'sigulda-preseason-prototype-01'/);
 assert.match(html,/track:'sigulda'/);
 assert.match(html,/noPublicTrackSelector:!document\.querySelector\('#wcTrackSelector'\)/);
 assert.doesNotMatch(html,/<select[^>]+id="wcTrackSelector"/);
 assert.doesNotMatch(html,/selector\.addEventListener\('change'/);
 assert.match(html,/WORLD_CUP_PREVIEW_STORAGE='roboti_wc_preview_'\+ACTIVE_WORLD_CUP_EVENT\.id/);
 assert.match(html,/function trackGameEvent\(event,extra=\{\}\)\{return;/);
 assert.match(html,/function sendLivePresence\(override=''\)\{return;/);
 assert.doesNotMatch(html,/fetch\(['"]\/api\/scores/);
 assert.match(html,/PRACTICE BOARD/);
 assert.match(html,/never touch the Christmas Challenge leaderboard/);
 assert.match(html,/function setupWorldCupPreview\(\)/);
 assert.match(html,/panel\.querySelector\('#wcEn'\)\.onclick/);
 assert.match(html,/panel\.querySelector\('#wcLv'\)\.onclick/);
 assert.match(html,/LATVIA · DOUBLES LUGE/);
 assert.match(html,/saveName\(v\)\{try\{localStorage\.setItem\('roboti_world_cup_preview_name_v1'/);
 assert.match(html,/WORLD_CUP_TRACKS=\{/);
 for(const venue of ['sigulda','altenberg','oberhof'])assert.match(html,new RegExp(venue+':\\{label:'));
});
async function port(){return await new Promise((ok,bad)=>{const s=http.createServer();s.once('error',bad);s.listen(0,'127.0.0.1',()=>{const p=s.address().port;s.close(()=>ok(p))})})}
async function ready(base,child){for(let i=0;i<80;i++){if(child.exitCode!==null)throw Error('server exited');try{if((await fetch(base+'/api/health')).ok)return}catch{}await new Promise(r=>setTimeout(r,140))}throw Error('timeout')}
test('unlisted World Cup route serves only development prototype; existing Christmas & scores remain intact',async t=>{
 const serverText=read('server.js');
 assert.match(serverText,/pathname==='\/world-cup\/'/);
 assert.match(serverText,/path\.join\(__dirname,'public','world-cup','index\.html'\)/);
 const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'roboti-worldcup-test-'));
 const p=await port(),base='http://127.0.0.1:'+p;
 const child=spawn(process.execPath,['--disable-warning=ExperimentalWarning','server.js'],{
  cwd:root,env:{...process.env,PORT:String(p),SCORE_DB_DIR:tmp,ANALYTICS_PASSWORD:'qa-password-for-disposable-db'},
  stdio:'ignore'
 });
 t.after(()=>{child.kill('SIGTERM');fs.rmSync(tmp,{recursive:true,force:true})});
 await ready(base,child);
 const wc=await fetch(base+'/world-cup/');
 assert.equal(wc.status,200);assert.equal(wc.headers.get('x-robots-tag'),'noindex,nofollow');
 assert.match(await wc.text(),/WORLD CUP CHALLENGE · PROTOTYPE/);
 const main=await fetch(base+'/');assert.equal(main.status,200);
 assert.match(await main.text(),/ZIEMASSVĒTKU IZAICINĀJUMS/);
 const app=await fetch(base+'/app/');assert.equal(app.status,200);
 const sc=await fetch(base+'/api/scores');assert.equal(sc.status,200);
 const board=await sc.json();assert.deepEqual(board.scores,[]);
 assert.equal((await fetch(base+'/api/stats')).status,401);
 const wrong=await fetch(base+'/api/world-cup/scores');assert.equal(wrong.status,404);
});
