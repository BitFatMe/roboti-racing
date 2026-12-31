'use strict';
// Separate World Cup family-beta analytics database. No access to Christmas
// highscores, run_history, Paddock Chat, or live Christmas analytics tables.
const fs=require('node:fs');
const path=require('node:path');
const {DatabaseSync}=require('node:sqlite');
const {randomBytes,createHash,timingSafeEqual}=require('node:crypto');
const {platformFromAgent}=require('./presence');
const {startHall}=require('./world_cup_hall');

const EVENTS=Object.freeze([
 {id:'sigulda-preseason-prototype-01',edition:'World Cup Challenge',track:'Sigulda',country:'Latvia',
  discipline:"Men's Doubles",label:'Sigulda · World Cup 2026/27',trackVersion:'sigulda-v05',status:'public'}
]);
const EVENT_IDS=new Set(EVENTS.map(e=>e.id));
const SESSION_RE=/^[a-zA-Z0-9_-]{18,72}$/;
const DAY_FORMATTER=new Intl.DateTimeFormat('sv-SE',{
 timeZone:'Europe/Riga',year:'numeric',month:'2-digit',day:'2-digit'
});
const nint=(n,min,max)=>Number.isSafeInteger(n)&&n>=min&&n<=max;
const coerceName=value=>{
 if(typeof value!=='string')return null;
 const n=value.normalize('NFC').trim().replace(/\s+/gu,' ').slice(0,16);
 return n.length&& !/[<>\u0000-\u001f]/u.test(n)?n:null;
};
const kindOf=value=>value==='visit'||value==='start'||value==='finish'?value:null;
const TOKEN_RE=/^[a-f0-9]{64}$/;
const countryCode=value=>/^[A-Z]{2}$/.test(value||'')?value:'ZZ';

