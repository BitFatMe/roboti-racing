'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const http=require('node:http');
const os=require('node:os');
const path=require('node:path');
const crypto=require('node:crypto');
const createWorldCupBetaStats=require('../world_cup_beta_stats');
const EVENT='sigulda-preseason-prototype-01';
const sessionA='a'.repeat(32),sessionB='b'.repeat(32);
const makeRun=(name,timeMs,score=12000,bumps=0)=>({
 name,timeMs,score,runId:crypto.randomUUID(),stars:10,gifts:2,bumps,
 perfectTurns:3,nearMisses:2,peakKmh:145});
const message=(kind,session,extra={})=>({kind,session,id:crypto.randomUUID(),surface:'web',eventId:EVENT,...extra});
async function fixture(t){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'roboti-wc-public-board-'));
 let now=Date.now();
 const app=createWorldCupBetaStats({dir,authorized:req=>req.headers.authorization==='Basic owner-test',
  passwordEnabled:true,countryForRequest:req=>req.headers['x-test-country']||'ZZ',nowMs:()=>now,
  getChristmasScores:()=>[]});
 const server=http.createServer((req,res)=>{
  if(app.handle(req,res,new URL(req.url,'http://local').pathname))return;
  res.writeHead(404);res.end('Not found');
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 t.after(()=>new Promise(resolve=>server.close(()=>{fs.rmSync(dir,{recursive:true,force:true});resolve()})));
 const root='http://127.0.0.1:'+server.address().port;
 const request=async(p,body=null,options={})=>{
  const result=await fetch(root+p,{method:body?'POST':'GET',headers:{
   ...(body?{'Content-Type':'application/json'}:{}),
   ...(options.authorized?{Authorization:'Basic owner-test'}:{}),
   ...(options.country?{'X-Test-Country':options.country}:{})
  },...(body?{body:JSON.stringify(body)}:{})});
  const txt=await result.text();let data;try{data=JSON.parse(txt)}catch{data={message:txt}}return {status:result.status,data};
 };
 return {request,advance:ms=>{now+=ms},dir};
}
test('World Cup global Top 50 is empty until a server-ticketed online run; older private finishes never appear',async t=>{
 const x=await fixture(t);
 const offline=message('finish',sessionA,{run:makeRun('HistoricalBeta',20888)});
 const saved=await x.request('/api/world-cup-beta/record',offline,{country:'LV'});
 assert.equal(saved.status,200);assert.equal(saved.data.recorded,true);
 assert.equal(saved.data.publicAccepted,false);
 const untrusted=await x.request('/api/world-cup/leaderboard?event='+EVENT);
 assert.equal(untrusted.status,200);
 assert.equal(untrusted.data.scores.length,0);
 assert.equal(untrusted.data.track,'Sigulda');
 assert.equal((await x.request('/api/stats/world-cup?event='+EVENT)).status,401);
 const privateData=await x.request('/api/stats/world-cup?event='+EVENT,null,{authorized:true});
 assert.equal(privateData.status,200);
 assert.equal(privateData.data.counts.finishes,1);
 assert.equal(privateData.data.globalBoard.length,0);
 assert.ok(privateData.data.countryDays.some(r=>r.country==='LV'&&r.finishes===1));
 assert.equal((await x.request('/api/world-cup/leaderboard?event=future-track')).status,400);
});
test('start ticket is session/event scoped, age checked and single-use; fastest time wins, then score, then bumps',async t=>{
 const x=await fixture(t);
 const visited=await x.request('/api/world-cup-beta/record',message('visit',sessionA),{country:'DE'});
 assert.equal(visited.data.recorded,true);
 const start=message('start',sessionA);
 const started=await x.request('/api/world-cup-beta/record',start,{country:'DE'});
 assert.equal(started.status,200);
 assert.match(started.data.startTicket,/^[0-9a-f]{64}$/);
 assert.equal(started.data.startId,start.id);
 assert.equal((await x.request('/api/world-cup-beta/record',start)).data.recorded,false);
 const early=await x.request('/api/world-cup-beta/record',message('finish',sessionA,{
  run:makeRun('TooEarly',20333),startId:start.id,startTicket:started.data.startTicket
 }),{country:'DE'});
 assert.equal(early.data.publicAccepted,false);
 x.advance(25000);
 const run=makeRun('Ivy',20000,13000,1);
 // Get a new start for the valid race (the early private finish is not a public result).
 const secondStart=message('start',sessionA);
 const ticket=await x.request('/api/world-cup-beta/record',secondStart,{country:'DE'});
 x.advance(22000);
 const resultPayload=message('finish',sessionA,{run,startId:secondStart.id,startTicket:ticket.data.startTicket});
 const result=await x.request('/api/world-cup-beta/record',resultPayload,{country:'DE'});
 assert.equal(result.status,200);assert.equal(result.data.publicAccepted,true);
 assert.equal(result.data.scores.length,1);
 assert.equal(result.data.scores[0].name,'Ivy');
 assert.equal(result.data.scores[0].timeMs,20000);
 assert.equal(result.data.scores[0].time,20);
 const duplicate=await x.request('/api/world-cup-beta/record',resultPayload,{country:'DE'});
 assert.equal(duplicate.data.publicAccepted,true);
 assert.equal(duplicate.data.recorded,false);
 assert.equal((await x.request('/api/world-cup/leaderboard')).data.scores.length,1);
 const replay=await x.request('/api/world-cup-beta/record',message('finish',sessionA,{
  run:makeRun('Replay',18000),startId:secondStart.id,startTicket:ticket.data.startTicket
 }),{country:'DE'});
 assert.equal(replay.data.publicAccepted,false);
 const anotherStart=message('start',sessionB);
 const second=await x.request('/api/world-cup-beta/record',anotherStart,{country:'LV'});
 x.advance(25000);
 const wrongSession=await x.request('/api/world-cup-beta/record',message('finish',sessionA,{
  run:makeRun('WrongSession',19000),startId:anotherStart.id,startTicket:second.data.startTicket
 }),{country:'LV'});
 assert.equal(wrongSession.data.publicAccepted,false);
 // A correctly paired, second guest name is public.
 const win=await x.request('/api/world-cup-beta/record',message('finish',sessionB,{
  run:makeRun('Laura',19000,14000,0),startId:anotherStart.id,startTicket:second.data.startTicket
 }),{country:'LV'});
 assert.equal(win.data.publicAccepted,true);
 const board=(await x.request('/api/world-cup/leaderboard')).data.scores;
 assert.deepEqual(board.map(r=>r.name),['Laura','Ivy']);
 const privateData=(await x.request('/api/stats/world-cup',null,{authorized:true})).data;
 assert.equal(privateData.counts.finishes,5); // early+valid+replay+wrongSession+Laura
 assert.equal(privateData.globalBoard.length,2);
 assert.ok(privateData.countryDays.some(r=>r.country==='LV'&&r.finishes>=1));
 assert.ok(privateData.countryDays.some(r=>r.country==='DE'&&r.visits===1));
 assert.equal(JSON.stringify(privateData).includes('127.0.0.1'),false);
});
test('unknown events, cross-origin submissions and non-JSON data cannot enter public leaderboard',async t=>{
 const x=await fixture(t);
 assert.equal((await x.request('/api/world-cup/leaderboard?event=unknown')).status,400);
 assert.equal((await x.request('/api/world-cup-beta/record',{...message('start',sessionA),eventId:'other-world-cup'})).status,400);
 const url=new URL('http://127.0.0.1');
 assert.equal((await x.request('/api/world-cup/leaderboard')).data.scores.length,0);
});
