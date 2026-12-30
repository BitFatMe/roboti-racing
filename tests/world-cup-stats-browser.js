'use strict';
const fs=require('node:fs');
const http=require('node:http');
const os=require('node:os');
const path=require('node:path');
const assert=require('node:assert/strict');
const {spawn}=require('node:child_process');
const {chromium}=require('playwright');
const root=path.join(__dirname,'..'),shots=path.join(root,'world-cup-stats-browser-shots');
fs.mkdirSync(shots,{recursive:true});
async function port(){return await new Promise((ok,bad)=>{const s=http.createServer();s.once('error',bad);s.listen(0,'127.0.0.1',()=>{let p=s.address().port;s.close(()=>ok(p))})})}
async function ready(base,child){for(let i=0;i<80;i++){if(child.exitCode!==null)throw Error('server exited');try{if((await fetch(base+'/api/health')).ok)return}catch{}await new Promise(r=>setTimeout(r,140))}throw Error('server did not start')}
(async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'roboti-wc-browser-stats-'));
 const p=await port(),base='http://127.0.0.1:'+p;
 const child=spawn(process.execPath,['--disable-warning=ExperimentalWarning','server.js'],{
  cwd:root,env:{...process.env,PORT:String(p),SCORE_DB_DIR:dir,ANALYTICS_PASSWORD:'browser-isolated-password',CHAT_BETA_ENABLED:'0'},stdio:'ignore'});
 let browser;
 try{
  await ready(base,child);
  browser=await chromium.launch({headless:true,channel:process.env.WC_CHROME_CHANNEL||undefined,args:['--no-sandbox']});
  for(const [type,viewport,phone] of [
   ['desktop',{width:1380,height:940},false],['iphone',{width:390,height:844},true]
  ]){
   const ctx=await browser.newContext({
    viewport,isMobile:phone,hasTouch:phone,locale:'en-US',deviceScaleFactor:1,
    ...(phone?{userAgent:'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148'}:{}),
    httpCredentials:{username:'owner',password:'browser-isolated-password'}
   });
   const page=await ctx.newPage(),errors=[];
   page.setDefaultTimeout(6500);
   console.log(type+' browser: loading private World Cup statistics');
   page.on('pageerror',err=>errors.push(err.message));
   await page.goto(base+'/stats?edition=worldcup',{waitUntil:'domcontentloaded'});
   await page.waitForFunction(()=>document.querySelector('#wcStatus')?.textContent?.startsWith('Updated'),null,{timeout:15000});
   console.log(type+' browser: World Cup tab loaded');
   assert.equal(await page.locator('#editionWorldCup').getAttribute('aria-selected'),'true');
   assert.equal(await page.locator('#editionChristmas').getAttribute('aria-selected'),'false');
   assert.ok(await page.locator('#worldCupDashboard').isVisible());
   assert.equal(await page.locator('#christmasDashboard').isVisible(),false);
   assert.equal(await page.locator('#wcCards .card').count(),6);
   assert.match(await page.locator('#wcEventSelect option').first().innerText(),/Sigulda/);
   assert.match(await page.locator('#wcLatestRows').innerText(),/No uploaded finishes yet/);
   const widths=await page.evaluate(()=>({
    viewport:document.documentElement.clientWidth,body:document.body.scrollWidth,
    recentTable:document.querySelector('.wcRecent table').scrollWidth
   }));
   assert.ok(widths.body<=widths.viewport+4,'Unexpected horizontal page overflow: '+JSON.stringify(widths));
   await page.screenshot({path:path.join(shots,type+'-world-cup-empty.png'),fullPage:true});
   console.log(type+' browser: opening live beta game inside isolated test server');
   const publicPage=await ctx.newPage();
   publicPage.setDefaultTimeout(6500);
   const badRequests=[];publicPage.on('request',req=>{if(req.url().endsWith('/api/scores')&&req.method()==='POST')badRequests.push(req.url())});
   const visitResponse=publicPage.waitForResponse(resp=>resp.url().endsWith('/api/world-cup-beta/record')&&resp.request().method()==='POST',{timeout:15000});
   await publicPage.goto(base+'/world-cup-family-beta/',{waitUntil:'domcontentloaded'});
   const visit=await visitResponse;
   assert.equal(visit.status(),200);
   console.log(type+' browser: recorded visit '+visit.status());
   assert.equal((await visit.json()).eventId,'sigulda-preseason-prototype-01');
   await publicPage.locator('#worldCupLabMenu').waitFor();
   assert.deepEqual(badRequests,[]);
   await publicPage.close();
   console.log(type+' browser: refreshing owner stats');
   await page.locator('#refresh').click();
   const expectedOpens=phone?2:1;
   await page.waitForFunction(count=>document.querySelector('#wcCards .card .metric')?.textContent===String(count),expectedOpens,{timeout:12000});
   assert.equal(await page.locator('#wcCards .card .metric').first().innerText(),String(expectedOpens));
   await page.screenshot({path:path.join(shots,type+'-world-cup-with-visit.png'),fullPage:true});
   await page.locator('#wcHistorySort').selectOption('fastest');
   await page.locator('#wcHistoryName').fill('Nobody');
   await page.locator('#wcHistoryFind').click();
   assert.match(await page.locator('#wcHistoryRows').innerText(),/No runs match/);
   await page.locator('#wcHistoryClear').click();
   console.log(type+' browser: switching back to Christmas');
   await page.locator('#editionChristmas').click();
   assert.ok(await page.locator('#christmasDashboard').isVisible());
   assert.equal(await page.locator('#worldCupDashboard').isVisible(),false);
   assert.match(await page.locator('#latestFinishes h2').innerText(),/Latest finishes/);
   await page.locator('#editionWorldCup').click();
   assert.ok(await page.locator('#worldCupDashboard').isVisible());
   assert.deepEqual(errors,[],'Browser page errors in '+type);
   console.log(JSON.stringify({type,visitRecorded:visit.status(),worldcupCards:6,
    editionSwitch:true,filter:true,noPageOverflow:true,noJsErrors:true,noChristmasScorePosts:true}));
   console.log(type+' browser: closing isolated test context');
   await ctx.close();
  }
 }finally{
  if(browser)await browser.close();
  child.kill('SIGTERM');
  fs.rmSync(dir,{recursive:true,force:true});
 }
})().catch(err=>{console.error(err);process.exit(1)});
