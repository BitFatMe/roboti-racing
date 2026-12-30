'use strict';
const fs=require('node:fs');
const http=require('node:http');
const os=require('node:os');
const path=require('node:path');
const assert=require('node:assert/strict');
const {spawn}=require('node:child_process');
const {chromium}=require('playwright');
const root=path.join(__dirname,'..');
async function port(){return await new Promise((ok,bad)=>{const s=http.createServer();s.once('error',bad);s.listen(0,'127.0.0.1',()=>{let p=s.address().port;s.close(()=>ok(p))})})}
async function ready(base,child){for(let i=0;i<80;i++){if(child.exitCode!==null)throw Error('server exited');try{if((await fetch(base+'/api/health')).ok)return}catch{}await new Promise(r=>setTimeout(r,140))}throw Error('server startup timeout')}
(async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'roboti-wc-public-live-browser-'));
 const p=await port(),base='http://127.0.0.1:'+p;
 const child=spawn(process.execPath,['--disable-warning=ExperimentalWarning','server.js'],{
  cwd:root,env:{...process.env,PORT:String(p),SCORE_DB_DIR:dir,ANALYTICS_PASSWORD:'wc-global-browser-qa-only',CHAT_BETA_ENABLED:'0'},stdio:'ignore'
 });
 let browser;
 try{
  await ready(base,child);
  browser=await chromium.launch({headless:true,channel:process.env.WC_CHROME_CHANNEL||undefined,args:['--no-sandbox']});
  const ctx=await browser.newContext({viewport:{width:1250,height:910},locale:'en-US',deviceScaleFactor:1});
  const page=await ctx.newPage(),errors=[];
  page.on('pageerror',e=>errors.push(String(e)));
  const user='RealRaceQA';
  console.log('Starting full real World Cup browser race in isolated database');
  await page.goto(base+'/world-cup-family-beta/',{waitUntil:'domcontentloaded'});
  await page.locator('#worldCupLabMenu').waitFor();
  await page.locator('#playerName').fill(user);
  await page.locator('#btnStart').click();
  await page.waitForFunction(()=>window.__robotiDebug?.().mode==='running',null,{timeout:10000});
  console.log('Race started; server issued a ticket');
  await page.waitForFunction(()=>window.__robotiDebug?.().mode==='finished',null,{timeout:115000});
  const debug=await page.evaluate(()=>window.__robotiDebug());
  console.log('Race completed',JSON.stringify({time:debug.elapsed,bumps:debug.bumps,stars:debug.stars}));
  await page.waitForFunction(()=>document.querySelector('#finishRival')?.textContent?.includes('Global result saved'),null,{timeout:20000});
  await page.waitForTimeout(100);
  const fromServer=await(await fetch(base+'/api/world-cup/leaderboard?event=sigulda-preseason-prototype-01')).json();
  assert.equal(fromServer.scores.length,1);
  assert.equal(fromServer.scores[0].name,user);
  assert.ok(Number.isInteger(fromServer.scores[0].timeMs));
  assert.equal(fromServer.scores[0].timeMs,Math.round(debug.elapsed*1000));
  assert.equal((await(await fetch(base+'/api/scores')).json()).scores.length,0);
  assert.equal((await fetch(base+'/api/stats/world-cup')).status,401);
  await page.locator('#btnFinishRecords').click();
  await page.locator('#recordList .record-row').first().waitFor();
  assert.match(await page.locator('#recordList').innerText(),/RealRaceQA/);
  assert.match(await page.locator('#onlineStatus').innerText(),/GLOBAL TOP 50/);
  await page.locator('#btnRecordsBack').click();
  console.log('Same-browser board displays the uploaded finish');
  const other=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,locale:'en-US'});
  const mobile=await other.newPage();
  const mobileErrors=[];mobile.on('pageerror',e=>mobileErrors.push(String(e)));
  await mobile.goto(base+'/world-cup-family-beta/',{waitUntil:'domcontentloaded'});
  await mobile.locator('#worldCupLabMenu').waitFor();
  await mobile.locator('#btnRecords').click();
  await mobile.locator('#recordList .record-row').first().waitFor();
  assert.match(await mobile.locator('#recordList').innerText(),/RealRaceQA/);
  assert.match(await mobile.locator('#recordList').innerText(),new RegExp((fromServer.scores[0].timeMs/1000).toFixed(3).replace('.','\\.')));
  console.log('Fresh separate mobile browser sees the same online global ranking');
  assert.deepEqual(errors,[]);
  assert.deepEqual(mobileErrors,[]);
  await other.close();await ctx.close();
  console.log('PASS: real race, server ticket, finish posting, global board sharing, Christmas isolation');
 }finally{
  if(browser)await browser.close();
  child.kill('SIGTERM');fs.rmSync(dir,{recursive:true,force:true});
 }
})().catch(err=>{console.error(err);process.exit(1)});
