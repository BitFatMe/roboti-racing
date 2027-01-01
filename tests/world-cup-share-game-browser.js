'use strict';
// Browser UX test uses fake share/clipboard APIs and disposable local server only.
// Never posts race scores to production or opens a genuine share sheet.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const http=require('node:http');
const os=require('node:os');
const path=require('node:path');
const {spawn}=require('node:child_process');
const {chromium}=require('playwright');
const root=path.join(__dirname,'..'),shots=path.join(root,'world-cup-share-game-qa');
fs.mkdirSync(shots,{recursive:true});
async function freePort(){return await new Promise((ok,bad)=>{
 const server=http.createServer();server.once('error',bad);
 server.listen(0,'127.0.0.1',()=>{const p=server.address().port;server.close(()=>ok(p))});
})}
async function ready(base,child){for(let i=0;i<80;i++){
 if(child.exitCode!==null)throw Error('Local server exited');
 try{if((await fetch(base+'/api/health')).ok)return}catch{}
 await new Promise(r=>setTimeout(r,150));
}throw Error('Server startup failed')}
async function run(){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'roboti-share-game-test-'));
 const port=await freePort(),base='http://127.0.0.1:'+port,shareURL=base+'/world-cup/';
 const child=spawn(process.execPath,['--disable-warning=ExperimentalWarning','server.js'],{
  cwd:root,env:{...process.env,PORT:String(port),SCORE_DB_DIR:dir,CHAT_BETA_ENABLED:'0'},
  stdio:'ignore'});
 let browser;
 try{
  await ready(base,child);
  browser=await chromium.launch({headless:true,channel:process.env.WC_CHROME_CHANNEL||undefined,args:['--no-sandbox']});
  const devices=[
   ['android-360x760-native',360,760,true,'native'],
   ['iphone-390x780-native',390,780,true,'native'],
   ['tiny-320x568-copy',320,568,true,'copy'],
   ['desktop-1120x850-copy',1120,850,false,'copy'],
   ['android-canceled',360,760,true,'abort'],
   ['android-native-error',360,760,true,'error']
  ];
  for(const [name,width,height,mobile,shareMode] of devices){
   const ctx=await browser.newContext({viewport:{width,height},isMobile:mobile,hasTouch:mobile,locale:'en-US',deviceScaleFactor:1});
   await ctx.addInitScript(mode=>{
    window.__shareAttempts=[];window.__copiedLinks=[];
    Object.defineProperty(navigator,'share',{configurable:true,value:
     mode==='native'?async data=>{window.__shareAttempts.push(data);return undefined}:
     mode==='abort'?async data=>{window.__shareAttempts.push(data);throw {name:'AbortError'}}:
     mode==='error'?async data=>{window.__shareAttempts.push(data);throw {name:'NotAllowedError'}}:
     undefined
    });
    Object.defineProperty(navigator,'clipboard',{configurable:true,value:{
     writeText:async url=>{window.__copiedLinks.push(url)}
    }});
   },shareMode);
   const page=await ctx.newPage(),errors=[];
   page.on('pageerror',err=>errors.push(String(err)));
   await page.goto(base+'/world-cup-family-beta/',{waitUntil:'domcontentloaded'});
   await page.locator('#btnShareRacing').waitFor();
   const install=page.locator('#btnInstallRacing'),share=page.locator('#btnShareRacing');
   assert.ok(await install.isVisible(),name+' install button remains visible');
   assert.ok(await share.isVisible(),name+' share button appears');
   assert.match(await share.innerText(),/SHARE GAME/);
   await page.screenshot({path:path.join(shots,name+'-en.png')});
   const geometry=await page.evaluate(()=>{
    const game=document.getElementById('game'),menu=document.getElementById('menu');
    const share=document.getElementById('btnShareRacing').getBoundingClientRect();
    const install=document.getElementById('btnInstallRacing').getBoundingClientRect();
    return {share:{x:share.x,y:share.y,w:share.width,h:share.height},
     install:{x:install.x,y:install.y,w:install.width,h:install.height},
     gameWidth:game.scrollWidth,menuHeight:menu.clientHeight,scrollHeight:menu.scrollHeight,
     paddingBottom:parseFloat(getComputedStyle(menu).paddingBottom)};
   });
   assert.ok(Math.abs(geometry.share.y-geometry.install.y)<=2,
    name+' Share/Install should share one row, not increase menu height');
   assert.ok(Math.abs(geometry.share.h-geometry.install.h)<=2,name+' buttons should be equal height');
   assert.ok(geometry.gameWidth<=width+3,name+' horizontal overflow');
   if(mobile)assert.ok(geometry.paddingBottom>=40,name+' safe-area clearance preserved');
   // Both controls remain touch accessible after scrolling to the bottom.
   await page.evaluate(()=>{const menu=document.getElementById('menu');menu.scrollTop=menu.scrollHeight});
   await page.waitForTimeout(100);
   const after=await share.boundingBox();
   assert.ok(after&&after.y>=0&&after.y+after.height<=height-15,
    name+' Share button inaccessible beneath phone system bar '+JSON.stringify(after));
   await share.click();
   const result=await page.evaluate(()=>({
    attempts:window.__shareAttempts,copies:window.__copiedLinks,
    status:document.getElementById('wcShareStatus').textContent,
    hidden:document.getElementById('wcShareStatus').hidden}));
   if(shareMode==='native'){
    assert.equal(result.attempts.length,1);
    assert.deepEqual(result.copies,[]);
    const details=result.attempts[0];
    assert.equal(details.url,shareURL);
    assert.match(details.title,/World Cup Challenge/);
    assert.match(details.text,/ROBOTI RACING/);
    assert.match(result.status,/Ready to share/);
   }else if(shareMode==='copy'){
    assert.equal(result.attempts.length,0);
    assert.deepEqual(result.copies,[shareURL]);
    assert.match(result.status,/link copied/);
   }else if(shareMode==='abort'){
    assert.equal(result.attempts.length,1);
    assert.deepEqual(result.copies,[]);
    assert.ok(result.hidden,'Canceled share must not copy or claim success');
   }else{
    assert.equal(result.attempts.length,1);
    assert.deepEqual(result.copies,[shareURL]);
    assert.match(result.status,/link copied/);
   }
   await page.locator('#wcLv').click();
   assert.match(await share.innerText(),/DALĪTIES/);
   assert.match(await install.innerText(),/INSTALĒT/);
   if(shareMode==='native'){
    await share.click();
    const latvian=await page.evaluate(()=>window.__shareAttempts.at(-1));
    assert.equal(latvian.url,shareURL);
    assert.match(latvian.text,/Sacensīsimies/);
   }
   await page.screenshot({path:path.join(shots,name+'-lv.png')});
   assert.deepEqual(errors,[],name+' runtime errors');
   await ctx.close();
   console.log('PASS',name,'native/fallback',shareMode,
    'same-row '+geometry.share.y.toFixed(1), 'bottom-safe '+geometry.paddingBottom);
  }
  // Installed World Cup app: install action hides itself and Share grows to
  // full row width. No need to open a second browser tab or expose session data.
  {
   const ctx=await browser.newContext({viewport:{width:360,height:720},isMobile:true,
    hasTouch:true,locale:'en-US',deviceScaleFactor:1});
   await ctx.addInitScript(()=>{
    Object.defineProperty(navigator,'standalone',{configurable:true,value:true});
    window.__copiedLinks=[];
    Object.defineProperty(navigator,'share',{configurable:true,value:undefined});
    Object.defineProperty(navigator,'clipboard',{configurable:true,value:{
     writeText:async url=>window.__copiedLinks.push(url)
    }});
   });
   const page=await ctx.newPage();
   await page.goto(base+'/world-cup-family-beta/',{waitUntil:'domcontentloaded'});
   await page.locator('#btnShareRacing').waitFor();
   assert.equal(await page.locator('#btnInstallRacing').isVisible(),false);
   const button=await page.locator('#btnShareRacing').boundingBox();
   assert.ok(button&&button.width>=280,'Share button must fill row when already installed');
   await page.locator('#btnShareRacing').click();
   assert.deepEqual(await page.evaluate(()=>window.__copiedLinks),[shareURL]);
   await ctx.close();
   console.log('PASS installed-PWA style: install hides, Share Game expands and copies public URL');
  }
  // Existing Christmas public scoreboard stays empty in disposable QA DB.
  const [scores,worldCup]=await Promise.all([
   fetch(base+'/api/scores'),fetch(base+'/api/world-cup/leaderboard')
  ]);
  assert.equal(scores.status,200);assert.deepEqual((await scores.json()).scores,[]);
  assert.equal(worldCup.status,200);
  console.log('PASS: native share, EN/LV, fallback copy, canceled share, Android safe-area, Christmas score isolation');
 }finally{
  if(browser)await browser.close();
  child.kill('SIGTERM');fs.rmSync(dir,{recursive:true,force:true});
 }
}
run().catch(e=>{console.error(e);process.exit(1)});
