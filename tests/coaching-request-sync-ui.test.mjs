import test from 'node:test';
import assert from 'node:assert/strict';
import {mountCoachingRequests} from '../src/coaching-request-ui.js';

test('學員初次載入失敗顯示狀態並可重試，離開頁面後不新增提示',async()=>{
  const savedDocument=globalThis.document;
  class Node{constructor(){this.children=[];this.textContent='';this.isConnected=true}append(...items){for(const item of items){item.parent=this;this.children.push(item)}}setAttribute(){}remove(){this.parent.children=this.parent.children.filter(item=>item!==this);this.isConnected=false}}
  try{
    globalThis.document={createElement:()=>new Node()};const root=new Node();let calls=0;
    const request=async()=>{calls++;throw Error('offline')};
    assert.equal(await mountCoachingRequests(root,request),false);assert.match(root.children[0].children[0].textContent,/無法判斷時間意願及預約狀態/);
    const retry=root.children[0].children[1];assert.equal(retry.textContent,'重新載入');retry.onclick();await new Promise(setImmediate);assert.equal(calls,2);assert.equal(root.children.length,1);assert.match(root.children[0].children[0].textContent,/暫時無法載入/);
    root.isConnected=false;await mountCoachingRequests(root,request);assert.equal(root.children.length,1);
  }finally{globalThis.document=savedDocument}
});

