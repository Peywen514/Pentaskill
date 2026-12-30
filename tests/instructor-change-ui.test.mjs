import test from 'node:test';
import assert from 'node:assert/strict';
import {mountInstructorCoaching} from '../src/instructor-coaching-ui.js';

test('講師標記已讀結果不明，核對對應通知成功前不允許重送',async()=>{
  const previousDocument=globalThis.document,previousTimer=globalThis.setTimeout;
  class Node{constructor(){this.children=[];this.style={};this.events={};this._text='';this.isConnected=true}set textContent(value){this._text=value;this.children=[]}get textContent(){return this._text}setAttribute(){}append(...items){this.children.push(...items)}replaceChildren(){this.children=[];this._text=''}addEventListener(name,fn){this.events[name]=fn}}
  try{globalThis.document={createElement:()=>new Node()};globalThis.setTimeout=()=>0;const nodes=Object.fromEntries(['[data-calendar]','[data-notifications]','[data-notification-status]','[data-time-issues]','[data-bookings]'].map(x=>[x,new Node()])),panel=new Node();panel.querySelector=x=>nodes[x];let changeFail=false,marked=false,posts=0;
    const request=async(path,options)=>{if(options?.method==='POST'){posts++;marked=true;changeFail=true;throw Error('connection lost')}if(path==='/api/coaching/instructor-changes'){if(changeFail)throw Error('offline');return {notices:[{id:'n1',formerInstructor:true,studentName:'合成',startsAt:Date.now(),readAt:marked?1:null}]}}if(path.endsWith('/bookings'))return {bookings:[]};if(path.endsWith('/notifications'))return {notifications:[]};if(path.includes('/time-issues?'))return {bookings:[],page:1,pages:0,total:0};if(path.includes('/calendar?'))return {bookings:[]};throw Error('unexpected')};
    await mountInstructorCoaching(panel,request);let button=nodes['[data-notifications]'].children[0].children.at(-1);await button.events.click();assert.equal(button.disabled,true);assert.match(nodes['[data-notification-status]'].textContent,/無法確認/);await button.events.click();assert.equal(posts,1);nodes['[data-notification-status]'].children.at(-1).events.click();await new Promise(setImmediate);button=nodes['[data-notifications]'].children[0].children.at(-1);assert.equal(button.disabled,true);assert.match(nodes['[data-notification-status]'].textContent,/不能視為沒有通知/);changeFail=false;nodes['[data-notification-status]'].children.at(-1).events.click();await new Promise(setImmediate);assert.match(nodes['[data-notifications]'].children[0].children[0].textContent,/已讀/);assert.equal(nodes['[data-notifications]'].children[0].children.length,1);
  }finally{globalThis.document=previousDocument;globalThis.setTimeout=previousTimer}
});

test('一般預約通知結果不明，核對後仍未讀才可再次標記',async()=>{
  const previousDocument=globalThis.document,previousTimer=globalThis.setTimeout;
  class Node{constructor(){this.children=[];this.style={};this.events={};this._text='';this.isConnected=true}set textContent(value){this._text=value;this.children=[]}get textContent(){return this._text}setAttribute(){}append(...items){this.children.push(...items)}replaceChildren(){this.children=[];this._text=''}addEventListener(name,fn){this.events[name]=fn}}
  try{globalThis.document={createElement:()=>new Node()};globalThis.setTimeout=()=>0;const nodes=Object.fromEntries(['[data-calendar]','[data-notifications]','[data-notification-status]','[data-time-issues]','[data-bookings]'].map(x=>[x,new Node()])),panel=new Node();panel.querySelector=x=>nodes[x];let failRead=false,posts=0;
    const request=async(path,options)=>{if(options?.method==='POST'){posts++;failRead=true;throw Error('connection lost')}if(path.endsWith('/bookings'))return {bookings:[]};if(path.endsWith('/notifications')){if(failRead)throw Error('offline');return {notifications:[{id:'n2',event:'reserved',studentName:'合成',startsAt:Date.now(),readAt:null}]}}if(path.includes('/time-issues?'))return {bookings:[],page:1,pages:0,total:0};if(path.includes('/calendar?'))return {bookings:[]};return {notices:[]}};
    await mountInstructorCoaching(panel,request);let button=nodes['[data-notifications]'].children[0].children.at(-1);await button.events.click();assert.equal(button.disabled,true);nodes['[data-notification-status]'].children.at(-1).events.click();await new Promise(setImmediate);assert.equal(button.disabled,true);assert.match(nodes['[data-notification-status]'].textContent,/無法確認/);failRead=false;nodes['[data-notification-status]'].children.at(-1).events.click();await new Promise(setImmediate);button=nodes['[data-notifications]'].children[0].children.at(-1);assert.equal(button.disabled,false);assert.equal(posts,1);
  }finally{globalThis.document=previousDocument;globalThis.setTimeout=previousTimer}
});

