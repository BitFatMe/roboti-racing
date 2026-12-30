'use strict';
// Small, first-party, anonymous analytics for the family Christmas game.
// This module never stores IP addresses, names, browser fingerprints, or user agents.
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const net = require('node:net');
const {platformFromAgent} = require('./presence');
// Country-only IP lookup runs locally; full visitor IPs never enter our analytics database.
let geoip;
try { geoip = require('geoip-country'); }
catch (err) { console.warn('Country database unavailable; country will be Unknown:', err.message); }

module.exports = function createAnalytics(db, options = {}) {
  const password = options.password || process.env.ANALYTICS_PASSWORD || '';
  const getPresence = typeof options.getPresence === 'function' ? options.getPresence : null;
  const countryForRequest = req => {
    // Railway provides the client IP via X-Real-IP. A spoofed forwarded header
    // could affect statistics, but is never used for authentication or access control.
    const value = req.headers['x-real-ip'] || req.headers['x-forwarded-for'] || req.socket.remoteAddress || '';
    let ip = String(Array.isArray(value)?value[0]:value).split(',')[0].trim();
    if (ip.startsWith('[')) ip=ip.slice(1,ip.indexOf(']')>0?ip.indexOf(']'):undefined);
    if (ip.startsWith('::ffff:')) ip=ip.slice(7);
    if (net.isIP(ip)===0 && /^\d{1,3}(?:\.\d{1,3}){3}:\d{1,5}$/.test(ip)) ip=ip.split(':')[0];
    if (!net.isIP(ip)||!geoip) return 'ZZ';
    try {
      const country = geoip.lookup(ip)?.country;
      return /^[A-Z]{2}$/.test(country||'') ? country : 'ZZ';
    } catch { return 'ZZ'; }
  };
  const dateFormatter = new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Europe/Riga', year: 'numeric', month: '2-digit', day: '2-digit'
  });
  const dayNow = () => dateFormatter.format(new Date());
  db.exec(`
    CREATE TABLE IF NOT EXISTS analytics_daily (
      day TEXT PRIMARY KEY,
      visits INTEGER NOT NULL DEFAULT 0,
      sessions INTEGER NOT NULL DEFAULT 0,
      starts INTEGER NOT NULL DEFAULT 0,
      finishes INTEGER NOT NULL DEFAULT 0,
      finish_time_cs INTEGER NOT NULL DEFAULT 0,
      mobile_visits INTEGER NOT NULL DEFAULT 0,
      mobile_starts INTEGER NOT NULL DEFAULT 0,
      mobile_finishes INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS analytics_surface_daily (
      day TEXT NOT NULL, surface TEXT NOT NULL CHECK(surface IN ('web','app','unknown')),
      visits INTEGER NOT NULL DEFAULT 0,
      sessions INTEGER NOT NULL DEFAULT 0,
      starts INTEGER NOT NULL DEFAULT 0,
      finishes INTEGER NOT NULL DEFAULT 0,
      finish_time_cs INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY(day,surface)
    );
    CREATE TABLE IF NOT EXISTS analytics_platform_daily (
      day TEXT NOT NULL, platform TEXT NOT NULL CHECK(platform IN ('android','iphone','ipad','windows','mac','linux','other','unknown')),
      visits INTEGER NOT NULL DEFAULT 0,
      sessions INTEGER NOT NULL DEFAULT 0,
      starts INTEGER NOT NULL DEFAULT 0,
      finishes INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY(day,platform)
    );
    CREATE TABLE IF NOT EXISTS analytics_country_daily (
      day TEXT NOT NULL, country TEXT NOT NULL,
      visits INTEGER NOT NULL DEFAULT 0,
      sessions INTEGER NOT NULL DEFAULT 0,
      starts INTEGER NOT NULL DEFAULT 0,
      finishes INTEGER NOT NULL DEFAULT 0,
      finish_time_cs INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY(day,country)
    );
    CREATE TABLE IF NOT EXISTS analytics_country_sessions (
      day TEXT NOT NULL, country TEXT NOT NULL, session_id TEXT NOT NULL,
      PRIMARY KEY(day,country,session_id)
    );
    CREATE TABLE IF NOT EXISTS analytics_session_days (
      day TEXT NOT NULL, session_id TEXT NOT NULL,
      PRIMARY KEY(day,session_id)
    );
    CREATE TABLE IF NOT EXISTS analytics_event_dedupe (
      event_id TEXT PRIMARY KEY, day TEXT NOT NULL
    );
    -- Only a random installation token hash is stored; no account, IP, name or user agent.
    CREATE TABLE IF NOT EXISTS analytics_installed_apps (
      token_hash TEXT PRIMARY KEY,
      first_seen_day TEXT NOT NULL,
      platform TEXT NOT NULL,
      browser_install_event INTEGER NOT NULL DEFAULT 0,
      standalone_open INTEGER NOT NULL DEFAULT 0
    );
  `);
  const recordInstall = db.prepare(`
    INSERT INTO analytics_installed_apps(token_hash,first_seen_day,platform,browser_install_event,standalone_open)
    VALUES(?,?,?,?,?)
    ON CONFLICT(token_hash) DO UPDATE SET
      browser_install_event=MAX(browser_install_event,excluded.browser_install_event),
      standalone_open=MAX(standalone_open,excluded.standalone_open)
  `);
  const installDaily = db.prepare(`
    SELECT first_seen_day AS day,COUNT(*) AS observed,
      SUM(browser_install_event) AS browserConfirmed,SUM(standalone_open) AS standaloneOpened
    FROM analytics_installed_apps GROUP BY first_seen_day ORDER BY first_seen_day
  `);
  const insertEvent = db.prepare('INSERT OR IGNORE INTO analytics_event_dedupe(event_id,day) VALUES(?,?)');
  const insertSession = db.prepare('INSERT OR IGNORE INTO analytics_session_days(day,session_id) VALUES(?,?)');
  const geoSession = db.prepare('INSERT OR IGNORE INTO analytics_country_sessions(day,country,session_id) VALUES(?,?,?)');
  const addCountryStats = db.prepare(`
    INSERT INTO analytics_country_daily(day,country,visits,sessions,starts,finishes,finish_time_cs)
    VALUES(?,?,?,?,?,?,?)
    ON CONFLICT(day,country) DO UPDATE SET
    visits=visits+excluded.visits,
    sessions=sessions+excluded.sessions,
    starts=starts+excluded.starts,
    finishes=finishes+excluded.finishes,
    finish_time_cs=finish_time_cs+excluded.finish_time_cs
  `);
  const countryDays = db.prepare('SELECT day,country,visits,sessions,starts,finishes,finish_time_cs FROM analytics_country_daily ORDER BY day,country');
  const surfaceDays = db.prepare('SELECT day,surface,visits,sessions,starts,finishes,finish_time_cs FROM analytics_surface_daily ORDER BY day,surface');
  const platformDays = db.prepare('SELECT day,platform,visits,sessions,starts,finishes FROM analytics_platform_daily ORDER BY day,platform');
  const addPlatformStats = db.prepare(`
    INSERT INTO analytics_platform_daily(day,platform,visits,sessions,starts,finishes)
    VALUES(?,?,?,?,?,?)
    ON CONFLICT(day,platform) DO UPDATE SET
    visits=visits+excluded.visits,
    sessions=sessions+excluded.sessions,
    starts=starts+excluded.starts,
    finishes=finishes+excluded.finishes
  `);
  const addSurfaceStats = db.prepare(`
    INSERT INTO analytics_surface_daily(day,surface,visits,sessions,starts,finishes,finish_time_cs)
    VALUES(?,?,?,?,?,?,?)
    ON CONFLICT(day,surface) DO UPDATE SET
    visits=visits+excluded.visits,
    sessions=sessions+excluded.sessions,
    starts=starts+excluded.starts,
    finishes=finishes+excluded.finishes,
    finish_time_cs=finish_time_cs+excluded.finish_time_cs
  `);
  const addStats = db.prepare(`
    INSERT INTO analytics_daily(day,visits,sessions,starts,finishes,finish_time_cs,mobile_visits,mobile_starts,mobile_finishes)
    VALUES(?,?,?,?,?,?,?,?,?)
    ON CONFLICT(day) DO UPDATE SET
    visits=visits+excluded.visits,
    sessions=sessions+excluded.sessions,
    starts=starts+excluded.starts,
    finishes=finishes+excluded.finishes,
    finish_time_cs=finish_time_cs+excluded.finish_time_cs,
    mobile_visits=mobile_visits+excluded.mobile_visits,
    mobile_starts=mobile_starts+excluded.mobile_starts,
    mobile_finishes=mobile_finishes+excluded.mobile_finishes
  `);
  // Per-finish platform, CURRENT personal best across all stored scores, and the total
  // completed runs recorded for that nickname (not attempts before run-history launched).
  // Name-key joins preserve the scoreboard's existing case-insensitive nickname semantics.
  const runSelect = `SELECT a.id,a.name,a.surface,a.platform,a.time_cs AS timeCs,a.time_ms AS timeMs,
    a.score,a.stars,a.gifts,a.bumps,a.perfect_turns AS perfectTurns,
    a.near_misses AS nearMisses,a.peak_kmh AS peakKmh,a.created_at AS createdAt,
    h.time_cs AS personalBestCs,h.time_ms AS personalBestMs,
    (SELECT COUNT(*) FROM race_attempts counted WHERE counted.name_key=a.name_key) AS finishedRuns
    FROM race_attempts a LEFT JOIN highscores h ON h.name_key=a.name_key`;
  const attemptRecent = db.prepare(runSelect+' ORDER BY a.id DESC LIMIT 200 OFFSET ?');
  const attemptFast = db.prepare(runSelect+' ORDER BY COALESCE(a.time_ms,a.time_cs*10) ASC,a.score DESC,a.bumps ASC,a.id ASC LIMIT 200 OFFSET ?');
  const attemptPlayerRecent = db.prepare(runSelect+' WHERE a.name_key=? ORDER BY a.id DESC LIMIT 200 OFFSET ?');
  const attemptPlayerFast = db.prepare(runSelect+' WHERE a.name_key=? ORDER BY COALESCE(a.time_ms,a.time_cs*10) ASC,a.score DESC,a.bumps ASC,a.id ASC LIMIT 200 OFFSET ?');
  const countAttempts = db.prepare('SELECT COUNT(*) AS n FROM race_attempts');
  const countPlayerAttempts = db.prepare('SELECT COUNT(*) AS n FROM race_attempts WHERE name_key=?');
  const allDays = db.prepare('SELECT * FROM analytics_daily ORDER BY day ASC');
  const oldest = db.prepare("DELETE FROM analytics_session_days WHERE day < ?");
  const oldestEvents = db.prepare("DELETE FROM analytics_event_dedupe WHERE day < ?");
  const oldestCountrySessions = db.prepare("DELETE FROM analytics_country_sessions WHERE day < ?");
  let lastPrune = '';
  function prune(today) {
    if (lastPrune === today) return;
    lastPrune = today;
    const cutoff = new Date(Date.now() - 45*86400000).toISOString().slice(0,10);
    oldest.run(cutoff);
    oldestEvents.run(cutoff);
    oldestCountrySessions.run(cutoff);
  }
  function json(res, status, value) {
    res.writeHead(status, {'Content-Type':'application/json; charset=utf-8',
      'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});
    res.end(JSON.stringify(value));
  }
  function deny(res) {
    res.writeHead(401, {'WWW-Authenticate':'Basic realm="Roboti Racing private stats", charset="UTF-8"',
      'Content-Type':'text/plain; charset=utf-8','Cache-Control':'no-store',
      'X-Robots-Tag':'noindex, nofollow'});
    res.end('Private statistics. Login as owner with your stats password.');
  }
  function authorized(req) {
    if (!password) return false;
    const header = req.headers.authorization || '';
    if (!header.startsWith('Basic ')) return false;
    let decoded;
    try { decoded = Buffer.from(header.slice(6),'base64').toString('utf8'); }
    catch (_) { return false; }
    const expected = Buffer.from('owner:'+password,'utf8');
    const actual = Buffer.from(decoded,'utf8');
    return actual.length === expected.length && crypto.timingSafeEqual(actual, expected);
  }
  // Backward-compatible fallback for old cached desktop PWA pages that do not
  // report display-mode correctly. Only our own official /app/ URL qualifies.
  const officialAppReferrer = req => {
    const ref = req.headers.referer;
    if (typeof ref !== 'string' || ref.length > 2000) return false;
    try {
      const url = new URL(ref);
      return (url.protocol==='https:' || url.protocol==='http:') &&
        url.host===req.headers.host &&
        (url.pathname==='/app' || url.pathname.startsWith('/app/'));
    } catch { return false; }
  };
  function validEvent(data, officialAppHint=false, platformHint='unknown') {
    if (!data || typeof data !== 'object' || Array.isArray(data)) return null;
    if (!['visit','start','finish'].includes(data.event)) return null;
    if (typeof data.session !== 'string' || !/^[a-zA-Z0-9_-]{18,72}$/.test(data.session)) return null;
    if (typeof data.id !== 'string' || !/^[a-zA-Z0-9_-]{18,72}$/.test(data.id)) return null;
    if (!['mobile','desktop'].includes(data.device)) return null;
    const cs = data.event === 'finish' ? Math.round(Number(data.time)*100) : 0;
    if (data.event === 'finish' && (!Number.isSafeInteger(cs) || cs < 1300 || cs > 360000)) return null;
    // Older/cached clients may omit the field. Do not invent historical attribution.
    const surface = officialAppHint || data.surface==='app' ? 'app' : data.surface==='web' ? 'web' : 'unknown';
    return {event:data.event,session:data.session,id:data.id,device:data.device,surface,platform:platformHint,cs};
  }
  function record(data, country = 'ZZ', officialAppHint=false, platformHint='unknown') {
    const e = validEvent(data, officialAppHint, platformHint);
    if (!e) return false;
    const today = dayNow();
    prune(today);
    db.exec('BEGIN IMMEDIATE');
    try {
      const firstEvent = insertEvent.run(e.id,today).changes === 1;
      if (firstEvent) {
        const firstSession = insertSession.run(today,e.session).changes === 1;
        const v=+(e.event==='visit'),s=+(e.event==='start'),f=+(e.event==='finish'),m=+(e.device==='mobile');
        addStats.run(today,v,+firstSession,s,f,e.cs,v*m,s*m,f*m);
        // Share the existing session dedupe, so per-surface sessions don't double count.
        addSurfaceStats.run(today,e.surface,v,+firstSession,s,f,e.cs);
        addPlatformStats.run(today,e.platform,v,+firstSession,s,f);
        const geoFirstSession=geoSession.run(today,country,e.session).changes===1;
        addCountryStats.run(today,country,v,+geoFirstSession,s,f,e.cs);
      }
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
    return true;
  }
  const hitBuckets = new Map();
  function limited(session) {
    const now = Date.now();
    let events = (hitBuckets.get(session) || []).filter(t => now - t < 60000);
    if (events.length >= 30) return true;
    events.push(now);
    hitBuckets.set(session,events);
    if (hitBuckets.size > 2000) hitBuckets.clear();
    return false;
  }
  function handle(req,res,pathname) {
    // Official /app/ only. A /app/ page in a normal browser is NOT an installation.
    // appinstalled (Chromium) and actual standalone launch (including iOS) are distinct signals.
    if (req.method==='POST' && pathname==='/api/app-install-signal') {
      let sameOrigin=true,officialAppPage=false;
      try {
        const origin=req.headers.origin;
        if(origin && new URL(origin).host!==req.headers.host)sameOrigin=false;
        if(!origin && req.headers['sec-fetch-site']!=='same-origin')sameOrigin=false;
        const ref=new URL(req.headers.referer||'');
        officialAppPage=ref.host===req.headers.host &&
          (ref.pathname==='/app'||ref.pathname.startsWith('/app/'));
      }catch{sameOrigin=false}
      if(!sameOrigin||!officialAppPage){json(res,403,{error:'Official app only'});return true}
      if(req.headers['content-type']?.split(';')[0].trim()!=='application/json'){
        json(res,415,{error:'JSON required'});return true;
      }
      let body='',tooLarge=false;
      req.on('data',part=>{if(body.length+part.length>512){tooLarge=true;return;}if(!tooLarge)body+=part});
      req.on('end',()=>{
        if(tooLarge){json(res,413,{error:'Too large'});return}
        let data;
        try{data=JSON.parse(body)}catch{json(res,400,{error:'Bad JSON'});return}
        if(!data||typeof data!=='object'||Array.isArray(data)||
          typeof data.token!=='string'||!/^[a-zA-Z0-9_-]{18,72}$/.test(data.token)||
          !['browser-install','standalone-open'].includes(data.signal)){
          json(res,400,{error:'Invalid signal'});return;
        }
        if(limited('app-install:'+data.token)){json(res,429,{error:'Too many signals'});return}
        // Hash so a browser's random token is never retained in the database itself.
        const tokenHash=crypto.createHash('sha256').update('roboti-install-v1:'+data.token).digest('hex');
        recordInstall.run(tokenHash,dayNow(),platformFromAgent(req.headers['user-agent']),
          +(data.signal==='browser-install'),+(data.signal==='standalone-open'));
        json(res,200,{ok:true});
      });
      return true;
    }
    if (req.method==='POST' && pathname==='/api/telemetry') {
      // Same-origin only. Browser requests do not need cookies or an analytics SDK.
      const origin = req.headers.origin;
      if (origin && new URL(origin).host !== req.headers.host) {
        json(res,403,{error:'Origin not allowed'}); return true;
      }
      if (req.headers['content-type']?.split(';')[0].trim() !== 'application/json') {
        json(res,415,{error:'JSON required'});return true;
      }
      let body = '',tooLarge=false;
      req.on('data', chunk => { body += chunk; if (body.length > 1024) {tooLarge=true;req.destroy();} });
      req.on('end', () => {
        if (tooLarge) return;
        let data;try {data=JSON.parse(body)}catch(_) {json(res,400,{error:'Bad JSON'});return}
        const appHint = officialAppReferrer(req);
        const platformHint = platformFromAgent(req.headers['user-agent']);
        if (!validEvent(data,appHint,platformHint)) {json(res,400,{error:'Invalid event'});return}
        if (limited(data.session)) {json(res,429,{error:'Too many events'});return}
        record(data,countryForRequest(req),appHint,platformHint);json(res,200,{ok:true});
      });
      return true;
    }
    if (pathname==='/stats' || pathname==='/stats/' || pathname==='/api/stats' || pathname==='/api/stats/runs' || pathname==='/api/stats/presence') {
      if (!password) {json(res,404,{error:'Not available'});return true}
      if (!authorized(req)) {deny(res);return true}
      if (req.method !== 'GET') {json(res,405,{error:'Method not allowed'});return true}
      if (pathname==='/api/stats/presence') {
        // This is the same authenticated owner scope as /stats. No public nickname list.
        Promise.resolve().then(()=>getPresence?getPresence():null).then(data=>{
          if(!res.headersSent)json(res,200,data||{updatedAt:Date.now(),game:{online:0,players:[]},chat:{available:false,online:0,guests:[]}});
        }).catch(()=>{
          if(!res.headersSent)json(res,503,{error:'Live presence temporarily unavailable'});
        });
        return true;
      }
      if (pathname==='/api/stats/runs') {
        const params = new URL(req.url,'http://local').searchParams;
        const sort=params.get('sort')==='fastest'?'fastest':'recent';
        const name=(params.get('name')||'').normalize('NFC').trim().replace(/\s+/gu,' ').slice(0,16);
        if(/[<>\u0000-\u001f]/u.test(name)){json(res,400,{error:'Invalid name'});return true}
        const rawOffset=Number(params.get('offset')||0);
        const offset=Number.isSafeInteger(rawOffset)&&rawOffset>=0&&rawOffset<=1000000?rawOffset:0;
        const key=name.toLocaleLowerCase('lv');
        const rows=name?(sort==='fastest'?attemptPlayerFast:attemptPlayerRecent).all(key,offset)
                        :(sort==='fastest'?attemptFast:attemptRecent).all(offset);
        const total=name?countPlayerAttempts.get(key).n:countAttempts.get().n;
        json(res,200,{runs:rows,total,offset,limit:200,sort,name});return true;
      }
      if (pathname==='/api/stats') {
        const days = allDays.all();
        const totals = days.reduce((out,row) => {
          for (const key of ['visits','sessions','starts','finishes','finish_time_cs','mobile_visits','mobile_starts','mobile_finishes']) out[key]+=row[key];
          return out;
        }, {visits:0,sessions:0,starts:0,finishes:0,finish_time_cs:0,mobile_visits:0,mobile_starts:0,mobile_finishes:0});
        const board = db.prepare('SELECT name,time_cs AS timeCs,time_ms AS timeMs FROM highscores ORDER BY COALESCE(time_ms,time_cs*10) ASC,score DESC,bumps ASC LIMIT 200').all();
        json(res,200,{updatedAt:new Date().toISOString(),timezone:'Europe/Riga',totals,days,board,
          countryDays:countryDays.all(),surfaceDays:surfaceDays.all(),platformDays:platformDays.all(),
          installTrackingSince:'2026-12-26',installDays:installDaily.all()});return true;
      }
      res.writeHead(200,{'Content-Type':'text/html; charset=utf-8',
        'Cache-Control':'no-store','X-Content-Type-Options':'nosniff',
        'X-Robots-Tag':'noindex, nofollow','Content-Security-Policy':"frame-ancestors 'none'"});
      fs.createReadStream(path.join(__dirname,'admin_stats.html')).pipe(res);
      return true;
    }
    return false;
  }
  // Reuse exactly the same owner Basic Auth policy for separate event statistics.
  return {handle,record,authorized,countryForRequest};
};
