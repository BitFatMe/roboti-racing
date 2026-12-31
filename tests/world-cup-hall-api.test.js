'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const http=require('node:http');
const os=require('node:os');
const path=require('node:path');
const {DatabaseSync}=require('node:sqlite');
const {spawn}=require('node:child_process');
const root=path.join(__dirname,'..');
function freePort(){return new Promise((ok,bad)=>{const s=http.createServer();s.once('error',bad);s.listen(0,'127.0.0.1',()=>{let p=s.address().port;s.close(()=>ok(p))})})}
async function ready(base,child){for(let i=0;i<80;i++){if(child.exitCode!==null)throw Error('server exited');try{if((await fetch(base+'/api/health')).ok)return}catch{}await new Promise(r=>setTimeout(r,140))}throw Error('server startup timeout')}
test('real server preserves Christmas Top 50 as Hall of Fame, exposes live Sigulda and guards owner close',async t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'roboti-hall-api-'));
 const seed=new DatabaseSync(path.join(dir,'scores.sqlite'));
 seed.exec(`PRAGMA journal_mode=WAL;
 CREATE TABLE highscores (
  name_key TEXT PRIMARY KEY,name TEXT NOT NULL,time_cs INTEGER NOT NULL,
  score INTEGER NOT NULL,stars INTEGER NOT NULL DEFAULT 0,gifts INTEGER NOT NULL DEFAULT 0,
  bumps INTEGER NOT NULL DEFAULT 0,perfect_turns INTEGER NOT NULL DEFAULT 0,
  near_misses INTEGER NOT NULL DEFAULT 0,peak_kmh INTEGER NOT NULL DEFAULT 0,
  clean_seconds REAL NOT NULL DEFAULT 0, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  time_ms INTEGER);
 INSERT INTO highscores (name_key,name,time_cs,time_ms,score,bumps)
 VALUES ('christmas-a','Christmas A',1988,NULL,28000,1),
 ('christmas-b','Christmas B',2045,20456,27000,0),
 ('christmas-c','Christmas C',2130,NULL,25000,2);`);
 seed.close();
 const port=await freePort(),base='http://127.0.0.1:'+port;
 const child=spawn(process.execPath,['--disable-warning=ExperimentalWarning','server.js'],{
  cwd:root,env:{...process.env,PORT:String(port),SCORE_DB_DIR:dir,ANALYTICS_PASSWORD:'test-hall-password',CHAT_BETA_ENABLED:'0'},stdio:'ignore'
 });
 t.after(()=>{child.kill('SIGTERM');fs.rmSync(dir,{recursive:true,force:true})});
 await ready(base,child);
 const fetched=await fetch(base+'/api/world-cup/history');
 assert.equal(fetched.status,200);
 const hall=await fetched.json();
 assert.equal(hall.events.length,2);
 assert.equal(hall.events[0].id,'christmas-2026');
 assert.equal(hall.events[0].status,'archived');
 assert.equal(hall.events[1].id,'sigulda-preseason-prototype-01');
 assert.equal(hall.events[1].status,'active');
 assert.equal(hall.events[0].podium[0].name,'Christmas A');
 assert.equal(hall.events[0].podium[0].precise,0);
 assert.equal(hall.events[0].podium[1].timeMs,20456);
 assert.equal(hall.events[0].podium[1].precise,1);
 assert.equal(hall.championship.finishedEvents,0);
 assert.equal(hall.championship.standings.length,0);
 assert.equal(hall.pointsSchedule.find(p=>p.place===1).points,100);
 assert.equal(hall.pointsSchedule.find(p=>p.place===16).points,25);
 const page=await fetch(base+'/world-cup-family-beta/history.html');
 assert.equal(page.status,200);
 assert.match(page.headers.get('content-security-policy'),/connect-src 'self'/);
 assert.match(await page.text(),/Hall of Fame/);
 const share=await fetch(base+'/history/',{redirect:'manual'});
 assert.equal(share.status,302);
 assert.equal(share.headers.get('location'),'/world-cup-family-beta/history.html');
 const christmas=(await(await fetch(base+'/api/scores')).json()).scores;
 assert.equal(christmas.length,3);
 assert.equal(christmas[0].name,'Christmas A');
 assert.equal((await fetch(base+'/stats')).status,401);
 const anonymous=await fetch(base+'/api/stats/world-cup/finalize',{
  method:'POST',headers:{'Content-Type':'application/json'},
  body:JSON.stringify({eventId:'sigulda-preseason-prototype-01',nextEventId:'future',confirm:'FINALIZE sigulda-preseason-prototype-01'})});
 assert.equal(anonymous.status,401);
 const auth={'Authorization':'Basic '+Buffer.from('owner:test-hall-password').toString('base64'),'Content-Type':'application/json'};
 const wrong=await fetch(base+'/api/stats/world-cup/finalize',{
  method:'POST',headers:auth,
  body:JSON.stringify({eventId:'sigulda-preseason-prototype-01',nextEventId:'unknown',confirm:'FINALIZE sigulda-preseason-prototype-01'})});
 assert.equal(wrong.status,409);
 assert.equal((await(await fetch(base+'/api/world-cup/history')).json()).events[1].status,'active');
 assert.ok(fs.existsSync(path.join(dir,'world_cup_beta_stats.sqlite')));
 assert.ok(fs.existsSync(path.join(dir,'scores.sqlite')));
 assert.equal((await fetch(base+'/api/world-cup/leaderboard')).status,200);
});
