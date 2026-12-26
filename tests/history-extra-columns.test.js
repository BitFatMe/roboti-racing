'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');

const html=fs.readFileSync(path.join(__dirname,'..','admin_stats.html'),'utf8');
const scripts=[...html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/gi)];
test('private dashboard script stays syntactically valid and the full history table is horizontally scrollable',()=>{
 assert.ok(scripts.length>0);
 for(let i=0;i<scripts.length;i++)new vm.Script(scripts[i][1],{filename:'admin_stats inline '+i});
 const section=html.match(/<div class="scroll historyScroll"><table><thead><tr>(.*?)<\/tr><\/thead>/s);
 assert.ok(section,'Run-history header found');
 const headers=[...section[1].matchAll(/<th[^>]*>(.*?)<\/th>/g)].map(m=>m[1]);
 assert.deepEqual(headers,['#','Name','App / Browser','Device','Personal Best','Runs','Time','Points','Stars','Gifts','Bumps','Date (Latvia)']);
 assert.match(html,/\.historyScroll\{max-height:540px;overflow:auto\}/);
 assert.match(html,/\.historyScroll table\{min-width:1510px\}/);
 assert.match(html,/scroll sideways to see every column/);
});

function makeTable(){
 const rows=[];
 return {
  rows,replaceChildren(){rows.length=0;},
  insertRow(){
   const row={cells:[],insertCell(){
    const cell={textContent:'',className:'',colSpan:1};
    this.cells.push(cell);return cell;
   }};
   rows.push(row);return row;
  }
 };
}
async function renderRunHistory(data,{filter='',sort='recent',offset=0}={}){
 const doc={
  historyRows:makeTable(),
  historyStatus:{textContent:''},historySort:{value:sort},
  historyPage:{textContent:''},historyPrevious:{disabled:false},historyNext:{disabled:false}
 };
 let requested='';
 const start=scripts[scripts.length-1][1].indexOf('async function loadHistory(){');
 const end=scripts[scripts.length-1][1].indexOf('\n\nconst platformNames=',start);
 assert.ok(start>=0&&end>start,'History renderer exists in live dashboard script');
 const fn=scripts[scripts.length-1][1].slice(start,end);
 const ctx=vm.createContext({
  historyRequest:0,historyOffset:offset,historyFilter:filter,
  $:id=>doc[id],
  URLSearchParams,
  fetch:async url=>{
   requested=url;
   return {ok:true,json:async()=>data};
  },
  preciseTime:(cs,ms)=>Number.isSafeInteger(ms)?(ms/1000).toFixed(3)+' s':
    Number.isFinite(cs)?(cs/100).toFixed(2)+' s':'--',
  historyTime:cs=>Number.isFinite(cs)?(cs/100).toFixed(2)+' s':'--',
  historyDate:date=>date,
  nf:n=>new Intl.NumberFormat('en').format(n),
  Number,String,Math,Array
 });
 await vm.runInContext(fn+'\nloadHistory();',ctx);
 return {doc,requested};
}
test('all run-history rows receive app/browser, device, best time and run count without losing existing race statistics',async()=>{
 const data={offset:200,total:207,sort:'fastest',runs:[
  {name:'Laura',surface:'app',platform:'iphone',personalBestCs:2012,personalBestMs:20123,finishedRuns:110,
   timeCs:2067,timeMs:20673,score:24743,stars:13,gifts:1,bumps:1,createdAt:'26/12/2026, 19:59:25'},
  {name:'Arturs',surface:'web',platform:'windows',personalBestCs:2095,personalBestMs:null,finishedRuns:4,
   timeCs:2141,timeMs:null,score:21000,stars:3,gifts:2,bumps:0,createdAt:'26/12/2026, 19:58:10'},
  {name:'Legacy',surface:null,platform:null,personalBestCs:null,personalBestMs:null,finishedRuns:1,
   timeCs:2300,timeMs:null,score:1000,stars:0,gifts:0,bumps:4,createdAt:'25/12/2026, 14:01:00'}
 ]};
 const {doc,requested}=await renderRunHistory(data,{filter:'Laura',sort:'fastest',offset:200});
 assert.match(requested,/sort=fastest/);
 assert.match(requested,/offset=200/);
 assert.match(requested,/name=Laura/);
 const values=doc.historyRows.rows.map(r=>r.cells.map(c=>c.textContent));
 assert.deepEqual(values[0],['201','Laura','📲 App','📱 iPhone','20.123 s','110','20.673 s','24,743','13','1','1','26/12/2026, 19:59:25']);
 assert.deepEqual(values[1],['202','Arturs','🌐 Browser','🖥️ Windows','20.95 s','4','21.41 s','21,000','3','2','0','26/12/2026, 19:58:10']);
 assert.deepEqual(values[2],['203','Legacy','Unknown','Unknown','--','1','23.00 s','1,000','0','0','4','25/12/2026, 14:01:00']);
 assert.ok(doc.historyRows.rows.every(row=>row.cells.length===12));
 assert.equal(doc.historyRows.rows[0].cells[2].className,'historySource app');
 assert.equal(doc.historyRows.rows[1].cells[2].className,'historySource web');
 assert.equal(doc.historyRows.rows[2].cells[2].className,'historySource unknown');
 assert.equal(doc.historyRows.rows[0].cells[4].className,'right historyBest');
 assert.equal(doc.historyPrevious.disabled,false);
 assert.equal(doc.historyNext.disabled,false);
 assert.equal(doc.historyPage.textContent,'Showing 201–203 of 207');
 assert.match(doc.historyStatus.textContent,/ranked by fastest time/);
});
test('empty result row spans the full 12-column history table',async()=>{
 const {doc}=await renderRunHistory({runs:[],total:0,offset:0,sort:'recent'},{sort:'recent'});
 assert.equal(doc.historyRows.rows.length,1);
 assert.equal(doc.historyRows.rows[0].cells[0].colSpan,12);
 assert.equal(doc.historyPrevious.disabled,true);
 assert.equal(doc.historyNext.disabled,true);
 assert.match(doc.historyRows.rows[0].cells[0].textContent,/No individual run history/);
});
