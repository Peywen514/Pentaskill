import test from 'node:test';
import assert from 'node:assert/strict';
import {runInNewContext} from 'node:vm';
import {coachingRequestAdminJs} from '../server/coaching-request-admin-ui.mjs';

test('管理員時間下限依台北時間更新，結束須晚於開始且送出時再次檢查',async()=>{
  let now=Date.parse('2026-12-31T15:59:30Z'),posts=0,sent,failReload=false,eventsSent=0;
  class Clock extends Date {static now(){return now}}
  class Node {
    constructor(tag){this.tag=tag;this.children=[];this.style={};this.events={};this.value='';this.textContent='';this.isConnected=true}
    append(...items){this.children.push(...items)} replaceChildren(){this.children=[]} add(option){if(!this.children.length)this.value=option.value;this.children.push(option)}
    setAttribute(){} addEventListener(name,fn){this.events[name]=fn} checkValidity(){return !!this.value&&this.value>=this.min}
  }
  const root=new Node('root'),inputs=[];
  const events={};const document={querySelector:()=>root,createElement(tag){const n=new Node(tag);if(tag==='input')inputs.push(n);return n},addEventListener(name,fn){events[name]=fn},dispatchEvent(){eventsSent++}};
  const fetch=async(path,options)=>{if(failReload&&path==='/api/coaching/requests'&&!options?.method)throw Error('synthetic reload failure');if(options?.method==='POST'){posts++;sent=JSON.parse(options.body);if(path.endsWith('/request-confirm'))failReload=true}return {ok:true,json:async()=>path.endsWith('/request-assign')?{revision:'new-revision'}:path.includes('people')?{people:[{id:'t',name:'講師',role:'instructor',active:true}]}:path.includes('request-course-sources')?{sources:[{grantId:'other',courseVerified:false,remaining:3,expiresAt:Date.parse('2027-06-01T00:00:00Z')},{grantId:'course',courseVerified:true,courseTitle:'合成錄播課程',instructorName:'示範講師',remaining:1,expiresAt:Date.parse('2027-06-01T00:00:00Z')}]}:{requests:[{id:'r',studentName:'合成學員',preferences:[],status:'pending',instructorId:'t',stage:'agreed',assignmentRevision:'old-revision'}]}}};
  runInNewContext(coachingRequestAdminJs,{document,fetch,Date:Clock,Intl,Option:class {constructor(label,value){this.textContent=label;this.value=value}},setInterval:()=>1,clearInterval(){},Event:class {}});
  await new Promise(resolve=>setImmediate(resolve));
  const [start,end]=inputs;assert.equal(start.min,'2027-01-01T00:00');assert.equal(end.min,start.min);
  const pending=root.children[1],row=pending.children[0],teacher=row.children[3].children[0],stage=row.children[4],confirm=row.children.at(-2),rowStatus=row.children.at(-1);teacher.value='t';assert.equal(start.disabled,false);stage.value='in_progress';stage.events.change();assert.equal(start.disabled,true);assert.equal(end.disabled,true);assert.equal(confirm.disabled,true);stage.value='agreed';stage.events.change();assert.equal(start.disabled,false);
  await row.children[6].onclick();assert.equal(sent.expectedRevision,'old-revision');await row.children[6].onclick();assert.equal(sent.expectedRevision,'new-revision');
  await confirm.onclick();assert.match(rowStatus.textContent,/選擇本次使用的堂數/);assert.equal(posts,2);
  await row.children[1].onclick();const sourceSelect=row.children[2].children[0].children[0];assert.match(sourceSelect.children[1].textContent,/錄播課程：合成錄播課程.*講師：示範講師/);assert.match(sourceSelect.children[2].textContent,/尚未找到對應課程/);sourceSelect.value='course';
  start.value='2027-01-01T01:00';start.events.change();assert.equal(end.min,'2027-01-01T01:01');
  now=Date.parse('2026-12-31T17:00:30Z');start.events.focus();assert.equal(start.min,'2027-01-01T01:01');
  end.value='2027-01-01T02:00';
  events['coaching-requests-updated']({detail:{requests:[{id:'r',studentName:'合成學員',preferences:[],status:'pending',instructorId:'t',stage:'agreed'},{id:'cancelled',studentName:'合成學員',preferences:[],status:'confirmed',bookingStatus:'cancelled',instructorName:'講師',startsAt:Date.parse('2027-01-02T10:00:00+08:00'),endsAt:Date.parse('2027-01-02T11:00:00+08:00')}]}});
  assert.equal(pending.children[0],row);assert.equal(start.value,'2027-01-01T01:00');assert.match(root.children[3].children[0].children[1].textContent,/已取消/);
  await confirm.onclick();assert.equal(posts,2);assert.match(rowStatus.textContent,/尚未發生/);
  start.value='2027-01-01T02:00';end.value='2027-01-01T03:00';await confirm.onclick();assert.equal(posts,3);assert.equal(sent.instructorId,'t');assert.equal(sent.grantId,'course');assert.equal(eventsSent,1);assert.equal(confirm.disabled,true);assert.match(rowStatus.textContent,/預約已建立.*畫面暫時無法更新/);
});
