import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {financeJs,financePanel,stageSalesJs} from '../server/finance-ui.mjs';
import {js as adminJs} from '../server/admin-isolated-ui.mjs';

test('財務、課程管理與測試銷售程式可同時載入，不衝突',()=>{
  assert.doesNotThrow(()=>new vm.Script(financeJs+'\n'+adminJs+'\n'+stageSalesJs));
});

test('管理員可按月份查看統計並手動登錄員工薪資，儲存期間不重複提交',async()=>{
  assert.match(financePanel,/登錄員工薪資/);
  class Element{constructor(){this.value='';this.disabled=false;this.children=[];this.listeners={};this.textContent=''}addEventListener(type,fn){this.listeners[type]=fn}append(child){this.children.push(child);if(!this.value)this.value=child.value}replaceChildren(){this.children=[];this.value=''}querySelector(){return this.submitButton}}
  const nodes=new Map(),node=id=>{if(!nodes.has(id))nodes.set(id,new Element());return nodes.get(id)},form=node('finance-employee');
  const controls=['payeeUserId','amount','note'].map(()=>new Element());for(const [index,name] of ['payeeUserId','amount','note'].entries())controls[name]=controls[index];form.submitButton=new Element();controls.push(form.submitButton);form.elements=controls;
  for(const [id,fields] of [['finance-income',['incomeType','courseId','amount','note']],['finance-expense',['amount','note']]]){const recordForm=node(id),items=fields.map(()=>new Element());for(const [index,name] of fields.entries())items[name]=items[index];items.push(new Element());recordForm.elements=items}
  const hourly=node('finance-hourly'),hourlyFields=['payeeUserId','courseId','hours','minutes','hourlyRate','note'],hourlyControls=hourlyFields.map(()=>new Element());for(const [index,name] of hourlyFields.entries())hourlyControls[name]=hourlyControls[index];hourly.submitButton=new Element();hourlyControls.push(hourly.submitButton);hourly.elements=hourlyControls;
  let posts=0,sent,resolveWrite;
  const fetch=async(path,options)=>{
    if(path==='/api/finance/people')return {ok:true,json:async()=>({people:[{id:'employee',name:'測試員工',role:'student',active:true},{id:'teacher',name:'測試講師',role:'instructor',active:true}]})};
    if(path==='/api/catalog')return {ok:true,json:async()=>({courses:[{id:'course',title:'測試課程',published:true},{id:'draft',title:'未上架課程',published:false}]})};
    if(path.startsWith('/api/finance?'))return {ok:true,json:async()=>({summary:{income:100000,instructorPayroll:20000,employeePayroll:30000,otherExpenses:5000,surplus:45000},records:[]})};
    if(path==='/api/finance/record'){posts++;sent=JSON.parse(options.body);await new Promise(resolve=>{resolveWrite=resolve});return {ok:true,json:async()=>({id:'record'})}}
    throw Error('unexpected request');
  };
  vm.runInNewContext(financeJs,{document:{getElementById:node,createElement:()=>new Element()},fetch,Intl,Date,Array,Number,String,encodeURIComponent});
  await new Promise(resolve=>setImmediate(resolve));assert.match(node('finance-summary').textContent,/45,000/);
  controls.amount.value='30000';controls.note.value='合成測試';const event={preventDefault(){}};
  const pending=form.listeners.submit(event);await form.listeners.submit(event);assert.equal(posts,1);assert.equal(sent.kind,'employee');assert.equal(sent.payeeUserId,'employee');assert.equal(sent.amount,30000);
  resolveWrite();await pending;assert.equal(controls.amount.value,'');assert.match(node('finance-save-message').textContent,/已登錄/);
  const income=node('finance-income');income.elements.incomeType.value='dispatch';income.elements.courseId.value='course';income.elements.amount.value='12500';income.elements.note.value='合成外派';const saving=income.listeners.submit(event);assert.equal(sent.incomeType,'dispatch');assert.equal(sent.courseId,'course');assert.equal(sent.kind,'income');assert.equal(sent.amount,12500);resolveWrite();await saving;assert.match(node('finance-income-message').textContent,/已登錄/);
  assert.equal(hourly.elements.courseId.children.length,2);hourly.elements.hours.value='1';hourly.elements.minutes.value='30';hourly.elements.hourlyRate.value='1000';const hourlyPending=hourly.listeners.submit(event);assert.equal(sent.payeeUserId,'teacher');assert.equal(sent.workedMinutes,90);assert.equal(sent.hourlyRate,1000);assert.equal('amount' in sent,false);resolveWrite();await hourlyPending;assert.match(node('finance-hourly-message').textContent,/已登錄/);
});
