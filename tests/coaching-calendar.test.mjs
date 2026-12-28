import test from 'node:test';
import assert from 'node:assert/strict';
import {renderCoachingCalendar} from '../src/coaching-calendar.js';

test('行事曆以台北日期顯示資料，切換月份並以文字呈現名稱',()=>{
  const original=globalThis.document;
  class Node{
    constructor(){this.children=[];this.style={};this.events={};this.textContent=''}
    setAttribute(){} append(...items){this.children.push(...items)} replaceChildren(){this.children=[]}
    addEventListener(name,fn){this.events[name]=fn}
  }
  try{
    globalThis.document={createElement:()=>new Node()};const root=new Node();root._coachingCalendar={year:2026,month:12};
    const entries=[{startsAt:Date.parse('2026-12-31T16:30:00Z'),name:'<測試學員>'}];
    renderCoachingCalendar(root,entries,e=>e.name);
    assert.ok(!JSON.stringify(root.children).includes('<測試學員>'));
    root.children[0].children.at(-1).events.click();
    assert.equal(root.children[0].children[2].textContent,'2027 年 1 月');
    assert.ok(JSON.stringify(root.children).includes('<測試學員>'));
  }finally{if(original===undefined)delete globalThis.document;else globalThis.document=original}
});

test('按月載入模式切換月份時清除舊課程並要求新月份',()=>{
  const original=globalThis.document;class Node{constructor(){this.children=[];this.style={};this.events={};this.textContent=''}setAttribute(){}append(...items){this.children.push(...items)}replaceChildren(){this.children=[]}addEventListener(name,fn){this.events[name]=fn}}
  try{globalThis.document={createElement:()=>new Node()};const root=new Node();root._coachingCalendar={year:2026,month:12};let called;renderCoachingCalendar(root,[{startsAt:Date.parse('2026-12-28T10:00:00+08:00'),name:'舊資料'}],e=>e.name,(year,month)=>{called=[year,month]});assert.ok(JSON.stringify(root.children).includes('舊資料'));root.children[0].children.at(-1).events.click();assert.deepEqual(called,[2027,1]);assert.equal(root._coachingCalendar.entries.length,0);assert.ok(!JSON.stringify(root.children).includes('舊資料'));}finally{if(original===undefined)delete globalThis.document;else globalThis.document=original}
});

test('台北時間上午、下午、晚上的已確認課程顯示文字、顏色及結束時間',()=>{
  const original=globalThis.document;
  class Node{constructor(){this.children=[];this.style={};this.events={};this.textContent=''}setAttribute(){}append(...items){this.children.push(...items)}replaceChildren(){this.children=[]}addEventListener(name,fn){this.events[name]=fn}}
  try{
    globalThis.document={createElement:()=>new Node()};const root=new Node();root._coachingCalendar={year:2026,month:12};
    const entries=['10:00','14:00','19:00'].map((time,i)=>({startsAt:Date.parse('2026-12-28T'+time+':00+08:00'),endsAt:Date.parse('2026-12-28T'+['11:00','15:30','20:00'][i]+':00+08:00'),calendarColors:true,name:'合成'+i}));
    renderCoachingCalendar(root,entries,e=>e.name);const view=JSON.stringify(root.children);
    for(const expected of ['上午 10:00','下午 14:00','晚上 19:00','#a52b34','#245da4','#237345','晚上（綠色）','15:30','合成0','合成1','合成2'])assert.ok(view.includes(expected),expected);
  }finally{if(original===undefined)delete globalThis.document;else globalThis.document=original}
});

test('時間資料異常時保留其他課程並提示核對',()=>{
  const original=globalThis.document;class Node{constructor(){this.children=[];this.style={};this.events={};this.textContent=''}setAttribute(){}append(...items){this.children.push(...items)}replaceChildren(){this.children=[]}addEventListener(name,fn){this.events[name]=fn}}
  try{
    globalThis.document={createElement:()=>new Node()};const root=new Node();root._coachingCalendar={year:2026,month:12};const start=Date.parse('2026-12-28T10:00:00+08:00');
    const entries=[{startsAt:start,endsAt:'bad-time',name:'錯誤時間'},{startsAt:start,endsAt:null,requiresEndTime:true,name:'缺少時間'},{startsAt:start,endsAt:start,name:'無效時間'},{startsAt:start,endsAt:start+3600000,name:'正常課程'},{startsAt:'bad-time',name:'開始錯誤'}];
    renderCoachingCalendar(root,entries,e=>e.name);const view=JSON.stringify(root.children);assert.ok(view.includes('正常課程'));assert.ok(view.includes('錯誤時間'));assert.ok(view.includes('缺少時間'));assert.equal((view.match(/結束時間待核對/g)||[]).length,3);assert.ok(view.includes('部分課程的開始時間無法顯示'));
  }finally{if(original===undefined)delete globalThis.document;else globalThis.document=original}
});

test('千筆課程只分組一次，保留同日順序及跨月台北日期',()=>{
  const originalDocument=globalThis.document,OriginalFormat=Intl.DateTimeFormat;let formatters=0,partCalls=0;
  class Node{constructor(){this.children=[];this.style={};this.events={};this.textContent=''}setAttribute(){}append(...items){this.children.push(...items)}replaceChildren(){this.children=[]}addEventListener(name,fn){this.events[name]=fn}}
  try{
    globalThis.document={createElement:()=>new Node()};Intl.DateTimeFormat=function(...args){formatters++;const real=new OriginalFormat(...args);return {format:real.format.bind(real),formatToParts(...values){partCalls++;return real.formatToParts(...values)}}};
    const root=new Node();root._coachingCalendar={year:2026,month:12};const start=Date.parse('2026-12-28T10:00:00+08:00');
    const entries=Array.from({length:1000},(_,i)=>({startsAt:start+i*1000,endsAt:start+i*1000+3600000,name:'課程'+i}));entries.push({startsAt:Date.parse('2026-12-31T16:30:00Z'),name:'一月課程'});
    renderCoachingCalendar(root,entries,e=>e.name);assert.equal(formatters,3);assert.equal(partCalls,1001);const view=JSON.stringify(root.children);assert.ok(view.includes('課程0'));assert.ok(view.includes('課程999'));assert.ok(view.indexOf('課程0')<view.indexOf('課程999'));assert.ok(!view.includes('一月課程'));
    root.children[0].children.at(-1).events.click();assert.equal(partCalls,2002);const next=JSON.stringify(root.children);assert.ok(next.includes('一月課程'));assert.ok(!next.includes('課程999'));
  }finally{Intl.DateTimeFormat=OriginalFormat;if(originalDocument===undefined)delete globalThis.document;else globalThis.document=originalDocument}
});
