'use strict';
// Separate static-only family beta. Does not import Christmas server, scores, chat or analytics.
const fs=require('node:fs');
const path=require('node:path');
const http=require('node:http');
const HTML=path.join(__dirname,'index.html');
const SITE_ICON=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAEAAAABACAMAAACdt4HsAAAAwFBMVEX//////v7+/v/+/v7+/f79/v79/f38/Pz8+/z7+/37+/v7+fr5+fn39vby8PHq5ufe19nKxMXEr7XMnamnp6empqafn5/Ci5m+foy/fYyQjY6BdHh0YmeARFQ9PT0xMTFBJiwUJj2HCiqGBCWFBCWFAyODBiaDAyNlDCAPDw8GBgYEBAQDAwOFAiOEAiKEASOEASKEACGCAiODASGBASCAABt9ABt9Ahh/ABd9ABZ7ABh7ABV2ABICAgIBAQEAAAAvWSTXAAAEG0lEQVR42u2Xa3OiShCG2zMGDIhcNCbKrRYQCkTjIhCFwPz/f3V6uHjb82GjW3W2tvYtteB1+mGmuwUH6IOC8+G3L+g/AN++qBsAs56/oDMC+vjnL6onwJ3xJwLcG98TWsDz832EFnBvfEv4BYD74xvCX8BvAyC9OAJjdfbyE5qpAPwPAA5gaVc/dyeKLBluARwvWZTWcRy1Q6prXblxRe3JLYAHA7+vqwrxlhUi6+KKeByiG9GqdeuILm8AAlHpuqYYbygAIOt1XV/Ex7qMrmLQuHXXlXELwAmsKX4/h1azOO4JdRXNOndJ4xZQ3wB4Iod4yZgaMAZ1qeKnzoCNYqrjuda4Rkuo6Ms1QET2mtZ1KHOcgQMMnpPDLg01DSfcmLk64ZSILe2HJHJkbKO7xglgLuIophoQq58uuvBC11FFVZDYOLT06zIKoDG/qlUCRr3GcizPgHqtEmJVMY1YgiwcWNeRcg3ggY2OqS0QheWiamdQtRmwcFqsflXczYBZwiWAByVcx9gsS2hygUuUQA7jRhHFErASYRgBJVq3lngJYDVkCuX2CmyJWIVO4QQmLKExnUM/UOK4qyWMLRsbzdaBaM0SQwUEw0bTxhdOa47RWAyZSFbjLkEkl4ChOAIYYp8ITS5Y2gVxCL0E0rvSuLM4cgXoR2IuojaFmJaTRFBZU9aVSp7O8RdLGD5Npo1krmk/TOH4n85iLt+l0OZPA5FwUUYBXj+LoihTpU8hrnr6eTgey7L49OU+hejiQLScCU5QPgGGZOxkrud8LADbKa5ZsoA3PxzP9wO3XJxTCGMz833n4w1EHuYnAHZh4SaJV0yxzeo2WQM1C5I0SfabQh2Q3sWB2zTZOwqMCDn/Fngwj36y2+IKmrmyFMLi6KUICL77CnYUetiFBMzCT/3ChNGQXOQAFH8bbDtAjD8ZWySy832bJO/vSQtAt7bJQPH3aRrkKk6Au2gkWJTubrfzyumg7T7st9cSF5Wg6+baoO2+2QDeShfjTfHpiZXzBJg42fYdhx5MEMe6bc+xiczMC9Db7T2csCjptvUCvOTsg9QrX0F4goksnQDTg7vZrFYrN5vCCLABOVgU3n67a7TJNRiAOMBGRTcJUkcejIhiLM+3tEXmrhjAW/nTps2kRb7qwnfvQXp2vSTxsawjAfDudgZoCFhtNpvtalOYr5r2Zh5XmxMgCZLWdQo/SdzMUfAGLhm6rp0Akln6LsrzXD8/ZnmeOt2p18j38yLPi9QP/OTga8CPYPYyX16UUTaz/HDAzj0e80OWZYdje9KpxPA8Z04RmArwWEJdVozzs5EDXntbLN6aNxM7xJPGadSc48crPnKwB0FU8ClM/v5D+YMA//+/9cc3HI9veR7edD2+7Xt84/n41vcXbL7v1b9mM6Sxuau2/AAAAABJRU5ErkJggg==','base64');
const PORT=Number(process.env.PORT)||3000;
const HEADERS={
  'X-Robots-Tag':'noindex, nofollow, noarchive',
  'X-Content-Type-Options':'nosniff',
  'Referrer-Policy':'no-referrer',
  'Cross-Origin-Resource-Policy':'same-origin',
  'Permissions-Policy':'geolocation=(), camera=(), microphone=()',
  'Cache-Control':'no-store, max-age=0, must-revalidate',
  // All game assets (including audio and art) are embedded in the HTML.
  // Never send practice race data to any server, including Christmas APIs.
  'Content-Security-Policy':"default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; media-src data: blob:; font-src data:; connect-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"
};
const server=http.createServer((req,res)=>{
  let pathname;
  try{pathname=new URL(req.url,'http://localhost').pathname}catch{pathname='/invalid'}
  if(req.method!=='GET'&&req.method!=='HEAD'){
    res.writeHead(405,{...HEADERS,'Allow':'GET, HEAD','Content-Type':'text/plain; charset=utf-8'});
    return res.end('Method not allowed');
  }
  if(pathname==='/'||pathname==='/index.html'){
    const size=fs.statSync(HTML).size;
    res.writeHead(200,{...HEADERS,'Content-Type':'text/html; charset=utf-8','Content-Length':size});
    if(req.method==='HEAD')return res.end();
    return fs.createReadStream(HTML).pipe(res);
  }
  if(pathname==='/favicon.png'){
    res.writeHead(200,{...HEADERS,'Content-Type':'image/png','Content-Length':SITE_ICON.length});
    return res.end(req.method==='HEAD'?undefined:SITE_ICON);
  }
  if(pathname==='/health'){
    const body=JSON.stringify({ok:true,edition:'world-cup-family-beta',version:'0.6',scores:'browser-local-only'});
    res.writeHead(200,{...HEADERS,'Content-Type':'application/json; charset=utf-8','Content-Length':Buffer.byteLength(body)});
    return res.end(req.method==='HEAD'?undefined:body);
  }
  res.writeHead(404,{...HEADERS,'Content-Type':'text/plain; charset=utf-8'});
  res.end('Not found');
});
server.listen(PORT,'0.0.0.0',()=>console.log('World Cup Family Beta V0.6 listening on port '+PORT));