test('講師自動更新失敗保留預約與通知，重試失敗仍可再試，成功後更新',async()=>{
  const previousDocument=globalThis.document,previousTimer=globalThis.setTimeout;
  class Node{constructor(){this.children=[];this.style={};this.events={};this._text='';this.isConnected=true}set textContent(value){this._text=value;this.children=[]}get textContent(){return this._text}setAttribute(){}append(...items){this.children.push(...items)}replaceChildren(){this.children=[];this._text=''}addEventListener(name,fn){this.events[name]=fn}}
  try{
    let timer,fail=false,name='原學員';globalThis.document={createElement:()=>new Node()};globalThis.setTimeout=fn=>{timer=fn;return 0};const nodes=Object.fromEntries(['[data-calendar]','[data-notifications]','[data-notification-status]','[data-time-issues]','[data-bookings]'].map(x=>[x,new Node()])),panel=new Node();panel.querySelector=x=>nodes[x];
    const request=async path=>{if(path.endsWith('/bookings')){if(fail)throw Error('offline');return {bookings:[{startsAt:Date.now(),studentName:name,status:'reserved'}]}}if(path.endsWith('/notifications'))return {notifications:[{event:'reserved',studentName:name,startsAt:Date.now(),readAt:1}]};if(path.includes('/time-issues?'))return {bookings:[],page:1,pages:0,total:0};if(path.includes('/calendar?'))return {bookings:[]};return {notices:[]}};
    await mountInstructorCoaching(panel,request);fail=true;timer();await new Promise(setImmediate);const status=nodes['[data-notification-status]'];assert.match(status.textContent,/上次載入/);assert.match(nodes['[data-bookings]'].children[0].textContent,/原學員/);assert.match(nodes['[data-notifications]'].children[0].children[0].textContent,/原學員/);
    status.children.at(-1).events.click();await new Promise(setImmediate);assert.equal(status.children.at(-1).disabled,undefined);fail=false;name='新學員';status.children.at(-1).events.click();await new Promise(setImmediate);assert.equal(status.textContent,'');assert.match(nodes['[data-bookings]'].children[0].textContent,/新學員/);assert.match(nodes['[data-notifications]'].children[0].children[0].textContent,/新學員/);
  }finally{globalThis.document=previousDocument;globalThis.setTimeout=previousTimer}
});

