import test from 'node:test';
import assert from 'node:assert/strict';
import {mountCoachingRequests} from '../src/coaching-request-ui.js';

test('學員意願自動更新不覆蓋草稿，舊回應不覆蓋新狀態，送出成功後讀取失敗不誤報',async()=>{
  const savedDocument=globalThis.document,savedTimer=globalThis.setTimeout,savedConfirm=globalThis.confirm,timers=[];
  class Node{
    constructor(){this.children=[];this.style={};this.events={};this.textContent='';this.value='';this.isConnected=true}
    append(...v){this.children.push(...v)}replaceChildren(){this.children=[];this.textContent=''}setAttribute(){}addEventListener(name,fn){this.events[name]=fn}
  }
  try{
    const section=new Node(),form=new Node(),status=new Node(),choices=new Node(),requests=new Node(),add=new Node(),button=new Node(),day=new Node(),topic=new Node(),check=new Node();check.value='afternoon';check.checked=false;
    form.elements={namedItem:name=>name==='day'?day:topic};form.querySelector=()=>button;form.querySelectorAll=selector=>selector.includes(':checked')?(check.checked&&!check.disabled?[check]:[]):[check];form.reset=()=>{day.value='';topic.value='';check.checked=false};
    section.querySelector=selector=>({'form':form,'[role=status]':status,'[data-choices]':choices,'[data-requests]':requests,'[data-add]':add}[selector]);
    let sections=0;globalThis.document={createElement:tag=>tag==='section'&&sections++===0?section:new Node(),createTextNode:text=>({textContent:text})};globalThis.setTimeout=fn=>{timers.push(fn);return 1};globalThis.confirm=()=>true;
    const pending={requests:[{status:'pending',preferences:[],topic:''}]},confirmed={requests:[{status:'confirmed',preferences:[],topic:''}]};let requestCount=0,resolveOld,failNext=false,failPost=false,posts=0,cancelled=false;
    const request=async(path,options)=>{if(path==='/api/coaching/requests'&&options?.method==='POST'){posts++;if(failPost)throw Error('synthetic network failure');return {id:'synthetic'}}if(path==='/api/coaching/requests'){requestCount++;if(failNext){failNext=false;throw Error('synthetic read failure')}if(requestCount===2)return await new Promise(resolve=>{resolveOld=resolve});return requestCount>=3?confirmed:pending}if(path==='/api/coaching/cancel'){cancelled=true;return {ok:true}}if(path==='/api/coaching/bookings'){if(cancelled)throw Error('synthetic booking read failure');return {bookings:[{id:'booking',startsAt:Date.now()+5*86400000,instructorName:'合成講師',status:'reserved'}]}}if(path==='/api/coaching/instructor-changes')return {notices:[]};throw Error('unexpected path')};
    const root=new Node();await mountCoachingRequests(root,request);await new Promise(resolve=>setImmediate(resolve));assert.match(requests.children[0].textContent,/等待安排/);
    day.value=new Date(Date.now()+8*3600000+5*86400000).toISOString().slice(0,10);day.events.change();check.checked=true;topic.value='尚未送出的草稿';add.onclick();assert.equal(choices.children.length,1);
    timers.shift()();await new Promise(resolve=>setImmediate(resolve));assert.ok(resolveOld);timers.shift()();await new Promise(resolve=>setImmediate(resolve));assert.match(requests.children[0].textContent,/已確認/);
    resolveOld(pending);await new Promise(resolve=>setImmediate(resolve));assert.match(requests.children[0].textContent,/已確認/);assert.equal(topic.value,'尚未送出的草稿');assert.equal(choices.children.length,1);
    failNext=true;await form.onsubmit({preventDefault(){}});assert.equal(posts,1);assert.match(status.textContent,/已送出時間意願.*清單暫時無法更新/);assert.equal(choices.children.length,0);
    day.value=new Date(Date.now()+8*3600000+6*86400000).toISOString().slice(0,10);day.events.change();check.checked=true;topic.value='保留的草稿';add.onclick();failPost=true;await form.onsubmit({preventDefault(){}});assert.equal(posts,2);assert.match(status.textContent,/無法確認是否送出.*避免重複/);assert.equal(topic.value,'保留的草稿');assert.equal(choices.children.length,1);
    const cancel=root.children[1].children[4].children[0].children.at(-1);await cancel.onclick();assert.equal(cancelled,true);assert.equal(cancel.disabled,true);assert.match(status.textContent,/預約已取消.*畫面暫時無法更新/);
  }finally{globalThis.document=savedDocument;globalThis.setTimeout=savedTimer;globalThis.confirm=savedConfirm}
});
