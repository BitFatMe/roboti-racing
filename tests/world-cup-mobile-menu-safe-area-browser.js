'use strict';
/* Menu-only QA on a disposable local server: does not submit public race scores. */
const assert=require('node:assert/strict');
const fs=require('node:fs');
const http=require('node:http');
const os=require('node:os');
const path=require('node:path');
const {spawn}=require('node:child_process');
const {chromium}=require('playwright');
const root=path.join(__dirname,'..');
const shots=path.join(root,'world-cup-mobile-safe-area-qa');
fs.mkdirSync(shots,{recursive:true});
async function freePort(){return await new Promise((ok,bad)=>{
 const s=http.createServer();s.once('error',bad);
 s.listen(0,'127.0.0.1',()=>{const p=s.address().port;s.close(()=>ok(p))});
})}
async function ready(base,child){for(let i=0;i<80;i++){
 if(child.exitCode!==null)throw Error('Local server exited');
 try{if((await fetch(base+'/api/health')).ok)return}catch{}
 await new Promise(r=>setTimeout(r,140));
}throw Error('Server did not start')}
(async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'roboti-mobile-menu-'));
 const port=await freePort(),base='http://127.0.0.1:'+port;
 const child=spawn(process.execPath,['--disable-warning=ExperimentalWarning','server.js'],{
  cwd:root,env:{...process.env,PORT:String(port),SCORE_DB_DIR:dir,CHAT_BETA_ENABLED:'0'},
  stdio:'ignore'});
 let browser;
 try{
  await ready(base,child);
  browser=await chromium.launch({headless:true,channel:process.env.WC_CHROME_CHANNEL||undefined,args:['--no-sandbox']});
  const devices=[
   ['android-360x760',360,760,true],
   ['android-short-360x640',360,640,true],
   ['iphone-390x780',390,780,true],
   ['tiny-320x568',320,568,true],
   ['desktop-1120x850',1120,850,false]
  ];
  for(const [name,width,height,mobile] of devices){
   const ctx=await browser.newContext({viewport:{width,height},isMobile:mobile,hasTouch:mobile,locale:'en-US',deviceScaleFactor:1});
   const page=await ctx.newPage(),errors=[];
   page.on('pageerror',err=>errors.push(String(err)));
   await page.goto(base+'/world-cup-family-beta/',{waitUntil:'domcontentloaded'});
   await page.locator('#worldCupLabMenu').waitFor();
   await page.locator('#playerName').fill('Ivy');
   await page.locator('#btnHallOfFame').waitFor();
   const geometry=await page.evaluate(()=>{
    const menu=document.querySelector('#menu');
    const start=document.querySelector('#btnStart');
    const bottom=document.querySelector('#menu .finePrint');
    const graphics=document.querySelector('#btnGraphics');
    const hall=document.querySelector('#btnHallOfFame');
    const rect=node=>{const r=node.getBoundingClientRect();return {top:r.top,bottom:r.bottom,width:r.width,height:r.height}};
    return {
     viewport:{width:innerWidth,height:innerHeight},
     menu:{clientHeight:menu.clientHeight,scrollHeight:menu.scrollHeight,scrollTop:menu.scrollTop,
      paddingBottom:parseFloat(getComputedStyle(menu).paddingBottom),
      overflowY:getComputedStyle(menu).overflowY,rect:rect(menu)},
     start:rect(start),hall:rect(hall),graphics:rect(graphics),bottom:rect(bottom),
     gameWidth:document.querySelector('#game').scrollWidth,
     bodyWidth:document.body.scrollWidth
    };
   });
   assert.ok(geometry.menu.clientHeight>=height-4, name+' wrong viewport: '+JSON.stringify(geometry));
   assert.ok(geometry.gameWidth<=width+3,name+' game horizontal overflow');
   assert.ok(geometry.bodyWidth<=width+3,name+' body horizontal overflow');
   assert.ok(geometry.start.bottom<=height-12,name+' START RACE should be visible without scrolling');
   if(mobile){
    assert.equal(geometry.menu.overflowY,'auto',name+' must scroll itself');
    assert.ok(geometry.menu.paddingBottom>=40,name+' bottom safe area');
   }
   await page.screenshot({path:path.join(shots,name+'-initial.png')});
   // Simulate user scrolling beyond the bottom in the phone: the final
   // control must be FULLY exposed, not under Android's system navigation.
   await page.evaluate(()=>{const menu=document.querySelector('#menu');menu.scrollTop=menu.scrollHeight});
   await page.waitForTimeout(100);
   const after=await page.evaluate(()=>{
    const menu=document.querySelector('#menu'),bot=document.querySelector('#menu .finePrint').getBoundingClientRect(),
      graphics=document.querySelector('#btnGraphics').getBoundingClientRect();
    return {clientHeight:menu.clientHeight,scrollHeight:menu.scrollHeight,scrollTop:menu.scrollTop,
      bottom:bot.bottom,graphicsBottom:graphics.bottom,visibleBottom:menu.getBoundingClientRect().bottom};
   });
   assert.ok(after.bottom <= after.visibleBottom-16,
    name+' last menu line hidden behind phone system bar: '+JSON.stringify(after));
   assert.ok(after.graphicsBottom <= after.visibleBottom-25,
    name+' graphics button hidden under navigation bar: '+JSON.stringify(after));
   await page.screenshot({path:path.join(shots,name+'-bottom.png')});
   await page.locator('#btnGraphics').click();
   assert.match(await page.locator('#btnGraphics').innerText(),/Graphics:|Grafika:/);
   await page.locator('#btnHallOfFame').click();
   await page.waitForURL(/history\.html/);
   assert.ok(await page.locator('#eventGrid button').count()>=2);
   assert.deepEqual(errors,[],name+' runtime errors');
   await ctx.close();
   console.log('PASS',name,'menu overflow',geometry.menu.scrollHeight-geometry.menu.clientHeight,
    'start bottom',geometry.start.bottom,'footer after scroll',after.bottom,'viewport',after.visibleBottom);
  }
  // Existing isolated game/PWA scope and Christmas records must never be touched.
  const [scores,history]=await Promise.all([
   fetch(base+'/api/scores'),fetch(base+'/api/world-cup/history')
  ]);
  assert.equal(scores.status,200);assert.deepEqual((await scores.json()).scores,[]);
  assert.equal(history.status,200);
  console.log('PASS: responsive phone layout + accessible bottom controls + Hall links + score isolation');
 }finally{
  if(browser)await browser.close();
  child.kill('SIGTERM');fs.rmSync(dir,{recursive:true,force:true});
 }
})().catch(err=>{console.error(err);process.exit(1)});
