'use strict';
const fs=require('node:fs');
const http=require('node:http');
const path=require('node:path');
const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const root=path.join(__dirname,'..');
const out=path.join(root,'world-cup-browser-screenshots');
fs.mkdirSync(out,{recursive:true});
const html=fs.readFileSync(path.join(root,'public','world-cup','index.html'));
const server=http.createServer((req,res)=>{
 if(req.url==='/'||req.url.startsWith('/world-cup')){
  res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'});
  return res.end(html);
 }
 res.writeHead(404);res.end('Not found');
});
(async()=>{
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const origin='http://127.0.0.1:'+server.address().port;
 const browser=await chromium.launch({headless:true,channel:process.env.WC_CHROME_CHANNEL||undefined,args:['--no-sandbox']});
 try{
  for(const [name,viewport,mobile] of [['desktop',{width:1280,height:900},false],['phone',{width:390,height:844},true]]){
   const context=await browser.newContext({viewport,isMobile:mobile,hasTouch:mobile,locale:'en-US',deviceScaleFactor:1});
   const page=await context.newPage();
   const errors=[],unwanted=[];
   page.on('pageerror',err=>errors.push(err.message));
   page.on('request',req=>{
    if(req.url().includes('/api/scores')||req.url().includes('/api/telemetry')||req.url().includes('/api/presence'))unwanted.push(req.url());
   });
   await page.goto(origin+'/world-cup/',{waitUntil:'domcontentloaded'});
   await page.locator('#worldCupLabMenu .wcVenue').waitFor();
   const initial=await page.evaluate(()=>({
    active:window.__robotiDebug?.().activeTrack,
    eventId:window.__robotiDebug?.().eventId,
    noSelector:!document.querySelector('#wcTrackSelector'),
    title:document.querySelector('#menu .menuSub').textContent,
    pageWidth:document.documentElement.scrollWidth,
    viewportWidth:innerWidth
   }));
   assert.equal(initial.active,'sigulda');assert.equal(initial.noSelector,true);
   assert.equal(initial.eventId,'sigulda-preseason-prototype-01');
   assert.ok(initial.title.includes('WORLD CUP CHALLENGE'));
   assert.ok(initial.pageWidth<=initial.viewportWidth+3,JSON.stringify(initial));
   await page.screenshot({path:path.join(out,name+'-menu.png')});
   await page.locator('#wcLv').click();
   assert.match(await page.locator('#btnStart').innerText(),/SĀKT BRAUCIENU/);
   await page.locator('#wcEn').click();
   assert.match(await page.locator('#btnStart').innerText(),/START RACE/);
   await page.locator('#playerName').fill('WorldCupQA');
   await page.locator('#btnStart').click();
   await page.waitForFunction(()=>window.__robotiDebug?.().mode==='running',null,{timeout:7500});
   const p1=await page.evaluate(()=>window.__robotiDebug().progress);
   await page.keyboard.down('ArrowLeft');
   await page.waitForTimeout(550);
   await page.keyboard.up('ArrowLeft');
   const p2=await page.evaluate(()=>window.__robotiDebug().progress);
   assert.ok(p2>p1,'Progress should advance: '+p1+' -> '+p2);
   await page.screenshot({path:path.join(out,name+'-racing.png')});
   await page.locator('#btnPause').click();
   assert.equal(await page.evaluate(()=>window.__robotiDebug().mode),'paused');
   assert.deepEqual(errors,[]);
   assert.deepEqual(unwanted,[]);
   console.log(JSON.stringify({device:name,title:initial.title,eventId:initial.eventId,activeTrack:initial.active,mode:'paused',progressStart:Math.round(p1),progressSteering:Math.round(p2),noJsErrors:true,noScoreSubmissions:true}));
   await context.close();
  }
 }finally{await browser.close();await new Promise(r=>server.close(r))}
})().catch(err=>{console.error(err);process.exit(1)});
