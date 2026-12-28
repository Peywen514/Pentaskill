import test from 'node:test';
import assert from 'node:assert/strict';
import {mountInstructorCoaching} from '../src/instructor-coaching-ui.js';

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
    const request=async(path,options)=>{if(options?.method==='POST'){sent={path,data:options.data};rows[0].readAt=123;return {ok:true}}return path.endsWith('/bookings')?{bookings:scheduled,hasMore:true}:path.endsWith('/notifications')?{notifications:[]}:{notices:rows}};
    await mountInstructorCoaching(panel,request);
    assert.equal(notices.children[0].children[0].textContent,'未讀 · 2026 年 12 月 28 日 14:00–15:00 · 學員：合成學員 · 原授課安排因講師異動或其他原因等取消');
    assert.match(notices.children[1].children[0].textContent,/2026 年 12 月 31 日 23:00–2027 年 1 月 1 日 01:00/);
    assert.match(bookings.children[0].textContent,/結束時間待核對.*時間異常學員/);assert.match(bookings.children[1].textContent,/結束時間待核對.*待確認學員/);assert.equal(timeIssues.children[0].textContent,'時間待核對');assert.match(timeIssues.children[1].textContent,/僅檢查已載入的 200 筆/);assert.equal(timeIssues.children[2].children.length,5);assert.match(timeIssues.children[2].children[0].textContent,/時間異常學員/);assert.match(timeIssues.children[3].children[1].textContent,/1\/2.*7 筆/);timeIssues.children[3].children[2].events.click();assert.equal(timeIssues.children[2].children.length,2);assert.match(timeIssues.children[2].children[1].textContent,/合成異常4/);assert.match(timeIssues.children[3].children[1].textContent,/2\/2/);
    await notices.children[0].children[2].events.click();assert.deepEqual(sent,{path:'/api/coaching/instructor-change-read',data:{id:'change'}});assert.match(notices.children[0].children[0].textContent,/^已讀/);
  }finally{globalThis.document=previousDocument;globalThis.setTimeout=previousTimer}
});
