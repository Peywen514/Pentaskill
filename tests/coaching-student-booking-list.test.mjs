import test from 'node:test';
import assert from 'node:assert/strict';
import {createStudentBookingList} from '../src/coaching-student-booking-list.js';

test('學員預約每頁十筆，翻頁失敗可重試，取消後保留目前頁',async()=>{
  const originalDocument=globalThis.document,originalConfirm=globalThis.confirm;
  class Node{constructor(){this.children=[];this.textContent='';this.isConnected=true}append(...items){this.children.push(...items)}replaceChildren(){this.children=[];this.textContent=''}setAttribute(){}}
  try{
    globalThis.document={createElement:()=>new Node()};globalThis.confirm=()=>true;
    const root=new Node(),messages=[],items=Array.from({length:14},(_,n)=>({id:'b'+n,startsAt:Date.now()+(n+5)*86400000,instructorName:'講師'+n,status:n===0?'completed':'reserved'}));let fail=false,calendarRefreshes=0;
    const request=async(path,options)=>{if(path==='/api/coaching/cancel'){items.find(x=>x.id===options.data.id).status='cancelled';return {}}if(fail)throw Error('offline');const q=new URLSearchParams(path.split('?')[1]);let page=Number(q.get('page'));const focus=items.findIndex(x=>x.id===q.get('focus'));if(focus>=0)page=Math.floor(focus/10)+1;return {bookings:items.slice((page-1)*10,page*10),page,pages:2,total:items.length}};
    items[0].endsAt='bad-time';items[1].requiresEndTime=true;items[1].endsAt=null;const list=createStudentBookingList(root,request,{onMessage:m=>messages.push(m),afterCancel:async()=>calendarRefreshes++});await list.refresh();
    let pager=root.children[10];assert.match(pager.children[1].textContent,/1\/2.*14/);assert.equal(pager.children[0].disabled,true);assert.match(root.children[0].textContent,/已完成/);assert.match(root.children[0].textContent,/結束時間待核對/);assert.match(root.children[1].textContent,/結束時間待核對/);assert.match(root.children[2].textContent,/講師2/);
    fail=true;pager.children[2].onclick();await new Promise(setImmediate);assert.match(root.children.at(-1).textContent,/不能視為沒有預約/);assert.match(root.children[0].textContent,/講師0/);fail=false;
    root.children.at(-1).children.at(-1).onclick();await new Promise(setImmediate);pager=root.children[4];assert.match(pager.children[1].textContent,/2\/2/);assert.match(root.children[0].textContent,/講師10/);assert.equal(pager.children[2].disabled,true);
    await root.children[0].children.at(-1).onclick();assert.match(root.children[0].textContent,/已取消/);assert.match(root.children[4].children[1].textContent,/2\/2/);assert.equal(calendarRefreshes,1);assert.match(messages.at(-1),/已取消/);
    root.children[4].children[0].onclick();await new Promise(setImmediate);assert.match(root.children[10].children[1].textContent,/1\/2/);
  }finally{globalThis.document=originalDocument;globalThis.confirm=originalConfirm}
});

test('學員預約初次載入失敗可重試，成功後顯示資料',async()=>{
  const originalDocument=globalThis.document;class Node{constructor(){this.children=[];this.textContent='';this.isConnected=true}append(...items){this.children.push(...items)}replaceChildren(){this.children=[];this.textContent=''}setAttribute(){}}
  try{globalThis.document={createElement:()=>new Node()};const root=new Node();let fail=true;const list=createStudentBookingList(root,async()=>{if(fail)throw Error('offline');return {bookings:[{id:'a',startsAt:Date.now(),instructorName:'合成講師',status:'completed'}],page:1,pages:1,total:1}});await assert.rejects(list.refresh());assert.match(root.children[0].textContent,/不能視為沒有預約/);fail=false;root.children[0].children.at(-1).onclick();await new Promise(setImmediate);assert.match(root.children[0].textContent,/合成講師/)}finally{globalThis.document=originalDocument}
});

