import test from 'node:test';
import assert from 'node:assert/strict';
import {runInNewContext} from 'node:vm';
import {coachingRequestAdminJs} from '../server/coaching-request-admin-ui.mjs';

test('管理員時間下限依台北時間更新，結束須晚於開始且送出時再次檢查',async()=>{
  let now=Date.parse('2026-12-31T15:59:30Z'),posts=0,sent,failReload=false,eventsSent=0;const paths=[];
  class Clock extends Date {static now(){return now}}
  class Node {
    constructor(tag){this.tag=tag;this.children=[];this.style={};this.events={};this.value='';this.textContent='';this.isConnected=true}
    append(...items){for(const item of items)if(typeof item==='object')item.parent=this;this.children.push(...items)} replaceChildren(){this.children=[]} remove(){if(this.parent)this.parent.children=this.parent.children.filter(child=>child!==this)} add(option){if(!this.children.length)this.value=option.value;this.children.push(option)}
    setAttribute(){} addEventListener(name,fn){this.events[name]=fn} checkValidity(){return !!this.value&&this.value>=this.min}
  }
  const root=new Node('root'),inputs=[];
  const events={};const document={querySelector:()=>root,createElement(tag){const n=new Node(tag);if(tag==='input')inputs.push(n);return n},addEventListener(name,fn){events[name]=fn},dispatchEvent(){eventsSent++}};
  const fetch=async(path,options)=>{paths.push(path);if(failReload&&path==='/api/coaching/requests'&&!options?.method)throw Error('synthetic reload failure');if(options?.method==='POST'){posts++;sent=JSON.parse(options.body);if(path.endsWith('/request-confirm'))failReload=true}return {ok:true,json:async()=>path.endsWith('/request-assign')?{revision:'new-revision'}:path.includes('people')?{people:[{id:'t',name:'講師',role:'instructor',active:true}]}:{requests:[{id:'r',studentName:'合成學員',preferences:[],status:'pending',instructorId:'t',stage:'agreed',assignmentRevision:'old-revision'}]}}};
  runInNewContext(coachingRequestAdminJs,{document,fetch,Date:Clock,Intl,Option:class {constructor(label,value){this.textContent=label;this.value=value}},setInterval:()=>1,clearInterval(){},Event:class {}});
  await new Promise(resolve=>setImmediate(resolve));
  const [start,end]=inputs;assert.equal(start.min,'2027-01-01T00:00');assert.equal(end.min,start.min);
  const pending=root.children[1],row=pending.children[0],teacher=row.children[1].children[0],stage=row.children[2],confirm=row.children.at(-3),rowStatus=row.children.at(-2),notice=row.children.at(-1);teacher.value='t';assert.equal(start.disabled,false);stage.value='in_progress';stage.events.change();assert.equal(start.disabled,true);assert.equal(end.disabled,true);assert.equal(confirm.disabled,true);stage.value='agreed';stage.events.change();assert.equal(start.disabled,false);
  await row.children[4].onclick();assert.equal(sent.expectedRevision,'old-revision');await row.children[4].onclick();assert.equal(sent.expectedRevision,'new-revision');
  await confirm.onclick();assert.match(rowStatus.textContent,/請填寫實際開始與結束時間/);assert.equal(posts,2);
  start.value='2027-01-01T01:00';start.events.change();assert.equal(end.min,'2027-01-01T01:01');
  now=Date.parse('2026-12-31T17:00:30Z');start.events.focus();assert.equal(start.min,'2027-01-01T01:01');
  end.value='2027-01-01T02:00';
  const update={detail:{requests:[{id:'r',studentName:'合成學員',preferences:[],status:'pending',instructorId:'t',stage:'agreed',assignmentRevision:'remote-revision'},{id:'new',studentName:'新合成學員',preferences:[],status:'pending',instructorId:null,stage:'unconfirmed',assignmentRevision:null},{id:'cancelled',studentName:'合成學員',preferences:[],status:'confirmed',bookingStatus:'cancelled',instructorName:'講師',startsAt:Date.parse('2027-01-02T10:00:00+08:00'),endsAt:Date.parse('2027-01-02T11:00:00+08:00')}]}};
  events['coaching-requests-updated'](update);events['coaching-requests-updated'](update);
  events['coaching-requests-updated']({detail:{...update.detail,hasMore:true}});assert.match(root.children[7].textContent,/行事曆可能不完整/);events['coaching-requests-updated'](update);assert.equal(root.children[7].textContent,'');
  assert.equal(pending.children.length,2);assert.equal(pending.children[0],row);assert.match(pending.children[1].children[0].textContent,/新合成學員/);assert.equal(start.value,'2027-01-01T01:00');assert.match(notice.textContent,/已有更新/);assert.match(root.children[5].children[0].children[1].textContent,/已取消/);
  const filter=root.children[0];stage.value='in_progress';stage.events.change();filter.value='none';filter.onchange();assert.equal(row.hidden,true);assert.equal(pending.children[1].hidden,false);assert.equal(start.value,'2027-01-01T01:00');filter.value='t';filter.onchange();assert.equal(row.hidden,false);assert.equal(pending.children[1].hidden,true);assert.equal(pending.children[0],row);assert.equal(teacher.value,'t');assert.equal(stage.value,'in_progress');assert.equal(end.value,'2027-01-01T02:00');assert.match(notice.textContent,/已有更新/);stage.value='agreed';stage.events.change();
  await confirm.onclick();assert.equal(posts,2);assert.match(rowStatus.textContent,/尚未發生/);
  const other=pending.children[1],otherStage=other.children[2],otherStart=other.children[6].children[0];otherStage.value='in_progress';otherStart.value='2027-01-02T14:00';
  start.value='2027-01-01T02:00';end.value='2027-01-01T03:00';await confirm.onclick();assert.equal(posts,3);assert.equal(sent.instructorId,'t');assert.equal(Object.hasOwn(sent,'grantId'),false);assert.equal(paths.some(path=>path.includes('request-course-sources')),false);assert.equal(eventsSent,1);assert.equal(confirm.disabled,true);assert.match(root.children[6].textContent,/預約已建立.*畫面暫時無法更新/);assert.equal(pending.children.length,1);assert.equal(pending.children[0],other);assert.equal(otherStage.value,'in_progress');assert.equal(otherStart.value,'2027-01-02T14:00');events['coaching-requests-updated'](update);assert.equal(pending.children.length,1);
  assert.equal(sent.expectedRevision,'new-revision');
});

