'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const http=require('node:http');
const os=require('node:os');
const path=require('node:path');
const vm=require('node:vm');
const crypto=require('node:crypto');
const {spawn}=require('node:child_process');
const root=path.join(__dirname,'..','world-cup-beta');
const html=fs.readFileSync(path.join(root,'index.html'),'utf8');
test('the hosted game is byte-for-byte identical to approved offline V0.6',()=>{
  const digest=crypto.createHash('sha256').update(Buffer.from(html,'utf8')).digest('hex');
  assert.equal(digest,'6f104c871661d4e5d365fce565059e01af2008686df3f24447e0f182b4561583');
  assert.match(html,/World Cup Challenge \| Sigulda V0.6 Race Telemetry/);
  assert.match(html,/__robotiTelemetryInfo/);
  assert.match(html,/function trackGameEvent\(event,extra=\{\}\)\{return;/);
  assert.match(html,/function sendLivePresence\(override=''\)\{return;/);
  assert.doesNotMatch(html,/fetch\(['"]\/api\/scores/);
  for(const [i,s] of [...html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/gi)].entries()){
    new vm.Script(s[1],{filename:'inline-script-'+i});
  }
});
function freePort(){return new Promise((ok,bad)=>{const s=http.createServer();s.once('error',bad);s.listen(0,'127.0.0.1',()=>{const p=s.address().port;s.close(()=>ok(p))})})}
test('static-only beta server protects Christmas score and stats APIs and prevents clients uploading data',async t=>{
  const port=await freePort();
  const child=spawn(process.execPath,['server.js'],{cwd:root,env:{...process.env,PORT:String(port)},stdio:'ignore'});
  t.after(()=>child.kill('SIGTERM'));
  const base='http://127.0.0.1:'+port;
  let ready=false;
  for(let i=0;i<60;i++){
    try{if((await fetch(base+'/health')).ok){ready=true;break;}}catch{}
    await new Promise(r=>setTimeout(r,80));
  }
  assert.ok(ready,'beta server starts');
  const r=await fetch(base+'/');
  assert.equal(r.status,200);
  assert.match(r.headers.get('content-type'),/text\/html/);
  assert.match(r.headers.get('x-robots-tag'),/noindex/);
  assert.match(r.headers.get('content-security-policy'),/connect-src 'none'/);
  assert.match(r.headers.get('cache-control'),/no-store/);
  const served=Buffer.from(await r.arrayBuffer());
  assert.equal(crypto.createHash('sha256').update(served).digest('hex'),
    '6f104c871661d4e5d365fce565059e01af2008686df3f24447e0f182b4561583');
  const favicon=await fetch(base+'/favicon.png');
  assert.equal(favicon.status,200);
  assert.equal(favicon.headers.get('content-type'),'image/png');
  assert.equal((await fetch(base+'/api/scores')).status,404);
  assert.equal((await fetch(base+'/api/stats')).status,404);
  assert.equal((await fetch(base+'/api/presence',{method:'POST'})).status,405);
  assert.equal((await fetch(base+'/api/telemetry',{method:'POST'})).status,405);
  assert.equal((await fetch(base+'/api/scores',{method:'POST'})).status,405);
  const h=await (await fetch(base+'/health')).json();
  assert.equal(h.ok,true);
  assert.equal(h.scores,'browser-local-only');
});