test('取消回應中斷時不假定失敗，保留防重送直到重新核對',async()=>{
  const originalDocument=globalThis.document,originalConfirm=globalThis.confirm;class Node{constructor(){this.children=[];this.textContent='';this.isConnected=true}append(...items){this.children.push(...items)}replaceChildren(){this.children=[];this.textContent=''}setAttribute(){}}
  try{globalThis.document={createElement:()=>new Node()};globalThis.confirm=()=>true;const root=new Node(),messages=[];let offline=false,state='reserved',posts=0;const list=createStudentBookingList(root,async(path,options)=>{if(options?.method==='POST'){posts++;state='cancelled';offline=true;throw Error('connection lost')}if(offline)throw Error('offline');return {bookings:[{id:'b',startsAt:Date.now()+864000000,instructorName:'合成講師',status:state}],page:1,pages:1,total:1}},{onMessage:m=>messages.push(m)});await list.refresh();const button=root.children[0].children.at(-1);await button.onclick();assert.match(messages.at(-1),/無法確認是否已取消/);assert.equal(button.disabled,true);await button.onclick();assert.equal(posts,1);offline=false;root.children.at(-1).children.at(-1).onclick();await new Promise(setImmediate);assert.match(root.children[0].textContent,/已取消/);assert.equal(root.children[0].children.length,0)}finally{globalThis.document=originalDocument;globalThis.confirm=originalConfirm}
});

test('取消處理期間清單更新不會重新啟用取消按鈕',async()=>{
  const originalDocument=globalThis.document,originalConfirm=globalThis.confirm;class Node{constructor(){this.children=[];this.textContent='';this.isConnected=true}append(...items){this.children.push(...items)}replaceChildren(){this.children=[];this.textContent=''}setAttribute(){}}
  try{globalThis.document={createElement:()=>new Node()};globalThis.confirm=()=>true;const root=new Node();let resolveCancel,state='reserved',posts=0;const list=createStudentBookingList(root,async(path,options)=>{if(options?.method==='POST'){posts++;await new Promise(resolve=>{resolveCancel=resolve});state='cancelled';return {ok:true}}return {bookings:[{id:'b',startsAt:Date.now()+864000000,instructorName:'合成講師',status:state}],page:1,pages:1,total:1}});await list.refresh();const pending=root.children[0].children.at(-1).onclick();await list.refresh();const refreshedButton=root.children[0].children.at(-1);assert.equal(refreshedButton.disabled,true);await refreshedButton.onclick();assert.equal(posts,1);resolveCancel();await pending;assert.match(root.children[0].textContent,/已取消/)}finally{globalThis.document=originalDocument;globalThis.confirm=originalConfirm}
});

test('取消結果不明時，取消前發出的舊讀取不能解除重送保護',async()=>{
  const originalDocument=globalThis.document,originalConfirm=globalThis.confirm;class Node{constructor(){this.children=[];this.textContent='';this.isConnected=true}append(...items){this.children.push(...items)}replaceChildren(){this.children=[];this.textContent=''}setAttribute(){}}
  try{globalThis.document={createElement:()=>new Node()};globalThis.confirm=()=>true;const root=new Node(),row=status=>({bookings:[{id:'b',startsAt:Date.now()+864000000,instructorName:'合成講師',status}],page:1,pages:1,total:1});let reads=0,resolveOld,resolveNew,posts=0;const list=createStudentBookingList(root,async(path,options)=>{if(options?.method==='POST'){posts++;throw Error('connection lost')}reads++;if(reads===1)return row('reserved');return new Promise(resolve=>{if(reads===2)resolveOld=resolve;else resolveNew=resolve})});await list.refresh();const oldRead=list.refresh();await root.children[0].children.at(-1).onclick();resolveOld(row('reserved'));await oldRead;await new Promise(setImmediate);const button=root.children[0].children.at(-1);assert.equal(button.disabled,true);await button.onclick();assert.equal(posts,1);resolveNew(row('cancelled'));await new Promise(setImmediate);assert.match(root.children[0].textContent,/已取消/)}finally{globalThis.document=originalDocument;globalThis.confirm=originalConfirm}
});

test('舊版服務依時間分頁並提示資料可能不完整',async()=>{
  const originalDocument=globalThis.document;class Node{constructor(){this.children=[];this.textContent='';this.isConnected=true}append(...items){this.children.push(...items)}replaceChildren(){this.children=[];this.textContent=''}setAttribute(){}}
  try{globalThis.document={createElement:()=>new Node()};const root=new Node(),items=Array.from({length:11},(_,n)=>({id:String(n),startsAt:Date.now()+(11-n)*86400000,instructorName:'講師'+n,status:'completed'}));const request=async path=>{if(path.startsWith('/api/coaching/bookings-by-time?'))throw Object.assign(Error('missing'),{status:404});return {bookings:items,hasMore:true}};const list=createStudentBookingList(root,request);await list.refresh();assert.match(root.children[0].textContent,/講師10/);assert.match(root.children[11].textContent,/可能不完整/);root.children[10].children[2].onclick();await new Promise(setImmediate);assert.match(root.children[0].textContent,/講師0/);assert.match(root.children[1].children[1].textContent,/2\/2/)}finally{globalThis.document=originalDocument}
});