test('確認課程並更新備查時保留其他意願草稿，舊更新不會復原已確認列',async()=>{
  class Node {
    constructor(){this.children=[];this.style={};this.events={};this.value='';this.textContent='';this.isConnected=true}
    append(...items){for(const item of items)if(typeof item==='object')item.parent=this;this.children.push(...items)} replaceChildren(){this.children=[]} remove(){if(this.parent)this.parent.children=this.parent.children.filter(child=>child!==this)} add(option){if(!this.children.length)this.value=option.value;this.children.push(option)}
    setAttribute(){} addEventListener(name,fn){this.events[name]=fn} checkValidity(){return !!this.value&&this.value>=this.min}
  }
  const root=new Node(),events={},document={querySelector:()=>root,createElement:()=>new Node(),addEventListener(name,fn){events[name]=fn},dispatchEvent(){}};
  const first={id:'first',studentName:'第一位',preferences:[],status:'pending',instructorId:'t',stage:'agreed',assignmentRevision:'a'},second={id:'second',studentName:'第二位',preferences:[],status:'pending',instructorId:'t',stage:'agreed',assignmentRevision:'b'};
  const confirmed={...first,status:'confirmed',bookingStatus:'reserved',instructorName:'講師',startsAt:Date.parse('2099-01-01T14:00:00+08:00'),endsAt:Date.parse('2099-01-01T15:00:00+08:00')};let saved=false;
  const fetch=async(path,options)=>{if(options?.method==='POST')saved=true;return {ok:true,json:async()=>path.includes('people')?{people:[{id:'t',name:'講師',role:'instructor',active:true}]}:options?.method==='POST'?{}:{requests:saved?[confirmed,second]:[first,second]}}};
  runInNewContext(coachingRequestAdminJs,{document,fetch,Date,Intl,Option:class {constructor(label,value){this.value=value}},setInterval:()=>1,clearInterval(){},Event:class {}});await new Promise(resolve=>setImmediate(resolve));
  const pending=root.children[1],pager=root.children[2],one=pending.children[0],two=pending.children[1],twoStage=two.children[2],twoStart=two.children[6].children[0];assert.equal(one.hidden,false);assert.equal(two.hidden,true);assert.equal(pager.children[1].textContent,'1/2');assert.equal(pager.children[0].disabled,true);const filter=root.children[0];filter.value='none';filter.onchange();assert.equal(pager.hidden,true);assert.equal(root.children[3].hidden,false);filter.value='all';filter.onchange();assert.equal(pager.hidden,false);pager.children[2].onclick();assert.equal(one.hidden,true);assert.equal(two.hidden,false);assert.equal(pager.children[1].textContent,'2/2');assert.equal(pager.children[2].disabled,true);twoStage.value='in_progress';twoStart.value='2099-01-02T14:00';events['coaching-requests-updated']({detail:{requests:[first,second]}});assert.equal(two.hidden,false);assert.equal(twoStart.value,'2099-01-02T14:00');pager.children[0].onclick();assert.equal(one.hidden,false);one.children[6].children[0].value='2099-01-01T14:00';one.children[7].children[0].value='2099-01-01T15:00';await one.children.at(-3).onclick();
  assert.equal(pending.children.length,1);assert.equal(pending.children[0],two);assert.equal(two.hidden,false);assert.equal(pager.children[1].textContent,'1/1');assert.equal(twoStage.value,'in_progress');assert.equal(twoStart.value,'2099-01-02T14:00');assert.match(root.children[5].children[0].children[0].textContent,/第一位/);assert.match(root.children[6].textContent,/預約已建立/);
  events['coaching-requests-updated']({detail:{requests:[first,second]}});assert.equal(pending.children.length,1);assert.equal(pending.children[0],two);assert.equal(twoStart.value,'2099-01-02T14:00');
});

