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
const root=path.join(__dirname,'..');
const baseDir=()=>fs.mkdtempSync(path.join(os.tmpdir(),'roboti-wc-event-stats-'));
const auth={'Authorization':'Basic '+Buffer.from('owner:isolated-wc-stats-test').toString('base64')};
const eventId='sigulda-preseason-prototype-01';
const hostUA={
 iphone:'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)',
 android:'Mozilla/5.0 (Linux; Android 15; Pixel 9)',
 windows:'Mozilla/5.0 (Windows NT 10.0; Win64; x64)'
};
async function port(){return await new Promise((ok,bad)=>{const s=http.createServer();s.once('error',bad);s.listen(0,'127.0.0.1',()=>{let p=s.address().port;s.close(()=>ok(p))})})}
async function ready(base,child){for(let i=0;i<80;i++){if(child.exitCode!==null)throw Error('server exited');try{if((await fetch(base+'/api/health')).ok)return}catch{}await new Promise(r=>setTimeout(r,140))}throw Error('server did not start')}

test('existing Christmas dashboard stays present; new edition tabs and WC placeholders parse without script syntax errors',()=>{
 const html=fs.readFileSync(path.join(root,'admin_stats.html'),'utf8');
 for(const [i,s] of [...html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/gi)].entries())new vm.Script(s[1],{filename:'admin-stats-'+i});
 for(const id of ['editionChristmas','editionWorldCup','christmasDashboard','worldCupDashboard','wcEventSelect','wcCards','wcLatestRows','wcDeviceRows','wcDailyRows','wcBestRows','wcHistoryRows','wcHistoryFind','wcHistoryNext'])
  assert.match(html,new RegExp('id="'+id+'"'));
 assert.match(html,/role="tablist"/);
 assert.match(html,/id="worldCupDashboard"[^>]+hidden/);
 assert.match(html,/id="christmasDashboard"/);
 assert.match(html,/\/api\/stats\/world-cup\/runs/);
 assert.match(html,/\/api\/stats\/runs\?/);
 assert.match(html,/Get?/.replace('Get?','Latest finishes'));
 const wc=fs.readFileSync(path.join(root,'public','world-cup-family-beta/index.html'),'utf8');
 for(const [i,s] of [...wc.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/gi)].entries())new vm.Script(s[1],{filename:'world-cup-beta-'+i});
 assert.match(wc,/sendWorldCupBetaEvent\(event,extra\)/);
 assert.match(wc,/trackGameEvent\('finish',\{run:entry\}\)/);
 assert.match(wc,/eventId:ACTIVE_WORLD_CUP_EVENT\.id/);
 assert.match(wc,/No Christmas or public World Cup records are changed/);
 assert.match(wc,/detailed telemetry stay on this device/);
 assert.doesNotMatch(wc,/fetch\(['"]\/api\/scores/);
});

test('World Cup visits and finishes stay in their own database; private event stats, sorting, session counts and idempotency',async t=>{
 const dir=baseDir(),p=await port(),base='http://127.0.0.1:'+p;
 const child=spawn(process.execPath,['--disable-warning=ExperimentalWarning','server.js'],{
  cwd:root,env:{...process.env,PORT:String(p),SCORE_DB_DIR:dir,ANALYTICS_PASSWORD:'isolated-wc-stats-test',CHAT_BETA_ENABLED:'0'},stdio:'ignore'});
 t.after(()=>{child.kill('SIGTERM');fs.rmSync(dir,{recursive:true,force:true})});
 await ready(base,child);
 const params=(kind,session='00000000000000000000000000000001',run)=>({kind,eventId,session,id:crypto.randomUUID(),surface:'web',...(run?{run}:{})});
 const post=async(input,ua=hostUA.iphone)=>{
  const response=await fetch(base+'/api/world-cup-beta/record',{
   method:'POST',headers:{'Content-Type':'application/json','User-Agent':ua},body:JSON.stringify(input)});
  return {status:response.status,body:await response.json()};
 };
 const get=async(url)=>{const r=await fetch(base+url,{headers:auth});return {status:r.status,data:await r.json()}};
 const session='00000000000000000000000000000001',session2='00000000000000000000000000000002';
 const v1=params('visit',session);assert.equal((await post(v1)).status,200);
 assert.equal((await post(v1)).body.recorded,false); // duplicate event id cannot inflate opens
 assert.equal((await post(params('start',session))).status,200);
 assert.equal((await post(params('visit',session2),hostUA.android)).status,200);
 assert.equal((await post(params('start',session2),hostUA.android)).status,200);
 const run=({id,name,timeMs,score})=>({runId:id,name,timeMs,score,stars:11,gifts:2,bumps:1,perfectTurns:4,nearMisses:3,peakKmh:145});
 const id1=crypto.randomUUID(),id2=crypto.randomUUID(),id3=crypto.randomUUID();
 const f1=params('finish',session,run({id:id1,name:'Laura',timeMs:20753,score:10500}));
 assert.equal((await post(f1)).body.recorded,true);
 assert.equal((await post(f1)).body.recorded,false); // duplicated run ID ignored
 const f2=params('finish',session2,run({id:id2,name:'LAURA',timeMs:20504,score:11000}));
 assert.equal((await post(f2,hostUA.android)).body.recorded,true);
 assert.equal((await post(params('finish',session,run({id:id3,name:'Arturs',timeMs:20900,score:10000})),hostUA.windows)).body.recorded,true);
 assert.equal((await post(params('finish',session,{runId:crypto.randomUUID(),name:'Invalid',timeMs:1,score:7,stars:0,gifts:0,bumps:0,perfectTurns:0,nearMisses:0,peakKmh:0}))).status,400);
 assert.equal((await post({...params('visit',session),eventId:'other-track'})).status,400);
 assert.equal((await fetch(base+'/api/stats/world-cup')).status,401);
 assert.equal((await fetch(base+'/api/stats/world-cup/events')).status,401);
 assert.equal((await fetch(base+'/api/stats/world-cup/runs')).status,401);
 const catalog=await get('/api/stats/world-cup/events');
 assert.equal(catalog.status,200);assert.equal(catalog.data.events[0].track,'Sigulda');
 const summary=await get('/api/stats/world-cup?event='+encodeURIComponent(eventId));
 assert.equal(summary.status,200);
 assert.deepEqual(summary.data.counts,{visits:2,sessions:2,starts:2,finishes:3,players:2,bestMs:20504});
 assert.equal(summary.data.board.length,2);
 assert.equal(summary.data.board[0].timeMs,20504);
 assert.equal(summary.data.board[0].finishedRuns,2);
 assert.equal(summary.data.latest.length,3);
 assert.equal(summary.data.days.reduce((n,r)=>n+Number(r.visits||0),0),2);
 assert.ok(summary.data.devices.some(x=>x.platform==='iphone'));
 assert.ok(summary.data.devices.some(x=>x.platform==='android'));
 assert.ok(summary.data.devices.some(x=>x.platform==='windows'&&x.finishes===1));
 const all=await get('/api/stats/world-cup/runs?event='+encodeURIComponent(eventId));
 assert.equal(all.status,200);assert.equal(all.data.total,3);
 assert.equal(all.data.runs.find(x=>x.name==='Laura').personalBestMs,20504);
 assert.equal(all.data.runs.find(x=>x.name==='Laura').finishedRuns,2);
 const fast=await get('/api/stats/world-cup/runs?event='+encodeURIComponent(eventId)+'&sort=fastest');
 assert.equal(fast.data.runs[0].timeMs,20504);
 const only=await get('/api/stats/world-cup/runs?event='+encodeURIComponent(eventId)+'&name=LAURA');
 assert.equal(only.data.total,2);assert.equal(only.data.runs.length,2);
 const page=await get('/api/stats/world-cup/runs?event='+encodeURIComponent(eventId)+'&offset=2');
 assert.equal(page.data.runs.length,1);
 const christmas=await get('/api/stats');
 assert.equal(christmas.status,200);
 assert.equal(christmas.data.totals.visits,0);
 assert.equal(christmas.data.totals.finishes,0);
 assert.equal((await(await fetch(base+'/api/scores')).json()).scores.length,0);
 assert.equal((await fetch(base+'/stats')).status,401);
 const beta=await fetch(base+'/world-cup-family-beta/');
 assert.equal(beta.status,200);
 assert.match(beta.headers.get('content-security-policy'),/connect-src 'self'/);
 assert.ok(fs.existsSync(path.join(dir,'world_cup_beta_stats.sqlite')));
 assert.ok(fs.existsSync(path.join(dir,'scores.sqlite')));
 assert.equal((await get('/api/stats/world-cup?event=future-track')).status,400);
});