test('講師通知標記已讀成功後同步失敗仍顯示已讀，並可重試',async()=>{
  const previousDocument=globalThis.document,previousTimer=globalThis.setTimeout;
  class Node{constructor(){this.children=[];this.style={};this.events={};this._text='';this.isConnected=true}set textContent(value){this._text=value;this.children=[]}get textContent(){return this._text}setAttribute(){}append(...items){this.children.push(...items)}replaceChildren(){this.children=[];this._text=''}addEventListener(name,fn){this.events[name]=fn}}
  try{
    globalThis.document={createElement:()=>new Node()};globalThis.setTimeout=()=>0;const nodes=Object.fromEntries(['[data-calendar]','[data-notifications]','[data-notification-status]','[data-time-issues]','[data-bookings]'].map(x=>[x,new Node()])),panel=new Node();panel.querySelector=x=>nodes[x];let fail=false,marked=false;
    const request=async(path,options)=>{if(options?.method==='POST'){marked=true;fail=true;return {ok:true}}if(path.endsWith('/bookings')){if(fail)throw Error('offline');return {bookings:[]}}if(path.endsWith('/notifications'))return {notifications:[{id:'notice',event:'reserved',studentName:'合成學員',startsAt:Date.now(),readAt:marked?123:null}]};if(path.includes('/time-issues?'))return {bookings:[],page:1,pages:0,total:0};if(path.includes('/calendar?'))return {bookings:[]};return {notices:[]}};
    await mountInstructorCoaching(panel,request);const row=nodes['[data-notifications]'].children[0],button=row.children.at(-1);await button.events.click();assert.match(row.children[0].textContent,/^已讀/);assert.equal(button.disabled,true);const status=nodes['[data-notification-status]'];assert.match(status.textContent,/已標記已讀.*無法更新/);fail=false;status.children.at(-1).events.click();await new Promise(setImmediate);assert.equal(status.textContent,'');assert.equal(nodes['[data-notifications]'].children[0].children.length,1);
  }finally{globalThis.document=previousDocument;globalThis.setTimeout=previousTimer}
});

test('講師變更通知讀取失敗明示並可重試，更新失敗保留通知',async()=>{
  const previousDocument=globalThis.document,previousTimer=globalThis.setTimeout;
  class Node{constructor(){this.children=[];this.style={};this.events={};this._text='';this.isConnected=true}set textContent(value){this._text=value;this.children=[]}get textContent(){return this._text}setAttribute(){}append(...items){this.children.push(...items)}replaceChildren(){this.children=[];this._text=''}addEventListener(name,fn){this.events[name]=fn}}
  try{
    let timer,fail=true;globalThis.document={createElement:()=>new Node()};globalThis.setTimeout=fn=>{timer=fn;return 0};const nodes=Object.fromEntries(['[data-calendar]','[data-notifications]','[data-notification-status]','[data-time-issues]','[data-bookings]'].map(x=>[x,new Node()])),panel=new Node();panel.querySelector=x=>nodes[x];
    const request=async path=>{if(path==='/api/coaching/instructor-changes'){if(fail)throw Error('offline');return {notices:[{formerInstructor:true,studentName:'合成學員',startsAt:Date.now()}]}}if(path.endsWith('/bookings'))return {bookings:[]};if(path.endsWith('/notifications'))return {notifications:[]};if(path.includes('/time-issues?'))return {bookings:[],page:1,pages:0,total:0};if(path.includes('/calendar?'))return {bookings:[]};throw Error('unexpected')};
    await mountInstructorCoaching(panel,request);const status=nodes['[data-notification-status]'],notices=nodes['[data-notifications]'];assert.match(status.textContent,/不能視為沒有通知/);assert.notEqual(notices.textContent,'目前沒有通知。');fail=false;status.children.at(-1).events.click();await new Promise(setImmediate);assert.equal(status.textContent,'');assert.match(notices.children[0].children[0].textContent,/合成學員/);fail=true;timer();await new Promise(setImmediate);assert.match(status.textContent,/不能視為沒有通知/);assert.match(notices.children[0].children[0].textContent,/合成學員/);
  }finally{globalThis.document=previousDocument;globalThis.setTimeout=previousTimer}
});

