'use strict';
// Event-specific ROBOTI RACING Hall of Fame and 2026/27 FIL-style championship.
// Everything is additive and stored in the separate World Cup SQLite database.
// No writes to Christmas scores.sqlite, no change to Paddock Chat.
const FIL_TOP=[100,85,70,60,55,50,46,42,39,36,34,32,30,28,26];
function filPoints(place){
 if(!Number.isSafeInteger(place)||place<1)throw Error('Invalid event finishing place');
 if(place<=15)return FIL_TOP[place-1];
 if(place<=40)return 41-place;
 return 1;
}
const PLACE_POINTS=Object.freeze(Array.from({length:50},(_,i)=>({place:i+1,points:filPoints(i+1)})));
const CHRISTMAS_ID='christmas-2026';
const CHAMPIONSHIP='2026-27';
function safeName(value){
 if(typeof value!=='string')return null;
 const n=value.normalize('NFC').trim().replace(/\s+/gu,' ').slice(0,16);
 return n&&!/[<>\u0000-\u001f]/u.test(n)?n:null;
}
function startHall({db,events,getChristmasScores,nowMs=()=>Date.now()}){
 if(!db||!Array.isArray(events)||!events.length)throw Error('History requires a World Cup event catalogue');
 if(typeof getChristmasScores!=='function')throw Error('History needs read-only Christmas leaderboard');
 const eventIds=new Set(events.map(e=>e.id));
 const eventOrder=new Map([[CHRISTMAS_ID,-1],...events.map((e,i)=>[e.id,i])]);
 const orderOf=id=>eventOrder.has(id)?eventOrder.get(id):9999;
 db.exec(`CREATE TABLE IF NOT EXISTS rr_hof_events(
  event_id TEXT PRIMARY KEY, title TEXT NOT NULL,
  edition TEXT NOT NULL CHECK(edition IN ('christmas','worldcup')),
  season TEXT, track TEXT, status TEXT NOT NULL CHECK(status IN ('active','scheduled','archived')),
  created_at TEXT NOT NULL, finalized_at TEXT);
 CREATE TABLE IF NOT EXISTS rr_hof_results(
  event_id TEXT NOT NULL, name_key TEXT NOT NULL, name TEXT NOT NULL,
  place INTEGER NOT NULL, time_ms INTEGER NOT NULL, precise INTEGER NOT NULL,
  score INTEGER NOT NULL, bumps INTEGER NOT NULL,
  runs INTEGER NOT NULL DEFAULT 1, fil_points INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY(event_id,name_key),UNIQUE(event_id,place));
 CREATE INDEX IF NOT EXISTS idx_rr_hof_results_event_place ON rr_hof_results(event_id,place);
 CREATE INDEX IF NOT EXISTS idx_rr_hof_events_season ON rr_hof_events(season,status);`);
 const rowEvent=db.prepare('SELECT * FROM rr_hof_events WHERE event_id=?');
 const allEvents=db.prepare('SELECT * FROM rr_hof_events ORDER BY CASE edition WHEN \'christmas\' THEN 0 ELSE 1 END,created_at,event_id');
 const insertEvent=db.prepare('INSERT OR IGNORE INTO rr_hof_events(event_id,title,edition,season,track,status,created_at,finalized_at) VALUES(?,?,?,?,?,?,?,?)');
 const insertResult=db.prepare('INSERT OR IGNORE INTO rr_hof_results(event_id,name_key,name,place,time_ms,precise,score,bumps,runs,fil_points) VALUES(?,?,?,?,?,?,?,?,?,?)');
 const savedResults=db.prepare('SELECT name,name_key,place,time_ms AS timeMs,precise,score,bumps,runs,fil_points AS filPoints FROM rr_hof_results WHERE event_id=? ORDER BY place');
 const savedSeason=db.prepare(`SELECT r.name,r.name_key AS nameKey,r.place,r.fil_points AS points,r.event_id AS eventId,e.finalized_at AS finalizedAt
 FROM rr_hof_results r JOIN rr_hof_events e ON e.event_id=r.event_id
 WHERE e.edition='worldcup' AND e.season=? AND e.status='archived'
 ORDER BY e.finalized_at,e.event_id,r.place`);
 // Include EVERY unique racer for points; public views still show Top 50.
 const rankedPublic=db.prepare(`WITH allruns AS
  (SELECT name,name_key,time_ms AS timeMs,score,bumps,
   COUNT(*) OVER(PARTITION BY name_key) AS runs,
   ROW_NUMBER() OVER(PARTITION BY name_key ORDER BY time_ms ASC,score DESC,bumps ASC,created_at ASC,rowid ASC) AS rn
   FROM wc_public_finishes WHERE event_id=?)
  SELECT name,name_key AS nameKey,timeMs,score,bumps,runs FROM allruns WHERE rn=1
  ORDER BY timeMs ASC,score DESC,bumps ASC,nameKey ASC`);
 const finalizeRow=db.prepare("UPDATE rr_hof_events SET status='archived',finalized_at=? WHERE event_id=? AND status='active'");
 const eventCount=db.prepare('SELECT COUNT(*) AS n FROM rr_hof_results WHERE event_id=?');
 const readEvent=db.prepare('SELECT event_id AS eventId,title,edition,season,track,status,created_at AS createdAt,finalized_at AS finalizedAt FROM rr_hof_events WHERE event_id=?');
 const stamp=()=>new Date(nowMs()).toISOString();

 // Freeze the 2026 Christmas Top 50 ONLY ONCE on the first successful install.
 // Legacy 2-decimal records preserve their precision flag; no guessed millis.
 // The original Christmas scores database and live Christmas rankings remain intact.
 if(!rowEvent.get(CHRISTMAS_ID)){
  const original=getChristmasScores();
  if(!Array.isArray(original))throw Error('Christmas snapshot source unavailable');
  db.exec('BEGIN IMMEDIATE');
  try{
   if(!rowEvent.get(CHRISTMAS_ID)){
    const moment=stamp();
    insertEvent.run(CHRISTMAS_ID,'Christmas Challenge 2026','christmas',null,null,'archived',moment,moment);
    const used=new Set();
    original.slice(0,50).forEach((r,index)=>{
     const name=safeName(r.name),time=Number(r.time);
     if(!name||!Number.isFinite(time)||time<=0)return;
     const key=name.toLocaleLowerCase('lv');
     if(used.has(key))return;
     used.add(key);
     const precise=Number.isSafeInteger(r.timeMs)?1:0;
     const ms=precise?r.timeMs:Math.round(time*1000);
     insertResult.run(CHRISTMAS_ID,key,name,used.size,ms,precise,
      Number.isSafeInteger(r.score)?r.score:0,Number.isSafeInteger(r.bumps)?r.bumps:0,1,0);
    });
   }
   db.exec('COMMIT');
  }catch(error){db.exec('ROLLBACK');throw error}
 }
 // Preserve Sigulda's existing immutable internal ID and prior race records.
 // New events will only be seeded when explicitly added to the allowlisted
 // playable World Cup event catalogue.
 for(const e of events){
  insertEvent.run(e.id,e.track+" · Men's Doubles",'worldcup',CHAMPIONSHIP,
   e.track,e.id===events[0].id?'active':'scheduled',stamp(),null);
 }
 const publicResultRows=id=>{
  const event=rowEvent.get(id);
  if(!event)return null;
  if(event.status==='scheduled')return [];
  if(event.status==='archived')return savedResults.all(id).map(r=>({
   ...r,points:r.filPoints,
   time:r.timeMs/1000
  }));
  return rankedPublic.all(id).map((r,index)=>({
   ...r,place:index+1,precise:1,filPoints:0,
   points:filPoints(index+1),time:r.timeMs/1000,
   provisional:true
  }));
 };
 function seasonStandings(season=CHAMPIONSHIP){
  const rows=savedSeason.all(season).sort((a,b)=>orderOf(a.eventId)-orderOf(b.eventId)||a.place-b.place),people=new Map(),eventNames=new Map();
  for(const entry of allEvents.all())if(entry.edition==='worldcup'&&entry.season===season)
   eventNames.set(entry.event_id,{eventId:entry.event_id,title:entry.title,status:entry.status});
  for(const r of rows){
   const key=r.nameKey;
   if(!people.has(key))people.set(key,{name:r.name,nameKey:key,total:0,
    events:[],places:[],wins:0,races:0});
   const person=people.get(key);
   person.name=r.name;
   person.total+=r.points;person.races++;person.places.push(r.place);
   if(r.place===1)person.wins++;
   person.events.push({eventId:r.eventId,place:r.place,points:r.points});
  }
  const peopleSorted=Array.from(people.values()).sort((a,b)=>{
   if(a.total!==b.total)return b.total-a.total;
   // FIL-inspired ties: more victories, then more second places, etc.
   for(let rank=1;rank<=50;rank++){
    const ac=a.places.filter(p=>p===rank).length,bc=b.places.filter(p=>p===rank).length;
    if(ac!==bc)return bc-ac;
   }
   return a.name.localeCompare(b.name);
  });
  const standings=peopleSorted.map((p,i)=>({
   place:i+1,name:p.name,points:p.total,races:p.races,wins:p.wins,events:p.events
  }));
  const schedule=Array.from(eventNames.values()).sort((a,b)=>orderOf(a.eventId)-orderOf(b.eventId));
  return {id:season,title:'ROBOTI RACING Championship '+season,
   formula:'FIL World Cup 2026 artificial-track points, awarded once per finalized event',
   finishedEvents:schedule.filter(e=>e.status==='archived').length,
   activeEvents:schedule.filter(e=>e.status==='active').length,
   scheduledEvents:schedule.filter(e=>e.status==='scheduled').length,
   events:schedule,standings,
   identityNote:'Standings currently combine case-insensitive guest nicknames, not verified racer accounts.'};
 }
 function getHistory(){
  const all=allEvents.all().sort((a,b)=>orderOf(a.event_id)-orderOf(b.event_id));
  return {updatedAt:stamp(),events:all.map(e=>{
   const full=publicResultRows(e.event_id)||[],top=full.slice(0,50);
   return {
    id:e.event_id,title:e.title,edition:e.edition,season:e.season,
    track:e.track,status:e.status,createdAt:e.created_at,finalizedAt:e.finalized_at,
    resultsCount:full.length,podium:top.slice(0,3),top50:top,
    provisional:e.status==='active'&&e.edition==='worldcup',
    source:e.edition==='christmas'?'Preserved Christmas Top 50 snapshot':
     e.status==='active'?'Live World Cup public leaderboard':'Frozen World Cup final standings'
   };
  }),championship:seasonStandings(),
   pointsSchedule:PLACE_POINTS,
   notes:{
    christmas:'Christmas snapshot is frozen at first archive creation; the original Christmas game remains playable.',
    points:'FIL points are only credited once an event is finalized. Active-event points shown beside ranks are projections.',
    identities:'Guest nicknames are not verified; this championship is recreational, not an official FIL competition.'
   }};
 }
 function isClosed(eventId){return rowEvent.get(eventId)?.status!=='active'}
 function finalizeEvent(eventId,{nextEventId,confirm}={}){
  if(typeof eventId!=='string'||!eventIds.has(eventId))return {error:'Unknown World Cup event',status:400};
  const ev=rowEvent.get(eventId);
  if(!ev||ev.edition!=='worldcup')return {error:'Not a World Cup event',status:400};
  if(ev.status==='archived')return {error:'Event already finalized',status:409};
  // This guard is deliberately impossible while Sigulda is the only published
  // event. The next track must be implemented and added by the organizer first.
  if(typeof nextEventId!=='string'||!eventIds.has(nextEventId)||nextEventId===eventId)
   return {error:'Publish the next World Cup event before closing the current one',status:409};
  if(confirm!=='FINALIZE '+eventId)
   return {error:'Explicit event ID confirmation required',status:400};
  const next=rowEvent.get(nextEventId);
  if(!next||next.edition!=='worldcup'||next.status!=='scheduled')return {error:'Next event is not scheduled',status:409};
  const live=rankedPublic.all(eventId);
  if(!live.length)return {error:'Cannot finalize an event without public finishes',status:409};
  db.exec('BEGIN IMMEDIATE');
  try{
   if(rowEvent.get(eventId).status!=='active')throw Error('Event has been finalized already');
   for(const [i,r] of live.entries()){
    insertResult.run(eventId,r.nameKey,r.name,i+1,r.timeMs,1,
     r.score,r.bumps,r.runs,filPoints(i+1));
   }
   if(finalizeRow.run(stamp(),eventId).changes!==1)throw Error('Finalization state mismatch');
   if(db.prepare("UPDATE rr_hof_events SET status='active' WHERE event_id=? AND status='scheduled'").run(nextEventId).changes!==1)
    throw Error('Could not activate next track');
   db.exec('COMMIT');
  }catch(error){db.exec('ROLLBACK');throw error}
  return {finalized:true,eventId,finalCount:live.length,nextEventId,
   awardedPoints:live.reduce((sum,_,i)=>sum+filPoints(i+1),0)};
 }
 return {getHistory,seasonStandings,publicResultRows,filPoints,isClosed,finalizeEvent,christmasId:CHRISTMAS_ID};
}
module.exports={startHall,filPoints,PLACE_POINTS,CHRISTMAS_ID,CHAMPIONSHIP};
