'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {randomUUID}=require('node:crypto');
const {DatabaseSync}=require('node:sqlite');
const {startHall,filPoints,PLACE_POINTS,CHRISTMAS_ID,CHAMPIONSHIP}=require('../world_cup_hall');
const SIG='sigulda-preseason-prototype-01',ALT='altenberg-test-02',OBE='oberhof-test-03';
const events=[
 {id:SIG,track:'Sigulda'},
 {id:ALT,track:'Altenberg'},
 {id:OBE,track:'Oberhof'}
];
function fixture(t){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'roboti-hall-'));
 const db=new DatabaseSync(path.join(dir,'world_cup_beta_stats.sqlite'));
 db.exec(`PRAGMA journal_mode=WAL;
 CREATE TABLE wc_public_finishes (
 run_id TEXT PRIMARY KEY,event_id TEXT NOT NULL,name_key TEXT NOT NULL,name TEXT NOT NULL,
 time_ms INTEGER NOT NULL,score INTEGER NOT NULL,stars INTEGER NOT NULL,
 gifts INTEGER NOT NULL,bumps INTEGER NOT NULL,perfect_turns INTEGER NOT NULL,
 near_misses INTEGER NOT NULL,peak_kmh INTEGER NOT NULL,
 day TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')))`);
 const insert=db.prepare(`INSERT INTO wc_public_finishes
  (run_id,event_id,name_key,name,time_ms,score,stars,gifts,bumps,perfect_turns,near_misses,peak_kmh,day)
  VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)`);
 const write=(eventId,name,timeMs,score=20000,bumps=0)=>{
  insert.run(randomUUID(),eventId,name.toLocaleLowerCase('lv'),name,timeMs,score,10,2,bumps,2,2,145,'2026-12-31');
 };
 const original=[
 {name:'Christmas Champion',time:18.43,timeMs:null,score:34000,bumps:1},
 {name:'Second Place',time:18.674,timeMs:18674,score:30000,bumps:0},
 {name:'Bronze Place',time:19.1,timeMs:null,score:28000,bumps:2}
 ];
 let now=Date.now();
 const make=(input=original)=>startHall({db,events,getChristmasScores:()=>input,nowMs:()=>now});
 const hall=make();
 t.after(()=>{db.close();fs.rmSync(dir,{recursive:true,force:true})});
 return {hall,db,write,original,make,advance:ms=>{now+=ms}};
}
test('FIL 2026 artificial-track luge points table is complete and stable',()=>{
 const exact=[100,85,70,60,55,50,46,42,39,36,34,32,30,28,26];
 exact.forEach((v,i)=>assert.equal(filPoints(i+1),v));
 for(let place=16;place<=40;place++)assert.equal(filPoints(place),41-place);
 assert.equal(filPoints(41),1);assert.equal(filPoints(50),1);assert.equal(filPoints(200),1);
 assert.equal(PLACE_POINTS.length,50);
 assert.throws(()=>filPoints(0));
 assert.throws(()=>filPoints(1.5));
});
test('Christmas Top 50 snapshots once, preserving true 2/3 decimal precision and never modifying Christmas DB',t=>{
 const {hall,original,make,db}=fixture(t);
 const first=hall.getHistory();
 assert.deepEqual(first.events.map(e=>e.id),[CHRISTMAS_ID,SIG,ALT,OBE]);
 const holiday=first.events.find(e=>e.id===CHRISTMAS_ID);
 assert.equal(holiday.status,'archived');
 assert.equal(holiday.edition,'christmas');
 assert.equal(holiday.resultsCount,3);
 assert.deepEqual(holiday.top50.map(x=>x.name),['Christmas Champion','Second Place','Bronze Place']);
 assert.equal(holiday.top50[0].precise,0);
 assert.equal(holiday.top50[0].timeMs,18430);
 assert.equal(holiday.top50[1].precise,1);
 assert.equal(holiday.top50[1].timeMs,18674);
 assert.ok(holiday.top50.every(x=>x.filPoints===0));
 const another=make([{name:'Should NOT Replace',time:15.1,timeMs:15100,score:99999,bumps:0}]);
 assert.deepEqual(another.getHistory().events[0].top50.map(x=>x.name),holiday.top50.map(x=>x.name));
 assert.equal(db.prepare("SELECT COUNT(*) AS n FROM rr_hof_events WHERE edition='christmas'").get().n,1);
});
test('active Sigulda shows provisional FIL points; season remains zero until finalized',t=>{
 const {hall,write}=fixture(t);
 write(SIG,'Ice One',20_000,12000,0);
 write(SIG,'Ice Two',20_100,11000,0);
 write(SIG,'ice one',19_950,11900,1);
 const h=hall.getHistory();
 const sig=h.events.find(e=>e.id===SIG);
 assert.equal(sig.status,'active');
 assert.equal(sig.resultsCount,2);
 assert.equal(sig.podium[0].name,'ice one');
 assert.equal(sig.podium[0].points,100);
 assert.equal(sig.podium[1].points,85);
 assert.equal(sig.podium[0].provisional,true);
 assert.equal(h.championship.finishedEvents,0);
 assert.equal(h.championship.standings.length,0);
 const refused=hall.finalizeEvent(SIG,{confirm:'FINALIZE '+SIG});
 assert.equal(refused.status,409);
 assert.equal(hall.isClosed(SIG),false);
});
test('finalization requires the next real configured event and exact confirmation, and awards once per racer',t=>{
 const {hall,write,make,db,advance}=fixture(t);
 for(let i=1;i<=55;i++)write(SIG,'Pilot '+String(i).padStart(2,'0'),20_000+i*10,10000+i,i%2);
 const before=hall.getHistory().events.find(e=>e.id===SIG);
 assert.equal(before.top50.length,50);
 assert.equal(before.resultsCount,55);
 assert.equal(before.top50[15].points,25);
 assert.equal(before.top50[39].points,1);
 assert.equal(before.top50[40].points,1);
 assert.equal(hall.finalizeEvent(SIG,{nextEventId:ALT,confirm:'NO'}).status,400);
 assert.equal(hall.finalizeEvent(SIG,{nextEventId:'unknown',confirm:'FINALIZE '+SIG}).status,409);
 advance(60_000);
 const result=hall.finalizeEvent(SIG,{nextEventId:ALT,confirm:'FINALIZE '+SIG});
 assert.equal(result.finalized,true);
 assert.equal(result.finalCount,55);
 assert.ok(result.awardedPoints>0);
 assert.equal(hall.isClosed(SIG),true);
 assert.equal(hall.finalizeEvent(SIG,{nextEventId:ALT,confirm:'FINALIZE '+SIG}).status,409);
 const hallAfter=hall.getHistory();
 const archive=hallAfter.events.find(e=>e.id===SIG);
 assert.equal(archive.status,'archived');
 assert.equal(archive.top50.length,50);
 assert.equal(archive.resultsCount,55);
 assert.ok(archive.finalizedAt);
 assert.equal(archive.top50[0].filPoints,100);
 assert.equal(archive.top50[1].filPoints,85);
 assert.equal(archive.top50[49].filPoints,1);
 assert.equal(hallAfter.championship.standings.length,55);
 assert.equal(hallAfter.championship.standings[0].points,100);
 assert.equal(hallAfter.championship.finishedEvents,1);
 write(SIG,'Too Late',10_000,99999);
 assert.equal(hall.getHistory().events.find(e=>e.id===SIG).resultsCount,55);
 const reboot=make();
 assert.equal(reboot.getHistory().events.find(e=>e.id===SIG).top50[0].name,'Pilot 01');
 assert.equal(db.prepare('SELECT COUNT(*) AS n FROM rr_hof_results WHERE event_id=?').get(SIG).n,55);
});
test('cross-track championship sums FIL points by casefolded guest nickname; Christmas excluded',t=>{
 const {hall,write}=fixture(t);
 write(SIG,'Ivy',20_000);
 write(SIG,'Laura',20_100);
 assert.equal(hall.finalizeEvent(SIG,{nextEventId:ALT,confirm:'FINALIZE '+SIG}).finalized,true);
 write(ALT,'LAURA',19_500);
 write(ALT,'Ivy',19_600);
 assert.equal(hall.finalizeEvent(ALT,{nextEventId:OBE,confirm:'FINALIZE '+ALT}).finalized,true);
 const season=hall.seasonStandings(CHAMPIONSHIP);
 assert.equal(season.finishedEvents,2);
 assert.equal(season.activeEvents,1);
 assert.equal(season.standings.length,2);
 assert.equal(season.standings[0].points,185);
 assert.equal(season.standings[1].points,185);
 assert.equal(season.standings[0].wins,1);
 assert.ok(season.standings.every(x=>x.races===2));
 assert.deepEqual(season.standings[0].events.map(x=>x.points),[100,85]);
 const christmas=hall.getHistory().events.find(e=>e.id===CHRISTMAS_ID);
 assert.equal(christmas.top50[0].filPoints,0);
 assert.equal(season.events.some(e=>e.eventId===CHRISTMAS_ID),false);
});
