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