test('學員意願自動更新不覆蓋草稿，舊回應不覆蓋新狀態，送出成功後讀取失敗不誤報',async()=>{
  const savedDocument=globalThis.document,savedTimer=globalThis.setTimeout,savedConfirm=globalThis.confirm,savedStorage=globalThis.sessionStorage,timers=[],stored=new Map();
  class Node{
    constructor(){this.children=[];this.style={};this.events={};this.textContent='';this.value='';this.isConnected=true}
    append(...v){this.children.push(...v)}replaceChildren(){this.children=[];this.textContent=''}setAttribute(){}addEventListener(name,fn){this.events[name]=fn}
  }
  try{
    const section=new Node(),form=new Node(),status=new Node(),choices=new Node(),requests=new Node(),add=new Node(),button=new Node(),day=new Node(),topic=new Node(),check=new Node();check.value='afternoon';check.checked=false;
    form.elements={namedItem:name=>name==='day'?day:topic};form.querySelector=()=>button;form.querySelectorAll=selector=>selector.includes(':checked')?(check.checked&&!check.disabled?[check]:[]):[check];form.reset=()=>{day.value='';topic.value='';check.checked=false};
    section.querySelector=selector=>({'form':form,'[role=status]':status,'[data-choices]':choices,'[data-requests]':requests,'[data-add]':add}[selector]);
    let sections=0;globalThis.document={createElement:tag=>tag==='section'&&sections++===0?section:new Node(),createTextNode:text=>({textContent:text})};globalThis.setTimeout=fn=>{timers.push(fn);return 1};globalThis.confirm=()=>true;globalThis.sessionStorage={getItem:key=>stored.get(key)??null,setItem:(key,value)=>stored.set(key,value),removeItem:key=>stored.delete(key)};
    const pending={requests:[{status:'pending',preferences:[],topic:''}]},confirmed={requests:[{status:'confirmed',preferences:[],topic:''}],hasMore:true};let requestCount=0,resolveOld,failNext=false,failPost=false,posts=0,cancelled=false,failNotice=false;const sent=[];
    const request=async(path,options)=>{if(path==='/api/coaching/requests'&&options?.method==='POST'){posts++;sent.push(options.data.clientRequestId);if(failPost)throw Error('synthetic network failure');return {id:'synthetic'}}if(path==='/api/coaching/requests-by-time?page=1'){requestCount++;if(failNext){failNext=false;throw Error('synthetic read failure')}if(requestCount===2)return await new Promise(resolve=>{resolveOld=resolve});return requestCount>=3?confirmed:pending}if(path==='/api/coaching/cancel'){cancelled=true;return {ok:true}}if(path.startsWith('/api/coaching/bookings-by-time?'))throw Object.assign(Error('not found'),{status:404});if(path==='/api/coaching/bookings'){if(cancelled)throw Error('synthetic booking read failure');return {bookings:[{id:'booking',startsAt:Date.now()+5*86400000,instructorName:'合成講師',status:'reserved'}]}}if(path==='/api/coaching/instructor-change-read')return {ok:true};if(path==='/api/coaching/instructor-changes'){if(failNotice)throw Error('offline');return {notices:[{id:'notice',startsAt:Date.now(),newInstructor:'合成講師'}]}}throw Error('unexpected path')};
    const root=new Node();await mountCoachingRequests(root,request,()=>true,'synthetic-student');await new Promise(resolve=>setImmediate(resolve));assert.equal(root.children[0].children[1].textContent,'我的個教預約');assert.equal(root.children[0].children[3].textContent,'我的個教行事曆');assert.equal(root.children[1],section);assert.match(requests.children[0].textContent,/等待安排/);
    day.value=new Date(Date.now()+8*3600000+5*86400000).toISOString().slice(0,10);day.events.change();check.checked=true;topic.value='尚未送出的草稿';add.onclick();assert.equal(choices.children.length,1);
    failNotice=true;timers.shift()();await new Promise(resolve=>setImmediate(resolve));assert.ok(resolveOld);const notice=root.children[0].children[0];assert.match(notice.children[0].children[0].children[0].textContent,/合成講師/);assert.match(notice.children[1].textContent,/不能視為沒有通知/);failNotice=false;notice.children[1].children.at(-1).onclick();await new Promise(resolve=>setImmediate(resolve));assert.equal(notice.children[1].textContent,'');failNotice=true;const noticeRow=notice.children[0].children[0],readButton=noticeRow.children.at(-1);await readButton.onclick();assert.match(noticeRow.children[0].textContent,/^已讀/);assert.equal(readButton.textContent,'已標記已讀');assert.match(notice.children[1].textContent,/無法更新/);failNotice=false;notice.children[1].children.at(-1).onclick();await new Promise(resolve=>setImmediate(resolve));timers.shift()();await new Promise(resolve=>setImmediate(resolve));assert.match(requests.children[0].textContent,/已確認/);assert.match(requests.children[1].children[1].textContent,/第 1 頁/);
    resolveOld(pending);await new Promise(resolve=>setImmediate(resolve));assert.match(requests.children[0].textContent,/已確認/);assert.equal(topic.value,'尚未送出的草稿');assert.equal(choices.children.length,1);
    failNext=true;await form.onsubmit({preventDefault(){}});assert.equal(posts,1);assert.match(status.textContent,/已送出時間意願.*清單暫時無法更新/);assert.equal(choices.children.length,0);
    day.value=new Date(Date.now()+8*3600000+6*86400000).toISOString().slice(0,10);day.events.change();check.checked=true;topic.value='保留的草稿';add.onclick();failPost=true;await form.onsubmit({preventDefault(){}});assert.equal(posts,2);assert.match(status.textContent,/無法確認是否送出.*重試相同內容/);assert.equal(topic.value,'保留的草稿');assert.equal(choices.children.length,1);assert.notEqual(sent[0],sent[1]);assert.doesNotMatch(JSON.stringify([...stored.values()]),/保留的草稿/);
    const savedDay=day.value;sections=0;const reopened=new Node();await mountCoachingRequests(reopened,request,()=>true,'synthetic-student');await new Promise(resolve=>setImmediate(resolve));day.value=savedDay;day.events.change();check.checked=true;topic.value='保留的草稿';add.onclick();
    await form.onsubmit({preventDefault(){}});assert.equal(sent[2],sent[1]);failPost=false;await form.onsubmit({preventDefault(){}});assert.equal(sent[3],sent[1]);assert.equal(stored.size,0);
    for(let i=0;i<60;i++){day.value=new Date(Date.now()+8*3600000+(10+i)*86400000).toISOString().slice(0,10);day.events.change();check.checked=true;add.onclick()}
    assert.equal(choices.children.length,60);day.value=new Date(Date.now()+8*3600000+80*86400000).toISOString().slice(0,10);day.events.change();check.checked=true;add.onclick();assert.equal(choices.children.length,60);assert.equal(check.checked,true);assert.match(status.textContent,/最多加入 60/);
    choices.children[0].children[1].onclick();add.onclick();assert.equal(choices.children.length,60);assert.equal(check.checked,false);
    const cancel=reopened.children[0].children[2].children[0].children.at(-1);await cancel.onclick();assert.equal(cancelled,true);assert.equal(cancel.disabled,true);assert.match(status.textContent,/預約已取消.*畫面暫時無法更新/);
  }finally{globalThis.document=savedDocument;globalThis.setTimeout=savedTimer;globalThis.confirm=savedConfirm;globalThis.sessionStorage=savedStorage}
});