module.exports=function createWorldCupBetaStats(options={}){
 if(!options.dir||typeof options.authorized!=='function')throw Error('Missing private beta stats configuration');
 fs.mkdirSync(options.dir,{recursive:true});
 // Independent file. No ALTER, CREATE or DROP statement touches scores.sqlite.
 const nowMs=typeof options.nowMs==='function'?options.nowMs:()=>Date.now();
 const db=new DatabaseSync(path.join(options.dir,'world_cup_beta_stats.sqlite'));
 db.exec(`PRAGMA journal_mode=WAL;PRAGMA busy_timeout=5000;
  CREATE TABLE IF NOT EXISTS wc_beta_activity (
   id TEXT PRIMARY KEY,event_id TEXT NOT NULL,kind TEXT NOT NULL CHECK(kind IN ('visit','start')),
   session TEXT NOT NULL,day TEXT NOT NULL,platform TEXT NOT NULL,surface TEXT NOT NULL,
   created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')));
  CREATE INDEX IF NOT EXISTS idx_wc_beta_activity_event_day ON wc_beta_activity(event_id,day,kind);
  CREATE TABLE IF NOT EXISTS wc_beta_finishes(
   run_id TEXT PRIMARY KEY,event_id TEXT NOT NULL,session TEXT NOT NULL,
   name_key TEXT NOT NULL,name TEXT NOT NULL,time_ms INTEGER NOT NULL,
   score INTEGER NOT NULL,stars INTEGER NOT NULL,gifts INTEGER NOT NULL,
   bumps INTEGER NOT NULL,perfect_turns INTEGER NOT NULL,near_misses INTEGER NOT NULL,
   peak_kmh INTEGER NOT NULL,platform TEXT NOT NULL,surface TEXT NOT NULL,
   day TEXT NOT NULL,created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')));
  CREATE INDEX IF NOT EXISTS idx_wc_beta_finishes_event_time ON wc_beta_finishes(event_id,time_ms,score DESC,bumps);
  CREATE INDEX IF NOT EXISTS idx_wc_beta_finishes_event_name ON wc_beta_finishes(event_id,name_key);
  CREATE INDEX IF NOT EXISTS idx_wc_beta_finishes_event_created ON wc_beta_finishes(event_id,created_at DESC);
  CREATE TABLE IF NOT EXISTS wc_public_starts(
   start_id TEXT PRIMARY KEY,event_id TEXT NOT NULL,session TEXT NOT NULL,
   ticket_hash TEXT NOT NULL,started_ms INTEGER NOT NULL,used_run_id TEXT);
  CREATE INDEX IF NOT EXISTS idx_wc_public_starts_event ON wc_public_starts(event_id,started_ms);
  CREATE TABLE IF NOT EXISTS wc_public_finishes(
   run_id TEXT PRIMARY KEY,event_id TEXT NOT NULL,name_key TEXT NOT NULL,name TEXT NOT NULL,
   time_ms INTEGER NOT NULL,score INTEGER NOT NULL,
   stars INTEGER NOT NULL,gifts INTEGER NOT NULL,bumps INTEGER NOT NULL,
   perfect_turns INTEGER NOT NULL,near_misses INTEGER NOT NULL,peak_kmh INTEGER NOT NULL,
   day TEXT NOT NULL,created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')));
  CREATE INDEX IF NOT EXISTS idx_wc_public_event_time ON wc_public_finishes(event_id,time_ms,score DESC,bumps);
  CREATE INDEX IF NOT EXISTS idx_wc_public_event_name ON wc_public_finishes(event_id,name_key);`);
 // Existing family beta tables are kept. Historical country is unknowable.
 for(const tbl of ['wc_beta_activity','wc_beta_finishes']){
  if(!db.prepare('PRAGMA table_info('+tbl+')').all().some(col=>col.name==='country'))
   db.exec('ALTER TABLE '+tbl+" ADD COLUMN country TEXT NOT NULL DEFAULT 'ZZ'");
 }
 const hall=startHall({db,events:EVENTS,
  getChristmasScores:options.getChristmasScores,nowMs});
 const addActivity=db.prepare('INSERT OR IGNORE INTO wc_beta_activity(id,event_id,kind,session,day,platform,surface,country) VALUES(?,?,?,?,?,?,?,?)');
 const addFinish=db.prepare(`INSERT OR IGNORE INTO wc_beta_finishes
   (run_id,event_id,session,name_key,name,time_ms,score,stars,gifts,bumps,perfect_turns,near_misses,peak_kmh,platform,surface,day,country)
   VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
 const addStart=db.prepare(
  'INSERT OR IGNORE INTO wc_public_starts(start_id,event_id,session,ticket_hash,started_ms) VALUES(?,?,?,?,?)');
 const lookupStart=db.prepare('SELECT * FROM wc_public_starts WHERE start_id=? AND event_id=? AND session=? AND used_run_id IS NULL');
 const useStart=db.prepare('UPDATE wc_public_starts SET used_run_id=? WHERE start_id=? AND used_run_id IS NULL');
 const publicRun=db.prepare('SELECT run_id FROM wc_public_finishes WHERE event_id=? AND run_id=?');
 const addPublicFinish=db.prepare(`INSERT OR IGNORE INTO wc_public_finishes
  (run_id,event_id,name_key,name,time_ms,score,stars,gifts,bumps,perfect_turns,near_misses,peak_kmh,day)
  VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)`);
 const publicBoard=db.prepare(`WITH ranking AS (
  SELECT name,time_ms AS timeMs,score,stars,gifts,bumps,
   perfect_turns AS perfectTurns,near_misses AS nearMisses,peak_kmh AS peakKmh,
   day AS date,COUNT(*) OVER(PARTITION BY name_key) AS finishedRuns,
   ROW_NUMBER() OVER(PARTITION BY name_key ORDER BY time_ms ASC,score DESC,bumps ASC,created_at ASC) AS n
   FROM wc_public_finishes WHERE event_id=?
  ) SELECT name,timeMs,score,stars,gifts,bumps,perfectTurns,nearMisses,peakKmh,date,finishedRuns
  FROM ranking WHERE n=1
  ORDER BY timeMs ASC,score DESC,bumps ASC,name COLLATE NOCASE ASC LIMIT 50`);
 const countryAct=db.prepare(`SELECT day,country,
  COALESCE(SUM(kind='visit'),0) AS visits,
  COUNT(DISTINCT CASE WHEN kind='visit' THEN session END) AS sessions,
  COALESCE(SUM(kind='start'),0) AS starts
  FROM wc_beta_activity WHERE event_id=? GROUP BY day,country ORDER BY day,country`);
 const countryFin=db.prepare(`SELECT day,country,COUNT(*) AS finishes
  FROM wc_beta_finishes WHERE event_id=? GROUP BY day,country ORDER BY day,country`);
 const totalsActivity=db.prepare(`SELECT
  COALESCE(SUM(kind='visit'),0) AS visits,
  COUNT(DISTINCT CASE WHEN kind='visit' THEN session END) AS sessions,
  COALESCE(SUM(kind='start'),0) AS starts
  FROM wc_beta_activity WHERE event_id=?`);
 const totalsFinish=db.prepare('SELECT COUNT(*) AS finishes,COUNT(DISTINCT name_key) AS players,MIN(time_ms) AS bestMs FROM wc_beta_finishes WHERE event_id=?');
 const dailyAct=db.prepare(`SELECT day,COALESCE(SUM(kind='visit'),0) AS visits,
  COUNT(DISTINCT CASE WHEN kind='visit' THEN session END) AS sessions,
  COALESCE(SUM(kind='start'),0) AS starts
  FROM wc_beta_activity WHERE event_id=? GROUP BY day ORDER BY day`);
 const dailyFin=db.prepare('SELECT day,COUNT(*) AS finishes FROM wc_beta_finishes WHERE event_id=? GROUP BY day ORDER BY day');
 const deviceAct=db.prepare(`SELECT platform,COALESCE(SUM(kind='visit'),0) AS visits,
  COALESCE(SUM(kind='start'),0) AS starts
  FROM wc_beta_activity WHERE event_id=? GROUP BY platform ORDER BY platform`);
 const deviceFin=db.prepare('SELECT platform,COUNT(*) AS finishes FROM wc_beta_finishes WHERE event_id=? GROUP BY platform ORDER BY platform');
 const surfaceAct=db.prepare(`SELECT surface,COALESCE(SUM(kind='visit'),0) AS visits,
  COALESCE(SUM(kind='start'),0) AS starts
  FROM wc_beta_activity WHERE event_id=? GROUP BY surface ORDER BY surface`);
 const surfaceFin=db.prepare('SELECT surface,COUNT(*) AS finishes FROM wc_beta_finishes WHERE event_id=? GROUP BY surface ORDER BY surface');
 const board=db.prepare(`WITH ranked AS
  (SELECT name,name_key,time_ms AS timeMs,score,bumps,
   COUNT(*) OVER(PARTITION BY name_key) AS finishedRuns,
   ROW_NUMBER() OVER(PARTITION BY name_key ORDER BY time_ms ASC,score DESC,bumps ASC,rowid ASC) AS rk
   FROM wc_beta_finishes WHERE event_id=?)
  SELECT name,timeMs,score,bumps,finishedRuns FROM ranked WHERE rk=1
  ORDER BY timeMs ASC,score DESC,bumps ASC LIMIT 200`);
 const selectRecent=db.prepare(`SELECT name,time_ms AS timeMs,score,stars,gifts,bumps,
  perfect_turns AS perfectTurns,near_misses AS nearMisses,peak_kmh AS peakKmh,
  platform,surface,created_at AS createdAt,
  COUNT(*) OVER(PARTITION BY name_key) AS finishedRuns,
  MIN(time_ms) OVER(PARTITION BY name_key) AS personalBestMs
  FROM wc_beta_finishes WHERE event_id=?
  ORDER BY created_at DESC,rowid DESC LIMIT 200 OFFSET ?`);
 const selectFast=db.prepare(`SELECT name,time_ms AS timeMs,score,stars,gifts,bumps,
  perfect_turns AS perfectTurns,near_misses AS nearMisses,peak_kmh AS peakKmh,
  platform,surface,created_at AS createdAt,
  COUNT(*) OVER(PARTITION BY name_key) AS finishedRuns,
  MIN(time_ms) OVER(PARTITION BY name_key) AS personalBestMs
  FROM wc_beta_finishes WHERE event_id=?
  ORDER BY time_ms ASC,score DESC,bumps ASC LIMIT 200 OFFSET ?`);
 const selectPlayerRecent=db.prepare(`SELECT name,time_ms AS timeMs,score,stars,gifts,bumps,
  perfect_turns AS perfectTurns,near_misses AS nearMisses,peak_kmh AS peakKmh,
  platform,surface,created_at AS createdAt,
  COUNT(*) OVER(PARTITION BY name_key) AS finishedRuns,
  MIN(time_ms) OVER(PARTITION BY name_key) AS personalBestMs
  FROM wc_beta_finishes WHERE event_id=? AND name_key=?
  ORDER BY created_at DESC,rowid DESC LIMIT 200 OFFSET ?`);
 const selectPlayerFast=db.prepare(`SELECT name,time_ms AS timeMs,score,stars,gifts,bumps,
  perfect_turns AS perfectTurns,near_misses AS nearMisses,peak_kmh AS peakKmh,
  platform,surface,created_at AS createdAt,
  COUNT(*) OVER(PARTITION BY name_key) AS finishedRuns,
  MIN(time_ms) OVER(PARTITION BY name_key) AS personalBestMs
  FROM wc_beta_finishes WHERE event_id=? AND name_key=?
  ORDER BY time_ms ASC,score DESC,bumps ASC LIMIT 200 OFFSET ?`);
 const countAll=db.prepare('SELECT COUNT(*) AS n FROM wc_beta_finishes WHERE event_id=?');
 const countPlayer=db.prepare('SELECT COUNT(*) AS n FROM wc_beta_finishes WHERE event_id=? AND name_key=?');
 function json(res,status,body){
  res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store',
   'X-Content-Type-Options':'nosniff','X-Robots-Tag':'noindex,nofollow'});
  res.end(JSON.stringify(body));
 }
 const limits=new Map();
 function limited(req){
  const key=String(req.socket.remoteAddress||'unknown');
  const now=Date.now();const previous=(limits.get(key)||[]).filter(ts=>now-ts<60000);
  if(limits.size>1000)for(const [ip,times] of limits)if(!times.length||now-times[times.length-1]>60000)limits.delete(ip);
  if(previous.length>=240)return true;
  previous.push(now);limits.set(key,previous);return false;
 }
 function validate(body,req){
  if(!body||typeof body!=='object'||Array.isArray(body)||!EVENT_IDS.has(body.eventId))return null;
  const kind=kindOf(body.kind),session=body.session,id=body.id;
  if(!kind||typeof session!=='string'||!SESSION_RE.test(session)||typeof id!=='string'||!SESSION_RE.test(id))return null;
  const platform=platformFromAgent(req.headers['user-agent']);
  const surface=body.surface==='app'?'app':'web';
  const country=countryCode(typeof options.countryForRequest==='function'?options.countryForRequest(req):'ZZ');
  const base={eventId:body.eventId,kind,session,id,platform,surface,country,day:DAY_FORMATTER.format(new Date())};
  if(kind!=='finish')return base;
  const run=body.run;if(!run||typeof run!=='object'||Array.isArray(run))return null;
  const name=coerceName(run.name);
  if(!name||typeof run.runId!=='string'||!SESSION_RE.test(run.runId)||!nint(run.timeMs,13000,3600000)||
   !nint(run.score,0,500000)||!['stars','gifts','bumps','perfectTurns','nearMisses'].every(k=>nint(run[k],0,1000))||
   !nint(run.peakKmh,0,600))return null;
  return {...base,run:{runId:run.runId,name,nameKey:name.toLocaleLowerCase('lv'),
   timeMs:run.timeMs,score:run.score,stars:run.stars,gifts:run.gifts,bumps:run.bumps,
   perfectTurns:run.perfectTurns,nearMisses:run.nearMisses,peakKmh:run.peakKmh},
   startId:typeof body.startId==='string'&&SESSION_RE.test(body.startId)?body.startId:null,
   startTicket:typeof body.startTicket==='string'&&TOKEN_RE.test(body.startTicket)?body.startTicket:null};
 }
 function aggregate(rows,key){const map=new Map();for(const x of rows){const k=x[key];map.set(k,{...map.get(k),...x})}return map}
 function getSummary(eventId){
  const counts={...totalsActivity.get(eventId),...totalsFinish.get(eventId)};
  const days=aggregate(dailyAct.all(eventId),'day');
  for(const x of dailyFin.all(eventId)){days.set(x.day,{...days.get(x.day),finishes:x.finishes,day:x.day})}
  const devices=aggregate(deviceAct.all(eventId),'platform');
  for(const x of deviceFin.all(eventId)){devices.set(x.platform,{...devices.get(x.platform),...x})}
  const surfaces=aggregate(surfaceAct.all(eventId),'surface');
  for(const x of surfaceFin.all(eventId)){surfaces.set(x.surface,{...surfaces.get(x.surface),...x})}
  const geo=new Map();
  for(const x of countryAct.all(eventId)){
   geo.set(x.day+'|'+x.country,{day:x.day,country:x.country,
    visits:x.visits,sessions:x.sessions,starts:x.starts,finishes:0});
  }
  for(const x of countryFin.all(eventId)){
   const key=x.day+'|'+x.country;
   const val=geo.get(key)||{day:x.day,country:x.country,visits:0,sessions:0,starts:0,finishes:0};
   val.finishes=x.finishes;geo.set(key,val);
  }
  const ordered=board.all(eventId);
  return {event:EVENTS.find(e=>e.id===eventId),counts,
   days:Array.from(days.values()).sort((a,b)=>a.day.localeCompare(b.day)),
   devices:Array.from(devices.values()).sort((a,b)=>b.visits-a.visits),
   surfaces:Array.from(surfaces.values()).sort((a,b)=>b.visits-a.visits),
   countryDays:Array.from(geo.values()).sort((a,b)=>a.day.localeCompare(b.day)||a.country.localeCompare(b.country)),
   board:ordered,globalBoard:publicLeaderboard(eventId).scores,
   latest:selectRecent.all(eventId,0).slice(0,12),updatedAt:new Date().toISOString(),
   note:'Private World Cup analytics include earlier practice runs. Public Top 50 begins with valid online races after launch; browser results are not independently verified. Full telemetry stays on each device.'};
 }
 function getRuns(url){
  const eventId=url.searchParams.get('event')||EVENTS[0].id;
  if(!EVENT_IDS.has(eventId))return {error:'Unknown event'};
  const sort=url.searchParams.get('sort')==='fastest'?'fastest':'recent';
  const name=coerceName(url.searchParams.get('name')||'');
  if(url.searchParams.has('name')&&!name&&url.searchParams.get('name')!=='')return {error:'Invalid name'};
  const raw=Number(url.searchParams.get('offset')||'0');
  const offset=nint(raw,0,1000000)?raw:0;
  const key=name?.toLocaleLowerCase('lv');
  const rows=name?(sort==='fastest'?selectPlayerFast:selectPlayerRecent).all(eventId,key,offset)
    :(sort==='fastest'?selectFast:selectRecent).all(eventId,offset);
  const total=name?countPlayer.get(eventId,key).n:countAll.get(eventId).n;
  return {eventId,sort,name:name||'',total,offset,limit:200,runs:rows};
 }
 function publicLeaderboard(eventId){
  // Separate public records only. Never expose historic private test runs.
  return {eventId,track:EVENTS.find(e=>e.id===eventId)?.track||'Unknown',
   precision:'0.001 s',ranking:'fastest-time',unverifiedGuestResults:true,
   scores:publicBoard.all(eventId).map(row=>({...row,time:row.timeMs/1000})),
   updatedAt:new Date().toISOString()};
 }
 function claimTicket(e){
  if(!e.startId||!e.startTicket)return false;
  const start=lookupStart.get(e.startId,e.eventId,e.session);
  if(!start)return false;
  const elapsedMs=nowMs()-start.started_ms;
  // A genuine race takes nontrivial wall time. Prevent instant API spam and
  // timestamps that outrun actual elapsed time. This is friction, not full anti-cheat.
  if(elapsedMs<10000||elapsedMs>3600000||e.run.timeMs>elapsedMs+3500)return false;
  const alleged=createHash('sha256').update(e.startTicket).digest();
  const actual=Buffer.from(start.ticket_hash,'hex');
  return actual.length===alleged.length&&timingSafeEqual(alleged,actual);
 }
 function handle(req,res,pathname){
  if(pathname==='/api/world-cup/history'){
   if(req.method!=='GET')return json(res,405,{error:'Method not allowed'}),true;
   // Read-only public history: snapshots + current event Top 50 + season points.
   return json(res,200,hall.getHistory()),true;
  }

  if(pathname==='/api/world-cup/leaderboard'){
   if(req.method!=='GET')return json(res,405,{error:'Method not allowed'}),true;
   const eventId=new URL(req.url,'http://local').searchParams.get('event')||EVENTS[0].id;
   if(!EVENT_IDS.has(eventId))return json(res,400,{error:'Unknown event'}),true;
   return json(res,200,publicLeaderboard(eventId)),true;
  }

  if(req.method==='POST'&&pathname==='/api/world-cup-beta/record'){
   if(req.headers['sec-fetch-site']==='cross-site')return json(res,403,{error:'Cross-site event blocked'}),true;
   if(req.headers.origin){
    let origin;try{origin=new URL(req.headers.origin)}catch{return json(res,403,{error:'Origin refused'}),true}
    if(origin.host!==req.headers.host)return json(res,403,{error:'Origin refused'}),true;
   }
   if((req.headers['content-type']||'').split(';')[0]!=='application/json')
    return json(res,415,{error:'JSON required'}),true;
   if(limited(req))return json(res,429,{error:'Rate limit'}),true;
   let incoming='',tooLarge=false;
   req.on('data',part=>{if(tooLarge)return;incoming+=part;if(incoming.length>3072)tooLarge=true});
   req.on('error',()=>{if(!res.headersSent)json(res,400,{error:'Request interrupted'})});
   req.on('end',()=>{
    if(res.writableEnded)return;
    if(tooLarge)return json(res,413,{error:'Event too large'});
    let body;try{body=JSON.parse(incoming)}catch{return json(res,400,{error:'Invalid JSON'})}
    const e=validate(body,req);if(!e)return json(res,400,{error:'Invalid event'});
    try{
     if(e.kind==='finish'){
      const r=e.run;
      // Only a new run with a genuine, unspent online start ticket becomes
      // public. Earlier private test runs remain permanently private.
      let publicAccepted=false,recorded=false;
      const eligible=!hall.isClosed(e.eventId)&&claimTicket(e);
      db.exec('BEGIN IMMEDIATE');
      try{
       const changes=addFinish.run(r.runId,e.eventId,e.session,r.nameKey,r.name,r.timeMs,r.score,
        r.stars,r.gifts,r.bumps,r.perfectTurns,r.nearMisses,r.peakKmh,e.platform,e.surface,e.day,e.country);
       recorded=changes.changes===1;
       if(recorded&&eligible){
        if(useStart.run(r.runId,e.startId).changes===1){
         const write=addPublicFinish.run(r.runId,e.eventId,r.nameKey,r.name,r.timeMs,r.score,
          r.stars,r.gifts,r.bumps,r.perfectTurns,r.nearMisses,r.peakKmh,e.day);
         publicAccepted=write.changes===1;
        }
       }else if(!recorded){publicAccepted=!!publicRun.get(e.eventId,r.runId);}
       db.exec('COMMIT');
      }catch(error){db.exec('ROLLBACK');throw error}
      return json(res,200,{recorded,publicAccepted,eventId:e.eventId,
       publicReason:publicAccepted?'accepted':eligible?'duplicate-or-older-run':'no-valid-online-start',
       scores:publicAccepted?publicLeaderboard(e.eventId).scores:undefined});
     }
     if(e.kind==='start'&&hall.isClosed(e.eventId))return json(res,409,{error:'This event is archived',eventId:e.eventId});
     const changes=addActivity.run(e.id,e.eventId,e.kind,e.session,e.day,e.platform,e.surface,e.country);
     if(e.kind==='start'&&changes.changes===1){
      const token=randomBytes(32).toString('hex');
      addStart.run(e.id,e.eventId,e.session,createHash('sha256').update(token).digest('hex'),nowMs());
      return json(res,200,{recorded:true,eventId:e.eventId,startId:e.id,startTicket:token});
     }
     json(res,200,{recorded:changes.changes===1,eventId:e.eventId});
    }catch(error){console.error('World Cup beta record failed:',error.message);json(res,503,{error:'Beta stats temporarily unavailable'})}
   });
   return true;
  }
  if(pathname==='/api/stats/world-cup/finalize'){
   // Owner-only event finalization is deliberately unavailable while Sigulda
   // remains the only configured track. Requires the NEXT playable event first.
   if(!options.passwordEnabled)return json(res,404,{error:'Not available'}),true;
   if(!options.authorized(req)){
    res.writeHead(401,{'WWW-Authenticate':'Basic realm="Roboti Racing private stats", charset="UTF-8"',
     'Content-Type':'text/plain; charset=utf-8','Cache-Control':'no-store'});
    res.end('Owner authentication required');return true;
   }
   if(req.method!=='POST')return json(res,405,{error:'Method not allowed'}),true;
   if(req.headers['sec-fetch-site']==='cross-site')return json(res,403,{error:'Cross-site request denied'}),true;
   if(req.headers.origin){
    let origin;try{origin=new URL(req.headers.origin)}catch{return json(res,403,{error:'Origin refused'}),true}
    if(origin.host!==req.headers.host)return json(res,403,{error:'Origin refused'}),true;
   }
   if((req.headers['content-type']||'').split(';')[0]!=='application/json')
    return json(res,415,{error:'JSON required'}),true;
   let input='',tooLarge=false;
   req.on('data',part=>{input+=part;if(input.length>500)tooLarge=true});
   req.on('end',()=>{
    if(tooLarge)return json(res,413,{error:'Too large'});
    let body;try{body=JSON.parse(input)}catch{return json(res,400,{error:'Invalid JSON'})}
    const result=hall.finalizeEvent(body.eventId,{nextEventId:body.nextEventId,confirm:body.confirm});
    return json(res,result.status||200,result);
   });
   return true;
  }
  if(pathname==='/api/stats/world-cup/events'||pathname==='/api/stats/world-cup'||pathname==='/api/stats/world-cup/runs'){
   if(!options.passwordEnabled)return json(res,404,{error:'Not available'}),true;
   if(!options.authorized(req)){
    res.writeHead(401,{'WWW-Authenticate':'Basic realm="Roboti Racing private stats", charset="UTF-8"',
     'Content-Type':'text/plain; charset=utf-8','Cache-Control':'no-store','X-Robots-Tag':'noindex,nofollow'});
    res.end('Private statistics. Login as owner with your stats password.');return true;
   }
   if(req.method!=='GET')return json(res,405,{error:'Method not allowed'}),true;
   if(pathname==='/api/stats/world-cup/events')return json(res,200,{events:EVENTS}),true;
   const url=new URL(req.url,'http://local');
   if(pathname==='/api/stats/world-cup/runs'){
    const result=getRuns(url);
    return json(res,result.error?400:200,result),true;
   }
   const eventId=url.searchParams.get('event')||EVENTS[0].id;
   if(!EVENT_IDS.has(eventId))return json(res,400,{error:'Unknown event'}),true;
   return json(res,200,getSummary(eventId)),true;
  }
  return false;
 }
 return {handle,events:EVENTS,hall};
};