test('講師初次載入失敗不顯示無預約，重試後恢復資料',async()=>{
  const previousDocument=globalThis.document,previousTimer=globalThis.setTimeout;
  class Node{constructor(){this.children=[];this.style={};this.events={};this.textContent='';this.isConnected=true}setAttribute(){}append(...items){this.children.push(...items)}replaceChildren(...items){this.children=items}addEventListener(name,fn){this.events[name]=fn}}
  try{
    globalThis.document={createElement:()=>new Node()};globalThis.setTimeout=()=>0;
    const nodes=Object.fromEntries(['[data-calendar]','[data-notifications]','[data-notification-status]','[data-time-issues]','[data-bookings]'].map(x=>[x,new Node()])),panel=new Node();panel.querySelector=x=>nodes[x];let fail=true;
    const request=async path=>{if(path.endsWith('/bookings')){if(fail)throw Error('offline');return {bookings:[]}}if(path.endsWith('/notifications'))return {notifications:[]};if(path.includes('/time-issues?'))return {bookings:[],page:1,pages:0,total:0};if(path.includes('/calendar?'))return {bookings:[]};return {notices:[]}};
    await mountInstructorCoaching(panel,request);assert.match(panel.children[0].textContent,/無法判斷/);assert.equal(panel.children[1].textContent,'重新載入');
    fail=false;panel.children[1].events.click();await new Promise(setImmediate);assert.equal(nodes['[data-bookings]'].textContent,'目前沒有預約。');
  }finally{globalThis.document=previousDocument;globalThis.setTimeout=previousTimer}
});

test('原講師畫面顯示原日期、時間及學員，跨日顯示結束日期且不顯示接替講師',async()=>{
  const previousDocument=globalThis.document,previousTimer=globalThis.setTimeout;
  class Node{constructor(){this.children=[];this.style={};this.events={};this.textContent='';this.isConnected=true}setAttribute(){}append(...items){this.children.push(...items)}replaceChildren(){this.children=[]}addEventListener(name,fn){this.events[name]=fn}}
  try{
    globalThis.document={createElement:()=>new Node()};globalThis.setTimeout=()=>0;
    const calendar=new Node(),notices=new Node(),status=new Node(),bookings=new Node(),timeIssues=new Node();
    const panel=new Node();panel.querySelector=selector=>({'[data-calendar]':calendar,'[data-notifications]':notices,'[data-notification-status]':status,'[data-time-issues]':timeIssues,'[data-bookings]':bookings}[selector]);
    const rows=[{id:'change',readAt:null,formerInstructor:true,startsAt:Date.parse('2026-12-28T14:00:00+08:00'),endsAt:Date.parse('2026-12-28T15:00:00+08:00'),studentName:'合成學員'},{formerInstructor:true,startsAt:Date.parse('2026-12-31T23:00:00+08:00'),endsAt:Date.parse('2027-01-01T01:00:00+08:00'),studentName:'另一位學員'}];let sent;
    const scheduled=[{startsAt:Date.parse('2026-12-28T14:00:00+08:00'),endsAt:'bad-time',studentName:'時間異常學員',status:'reserved'},{startsAt:Date.parse('2026-12-28T16:00:00+08:00'),endsAt:null,requiresEndTime:true,studentName:'待確認學員',status:'reserved'}];
    for(let n=0;n<5;n++)scheduled.push({startsAt:Date.parse('2026-12-29T14:00:00+08:00')+n*3600000,endsAt:null,requiresEndTime:true,studentName:'合成異常'+n,status:'reserved'});
    const request=async(path,options)=>{if(options?.method==='POST'){sent={path,data:options.data};rows[0].readAt=123;return {ok:true}}if(path.includes('/time-issues?'))throw Object.assign(Error('old preview'),{status:404});return path.endsWith('/bookings')?{bookings:scheduled,hasMore:true}:path.endsWith('/notifications')?{notifications:[]}:{notices:rows}};
    await mountInstructorCoaching(panel,request);
    await new Promise(setImmediate);
    assert.equal(notices.children[0].children[0].textContent,'未讀 · 2026 年 12 月 28 日 14:00–15:00 · 學員：合成學員 · 原授課安排因講師異動或其他原因等取消');
    assert.match(notices.children[1].children[0].textContent,/2026 年 12 月 31 日 23:00–2027 年 1 月 1 日 01:00/);
    assert.match(bookings.children[0].textContent,/結束時間待核對.*時間異常學員/);assert.match(bookings.children[1].textContent,/結束時間待核對.*待確認學員/);assert.equal(timeIssues.children[0].textContent,'時間待核對');assert.match(timeIssues.children[1].textContent,/僅檢查已載入的 200 筆/);assert.equal(timeIssues.children[2].children.length,5);assert.match(timeIssues.children[2].children[0].textContent,/時間異常學員/);assert.match(timeIssues.children[3].children[1].textContent,/1\/2.*7 筆/);await timeIssues.children[3].children[2].events.click();await new Promise(setImmediate);assert.equal(timeIssues.children[2].children.length,2);assert.match(timeIssues.children[2].children[1].textContent,/合成異常4/);assert.match(timeIssues.children[3].children[1].textContent,/2\/2/);
    await notices.children[0].children[2].events.click();assert.deepEqual(sent,{path:'/api/coaching/instructor-change-read',data:{id:'change'}});assert.match(notices.children[0].children[0].textContent,/^已讀/);
  }finally{globalThis.document=previousDocument;globalThis.setTimeout=previousTimer}
});

