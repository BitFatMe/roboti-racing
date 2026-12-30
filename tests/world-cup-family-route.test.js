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
const root=path.join(__dirname,'..');
function freePort(){return new Promise((ok,bad)=>{const s=http.createServer();s.once('error',bad);s.listen(0,'127.0.0.1',()=>{let p=s.address().port;s.close(()=>ok(p))})})}
async function ready(base,child){for(let i=0;i<80;i++){if(child.exitCode!==null)throw Error('server terminated');try{if((await fetch(base+'/api/health')).ok)return}catch{}await new Promise(r=>setTimeout(r,140))}throw Error('server startup timeout')}
test('World Cup gameplay retains local racing line telemetry and no Christmas score uploads after install changes',()=>{
 const html=fs.readFileSync(path.join(root,'public/world-cup-family-beta/index.html'));
 assert.equal(crypto.createHash('sha256').update(html).digest('hex'),'5e6c51fc3a57bc40cc458838414ea002541d7ac074dbf87ad9a555e685fd4a68');
 const s=html.toString('utf8');
 for(const [i,m] of [...s.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/gi)].entries())new vm.Script(m[1],{filename:'beta-inline-'+i});
 assert.match(s,/__robotiTelemetryInfo/);
 assert.match(s,/function trackGameEvent\(event,extra=\{\}\)\{sendWorldCupBetaEvent\(event,extra\);return;/);
 assert.match(s,/function sendLivePresence\(override=''\)\{return;/);
 assert.doesNotMatch(s,/fetch\(['"]\/api\/scores/);
 assert.match(s,/navigator\.serviceWorker\.register\('\/world-cup-family-beta\/sw\.js'/);
});
test('unlisted beta route responds with secure static HTML and Christmas APIs continue to work',async t=>{
 const dbdir=fs.mkdtempSync(path.join(os.tmpdir(),'roboti-family-beta-'));
 const port=await freePort(),base='http://127.0.0.1:'+port;
 const child=spawn(process.execPath,['--disable-warning=ExperimentalWarning','server.js'],{
  cwd:root,env:{...process.env,PORT:String(port),SCORE_DB_DIR:dbdir,ANALYTICS_PASSWORD:'test-only-password'},stdio:'ignore'
 });
 t.after(()=>{child.kill('SIGTERM');fs.rmSync(dbdir,{recursive:true,force:true})});
 await ready(base,child);
 const b=await fetch(base+'/world-cup-family-beta/');
 assert.equal(b.status,200);
 assert.match(b.headers.get('x-robots-tag'),/noindex/);
 assert.match(b.headers.get('content-security-policy'),/connect-src 'self'/);
 assert.match(b.headers.get('cache-control'),/no-store/);
 const bytes=Buffer.from(await b.arrayBuffer());
 assert.equal(crypto.createHash('sha256').update(bytes).digest('hex'),'5e6c51fc3a57bc40cc458838414ea002541d7ac074dbf87ad9a555e685fd4a68');
 const christmas=await fetch(base+'/');
 assert.equal(christmas.status,200);
 assert.match(await christmas.text(),/ZIEMASSVĒTKU IZAICINĀJUMS/);
 const app=await fetch(base+'/app/');assert.equal(app.status,200);
 const scores=await fetch(base+'/api/scores');assert.equal(scores.status,200);
 assert.deepEqual((await scores.json()).scores,[]);
 assert.equal((await fetch(base+'/stats')).status,401);
 assert.equal((await fetch(base+'/api/stats/runs')).status,401);
 assert.equal((await fetch(base+'/api/world-cup/scores')).status,404);
 assert.equal((await fetch(base+'/world-cup-family-beta/')).status,200);
});
