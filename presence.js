'use strict';
// Ephemeral nickname presence for the private ROBOTI RACING dashboard.
// No database writes, IPs, cookies, account identifiers or public player list.
const ACTIVE_WINDOW_MS=90000;
const MAX_SESSIONS=2000;
const sessions=new Map();
const TIMEOUT_MS=3000;
const CHAT_HOST='roboti-paddock-v3.up.railway.app';
const sessionRe=/^[A-Za-z0-9_-]{18,72}$/;
function reply(res,code,body){
 res.writeHead(code,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});
 res.end(JSON.stringify(body));
}
function nickname(value){
 if(typeof value!=='string')return 'Anonymous';
 const name=value.normalize('NFC').trim().replace(/\s+/gu,' ').slice(0,16);
 return !name||/[<>\u0000-\u001f\u007f]/u.test(name)?'Anonymous':name;
}
function platformFromAgent(agent){
 const ua=typeof agent==='string'?agent.slice(0,400):'';
 if(/\biPhone\b/i.test(ua))return 'iphone';
 if(/\biPad\b/i.test(ua))return 'ipad';
 if(/\bAndroid\b/i.test(ua))return 'android';
 if(/\bWindows\b/i.test(ua))return 'windows';
 if(/\bMacintosh\b|\bMac OS X\b/i.test(ua))return 'mac';
 if(/\bLinux\b/i.test(ua))return 'linux';
 return ua?'other':'unknown';
}
function sameOrigin(req){
 const origin=req.headers.origin;
 if(!origin)return true;
 try{
  const u=new URL(String(origin));
  return (u.protocol==='https:'||u.protocol==='http:')&&u.host===req.headers.host;
 }catch{return false}
}
function isOfficialApp(req){
 try{
  const ref=new URL(req.headers.referer||'');
  return ref.host===req.headers.host&&(ref.pathname==='/app'||ref.pathname.startsWith('/app/'));
 }catch{return false}
}
function prune(){
 const now=Date.now();
 for(const [id,p] of sessions){if(now-p.lastSeen>ACTIVE_WINDOW_MS)sessions.delete(id)}
}
async function chatSnapshot(){
 const fallback={available:false,online:0,guests:[],windowSeconds:120};
 const secret=process.env.RR_LIVE_PRESENCE_KEY||'';
 const link=process.env.CHAT_BETA_URL||'';
 if(secret.length<32||process.env.CHAT_BETA_ENABLED!=='1')return fallback;
 try{
  const url=new URL(link);
  if(url.protocol!=='https:'||url.host!==CHAT_HOST)return fallback;
  const response=await fetch(url.origin+'/api/internal/presence',{
   method:'GET',headers:{'X-RR-Presence-Key':secret,'Accept':'application/json'},
   cache:'no-store',redirect:'error',signal:AbortSignal.timeout(TIMEOUT_MS)
  });
  if(!response.ok)return fallback;
  const data=await response.json();
  if(!data||!Array.isArray(data.guests))return fallback;
  const guests=data.guests.slice(0,100).map(g=>({
   name:nickname(g.name),tag:typeof g.tag==='string'?g.tag.slice(0,8):'',
   role:g.role==='athlete'?'athlete':'guest',
   lastSeen:Number.isFinite(g.lastSeen)?g.lastSeen:0
  }));
  return {available:true,online:guests.length,guests,windowSeconds:120};
 }catch{return fallback}
}
async function snapshot(){
 prune();
 const people=Array.from(sessions.values()).sort((a,b)=>b.lastSeen-a.lastSeen).slice(0,200).map(p=>({...p}));
 const chat=await chatSnapshot();
 return {updatedAt:Date.now(),game:{online:people.length,players:people,windowSeconds:90},chat};
}
function handle(req,res,pathname){
 if(pathname!=='/api/presence')return false;
 if(req.method!=='POST'){reply(res,405,{error:'Method not allowed'});return true}
 if(!sameOrigin(req)){reply(res,403,{error:'Origin not allowed'});return true}
 if(req.headers['content-type']?.split(';')[0].trim()!=='application/json'){
  reply(res,415,{error:'JSON required'});return true;
 }
 let body='',tooLarge=false;
 req.on('data',chunk=>{
  if(tooLarge)return;
  body+=chunk;
  if(body.length>1024){tooLarge=true;reply(res,413,{error:'Presence payload too large'})}
 });
 req.on('end',()=>{
  if(tooLarge)return;
  let input;
  try{input=JSON.parse(body)}catch{reply(res,400,{error:'Invalid JSON'});return}
  if(!input||typeof input!=='object'||Array.isArray(input)||!sessionRe.test(input.session||'')){
   reply(res,400,{error:'Invalid session'});return;
  }
  if(!['menu','racing','paused','results','away'].includes(input.state)){
   reply(res,400,{error:'Invalid activity'});return;
  }
  prune();
  if(input.state==='away'){sessions.delete(input.session);reply(res,200,{ok:true});return}
  const now=Date.now(),prev=sessions.get(input.session);
  if(!prev&&sessions.size>=MAX_SESSIONS){
   const oldest=Array.from(sessions.entries()).sort((a,b)=>a[1].lastSeen-b[1].lastSeen)[0];
   if(oldest)sessions.delete(oldest[0]);
  }
  const p={
   name:nickname(input.name),
   tag:'#'+input.session.slice(-4).toUpperCase(),
   status:input.state,
   surface:isOfficialApp(req)||input.surface==='app'?'app':'web',
   platform:platformFromAgent(req.headers['user-agent']),
   lastSeen:now
  };
  sessions.set(input.session,p);
  reply(res,200,{ok:true});
 });
 req.on('error',()=>{if(!res.headersSent)reply(res,400,{error:'Incomplete request'})});
 return true;
}
module.exports={handle,snapshot,platformFromAgent};
