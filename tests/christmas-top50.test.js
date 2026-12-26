'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const http=require('node:http');
const os=require('node:os');
const path=require('node:path');
const vm=require('node:vm');
const {spawn}=require('node:child_process');
const {DatabaseSync}=require('node:sqlite');

const root=path.join(__dirname,'..');
const read=filename=>fs.readFileSync(path.join(root,filename),'utf8');

function assertHtml(filename){
 const html=read(filename);
 const inline=[...html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/gi)];
 for(let i=0;i<inline.length;i++)new vm.Script(inline[i][1],{filename:filename+'#'+(i+1)});
 assert.ok(inline.length>=1);
 assert.match(html,/id="btnFinishRecords">🏆 TOP 50<\/button>/);
 assert.match(html,/ĢIMENES KAUSS · TOP 50/);
 assert.match(html,/let arr=leaders\(\)\.slice\(0,50\)/);
 assert.match(html,/\.slice\(\)\.sort\(compareRuns\)\.slice\(0,50\)/);
 assert.match(html,/list\.sort\(compareRuns\);list=list\.slice\(0,50\)/);
 assert.match(html,/max-height:34vh;overflow:auto/);
 assert.match(html,/function renderPodium/); // unchanged top three
}

async function port(){
 return await new Promise((ok,bad)=>{
  const server=http.createServer();
  server.once('error',bad);
  server.listen(0,'127.0.0.1',()=>{const p=server.address().port;server.close(()=>ok(p));});
 });
}
async function ready(base,child){
 for(let attempt=0;attempt<90;attempt++){
  if(child.exitCode!==null)throw Error('Local test server stopped unexpectedly');
  try{const r=await fetch(base+'/api/health');if(r.status===200)return;}
  catch{}
  await new Promise(r=>setTimeout(r,140));
 }
 throw Error('Local test server did not start');
}

test('50 entries are served in original time-first order; no real records touched',async t=>{
 assertHtml('public/index.html');
 assertHtml('public/app/index.html');
 const sql=read('server.js');
 assert.match(sql,/ORDER BY COALESCE\(time_ms,time_cs\*10\) ASC,score DESC,bumps ASC LIMIT 50/);
 const worker=read('public/app/sw.js');
 assert.match(worker,/roboti-live-app-v5-run-details-20261226/);
 assert.match(worker,/Chat and chat API are ALWAYS network-only/);
 const temp=fs.mkdtempSync(path.join(os.tmpdir(),'roboti-top50-isolated-'));
 const p=await port(),base='http://127.0.0.1:'+p;
 const child=spawn(process.execPath,['--disable-warning=ExperimentalWarning','server.js'],{
  cwd:root,env:{...process.env,PORT:String(p),SCORE_DB_DIR:temp,ANALYTICS_PASSWORD:'test-only-password'},
  stdio:['ignore','pipe','pipe']
 });
 let errors='';child.stderr.on('data',d=>{errors+=String(d)});
 t.after(()=>{child.kill('SIGTERM');fs.rmSync(temp,{recursive:true,force:true})});
 try{await ready(base,child)}catch(err){throw Error(err.message+' '+errors.slice(-1500))}
 const testDb=new DatabaseSync(path.join(temp,'scores.sqlite'));
 t.after(()=>testDb.close());
 const insert=testDb.prepare('INSERT INTO highscores (name_key,name,time_cs,time_ms,score,stars,gifts,bumps) VALUES(?,?,?,?,?,?,?,?)');
 testDb.exec('BEGIN IMMEDIATE');
 try{
  for(let i=1;i<=55;i++){
   const k=String(i).padStart(2,'0');
   insert.run('test-'+k,'TEST PLAYER '+k,2500+i,25000+i*10,10000-i,0,0,0);
  }
  testDb.exec('COMMIT');
 }catch(e){testDb.exec('ROLLBACK');throw e}
 const result=await fetch(base+'/api/scores');
 assert.equal(result.status,200);
 const data=await result.json();
 assert.equal(data.scores.length,50);
 assert.equal(data.scores[0].name,'TEST PLAYER 01');
 assert.equal(data.scores[49].name,'TEST PLAYER 50');
 assert.ok(data.scores.every((r,i)=>i===0||data.scores[i-1].time<=r.time));
 assert.equal(data.ranking,'time-first');
 assert.equal(data.tieBreak,'points');
 assert.equal(testDb.prepare('SELECT COUNT(*) AS count FROM highscores').get().count,55);
 assert.equal((await fetch(base+'/stats')).status,401);
 const game=await fetch(base+'/');
 const installed=await fetch(base+'/app/');
 assert.equal(game.status,200);
 assert.equal(installed.status,200);
 assert.match(await game.text(),/ĢIMENES KAUSS · TOP 50/);
 assert.match(await installed.text(),/ĢIMENES KAUSS · TOP 50/);
 assert.equal(testDb.prepare('SELECT COUNT(*) AS count FROM highscores').get().count,55);
});
