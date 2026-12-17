import test from 'node:test';
import assert from 'node:assert/strict';
import {mountMySalary} from '../src/my-salary.js';

test('有薪資紀錄的本人可切換月份，晚到的回應不覆蓋新資料',async()=>{
  class Element{constructor(){this.children=[];this.listeners={};this.isConnected=true;this.value='';this.textContent=''}set innerHTML(value){this.nodes={input:new Element(),'[role=status]':new Element(),div:new Element()}}querySelector(key){return this.nodes[key]}prepend(child){this.children.unshift(child)}append(...children){this.children.push(...children)}replaceChildren(){this.children=[]}addEventListener(type,fn){this.listeners[type]=fn}}
  const oldDocument=globalThis.document;globalThis.document={createElement:()=>new Element()};
  try{
    const requests=[];const request=async()=>requests.length===0?(requests.push('first'),{eligible:true,records:[{kind:'employee',amount:1000,note:'本人紀錄'}]}):new Promise(resolve=>requests.push(resolve));
    const parent=new Element();await mountMySalary(parent,request);
    const panel=parent.children[0],month=panel.querySelector('input'),list=panel.querySelector('div');assert.equal(list.children[0].children[1].textContent,'NT$ 1,000');
    month.value='2026-10';const old=month.listeners.change();month.value='2026-11';const fresh=month.listeners.change();
    requests[2]({eligible:true,records:[{kind:'employee',amount:3000,note:''}]});await fresh;
    requests[1]({eligible:true,records:[{kind:'employee',amount:2000,note:''}]});await old;
    assert.equal(list.children[0].children[1].textContent,'NT$ 3,000');
    const emptyParent=new Element();await mountMySalary(emptyParent,async()=>({eligible:false,records:[]}));assert.equal(emptyParent.children.length,0);
  }finally{globalThis.document=oldDocument}
});
