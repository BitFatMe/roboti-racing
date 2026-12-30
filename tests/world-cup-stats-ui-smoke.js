'use strict';
const fs=require('node:fs'),path=require('node:path'),http=require('node:http');
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const root=path.join(__dirname,'..');
const markup=fs.readFileSync(path.join(root,'admin_stats.html'),'utf8');
const frames=[];
let server;
function reply(res,data,type='application/json'){const b=typeof data==='string'?data:JSON.stringify(data);res.writeHead(200,{'Content-Type':type+'; charset=utf-8'});res.end(b)}
async function launch(){
 server=http.createServer((req,res)=>{
  const p=new URL(req.url,'http://local').pathname;
  if(p==='/stats')return reply(res,markup,'text/html');
  if(p==='/api/stats/world-cup/events')return reply(res,{events:[{id:'sigulda-preseason-prototype-01',country:'Latvia',track:'Sigulda',label:'Sigulda · Family Beta V0.6'}]});
  if(p==='/api/stats/world-cup')return reply(res,{event:{track:'Sigulda',discipline:"Men's Doubles",status:'family-beta',trackVersion:'sigulda-v05'},counts:{visits:2,sessions:2,starts:2,finishes:1,players:1,bestMs:20321},days:[{day:'2026-12-30',visits:2,sessions:2,starts:2,finishes:1}],devices:[{platform:'iphone',visits:2,starts:2,finishes:1}],surfaces:[{surface:'web',visits:2,starts:2,finishes:1}],board:[{name:'IvyTest',timeMs:20321,finishedRuns:1}],globalBoard:[{name:'IvyTest',timeMs:20321,finishedRuns:1}],countryDays:[{day:'2026-12-30',country:'LV',visits:2,sessions:2,starts:2,finishes:1}],latest:[{name:'IvyTest',surface:'web',platform:'iphone',timeMs:20321,personalBestMs:20321,finishedRuns:1,createdAt:'2026-12-30T12:00:00Z'}],updatedAt:'2026-12-30T12:00:00Z'});
  if(p==='/api/stats/world-cup/runs')return reply(res,{offset:0,total:1,sort:'recent',runs:[{name:'IvyTest',surface:'web',platform:'iphone',timeMs:20321,personalBestMs:20321,finishedRuns:1,score:12345,stars:5,gifts:2,bumps:0,createdAt:'2026-12-30T12:00:00Z'}]});
  if(p==='/api/stats/runs')return reply(res,{runs:[],total:0,offset:0,sort:'recent'});
  if(p==='/api/stats/presence')return reply(res,{game:{online:0,players:[]},chat:{available:false,online:0,guests:[]}});
  if(p==='/api/stats')return reply(res,{days:[],board:[],countryDays:[],installDays:[],surfaceDays:[],platformDays:[]});
  return reply(res,{error:'unknown'});
 });
 await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
 return 'http://127.0.0.1:'+server.address().port;
}
(async()=>{
 const base=await launch(),browser=await chromium.launch({headless:true,channel:process.env.WC_CHROME_CHANNEL||undefined,args:['--no-sandbox']});
 try{
  for(const [name,viewport,mobile] of [['desktop',{width:1380,height:940},false],['phone',{width:390,height:844},true]]){
   const ctx=await browser.newContext({viewport,isMobile:mobile,hasTouch:mobile}),page=await ctx.newPage(),errors=[];
   page.setDefaultTimeout(5000);page.on('pageerror',e=>errors.push(String(e)));
   console.log('Checking '+name+' dashboard');
   await page.goto(base+'/stats?edition=worldcup',{waitUntil:'domcontentloaded',timeout:15000});
   await page.waitForFunction(()=>document.querySelector('#wcStatus')?.textContent?.startsWith('Updated'),null,{timeout:10000});
   assert.equal(await page.locator('#editionWorldCup').getAttribute('aria-selected'),'true');
   assert.equal(await page.locator('#wcCards .card').count(),6);
   assert.equal(await page.locator('#wcLatestRows tr').count(),1);
   assert.match(await page.locator('#wcCountryRows').innerText(),/Latvia/);
   assert.match(await page.locator('#wcGlobalRows').innerText(),/IvyTest/);
   const widths=await page.evaluate(()=>({body:document.body.scrollWidth,client:document.documentElement.clientWidth}));
   assert.ok(widths.body<=widths.client+4,'Page overflow '+JSON.stringify(widths));
   frames.push({name,goal:'World Cup Tab',widths});
   console.log('World Cup '+name+' loaded, screenshot');
   await page.screenshot({path:path.join(root,'wc-'+name+'-private-stats.png'),fullPage:true,timeout:12000});
   await page.locator('#editionChristmas').click({timeout:5000});
   assert.ok(await page.locator('#christmasDashboard').isVisible());
   await page.locator('#editionWorldCup').click({timeout:5000});
   assert.ok(await page.locator('#worldCupDashboard').isVisible());
   assert.deepEqual(errors,[],'JS errors in '+name);
   console.log('PASS '+name+' edition switch');
   await ctx.close();
  }
 }finally{await browser.close();await new Promise(r=>server.close(r))}
 console.log('DONE '+JSON.stringify(frames));
})().catch(err=>{console.error(err);process.exit(1)});
