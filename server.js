'use strict';
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const createRunHistory = require('./run_history');
const { DatabaseSync } = require('node:sqlite');
const createAnalytics = require('./analytics');
const dir = process.env.SCORE_DB_DIR || path.join(__dirname, 'data');
fs.mkdirSync(dir,{recursive:true});
const database = new DatabaseSync(path.join(dir, 'scores.sqlite'));
database.exec('PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000; CREATE TABLE IF NOT EXISTS highscores (name_key TEXT PRIMARY KEY, name TEXT NOT NULL, time_cs INTEGER NOT NULL, score INTEGER NOT NULL, stars INTEGER NOT NULL DEFAULT 0, gifts INTEGER NOT NULL DEFAULT 0, bumps INTEGER NOT NULL DEFAULT 0, perfect_turns INTEGER NOT NULL DEFAULT 0, near_misses INTEGER NOT NULL DEFAULT 0, peak_kmh INTEGER NOT NULL DEFAULT 0, clean_seconds REAL NOT NULL DEFAULT 0, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP); CREATE INDEX IF NOT EXISTS idx_scores_order ON highscores(time_cs ASC,score DESC, bumps ASC)');
const selectScores = database.prepare('SELECT name, time_cs AS timeCs, score, stars, gifts, bumps, perfect_turns AS perfectTurns, near_misses AS nearMisses, peak_kmh AS peakKmh, clean_seconds AS cleanSeconds, substr(created_at,1,10) AS date FROM highscores ORDER BY time_cs ASC,score DESC, bumps ASC LIMIT 30');
const getOne=database.prepare('SELECT time_cs AS timeCs,score,bumps FROM highscores WHERE name_key=?');
const upsert=database.prepare('INSERT INTO highscores (name_key,name,time_cs,score,stars,gifts,bumps,perfect_turns,near_misses,peak_kmh,clean_seconds) VALUES(?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(name_key) DO UPDATE SET name=excluded.name,time_cs=excluded.time_cs,score=excluded.score,stars=excluded.stars,gifts=excluded.gifts,bumps=excluded.bumps,perfect_turns=excluded.perfect_turns,near_misses=excluded.near_misses,peak_kmh=excluded.peak_kmh,clean_seconds=excluded.clean_seconds,created_at=CURRENT_TIMESTAMP');
const history = createRunHistory(database);
const ipHits=new Map();
const htmlPath=path.join(__dirname,'public','index.html');
function json(res,code,body){res.writeHead(code,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end(JSON.stringify(body))}
function leaderboard(){return selectScores.all().map(({timeCs,...row})=>({...row,time:timeCs/100}))}
function integral(v,min,max){return Number.isSafeInteger(v)&&v>=min&&v<=max}
function validRun(body){
 if(!body||typeof body!=='object'||Array.isArray(body))return null;
 const name=(typeof body.name==='string'?body.name:'').normalize('NFC').trim().replace(/\s+/gu,' ').slice(0,16);
 if(name.length<1||name.length>16||/[<>\u0000-\u001f]/u.test(name))return null;
 const time=Number(body.time); const timeCs=Math.round(time*100);
 if(!Number.isFinite(time)||!integral(timeCs,1300,360000)||Math.abs(time*100-timeCs)>.6)return null;
 const rawScore=Number(body.score);if(!integral(rawScore,0,500000))return null;
 for(const field of ['stars','gifts','bumps','perfectTurns','nearMisses'])if(!integral(Number(body[field]??0),0,1000))return null;
 if(!integral(Number(body.peakKmh??0),0,600))return null;
 const cleanSeconds=Number(body.cleanSeconds??0);if(!Number.isFinite(cleanSeconds)||cleanSeconds<0||cleanSeconds>3600)return null;
 const runId=body.runId == null ? randomUUID() : body.runId;
 if(typeof runId!=='string'|| !/^[a-zA-Z0-9_-]{18,72}$/.test(runId))return null;
 return {key:name.toLocaleLowerCase('lv'),name,runId,timeCs,score:rawScore,stars:Number(body.stars||0),gifts:Number(body.gifts||0),bumps:Number(body.bumps||0),perfectTurns:Number(body.perfectTurns||0),nearMisses:Number(body.nearMisses||0),peakKmh:Number(body.peakKmh||0),cleanSeconds};
}
const analytics = createAnalytics(database);
const MAX=4096;
const server=http.createServer((req,res)=>{
 try{
 const pathname=new URL(req.url,'http://local').pathname;
 if(req.method==='GET'&&pathname==='/chat'){
  const targetRaw=process.env.CHAT_BETA_ENABLED==='1' ? process.env.CHAT_BETA_URL : '';
  if(!targetRaw)return json(res,503,{error:'Chat beta is temporarily unavailable; the racing game is still online.'});
  try{
   const target=new URL(targetRaw);
   if(target.protocol!=='https:'||target.hostname!=='roboti-paddock-v3.up.railway.app')return json(res,503,{error:'Chat beta unavailable'});
   res.writeHead(302,{Location:target.href,'Cache-Control':'no-store','Referrer-Policy':'no-referrer','X-Robots-Tag':'noindex, nofollow'});return res.end();
  }catch{return json(res,503,{error:'Chat beta unavailable'});}
 }
 if(req.method==='GET'&&pathname==='/pwa-test'){
  res.writeHead(302,{Location:'/pwa-test/','Cache-Control':'no-store','X-Robots-Tag':'noindex, nofollow'});return res.end();
 }
 if(pathname==='/api/pwa-test/scores'){
  if(req.method==='GET')return json(res,200,{scores:leaderboard(),ranking:'time-first',beta:true,readOnly:true});
  return json(res,405,{error:'PWA TEST is read-only. Practice runs never change the public records.'});
 }
 const pwaTestFiles={
  '/pwa-test/':['index.html','text/html; charset=utf-8'],
  '/pwa-test/index.html':['index.html','text/html; charset=utf-8'],
  '/pwa-test/install':['install.html','text/html; charset=utf-8'],
  '/pwa-test/install.html':['install.html','text/html; charset=utf-8'],
  '/pwa-test/manifest.webmanifest':['manifest.webmanifest','application/manifest+json; charset=utf-8'],
  '/pwa-test/sw.js':['sw.js','text/javascript; charset=utf-8'],
  '/pwa-test/icons/icon-192.png':['icons/icon-192.png','image/png'],
  '/pwa-test/icons/icon-512.png':['icons/icon-512.png','image/png']
 };
 const pwaFile=pwaTestFiles[pathname];
 if(req.method==='GET'&&pwaFile){
  const filename=path.join(__dirname,'public','pwa-test',pwaFile[0]);
  if(!fs.existsSync(filename))return json(res,404,{error:'PWA test file missing'});
  const cache=pathname==='/pwa-test/sw.js'?'no-cache':pathname.includes('/icons/')?'public,max-age=604800':'no-cache';
  res.writeHead(200,{'Content-Type':pwaFile[1],'Cache-Control':cache,'X-Content-Type-Options':'nosniff','X-Robots-Tag':'noindex,nofollow','Content-Security-Policy':"frame-ancestors 'none'"});
  return fs.createReadStream(filename).pipe(res);
 }
 if (analytics.handle(req,res,pathname)) return;
 if(req.method==='GET'&&pathname==='/api/health')return json(res,200,{ok:true,db:'persistent-sqlite',game:'Roboti Racing'});
 if(req.method==='GET'&&pathname==='/api/scores')return json(res,200,{scores:leaderboard(),ranking:'time-first',tieBreak:'points'});
 if(req.method==='POST'&&pathname==='/api/scores'){
  const ip=(req.socket.remoteAddress||'unknown');let hits=ipHits.get(ip)||[];let now=Date.now();hits=hits.filter(t=>now-t<60000);if(hits.length>=12)return json(res,429,{error:'Rate limit'});hits.push(now);ipHits.set(ip,hits);
  let body='';req.on('data',part=>{body+=part;if(body.length>MAX)req.destroy()});req.on('end',()=>{
   let input;try{input=JSON.parse(body)}catch(e){return json(res,400,{error:'Invalid JSON'})}
   const x=validRun(input);if(!x)return json(res,400,{error:'Invalid race result'});
   const old=getOne.get(x.key);let improved=!old||x.timeCs<old.timeCs||(x.timeCs===old.timeCs&&(x.score>old.score||(x.score===old.score&&x.bumps<old.bumps)));
   const fresh=history.record(x,()=>{
    if(improved)upsert.run(x.key,x.name,x.timeCs,x.score,x.stars,x.gifts,x.bumps,x.perfectTurns,x.nearMisses,x.peakKmh,x.cleanSeconds);
   });
   return json(res,200,{saved:fresh&&improved,scores:leaderboard()});
  });return;
 }
 if(req.method==='GET'&&(pathname==='/'||pathname==='/index.html')){
  res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-cache','X-Content-Type-Options':'nosniff','Content-Security-Policy':"frame-ancestors 'none'"});return fs.createReadStream(htmlPath).pipe(res);
 }
 if(req.method==='GET'&&(pathname==='/favicon.png'||pathname==='/favicon.ico')){
  res.writeHead(200,{'Content-Type':'image/png','Cache-Control':'public,max-age=86400','X-Content-Type-Options':'nosniff'});
  return fs.createReadStream(path.join(__dirname,'public','favicon.png')).pipe(res);
 }
 return json(res,404,{error:'Not found'});
 }catch(e){console.error('request error',e.message);if(!res.headersSent)json(res,500,{error:'Server error'});else res.end()}
});
const port=Number(process.env.PORT)||3000;
server.listen(port,'0.0.0.0',()=>console.log('Roboti Racing ready on',port));
