'use strict';
const fs=require('node:fs');
const http=require('node:http');
const os=require('node:os');
const path=require('node:path');
const assert=require('node:assert/strict');
const {spawn}=require('node:child_process');
const {chromium}=require('playwright');
const root=path.join(__dirname,'..');
const images=path.join(root,'world-cup-install-screenshots');fs.mkdirSync(images,{recursive:true});
async function port(){return await new Promise((ok,bad)=>{const s=http.createServer();s.once('error',bad);s.listen(0,'127.0.0.1',()=>{let p=s.address().port;s.close(()=>ok(p))})})}
async function ready(base,child){for(let i=0;i<80;i++){if(child.exitCode!==null)throw Error('Server exited');try{if((await fetch(base+'/api/health')).ok)return}catch{}await new Promise(r=>setTimeout(r,140))}throw Error('Server startup timeout')}
(async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'roboti-worldcup-install-browser-'));
 const p=await port(),base='http://127.0.0.1:'+p,scope='/world-cup-family-beta/';
 const child=spawn(process.execPath,['--disable-warning=ExperimentalWarning','server.js'],{
  cwd:root,env:{...process.env,PORT:String(p),SCORE_DB_DIR:dir,ANALYTICS_PASSWORD:'qa-worldcup-install-only',CHAT_BETA_ENABLED:'0'},stdio:'ignore'
 });
 let browser;
 try{
  await ready(base,child);
  browser=await chromium.launch({headless:true,channel:process.env.WC_CHROME_CHANNEL||undefined,args:['--no-sandbox']});
  for(const [device,viewport,mobile,ua] of [
   ['desktop',{width:1280,height:900},false,'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/133.0.0.0 Safari/537.36'],
   ['iphone',{width:390,height:844},true,'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1'],
   ['android',{width:412,height:915},true,'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/133.0.0.0 Mobile Safari/537.36']
  ]){
   console.log('BEGIN '+device);
   const ctx=await browser.newContext({viewport,isMobile:mobile,hasTouch:mobile,locale:'en-US',userAgent:ua,deviceScaleFactor:1});
   const page=await ctx.newPage(),errors=[];
   page.setDefaultTimeout(7500);
   page.on('pageerror',err=>errors.push(err.message));
   await page.goto(base+scope,{waitUntil:'domcontentloaded',timeout:30000});
   await page.locator('#worldCupLabMenu').waitFor();
   const btn=page.locator('#btnInstallRacing');
   assert.ok(await btn.isVisible(),device+' install button visible');
   assert.match(await btn.innerText(),/INSTALL WORLD CUP/);
   assert.match(await page.locator('#menu .menuSub').innerText(),/PUBLIC PREVIEW/);
   const rect=await btn.boundingBox();
   assert.ok(rect&&rect.y>=0&&rect.y+rect.height<viewport.height+5,device+' install button inside viewport '+JSON.stringify(rect));
   await page.screenshot({path:path.join(images,device+'-world-cup-menu.png')});
   console.log(device+' install button on screen; opening instructions');
   await btn.click();
   assert.ok(await page.locator('#wcInstallHelp').isVisible());
   if(device==='iphone')assert.match(await page.locator('#wcInstallSteps').innerText(),/iPhone/);
   if(device==='android')assert.match(await page.locator('#wcInstallSteps').innerText(),/Android/);
   await page.screenshot({path:path.join(images,device+'-world-cup-install-help.png')});
   await page.locator('#wcInstallClose').click();
   assert.equal(await page.locator('#wcInstallHelp').isVisible(),false);
   await page.locator('#wcLv').click();
   assert.match(await btn.innerText(),/INSTALĒT/);
   await btn.click();
   assert.match(await page.locator('#wcInstallTitle').innerText(),/Instalēt/);
   if(device==='iphone')assert.match(await page.locator('#wcInstallSteps').innerText(),/Pievienot sākuma ekrānam/);
   await page.locator('#wcInstallClose').click();
   await page.locator('#wcEn').click();
   await page.waitForFunction(()=>navigator.serviceWorker?.ready?.then(r=>r.active?.state==='activated'),null,{timeout:15000});
   const scopeInfo=await page.evaluate(async()=>{
    const reg=await navigator.serviceWorker.ready;
    const regs=await navigator.serviceWorker.getRegistrations();
    return {scope:reg.scope,regScopes:regs.map(x=>new URL(x.scope).pathname),
     cacheKeys:(await caches.keys()).filter(x=>x.startsWith('roboti-worldcup-app-')),
     cachedRoot:!!(await caches.match('/world-cup-family-beta/'))};
   });
   assert.equal(new URL(scopeInfo.scope).pathname,scope);
   assert.deepEqual(scopeInfo.regScopes,[scope]);
   assert.ok(scopeInfo.cacheKeys.length>=1);
   assert.ok(scopeInfo.cachedRoot,'World Cup HTML cached for offline use');
   console.log(device+' SW active and cached:',JSON.stringify(scopeInfo));
   if(device!=='desktop'){
    await ctx.setOffline(true);
    await page.goto(base+scope,{waitUntil:'domcontentloaded',timeout:18000});
    assert.ok(await page.locator('#btnStart').isVisible(),device+' offline game loads');
    await page.locator('#playerName').fill('OfflineQA');
    await page.locator('#btnStart').click();
    await page.waitForFunction(()=>window.__robotiDebug?.().mode==='running',null,{timeout:8500});
    await ctx.setOffline(false);
    console.log(device+' offline race started');
   }else{
    await page.locator('#playerName').fill('InstallerQA');
    await page.locator('#btnStart').click();
    await page.waitForFunction(()=>window.__robotiDebug?.().mode==='running',null,{timeout:8500});
   }
   assert.deepEqual(errors,[],device+' JavaScript errors');
   await ctx.close();
   console.log('PASS '+device);
  }
  console.log('WORLD CUP INSTALL BROWSER QA PASSED');
 }finally{
  if(browser)await browser.close();
  child.kill('SIGTERM');fs.rmSync(dir,{recursive:true,force:true});
 }
})().catch(err=>{console.error(err);process.exit(1)});