test('只重新核對異動的意願，保留時間及其他列，讀取失敗可重試',async()=>{
  class Node {
    constructor(){this.children=[];this.style={};this.events={};this.value='';this.textContent='';this.isConnected=true}
    append(...items){for(const item of items)if(typeof item==='object')item.parent=this;this.children.push(...items)} replaceChildren(){this.children=[]} remove(){if(this.parent)this.parent.children=this.parent.children.filter(child=>child!==this)} add(option){if(!this.children.length)this.value=option.value;this.children.push(option)}
    setAttribute(){} addEventListener(name,fn){this.events[name]=fn} checkValidity(){return !!this.value&&this.value>=this.min}
  }
  const root=new Node(),events={},document={querySelector:()=>root,createElement:()=>new Node(),addEventListener(name,fn){events[name]=fn},dispatchEvent(){}};
  const first={id:'one',studentName:'學員一',preferences:[],status:'pending',instructorId:'t',stage:'agreed',assignmentRevision:'v1'},second={id:'two',studentName:'學員二',preferences:[],status:'pending',instructorId:'t',stage:'agreed',assignmentRevision:'v2'};
  let current=[first,second],fail=false,sent;const fetch=async(path,options)=>{if(path.includes('people'))return {ok:true,json:async()=>({people:[{id:'t',name:'講師一',role:'instructor',active:true},{id:'t2',name:'講師二',role:'instructor',active:true}]})};if(options?.method){sent=JSON.parse(options.body);return {ok:true,json:async()=>({revision:'v4'})}}if(fail)throw Error('合成讀取失敗');if(path.startsWith('/api/coaching/request?'))return {ok:true,json:async()=>({request:current.find(item=>item.id==='one')})};return {ok:true,json:async()=>({requests:current})}};
  runInNewContext(coachingRequestAdminJs,{document,fetch,Date,Intl,Option:class {constructor(label,value){this.value=value}},setInterval:()=>1,clearInterval(){},Event:class {}});await new Promise(resolve=>setImmediate(resolve));
  const pending=root.children[1],one=pending.children[0],two=pending.children[1],reload=one.children.at(-4),notice=one.children.at(-1),teacher=one.children[1].children[0],stage=one.children[2],start=one.children[6].children[0],other=two.children[6].children[0];start.value='2099-01-01T14:00';other.value='2099-01-02T14:00';
  current=[{...first,instructorId:'t2',stage:'in_progress',assignmentRevision:'v3'},second];events['coaching-requests-updated']({detail:{requests:current}});assert.equal(reload.hidden,false);assert.match(notice.textContent,/保留已填時間/);
  // The stale row can fall outside a truncated list; single-item reload must still find it.
  events['coaching-requests-updated']({detail:{requests:[second],hasMore:true}});assert.equal(pending.children.length,2);assert.match(notice.textContent,/不在目前更新範圍/);
  fail=true;await reload.onclick();assert.match(one.children.at(-2).textContent,/讀取失敗/);assert.equal(start.value,'2099-01-01T14:00');assert.equal(teacher.value,'t');assert.equal(reload.disabled,false);
  fail=false;await reload.onclick();assert.equal(teacher.value,'t2');assert.equal(stage.value,'in_progress');assert.equal(start.value,'2099-01-01T14:00');assert.equal(other.value,'2099-01-02T14:00');assert.equal(reload.hidden,true);assert.match(root.children[7].textContent,/不完整/);await one.children[4].onclick();assert.equal(sent.expectedRevision,'v3');
  current=[{...first,status:'confirmed',bookingStatus:'reserved',instructorName:'講師二',startsAt:Date.parse('2099-01-01T14:00:00+08:00'),endsAt:Date.parse('2099-01-01T15:00:00+08:00')},second];events['coaching-requests-updated']({detail:{requests:current}});await reload.onclick();assert.equal(pending.children.length,1);assert.equal(pending.children[0],two);assert.equal(other.value,'2099-01-02T14:00');assert.match(root.children[5].children[0].children[0].textContent,/學員一/);
});