test('講師時間待核對由伺服器分頁，失敗保留資料並重試原頁',async()=>{
  const previousDocument=globalThis.document,previousTimer=globalThis.setTimeout;
  class Node{constructor(){this.children=[];this.style={};this.events={};this.textContent='';this.isConnected=true}setAttribute(){}append(...items){this.children.push(...items)}replaceChildren(){this.children=[]}addEventListener(name,fn){this.events[name]=fn}}
  try{
    let timer,issuePaths=[];globalThis.document={createElement:()=>new Node()};globalThis.setTimeout=fn=>{timer=fn;return 0};const nodes=Object.fromEntries(['[data-calendar]','[data-notifications]','[data-notification-status]','[data-time-issues]','[data-bookings]'].map(x=>[x,new Node()])),panel=new Node();panel.querySelector=x=>nodes[x];let fail=false;
    const request=async path=>{if(path.includes('/time-issues?')){issuePaths.push(path);const page=Number(new URLSearchParams(path.split('?')[1]).get('page'));if(page===2&&fail){fail=false;throw Error('offline')}return {bookings:Array.from({length:5},(_,n)=>({id:'b'+page+'-'+n,startsAt:Date.parse('2026-12-28T14:00:00+08:00'),endsAt:null,requiresEndTime:true,studentName:'合成'+page+'-'+n,status:'reserved'})),page,total:206,pages:42}}if(path.endsWith('/bookings'))return {bookings:[],hasMore:true};if(path.endsWith('/notifications'))return {notifications:[]};if(path.includes('/calendar?'))return {bookings:[]};return {notices:[]}};
    await mountInstructorCoaching(panel,request);await new Promise(setImmediate);const issues=nodes['[data-time-issues]'];assert.match(issues.children[3].children[1].textContent,/1\/42.*206 筆/);assert.doesNotMatch(issues.children[1].textContent,/僅檢查/);
    fail=true;await issues.children[3].children[2].events.click();await new Promise(setImmediate);assert.match(issues.children[2].children[0].textContent,/合成1-0/);assert.match(issues.children[4].textContent,/不能視為沒有異常/);await issues.children[4].children.at(-1).events.click();await new Promise(setImmediate);assert.match(issues.children[2].children[0].textContent,/合成2-0/);assert.match(issues.children[3].children[1].textContent,/2\/42/);
    assert.ok(issuePaths.some(path=>path.endsWith('page=2')));timer();await new Promise(setImmediate);await new Promise(setImmediate);assert.ok(issuePaths.some(path=>path.includes('page=2&focus=b2-0')));
  }finally{globalThis.document=previousDocument;globalThis.setTimeout=previousTimer}
});
