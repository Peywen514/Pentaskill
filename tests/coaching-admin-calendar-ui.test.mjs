import test from 'node:test';
import assert from 'node:assert/strict';
import {runInNewContext} from 'node:vm';
import {coachingAdminJs} from '../server/coaching-admin-ui.mjs';

test('管理行事曆切換月份後不採用較晚回來的舊資料，失敗時提示不能視為空課表',async()=>{
  class Node{constructor(){this.children=[];this.style={};this.events={};this.textContent='';this.value='';this.isConnected=true}append(...v){this.children.push(...v)}replaceChildren(){this.children=[];this.textContent=''}addEventListener(name,fn){this.events[name]=fn}setAttribute(){}}
  const names=['#coaching-slot-form','#coaching-message','#coaching-slots','#coaching-bookings','#coaching-notifications','#coaching-email-status','#coaching-calendar','#coaching-requests'],nodes=Object.fromEntries(names.map(name=>[name,new Node()])),form=nodes['#coaching-slot-form'],calendar=nodes['#coaching-calendar'];form.elements={namedItem:()=>new Node()};form.querySelector=()=>new Node();
  const document={querySelector:name=>nodes[name],createElement:()=>new Node(),addEventListener(){},dispatchEvent(){}};let changed,oldResolve,newResolve,fail=false;
  const module={renderCoachingCalendar(root,entries,label,onChange){if(!root._coachingCalendar)root._coachingCalendar={year:2026,month:12};root.entries=entries;root.replaceChildren();changed=onChange}};
  const fetch=async path=>{if(path.startsWith('/api/coaching/calendar?')){if(fail)throw Error('offline');const body=await new Promise(resolve=>{if(path.includes('2026-12'))oldResolve=resolve;else newResolve=resolve});return {ok:true,json:async()=>body}}const body=path.includes('finance/people')?{people:[]}:path.endsWith('/slots')?{slots:[]}:path.endsWith('/bookings')?{bookings:[]}:path.endsWith('/notifications')?{notifications:[]}:path.endsWith('/email-status')?{items:[],enabled:false}:path.endsWith('/instructor-changes')?{notices:[]}:path.endsWith('/instructor-change-email-status')?{items:[]}:path.endsWith('/requests')?{requests:[]}:null;if(!body)throw Error('unexpected path '+path);return {ok:true,json:async()=>body}};
  runInNewContext(coachingAdminJs.replace("import('/coaching-calendar.js')",'Promise.resolve(mockCalendar)'),{document,fetch,mockCalendar:module,Date,Intl,Promise,Event:class{},CustomEvent:class{},setTimeout(){},prompt(){}});
  await new Promise(resolve=>setImmediate(resolve));assert.ok(oldResolve,nodes['#coaching-message'].textContent);calendar._coachingCalendar.year=2027;calendar._coachingCalendar.month=1;changed();await new Promise(resolve=>setImmediate(resolve));assert.ok(newResolve);newResolve({bookings:[{id:'new'}],hasMore:false});await new Promise(resolve=>setImmediate(resolve));oldResolve({bookings:[{id:'old'}],hasMore:false});await new Promise(resolve=>setImmediate(resolve));assert.equal(calendar.entries[0].id,'new');
  fail=true;calendar._coachingCalendar.month=2;changed();await new Promise(resolve=>setImmediate(resolve));assert.equal(calendar.entries.length,0);assert.match(calendar.children.at(-1).textContent,/不代表沒有課程/);
});
