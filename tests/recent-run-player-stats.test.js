'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const http=require('node:http');
const os=require('node:os');
const path=require('node:path');
const vm=require('node:vm');
const {randomUUID}=require('node:crypto');
const {spawn}=require('node:child_process');
const {DatabaseSync}=require('node:sqlite');
const root=path.join(__dirname,'..');
const auth={Authorization:'Basic '+Buffer.from('owner:isolated-test-password').toString('base64')};
const temp=()=>fs.mkdtempSync(path.join(os.tmpdir(),'roboti-private-runs-'));
async function port(){return await new Promise((ok,bad)=>{const s=http.createServer();s.once('error',bad);s.listen(0,'127.0.0.1',()=>{const p=s.address().port;s.close(()=>ok(p))})})}
async function ready(base,child){for(let i=0;i<60;i++){if(child.exitCode!==null)throw Error('server exited');try{if((await fetch(base+'/api/health')).ok)return}catch{}await new Promise(r=>setTimeout(r,150))}throw Error('server startup timeout')}
test('legacy race history migration preserves original data and source stays unknown',()=>{
 const dir=temp();
 try{
  const db=new DatabaseSync(path.join(dir,'old.sqlite'));
  db.exec(`CREATE TABLE race_attempts(
    id INTEGER PRIMARY KEY AUTOINCREMENT,run_id TEXT UNIQUE NOT NULL,
    name_key TEXT NOT NULL,name TEXT NOT NULL,time_cs INTEGER NOT NULL,
    score INTEGER NOT NULL,stars INTEGER NOT NULL DEFAULT 0,gifts INTEGER NOT NULL DEFAULT 0,
    bumps INTEGER NOT NULL DEFAULT 0,perfect_turns INTEGER NOT NULL DEFAULT 0,
    near_misses INTEGER NOT NULL DEFAULT 0,peak_kmh INTEGER NOT NULL DEFAULT 0,
    clean_seconds REAL NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')))`);
  db.prepare('INSERT INTO race_attempts(run_id,name_key,name,time_cs,score) VALUES(?,?,?,?,?)').run('legacy-id','guest','Guest',2099,9000);
  require('../run_history')(db);
  const old=db.prepare('SELECT * FROM race_attempts').get();
  assert.equal(old.surface,null);assert.equal(old.platform,null);assert.equal(old.time_ms,null);
  assert.equal(old.time_cs,2099);assert.equal(old.name,'Guest');
  require('../run_history')(db);
  assert.equal(db.prepare('SELECT count(*) AS n FROM race_attempts').get().n,1);
  db.close();
 }finally{fs.rmSync(dir,{recursive:true,force:true})}
});
test('private latest finishes contain per-run mode, current PB and deduped nickname counts',async t=>{
 const stats=fs.readFileSync(path.join(root,'admin_stats.html'),'utf8');
 assert.match(stats,/App \/ Browser/);assert.match(stats,/<th>Device<\/th>/);assert.match(stats,/Personal Best/);
 assert.match(stats,/entry\.finishedRuns/);
 for(const file of ['public/index.html','public/app/index.html']){
  const html=fs.readFileSync(path.join(root,file),'utf8');
  for(const s of html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/gi))new vm.Script(s[1]);
  assert.match(html,/surface:\(navigator\.standalone===true/);
 }
 const dir=temp(),p=await port(),base='http://127.0.0.1:'+p;
 const child=spawn(process.execPath,['--disable-warning=ExperimentalWarning','server.js'],{
  cwd:root,env:{...process.env,PORT:String(p),SCORE_DB_DIR:dir,ANALYTICS_PASSWORD:'isolated-test-password'},stdio:'ignore'});
 t.after(()=>{child.kill('SIGTERM');fs.rmSync(dir,{recursive:true,force:true})});
 await ready(base,child);
 const db=new DatabaseSync(path.join(dir,'scores.sqlite'));t.after(()=>db.close());
 db.prepare('INSERT INTO highscores(name_key,name,time_cs,time_ms,score) VALUES(?,?,?,?,?)').run('laura','Laura',2075,null,9000);
 db.prepare('INSERT INTO race_attempts(run_id,name_key,name,time_cs,time_ms,score) VALUES(?,?,?,?,?,?)').run('legacy-id','laura','Laura',2100,null,9000);
 const submit=async(name,time,surface,runId=randomUUID(),userAgent='')=>{
  const data={name,time,timeMs:Math.round(time*1000),score:12000,stars:0,gifts:0,bumps:0,perfectTurns:0,nearMisses:0,peakKmh:100,cleanSeconds:0,runId};
  if(surface!==undefined)data.surface=surface;
  const r=await fetch(base+'/api/scores',{method:'POST',headers:{'Content-Type':'application/json','User-Agent':userAgent},body:JSON.stringify(data)});
  assert.equal(r.status,200);return r.json();
 };
 await submit('LAURA',20.800,'app',randomUUID(),'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)');
 await submit('Laura',20.250,'web',randomUUID(),'Mozilla/5.0 (Linux; Android 15; Pixel 9)');
 const legacyClientId=randomUUID();await submit('LaurA',20.500,undefined,legacyClientId,'Mozilla/5.0 (Windows NT 10.0; Win64; x64)');
 await submit('LaurA',20.500,undefined,legacyClientId,'Mozilla/5.0 (Windows NT 10.0; Win64; x64)');
 const r=await fetch(base+'/api/stats/runs?sort=recent',{headers:auth});
 assert.equal(r.status,200);
 const data=await r.json();assert.equal(data.total,4);assert.equal(data.runs.length,4);
 assert.ok(data.runs.every(x=>x.finishedRuns===4&&x.personalBestMs===20250));
 assert.equal(data.runs.find(x=>x.name==='LAURA').surface,'app');
 assert.equal(data.runs.find(x=>x.name==='LAURA').platform,'iphone');
 assert.equal(data.runs.find(x=>x.name==='Laura'&&x.timeMs===20250).surface,'web');
 assert.equal(data.runs.find(x=>x.name==='Laura'&&x.timeMs===20250).platform,'android');
 assert.equal(data.runs.find(x=>x.name==='LaurA').surface,null);
 assert.equal(data.runs.find(x=>x.name==='LaurA').platform,'windows');
 assert.equal(data.runs.find(x=>x.timeMs===null).surface,null);
 assert.equal(data.runs.find(x=>x.timeMs===null).platform,null);
 const fast=await(await fetch(base+'/api/stats/runs?sort=fastest&name=LAURA',{headers:auth})).json();
 assert.equal(fast.total,4);assert.equal(fast.runs[0].timeMs,20250);
 assert.equal((await fetch(base+'/api/stats/runs')).status,401);
 assert.equal((await fetch(base+'/stats')).status,401);
 const scores=await(await fetch(base+'/api/scores')).json();
 assert.equal(scores.scores.length,1);assert.equal(scores.scores[0].timeMs,20250);
 assert.equal(db.prepare('SELECT COUNT(*) AS n FROM race_attempts').get().n,4);
 assert.deepEqual(db.prepare('SELECT DISTINCT platform FROM race_attempts ORDER BY platform').all().map(row=>row.platform),[null,'android','iphone','windows']);
});


test('platform attribution uses only the existing broad browser categories',()=>{
 const {platformFromAgent}=require('../presence');
 const samples=[
  ['Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)','iphone'],
  ['Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X)','ipad'],
  ['Mozilla/5.0 (Linux; Android 15; Pixel 9)','android'],
  ['Mozilla/5.0 (Windows NT 10.0; Win64; x64)','windows'],
  ['Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)','mac'],
  ['Mozilla/5.0 (X11; Linux x86_64)','linux'],
  ['UnknownBrowser/1.0','other'],
  ['', 'unknown']
 ];
 for(const [agent,expected] of samples)assert.equal(platformFromAgent(agent),expected);
});
