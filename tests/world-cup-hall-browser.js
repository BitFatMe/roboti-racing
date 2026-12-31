'use strict';
const fs=require('node:fs');
const http=require('node:http');
const os=require('node:os');
const path=require('node:path');
const assert=require('node:assert/strict');
const {DatabaseSync}=require('node:sqlite');
const {spawn}=require('node:child_process');
const {chromium}=require('playwright');
const root=path.join(__dirname,'..'),shots=path.join(root,'world-cup-hall-qa');
fs.mkdirSync(shots,{recursive:true});
async function port(){return await new Promise((ok,bad)=>{const s=http.createServer();s.once('error',bad);s.listen(0,'127.0.0.1',()=>{let p=s.address().port;s.close(()=>ok(p))})})}
async function ready(base,child){for(let i=0;i<80;i++){if(child.exitCode!==null)throw Error('server exited');try{if((await fetch(base+'/api/health')).ok)return}catch{}await new Promise(r=>setTimeout(r,140))}throw Error('server startup timeout')}
(async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'roboti-hall-ui-'));
 const seed=new DatabaseSync(path.join(dir,'scores.sqlite'));
 seed.exec(`PRAGMA journal_mode=WAL;
 CREATE TABLE highscores(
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
 const p=await port(),base='http://127.0.0.1:'+p;
 const child=spawn(process.execPath,['--disable-warning=ExperimentalWarning','server.js'],{
  cwd:root,env:{...process.env,PORT:String(p),SCORE_DB_DIR:dir,ANALYTICS_PASSWORD:'test-hall-browser',CHAT_BETA_ENABLED:'0'},stdio:'ignore'});
 let browser;
 try{
  await ready(base,child);
  browser=await chromium.launch({headless:true,channel:process.env.WC_CHROME_CHANNEL||undefined,args:['--no-sandbox']});
  for(const [device,viewport,mobile] of [['desktop',{width:1330,height:940},false],['iphone',{width:390,height:844},true]]){
   const ctx=await browser.newContext({viewport,isMobile:mobile,hasTouch:mobile,locale:'en-US',deviceScaleFactor:1});
   const page=await ctx.newPage(),errors=[];page.setDefaultTimeout(9000);
   page.on('pageerror',e=>errors.push(String(e)));
   console.log(device+' opening World Cup main menu');
   await page.goto(base+'/world-cup-family-beta/',{waitUntil:'domcontentloaded'});
   await page.locator('#worldCupLabMenu').waitFor();
   const link=page.locator('#btnHallOfFame');
   assert.ok(await link.isVisible(),device+' Hall of Fame menu link visible');
   assert.match(await link.innerText(),/HALL OF FAME/);
   await link.click();
   await page.waitForURL(/history\.html/);
   await page.waitForFunction(()=>document.querySelector('#statusLine')?.textContent?.includes('Live records updated'),null,{timeout:15000});
   assert.equal(await page.locator('#eventGrid button').count(),2);
   assert.match(await page.locator('#eventTitle').innerText(),/Sigulda/);
   assert.equal(await page.locator('#eventStatus').innerText(),'LIVE EVENT');
   await page.locator('#eventGrid button').first().click();
   assert.match(await page.locator('#eventTitle').innerText(),/Christmas Challenge/);
   assert.equal(await page.locator('#eventStatus').innerText(),'ARCHIVED');
   assert.match(await page.locator('#podium').innerText(),/Christmas A/);
   const times=await page.locator('#recordRows tr td:nth-child(3)').allInnerTexts();
   assert.deepEqual(times,['19.88 s','20.456 s','21.30 s']);
   assert.match(await page.locator('#recordNote').innerText(),/two decimals/);
   await page.screenshot({path:path.join(shots,device+'-hall-christmas.png'),fullPage:true});
   const widths=await page.evaluate(()=>({body:document.body.scrollWidth,client:document.documentElement.clientWidth}));
   assert.ok(widths.body<=widths.client+4,'Unexpected horizontal page overflow: '+JSON.stringify(widths));
   await page.locator('#tabSeason').click();
   assert.ok(await page.locator('#viewSeason').isVisible());
   assert.match(await page.locator('#seasonEmptyText').innerText(),/Sigulda is still live/);
   assert.match(await page.locator('#formulaRows tr').first().innerText(),/100/);
   await page.screenshot({path:path.join(shots,device+'-hall-championship.png'),fullPage:true});
   await page.locator('#langSwitch').click();
   assert.equal(await page.locator('html').getAttribute('lang'),'lv');
   assert.match(await page.locator('#seasonTitle').innerText(),/Pasaules kausa/);
   await page.locator('#tabEvents').click();
   assert.match(await page.locator('#recordNote').innerText(),/Ziemassvētku/);
   assert.deepEqual(errors,[],device+' uncaught JavaScript errors');
   await ctx.close();
   console.log('PASS '+device+': link, original Christmas podium, historic precision, season pending, FIL schedule, LV translations, responsive layout');
  }
 }finally{
  if(browser)await browser.close();
  child.kill('SIGTERM');fs.rmSync(dir,{recursive:true,force:true});
 }
})().catch(err=>{console.error(err);process.exit(1)});
