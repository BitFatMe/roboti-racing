'use strict';
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID, createHash } = require('node:crypto');
const createRunHistory = require('./run_history');
const { DatabaseSync } = require('node:sqlite');
const createAnalytics = require('./analytics');
const createWorldCupBetaStats = require('./world_cup_beta_stats');
const presence = require('./presence');
const dir = process.env.SCORE_DB_DIR || path.join(__dirname, 'data');
fs.mkdirSync(dir,{recursive:true});
const database = new DatabaseSync(path.join(dir, 'scores.sqlite'));
database.exec('PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000; CREATE TABLE IF NOT EXISTS highscores (name_key TEXT PRIMARY KEY, name TEXT NOT NULL, time_cs INTEGER NOT NULL, score INTEGER NOT NULL, stars INTEGER NOT NULL DEFAULT 0, gifts INTEGER NOT NULL DEFAULT 0, bumps INTEGER NOT NULL DEFAULT 0, perfect_turns INTEGER NOT NULL DEFAULT 0, near_misses INTEGER NOT NULL DEFAULT 0, peak_kmh INTEGER NOT NULL DEFAULT 0, clean_seconds REAL NOT NULL DEFAULT 0, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP); CREATE INDEX IF NOT EXISTS idx_scores_order ON highscores(time_cs ASC,score DESC, bumps ASC)');
// Safe, additive migration: NULL means an original two-decimal race whose missing
// third digit cannot be reconstructed. Never fabricate millisecond precision.
if(!database.prepare('PRAGMA table_info(highscores)').all().some(col=>col.name==='time_ms'))
 database.exec('ALTER TABLE highscores ADD COLUMN time_ms INTEGER');