test('學員切換意願頁，失敗可重試，自動更新目前頁並保留表單草稿',async()=>{
  const savedDocument=globalThis.document,savedTimer=globalThis.setTimeout,timers=[];
  class Node{constructor(){this.children=[];this.style={};this.events={};this.textContent='';this.value='';this.isConnected=true}append(...v){this.children.push(...v)}replaceChildren(){this.children=[];this.textContent=''}setAttribute(){}addEventListener(name,fn){this.events[name]=fn}}
  try{
    const section=new Node(),form=new Node(),status=new Node(),choices=new Node(),requests=new Node(),add=new Node(),button=new Node(),day=new Node(),topic=new Node();form.elements={namedItem:name=>name==='day'?day:topic};form.querySelector=()=>button;form.querySelectorAll=()=>[];section.querySelector=selector=>({'form':form,'[role=status]':status,'[data-choices]':choices,'[data-requests]':requests,'[data-add]':add}[selector]);
    let sections=0;globalThis.document={createElement:tag=>tag==='section'&&sections++===0?section:new Node(),createTextNode:text=>({textContent:text})};globalThis.setTimeout=fn=>{timers.push(fn);return 1};
    let fail=true,updated=false;const first=()=>({requests:[{id:'a',status:updated?'confirmed':'pending',preferences:[],topic:''}],hasMore:true,page:1}),second=()=>({requests:[{id:'b',status:updated?'confirmed':'pending',preferences:[],topic:''}],hasMore:false,page:2});
    const request=async path=>{if(path==='/api/coaching/requests-by-time?page=1')return first();if(path==='/api/coaching/requests-by-time?page=2'){if(fail)throw Error('offline');return second()}if(path.startsWith('/api/coaching/bookings-by-time?'))throw Object.assign(Error('not found'),{status:404});if(path==='/api/coaching/bookings')return {bookings:[]};if(path==='/api/coaching/instructor-changes')return {notices:[]};throw Error('unexpected')};
    await mountCoachingRequests(new Node(),request,()=>true,'a');await new Promise(resolve=>setImmediate(resolve));topic.value='未送出的草稿';let controls=requests.children.at(-1);assert.equal(controls.children[0].disabled,true);assert.match(controls.children[1].textContent,/第 1 頁/);assert.equal(controls.children[2].disabled,false);
    await controls.children[2].onclick();assert.match(status.textContent,/暫時無法載入/);assert.match(requests.children[0].textContent,/等待安排/);fail=false;await controls.children[2].onclick();controls=requests.children.at(-1);assert.match(controls.children[1].textContent,/第 2 頁/);assert.equal(controls.children[2].disabled,true);
    updated=true;timers.shift()();await new Promise(resolve=>setImmediate(resolve));assert.match(requests.children[0].textContent,/已確認/);assert.equal(topic.value,'未送出的草稿');await requests.children.at(-1).children[0].onclick();assert.match(requests.children.at(-1).children[1].textContent,/第 1 頁/);
    sections=0;let oldReads=0;const oldRequest=async path=>{if(path==='/api/coaching/requests-by-time?page=1')throw Object.assign(Error('not found'),{status:404});if(path==='/api/coaching/requests'){oldReads++;return {requests:[{id:'old',status:'pending',preferences:[],topic:''}],hasMore:true}}if(path.startsWith('/api/coaching/bookings-by-time?'))throw Object.assign(Error('not found'),{status:404});if(path==='/api/coaching/bookings')return {bookings:[]};if(path==='/api/coaching/instructor-changes')return {notices:[]};throw Error('unexpected')};
    await mountCoachingRequests(new Node(),oldRequest,()=>true,'a');await new Promise(resolve=>setImmediate(resolve));assert.equal(oldReads,1);assert.match(requests.children[1].textContent,/僅顯示部分紀錄/);
  }finally{globalThis.document=savedDocument;globalThis.setTimeout=savedTimer}
});