const selectScores = database.prepare('SELECT name, time_cs AS timeCs, time_ms AS timeMs, score, stars, gifts, bumps, perfect_turns AS perfectTurns, near_misses AS nearMisses, peak_kmh AS peakKmh, clean_seconds AS cleanSeconds, substr(created_at,1,10) AS date FROM highscores ORDER BY COALESCE(time_ms,time_cs*10) ASC,score DESC,bumps ASC LIMIT 50');
const getOne=database.prepare('SELECT time_cs AS timeCs,time_ms AS timeMs,score,bumps FROM highscores WHERE name_key=?');
const upsert=database.prepare('INSERT INTO highscores (name_key,name,time_cs,time_ms,score,stars,gifts,bumps,perfect_turns,near_misses,peak_kmh,clean_seconds) VALUES(?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(name_key) DO UPDATE SET name=excluded.name,time_cs=excluded.time_cs,time_ms=excluded.time_ms,score=excluded.score,stars=excluded.stars,gifts=excluded.gifts,bumps=excluded.bumps,perfect_turns=excluded.perfect_turns,near_misses=excluded.near_misses,peak_kmh=excluded.peak_kmh,clean_seconds=excluded.clean_seconds,created_at=CURRENT_TIMESTAMP');
const history = createRunHistory(database);
const ipHits=new Map();
const htmlPath=path.join(__dirname,'public','index.html');
function json(res,code,body){res.writeHead(code,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end(JSON.stringify(body))}
function leaderboard(){return selectScores.all().map(({timeCs,timeMs,...row})=>({...row,time:timeMs==null?timeCs/100:timeMs/1000,timeMs:timeMs??null}))}
function integral(v,min,max){return Number.isSafeInteger(v)&&v>=min&&v<=max}
function validRun(body){
 if(!body||typeof body!=='object'||Array.isArray(body))return null;
 const name=(typeof body.name==='string'?body.name:'').normalize('NFC').trim().replace(/\s+/gu,' ').slice(0,16);
 if(name.length<1||name.length>16||/[<>\u0000-\u001f]/u.test(name))return null;
 const time=Number(body.time),timeCs=Math.round(time*100);
 const timeMs=body.timeMs==null?null:Number(body.timeMs);
 if(!Number.isFinite(time)||!integral(timeCs,1300,360000))return null;
 if(timeMs==null){if(Math.abs(time*100-timeCs)>.6)return null}
 else if(!integral(timeMs,13000,3600000)||Math.abs(time*1000-timeMs)>.001)return null;
 const rawScore=Number(body.score);if(!integral(rawScore,0,500000))return null;
 for(const field of ['stars','gifts','bumps','perfectTurns','nearMisses'])if(!integral(Number(body[field]??0),0,1000))return null;
 if(!integral(Number(body.peakKmh??0),0,600))return null;
 const cleanSeconds=Number(body.cleanSeconds??0);if(!Number.isFinite(cleanSeconds)||cleanSeconds<0||cleanSeconds>3600)return null;
 // The submitted finish is labelled from the client's actual display mode, not the /app/ URL.
 // Legacy clients that do not send a value remain unknown in private run history.
 const surface=body.surface==='app'||body.surface==='web'?body.surface:null;
 const runId=body.runId == null ? randomUUID() : body.runId;
 if(typeof runId!=='string'|| !/^[a-zA-Z0-9_-]{18,72}$/.test(runId))return null;
 return {key:name.toLocaleLowerCase('lv'),name,runId,surface,timeCs,timeMs,score:rawScore,stars:Number(body.stars||0),gifts:Number(body.gifts||0),bumps:Number(body.bumps||0),perfectTurns:Number(body.perfectTurns||0),nearMisses:Number(body.nearMisses||0),peakKmh:Number(body.peakKmh||0),cleanSeconds};
}
// Presence module is an instantiated, ephemeral in-memory tracker.
const analytics = createAnalytics(database,{getPresence:presence.snapshot});
// Additive World Cup family testing analytics live in their own SQLite file.
const worldCupStats=createWorldCupBetaStats({dir,authorized:analytics.authorized,
 passwordEnabled:!!process.env.ANALYTICS_PASSWORD,
 countryForRequest:analytics.countryForRequest,
 getChristmasScores:leaderboard});

/* Scoped PWA-chat gateway. Does not modify public game/chat routes or databases.
 * Auth to upstream test chat remains server-side; never expose CHAT_BETA_URL in HTML.
 * Allow ONLY guest chat endpoints, never owner or admin endpoints.
 */
function pwaChatAccess(){
 if(process.env.CHAT_BETA_ENABLED!=='1')return null;
 try{
  const target=new URL(process.env.CHAT_BETA_URL||'');
  if(target.protocol!=='https:'||target.hostname!=='roboti-paddock-v3.up.railway.app')return null;
  const access=target.searchParams.get('access');
  if(!access||!/^[a-zA-Z0-9_-]{18,100}$/.test(access))return null;
  return {origin:target.origin,cookie:createHash('sha256').update('access-cookie/v3:'+access).digest('hex').slice(0,48)};
 }catch{return null}
}
function pwaChatGateway(req,res,pathname){
 const endpoint=pathname.slice('/pwa-test/chat'.length);
 const permitted={
  '/api/chat/me':['GET'],
  '/api/chat/feed':['GET'],
  '/api/chat/guest':['POST'],
  '/api/chat/send':['POST'],
  '/api/chat/rename':['POST'],
  '/api/chat/report':['POST'],
  '/api/chat/claim':['POST']
 };
 if(!permitted[endpoint])return json(res,404,{error:'Chat endpoint not found'});
 if(!permitted[endpoint].includes(req.method))return json(res,405,{error:'Chat method not allowed'});
 const access=pwaChatAccess();
 if(!access)return json(res,503,{error:'Chat is disabled. Racing still works.'});
 void (async()=>{
  const headers={'Accept':'application/json','Cookie':'rr_test_v3='+access.cookie};
  const auth=req.headers.authorization;
  if(typeof auth==='string'&&/^Bearer [A-Za-z0-9_-]{30,128}$/.test(auth))headers.Authorization=auth;
  const remoteIp=String(req.headers['x-real-ip']||req.headers['x-forwarded-for']||req.socket.remoteAddress||'unknown').split(',')[0].trim().slice(0,96);
  if(/^[0-9a-fA-F.:]{3,96}$/.test(remoteIp))headers['X-Real-IP']=remoteIp;
  let body;
  if(req.method==='POST'){
   const chunks=[];let total=0;
   for await (const part of req){total+=part.length;if(total>3072)return json(res,413,{error:'Chat message too large'});chunks.push(part)}
   body=Buffer.concat(chunks);
   headers['Content-Type']='application/json';
  }
  const remoteUrl=new URL(endpoint,access.origin);
  if(endpoint==='/api/chat/feed'){
   const query=new URL(req.url,'http://local').searchParams;
   const after=query.get('after')||'0';
   if(/^\d{1,10}$/.test(after))remoteUrl.searchParams.set('after',after);
  }
  const upstream=await fetch(remoteUrl,{method:req.method,headers,body,redirect:'manual',signal:AbortSignal.timeout(9000)});
  if(upstream.status>=300&&upstream.status<400)return json(res,502,{error:'Chat redirect refused'});
  if(!(upstream.headers.get('content-type')||'').includes('application/json'))return json(res,502,{error:'Chat service returned an unexpected response'});
  const data=await upstream.text();
  if(data.length>360000)return json(res,502,{error:'Chat response too large'});
  res.writeHead(upstream.status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','X-Robots-Tag':'noindex,nofollow'});
  res.end(data);
 })().catch(err=>{
  console.error('PWA chat gateway unavailable:',err?.name||'error');
  if(!res.headersSent)json(res,503,{error:'Chat temporarily unavailable. Racing still works.'});
  else res.end();
 });
}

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

 if(req.method==='GET'&&pathname==='/pwa-test/chat'){
  res.writeHead(302,{Location:'/pwa-test/chat/','Cache-Control':'no-store','X-Robots-Tag':'noindex,nofollow'});return res.end();
 }
 if(pathname.startsWith('/pwa-test/chat/api/chat/')){
  pwaChatGateway(req,res,pathname);return;
 }
 if(pathname.startsWith('/app/chat/api/chat/')){
  pwaChatGateway(req,res,pathname.replace(/^\/app\/chat\//,'/pwa-test/chat/'));return;
 }
 const pwaTestFiles={
  '/pwa-test/':['index.html','text/html; charset=utf-8'],
  '/pwa-test/index.html':['index.html','text/html; charset=utf-8'],
  '/pwa-test/install':['install.html','text/html; charset=utf-8'],
  '/pwa-test/install.html':['install.html','text/html; charset=utf-8'],
  '/pwa-test/chat/':['chat.html','text/html; charset=utf-8'],
  '/pwa-test/chat/offline.html':['chat-offline.html','text/html; charset=utf-8'],
  '/pwa-test/manifest.webmanifest':['manifest.webmanifest','application/manifest+json; charset=utf-8'],
  '/pwa-test/sw.js':['sw.js','text/javascript; charset=utf-8'],
  '/pwa-test/icons/icon-192.png':['icons/icon-192.png','image/png'],
  '/pwa-test/icons/icon-512.png':['icons/icon-512.png','image/png']
 };
 const pwaFile=pwaTestFiles[pathname];
 if(req.method==='GET'&&pwaFile){
  const filename=path.join(__dirname,'public','pwa-test',pwaFile[0]);
  if(!fs.existsSync(filename))return json(res,404,{error:'PWA test file missing'});
  const cache=pathname.startsWith('/pwa-test/chat/')?'no-store':pathname==='/pwa-test/sw.js'?'no-cache':pathname.includes('/icons/')?'public,max-age=604800':'no-cache';
  res.writeHead(200,{'Content-Type':pwaFile[1],'Cache-Control':cache,'X-Content-Type-Options':'nosniff','X-Robots-Tag':'noindex,nofollow','Content-Security-Policy':"frame-ancestors 'none'"});
  return fs.createReadStream(filename).pipe(res);
 }
 if(req.method==='GET'&&pathname==='/app'){
  res.writeHead(302,{Location:'/app/','Cache-Control':'no-store','X-Robots-Tag':'noindex,nofollow'});return res.end();
 }
 if(req.method==='GET'&&pathname==='/app/chat'){
  res.writeHead(302,{Location:'/app/chat/','Cache-Control':'no-store','X-Robots-Tag':'noindex,nofollow'});return res.end();
 }
 const liveAppFiles={
  '/app/':['index.html','text/html; charset=utf-8'],
  '/app/index.html':['index.html','text/html; charset=utf-8'],
  '/app/install':['install.html','text/html; charset=utf-8'],
  '/app/install.html':['install.html','text/html; charset=utf-8'],
  '/app/chat/':['chat.html','text/html; charset=utf-8'],
  '/app/chat/offline.html':['chat-offline.html','text/html; charset=utf-8'],
  '/app/manifest.webmanifest':['manifest.webmanifest','application/manifest+json; charset=utf-8'],
  '/app/sw.js':['sw.js','text/javascript; charset=utf-8'],
  '/app/icons/icon-192.png':['icons/icon-192.png','image/png'],
  '/app/icons/icon-512.png':['icons/icon-512.png','image/png']
 };
 const liveAppFile=liveAppFiles[pathname];
 if(req.method==='GET'&&liveAppFile){
  const filename=path.join(__dirname,'public','app',liveAppFile[0]);
  if(!fs.existsSync(filename))return json(res,404,{error:'App file missing'});
  const cache=pathname.startsWith('/app/chat/')?'no-store':pathname==='/app/sw.js'?'no-cache':pathname.includes('/icons/')?'public,max-age=604800':'no-cache';
  res.writeHead(200,{'Content-Type':liveAppFile[1],'Cache-Control':cache,'X-Content-Type-Options':'nosniff','X-Robots-Tag':'noindex,nofollow','Content-Security-Policy':"frame-ancestors 'none'"});
  return fs.createReadStream(filename).pipe(res);
 }
 if (presence.handle(req,res,pathname)) return;
 if (worldCupStats.handle(req,res,pathname)) return;
 if (analytics.handle(req,res,pathname)) return;
 if(req.method==='GET'&&pathname==='/api/health')return json(res,200,{ok:true,db:'persistent-sqlite',game:'Roboti Racing'});
 if(req.method==='GET'&&pathname==='/api/scores')return json(res,200,{scores:leaderboard(),ranking:'time-first',tieBreak:'points'});
 if(req.method==='POST'&&pathname==='/api/scores'){
  const ip=(req.socket.remoteAddress||'unknown');let hits=ipHits.get(ip)||[];let now=Date.now();hits=hits.filter(t=>now-t<60000);if(hits.length>=12)return json(res,429,{error:'Rate limit'});hits.push(now);ipHits.set(ip,hits);
  let body='';req.on('data',part=>{body+=part;if(body.length>MAX)req.destroy()});req.on('end',()=>{
   let input;try{input=JSON.parse(body)}catch(e){return json(res,400,{error:'Invalid JSON'})}
   const x=validRun(input);if(!x)return json(res,400,{error:'Invalid race result'});
   // Use the same coarse platform classifier as the existing private platform summary.
   // Classify at upload time; never store the raw User-Agent or a device identifier.
   x.platform=presence.platformFromAgent(req.headers['user-agent']);
   const old=getOne.get(x.key);const newEffectiveMs=x.timeMs==null?x.timeCs*10:x.timeMs;
   const oldEffectiveMs=old?.timeMs==null?(old?.timeCs??0)*10:old.timeMs;
   let improved=!old||newEffectiveMs<oldEffectiveMs||(newEffectiveMs===oldEffectiveMs&&(x.score>old.score||(x.score===old.score&&x.bumps<old.bumps)));
   const fresh=history.record(x,()=>{
    if(improved)upsert.run(x.key,x.name,x.timeCs,x.timeMs,x.score,x.stars,x.gifts,x.bumps,x.perfectTurns,x.nearMisses,x.peakKmh,x.cleanSeconds);
   });
   return json(res,200,{saved:fresh&&improved,scores:leaderboard()});
  });return;
 }
 // World Cup installable app assets: own path/scope, shared read-only official
 // ROBOTI logo PNG icon bytes. Never edit Christmas /app icons or service worker.
 const wcInstallFiles={
  '/world-cup-family-beta/manifest.webmanifest':['manifest.webmanifest','application/manifest+json; charset=utf-8'],
  '/world-cup-family-beta/sw.js':['sw.js','text/javascript; charset=utf-8'],
  '/world-cup-family-beta/icons/world-cup-mark.svg':['icons/world-cup-mark.svg','image/svg+xml'],
  '/world-cup-family-beta/icons/icon-192.png':['../app/icons/icon-192.png','image/png'],
  '/world-cup-family-beta/icons/icon-512.png':['../app/icons/icon-512.png','image/png']
 };
 if(req.method==='GET'&&wcInstallFiles[pathname]){
  const [relative,mime]=wcInstallFiles[pathname];
  const filename=path.resolve(__dirname,'public','world-cup-family-beta',relative);
  if(!fs.existsSync(filename))return json(res,404,{error:'World Cup app asset unavailable'});
  const cache=pathname.endsWith('/sw.js')?'no-cache':pathname.includes('/icons/')?'public,max-age=604800':'no-cache';
  res.writeHead(200,{
   'Content-Type':mime,'Cache-Control':cache,'X-Content-Type-Options':'nosniff',
   'X-Robots-Tag':'noindex,nofollow','Content-Security-Policy':"frame-ancestors 'none'"
  });
  return fs.createReadStream(filename).pipe(res);
 }
 // Friendly sharing link: keeps the existing World Cup URL and storage identity.
 if(req.method==='GET'&&(pathname==='/world-cup'||pathname==='/world-cup/')){
  res.writeHead(302,{Location:'/world-cup-family-beta/','Cache-Control':'no-store',
   'X-Robots-Tag':'noindex,nofollow'});return res.end();
 }
 // Public read-only historical podiums and FIL championship view.
 // This HTML is inside World Cup's own PWA scope, never inside Christmas /app/.
 if(req.method==='GET'&&(pathname==='/history'||pathname==='/history/')){
  res.writeHead(302,{Location:'/world-cup-family-beta/history.html','Cache-Control':'no-store',
   'X-Robots-Tag':'noindex,nofollow'});return res.end();
 }
 if(req.method==='GET'&&(pathname==='/world-cup-family-beta/history.html')){
  res.writeHead(200,{
   'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store, max-age=0, must-revalidate',
   'X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer',
   'Content-Security-Policy':"default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"
  });
  return fs.createReadStream(path.join(__dirname,'public','world-cup-family-beta','history.html')).pipe(res);
 }
 // Isolated World Cup family testing page. This route reads a static HTML file only.
 // It cannot write to Christmas scores or chat. Every other endpoint retains its existing behavior.
 if(req.method==='GET'&&(pathname==='/world-cup-family-beta'||pathname==='/world-cup-family-beta/'||pathname==='/world-cup-family-beta/index.html')){
  res.writeHead(200,{
   'Content-Type':'text/html; charset=utf-8',
   'Cache-Control':'no-store, max-age=0, must-revalidate',
   'X-Robots-Tag':'noindex, nofollow, noarchive',
   'X-Content-Type-Options':'nosniff',
   'Referrer-Policy':'no-referrer',
   'Content-Security-Policy':"default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: 'self'; media-src data: blob:; font-src data:; connect-src 'self'; manifest-src 'self'; worker-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"
  });
  return fs.createReadStream(path.join(__dirname,'public','world-cup-family-beta','index.html')).pipe(res);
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
